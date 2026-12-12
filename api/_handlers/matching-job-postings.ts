import {
  withRbac,
  sendError,
  handleApiError,
  type ApiRes,
  type AuthedReq,
} from '../_lib/http.js';
import { readJsonBody, getString } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import {
  listJobPostingRequests,
  listActiveJobPostingsForJob,
  listLatestJobPostingsForJob,
  listLatestJobPostingsForBoard,
  getJobPostingRequestById,
  createJobPostingRequest,
  updateJobPostingRequest,
  mergeJobPostingSnapshot,
  cancelPendingJobPostingRequest,
  normalizeJobPostingStatus,
  normalizeJobPostingRequestType,
} from '../_lib/jobPostingRequests.js';
import { isSiamrajRequestInScope, loadScopedRequestNoSet } from '../_lib/siamrajUnitRequests.js';
import { listSoGroups } from '../_lib/soScrapingGroups.js';
import { fetchSoOptions, fetchSoRunMessage, fetchSoStatusOf, SoOptionsError, startSoRequest } from '../_lib/soScrapingOptions.js';
import { dbQuery } from '../_lib/postgres.js';
import { BOX_PREFIX, boxInScope, boxKindOf, boxOpenBus, boxRequestNoInScope, boxScrapSnapshot, loadBoxJob } from '../_lib/boxJob.js';
import { boxRequestNo, parseBoxRequestNo } from '../../src/lib/boxRequestNo.js';
import { tableInAppSchema } from '../_lib/schema.js';

const POSTINGS = tableInAppSchema('recruit_postings');
const LINKS = tableInAppSchema('recruit_posting_links');
const REQUESTS = tableInAppSchema('job_posting_requests');

/**
 * กล่องลอย (`standalone:<ประเภท>`) สั่ง Autopost ได้ (เจ้าของ 2 ธ.ค. 2569 Choice "สั่ง Autopost ได้") — เฉพาะผ่าน phone-box
 * (So Scraping หยิบงานด้วยเลขใบขอ · งาน phone-box เป็น in_progress So Scraping ไม่หยิบ) · สิทธิ์ = มีประกาศเปิดของกล่องใน BU ของคนสั่ง
 */
export const BOX_AUTOPOST_ONLY_PHONE_BOX = 'กล่องลอยสั่งได้เฉพาะ Scrap และ Autopost ผ่านบัญชีที่ส่งทาง phone-box';
export const BOX_SCRAP_PICK_BU = 'กล่องนี้มีประกาศหลาย BU — เลือก BU ก่อนสั่ง Scrap';
export const BOX_NO_OPEN_POSTING = 'กล่องนี้ไม่มีประกาศที่เปิดอยู่ใน BU ของคุณ — กด Gen link ของกล่องก่อน';
/** ใบขอ = สิทธิ์ตาม BU ของใบ · กล่องลอย = มีประกาศเปิดอยู่ใน BU ที่เห็น (`boxJob.ts`) */
async function jobInScope(user: AuthedReq['user'], jobId: string): Promise<boolean> {
  // ใบสั่ง Scrap ของกล่องเก็บเลข `BOX-<BU>-<ประเภท>` แทนเลขใบขอ — เดิมส่งไปถาม ERP แล้วได้ 403 ทุกครั้ง
  // (บัญชีที่ล็อก BU ยกเลิก/สั่งเริ่ม/ดูเหตุรอคิวไม่ได้ · QA 12 ธ.ค. 2569 ข้อ 3)
  const boxNo = parseBoxRequestNo(jobId);
  if (boxNo) return boxRequestNoInScope(user, boxNo.bu);
  if (!jobId.startsWith(BOX_PREFIX)) return isSiamrajRequestInScope(user, jobId);
  const kind = boxKindOf(jobId);
  return kind ? boxInScope(user, kind) : false;
}

/** โค้ดลิงก์ในแคปชั่นต้องเป็นลิงก์ของประกาศที่เปิดอยู่ของใบนี้จริง (ทุกโพสต์ต้องมีลิงก์สมัครที่เปิดได้ · 20 ต.ค. 2569) · กล่องลอย = ประกาศของกล่องนั้น */
async function linkCodeBelongsToJob(code: string, jobId: string): Promise<boolean> {
  const kind = boxKindOf(jobId);
  const { rows } = await dbQuery<{ ok: number }>(
    kind
      ? `select 1 as ok from ${LINKS} l join ${POSTINGS} p on p.id = l.posting_id
          where l.code = $1 and p.job_id is null and p.standalone_kind = $2 and p.status = 'open' limit 1`
      : `select 1 as ok from ${LINKS} l join ${POSTINGS} p on p.id = l.posting_id
          where l.code = $1 and p.job_id = $2 and p.status = 'open' limit 1`,
    [code, kind ?? jobId],
  );
  return rows.length > 0;
}

/**
 * ใบที่ค้าง (pending) — แนบเหตุจาก So Scraping ให้การ์ดบอร์ดบอกได้เลยไม่ต้องเปิดป๊อป (เจ้าของ 4 พ.ย. 2569 ฉบับ 9 ข้อ 6)
 * ใบค้างมีไม่กี่ใบ · รอใบละไม่เกิน 4 วิ · อ่านไม่ได้ = ไม่มีเหตุ (การ์ดยังขึ้นป้ายสถานะ)
 */
/** snapshot ที่การ์ดกล่องงานอ่านได้ — ส่งผ่าน phone-box ไหม · บัญชีไหน · แบบโพสต์ (ของเล็ก) */
function boardSnapshotOf(snap: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!snap) return null;
  const out: Record<string, unknown> = {};
  for (const k of ['sent_via', 'account_name', 'post_mode']) if (snap[k] !== undefined) out[k] = snap[k];
  return out;
}

const STUCK_ISSUE_WAIT_MS = 4_000;
/**
 * จำเหตุต่อใบ 3 นาที (3 ธ.ค. 2569 เจ้าของ "หน้าสรรหาโหลดช้ามาก") — So Scraping ช้า/ล่ม = ทุกครั้งที่เปิดกล่องงานรอครบ 4 วิ
 * ⇒ ถามใหม่ไม่เกิน 3 นาทีครั้ง (จำทั้งผลที่ได้และผลว่าง) · ป้ายสถานะบนการ์ดยังมาจากฐานตามเดิม
 */
const STUCK_ISSUE_TTL_MS = 3 * 60_000;
const stuckIssueCache = new Map<string, { at: number; issues: string[] }>();
async function stuckIssuesOf(requestNo: string, type: 'content' | 'scraping'): Promise<string[]> {
  const key = `${requestNo}|${type}`;
  const hit = stuckIssueCache.get(key);
  if (hit && Date.now() - hit.at < STUCK_ISSUE_TTL_MS) return hit.issues;
  const info = await Promise.race([
    fetchSoStatusOf(requestNo, type),
    new Promise<null>((r) => setTimeout(() => r(null), STUCK_ISSUE_WAIT_MS)),
  ]).catch(() => null);
  const issues = info?.issues ?? [];
  if (stuckIssueCache.size > 500) stuckIssueCache.clear();
  stuckIssueCache.set(key, { at: Date.now(), issues });
  return issues;
}
async function withStuckIssues<T extends { status: string; request_no: string | null; request_type: string }>(items: T[]): Promise<Array<T & { issues?: string[] }>> {
  const stuck = items.filter((it) => it.status === 'pending' && it.request_no).slice(0, 20);
  if (stuck.length === 0) return items;
  const found = new Map<T, string[]>();
  await Promise.all(
    stuck.map(async (it) => {
      const issues = await stuckIssuesOf(it.request_no!, it.request_type === 'scraping' ? 'scraping' : 'content');
      if (issues.length) found.set(it, issues);
    }),
  );
  return items.map((it) => (found.has(it) ? { ...it, issues: found.get(it) } : it));
}

/** กลุ่มที่ใบนี้เพิ่งสั่งโพสต์ไป (3 วัน · ไม่นับที่ยกเลิก/ไม่สำเร็จ) — ป๊อปเตือนโพสต์ซ้ำ กันบัญชีโดนแบน */
async function recentGroupsOfJob(jobId: string): Promise<string[]> {
  try {
    const { rows } = await dbQuery<{ g: string }>(
      `select distinct jsonb_array_elements_text(job_snapshot->'group_ids') as g from ${REQUESTS}
        where job_id = $1 and request_type = 'content' and status not in ('cancelled', 'rejected')
          and created_at > now() - interval '3 days' and jsonb_typeof(job_snapshot->'group_ids') = 'array'`,
      [jobId],
    );
    return rows.map((r) => r.g);
  } catch {
    return [];
  }
}
import { soGroupLinksError, soPickError, soSnapshotError } from '../../src/lib/soScraping.js';
import { phoneBoxPostsOf, phoneBoxReasonText } from '../../src/lib/phoneBoxPosts.js';
import { getPhoneBoxKeyView, listPhoneBoxRoutes, phoneBoxRouteFor, savedPhoneBoxKey, sendPhoneBoxPost, type PhoneBoxPostResult } from '../_lib/phoneBox.js';
import { isDueForCheck, refreshTrackedPost } from '../_lib/phoneBoxTracking.js';
import type { PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts.js';

/**
 * เลขคำขอ phone-box ของใบ — จาก job_snapshot (ใบที่ส่งหลัง 18 พ.ย. 2569 ค่ำ) · ใบแรก ๆ ที่ยังไม่เก็บ = อ่านจาก audit ตอนสร้าง
 */
async function phoneBoxPostsOfOrder(order: { id: string; job_snapshot: Record<string, unknown> | null }): Promise<PhoneBoxTrackedPost[]> {
  const snap = order.job_snapshot?.phone_box_posts;
  if (Array.isArray(snap) && snap.length > 0) return snap as PhoneBoxTrackedPost[];
  const { rows } = await dbQuery<{ pb: Array<{ postId?: string | null; groupName?: string | null; requestId?: string | null }> | null }>(
    `select (new_value::jsonb)->'phone_box' as pb from ${tableInAppSchema('audit_logs')}
      where action = 'job_posting_request.create' and entity_id = $1 order by created_at desc limit 1`,
    [order.id],
  );
  return (rows[0]?.pb ?? [])
    .filter((p) => p.postId)
    .map((p) => ({ post_id: p.postId as string, group_name: p.groupName ?? null, request_id: p.requestId ?? null }));
}

const OUT_OF_SCOPE = 'ไม่มีสิทธิ์เข้าถึงใบขอของแผนกอื่น';

/** เก็บเฉพาะคำขอโพสของใบขอที่ผู้ใช้เห็นได้ (null = เห็นทุกแผนก) — job_snapshot มีข้อมูลใบขอในตัว */
function scopePostings<T extends { job_id: string; request_no: string | null }>(
  items: T[],
  scoped: Set<string> | null,
): T[] {
  if (scoped === null) return items;
  return items.filter((p) => {
    const rn = (p.request_no || '').trim();
    return rn ? scoped.has(rn) : false;
  });
}

function getQuery(req: AuthedReq, key: string): string {
  const v = req.query?.[key];
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

/** คำขอ "โพสหางานใหม่" — สร้าง ID ให้ทีมอื่นรับไปทำคอนเทนต์/โพสหาคนต่อ */
async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET') {
    try {
      const jobId = getQuery(req, 'jobId') || getQuery(req, 'job_id');
      if (jobId.trim()) {
        if (!(await jobInScope(req.user, jobId))) {
          return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
        }
        // `active` = คำขอ active ทุกประเภทของใบนี้ (ตั้งแต่ 080 มีได้ทั้ง Content และ Scraping)
        // — คง `item` ไว้ด้วยเพื่อไม่ให้ client เดิมพัง (อ่านตัวล่าสุดเหมือนเคย)
        const active = await listActiveJobPostingsForJob(jobId);
        // `latest` = คำขอล่าสุดต่อประเภท ทุกสถานะ — ป๊อปโชว์ผลที่ So Scraping เขียนกลับ (20 ต.ค. 2569)
        const latest = await listLatestJobPostingsForJob(jobId);
        return res.status(200).json({ item: active[0] ?? null, active, latest, recent_groups: await recentGroupsOfJob(jobId) });
      }
      // กลุ่ม Facebook ของ So Scraping ทุกกลุ่ม — อ่านอย่างเดียว (20 ต.ค. 2569 · 2 พ.ย. เลิกกรองเฉพาะที่มีบัญชีผูก)
      if (getQuery(req, 'groups') === '1') {
        return res.status(200).json({ groups: await listSoGroups() });
      }
      // สถานะที่ phone-box ของใบที่ส่งผ่านมือถือ (18 พ.ย. 2569 "ไม่มีทางดูสถานะจากฝั่ง phone-box") — อ่านอย่างเดียว
      const pbOf = getQuery(req, 'phone_box_status');
      if (pbOf) {
        const order = await getJobPostingRequestById(pbOf);
        if (!order) return sendError(res, 404, 'Not found', 'ไม่พบคำขอนี้');
        if (!(await jobInScope(req.user, order.request_no || order.job_id))) return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
        const key = await savedPhoneBoxKey();
        if (!key) return sendError(res, 400, 'phone-box', 'ยังไม่ได้ใส่กุญแจ phone-box');
        const baseUrl = (await getPhoneBoxKeyView()).base_url;
        // ผลที่ตัวเฝ้าเก็บไว้ (ทุก 60 วิ · `phoneBoxTracking.ts`) + อ่านสดเฉพาะกลุ่มที่ถึงเวลาแล้ว (เปิดป๊อปแล้วได้ของล่าสุด)
        // อ่านอย่างเดียวที่ phone-box · เขียนผลกลับเฉพาะช่องติดตามของใบนี้ · ไม่สร้างโพสต์ใหม่
        const posts = await phoneBoxPostsOfOrder(order);
        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        const items: PhoneBoxTrackedPost[] = [];
        let changed = false;
        for (const p of posts) {
          if (!isDueForCheck(p, now)) {
            items.push(p);
            continue;
          }
          items.push((await refreshTrackedPost(baseUrl, key, p, nowIso)).post);
          changed = true;
        }
        if (changed && Array.isArray(order.job_snapshot?.phone_box_posts)) {
          await mergeJobPostingSnapshot(order.id, { phone_box_posts: items });
        }
        res.setHeader?.('Cache-Control', 'no-store');
        return res.status(200).json({ items });
      }
      // ป๊อป Autopost / ขอ Scrap: บัญชี · กลุ่ม · เครื่อง · บัญชี JobThai/JobBKK จาก options API ของ So Scraping
      // (26 ต.ค. 2569 · ดึงใหม่ทุกครั้ง ไม่ cache · key อยู่ฝั่ง server) — ยังไม่ใส่ key = อ่านจากฐานแบบเดิม
      if (getQuery(req, 'autopost') === '1' || getQuery(req, 'options') === '1') {
        try {
          const requestNo = (getQuery(req, 'request_no') ?? '').trim() || null;
          return res.status(200).json(await fetchSoOptions(requestNo));
        } catch (e) {
          if (e instanceof SoOptionsError) return sendError(res, e.status, 'So Scraping', e.message);
          throw e;
        }
      }
      // ข้อความรอบล่าสุดของงานโพสต์จาก So Scraping (สเปค 6.4 · 3 พ.ย. 2569) — เช่น "ข้าม 3 กลุ่มที่เพิ่งลง"
      if (getQuery(req, 'run_message') === '1') {
        const requestNo = (getQuery(req, 'request_no') ?? '').trim();
        if (!requestNo) return sendError(res, 400, 'Bad request', 'request_no is required');
        if (!(await jobInScope(req.user, requestNo))) return res.status(200).json({ run_message: null });
        return res.status(200).json({ run_message: await fetchSoRunMessage(requestNo) });
      }
      // เหตุที่ใบค้าง/ไม่สำเร็จ จาก So Scraping (เจ้าของ 4 พ.ย. 2569 ฉบับ 9) — `issues` เช่น "บัญชี Burkhart Debe ถูกพักอยู่"
      if (getQuery(req, 'so_status') === '1') {
        const requestNo = (getQuery(req, 'request_no') ?? '').trim();
        if (!requestNo) return sendError(res, 400, 'Bad request', 'request_no is required');
        if (!(await jobInScope(req.user, requestNo))) return res.status(200).json({ issues: [], run_message: null });
        const type = getQuery(req, 'type') === 'scraping' ? 'scraping' : 'content';
        const info = await fetchSoStatusOf(requestNo, type);
        return res.status(200).json({ issues: info?.issues ?? [], run_message: info?.runMessage ?? null });
      }
      // ป้ายสถานะบนการ์ดกล่องงาน + ตัวกรอง (20 ต.ค. 2569) — ล่าสุดต่อ (ใบ, ประเภท) ของใบที่ผู้ใช้เห็นได้
      if (getQuery(req, 'board') === '1') {
        const scoped = await loadScopedRequestNoSet(req.user);
        const items = scopePostings(await listLatestJobPostingsForBoard(), scoped);
        // การ์ดใช้แค่สถานะ/เหตุ — ไม่ส่งข้อความโพสต์ · ลิงก์กลุ่ม · คุณสมบัติ ฯลฯ (3 ธ.ค. 2569 · 1.5 MB ทุกครั้งที่เปิดกล่องงาน)
        const slim = items.map((it) => ({ ...it, job_snapshot: boardSnapshotOf(it.job_snapshot) }));
        return res.status(200).json({ items: await withStuckIssues(slim) });
      }
      const status = normalizeJobPostingStatus(getQuery(req, 'status'));
      const scoped = await loadScopedRequestNoSet(req.user);
      const items = scopePostings(
        await listJobPostingRequests(status ? { status } : undefined),
        scoped,
      );
      return res.status(200).json({ items });
    } catch (e) {
      return handleApiError(res, e, 'matching-job-postings GET', { userId: req.user.sub });
    }
  }

  // ยกเลิกใบที่ค้างแล้วสั่งใหม่ (เจ้าของ 4 พ.ย. 2569 ฉบับ 9) — ได้เฉพาะตอนยัง pending · คนกดบันทึกใน notes ฝั่ง server
  if (method === 'POST' && getQuery(req, 'action') === 'cancel') {
    try {
      const existing = await getJobPostingRequestById(getQuery(req, 'id'));
      if (!existing) return sendError(res, 404, 'Not found', 'ไม่พบคำขอนี้');
      if (!(await jobInScope(req.user, existing.request_no || existing.job_id))) {
        return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
      }
      const r = await cancelPendingJobPostingRequest(existing.id, `ยกเลิกโดย ${req.user.email ?? req.user.sub}`);
      if (!r.ok) {
        return sendError(res, 409, 'Conflict', r.status === 'in_progress' ? 'So Scraping เริ่มงานแล้ว ยกเลิกไม่ได้' : 'ใบนี้ไม่ได้ค้างแล้ว ยกเลิกไม่ได้');
      }
      await auditFromAuthed(req, {
        action: 'job_posting_request.cancel',
        entityType: 'job_posting_request',
        entityId: existing.id,
        before: { status: existing.status },
        after: { status: r.item.status },
      });
      return res.status(200).json(r.item);
    } catch (e) {
      return handleApiError(res, e, 'matching-job-postings cancel', { userId: req.user.sub });
    }
  }

  // เริ่มงานอีกครั้ง (start ตอบ 422/ล่ม — คำสั่งยังค้าง กดเรียกใหม่ได้ · เรียกซ้ำไม่สร้างงานซ้ำ)
  if (method === 'POST' && getQuery(req, 'action') === 'start') {
    try {
      const existing = await getJobPostingRequestById(getQuery(req, 'id'));
      if (!existing) return sendError(res, 404, 'Not found', 'ไม่พบคำขอนี้');
      if (!(await jobInScope(req.user, existing.request_no || existing.job_id))) {
        return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
      }
      const soStart = await startSoRequest(existing.request_no);
      await auditFromAuthed(req, {
        action: 'job_posting_request.start',
        entityType: 'job_posting_request',
        entityId: existing.id,
        after: { so_start: soStart },
      });
      // แถวใหม่จากฐานด้วย (สถานะเปลี่ยนระหว่าง start) — จออัปเดตป้าย/กล่องค้างได้โดยไม่ต้องรีเฟรช
      return res.status(200).json({ so_start: soStart, item: (await getJobPostingRequestById(existing.id)) ?? existing });
    } catch (e) {
      return handleApiError(res, e, 'matching-job-postings start', { userId: req.user.sub });
    }
  }

  if (method === 'POST' || method === 'PUT') {
    try {
      const raw = await readJsonBody(req);
      if (typeof raw !== 'object' || raw === null) {
        return sendError(res, 400, 'Bad request', 'Invalid JSON body');
      }
      const body = raw as Record<string, unknown>;
      const jobId = getString(body.job_id) || getString(body.jobId);
      if (!jobId) return sendError(res, 400, 'Bad request', 'job_id is required');
      if (!(await jobInScope(req.user, jobId))) {
        return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
      }

      const rawSnapshot = body.job_snapshot ?? body.jobSnapshot;
      const requestType = normalizeJobPostingRequestType(body.request_type ?? body.requestType) ?? 'content';
      const isBox = jobId.startsWith(BOX_PREFIX);
      if (isBox && requestType !== 'content' && requestType !== 'scraping') return sendError(res, 400, 'Bad request', BOX_AUTOPOST_ONLY_PHONE_BOX);
      const screenSnapshot =
        rawSnapshot && typeof rawSnapshot === 'object' && !Array.isArray(rawSnapshot)
          ? (rawSnapshot as Record<string, unknown>)
          : null;
      /**
       * Scrap ของกล่องลอย (เจ้าของ 8 ธ.ค. 2569 "ใช้เลขกล่องแทนเลขใบขอ") — เลข `BOX-<BU>-<ประเภท>` แทนเลขใบขอ
       * ตำแหน่ง/จังหวัด/รายละเอียดจากประกาศล่าสุดของกล่อง (`boxScrapSnapshot`) · So Scraping หยิบด้วยเลขนี้แบบใบขอ
       */
      const boxKind = isBox && requestType === 'scraping' ? boxKindOf(jobId) : null;
      // BU ของใบสั่ง = BU ที่คนเลือกบนจอ · กล่องมีประกาศเปิดหลาย BU แล้วไม่ได้เลือก = ไม่เดาให้ (QA 12 ธ.ค. 2569 ข้อ 11)
      const pickedBu = (getString(body.bu) ?? '').trim().toUpperCase() || null;
      if (boxKind && !pickedBu && (await boxOpenBus(req.user, boxKind)).length > 1) {
        return sendError(res, 400, 'Bad request', BOX_SCRAP_PICK_BU);
      }
      const boxJob = boxKind ? await loadBoxJob(req.user, boxKind, pickedBu) : null;
      if (isBox && requestType === 'scraping' && !boxJob) return sendError(res, 404, 'Not found', BOX_NO_OPEN_POSTING);
      const boxScrapNo = boxJob ? boxRequestNo(boxJob.department_code, boxJob.standalone_kind) : null;
      if (boxJob && !boxScrapNo) return sendError(res, 400, 'Bad request', 'ประกาศของกล่องนี้ยังไม่มี BU — ย้าย BU ของประกาศก่อน');
      const jobSnapshot = boxJob ? boxScrapSnapshot(boxJob, screenSnapshot) : screenSnapshot;
      // ตรวจซ้ำฝั่ง server ด้วยกติกาเดียวกับจอ (So Scraping · 20 ต.ค. 2569) — ข้อความบอกว่าต้องทำอะไร
      const snapError = soSnapshotError(requestType, jobSnapshot);
      if (snapError) return sendError(res, 400, 'Bad request', boxJob ? snapError.replace('ใบขอนี้', 'ประกาศของกล่องนี้') : snapError);
      // ค่าที่เลือก (บัญชี · กลุ่ม · บัญชี Scrap) ต้องตรงกับ So Scraping ตอนกดส่ง — ดึงใหม่ ไม่ใช้ของที่จอถือไว้ (26 ต.ค. 2569)
      // Scrap ตรวจทุกครั้ง — ใส่ key แล้วต้องเลือกบัญชี JobThai/JobBKK (เอกสารรอบ 3: บังคับถ้าจะเริ่มงานเอง)
      const picksSomething = requestType === 'content' ? Array.isArray(jobSnapshot?.group_ids) : true;
      let options: Awaited<ReturnType<typeof fetchSoOptions>> | null = null;
      if (picksSomething) {
        try {
          options = await fetchSoOptions();
        } catch (e) {
          if (e instanceof SoOptionsError) return sendError(res, e.status, 'So Scraping', e.message);
          throw e;
        }
        const pickError = soPickError(options, requestType, jobSnapshot);
        if (pickError) return sendError(res, 400, 'Bad request', pickError);
        // Autopost: ลิงก์ในข้อความต้องเป็นของประกาศที่เปิดอยู่ของใบนี้
        if (requestType === 'content' && typeof jobSnapshot?.account_id === 'string') {
          const code = typeof jobSnapshot.link_code === 'string' ? jobSnapshot.link_code : '';
          if (!code || !(await linkCodeBelongsToJob(code, jobId))) {
            return sendError(res, 400, 'Bad request', 'ลิงก์สมัครไม่ใช่ของใบนี้หรือประกาศปิดไปแล้ว — เลือกลิงก์ใหม่');
          }
          // ลิงก์กลุ่มละอัน (2 พ.ย. 2569) — ครบทุกกลุ่ม และเป็นของประกาศที่เปิดอยู่ของใบนี้ทุกตัว
          const glError = soGroupLinksError(jobSnapshot);
          if (glError) return sendError(res, 400, 'Bad request', glError);
          if (Array.isArray(jobSnapshot.group_links)) {
            for (const gl of jobSnapshot.group_links as Array<{ link_code: string }>) {
              if (!(await linkCodeBelongsToJob(gl.link_code, jobId))) {
                return sendError(res, 400, 'Bad request', 'ลิงก์ของกลุ่มไม่ใช่ของใบนี้หรือประกาศปิดไปแล้ว — ปิดแล้วสั่งใหม่');
              }
            }
          }
        }
      }
      /**
       * บัญชีที่ติ๊กส่งผ่าน phone-box (18 พ.ย. 2569 "ไม่ปนไปกับ RM009") — สร้างใบเป็น in_progress (So Scraping หยิบแค่ pending)
       * แล้วยิงทีละกลุ่ม · ไม่เรียก So Scraping เริ่มงาน
       */
      if (requestType === 'content' && jobSnapshot && options) {
        const route = phoneBoxRouteFor(await listPhoneBoxRoutes(), typeof jobSnapshot.account_name === 'string' ? jobSnapshot.account_name : null);
        if (route) {
          const [baseUrl, key] = [(await getPhoneBoxKeyView()).base_url, await savedPhoneBoxKey()];
          if (!key) return sendError(res, 400, 'phone-box', 'ยังไม่ได้ใส่กุญแจ phone-box ที่ ตั้งค่า › เชื่อมระบบภายนอก');
          // ข้อความสั้น + คอมเมนต์ (8 ธ.ค. 2569) — phone-box ยังคอมเมนต์ไม่ได้ ส่งไปลิงก์สมัครจะหาย ⇒ ไม่รับ
          if (jobSnapshot.post_mode === 'short_comment' || jobSnapshot.post_mode === 'image_comment') {
            return sendError(res, 400, 'phone-box', 'phone-box ยังคอมเมนต์ใต้โพสต์ไม่ได้ — เลือกบัญชีที่ไม่ใช่ phone-box');
          }
          // รูป (8 ธ.ค. 2569) — phone-box ยังรับรูปไม่ได้ เคยส่งไปแค่ข้อความ รูปหายเงียบ ⇒ ไม่รับ จนกว่าทีม phone-box รับ image_url
          if (jobSnapshot.post_mode === 'caption_image' || jobSnapshot.post_mode === 'image_only' || jobSnapshot.post_mode === 'image_comment' || jobSnapshot.image_url) {
            return sendError(res, 400, 'phone-box', 'phone-box ยังแนบรูปไม่ได้ — เลือก "ไม่แนบรูป" หรือบัญชีที่ไม่ใช่ phone-box');
          }
          const posts = phoneBoxPostsOf(jobSnapshot, options.groups);
          if (posts.length === 0) return sendError(res, 400, 'Bad request', 'ไม่พบชื่อกลุ่มที่เลือก — ปิดแล้วเลือกกลุ่มใหม่');
          const item = await createJobPostingRequest({
            jobId,
            requestNo: getString(body.request_no) ?? getString(body.requestNo),
            requestType,
            reason: body.reason,
            userId: req.user.sub,
            userName: req.user.email,
            jobSnapshot: { ...jobSnapshot, sent_via: 'phone-box', phone_box_account_id: route.accountId },
            initialStatus: 'in_progress',
          });
          // ใบเดิมที่ยังค้าง (กันซ้ำระดับใบขอ) = ไม่ยิงซ้ำ
          if (item.status !== 'in_progress' || (item.job_snapshot as { sent_via?: unknown } | null)?.sent_via !== 'phone-box') {
            return res.status(200).json(item);
          }
          const results: PhoneBoxPostResult[] = [];
          for (const [i, p] of posts.entries()) {
            results.push(
              await sendPhoneBoxPost(baseUrl, key, { request_id: `jarvis-${item.id}-${i + 1}`, account_id: route.accountId, group_name: p.groupName, content: p.content }),
            );
          }
          // เก็บ id · request_id · status_url ของทุกกลุ่มไว้กับใบ — ตัวเฝ้าอ่านสถานะต่อทุก 60 วิ (2 ธ.ค. 2569)
          // ส่งไม่ถึง = send_failed พร้อมเหตุ (งานเก่าไล่จับคู่ด้วย request_id ได้ถ้าจริง ๆ ไปถึง)
          const sentAt = new Date().toISOString();
          await mergeJobPostingSnapshot(item.id, {
            phone_box_posts: results.map(
              (r): PhoneBoxTrackedPost =>
                r.ok
                  ? { post_id: r.postId, request_id: r.requestId, group_name: r.groupName, status_url: r.statusUrl ?? null, status: r.postStatus ?? null, reason: null, post_url: null, checked_at: sentAt, check_error: null }
                  : { post_id: null, request_id: r.requestId, group_name: r.groupName, status_url: null, status: 'send_failed', reason: r.message, post_url: null, checked_at: sentAt, check_error: null },
            ),
          });
          const sent = results.filter((r) => r.ok).length;
          const failed = results.filter((r) => !r.ok);
          const notes = [
            `ส่ง phone-box (${route.accountName}) รับเข้าคิว ${sent}/${results.length} กลุ่ม`,
            ...failed.map((f) => `ไม่สำเร็จ ${f.groupName}: ${phoneBoxReasonText(f.message)}`),
          ].join('\n');
          // 202 = รับเข้าคิว ใบยัง in_progress · ได้ลิงก์ค่อย posted / จบไม่ได้ลิงก์ = ตีกลับ (ตัวเฝ้า syncPhoneBoxOrderStatus)
          // กติกาเดียวกับ So Scraping (เจ้าของ 9 ธ.ค. 2569 · เดิม 17 พ.ย. นับโพสต์แล้วตั้งแต่ 202) · ส่งไม่ได้สักกลุ่ม = ไม่สำเร็จ (ไม่ลองซ้ำเอง)
          const done = (await updateJobPostingRequest(item.id, { status: sent > 0 ? 'in_progress' : 'rejected', notes })) ?? item;
          await auditFromAuthed(req, {
            action: 'job_posting_request.create',
            entityType: 'job_posting_request',
            entityId: item.id,
            after: { job_id: done.job_id, request_type: done.request_type, status: done.status, phone_box: results },
          });
          return res.status(200).json({ ...done, phone_box: { account: route.accountName, sent, total: results.length, results } });
        }
      }

      // กล่องลอย: Scrap ใช้เลขกล่อง · Autopost ที่ไม่ใช่บัญชี phone-box สั่งไม่ได้ (So Scraping ยังโพสต์ด้วยเลขใบขอ)
      if (isBox && !boxScrapNo) return sendError(res, 400, 'Bad request', BOX_AUTOPOST_ONLY_PHONE_BOX);
      const item = await createJobPostingRequest({
        jobId,
        requestNo: boxScrapNo ?? getString(body.request_no) ?? getString(body.requestNo),
        requestType,
        reason: body.reason,
        userId: req.user.sub,
        userName: req.user.email,
        jobSnapshot,
      });

      // เอกสารรอบ 3: บันทึกแล้วเรียกให้ So Scraping เริ่มงานทันที (ยังไม่ใส่ key = ข้าม So Scraping หยิบเองแบบเดิม)
      const soStart = await startSoRequest(item.request_no);
      /**
       * 🔴 อ่านแถวใหม่หลังสั่งเริ่ม (13 พ.ย. 2569 · LMO6911012) — So Scraping เปลี่ยนสถานะในฐานระหว่าง start (pending → in_progress
       * 0.3 วิหลังสร้าง) ตอบแถวตอนสร้างกลับไป = จอเห็น "ค้างอยู่" ทั้งที่เริ่มแล้ว · อ่านไม่เจอ = แถวตอนสร้าง (ไม่เดาสถานะเอง)
       */
      const fresh = (await getJobPostingRequestById(item.id)) ?? item;
      await auditFromAuthed(req, {
        action: 'job_posting_request.create',
        entityType: 'job_posting_request',
        entityId: item.id,
        after: { job_id: fresh.job_id, request_type: fresh.request_type, status: fresh.status, so_start: soStart },
      });

      return res.status(200).json({ ...fresh, so_start: soStart });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/is required|must be|invalid/i.test(message)) {
        return sendError(res, 400, 'Bad request', message);
      }
      return handleApiError(res, e, 'matching-job-postings POST', { userId: req.user.sub });
    }
  }

  if (method === 'PATCH') {
    try {
      const id = getQuery(req, 'id');
      if (!id.trim()) return sendError(res, 400, 'Bad request', 'id query is required');
      const raw = await readJsonBody(req);
      if (typeof raw !== 'object' || raw === null) {
        return sendError(res, 400, 'Bad request', 'Invalid JSON body');
      }
      const body = raw as Record<string, unknown>;

      // จำกัดตาม BU — กันแก้/ปิดคำขอโพสของใบขอแผนกอื่นด้วยการเดา id
      const existing = await getJobPostingRequestById(id);
      if (!existing) return sendError(res, 404, 'Not found', 'ไม่พบคำขอนี้');
      if (!(await jobInScope(req.user, existing.request_no || existing.job_id))) {
        return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
      }

      const item = await updateJobPostingRequest(id, {
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      });
      if (!item) return sendError(res, 404, 'Not found', 'ไม่พบคำขอนี้');

      await auditFromAuthed(req, {
        action: 'job_posting_request.update',
        entityType: 'job_posting_request',
        entityId: item.id,
        after: { status: item.status },
      });

      return res.status(200).json(item);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/is required|must be|invalid|nothing to update/i.test(message)) {
        return sendError(res, 400, 'Bad request', message);
      }
      return handleApiError(res, e, 'matching-job-postings PATCH', { userId: req.user.sub });
    }
  }

  return sendError(res, 405, 'Method not allowed');
}

export default withRbac(handler, 'matching-job-postings');

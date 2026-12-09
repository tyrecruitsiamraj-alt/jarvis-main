/**
 * /api/scrap-candidates — รายชื่อจาก Scrap (So Scraping) ของใบขอ (เจ้าของ 17 พ.ย. 2569 · ตรรกะ `api/_lib/scrapCandidates.ts`)
 * GET ?job=<job id หรือเลขใบขอ> → รายชื่อของใบนั้น (แท็บ Scrap ในหน้าใบขอ)
 * GET ?all=1                    → ทุกใบที่เห็นได้ (แท็บผู้สมัคร ▾ Scrap ของหน้างานสรรหา)
 * GET ?counts=1                 → ยอดต่อเลขใบขอ + โทรแล้ว (คอลัมน์ โทร/Scrap ของตารางใบขอ · 17 · 19 พ.ย. 2569)
 * POST { action: 'to_contact', job_id, candidate_ids } → สร้าง/ใช้ใบสมัครเดิม แล้วเก็บเข้าการติดต่อ (Lead) ของคนกด
 * POST { action: 'apply', job_id, candidate_ids }      → สร้าง/ใช้ใบสมัครเดิมอย่างเดียว คืน application_id
 *   (ขั้นแรกของ "ส่ง AI โทร" / "เก็บไปโทรเอง" บนแท็บ Scrap · 25 พ.ย. 2569) — ขั้นต่อไปคือ `/api/application-call-choice`
 * สิทธิ์ resource เดียวกับผู้สมัคร (`job-applications`) · ผู้ใช้ที่ล็อก BU เห็นเฉพาะใบขอใน BU ตัวเอง (`loadScopedJobIdSet`)
 * AI ไม่โทรเอง: ใบสร้างในชื่อ So Scraping + เป็น Lead — ตัวส่งอัตโนมัติข้ามทั้งสองแบบ
 * กล่องลอย (9 ธ.ค. 2569 · เลขกล่อง `BOX-<BU>-<ประเภท>` แทนเลขใบขอ) — ?job=standalone:<ประเภท> หรือเลขกล่อง
 *   สิทธิ์ = BU ของเลขกล่องอยู่ใน BU ที่เห็น · เก็บเข้ากล่อง = ใบผูกประกาศของกล่อง (`posting_id`) แบบเพิ่มคนเข้ากล่อง
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { staffEntryDepartment } from '../_lib/applicationScope.js';
import { staffEntryDepartmentFor } from '../_lib/applicationDepartment.js';
import { getSiamrajUnitRequestById, loadScopedJobIdSet } from '../_lib/siamrajUnitRequests.js';
import { isRequestClosedForApply, REQUEST_CLOSED_APPLY_MESSAGE } from '../_lib/requestClosedForApply.js';
import { attachAssignments } from './siamraj-unit-requests.js';
import { addScrapToContact, listScrapCalledCounts, listScrapCandidates, listScrapRequestNos, requestNoOfJobId, scrapJobIdOf } from '../_lib/scrapCandidates.js';
import { countScrapResults, SCRAP_TO_CONTACT_MAX } from '../../src/lib/scrapCandidates.js';
import { publicJobPositionLabel } from '../../src/lib/unitRequestDisplay.js';
import type { JobRequest } from '../../src/types/index.js';
import { boxKindOf, loadBoxJob } from '../_lib/boxJob.js';
import { viewerBuSet } from '../_lib/homeBuSql.js';
import { boxRequestNo, parseBoxRequestNo } from '../../src/lib/boxRequestNo.js';
import { SCRAP_BOX_NO_POSTING } from '../_lib/scrapCandidates.js';

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
const REQUEST_NO = /^[A-Za-z]{2,4}\d{7}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * job id หรือเลขใบขอเปล่า → เลขที่ So Scraping ใช้ (ใบขอจริงใน ERP · หรือเลขกล่องลอย)
 * การ์ดกล่อง `standalone:<ประเภท>` → เลขกล่องของ BU ที่ประกาศล่าสุดของกล่องอยู่ (ตัวเดียวกับตอนสั่ง Scrap)
 */
async function requestNoFrom(raw: string, user: AuthedReq['user']): Promise<string | null> {
  const s = raw.trim();
  if (REQUEST_NO.test(s)) return s.toUpperCase();
  const box = parseBoxRequestNo(s);
  if (box) return boxRequestNo(box.bu, box.kind);
  const kind = boxKindOf(s);
  if (kind) {
    const job = await loadBoxJob(user, kind);
    return job ? boxRequestNo(job.department_code, kind) : null;
  }
  return requestNoOfJobId(s);
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  try {
    const [scoped, buSet] = await Promise.all([loadScopedJobIdSet(req.user), viewerBuSet(req.user)]);
    const canSee = (requestNo: string) => {
      const box = parseBoxRequestNo(requestNo);
      if (box) return buSet === null || buSet.includes(box.bu);
      return !scoped || scoped.has(scrapJobIdOf(requestNo));
    };

    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      if (one(req.query?.counts) === '1') {
        const reqs = (await listScrapRequestNos()).filter((r) => canSee(r.request_no));
        const called = await listScrapCalledCounts(reqs.map((r) => r.request_no));
        return res.status(200).json({ counts: Object.fromEntries(reqs.map((r) => [r.request_no, r.total])), called });
      }
      if (one(req.query?.all) === '1') {
        const reqs = (await listScrapRequestNos()).filter((r) => canSee(r.request_no));
        const { rows, orders } = await listScrapCandidates(reqs.map((r) => r.request_no));
        return res.status(200).json({ requests: reqs, counts: countScrapResults(rows), rows, orders });
      }
      const requestNo = await requestNoFrom(String(one(req.query?.job) ?? ''), req.user);
      if (!requestNo) return res.status(200).json({ request_no: null, counts: countScrapResults([]), rows: [] });
      if (!canSee(requestNo)) return sendError(res, 403, 'Forbidden', 'ใบขอนี้อยู่นอก BU ของคุณ');
      const { rows, orders } = await listScrapCandidates([requestNo]);
      return res.status(200).json({ request_no: requestNo, counts: countScrapResults(rows), rows, orders });
    }

    if (method !== 'POST') {
      res.setHeader?.('Allow', 'GET, POST');
      return sendError(res, 405, 'Method not allowed');
    }
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    if (body.action !== 'to_contact' && body.action !== 'apply') return sendError(res, 400, 'bad_request', 'action ไม่ถูกต้อง');
    const mode = body.action === 'apply' ? 'apply' : 'lead';
    const requestNo = await requestNoFrom(String(body.job_id ?? ''), req.user);
    if (!requestNo) return sendError(res, 400, 'bad_request', 'ไม่พบใบขอ');
    const ids = [...new Set((Array.isArray(body.candidate_ids) ? body.candidate_ids : []).filter((x): x is string => typeof x === 'string' && UUID.test(x)))];
    if (ids.length === 0) return sendError(res, 400, 'bad_request', 'เลือกรายชื่ออย่างน้อย 1 คน');
    if (ids.length > SCRAP_TO_CONTACT_MAX) return sendError(res, 400, 'bad_request', `เก็บได้ครั้งละไม่เกิน ${SCRAP_TO_CONTACT_MAX} คน`);
    if (!canSee(requestNo)) return sendError(res, 403, 'Forbidden', 'ใบขอนี้อยู่นอก BU ของคุณ');

    const jobId = scrapJobIdOf(requestNo);
    const operator =
      (req.user as { full_name?: string; username?: string }).full_name || (req.user as { username?: string }).username || null;

    // กล่องลอย — ใบงานแทน = ประกาศล่าสุดของกล่องใน BU ของเลขกล่อง · ใบสมัครได้ BU ของประกาศ
    const box = parseBoxRequestNo(requestNo);
    if (box) {
      const boxJob = await loadBoxJob(req.user, box.kind, box.bu);
      if (!boxJob) return sendError(res, 404, 'not_found', SCRAP_BOX_NO_POSTING);
      const results = await addScrapToContact(
        { id: jobId, title: boxJob.box_label, unitName: null, recruiterName: null },
        requestNo,
        ids,
        { userId: req.user.sub, name: operator, departmentCode: box.bu },
        mode,
      );
      void auditFromAuthed(req, {
        action: mode === 'apply' ? 'scrap_candidates.apply' : 'scrap_candidates.to_contact',
        entityType: 'job',
        entityId: jobId,
        after: {
          request_no: requestNo,
          added: results.filter((r) => r.outcome === 'added').length,
          existing: results.filter((r) => r.outcome === 'existing').length,
          skipped: results.filter((r) => r.outcome === 'skipped').length,
        },
      }).catch(() => {});
      return res.status(200).json({ results });
    }

    if (await isRequestClosedForApply(jobId)) return sendError(res, 409, 'closed', REQUEST_CLOSED_APPLY_MESSAGE);
    const job = (await getSiamrajUnitRequestById(jobId, { mode: 'all' })) as JobRequest | null;
    if (!job || job.id !== jobId) return sendError(res, 404, 'not_found', `ไม่พบใบขอ ${requestNo} ที่ยังเปิดอยู่`);
    await attachAssignments([job]);
    const dept = await staffEntryDepartment(req.user);
    if (!dept.ok) return sendError(res, 403, 'Forbidden', 'บัญชีนี้ยังไม่ได้ตั้ง BU — ติดต่อผู้ดูแลระบบ');

    const results = await addScrapToContact(
      { id: job.id, title: publicJobPositionLabel(job), unitName: job.unit_name ?? null, recruiterName: job.recruiter_name ?? null },
      requestNo,
      ids,
      { userId: req.user.sub, name: operator, departmentCode: await staffEntryDepartmentFor(job.id, dept.code) },
      mode,
    );
    void auditFromAuthed(req, {
      action: mode === 'apply' ? 'scrap_candidates.apply' : 'scrap_candidates.to_contact',
      entityType: 'job',
      entityId: job.id,
      after: {
        added: results.filter((r) => r.outcome === 'added').length,
        existing: results.filter((r) => r.outcome === 'existing').length,
        skipped: results.filter((r) => r.outcome === 'skipped').length,
      },
    }).catch(() => {});
    return res.status(200).json({ results });
  } catch (e) {
    return handleApiError(res, e, 'scrap-candidates', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');

import { sendError, handleApiError, type ApiReq, type ApiRes } from '../../_lib/http.js';
import { rateLimitOrReject } from '../../_lib/rateLimit.js';
import { getPostingByLinkCode } from '../../_lib/recruitPostings.js';
import { logWarn } from '../../_lib/logger.js';
import { isSignedInViewer } from '../../_lib/auth.js';
import { getLinkedPublicJob } from './jobs.js';
import { isRequestClosedForApply } from '../../_lib/requestClosedForApply.js';
import { applyFieldsOfPosting } from '../../_lib/applyForms.js';
import { boxFormOfPosting } from '../../_lib/recruitPostingKinds.js';
import { boxFileQuestion } from '../../../src/lib/boxForm.js';
import { getApplyLineTargets, getBuLiffIds } from '../../_lib/buLineIds.js';
import { lineApplyTargetUrl } from '../../../src/lib/buLineIds.js';
import { integrationKeyStatus } from '../../_lib/integrationKeyAuth.js';
import { referralSourceOfChannel } from '../../../src/lib/referralChannel.js';
import { dbQuery } from '../../_lib/postgres.js';
import { tableInAppSchema } from '../../_lib/schema.js';
import { linkOwnerSql } from '../../_lib/recruitPostings.js';

function getQuery(req: ApiReq, key: string): string {
  const v = (req as { query?: Record<string, unknown> }).query?.[key];
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

/**
 * GET /api/public/apply-link?code=xxxx — เปิดลิงก์สมัครโดยไม่ต้องล็อกอิน
 *
 * คืนเฉพาะข้อมูลที่ผู้สมัครควรเห็น — ไม่ส่ง BU / ผู้สร้าง / ยอดใบสมัคร ออกไปหน้าสาธารณะ
 * `job` = ใบงานรูปเดียวกับการ์ดหน้า /apply (`getLinkedPublicJob`) · null = ใช้การ์ดประกาศ
 *
 * ═══ LINE OA (เจ้าของ 4 ธ.ค. 2569 "แค่เปลี่ยนจากไปหน้ากรอก เป็นไปหน้า แอดไลน์") ═══
 * - `lineOaUrl` = BU ของประกาศเปิดสวิตช์ไว้ (ตั้งค่า › แอดไลน์ประจำ BU) และยังรับสมัคร ⇒ หน้าลิงก์พาไปแชต OA แทนฟอร์ม
 * - บอท LINE เปิดรหัสด้วย `nohit=1` (ไม่นับคลิกซ้ำ) + `Authorization: Bearer <key line-bot>` ⇒ ได้ช่องเพิ่ม
 *   `channel` · `groupName` · `accountName` · `createdBy` (เฉพาะบอทที่มี key — หน้าสาธารณะไม่เห็นชื่อคน)
 */
export default async function handler(req: ApiReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET') return sendError(res, 405, 'Method not allowed');
  // บอท LINE ที่มี key ไม่ติดเพดานต่อ IP (ทุกคำขอมาจากเครื่องบอทเครื่องเดียว — เหมือนเส้นส่งใบสมัคร)
  const botKey = await integrationKeyStatus(req, 'line-bot');
  if (botKey === 'invalid') return sendError(res, 401, 'Unauthorized', 'key ไม่ถูกต้อง');
  if (botKey !== 'valid' && !rateLimitOrReject(req, res, 'public-apply-link', 60, 10 * 60 * 1000)) return;

  try {
    const code = getQuery(req, 'code');
    if (!code) return sendError(res, 400, 'Bad request', 'ต้องระบุ code');

    const noHit = getQuery(req, 'nohit') === '1';
    const found = await getPostingByLinkCode(code, { countHit: !isSignedInViewer(req) && !noHit });
    if (!found) return sendError(res, 404, 'Not found', 'ลิงก์นี้ใช้ไม่ได้แล้ว');

    const { posting, link } = found;
    // ใบขอใน ERP ปิดแล้ว = ปิดรับ แม้ประกาศยังไม่ได้กดปิด (19 ต.ค. 2569 · คนกรอกใบขอที่ปิดไปเป็นเดือน)
    const status = posting.status !== 'closed' && (await isRequestClosedForApply(posting.jobId)) ? 'closed' : posting.status;
    /**
     * ใบงานแบบการ์ดหน้า /apply (6 ต.ค. 2569 · เจ้าของ "มันต้องเห็นแบบหน้า apply สิ่") — ช่องสาธารณะชุดเดียวกับหน้ารวม
     * โหลดไม่ขึ้น/ไม่ผ่านด่าน = null ⇒ หน้าใช้การ์ดประกาศเดิม · ห้ามทำให้ลิงก์ล่ม (คนจริงกำลังจะสมัคร)
     */
    let job: Awaited<ReturnType<typeof getLinkedPublicJob>> | null = null;
    if (posting.jobId && status !== 'closed') {
      try {
        job = await getLinkedPublicJob(posting.jobId);
      } catch (e) {
        logWarn('public-apply-link: โหลดใบงานไม่ขึ้น', { error: e instanceof Error ? e.message : String(e) });
      }
    }
    // อ่านไม่ได้ = ฟอร์มมาตรฐาน — ห้ามทำให้ลิงก์ล่ม (คนจริงกำลังจะสมัคร)
    const applyFields = await applyFieldsOfPosting(posting.id).catch((e: unknown) => {
      logWarn('public-apply-link: อ่านฟอร์มไม่ขึ้น', { error: e instanceof Error ? e.message : String(e) });
      return [] as Awaited<ReturnType<typeof applyFieldsOfPosting>>;
    });
    // ฟอร์มของกล่อง แบบ Google Form (203 · 30 พ.ย. 2569) — มีคำถาม = ใช้แทนช่องเสริมของฟอร์มเดิม · อ่านไม่ได้ = ฟอร์มมาตรฐาน
    const box = await boxFormOfPosting(posting.id).catch(() => null);
    const boxQuestions = box?.questions ?? [];
    const fileQ = boxFileQuestion(boxQuestions);
    // BU ของประกาศเปิดสวิตช์ LINE ไว้ = พาไปแชต OA (ปิดรับแล้วไม่พา — หน้าเดิมบอกว่าปิดรับ) · อ่านไม่ได้ = ฟอร์มเดิม
    const lineTargets = status !== 'closed' && posting.departmentCode ? await getApplyLineTargets() : {};
    const postingBu = posting.departmentCode?.trim().toUpperCase() ?? '';
    const lineId = postingBu ? lineTargets[postingBu] : undefined;
    // ตั้ง LIFF ของ OA ไว้ = ลิงก์ LIFF ?code=รหัส (209 · เจ้าของ 8 ธ.ค. 2569 "แทน #code เดิม") · ไม่ตั้ง = แชตแบบเดิม
    const liffId = lineId ? (await getBuLiffIds())[postingBu] : undefined;
    const botFields = botKey === 'valid' ? await botLinkFields(link.id, posting.id, link.channelLabel) : {};
    /**
     * ผู้ติดต่อของลิงก์ไม่มีเบอร์ = ใช้เจ้าหน้าที่สรรหาของใบขอ (ชื่อ + เบอร์คู่กัน) — เจ้าของ 8 ธ.ค. 2569 "การ์ดมันไม่ได้ส่งเบอร์ไปด้วย"
     * การ์ดบอท LINE อ่านสองช่องนี้ · ลิงก์ที่ใส่เบอร์ไว้ตอน Gen link ใช้ของเดิม
     */
    const recruiter = job && typeof job === 'object' ? (job as { recruiter_contact?: { name?: string; phone?: string } }).recruiter_contact : undefined;
    const useRecruiter = !posting.contactPhone?.trim() && !!recruiter?.phone?.trim();
    const contactName = useRecruiter ? recruiter?.name?.trim() || posting.contactName : posting.contactName;
    const contactPhone = useRecruiter ? recruiter!.phone!.trim() : posting.contactPhone;
    return res.status(200).json({
      ...botFields,
      lineOaUrl: lineId ? lineApplyTargetUrl(lineId, liffId, link.code) : null,
      job,
      postingId: posting.id,
      linkId: link.id,
      jobId: posting.jobId,
      title: posting.title,
      detail: posting.detail,
      locationText: posting.locationText,
      salaryText: posting.salaryText,
      contactName,
      contactPhone,
      status,
      channelLabel: link.channelLabel,
      // ฟอร์มมีช่องแนบเอกสาร — เลือกตอน Gen link (เจ้าของ 23 พ.ย. 2569 "ต้องมีให้เลือกตอน Gen ว่าแนบเอกสารไหม")
      // หรือฟอร์มของลิงก์ติ๊ก "แนบเอกสาร" (เจ้าของ 30 พ.ย. 2569 · ลิงก์เดิมที่ใช้ฟอร์มนั้นได้ช่องแนบทันที) · ค่าเก่า/ไม่เลือก = ไม่มีช่อง
      // LBA มีช่องแนบเอกสารทุกลิงก์ ไม่บังคับแนบ (เจ้าของ 8 ธ.ค. 2569 "lba ก็ให้เลือกแนบเอกสารได้ด้วย") · ลิงก์ที่โพสต์ไปแล้วได้ทันที
      attachDocuments:
        boxQuestions.length > 0
          ? !!fileQ
          : posting.formType === 'global' || applyFields.includes('attachment') || ALWAYS_ATTACH_DOC_BUS.has(postingBu),
      // ช่องเสริมของฟอร์มที่เลือกตอน Gen link (27 พ.ย. 2569 · `applyForms.ts`) · [] = ฟอร์มมาตรฐาน · กล่องมีคำถามเอง = ไม่ใช้
      applyFields: boxQuestions.length > 0 ? [] : applyFields,
      boxQuestions,
    });
  } catch (e) {
    return handleApiError(res, e, 'public-apply-link');
  }
}

/** BU ที่ฟอร์มสมัครมีช่องแนบเอกสารเสมอ (ไม่บังคับ) — เจ้าของ 8 ธ.ค. 2569 */
const ALWAYS_ATTACH_DOC_BUS = new Set(['LBA']);

/**
 * ช่องที่ทีมบอทขอ (4 ธ.ค. 2569) — ส่งเฉพาะคำขอที่มี key line-bot
 * channelLabel ของลิงก์กลุ่ม = "Facebook · Facebook Group · <ชื่อกลุ่ม>" ⇒ ท่อนสุดท้ายคือชื่อกลุ่ม
 * คนสร้าง = คนกด Gen link (`linkOwnerSql` ตัวเดียวกับคนนำเข้า)
 */
async function botLinkFields(linkId: string, postingId: string, channelLabel: string | null) {
  const parts = (channelLabel ?? '').split('·').map((s) => s.trim()).filter(Boolean);
  const { rows } = await dbQuery<{ user_id: string | null; name: string | null; fb_group_id: string | null }>(
    `select lk.created_by_user_id::text as user_id, ${linkOwnerSql('lk.id', 'lk.posting_id')} as name, lk.fb_group_id
       from ${tableInAppSchema('recruit_posting_links')} lk where lk.id = $1`,
    [linkId],
  ).catch(() => ({ rows: [] as Array<{ user_id: string | null; name: string | null; fb_group_id: string | null }> }));
  const r = rows[0];
  return {
    channel: referralSourceOfChannel(channelLabel) ?? null,
    groupName: r?.fb_group_id && parts.length >= 3 ? parts[parts.length - 1] : null,
    accountName: parts.length >= 2 ? parts[1] : null,
    createdBy: r?.name ? { id: r.user_id ?? null, name: r.name } : null,
    postingId,
  };
}

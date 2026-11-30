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
 */
export default async function handler(req: ApiReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET') return sendError(res, 405, 'Method not allowed');
  if (!rateLimitOrReject(req, res, 'public-apply-link', 60, 10 * 60 * 1000)) return;

  try {
    const code = getQuery(req, 'code');
    if (!code) return sendError(res, 400, 'Bad request', 'ต้องระบุ code');

    const found = await getPostingByLinkCode(code, { countHit: !isSignedInViewer(req) });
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
    return res.status(200).json({
      job,
      postingId: posting.id,
      linkId: link.id,
      jobId: posting.jobId,
      title: posting.title,
      detail: posting.detail,
      locationText: posting.locationText,
      salaryText: posting.salaryText,
      contactName: posting.contactName,
      contactPhone: posting.contactPhone,
      status,
      channelLabel: link.channelLabel,
      // ฟอร์มมีช่องแนบเอกสาร — เลือกตอน Gen link (เจ้าของ 23 พ.ย. 2569 "ต้องมีให้เลือกตอน Gen ว่าแนบเอกสารไหม")
      // หรือฟอร์มของลิงก์ติ๊ก "แนบเอกสาร" (เจ้าของ 30 พ.ย. 2569 · ลิงก์เดิมที่ใช้ฟอร์มนั้นได้ช่องแนบทันที) · ค่าเก่า/ไม่เลือก = ไม่มีช่อง
      attachDocuments: boxQuestions.length > 0 ? !!fileQ : posting.formType === 'global' || applyFields.includes('attachment'),
      // ช่องเสริมของฟอร์มที่เลือกตอน Gen link (27 พ.ย. 2569 · `applyForms.ts`) · [] = ฟอร์มมาตรฐาน · กล่องมีคำถามเอง = ไม่ใช้
      applyFields: boxQuestions.length > 0 ? [] : applyFields,
      boxQuestions,
    });
  } catch (e) {
    return handleApiError(res, e, 'public-apply-link');
  }
}

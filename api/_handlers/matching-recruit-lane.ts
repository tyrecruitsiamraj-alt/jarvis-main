/**
 * เลนสรรหา — "หาคนเพิ่ม + ส่ง AI โทร" ข้าม 3 แหล่ง (R2b · เจ้าของเคาะ 16 ส.ค. 2569)
 *
 * GET /api/matching/recruit-lane?jobId=...&send=1
 *   - ค้นคนที่ **ยังไม่สมัคร** จาก iRecruit + ฐานใหม่ So Recruit + ถัง Checklist
 *   - `send=1` → ส่งเขียว+เหลืองเข้าคิว Lumos ทันที ไม่ต้องอนุมัติ (นิยามเลนสรรหา)
 *   - ไม่ใส่ `send` = ค้นดูเฉย ๆ (ไม่แตะคิว)
 *
 * ⚠️ แยก resource จาก `matching-irecruit-candidates` ตั้งใจ — เตรียมไว้ให้ A4
 * แยกสิทธิ์ทีมสรรหา/คัดสรรได้โดยไม่ต้องรื้อ route
 */
import {
  withRbac,
  sendError,
  handleApiError,
  type ApiRes,
  type AuthedReq,
} from '../_lib/http.js';
import { getSiamrajUnitRequestById } from '../_lib/siamrajUnitRequests.js';
import { loadMatchingBuScope } from '../_lib/departmentScope.js';
import { AI_NOT_CONFIGURED_MESSAGE, isAiConfigured } from '../_lib/aiClient.js';
import { matchRecruitLaneCandidatesForJob } from '../_lib/recruitLaneMatcher.js';
import { matchBlockedText, matchBlockersOf } from '../../src/lib/matchProximity.js';
import { enqueueLumosInterviewForRecruitLane } from '../_lib/lumosDispatch.js';
import { boxKindOf, loadBoxJob } from '../_lib/boxJob.js';
import { LANE_WAIT_MS, laneSearch, settleWithin } from '../_lib/recruitLaneSearchJobs.js';

export const BOX_LANE_NO_SEND = 'กล่องลอยค้นดูได้อย่างเดียว — เลือกคนแล้วกดเข้ากล่อง AI จะโทรทักทายให้';
export const BOX_LANE_NO_PLACE = 'ประกาศของกล่องนี้ยังไม่มีจังหวัด — ใส่จังหวัดตอน Gen link ก่อน';

function getQuery(req: AuthedReq, key: string): string {
  const v = req.query?.[key];
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();

  try {
    // 🔴 สั่ง AI โทร (send=1) ต้องเป็น POST เท่านั้น (ตรวจทั้งระบบ 10 พ.ย. 2569) — เดิม GET ก็สั่งได้
    // แค่เปิดลิงก์ที่มีคนส่งมาก็โทรหาผู้สมัครจริง · บทบาทอ่านอย่างเดียวผ่านด่าน (ด่านกันแค่การเขียน)
    if (method !== 'GET' && method !== 'POST') {
      return sendError(res, 405, 'Method not allowed', 'Read-only recruit-lane matching');
    }
    const wantsSend = getQuery(req, 'send') === '1';
    if (wantsSend && method !== 'POST') {
      return sendError(res, 405, 'Method not allowed', 'สั่งให้ AI โทรต้องกดปุ่มส่ง (POST)');
    }
    // ⚠️ ไม่บังคับ iRecruit config เหมือนเลนคัดสรร — เลนนี้มี 3 แหล่ง
    // iRecruit ล่ม/ไม่ได้ตั้งค่า ต้องยังค้นจากฐานใหม่ + Checklist ได้ (ธงบอกอยู่ใน sources[])
    if (!(await isAiConfigured('recruit_lane'))) {
      return sendError(res, 503, 'Service unavailable', AI_NOT_CONFIGURED_MESSAGE);
    }

    const jobId = getQuery(req, 'jobId') || getQuery(req, 'job_id');
    if (!jobId.trim()) {
      return sendError(res, 400, 'Bad request', 'jobId is required');
    }

    /**
     * กล่องลอย (เจ้าของ 8 ธ.ค. 2569 Choice "ทำ" + "ก็ส่งให้โทรแบบ ทักทายไง") — ค้นดูอย่างเดียว ไม่ส่งคิวสัมภาษณ์
     * คนที่เลือกเข้ากล่องผ่านการนำเข้า (`job-applications-import` rows) แล้วตัวส่งอัตโนมัติโทรบททักทายเอง
     * ใบงานแทน = ประกาศล่าสุดของกล่อง (`boxJob.ts`) · ต้องมีจังหวัด (ใช้วัดระยะคน) · อายุ/เพศ/รายได้ไม่มีในกล่อง = ไม่กัน
     */
    const boxKind = boxKindOf(jobId);
    if (boxKind && wantsSend) {
      return sendError(res, 400, 'Bad request', BOX_LANE_NO_SEND);
    }
    // จำกัดตามแผนก — ห้ามอ้าง jobId ข้ามแผนกเพื่อดึงกองผู้สมัครของใบขออื่น
    const job = boxKind ? await loadBoxJob(req.user, boxKind) : await getSiamrajUnitRequestById(jobId, await loadMatchingBuScope(req.user));
    if (!job) {
      return sendError(res, 404, 'Not found', boxKind ? 'กล่องนี้ไม่มีประกาศที่เปิดอยู่ใน BU ของคุณ' : 'ไม่พบใบขอ ERP');
    }

    // 🔴 ใบขอ ERP ไม่ครบ = ไม่ค้น ไม่ส่งโทร — กติกาเดียวกับจับคู่หลัก (26 พ.ย. 2569) · กล่องลอยกันเฉพาะไม่มีจังหวัด
    const blockers = matchBlockersOf(job as Record<string, unknown>);
    if (boxKind && blockers.includes('place')) {
      return sendError(res, 422, 'Unprocessable', BOX_LANE_NO_PLACE);
    }
    const blockedText = boxKind ? null : matchBlockedText(blockers);
    if (blockedText) {
      return sendError(res, 422, 'Unprocessable', blockedText);
    }

    // AI จัดอันดับนานเกิน 60 วิที่ nginx ตัด (8 ธ.ค. 2569) — ค้นต่อเบื้องหลัง ตอบ 202 ให้หน้าเว็บถามซ้ำ
    // ส่ง AI โทร (send) ทำเฉพาะคำขอที่ได้ผลแล้วเท่านั้น · คำขอที่ตอบ 202 ไม่แตะคิว
    const owner = getQuery(req, 'owner') || undefined;
    const refresh = getQuery(req, 'refresh') === '1';
    // กล่องลอย: jobId `standalone:<kind>` เหมือนกันทุก BU แต่ใบงานแทน = ประกาศล่าสุดใน BU ของคนกด
    // ⇒ จำผลแยกตามเลขประกาศ ไม่งั้นคน BU อื่นได้ผลค้นของคนแรกไป 10 นาที (QA 12 ธ.ค. 2569 ข้อ 2)
    const cacheKey = boxKind ? `${jobId}#${String((job as Record<string, unknown>).posting_id ?? '')}` : jobId;
    const search = laneSearch(
      `${cacheKey}|${owner ?? ''}`,
      () => matchRecruitLaneCandidatesForJob(jobId, job as Record<string, unknown>, { owner, refresh, cacheKey }),
      { refresh },
    );
    const settled = await settleWithin(search, LANE_WAIT_MS);
    if (settled.pending) {
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(202).json({ pending: true });
    }
    const result = settled.value;

    const dispatch =
      wantsSend
        ? await enqueueLumosInterviewForRecruitLane(job as Record<string, unknown>, result, { pace: true })
        : null;

    res.setHeader?.('Cache-Control', 'no-store');
    return res.status(200).json({ ...result, dispatch });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (/เชื่อมต่อ Ollama|ตั้งค่า OLLAMA|ไม่พบโมเดล|ตอบกลับว่าง|ใช้เวลานานเกินไป/i.test(message)) {
      return sendError(res, 503, 'Service unavailable', message);
    }
    return handleApiError(res, e, 'matching-recruit-lane');
  }
}

export default withRbac(handler, 'matching-recruit-lane');

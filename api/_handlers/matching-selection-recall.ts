/**
 * เลนคัดสรร — เส้น "ชวนกลับ" ที่วิ่งขนานกับใบสมัครใหม่ (เจ้าของสั่ง 16 ส.ค. 2569)
 *
 * GET /api/matching/selection-recall?jobId=...&send=1
 *   - ค้นจาก **กองคนที่เคยตอบไม่สนใจงานอื่น** (สมัครกับเราแล้ว ไม่ต้องเก็บใบใหม่)
 *   - `send=1` → ส่งเขียว+เหลืองเข้าคิว Lumos ทันที ("อันที่ AI หามาก็โทรไปเลย")
 *
 * ⚠️ คนละเส้นกับ `/api/matching/recruit-lane` (เลนสรรหา = คนยังไม่สมัคร) โดยตั้งใจ —
 * กองคนละกอง สิทธิ์แยกกันได้ และเลิกเส้นไหนก็ไม่กระทบอีกเส้น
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
import { matchDeclinedApplicantsForJob } from '../_lib/selectionRecallMatcher.js';
import { enqueueLumosInterviewForRecall } from '../_lib/lumosDispatch.js';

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
      return sendError(res, 405, 'Method not allowed', 'Read-only selection recall');
    }
    const wantsSend = getQuery(req, 'send') === '1';
    if (wantsSend && method !== 'POST') {
      return sendError(res, 405, 'Method not allowed', 'สั่งให้ AI โทรต้องกดปุ่มส่ง (POST)');
    }
    if (!(await isAiConfigured('selection_recall'))) {
      return sendError(res, 503, 'Service unavailable', AI_NOT_CONFIGURED_MESSAGE);
    }

    const jobId = getQuery(req, 'jobId') || getQuery(req, 'job_id');
    if (!jobId.trim()) return sendError(res, 400, 'Bad request', 'jobId is required');

    // จำกัดตามแผนกเหมือนเส้นอื่น — ห้ามอ้าง jobId ข้ามแผนกเพื่อดึงรายชื่อ
    const job = await getSiamrajUnitRequestById(jobId, await loadMatchingBuScope(req.user));
    if (!job) return sendError(res, 404, 'Not found', 'ไม่พบใบขอ ERP');

    const result = await matchDeclinedApplicantsForJob(jobId, job as Record<string, unknown>, {
      refresh: getQuery(req, 'refresh') === '1',
    });

    /**
     * `refs=a,b,c` — ส่งเฉพาะคนที่ **ติ๊กเลือก** (Phase 5.12 · เจ้าของสั่งให้มี checkbox
     * รายคน/ทั้งหมด) · ไม่ส่ง refs = ส่งทั้งชุดเหมือนเดิม (พฤติกรรมเดิมไม่เปลี่ยน)
     * 🔴 กรองจาก `result.matches` ที่ AI คิดมาเท่านั้น — client ยัด ref อื่นเข้ามาไม่ได้
     */
    const wanted = new Set(
      getQuery(req, 'refs')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    const toSend =
      wanted.size > 0 ? { ...result, matches: result.matches.filter((m) => wanted.has(m.ref)) } : result;

    const dispatch =
      wantsSend
        ? await enqueueLumosInterviewForRecall(job as Record<string, unknown>, toSend, { pace: true })
        : null;

    res.setHeader?.('Cache-Control', 'no-store');
    return res.status(200).json({ ...result, dispatch });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (/เชื่อมต่อ Ollama|ตั้งค่า OLLAMA|ไม่พบโมเดล|ตอบกลับว่าง|ใช้เวลานานเกินไป/i.test(message)) {
      return sendError(res, 503, 'Service unavailable', message);
    }
    return handleApiError(res, e, 'matching-selection-recall');
  }
}

export default withRbac(handler, 'matching-selection-recall');

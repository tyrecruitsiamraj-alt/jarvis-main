/**
 * ═══ GET/PUT /api/bu-line-ids — แอดไลน์ประจำ BU ในข้อความประกาศ (เจ้าของ 13 พ.ย. 2569) ═══
 * - GET: ทุก BU ที่ตั้งไว้ `{ ids: { LBD: '@xxx' } }` (คนทำประกาศต้องอ่านได้ — ร่างข้อความใช้)
 * - PUT (admin): `{ bu, lineId }` · lineId ว่าง = ลบ · จดบันทึกการใช้งานทุกครั้ง
 * - PUT (admin): `{ bu, applyViaLine }` — ลิงก์สมัครของ BU นี้พาไปแชต LINE แทนหน้ากรอก (207 · 4 ธ.ค. 2569)
 * - PUT (admin): `{ bu, liffId }` — ลิงก์สมัครพาไป LIFF ของ OA แทนแชต (209 · 8 ธ.ค. 2569) · ว่าง = ลบ
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { getApplyLineTargets, getBuLiffIds, getBuLineIds, setApplyViaLine, setBuLiffId, setBuLineId } from '../_lib/buLineIds.js';
import { isLineBu, normalizeLiffId, normalizeLineId } from '../../src/lib/buLineIds.js';

/** ID LINE ทุก BU + BU ที่เปิดลิงก์สมัครพาไปแชต LINE */
async function idsPayload() {
  const [ids, targets, liffIds] = await Promise.all([getBuLineIds(), getApplyLineTargets(), getBuLiffIds()]);
  return { ids, applyViaLine: Object.fromEntries(Object.keys(targets).map((bu) => [bu, true])), liffIds };
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  try {
    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(200).json(await idsPayload());
    }
    if (method === 'PUT') {
      if (req.user?.role !== 'admin') return sendError(res, 403, 'Forbidden', 'เฉพาะผู้ดูแลระบบที่แก้ได้');
      const body = (await readJsonBody(req)) as { bu?: unknown; lineId?: unknown; applyViaLine?: unknown; liffId?: unknown } | null;
      const bu = typeof body?.bu === 'string' ? body.bu.trim().toUpperCase() : '';
      if (!isLineBu(bu)) return sendError(res, 400, 'Bad request', 'ไม่รู้จัก BU นี้');
      if (typeof body?.applyViaLine === 'boolean') {
        const before = Boolean((await getApplyLineTargets())[bu]);
        if (!(await setApplyViaLine(bu, body.applyViaLine))) return sendError(res, 400, 'Bad request', 'ตั้ง ID LINE ของ BU นี้ก่อน');
        await auditFromAuthed(req, { action: 'bu-line-id.apply-via-line', entityType: 'bu_line_ids', entityId: bu, before: { applyViaLine: before }, after: { applyViaLine: body.applyViaLine } });
        return res.status(200).json(await idsPayload());
      }
      if (body && 'liffId' in body) {
        const liffId = normalizeLiffId(body.liffId);
        if (liffId === 'invalid') return sendError(res, 400, 'Bad request', 'LIFF ID ต้องเป็นแบบ 2013049913-QJlRtz7Z');
        const before = (await getBuLiffIds())[bu] ?? null;
        if (!(await setBuLiffId(bu, liffId))) return sendError(res, 400, 'Bad request', 'ตั้ง ID LINE ของ BU นี้ก่อน');
        await auditFromAuthed(req, { action: 'bu-line-id.liff', entityType: 'bu_line_ids', entityId: bu, before: { liffId: before }, after: { liffId } });
        return res.status(200).json(await idsPayload());
      }
      const lineId = normalizeLineId(body?.lineId);
      if (lineId === 'invalid') return sendError(res, 400, 'Bad request', 'ID LINE ใช้ได้แค่ตัวอังกฤษ ตัวเลข . _ - และ @ หน้าสุด');
      const before = (await getBuLineIds())[bu] ?? null;
      await setBuLineId(bu, lineId, req.user?.email ?? null);
      await auditFromAuthed(req, { action: 'bu-line-id.update', entityType: 'bu_line_ids', entityId: bu, before: { lineId: before }, after: { lineId } });
      return res.status(200).json(await idsPayload());
    }
    res.setHeader?.('Allow', 'GET, PUT');
    return sendError(res, 405, 'Method not allowed');
  } catch (e) {
    return handleApiError(res, e, 'bu-line-ids', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');

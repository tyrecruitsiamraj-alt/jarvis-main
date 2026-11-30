/**
 * ═══ GET/PUT /api/ai-age-policy — อายุที่ AI ไม่โทร แยกตาม BU (เจ้าของ 30 พ.ย. 2569) ═══
 * > *"ปรับเรื่องอายุที่จะไม่ส่งโทรหน่อย ขอหน้าตั้งค่าหน่อย"* · Choice "แยกตาม BU"
 * - GET: ค่าที่ใช้อยู่ (หน้าเว็บโหลดตอนเปิด ให้กล่อง "อายุเกิน" ใช้เลขเดียวกับตัวส่ง AI)
 * - PUT (admin): `{ fallback, byBu: { LBD, LBA, LM, DS, SN } }` · ว่าง = ไม่กันตามอายุ · นอก 15–99 = แจ้งกลับ · จดบันทึกการใช้งาน
 * ความหมายอยู่ `src/lib/aiAgePolicy.ts` ที่เดียว · เก็บ app_ai_age_policy (204) · สิทธิ์ชุดเดียวกับโทรซ้ำ (staff อ่าน · admin แก้)
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { loadAiAgePolicy, saveAiAgePolicy } from '../_lib/aiAgePolicyStore.js';
import { AI_AGE_BUS } from '../../src/lib/aiAgePolicy.js';

const okAge = (v: unknown) => v === null || v === '' || (Number.isInteger(Number(v)) && Number(v) >= 15 && Number(v) <= 99);

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  try {
    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(200).json({ policy: await loadAiAgePolicy() });
    }
    if (method === 'PUT') {
      if (req.user?.role !== 'admin') return sendError(res, 403, 'Forbidden', 'เฉพาะผู้ดูแลระบบที่แก้ได้');
      const raw = await readJsonBody(req);
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return sendError(res, 400, 'Bad request', 'ข้อมูลไม่ถูกต้อง');
      const body = raw as { fallback?: unknown; byBu?: Record<string, unknown> };
      const by = body.byBu && typeof body.byBu === 'object' ? body.byBu : {};
      for (const b of AI_AGE_BUS) if (b in by && !okAge(by[b])) return sendError(res, 400, 'Bad request', `อายุของ ${b} ต้องเป็น 15–99 หรือเว้นว่าง`);
      if ('fallback' in body && !okAge(body.fallback)) return sendError(res, 400, 'Bad request', 'อายุของใบที่ไม่รู้ BU ต้องเป็น 15–99 หรือเว้นว่าง');
      const before = await loadAiAgePolicy();
      const saved = await saveAiAgePolicy(
        { fallback: 'fallback' in body ? body.fallback : before.fallback, byBu: { ...before.byBu, ...by } },
        req.user?.email ?? null,
      );
      await auditFromAuthed(req, { action: 'ai-age-policy.update', entityType: 'app_ai_age_policy', entityId: 'default', before, after: saved });
      return res.status(200).json({ policy: saved });
    }
    res.setHeader?.('Allow', 'GET, PUT');
    return sendError(res, 405, 'Method not allowed');
  } catch (e) {
    return handleApiError(res, e, 'ai-age-policy', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'call-followup-policy');

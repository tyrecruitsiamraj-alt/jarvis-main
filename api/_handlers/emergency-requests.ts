/**
 * /api/emergency-requests — ใบลาออกฉุกเฉินที่ทีมคีย์เอง (เจ้าของ 4 ธ.ค. 2569 · migration 206 · ตรรกะ `api/_lib/emergencyRequests.ts`)
 * GET   ?site=<รหัสไซต์>                → { site } ชื่อหน่วยงาน · BU · ที่ทำงานจากใบขอล่าสุด (อ่าน ERP) · ไม่พบ = 404
 * GET   ?no=EMG-0001                    → { job } ใบเดียว (รวมที่ปิดแล้ว)
 * POST  { site_code, position, headcount, required_date, work_place, gender, age_min, age_max, income, license, ... }
 *                                       → { job } สร้างใบ (ช่องที่ตัวจับคู่/AI ต้องใช้บังคับกรอก)
 * PATCH { no, ...ช่องเดิม }              → แก้ใบที่ยังเปิด
 * PATCH { no, close: true }             → ปิดใบ (ไม่ลบแถว)
 * PATCH { no, link_to: 'siamraj-sql:…' } → ผูกกับใบจริงที่ระบบเสนอ (ตรงหลายใบ · ขั้น 2 `emergencyLink.ts`) · ผู้สมัคร/ผลติดต่อ/ประกาศย้ายไปใบจริง
 * ทุกการเปลี่ยนจด audit_logs · ใบนอกแผนกของผู้ใช้ = 403
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { jobAllowedByDepartmentScope, loadMatchingBuScope } from '../_lib/departmentScope.js';
import {
  closeEmergencyRequest,
  createEmergencyRequest,
  emergencyNoOf,
  getEmergencyRow,
  lookupEmergencySite,
  mapEmergencyRow,
  parseEmergencyInput,
  updateEmergencyRequest,
} from '../_lib/emergencyRequests.js';
import { linkEmergencyRequest } from '../_lib/emergencyLink.js';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const q = (req: AuthedReq, k: string): string => {
  const v = (req.query as Record<string, unknown> | undefined)?.[k];
  return typeof v === 'string' ? v.trim() : Array.isArray(v) && typeof v[0] === 'string' ? v[0].trim() : '';
};

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  try {
    const scope = await loadMatchingBuScope(req.user);
    const inScope = (departmentCode: string | null) => jobAllowedByDepartmentScope({ department_code: departmentCode }, scope);

    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      const site = q(req, 'site');
      if (site) {
        const found = await lookupEmergencySite(site);
        if (!found) return sendError(res, 404, 'Not found', 'ไม่พบรหัสไซต์นี้ใน ERP');
        if (!inScope(found.departmentCode)) return sendError(res, 403, 'Forbidden', 'ไซต์นี้อยู่นอก BU ของคุณ');
        return res.status(200).json({ site: found });
      }
      const no = emergencyNoOf(q(req, 'no'));
      if (!no) return sendError(res, 400, 'Bad request', 'ต้องระบุ site หรือ no');
      const row = await getEmergencyRow(no);
      if (!row || !inScope(row.department_code)) return sendError(res, 404, 'Not found', 'ไม่พบใบนี้');
      return res.status(200).json({ job: mapEmergencyRow(row) });
    }

    const body = await readJsonBody(req);
    if (!isObj(body)) return sendError(res, 400, 'Bad request', 'Invalid JSON body');
    const actor = { id: req.user.sub, name: req.user.email || null };

    if (method === 'PATCH' && typeof body.link_to === 'string') {
      const no = emergencyNoOf(typeof body.no === 'string' ? body.no : '');
      const cur = no ? await getEmergencyRow(no) : null;
      if (!no || !cur || !inScope(cur.department_code)) return sendError(res, 404, 'Not found', 'ไม่พบใบนี้');
      // เลือกได้เฉพาะใบที่ระบบเสนอไว้ (ไซต์+ตำแหน่งตรง) — กันผูกผิดใบด้วยการยิงเลขอื่นมา
      const target = (cur.link_candidates ?? []).find((c) => c.id === body.link_to);
      if (!target) return sendError(res, 400, 'Bad request', 'ใบนี้ไม่อยู่ในรายการที่ตรงกัน');
      const done = await linkEmergencyRequest(no, target, actor.name ?? actor.id);
      if (!done) return sendError(res, 409, 'Conflict', 'ใบนี้ปิดหรือผูกไปแล้ว');
      const moved = Object.fromEntries(Object.entries(done.moved).map(([k, v]) => [k, v.length]));
      await auditFromAuthed(req, { action: 'emergency_request.link', entityType: 'emergency_request', entityId: cur.id, before: { status: cur.status }, after: { linked_job_id: target.id, moved } });
      return res.status(200).json({ linkedJobId: target.id, moved });
    }

    if (method === 'PATCH' && body.close === true) {
      const no = emergencyNoOf(typeof body.no === 'string' ? body.no : '');
      const cur = no ? await getEmergencyRow(no) : null;
      if (!no || !cur || !inScope(cur.department_code)) return sendError(res, 404, 'Not found', 'ไม่พบใบนี้');
      const closed = await closeEmergencyRequest(no, actor.id);
      if (!closed) return sendError(res, 409, 'Conflict', 'ใบนี้ปิดไปแล้ว');
      await auditFromAuthed(req, { action: 'emergency_request.close', entityType: 'emergency_request', entityId: closed.id, before: cur, after: closed });
      return res.status(200).json({ job: mapEmergencyRow(closed) });
    }

    if (method !== 'POST' && method !== 'PATCH') {
      res.setHeader?.('Allow', 'GET, POST, PATCH');
      return sendError(res, 405, 'Method not allowed', 'GET / POST / PATCH เท่านั้น');
    }

    const parsed = parseEmergencyInput(body);
    if (!parsed.ok) return sendError(res, 400, 'Bad request', `กรอกให้ครบ: ${parsed.missing.join(' · ')}`, { fields: parsed.missing });
    // ชื่อหน่วยงาน/BU มาจาก ERP เสมอ (ห้ามเชื่อค่าที่หน้าเว็บส่งมา — BU ตัดสินว่าใบเป็นของทีมไหน)
    const site = await lookupEmergencySite(parsed.value.site_code);
    if (!site) return sendError(res, 400, 'Bad request', 'ไม่พบรหัสไซต์นี้ใน ERP', { fields: ['รหัสไซต์'] });
    if (!inScope(site.departmentCode)) return sendError(res, 403, 'Forbidden', 'ไซต์นี้อยู่นอก BU ของคุณ');
    const input = { ...parsed.value, site_code: site.siteCode, unit_name: site.unitName, department_code: site.departmentCode };

    if (method === 'POST') {
      const created = await createEmergencyRequest(input, actor);
      await auditFromAuthed(req, { action: 'emergency_request.create', entityType: 'emergency_request', entityId: created.id, after: created });
      return res.status(201).json({ job: mapEmergencyRow(created) });
    }

    const no = emergencyNoOf(typeof body.no === 'string' ? body.no : '');
    const cur = no ? await getEmergencyRow(no) : null;
    if (!no || !cur || !inScope(cur.department_code)) return sendError(res, 404, 'Not found', 'ไม่พบใบนี้');
    const updated = await updateEmergencyRequest(no, input);
    if (!updated) return sendError(res, 409, 'Conflict', 'ใบนี้ปิดไปแล้ว แก้ไม่ได้');
    await auditFromAuthed(req, { action: 'emergency_request.update', entityType: 'emergency_request', entityId: updated.id, before: cur, after: updated });
    return res.status(200).json({ job: mapEmergencyRow(updated) });
  } catch (e) {
    return handleApiError(res, e, 'emergency-requests', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'siamraj-unit-requests');

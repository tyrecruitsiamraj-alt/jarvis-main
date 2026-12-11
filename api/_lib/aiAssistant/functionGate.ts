/**
 * ═══ ผู้ช่วย AI ตอบได้แค่ตามสิทธิ์ของคนถาม (เจ้าของ 4 ธ.ค. 2569 "Ai ผู้ช่วยคุมให้คนสามารถถามได้แค่ตามสิทธิเขาหน่อย") ═══
 * เดิม: ผู้ช่วยเรียกเส้นด้วยคุกกี้ของคนถาม ⇒ ขอบเขต BU + บทบาท (`withRbac`) คุมอยู่แล้ว
 * แต่ "สิทธิ์ฟังก์ชัน" ที่แอดมินเปิด/ปิดใน ตั้งค่า › สิทธิ์ฟังก์ชัน คุมแค่เมนูบนจอ หลายเส้นไม่ได้เช็กซ้ำ
 * ⇒ ปิดหน้าติดตามให้ Staff แล้ว เมนูหาย แต่ผู้ช่วยยังเปิดข้อมูลติดตามให้ได้
 *
 * ตอนนี้: ทุกคำสั่งที่ผู้ช่วยจะเรียกต้องผ่านสิทธิ์ฟังก์ชันของเรื่องนั้นก่อน (อ่าน = สิทธิ์ดู · เขียน = สิทธิ์จัดการถ้ามี)
 * เส้นที่ยังไม่ได้ผูกเรื่อง = ไม่ให้ใช้ (เทสต์บังคับว่าเส้นในสารบัญต้องผูกครบ)
 */
import type { UserRole } from '../auth.js';
import { effectiveFunctionEnabled, loadGrantOverrides } from '../roleFunctionGrants.js';

/** `null` = เรื่องทั่วไปที่ทุกคนที่ใช้ผู้ช่วยได้เห็นบนจออยู่แล้ว (ชื่อเจ้าหน้าที่ · แจ้งเตือนของตัวเอง ฯลฯ) */
type Rule = { re: RegExp; read: string | null; write?: string | null; topic: string };

export const AI_FUNCTION_RULES: Rule[] = [
  // ติดตามคนเริ่มงาน / ส่งคนแทน
  { re: /^\/api\/(follow|follow-topics|follow-insurance-types|follow-staff-contacts|follow-oldid-repush|irecruit-replace-sync)$/, read: 'follow_read', write: 'follow_manage', topic: 'ติดตามคนเริ่มงาน' },
  { re: /^\/api\/aftercare$/, read: 'aftercare_read', topic: 'ดูแลหลังเริ่มงาน' },
  // ผู้สมัคร · การติดต่อ · นัดหมาย · จับคู่งาน
  {
    re: /^\/api\/(job-applications|job-applications-import|job-application-document|applicant-no-call|application-attendance|application-call-choice|application-contacts|application-dispatch|application-trace|candidates|candidate-interviews|candidate-work-history|recruit-overview|recruit-rm-overview|recruit-stuck|recruit-registrations|scrap-candidates|selection-progress|call-suppression|interview-restart|skill-quiz|recruit\/reasons)$/,
    read: 'candidates_read',
    topic: 'ผู้สมัคร',
  },
  { re: /^\/api\/matching\//, read: 'candidates_read', topic: 'จับคู่งาน' },
  // ใบลาออกฉุกเฉินที่ทีมคีย์เองในหน้าจับคู่งาน (4 ธ.ค. 2569)
  { re: /^\/api\/emergency-requests$/, read: 'unit_requests_read', topic: 'จับคู่งาน' },
  // ใบขอ / งาน
  {
    re: /^\/api\/(jobs|job-assignments|job-public-release|job-release-skip|erp-inform-dates|unit-sector|work-status-master|request-cancel-reasons|request-control\/demand-forecast|request-pipeline|request-timeline|siamraj\/(unit-requests|unit-history|unit-work-status|unit-assignments|opl-import))$/,
    read: 'unit_requests_read',
    topic: 'ใบขอ',
  },
  { re: /^\/api\/siamraj\/unit-notes$/, read: 'unit_requests_read', write: 'unit_notes_edit', topic: 'หมายเหตุใบขอ' },
  // ประกาศ · Gen link · โพสต์
  {
    re: /^\/api\/(recruit\/postings|recruit\/posting-kinds|recruit\/job-titles|recruit\/funnel|job-post-actions|so-post-groups|so-post-summary|post-images|public-click-stats|short-links|apply-forms)$/,
    read: 'recruit_postings',
    topic: 'ประกาศรับสมัคร',
  },
  { re: /^\/api\/recruit\/channels$/, read: 'recruit_postings', write: 'recruit_channels_manage', topic: 'ช่องทางรับสมัคร' },
  // หน้าหลัก · Dashboard · ภาพรวม
  {
    re: /^\/api\/(home-ai-share|home-drill|home-kpis|home-money|home-overview|home-presence|home-today|exec-summary|dashboard-trends|staff-activity|office-floor|office-team|team-online|lumos\/(call-funnel|call-batches|positions|dispatch))$/,
    read: 'dashboard',
    topic: 'Dashboard / หน้าหลัก',
  },
  { re: /^\/api\/(employees|training-records)$/, read: 'employees_read', write: 'employees_edit', topic: 'พนักงาน WL' },
  { re: /^\/api\/clients$/, read: 'clients_read', write: 'clients_edit', topic: 'ลูกค้า' },
  { re: /^\/api\/work-calendar$/, read: 'work_calendar_read', write: 'work_calendar_manage', topic: 'ปฏิทินงาน' },
  // ผู้ดูแลระบบ
  { re: /^\/api\/app-users$/, read: 'users_manage', topic: 'ผู้ใช้งาน' },
  { re: /^\/api\/audit-logs$/, read: 'audit_logs', topic: 'Audit Log' },
  {
    re: /^\/api\/(bu-line-ids|call-followup-policy|call-scripts|ai-age-policy|match-priority-weights|system-health|pdpa-requests|lumos\/dispatch-mode|lumos-stale-script-cancel|application-auto-move|application-auto-move-status)$/,
    read: 'settings_access',
    topic: 'ตั้งค่าระบบ',
  },
  // เรื่องทั่วไปที่ทุกจอโหลดเหมือนกัน
  { re: /^\/api\/(app-nav-preferences|app-user-names|branding|notifications|job-staff|geocode|role-permissions)$/, read: null, write: null, topic: 'ทั่วไป' },
];

export function aiRuleOf(pathname: string): Rule | null {
  return AI_FUNCTION_RULES.find((r) => r.re.test(pathname)) ?? null;
}

/** สิทธิ์ที่ต้องมีสำหรับคำสั่งนี้ — `undefined` = ยังไม่ได้ผูกเรื่อง (ไม่ให้ใช้) */
export function aiFunctionFor(pathname: string, method: string): { fn: string | null; topic: string } | undefined {
  const r = aiRuleOf(pathname);
  if (!r) return undefined;
  const write = method.toUpperCase() !== 'GET';
  const fn = write && r.write !== undefined ? r.write : r.read;
  return { fn, topic: r.topic };
}

export type AiGate = (pathname: string, method: string) => { ok: true } | { ok: false; message: string };

/** ด่านของคนถามคนนี้ — โหลดสิทธิ์ฟังก์ชันครั้งเดียวต่อคำถาม */
export async function aiGateFor(role: UserRole): Promise<{ gate: AiGate; denied: string[] }> {
  const overrides = await loadGrantOverrides();
  const can = (fn: string) => effectiveFunctionEnabled(role, fn, overrides);
  const gate: AiGate = (pathname, method) => {
    const need = aiFunctionFor(pathname, method);
    if (!need) return { ok: false, message: 'ผู้ช่วยยังเปิดเรื่องนี้ให้ไม่ได้ (ยังไม่ได้ผูกสิทธิ์) — ดูเองที่หน้าจอ' };
    if (need.fn === null || can(need.fn)) return { ok: true };
    return { ok: false, message: `ไม่มีสิทธิ์: บัญชีนี้ไม่ได้เปิดสิทธิ์เรื่อง "${need.topic}" — ตอบผู้ใช้ตรง ๆ ว่าดูเรื่องนี้ไม่ได้ ให้ขอสิทธิ์จากผู้ดูแลระบบ ห้ามเดาคำตอบ` };
  };
  const topics = new Map<string, string>();
  for (const r of AI_FUNCTION_RULES) if (r.read && !can(r.read)) topics.set(r.topic, r.topic);
  return { gate, denied: [...topics.keys()] };
}

/**
 * เส้น `/api/emergency-requests` — ใบลาออกฉุกเฉินที่ทีมคีย์เองในหน้าจับคู่งาน (เจ้าของ 4 ธ.ค. 2569)
 * พังโยนข้อความไทยจาก server
 */
import { apiFetch } from './apiFetch';
import type { JobRequest } from '@/types';

export const EMERGENCY_GENDERS = ['ชาย', 'หญิง', 'ไม่จำกัด'] as const;
/** ตรงกับ server (`EMERGENCY_LICENSES`) — เทสต์คุมให้สองฝั่งเท่ากัน */
export const EMERGENCY_LICENSES = ['ไม่ต้องมี', 'รถยนต์ส่วนบุคคล', 'ท.1', 'ท.2', 'ท.3', 'ท.4', 'รถจักรยานยนต์'] as const;

export type EmergencySite = { siteCode: string; unitName: string; departmentCode: string | null; workPlace: string | null };

export type EmergencyForm = {
  site_code: string;
  position: string;
  headcount: string;
  required_date: string;
  work_time: string;
  work_place: string;
  gender: string;
  age_min: string;
  age_max: string;
  income: string;
  license: string;
  vehicle: string;
  resigned_name: string;
  resigned_reason: string;
  contact_name: string;
  contact_phone: string;
};

async function readError(r: Response): Promise<never> {
  const data = (await r.json().catch(() => ({}))) as { message?: string };
  throw new Error(data.message || `ระบบตอบ ${r.status}`);
}

export async function lookupEmergencySite(siteCode: string): Promise<EmergencySite> {
  const r = await apiFetch(`/api/emergency-requests?site=${encodeURIComponent(siteCode.trim())}`);
  if (!r.ok) return readError(r);
  return ((await r.json()) as { site: EmergencySite }).site;
}

export async function saveEmergencyRequest(form: EmergencyForm, no?: string): Promise<JobRequest> {
  const r = await apiFetch('/api/emergency-requests', {
    method: no ? 'PATCH' : 'POST',
    body: JSON.stringify(no ? { ...form, no } : form),
  });
  if (!r.ok) return readError(r);
  return ((await r.json()) as { job: JobRequest }).job;
}

export async function closeEmergencyRequest(no: string): Promise<void> {
  const r = await apiFetch('/api/emergency-requests', { method: 'PATCH', body: JSON.stringify({ no, close: true }) });
  if (!r.ok) return readError(r);
}

/** ผูกใบฉุกเฉินกับใบจริงที่ระบบเสนอ — ผู้สมัคร/ผลติดต่อ/ประกาศย้ายไปใบจริง */
export async function linkEmergencyRequest(no: string, jobId: string): Promise<{ linkedJobId: string; moved: Record<string, number> }> {
  const r = await apiFetch('/api/emergency-requests', { method: 'PATCH', body: JSON.stringify({ no, link_to: jobId }) });
  if (!r.ok) return readError(r);
  return (await r.json()) as { linkedJobId: string; moved: Record<string, number> };
}

/** ค่าในฟอร์มจากใบเดิม (ปุ่มแก้ใบ) */
export function emergencyFormOf(job: JobRequest): EmergencyForm {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return {
    site_code: s(job.site_code),
    position: s(job.job_description_code_1 ?? job.staff_title_name),
    headcount: s(job.request_positions),
    required_date: s(job.required_date),
    work_time: s(job.work_schedule),
    work_place: s(job.location_address),
    gender: s(job.gender_requirement),
    age_min: s(job.age_range_min),
    age_max: s(job.age_range_max),
    income: s(job.total_income),
    license: s(job.license_required),
    vehicle: s(job.vehicle_model),
    resigned_name: s(job.resigned_employee_name),
    resigned_reason: s(job.resigned_reason),
    contact_name: s(job.contact_name),
    contact_phone: s(job.contact_phone),
  };
}

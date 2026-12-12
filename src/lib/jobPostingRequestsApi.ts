import { apiFetch } from '@/lib/apiFetch';
import { TONE, type ToneKey } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { SO_STATUS_LABEL, type SoGroup, type SoOptions, type SoStartView } from '@/lib/soScraping';
import type { PhoneBoxTrackedPost } from '@/lib/phoneBoxPosts';

/**
 * คำขอ "โพสหางานใหม่" — สร้าง ID ให้ทีมอื่นรับไปทำคอนเทนต์/โพสหาคนต่อ
 *
 * 🔴 20 ต.ค. 2569 สั่งโพสต์/ขอ Scrap ย้ายไปป๊อปประกาศที่เดียว (`OrderPostButton`) — ปุ่มในจับคู่งานถูกถอด
 * (เดิม 27 ก.ย. 2569 เจ้าของสั่ง "เอาแค่ปุ่ม": เหลือแค่ปุ่ม "ให้สร้าง Content" / "Scraping งาน")
 * + ชิปสถานะในหน้าจับคู่งาน · หน้ารวม `/matching/job-postings` (ลิสต์ + เปลี่ยนสถานะ)
 * และตัวเลขคำขอบนหน้าแรกถูกถอด ⇒ ตัวเรียกลิสต์ทั้งหมด/เปลี่ยนสถานะฝั่งหน้าเว็บถูกลบตามไปด้วย
 */
export type JobPostingStatus = 'pending' | 'in_progress' | 'posted' | 'completed' | 'filled' | 'cancelled' | 'rejected';
export type JobPostingRequestType = 'content' | 'scraping';

export type JobPostingRequest = {
  id: string;
  /** ผลเรียก start ของ So Scraping — มากับคำตอบตอนสร้างเท่านั้น (26 ต.ค. 2569) */
  so_start?: SoStartView;
  /** บัญชีที่ส่งผ่าน phone-box (18 พ.ย. 2569) — มากับคำตอบตอนสร้างเท่านั้น · ไม่มี = ไป So Scraping */
  phone_box?: { account: string; sent: number; total: number; results: Array<{ groupName: string; ok: boolean; message: string | null }> };
  job_id: string;
  request_no: string | null;
  request_type: JobPostingRequestType;
  status: JobPostingStatus;
  reason: string | null;
  notes: string | null;
  requested_by_user_id: string | null;
  requested_by_name: string | null;
  /** ข้อมูลใบขอที่แนบตอนสร้าง (ตำแหน่ง/พื้นที่/รายได้ ฯลฯ) — null สำหรับคำขอเก่า */
  job_snapshot: JobSnapshot | null;
  created_at: string;
  updated_at: string;
  /** เหตุที่ใบค้างจาก So Scraping — มากับป้ายบนบอร์ด (`?board=1`) เฉพาะใบ pending (4 พ.ย. 2569 ฉบับ 9) */
  issues?: string[];
};

/** snapshot ที่ MatchingPage แนบมา (composeJobSnapshot) */
export type JobSnapshot = {
  position?: string | null;
  unit_name?: string | null;
  location?: string | null;
  income?: number | null;
  qty?: number | null;
  gender?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  work_schedule?: string | null;
  department?: string | null;
  urgency?: string | null;
  required_date?: string | null;
  note?: string | null;
  /** So Scraping (20 ต.ค. 2569) — แบบโพสต์ · ข้อความฉบับสุดท้าย · กลุ่ม Facebook ที่เลือก */
  post_mode?: 'caption_only' | 'caption_image' | 'image_only' | 'short_comment' | 'short_only' | 'image_comment';
  /** ข้อความสั้นในตัวโพสต์ ≤130 (8 ธ.ค. 2569) — แบบข้อความสั้น + คอมเมนต์ / ข้อความสั้นอย่างเดียว */
  short_text?: string;
  caption?: string;
  group_ids?: string[];
  /** Autopost (20 ต.ค. 2569) — บัญชี · worker (null = อัตโนมัติ) · ลิงก์สมัครที่อยู่ในข้อความ */
  account_id?: string;
  account_name?: string;
  worker_id?: string | null;
  apply_link?: string;
  link_code?: string;
  channel_label?: string | null;
};

/** คำบนจอ = ชุดเดียวกับ So Scraping (`SO_STATUS_LABEL` · เจ้าของ 20 ต.ค. 2569) */
const STATUS_LABEL: Record<JobPostingStatus, string> = { ...SO_STATUS_LABEL, filled: 'ได้คนแล้ว' };

/**
 * สีของสถานะคำขอโพสหางาน — ผูกกับ token กลาง (เดิมเป็นชุด `/15` ของหน้าเดียว ไม่มีคู่ dark)
 * รอดำเนินการ = เหลือง (รอคนทำต่อ) · กำลังทำ = น้ำเงิน · โพสแล้ว = ฟ้า (ปล่อยแล้ว รอผล) ·
 * ตรวจรับแล้ว/ได้คนแล้ว = เขียว · ยกเลิก = เทา
 */
export const JOB_POSTING_STATUS_TONE: Record<JobPostingStatus, ToneKey> = {
  pending: 'warn',
  in_progress: 'primary',
  posted: 'info',
  completed: 'success',
  filled: 'success',
  cancelled: 'neutral',
  rejected: 'danger',
};

/** ชิปสถานะพร้อมใช้ (class กลางใน index.css — มีคู่ dark ครบ) */
export function jobPostingStatusChip(status: JobPostingStatus): string {
  return TONE[JOB_POSTING_STATUS_TONE[status]].chip;
}

export function jobPostingStatusLabel(status: JobPostingStatus): string {
  return STATUS_LABEL[status] ?? status;
}

async function readError(r: Response, fallback: string): Promise<never> {
  const d = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
  throw new Error(d.message || d.error || `${fallback} (HTTP ${r.status})`);
}

export async function getActiveJobPostingForJob(jobId: string): Promise<JobPostingRequest | null> {
  const r = await apiFetch(`/api/matching/job-postings?jobId=${encodeURIComponent(jobId)}`);
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { item?: JobPostingRequest | null };
  return d.item ?? null;
}

/**
 * คำขอ active ทุกประเภทของใบขอนี้ — ใบเดียวมีได้ทั้ง Content และ Scraping (migration 080)
 * ใช้ตัดสินว่าปุ่มไหนควรซ่อน: ส่งประเภทไหนไปแล้วซ่อนปุ่มนั้น อีกปุ่มยังกดได้
 * (เจ้าของสั่ง 13 ส.ค. 2569 — เดิมส่งอันเดียวแล้วปุ่มหายทั้งคู่)
 */
export async function listActiveJobPostingsForJob(jobId: string): Promise<JobPostingRequest[]> {
  const r = await apiFetch(`/api/matching/job-postings?jobId=${encodeURIComponent(jobId)}`);
  if (!r.ok) return [];
  const d = (await r.json().catch(() => ({}))) as {
    active?: JobPostingRequest[];
    item?: JobPostingRequest | null;
  };
  // server เก่ายังไม่มี `active` → ถอยไปใช้ `item` เดี่ยว ๆ (หน้าเว็บไม่พังระหว่าง deploy)
  return d.active ?? (d.item ? [d.item] : []);
}

/** คำขอล่าสุดต่อประเภทของใบนี้ (ทุกสถานะ) — ป๊อปประกาศโชว์ผลที่ So Scraping เขียนกลับ */
export async function listLatestJobPostingsForJob(jobId: string): Promise<JobPostingRequest[]> {
  const r = await apiFetch(`/api/matching/job-postings?jobId=${encodeURIComponent(jobId)}`);
  if (!r.ok) return readError(r, 'โหลดสถานะคำขอไม่ได้');
  const d = (await r.json().catch(() => ({}))) as { latest?: JobPostingRequest[]; active?: JobPostingRequest[] };
  return d.latest ?? d.active ?? [];
}

/** ป้ายบนการ์ดกล่องงาน — คำขอล่าสุดต่อ (ใบ, ประเภท) ของทุกใบที่เห็นได้ */
export async function fetchBoardJobPostings(): Promise<JobPostingRequest[]> {
  const r = await apiFetch('/api/matching/job-postings?board=1');
  if (!r.ok) return readError(r, 'โหลดสถานะคำขอไม่ได้');
  const d = (await r.json().catch(() => ({}))) as { items?: JobPostingRequest[] };
  return d.items ?? [];
}

/** คำขอล่าสุดต่อประเภท + กลุ่มที่ใบนี้เพิ่งสั่งโพสต์ใน 3 วัน (ป๊อป Autopost เตือนโพสต์ซ้ำ) */
export async function fetchJobPostingState(jobId: string): Promise<{ latest: JobPostingRequest[]; recentGroups: string[] }> {
  const r = await apiFetch(`/api/matching/job-postings?jobId=${encodeURIComponent(jobId)}`);
  if (!r.ok) return readError(r, 'โหลดสถานะคำขอไม่ได้');
  const d = (await r.json().catch(() => ({}))) as { latest?: JobPostingRequest[]; active?: JobPostingRequest[]; recent_groups?: string[] };
  return { latest: d.latest ?? d.active ?? [], recentGroups: d.recent_groups ?? [] };
}

/**
 * บัญชี · กลุ่ม · เครื่อง · บัญชี JobThai/JobBKK ของ So Scraping (อ่านอย่างเดียว · ดึงใหม่ทุกครั้งที่เปิดฟอร์ม)
 * ป๊อป Autopost + ขอ Scrap (26 ต.ค. 2569 ตามเอกสาร options API)
 */
/** ข้อความรอบล่าสุดของงานโพสต์ (So Scraping `run_message`) — ไม่มี/อ่านไม่ได้ = null */
export async function fetchSoRunMessage(requestNo: string): Promise<string | null> {
  const r = await apiFetch(`/api/matching/job-postings?run_message=1&request_no=${encodeURIComponent(requestNo)}`);
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { run_message?: unknown };
  return typeof d.run_message === 'string' ? soRunMessageShown(d.run_message) : null;
}

/**
 * ข้อความรอบล่าสุดจาก So Scraping ที่ขึ้นจอ — ข้อความอังกฤษของเครื่อง ("Worker run completed/failed") ไม่โชว์ (เจ้าของ 13 พ.ย. 2569 Choice "ไม่โชว์":
 * ป้ายสถานะบอกว่าโพสต์แล้วอยู่แล้ว) · ข้อความอื่น (ข้ามกลุ่ม · เตือน) ขึ้นตามเดิม
 */
export function soRunMessageShown(raw: string | null | undefined): string | null {
  const m = (raw ?? '').trim();
  // 8 ธ.ค. 2569 จอขึ้น "Worker run failed" ใต้ป้าย "ไม่สำเร็จ" — ข้อความรอบงานที่ไม่มีคำไทย = บันทึกของเครื่อง ไม่ใช่คำบอกคน
  // (Worker run completed/failed · preflight completed) ป้ายสถานะ + "เหตุผล:" บอกแทนอยู่แล้ว
  if (!m || !/[\u0E00-\u0E7F]/u.test(m)) return null;
  return m;
}

/** `requestNo` = ส่งเลขใบขอให้ So Scraping บอกกลุ่มที่ใบนี้เพิ่งลง (`repostWait` · สเปค 6.2) */
export async function fetchSoOptions(requestNo?: string | null): Promise<SoOptions> {
  const r = await apiFetch(`/api/matching/job-postings?options=1${requestNo ? `&request_no=${encodeURIComponent(requestNo)}` : ''}`);
  if (!r.ok) return readError(r, 'โหลดบัญชี/กลุ่มของ So Scraping ไม่ได้');
  const d = (await r.json().catch(() => ({}))) as Partial<SoOptions>;
  return {
    source: d.source === 'api' ? 'api' : 'db',
    accounts: d.accounts ?? [],
    groups: d.groups ?? [],
    workers: d.workers ?? [],
    scrapeAccounts: d.scrapeAccounts ?? [],
    // ข้อ 12 (9 พ.ย. 2569) — เคยตกหล่นตรงนี้ ป๊อปเลยขึ้นคำเดิมทั้งที่ server ส่ง message มาแล้ว
    postingAvailability: d.postingAvailability ?? null,
  };
}

/** กลุ่ม Facebook ของ So Scraping ที่มีบัญชีผูก (อ่านอย่างเดียว) */
export async function fetchSoGroups(): Promise<SoGroup[]> {
  const r = await apiFetch('/api/matching/job-postings?groups=1');
  if (!r.ok) return readError(r, 'โหลดกลุ่ม Facebook ไม่ได้');
  const d = (await r.json().catch(() => ({}))) as { groups?: SoGroup[] };
  return d.groups ?? [];
}

export async function createJobPostingRequest(input: {
  jobId: string;
  requestNo?: string | null;
  reason?: string | null;
  requestType?: JobPostingRequestType;
  /** ข้อมูลใบขอ (ตำแหน่ง/พื้นที่/รายได้ ฯลฯ) แนบให้ทีมคอนเทนต์ปลายทางเห็นครบโดยไม่ต้องต่อ MSSQL */
  jobSnapshot?: Record<string, unknown> | null;
  /** BU ที่คนเลือก (Scrap กล่องลอยที่มีประกาศหลาย BU · QA 12 ธ.ค. 2569) */
  bu?: string | null;
}): Promise<JobPostingRequest> {
  const r = await apiFetch('/api/matching/job-postings', {
    method: 'POST',
    body: JSON.stringify({
      job_id: input.jobId,
      request_no: input.requestNo ?? null,
      reason: input.reason ?? null,
      request_type: input.requestType ?? 'content',
      job_snapshot: input.jobSnapshot ?? null,
      ...(input.bu ? { bu: input.bu } : {}),
    }),
  });
  if (!r.ok) return readError(r, 'สร้างคำขอไม่สำเร็จ');
  return (await r.json()) as JobPostingRequest;
}

/**
 * ข้อมูลใบขอที่ทีมคอนเทนต์ต้องใช้ (ตำแหน่ง/พื้นที่/รายได้ ฯลฯ) — แนบไปกับคำขอ ปลายทาง (api-scraper) จะได้ไม่เห็นแค่เลขใบขอ
 * ใช้ทั้งปุ่มในหน้าจับคู่งาน และปุ่ม "สั่งโพสต์" ในป๊อปประกาศ (15 ต.ค. 2569)
 */
export function composeJobSnapshot(job: JobRequest): Record<string, unknown> {
  return {
    position: job.staff_title_name || job.request_action_name || null,
    unit_name: job.unit_name || null,
    location: job.location_address || null,
    income: job.total_income || null,
    qty: job.request_positions ?? job.position_units ?? null,
    gender: job.gender_requirement || null,
    age_min: job.age_range_min ?? null,
    age_max: job.age_range_max ?? null,
    work_schedule: job.work_schedule || null,
    department: job.department_name || null,
    urgency: job.urgency || null,
    required_date: job.required_date || null,
    note: job.list_note || null,
  };
}


/** เหตุที่ใบค้าง/ไม่สำเร็จ จาก So Scraping (`issues` เช่น "บัญชี Burkhart Debe ถูกพักอยู่") · อ่านไม่ได้ = ว่าง */
export async function fetchSoIssues(requestNo: string, type: 'content' | 'scraping'): Promise<string[]> {
  const r = await apiFetch(`/api/matching/job-postings?so_status=1&request_no=${encodeURIComponent(requestNo)}&type=${type}`);
  if (!r.ok) return [];
  const d = (await r.json().catch(() => ({}))) as { issues?: unknown };
  return Array.isArray(d.issues) ? d.issues.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
}

/** ยกเลิกใบที่ค้างแล้วสั่งใหม่ — ได้เฉพาะตอนยังค้าง (So Scraping เริ่มแล้ว = 409 พร้อมเหตุ) */
export async function cancelJobPostingRequest(id: string): Promise<JobPostingRequest> {
  const r = await apiFetch(`/api/matching/job-postings?action=cancel&id=${encodeURIComponent(id)}`, { method: 'POST' });
  if (!r.ok) return readError(r, 'ยกเลิกไม่สำเร็จ');
  return (await r.json()) as JobPostingRequest;
}

/** เริ่มงานที่ So Scraping อีกครั้ง (ครั้งก่อนติดปัญหา) — เรียกซ้ำได้ ไม่สร้างงานซ้ำ */
export async function startJobPostingRequest(id: string): Promise<SoStartView> {
  return (await startJobPostingRequestWithItem(id)).start;
}

/** เริ่มงานอีกครั้ง + แถวใบล่าสุดจากฐาน (13 พ.ย. 2569) — สถานะเปลี่ยนระหว่าง start ⇒ จอใช้แถวนี้แทนของเดิม · server รุ่นเก่าไม่ส่ง = null */
export async function startJobPostingRequestWithItem(id: string): Promise<{ start: SoStartView; item: JobPostingRequest | null }> {
  const r = await apiFetch(`/api/matching/job-postings?action=start&id=${encodeURIComponent(id)}`, { method: 'POST' });
  if (!r.ok) return readError(r, 'เริ่มงานไม่สำเร็จ');
  const d = (await r.json().catch(() => ({}))) as { so_start?: SoStartView; item?: JobPostingRequest };
  return { start: d.so_start ?? { state: 'skipped' }, item: d.item ?? null };
}

/**
 * ผลรายกลุ่มที่ phone-box ของใบที่ส่งผ่านมือถือ — ของที่ตัวเฝ้าเก็บไว้ (ทุก 60 วิ) + อ่านสดเฉพาะกลุ่มที่ถึงเวลา
 * (18 พ.ย. 2569 · 2 ธ.ค. 2569 สเปกติดตามผล) — ไม่สร้างโพสต์ใหม่
 */
export async function fetchPhoneBoxStatus(orderId: string): Promise<PhoneBoxTrackedPost[]> {
  const r = await apiFetch(`/api/matching/job-postings?phone_box_status=${encodeURIComponent(orderId)}`);
  if (!r.ok) return readError(r, 'อ่านสถานะ phone-box ไม่ได้');
  return ((await r.json()) as { items?: PhoneBoxTrackedPost[] }).items ?? [];
}

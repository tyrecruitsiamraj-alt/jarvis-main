import type { ApplicantAppointmentHistoryItem } from './appointmentHistory';
import type { GreetingHeard } from '@/lib/greetingCall';
import { apiFetch } from '@/lib/apiFetch';
import type { PrepChecklist, SelectionStatus } from '@/lib/selectionProgress';
import type { CallChoice } from '@/lib/callChoiceGuard';
import type { AiCallPaceSummary } from '@/lib/aiCallPacing';

/** ใบสมัครที่ผู้สมัครกรอกผ่านฟอร์มหน้า /apply */
export type PublicApplication = {
  id: string;
  full_name: string;
  /**
   * ผลโทรล่าสุดของเบอร์นี้ (รวมทั้งที่ AI โทรและที่คนโทรเอง) — server แนบมาให้
   * ใช้ทำแท็บ "รายชื่อที่สนใจ" ในกล่องงาน · ไม่มีค่า = ยังไม่เคยมีผลโทร
   */
  last_call_outcome?: string | null;
  last_call_at?: string | null;
  /** ผลโทรล่าสุดข้างบนมาจาก AI หรือคน (11 พ.ย. 2569 · การ์ดใบขอบอก "ล่าสุด AI/คนโทร") */
  last_call_by?: 'ai' | 'staff' | null;
  /**
   * สถานะสายล่าสุดในคิว (21 ก.ย. 2569) — `pending` `delivered` `completed` `failed` `cancelled`
   * บอกได้ตั้งแต่ยังไม่มีผล (รออยู่ในคิว / AI รับไปโทรแล้ว) ต่างจาก `last_call_outcome`
   * ที่มีเฉพาะสายที่จบแล้ว · ไม่มีค่า = ไม่เคยถูกส่งเข้าคิวเลย
   */
  last_call_status?: string | null;
  /** คิว AI ล่าสุด (14 ต.ค. 2569 ป้าย "รอ AI โทร" บอกครบ): ครั้งที่ (รวมรอบที่รอ) · เวลาโทรซ้ำ · ธงโทรซ้ำ · ผลรอบก่อน */
  last_call_attempts?: number | null;
  last_call_next_at?: string | null;
  last_call_followup?: string | null;
  last_call_prev_outcome?: string | null;
  /** สถานะการส่งถึง Lumos (`push_gave_up` = ส่งแล้วเงียบเกิน 24 ชม.) · ผลนำเข้าที่ Lumos (`failed`/`discarded` = ไม่รับสาย) */
  last_call_push_state?: string | null;
  last_call_import_status?: string | null;
  /** เวลาที่ส่งรอบล่าสุดถึง Lumos — รอบแรกเงียบเกิน 30 นาที = ป้ายแดง */
  last_call_sent_at?: string | null;
  /** สายที่ส่งถึง Lumos ก่อนสายนี้แล้วยังรอโทร (3 พ.ย. 2569) */
  last_call_queue_ahead?: number | null;
  /**
   * คำตอบล่าสุดที่ผู้สมัครตอบ AI (30 ก.ย. 2569 · คอลัมน์ "คำตอบกับ AI") — ถังผลชุดเดียวกับแผงผลโทรหน้าหลัก + เวลาโทร
   * ไม่มี = AI ยังไม่ได้คุยกับใบนี้ (ดู `last_call_status` ว่ารอคิวหรือยังไม่ส่ง)
   */
  ai_answer?: { micro: import('@/lib/callMicroOutcome').CallMicroOutcome; at: string | null } | null;
  /** เหตุที่ตัวส่งอัตโนมัติยังไม่ส่ง AI (169 · 28 ต.ค. 2569) เช่น ใบขอยังไม่ตั้งรายได้ */
  ai_block_reason?: string | null;
  /** เวลาที่ตัวส่งจดเหตุนั้น — เวลาเข้ากล่องส่ง AI ไม่ได้ (`rmBoxEnteredAt.ts`) */
  ai_block_at?: string | null;
  /** เจ้าหน้าที่กด "ไม่โทร" (200 · 26 พ.ย. 2569 · `applicantNoCall.ts`) — box = กล่องที่ใบไปอยู่ */
  no_call_reason_id?: number | null;
  no_call_label?: string | null;
  no_call_box?: 'own' | 'bad_data' | 'over_age' | 'employed' | null;
  no_call_at?: string | null;
  no_call_by_name?: string | null;
  /**
   * ผลติดต่อล่าสุดที่ **เจ้าหน้าที่บันทึกเอง** (086) — false = ติดต่อไม่สำเร็จ/ไม่เอางาน
   * เจ้าของสั่ง 23 ส.ค. 2569: `ok=false` นับเป็น "ไม่สนใจ" ในมุมมองรายชื่อ
   * ⚠️ ต้องอ่านคู่กับ `last_contact_at` เสมอ — เทียบเวลากับผลโทรว่าอันไหนใหม่กว่า
   * (กติกาอยู่ที่ `applicantCallOutcome.ts` ที่เดียว ห้ามเทียบเองในไฟล์หน้า)
   */
  last_contact_ok?: boolean | null;
  last_contact_at?: string | null;
  /** ผลติดต่อล่าสุด = ติดต่อสำเร็จ แต่นัดหมายไม่สำเร็จ (มีเหตุผล · ไม่มีวันนัด) */
  last_appointment_failed?: boolean;
  /** เหตุผลของผลติดต่อล่าสุด (ติดต่อไม่สำเร็จ / นัดหมายไม่สำเร็จ) — คอลัมน์สถานะโชว์ใต้ชิป */
  last_contact_reason?: string | null;
  /**
   * เวลาที่ **เจ้าหน้าที่กดโทร** (095) — คนละอันกับ `last_call_at` ข้างบน
   * (อันนั้นคือเวลาที่ได้ **ผล** โทร จากคิว AI หรือถังคนโทร)
   * อันนี้มีตั้งแต่ยกหูครั้งแรก แม้โทรไม่ติดก็ยังมีร่องรอย
   */
  dialed_first_at?: string | null;
  dialed_last_at?: string | null;
  dial_count?: number;
  /**
   * วันนัดสัมภาษณ์ที่ตกลงได้ตอนโทร (ISO) — server แนบมาให้จากแถวผลโทร (migration 085)
   * ไม่มีค่า = ยังไม่มีนัด (ยังไม่โทร · โทรแล้วแต่ยังนัดไม่ได้ · หรือผลอื่น)
   */
  appointment_at?: string | null;
  /** สถานที่นัด + ใบขอที่จะลง — มีเฉพาะนัดจากบันทึกผลติดต่อ (migration 086) */
  appointment_place?: string | null;
  appointment_job?: string | null;
  /** เจ้าหน้าที่ที่บันทึกนัด (บัญชีที่ล็อกอิน · 20 ต.ค. 2569) — นัดจากบันทึกผลติดต่อเท่านั้น */
  appointment_by?: string | null;
  /** ผลติดตามนัดล่าสุด (migration 089) — 'showed' | 'no_show' | 'rescheduled' */
  attendance_result?: string | null;
  /** นัดรอบก่อนที่ถูกเลื่อนมาเป็นนัดปัจจุบัน (ISO) — มี = สถานะ "เลื่อนนัด" · ผลของนัดเก่าไม่แนบใน attendance_result */
  rescheduled_from?: string | null;
  /** ผ่าน/ไม่ผ่าน หลังมาตามนัด (151 · 18 ต.ค. 2569) */
  screening_result?: 'passed' | 'not_passed' | null;
  attendance_at?: string | null;
  /**
   * ชื่อขึ้นถังบนบอร์ด ERP แล้ว = "ได้ใบสมัครแล้ว" (16 ส.ค. · จับคู่ด้วยเบอร์)
   * true = ออกจากคิวสรรหา (เป็นงานคัดสรรต่อ) · undefined = server เก่า/ERP อ่านไม่ได้
   */
  on_board?: boolean;
  title_prefix?: string;
  first_name?: string;
  last_name?: string;
  phone: string;
  /**
   * เบอร์ใช้กับระบบโทรได้ไหม (แปลง E.164 ได้ — migration 087) · false = ส่ง AI โทร/
   * เก็บไปโทร/จับผลโทรไม่ได้ ต้องแก้เบอร์ก่อน (ชิป "เบอร์ใช้โทรไม่ได้")
   * undefined = server รุ่นเก่ายังไม่ส่งมา — อย่าเดาว่าผิด
   */
  phone_callable?: boolean;
  /** ใบสมัครทั้งหมดของเบอร์นี้ (รวมใบนี้) — 2 ขึ้นไป = เคยสมัครมาก่อน (21 ต.ค. 2569) */
  apply_count?: number;
  age?: number;
  gender?: 'male' | 'female' | 'other';
  province?: string;
  district?: string;
  subdistrict?: string;
  postal_code?: string;
  weight_kg?: number;
  height_cm?: number;
  education?: string;
  referral_source?: ApplicationReferralSource;
  document_filename?: string;
  document_mime?: string;
  has_document?: boolean;
  job_id?: string;
  job_title?: string;
  unit_name?: string;
  position_interest?: string;
  /** คำตอบช่องเสริมของฟอร์มที่เลือกตอน Gen link (27 พ.ย. 2569 · `applyForms.ts`) */
  extra_answers?: import('./applyForms').ApplyExtraAnswers | null;
  note?: string;
  status: ApplicationStatus;
  admin_note?: string;
  /** ช่องที่ระบบเดิม (RM) เก็บ — เติมมาที่ migration 074 · ใบเก่าเป็น undefined */
  line_id?: string;
  /** ประเภทเจาะจง (เจาะจง (ฟรี) · พนักงานทดแทน WL …) — คีย์เอง/นำเข้าเท่านั้น */
  specific_type?: string;
  responsible_name?: string;
  /** ผู้สรรหาของผู้สมัครรายคน (154 · 19 ต.ค. 2569) — ไม่มี = ใช้ผู้สรรหาของใบขอ */
  recruiter_name?: string;
  /** ผู้รับผิดชอบของลิงก์ที่สมัครเข้ามา (ทีม Online · server `POSTING_OWNER_SQL` · 16 ต.ค. 2569) */
  posting_owner_name?: string;
  /** คนที่กดนำเข้า Excel / คีย์ใบนี้ (ชื่อเล่น · server `IMPORTER_SQL` · 1 ธ.ค. 2569) — มี = คนนำเข้าคือคนนี้ */
  importer_name?: string;
  /** เจ้าหน้าที่สรรหาที่เลือกไว้ตอน Gen link (ไม่ได้เลือก = ไม่มี) — ผู้สรรหาของผู้สมัครกล่องลอย (23 พ.ย. 2569) */
  link_recruiter_name?: string;
  /** BU ของใบ (ตัวกรอง BU หน้าผู้สมัคร · 24 พ.ย. 2569) */
  department_code?: string;
  /** ที่ตั้งงานของกล่องลอย — ป้ายความใกล้ (`applicantArea.ts`) · ผูกใบขอ = ใช้ที่ตั้งของใบขอแทน */
  posting_province?: string;
  posting_location?: string;
  /** สมัครผ่านประกาศกล่องลอย (ไม่ผูกใบขอ) = รหัส/ชื่อประเภทกล่อง (16 พ.ย. 2569 · ปุ่ม "ดูรายชื่อ" บนการ์ดกล่องลอย) */
  standalone_kind?: string;
  standalone_kind_label?: string;
  /** ช่องทางจาก master recruit_channels — แม่นกว่า referral_source ที่ผู้สมัครเลือกเอง */
  channel_label?: string;
  /** ยกเลิกข้อมูลผู้สมัคร (135 · 4 ต.ค. 2569) — มีค่า = ซ่อนจากรายชื่อหลัก (มาเฉพาะมุมมอง "ที่ยกเลิก") */
  cancelled_at?: string;
  cancelled_by_name?: string | null;
  cancel_reason?: string | null;
  /** เบอร์นี้สมัครใน iRecruit ภายใน 14 วัน (143 · 12 ต.ค. 2569) — AI ไม่โทรเอง ป้าย "ซ้ำ iRecruit" */
  irecruit_dup_at?: string;
  /** สถานะใน iRecruit ของรายชื่อที่ดึงมา (W/A/อื่น · 158 · 21 ต.ค. 2569) */
  irecruit_status?: string | null;
  /** สิ่งที่บอก AI ในสายทักทายทั่วไป (15 ต.ค. 2569) — ป้าย "บอก AI" บนแถว · ไม่ได้เขียนทับช่องในใบ */
  ai_heard?: GreetingHeard;
  license_types?: string[];
  /** เจ้าหน้าที่ที่คีย์ใบนี้ — undefined = ผู้สมัครกรอกเองผ่านลิงก์ */
  created_by_name?: string;
  /**
   * ที่มาของคนนี้ — 'self_apply' สมัครเอง · 'ai_found' AI หาให้ · 'staff_added' คีย์เอง
   * undefined = server/schema เก่ายังไม่ส่ง (ไม่ใช่ "สมัครเอง")
   */
  origin?: ApplicationOrigin;
  /**
   * ขั้นในกระบวนการจ้าง (094) — **คนละตัวกับ `status`** ซึ่งเป็นขั้นที่คนทำกับใบ
   * undefined = ยังไม่ตั้งขั้น (ไม่ใช่ขั้นแรก)
   */
  selection_status?: SelectionStatus;
  /** เช็คลิสต์เตรียมเข้างาน — คีย์ที่ไม่มี = ยังไม่ติ๊ก */
  prep_checklist?: PrepChecklist;
  /**
   * หน่วยงานที่กำลังพิจารณา (Phase 6.6 · ตารางกลาง 105)
   * ⚠️ ชื่อฟิลด์เป็น `unit_name_progress` **ไม่ใช่ `unit_name`** เพราะ `unit_name` ของใบสมัคร
   * คือ "สมัครมาที่หน่วยงานไหน" (คนละคำถาม) — ทับกันเมื่อไหร่คอลัมน์หน่วยงานบนตารางเพี้ยน
   */
  unit_site_code?: string;
  unit_name_progress?: string;
  created_at: string;
  /** "เก็บไปติดต่อ" (13 ส.ค. 2569) — claimed = มีคนเก็บแล้ว · claimed_by_me = ของฉัน
   * ชื่อคนเก็บ server ส่งมาเฉพาะของตัวเอง (คนอื่นไม่เห็นชื่อ — เจ้าของสั่ง) */
  claimed?: boolean;
  claimed_by_me?: boolean;
  claimed_by_name?: string;
  /** เวลาที่ฉันเก็บไป (server ส่งเฉพาะของตัวเอง · 5 ต.ค. 2569) */
  claimed_at?: string;
  /**
   * "เก็บ Lead" (migration 083) — ปัดใบออกจากรายชื่อทำงานไปคลังสำรอง
   * ⚠️ ต่างจาก claim: เป็นสถานะ **ระดับระบบ** ใครปัดก็หายจากลิสต์ของทุกคน
   * ชื่อคนปัดจึงส่งให้ทุกคนเห็นได้ (claim ส่งเฉพาะของตัวเอง)
   */
  is_lead?: boolean;
  /** Lead นี้ผู้ดูเป็นคนเก็บ — แท็บการติดต่อ = ของใครของมัน (4 ต.ค. 2569) */
  lead_by_me?: boolean;
  lead_by_name?: string;
  lead_at?: string;
  /**
   * วงจร "กันชื่อดอง" (migration 104 · Phase 5.7-5.10)
   * `unclaimed_at` = เวลาที่ worker ถอด claim เพราะดองเกิน 1 วัน (undefined = ไม่อยู่ในวงจร)
   * `call_choice` = วิธีโทรที่ถูกเลือกแล้ว · undefined + มี unclaimed_at = **รอเลือกวิธีโทร**
   * ⚠️ ป้ายนับถอยหลังบนแถวต้องคิดจาก `unclaimed_at` ผ่าน `choiceCountdown()` ที่เดียว
   */
  unclaimed_at?: string;
  unclaimed_from_name?: string;
  call_choice?: CallChoice;
  call_choice_at?: string;
  call_choice_by_name?: string;
};

/** `line_oa` = ใบที่มาจาก LINE Bot So Work (28 ต.ค. 2569 · ไม่มีในตัวเลือกของฟอร์ม) */
export type ApplicationReferralSource = 'facebook' | 'tiktok' | 'instagram' | 'flyer' | 'other' | 'line_oa';

export const REFERRAL_SOURCES: ApplicationReferralSource[] = [
  'facebook',
  'tiktok',
  'instagram',
  'flyer',
  'other',
];

export const REFERRAL_SOURCE_LABEL: Record<ApplicationReferralSource, string> = {
  facebook: 'Facebook',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  flyer: 'ใบปลิว',
  other: 'อื่นๆ',
  line_oa: 'LINE OA',
};

export const EDUCATION_LEVELS = [
  'ประถม',
  'ม.ต้น',
  'ม.ปลาย/ปวช.',
  'ปวส./อนุปริญญา',
  'ปริญญาตรี',
  'สูงกว่าปริญญาตรี',
  'อื่นๆ',
];

/**
 * "คนนี้มาจากไหน" (เจ้าของสั่ง 16 ส.ค. 2569: *"แยกให้หน่อยว่าอันไหนมาจากการสมัครใหม่
 * อันไหนมาจาก AI หาให้"*) — server คิดให้ (ดู api/_lib/applicationOriginSql.ts)
 * `undefined` = ยังไม่รู้ (server/schema เก่า) — **ห้ามเดาว่าสมัครเอง**
 */
export type ApplicationOrigin = 'self_apply' | 'ai_found' | 'staff_added';

export const APPLICATION_ORIGIN_LABEL: Record<ApplicationOrigin, string> = {
  self_apply: 'สมัครใหม่',
  ai_found: 'AI หาให้',
  staff_added: 'เจ้าหน้าที่คีย์',
};

/** คำอธิบายยาว — ใช้เป็น title ของชิป (บอกว่าทำไมคนนี้มาอยู่ตรงนี้) */
export const APPLICATION_ORIGIN_HINT: Record<ApplicationOrigin, string> = {
  self_apply: 'ผู้สมัครกรอกใบสมัครเข้ามาเอง ผ่านลิงก์หรือหน้าประกาศ',
  ai_found: 'AI ไปหามาจากฐาน (iRecruit/บอร์ด) แล้วโทรตามก่อน จึงได้ใบสมัครนี้',
  staff_added: 'เจ้าหน้าที่คีย์เข้าระบบเอง (เช่น โทรเข้ามาสมัครทางโทรศัพท์)',
};

/** ⚠️ ทุกค่าต้องมีคู่ `dark:` ครบ (กติกาเดียวกับชิปสถานะ) */
export const APPLICATION_ORIGIN_CLASS: Record<ApplicationOrigin, string> = {
  self_apply: 'bg-sky-500/15 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  ai_found: 'bg-violet-500/15 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  staff_added: 'bg-slate-500/15 text-slate-700 dark:bg-slate-400/15 dark:text-slate-300',
};

/**
 * นับคนตามที่มา — คืนครบทุกช่องเสมอ (0 = ไม่มีคนกลุ่มนั้น ซึ่งเป็นคำตอบ ไม่ใช่ช่องว่าง)
 * `unknown` = ใบที่ server ยังไม่บอกที่มา — แยกออกมาให้เห็น ห้ามยัดรวมกับ "สมัครใหม่"
 */
export function countApplicationsByOrigin(
  items: Array<{ origin?: ApplicationOrigin }>,
): Record<ApplicationOrigin | 'unknown', number> {
  const out = { self_apply: 0, ai_found: 0, staff_added: 0, unknown: 0 };
  for (const it of items) {
    if (it.origin && isApplicationOrigin(it.origin)) out[it.origin] += 1;
    else out.unknown += 1;
  }
  return out;
}

/** กรองตามที่มา · 'all' = ไม่กรอง */
export function filterApplicationsByOrigin<T extends { origin?: ApplicationOrigin }>(
  items: T[],
  origin: ApplicationOrigin | 'all',
): T[] {
  if (origin === 'all') return items;
  return items.filter((it) => it.origin === origin);
}

export function isApplicationOrigin(v: unknown): v is ApplicationOrigin {
  return v === 'self_apply' || v === 'ai_found' || v === 'staff_added';
}

export type ApplicationStatus = 'new' | 'contacted' | 'converted' | 'rejected';

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  'new',
  'contacted',
  'converted',
  'rejected',
];

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  new: 'ใหม่',
  contacted: 'ติดต่อแล้ว',
  converted: 'รับเข้าทำงาน',
  rejected: 'ปฏิเสธ',
};

/**
 * ⚠️ ทุกค่าต้องมีคู่ `dark:` ครบ — เดิมไม่มีเลย โหมดมืดชิป "ใหม่" วัด contrast ได้ 2.66
 * (เกณฑ์ 4.5) เจอตอนตรวจหน้า RM 11 ส.ค. 2569 · ใช้ทั้ง dialog บนบอร์ดและหน้า RM
 */
export const APPLICATION_STATUS_CLASS: Record<ApplicationStatus, string> = {
  new: 'bg-blue-500/15 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  contacted: 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  converted: 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  rejected: 'bg-muted text-muted-foreground dark:bg-slate-800 dark:text-slate-400',
};

export const GENDER_LABEL: Record<string, string> = {
  male: 'ชาย',
  female: 'หญิง',
  other: 'อื่นๆ',
};

/**
 * ใบสมัครทุกงานรวมกัน (ต้องล็อกอิน) — ใช้ที่หน้า "งานสรรหา (RM)"
 * API เดิมรองรับอยู่แล้ว (ไม่ส่ง job_id = ทั้งหมด · ครบทุกใบ — เลิกตัด 500 แถวแล้ว 15 ต.ค. 2569 ·
 * `APPLICATIONS_LIST_MAX` เป็นแค่ราวกันตก และตัดตามสิทธิ์ BU ของผู้ใช้ให้เองแล้ว)
 */
export async function fetchAllJobApplications(
  /** true = ดู **คลังสำรอง (Lead)** แทนรายชื่อทำงาน (ลิสต์ปกติซ่อน Lead เสมอ) */
  leadView = false,
  /** drill-down จากกล่อง dashboard (`?bucket=` — นิยามที่ applicantOverviewSql ฝั่ง server) */
  bucket?: string | null,
  /** true = ดูเฉพาะใบที่ "ยกเลิกข้อมูลผู้สมัคร" (135) — ลิสต์ปกติไม่มีใบเหล่านี้ */
  cancelledView = false,
  /**
   * true = นัดหมายของ **ทุกคน** (แท็บติดตามนัดหมาย ปุ่ม "ทุกคน" · 10 ต.ค. 2569) — server ให้เฉพาะ supervisor ขึ้นไป
   * (ต่ำกว่านั้นได้ลิสต์เดิม) · ได้แต่แถวนัด ห้ามใช้เป็นข้อมูลของแท็บอื่น
   */
  everyoneAppointments = false,
  /** true = แท็บการติดต่อของ **ทุกคน** (10 พ.ย. 2569) — ได้แต่ใบที่มีคนเก็บ พร้อมชื่อคนเก็บ · ห้ามใช้กับแท็บอื่น */
  everyoneContact = false,
  /** BU ของการ์ดที่กดมา (`?bu=` · ถังการ์ด "ต้องทำ" ของภาพรวม) */
  bucketBu: string | null = null,
  /** ขอเฉพาะ N ใบล่าสุด (ชุดแรกให้แถวขึ้นเร็ว · 2 ธ.ค. 2569) · ไม่ส่ง = ทั้งหมด */
  first: number | null = null,
): Promise<PublicApplication[]> {
  const qs = new URLSearchParams();
  if (first) qs.set('first', String(first));
  if (leadView) qs.set('lead', '1');
  if (bucket) qs.set('bucket', bucket);
  if (bucket && bucketBu) qs.set('bu', bucketBu);
  if (cancelledView) qs.set('cancelled', '1');
  if (everyoneAppointments) {
    qs.set('view', 'appointments');
    qs.set('scope', 'all');
  } else if (everyoneContact) {
    qs.set('view', 'contact');
    qs.set('scope', 'all');
  }
  const r = await apiFetch(`/api/job-applications${qs.size > 0 ? `?${qs}` : ''}`);
  if (!r.ok) throw new Error('โหลดรายชื่อผู้สมัครไม่สำเร็จ');
  const data = (await r.json()) as { items?: PublicApplication[] };
  return data.items ?? [];
}

/**
 * เจ้าหน้าที่คีย์ใบสมัครเอง (ฟอร์ม "เพิ่มข้อมูลผู้สมัคร" ของหน้างานสรรหา RM)
 * ⚠️ ลงตารางเดียวกับใบสมัครจากลิงก์ — ดูเหตุผลที่ api/_handlers/job-applications.ts
 */
export async function createApplicationByStaff(input: {
  /** ผูกใบขอ (เปิดฟอร์มจากป๊อป "ดูรายชื่อ" ของใบ) · null = สมัครทั่วไป */
  job_id?: string | null;
  /** BU ของกล่องลอย — บัญชีที่ดูทุก BU ต้องส่ง (QA 5 ธ.ค. 2569) · ล็อก BU ไม่ต้องส่ง */
  department_code?: string | null;
  /** กล่องลอยที่เลือกในช่องตำแหน่ง (รหัสประเภท · 3 ธ.ค. 2569) — server ผูกประกาศล่าสุดของกล่อง · ใช้เมื่อไม่ผูกใบขอ */
  standalone_kind?: string | null;
  job_title?: string | null;
  unit_name?: string | null;
  first_name: string;
  last_name: string;
  phone: string;
  /** ไม่บังคับ (21 ต.ค. 2569) */
  age: number | null;
  gender: string | null;
  line_id?: string | null;
  province?: string | null;
  district?: string | null;
  position_interest?: string | null;
  specific_type?: string | null;
  education?: string | null;
  responsible_name?: string | null;
  channel_id?: string | null;
  channel_label?: string | null;
  license_types?: string[];
  /** ส่ง AI โทร / ไม่ส่ง (เก็บไปโทรเอง) — 21 ต.ค. 2569 */
  call_mode?: 'ai' | 'manual';
  /** PDPA (15 ต.ค. 2569) — เจ้าหน้าที่ยืนยันว่าผู้สมัครยินยอมแล้ว · server ไม่รับใบถ้าไม่ใช่ true */
  pdpa_consent: boolean;
}): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'บันทึกผู้สมัครไม่สำเร็จ');
  }
  const body = (await r.json()) as { item: PublicApplication };
  return body.item;
}

/**
 * "เก็บ Lead" / "ลบ Lead" — ปัดใบออกจากรายชื่อทำงาน (หายจากทุกแท็บ) หรือเรียกกลับ
 * เจ้าของเคาะ 11–12 ส.ค. 2569: "ตามระบบเดิมเป๊ะ — ปัดออกจากคิว" + มีตัวกรองเรียกคืนดู
 * · 503 = ยังไม่รัน migration 083 · 403 = ใบของแผนกอื่น
 */
export async function setJobApplicationLead(
  id: string,
  lead: boolean,
): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, lead }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || (lead ? 'เก็บ Lead ไม่สำเร็จ' : 'ลบ Lead ไม่สำเร็จ'));
  }
  const body = (await r.json()) as { item: PublicApplication };
  return body.item;
}

/** รายชื่อผู้สมัครของงานหนึ่งใบ (ต้องล็อกอิน) */
export async function fetchJobApplications(jobId: string): Promise<PublicApplication[]> {
  const r = await apiFetch(`/api/job-applications?job_id=${encodeURIComponent(jobId)}`);
  if (!r.ok) throw new Error('โหลดรายชื่อผู้สมัครไม่สำเร็จ');
  const body = (await r.json()) as { items?: PublicApplication[] };
  return Array.isArray(body.items) ? body.items : [];
}

/** จำนวนผู้สมัครต่อ job_id ทั้งบอร์ด (สำหรับ badge) */
export async function fetchJobApplicationCounts(): Promise<Record<string, number>> {
  return (await fetchJobApplicantBreakdown()).counts;
}

/** ยอดผู้สมัครต่อใบขอ + แยกตามที่มา (AI หามา / สมัครใหม่ / เจ้าหน้าที่คีย์) */
export type JobApplicantBreakdown = {
  counts: Record<string, number>;
  /** ไม่มีคีย์ของใบไหน = server ยังบอกที่มาไม่ได้ (ห้ามตีความว่าเป็นศูนย์) */
  byOrigin: Record<string, Partial<Record<ApplicationOrigin, number>>>;
  /**
   * ยอด Lead ต่อใบขอ — ใบที่ถูกปัดเข้าคลัง ไม่ถูกนับใน `counts`
   * โชว์เป็นเลขที่สองข้างยอดผู้สมัคร (เจ้าของเคาะ 17 ส.ค. 2569)
   */
  leadCounts: Record<string, number>;
  /**
   * ส่ง AI โทรแล้วกี่คน จากกี่คน ต่อใบขอ (22 ก.ย. 2569) — ไม่มีคีย์ของใบไหน =
   * server ยังบอกไม่ได้ (ห้ามตีเป็น 0/0)
   */
  aiCounts: Record<string, { sent: number; total: number; called?: number }>;
  /** ผู้สมัครต่อกล่องลอย (16 พ.ย. 2569 · ชุดเดียวกับปุ่ม "ดูรายชื่อ" บนการ์ดกล่องลอย) · null = server ยังบอกไม่ได้ */
  standaloneCounts: Record<string, number> | null;
};

/**
 * หน้าเดียวกันขอยอดนี้ 2 ที่พร้อมกัน (หน้ารายการใบขอ + กล่องงาน) ⇒ ใช้คำขอเดียวกัน (4 ธ.ค. 2569 · วัดบนเว็บจริงยิงซ้ำ 2 รอบ 3 วิ + 7 วิ)
 * จำไว้แค่ระหว่างคำขอยังไม่เสร็จ — เสร็จแล้วขอใหม่ได้ทันที (ยอดไม่ค้าง)
 */
let breakdownInflight: Promise<JobApplicantBreakdown> | null = null;
export function fetchJobApplicantBreakdown(): Promise<JobApplicantBreakdown> {
  if (!breakdownInflight) {
    breakdownInflight = fetchJobApplicantBreakdownOnce().finally(() => {
      breakdownInflight = null;
    });
  }
  return breakdownInflight;
}
async function fetchJobApplicantBreakdownOnce(): Promise<JobApplicantBreakdown> {
  const r = await apiFetch('/api/job-applications?counts=1');
  // 🔴 โหลดไม่ได้ต้องโยน (QA 5 ต.ค. 2569) — เดิมคืนก้อนว่าง ⇒ กล่องงานขึ้น "ยังไม่มีผู้สมัคร" ทุกใบตอน server ตอบ 500
  if (!r.ok) throw new Error('โหลดยอดผู้สมัครไม่สำเร็จ');
  const body = (await r.json()) as {
    counts?: Record<string, number>;
    countsByOrigin?: Record<string, Partial<Record<ApplicationOrigin, number>>>;
    leadCounts?: Record<string, number>;
    aiCounts?: Record<string, { sent: number; total: number; called?: number }>;
    standaloneCounts?: Record<string, number>;
  };
  return {
    standaloneCounts: body.standaloneCounts ?? null,
    counts: body.counts ?? {},
    byOrigin: body.countsByOrigin ?? {},
    leadCounts: body.leadCounts ?? {},
    aiCounts: body.aiCounts ?? {},
  };
}

/**
 * ข้อความสรุปที่มาไว้แปะบนการ์ดใบขอ — "AI หามา 3 · สมัครใหม่ 5"
 * คืน null เมื่อยังไม่รู้ที่มาเลย (ไม่ขึ้นบรรทัดดีกว่าขึ้นเลขที่เชื่อไม่ได้)
 */
export function applicantOriginSummary(
  byOrigin: Partial<Record<ApplicationOrigin, number>> | undefined,
): string | null {
  if (!byOrigin) return null;
  const parts: string[] = [];
  const ai = byOrigin.ai_found ?? 0;
  const self = byOrigin.self_apply ?? 0;
  const staff = byOrigin.staff_added ?? 0;
  if (ai > 0) parts.push(`AI หามา ${ai}`);
  if (self > 0) parts.push(`สมัครใหม่ ${self}`);
  if (staff > 0) parts.push(`เจ้าหน้าที่คีย์ ${staff}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** ดึงไฟล์แนบของใบสมัคร (base64) เพื่อดาวน์โหลด (ต้องล็อกอิน) */
export async function fetchApplicationDocument(
  id: string,
): Promise<{ filename: string; mime: string; dataBase64: string }> {
  const r = await apiFetch(`/api/job-application-document?id=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error('โหลดไฟล์แนบไม่สำเร็จ');
  return (await r.json()) as { filename: string; mime: string; dataBase64: string };
}

/** อัปเดตสถานะ / โน้ตของทีมงานสำหรับใบสมัคร */
export async function updateJobApplication(
  id: string,
  patch: { status?: ApplicationStatus; admin_note?: string | null },
): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'อัปเดตสถานะไม่สำเร็จ');
  }
  const body = (await r.json()) as { item: PublicApplication };
  return body.item;
}

/**
 * บันทึกผลติดตามนัด "มาตามนัด/ไม่มา/เลื่อนนัด" (migration 089) — append-only ล่าสุดชนะ
 * server บังคับ: บันทึกได้ตั้งแต่วันนัด (เวลาไทย) เป็นต้นไป · 503 = ยังไม่รัน 089
 */
export async function recordAppointmentAttendance(input: {
  applicationId: string;
  appointmentAt: string;
  result: 'showed' | 'no_show' | 'rescheduled' | 'passed' | 'not_passed';
  note?: string | null;
}): Promise<void> {
  const r = await apiFetch('/api/application-attendance', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'บันทึกผลนัดไม่สำเร็จ');
  }
}

/**
 * แก้ข้อมูลผู้สมัครจากป๊อปรายละเอียด (เจ้าของสั่ง 1 ต.ค. 2569)
 * ส่ง **เฉพาะช่องที่เปลี่ยน** (`profilePatchFromDraft`) · server ตรวจซ้ำ + จด log ว่าใครแก้ (ไม่โชว์บนจอ)
 * ⚠️ เบอร์ไม่อยู่ในนี้ — ใช้ `fixApplicationPhone`
 */
export async function updateApplicationProfile(
  id: string,
  profile: import('@/lib/applicantProfileEdit').ProfilePatch,
): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, profile }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'บันทึกข้อมูลผู้สมัครไม่สำเร็จ');
  }
  return ((await r.json()) as { item: PublicApplication }).item;
}

/**
 * ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (เจ้าของ Choice 8 ธ.ค. 2569 "คนกดย้าย BU เอง")
 * server เช็กสิทธิ์ BU ปลายทาง + จด log ว่าใครย้าย · ผูกใบขอแล้วย้ายไม่ได้
 */
export async function moveApplicationBu(id: string, bu: string): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, move_bu: bu }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'ย้าย BU ไม่สำเร็จ');
  }
  return ((await r.json()) as { item: PublicApplication }).item;
}

/** แท็บ "ประวัติการสมัคร" — ใบอื่นของเบอร์เดียวกัน (เฉพาะที่ผู้ใช้มีสิทธิ์เห็น) */
export type ApplicantHistoryItem = {
  id: string;
  created_at: string;
  job_title: string | null;
  unit_name: string | null;
  position_interest: string | null;
  status: string;
  channel_label: string | null;
  /** ใบที่เปิดดูอยู่ (21 ต.ค. 2569 — ประวัตินับใบนี้ด้วย ให้ตรงกับป้าย "สมัคร N ครั้ง") */
  is_current?: boolean;
};

/** แท็บ "การโทร" — สายจาก AI ของใบนี้ */
export type ApplicantAiCall = {
  id: number;
  status: string;
  created_at: string;
  result_at: string | null;
  outcome: string | null;
  attempts: number;
  next_attempt_at: string | null;
};

/** แท็บ "การโทร" — สายที่เจ้าหน้าที่ถือไปโทร + ผลที่บันทึก */
export type ApplicantStaffCall = {
  id: string;
  held_at: string;
  held_by_name: string | null;
  released_at: string | null;
  release_reason: string | null;
  outcome: string | null;
  note: string | null;
};

/** แท็บ "การโทร" — ทุกครั้งที่กดปุ่มโทร (21 ต.ค. 2569 · แบบ iRecruit "โทรหาผู้สมัครโดย …") */
export type ApplicantDialCall = {
  id: string;
  at: string;
  by_name: string | null;
};

export type ApplicantDetailExtras = {
  history: ApplicantHistoryItem[];
  aiCalls: ApplicantAiCall[];
  staffCalls: ApplicantStaffCall[];
  dialCalls: ApplicantDialCall[];
  /** ประวัตินัดหมายข้ามทุกใบของคนนี้ (24 พ.ย. 2569 · `src/lib/appointmentHistory.ts`) */
  appointmentHistory: ApplicantAppointmentHistoryItem[];
};

/**
 * ของประกอบป๊อปรายละเอียด (อ่านอย่างเดียว)
 * 🔴 ล้ม = throw (QA 5 ต.ค. 2569) — ป๊อปจับเองแล้วขึ้น "โหลดไม่ได้" แทน "ยังไม่มีการโทร"
 */
export async function fetchApplicantDetailExtras(id: string): Promise<ApplicantDetailExtras> {
  const r = await apiFetch(`/api/job-applications?detail_of=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error('โหลดประวัติผู้สมัครไม่ได้');
  const body = (await r.json()) as Partial<ApplicantDetailExtras>;
  return {
    history: body.history ?? [],
    aiCalls: body.aiCalls ?? [],
    staffCalls: body.staffCalls ?? [],
    dialCalls: body.dialCalls ?? [],
    appointmentHistory: body.appointmentHistory ?? [],
  };
}

/** แท็บ "ติดตามนัดหมาย" — ผลติดตามนัดทุกครั้ง (ล่าสุดก่อน) */
export type AttendanceLogItem = {
  id: string;
  appointmentAt: string;
  result: 'showed' | 'no_show' | 'rescheduled';
  note: string | null;
  recordedByName: string | null;
  createdAt: string;
};

/** 🔴 ล้ม = throw (QA 5 ต.ค. 2569) — ป๊อปขึ้น "โหลดไม่ได้" แทน "ยังไม่มีผลติดตามนัด" */
export async function fetchAttendanceLogs(applicationId: string): Promise<AttendanceLogItem[]> {
  const r = await apiFetch(`/api/application-attendance?applicationId=${encodeURIComponent(applicationId)}`);
  if (!r.ok) throw new Error('โหลดผลติดตามนัดไม่ได้');
  return ((await r.json()) as { items?: AttendanceLogItem[] }).items ?? [];
}

/**
 * แก้เบอร์โทรของใบสมัคร (ใบที่ติดธง "เบอร์ใช้โทรไม่ได้" — migration 087)
 * server บังคับให้เบอร์ใหม่เป็นมือถือที่แปลง E.164 ได้ (400 ถ้าไม่ผ่าน) + audit ให้
 */
export async function fixApplicationPhone(id: string, phone: string): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, phone }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'แก้เบอร์ไม่สำเร็จ');
  }
  const body = (await r.json()) as { item: PublicApplication };
  return body.item;
}

/**
 * "เก็บไปติดต่อ" / คืน — เก็บแล้วใบไปโผล่แท็บการติดต่อของคนเก็บคนเดียว
 * (เจ้าของสั่ง 13 ส.ค. 2569) · 409 = มีคนอื่นเก็บไปก่อน · 503 = ยังไม่รัน migration 079
 */
export async function claimJobApplication(id: string, claim: boolean): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, claim }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || (claim ? 'เก็บไปติดต่อไม่สำเร็จ' : 'คืนไม่สำเร็จ'));
  }
  const body = (await r.json()) as { item: PublicApplication };
  return body.item;
}

/**
 * เลือกวิธีโทร — เส้นเดียวของทั้งปุ่ม **"เก็บไปโทรเอง"** (`manual` = จองใบ + ล็อกเบอร์
 * กัน AI ทับ · รวมสองปุ่มเดิมเข้าด้วยกันตามที่เจ้าของเคาะ 22 ส.ค. 2569) และปุ่ม
 * **"ส่ง AI โทร"** (`ai`) ในกอง "เลือกวิธีโทร"
 *
 * ⚠️ `skipped` ต้องเอาไปโชว์เสมอ — บางใบเก็บได้แต่ล็อกเบอร์ไม่ได้ (ไม่มีเบอร์/ไม่ผูกใบขอ)
 * ซึ่งแปลว่า AI ยังโทรทับได้ · กลืนทิ้ง = คนเข้าใจผิดว่าปลอดภัยแล้ว
 */
export type CallChoiceOutcome = {
  choice: 'manual' | 'ai' | 'release';
  done: number;
  skipped: Array<{ name: string; reason: string }>;
  /** ส่ง AI: โทรเสร็จกี่โมง · กี่คนเลื่อนไปโทรวันรุ่งขึ้น (9 ธ.ค. 2569) */
  pace?: AiCallPaceSummary | null;
};

export async function chooseApplicationCall(
  ids: string[],
  /** `release` = ปุ่ม "ลบออก" ในแท็บการติดตาม — ส่งกลับเป็นใบว่าง (ปลดจอง + ถอด Lead + คืนล็อกเบอร์ · 1 ต.ค. 2569) */
  choice: 'manual' | 'ai' | 'release',
  /**
   * ส่ง AI ใบที่ยังไม่ผูกใบขอ (รายชื่อ iRecruit ฯลฯ · 15 ต.ค. 2569):
   * ใบขอ = ผูกใบนี้ก่อนส่ง · `'greet'` = ส่งบททักทายทั่วไป ไม่ผูกใบขอ
   */
  bindJob?: { id: string; title?: string | null; unitName?: string | null } | 'greet' | null,
): Promise<CallChoiceOutcome> {
  const r = await apiFetch('/api/application-call-choice', {
    method: 'POST',
    body: JSON.stringify({
      ids,
      choice,
      ...(bindJob === 'greet'
        ? { greeting: true }
        : bindJob
          ? { job_id: bindJob.id, job_title: bindJob.title ?? null, unit_name: bindJob.unitName ?? null }
          : {}),
    }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    const fallback =
      choice === 'manual' ? 'เก็บไปโทรเองไม่สำเร็จ' : choice === 'release' ? 'ลบออกไม่สำเร็จ' : 'ส่ง AI โทรไม่สำเร็จ';
    throw new Error(body?.message || fallback);
  }
  // 🔴 คำตอบไม่ครบรูป ห้ามพังที่ `skipped.length` (QA 5 ต.ค. 2569: ขึ้นอังกฤษดิบ "reading 'length'")
  const out = (await r.json().catch(() => null)) as Partial<CallChoiceOutcome> | null;
  return {
    choice: out?.choice ?? choice,
    done: out?.done ?? 0,
    skipped: Array.isArray(out?.skipped) ? out.skipped : [],
    ...(out?.pace ? { pace: out.pace } : {}),
  };
}

/**
 * "กดโทร" — จดเวลาที่ยกหูโทรออก (095 · เจ้าของสั่ง 17 ส.ค. 2569 ข้อ 5 ของงานสรรหา)
 * กดซ้ำได้: ครั้งแรกเขียน `dialed_first_at` ครั้งเดียวถาวร ครั้งหลังขยับแค่ครั้งล่าสุด
 * 503 = ยังไม่รัน migration 095
 */
export async function markApplicationDialed(id: string): Promise<{
  dialed_first_at: string | null;
  dialed_last_at: string | null;
  dial_count: number;
}> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, dial: true }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'จดเวลาโทรไม่สำเร็จ');
  }
  return (await r.json()) as {
    dialed_first_at: string | null;
    dialed_last_at: string | null;
    dial_count: number;
  };
}

/**
 * บันทึกขั้นในกระบวนการจ้าง / เช็คลิสต์ (094)
 * ส่งเฉพาะฟิลด์ที่ต้องการเปลี่ยน — ไม่ส่ง = ไม่แตะของเดิม
 */
export async function saveSelectionProgress(
  id: string,
  patch: { selection_status?: SelectionStatus | null; prep_checklist?: PrepChecklist },
): Promise<PublicApplication> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
  if (!r.ok) {
    const data = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
    throw new Error(data.message || data.error || `บันทึกไม่สำเร็จ (HTTP ${r.status})`);
  }
  const data = (await r.json()) as { item: PublicApplication };
  return data.item;
}

/**
 * ยกเลิกข้อมูลผู้สมัคร (ซ่อนจากรายชื่อหลัก AI ไม่โทรเอง) / กู้คืน — 135 · Choice ของเจ้าของ 4 ต.ค. 2569
 */
export async function setApplicationCancelled(id: string, cancelled: boolean, reason?: string | null): Promise<void> {
  const r = await apiFetch('/api/job-applications', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, cancelled, cancel_reason: reason ?? null }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || (cancelled ? 'ยกเลิกข้อมูลไม่สำเร็จ' : 'กู้คืนไม่สำเร็จ'));
  }
}

/** ช่องทางหลักให้หน้าสมัครเลือก — รายการเดียวกับหน้าจัดช่องทาง (เจ้าของ 28 ต.ค. 2569 "ยึดตาม /recruit/channels") · ไม่ต้องล็อกอิน */
export type PublicChannel = { id: string; name: string; children: Array<{ id: string; name: string }> };
export async function fetchPublicChannels(): Promise<PublicChannel[]> {
  const r = await apiFetch('/api/public/channels');
  if (!r.ok) return [];
  const data = (await r.json().catch(() => null)) as { channels?: PublicChannel[] } | null;
  return Array.isArray(data?.channels) ? data.channels : [];
}

/**
 * ═══ หน้าผู้สมัคร/การติดต่อ/นัดหมาย โหมดทีละหน้า (3 ธ.ค. 2569 · `docs/plan-rm-paging-2569-12-03.md`) ═══
 * server คิดเลขทุกชิป/แท็บ/แถบกรองด้วยตัวคิดเดียวกับหน้าเว็บ (`rmListModel.ts`) แล้วส่งแค่แถวของหน้าที่ดู
 * `rev` = เวลาที่ขอของสด (server จำใบที่โหลด 60 วิต่อ rev) · `all` = ทุกแถวที่กรองอยู่ (ส่งออก) · `find` = หาใบเดียว (?open=)
 */
export type RmPageResponse = {
  total: number;
  page: number;
  size: number;
  loaded: number;
  filteredCount: number;
  tabCounts: Record<import('./recruitRm').RmTab, number>;
  listViewCounts: Record<string, number>;
  facets: import('./facetEngine').FacetView<import('./applicantFilters').ApplicantFacetKey>[];
  contactChipCounts: Record<import('./recruitRm').ContactChip, number>;
  appointmentBoard: import('./appointmentBoard').AppointmentBoard;
  appointmentPlaces: { total: number; places: import('./appointmentPlaces').AppointmentPlaceSummary[] };
  elsewhere: Array<{ tab: import('./recruitRm').RmTab; n: number }>;
  dayRows: PublicApplication[];
  rows: PublicApplication[];
  found?: PublicApplication | null;
  foundShown?: boolean;
};

export async function fetchRmPage(input: {
  state: import('./rmListModel').RmListState;
  page: number;
  size: number;
  rev: number;
  leadView: boolean;
  cancelledView: boolean;
  everyoneAppointments: boolean;
  everyoneContact: boolean;
  all?: boolean;
  find?: string | null;
  signal?: AbortSignal;
}): Promise<RmPageResponse> {
  const qs = new URLSearchParams({ paged: '1', state: JSON.stringify(input.state), page: String(input.page), size: String(input.size), rev: String(input.rev) });
  if (input.leadView) qs.set('lead', '1');
  if (input.cancelledView) qs.set('cancelled', '1');
  if (input.everyoneAppointments) {
    qs.set('view', 'appointments');
    qs.set('scope', 'all');
  } else if (input.everyoneContact) {
    qs.set('view', 'contact');
    qs.set('scope', 'all');
  }
  if (input.all) qs.set('all', '1');
  if (input.find) qs.set('find', input.find);
  const r = await apiFetch(`/api/job-applications?${qs}`, { signal: input.signal });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || 'โหลดรายชื่อผู้สมัครไม่สำเร็จ');
  }
  return (await r.json()) as RmPageResponse;
}

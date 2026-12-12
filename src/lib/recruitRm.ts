import { fullDaysSince } from '@/lib/fullDays';
import { toYmdBangkok } from '@/lib/dateTh';
import { isOverAge, overAgeReason } from '@/lib/applicantAge';
import { aiBlockBoxOf } from '@/lib/aiBlockReasons';
import { isNoCallView, noCallViewOf, type NoCallView } from '@/lib/applicantNoCall';
import { aiQueueStatusOf } from '@/lib/applicantAiQueueStatus';
import { isInterestedApplicant, isNotInterestedApplicant } from '@/lib/applicantCallOutcome';
import type { UserRole } from '@/types';
import type { ToneKey } from '@/lib/designTokens';
/**
 * งานสรรหา (RM) — นิยามกลางของหน้า `/recruit/rm`
 *
 * โจทย์จากเจ้าของ (11 ส.ค. 2569): เอาโครง 3 แท็บของระบบเดิม (Bootstrap 4 + DataTables)
 * มา**ครอบข้อมูลที่มีอยู่แล้ว** — ไม่สร้างข้อมูลชุดใหม่ ไม่ทำของเดิมหาย และหัวใจคือ
 * **ต้องรู้ว่าใครสมัครมางานไหน**
 *
 * ═══ ออกแบบ: 3 แท็บ = 3 มุมของ "ใบสมัครจากบอร์ดรับสมัคร" ที่ระบบเก็บอยู่แล้ว ═══
 *
 * ตาราง `job_applications` (หน้า /apply) เก็บครบอยู่แล้ว: ใครสมัคร (ชื่อ/เบอร์/จังหวัด)
 * · สมัครงานไหน (`job_id` + `job_title` + `unit_name`) · เข้ามาทางไหน (`referral_source`)
 * · สถานะ (`new → contacted → converted / rejected`) — เดิมดูได้ทีละใบขอผ่าน dialog
 * บนบอร์ดเท่านั้น สิ่งที่ขาดคือ "มุมมองรวมทุกงาน" ซึ่งคือหน้านี้
 *
 * | แท็บ            | เห็นใคร                       | คือขั้นไหนของงานสรรหา |
 * |-----------------|-------------------------------|------------------------|
 * | ข้อมูลผู้สมัคร   | ทุกใบสมัคร ทุกสถานะ           | คลังรวม                |
 * | การติดต่อ       | `new` + `contacted`           | ยังต้องโทร/กำลังคุย     |
 * | ติดตามนัดหมาย   | `converted`                   | รับแล้ว ตามนัด/เริ่มงาน |
 *
 * ⚠️ ทั้งสามแท็บอ่านจากชุดเดียวกัน กรองด้วยสถานะ — เปลี่ยนสถานะใบสมัคร (ผ่าน dialog
 * เดิมบนบอร์ด หรือปุ่มในหน้านี้เมื่อต่อ API แล้ว) คนจะย้ายแท็บเอง ไม่มีข้อมูลสองชุด
 *
 * ⚠️ สถานะ/สี/ป้าย ใช้ของที่มีอยู่แล้วใน `publicApplicationsApi.ts`
 * (APPLICATION_STATUS_LABEL / _CLASS) — ไม่ประดิษฐ์ชุดใหม่มาชนกัน
 *
 * ไฟล์นี้ pure ทั้งไฟล์ — เทสต์ที่ `tests/api/recruitRm.test.ts`
 */
import type {
  ApplicationReferralSource,
  ApplicationStatus,
  PublicApplication,
} from '@/lib/publicApplicationsApi';

/** แท็บของหน้า — ตามลำดับใน HTML เดิม (panel0/1/2) */
export const RM_TABS = ['candidates', 'contact', 'appointments'] as const;
export type RmTab = (typeof RM_TABS)[number];

/**
 * ชื่อแท็บ — 🔴 ชุดเดียวกับแถบแท็บของกล่องงาน (`BOARD_VIEW_TABS` ใน JobBoardView · มีเทสต์คุมให้ตรงกัน)
 * เจ้าของเรียงเอง 30 ก.ย. 2569 ตามแบบ iRecruit: *"กล่องงาน > ผู้สมัคร > การติดตาม > ติดตามนัดหมาย > ภาพรวม"*
 */
export const RM_TAB_LABEL: Record<RmTab, string> = {
  candidates: 'ผู้สมัคร',
  contact: 'การติดต่อ',
  appointments: 'ติดตามนัดหมาย',
};

/** สถานะใบสมัครที่แต่ละแท็บมองเห็น — null = เห็นทุกสถานะ */
export const RM_TAB_STATUSES: Record<RmTab, ApplicationStatus[] | null> = {
  candidates: null,
  contact: ['new', 'contacted'],
  // 🔴 server ใช้นิยามเดียวกันกับมุมมอง "ทุกคน" (`status = 'converted'` ใน buildApplicationsListQuery) — แก้ที่นี่ต้องแก้ที่นั่น
  appointments: ['converted'],
};

/**
 * แท็บติดตามนัดหมาย: ของฉัน / ทุกคน (QA รอบ 2 ข้อ 4 · เจ้าของ Choice 10 ต.ค. 2569 "ปุ่ม ของฉัน / ทุกคน")
 * ของฉัน = ค่าเริ่ม (ของใครของมัน — กันสองคนโทรหาคนเดียวกัน) · ทุกคน = นัดของทุกคนใน BU ที่เห็นได้
 * ปุ่มโผล่เฉพาะ supervisor ขึ้นไป — server ตัดสินซ้ำเอง (`wantsEveryoneAppointments`)
 */
export const RM_APPOINTMENT_SCOPES = ['mine', 'all'] as const;
export type RmAppointmentScope = (typeof RM_APPOINTMENT_SCOPES)[number];

/** ป้าย "เก็บโดย …" ในแท็บการติดต่อปุ่ม "ทุกคน" — ของฉันไม่ขึ้น · ไม่รู้ชื่อ = null */
export function claimerOf(r: Pick<PublicApplication, 'claimed_by_me' | 'claimed_by_name' | 'lead_by_me' | 'lead_by_name' | 'claimed' | 'is_lead'>): string | null {
  if (r.claimed_by_me || (r.is_lead && r.lead_by_me && !r.claimed)) return null;
  const name = r.claimed ? r.claimed_by_name : r.is_lead ? r.lead_by_name : null;
  return name?.trim() || null;
}

/**
 * แท็บผู้สมัคร: คนนี้มีคนเก็บไปโทรแล้วหรือยัง (เจ้าของ 17 พ.ย. 2569 "LBM6903002 … จะรู้ได้ไงว่าเขาเก็บไปโทรหรือยังไม่เก็บ")
 * ทุกแถวมีบรรทัดนี้เสมอ (ยังไม่มีคนเก็บก็บอก) — ป้ายไม่โผล่/หายตามสถานะ แถวไม่กระโดด
 * ถือสาย (hold/claim) มาก่อน Lead · ของฉันเขียน "ฉัน"
 * ชื่อคนเก็บของคนอื่นไม่ส่งมาที่ลิสต์นี้ (เจ้าของ 13 ส.ค. 2569 "คนอื่นจะไม่เห็นชื่อคนที่เก็บไป") ⇒ ไม่มีชื่อ = "มีคนเก็บไปโทรแล้ว"
 */
export function rmKeptLine(
  r: Pick<PublicApplication, 'claimed' | 'claimed_by_me' | 'claimed_by_name' | 'is_lead' | 'lead_by_me' | 'lead_by_name'>,
  hold?: { heldByName: string | null; mine: boolean } | null,
): { kept: boolean; text: string } {
  const who = (mine: boolean | undefined, name: string | null | undefined) => (mine ? 'ฉัน' : name?.trim() || null);
  const claimText = (n: string | null) => (n ? `เก็บไปโทรแล้ว · ${n}` : 'มีคนเก็บไปโทรแล้ว');
  if (hold) return { kept: true, text: claimText(who(hold.mine, hold.heldByName)) };
  if (r.claimed) return { kept: true, text: claimText(who(r.claimed_by_me, r.claimed_by_name)) };
  if (r.is_lead) {
    const n = who(r.lead_by_me, r.lead_by_name);
    return { kept: true, text: n ? `อยู่ในการติดต่อ · ${n}` : 'อยู่ในการติดต่อแล้ว' };
  }
  return { kept: false, text: 'ยังไม่มีคนเก็บ' };
}

export const RM_APPOINTMENT_SCOPE_LABEL: Record<RmAppointmentScope, string> = {
  mine: 'ของฉัน',
  all: 'ทุกคน',
};

export function isRmAppointmentScope(v: unknown): v is RmAppointmentScope {
  return typeof v === 'string' && (RM_APPOINTMENT_SCOPES as readonly string[]).includes(v);
}

/**
 * เห็นปุ่ม "ทุกคน" ไหม — ทุกบัญชีที่ล็อกอิน (เจ้าของ 21 ต.ค. 2569 "ให้เห็นไปหมดเลย" · Choice "ทุกคนเห็นหมด ค่าเริ่ม = ทุกคน")
 * เดิม supervisor ขึ้นไป (10 ต.ค.) · กติกาเดียวกับ server (`wantsEveryoneAppointments`) · สิทธิ์ BU ยังอยู่
 */
export function canSeeEveryoneAppointments(role: UserRole | null | undefined): boolean {
  return !!role;
}

/**
 * ใบนี้อยู่ในแท็บนี้ไหม — นิยามแท็บที่เดียวของทั้งระบบ (ตัวนับบนแท็บ + ตัวกรองใช้ร่วมกัน)
 *
 * เจ้าของเปลี่ยนความหมายแท็บ "การติดต่อ" 13 ส.ค. 2569: จาก "สถานะ new+contacted"
 * เป็น **"ใบที่ฉันเก็บมาติดต่อ"** (เลือกจากกล่องงานแล้วมาโผล่ที่นี่ · ของใครของมัน —
 * server กรองใบที่คนอื่นเก็บออกจาก feed อยู่แล้ว ฝั่งนี้แค่แยก "ของฉัน" ออกจาก "ยังว่าง")
 * · ใบที่เก็บแล้วออกจากแท็บ "ข้อมูลผู้สมัคร" (ไปอยู่การติดต่อแทน — ไม่โผล่สองที่ให้งง)
 */
export function isInRmTab(
  r: PublicApplication,
  tab: RmTab,
  /** แท็บการติดต่อปุ่ม "ทุกคน" (10 พ.ย. 2569) — "เก็บไว้" = ใครเก็บก็นับ ไม่ใช่แค่ของฉัน */
  everyone = false,
): boolean {
  // ⚠️ **คนที่ตอบว่าไม่สนใจ กลับเข้าคลังกลาง** (เจ้าของสั่ง 13 ส.ค. 2569:
  // "กรณีคนไม่สนใจให้ไปอยู่ในนี้" ชี้ที่แท็บรายชื่อผู้สมัคร)
  // เหตุผล: งาน**ใบนั้น**จบแล้ว ไม่ต้องตามต่อ แต่ **คนยังอยู่ในระบบ** เอาไปเสนอ
  // งานอื่นได้ · ถ้าปล่อยค้างในถัง "การติดต่อ" ของคนเก็บ จะเป็นงานค้างที่ไม่มีวันจบ
  // และคนคนนั้นจะหายจากคลังกลางไปเฉย ๆ
  // "เก็บไว้ทำงานต่อ" = เก็บไปติดต่อ (claim) **หรือ** เก็บ Lead (เจ้าของสั่ง 14 ส.ค. 2569:
  // "เก็บ Lead → รายชื่อไปอยู่ที่การติดต่อแทน" · เดิม Lead หายเข้าคลังสำรอง)
  // 🔴 ของใครของมัน (Journey 4 ต.ค. 2569): Lead นับเฉพาะที่ผู้ดูเก็บ — server ซ่อน Lead ของคนอื่นแล้ว
  // `lead_by_me` ไม่มากับแถว (server เก่า) = ถือตาม is_lead เหมือนเดิม
  const kept = everyone ? r.claimed === true || r.is_lead === true : r.claimed_by_me === true || (r.is_lead === true && r.lead_by_me !== false);
  /**
   * 🔴 ตอบไม่สนใจแล้ว = กลับคลังกลาง — **ยกเว้นเก็บมาหลังผลนั้น** (QA 5 ต.ค. 2569 · เจ้าของเจอเอง:
   * "เก็บชื่อจากหน้าผู้สมัครแล้วไม่ไปหน้าการติดต่อ") — เดิมเช็คผลก่อนเสมอ ⇒ กดเก็บคนที่ไม่สนใจ ระบบล็อกเบอร์ให้
   * แต่ชื่อค้างหน้าผู้สมัคร หาไม่เจอ ถอยไม่ได้ · ผลไม่สนใจที่มา **หลัง** การเก็บ ยังพากลับคลังกลางตามเดิม (13 ส.ค.)
   */
  if (isClosedByCallOutcome(r) && !(kept && keptAfterLastCall(r))) return tab === 'candidates';
  if (tab === 'contact') return kept;
  if (tab === 'candidates') return !kept;
  // ไม่มาตามนัด = กลับแท็บผู้สมัครแล้ว แต่ยังนับในชิป "ไม่มา" ของแท็บนัดหมาย (QA 5 ธ.ค. 2569 · เดิมชิปเป็น 0 ตลอด)
  if (tab === 'appointments' && r.attendance_result === 'no_show') return true;
  const st = RM_TAB_STATUSES[tab];
  return !st || st.includes(r.status);
}

/**
 * ผลโทรที่แปลว่า "จบเรื่องกับใบนี้แล้ว" — ไม่ต้องตามต่อ แต่คนยังอยู่ในคลัง
 *
 * ⚠️ เอาเฉพาะผลที่ **จบจริง** · "ไม่รับสาย/ขอเลื่อน" ยังไม่จบ ต้องอยู่ในถังคนตามต่อ
 * ⚠️ ใบที่ **รับเข้าทำงานแล้ว** (converted) ไม่เข้าเงื่อนไขนี้ — ไปแท็บติดตามนัดหมาย
 * ตามเดิม แม้ผลโทรจะเป็นอะไรก็ตาม
 */
/** เก็บ (claim/Lead ของฉัน) หลังผลโทรล่าสุดไหม — ไม่รู้เวลาเก็บ (server เก่า) = ไม่ใช่ */
export function keptAfterLastCall(r: PublicApplication): boolean {
  const t = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);
  const keptAt = Math.max(
    r.claimed_by_me ? t(r.claimed_at) || -Infinity : -Infinity,
    r.is_lead && r.lead_by_me !== false ? t(r.lead_at) || -Infinity : -Infinity,
  );
  if (!Number.isFinite(keptAt)) return false;
  const callAt = t(r.last_call_at);
  return Number.isNaN(callAt) || keptAt >= callAt;
}

export function isClosedByCallOutcome(r: PublicApplication): boolean {
  if (r.status === 'converted') return false;
  return r.last_call_outcome === 'declined';
}

/**
 * มุมมองย่อยของแท็บ "รายชื่อผู้สมัคร" (เจ้าของสั่ง 13 ส.ค. 2569: "แบ่ง 3 อัน")
 * ทั้งหมด / คนที่สนใจ / คนที่ไม่สนใจ — แบ่งด้วย **ผลโทร** ไม่ใช่สถานะใบสมัคร
 */
export const RM_LIST_VIEWS = [
  'all',
  'ai_waiting',
  'interested',
  'declined',
  'over_age',
  'irecruit_dup',
  'ai_at_risk',
  'no_pickup',
  'no_pickup_3',
  'ai_talked',
  'retry_wait',
  'irecruit_pull',
  'not_sent',
  'bad_data',
  'ai_cancelled',
  'collect',
  'no_job',
  'appt_failed',
  // 26 พ.ย. 2569 แยก "ไม่ได้ส่ง AI" เป็นกล่องตามเรื่อง (`aiBlockReasons.ts`)
  'ready',
  'request_closed',
  'no_income',
  'phone_paused',
  'declined_job',
  'employed',
  'offered_recently',
  'kept',
  'no_name',
] as const;
export type RmListView = (typeof RM_LIST_VIEWS)[number];

/**
 * ปุ่มมุมมองที่โชว์บนแท็บผู้สมัคร — 🔴 "รอเก็บใบสมัคร" ถอดออกจากจอ (เจ้าของสั่ง 5 ต.ค. 2569 "เอารอเก็บใบสมัคร 88 ไรนั่นออก")
 * นิยาม `collect` ยังอยู่ (ตัวนับ/เทสต์ใช้) · ลิงก์เก่า `?list=collect` ถอยไปรายชื่อทั้งหมด (ไม่ค้างมุมมองที่ไม่มีปุ่มกดกลับ)
 */
/** "อายุเกิน" (5 ต.ค. 2569) — อายุ 58 ปีขึ้นไป AI ไม่โทร ชื่อมารวมที่นี่ (`applicantAge.ts`)
 *  "ซ้ำ iRecruit" (12 ต.ค. 2569 · 143) — เบอร์สมัครใน iRecruit ภายใน 14 วัน AI ไม่โทรเอง ให้คนเลือกส่ง */
/** "AI ไม่ได้ผล" (14 ต.ค. 2569 · Choice "บอกครบ + แก้คนที่ตกหล่น") — AI โทรครบไม่ได้คำตอบ · ส่งแล้วเงียบ · Lumos ไม่รับ ·
 *  เลยนัดโทรซ้ำแล้วยังไม่มีผล (`applicantAiQueueStatus.ts`) */
/**
 * 14 ต.ค. 2569 เจ้าของ: *"397 แบ่งเป็น สนใจ … Aiไม่ได้ผล 22 หายไปไหน 146"* → *"เพิ่ม ไม่รับสาย รอติดต่อซ้ำ ยังไม่ได้ ข้อมูลผิด ยกเลิก
 * ไปกะพวก รายชื่อคนสนใจ ฯลฯ อยู่แถวเดียวกัน"* (Choice ยืนยันการนับ) ⇒ 5 ชิปท้ายแถว = คนที่ไม่อยู่ชิปก่อนหน้า
 * (`rmShownViewOf`) ทุกชิปไม่ทับกัน รวมกัน = รายชื่อทั้งหมด
 */
/**
 * 🔴 ลำดับบนจอตามเจ้าของ 27 ต.ค. 2569: ทั้งหมด · รอโทร · สนใจ · ไม่สนใจ · อายุเกิน · ซ้ำ iRecruit · รอติดต่อซ้ำ ·
 * ไม่รับสาย (โทรครบ 3 ครั้ง) · iRecruit · ยังไม่ส่ง AI · ยกเลิก — แล้ว AI ไม่ได้ผล · ข้อมูลผิด ท้ายรายการ (Choice "คงไว้ท้ายรายการ")
 * ลำดับบนจอ ≠ ลำดับตัดสินชิป (`rmShownViewOf`) — ทุกชิปไม่ทับกัน รวม = ทั้งหมด
 */
/**
 * 🔴 3 พ.ย. 2569 เจ้าของ "Status มันเยอะไป … แยกแค่ ทั้งหมด รอโทร โทรแล้วไม่รับ สนใจ ไม่สนใจ โทรซ้ำก็ไปอยู่ที่รอโทร" → Choice 7 ชิป
 * 14 ชิปเดิมยุบเหลือ 7: รอโทร = ยังไม่มีผล + นัดโทรซ้ำ + รอคิว/เงียบ (รอโทร · รอติดต่อซ้ำ · AI ไม่ได้ผล เดิม) ·
 * ไม่ได้ส่ง AI = AI ไม่โทรทุกเหตุ (อายุเกิน · ซ้ำ iRecruit · iRecruit · ยกเลิก · เบอร์ผิด · ยังไม่ส่ง เดิม — เหตุผลอยู่บนแถว) ·
 * คุยแล้วไม่ได้คำตอบ คงไว้ (ไม่ใช่ไม่รับสาย ต้องมีคนโทรต่อ) · "ปิดเครื่อง" Lumos ไม่แยก รวมในไม่รับสาย
 * ลิงก์เก่า ?list=<ชิปเดิม> ยังเปิดได้ (`rmListViewFromParam` แปลงเป็นชิปที่รวมมัน)
 */
// 3 พ.ย. 2569 (ต่อ) เจ้าของ "ไม่ได้ส่ง AI 744 แยก iRecruit ไม่ผูกใบขอ ออกมา" → 9 ชิป: + iRecruit (ดึงจาก iRecruit) · ไม่ผูกใบขอ
// 25 พ.ย. 2569 เจ้าของ "ไอที่ดึงนัดหมายไม่สำเร็จออกมา แยกไปไว้อีกกล่องว่า นัดหมายไม่สำเร็จ" (Choice กล่องในแท็บผู้สมัคร) — ต่อจากไม่สนใจ
// 25 พ.ย. 2569 เจ้าของ "หน้าผู้สมัคร แยกกล่องอายุเกินออกมาเลย" — ต่อจากไม่ได้ส่ง AI (เดิมยุบรวมไว้ 3 พ.ย.)
/**
 * 🔴 26 พ.ย. 2569 เจ้าของ *"ไม่เอาแยกกล่องใครกล่องมันไปเลยจบ ก็ไม่ต้องมีคำว่าไม่ส่ง Ai แล้วแต่แยกมาเลยว่าเรื่องไหนที่ไม่ส่ง Ai"*
 * กล่อง "ไม่ได้ส่ง AI" หายไป เหลือกล่องตามเรื่อง (`RM_NOT_SENT_VIEWS`) · ส่ง AI ได้เฉพาะกล่องที่ไม่อยู่ใน `RM_AI_SEND_BLOCKED`
 */
export const RM_NOT_SENT_VIEWS = [
  'ready',
  'request_closed',
  'no_income',
  'phone_paused',
  'declined_job',
  'bad_data',
  'employed',
  'offered_recently',
  'kept',
  'no_name',
  'irecruit_dup',
  'ai_cancelled',
] as const satisfies readonly RmListView[];
export type RmNotSentView = (typeof RM_NOT_SENT_VIEWS)[number];

/**
 * 🔴 ลำดับบนจอ (เจ้าของ 26 พ.ย. 2569 *"อันที่กดส่งต่อได้ไว้บนๆ อันที่รอคนตามแล้วก็อะไรที่ทำไรไม่ได้ไว้ล่างๆ"* · Choice ไม่มีหัวกลุ่ม)
 * กดส่ง AI ได้ → รอผล/รอคนตาม → ติดเรื่อง ต้องแก้ก่อน
 */
export const RM_LIST_VIEWS_SHOWN = [
  'all',
  // กดส่ง AI ได้
  'ready',
  'request_closed',
  'no_job',
  'irecruit_pull',
  'irecruit_dup',
  'ai_cancelled',
  // รอผล / รอคนตาม
  'ai_waiting',
  'interested',
  'no_pickup',
  // ไม่รับสายครบ 3 ครั้งขึ้นไป (เจ้าของ 2 ธ.ค. 2569 "เพิ่มกล่องไม่รับสาย 3 ครั้งให้หน่อย") — แยกจากไม่รับสาย ไม่ทับกัน
  'no_pickup_3',
  'ai_talked',
  'appt_failed',
  'offered_recently',
  'kept',
  // ติดเรื่อง ต้องแก้ก่อน
  'no_income',
  'bad_data',
  'no_name',
  'phone_paused',
  'over_age',
  'declined_job',
  'employed',
  'declined',
] as const satisfies readonly RmListView[];
export type RmShownView = (typeof RM_LIST_VIEWS_SHOWN)[number];
/** กล่องที่ใบอยู่ = กล่องตายตัว หรือกล่องของเหตุผล "ไม่โทร" (`nocall:<id>` · 26 พ.ย. 2569 — เพิ่มเหตุผลใหม่ = มีกล่องใหม่) */
export type RmBoxView = Exclude<RmShownView, 'all'> | NoCallView;

/** ชิปเดิมที่ถูกยุบ → ชิปที่รวมมัน (ลิงก์เก่า/ตัวนับเก่าไม่ตาย) · ลิงก์เก่า "ไม่ได้ส่ง AI" → พร้อมส่ง AI */
const RM_VIEW_ALIAS: Partial<Record<RmListView, RmShownView>> = {
  ai_at_risk: 'ai_waiting',
  retry_wait: 'ai_waiting',
  not_sent: 'ready',
};

/**
 * กล่องที่ส่ง AI ไม่ได้ → เหตุที่ขึ้นบนปุ่ม (ปุ่มกดไม่ได้ · ติ๊กรวมกับกล่องอื่น = ส่งเฉพาะคนที่ส่งได้)
 * ใบขอปิดแล้ว · ไม่ผูกใบขอ = ส่งได้ (ป๊อปยืนยันให้เลือกใบขอที่ยังเปิดก่อน — เจ้าของ 26 พ.ย. 2569 "เลือกใบขอที่ยังเปิด แล้วย้ายใบสมัครไป")
 */
export const RM_AI_SEND_BLOCKED: Partial<Record<RmShownView, string>> = {
  no_income: 'ใบขอยังไม่ตั้งรายได้ — ตั้งรายได้ในป๊อปโพสต์ประกาศ แล้วระบบส่งให้เอง',
  phone_paused: 'เบอร์ถูกพักอยู่ — ดูวันที่ AI โทรได้อีกในแถว',
  declined_job: 'เคยปฏิเสธงานนี้แล้ว AI ไม่เสนอซ้ำ',
  bad_data: 'เบอร์โทรผิด — แก้เบอร์ที่ดูรายละเอียดก่อน',
  employed: 'ได้งานแล้ว AI ไม่เสนองานใหม่',
  offered_recently: 'AI เพิ่งเสนองานคนนี้ — เก็บไปโทรเองได้',
  kept: 'มีคนเก็บไปโทรเองอยู่',
  no_name: 'ไม่มีชื่อ AI เรียกชื่อไม่ได้ — เก็บไปโทรเองแทน',
  // เลขตามที่ตั้งจริง (ตั้งค่า › อายุที่ AI ไม่โทร · 30 พ.ย. 2569) — ค่ากลาง · แถวที่รู้ BU ดู `overAgeReason(bu)`
  get over_age() {
    return overAgeReason();
  },
};

/** ใบนี้ส่ง AI ไม่ได้เพราะอะไร (null = ส่งได้) — ตัวตัดสินเดียวของปุ่มรายแถวและปุ่มส่งรวม */
export function aiSendBlockedReasonOf(r: PublicApplication): string | null {
  if (r.no_call_reason_id != null) return 'กดไม่โทรไว้ — ยกเลิกไม่โทรก่อนถึงส่ง AI ได้';
  const v = rmShownViewOf(r);
  return isNoCallView(v) ? null : (RM_AI_SEND_BLOCKED[v] ?? null);
}

/** ค่า ?list= → ชิปที่โชว์ (ชิปเดิมแปลงให้ · ไม่รู้จัก/collect = null ให้ผู้เรียกใช้ค่าเริ่ม) */
export function rmListViewFromParam(v: string | null | undefined): RmShownView | null {
  if (isShownRmListView(v)) return v;
  return isRmListView(v) ? (RM_VIEW_ALIAS[v] ?? null) : null;
}
/**
 * ลิงก์เปิดใบสมัครให้ทำงานต่อ (เจ้าของ 9 พ.ย. 2569 "ถ้าบอกชื่อกดไปต้องเห็นชื่อแล้วกดไปทำงานต่อได้")
 * แท็บผู้สมัคร · รายชื่อทั้งหมด · ค้นชื่อคนนั้น + เปิดป๊อปข้อมูลของเขา (`RmWorkspace` อ่าน `?open=`)
 */
export const RM_OPEN_PARAM = 'open';
export const applicantWorkLink = (id: string) => `/jobs/board?view=list&list=all&${RM_OPEN_PARAM}=${encodeURIComponent(id)}`;

/** มุมมองตอนเปิดแท็บผู้สมัคร (ไม่มี ?list=) — เจ้าของสั่ง 14 ต.ค. 2569 */
export const RM_LIST_VIEW_DEFAULT = 'interested' as const satisfies RmListView;

/**
 * "ดูรายชื่อ" จากการ์ดกล่องงาน = ทุกคนของใบนั้น (เจ้าของ 16 พ.ย. 2569 Choice "เห็นทุกคนของใบนั้น อยู่ในกล่องงาน")
 * เลขบนการ์ดนับทุกคนของใบ (ไม่นับ Lead) แต่แท็บผู้สมัครปกติซ่อนคนที่มีคนเก็บไปแล้ว → OPL6808001 ขึ้น 3 กดแล้วเห็น 1
 * มีพารามิเตอร์นี้ + ติ๊กใบเดียวกันอยู่ = โหลดรายชื่อของใบนั้นทั้งใบ (เส้น job_id ตัวเดียวกับป๊อปใบขอ) ไม่แบ่งแท็บ ·
 * เอาตัวกรองใบออก = กลับเป็นแท็บผู้สมัครปกติ
 */
export const RM_JOB_ALL_PARAM = 'joball';

export function isShownRmListView(v: string | null | undefined): v is (typeof RM_LIST_VIEWS_SHOWN)[number] {
  return !!v && (RM_LIST_VIEWS_SHOWN as readonly string[]).includes(v);
}

export const RM_LIST_VIEW_LABEL: Record<RmListView, string> = {
  all: 'รายชื่อทั้งหมด',
  interested: 'รายชื่อคนที่สนใจ',
  declined: 'รายชื่อคนที่ไม่สนใจ',
  over_age: 'อายุเกิน',
  irecruit_dup: 'ซ้ำ iRecruit',
  ai_at_risk: 'AI ไม่ได้ผล',
  ai_waiting: 'รอโทร',
  no_pickup: 'ไม่รับสาย',
  no_pickup_3: 'ไม่รับสาย 3 ครั้ง',
  ai_talked: 'คุยแล้วไม่ได้คำตอบ',
  retry_wait: 'รอติดต่อซ้ำ',
  // 20 ต.ค. 2569 เจ้าของ: "แก้คำ ยังไม่ได้ เป็น iRecruit" + Choice แยกกล่อง — ดึงจาก iRecruit (คนกดส่ง AI เอง) แยกจากที่ยังไม่ส่ง AI
  irecruit_pull: 'iRecruit',
  // ลิงก์เก่าเท่านั้น (ถอดกล่อง 26 พ.ย. 2569 → `ready`)
  not_sent: 'ไม่ได้ส่ง AI',
  // 27 ต.ค. 2569 เจ้าของ "ข้อมูลผิด เปลี่ยนเป็น เบอร์โทรผิด" (ชิปนี้ = เบอร์ใช้กับระบบโทรไม่ได้ · คนรับไม่ใช่เจ้าของเบอร์)
  bad_data: 'เบอร์โทรผิด',
  ai_cancelled: 'ยกเลิกสาย AI',
  no_job: 'ไม่ผูกใบขอ',
  appt_failed: 'นัดหมายไม่สำเร็จ',
  // 26 พ.ย. 2569 Choice "พร้อมส่ง AI" — ไม่มีอะไรติด กดส่งได้ทันที
  ready: 'พร้อมส่ง AI',
  request_closed: 'ใบขอปิดแล้ว',
  no_income: 'ใบขอยังไม่ตั้งรายได้',
  phone_paused: 'เบอร์ถูกพัก',
  declined_job: 'เคยปฏิเสธงานนี้',
  employed: 'ได้งานแล้ว',
  offered_recently: 'AI เพิ่งเสนองาน',
  kept: 'เก็บไปโทรเอง',
  no_name: 'ไม่มีชื่อ',
  // คิวงานสรรหา (16 ส.ค.): สนใจจริง แต่ยังไม่ขึ้นบอร์ด (= ยังไม่ได้มาสมัคร)
  // "ขึ้นบอร์ดแล้ว" = on_board (server จับคู่เบอร์กับคนบนบอร์ด ERP) → ออกจากคิวเอง
  collect: 'รอเก็บใบสมัคร',
};

/**
 * ⚠️ **"สนใจ" กับ "ไม่สนใจ" ต้องมาจากผลโทรเท่านั้น** — สถานะใบสมัครมีแค่
 * ใหม่/ติดต่อแล้ว/รับเข้าทำงาน/ปฏิเสธ ซึ่งเป็นคนละเรื่อง (สถานะการทำงานของเจ้าหน้าที่
 * ไม่ใช่คำตอบของผู้สมัคร) · คนที่ยังไม่ได้โทรจะไม่อยู่ในสองมุมมองหลัง — ตั้งใจ
 * เพราะยังไม่มีใครรู้ว่าเขาสนใจไหม การเดาแทนคือการโกหกตัวเลข
 */
export function isInRmListView(r: PublicApplication, view: RmListView | NoCallView): boolean {
  if (isNoCallView(view)) return rmShownViewOf(r) === view;
  /**
   * 🔴 กติกา "สนใจ/ไม่สนใจ" อยู่ที่ `applicantCallOutcome.ts` **ที่เดียว**
   * (เดิมไฟล์นี้เทียบ `=== 'confirmed'` / `=== 'declined'` เองตรง ๆ → พอเจ้าของสั่งให้
   * ผลติดต่อ `ok=false` นับเป็นไม่สนใจด้วย (Phase 5.11) กล่องกับแท็บจะตอบไม่เหมือนกัน)
   */
  if (view === 'all') return true;
  // คิวสรรหา: ตอบสนใจตอนโทร แต่ยังไม่ขึ้นบอร์ด (ยังไม่มาสมัคร) — พอสรรหาเก็บใบสมัคร
  // (ชื่อขึ้นบอร์ด) on_board = true → หลุดจากคิวเอง
  if (view === 'collect') return isInterestedApplicant(r) && r.on_board !== true;
  // 🔴 ทุกชิปไม่ทับกัน (เจ้าของ 20 ต.ค. 2569 "แยกกล่องอย่าให้ซ้ำกัน") — คนเดียวอยู่ชิปเดียว · ชิปเดิมที่ถูกยุบ = ชิปที่รวมมัน
  const target = isShownRmListView(view) ? view : RM_VIEW_ALIAS[view];
  return target !== undefined && rmShownViewOf(r) === target;
}

/**
 * นัดหมายไม่สำเร็จ = ผลนัดล่าสุด "ไม่มา" หรือ "ไม่ผ่าน" และใบไม่ได้อยู่สถานะนัดแล้ว (ถูกคืนแท็บผู้สมัครแล้ว · 24–25 พ.ย. 2569)
 * นัดใหม่ (converted อีกครั้ง) = ออกจากกล่องนี้เอง
 */
export function isAppointmentFailedReturn(r: Pick<PublicApplication, 'status' | 'attendance_result' | 'screening_result'>): boolean {
  return r.status !== 'converted' && (r.attendance_result === 'no_show' || r.screening_result === 'not_passed');
}

/** รับสาย/คุยแล้วแต่ไม่ได้คำตอบที่ตัดสินได้ (ถังกลาง `classifyCallMicro`) — ไม่ใช่ "ไม่รับสาย" */
const TALKED_NO_ANSWER = new Set(['talked_unclear', 'not_yet', 'picked_silent']);

/** ไม่รับสายกี่ครั้งขึ้นไปถึงย้ายกล่อง "ไม่รับสาย 3 ครั้ง" (เจ้าของ 2 ธ.ค. 2569) */
export const NO_PICKUP_MANY_ATTEMPTS = 3;

/** ใบที่ระบบดึงจาก iRecruit เอง (`irecruitApplicantImport.ts` · created_by_name = 'iRecruit') */
export const IRECRUIT_PULL_CREATED_BY = 'iRecruit';

/**
 * ใบนี้อยู่ชิปไหน (ชิปเดียว ตัดสินตามลำดับ · 3 พ.ย. 2569):
 * สนใจ → ไม่สนใจ → ยังอยู่ในคิว AI (รอโทร · AI โทรครบแล้วรอคน = ไม่รับสาย/คุยแล้วไม่ได้คำตอบ) → คิวถูกยกเลิก = ไม่ได้ส่ง →
 * AI เคยโทรแล้ว (คุยแล้วไม่ได้คำตอบ / ไม่รับสาย) → ดึงจาก iRecruit → ไม่ผูกใบขอ → ที่เหลือ = ไม่ได้ส่ง AI (เหตุผลบนแถว: อายุเกิน · ซ้ำ · เบอร์ผิด …)
 * ⚠️ อายุเกิน/ซ้ำ iRecruit ที่ถูกส่ง AI ไปแล้ว = อยู่ตามผลโทรจริง ไม่ใช่ "ไม่ได้ส่ง" (ตรงกับความจริง)
 */
export function rmShownViewOf(r: PublicApplication): RmBoxView {
  // เจ้าหน้าที่กด "ไม่โทร" (26 พ.ย. 2569) = กล่องของเหตุผลนั้นก่อนทุกอย่าง — การตัดสินใจของคน ชนะผลอัตโนมัติ
  if (r.no_call_reason_id != null) {
    const box = r.no_call_box;
    return box && box !== 'own' ? box : noCallViewOf(r.no_call_reason_id);
  }
  // ไม่มาตามนัด / ไม่ผ่าน แล้วถูกคืนแท็บผู้สมัคร (`appointmentReturn.ts`) = กล่องของตัวเอง ก่อนผลโทร (เดิมตกไปอยู่ "สนใจ")
  if (isAppointmentFailedReturn(r)) return 'appt_failed';
  if (isInterestedApplicant(r)) return 'interested';
  if (isNotInterestedApplicant(r)) return 'declined';
  // อายุเกินเกณฑ์ของ BU (ตั้งค่า › อายุที่ AI ไม่โทร · ค่าเริ่ม 58) — กล่องของตัวเอง (25 พ.ย. 2569) · คนโทรเองแล้วได้คำตอบสนใจ/ไม่สนใจ ยังอยู่กล่องคำตอบ
  if (isOverAge(r.age, r.department_code)) return 'over_age';
  const talkedOrNot = (): 'ai_talked' | 'no_pickup' | 'no_pickup_3' =>
    r.ai_answer && TALKED_NO_ANSWER.has(r.ai_answer.micro)
      ? 'ai_talked'
      : // AI โทรใบนี้ไม่ติดครบ 3 ครั้งขึ้นไป = กล่องของตัวเอง (2 ธ.ค. 2569) · จำนวนครั้ง = รอบโทรของคิวล่าสุด (`last_call_attempts`)
        (r.last_call_attempts ?? 0) >= NO_PICKUP_MANY_ATTEMPTS
        ? 'no_pickup_3'
        : 'no_pickup';
  const q = aiQueueStatusOf(r);
  if (q) {
    // AI โทรครบทุกรอบแล้วยังไม่ได้คำตอบ (needs_human) = จบฝั่ง AI แล้ว ไปตามผลที่ได้ · ที่เหลือ (รอสายแรก · นัดโทรซ้ำ · เงียบ · Lumos ไม่รับ) = รอโทร
    return q.kind === 'needs_human' ? talkedOrNot() : 'ai_waiting';
  }
  if (r.last_call_status === 'cancelled') return 'ai_cancelled';
  const aiCalled =
    Boolean(r.ai_answer) || r.last_call_status === 'completed' || r.last_call_status === 'failed' || Boolean(r.last_call_prev_outcome);
  if (aiCalled) return talkedOrNot();
  if (r.created_by_name === IRECRUIT_PULL_CREATED_BY) return 'irecruit_pull';
  if (!r.job_id?.trim()) return 'no_job';
  return notSentViewOf(r);
}

/**
 * ยังไม่ได้ส่ง AI → กล่องตามเรื่อง (26 พ.ย. 2569) · ลำดับ: คนเก็บไปโทรเอง → เบอร์ใช้กับระบบโทรไม่ได้ → ซ้ำ iRecruit →
 * เหตุที่ตัวส่งจดไว้ (`ai_block_reason` · ตัวส่งซ้ำทุก 5 นาทีและปุ่มส่ง AI) → ไม่มีอะไรติด = พร้อมส่ง AI
 */
function notSentViewOf(r: PublicApplication): RmNotSentView {
  if (r.claimed_by_name?.trim() || r.call_choice === 'manual') return 'kept';
  if (r.phone_callable === false) return 'bad_data';
  if (r.irecruit_dup_at) return 'irecruit_dup';
  return aiBlockBoxOf(r.ai_block_reason) ?? 'ready';
}

export function isRmListView(v: string | null | undefined): v is RmListView {
  return !!v && (RM_LIST_VIEWS as readonly string[]).includes(v);
}

/**
 * ═══ ชิปกรองแท็บการติดต่อ (แบบ C · เจ้าของเคาะ 5 ต.ค. 2569) ═══
 * เครื่องมือ Lead บนแถวเครื่องมือถูกถอดแล้ว (ผู้สมัครเหลือ 5 ปุ่ม) — ที่เคยเป็น `rmTabHasLeadTools`
 * "โทรแล้ว" = มีเวลากดโทรจริง (095) หรือมีผลโทร — ลำดับความจริงเดียวกับคอลัมน์ "โทรล่าสุด" ใน RmTable
 */
export type ContactChip = 'all' | 'uncalled' | 'called' | 'ok' | 'fail';

/**
 * ชิปแท็บการติดต่อ — สำเร็จ / ไม่สำเร็จ เติมต่อท้าย (เจ้าของ 8 ต.ค. 2569 Choice "เติมต่อท้าย")
 * = ผลติดต่อล่าสุดที่เจ้าหน้าที่กดในป๊อป (`last_contact_ok` · ขั้นการติดต่อแบบ iRecruit ใน `applicantProcess.ts`)
 */
export const CONTACT_CHIPS: readonly { id: ContactChip; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'uncalled', label: 'ยังไม่โทร' },
  { id: 'called', label: 'โทรแล้ว' },
  // คำกลาง ติดต่อได้ / ติดต่อไม่ได้ (uiWords 31 ต.ค. 2569 — QA 15 พ.ย. ยังเจอ สำเร็จ/ไม่สำเร็จ ที่ชิปนี้)
  { id: 'ok', label: 'ติดต่อได้' },
  { id: 'fail', label: 'ติดต่อไม่ได้' },
];

export function isInContactChip(
  r: {
    dialed_last_at?: string | null;
    last_call_at?: string | null;
    last_contact_ok?: boolean | null;
    last_appointment_failed?: boolean | null;
    claimed_at?: string | null;
    lead_at?: string | null;
  },
  chip: ContactChip,
): boolean {
  if (chip === 'all') return true;
  // 🔴 17 พ.ย. 2569 เจ้าของ (เคสแบงค์ "ติดต่อได้ นัดไม่ได้ ดันไปอยู่ที่ติดต่อไม่ได้") · Choice "นับเป็นติดต่อได้"
  //    ชิปเปลี่ยนคำเป็น ติดต่อได้/ติดต่อไม่ได้ ตั้งแต่ 31 ต.ค. — นัดไม่สำเร็จ = คุยถึงตัวแล้ว ⇒ ติดต่อได้ · ติดต่อไม่ได้ = คุยไม่ถึงตัวเท่านั้น
  //    (14 ต.ค. เคยนับนัดไม่สำเร็จเป็น "ไม่สำเร็จ" ตอนชิปชื่อ สำเร็จ/ไม่สำเร็จ — ยกเลิกแล้ว)
  if (chip === 'ok') return r.last_contact_ok === true;
  if (chip === 'fail') return r.last_contact_ok === false;
  return chip === 'called' ? isContactCalledByStaff(r) : !isContactCalledByStaff(r);
}

/**
 * 🔴 "โทรแล้ว" ของแท็บการติดต่อ = **ลงผลติดต่อแล้ว** (สำเร็จ หรือ ไม่สำเร็จ) เท่านั้น
 * เจ้าของ 15 ต.ค. 2569: *"พอกดปุ่มโทร มันย้ายไปอยู่โทรแล้วเลย ไม่ได้อยากให้ย้าย ต้องการย้ายแค่ตอนลงผลว่า
 * ติดต่อสำเร็จ หรือ ไม่สำเร็จ กดปุ่มนั้นมันแค่ Stamp เวลา หรือ ย้ายไปปุ่มโทรออกบนมือถือเท่านั้น"*
 * - ปุ่มโทรบนแถว = บันทึกเวลากดโทร (`dialed_last_at`) + เปิดโทรออก — **ไม่ย้ายชิป**
 * - AI โทร ไม่นับ (14 ต.ค. 2569)
 * ⇒ โทรแล้ว = สำเร็จ + ไม่สำเร็จ · ทั้งหมด = ยังไม่โทร + โทรแล้ว
 * (14 ต.ค. เคยนับ "กดโทรหลังเก็บรายชื่อ" ด้วย — ถอดแล้ว)
 */
export function isContactCalledByStaff(r: { last_contact_ok?: boolean | null }): boolean {
  return typeof r.last_contact_ok === 'boolean';
}

/**
 * ตัวกรองของหน้ารายชื่อผู้สมัคร
 *
 * ⚠️ สามกลุ่มแรก (channels/provinces/statuses) **ไม่มี UI แล้ว** — เจ้าของสั่งถอด
 * แผงตัวกรองด้านข้างออกจากทุกหน้า 17 ส.ค. 2569 (commit 9dbe94b ลบ RmFilterSidebar.tsx)
 * ตรรกะยังอยู่เพราะ drill-down จาก Dashboard ใช้ผ่าน `?bucket=` และเทสต์คุมไว้
 * 🔴 **ห้ามเอา UI สามกลุ่มนั้นกลับมาโดยไม่ได้สั่งใหม่**
 *
 * `dateFrom`/`dateTo` (YYYY-MM-DD) = ตัวกรองวันที่สมัคร — เจ้าของสั่ง 22 ส.ค. 2569
 * *"หน้าผู้สมัครขอเป็นแบบ filter แบบ calendar ที่กดแล้วข้อมูลเปลี่ยนตามวันที่เลือก"*
 */
export type RmFilters = {
  channels: ApplicationReferralSource[];
  provinces: string[];
  statuses: ApplicationStatus[];
  /** วันที่สมัคร ตั้งแต่ (YYYY-MM-DD) — ว่าง/ไม่ส่ง = ไม่กรอง */
  dateFrom?: string | null;
  /** วันที่สมัคร ถึง (YYYY-MM-DD) — ว่าง/ไม่ส่ง = ไม่กรอง */
  dateTo?: string | null;
};

export const EMPTY_RM_FILTERS: RmFilters = {
  channels: [],
  provinces: [],
  statuses: [],
  dateFrom: null,
  dateTo: null,
};

/**
 * วันนัดในรูป YYYY-MM-DD เวลาไทย — null = ไม่มีนัด
 * แท็บติดตามนัดหมายกรองช่วงวันด้วยวันนัด (เจ้าของ 22 ต.ค. 2569 *"ฉัน Filter วันที่ 27 ก็ไม่เจอนะ"* — เดิมกรองวันที่สมัคร)
 */
export function applicationAppointmentYmd(row: PublicApplication): string | null {
  const t = Date.parse(row.appointment_at ?? '');
  return Number.isFinite(t) ? toYmdBangkok(new Date(t)) : null;
}

/**
 * วันที่สมัคร (วันไทย) YYYY-MM-DD — null = ไม่รู้วัน
 * 🔴 created_at มาเป็นเวลา UTC ("…T17:30:00Z" = 00:30 ไทยวันถัดไป) — เดิมตัด 10 ตัวแรก ⇒ ใบที่กรอกเที่ยงคืนถึงก่อน 7 โมงไปอยู่วันก่อน
 * (ตรวจทั้งระบบ 10 พ.ย. 2569 · รวมผล Codex) · ไม่มีเวลา (YYYY-MM-DD เปล่า) = ใช้ตามนั้น
 */
export function applicationAppliedYmd(row: PublicApplication): string | null {
  const raw = row.created_at;
  if (!raw || typeof raw !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? toYmdBangkok(new Date(t)) : null;
}

/** ไม่ได้ติ๊กอะไรเลย = ไม่กรอง (ไม่ใช่ "กรองจนไม่เหลืออะไร") */
export function countActiveRmFilters(f: RmFilters): number {
  const dateActive = f.dateFrom || f.dateTo ? 1 : 0;
  return f.channels.length + f.provinces.length + f.statuses.length + dateActive;
}

/** ติ๊ก/เอาติ๊กออกในลิสต์เดียว — ใช้ร่วมทุกกลุ่มใน sidebar */
export function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** จังหวัดที่เลือกได้ = จังหวัดที่มีคนสมัครจริง — ไม่ hardcode 77 จังหวัดให้เลื่อนหาเปล่า */
export function provincesFromApplications(rows: PublicApplication[]): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    const p = (r.province || '').trim();
    if (p) set.add(p);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'th'));
}

/** ชื่อ-นามสกุลแยกคอลัมน์ตามระบบเดิม — ใบสมัครเก่าบางใบมีแต่ full_name ต้องถอยไปตัดเอง */
export function splitApplicantName(r: PublicApplication): { firstName: string; lastName: string } {
  const first = (r.first_name || '').trim();
  const last = (r.last_name || '').trim();
  if (first || last) return { firstName: first, lastName: last };
  const parts = (r.full_name || '').trim().split(/\s+/);
  return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') };
}

/** ป้าย "สมัครงานไหน" — หัวใจของหน้านี้ · ใบที่สมัครแบบไม่ระบุงานต้องบอกตรง ๆ ไม่ปล่อยว่าง */
/**
 * ตัดอิโมจิออกจากชื่องาน/หน่วยงานบนจอ — ชื่อประกาศที่ทีมพิมพ์เองมี 📍 ฯลฯ ติดมา (QA 17 ต.ค. 2569: คอลัมน์หน่วยงานปน 📍)
 * กติกาเดียวกับ `lumosDispatch` ที่ตัดก่อนส่งให้ AI พูด
 */
export function withoutEmoji(v: string | null | undefined): string {
  return (v || '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function applicationJobLabel(r: PublicApplication): string {
  const job = withoutEmoji(r.job_title) || withoutEmoji(r.position_interest);
  const unit = withoutEmoji(r.unit_name);
  if (job && unit) return `${job} — ${unit}`;
  return job || unit || 'สมัครทั่วไป (ไม่ระบุงาน)';
}

/**
 * ป้าย "หน่วยงาน" ของแถวรายชื่อ (เจ้าของสั่ง 17 ส.ค. 2569 — คอลัมน์นี้เอาชื่อหน่วยงานล้วน)
 *
 * ⚠️ ของจริงมีใบที่ `job_title` กับ `unit_name` เป็นค่าเดียวกันเป๊ะ ทำให้คอลัมน์เดิม
 * โชว์ซ้ำสองรอบคั่นด้วยขีด ("บริษัท ก. — บริษัท ก.") — ตัวนี้เอาชื่อหน่วยงานอย่างเดียว
 * ไม่มีหน่วยงานค่อยถอยไปใช้ชื่องานที่สมัคร
 */
export function applicationUnitLabel(r: PublicApplication): string {
  const unit = withoutEmoji(r.unit_name);
  if (unit) return unit;
  return withoutEmoji(r.job_title) || withoutEmoji(r.position_interest) || '';
}

/**
 * "คนนำเข้า" ของใบสมัคร (คำบนจอเดิม "ผู้รับผิดชอบ" · เจ้าของเปลี่ยนคำ 23 พ.ย. 2569) = ทีม Online (เจ้าของ 16 ต.ค. 2569: *"ผู้รับผิดชอบ ก็ทีม online อะ ว่าน เจมส์"*)
 * ผู้รับผิดชอบที่เลือกตอนคีย์/นำเข้า → ผู้รับผิดชอบของลิงก์ที่สมัครเข้ามา (ไม่ได้ตั้ง = คนสร้างลิงก์) · ไม่มีทั้งคู่ = null
 * 🔴 คนละคนกับ "ข้อมูลผู้สรรหา" = เจ้าหน้าที่สรรหาของใบขอ (คิว แบงค์ · คอลัมน์ "เจ้าของงาน")
 */
export function applicantResponsibleName(
  r: Pick<PublicApplication, 'responsible_name' | 'posting_owner_name'> & Partial<Pick<PublicApplication, 'importer_name'>>,
  jobRecruiter?: string | null,
): string | null {
  // 1 ธ.ค. 2569 เจ้าของ "คนนำเข้าคือคนที่ไปทำ" + Choice "คนที่กดนำเข้า": นำเข้า Excel / คีย์เอง = คนที่กด (ไม่ใช่ชื่อในไฟล์)
  const importer = (r.importer_name || '').trim();
  if (importer) return importer;
  // ไม่มีทั้งคู่ (บอท LINE · สมัครเองหน้าเว็บ) = เจ้าหน้าที่สรรหาของใบขอ (เจ้าของ 19 พ.ย. 2569 Choice "เจ้าหน้าที่สรรหาของใบขอ")
  return (r.responsible_name || '').trim() || (r.posting_owner_name || '').trim() || (jobRecruiter || '').trim() || null;
}

/**
 * "ข้อมูลผู้สรรหา" ของใบสมัคร (ที่เดียว · คอลัมน์เจ้าของงาน · ตัวกรอง · รายงาน · ป๊อป ใช้ตัวนี้)
 * ที่แก้รายคน › เจ้าหน้าที่สรรหาของใบขอ › **กล่องลอย (ไม่มีใบขอ) = เจ้าหน้าที่สรรหาที่เลือกตอน Gen link**
 * เจ้าของ 23 พ.ย. 2569 "Gen link ของกล่องลอย ทำไมไม่ทำให้เหมือนกล่องปกติ แค่ต้องเพิ่มชื่อเจ้าหน้าที่สรรหาเอง" ·
 * Choice "ชื่อที่เลือกตอน Gen link" — เดิมกล่องลอยไม่มีใบขอให้ดึงชื่อ ช่องนี้จึงว่างทั้งที่เลือกชื่อไว้ตอน Gen link
 * 🔴 ใบที่ผูกใบขอไม่ใช้ชื่อของลิงก์ (ใบขอเป็นตัวจริง) · ใช้เฉพาะชื่อที่ **เลือกไว้** (`link_recruiter_name`) ไม่ถอยไปคนกด Gen link —
 *    ลิงก์เก่าคนกดคือทีม Online (ทานข้อมูลจริง 23 พ.ย. 2569: ทีมแก้รายคนจาก "ลิงก์ของทีม Online" เป็นสายสรรหา 200 กว่าคน) · ไม่ได้เลือก = ว่าง แก้รายคนตามเดิม
 */
export function applicantLinkRecruiter(r: Pick<PublicApplication, 'standalone_kind' | 'link_recruiter_name'>): string | null {
  return r.standalone_kind ? (r.link_recruiter_name || '').trim() || null : null;
}
export function applicantRecruiterName(
  r: Pick<PublicApplication, 'recruiter_name' | 'standalone_kind' | 'link_recruiter_name'>,
  jobRecruiter?: string | null,
): string | null {
  return (r.recruiter_name || '').trim() || (jobRecruiter || '').trim() || applicantLinkRecruiter(r);
}

/**
 * ที่อยู่ย่อของผู้สมัคร — ตำบล/อำเภอ/จังหวัด เท่าที่กรอกมา (เจ้าของสั่ง 17 ส.ค. 2569)
 * เดิมโชว์แค่จังหวัด ซึ่งกว้างเกินกว่าจะบอกได้ว่าคนนี้ไปไซต์ไหนไหว
 * ⚠️ กรอกไม่ครบ = ต่อเท่าที่มี ห้ามเติมคำว่า "ไม่ระบุ" คั่นกลางให้อ่านยาก
 */
export function applicationAddressLabel(r: PublicApplication): string {
  return [r.subdistrict, r.district, r.province]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join(' · ');
}

/**
 * ใบนี้ยื่นมาแล้วกี่วัน (เจ้าของสั่ง 17 ส.ค. 2569 — "ผ่านมาแล้วกี่วัน")
 *
 * 🔴 **ครบ 24 ชม. ถึงนับเป็น 1 วัน** (เจ้าของเคาะ 30 ก.ย. 2569 — Choice "ครบ 24 ชม. เหมือนภาพรวม") ·
 * ใบที่กรอกเมื่อวานตอนสามทุ่ม เช้านี้ยังเป็น 0 วัน ("วันนี้") จนกว่าจะครบ 24 ชม.
 * (เดิมนับตามปฏิทินกรุงเทพ ข้ามเที่ยงคืน = 1 วัน — เลิกแล้ว) · ตัวนับอยู่ `fullDays.ts` ที่เดียว
 * คืน null เมื่อไม่มีวันที่/วันที่เสีย (คนละความหมายกับ 0 = วันนี้)
 */
export function daysSinceApplied(createdAt: string | null | undefined, now: Date): number | null {
  return fullDaysSince(createdAt, now);
}

/**
 * ป้าย "ผ่านมาแล้วกี่วัน" — ครบ 24 ชม. = 1 วัน (`daysSinceApplied` · เจ้าของเคาะ 30 ก.ย. 2569) · ไม่มีวันที่ = null
 * ไม่ถึง 24 ชม. แต่เป็นวันที่ของเมื่อวาน (เวลาไทย) = "ไม่ถึง 1 วัน" ไม่ใช่ "วันนี้" (QA 12 ธ.ค. 2569 ข้อ 7 · ป้ายเคยขัดกับวันที่ข้าง ๆ)
 */
export function appliedAgoText(createdAt: string | null | undefined, now: Date): string | null {
  const d = daysSinceApplied(createdAt, now);
  if (d === null) return null;
  if (d > 0) return `${d.toLocaleString('th-TH')} วัน`;
  return toYmdBangkok(new Date(createdAt as string)) === toYmdBangkok(now) ? 'วันนี้' : 'ไม่ถึง 1 วัน';
}

/**
 * กรอง + ค้นหา — pure จึงเทสต์ได้โดยไม่ต้องมี DOM
 *
 * ⚠️ ช่องค้นหาตาม HTML เดิมเขียนว่า "ค้นหาข้อมูลจาก ชื่อ นามสกุล เบอร์" จึงค้นแค่นั้น
 * **บวกชื่องาน/หน่วยงาน** ที่เพิ่มให้เพราะเป็นหัวใจของหน้านี้ (หาว่า "ใครสมัครงาน X" ได้)
 */
export function filterApplications(
  rows: PublicApplication[],
  tab: RmTab,
  filters: RmFilters,
  keyword: string,
  /** แท็บการติดต่อปุ่ม "ทุกคน" — ส่งเฉพาะตอนแถวมาจากเส้น `view=contact&scope=all` */
  everyone = false,
  /** ทุกคนของใบขอเดียว (`RM_JOB_ALL_PARAM`) — ไม่แบ่งแท็บ (คนที่มีคนเก็บไปแล้วยังขึ้น) */
  skipTab = false,
): PublicApplication[] {
  const kw = keyword.trim().toLowerCase();
  return rows.filter((r) => {
    if (!skipTab && !isInRmTab(r, tab, everyone)) return false;
    if (filters.statuses.length > 0 && !filters.statuses.includes(r.status)) return false;
    if (filters.channels.length > 0) {
      if (!r.referral_source || !filters.channels.includes(r.referral_source)) return false;
    }
    if (filters.provinces.length > 0 && !filters.provinces.includes((r.province || '').trim())) {
      return false;
    }
    // ช่วงวันที่สมัคร — ใบที่ไม่รู้วันถือว่า "ไม่เข้าเงื่อนไข" เมื่อมีการกรองวัน
    // (ดีกว่าปล่อยผ่านแล้วคนอ่านคิดว่าใบนั้นสมัครในช่วงที่เลือก)
    if (filters.dateFrom || filters.dateTo) {
      // แท็บติดตามนัดหมาย = วันนัด · แท็บอื่น = วันที่สมัคร
      const ymd = tab === 'appointments' ? applicationAppointmentYmd(r) : applicationAppliedYmd(r);
      if (!ymd) return false;
      if (filters.dateFrom && ymd < filters.dateFrom) return false;
      if (filters.dateTo && ymd > filters.dateTo) return false;
    }
    if (kw) {
      const hay = `${r.full_name} ${r.first_name ?? ''} ${r.last_name ?? ''} ${r.phone} ${applicationJobLabel(r)}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

/**
 * แถบปุ่มด้านบน
 * ⚠️ **ไม่มีปุ่ม "ตำแหน่งงาน"** — เจ้าของสั่งเอาออก 11 ส.ค. 2569 (ตำแหน่งงานเลือกตอน
 * สร้างลิงก์/เพิ่มผู้สมัครอยู่แล้ว ไม่ต้องมีปุ่มจัดการแยก)
 * ⚠️ **ไม่มีปุ่ม "รายงาน"** — เจ้าของสั่งเอาออก 11 ส.ค. 2569 รอบสี่
 * ⚠️ อยู่ที่ lib ไม่ใช่ไฟล์ component — ไฟล์ component ที่ export ค่าอื่นนอกจาก
 * ตัว component จะโดน eslint เตือน react-refresh (กติกาเดิมของโปรเจกต์)
 */
export const RM_TOOLBAR_KEYS = ['channels', 'link', 'reasons'] as const;
export type RmToolbarKey = (typeof RM_TOOLBAR_KEYS)[number];

export const RM_TOOLBAR_LABEL: Record<RmToolbarKey, string> = {
  channels: 'ช่องทาง',
  // 11 พ.ย. 2569 Gen link รวมเข้า "โพสต์เอง" (เจ้าของ "เหลือแค่ Autopost · Scrap · โพสต์เอง") — แทนคำยืนยัน 5 ต.ค. 2569
  link: 'โพสต์เอง',
  reasons: 'เหตุผล',
};

/** ปุ่ม action ต่อแถว — จุดเดียวที่ระบบเดิมให้แต่ละแท็บต่างกัน */
export type RmRowAction = 'bookmark' | 'call' | 'nocall' | 'ai' | 'dial' | 'view' | 'rule' | 'remove' | 'release' | 'restore' | 'docs' | 'irecruit';

/**
 * ⚠️ `call` กับ `dial` เป็นคนละเรื่อง — สับสนเมื่อไหร่ตัวเลขเวลารอโทรเพี้ยนทันที
 *   call = **เก็บไปโทรเอง** (จองใบ + จับล็อกที่เบอร์ กัน AI/คนอื่นโทรทับ — สองอย่างในกดเดียว)
 *   dial = **จดว่าเพิ่งยกหูโทร** (095 · เจ้าของสั่ง 17 ส.ค. 2569 ข้อ 5 ของงานสรรหา)
 * ปุ่ม dial โผล่เฉพาะแท็บ "การโทรของฉัน" เพราะเป็นขั้นหลังเก็บชื่อไปแล้ว
 */
export const RM_ROW_ACTIONS: Record<RmTab, RmRowAction[]> = {
  /** แบบ iRecruit (เก็บ Lead · โทร · ดูข้อมูล) + ส่ง AI โทร (เจ้าของ 4 ต.ค. 2569) — ส่ง AI ผ่านป๊อปยืนยันเสมอ */
  /** 26 พ.ย. 2569 + "ไม่โทร" ข้างส่ง AI โทร (เจ้าของ "ปุ่มไม่โทรทำให้มันเป็นเหมือน ติดต่อสำเร็จ ไม่สำเร็จ … เอาไว้ข้างๆพวกนี้เลย") */
  candidates: ['bookmark', 'call', 'nocall', 'ai', 'view'],
  /**
   * 🔴 แท็บการติดตามเหลือ 3 ปุ่ม (เจ้าของสั่ง 1 ต.ค. 2569):
   * *"ต้องมีแค่ ปุ่มโทรเพื่อ Stamp เวลา ปุ่มดูรายละเอียด และลบออกเพื่อส่งกลับไปหน้าผู้สมัคร"*
   * ใบในแท็บนี้เก็บมาแล้วทั้งนั้น ⇒ ปุ่มเก็บ Lead/เก็บไปโทรเองไม่มีความหมายที่นี่
   */
  /** 23 พ.ย. 2569 เจ้าของ "แท็บการติดต่อมีปุ่มส่งเอกสาร" — กดบนแถวได้เลย ไม่ต้องเปิดดูรายละเอียด */
  contact: ['dial', 'view', 'docs', 'release'],
  /** "เอาออกจากรายการ" (remove) ถอดแล้ว — ไม่เคยต่อกับระบบ กดแล้วแค่ขึ้น "ยังไม่ได้ต่อ" (QA 5 ต.ค. 2569) · ใส่กลับเมื่อเจ้าของบอกว่าให้ทำอะไร */
  /**
   * 🔴 ถอด "เก็บไปโทรเอง" (call) — เจ้าของ Choice 7 ต.ค. 2569 ก่อนทีมย้ายจาก iRecruit: ใบในแท็บนี้นัดแล้วทั้งนั้น ·
   * ใบคีย์เองที่ไม่ผูกใบขอขึ้นปุ่มที่กดไม่ได้ทุกแถว ("ใบคีย์เองที่ไม่ผูกใบขอ เก็บไปโทรเองไม่ได้") คนเห็นเป็นปุ่มเสีย
   */
  /** 23 พ.ย. 2569 เจ้าของ "แท็บติดตามนัดหมายมีปุ่ม เพิ่มผู้สมัคร ที่จะยิง Api ไป irecruit" → "ทำปุ่มไว้รอ ฉันรอ Api อยู่" — กดไม่ได้จนกว่า iRecruit มีเส้นรับข้อมูล */
  appointments: ['rule', 'irecruit'],
};

export const RM_ROW_ACTION_LABEL: Record<RmRowAction, string> = {
  bookmark: 'เก็บเข้า Lead',
  /**
   * 🔴 เดิมมีสองปุ่มที่คนงงว่าต่างกันตรงไหน — "เก็บไปติดต่อ" (claim บนใบ) กับ
   * "ดึงเข้าถังโทร" (ล็อกเบอร์กัน AI ทับ) · เจ้าของเคาะ 22 ส.ค. 2569 ให้ **รวมเป็นปุ่มเดียว**
   * กดทีเดียวได้ทั้งคู่ (เส้น /api/application-call-choice choice=manual)
   */
  call: 'เก็บไปโทรเอง',
  /** เลือกเหตุผล → ใบย้ายไปกล่องของเหตุผล · ใบที่กดไว้แล้วปุ่มเป็น "ยกเลิกไม่โทร" (26 พ.ย. 2569) */
  nocall: 'ไม่โทร',
  ai: 'ส่ง AI โทร',
  /** กู้คืนใบที่ยกเลิกข้อมูล (135) — มุมมอง "ดูที่ยกเลิก" เท่านั้น */
  restore: 'กู้คืนเข้ารายชื่อหลัก',
  /** แท็บการติดต่อเรียกตาม iRecruit — ดู `rmRowActionLabel` (คำนี้คือคำกลางของการกระทำ) */
  dial: 'กดโทร (จดเวลา)',
  view: 'ดูรายละเอียด',
  rule: 'บันทึกผลนัดหมาย',
  remove: 'เอาออกจากรายการ',
  /** ส่งกลับเป็นใบว่าง ใครก็เก็บได้ — ปลดจอง + ถอด Lead + คืนล็อกเบอร์ · AI ไม่โทรเอง (Choice 1 ต.ค. 2569) */
  release: 'ลบออก — ส่งกลับแท็บผู้สมัคร',
  /** สร้างลิงก์ส่งเอกสารให้ผู้สมัครส่งผ่าน LINE (ป๊อปเดียวกับกล่อง "ส่งเอกสาร" ในข้อมูลผู้สมัคร) */
  docs: 'ส่งเอกสาร',
  /** คำของเจ้าของ — ส่งผู้สมัครเข้า iRecruit (รอ API ของ iRecruit) */
  irecruit: 'เพิ่มผู้สมัคร',
};

/** เหตุที่ปุ่มเพิ่มผู้สมัครเข้า iRecruit ยังกดไม่ได้ — iRecruit ยังไม่มีเส้นรับข้อมูล (ระบบเราอ่านจาก iRecruit ได้อย่างเดียว) */
export const IRECRUIT_ADD_PENDING_REASON = 'ยังส่งเข้า iRecruit ไม่ได้ — รอ iRecruit เปิดช่องรับข้อมูล';
/** เหตุที่ปุ่มส่งเอกสารกดไม่ได้ตอนระบบปิด */
export const DOCS_DISABLED_REASON = 'ระบบส่งเอกสารปิดอยู่ — เปิดที่ ตั้งค่า › ส่งเอกสารผ่าน LINE';

/**
 * 🔴 ปุ่มบนแถวแท็บการติดต่อ = คำเดียวกับ iRecruit (เจ้าของสั่ง 4 ต.ค. 2569 "ทำให้เหมือน iRecruit"):
 * โทร (จดเวลา + เปิดหน้าโทร) · ดำเนินการ (ป๊อปติดต่อ/นัดหมาย) · ถอย Lead (ส่งกลับแท็บผู้สมัคร · เดิมชื่อ "ลบ Lead" เปลี่ยนตามคำเจ้าของ 5 ต.ค. 2569)
 */
export const RM_CONTACT_ACTION_LABEL: Partial<Record<RmRowAction, string>> = {
  dial: 'โทร',
  /** แบบร่างรอบ 4 (เจ้าของ "ทำเลย" 23 พ.ย. 2569) — เดิม "ดำเนินการ" · เปิดป๊อปลงผลติดต่อ/นัดหมาย */
  view: 'ลงผล',
  release: 'ถอย Lead',
};

/**
 * ลิงก์เปิดหน้าโทรของเครื่อง (ปุ่ม "โทร" แบบ iRecruit) — เก็บแต่ตัวเลข/+ · ไม่มีเบอร์ = null (ไม่เปิดอะไร)
 */
export function telHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/[^\d+]/g, '');
  return digits.replace(/\D/g, '').length >= 9 ? `tel:${digits}` : null;
}

export function rmRowActionLabel(tab: RmTab, action: RmRowAction): string {
  return (tab === 'contact' ? RM_CONTACT_ACTION_LABEL[action] : undefined) ?? RM_ROW_ACTION_LABEL[action];
}

/**
 * ── "ดึงไปโทร" จากแถวรายชื่อผู้สมัคร (เจ้าของเคาะ 11 ส.ค. 2569 รอบหก) ──────────
 *
 * จับ call hold (ล็อกตัวเดียวกับหน้า Matching — ผูกเบอร์ ไม่ใช่ ref) ได้เฉพาะใบที่
 *   1. มีเบอร์ — server จะแปลง E.164 เอง แต่ใบไม่มีเบอร์เลยไม่มีอะไรให้ล็อก
 *   2. **ผูกใบขอ (`job_id`)** — POST บังคับ jobId เพื่อเช็ค BU scope
 *      ใบที่เจ้าหน้าที่คีย์เอง (job_id ว่าง) จับไม่ได้ **โดยตั้งใจ** — ผ่อนเมื่อไหร่
 *      ล็อกเบอร์ข้ามแผนกได้ (ขัด fail-safe) · ปุ่มต้อง disable พร้อมบอกเหตุผล
 */
export type RmHoldability =
  | { ok: true }
  | { ok: false; reason: string };

export function canHoldApplication(row: {
  phone?: string | null;
  job_id?: string | null;
}): RmHoldability {
  if (!row.phone?.trim()) return { ok: false, reason: 'ไม่มีเบอร์โทร' };
  if (!row.job_id?.trim()) {
    return { ok: false, reason: 'ใบคีย์เองที่ไม่ผูกใบขอ เก็บไปโทรเองไม่ได้' };
  }
  return { ok: true };
}

/** สีกล่องเลขแท็บการติดต่อ (แบบร่างรอบ 4 · 23 พ.ย. 2569) — เขียว = ติดต่อได้ · แดง = ติดต่อไม่ได้ · เหลือง = ยังไม่โทร */
export const CONTACT_KPI_TONE: Record<ContactChip, ToneKey> = {
  all: 'neutral',
  uncalled: 'warn',
  called: 'info',
  ok: 'success',
  fail: 'danger',
};

/** สมการใต้กล่องเลข — ทั้งหมด = ยังไม่โทร + โทรแล้ว · โทรแล้ว = ติดต่อได้ + ติดต่อไม่ได้ (นิยามใน `isInContactChip`) */
export function contactEquation(c: Record<ContactChip, number>): string {
  const n = (x: number) => x.toLocaleString('th-TH');
  return `ทั้งหมด ${n(c.all)} = ยังไม่โทร ${n(c.uncalled)} + โทรแล้ว ${n(c.called)} · โทรแล้ว ${n(c.called)} = ติดต่อได้ ${n(c.ok)} + ติดต่อไม่ได้ ${n(c.fail)}`;
}

/**
 * "ส่ง AI โดย …" (เจ้าของ 2 ธ.ค. 2569 Choice "ไม่กัน แต่บอกว่า AI ส่งโดยใคร") — คนกดปุ่มส่ง AI = ชื่อเล่น (server แปลงจากอีเมล)
 * เคยส่ง AI แต่ไม่มีคนกด (ส่งเองตอนกรอก/ตัวส่งอัตโนมัติ) = "ระบบ" · ยังไม่เคยส่ง AI = ไม่ขึ้นบรรทัดนี้
 */
export function aiSenderText(
  r: Pick<PublicApplication, 'call_choice' | 'call_choice_by_name' | 'call_choice_at' | 'last_call_sent_at'>,
): string | null {
  const sentAt = r.last_call_sent_at ? Date.parse(r.last_call_sent_at) : NaN;
  const choseAt = r.call_choice_at ? Date.parse(r.call_choice_at) : NaN;
  if (r.call_choice === 'ai' && r.call_choice_by_name) {
    /**
     * ชื่อคนกดขึ้นเฉพาะเมื่อมีสายส่งเข้าคิวหลังกดจริง (เจ้าของ 2 ธ.ค. 2569 Choice "แก้") — กดแล้วระบบข้าม (เช่นบั๊ก
     * "อยู่ในคิว AI อยู่แล้ว" ตอนเที่ยง 2 ธ.ค. เจมส์กด 2,637 คน เข้าคิว 335) เดิมก็ขึ้น "ส่ง AI โดย เจมส์" ดูเหมือนโทรแล้ว
     * เผื่อเวลาเครื่องต่างกัน 1 นาที · ไม่รู้เวลากด (ข้อมูลเก่า) = เชื่อชื่อคนกดตามเดิม
     */
    if (Number.isNaN(choseAt) || (!Number.isNaN(sentAt) && sentAt >= choseAt - 60_000)) return `ส่ง AI โดย ${r.call_choice_by_name}`;
    return null;
  }
  if (r.call_choice === 'ai' || r.last_call_sent_at) return 'ส่ง AI โดย ระบบ';
  return null;
}

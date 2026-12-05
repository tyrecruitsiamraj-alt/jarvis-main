import { apiFetch } from '@/lib/apiFetch';
import { TONE, type ToneKey } from '@/lib/designTokens';
import type { LumosNextAction } from '@/lib/lumosDispatchApi';
import type { FollowOutcome } from '@/lib/followOutcome';
import type { FollowStaffCallOutcome } from '@/lib/followStaffCall';
import { withFollowDayCalls } from '@/lib/followDayCall';
import { toYmdBangkok } from '@/lib/dateTh';
import { chunkFollowDays, clearFollowSyncCache, diffFollowDays, readFollowDays, sortFollowLikeServer, writeFollowDays, type FollowDayDigest } from '@/lib/followSyncCache';

export type FollowCallStatus = 'pending' | 'delivered' | 'completed' | 'failed' | 'cancelled';

/** สถานะสายที่รู้จัก — ค่าที่อ่านไม่ออกต้องไม่ขึ้นป้ายมั่ว (ใช้ร่วมป๊อปรายชื่อกับตารางแท็บผู้สมัคร) */
export const isFollowCallStatus = (v: unknown): v is FollowCallStatus =>
  v === 'pending' || v === 'delivered' || v === 'completed' || v === 'failed' || v === 'cancelled';

export type FollowEntry = {
  id: string;
  recipient_name: string;
  recipient_phone: string;
  topic: string;
  note: string | null;
  /** เบอร์เจ้าหน้าที่ผู้ติดตาม — AI บอกผู้สมัครไว้โทรกลับ */
  staff_phone?: string | null;
  /**
   * ผลตอนพยายามส่งเข้าคิว AI ตอนสร้าง (migration 109)
   * `null` = แถวเก่าก่อนมีคอลัมน์นี้ ⇒ ไม่รู้ว่าทำไม (ห้ามตีความว่าส่งแล้ว)
   */
  dispatch_state?: string | null;
  /**
   * เหตุที่ดันรายการไปหา Lumos ไม่สำเร็จ (คู่กับ `dispatch_state = 'push_failed'`)
   * `null` = ไม่เคยล้ม หรือส่งซ้ำสำเร็จแล้ว
   */
  dispatch_error?: string | null;
  scheduled_at: string | null;
  /** หน่วยงานที่ตามเรื่องให้ + รหัสไซต์ (096) — null = ไม่ได้ระบุ */
  unit_name?: string | null;
  site_code?: string | null;
  /** สายที่เท่าไหร่ (113) — null = แถวเก่า/ไม่ได้ระบุ ⇒ ถือเป็นสายแรก · ตารางหลายวันนับต่อทั้งชุด (เลือกบทของ AI) */
  call_round?: number | null;
  /**
   * **"วันที่ D · สายที่ N" ที่คนอ่านบนจอ** (1 ต.ค. 2569 · คิดฝั่งหน้าเว็บตอนโหลด `withFollowDayCalls`)
   * `call_day` = วันที่เท่าไหร่ของชุด (null = ชุดวันเดียว) · `call_of_day` = สายที่เท่าไหร่ของวันนั้น
   * ไม่มีคีย์ (แถวที่ไม่ได้ผ่าน `listFollowEntries`) = ถอยไปใช้ `call_round`
   */
  call_day?: number | null;
  call_of_day?: number | null;
  /**
   * ใครโทรรอบนี้ (121) — `'ai'` ส่งให้ Lumos · `'manual'` เจ้าหน้าที่โทรเอง
   * แถวเก่าที่ไม่มีค่านี้ = `'ai'` (เส้นหลังบ้านเติมให้แล้ว ฝั่งจอไม่ต้องเดา)
   */
  call_mode?: 'ai' | 'manual';
  /**
   * ยังไม่กำหนดเวลาโทร (134 · Journey ข้อ 5 "ยังไม่ชัวร์เวลา") — true = เวลาใน scheduled_at เป็นค่าแทน
   * จอทุกจุดโชว์ "ยังไม่ระบุเวลา" · เป็นคนโทรเสมอจนกว่าจะตั้งเวลาจริง
   */
  time_tbd?: boolean;
  /** "ติดตามครั้งที่" ของวันแรกในชุด (137 · 6 ต.ค. 2569) — null/1 = นับ 1 ตามเดิม · เลขวันคิดที่ `followDayCall.ts` */
  plan_day_start?: number | null;
  /** "ติดตามครั้งที่" ของวันของสายนี้ (140 · เลือกรายวันในตารางหลายวัน 8 ต.ค. 2569) — มีค่า = เลขวันบนจอใช้ค่านี้ */
  plan_day_no?: number | null;
  /** ประเภทใบส่งคนแทนจาก iRecruit (136) — 'EX' = คนนอก · ค่าอื่น = คนใน · null = ไม่รู้ */
  replace_type?: string | null;
  /** ที่มาของแถว (133) — `irecruit-replace:<ใบ>:<ช่อง>:<คน>` = ดึงจาก iRecruit · null = คีย์เอง */
  source_ref?: string | null;
  /**
   * รอบเวลาของวันนั้น (092 · HH:MM) — **หนึ่งแถว = หนึ่งวัน แต่มีได้หลายรอบ**
   * `null`/ไม่มี = รอบเดียวตามเวลาใน `scheduled_at`
   */
  call_times?: string[] | null;
  /** ชุดตาราง (092) — สายของคนเดียวกันที่ตั้ง/แก้พร้อมกัน · null = แถวเก่า/รอบเดี่ยว */
  group_id?: string | null;
  /**
   * เบอร์ฉุกเฉินที่ส่งไปกับสายนั้น — เบอร์ที่ **AI โทรหา** เมื่อติดต่อผู้รับไม่ได้
   * ⚠️ บอกได้แค่ว่า **ส่งเบอร์ไปแล้ว** · Lumos ยังไม่ส่งกลับมาว่าโทรเบอร์นี้หรือยัง
   */
  emergency_phone?: string | null;
  /** ชื่อเล่นเจ้าของเบอร์ฉุกเฉิน (หน้าผู้ใช้งาน · 29 ต.ค. 2569) — หาไม่เจอ = ไม่มี */
  emergency_name?: string | null;
  /**
   * ทีมของรายการ (131 · 1 ต.ค. 2569) — null = ทีมติดตาม (แท็บรายชื่อติดตาม) · `'replacement'` = ทีมส่งคนแทน
   * ฐานยังไม่รัน 131 = ไม่มีคีย์ ⇒ อ่านเป็นทีมติดตาม (ของเดิม)
   */
  follow_team?: 'replacement' | null;
  /** 🔴 เจ้าของข้อมูล = **คนที่กรอกครั้งแรก** ไม่เปลี่ยนแม้มีคนอื่นมาแก้ทีหลัง */
  created_by_name: string | null;
  /**
   * ชื่อที่โชว์ของคน (QA รอบ 2 ข้อ 40 · เจ้าของ Choice "เพิ่มโดย" + ชื่อเล่นหน้าผู้ใช้งาน → ชื่อจริง · ห้ามอีเมล)
   * มาจากเส้นรายการเท่านั้น · `*_name` ยังเป็นอีเมล (ค่าของตัวกรองเจ้าของงาน) — จออ่านผ่าน `followPersonName`
   */
  created_by_display?: string | null;
  updated_by_display?: string | null;
  completed_by_display?: string | null;
  staff_called_by_display?: string | null;
  created_at: string | null;
  /** คนแก้ล่าสุด — คนละคนกับเจ้าของข้อมูลได้ */
  updated_at?: string | null;
  updated_by_name?: string | null;
  cancelled: boolean;
  /**
   * ปิดงานแล้ว (095) — **คนละเรื่องกับ `cancelled`**
   * ยกเลิก = ไม่ต้องตามแล้ว ตัดสายทิ้งก่อนถึงวัน · ปิดงาน = ตามจนจบแล้ว จบแบบไหน
   */
  completed_at?: string | null;
  outcome_code?: string | null;
  outcome_note?: string | null;
  completed_by_name?: string | null;
  /**
   * **ผลที่เจ้าหน้าที่ลงเอง** ของรอบคนโทร (130 · 30 ก.ย. 2569) — คนละช่องกับ `call_outcome` (ผลจาก AI)
   * สภาพ/สีของรอบรวมสองแหล่งด้วย `effectiveCallOutcome()` (`src/lib/followStaffCall.ts`) ที่เดียว
   */
  staff_call_outcome?: string | null;
  staff_call_note?: string | null;
  staff_called_at?: string | null;
  staff_called_by_name?: string | null;
  /**
   * สถานะในคิว AI — 🔴 **`null` ได้** เมื่อรายการนี้ไม่เคยเข้าคิวเลย
   * (SQL เป็น LEFT JOIN) · เดิมประกาศเป็น non-null ⇒ จอวาดป้ายว่างเปล่า
   * คนเห็นช่องโล่ง ๆ แล้วไม่รู้ว่า "ไม่ได้ส่ง" — ใช้ `followDispatchLabel()` แทน
   */
  call_status: FollowCallStatus | null;
  call_outcome: string | null;
  /** รอบที่โทรล่าสุด — null = ยังไม่มีแถวคิว (ยังไม่ได้ส่งให้ AI) */
  call_attempt?: number | null;
  /**
   * สถานะ followup ของคิว (070): `retry_scheduled` · **`needs_human`** · `closed`
   * — กล่อง "โทรครบแล้ว" (Phase 7.1) นับ `needs_human` เข้ากองด้วย
   */
  followup_state?: string | null;
  /** แผนของวันนี้ยังไม่เคยไปถึง Lumos — จอขึ้น "ยังไม่ได้ส่งให้ AI" + ปุ่มส่งเฉพาะวันนั้น (26 ต.ค. 2569) */
  lumos_unsent?: boolean;
  call_summary: string | null;
  /**
   * **คำที่คนรับสายพูดเอง** (ต่อจาก transcript ฝั่ง candidate) — `null` = ไม่มี
   *
   * ต่างจาก `call_summary` ซึ่งเป็นคำบรรยายของ AI มุมมองบุคคลที่สาม
   * ("ผู้รับสายแจ้งว่า…") · ช่อง "เขาตอบว่าอะไร" ต้องใช้ตัวนี้เป็นหลัก
   */
  call_reply?: string | null;
  /** วันที่เริ่มงาน (YYYY-MM-DD) + ประกัน/ผู้ติดต่อลูกค้า (145 · 14 ต.ค. 2569) — ฟอร์มเพิ่มขั้น 1/4 */
  start_date?: string | null;
  insurance_type?: string | null;
  /** ตำแหน่งคนไปแทน (165 · 27 ต.ค. 2569) เช่น Spare */
  replace_position?: string | null;
  customer_name?: string | null;
  customer_contact?: string | null;
  customer_phone?: string | null;
  next_action: LumosNextAction | null;
  called_at: string | null;
};

/**
 * ขั้น 4 ของฟอร์มเพิ่ม — ประกัน (dropdown · `followInsuranceTypesApi`) + ลูกค้า พิมพ์เอง
 * 🔴 16 ต.ค. 2569 เจ้าของ: *"ไม่เอาดึงจากเงื่อนไซด์แล้ว"* — ถอดเส้น /api/follow-unit-info (ดึงจาก ERP) ออกทั้งเส้น
 */

export type NewFollowEntry = {
  recipient_name: string;
  recipient_phone: string;
  topic: string;
  /** ทีม (131) — ส่งเฉพาะเมื่อกดเพิ่มจากแท็บติดตามส่งคนแทน · ไม่ส่ง = ทีมติดตาม (ของเดิม) */
  follow_team?: 'replacement';
  note?: string;
  staff_phone?: string;
  scheduled_at?: string;
  /** ตารางโทร (092) — uuid เดียวต่อ 1 คน (client gen · ยิง 1 แถว/วัน ผูก group เดียว) */
  group_id?: string;
  /** รอบเวลาของวันนั้น (HH:MM) — หลายรอบในวันเดียว (Lumos หยุดที่เหลือเมื่อยืนยัน) */
  call_times?: string[];
  /** หน่วยงาน + รหัสไซต์ (096) — เลือกจากใบขอแล้วเติมให้ทั้งคู่ */
  unit_name?: string;
  site_code?: string;
  /**
   * รอบนี้คือ "สายที่เท่าไหร่" (113 · เจ้าของสั่ง 1 ก.ย. 2569) — คนเลือกจาก dropdown
   * 1 = ใช้บทสายแรก · 2 ขึ้นไป = ใช้บทรอบถัดไป · ไม่ส่ง = ถือเป็นสายแรก
   */
  call_round?: number;
  /**
   * **ทุกรอบของคนนี้ในคำขอเดียว** (11 ก.ย. 2569) — ส่งมาเมื่อไหร่ ฝั่ง API จะสร้าง
   * ครบทุกรอบแล้วดัน **แผนเดียว** ที่มีทุก step ไปหา Lumos
   *
   * 🔴 ต้องส่งพร้อมกัน **ห้ามยิงทีละรอบ** — ยิงทีละรอบ = แผนแยกกันรอบละแผนไปที่
   * เบอร์เดียวกัน แผนหลังทับแผนแรก สายแรกไม่ได้โทร (วัดจริง 11 ก.ย. 2569)
   */
  rounds?: Array<{
    scheduled_at: string;
    staff_phone?: string;
    call_round?: number;
    /** ใครโทรรอบนี้ (121) — ไม่ส่ง = ตามค่าของทั้งคำขอ */
    call_mode?: 'ai' | 'manual';
    /** ยังไม่กำหนดเวลา (134) — เวลาใน scheduled_at เป็นค่าแทน · ฝั่ง API บังคับเป็นคนโทร */
    time_tbd?: boolean;
    /** "ติดตามครั้งที่" ของวันนี้ (140) */
    plan_day_no?: number;
  }>;
  /**
   * ใครโทร (121 · เจ้าของสั่ง 20 ก.ย. 2569) — `'manual'` = **ไม่ส่งเข้าคิว AI เลย**
   * แถวยังถูกสร้างตามปกติ เพื่อให้วันที่ตั้งใจโทรเองมีร่องรอยและมีคนรับผิดชอบ
   */
  call_mode?: 'ai' | 'manual';
  /** ยังไม่กำหนดเวลา (134) — เวลาที่ส่งเป็นค่าแทน (เที่ยงคืนของวันนั้น) · ฝั่ง API บังคับเป็นคนโทร */
  time_tbd?: boolean;
  /** "ติดตามครั้งที่" ของวันแรกในชุด (137) — ไม่ส่ง/1 = นับ 1 */
  plan_day_start?: number;
  /** วันที่เริ่มงาน YYYY-MM-DD + ขั้น 4 ประกัน/ผู้ติดต่อลูกค้า (145 · 14 ต.ค. 2569) — ไม่บังคับ */
  start_date?: string;
  insurance_type?: string;
  replace_position?: string | null;
  customer_name?: string;
  customer_contact?: string;
  customer_phone?: string;
};

/** ฟิลด์ที่แก้ไขได้ (096) — ไม่รวมเจ้าของข้อมูลและตารางโทร (ดูเหตุผลที่ฝั่ง API) */
export type EditFollowEntry = {
  recipient_name: string;
  recipient_phone: string;
  topic: string;
  note?: string;
  staff_phone?: string;
  scheduled_at?: string;
  unit_name?: string;
  site_code?: string;
  /** เปลี่ยนเบอร์ของสายที่เหลือในชุดเดียวกันด้วย (4 ต.ค. 2569) */
  apply_phone_to_set?: boolean;
};

async function readError(r: Response): Promise<string> {
  const data = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
  return data.message || data.error || `ไม่สำเร็จ (HTTP ${r.status})`;
}

/**
 * หนึ่งหน้าของเส้น `/api/follow` — ฝั่ง API รับได้ถึง 2,000 ต่อครั้ง (เดิม 500)
 * 🔴 QA 17 ต.ค. 2569: ฐานมี 7,438 แถว เพิ่มวันละ ~394 · เพดานเดิม 20 หน้า × 500 = 10,000 จะชนราว 23 ต.ค.
 *    แล้วรายการโหลดไม่ครบ ⇒ หน้าใหญ่ขึ้น (2,000) + เพดาน 30 หน้า = 60,000 แถว · ยิงพร้อมกันทีละ 4 หน้า
 */
// 5 ธ.ค. 2569 QA: 2,000 → 6,000 (27,315 แถว จาก 14 คำขอเหลือ 5 · คู่กับเพดานฝั่ง API)
const FOLLOW_PAGE_SIZE = 6000;
/** กันวนไม่รู้จบถ้าเส้นตอบเพี้ยน */
const FOLLOW_MAX_PAGES = 30;
/**
 * ยิงพร้อมกันได้ทีละกี่หน้า — กันฐานโดนถล่มตอนทุกคนเปิดหน้าติดตามพร้อมกัน
 * 10 พ.ย. 2569: 4 → 8 (เจ้าของ "เปิดครั้งแรกให้เร็วกว่านี้อีก") — เส้นตัดหน้าก่อน join แล้ว หน้าละ ~0.16 วิ (เดิม 0.6) · 16,000 แถว = รอบเดียวจบ
 */
const FOLLOW_PAGE_CONCURRENCY = 8;

/**
 * 🔴 **ต้องดึงให้ครบทุกแถว ห้ามหยุดที่หน้าแรก** (20 ก.ย. 2569)
 *
 * เดิมยิงครั้งเดียวไม่ส่ง `limit` ⇒ ได้ 200 แถวแรก · ตอนนั้นฐานมี 257
 * ⇒ ป้ายแท็บ · ปฏิทิน · ตาราง Planning คิดจากของไม่ครบ **แบบเงียบ ๆ**
 * (เจ้าของจับได้ว่าเลขบนหน้าไม่สอดคล้องกัน) · ตอนนี้ไล่ดึงจนครบตาม `total`
 */
/**
 * ทั้งชุด — หน้าแรกบอกยอดจริง (`total`) แล้วโหลดหน้าที่เหลือ **พร้อมกัน**
 * เจ้าของ 8 ต.ค. 2569 "หน้าอื่นที่ช้าไล่แก้ให้เร็วด้วย" — วัดจริง: 4,208 แถว = 9 หน้า โหลดต่อกันทีละหน้ารวม ~2.4 วิ
 * ลำดับแถวเหมือนเดิม (ต่อหน้าตาม offset) · เส้นเก่าที่ไม่ส่ง has_more/total = หน้าเดียวจบ
 */
/** เฉพาะบางสาย (3 ธ.ค. 2569) — หัวข้อเดียว (หน้าดูแลหลังเริ่มงาน) · กลุ่มเดียว (ย้อนกลับไปติดตามครบ) · ไม่ส่ง = ทั้งตาราง */
export type FollowListFilter = { topic?: string; groupId?: string };

async function fetchFollowPage(
  offset: number,
  band?: FollowRefreshBand,
  filter?: FollowListFilter,
): Promise<{ items: FollowEntry[]; total?: number; has_more?: boolean }> {
  const qs = new URLSearchParams({ limit: String(FOLLOW_PAGE_SIZE), offset: String(offset) });
  if (filter?.topic) qs.set('topic', filter.topic);
  if (filter?.groupId) qs.set('group_id', filter.groupId);
  if (band) {
    qs.set('band_from', band.from);
    qs.set('band_to', band.to);
    qs.set('created_since', band.since);
  }
  const r = await apiFetch(`/api/follow?${qs}`);
  if (!r.ok) throw new Error(await readError(r));
  const data = (await r.json()) as { items?: FollowEntry[]; total?: number; has_more?: boolean };
  return { items: data.items ?? [], total: data.total, has_more: data.has_more };
}

/**
 * รายการชุดล่าสุดโหลดไม่ครบ (ยอดในฐานเกินเพดาน `FOLLOW_MAX_PAGES × FOLLOW_PAGE_SIZE`) — QA รอบ 2 ข้อ 50 (12 ต.ค. 2569)
 * เดิมตัดทิ้งเงียบ ๆ · หน้าติดตามอ่านค่านี้แล้วขึ้นคำเตือน · null = ครบ
 */
let lastFollowListShortfall: { loaded: number; total: number } | null = null;
export function followListShortfall(): { loaded: number; total: number } | null {
  return lastFollowListShortfall;
}

export async function listFollowEntries(filter?: FollowListFilter): Promise<FollowEntry[]> {
  if (!filter?.topic && !filter?.groupId) {
    if (FOLLOW_SYNC_ON) {
      try {
        return withFollowDayCalls(await listFollowEntriesSynced());
      } catch {
        /* ที่เก็บในเครื่องใช้ไม่ได้/ซิงก์ล้ม — ถอยไปโหลดเต็มชุดจาก server (ข้อมูลชุดเดียวกัน) */
      }
    } else {
      // ปิดอยู่ = ล้างที่เก็บที่อาจค้างจากช่วงที่เปิด (ชื่อ/เบอร์ไม่ค้างในเครื่อง)
      void clearFollowSyncCache();
    }
  }
  return listFollowEntriesFull(filter);
}

/**
 * ═══ ซิงก์กับที่เก็บในเครื่อง (`followSyncCache.ts`) ═══
 * ① ลายนิ้วมือต่อวันนัดจาก server ② เทียบกับที่เก็บ ③ โหลดเฉพาะวันที่เปลี่ยน (ก้อนละ ~2,500 สาย พร้อมกัน)
 * ④ เก็บวันที่โหลดมา + ลบวันที่หายไป ⑤ รวมทุกวัน เรียงแบบเส้นเดิม · ยอดรวมต้องเท่า digest ไม่งั้นโยน (ถอยไปโหลดเต็ม)
 */
/**
 * 🔴 ปิดไว้ (4 ธ.ค. 2569) — วัดบนเว็บจริง: สายตรงกับโหลดเต็มครบทุกแถว แต่ลายนิ้วมือต้องให้ server ประกอบสายทั้งตารางทุกครั้ง
 * (9–17 วิ ตามภาระฐาน) · เครื่องเปล่าเปิดครั้งแรก 54 วิ (โหลดเต็มเดิม 20 วิ) ⇒ ช้ากว่าเดิม ไม่ได้ผลตามที่สัญญา ⇒ กลับไปโหลดเต็ม
 * เปิดใหม่ได้เมื่อ server ทำลายนิ้วมือได้ถูก (เช่น จำสายที่ประกอบแล้วไว้ที่ server) — เทสต์ของตัวซิงก์ยังคุมตรรกะไว้
 */
const FOLLOW_SYNC_ON = false;

async function listFollowEntriesSynced(): Promise<FollowEntry[]> {
  const r = await apiFetch('/api/follow?sync=digest');
  if (!r.ok) throw new Error(await readError(r));
  const digest = (await r.json()) as { viewer: string; total: number; days: FollowDayDigest };
  const today = toYmdBangkok(new Date());
  let cached: Map<string, { h: string; rows: FollowEntry[] }>;
  try {
    cached = await readFollowDays(digest.viewer, today);
  } catch {
    cached = new Map();
  }
  const { fetch: need, remove } = diffFollowDays(digest.days, cached);
  const fresh: Array<{ day: string; h: string; rows: FollowEntry[] }> = [];
  const chunks = chunkFollowDays(need, digest.days);
  for (let i = 0; i < chunks.length; i += FOLLOW_PAGE_CONCURRENCY) {
    const got = await Promise.all(
      chunks.slice(i, i + FOLLOW_PAGE_CONCURRENCY).map(async (days) => {
        const res = await apiFetch(`/api/follow?sync=days&days=${encodeURIComponent(days.join(','))}`);
        if (!res.ok) throw new Error(await readError(res));
        return (await res.json()) as { items: FollowEntry[]; days: FollowDayDigest };
      }),
    );
    for (const g of got) {
      const byDay = new Map<string, FollowEntry[]>();
      for (const it of g.items) {
        const k = followSyncDayOf(it.scheduled_at);
        byDay.set(k, [...(byDay.get(k) ?? []), it]);
      }
      for (const [day, info] of Object.entries(g.days)) fresh.push({ day, h: info.h, rows: byDay.get(day) ?? [] });
    }
  }
  for (const f of fresh) cached.set(f.day, { h: f.h, rows: f.rows });
  // วันที่ขอแต่ไม่มีสายแล้ว (ระหว่างสองคำขอ) = ลบ
  const gotDays = new Set(fresh.map((f) => f.day));
  const gone = [...remove, ...need.filter((d) => !gotDays.has(d))];
  for (const d of gone) cached.delete(d);
  const all = sortFollowLikeServer([...cached.values()].flatMap((v) => v.rows));
  // ยอดต้องเท่ากับที่ server นับตอนทำลายนิ้วมือ (สายเพิ่ม/ลบระหว่างทางยอมให้ต่างได้เฉพาะวันที่เพิ่งโหลด) — ต่างมาก = ไม่ใช้ของในเครื่อง
  const drift = Math.abs(all.length - digest.total);
  if (drift > fresh.reduce((s, f) => s + f.rows.length, 0) + 50) throw new Error('follow sync total mismatch');
  void writeFollowDays(digest.viewer, today, fresh, gone).catch(() => undefined);
  lastFollowListShortfall = null;
  return all;
}

/** วันนัด (วันที่ไทย) ของสาย — ตัวเดียวกับ server (`syncDayOf` ใน api/_handlers/follow.ts) */
function followSyncDayOf(scheduledAt: string | null | undefined): string {
  if (!scheduledAt) return 'none';
  const d = new Date(scheduledAt);
  return Number.isNaN(d.getTime()) ? 'none' : toYmdBangkok(d);
}

/** โหลดเต็มชุดจาก server ทีละหน้า (เส้นเดิม) — ใช้ตอนกรองหัวข้อ/กลุ่ม และตอนที่เก็บในเครื่องใช้ไม่ได้ */
export async function listFollowEntriesFull(filter?: FollowListFilter): Promise<FollowEntry[]> {
  const first = await fetchFollowPage(0, undefined, filter);
  lastFollowListShortfall = null;
  const all: FollowEntry[] = [...first.items];
  if (first.items.length > 0 && first.has_more === true) {
    const total = Number(first.total);
    if (Number.isFinite(total) && total > all.length) {
      // ขนาดหน้าจริงที่เซิร์ฟเวอร์ให้มา (เซิร์ฟเวอร์รุ่นเก่าตัดที่ 500) — ห้ามใช้ค่าที่ขอ ไม่งั้นข้ามแถว
      const step = first.items.length;
      const offsets: number[] = [];
      for (let off = all.length; off < total && offsets.length < FOLLOW_MAX_PAGES - 1; off += step) offsets.push(off);
      for (let i = 0; i < offsets.length; i += FOLLOW_PAGE_CONCURRENCY) {
        const pages = await Promise.all(offsets.slice(i, i + FOLLOW_PAGE_CONCURRENCY).map((o) => fetchFollowPage(o, undefined, filter)));
        for (const p of pages) all.push(...p.items);
      }
      if (total > all.length) lastFollowListShortfall = { loaded: all.length, total };
    } else {
      // ไม่รู้ยอดรวม — ไล่ทีละหน้าแบบเดิม
      for (let page = 1; page < FOLLOW_MAX_PAGES; page += 1) {
        const p = await fetchFollowPage(all.length, undefined, filter);
        all.push(...p.items);
        if (p.items.length === 0 || p.has_more !== true) break;
      }
    }
  }
  // เลข "วันที่ · สายที่" ต้องคิดจากทั้งชุด — ที่เดียวตอนโหลด ทุกจอที่อ่านรายการนี้เห็นเลขเดียวกัน
  return withFollowDayCalls(all);
}

/**
 * ช่วงของรอบรีเฟรช 25 วิ (เจ้าของ 10 พ.ย. 2569 Choice "รอบ 25 วิดึงเฉพาะสายช่วงนี้")
 * = สายที่นัดโทร 3 วันก่อนถึงสิ้นวันพรุ่งนี้ (เวลาไทย) + สายที่สร้างตั้งแต่ `since` · โหลดเต็มยังทำทุก 5 นาที/หลังกดทำอะไร
 */
export type FollowRefreshBand = { from: string; to: string; since: string };

const DAY_MS = 86_400_000;
const BKK_OFFSET_MS = 7 * 3_600_000;
export const FOLLOW_BAND_DAYS_BACK = 3;
/** สุดวันพรุ่งนี้เวลาไทย = เที่ยงคืนต้นวันมะรืน */
export function followRefreshBand(now: Date, since: Date): FollowRefreshBand {
  const bkkMidnight = Math.floor((now.getTime() + BKK_OFFSET_MS) / DAY_MS) * DAY_MS - BKK_OFFSET_MS;
  return {
    from: new Date(now.getTime() - FOLLOW_BAND_DAYS_BACK * DAY_MS).toISOString(),
    to: new Date(bkkMidnight + 2 * DAY_MS).toISOString(),
    since: since.toISOString(),
  };
}

/** สายของช่วง — ไล่ทุกหน้าของช่วง (ปกติหน้าเดียว) · ยังไม่ใส่เลข "ครั้งที่ · สายที่" (ผู้เรียกรวมกับชุดเดิมแล้วคิดใหม่) */
export async function listFollowBand(band: FollowRefreshBand): Promise<FollowEntry[]> {
  const all: FollowEntry[] = [];
  for (let page = 0; page < FOLLOW_MAX_PAGES; page += 1) {
    const p = await fetchFollowPage(all.length, band);
    all.push(...p.items);
    if (p.items.length === 0 || p.has_more !== true) break;
  }
  return all;
}

/** รวมสายของช่วงทับชุดเดิมด้วย id (ใหม่ทับเก่า · สายใหม่ต่อท้าย) แล้วคิดเลข "ครั้งที่ · สายที่" ใหม่ทั้งชุด */
export function mergeFollowBand(prev: readonly FollowEntry[], fresh: readonly FollowEntry[]): FollowEntry[] {
  if (fresh.length === 0) return prev as FollowEntry[];
  const byId = new Map(fresh.map((e) => [e.id, e]));
  const merged = prev.map((e) => byId.get(e.id) ?? e);
  const known = new Set(prev.map((e) => e.id));
  for (const e of fresh) if (!known.has(e.id)) merged.unshift(e);
  return withFollowDayCalls(merged);
}

export async function createFollowEntry(input: NewFollowEntry): Promise<FollowEntry> {
  const r = await apiFetch('/api/follow', { method: 'POST', body: JSON.stringify(input) });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry;
}

/**
 * สร้าง **ทุกรอบของคนเดียวกันในคำขอเดียว** — คืนทุกแถวที่สร้าง
 *
 * 🔴 ใช้ตัวนี้เสมอเมื่อตั้งมากกว่าหนึ่งรอบ (เจ้าของสั่ง 11 ก.ย. 2569)
 * ยิงทีละรอบ = ฝั่งเราสร้างแผนแยกกันรอบละแผนไปที่เบอร์เดียวกัน แผนหลังทับแผนแรก
 * **สายแรกจะไม่ได้โทรและไม่มีผลกลับ**
 */
export async function createFollowRounds(
  input: NewFollowEntry & { rounds: NonNullable<NewFollowEntry['rounds']> },
): Promise<FollowEntry[]> {
  const r = await apiFetch('/api/follow', { method: 'POST', body: JSON.stringify(input) });
  if (!r.ok) throw new Error(await readError(r));
  const data = (await r.json()) as { items?: FollowEntry[] } | FollowEntry;
  // เส้นเดิมคืนแถวเดียว (ตอนส่งรอบเดียว) — รองรับทั้งสองรูปเพื่อไม่ผูกกับลำดับ deploy
  return Array.isArray((data as { items?: FollowEntry[] }).items) ? (data as { items: FollowEntry[] }).items : [data as FollowEntry];
}

/**
 * ส่งคนแทนคีย์เอง = 3 สายจากวันเวลาเข้างาน (เจ้าของ 7 ต.ค. 2569 "ต้องมี 3 สายนะทุกคนเลย")
 * server คิดสายเอง (`planReplaceCalls` ตัวเดียวกับรอบดึง iRecruit) — `scheduled_at` ส่งเพื่อผ่านตัวตรวจเดิมเท่านั้น
 */
export async function createReplaceFollow(
  input: Omit<NewFollowEntry, 'rounds'> & {
    replace_start: { ymd: string; hhmm: string };
    /** ใครโทรรายสาย — confirm / lead60 / lead15 */
    replace_modes?: Record<'confirm' | 'lead60' | 'lead15', 'ai' | 'manual'>;
  },
): Promise<FollowEntry[]> {
  const r = await apiFetch('/api/follow', { method: 'POST', body: JSON.stringify(input) });
  if (!r.ok) throw new Error(await readError(r));
  const data = (await r.json()) as { items?: FollowEntry[] } | FollowEntry;
  return Array.isArray((data as { items?: FollowEntry[] }).items) ? (data as { items: FollowEntry[] }).items : [data as FollowEntry];
}

/** ผลของการแก้ตารางทั้งชุด (1 ต.ค. 2569) — `lumos.pushed = false` ต้องขึ้นบนจอ ห้ามเงียบ */
export type FollowScheduleReplaceResult = {
  group_id: string;
  kept: number;
  cancelled: number;
  created: number;
  lumos: { pushed: boolean; plans: number; rounds: number; reason: string | null };
};

/**
 * **แก้ตารางทั้งชุด** (เจ้าของ Choice 1 ต.ค. 2569 "แก้ตารางหลังบันทึกไม่ได้ → แก้")
 * `replace_ids` = สายที่จอเปิดให้แก้ทั้งหมด · `rounds` = ตารางใหม่ (มี id = สายเดิม · ไม่มี = สายใหม่ · ที่หายไป = เอาออก)
 * 409 = มีสายโทรไปแล้ว/ถูกแก้ระหว่างเปิดจอ (ปิดแล้วเปิดใหม่)
 */
export async function replaceFollowSchedule(
  anchorId: string,
  body: {
    replace_ids: string[];
    rounds: Array<{ id?: string; scheduled_at: string; call_mode: 'ai' | 'manual'; staff_phone?: string | null; note?: string }>;
  },
): Promise<FollowScheduleReplaceResult> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(anchorId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'replace_schedule', ...body }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowScheduleReplaceResult;
}

/**
 * แก้ข้อมูลคนทั้งชุด (ป๊อปแก้ไข 4 หน้า · เจ้าของ 20 ต.ค. 2569 Choice "ทั้งชุดของคนนั้น")
 * `replan: false` = จะแก้ตารางต่อ (เส้นแก้ตารางส่งแผนใหม่ให้ Lumos เอง)
 */
export async function updateFollowSet(
  anchorId: string,
  body: {
    recipient_name: string;
    recipient_phone: string;
    topic: string;
    note?: string;
    unit_name?: string;
    site_code?: string;
    start_date?: string;
    insurance_type?: string;
    replace_position?: string | null;
    customer_name?: string;
    customer_contact?: string;
    customer_phone?: string;
    replan?: boolean;
    /** เบอร์เจ้าหน้าที่ทั้งชุด (ส่งคนแทน) — ไม่ส่ง = คงเดิม · ว่าง = ล้าง */
    staff_phone?: string;
    /** "ติดตามครั้งที่" ใหม่รายสาย (21 ต.ค. 2569 · `followEditDayNo.ts`) — ไม่ส่ง = คงเดิม */
    plan_day_nos?: Array<{ id: string; no: number }>;
  },
): Promise<{ updated: number; lumos: { pushed: boolean; reason: string | null } }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(anchorId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'update_set', ...body }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { updated: number; lumos: { pushed: boolean; reason: string | null } };
}

/**
 * ผลของการ **ส่งแผนใหม่ให้ Lumos หลังแก้** (13 ก.ย. 2569)
 *
 * 🔴 ของเดิมแก้แค่คิวฝั่งเรา ⇒ Lumos ยังโทรตามเวลา/บทเดิม · วัดกับงานวันที่ 14 ก.ย.
 * เจอ 3 ใน 10 คนเพี้ยนเพราะเหตุนี้ · `pushed = false` **ต้องขึ้นบนจอ ห้ามเงียบ**
 */
export type FollowLumosResync = {
  rounds: number;
  cancelled: boolean;
  pushed: boolean;
  reason?: string;
};

/**
 * แก้ไขรายการติดตาม (096 · เจ้าของสั่ง 17 ส.ค. 2569: *"เพิ่มให้แก้ไขได้"*)
 *
 * ⚠️ `action: 'update'` คือตัวแยกจาก PATCH เดิมที่แปลว่า "ปิดงาน" — ห้ามตัดออก
 * คืน `queue_refreshed` = จำนวนสายในคิวที่แก้บทพูดตามได้ทัน · **0 = Lumos ดึงไปแล้ว
 * สายที่ออกไปใช้ข้อมูลเดิม** ต้องบอกคนใช้ ไม่ใช่เงียบ
 */
export async function updateFollowEntry(
  id: string,
  input: EditFollowEntry,
): Promise<
  FollowEntry & { queue_refreshed?: number; lumos_resync?: FollowLumosResync; phone_applied?: number; lumos_other_failed?: number }
> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ ...input, action: 'update' }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry & {
    queue_refreshed?: number;
    lumos_resync?: FollowLumosResync;
    phone_applied?: number;
    lumos_other_failed?: number;
  };
}

export async function cancelFollowEntry(id: string): Promise<void> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(await readError(r));
}

/** ยกเลิกทั้งวัน / เลิกตามคนนี้ (7 ต.ค. 2569) — เฉพาะสายที่ยังไม่มีผล · `lumos_failed` > 0 = ต้องบอกจอ */
export type FollowCancelScope = 'day' | 'person';
export async function cancelFollowScope(id: string, scope: FollowCancelScope): Promise<{ cancelled: number; lumos_failed: number }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}&scope=${scope}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { cancelled: number; lumos_failed: number };
}

/**
 * **ลบทิ้งจริง** (admin เท่านั้น — server เป็นด่านตัดสิน)
 *
 * เจ้าของสั่ง 3 ก.ย. 2569 ให้มีทางลบข้อมูลช่วงทดลองออกให้หมดจด
 * ⚠️ คนละเรื่องกับ `cancelFollowEntry` — ยกเลิกยังเห็นบนจอ (เป็นประวัติ)
 * แต่ลบทิ้งคือหายจริง กู้ไม่ได้ · ลบแถวคิว Lumos ของรายการนั้นให้ด้วย
 */
export async function purgeFollowEntry(id: string): Promise<{ queueRowsDeleted: number }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}&purge=1`, {
    method: 'DELETE',
  });
  if (!r.ok) throw new Error(await readError(r));
  const body = (await r.json()) as { queueRowsDeleted?: number };
  return { queueRowsDeleted: body.queueRowsDeleted ?? 0 };
}

/**
 * ปิดงานติดตาม (095 · เจ้าของสั่ง 17 ส.ค. 2569 ข้อ 7 ของงานคัดสรร)
 * `outcome_note` บังคับเฉพาะ 'other' — server เป็นด่านตัดสินอีกชั้น
 */
/**
 * ปิดงาน 1 สาย — server หยุดสายที่เหลือให้ด้วย (5 ต.ค. 2569): `day` = เฉพาะวันนั้น (ค่าเริ่ม ทุกผล) ·
 * `set` = ทุกวันของชุด (รับเฉพาะผล "ยกเลิก") · `stopped_rounds` = ยกเลิกไปกี่สาย · `stopped_error` = หยุดไม่สำเร็จ
 */
export type FollowStopScope = 'day' | 'set';
export async function completeFollowEntry(
  id: string,
  outcome: FollowOutcome,
  note?: string,
  stopScope: FollowStopScope = 'day',
): Promise<FollowEntry & { stopped_rounds?: number; stopped_error?: boolean }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ outcome_code: outcome, outcome_note: note?.trim() || undefined, stop_scope: stopScope }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry & { stopped_rounds?: number; stopped_error?: boolean };
}

export const FOLLOW_STATUS_LABEL: Record<FollowCallStatus, string> = {
  pending: 'รอ AI โทร',
  delivered: 'AI รับไปโทรแล้ว',
  completed: 'โทรสำเร็จ',
  failed: 'โทรไม่สำเร็จ',
  cancelled: 'ยกเลิกแล้ว',
};

/**
 * สีสถานะการโทร — ผูกกับ token กลาง (mockup rev.3 ข้อ 08 "ภาษาเดียวกับ Matching ทั้งระบบ")
 * เดิมเป็นชุดสี /15 ของตัวเอง ไม่มีคู่ dark เลย
 *
 * ความหมายตรงกับ TONE: รอ = เทา · AI รับไปโทร = น้ำเงิน (กำลังดำเนินการ) ·
 * สำเร็จ = เขียว · ไม่สำเร็จ = แดง · ยกเลิก = เทา
 */
export const FOLLOW_STATUS_TONE: Record<FollowCallStatus, ToneKey> = {
  pending: 'neutral',
  delivered: 'primary',
  completed: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

/** ชิปสถานะพร้อมใช้ — ชี้ไปที่ class กลางเดียวกับหน้าอื่น */
export const FOLLOW_STATUS_CLASS: Record<FollowCallStatus, string> = {
  pending: TONE.neutral.chip,
  delivered: TONE.primary.chip,
  completed: TONE.success.chip,
  failed: TONE.danger.chip,
  cancelled: TONE.neutral.chip,
};

/** แถบสีซ้ายของการ์ด (mockup rev.3 ข้อ 08) — โทนเดียวกับชิป */
export const FOLLOW_STATUS_BAR: Record<FollowCallStatus, string> = {
  pending: TONE.neutral.dot,
  delivered: TONE.primary.dot,
  completed: TONE.success.dot,
  failed: TONE.danger.dot,
  cancelled: TONE.neutral.dot,
};

/**
 * **ย้อนสถานะปิดงาน** (feedback 2 ก.ย. 2569) — ล้างผลปิดงานให้กลับมาแก้ต่อได้
 * ⚠️ ไม่แตะคิวโทร · รายการที่ยกเลิกไปแล้วย้อนทางนี้ไม่ได้
 */
/**
 * ย้อนยกเลิก (16 ต.ค. 2569) — คืนทุกสายที่ยกเลิกในการกดครั้งเดียวกัน + ส่งแผนให้ Lumos ใหม่
 * 409 = เพิ่งยกเลิก (ต้องรอ 2 นาที กติกา Lumos) · `restore_error` = ส่ง Lumos ไม่ครบ ต้องบอกจอ
 */
/** ส่งแผนของวันนั้นให้ AI — เฉพาะวันที่ยังไม่เคยไปถึง Lumos (`lumos_unsent`) · ไม่ยกเลิกแผนวันอื่น (26 ต.ค. 2569) */
export async function pushFollowDay(id: string): Promise<{ rounds: number; pushed: boolean; reason: string | null }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'push_day' }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { rounds: number; pushed: boolean; reason: string | null };
}

export async function uncancelFollowEntry(id: string): Promise<{ restored: number; resent: number; restore_error: string | null }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'uncancel' }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { restored: number; resent: number; restore_error: string | null };
}

/** ย้อนสถานะ = คืนสายที่การปิดครั้งนั้นหยุดไว้ด้วย (7 ต.ค. 2569) — `restore_error` = คืนไม่ครบ ต้องบอกจอ */
export async function reopenFollowEntry(id: string): Promise<FollowEntry & { restored_rounds?: number; restore_error?: string | null }> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'reopen' }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry & { restored_rounds?: number; restore_error?: string | null };
}

/**
 * **ลงผลโทรของรอบคนโทร** (130 · เจ้าของเคาะ 30 ก.ย. 2569) — ลงซ้ำ = แก้ผลเดิม
 * ⚠️ เฉพาะรอบที่ตั้งเป็นคนโทร (server ปฏิเสธรอบของ AI) · ไม่แตะคิวโทร ไม่แตะการปิดงาน
 */
export async function recordFollowStaffCall(id: string, outcome: FollowStaffCallOutcome, note?: string): Promise<FollowEntry> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'staff_call', outcome, note: note?.trim() || undefined }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry;
}

/** ล้างผลโทรของคนโทร — กดผิดแล้วย้อนได้ */
export async function clearFollowStaffCall(id: string): Promise<FollowEntry> {
  const r = await apiFetch(`/api/follow?id=${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ action: 'staff_call_clear' }),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as FollowEntry;
}

/** ชื่อคนบนจอ — ชื่อที่โชว์ก่อน · ไม่มีก็ใช้ค่าที่เก็บถ้าไม่ใช่อีเมล (ระบบ/ชื่อจริงเก่า) · อีเมลอย่างเดียว = null (ห้ามโชว์อีเมล) */
export function followPersonName(display: string | null | undefined, raw: string | null | undefined): string | null {
  const d = (display ?? '').trim();
  if (d) return d;
  const r = (raw ?? '').trim();
  return r && !r.includes('@') ? r : null;
}

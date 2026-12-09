/**
 * นโยบาย "ได้ผลโทรแล้วทำอะไรต่อ" — pure ทั้งไฟล์ ไม่แตะ DB/เวลาจริง
 * ใช้ร่วมกันทั้งฝั่ง API และหน้าเว็บ (แพตเทิร์นเดียวกับ candidatePriority.ts)
 *
 * ที่มา: Lumos ส่งผลกลับมาครบทุกแบบอยู่แล้ว แต่ระบบเอามาแค่โชว์ ไม่มีใครทำอะไรต่อ
 * ไฟล์นี้คือ "สมอง" ที่ตัดสินว่าโทรซ้ำ · นัดใหม่ · ส่งให้คนตาม · หรือจบ
 *
 * เจ้าของกำหนด (6 ส.ค. 2569): โทรซ้ำสูงสุด 3 ครั้ง เว้น 24 ชม. · ขอเลื่อนใช้เวลาที่เขาบอก
 * ไม่บอกใช้ +4 ชม. · ห้ามโทร 19:00–08:00 (เดิม 20:00 · เจ้าของ 9 ธ.ค. 2569) · "ไม่หางานแล้ว" พักเบอร์ 30 วัน
 */

/** ผลโทรที่รับได้ — ชุดเดียวกับที่ Lumos ส่งกลับ (ดู api/_handlers/lumos-reminder.ts) */
export const CALL_OUTCOMES = [
  'confirmed',
  'acknowledged',
  'declined',
  'reschedule_requested',
  'wrong_person',
  'no_answer',
  'busy',
  'unresponsive',
  'failed',
  'cancelled',
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export function isCallOutcome(v: unknown): v is CallOutcome {
  return typeof v === 'string' && (CALL_OUTCOMES as readonly string[]).includes(v);
}

export type CallFollowupPolicy = {
  /** โทรได้สูงสุดกี่ครั้งต่อคนต่อใบขอ (รวมครั้งแรก) */
  maxAttempts: number;
  /** เว้นกี่ชั่วโมงก่อนโทรซ้ำ (กรณีไม่รับสาย) */
  retryGapHours: number;
  /** ขอเลื่อนแต่ไม่บอกเวลา → นัดใหม่อีกกี่ชั่วโมง */
  rescheduleDefaultHours: number;
  /** ช่วงห้ามโทร (ชั่วโมงตามเวลาไทย) — from ถึงเที่ยงคืน และเที่ยงคืนถึง to */
  quietFromHour: number;
  quietToHour: number;
  /** "ไม่หางานแล้ว" พักเบอร์กี่วัน */
  suppressDays: number;
  /**
   * ═══ โทรซ้ำคนไม่รับสายเป็นรอบ (เจ้าของ 27 ต.ค. 2569 แทนรายการเวลาคงที่ของ 26 ต.ค.) ═══
   * > *"กรอกมาตอนไหนก็โทรเลย ถ้าไม่รับก็โทรซ้ำ 3 รอบ ถ้าไม่รับก็บวกไปอีก 2 ชม แล้วโทรใหม่ ไม่รับก็โทรซ้ำ 3 สาย
   * > ถ้าไม่รับอีกก็ไปรอโทรวันถัดไป คนละเวลา"* · Choice: เว้น 10 นาที · เช้าสลับบ่าย · โทรแค่ 08:00–20:00
   * วันละ `roundsPerDay` รอบ · รอบละ `roundCalls` สาย ห่าง `roundGapMinutes` · รอบห่าง `roundsGapHours` ·
   * ครบวัน ⇒ วันถัดไปเริ่ม `dayAfternoon` ถ้าวันนี้เริ่มเช้า (ก่อนเที่ยง) ไม่งั้น `dayMorning` · ทำ `retryDays` วัน
   * `maxAttempts` = roundCalls × roundsPerDay × retryDays (คิดให้ใน normalize — ห้ามตั้งแยก)
   */
  roundCalls: number;
  roundGapMinutes: number;
  roundsPerDay: number;
  roundsGapHours: number;
  retryDays: number;
  /** เวลาเริ่มของวันถัดไป — เช้า/บ่าย สลับกับวันก่อน */
  dayMorning: string;
  dayAfternoon: string;
  /**
   * วันที่โทรซ้ำหลังครบรอบของวัน (เจ้าของ 4 พ.ย. 2569 Choice "ไปเสาร์+อาทิตย์เลย")
   * > *"ไม่งั้น จ-ศ รายชื่อใหม่ๆมันรอยาวเลย … ไม่รับในวันแรกก็ไปรอ เสาร์ อาทิตย์เลย"*
   * `weekend` = วันถัดไปที่เป็นเสาร์/อาทิตย์ · `next` = วันถัดไป (แบบเดิม) · จำนวนวันรวมยังเป็น `retryDays` (ครบ = ส่งให้คนตาม)
   * เช่น 3 วัน: กรอกวันพุธ → พุธ · เสาร์ · อาทิตย์ · กรอกเสาร์ → เสาร์ · อาทิตย์ · เสาร์ถัดไป
   */
  retryDayMode: RetryDayMode;
  /**
   * จับคู่งาน: AI เสนองานคนเดิมได้อีกหลังกี่วัน (เจ้าของ 25 พ.ย. 2569 "ถ้า Ai เสนอไปแล้วภายใน 30 วันส่ง Ai อีกไม่ได้"
   * · "ขอให้ Setting อะไรต่างๆผ่านหน้า ui ได้") — แก้ที่ ตั้งค่า › โทรซ้ำคนไม่รับสาย · ใช้ที่ `phonesBusyForMatchOffer`
   */
  matchOfferCooldownDays: number;
};

export type RetryDayMode = 'weekend' | 'next';
export const RETRY_DAY_MODE_LABEL: Record<RetryDayMode, string> = { weekend: 'เสาร์-อาทิตย์', next: 'วันถัดไป' };

export const DEFAULT_CALL_FOLLOWUP_POLICY: CallFollowupPolicy = {
  maxAttempts: 18,
  retryGapHours: 24,
  rescheduleDefaultHours: 4,
  quietFromHour: 19,
  quietToHour: 8,
  suppressDays: 30,
  roundCalls: 3,
  roundGapMinutes: 10,
  roundsPerDay: 2,
  roundsGapHours: 2,
  retryDays: 3,
  dayMorning: '09:00',
  dayAfternoon: '13:00',
  retryDayMode: 'weekend',
  matchOfferCooldownDays: 30,
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** ขอบของแต่ละช่อง (ตัวกรองเดียวทั้งหน้าตั้งค่า + API) */
export const ROUND_LIMITS = {
  roundCalls: [1, 5],
  roundGapMinutes: [10, 120],
  roundsPerDay: [1, 3],
  roundsGapHours: [1, 6],
  retryDays: [1, 5],
} as const;
/** ขอบของ "AI เสนองานคนเดิมได้อีกหลังกี่วัน" (25 พ.ย. 2569) */
export const MATCH_OFFER_COOLDOWN_LIMITS = [1, 180] as const;
/** โทรได้สูงสุดกี่ครั้งต่อคน (รวมครั้งแรก) = เพดานของ สายต่อรอบ × รอบต่อวัน × วัน */
export const MAX_CALL_ATTEMPTS = ROUND_LIMITS.roundCalls[1] * ROUND_LIMITS.roundsPerDay[1] * ROUND_LIMITS.retryDays[1];
/** รวมโทรได้กี่ครั้ง — นิยามเดียวของ maxAttempts */
export function totalCallsOf(p: Pick<CallFollowupPolicy, 'roundCalls' | 'roundsPerDay' | 'retryDays'>): number {
  return p.roundCalls * p.roundsPerDay * p.retryDays;
}
const hhmmOr = (v: unknown, fallback: string): string => (typeof v === 'string' && HHMM.test(v.trim()) ? v.trim() : fallback);

/** กันค่าจาก DB/ผู้ใช้เพี้ยน — เกินขอบเขตที่สมเหตุสมผลใช้ค่าเริ่มต้นของช่องนั้น */
export function normalizeCallFollowupPolicy(raw: unknown): CallFollowupPolicy {
  const out = { ...DEFAULT_CALL_FOLLOWUP_POLICY };
  if (typeof raw !== 'object' || raw === null) return out;
  const src = raw as Record<string, unknown>;
  type NumKey = { [K in keyof CallFollowupPolicy]: CallFollowupPolicy[K] extends number ? K : never }[keyof CallFollowupPolicy];
  const num = (key: NumKey, min: number, max: number) => {
    const v = src[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = Math.max(min, Math.min(max, Math.round(v)));
    }
  };
  num('retryGapHours', 1, 168);
  num('rescheduleDefaultHours', 1, 72);
  num('quietFromHour', 0, 23);
  num('quietToHour', 0, 23);
  num('suppressDays', 1, 365);
  num('matchOfferCooldownDays', MATCH_OFFER_COOLDOWN_LIMITS[0], MATCH_OFFER_COOLDOWN_LIMITS[1]);
  for (const k of Object.keys(ROUND_LIMITS) as Array<keyof typeof ROUND_LIMITS>) num(k, ROUND_LIMITS[k][0], ROUND_LIMITS[k][1]);
  out.dayMorning = hhmmOr(src.dayMorning, out.dayMorning);
  out.dayAfternoon = hhmmOr(src.dayAfternoon, out.dayAfternoon);
  if (src.retryDayMode === 'weekend' || src.retryDayMode === 'next') out.retryDayMode = src.retryDayMode;
  out.maxAttempts = totalCallsOf(out);
  return out;
}

/**
 * ตอบว่า "สนใจ" ใบไหนแล้ว → บังใบอื่นของคนคนนั้นกี่วัน
 *
 * เจ้าของกำหนดกติกาไว้ว่า "รู้แล้วว่าสนใจใบ A → บังใบอื่นจนกว่าใบ A จะจบ"
 * แต่ระบบไม่มีสัญญาณ "ใบ A จบแล้ว" ที่เชื่อถือได้ (การจองอยู่คนละตาราง และ
 * ใบที่เงียบหายไปเฉย ๆ ก็ไม่มีใครมาปิด) — บังแบบไม่มีเพดานจึงแปลว่า
 * **คนที่ตอบว่าสนใจแล้วดีลไม่จบ จะหายออกจากระบบเงียบ ๆ ตลอดไป**
 * ซึ่งแย่กว่าการเสนองานซ้ำ จึงต้องมีเพดานเวลาเสมอ
 *
 * ⚠️ **ตัวเลขนี้เจ้าของยังไม่เคาะ** — 7 วันเป็นค่าที่เสนอไว้ (ยาวพอให้เจ้าหน้าที่
 * ตามดีลจนจบ สั้นพอที่คนจะไม่หายไปทั้งเดือน) แก้ที่นี่ที่เดียว
 */
export const CONFIRMED_FOCUS_DAYS = 7;

export type CallFollowupAction =
  /** นัดโทรซ้ำ — ตั้งคิวกลับเป็น pending พร้อม nextAttemptAt */
  | 'retry'
  /** AI เอาไม่อยู่แล้ว — ตกถัง "ต้องคนตาม" ในหน้า Follow */
  | 'needs_human'
  /** จบเรื่องนี้ (สนใจ / ปฏิเสธงานนี้ / เบอร์ผิด) */
  | 'closed'
  /** จบ + พักเบอร์ ไม่โทรอีกทุกใบขอ */
  | 'suppress';

export type CallFollowupDecision = {
  action: CallFollowupAction;
  /** ISO — มีเมื่อ action = retry */
  nextAttemptAt: string | null;
  /** ISO — มีเมื่อ action = suppress */
  suppressUntil: string | null;
  /** เหตุผลอ่านได้ ใช้โชว์ใน timeline */
  reason: string;
};

/** ชั่วโมงตามเวลาไทยของ Date (ไม่พึ่ง timezone ของเครื่อง) */
function bangkokHour(at: Date): number {
  // +07:00 คงที่ ไทยไม่มี DST
  return (at.getUTCHours() + 7) % 24;
}

/**
 * เลื่อนเวลาออกจากช่วงห้ามโทร — ถ้าตกในช่วงเงียบ ให้ไปเป็นเวลาเปิด (quietToHour) ของรอบถัดไป
 * ป้องกันไม่ให้ AI โทรตอนตี 2 เพราะเลข 24 ชม. ไปตกตรงนั้นพอดี
 */
export function shiftOutOfQuietHours(at: Date, policy: CallFollowupPolicy): Date {
  const { quietFromHour, quietToHour } = policy;
  // ช่วงเงียบว่าง (from == to) = ไม่กันเวลา
  if (quietFromHour === quietToHour) return at;

  const inQuiet = (h: number) =>
    quietFromHour > quietToHour
      ? h >= quietFromHour || h < quietToHour // คร่อมเที่ยงคืน เช่น 20 → 8
      : h >= quietFromHour && h < quietToHour;

  let out = new Date(at.getTime());
  // เลื่อนไปข้างหน้าทีละชั่วโมงจนพ้นช่วงเงียบ (สูงสุด 24 รอบ กันวนไม่จบ)
  for (let i = 0; i < 24 && inQuiet(bangkokHour(out)); i += 1) {
    out = new Date(out.getTime() + 60 * 60 * 1000);
  }
  // ตัดให้ลงตัวที่ต้นชั่วโมง — อ่านง่ายและไม่ได้ต้องการความละเอียดระดับนาที
  out.setUTCMinutes(0, 0, 0);
  return out;
}

/**
 * ช่วงห้ามโทรใช้กับ **สายผู้สมัครเท่านั้น** (เจ้าของ 24 พ.ย. 2569 Choice "เฉพาะสายผู้สมัคร")
 * สายติดตามเริ่มงาน (`follow-` · คิว `follow`) โทรตามเวลานัดเสมอ — ครึ่งหนึ่งนัด 04:00–07:59 / 20:00 ให้ปลุกหรือเตือนก่อนเข้างาน
 * ⇒ ทุกจุดที่อ่านนโยบายเพื่อเลื่อน/รอเวลาของสายหนึ่ง ต้องผ่านตัวนี้ก่อน
 */
export function isFollowQueueRef(ref: string | null | undefined): boolean {
  const r = (ref ?? '').trim();
  return r === 'follow' || r.startsWith('follow-');
}
export function policyForQueueRef(policy: CallFollowupPolicy, ref: string | null | undefined): CallFollowupPolicy {
  return isFollowQueueRef(ref) ? { ...policy, quietFromHour: 0, quietToHour: 0 } : policy;
}

export const RETRY_LEAD_MINUTES = 10;
/** โทรกลับตามเวลาที่ผู้สมัครขอ ได้ถึงกี่ครั้ง (รวมสายแรก) — ค่าเดิมก่อนแยกจากเพดานโทรซ้ำ 18 พ.ย. 2569 */
export const RESCHEDULE_MAX_ATTEMPTS = 18;
const THAI_WEEKDAY = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const MIN = 60_000;
const BKK = 7 * 60 * MIN;
/** เวลา HH:MM (ไทย) ของวันเดียวกับ `at` (ไทย) + `dayOffset` วัน */
function bkkDayAt(at: Date, hhmm: string, dayOffset = 0): Date {
  const b = new Date(at.getTime() + BKK);
  const m = minutesOf(hhmm);
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate() + dayOffset, Math.floor(m / 60), m % 60) - BKK);
}
/** วันในสัปดาห์ตามเวลาไทย (0 = อาทิตย์ … 6 = เสาร์) */
const bkkWeekday = (at: Date) => new Date(at.getTime() + BKK).getUTCDay();
/** อีกกี่วันถึงวันโทรซ้ำถัดไป — วันถัดไป หรือ เสาร์/อาทิตย์ถัดไป (ไม่นับวันนี้) */
function daysToNextRetryDay(now: Date, mode: RetryDayMode): number {
  if (mode === 'next') return 1;
  const d = bkkWeekday(now);
  // เสาร์ → อาทิตย์ · อาทิตย์ → เสาร์หน้า · จันทร์–ศุกร์ → เสาร์นี้
  return d === 6 ? 1 : 6 - d;
}
const bkkMinuteOfDay = (at: Date) => {
  const b = new Date(at.getTime() + BKK);
  return b.getUTCHours() * 60 + b.getUTCMinutes();
};

/**
 * เวลาโทรซ้ำหลังสายที่ `attemptCount` ไม่ติด (นับรวมสายนี้) — ดูหัวข้อใน `CallFollowupPolicy`
 * เช่น 3 สาย/รอบ เว้น 10 นาที · 2 รอบห่าง 2 ชม.: กรอก 09:00 → 09:00 · 09:10 · 09:20 → 11:20 · 11:30 · 11:40 → พรุ่งนี้ 13:00 …
 * ห่างจากตอนนี้อย่างน้อย `RETRY_LEAD_MINUTES` · ไม่มีช่วงห้ามโทร (9 พ.ย. 2569)
 */
export function nextRetryAt(now: Date, attemptCount: number, policy: CallFollowupPolicy = DEFAULT_CALL_FOLLOWUP_POLICY): Date {
  const perDay = policy.roundCalls * policy.roundsPerDay;
  const pos = ((Math.max(1, Math.trunc(attemptCount)) - 1) % perDay) + 1;
  let at: Date;
  if (pos % policy.roundCalls !== 0) {
    at = new Date(now.getTime() + policy.roundGapMinutes * MIN);
  } else if (pos < perDay) {
    at = new Date(now.getTime() + policy.roundsGapHours * 60 * MIN);
  } else {
    // ครบวัน — สายแรกของวันนี้ ≈ ตอนนี้ − (ช่วงห่างรอบ + ช่วงห่างในรอบทั้งหมด) · เริ่มเช้า ⇒ พรุ่งนี้บ่าย · ไม่งั้นพรุ่งนี้เช้า
    const spanMin = (policy.roundsPerDay - 1) * policy.roundsGapHours * 60 + policy.roundsPerDay * (policy.roundCalls - 1) * policy.roundGapMinutes;
    const dayStart = new Date(now.getTime() - spanMin * MIN);
    const startedMorning = bkkMinuteOfDay(dayStart) < 12 * 60;
    at = bkkDayAt(now, startedMorning ? policy.dayAfternoon : policy.dayMorning, daysToNextRetryDay(now, policy.retryDayMode));
  }
  // 🔴 ไม่มีช่วงเวลาห้ามโทร (เจ้าของ 9 พ.ย. 2569 "ไม่ต้องมี limit ว่าโทรถึงแค่ 2 ทุ่ม … เขากรอกมาตอนนั้นแปลว่าสะดวกคุยเวลานั้น" · Choice "ไม่จำกัดเลย")
  //    กรอก 19:00 → รอบสอง 21:20 · กรอก 23:00 → รอบสอง 01:20 · ถอดช่อง "เริ่มโทรได้ / โทรได้ถึง" ออกทั้งระบบ
  const floor = new Date(now.getTime() + RETRY_LEAD_MINUTES * MIN);
  return at.getTime() < floor.getTime() ? floor : at;
}

/**
 * ได้ผลโทรมาแล้วทำอะไรต่อ
 *
 * `attemptCount` = โทรไปแล้วกี่ครั้งรวมครั้งนี้
 * `requestedCallbackAt` = เวลาที่ผู้สมัครบอกว่าให้โทรกลับ (ถ้ามี)
 * ไม่รับสาย/ไม่ติด ⇒ โทรซ้ำเป็นรอบตามนโยบาย (`nextRetryAt`)
 */
export function resolveCallFollowup(input: {
  outcome: CallOutcome;
  attemptCount: number;
  now: Date;
  requestedCallbackAt?: string | null;
  /** ไม่สนใจงานนี้ (job) หรือไม่หางานแล้ว (all) — ใช้เฉพาะ outcome = declined */
  declinedScope?: 'job' | 'all' | null;
  policy?: CallFollowupPolicy;
}): CallFollowupDecision {
  const policy = input.policy ?? DEFAULT_CALL_FOLLOWUP_POLICY;
  const { outcome, attemptCount, now } = input;

  const iso = (d: Date) => d.toISOString();
  const plusHours = (h: number) => new Date(now.getTime() + h * 60 * 60 * 1000);

  switch (outcome) {
    // ── คุยติดและได้คำตอบ → จบเรื่องนี้ ────────────────────────────────────
    case 'confirmed':
    case 'acknowledged':
      return {
        action: 'closed',
        nextAttemptAt: null,
        suppressUntil: null,
        reason: 'ผู้สมัครรับทราบ/สนใจ — ส่งต่อให้เจ้าหน้าที่ดำเนินการ',
      };

    case 'declined':
      // ไม่หางานแล้ว = พักเบอร์ ไม่โทรอีกทุกใบขอ · ไม่เอางานนี้ = จบแค่ใบนี้
      if (input.declinedScope === 'all') {
        return {
          action: 'suppress',
          nextAttemptAt: null,
          suppressUntil: iso(new Date(now.getTime() + policy.suppressDays * 24 * 60 * 60 * 1000)),
          reason: `ไม่หางานแล้ว — พักเบอร์ ${policy.suppressDays} วัน ไม่โทรอีกทุกใบขอ`,
        };
      }
      return {
        action: 'closed',
        nextAttemptAt: null,
        suppressUntil: null,
        reason: 'ไม่สนใจงานนี้ — ใบขออื่นยังเสนอได้',
      };

    // เบอร์ผิด/คนผิด: โทรซ้ำไปก็เจอคนเดิม ต้องคนไปหาเบอร์ใหม่
    case 'wrong_person':
      return {
        action: 'needs_human',
        nextAttemptAt: null,
        suppressUntil: null,
        reason: 'เบอร์ผิด/ไม่ใช่เจ้าตัว — ต้องให้คนหาเบอร์ใหม่',
      };

    // ── ขอเลื่อน → นัดใหม่ตามเวลาที่เขาบอก ────────────────────────────────
    // เพดานโทรกลับแยกจากเพดานโทรซ้ำ (เจ้าของ 18 พ.ย. 2569: ไม่รับสาย "สายเดียวจบ" แต่ขอให้โทรกลับ = "โทรกลับตามเวลาที่เขาขอ")
    case 'reschedule_requested': {
      if (attemptCount >= RESCHEDULE_MAX_ATTEMPTS) {
        return {
          action: 'needs_human',
          nextAttemptAt: null,
          suppressUntil: null,
          reason: `ขอเลื่อนครบ ${RESCHEDULE_MAX_ATTEMPTS} ครั้งแล้ว — ให้คนโทรปิดเอง`,
        };
      }
      const asked = input.requestedCallbackAt ? new Date(input.requestedCallbackAt) : null;
      const valid = asked && !Number.isNaN(asked.getTime()) && asked.getTime() > now.getTime();
      const base = valid ? (asked as Date) : plusHours(policy.rescheduleDefaultHours);
      return {
        action: 'retry',
        nextAttemptAt: iso(shiftOutOfQuietHours(base, policy)),
        suppressUntil: null,
        reason: valid
          ? 'ผู้สมัครขอให้โทรกลับตามเวลาที่นัด'
          : `ขอเลื่อนแต่ไม่ระบุเวลา — นัดใหม่อีก ${policy.rescheduleDefaultHours} ชม.`,
      };
    }

    // ── รับสายแล้วเงียบ/วาง = รับแล้วแต่สรุปไม่ได้ → หยุดโทร ──────────────
    // เจ้าของ 18 พ.ย. 2569 "ฉันให้โทรซ้ำเฉพาะไม่รับสายแค่นั้น" · "ถือว่ารับแต่สรุปไม่ได้"
    // (เคสจริง: รับสาย 1 นาทีแล้วเงียบ 3 สายติด ยังโดนโทรสายที่ 4 · รับตอน 03:40 ยังโดนโทรอีก 08:24)
    // เสียงฝากข้อความ = ไม่มีคนรับ ⇒ ตัวเรียกส่งมาเป็น no_answer แทน (`applyCallFollowupToQueueRow`)
    case 'unresponsive':
      return {
        action: 'closed',
        nextAttemptAt: null,
        suppressUntil: null,
        reason: 'รับสายแล้ว สรุปไม่ได้ — หยุดโทร',
      };

    // ── ไม่รับสาย/สายไม่ว่าง/โทรไม่ติด → โทรซ้ำจนครบเพดาน ──────────────
    case 'no_answer':
    case 'busy':
    case 'failed': {
      if (attemptCount >= policy.maxAttempts) {
        return {
          action: 'needs_human',
          nextAttemptAt: null,
          suppressUntil: null,
          reason: `โทรครบ ${policy.maxAttempts} ครั้งแล้วยังไม่ติด — ต้องให้คนตาม`,
        };
      }
      const at = nextRetryAt(now, attemptCount, policy);
      const atBkk = new Date(at.getTime() + 7 * 3_600_000);
      const dayDiff = Math.round((Date.UTC(atBkk.getUTCFullYear(), atBkk.getUTCMonth(), atBkk.getUTCDate()) - bkkDayAt(now, '00:00').getTime() - BKK) / 86_400_000);
      const hhmm = `${String(atBkk.getUTCHours()).padStart(2, '0')}:${String(atBkk.getUTCMinutes()).padStart(2, '0')}`;
      const dayText = dayDiff <= 0 ? 'วันนี้' : dayDiff === 1 ? 'พรุ่งนี้' : `วัน${THAI_WEEKDAY[atBkk.getUTCDay()]}`;
      return {
        action: 'retry',
        nextAttemptAt: iso(at),
        suppressUntil: null,
        reason: `ยังไม่ติด — โทรซ้ำครั้งที่ ${attemptCount + 1}/${policy.maxAttempts} ${dayText} ${hhmm}`,
      };
    }

    // ยกเลิกโดยคน → ไม่ต้องตามต่อ
    case 'cancelled':
      return {
        action: 'closed',
        nextAttemptAt: null,
        suppressUntil: null,
        reason: 'ถูกยกเลิก',
      };
  }
}

/** ป้ายภาษาไทยของสถานะการตามงาน — ใช้ในหน้า Follow */
export const FOLLOWUP_STATE_LABEL = {
  retry_scheduled: 'นัดโทรซ้ำแล้ว',
  needs_human: 'ต้องคนตาม',
  closed: 'จบแล้ว',
} as const;

export type FollowupState = keyof typeof FOLLOWUP_STATE_LABEL;

const SUPPRESS_DAY_FMT = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
/**
 * เหตุที่ AI ไม่โทรเบอร์ที่ถูกพัก — คำที่ขึ้นบนจอเมื่อกดส่ง AI แล้วไม่เข้าคิว (เจ้าของ 26 พ.ย. 2569 Choice "บอกเหตุจริง + พักถึงวันไหน")
 * `until` = เวลาที่พักถึง (ISO/timestamp) · อ่านไม่ได้ = ไม่บอกวัน
 */
const SUPPRESS_TEXT = {
  declined: 'เคยบอก AI ว่าไม่สนใจ',
  not_looking: 'แจ้งว่าไม่หางานแล้ว',
  wrong_number: 'เบอร์ผิด / ไม่ใช่เจ้าตัว',
  pdpa: 'ขอให้หยุดติดต่อ',
  manual: 'เจ้าหน้าที่สั่งพักเบอร์',
  other: 'เบอร์นี้ถูกพักอยู่',
} as const;
/** ต้นข้อความของเบอร์ที่ถูกพัก (ยกเว้นเบอร์ผิด) — ตัวแยกกล่อง "เบอร์ถูกพัก" ในแท็บผู้สมัครใช้ (`aiBlockReasons.ts`) */
export const SUPPRESSION_LEAD: readonly string[] = [
  SUPPRESS_TEXT.declined,
  SUPPRESS_TEXT.not_looking,
  SUPPRESS_TEXT.pdpa,
  SUPPRESS_TEXT.manual,
  SUPPRESS_TEXT.other,
];
/** พักเพราะคนรับไม่ใช่เจ้าของเบอร์ — ไปกล่อง "เบอร์โทรผิด" */
export const SUPPRESSION_WRONG_NUMBER_LEAD = SUPPRESS_TEXT.wrong_number;

export function suppressionReasonText(reason: string | null | undefined, until: string | null | undefined): string {
  const d = until ? new Date(until) : null;
  const when = d && !Number.isNaN(d.getTime()) ? ` · AI โทรได้อีก ${SUPPRESS_DAY_FMT.format(d)}` : '';
  switch (reason) {
    case 'declined':
    case 'not_looking':
    case 'wrong_number':
    case 'manual':
      return `${SUPPRESS_TEXT[reason]}${when}`;
    case 'pdpa':
      return `${SUPPRESS_TEXT.pdpa} — AI ไม่โทร`;
    default:
      return `${SUPPRESS_TEXT.other}${when}`;
  }
}

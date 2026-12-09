/**
 * ═══ กดส่ง AI เป็นก้อน → คิดเวลาโทรเสร็จ ส่วนที่เลยเวลาเลื่อนไปโทรวันรุ่งขึ้น (เจ้าของ 9 ธ.ค. 2569) ═══
 *
 * ที่มา: 8 ธ.ค. 2569 กดส่ง AI 519 ใบช่วง 15:48–16:08 · Lumos โทรได้ราว 200 สาย/ชม.
 * ⇒ 1 ทุ่ม 10 นาทียังค้าง 244 สาย โทรต่อถึง 20:08 (42 สายเลยช่วงห้ามโทร · คุยได้จริง 9 จาก 267)
 * Choice ที่เจ้าของเลือก: *"ก. ตอนกดส่ง ให้ระบบคิดเวลาโทรเสร็จ"* —
 * คิดจาก 200 สาย/ชม. · ส่วนที่เลย 19:00 เลื่อนไปโทรวันรุ่งขึ้น 09:00 ตามลำดับที่กด · บนจอบอกเวลาโทรเสร็จ + กี่คนเลื่อนไปพรุ่งนี้
 *
 * ไฟล์เปล่า (ไม่แตะฐาน) — ตัวเข้าคิว (`insertQueueItems` · api/_lib/lumosDispatch.ts) ถามช่องเวลาทีละสายจากที่นี่
 * เวลาไทยคงที่ +07:00 (ไม่มี DST) ไม่พึ่ง timezone ของเครื่อง
 */

/** Lumos โทรได้กี่สายต่อชั่วโมง — วัดจากผลจริง 8 ธ.ค. 2569 (ช่วงพีค 220–230) ปัดลงให้มีที่ว่าง */
export const AI_CALLS_PER_HOUR = 200;
/** สายสุดท้ายของวันต้องโทรเสร็จก่อนกี่โมง (ตรงกับต้นช่วงห้ามโทร 19:00 · migration 210) */
export const AI_CALL_DAY_END_HOUR = 19;
/** ส่วนที่เลื่อนไปวันรุ่งขึ้น เริ่มโทรกี่โมง */
export const AI_CALL_NEXT_DAY_HOUR = 9;

const HOUR_MS = 3_600_000;
const BKK_MS = 7 * HOUR_MS;

/** เวลา `hour`:00 (ไทย) ของวันเดียวกับ `at` บวก `dayOffset` วัน */
export function bangkokAt(at: Date, hour: number, dayOffset = 0): Date {
  const local = new Date(at.getTime() + BKK_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, hour) - BKK_MS);
}

export type AiCallPace = {
  /** เวลาที่เริ่มโทรได้ (= ตอนนี้ หรือพ้นช่วงห้ามโทรแล้ว) */
  startAt: Date;
  /** ตอนนี้ (ตัดสินว่า "โทรได้ทันที" ไหม) */
  now: Date;
  /** สายของวัน `startAt` ที่ยังรอโทรอยู่ก่อนก้อนนี้ (ส่งแล้วยังไม่มีผล + รอส่งภายในวันนี้) */
  backlogToday: number;
  /** สายที่เลื่อนไปวันรุ่งขึ้นไว้แล้วก่อนก้อนนี้ — ก้อนนี้ต่อท้าย (ตามลำดับที่กด) */
  backlogNext: number;
};

/** วันนี้ยังรับสายเพิ่มได้อีกกี่สาย (ไม่ติดลบ) */
export function todayCapacity(p: AiCallPace): number {
  const end = bangkokAt(p.startAt, AI_CALL_DAY_END_HOUR);
  const hours = (end.getTime() - p.startAt.getTime()) / HOUR_MS;
  if (hours <= 0) return 0;
  return Math.max(0, Math.floor(hours * AI_CALLS_PER_HOUR) - p.backlogToday);
}

/** วันรุ่งขึ้นโทรได้กี่สาย (09:00–19:00) */
const NEXT_DAY_CAPACITY = (AI_CALL_DAY_END_HOUR - AI_CALL_NEXT_DAY_HOUR) * AI_CALLS_PER_HOUR;

/**
 * สายลำดับที่ `k` (เริ่ม 0) ของก้อนนี้ควรเริ่มโทรเมื่อไร
 * - `null` = โทรได้ทันที (ส่ง Lumos ตอนนี้เลย)
 * - เวลา = เข้าคิวรอ ตัวส่งซ้ำยิงตอนถึงเวลา (`quiet_wait`)
 * ส่วนที่เลื่อนไปวันรุ่งขึ้นแบ่งชั่วโมงละ 200 สาย (09:00 · 10:00 · …) เต็มวันก็ต่อวันถัดไป
 */
export function paceSlot(k: number, p: AiCallPace): Date | null {
  const cap = todayCapacity(p);
  if (k < cap) return p.startAt.getTime() > p.now.getTime() ? p.startAt : null;
  const g = p.backlogNext + (k - cap);
  const day = 1 + Math.floor(g / NEXT_DAY_CAPACITY);
  const hour = AI_CALL_NEXT_DAY_HOUR + Math.floor((g % NEXT_DAY_CAPACITY) / AI_CALLS_PER_HOUR);
  return bangkokAt(p.startAt, hour, day);
}

export type AiCallPaceSummary = {
  /** สายที่โทรวันนี้ */
  today: number;
  /** เวลาที่คาดว่าก้อนนี้โทรเสร็จ (เฉพาะส่วนของวันนี้) · ไม่มีส่วนของวันนี้ = null */
  finishAt: string | null;
  /** สายที่เลื่อนไปวันรุ่งขึ้น */
  deferred: number;
  /** เริ่มโทรส่วนที่เลื่อนเมื่อไร (สายแรก) */
  deferredAt: string | null;
};

/** สรุปก้อนที่เข้าคิวจริง `added` สาย */
export function paceSummary(added: number, p: AiCallPace): AiCallPaceSummary {
  const cap = todayCapacity(p);
  const today = Math.min(added, cap);
  const deferred = added - today;
  const finishAt =
    today > 0 ? new Date(p.startAt.getTime() + ((p.backlogToday + today) / AI_CALLS_PER_HOUR) * HOUR_MS).toISOString() : null;
  const first = deferred > 0 ? paceSlot(today, p) : null;
  return { today, finishAt, deferred, deferredAt: first ? first.toISOString() : null };
}

/** รวมหลายก้อน (กดครั้งเดียวมีหลายใบขอ) — เสร็จช้าสุด · เลื่อนรวม · เริ่มเลื่อนเร็วสุด */
export function mergePaceSummaries(list: ReadonlyArray<AiCallPaceSummary | null | undefined>): AiCallPaceSummary | null {
  const xs = list.filter((x): x is AiCallPaceSummary => Boolean(x));
  if (xs.length === 0) return null;
  const maxIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  const minIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
  return xs.reduce((acc, x) => ({
    today: acc.today + x.today,
    finishAt: maxIso(acc.finishAt, x.finishAt),
    deferred: acc.deferred + x.deferred,
    deferredAt: minIso(acc.deferredAt, x.deferredAt),
  }));
}

const hhmm = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + BKK_MS);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

/** วันของ `iso` เทียบกับ `now` เป็นคำพูด: วันนี้ · พรุ่งนี้ · วันที่ 12 */
function dayWord(iso: string, now: Date): string {
  const dayNo = (d: Date) => Math.floor((d.getTime() + BKK_MS) / (24 * HOUR_MS));
  const diff = dayNo(new Date(iso)) - dayNo(now);
  if (diff <= 0) return '';
  if (diff === 1) return 'พรุ่งนี้ ';
  return `วันที่ ${new Date(new Date(iso).getTime() + BKK_MS).getUTCDate()} `;
}

/**
 * บรรทัดบนจอหลังกดส่ง — "AI โทรเสร็จราว 17:40 · อีก 120 คนเลื่อนไปโทรพรุ่งนี้ 09:00"
 * ไม่มีอะไรให้บอก = ''
 */
export function paceLine(s: AiCallPaceSummary | null | undefined, now: Date = new Date()): string {
  if (!s) return '';
  const parts: string[] = [];
  if (s.finishAt) parts.push(`AI โทรเสร็จราว ${dayWord(s.finishAt, now)}${hhmm(s.finishAt)}`);
  if (s.deferred > 0 && s.deferredAt) {
    const when = `${dayWord(s.deferredAt, now)}${hhmm(s.deferredAt)}`;
    parts.push(s.today > 0 ? `อีก ${s.deferred} คนเลื่อนไปโทร${when}` : `ทั้ง ${s.deferred} คนเลื่อนไปโทร${when}`);
  }
  return parts.join(' · ');
}

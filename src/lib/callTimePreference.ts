/**
 * ═══ ช่วงเวลาที่ผู้สมัครสะดวกให้โทร (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "เวลาที่สะดวกให้ติดต่อกลับก็ให้เขาเลือกมาเลยสิ่ จะไปพิมพ์ในหมายเหตุทำไม แล้วเราก็ตั้งเวลาไว้แล้วค่อยส่งให้ Lumos โทร"
 * ผู้สมัครเลือกในฟอร์ม (ไม่บังคับ) → เก็บกับใบ (`extra_answers.callTime`) → AI โทรในช่วงนั้น
 * - อยู่ในช่วงที่เลือกตอนกรอก = โทรตามปกติ (ทันที)
 * - ยังไม่ถึงช่วง = นัดโทรต้นช่วงของวันนี้ · เลยช่วงแล้ว = ต้นช่วงของวันพรุ่งนี้
 * - ได้ทุกช่วง / ไม่เลือก = โทรตามปกติ
 * ทุกช่วงอยู่ใน 08:00–20:00 (เจ้าของ 4 ธ.ค. 2569 "เวลาคือ 08.00-20.00น." · ตรงกับช่วงห้ามโทรผู้สมัคร 20–08) เวลากรุงเทพ
 */
export const CALL_TIME_OPTIONS = [
  { id: 'morning', label: 'เช้า', hint: '08:00–12:00', start: 8, end: 12 },
  { id: 'afternoon', label: 'บ่าย', hint: '12:00–16:00', start: 12, end: 16 },
  { id: 'evening', label: 'เย็น', hint: '16:00–20:00', start: 16, end: 20 },
  { id: 'any', label: 'ได้ทุกช่วง', hint: '08:00–20:00', start: null, end: null },
] as const;

export type CallTimePreference = (typeof CALL_TIME_OPTIONS)[number]['id'];

export function isCallTimePreference(v: unknown): v is CallTimePreference {
  return typeof v === 'string' && CALL_TIME_OPTIONS.some((o) => o.id === v);
}

/** คำบนจอ เช่น "เช้า (08:00–12:00)" */
export function callTimeLabel(v: unknown): string | null {
  const o = CALL_TIME_OPTIONS.find((x) => x.id === v);
  if (!o) return null;
  // ทุกตัวเลือกมีช่วงเวลาแล้ว (ได้ทุกช่วง = 08:00–20:00 · 4 ธ.ค. 2569)
  return `${o.label} (${o.hint})`;
}

const BKK_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * เวลาที่ควรเริ่มโทร — `null` = โทรตามปกติ (ไม่ได้เลือก · ได้ทุกช่วง · ตอนนี้อยู่ในช่วงที่เลือกแล้ว)
 */
export function callAtForPreference(pref: unknown, now: Date = new Date()): Date | null {
  const o = CALL_TIME_OPTIONS.find((x) => x.id === pref);
  if (!o || o.start === null || o.end === null) return null;
  const bkk = now.getTime() + BKK_OFFSET_MS;
  const dayStart = Math.floor(bkk / DAY_MS) * DAY_MS; // เที่ยงคืนเวลาไทย (หน่วยเวลาไทย)
  const hour = (bkk - dayStart) / 3_600_000;
  if (hour >= o.start && hour < o.end) return null;
  const startToday = dayStart + o.start * 3_600_000;
  const at = hour < o.start ? startToday : startToday + DAY_MS;
  return new Date(at - BKK_OFFSET_MS);
}

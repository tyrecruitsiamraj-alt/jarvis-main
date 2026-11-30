import { toYmdBangkok } from '@/lib/dateTh';

/**
 * ═══ ป้าย new (เจ้าของ 29–30 พ.ย. 2569 Choice "เข้ามาใน 24 ชม." · "ใส่ระบบจริงเลย") ═══
 * ที่ที่ขึ้น: กล่องงาน (การ์ดใบขอ) · รายชื่อผู้สมัคร · หน้าจับคู่งาน
 * ผู้สมัคร = เวลากรอก (created_at) ไม่เกิน 24 ชม. · ใบขอ = วันที่กรอกใบ (ERP มีแต่วันที่ ไม่มีเวลา) วันนี้หรือเมื่อวาน (เวลาไทย)
 */
export const NEW_WINDOW_HOURS = 24;

/** เวลานี้อยู่ใน 24 ชม. ล่าสุดไหม · อ่านไม่ออก/อนาคตไกล = ไม่ใช่ */
export function isNewSince(at: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!at) return false;
  const t = at instanceof Date ? at.getTime() : Date.parse(at);
  if (!Number.isFinite(t)) return false;
  const diff = now.getTime() - t;
  return diff >= -5 * 60_000 && diff <= NEW_WINDOW_HOURS * 3_600_000;
}

/** ใบขอที่กรอกวันนี้หรือเมื่อวาน (วันที่กรอกใบใน ERP เป็นวันที่ล้วน) */
export function isNewRequestDate(requestDate: string | null | undefined, now: Date = new Date()): boolean {
  const ymd = (requestDate ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const today = toYmdBangkok(now);
  const yesterday = toYmdBangkok(new Date(now.getTime() - 86_400_000));
  return ymd === today || ymd === yesterday;
}

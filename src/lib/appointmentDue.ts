/**
 * นัดเลยวันแล้ว = วันนัดอยู่ก่อนวันนี้ (เวลาไทย) — นิยามเดียวทั้งระบบ (เจ้าของ 11 ธ.ค. 2569 Choice "นับเฉพาะนัดก่อนวันนี้")
 * นัดวันนี้ยังไม่นับ ให้เวลาทีมลงผลมา/ไม่มาถึงสิ้นวัน · ฝั่ง SQL ใช้ `START_OF_TODAY_BKK_SQL` (api/_lib/applicantOverviewSql.ts)
 */
import { toYmdBangkok } from './dateTh';

export function isAppointmentOverdue(atIso: string | null | undefined, now: Date): boolean {
  const t = atIso ? Date.parse(atIso) : NaN;
  if (!Number.isFinite(t)) return false;
  return toYmdBangkok(new Date(t)) < toYmdBangkok(now);
}

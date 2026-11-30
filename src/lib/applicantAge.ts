/**
 * ═══ อายุเกิน — AI ไม่โทร · ชื่อไปกล่อง "อายุเกิน" (เจ้าของ 5 ต.ค. 2569) ═══
 *
 * Journey งานสรรหา: *"อายุประมาณ 58-60 แล้วกัน Ai ไม่ต้องโทรแต่ย้ายชื่อไปกล่องอายุเกิน"* → Choice "58 ปีขึ้นไป"
 * · กล่องอยู่แท็บผู้สมัคร คู่กับสนใจ/ไม่สนใจ
 *
 * 🔴 30 พ.ย. 2569: อายุตั้งได้แยกตาม BU ที่ ตั้งค่า › อายุที่ AI ไม่โทร (`aiAgePolicy.ts` ตัวตัดสินที่เดียว)
 *    ไฟล์นี้เป็นทางเข้าเดิมของจอ/ตัวส่ง — ใช้ค่าปัจจุบันที่โหลดไว้ (ค่าเริ่ม 58 ทุก BU) · ไม่รู้อายุ = ไม่ถือว่าเกิน
 */
import { currentAiAgePolicy, isOverAgeFor, overAgeReasonFor } from './aiAgePolicy';

/** อายุเกินเกณฑ์ของ BU นี้ไหม (ไม่ส่ง BU = ค่ากลาง) */
export function isOverAge(age: number | string | null | undefined, bu?: string | null): boolean {
  return isOverAgeFor(age, bu ?? null, currentAiAgePolicy());
}

/** เหตุผลบนจอ/ในผลส่ง — เลขตามที่ตั้งจริงของ BU นั้น */
export function overAgeReason(bu?: string | null): string {
  return overAgeReasonFor(bu ?? null, currentAiAgePolicy());
}

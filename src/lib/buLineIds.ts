/**
 * ═══ แอดไลน์ประจำ BU (เจ้าของ 13 พ.ย. 2569 "ในแคปชั่นต้องใส่ id line ด้วย" · Choice "ID LINE กลางของบริษัท แต่แยก Bu") ═══
 * pure ใช้ร่วม server/จอ/เทสต์ — ตั้งที่ ตั้งค่า › แอดไลน์ประจำ BU · บรรทัดในข้อความประกาศ = "แอดไลน์ : xxx" (คำของเจ้าของ)
 * BU ของใบ = `jobBuOf` (ไซต์ก่อน แผนกทีหลัง) · ใบที่ BU ไม่ได้ตั้ง = ไม่มีบรรทัด
 */
import { APP_DEPARTMENT_CODES } from '@/lib/departmentCodes';

export const BU_LINE_ID_MAX = 50;
/** ID LINE ใช้ได้: ตัวอักษร ตัวเลข . _ - และ @ หน้าสุด (บัญชีทางการ) */
const LINE_ID_RE = /^@?[A-Za-z0-9._-]{1,49}$/;

export type BuLineIds = Record<string, string>;

/** ค่าที่พิมพ์มา → ID ที่เก็บ · ว่าง = null (ลบ) · รูปแบบผิด = 'invalid' */
export function normalizeLineId(raw: unknown): string | null | 'invalid' {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return null;
  return v.length <= BU_LINE_ID_MAX && LINE_ID_RE.test(v) ? v : 'invalid';
}

export const isLineBu = (bu: string): boolean => (APP_DEPARTMENT_CODES as readonly string[]).includes(bu);

export const lineIdCaptionLine = (id: string): string => `แอดไลน์ : ${id}`;

/** ข้อความที่พิมพ์รอไว้ในแชต — บอทอ่าน `#รหัส` แล้วส่งรหัสกลับมากับใบสมัคร (สเปกที่ทีมบอทตกลง 4 ธ.ค. 2569) */
export const lineApplyMessage = (code: string): string => `สมัครงาน #${code}`;

/**
 * ลิงก์เปิดแชต LINE OA พร้อมข้อความ "สมัครงาน #รหัส" (เจ้าของ 4 ธ.ค. 2569 "แค่เปลี่ยนจากไปหน้ากรอก เป็นไปหน้า แอดไลน์")
 * `@` เขียนเป็น %40 · ข้อความเข้ารหัสทั้งก้อน
 */
export function lineApplyUrl(lineId: string, code: string): string {
  const id = lineId.trim().startsWith('@') ? lineId.trim() : `@${lineId.trim()}`;
  return `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?${encodeURIComponent(lineApplyMessage(code))}`;
}

/** LIFF ID ที่ LINE ออกให้ เช่น 2013049913-QJlRtz7Z (ตัวเลข - ตัวอักษร) */
const LIFF_ID_RE = /^\d{6,20}-[A-Za-z0-9]{4,20}$/;

/** ค่าที่พิมพ์มา → LIFF ID ที่เก็บ · ว่าง = null (ลบ) · วางลิงก์ liff.line.me มาทั้งก้อนก็ได้ · รูปแบบผิด = 'invalid' */
export function normalizeLiffId(raw: unknown): string | null | 'invalid' {
  let v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return null;
  const m = /liff\.line\.me\/([^/?#\s]+)/i.exec(v);
  if (m) v = m[1];
  return LIFF_ID_RE.test(v) ? v : 'invalid';
}

/**
 * ลิงก์ LIFF ของ OA (เจ้าของ 8 ธ.ค. 2569 "เปลี่ยนลิงก์ในโพสต์งานทุกอันเป็นลิงก์ LIFF ตาม OA ของงานนั้น แทน #code เดิม")
 * {code} = รหัส apply-link เดิม · ใช้ได้ทั้งงานปกติและงานลอย
 */
export const lineLiffUrl = (liffId: string, code: string): string => `https://liff.line.me/${liffId.trim()}?code=${encodeURIComponent(code)}`;

/** BU ที่เปิดสวิตช์: ตั้ง LIFF = ลิงก์ LIFF · ไม่ตั้ง = แชต OA "สมัครงาน #รหัส" แบบเดิม */
export const lineApplyTargetUrl = (lineId: string, liffId: string | null | undefined, code: string): string =>
  liffId ? lineLiffUrl(liffId, code) : lineApplyUrl(lineId, code);

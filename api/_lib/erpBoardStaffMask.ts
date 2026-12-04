/**
 * ═══ รหัสผู้ดูแลบนบอร์ดรายชื่อรอลงงาน ห้ามออกไปหน้าเว็บ (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "ถ้า Console ดูจะเห็นบัตรประชาชนหลุดที่ Api ไหม" → Choice "แก้เลย"
 * `hr_staff.staff_id` ของ ERP คือเลขบัตรประชาชน 13 หลัก ⇒ เดิม /api/matching/board ส่งรหัสนี้ของเจ้าหน้าที่ 16 คนไปเบราว์เซอร์
 * - ทางออก: รหัสแทน `st_<HMAC 16 ตัว>` (คีย์ลับฝั่ง server · ย้อนกลับเป็นเลขบัตรไม่ได้) · ปุ่มมอบหมาย/เอาออกส่งรหัสแทนกลับมา
 *   server แปลงกลับจากรายชื่อผู้ดูแล + ผู้ดูแลของการ์ดนั้น (ไม่รู้จัก = ไม่ทำ)
 * - ชื่อที่ว่างห้ามตกไปใช้รหัส (เดิม `ISNULL(ชื่อ, staff_id)`) ⇒ ใช้ "ไม่ระบุชื่อ"
 * เก็บใน erp_board_events ยังเป็นรหัสจริง (ฝั่ง server · ไม่ออกหน้าเว็บ)
 */
import { createHmac } from 'node:crypto';
import type { ErpBoardCard, ErpBoardCardDetail, ErpBoardMeta } from './erpBoardMerge.js';

export const STAFF_NAME_UNKNOWN = 'ไม่ระบุชื่อ';

function secret(): string {
  const s = (process.env.AUTH_JWT_SECRET || '').trim();
  if (!s) throw new Error('AUTH_JWT_SECRET is not set');
  return s;
}

/** รหัสแทนของผู้ดูแล — คงที่ต่อคน (หน้าเว็บจับคู่การ์ดกับรายชื่อได้) แต่ย้อนกลับไม่ได้ */
export function staffToken(staffId: string, key: string = secret()): string {
  return `st_${createHmac('sha256', key).update(`erp-board-staff|${staffId}`).digest('hex').slice(0, 16)}`;
}

/** ชื่อที่หน้าตาเป็นรหัส (ตัวเลขล้วน) หรือว่าง = "ไม่ระบุชื่อ" */
export function safeStaffName(name: string | null | undefined, staffId?: string | null): string {
  const n = (name ?? '').trim();
  if (!n || (staffId && n === staffId.trim()) || /^\d{6,}$/.test(n)) return STAFF_NAME_UNKNOWN;
  return n;
}

export function maskBoardMeta<T extends Pick<ErpBoardMeta, 'staff'>>(meta: T, key: string = secret()): T {
  return { ...meta, staff: meta.staff.map((s) => ({ id: staffToken(s.id, key), name: safeStaffName(s.name, s.id) })) };
}

export function maskBoardCard(card: ErpBoardCard, key: string = secret()): ErpBoardCard {
  return {
    ...card,
    assignees: card.assignees.map((n, i) => safeStaffName(n, card.assigneeIds[i])),
    assigneeIds: card.assigneeIds.map((id) => staffToken(id, key)),
  };
}

export function maskBoardDetail(d: ErpBoardCardDetail, key: string = secret()): ErpBoardCardDetail {
  return { ...d, card: maskBoardCard(d.card, key) };
}

/** รหัสแทนจากหน้าเว็บ → รหัสจริง (หาในรายชื่อที่ server รู้จักเท่านั้น) · ไม่เจอ = null */
export function resolveStaffToken(token: string, knownIds: readonly string[], key: string = secret()): string | null {
  for (const id of knownIds) if (staffToken(id, key) === token) return id;
  return null;
}

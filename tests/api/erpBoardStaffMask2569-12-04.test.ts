// @vitest-environment node
/**
 * บอร์ดรายชื่อรอลงงาน: รหัสผู้ดูแล ERP (= เลขบัตรประชาชน) ห้ามออกไปหน้าเว็บ (เจ้าของ 4 ธ.ค. 2569 "แก้เลย")
 * วัดบนเว็บจริงก่อนแก้: ?overview=1 ส่งเลขบัตรของเจ้าหน้าที่ 16 คน · รายการการ์ดส่งใน assigneeIds
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { maskBoardCard, maskBoardMeta, resolveStaffToken, safeStaffName, staffToken } from '../../api/_lib/erpBoardStaffMask';
import type { ErpBoardCard } from '../../api/_lib/erpBoardMerge';

const KEY = 'test-key';
// รหัสหน้าตาเหมือนเลขบัตรจริง (ผ่านเลขตรวจ) — ไม่ใช่ของใคร
const ID = '1101700203451';

describe('รหัสแทนผู้ดูแล', () => {
  it('คงที่ต่อคน · ไม่มีเลขบัตรอยู่ในรหัส · คีย์ต่าง = รหัสต่าง', () => {
    const t = staffToken(ID, KEY);
    expect(t).toMatch(/^st_[0-9a-f]{16}$/);
    expect(staffToken(ID, KEY)).toBe(t);
    expect(t).not.toContain(ID);
    expect(staffToken(ID, 'other')).not.toBe(t);
  });
  it('รายชื่อผู้ดูแล + การ์ด ออกหน้าเว็บเป็นรหัสแทน · ชื่อว่าง/ชื่อเป็นรหัส = ไม่ระบุชื่อ', () => {
    const meta = maskBoardMeta({ staff: [{ id: ID, name: ID }, { id: '3100500112233', name: 'กุ้งนาง' }] }, KEY);
    expect(JSON.stringify(meta)).not.toMatch(/\d{13}/);
    expect(meta.staff[0].name).toBe('ไม่ระบุชื่อ');
    expect(meta.staff[1].name).toBe('กุ้งนาง');
    const card = maskBoardCard({ assignees: ['กุ้งนาง'], assigneeIds: [ID] } as unknown as ErpBoardCard, KEY);
    expect(card.assigneeIds).toEqual([staffToken(ID, KEY)]);
    expect(safeStaffName('', ID)).toBe('ไม่ระบุชื่อ');
  });
  it('ปุ่มมอบหมายส่งรหัสแทนกลับ → แปลงจากรายชื่อที่รู้จักเท่านั้น', () => {
    expect(resolveStaffToken(staffToken(ID, KEY), ['999', ID], KEY)).toBe(ID);
    expect(resolveStaffToken('st_0000000000000000', [ID], KEY)).toBeNull();
    expect(resolveStaffToken(ID, [ID], KEY)).toBeNull();
  });
  it('ทุกทางออกของ /api/matching/board ผ่านตัวปิด · ชื่อไม่ตกไปใช้รหัส', () => {
    const h = readFileSync('api/_handlers/matching-board.ts', 'utf8');
    expect(h).toContain('...maskBoardMeta(meta)');
    expect(h).toContain('maskBoardCard(mergeErpBoardCard(c, events, meta))');
    expect(h).toContain('maskBoardDetail(mergeErpBoardDetail(');
    expect(h).toContain('resolveStaffToken(parsed.staffId');
    const sql = readFileSync('api/_lib/erpBoardSql.ts', 'utf8');
    expect(sql).not.toContain('RTRIM(a.staff_id)) +');
    expect(sql).not.toContain('?? r.staff_id');
  });
});

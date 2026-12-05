// @vitest-environment node
/**
 * QA ทั้งระบบ 5 ธ.ค. 2569 รอบต่อ (`docs/qa-2569-12-05.md`) — ข้อ 34 · 42 (ข้อมูลสมมติทั้งหมด)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { soAccountProblems, soRejectReason } from '../../src/lib/soScraping';

describe('ข้อ 34 · ข้อความ error ดิบของเครื่องโพสต์ไม่ขึ้นการ์ด', () => {
  it('รหัสเครือข่าย/คำสั่งเบราว์เซอร์ = "เครื่องโพสต์เปิด Facebook ไม่ได้"', () => {
    expect(soRejectReason('ตีกลับ: รอบโพสต์หยุดก่อนจบ (page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://www.facebook.com/)')).toBe(
      'รอบโพสต์หยุดก่อนจบ (เครื่องโพสต์เปิด Facebook ไม่ได้)',
    );
  });
  it('ข้อความที่อ่านมาจากหน้า Facebook ถูกตัดทิ้ง เหลือแค่ว่าไม่รับโพสต์', () => {
    expect(soRejectReason('ตีกลับ: ไม่สำเร็จ 1 กลุ่ม · กลุ่มหางานตัวอย่าง: Facebook ไม่รับโพสต์: พนักงานตัวอย่าง · OPL0000001 → กลุ่ม 123 — สร้างโพสต์สมมติ')).toBe(
      'ไม่สำเร็จ 1 กลุ่ม · กลุ่มหางานตัวอย่าง: Facebook ไม่รับโพสต์',
    );
  });
  it('ข้อความคนอ่านรู้เรื่องอยู่แล้วคงเดิม', () => {
    expect(soRejectReason('ตีกลับ: โควต้าค้นหาวันนี้เต็มแล้ว')).toBe('โควต้าค้นหาวันนี้เต็มแล้ว');
  });
  it('บัญชีเว็บหางานหมดอายุ = เตือนบนหัวหน้าครั้งเดียว · เกิน 3 วัน/ไม่ใช่ปัญหาบัญชี = ไม่เตือน', () => {
    const now = Date.parse('2026-12-05T10:00:00+07:00');
    const at = '2026-12-04T10:00:00+07:00';
    const out = soAccountProblems(
      [
        { status: 'rejected', notes: 'ตีกลับ: บัญชีเว็บหางานของ XX หมดอายุ', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: บัญชีเว็บหางานของ XX หมดอายุ', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: โควต้าค้นหาวันนี้เต็มแล้ว', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: YY ยังไม่มีบัญชีค้นหา', updated_at: '2026-11-20T10:00:00+07:00' },
        { status: 'completed', notes: 'ตีกลับ: บัญชีเว็บหางานของ ZZ หมดอายุ', updated_at: at },
      ],
      now,
    );
    expect(out).toEqual(['บัญชีเว็บหางานของ XX หมดอายุ']);
  });
});

describe('ข้อ 42 · ใบขอที่ ERP ปิดหายจากป๊อปกดย่อยหน้าหลักตามรอบเดียวกับหน้าหลัก', () => {
  it('server ไม่จำผลทั้งก้อน · ใบขอเปิดอ่านทุกครั้ง · หน้าเว็บจำแค่ 20 วิ', () => {
    const h = readFileSync('api/_handlers/home-drill.ts', 'utf8');
    expect(h).not.toContain('cache.set(key, { at: Date.now(), body })');
    expect(h).toContain('const [{ rows, flags }, openJobIds] = await Promise.all([');
    expect(readFileSync('src/lib/homeDrillApi.ts', 'utf8')).toContain('const KEEP_MS = 20_000;');
  });
});

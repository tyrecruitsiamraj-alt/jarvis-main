// @vitest-environment node
/**
 * ชื่อตำแหน่ง = ตำแหน่งใน ERP (ที่ไม่ใช่ "พนักงาน") + ประเภทงาน
 * เจ้าของ 25 พ.ย. 2569 "LMO6911017 เปิดมาเป็น หัวหน้าไซต์ แต่ในระบบเราเป็น คนสวน" · Choice "หัวหน้าไซด์ คนสวน"
 */
import { describe, expect, it } from 'vitest';
import { primaryJobRoleLabel } from '../../api/_lib/siamrajJobMapping';

describe('primaryJobRoleLabel', () => {
  it('ERP ลักษณะงาน "ไม่ระบุ" = ใช้ตำแหน่งแทน ไม่ขึ้น "รับสมัครไม่ระบุ" (LAO6911039 · 2 ธ.ค. 2569)', () => {
    expect(primaryJobRoleLabel('ไม่ระบุ', 'พนักงาน', 'ไม่ระบุ')).toBe('พนักงาน');
    expect(primaryJobRoleLabel('ไม่ระบุ', 'หัวหน้าไซด์', null)).toBe('หัวหน้าไซด์');
    expect(primaryJobRoleLabel(null, null, 'ไม่ระบุ')).toBeUndefined();
  });
  it('ตำแหน่งที่ไม่ใช่พนักงานนำหน้าประเภทงาน (คำตาม ERP)', () => {
    expect(primaryJobRoleLabel('คนสวน', 'หัวหน้าไซด์', '014')).toBe('หัวหน้าไซด์ คนสวน');
    expect(primaryJobRoleLabel('ประชาสัมพันธ์', 'แรงงานสำรอง', null)).toBe('แรงงานสำรอง ประชาสัมพันธ์');
  });
  it('"พนักงาน" / ไม่ระบุ / รหัสตัวเลข = ชื่องานเหมือนเดิม · ชื่องานมีคำตำแหน่งแล้วไม่ซ้ำ', () => {
    expect(primaryJobRoleLabel('ขับรถ', 'พนักงาน', '001')).toBe('ขับรถ');
    expect(primaryJobRoleLabel('ขับรถ', 'ไม่ระบุ', null)).toBe('ขับรถ');
    expect(primaryJobRoleLabel('คนสวน', '087', null)).toBe('คนสวน');
    expect(primaryJobRoleLabel('หัวหน้าไซด์งานสวน', 'หัวหน้าไซด์', null)).toBe('หัวหน้าไซด์งานสวน');
  });
  it('ไม่รู้ประเภทงาน = ตำแหน่ง (เหมือนเดิม) · ไม่มีอะไรเลย = undefined', () => {
    expect(primaryJobRoleLabel(null, 'พนักงาน', '001')).toBe('พนักงาน');
    expect(primaryJobRoleLabel(null, null, null)).toBeUndefined();
  });
});

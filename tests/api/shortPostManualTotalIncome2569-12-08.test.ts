/**
 * ข้อความสั้น/แคปชั่นใช้ยอดรายได้รวมเดียวกับการ์ด (ทดสอบเว็บจริง 8 ธ.ค. 2569)
 * ใบที่ทีมตั้งยอดในกล่องรายได้รวม (field_overrides.total_income) การ์ดขึ้น 20,000 แต่ข้อความสั้นร่าง "รายได้ 12,000++" จากฐาน ERP
 */
import { describe, expect, it } from 'vitest';
import type { JobRequest } from '@/types';
import { autopostIncome, buildShortPostText } from '@/lib/autopostCaption';
import { jobIncomeLine } from '@/lib/jobPublicFacts';

const JOB = {
  id: 'siamraj-sql:OPL6900001',
  request_no: 'OPL6900001',
  unit_name: 'บริษัท ตัวอย่าง',
  staff_title_name: 'พนักงานขับรถ',
  request_positions: 1,
  monthly_income_base: 12000,
  field_overrides: { total_income: 20000 },
} as unknown as JobRequest;
const CONTACT = { name: 'ทดสอบ', phone: '0900000000' };

describe('ยอดรวมที่ทีมตั้ง = ยอดเดียวกับการ์ด', () => {
  it('ข้อความสั้นขึ้น 20,000 ไม่ใช่ 12,000 · ตรงกับการ์ด', () => {
    expect(jobIncomeLine(JOB)?.total).toBe('20,000 บาท/เดือน');
    const t = buildShortPostText(JOB, { contact: CONTACT as never });
    expect(t).toContain('รายได้ 20,000++ บาท/เดือน');
    expect(t).not.toContain('12,000');
  });
  it('ฐาน + รายการ + อื่น ๆ บวกลงตัวเท่ายอดรวม', () => {
    const inc = autopostIncome(JOB)!;
    expect(inc.base).toBe(12000);
    expect(inc.total).toBe(20000);
    expect((inc.base ?? 0) + inc.items.reduce((a, l) => a + l.amount, 0)).toBe(20000);
  });
  it('ยอดที่ตั้งต่ำกว่าฐาน ERP = ไม่ใช้ (กติกาเดียวกับการ์ด)', () => {
    const low = { ...JOB, field_overrides: { total_income: 400 } } as unknown as JobRequest;
    expect(autopostIncome(low)?.total).toBe(12000);
  });
});

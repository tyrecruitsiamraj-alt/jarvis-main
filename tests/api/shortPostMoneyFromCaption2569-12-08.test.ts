/**
 * ข้อความสั้นใช้บรรทัดรายได้จากข้อความเต็ม (เจ้าของ 8 ธ.ค. 2569 Choice "ใช้ตัวเลขจากข้อความเต็ม")
 * ทดสอบเว็บจริง: ข้อความสั้นขึ้นยอดจากใบขอ แต่ข้อความเต็มที่ทีมแก้เขียนช่วงเงิน ⇒ ตัวโพสต์กับคอมเมนต์ไม่ตรงกัน
 */
import { describe, expect, it } from 'vitest';
import type { JobRequest } from '@/types';
import { buildShortPostText } from '@/lib/autopostCaption';

const JOB = {
  id: 'siamraj-sql:OPL6900002',
  request_no: 'OPL6900002',
  unit_name: 'บริษัท ตัวอย่าง จำกัด',
  staff_title_name: 'พนักงานขับรถบรรทุก',
  request_positions: 1,
  monthly_income_base: 15000,
  field_overrides: { total_income: 16304 },
} as unknown as JobRequest;
const CONTACT = { name: 'ทดสอบ', phone: '0900000000' };
const CAPTION = [
  'รับสมัครด่วน! พนักงานขับรถบรรทุก',
  'ปฏิบัติงาน บริษัท ตัวอย่าง จำกัด',
  '💰 รายได้ 16,000-18,000 บาท/เดือน',
  'ทำวันจันทร์-เสาร์',
].join('\n');

describe('ข้อความสั้นใช้รายได้จากข้อความเต็ม', () => {
  it('ข้อความเต็มมีบรรทัดรายได้ = ใช้บรรทัดนั้น ไม่ใช้ยอดจากใบขอ', () => {
    const t = buildShortPostText(JOB, { contact: CONTACT as never, caption: CAPTION });
    expect(t).toContain('💰 รายได้ 16,000-18,000 บาท/เดือน');
    expect(t).not.toContain('16,304');
  });
  it('ไม่มีข้อความเต็ม/ไม่มีบรรทัดรายได้ = ยอดจากใบขอเหมือนเดิม', () => {
    expect(buildShortPostText(JOB, { contact: CONTACT as never })).toContain('💰 รายได้ 16,304++ บาท/เดือน');
    const noMoney = 'รับสมัครด่วน! พนักงานขับรถบรรทุก\nทำวันจันทร์-เสาร์';
    expect(buildShortPostText(JOB, { contact: CONTACT as never, caption: noMoney })).toContain('16,304++');
  });
  it('บรรทัดที่แค่พูดถึงรายได้กลางประโยคไม่นับ', () => {
    const c = 'รับสมัครด่วน! พนักงานขับรถบรรทุก\n- มีรายได้พิเศษตามผลงาน';
    expect(buildShortPostText(JOB, { contact: CONTACT as never, caption: c })).toContain('16,304++');
  });
});

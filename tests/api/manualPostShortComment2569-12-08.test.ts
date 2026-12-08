/**
 * โพสต์เองแบบสั้น + คอมเมนต์ (เจ้าของ 8 ธ.ค. 2569 "แคปชั่นไม่เกิน 130 ตัวอักษร" · Choice "ตำแหน่ง รายได้ โซน เบอร์")
 * ตัวโพสต์ ≤130 ตัว · ข้อความเต็ม + ลิงก์สมัครเป็นคอมเมนต์แรก · ปุ่มคัดลอกแยก
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { JobRequest } from '@/types';
import { buildShortPostText, SHORT_POST_MAX } from '@/lib/autopostCaption';

const JOB = {
  id: 'siamraj-sql:OPL6910068',
  request_no: 'OPL6910068',
  unit_name: 'บริษัทตัวอย่าง จำกัด',
  staff_title_name: 'พนักงาน',
  job_description_code_1: 'พนักงานรับรถจอด',
  override_province: 'สมุทรปราการ',
  override_district: 'บางพลี',
  location_address: 'อ.บางพลี จ.สมุทรปราการ',
  request_positions: 1,
  work_schedule: 'จันทร์–ศุกร์ • 08.00–17.00 น.',
  income_display: {
    period: 'monthly',
    total: 18200,
    lines: [
      { label: 'ฐานเงินเดือน', amount: 13000 },
      { label: 'ค่าตำแหน่ง', amount: 5200 },
    ],
  },
} as unknown as JobRequest;
const CONTACT = { name: 'ทดสอบ', phone: '090-000-0000' };

describe('ข้อความโพสต์แบบสั้น', () => {
  it('ตำแหน่ง · รายได้ · โซน · เบอร์ ไม่เกิน 130 ตัว', () => {
    const t = buildShortPostText(JOB, { contact: CONTACT });
    expect(t.length).toBeLessThanOrEqual(SHORT_POST_MAX);
    expect(t).toContain('รับสมัครพนักงานรับรถจอด');
    expect(t).toContain('รายได้ 18,200++ บาท/เดือน');
    expect(t).toContain('โซนบางพลี สมุทรปราการ');
    expect(t).toContain('โทร 0900000000 (คุณทดสอบ)');
    expect(t).not.toContain('OPL6910068');
    expect(t).not.toContain('http');
  });
  it('แยกบรรทัดแบบการ์ด: ตำแหน่ง / 💰 รายได้ / 📍 โซน / 📞 เบอร์ (8 ธ.ค. 2569)', () => {
    expect(buildShortPostText(JOB, { contact: CONTACT }).split('\n')).toEqual([
      'รับสมัครพนักงานรับรถจอด',
      '💰 รายได้ 18,200++ บาท/เดือน',
      '📍 โซนบางพลี สมุทรปราการ',
      '📞 โทร 0900000000 (คุณทดสอบ)',
    ]);
  });
  it('ยาวเกิน = ตัดโซนก่อน แล้วค่อยตัดตำแหน่ง · รายได้กับเบอร์ไม่หาย', () => {
    const longPlace = { ...JOB, override_district: 'ก'.repeat(80) } as JobRequest;
    const t1 = buildShortPostText(longPlace, { contact: CONTACT });
    expect(t1.length).toBeLessThanOrEqual(SHORT_POST_MAX);
    expect(t1).not.toContain('โซน');
    expect(t1).toContain('โทร 0900000000');
    const longTitle = { ...longPlace, job_description_code_1: 'ข'.repeat(150) } as JobRequest;
    const t2 = buildShortPostText(longTitle, { contact: CONTACT });
    expect(t2.length).toBeLessThanOrEqual(SHORT_POST_MAX);
    expect(t2).toContain('รายได้ 18,200++ บาท/เดือน');
    expect(t2).toContain('โทร 0900000000 (คุณทดสอบ)');
  });
  it('ทีมแก้แคปชั่นไว้ = ใช้บรรทัดแรก "รับสมัคร…" แทนชื่อตำแหน่งจากใบขอ · ตัด (หน่วยงาน …) · ไม่ขึ้นต้นรับสมัคร = ใช้ชื่อจากใบขอ', () => {
    const edited = 'รับสมัครพนักงานรับรถจอด Valet parking (หน่วยงาน บริษัทตัวอย่าง)\n📍 กรุงเทพ\nสมัครงานได้ที่ : (ลิงก์)';
    const t = buildShortPostText({ ...JOB, job_description_code_1: 'ทดแทนงาน' } as JobRequest, { contact: CONTACT, caption: edited });
    expect(t.startsWith('รับสมัครพนักงานรับรถจอด Valet parking\n💰 รายได้')).toBe(true);
    expect(t).not.toContain('หน่วยงาน');
    expect(t).not.toContain('ทดแทนงาน');
    expect(buildShortPostText(JOB, { contact: CONTACT, caption: 'ด่วน! งานดี\nรายละเอียด' }).startsWith('รับสมัครพนักงานรับรถจอด')).toBe(true);
  });
  it('ไม่มีคนสรรหา = ไม่มีส่วนโทร', () => {
    expect(buildShortPostText(JOB, { contact: null })).not.toContain('โทร');
  });
});

describe('ป๊อปโพสต์เอง: เลือกแบบโพสต์', () => {
  const src = readFileSync('src/components/jobs/ManualPostPanel.tsx', 'utf8');
  it('มีตัวเลือก ข้อความเต็ม / ข้อความสั้น + คอมเมนต์ · ค่าเริ่ม = ข้อความเต็ม', () => {
    // 8 ธ.ค. 2569 เพิ่ม "รูปอย่างเดียว" ให้เหมือน Autopost (tests/api/postStyleSameEverywhere2569-12-08.test.ts)
    expect(src).toContain("React.useState<SoPostStyle>('full')");
    expect(src).toContain('options={SO_POST_STYLE_OPTIONS}');
    expect(src).toContain('data-testid="manual-post-short"');
    expect(src).toContain("{withComment ? 'คอมเมนต์แรก' : 'ข้อความประกาศ'}");
  });
  it('แบบสั้น: ปุ่มคัดลอกข้อความโพสต์ (ข้อความสั้น) + คัดลอกคอมเมนต์ (ข้อความเต็มที่มีลิงก์) · เกิน 130 กดเตรียมโพสต์ไม่ได้', () => {
    expect(src).toContain('data-testid="manual-post-copy-comment"');
    expect(src).toContain("what === 'comment' || !short ? textOf(r) : shortText");
    expect(src).toContain('buildShortPostText(job, { contact, caption })');
    expect(src).toContain('shortBad || captionBad');
    expect(src).toContain('const captionBad = parts.caption !== null && (!caption.includes(AUTOPOST_LINK_PLACEHOLDER)');
    expect(src).toContain('shortText.length > SHORT_POST_MAX');
  });
});

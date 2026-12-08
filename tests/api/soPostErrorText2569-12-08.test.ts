/** เหตุรายกลุ่มในตาราง "ทำอะไรไปแล้ว" — ข้อความดิบของเครื่องเป็นคำไทย (ทดสอบเว็บจริง 8 ธ.ค. 2569) */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { soPostErrorText, soRejectReason } from '@/lib/soScraping';

describe('soPostErrorText', () => {
  it('error ของเบราว์เซอร์/เครือข่าย = เครื่องโพสต์เปิด Facebook ไม่ได้', () => {
    expect(soPostErrorText('page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://www.facebook.com/')).toBe('เครื่องโพสต์เปิด Facebook ไม่ได้');
    expect(soPostErrorText('connect ECONNREFUSED 10.0.0.1:443')).toBe('เครื่องโพสต์เปิด Facebook ไม่ได้');
  });
  it('คำไทยจาก So Scraping ขึ้นตามเดิม · ว่าง = null', () => {
    expect(soPostErrorText('ยังไม่ผ่านการยืนยันตัวตน')).toBe('ยังไม่ผ่านการยืนยันตัวตน');
    expect(soPostErrorText('  ')).toBeNull();
    expect(soPostErrorText(null)).toBeNull();
  });
  it('เหตุผลของใบใช้คำเดียวกัน', () => {
    expect(soRejectReason('ตีกลับ: รอบโพสต์หยุดก่อนจบ (page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://www.facebook.com/)')).toBe(
      'รอบโพสต์หยุดก่อนจบ (เครื่องโพสต์เปิด Facebook ไม่ได้)',
    );
  });
  it('ตาราง "ทำอะไรไปแล้ว" ใช้ soPostErrorText · API ตอบ 401 เป็นคำไทย', () => {
    expect(readFileSync('src/components/jobs/JobPostActionsDialog.tsx', 'utf8')).toContain("soPostErrorText(r.error) ?? '—'");
    const http = readFileSync('api/_lib/http.ts', 'utf8');
    expect(http).not.toContain('Missing auth cookie');
    expect(http).toContain("SESSION_GONE_TEXT = 'หลุดจากระบบแล้ว เข้าสู่ระบบใหม่อีกครั้ง'");
  });
});

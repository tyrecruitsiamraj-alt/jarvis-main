// @vitest-environment node
/**
 * ฟอร์มสมัครงานจัดโครงตามไฟล์ตัวอย่างของเจ้าของ (so-apply-redesign.html · 4 ธ.ค. 2569)
 * Choice: ช่องครบเท่าเดิม · มาจากลิงก์ = ไม่ถามช่องทาง · เข้าตรง = ถาม · ฟอนต์/สีตามระบบ
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('../../src/components/jobs/PublicApplyDialog.tsx', import.meta.url), 'utf8');

describe('โครงฟอร์มสมัครงาน', () => {
  it('หัวบริษัท → การ์ดตำแหน่ง → ฟอร์ม → ป้ายความมั่นใจ → ไม่เก็บเงิน → ชื่อบริษัท+เว็บ', () => {
    const order = [
      '{COMPANY_NAME_TH}</p>',
      '{publicJobTitle(job)}</p>',
      'ใช้เวลาประมาณ 1 นาที',
      "title: 'สมัครฟรี'",
      'ไม่เรียกเก็บเงิน',
      '{COMPANY_WEBSITE_LABEL}',
    ].map((s) => src.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('การ์ดตำแหน่งอยู่ในหัว ไม่เลื่อนตามฟอร์ม ("ห้ามเลื่อนตามให้คงไว้")', () => {
    expect(src.indexOf('{publicJobTitle(job)}</p>')).toBeLessThan(src.indexOf('</DialogHeader>'));
  });
  it('มาจากลิงก์ = ไม่แสดงช่องช่องทาง · เข้าตรง = ยังถาม', () => {
    expect(src).toContain('<input type="hidden" value={lockedChannel} data-testid="apply-channel-locked" readOnly />');
    expect(src).toContain('<Field label="เห็นประกาศจากช่องทางไหน" required={channelRequired}>');
  });
  it('ไม่มีสี hex · ไม่มีฟอนต์ของไฟล์ตัวอย่าง', () => {
    expect(src).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(src).not.toMatch(/fontFamily|font-\[/);
  });
});

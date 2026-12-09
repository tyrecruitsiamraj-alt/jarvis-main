import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { remainingPositionsOf } from '@/lib/jobPositionUnits';
import type { JobRequest } from '@/types';

/** หน้ารายการใบขอ — แถวรวมท้ายตาราง (เจ้าของ 9 ธ.ค. 2569 "เอาอัตรากับใบของแต่ละหน้ารวมไว้ด้านล่าง") */
describe('แถวรวมหน้ารายการใบขอ', () => {
  const src = readFileSync('src/pages/jobs/JobListPage.tsx', 'utf8');
  it('มีแถวรวมหน้านี้ + ทั้งหมดตามตัวกรอง · อัตราคิดจาก remainingPositionsOf ตัวเดียวกับคอลัมน์', () => {
    const foot = src.slice(src.indexOf('<tfoot>'), src.indexOf('</tfoot>'));
    expect(foot).toContain("['หน้านี้', paginated]");
    expect(foot).toContain("['ทั้งหมดตามตัวกรอง', filtered]");
    expect(foot).toContain('remainingPositionsOf(j)');
    // 6 คอลัมน์ก่อน "เหลือหา" + เหลือหา + 10 คอลัมน์หลัง = 17 คอลัมน์ของหัวตาราง
    expect(foot).toContain('colSpan={6}');
    expect(foot).toContain('colSpan={10}');
  });
  it('ใบที่ปิดแล้วนับ 0 อัตรา', () => {
    expect(remainingPositionsOf({ status: 'closed', position_units: 3 } as unknown as JobRequest)).toBe(0);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { remainingPositionsOf } from '@/lib/jobPositionUnits';
import type { JobRequest } from '@/types';

/** หน้ารายการใบขอ — ยอดรวมใบ · อัตรา แถวเดียวกับ "แสดง x–y จาก N" (เจ้าของ 9 ธ.ค. 2569) */
describe('ยอดรวมหน้ารายการใบขอ', () => {
  const src = readFileSync('src/pages/jobs/JobListPage.tsx', 'utf8');
  const bar = readFileSync('src/components/shared/ListPaginationBar.tsx', 'utf8');
  it('อยู่ในแถบแบ่งหน้า ไม่ใช่แถวท้ายตาราง · หน้านี้ + ทั้งหมดตามตัวกรอง', () => {
    expect(src).not.toContain('<tfoot>');
    expect(src).toContain('summary={');
    expect(src).toContain('sumRemaining(paginated)');
    expect(src).toContain('sumRemaining(filtered)');
    expect(src).toContain('rows.reduce((n, j) => n + remainingPositionsOf(j), 0)');
    // แถวเดียวกับ "แสดง x–y จาก N"
    const shown = bar.indexOf('แสดง {pageFrom}');
    const summary = bar.indexOf('{summary}');
    expect(shown).toBeGreaterThan(0);
    expect(summary).toBeGreaterThan(shown);
    expect(bar.slice(shown, summary)).not.toContain('<div');
  });
  it('ใบที่ปิดแล้วนับ 0 อัตรา', () => {
    expect(remainingPositionsOf({ status: 'closed', position_units: 3 } as unknown as JobRequest)).toBe(0);
  });
});

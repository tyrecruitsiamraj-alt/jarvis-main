// @vitest-environment node
/**
 * ดึงกลุ่มโพสต์จาก So Scraping ทีละ 2 หน้า (4 ธ.ค. 2569) — เดิมยิงทุกหน้าพร้อมกัน ฐานร่วมโดนคำสั่งหนัก 24 ตัวพร้อมกันเป็นระลอก
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('ดึงกลุ่มโพสต์ไม่ถล่มฐานร่วม', () => {
  it('ทีละ SO_PAGE_PARALLEL = 2 หน้า · ไม่มี Promise.all ทุกหน้าพร้อมกัน', () => {
    const src = readFileSync('api/_lib/soPostGroups.ts', 'utf8');
    expect(src).toContain('const SO_PAGE_PARALLEL = 2;');
    expect(src).toContain('pages.slice(i, i + SO_PAGE_PARALLEL)');
    expect(src).not.toContain('Array.from({ length: Math.min(first.pages, 50) - 1 }, (_, i) => callSoPostGroups(');
  });
});

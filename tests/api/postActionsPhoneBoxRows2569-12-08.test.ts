/**
 * ป๊อป "ทำอะไรไปแล้ว" ต้องเห็นผลของรอบที่ส่ง phone-box เหมือนการ์ดและรายการโพสต์ (8 ธ.ค. 2569)
 * ต้นเหตุ: ป๊อปอ่านแถว So Scraping ตรง ๆ — ใบสมมติ 2 รอบที่ส่ง phone-box ขึ้น "ไม่ทราบสาเหตุ" ทั้งที่การ์ดนับเผยแพร่แล้ว
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('แถวโพสต์ต่อกลุ่มผ่านตัวแทนผล phone-box ตัวเดียว', () => {
  it('ตัวรวมอยู่ที่เดียว และเรียก markPhoneBoxRows ที่เดียว', () => {
    const lib = read('api/_lib/soPostGroups.ts');
    expect(lib).toContain('export async function fetchPostGroupRowsWithPhoneBox(');
    expect(lib).toContain('Promise.all([fetchAllSoPostGroupRows(q), loadPhoneBoxOrders(q.from, q.to)])');
  });

  it('ป๊อป · การ์ด · รายการ ใช้ตัวรวมตัวเดียวกัน ไม่มีใครอ่านแถว So Scraping ตรง ๆ', () => {
    for (const f of ['api/_lib/jobPostActions.ts', 'api/_handlers/so-post-summary.ts', 'api/_handlers/so-post-groups.ts']) {
      const s = read(f);
      expect(s, f).toContain('fetchPostGroupRowsWithPhoneBox(');
      expect(s, f).not.toContain('fetchAllSoPostGroupRows(');
      expect(s, f).not.toContain('markPhoneBoxRows(');
    }
  });
});

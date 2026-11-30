import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** ตาราง "คนของเรา" หน้าจับคู่ — ถอดคอลัมน์ "ตอนนี้" (เจ้าของ 30 พ.ย. 2569 "ถอดเลย") · คนที่ถูกเก็บ/ติดใบอื่นถูกซ่อนจากรายการอยู่แล้ว */
describe('ตารางคนของเรา ไม่มีคอลัมน์ "ตอนนี้"', () => {
  it('ไม่มีหัวคอลัมน์และช่องของ "ตอนนี้" · คอลัมน์ "มาจากกล่อง" ยังอยู่', () => {
    const t = readFileSync('src/components/matching/MatchPeopleTable.tsx', 'utf8');
    expect(t).not.toContain('<TableHead>ตอนนี้</TableHead>');
    expect(t).not.toContain('r.state');
    expect(t).toContain('match-person-box-');
  });
  it('รายการยังซ่อนคนที่ถูกเก็บไปแล้ว (heldCardIds) และคนที่ติดใบอื่น', () => {
    const a = readFileSync('src/lib/boardMatchAvailability.ts', 'utf8');
    expect(a).toContain('if (ctx.heldCardIds?.has(cardId) || ctx.blockedAllCardIds?.has(cardId)) return false;');
    expect(a).toContain('if (activeJob != null && activeJob !== jobId) return false;');
  });
});

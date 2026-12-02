/**
 * หน้าผู้สมัคร: ระหว่างรอชุดเต็ม ตารางขึ้นเมื่อหน้าที่ดูครบและเรียงถูกแน่นอนเท่านั้น (เจ้าของ 2 ธ.ค. 2569 "เพิ่มชุดแรกให้หน้าแรกเต็ม 20 คน")
 * วัดจริง: ชุดแรก 150 ใบ กล่องสนใจขึ้น 1–18 คนที่ไม่ใช่คนบนสุดจริง (กล่องสนใจเรียงตามเวลาเข้ากล่อง ต้องใช้ 4,409/4,843 ใบ) แล้วแถวขยับตอนชุดเต็มมา
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const W = readFileSync('src/components/recruit-rm/RmWorkspace.tsx', 'utf8');

describe('ชุดแรกขึ้นเฉพาะหน้าที่แน่ใจ', () => {
  it('ชุดแรก 600 ใบ · จดจุดตัดเวลาเข้า · ได้น้อยกว่าที่ขอ = ครบแล้ว', () => {
    expect(W).toContain('const FIRST_BATCH = 600;');
    expect(W).toContain('firstRows.length < FIRST_BATCH ? Number.NEGATIVE_INFINITY');
  });

  it('🔴 กล่องสนใจ/เรียงตามเข้ากล่อง/แท็บอื่น = รอชุดเต็ม · ใบในหน้านี้ต้องเข้าหลังจุดตัดทุกใบ', () => {
    const at = W.indexOf('const partialPageSure = useMemo');
    const block = W.slice(at, at + 900);
    expect(block).toContain("if (tab !== 'candidates' || listViews.includes('interested') || enteredSort) return false;");
    expect(block).toContain('> partialCutoff');
    expect(block).toContain('const need = currentPage * pageSize;');
  });

  it('ไม่แน่ใจ = ขึ้นกำลังโหลด ไม่ขึ้นตารางครึ่งเดียว', () => {
    expect(W).toContain(') : loading || !partialPageSure ? (');
  });
});

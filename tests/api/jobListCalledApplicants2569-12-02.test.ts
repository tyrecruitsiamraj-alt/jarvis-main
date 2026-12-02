/**
 * คอลัมน์ "คนกรอก" หน้าใบขอ = โทรแล้ว/คนกรอก (เจ้าของ 2 ธ.ค. 2569 "คนกรอก ทำไมเป็น 0/163 โทรแล้วไม่ใช่หรอ" → Choice "โทรแล้ว/คนกรอก")
 * ต้นเหตุ: 19 พ.ย. ตอนเพิ่มคอลัมน์ โทร/Scrap เลขหน้าของคอลัมน์คนกรอกถูกแทนด้วยเลขโทรของรายชื่อ Scrap (OPL6905114 Scrap ยังไม่มีใครโทร ⇒ 0)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('คนกรอก = โทรแล้ว/คนกรอก', () => {
  it('server นับโทรแล้วต่อใบด้วยหลักฐานชุดเดียวกับภาพรวม (CALLED_SQL)', () => {
    const h = read('api/_handlers/job-applications.ts');
    expect(h).toContain('count(*) filter (where ${CALLED_SQL})::text as called');
    expect(h).toContain('called: Number(r.called)');
  });

  it('คอลัมน์คนกรอกใช้ยอดโทรของใบสมัคร ไม่ใช่ของ Scrap · ยังไม่รู้ = ขีด', () => {
    const ui = read('src/pages/jobs/JobListPage.tsx');
    expect(ui).toContain("{calledCountOf(j)?.toLocaleString('en-US') ?? '—'}/{n.toLocaleString('en-US')}");
    // เลขโทรของ Scrap เหลือที่คอลัมน์ โทร/Scrap ที่เดียว (ตาราง 1 + การ์ดมือถือ 1)
    expect(ui.split('scrapCalledOf(j) ?? 0').length - 1).toBe(2);
  });
});

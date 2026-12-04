// @vitest-environment node
/**
 * แท็บ Scrap กดส่ง AI/เก็บไปโทรหลายคน — คนที่ไม่ได้ทำต้องนับรวมใน "ข้าม N คน" และจัดกลุ่มตามเหตุ
 * (เจ้าของ 4 ธ.ค. 2569 "คือไร" — เดิมหัวบอก "ข้าม 1 คน" แล้วต่อท้ายรายชื่อสมัครงานอื่นใน 14 วันทีละบรรทัด 55 บรรทัด)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { summarizeCallChoice } from '../../src/lib/callChoiceSummary';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

describe('ข้อความผลของแท็บ Scrap', () => {
  it('คนสมัครงานอื่นใน 14 วันนับรวมใน "ข้าม" และอยู่บรรทัดเดียวตามเหตุ', () => {
    const many = Array.from({ length: 55 }, (_, i) => ({ name: `คน${i} (Redemption)`, reason: 'สมัครงานอื่นมาแล้วภายใน 14 วัน — ดูที่แท็บผู้สมัคร' }));
    const text = summarizeCallChoice({ choice: 'ai', done: 17, skipped: [{ name: 'ก', reason: 'เจ้าหน้าที่รับไปโทรเองอยู่' }, ...many] });
    expect(text).toContain('ข้าม 56 คน');
    expect(text).toContain('• สมัครงานอื่นมาแล้วภายใน 14 วัน — ดูที่แท็บผู้สมัคร (55 คน)');
    expect(text.split('\n').length).toBeLessThanOrEqual(4);
  });
  it('ตัวแปลงผลของ Scrap ส่งคนที่ไม่ได้ทำเป็นรายการ · หน้าเว็บรวมเข้าข้อความผล', () => {
    const api = read('src/lib/scrapCandidatesApi.ts');
    expect(api).toContain("reason: 'สมัครงานอื่นมาแล้วภายใน 14 วัน — ดูที่แท็บผู้สมัคร'");
    const ws = read('src/components/recruit-rm/RmWorkspace.tsx');
    expect(ws).toContain('skipped: [...aiPreSkipped, ...resolved.skipped, ...outcome.skipped]');
    expect(ws).toContain('skipped: [...outcome.skipped, ...resolved.skipped]');
  });
});

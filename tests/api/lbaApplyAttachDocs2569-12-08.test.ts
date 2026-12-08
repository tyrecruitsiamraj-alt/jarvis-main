/**
 * LBA กลับไปหน้ากรอกใบสมัครเดิม + มีช่องแนบเอกสารทุกลิงก์ (เจ้าของ 8 ธ.ค. 2569)
 * ช่องแนบไม่บังคับ · ฟอร์มกล่องที่มีคำถามเองยังใช้ข้อไฟล์ของกล่อง
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const api = readFileSync('api/_handlers/public/apply-link.ts', 'utf8');
const form = readFileSync('src/components/jobs/PublicApplyDialog.tsx', 'utf8');

describe('ฟอร์มสมัคร LBA มีช่องแนบเอกสาร', () => {
  it('LBA อยู่ในชุด BU ที่แนบเอกสารได้เสมอ', () => {
    expect(api).toContain("const ALWAYS_ATTACH_DOC_BUS = new Set(['LBA']);");
    expect(api).toContain('ALWAYS_ATTACH_DOC_BUS.has(postingBu)');
  });
  it('ประกาศใช้ postingBu ก่อนส่งคำตอบ', () => {
    expect(api.indexOf("const postingBu = posting.departmentCode?.trim().toUpperCase() ?? '';")).toBeLessThan(api.indexOf('ALWAYS_ATTACH_DOC_BUS.has(postingBu)'));
  });
  it('ฟอร์มมาตรฐานไม่บังคับแนบ (บังคับเฉพาะข้อไฟล์ของกล่องที่ติ๊กบังคับ)', () => {
    expect(form).toContain('required={boxFileQ?.required}');
  });
});

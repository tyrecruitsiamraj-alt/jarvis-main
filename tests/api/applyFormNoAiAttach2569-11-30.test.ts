import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPLY_FORM_FIELDS, isTextApplyField } from '@/lib/applyForms';

/**
 * ฟอร์มใบสมัคร (เจ้าของ 30 พ.ย. 2569): ติ๊ก "แนบเอกสาร" ได้ · ตั้ง "ไม่ส่ง AI โทร" ได้
 * > "ทำให้แนบฟอร์มได้ด้วยหน่อย" · "ฟอร์มนี้ไม่ต้องส่ง Ai"
 */
describe('ฟอร์มใบสมัคร — แนบเอกสาร + ไม่ส่ง AI โทร', () => {
  it('แนบเอกสารเป็นช่องของฟอร์ม แต่ไม่ใช่ช่องข้อความ', () => {
    expect(APPLY_FORM_FIELDS.find((f) => f.key === 'attachment')?.label).toBe('แนบเอกสาร');
    expect(isTextApplyField('attachment')).toBe(false);
    expect(isTextApplyField('university')).toBe(true);
  });

  it('ฟอร์มติ๊กแนบเอกสาร = ลิงก์เดิมที่ใช้ฟอร์มนั้นได้ช่องแนบ · หน้าสมัครไม่วาดเป็นช่องข้อความ', () => {
    expect(readFileSync('api/_handlers/public/apply-link.ts', 'utf8')).toContain("applyFields.includes('attachment')");
    expect(readFileSync('src/components/jobs/PublicApplyDialog.tsx', 'utf8')).toContain('extraFields.has(f.key) && isTextApplyField(f.key)');
  });

  it('migration 202 เพิ่มคอลัมน์อย่างเดียว ค่าเริ่ม = ส่ง AI ตามเดิม', () => {
    const sql = readFileSync('migrations/202_apply_form_no_ai_call.sql', 'utf8');
    expect(sql).toContain("set lock_timeout = '5s'");
    expect(sql).toContain('add column if not exists no_ai_call boolean not null default false');
    expect(sql).not.toMatch(/\b(drop|delete|update)\b/i);
  });

  it('ใบจากลิงก์ของฟอร์มไม่ส่ง AI = ไม่เข้าคิว AI · อ่านไม่ได้ = ส่งตามเดิม', () => {
    const api = readFileSync('api/_handlers/public/apply.ts', 'utf8');
    expect(api).toContain('const noAi = await noAiCallOfPosting(v.postingId);');
    expect(api).toContain('if (v.jobId && !noAi && dups.length === 0) {');
    const lib = readFileSync('api/_lib/applyForms.ts', 'utf8');
    expect(lib).toContain('export async function noAiCallOfPosting');
    expect(lib).toMatch(/isUndefinedTableOrColumn\(e\)\) return false;/);
  });

  it('ตั้งค่า › แบบฟอร์มใบสมัคร มีช่องติ๊ก "ไม่ส่ง AI โทร" และคอลัมน์ AI โทร', () => {
    const tab = readFileSync('src/pages/settings/ApplyFormsTab.tsx', 'utf8');
    expect(tab).toContain('ไม่ส่ง AI โทร');
    expect(tab).toContain('noAiCall: draft.noAiCall');
    expect(readFileSync('api/_handlers/apply-forms.ts', 'utf8')).toContain('noAiCall: body.noAiCall');
  });

  it('ตัวส่ง AI อัตโนมัติทุกทาง (ส่งซ้ำ · บททักทายใบไม่ผูกใบขอ · รอรายได้) ข้ามใบจากฟอร์มไม่ส่ง AI', async () => {
    const { notNoAiFormSql } = await import('../../api/_lib/applyForms');
    expect(notNoAiFormSql('a')).toMatch(/not exists \(select 1 from .*recruit_postings.* join .*apply_forms.* nf_p\.id = a\.posting_id and nf_f\.no_ai_call\)/);
    const { unsentApplicationsSql, unsentUnlinkedApplicationsSql } = await import('../../api/_lib/applicationDispatchRetry');
    expect(unsentApplicationsSql()).toContain(notNoAiFormSql('a'));
    expect(unsentUnlinkedApplicationsSql()).toContain(notNoAiFormSql('a'));
    const { waitingApplicationsSql } = await import('../../api/_lib/incomeReadyDispatch');
    expect(waitingApplicationsSql()).toContain(notNoAiFormSql('a'));
  });
});

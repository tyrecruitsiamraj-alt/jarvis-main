import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxAnswerLines, boxFileQuestion, cleanBoxQuestions, sanitizeBoxAnswers, type BoxQuestion } from '@/lib/boxForm';
import { applyExtraLines } from '@/lib/applyForms';

/**
 * ฟอร์มของกล่องลอย แบบ Google Form (เจ้าของ 30 พ.ย. 2569)
 * > "ต้องเลือกจากกล่องเลยตอนสร้างว่ากล่องนี้ใช้ฟอร์มอะไร แล้วให้ส่ง AI ไหม ฟอร์มไหนมีช่องกรอกแค่ไหน"
 * > "ตั้งได้แบบ Google form บังคับกรอกไหม"
 */
const QS: BoxQuestion[] = [
  { id: 'q_uni', label: 'มหาวิทยาลัย', type: 'short', required: true },
  { id: 'q_year', label: 'ชั้นปี', type: 'choice', required: true, options: ['ปี 3', 'ปี 4', 'จบแล้ว'] },
  { id: 'q_skill', label: 'ทักษะ', type: 'checkbox', required: false, options: ['Excel', 'ภาษาอังกฤษ'] },
  { id: 'q_gpa', label: 'เกรดเฉลี่ย', type: 'number', required: false },
  { id: 'q_start', label: 'เริ่มงานได้', type: 'date', required: false },
  { id: 'q_cv', label: 'แนบเรซูเม่', type: 'file', required: true },
];

describe('ฟอร์มกล่อง — ตั้งคำถาม', () => {
  it('เก็บเฉพาะคำถามที่ถูกรูป · ไม่มีชื่อทิ้ง · เลือกข้อเดียวไม่มีตัวเลือกทิ้ง · แนบไฟล์ได้ข้อเดียว', () => {
    const out = cleanBoxQuestions([
      { id: 'q_a', label: '  ชื่อเล่น  ', type: 'short', required: true },
      { id: 'q_b', label: '', type: 'short' },
      { id: 'q_c', label: 'ชั้นปี', type: 'choice', options: [] },
      { id: 'q_d', label: 'ไฟล์ 1', type: 'file' },
      { id: 'q_e', label: 'ไฟล์ 2', type: 'file' },
      { id: 'q_f', label: 'แปลก', type: 'html' },
      { id: 'q_a', label: 'รหัสซ้ำ', type: 'paragraph' },
    ]);
    expect(out.map((q) => q.label)).toEqual(['ชื่อเล่น', 'ไฟล์ 1', 'รหัสซ้ำ']);
    expect(out[0].required).toBe(true);
    expect(new Set(out.map((q) => q.id)).size).toBe(3);
    expect(boxFileQuestion(out)?.label).toBe('ไฟล์ 1');
  });
});

describe('ฟอร์มกล่อง — คำตอบจากหน้าสมัคร', () => {
  it('ข้อบังคับที่ไม่ตอบ = missing (รวมแนบไฟล์ที่ไม่แนบ)', () => {
    const r = sanitizeBoxAnswers({ q_year: 'ปี 9' }, QS, false);
    expect(r.missing).toEqual(['มหาวิทยาลัย', 'ชั้นปี', 'แนบเรซูเม่']);
  });

  it('ตัวเลือกต้องอยู่ในรายการ · ตัวเลข/วันที่ต้องถูกรูป · เก็บป้ายคำถามไว้กับคำตอบ', () => {
    const r = sanitizeBoxAnswers(
      { q_uni: ' จุฬาฯ ', q_year: 'ปี 4', q_skill: ['Excel', 'แฮก'], q_gpa: '3.25', q_start: '2026-12-01', q_extra: 'ไม่มีข้อนี้' },
      QS,
      true,
      'cv.pdf',
    );
    expect(r.missing).toEqual([]);
    expect(r.answers).toEqual([
      { id: 'q_uni', label: 'มหาวิทยาลัย', type: 'short', value: 'จุฬาฯ' },
      { id: 'q_year', label: 'ชั้นปี', type: 'choice', value: 'ปี 4' },
      { id: 'q_skill', label: 'ทักษะ', type: 'checkbox', value: ['Excel'] },
      { id: 'q_gpa', label: 'เกรดเฉลี่ย', type: 'number', value: '3.25' },
      { id: 'q_start', label: 'เริ่มงานได้', type: 'date', value: '2026-12-01' },
      { id: 'q_cv', label: 'แนบเรซูเม่', type: 'file', value: 'cv.pdf' },
    ]);
    // ป๊อปผู้สมัครเห็นคำตอบตามคำถาม (ไฟล์เปิดจากช่องไฟล์แนบเดิม)
    expect(applyExtraLines({ box: r.answers })).toEqual([
      { label: 'มหาวิทยาลัย', value: 'จุฬาฯ' },
      { label: 'ชั้นปี', value: 'ปี 4' },
      { label: 'ทักษะ', value: 'Excel' },
      { label: 'เกรดเฉลี่ย', value: '3.25' },
      { label: 'เริ่มงานได้', value: '2026-12-01' },
    ]);
    expect(boxAnswerLines(null)).toEqual([]);
  });
});

describe('ฟอร์มกล่อง — ต่อสายครบ', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('migration 203 เพิ่มคอลัมน์อย่างเดียว ค่าเริ่ม = ไม่มีคำถาม + AI โทรตามเดิม', () => {
    const sql = read('migrations/203_box_form_questions.sql');
    expect(sql).toContain("set lock_timeout = '5s'");
    expect(sql).toContain("add column if not exists form_questions jsonb not null default '[]'::jsonb");
    expect(sql).toContain('add column if not exists no_ai_call boolean not null default false');
    expect(sql).not.toMatch(/\b(drop|delete|update)\b/i);
  });

  it('หน้าสมัครได้คำถามของกล่อง · ข้อบังคับกันที่ server · กล่องไม่ให้ AI โทร = ไม่เข้าคิว', () => {
    const link = read('api/_handlers/public/apply-link.ts');
    expect(link).toContain('boxQuestions,');
    // หน้าลิงก์ต้องส่งคำถามต่อให้ฟอร์ม (ขึ้นเว็บรอบแรกลืม — คำถามไม่ขึ้น)
    expect(read('src/pages/public/PublicPostingApplyPage.tsx')).toContain('boxQuestions: Array.isArray(info.boxQuestions) ? info.boxQuestions : [],');
    expect(link).toMatch(/attachDocuments:\s*boxQuestions\.length > 0\s*\?\s*!!fileQ/);
    const apply = read('api/_handlers/public/apply.ts');
    expect(apply).toContain("return sendError(res, 400, 'Bad request', `กรุณาตอบ: ${r.missing.join(', ')}`)");
    expect(apply).toContain('const noAi = box?.noAiCall === true || (await noAiCallOfPosting(v.postingId));');
    expect(read('api/_lib/applyForms.ts')).toMatch(/nk_k\.code = nk_p\.standalone_kind .* nk_k\.no_ai_call/s);
  });

  it('ตั้งค่าบอร์ด › ประเภทกล่อง มีปุ่ม "ฟอร์ม" (ฝังในป๊อปเดียว ไม่ซ้อน Dialog) · Gen link ไม่มีตัวเลือกฟอร์มแล้ว', () => {
    const mgr = read('src/components/jobs/PostingKindManagerDialog.tsx');
    expect(mgr).toContain('<BoxFormEditor');
    expect(read('src/components/jobs/BoxFormEditor.tsx')).not.toMatch(/<Dialog\b/);
    const gen = read('src/components/jobs/GenApplyLinkDialog.tsx');
    expect(gen).not.toContain('genlink-form');
    expect(gen).not.toContain('useApplyForms');
  });
});

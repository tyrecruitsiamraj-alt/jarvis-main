/**
 * สายหลุดกลางสัมภาษณ์หลังตอบ ≥ 3 ข้อ → โทรกลับเองภายใน 2 ชม. (เจ้าของ 2 ธ.ค. 2569 Choice "ทำ")
 * รูปข้อมูลจริงจาก Lumos (สาย fc05128a… 30 พ.ย. 15:33 ended_reason candidate_disconnected · บท 12 ข้อ)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answeredQuestionCount, dropCallbackAt, isDropAfterAnswers } from '../../api/_lib/lumosInterviewOutcome';

const QUESTIONS = [
  'สวัสดีค่ะติดต่อจากบริษัทสยามราชธานีนะคะ คุณศุภชัย สมัครงานตำแหน่งพนักงานขับรถ ตอนนี้ยังสนใจงานนี้อยู่ไหมคะ',
  'ขอทราบเพศค่ะ เป็นเพศชายหรือหญิงคะ',
  'งานนี้รับอายุ 23 ถึง 52 ปี ตอนนี้อายุเท่าไหร่คะ',
  'ถ้าได้งานนี้ สะดวกเริ่มงานได้วันไหนคะ',
  'ตอนนี้พักอยู่ที่ไหนคะ อำเภออะไร จังหวัดอะไรคะ',
];
const turn = (role: 'agent' | 'candidate', text: string) => ({ role, text });
const result = (answers: number, ended = 'candidate_disconnected') => {
  const tr = [turn('agent', 'สวัสดีค่ะ คุณศุภชัย ใช่ไหมคะ'), turn('candidate', 'ครับ ฮัลโหล')];
  for (let i = 1; i <= answers; i += 1) tr.push(turn('agent', `ขอบคุณค่ะ ${QUESTIONS[i]}`), turn('candidate', 'ครับ'));
  return { ended_reason: ended, questions: QUESTIONS, transcript: tr };
};

describe('นับข้อที่ตอบจากบทสนทนา', () => {
  it('ข้อทักทายไม่นับ · ถามแล้วมีคำตอบตามมา = นับ', () => {
    expect(answeredQuestionCount(result(0))).toBe(0);
    expect(answeredQuestionCount(result(3))).toBe(3);
    expect(answeredQuestionCount({})).toBe(0);
  });
  it('หลุดหลังตอบ ≥ 3 ข้อ เฉพาะเหตุ หลุด/เงียบ · ขอคุยคน (wants_human) ไม่นับ', () => {
    expect(isDropAfterAnswers(result(3))).toBe(true);
    expect(isDropAfterAnswers(result(2))).toBe(false);
    expect(isDropAfterAnswers(result(4, 'idle_timeout'))).toBe(true);
    expect(isDropAfterAnswers(result(4, 'wants_human'))).toBe(false);
    expect(isDropAfterAnswers(result(4, 'assistant_closing_no_tool'))).toBe(false);
  });
});

describe('เวลาโทรกลับ 09:00–19:00 กรุงเทพ', () => {
  const at = (iso: string) => dropCallbackAt(new Date(iso)).toISOString();
  it('หลุด 15:33 → 16:33 วันเดียวกัน', () => expect(at('2026-11-30T08:33:00Z')).toBe('2026-11-30T09:33:00.000Z'));
  it('หลุด 18:30 → 09:00 พรุ่งนี้ (บวก 1 ชม. เลย 19:00)', () => expect(at('2026-11-30T11:30:00Z')).toBe('2026-12-01T02:00:00.000Z'));
  it('หลุด 07:30 → 09:00 วันเดียวกัน', () => expect(at('2026-11-30T00:30:00Z')).toBe('2026-11-30T02:00:00.000Z'));
});

describe('ต่อเข้ากับตัวตามงาน', () => {
  it('เฉพาะสายสัมภาษณ์ · ไม่ใช่จับคู่งาน · ยังไม่ครบเพดาน → retry', () => {
    const src = readFileSync('api/_lib/callFollowup.ts', 'utf8');
    expect(src).toContain("row.channel === 'interview' &&");
    expect(src).toContain('row.match_rank == null &&');
    expect(src).toContain('isDropAfterAnswers(input.result)');
    expect(src).toContain('< DROP_CALLBACK_MAX_ATTEMPTS;');
    expect(src).toContain("nextAttemptAt: dropCallbackAt(policyNow).toISOString()");
  });
});

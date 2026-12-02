/**
 * โทรต่อจากข้อที่ค้าง (เจ้าของ 2 ธ.ค. 2569 "ครั้งก่อนสายหลุดไประหว่างคุย ขอคุยต่ออีกประมาณ 2 นาทีนะคะ" · ไม่ถามข้อที่ตอบแล้วซ้ำ)
 * + ตัวส่งซ้ำไม่ปิดนัดโทรกลับสายหลุด/รอบโทรต่อ/ส่ง AI ใหม่ของสายเงียบ ด้วยเพดาน "โทร 1 ครั้ง"
 * รูปผลจริงของ Lumos: questions + transcript (role agent/candidate) + ended_reason
 */
import { describe, expect, it } from 'vitest';
import {
  buildResumeQuestions,
  lastAnsweredQuestionIndex,
  RESUME_OPENING,
  RESUME_SCRIPT_KEY,
  resumePayloadOf,
} from '../../api/_lib/lumosInterviewOutcome';
import { retryCapOf } from '../../api/_lib/lumosPushRetryWorker';
import { answeredOverHalf, isLiveQueueRow } from '../../api/_lib/interviewRestart';
import { inCallWindow } from '../../api/_handlers/interview-restart';

const QUESTIONS = [
  'เห็นประวัติคุณต้นกล้า เมฆสงค์ บนเว็บ JobThai ค่ะ ตอนนี้มีงานตำแหน่งช่างยนต์ ที่ TDEM สนใจงานนี้ไหมคะ',
  'ขอทราบเพศค่ะ เป็นผู้ชายหรือผู้หญิงคะ',
  'งานนี้รับอายุ 20 ถึง 40 ปี ตอนนี้อายุเท่าไหร่คะ',
  'ถ้าได้งานนี้ สะดวกเริ่มงานได้วันไหนคะ',
  'ตอนนี้พักอยู่ที่ไหนคะ อำเภออะไร จังหวัดอะไรคะ',
  'งานนี้ปฏิบัติงานที่ ตำบลบ้านระกาศ อำเภอบางบ่อ จังหวัดสมุทรปราการ ค่ะ',
  'ถ้ายังไม่สนใจงานนี้ ไม่เป็นไรค่ะ ขอบคุณที่สละเวลาค่ะ',
];
const turn = (role: 'agent' | 'candidate', text: string) => ({ role, text });
const result = (answers: number) => {
  const tr = [turn('agent', QUESTIONS[0]), turn('candidate', 'สนใจครับ')];
  for (let i = 1; i <= answers; i += 1) tr.push(turn('agent', `ขอบคุณค่ะ ${QUESTIONS[i]}`), turn('candidate', 'ครับ'));
  return { ended_reason: 'candidate_disconnected', questions: QUESTIONS, transcript: tr };
};
const payload = { phone: '+66800000000', candidate_name: 'นายต้นกล้า เมฆสงค์', questions: QUESTIONS, client_interview_id: 'siamraj-sql:X::app-1::interview' };

describe('บทโทรต่อจากข้อที่ค้าง', () => {
  it('ข้อสุดท้ายที่ตอบ = ลำดับในบท · ไม่ตอบเลย = 0', () => {
    expect(lastAnsweredQuestionIndex(result(0))).toBe(0);
    expect(lastAnsweredQuestionIndex(result(3))).toBe(3);
  });
  it('เปิดสายด้วยคำของเจ้าของ (ทักชื่อ ไม่มีคำนำหน้า) แล้วถามต่อจากข้อถัดไป ไม่ถามข้อที่ตอบแล้ว', () => {
    const qs = buildResumeQuestions({ result: result(3), candidateName: 'ต้นกล้า เมฆสงค์' })!;
    expect(qs[0]).toBe(`คุณต้นกล้า เมฆสงค์ คะ ${RESUME_OPENING}`);
    expect(qs.slice(1)).toEqual(QUESTIONS.slice(4));
    expect(qs.some((q) => q.includes('อายุเท่าไหร่'))).toBe(false);
  });
  it('ตอบครบทุกข้อแล้ว = เหลือข้อปิดท้าย · ไม่ตอบเลย = เริ่มข้อ 2 (ไม่ทักถามสนใจซ้ำ)', () => {
    expect(buildResumeQuestions({ result: result(6), candidateName: 'ก' })!.slice(1)).toEqual([QUESTIONS[6]]);
    expect(buildResumeQuestions({ result: result(0), candidateName: 'ก' })!.slice(1)).toEqual(QUESTIONS.slice(1));
  });
  it('ผลไม่มีบท = ใช้บทในคิว · ไม่มีบทเลย = null', () => {
    const r = { ...result(2), questions: undefined };
    expect(buildResumeQuestions({ result: r, questions: QUESTIONS, candidateName: '' })![0]).toBe(RESUME_OPENING);
    expect(buildResumeQuestions({ result: {}, questions: [] })).toBeNull();
  });
  it('payload เปลี่ยนแค่ questions · ชื่อตัดคำนำหน้า', () => {
    const p = resumePayloadOf(payload, result(2))!;
    expect(p.phone).toBe(payload.phone);
    expect(p.client_interview_id).toBe(payload.client_interview_id);
    expect((p.questions as string[])[0].startsWith('คุณต้นกล้า เมฆสงค์ คะ')).toBe(true);
    expect(resumePayloadOf(null, result(2))).toBeNull();
  });
  it('ตอบเกินครึ่งโทรก่อน (6 ข้อไม่นับทัก: 4 ข้อ = เกิน · 3 ข้อ = ไม่เกิน)', () => {
    expect(answeredOverHalf(result(4))).toBe(true);
    expect(answeredOverHalf(result(3))).toBe(false);
  });
});

describe('ตัวส่งซ้ำไม่ปิดสายที่ต้องโทรกลับด้วยเพดาน "โทร 1 ครั้ง"', () => {
  it('โทรซ้ำคนไม่รับสาย = เพดานหน้าตั้งค่า', () => {
    expect(retryCapOf({ channel: 'interview', last_outcome: 'no_answer' }, 1)).toBe(1);
  });
  it('โทรกลับสายหลุด (unresponsive) = เพดานของตัวเอง 3 · รอบโทรต่อ/ส่ง AI ใหม่ของสายเงียบ = ไม่มีเพดาน', () => {
    expect(retryCapOf({ channel: 'interview', last_outcome: 'unresponsive' }, 1)).toBe(3);
    expect(retryCapOf({ channel: 'interview', last_outcome: 'unresponsive', script_key: RESUME_SCRIPT_KEY }, 1)).toBe(Infinity);
    expect(retryCapOf({ channel: 'interview', last_outcome: 'no_answer', push_state: 'push_gave_up' }, 1)).toBe(Infinity);
    expect(retryCapOf({ channel: 'reminder', last_outcome: 'unresponsive' }, 1)).toBe(1);
  });
});

describe('สายที่รอผลจริง vs แถวที่ระบบปิดแล้วแต่สถานะค้าง', () => {
  it('ปิดแล้ว / ให้คนตาม / มีผลแล้ว = ไม่ใช่รอผล', () => {
    expect(isLiveQueueRow({ status: 'pending', result: null, followup_state: null, push_state: 'pushed' })).toBe(true);
    expect(isLiveQueueRow({ status: 'pending', result: null, followup_state: 'retry_scheduled', push_state: 'pushed' })).toBe(true);
    expect(isLiveQueueRow({ status: 'pending', result: null, followup_state: 'closed', push_state: 'pushed' })).toBe(false);
    expect(isLiveQueueRow({ status: 'pending', result: null, followup_state: 'needs_human', push_state: 'push_gave_up' })).toBe(false);
    expect(isLiveQueueRow({ status: 'failed', result: { outcome: 'busy' }, followup_state: 'closed', push_state: 'pushed' })).toBe(false);
  });
});

describe('ช่วงเวลาโทร 09:00–19:00 (กรุงเทพ)', () => {
  it('09:00 ได้ · 18:59 ได้ · 19:00 ไม่ได้ · 08:59 ไม่ได้', () => {
    expect(inCallWindow(new Date('2026-12-03T09:00:00+07:00'))).toBe(true);
    expect(inCallWindow(new Date('2026-12-03T18:59:00+07:00'))).toBe(true);
    expect(inCallWindow(new Date('2026-12-03T19:00:00+07:00'))).toBe(false);
    expect(inCallWindow(new Date('2026-12-03T08:59:00+07:00'))).toBe(false);
  });
});

import { nextMorningBangkok } from '../../api/_lib/lumosDispatch';
import { aiQueueStatusOf } from '../../src/lib/applicantAiQueueStatus';

describe('เพดานวันละ 2 ครั้ง — ครบแล้วเลื่อนเป็น 09:00 วันถัดไป และขึ้น "รอ AI โทร"', () => {
  it('09:00 วันถัดไป (เวลากรุงเทพ) ทั้งตอนเช้าและตอนดึก', () => {
    expect(nextMorningBangkok(new Date('2026-12-02T19:30:00+07:00')).toISOString()).toBe('2026-12-03T02:00:00.000Z');
    expect(nextMorningBangkok(new Date('2026-12-02T00:30:00+07:00')).toISOString()).toBe('2026-12-03T02:00:00.000Z');
  });
  it('เข้าคิวแล้วยังไม่ส่ง นัดพรุ่งนี้ = รอ AI โทร พร้อมเวลา', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const s = aiQueueStatusOf({ last_call_status: 'pending', last_call_next_at: '2026-12-03T02:00:00Z', last_call_sent_at: null }, now)!;
    expect(s.kind).toBe('waiting');
    expect(s.label).toBe('รอ AI โทร');
    expect(s.sub).toMatch(/^โทร /);
  });
});

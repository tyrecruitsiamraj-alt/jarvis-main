/**
 * สาย "คุยจบ" ที่ Lumos บอกผลว่าไม่สนใจ/ยังไม่ตัดสินใจ ต้องไม่เป็นสนใจ (เจ้าของ 2 ธ.ค. 2569 Choice "ใช้ผลที่ Lumos บอก")
 * ข้อมูลจริงตั้งแต่ 1 พ.ย.: completed + not_interested 79 สาย · completed + undecided 49 สาย ไปอยู่กล่องสนใจ
 */
import { describe, expect, it } from 'vitest';
import { interviewVerdictOf, normalizeInterviewOutcome } from '../../api/_lib/lumosInterviewOutcome';

describe('completed + interview_outcome_status', () => {
  it('ไม่สนใจ = declined · ยังไม่ตัดสินใจ = unresponsive (คุยแล้วไม่ได้คำตอบ) · สนใจ/ไม่มีค่า = confirmed ตามเดิม', () => {
    expect(normalizeInterviewOutcome('completed', { ended_reason: 'assistant_closing_no_tool', interview_outcome_status: 'not_interested' })).toBe('declined');
    expect(normalizeInterviewOutcome('completed', { interview_outcome_status: 'undecided' })).toBe('unresponsive');
    expect(normalizeInterviewOutcome('completed', { interview_outcome_status: 'interested' })).toBe('confirmed');
    expect(normalizeInterviewOutcome('completed', {})).toBe('confirmed');
    expect(normalizeInterviewOutcome('completed')).toBe('confirmed');
  });
  it('ผลอื่นไม่ถูกแตะ', () => {
    expect(normalizeInterviewOutcome('declined', { interview_outcome_status: 'not_interested' })).toBe('declined');
    expect(normalizeInterviewOutcome('unresponsive', { interview_outcome_status: 'interested' })).toBe('unresponsive');
    expect(interviewVerdictOf({ interview_outcome_status: 'recording_consent_denied' })).toBeNull();
  });
});

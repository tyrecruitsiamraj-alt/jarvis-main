/**
 * ตรวจคำที่ AI จะพูดก่อนเข้าคิว (8 ธ.ค. 2569 · ไฟล์ Script_mismatch_Nov69 จาก AI Recruit)
 * ชื่อ/เบอร์ในไฟล์นี้เป็นข้อมูลสมมติ
 */
import { describe, expect, it } from 'vitest';
import { spokenLines, spokenScriptProblem } from '../../api/_lib/spokenScriptCheck';
import { AI_BLOCK_REASON, aiBlockBoxOf } from '@/lib/aiBlockReasons';

const interview = (name: string, questions: string[]) => ({
  client_candidate_id: 'app-900001',
  client_interview_id: 'app-900001::OPL6900001',
  candidate_name: name,
  phone: '+66900000000',
  position: 'พนักงานขับรถ',
  scheduled_at: '2026-12-08T03:00:00.000Z',
  questions,
  type: 'screening',
  language: 'th',
  tone: 'friendly',
});
const reminder = (name: string, message: string) => ({
  client_contact_id: 'follow-900001',
  recipient_name: name,
  recipient_phone: '+66900000000',
  title: 'ติดตามเริ่มงาน',
  language: 'th',
  tone: 'friendly',
  steps: [{ type: 'remind', message, scheduled_at: '2026-12-08T03:00:00.000Z' }],
});

describe('spokenScriptProblem', () => {
  it('บทปกติผ่าน', () => {
    expect(spokenScriptProblem(interview('นายทดสอบ ระบบ', ['คุณทดสอบ ระบบ ติดต่อจากสยามราชธานีนะคะ']))).toBeNull();
  });

  it('วงเล็บไม่ครบคู่ (เคสจริง พ.ย. "คุณชื่อผู้รับ}") = ไม่ส่ง', () => {
    const why = spokenScriptProblem(interview('ทดสอบ', ['คุณชื่อผู้รับ}ติดต่อจากสยามราชธานีนะคะ']));
    expect(why).toContain('{ }');
    expect(why).toContain('ชื่อผู้รับ}');
  });

  it('ตัวแปรไม่ถูกแทนค่า {ตำแหน่ง} = ไม่ส่ง', () => {
    expect(spokenScriptProblem(interview('ทดสอบ', ['สนใจงาน {ตำแหน่ง} ไหมคะ']))).toContain('{ }');
  });

  it('"คุณคุณ" จากบทที่พิมพ์ คุณ{ชื่อผู้รับ} = ไม่ส่ง', () => {
    expect(spokenScriptProblem(interview('นางสาวทดสอบ', ['สวัสดีค่ะ คุณคุณทดสอบ ติดต่อจากสยามราชธานี']))).toContain('คุณคุณ');
  });

  it('ชื่อจริงขึ้นต้นด้วย "คุณ" (คุณากร) พูด "คุณคุณากร" ได้ ไม่ตัดชื่อ', () => {
    expect(spokenScriptProblem(interview('นายคุณากร ทดสอบ', ['สวัสดีค่ะ คุณคุณากร ทดสอบ ติดต่อจากสยามราชธานี']))).toBeNull();
  });

  it('ชื่อขึ้นต้นด้วยคุณ แต่บทยังซ้อนคุณที่อื่น = ไม่ส่ง', () => {
    expect(spokenScriptProblem(interview('คุณากร', ['คุณคุณากร ค่ะ', 'ฝากบอกคุณคุณแม่ด้วยค่ะ']))).toContain('คุณคุณ');
  });

  it('"ขอบคุณคุณทดสอบ" ไม่ใช่คำซ้อน', () => {
    expect(spokenScriptProblem(interview('ทดสอบ', ['ขอบคุณคุณทดสอบมากค่ะ']))).toBeNull();
  });

  it('งานติดตาม (steps[].message) ตรวจด้วย', () => {
    expect(spokenLines(reminder('ทดสอบ', 'สวัสดีค่ะ'))).toEqual(['สวัสดีค่ะ']);
    expect(spokenScriptProblem(reminder('ทดสอบ', 'สวัสดีค่ะ คุณ{ชื่อผู้รับ} วันนี้เริ่มงานไหมคะ'))).toContain('{ }');
  });

  it('payload แปลก ๆ ไม่ทำให้ล้ม', () => {
    expect(spokenScriptProblem(null)).toBeNull();
    expect(spokenScriptProblem({ questions: 'x' })).toBeNull();
  });
});

describe('เหตุ "บทพูดมีคำผิด"', () => {
  it('ไม่ชนต้นข้อความของเหตุอื่น (กล่องเดิมไม่เปลี่ยน)', () => {
    const lead = AI_BLOCK_REASON.badScript.split(' — ')[0];
    for (const [k, v] of Object.entries(AI_BLOCK_REASON)) {
      if (k !== 'badScript') expect(v.startsWith(lead)).toBe(false);
    }
    expect(aiBlockBoxOf(AI_BLOCK_REASON.badScript)).toBe('ready');
  });
});

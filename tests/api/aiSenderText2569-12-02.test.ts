/** "ส่ง AI โดย …" (เจ้าของ 2 ธ.ค. 2569 Choice "ไม่กัน แต่บอกว่า AI ส่งโดยใคร") */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiSenderText } from '../../src/lib/recruitRm';

describe('ส่ง AI โดยใคร', () => {
  it('คนกด = ชื่อเล่น · ระบบส่งเอง = ระบบ · ยังไม่เคยส่ง = ไม่ขึ้น', () => {
    expect(aiSenderText({ call_choice: 'ai', call_choice_by_name: 'อ้น', call_choice_at: '2026-12-02T03:59:30Z', last_call_sent_at: '2026-12-02T04:00:00Z' })).toBe('ส่ง AI โดย อ้น');
    // กดแล้วระบบข้าม (สายล่าสุดเก่ากว่าเวลากด) = ไม่ขึ้นชื่อคนกด (เที่ยง 2 ธ.ค. 2569 บั๊กข้าม 2,302 คน)
    expect(aiSenderText({ call_choice: 'ai', call_choice_by_name: 'เจมส์', call_choice_at: '2026-12-02T05:03:00Z', last_call_sent_at: '2026-11-29T07:15:00Z' })).toBeNull();
    expect(aiSenderText({ call_choice: 'ai', call_choice_by_name: 'เจมส์', call_choice_at: '2026-12-02T05:03:00Z', last_call_sent_at: null })).toBeNull();
    expect(aiSenderText({ call_choice: 'ai', call_choice_by_name: undefined, last_call_sent_at: null })).toBe('ส่ง AI โดย ระบบ');
    expect(aiSenderText({ call_choice: undefined, call_choice_by_name: undefined, last_call_sent_at: '2026-12-02T04:00:00Z' })).toBe('ส่ง AI โดย ระบบ');
    expect(aiSenderText({ call_choice: 'manual', call_choice_by_name: 'อ้น', last_call_sent_at: null })).toBeNull();
  });
  it('server แปลงอีเมลคนกดเป็นชื่อเล่นในรายชื่อ · ตารางขึ้นบรรทัดใต้คำตอบกับ AI', () => {
    expect(readFileSync('api/_handlers/job-applications.ts', 'utf8')).toContain('${CALL_CHOICE_BY_SQL},');
    expect(readFileSync('src/components/recruit-rm/RmTable.tsx', 'utf8')).toContain('data-testid="ai-sent-by"');
  });
});

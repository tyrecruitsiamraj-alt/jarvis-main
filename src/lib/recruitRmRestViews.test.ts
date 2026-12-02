import { describe, expect, it } from 'vitest';
import { isInRmListView, RM_LIST_VIEWS_SHOWN, rmListViewFromParam, rmShownViewOf } from '@/lib/recruitRm';
import type { PublicApplication } from '@/lib/publicApplicationsApi';

/**
 * 14 ต.ค. 2569 เจ้าของ: "397 แบ่งเป็น สนใจ … หายไปไหน 146" → ทุกคนต้องมีชิป
 * 3 พ.ย. 2569 เจ้าของ "Status มันเยอะไป" → 7 ชิป แล้ว "ไม่ได้ส่ง AI 744 แยก iRecruit ไม่ผูกใบขอ ออกมา" → 9 ชิป
 * 🔴 ทุกชิป (ยกเว้น "ทั้งหมด") ไม่ทับกัน รวมกัน = ทั้งหมด
 */
const row = (x: Partial<PublicApplication>) => ({ id: 'a', status: 'new', job_id: 'siamraj-sql:X', ...x }) as PublicApplication;
const FUTURE = new Date(Date.now() + 86_400_000).toISOString();
const CASES: Array<[Partial<PublicApplication>, string]> = [
  [{ last_call_outcome: 'confirmed', last_call_at: '2026-10-13T01:00:00Z' }, 'interested'],
  [{ last_call_outcome: 'declined', last_call_at: '2026-10-13T01:00:00Z' }, 'declined'],
  [{ age: 60 }, 'over_age'],
  [{ irecruit_dup_at: '2026-10-10T00:00:00Z' }, 'irecruit_dup'],
  [{ last_call_status: 'pending', last_call_followup: 'needs_human', last_call_attempts: 2, last_call_prev_outcome: 'no_answer' }, 'no_pickup'],
  // ไม่รับสายครบ 3 ครั้ง = กล่องของตัวเอง (เจ้าของ 2 ธ.ค. 2569)
  [{ last_call_status: 'pending', last_call_followup: 'needs_human', last_call_attempts: 3, last_call_prev_outcome: 'no_answer' }, 'no_pickup_3'],
  [{ last_call_status: 'failed', last_call_followup: 'needs_human', last_call_outcome: 'no_answer', ai_answer: { micro: 'no_pickup', at: null } }, 'no_pickup'],
  [{ last_call_status: 'pending', last_call_followup: 'retry_scheduled', last_call_attempts: 2, last_call_prev_outcome: 'busy', last_call_next_at: FUTURE }, 'ai_waiting'],
  [{}, 'ready'],
  [{ job_id: undefined }, 'no_job'],
  [{ phone_callable: false }, 'bad_data'],
  // 20 ต.ค. 2569: ดึงจาก iRecruit ยังไม่มีใครส่ง AI = กล่อง iRecruit แยกจาก "ยังไม่ส่ง AI"
  [{ created_by_name: 'iRecruit', job_id: undefined }, 'irecruit_pull'],
  [{ created_by_name: 'สมชาย', job_id: undefined }, 'no_job'],
  // ซ้ำ iRecruit แล้วกดส่ง AI จนตอบสนใจ = อยู่ "สนใจ" กล่องเดียว (เดิมอยู่สองกล่อง)
  [{ irecruit_dup_at: '2026-10-10T00:00:00Z', last_call_outcome: 'confirmed', last_call_at: '2026-10-13T01:00:00Z' }, 'interested'],
  [{ age: 60, irecruit_dup_at: '2026-10-10T00:00:00Z' }, 'over_age'],
  [{ last_call_status: 'cancelled' }, 'ai_cancelled'],
  // 27 ต.ค. 2569 เจ้าของ (คำสั่งล่าสุด): ไม่รับสายอยู่รอติดต่อซ้ำ · ครบ 3 ครั้ง = ไม่รับสาย (ไม่ใช่ไม่สนใจ)
  [{ last_call_status: 'failed', last_call_followup: 'needs_human', last_call_outcome: 'unresponsive', last_call_attempts: 2, last_call_at: '2026-10-27T05:00:00Z' }, 'no_pickup'],
  // เลยนัดโทรซ้ำแล้วยังไม่มีผล = ยังอยู่รอติดต่อซ้ำ (เดิมไป AI ไม่ได้ผล)
  [{ last_call_status: 'pending', last_call_followup: 'retry_scheduled', last_call_attempts: 2, last_call_prev_outcome: 'no_answer', last_call_next_at: '2026-10-01T05:00:00Z' }, 'ai_waiting'],
  // ส่ง AI แล้วรอสายแรก = รอโทร (เดิมปนในยังไม่ส่ง AI)
  [{ last_call_status: 'pending', last_call_attempts: 1, last_call_sent_at: new Date().toISOString() }, 'ai_waiting'],
  // กด "ส่ง AI ใหม่" (สายเดิมเงียบ) = รอโทรทันที ไม่ค้างใน AI ไม่ได้ผล (27 ต.ค. 2569 "พอกดส่งแล้วมันไม่หาย")
  [{ last_call_status: 'pending', last_call_attempts: 1, last_call_followup: 'retry_scheduled', last_call_push_state: 'push_gave_up', last_call_sent_at: '2026-10-25T03:00:00Z', last_call_next_at: new Date().toISOString() }, 'ai_waiting'],
  // คุยแล้วแต่ไม่ได้คำตอบ ≠ ไม่รับสาย (27 ต.ค. 2569 Choice แยกกลุ่ม)
  [{ last_call_status: 'completed', last_call_outcome: 'completed', ai_answer: { micro: 'talked_unclear', at: null } }, 'ai_talked'],
];

describe('ชิปแท็บผู้สมัคร แบ่งครบไม่ทับกัน', () => {
  it.each(CASES)('%o → %s', (x, expected) => {
    const r = row(x);
    const hits = RM_LIST_VIEWS_SHOWN.filter((v) => v !== 'all' && isInRmListView(r, v));
    expect(hits).toEqual([expected]);
  });

  it('AI โทรครบแล้วยังไม่ได้คำตอบ (needs_human) = ไปตามผล ไม่ค้างในรอโทร · คุยแล้วไม่ชัด = คุยแล้วไม่ได้คำตอบ', () => {
    expect(rmShownViewOf(row({ last_call_status: 'pending', last_call_followup: 'needs_human', last_call_attempts: 3, ai_answer: { micro: 'talked_unclear', at: null } }))).toBe('ai_talked');
  });
  it('ลิงก์เก่า ?list=<ชิปที่ถูกยุบ> แปลงเป็นชิปที่รวมมัน · collect/ไม่รู้จัก = null', () => {
    expect(rmListViewFromParam('ai_at_risk')).toBe('ai_waiting');
    expect(rmListViewFromParam('retry_wait')).toBe('ai_waiting');
    expect(rmListViewFromParam('over_age')).toBe('over_age');
    expect(rmListViewFromParam('irecruit_pull')).toBe('irecruit_pull');
    expect(rmListViewFromParam('no_pickup')).toBe('no_pickup');
    // ลิงก์เก่า "ไม่ได้ส่ง AI" (ถอด 26 พ.ย. 2569) → พร้อมส่ง AI
    expect(rmListViewFromParam('not_sent')).toBe('ready');
    expect(rmListViewFromParam('collect')).toBeNull();
    expect(rmListViewFromParam('xx')).toBeNull();
    // ชิปเดิมยังถามได้ (ตัวนับเก่า) = คำตอบเดียวกับชิปที่รวมมัน
    expect(isInRmListView(row({ age: 60 }), 'over_age')).toBe(true);
  });
});

describe('ทำไมยังไม่ส่ง AI (27 ต.ค. 2569)', () => {
  it('บอกเหตุผลจากช่องบนแถว', async () => {
    const { aiAnswerTextOf, notSentReasonOf } = await import('@/lib/applicantAiAnswerText');
    expect(notSentReasonOf(row({ claimed_by_name: 'แป๋ม' }))).toBe('เก็บไปโทรเอง · แป๋ม');
    expect(notSentReasonOf(row({ job_id: undefined }))).toBe('ไม่ผูกใบขอ');
    expect(notSentReasonOf(row({ created_by_name: 'narissara.p@siamraj.com' }))).toBe('เพิ่มเอง/นำเข้า ยังไม่กดส่ง AI');
    expect(notSentReasonOf(row({}))).toBe('ส่ง AI ไม่สำเร็จตอนกรอก · กดส่ง AI ได้');
    expect(notSentReasonOf(row({ age: 60 }))).toBe('อายุ 58 ปีขึ้นไป AI ไม่โทร');
    expect(aiAnswerTextOf(row({ job_id: undefined }))).toMatchObject({ kind: 'not_sent', reason: 'ไม่ผูกใบขอ' });
  });
  it('ลำดับบนจอตามที่เจ้าของสั่ง', () => {
    // 25 พ.ย. 2569 กล่องอายุเกินแยกออกมาต่อจากไม่ได้ส่ง AI
    // 26 พ.ย. 2569 "ไม่ได้ส่ง AI" แยกเป็นกล่องตามเรื่อง · เรียง กดส่ง AI ได้ → รอผล/รอคนตาม → ติดเรื่อง
    expect(RM_LIST_VIEWS_SHOWN).toEqual([
      'all',
      'ready', 'request_closed', 'no_job', 'irecruit_pull', 'irecruit_dup', 'ai_cancelled',
      'ai_waiting', 'interested', 'no_pickup', 'no_pickup_3', 'ai_talked', 'appt_failed', 'offered_recently', 'kept',
      'no_income', 'bad_data', 'no_name', 'phone_paused', 'over_age', 'declined_job', 'employed', 'declined',
    ]);
  });
});

describe('โทรครบแล้ว (27 ต.ค. 2569 "บอกหน่อยว่าโทรครบ 3 ครั้งแล้ว")', () => {
  it('คิวปิดเพราะไม่มีคนรับ = บอกจำนวนครั้ง · อย่างอื่นไม่บอก', async () => {
    const { aiCallsDoneText } = await import('@/lib/applicantAiAnswerText');
    expect(aiCallsDoneText(row({ last_call_status: 'failed', last_call_followup: 'needs_human', last_call_outcome: 'busy', last_call_attempts: 3 }))).toBe('โทรครบ 3 ครั้งแล้ว');
    expect(aiCallsDoneText(row({ last_call_status: 'failed', last_call_followup: 'needs_human', last_call_outcome: 'wrong_person', last_call_attempts: 1 }))).toBeNull();
    expect(aiCallsDoneText(row({ last_call_status: 'pending', last_call_followup: 'retry_scheduled', last_call_attempts: 2 }))).toBeNull();
  });
});

describe('บรรทัดบนแถว = ชื่อชิป + ข้อเท็จจริง (3 พ.ย. 2569 "แก้ให้ตรง Slot มัน")', () => {
  it('ทุกเคสในตาราง: หัวข้อแถวตรงกับชิปที่อยู่', async () => {
    const { rmRowStatusOf } = await import('@/lib/applicantAiAnswerText');
    const TITLE: Record<string, string> = {
      ai_waiting: 'รอ AI โทร', no_pickup: 'ไม่รับสาย', no_pickup_3: 'ไม่รับสาย 3 ครั้ง', interested: 'สนใจ', declined: 'ไม่สนใจ',
      ai_talked: 'คุยแล้วไม่ได้คำตอบ', ready: 'พร้อมส่ง AI', irecruit_dup: 'ซ้ำ iRecruit', bad_data: 'เบอร์โทรผิด', ai_cancelled: 'ยกเลิกสาย AI',
      over_age: 'อายุเกิน', irecruit_pull: 'iRecruit', no_job: 'ไม่ผูกใบขอ',
    };
    for (const [x, expected] of CASES) {
      const st = rmRowStatusOf(row(x));
      expect(st.view).toBe(expected);
      expect(st.title.startsWith(TITLE[expected])).toBe(true);
    }
  });
  it('บรรทัดล่างบอกข้อเท็จจริง', async () => {
    const { rmRowStatusOf } = await import('@/lib/applicantAiAnswerText');
    expect(rmRowStatusOf(row({ age: 60 })).title).toBe('อายุเกิน');
    expect(rmRowStatusOf(row({ age: 60 })).detail).toBe('60 ปี · อายุ 58 ปีขึ้นไป AI ไม่โทร');
    expect(rmRowStatusOf(row({ last_call_status: 'failed', last_call_followup: 'needs_human', last_call_outcome: 'busy', last_call_attempts: 3, ai_answer: { micro: 'no_pickup', at: null } })).detail).toMatch(/^AI โทร 3 ครั้ง · ล่าสุด สายไม่ว่าง/);
    expect(rmRowStatusOf(row({ last_call_status: 'pending', last_call_followup: 'retry_scheduled', last_call_attempts: 2, last_call_prev_outcome: 'no_answer', last_call_next_at: FUTURE })).detail).toMatch(/^โทรแล้ว 1 ครั้ง ไม่รับสาย · โทรซ้ำ /);
    expect(rmRowStatusOf(row({ last_call_status: 'completed', ai_answer: { micro: 'picked_silent', at: null } })).detail).toBe('รับสายแต่ไม่พูด');
    // โทรซ้ำที่ส่งถึง Lumos แล้ว = รอคิว ไม่ใช่เลยเวลา (3 พ.ย. 2569 "นัดโทรซ้ำ … ยังไม่มีผล คือไร")
    expect(
      rmRowStatusOf(row({ last_call_status: 'pending', last_call_attempts: 2, last_call_prev_outcome: 'unresponsive', last_call_next_at: '2026-11-03T08:11:00Z', last_call_push_state: 'pushed', last_call_sent_at: '2026-11-03T08:11:30Z', last_call_queue_ahead: 120 })).detail,
    ).toBe('โทรแล้ว 1 ครั้ง รับแต่ไม่ตอบ · ส่งโทรซ้ำ 3 พ.ย. 15:11 · คิวก่อนหน้า 120 คน');
    expect(rmRowStatusOf(row({ job_id: undefined })).detail).toBe('AI ไม่โทร · เลือกใบขอแล้วกดส่ง AI ได้');
  });
});

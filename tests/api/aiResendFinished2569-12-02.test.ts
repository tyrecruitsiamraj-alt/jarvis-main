/**
 * แจ้งปัญหา 2 ธ.ค. 2569: ส่ง AI แล้วถูกข้าม 198 คน "อยู่ในคิว AI อยู่แล้ว" ทั้งที่แถวเดิมจบไปแล้ว
 * ตัวอย่างจริง: คิว 44175 (failed/no_answer 29 พ.ย. · ไม่มีอะไรรอโทร) — ต้นเหตุ: ส่งซ้ำได้แค่แถว cancelled
 * แก้: คนกดส่งเอง = เปิดแถว failed/completed ให้โทรใหม่ · ตัวส่งอัตโนมัติยังกันเหมือนเดิม
 * + รหัสสาย/คีย์กันซ้ำของรอบใหม่ต้องเปลี่ยน ไม่งั้น Lumos ตอบผลเก่าแล้วไม่โทร
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { idempotencyKeyForRow, reviveGenOf } from '../../api/_lib/lumosPushTracking';
import { buildRetryPayload, retryKeyFor } from '../../api/_lib/lumosPushRetryWorker';

const read = (p: string) => readFileSync(p, 'utf8');

describe('ส่ง AI ซ้ำคนที่จบรอบไปแล้ว', () => {
  it('ส่งใหม่หลังจบแล้วนับครั้งต่อ (ไม่เริ่ม 1) · แถวยกเลิก = 1 (2 ธ.ค. 2569 "ส่งครบ 3 ครั้งย้ายชื่อไปเลย")', () => {
    const code = read('api/_lib/lumosDispatch.ts');
    expect(code).toContain("attempt_count = case when ${queueTable}.status = 'cancelled' then 1 else coalesce(${queueTable}.attempt_count, 1) + 1 end");
    expect(code).toContain('${REVIVE_FINISHED_SET}, match_rank = excluded.match_rank');
  });

  it('เปิดเฉพาะแถวที่จบแล้ว — pending/delivered (ยังอยู่ในคิวจริง) ยังกันซ้ำ', () => {
    const code = read('api/_lib/lumosDispatch.ts');
    const m = code.match(/const REVIVE_FINISHED_ON_CONFLICT = `([\s\S]*?)`;/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("status in ('cancelled', 'failed', 'completed')");
    expect(m![1]).not.toContain('pending');
    expect(m![1]).not.toContain('delivered');
  });

  it('🔴 เฉพาะปุ่มที่คนกด — ตัวส่งอัตโนมัติไม่ส่ง reviveFinished (ไม่งั้นวนโทรคนที่จบแล้วทุกรอบ)', () => {
    const manual = read('api/_handlers/application-call-choice.ts');
    expect(manual).toContain('offerIds, reviveFinished: true');
    expect(manual).toContain('enqueueLumosGreetingForApplications(greet, { autoPush: true, reviveFinished: true, pace: true })');
    for (const auto of ['api/_lib/callChoiceWorker.ts', 'api/_lib/incomeReadyDispatch.ts', 'api/_lib/applicationDispatchRetry.ts']) {
      expect(read(auto)).not.toContain('reviveFinished');
    }
  });

  it('รอบใหม่ได้รหัสสาย ::g<เวลา> แล้วคีย์กันซ้ำเปลี่ยนตาม · แถวปกติคีย์เดิม', () => {
    const fresh = { client_candidate_id: 'siamraj-pre:LAM6910007::app-x', client_interview_id: 'siamraj-pre:LAM6910007::app-x::interview' };
    expect(reviveGenOf(fresh)).toBe('');
    expect(idempotencyKeyForRow('interview', '44175', fresh)).toBe('interview-44175');
    const revived = { ...fresh, client_interview_id: `${fresh.client_interview_id}::g1764660000000` };
    expect(idempotencyKeyForRow('interview', '44175', revived)).toBe('interview-44175-g1764660000000');
    // รอบโทรซ้ำของรอบใหม่ ไม่ชนคีย์ -r2 ของรอบก่อน และป้ายรอบยังอยู่ในรหัสสาย
    expect(retryKeyFor('interview', '44175', 2, 'app-x', revived)).toBe('interview-44175-g1764660000000-r2');
    expect(retryKeyFor('interview', '44175', 2, 'app-x', fresh)).toBe('interview-44175-r2');
    const r2 = buildRetryPayload('interview', revived, 2, null, '2026-12-03T10:00:00+07:00');
    expect(r2.client_interview_id).toBe(`${revived.client_interview_id}::r2`);
    expect(reviveGenOf(r2)).toBe('1764660000000');
    // ผลจับกลับด้วย client_candidate_id — ห้ามเปลี่ยน
    expect(r2.client_candidate_id).toBe(fresh.client_candidate_id);
  });

  it('ติดป้ายรอบเฉพาะตอนคนกดส่งเอง (insertQueueItems)', () => {
    const code = read('api/_lib/lumosDispatch.ts');
    expect(code).toContain("insertOpts?.reviveFinished && channel === 'interview'");
    expect(code).toContain('insertOpts?.reviveFinished ? REVIVE_FINISHED_ON_CONFLICT : REVIVE_CANCELLED_ON_CONFLICT');
  });
});

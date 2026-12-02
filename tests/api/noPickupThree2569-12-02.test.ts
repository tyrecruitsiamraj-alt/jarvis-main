/**
 * กล่อง "ไม่รับสาย 3 ครั้ง" (เจ้าของ 2 ธ.ค. 2569 "เพิ่มกล่องไม่รับสาย 3 ครั้งให้หน่อย")
 * แยกจาก "ไม่รับสาย" ไม่ทับกัน · จำนวนครั้ง = รอบโทรของคิวล่าสุดของเบอร์ (`last_call_attempts`)
 * ข้อมูลจริง 2 ธ.ค.: ไม่รับสาย 2,182 → ไม่รับสาย 1,773 + ไม่รับสาย 3 ครั้ง 409
 */
import { describe, expect, it } from 'vitest';
import { RM_LIST_VIEW_LABEL, RM_LIST_VIEWS_SHOWN, rmShownViewOf } from '../../src/lib/recruitRm';
import type { PublicApplication } from '../../src/lib/publicApplicationsApi';

const row = (attempts: number | null, micro = 'no_pickup'): PublicApplication =>
  ({
    id: 'a1',
    full_name: 'ทดสอบ',
    job_id: 'siamraj-sql:OPL6905114',
    created_at: '2026-12-01T03:00:00Z',
    last_call_status: 'failed',
    last_call_followup: 'needs_human',
    last_call_outcome: 'no_answer',
    last_call_attempts: attempts,
    ai_answer: { micro, at: '2026-12-01T05:00:00Z' },
  }) as unknown as PublicApplication;

describe('ไม่รับสาย 3 ครั้ง', () => {
  it('ไม่รับสาย ≥ 3 ครั้ง = กล่องใหม่ · น้อยกว่า = ไม่รับสายเดิม', () => {
    expect(rmShownViewOf(row(1))).toBe('no_pickup');
    expect(rmShownViewOf(row(2))).toBe('no_pickup');
    expect(rmShownViewOf(row(3))).toBe('no_pickup_3');
    expect(rmShownViewOf(row(18))).toBe('no_pickup_3');
    expect(rmShownViewOf(row(null))).toBe('no_pickup');
  });
  it('รับแต่ไม่ตอบ = คุยแล้วไม่ได้คำตอบ ไม่ว่ากี่ครั้ง', () => {
    expect(rmShownViewOf(row(5, 'picked_silent'))).toBe('ai_talked');
  });
  it('อยู่ในตัวเลือกกล่อง ต่อจากไม่รับสาย · ชื่อตามที่เจ้าของพิมพ์', () => {
    const i = RM_LIST_VIEWS_SHOWN.indexOf('no_pickup');
    expect(RM_LIST_VIEWS_SHOWN[i + 1]).toBe('no_pickup_3');
    expect(RM_LIST_VIEW_LABEL.no_pickup_3).toBe('ไม่รับสาย 3 ครั้ง');
  });
});

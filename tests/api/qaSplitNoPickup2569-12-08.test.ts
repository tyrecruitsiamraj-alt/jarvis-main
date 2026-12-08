import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApplicantFunnel } from '@/lib/homeOverviewFunnel';
import { buildPersonJourney } from '@/lib/recruitPersonJourney';
import { buildIntakeFlow } from '@/lib/recruitIntakeFlow';
import type { RecruitAppFact } from '@/lib/recruitOverviewTypes';

/**
 * QA 5 ธ.ค. 2569 ข้อ 13/18 · เจ้าของ 8 ธ.ค. 2569 Choice "แยกทั้ง 2 หน้า"
 * ผล AI ชุดเดียวกัน หน้าหลักเคยรวม "ไม่รับสาย" กับ "รับแล้ววาง" เป็นแถวเดียว แต่หน้าภาพรวมแยก ⇒ ทั้งสองหน้าแยกเลขเท่ากัน
 * + "รอผล" = นัดที่ยังไม่รู้ว่ามาไม่มา · คอลัมน์ปุ่มท้ายตาราง = "จัดการ"
 */
const f = (id: string, over: Partial<RecruitAppFact>): RecruitAppFact =>
  ({
    id, createdAt: '2026-12-02T03:00:00Z', jobId: 'siamraj-sql:LBM6912001', channelLabel: null, referralSource: null,
    calledByAi: true, calledByStaff: false, aiAnswer: null, logOk: null, appointmentAt: null, attendance: null, appointmentFailed: false,
    phoneOk: true,
    ...over,
  }) as RecruitAppFact;

const apps = [
  f('a1', { aiAnswer: 'no_pickup' }),
  f('a2', { aiAnswer: 'no_pickup' }),
  f('a3', { aiAnswer: 'no_pickup' }),
  f('a4', { aiAnswer: 'picked_silent' }),
  f('a5', { aiAnswer: 'said_no' }),
];

describe('ไม่รับสาย กับ รับแล้ววาง แยกทั้งหน้าหลักและภาพรวม', () => {
  it('หน้าหลัก (เส้นผู้สมัคร) แยกสองแถว · แถวรวมกัน = AI โทรแล้ว', () => {
    const ai = buildApplicantFunnel(apps).find((s) => s.key === 'ai')!;
    const v = (k: string) => ai.rows.find((r) => r.key === k)?.value;
    expect(ai.rows.find((r) => r.key === 'noPickup')?.label).toBe('ไม่รับสาย');
    expect(ai.rows.find((r) => r.key === 'silent')?.label).toBe('รับแล้ววาง');
    expect([v('noPickup'), v('silent')]).toEqual([3, 1]);
    expect(ai.rows.reduce((n, r) => n + r.value, 0)).toBe(ai.value);
  });

  it('เส้นทางรายคนแยกเลขเท่ากับกล่องภาพรวม (recruitIntakeFlow)', () => {
    const stage = buildPersonJourney(apps).find((s) => s.key === 'ai')!;
    const n = (k: string) => stage.parts.find((p) => p.key === k)?.ids.length;
    const flowRows = buildIntakeFlow(apps).flatMap((b) => b.rows);
    const flow = (k: string) => flowRows.find((r) => r.key === k)?.ids.length;
    expect([n('noPickup'), n('silent')]).toEqual([flow('no_pickup'), flow('picked_silent')]);
    expect([n('noPickup'), n('silent')]).toEqual([3, 1]);
  });

  it('นัดได้ · ยังไม่รู้ว่ามาไม่มา = "รอผล"', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    expect(read('src/lib/homeOverviewFunnel.ts')).toContain("row('pending', 'รอผล', pending, 'warn')");
    expect(read('src/lib/recruitTopics.ts')).toContain("factPart('pending', 'รอผล', 'warn', booked.filter");
    expect(read('src/lib/callerResults.ts')).toContain("{ key: 'attPending', label: 'รอผล' }");
  });
});

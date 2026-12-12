import { describe, expect, it } from 'vitest';

import {
  SLA_CELL_ORDER,
  buildSlaByLeadKind,
  filterRecordsForLeadKind,
  filterRecordsForSlaCell,
  slaCellOfRequestState,
} from '@/lib/dashboard/slaByLeadKind';
import type { RequestControlRecord } from '@/lib/requestControl';
import type { SlaStatus } from '@/lib/jobSla';
import type { JobRequest } from '@/types';

/**
 * ตาราง SLA แยกชนิดใบขอ (เจ้าของสั่ง "บอกด้วยว่าปิดทัน/ไม่ทัน อย่างละกี่ใบ")
 *
 * ที่ต้องล็อกไว้:
 * 1. **แถวบวกได้เท่ายอดแถว** — sum-check แบบเดียวกับ leadKindBreakdown/overview
 * 2. **ชนิดใบขอต้องมาจากเส้นแบ่งเดียวของระบบ** (7 วัน) ไม่ใช่คิดใหม่ในไฟล์นี้
 * 3. ใบที่คิด SLA ไม่ได้ต้องไปอยู่ถัง unknown ไม่ใช่หายไปจากตาราง
 * 4. "ปิดทัน %" ต้องหารด้วย **ใบที่ปิดแล้ว** ไม่ใช่ทั้งแถว (ไม่มีใบปิด = null ไม่ใช่ 0%)
 */

const TODAY = new Date('2026-08-22T10:00:00+07:00');

/** ใบขอปลอมที่กำหนด lead ได้: requiredDate − requestDate */
function rec(
  id: string,
  requestDate: string,
  requiredDate: string | null,
  slaStatus?: SlaStatus,
  controlStatus: RequestControlRecord['controlStatus'] = 'open',
): RequestControlRecord {
  const job = {
    id,
    request_no: id,
    request_date: requestDate,
    submittedAt: requestDate,
    required_date: requiredDate,
  } as unknown as JobRequest;
  return {
    id,
    requestNo: id,
    requestDate,
    requiredDate,
    slaStatus,
    controlStatus,
    // ใบหาครบในข้อมูลจริงมีวันปิดเสมอ (วันเริ่มงานคนสุดท้าย · 27 ต.ค. 2569)
    closureDate: controlStatus === 'fully_closed' ? (requiredDate ?? requestDate) : null,
    job,
  } as RequestControlRecord;
}

// lead 20 วัน = ล่วงหน้า · lead 3 วัน = ฉุกเฉิน · required ก่อน request = ย้อนหลัง
const advance = (id: string, s?: SlaStatus, cs?: RequestControlRecord['controlStatus']) =>
  rec(id, '2026-07-01', '2026-07-21', s, cs);
const urgent = (id: string, s?: SlaStatus, cs?: RequestControlRecord['controlStatus']) =>
  rec(id, '2026-07-01', '2026-07-04', s, cs);
const retro = (id: string, s?: SlaStatus, cs?: RequestControlRecord['controlStatus']) =>
  rec(id, '2026-07-10', '2026-07-01', s, cs);

describe('slaByLeadKind — โครงตาราง', () => {
  it('มีแถวครบ 3 ชนิด เรียงเร่งด่วนก่อน', () => {
    const t = buildSlaByLeadKind([], TODAY);
    expect(t.rows.map((r) => r.kind)).toEqual(['retroactive', 'urgent', 'advance']);
    expect(t.rows.map((r) => r.label)).toEqual(['ฉุกเฉิน/ย้อนหลัง', 'ฉุกเฉิน', 'ล่วงหน้า']);
  });

  it('ไม่มีข้อมูล → ทุกช่อง 0 · คอลัมน์ยังอยู่ครบ (ว่างแล้วห้ามหาย · QA 15 พ.ย. 2569)', () => {
    const t = buildSlaByLeadKind([], TODAY);
    expect(t.visibleCells).toEqual([...SLA_CELL_ORDER]);
    expect(t.totalRow.total).toBe(0);
    expect(t.totalRow.onTimeRatePercent).toBeNull();
  });

  it('แถวบวกได้เท่ายอดของแถว และแถวรวม = ผลบวกทุกแถว', () => {
    const t = buildSlaByLeadKind(
      [
        retro('R1', 'closed_late'),
        retro('R2', 'breached'),
        urgent('U1', 'closed_on_time'),
        urgent('U2', 'at_risk'),
        urgent('U3', 'on_track'),
        advance('A1', 'closed_on_time'),
        advance('A2'), // ไม่มี slaStatus → unknown
      ],
      TODAY,
    );
    for (const row of [...t.rows, t.totalRow]) {
      const sum = SLA_CELL_ORDER.reduce((n, k) => n + row.cells[k], 0);
      expect(sum, `${row.label} บวกไม่เท่ายอดแถว`).toBe(row.total);
    }
    expect(t.totalRow.total).toBe(7);
    expect(t.rows.map((r) => r.total)).toEqual([2, 3, 2]);
  });

  it('ใบที่คิด SLA ไม่ได้ ไปอยู่ถัง unknown ไม่หายจากตาราง', () => {
    const t = buildSlaByLeadKind([advance('A1'), advance('A2')], TODAY);
    const row = t.rows.find((r) => r.kind === 'advance')!;
    expect(row.cells.unknown).toBe(2);
    expect(row.total).toBe(2);
    expect(t.visibleCells).toContain('unknown');
  });
});

describe('slaByLeadKind — ปิดทัน / ไม่ทัน (คำถามของเจ้าของ)', () => {
  it('นับ "อย่างละกี่ใบ" แยกตามชนิดใบขอ', () => {
    const t = buildSlaByLeadKind(
      [
        retro('R1', 'closed_on_time'),
        retro('R2', 'closed_late'),
        retro('R3', 'closed_late'),
        urgent('U1', 'closed_on_time'),
        advance('A1', 'closed_on_time'),
        advance('A2', 'closed_on_time'),
        advance('A3', 'closed_late'),
      ],
      TODAY,
    );
    const byKind = Object.fromEntries(t.rows.map((r) => [r.kind, r]));
    expect(byKind.retroactive.cells.closed_on_time).toBe(1);
    expect(byKind.retroactive.cells.closed_late).toBe(2);
    expect(byKind.urgent.cells.closed_on_time).toBe(1);
    expect(byKind.advance.cells.closed_on_time).toBe(2);
    expect(byKind.advance.cells.closed_late).toBe(1);
    expect(t.totalRow.cells.closed_on_time).toBe(4);
    expect(t.totalRow.cells.closed_late).toBe(3);
  });

  it('% ปิดทัน หารด้วยใบที่ถึงกำหนดแล้ว (ปิดทัน + ปิดไม่ทัน + ยังไม่ปิด·เกินแล้ว) — 2 พ.ย. 2569 · ยังไม่มีใบถึงกำหนด = null ไม่ใช่ 0', () => {
    const closedMix = buildSlaByLeadKind(
      [retro('R1', 'closed_on_time'), retro('R2', 'closed_late'), retro('R3', 'breached'), retro('R4', 'at_risk')],
      TODAY,
    );
    const row = closedMix.rows.find((r) => r.kind === 'retroactive')!;
    // ทัน 1 จาก ถึงกำหนด 3 (ทัน 1 ไม่ทัน 1 เกินแล้ว 1) → 33.3% · ใบเสี่ยงยังไม่ถึงกำหนด ไม่เข้าตัวหาร
    expect(row.closed).toBe(2);
    expect(row.onTimeRatePercent).toBe(33.3);

    const openOnly = buildSlaByLeadKind([urgent('U1', 'at_risk')], TODAY);
    expect(openOnly.rows.find((r) => r.kind === 'urgent')!.onTimeRatePercent).toBeNull();
  });
});

describe('slaByLeadKind — ใบที่ยกเลิก (บั๊กที่เจอตอนตรวจงาน 22 ส.ค. 2569)', () => {
  it('ใบยกเลิกเข้าถัง "ยกเลิก" ไม่ใช่ "ยังไม่ปิด · เกินแล้ว"', () => {
    // computeJobSla ตอบ closed_* เฉพาะ fully_closed → ใบยกเลิกที่เลยกำหนดจะได้ slaStatus
    // เป็น breached ถ้าไม่ดักด้วย controlStatus (นี่คือบั๊กที่ทำให้ช่องเกินแล้วกระโดด 200 → 1,582)
    const t = buildSlaByLeadKind(
      [
        retro('C1', 'breached', 'cancelled_full'),
        retro('C2', 'breached', 'cancelled_full'),
        retro('B1', 'breached', 'open'),
      ],
      TODAY,
    );
    const row = t.rows.find((r) => r.kind === 'retroactive')!;
    expect(row.cells.cancelled).toBe(2);
    expect(row.cells.breached).toBe(1);
    expect(row.total).toBe(3);
  });

  it('ใบยกเลิกไม่นับเป็น "ปิดแล้ว" → ไม่ไปกวน % ปิดทัน', () => {
    const t = buildSlaByLeadKind(
      [urgent('K1', 'breached', 'cancelled_full'), urgent('K2', 'closed_on_time', 'fully_closed')],
      TODAY,
    );
    const row = t.rows.find((r) => r.kind === 'urgent')!;
    expect(row.closed).toBe(1);
    expect(row.onTimeRatePercent).toBe(100);
  });

  it('หาครบแต่ไม่รู้วันปิด = คิด SLA ไม่ได้ ไม่นับเป็นปิดทัน (27 ต.ค. 2569 เจ้าของ "ปิดทันหมดเลยหรอ")', () => {
    const noDate = { ...urgent('K3', 'closed_on_time', 'fully_closed'), closureDate: null } as RequestControlRecord;
    const t = buildSlaByLeadKind([noDate], TODAY);
    const row = t.rows.find((r) => r.kind === 'urgent')!;
    expect(row.cells.unknown).toBe(1);
    expect(row.cells.closed_on_time).toBe(0);
    expect(row.onTimeRatePercent).toBeNull();
  });

  it('drill-down ของช่องยกเลิกได้เฉพาะใบที่ยกเลิกจริง', () => {
    const records = [
      retro('C1', 'breached', 'cancelled_full'),
      retro('B1', 'breached', 'open'),
    ];
    expect(filterRecordsForSlaCell(records, 'retroactive', 'cancelled', TODAY).map((r) => r.id)).toEqual(
      ['C1'],
    );
    expect(filterRecordsForSlaCell(records, 'retroactive', 'breached', TODAY).map((r) => r.id)).toEqual(
      ['B1'],
    );
  });
});

describe('slaByLeadKind — drill-down', () => {
  const records = [
    retro('R1', 'closed_late'),
    urgent('U1', 'closed_late'),
    urgent('U2', 'at_risk'),
    advance('A1', 'closed_late'),
  ];

  it('กดช่องเดียวได้เฉพาะใบของช่องนั้น (ชนิด × ถัง)', () => {
    expect(filterRecordsForSlaCell(records, 'urgent', 'closed_late', TODAY).map((r) => r.id)).toEqual(
      ['U1'],
    );
    expect(filterRecordsForSlaCell(records, 'urgent', 'at_risk', TODAY).map((r) => r.id)).toEqual([
      'U2',
    ]);
    expect(filterRecordsForSlaCell(records, 'advance', 'at_risk', TODAY)).toHaveLength(0);
  });

  it('กดชื่อแถวได้ทั้งชนิดนั้น และจำนวนตรงกับยอดแถวในตาราง', () => {
    const t = buildSlaByLeadKind(records, TODAY);
    for (const row of t.rows) {
      expect(filterRecordsForLeadKind(records, row.kind, TODAY)).toHaveLength(row.total);
    }
  });
});

describe('ช่อง SLA ตามสถานะใบของกล่องบน (QA 12 ธ.ค. 2569 ข้อ 22 · เจ้าของ "ให้ตรงกล่องบน")', () => {
  // ล่วงหน้า ต้องการ 21 ก.ค. → ครบกำหนด 5 ส.ค.
  const partial = { ...advance('PRQ-LBD-0001', 'breached', 'partially_filled_cancelled_remaining'), closureDate: '2026-08-20' };

  it('ได้คนบางส่วนแล้วยกเลิกที่เหลือ = ปิดแล้ว คิดทัน/ไม่ทันจากวันปิด (เดิมไปอยู่ช่องเกินกำหนดของใบยังเปิด)', () => {
    expect(slaCellOfRequestState(partial, 'filled', TODAY)).toBe('closed_late');
    expect(slaCellOfRequestState({ ...partial, closureDate: '2026-08-01' }, 'filled', TODAY)).toBe('closed_on_time');
  });
  it('ปิดแล้วแต่ไม่รู้วันปิด = คิด SLA ไม่ได้ · ยกเลิก = ยกเลิก · ยังไม่ปิด = นับจากวันนี้ · ไม่รู้สถานะ = ตัวเดิม', () => {
    expect(slaCellOfRequestState({ ...partial, closureDate: null }, 'filled', TODAY)).toBe('unknown');
    expect(slaCellOfRequestState(advance('PRQ-LBD-0002', 'closed_on_time', 'fully_closed'), 'cancelled', TODAY)).toBe('cancelled');
    expect(slaCellOfRequestState(advance('PRQ-LBD-0003', 'closed_on_time', 'fully_closed'), 'open', TODAY)).toBe('breached');
    expect(slaCellOfRequestState(partial, null, TODAY)).toBe('breached');
  });
  it('ตารางใช้ตัวตัดสินที่ส่งมา ทั้งเลขและรายการที่กด', () => {
    const recs = [partial, advance('PRQ-LBD-0004', 'on_track', 'open')];
    const cellOf = (r: RequestControlRecord) => slaCellOfRequestState(r, r.id === 'PRQ-LBD-0001' ? 'filled' : 'open', TODAY);
    const t = buildSlaByLeadKind(recs, TODAY, {}, undefined, cellOf);
    expect(t.totalRow.cells.closed_late).toBe(1);
    expect(t.totalRow.cells.breached).toBe(1);
    expect(filterRecordsForSlaCell(recs, null, 'closed_late', TODAY, undefined, cellOf).map((r) => r.id)).toEqual(['PRQ-LBD-0001']);
  });
});

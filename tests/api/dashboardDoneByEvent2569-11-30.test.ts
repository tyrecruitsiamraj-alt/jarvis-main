import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapDoneEventRows } from '../../api/_lib/siamrajSqlServerThroughput';
import { sumDoneByEvent, type DoneEventInform, type ThroughputRecord } from '@/lib/dashboard/throughput';

/**
 * Dashboard ผู้บริหาร › สถานะทำงาน — กล่อง "ปิดแล้ว"/"ยกเลิก" นับตามวันเหตุการณ์ (เจ้าของ 30 พ.ย. 2569)
 * > "ปิดแล้วต้องนับว่าใบที่ปิดแล้วใน erp … ปิดแล้วต้องนับวันที่แจ้งเข้าสิ่ว่าแจ้งเข้าวันไหน"
 * > "แล้วจะรู้ได้ไงว่าแจ้งเข้าไปกี่คน" · Choice "เปลี่ยนแค่กล่องปิดแล้ว · กล่องยกเลิกก็นับวันที่ยกเลิกเหมือนกัน"
 */
const row = (o: Record<string, unknown>) => ({
  request_no: 'LBM6910001',
  department_code: 'LBD',
  site_code: '01LBD001',
  site_name: 'ไซต์ทดสอบ',
  customer_name: 'ลูกค้าทดสอบ',
  request_date: '2026-10-01T00:00:00+07:00',
  want_date_from: '2026-10-05T00:00:00+07:00',
  request_qty: 2,
  inform_qty: 0,
  is_inform_all: 'N',
  effective_inform_qty: 0,
  status: 'A',
  is_stop: 'N',
  stop_no: null,
  cancel_date: null,
  stop_date: null,
  has_inform: 0,
  request_action_code: '004',
  request_action_name: 'เปลี่ยนตัว',
  requester_name: null,
  stop_code: null,
  stop_reason: null,
  last_inform_date: null,
  informs_in_range: 0,
  ...o,
});

describe('ตัวแปลงแถว ERP → ปิดแล้ว/ยกเลิกตามวันเหตุการณ์', () => {
  const NOV = ['2026-11-01', '2026-11-30'] as const;

  it('ใบต้องการคน ต.ค. แจ้งเข้าครบ 5 พ.ย. = ปิดแล้วของ พ.ย. (วันอ้างอิง = วันแจ้งเข้าคนสุดท้าย) · แจ้งเข้าในช่วงนับด้วย', () => {
    const r = mapDoneEventRows(
      [row({ is_inform_all: 'Y', effective_inform_qty: 2, has_inform: 1, last_inform_date: '2026-11-05T09:00:00+07:00', informs_in_range: 1 })],
      ...NOV,
    );
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({ kind: 'filled', positionUnits: 2, closureDate: '2026-11-05', requestDate: '2026-10-05' });
    expect(r.informs).toEqual([{ requestNo: 'LBM6910001', departmentCode: 'LBD', count: 1 }]);
  });

  it('ใบยังหาไม่ครบ = ไม่อยู่ในปิดแล้ว แต่แจ้งเข้าในช่วงยังนับ', () => {
    const r = mapDoneEventRows([row({ effective_inform_qty: 1, has_inform: 1, last_inform_date: '2026-11-10', informs_in_range: 1 })], ...NOV);
    expect(r.records).toEqual([]);
    expect(r.informs[0].count).toBe(1);
  });

  it('ใบปิดครบแต่แจ้งเข้าคนสุดท้ายก่อนช่วง = ไม่ใช่ปิดแล้วของ พ.ย.', () => {
    const r = mapDoneEventRows([row({ is_inform_all: 'Y', effective_inform_qty: 2, has_inform: 1, last_inform_date: '2026-10-28' })], ...NOV);
    expect(r.records).toEqual([]);
  });

  it('ยกเลิก = วันที่ยกเลิก/หยุดใบ · ใบหยุดที่ได้คนบางส่วน แยกปิดแล้ว (วันแจ้งเข้า) กับยกเลิก (วันหยุดใบ)', () => {
    const r = mapDoneEventRows(
      [
        row({ request_no: 'A1', status: 'C', cancel_date: '2026-11-12' }),
        row({ request_no: 'A2', is_stop: 'Y', stop_no: 'S1', stop_date: '2026-11-20', request_qty: 3, effective_inform_qty: 1, has_inform: 1, last_inform_date: '2026-11-02', informs_in_range: 1 }),
      ],
      ...NOV,
    );
    expect(r.records.map((x) => [x.requestNo, x.kind, x.positionUnits, x.closureDate])).toEqual([
      ['A1', 'cancelled', 2, '2026-11-12'],
      ['A2', 'filled', 1, '2026-11-02'],
      ['A2', 'cancelled', 2, '2026-11-20'],
    ]);
  });
});

describe('ยอดกล่อง ปิดแล้ว · ยกเลิก · แจ้งเข้า (บวกลงตัว)', () => {
  const rec = (o: Partial<ThroughputRecord>): ThroughputRecord => ({ requestNo: 'X', requestDate: '2026-10-05', closureDate: '2026-11-05', positionUnits: 1, isOpen: false, kind: 'filled', ...o });

  it('ปิดแล้ว = แจ้งเข้าในช่วง + ก่อนช่วง · แจ้งเข้าทั้งหมด = ใบที่ปิดแล้ว + ใบที่ยังหาไม่ครบ', () => {
    const records = [
      rec({ requestNo: 'R1', positionUnits: 5 }), // ปิด พ.ย. แจ้งเข้า พ.ย. 1 คน (อีก 4 คนแจ้งเข้า ต.ค.)
      rec({ requestNo: 'R2', positionUnits: 2, closureDate: '2026-11-20' }), // ปิด พ.ย. แจ้งเข้า พ.ย. ครบ 2
      rec({ requestNo: 'R3', positionUnits: 3, kind: 'cancelled', closureDate: '2026-11-15' }),
      rec({ requestNo: 'R4', positionUnits: 9, closureDate: '2026-10-31' }), // นอกช่วง
    ];
    const informs: DoneEventInform[] = [
      { requestNo: 'R1', count: 1 },
      { requestNo: 'R2', count: 2 },
      { requestNo: 'R9', count: 4 }, // ใบยังหาไม่ครบ
    ];
    const s = sumDoneByEvent(records, informs, '2026-11-01', '2026-11-30', '2026-11-30');
    expect(s.filled.main).toEqual({ positions: 7, requests: 2 });
    expect(s.cancelled.main).toEqual({ positions: 3, requests: 1 });
    expect(s.informs.main).toEqual({ all: 7, onClosed: 3, closedBefore: 4 });
    expect(s.informs.main.onClosed + s.informs.main.closedBefore).toBe(s.filled.main.positions);
  });

  it('ใบล่วงหน้าที่ยังไม่ถึงวันต้องการคน อยู่แถวล่วงหน้า (กติกาเดียวกับใบเปิด)', () => {
    const s = sumDoneByEvent(
      [rec({ requestNo: 'ADV', leadKind: 'advance', requiredDate: '2026-12-15', positionUnits: 2 })],
      [{ requestNo: 'ADV', count: 2 }],
      '2026-11-01',
      '2026-11-30',
      '2026-11-30',
    );
    expect(s.filled.advance).toEqual({ positions: 2, requests: 1 });
    expect(s.filled.main.positions).toBe(0);
    expect(s.informs.advance).toEqual({ all: 2, onClosed: 2, closedBefore: 0 });
  });
});

describe('ต่อสายครบ + ทางถอย', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('เส้นใหม่ ?done=1 แยกจาก throughput เดิม · หน้า Dashboard ถอยได้ด้วย ?done=cohort · รายการใบของกล่องใช้ชุดเดียวกับเลข', () => {
    expect(read('api/_handlers/siamraj-unit-requests.ts')).toContain("getQuery(req, 'done') === '1'");
    const page = read('src/pages/dashboard/SupervisorDashboard.tsx');
    expect(page).toContain("const doneByCohort = doneParam === 'cohort';");
    expect(page).toContain('doneEvents: doneScope,');
    expect(page).toContain('requestDate: r.closureDate ?? r.requestDate');
    // ใบแจ้งเข้าที่ถูกยกเลิกไม่นับ
    expect(read('api/_lib/siamrajSqlServerThroughput.ts')).toMatch(/WITH IR AS \(\s*SELECT IH\.request_no, COUNT_BIG\(\*\) AS informs_in_range\s*FROM st_inform_head IH\s*WHERE \$\{activeInformWhereSql\('IH'\)\}/);
  });
});

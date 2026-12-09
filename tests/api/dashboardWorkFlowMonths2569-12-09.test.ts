// @vitest-environment node
/**
 * Dashboard › สถานะทำงาน — กด "ใบขอทั้งหมด" = เทียบรายเดือนด้วยสมการเดียวกับกล่อง (เจ้าของ Choice 9 ธ.ค. 2569)
 * ต่อเดือน ยกมา + ขอใหม่ + ขอคนแทน − ปิดแล้ว − ยกเลิก = เหลือหา · เหลือหาปลายเดือน = ยกมาเดือนถัดไป · แถวรวม = กล่อง
 * ช่วงหลายเดือน: คนแทนของกล่อง = ผลรวมรายเดือน (ไม่งั้นช่วงยาวกลืนคนแทนที่แจ้งเข้าหลังใบปิดเดือนก่อน)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPenaltyLedger, type PenaltyInform, type PenaltyRequestRow } from '@/lib/requestPenaltyLedger';
import {
  buildFlowMonths,
  informsByInformDate,
  scopeWorkFlowMonths,
  sumWorkFlow,
  toWorkFlowMonthRow,
  workFlowMonthWindows,
  workFlowReplacementByMonth,
  workFlowRowsOf,
  type WorkFlowMonth,
} from '@/lib/dashboard/workFlow';

const TODAY = '2026-12-09';
const row = (p: Partial<PenaltyRequestRow>): PenaltyRequestRow => ({
  requestNo: 'OPL6910001',
  site: 'LBD001',
  bu: 'LBD',
  unit: 'บริษัทลูกค้าทดสอบ',
  position: 'พนักงานขับรถ',
  qty: 1,
  keyYmd: '2026-10-05',
  needYmd: '2026-10-06',
  endYmd: null,
  workDays: null,
  finePerDay: 0,
  deductPerDay: 0,
  ...p,
});
const rows: PenaltyRequestRow[] = [
  // ขอ ต.ค. 3 · แจ้งเข้า ต.ค. 1 · พ.ย. 1 · ยังเปิด
  row({ requestNo: 'OPL6910001', qty: 3 }),
  // ERP ปิดเพราะแจ้งเข้าครบ 20 ต.ค. แล้วมีคนแจ้งเข้าอีก 13 พ.ย. (คนแทน)
  row({ requestNo: 'OPL6910040', keyYmd: '2026-10-02', needYmd: '2026-10-03', endYmd: '2026-10-20', endedFull: true, informedCap: 1 }),
  // ขอ พ.ย. 2 · แจ้งเข้าครบ 12 พ.ย.
  row({ requestNo: 'OPL6911005', qty: 2, keyYmd: '2026-11-03', needYmd: '2026-11-04', endYmd: '2026-11-12', endedFull: true }),
  // ยกมาจาก ก.ย. · ลูกค้ายกเลิก 15 พ.ย.
  row({ requestNo: 'OPL6909030', bu: 'LBA', site: 'LBA001', keyYmd: '2026-09-10', needYmd: '2026-09-12', endYmd: '2026-11-15', stopCode: '11' }),
  // ขอ ธ.ค.
  row({ requestNo: 'OPL6912003', qty: 2, keyYmd: '2026-12-02', needYmd: '2026-12-20' }),
];
const informs: PenaltyInform[] = informsByInformDate([
  { requestNo: 'OPL6910001', startYmd: '2026-10-20', recordYmd: '2026-10-18', informYmd: '2026-10-18', qty: 1 },
  { requestNo: 'OPL6910001', startYmd: '2026-12-02', recordYmd: '2026-11-28', informYmd: '2026-11-28', qty: 1 },
  { requestNo: 'OPL6910040', startYmd: '2026-11-15', recordYmd: '2026-11-13', informYmd: '2026-11-13', qty: 1 },
  { requestNo: 'OPL6911005', startYmd: '2026-11-15', recordYmd: '2026-11-10', informYmd: '2026-11-10', qty: 1 },
  { requestNo: 'OPL6911005', startYmd: '2026-11-16', recordYmd: '2026-11-12', informYmd: '2026-11-12', qty: 1 },
]);
const meta = { departmentOf: (r: { bu: string | null }) => r.bu, leadKindOf: () => 'urgent' as const };
const ledger = buildPenaltyLedger(rows, informs, TODAY, { from: '2026-09-01', to: TODAY }).requests;

/** ประกอบแบบเดียวกับ `listDashboardWorkFlow` */
function flowOf(from: string, to: string) {
  const windows = workFlowMonthWindows(from, to);
  if (windows.length <= 1) {
    const r = workFlowRowsOf(ledger, from, to, meta, informs);
    return { rows: r, months: windows.map((w) => ({ month: w.month, rows: r.map(toWorkFlowMonthRow) })) as WorkFlowMonth[] };
  }
  const months = windows.map((w) => ({ month: w.month, rows: workFlowRowsOf(ledger, w.from, w.to, meta, informs).map(toWorkFlowMonthRow) }));
  const rep = workFlowReplacementByMonth(months);
  return { rows: workFlowRowsOf(ledger, from, to, meta, informs, (no) => rep.get(no) ?? 0), months };
}
const boxOf = (r: ReturnType<typeof flowOf>['rows']) => {
  const t = sumWorkFlow(r, () => false).main;
  return [t.carryIn, t.newPositions, t.replacement, t.filled + t.replacement, t.cancelled, t.remaining];
};
const footOf = (m: ReturnType<typeof buildFlowMonths>) => [
  m[0].carryIn,
  m.reduce((n, r) => n + r.newPositions, 0),
  m.reduce((n, r) => n + r.replacement, 0),
  m.reduce((n, r) => n + r.found, 0),
  m.reduce((n, r) => n + r.cancelled, 0),
  m[m.length - 1].remaining,
];

describe('ช่วงเป็นรายเดือน', () => {
  it('ตัดหัวท้ายตามช่วง · ข้ามปีได้', () => {
    expect(workFlowMonthWindows('2026-11-15', '2027-01-10')).toEqual([
      { month: '2026-11', from: '2026-11-15', to: '2026-11-30' },
      { month: '2026-12', from: '2026-12-01', to: '2026-12-31' },
      { month: '2027-01', from: '2027-01-01', to: '2027-01-10' },
    ]);
    expect(workFlowMonthWindows('2026-11-25', '2026-11-25')).toEqual([{ month: '2026-11', from: '2026-11-25', to: '2026-11-25' }]);
  });
});

describe('ตารางรายเดือน = สมการเดียวกับกล่อง', () => {
  for (const [from, to] of [
    ['2026-10-01', '2026-10-31'],
    ['2026-10-01', '2026-11-30'],
    ['2026-09-01', TODAY],
    ['2026-11-12', '2026-11-12'],
  ] as const) {
    it(`${from}..${to}: ทุกเดือนลงตัว · ต่อกัน · แถวรวม = กล่อง`, () => {
      const f = flowOf(from, to);
      const m = buildFlowMonths(f.months);
      for (const r of m) expect(r.carryIn + r.newPositions + r.replacement - r.found - r.cancelled, r.month).toBe(r.remaining);
      for (let i = 1; i < m.length; i += 1) expect(m[i].carryIn).toBe(m[i - 1].remaining);
      expect(footOf(m)).toEqual(boxOf(f.rows));
    });
  }

  it('คนแทนที่แจ้งเข้าหลังใบปิดเดือนก่อน: ช่วงยาวนับเท่ารายเดือน (ไม่กลืนเป็นหาได้ของใบ)', () => {
    const f = flowOf('2026-10-01', '2026-11-30');
    const m = buildFlowMonths(f.months);
    expect(m.map((r) => [r.month, r.replacement])).toEqual([
      ['2026-10', 0],
      ['2026-11', 1],
    ]);
    expect(f.rows.find((r) => r.requestNo === 'OPL6910040')?.replacement).toBe(1);
    // ไม่ใช้ผลรวมรายเดือน = ช่วงยาวกลืนคนแทนคนนี้ (เหตุที่ต้องใช้รายเดือนเป็นหลัก)
    expect(workFlowRowsOf(ledger, '2026-10-01', '2026-11-30', meta, informs).find((r) => r.requestNo === 'OPL6910040')?.replacement).toBe(0);
  });

  it('ตัวกรอง BU ใช้กับตารางรายเดือนแบบเดียวกับกล่อง · กรองล่วงหน้าได้', () => {
    const f = flowOf('2026-10-01', '2026-11-30');
    const lbd = buildFlowMonths(scopeWorkFlowMonths(f.months, ['LBD'], null));
    const lba = buildFlowMonths(scopeWorkFlowMonths(f.months, ['LBA'], null));
    const all = buildFlowMonths(f.months);
    expect(lbd.map((r, i) => r.cancelled + lba[i].cancelled)).toEqual(all.map((r) => r.cancelled));
    expect(lba.map((r) => r.cancelled)).toEqual([0, 1]);
    expect(buildFlowMonths(f.months, () => false).every((r) => r.found + r.remaining === 0)).toBe(true);
  });
});

describe('ต่อสายครบ + ทางถอย', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('server ส่งรายเดือน · ช่วงยาวใช้คนแทนผลรวมรายเดือน', () => {
    const lib = read('api/_lib/dashboardWorkFlow.ts');
    expect(lib).toContain('workFlowMonthWindows(options.from, options.to)');
    expect(lib).toContain('workFlowReplacementByMonth(months)');
    expect(lib).toContain('(no) => rep.get(no) ?? 0');
  });
  it('หน้า Dashboard: มีสมการเดียว = ตารางรายเดือนแบบใหม่ · ไม่มี (?done=cohort/event) = กราฟเดิม', () => {
    const page = read('src/pages/dashboard/SupervisorDashboard.tsx');
    expect(page).toContain('if (flowMonthsScope && flowMonthsScope.length > 0) {');
    expect(page).toContain('const months = buildWorkMonths(records, from, to,');
    const shell = read('src/components/dashboard/analytics/DashboardShell.tsx');
    expect(shell).toContain('statusPick?.flowMonths ? (');
    const ui = read('src/components/dashboard/analytics/DashboardWorkFlowMonths.tsx');
    for (const w of ['ยกมา', '+ ขอใหม่', '+ ขอคนแทน', '− ปิดแล้ว', '− ยกเลิก', '= เหลือหา']) expect(ui).toContain(`>${w}</TableHead>`);
  });
});

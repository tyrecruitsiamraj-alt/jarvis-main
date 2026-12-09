// @vitest-environment node
/**
 * Dashboard › สถานะทำงาน — สมการเดียว ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา (เจ้าของ 30 พ.ย. 2569)
 * > "บวกลบไม่ลงตัวปะ" (135 ≠ 121 + 44 + 80) · Choice "ทำเป็นสมการเดียว (แนะนำ) แต่ไม่เปลี่ยนชื่อ"
 * ทุกกล่องนับตามวันที่เกิดเรื่อง · หาได้ = วันแจ้งเข้า · ลงตัวทั้งอัตราและใบ · ตัวคิดรายใบ = สมุดใบขอตัวเดียวกับหน้าหลัก
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPenaltyLedger, type PenaltyInform, type PenaltyRequestRow } from '@/lib/requestPenaltyLedger';
import {
  informsByInformDate,
  scopeWorkFlowRows,
  sumWorkFlow,
  workFlowDrillRecords,
  workFlowRowsOf,
  workFlowFilledLabel,
  WORK_FLOW_DRILL_RANGE,
  type WorkFlowRow,
} from '@/lib/dashboard/workFlow';
import { buildCohortDrillDown } from '@/lib/dashboard/cohortDrillDown';
import { buildDashboardData, DEFAULT_DASHBOARD_FILTERS, type PeriodRange } from '@/lib/dashboard/buildDashboardData';
import type { JobRequest } from '@/types';

const TODAY = '2026-11-30';
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const OCT = { from: '2026-10-01', to: '2026-10-31' };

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
  // ยกมา 2 · แจ้งเข้า 28 พ.ย. (เริ่มงาน 2 ธ.ค.) = หาได้ใน พ.ย. 1 · เหลือหา 1
  row({ requestNo: 'OPL6910001', qty: 3 }),
  // ขอใหม่ 2 · แจ้งเข้าครบ 12 พ.ย. = ปิดแล้ว
  row({ requestNo: 'OPL6911005', qty: 2, keyYmd: '2026-11-03', needYmd: '2026-11-04', endYmd: '2026-11-12', endedFull: true }),
  // ขอใหม่ 2 · ERP หยุดด้วยเหตุผล "เลือกจาก WL" = ปิดแล้ว (หาได้ 2)
  row({ requestNo: 'OPL6911010', qty: 2, keyYmd: '2026-11-08', needYmd: '2026-11-09', endYmd: '2026-11-20', stopCode: '12', stopReason: 'เลือกจาก WL', stopGotPerson: true }),
  // ยกมา 1 · ลูกค้ายกเลิก 15 พ.ย.
  row({ requestNo: 'OPL6909030', keyYmd: '2026-09-10', needYmd: '2026-09-12', endYmd: '2026-11-15', stopCode: '11', stopReason: 'ลูกค้ายกเลิก(ไม่เอาคนแล้ว)' }),
  // ขอใหม่ 4 · ล่วงหน้า (ต้องการ 15 ธ.ค.) ยังเปิด
  row({ requestNo: 'OPL6911020', qty: 4, keyYmd: '2026-11-20', needYmd: '2026-12-15' }),
  // ปิดไปตั้งแต่ ส.ค. แต่มีคนแทนแจ้งเข้า พ.ย. — ไม่ใช่ปิดแล้วของ พ.ย.
  row({ requestNo: 'OPL6907119', keyYmd: '2026-07-21', needYmd: '2026-08-03', endYmd: '2026-08-10', endedFull: true, informedCap: 1 }),
];
const informs: PenaltyInform[] = [
  { requestNo: 'OPL6910001', startYmd: '2026-10-20', recordYmd: '2026-10-18', informYmd: '2026-10-18', qty: 1 },
  { requestNo: 'OPL6910001', startYmd: '2026-12-02', recordYmd: '2026-11-28', informYmd: '2026-11-28', qty: 1 },
  { requestNo: 'OPL6911005', startYmd: '2026-11-15', recordYmd: '2026-11-10', informYmd: '2026-11-10', qty: 1 },
  { requestNo: 'OPL6911005', startYmd: '2026-11-16', recordYmd: '2026-11-12', informYmd: '2026-11-12', qty: 1 },
  { requestNo: 'OPL6907119', startYmd: '2026-11-03', recordYmd: '2026-11-13', informYmd: '2026-11-13', qty: 1 },
];
const meta = { departmentOf: (r: { bu: string | null }) => r.bu, leadKindOf: (r: { needYmd: string | null; keyYmd: string }) => (r.needYmd && r.needYmd > r.keyYmd && r.needYmd >= '2026-12-01' ? ('advance' as const) : ('urgent' as const)) };
const flowOf = (range: { from: string; to: string }, inf = informsByInformDate(informs)): WorkFlowRow[] =>
  workFlowRowsOf(buildPenaltyLedger(rows, inf, TODAY, { from: range.from, to: TODAY }).requests, range.from, range.to, meta, inf);
const notAdvance = () => false;
const eq = (t: ReturnType<typeof sumWorkFlow>['main']) => [
  t.carryIn + t.newPositions + t.replacement - (t.filled + t.replacement) - t.cancelled === t.remaining,
  t.carryRequests + t.newRequests - t.closedRequests - t.cancelledRequests === t.openRequests,
];

describe('สมการเดียว ลงตัวทั้งอัตราและใบ', () => {
  it('พ.ย.: ยกมา 3 + ขอใหม่ 8 + ขอคนแทน 1 − หาได้ 6 − ยกเลิก 1 = เหลือหา 5 อัตรา · ใบ 2 + 3 − 2 − 1 = 2', () => {
    const t = sumWorkFlow(flowOf(NOV), notAdvance).main;
    expect([t.carryIn, t.newPositions, t.replacement, t.filled + t.replacement, t.cancelled, t.remaining]).toEqual([3, 8, 1, 6, 1, 5]);
    expect([t.carryRequests, t.newRequests, t.closedRequests, t.cancelledRequests, t.openRequests]).toEqual([2, 3, 2, 1, 2]);
    expect(eq(t)).toEqual([true, true]);
  });

  it('หาได้นับตามวันแจ้งเข้า (ไม่ใช่วันเริ่มงาน) — คนที่แจ้งเข้า 28 พ.ย. เริ่มงาน 2 ธ.ค. อยู่ใน พ.ย.', () => {
    expect(sumWorkFlow(flowOf(NOV), notAdvance).main.filled).toBe(5);
    expect(sumWorkFlow(flowOf(NOV, informs), notAdvance).main.filled).toBe(4);
  });

  it('คนแทน: ใบที่ ERP ปิดก่อนช่วงแล้วมีคนแจ้งเข้าในช่วง = ขอคนแทน + หาได้แล้ว · ไม่นับเป็นใบปิดซ้ำ (เจ้าของ "นับทุกคน รวมคนแทน")', () => {
    const r = flowOf(NOV).find((x) => x.requestNo === 'OPL6907119');
    expect(r && [r.replacement, r.filled, r.closed, r.carry, r.isNew, r.open]).toEqual([1, 0, false, false, false, false]);
    expect(workFlowFilledLabel(r!)).toBe('คนแทน');
    expect(workFlowFilledLabel({ filled: 2, replacement: 1 })).toBe('ปิดแล้ว + คนแทน 1');
    expect(workFlowFilledLabel({ filled: 2, replacement: 0 })).toBeNull();
    // ต.ค. ไม่มีคนแทน (แจ้งเข้า 13 พ.ย.)
    expect(flowOf(OCT).some((x) => x.requestNo === 'OPL6907119')).toBe(false);
  });

  it('แจ้งเข้าเกินจำนวนที่ขอในใบที่ยังเปิด = คนแทน (ทุกคนที่แจ้งเข้านับครบ)', () => {
    const extra: PenaltyInform[] = [...informs, { requestNo: 'OPL6911005', startYmd: '2026-11-20', recordYmd: '2026-11-18', informYmd: '2026-11-18', qty: 1 }];
    const t = sumWorkFlow(flowOf(NOV, informsByInformDate(extra)), notAdvance).main;
    expect([t.replacement, t.filled + t.replacement]).toEqual([2, 7]);
    expect(eq(t)).toEqual([true, true]);
  });

  it('เหลือหาปลาย ต.ค. = ยกมาของ พ.ย. (ทั้งสองหน่วย) · ทุกช่วงลงตัว รวมวันเดียว', () => {
    const oct = sumWorkFlow(flowOf(OCT), notAdvance).main;
    const nov = sumWorkFlow(flowOf(NOV), notAdvance).main;
    expect([oct.remaining, oct.openRequests]).toEqual([nov.carryIn, nov.carryRequests]);
    for (const range of [OCT, NOV, { from: '2026-11-12', to: '2026-11-12' }, { from: '2026-09-01', to: TODAY }]) {
      const s = sumWorkFlow(flowOf(range), (r) => r.leadKind === 'advance');
      expect([...eq(s.main), ...eq(s.advance)], JSON.stringify(range)).toEqual([true, true, true, true]);
    }
  });

  it('ตัวกรอง BU / ใบ ชุดเดียวกับ throughput', () => {
    const all = flowOf(NOV);
    expect(scopeWorkFlowRows(all, ['LBA'], null)).toEqual([]);
    expect(scopeWorkFlowRows(all, ['lbd'], new Set(['OPL6911005'])).map((r) => r.requestNo)).toEqual(['OPL6911005']);
  });

  it('รายการตอนกดกล่อง = เลขบนกล่อง (อัตรารวม · จำนวนใบ)', () => {
    const all = flowOf(NOV);
    const t = sumWorkFlow(all, notAdvance).main;
    const drill = (b: 'filled' | 'cancelled' | 'remaining', k: 'closed' | 'cancelled' | 'remaining') =>
      buildCohortDrillDown(workFlowDrillRecords(all, b), WORK_FLOW_DRILL_RANGE.from, WORK_FLOW_DRILL_RANGE.to, k);
    expect([drill('filled', 'closed').positions, drill('filled', 'closed').requestCount]).toEqual([t.filled + t.replacement, t.filledFrom]);
    expect([drill('cancelled', 'cancelled').positions, drill('cancelled', 'cancelled').requestCount]).toEqual([t.cancelled, t.cancelledFrom]);
    expect([drill('remaining', 'remaining').positions, drill('remaining', 'remaining').requestCount]).toEqual([t.remaining, t.openRequests]);
  });
});

describe('กล่องบน Dashboard (ชื่อเดิม · ค่าใหม่)', () => {
  const NOW = new Date('2026-11-30T03:00:00Z');
  const period: PeriodRange = { from: NOV.from, to: NOV.to, previousFrom: OCT.from, previousTo: OCT.to, label: 'พ.ย. 2569', previousLabel: 'ต.ค. 2569' };
  const job = (over: Partial<JobRequest>): JobRequest =>
    ({ unit_name: 'บริษัทลูกค้าทดสอบ', work_status: 'in_progress', filled_positions: 0, cancelled_positions: 0, ...over }) as JobRequest;
  const feed = [
    job({ id: 'siamraj-sql:OPL6910001', request_no: 'OPL6910001', request_positions: 3, filled_positions: 2, request_date: '2026-10-05', required_date: '2026-10-06' }),
    job({ id: 'siamraj-sql:OPL6911020', request_no: 'OPL6911020', request_positions: 4, request_date: '2026-11-20', required_date: '2026-12-15' }),
  ];
  const data = buildDashboardData(feed, [], period, DEFAULT_DASHBOARD_FILTERS, NOW, { jobs: feed, from: NOV.from, to: NOV.to, label: period.label, workFlow: flowOf(NOV) }, [], feed);
  const top = data.workStatusTopKpis ?? [];
  const adv = data.workStatusAdvanceTopKpis ?? [];
  const remain = data.workStatusKpis.find((k) => k.id === 'work_status_total');

  it('ใบขอทั้งหมด = ยกมา + ขอใหม่ · ปิดแล้ว = หาได้แล้ว · ยกเลิก · เหลือหา — ชื่อกล่องเดิม', () => {
    expect(top.map((k) => [k.label, k.value, k.secondaryCount])).toEqual([
      ['ใบขอทั้งหมด', 12, 5],
      ['ปิดแล้ว', 6, 2],
      ['ยกเลิก', 1, 1],
    ]);
    expect([remain?.value, remain?.secondaryCount]).toEqual([5, 2]);
    expect(top[0].value - top[1].value - top[2].value).toBe(remain?.value);
    expect((top[0].secondaryCount ?? 0) - (top[1].secondaryCount ?? 0) - (top[2].secondaryCount ?? 0)).toBe(remain?.secondaryCount);
  });

  it('บรรทัดเล็กใต้เลขบอกสมการทั้งสองหน่วย', () => {
    expect(top[0].description).toBe('ยกมา 3 + ขอใหม่ 8 + ขอคนแทน 1 = 12 อัตรา · ยกมา 2 + ขอใหม่ 3 = 5 ใบ');
    // % ปิดแล้ว = หาได้ ÷ (ใบขอทั้งหมด − ยกเลิก) = 6 ÷ (12 − 1) = 55% (เจ้าของ 1 ธ.ค. 2569)
    expect(top[1].description).toBe('55% ของ 12 − ยกเลิก 1 = 11 อัตรา · ตามวันแจ้งเข้า · หาได้แล้ว 6 อัตรา (คนแทน 1) จาก 4 ใบ · ปิดแล้ว 2 ใบ');
    expect(top[1].progressBase).toBe(11);
    expect(top[2].description).toBe('ตามวันที่ยกเลิก · 1 อัตรา · 1 ใบ');
    expect(remain?.description).toBe('12 − 6 − 1 = 5 อัตรา · 5 − 2 − 1 = 2 ใบ');
  });

  it('แถวล่วงหน้าลงตัวในตัวเอง · เหลือหาล่วงหน้า = กล่องสถานะแถวล่วงหน้า', () => {
    expect(adv.map((k) => [k.value, k.secondaryCount])).toEqual([[4, 1], [0, 0], [0, 0]]);
    const advRemain = data.workStatusAdvanceKpis?.[0];
    expect([advRemain?.value, advRemain?.secondaryCount]).toEqual([4, 1]);
    expect(advRemain?.description).toBe('4 − 0 − 0 = 4 อัตรา · 1 − 0 − 0 = 1 ใบ');
    expect(adv[0].description).toBe('ยกมา 0 + ขอใหม่ 4 + ขอคนแทน 0 = 4 อัตรา · ยกมา 0 + ขอใหม่ 1 = 1 ใบ');
  });

  it('กล่องสถานะ (ถึงวันแล้ว) แยกจากชุดเดียวกับเหลือหา', () => {
    expect(data.workStatusKpis.find((k) => k.id === 'work_status_in_progress')?.value).toBe(1);
  });
});

describe('ต่อสายครบ + ทางถอย', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('เส้น ?flow=1 อ่านสมุดใบขอชุดเดียวกับหน้าหลัก + เหตุผลที่ทีมใส่ · หาได้ตามวันแจ้งเข้า', () => {
    expect(read('api/_handlers/siamraj-unit-requests.ts')).toContain("getQuery(req, 'flow') === '1'");
    const lib = read('api/_lib/dashboardWorkFlow.ts');
    expect(lib).toContain('loadPenaltyLedgerRaw(options.departmentScope)');
    expect(lib).toContain('withCancelReasonTags(raw.rows)');
    expect(lib).toContain('informsByInformDate(raw.informs)');
    expect(lib).toContain('workFlowRowsOf(requests, options.from, options.to, meta, informs');
    expect(read('api/_lib/siamrajPenaltyLedgerSql.ts')).toContain('IH.inform_date, 120) AS inform_ymd');
  });
  it('หน้า Dashboard: ค่าเริ่ม = สมการเดียว · ?done=event = ปิดแล้วตามวันเหตุการณ์ · ?done=cohort = แบบเดิม', () => {
    const page = read('src/pages/dashboard/SupervisorDashboard.tsx');
    expect(page).toContain("const flowOn = !doneByCohort && doneParam !== 'event';");
    expect(page).toContain('workFlow: flowScope,');
    expect(page).toContain("workFlowDrillRecords(flowScope, 'remaining')");
    expect(page).toContain('labelOf.get(row.rawRequestNo) ?? row.status');
    expect(read('src/components/dashboard/analytics/DashboardShell.tsx')).toContain('{remain.description}');
  });
});

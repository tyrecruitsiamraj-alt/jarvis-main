/**
 * ═══ Dashboard › สถานะทำงาน — สมการเดียว ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา (เจ้าของ 30 พ.ย. 2569) ═══
 * > เจ้าของถาม "บวกลบไม่ลงตัวปะ" (135 ≠ 121 + 44 + 80) · Choice "ทำเป็นสมการเดียว แต่ไม่เปลี่ยนชื่อ"
 * ทุกกล่องนับตามวันที่เกิดเรื่อง: ขอใหม่ = วันคีย์ใบ · หาได้ = วันแจ้งเข้า (`st_inform_head.inform_date`) ·
 * ปิดแล้ว/ยกเลิก = วันที่ใบจบ · ยกมา = ยังต้องหา ณ สิ้นวันก่อนช่วง · เหลือหา = ยังต้องหา ณ ปลายช่วง
 *
 * ตัวคิดรายใบ = `requestFlowRole` ของสมุดใบขอ (ตัวเดียวกับหน้าหลัก) ⇒ ลงตัวทั้งอัตราและใบ ทุกช่วง (เทสต์คุม)
 * ต่างจากหน้าหลักที่เดียว: หน้าหลักนับหาได้ตามวันเริ่มงาน · Dashboard ตามวันแจ้งเข้า (เจ้าของสั่ง 30 พ.ย. 2569)
 * ใบที่ ERP หยุดด้วยเหตุผล "ได้คนแล้ว" = ปิดแล้ว (ธงจาก `withCancelReasonTags` ชุดเดียวกับหน้าหลัก)
 * ⊕ คนแทน (เจ้าของ 30 พ.ย. 2569 ค่ำ "แต่ lbd เขาบอกเริ่มงานร้อยกว่าคนเลยนะ" · Choice "นับทุกคน รวมคนแทน"):
 *   คนที่แจ้งเข้าในช่วงแต่ไม่ได้ลดเหลือหาของใบ (ใบที่ ERP ปิดไปก่อนช่วง / เกินจำนวนที่ขอ) = **ขอคนแทน** ฝั่งความต้องการ
 *   + **หาได้แล้ว** ฝั่งที่ได้ ⇒ ยกมา + ขอใหม่ + ขอคนแทน − หาได้แล้ว − ยกเลิก = เหลือหา · หน่วยใบไม่เปลี่ยน
 *   (LBD พ.ย. 173 + 133 + 48 − 106 − 33 = 215 · ใบที่คนแทนเข้าถูกนับปิดไปแล้วในเดือนที่ ERP ปิด ห้ามนับปิดซ้ำ)
 * ไฟล์นี้ pure — ตัวโหลดอยู่ `api/_lib/dashboardWorkFlow.ts` · เทสต์ `tests/api/dashboardWorkFlow2569-11-30.test.ts`
 */
import { filledBy, ledgerJobIdOf, requestFlowRole, type LedgerRequest, type PenaltyInform } from '@/lib/requestPenaltyLedger';
import type { RequestLeadKind } from '@/lib/requestLeadKind';
import { isAdvanceNotDueRecord, throughputKeysOfJob, type ThroughputRecord } from '@/lib/dashboard/throughput';
import { isAdvanceStatusBoxId, workStatusBoxIdOf } from '@/lib/dashboard/workStatusBox';
import type { JobRequest } from '@/types';

/** หนึ่งใบที่เกี่ยวกับช่วง — บทบาทในสมการ (หน่วยอัตรา + หน่วยใบ) */
export type WorkFlowRow = {
  /** คีย์ชุดเดียวกับ throughput (ใบจริง = เลขดิบ · ใบขอชั่วคราว = `PREQUEST_LEDGER_PREFIX` + เลข) */
  requestNo: string;
  jobId: string;
  requestNoDisplay: string;
  unitName: string | null;
  siteCode: string | null;
  /** BU รหัสเดียวกับตัวกรอง Dashboard (LBD · LBA · LM · DS · SN) */
  departmentCode: string | null;
  keyYmd: string;
  needYmd: string | null;
  endYmd: string | null;
  leadKind: RequestLeadKind | null;
  stopCode: string | null;
  stopReason: string | null;
  carryIn: number;
  newPositions: number;
  filled: number;
  cancelled: number;
  remaining: number;
  carry: boolean;
  isNew: boolean;
  closed: boolean;
  cancelledReq: boolean;
  open: boolean;
  /** คนแทน: แจ้งเข้าในช่วงแต่ไม่ได้ลดเหลือหาของใบ — นับทั้งขอคนแทนและหาได้แล้ว (หน่วยอัตรา) */
  replacement: number;
};

/** หาได้นับตามวันแจ้งเข้า — แทนวันเริ่มงานด้วยวันแจ้งเข้าก่อนส่งเข้าสมุด (ไม่มีวันแจ้งเข้า = ใช้วันเริ่มงานเดิม) */
export function informsByInformDate(informs: readonly PenaltyInform[]): PenaltyInform[] {
  return informs.map((i) => (i.informYmd ? { ...i, startYmd: i.informYmd } : i));
}

const DAY_MS = 86_400_000;
const dayBefore = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

/**
 * ใบในสมุด → แถวของช่วง [from, to] · ใบที่ไม่เกี่ยวช่วงหรือไม่มีบทบาทเลย = ตัดทิ้ง
 * `informs` (ชุดที่ส่งเข้าสมุด — วันแจ้งเข้าแล้ว) = นับคนแทน · ไม่ส่ง = ไม่มีคนแทน
 */
export function workFlowRowsOf(
  requests: readonly LedgerRequest[],
  from: string,
  to: string,
  meta: {
    departmentOf: (r: LedgerRequest) => string | null;
    leadKindOf: (r: LedgerRequest) => RequestLeadKind | null;
    displayOf?: (r: LedgerRequest) => string;
  },
  informs?: readonly PenaltyInform[],
  /** ช่วงหลายเดือน: คนแทนของใบ = ผลรวมรายเดือน (`workFlowReplacementByMonth`) ⇒ กล่องเท่าแถวรวมของตารางรายเดือน */
  replacementOf?: (requestNo: string) => number,
): WorkFlowRow[] {
  // คนที่แจ้งเข้าในช่วงต่อใบ (ทุกใบแจ้งเข้าที่ไม่ถูกยกเลิก · ไม่ตัดตามจำนวนที่ขอ)
  const informIn = new Map<string, number>();
  for (const i of informs ?? []) {
    if (i.startYmd < from || i.startYmd > to) continue;
    const no = i.requestNo.trim();
    informIn.set(no, (informIn.get(no) ?? 0) + Math.max(1, Math.round(i.qty) || 1));
  }
  const before = dayBefore(from);
  const out: WorkFlowRow[] = [];
  for (const r of requests) {
    const x = requestFlowRole(r, from, to);
    const informed = informIn.get(r.requestNo.trim()) ?? 0;
    // ส่วนของหาได้ในช่วงที่มาจากแจ้งเข้า (เพดาน = หาได้ของใบ) · ที่เกิน = คนแทน
    // ⚠️ ห้ามตัดที่วันปิดใบ: ERP ลงวันปิดใบ (update_date) ก่อนวันแจ้งเข้าจริงได้ — ตัดแล้วนับคนตัวจริงเป็นคนแทนซ้ำ (LBD พ.ย. 25 ใบ · 9 ธ.ค. 2569)
    const absorbed = x.relevant ? Math.min(x.filled, Math.max(0, filledBy(r.starts, to) - filledBy(r.starts, before))) : 0;
    const computed = r.keyYmd <= to ? Math.max(0, informed - absorbed) : 0;
    const replacement = replacementOf ? replacementOf(r.requestNo.trim()) : computed;
    if (!x.relevant && replacement === 0) continue;
    if (!x.carry && !x.isNew && !x.closed && !x.cancelledReq && !x.open && x.filled + x.cancelled + replacement === 0) continue;
    out.push({
      requestNo: r.requestNo.trim(),
      jobId: ledgerJobIdOf(r),
      requestNoDisplay: meta.displayOf?.(r) ?? r.requestNo.trim(),
      unitName: r.unit?.trim() || null,
      siteCode: r.site?.trim() || null,
      departmentCode: meta.departmentOf(r),
      keyYmd: r.keyYmd,
      needYmd: r.needYmd,
      endYmd: r.endYmd,
      leadKind: meta.leadKindOf(r),
      stopCode: r.stopCode?.trim() || null,
      stopReason: r.stopReason?.trim() || null,
      carryIn: x.carryIn,
      newPositions: x.newPositions,
      filled: x.filled,
      cancelled: x.cancelled,
      remaining: x.remaining,
      carry: x.carry,
      isNew: x.isNew,
      closed: x.closed,
      cancelledReq: x.cancelledReq,
      open: x.open,
      replacement,
    });
  }
  return out;
}

export type WorkFlowTotals = {
  /** หน่วยอัตรา: ยกมา + ขอใหม่ + ขอคนแทน − หาได้แล้ว − ยกเลิก = เหลือหา (หาได้แล้ว = `filled` + `replacement`) */
  carryIn: number;
  newPositions: number;
  /** คนแทน — อยู่ทั้งฝั่งขอ (ขอคนแทน) และฝั่งได้ (รวมในหาได้แล้ว) */
  replacement: number;
  /** หาได้แล้วที่ลดเหลือหาของใบ (ไม่รวมคนแทน) */
  filled: number;
  cancelled: number;
  remaining: number;
  /** หน่วยใบ: ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา */
  carryRequests: number;
  newRequests: number;
  closedRequests: number;
  cancelledRequests: number;
  openRequests: number;
  /** ใบที่มีอัตราหาได้ (รวมคนแทน) / ยกเลิกในช่วง (รายการตอนกดกล่อง) · ใบที่มีคนแทน */
  filledFrom: number;
  cancelledFrom: number;
  replacementFrom: number;
};

export const emptyWorkFlowTotals = (): WorkFlowTotals => ({
  carryIn: 0,
  newPositions: 0,
  replacement: 0,
  filled: 0,
  cancelled: 0,
  remaining: 0,
  carryRequests: 0,
  newRequests: 0,
  closedRequests: 0,
  cancelledRequests: 0,
  openRequests: 0,
  filledFrom: 0,
  cancelledFrom: 0,
  replacementFrom: 0,
});

function addRow(t: WorkFlowTotals, r: WorkFlowRow): void {
  t.carryIn += r.carryIn;
  t.newPositions += r.newPositions;
  t.replacement += r.replacement;
  t.filled += r.filled;
  t.cancelled += r.cancelled;
  t.remaining += r.remaining;
  t.carryRequests += r.carry ? 1 : 0;
  t.newRequests += r.isNew ? 1 : 0;
  t.closedRequests += r.closed ? 1 : 0;
  t.cancelledRequests += r.cancelledReq ? 1 : 0;
  t.openRequests += r.open ? 1 : 0;
  t.filledFrom += r.filled + r.replacement > 0 ? 1 : 0;
  t.cancelledFrom += r.cancelled > 0 ? 1 : 0;
  t.replacementFrom += r.replacement > 0 ? 1 : 0;
}

/** ชุดหลัก = ทุกใบ (รวมล่วงหน้า) · ชุดล่วงหน้า = เฉพาะใบที่ `isAdvance` บอก */
export function sumWorkFlow(rows: readonly WorkFlowRow[], isAdvance: (r: WorkFlowRow) => boolean): { main: WorkFlowTotals; advance: WorkFlowTotals } {
  const main = emptyWorkFlowTotals();
  const advance = emptyWorkFlowTotals();
  for (const r of rows) {
    addRow(main, r);
    if (isAdvance(r)) addRow(advance, r);
  }
  return { main, advance };
}

/** อัตราที่ยังต้องหา ณ ปลายช่วง รายใบ — ให้กล่องสถานะแยกจากชุดเดียวกับกล่อง "เหลือหา" */
export function workFlowRemainingByKey(rows: readonly WorkFlowRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.remaining > 0) out.set(r.requestNo, (out.get(r.requestNo) ?? 0) + r.remaining);
  return out;
}

export type WorkFlowBucket = 'total' | 'filled' | 'cancelled' | 'remaining';

/**
 * แถวสำหรับรายการตอนกดกล่อง (`buildCohortDrillDown`) — อัตราของแต่ละใบในถังนั้น · เลขรวมเท่ากล่องเสมอ
 * วันอ้างอิงของแถว = วันที่ต้องการคน (ไม่มี = วันคีย์) — เรียกตัวแตกรายการด้วยช่วงกว้างสุด (`WORK_FLOW_DRILL_RANGE`)
 */
export const WORK_FLOW_DRILL_RANGE = { from: '0000-01-01', to: '9999-12-31' } as const;
export function workFlowDrillRecords(rows: readonly WorkFlowRow[], bucket: WorkFlowBucket): ThroughputRecord[] {
  const out: ThroughputRecord[] = [];
  for (const r of rows) {
    const units =
      bucket === 'total'
        ? r.carryIn + r.newPositions + r.replacement
        : bucket === 'filled'
          ? r.filled + r.replacement
          : bucket === 'cancelled'
            ? r.cancelled
            : r.remaining;
    if (units <= 0) continue;
    out.push({
      requestNo: r.requestNo,
      jobId: r.jobId,
      requestNoDisplay: r.requestNoDisplay,
      unitName: r.unitName ?? undefined,
      siteCode: r.siteCode ?? undefined,
      departmentCode: r.departmentCode ?? undefined,
      requiredDate: r.needYmd,
      submittedDate: r.keyYmd,
      leadKind: r.leadKind ?? undefined,
      requestDate: r.needYmd ?? r.keyYmd,
      closureDate: r.endYmd,
      positionUnits: units,
      isOpen: bucket === 'remaining',
      kind: bucket === 'filled' ? 'filled' : bucket === 'cancelled' ? 'cancelled' : 'remaining',
      stopCode: r.stopCode,
      stopReason: r.stopReason,
    });
  }
  return out;
}

/** ป้ายสถานะในรายการตอนกดกล่องปิดแล้ว — แยกให้เห็นว่าใครเป็นคนแทน · null = ใช้ป้ายเดิม */
export function workFlowFilledLabel(r: Pick<WorkFlowRow, 'filled' | 'replacement'>): string | null {
  if (r.replacement <= 0) return null;
  return r.filled > 0 ? `ปิดแล้ว + คนแทน ${r.replacement}` : 'คนแทน';
}

/** ตัวกรอง BU / ใบ ชุดเดียวกับ throughput ของ Dashboard (`filterThroughputByDepartment` + คีย์ใบที่ผ่านตัวกรองอื่น) */
export function scopeWorkFlowRows<T extends Pick<WorkFlowRow, 'departmentCode' | 'requestNo'>>(
  rows: readonly T[],
  departmentFilter: readonly string[],
  allowed: Set<string> | null,
): T[] {
  const want = new Set(departmentFilter.map((d) => d.trim().toUpperCase()).filter((d) => d && d !== 'ALL'));
  return rows.filter(
    (r) =>
      (want.size === 0 || !r.departmentCode || want.has(r.departmentCode.trim().toUpperCase())) &&
      (!allowed || allowed.has(r.requestNo)),
  );
}

/**
 * ใบไหนอยู่ชุดล่วงหน้าของสมการเดียว — ใบที่ยังต้องหาใช้ตัวตัดสินเดียวกับกล่องสถานะ (`workStatusBoxIdOf` ของใบใน feed)
 * ใบนอก feed ไปกอง "ไม่มีสถานะ" ของชุดหลัก จึงไม่ใช่ล่วงหน้า · ใบที่จบแล้วใช้วันที่ต้องการคน (`isAdvanceNotDueRecord`)
 * ⇒ เหลือหาของแถวล่วงหน้า = ผลรวมกล่องสถานะแถวล่วงหน้าเสมอ
 */
export function workFlowAdvanceOf(
  openJobs: readonly JobRequest[],
  today: Date,
  todayYmd: string,
): (r: Pick<WorkFlowRow, 'open' | 'requestNo' | 'leadKind' | 'needYmd'>) => boolean {
  const jobByKey = new Map<string, JobRequest>();
  for (const j of openJobs) for (const k of throughputKeysOfJob(j)) if (!jobByKey.has(k)) jobByKey.set(k, j);
  return (r) => {
    if (r.open) {
      const j = jobByKey.get(r.requestNo);
      return j ? isAdvanceStatusBoxId(workStatusBoxIdOf(j, today)) : false;
    }
    return isAdvanceNotDueRecord({ leadKind: r.leadKind ?? undefined, requiredDate: r.needYmd }, todayYmd);
  };
}

/**
 * ═══ เทียบรายเดือนของกล่อง "ใบขอทั้งหมด" (เจ้าของ Choice 9 ธ.ค. 2569) — สมการเดียวกับกล่อง ทีละเดือน ═══
 * เดิมกราฟนับตามเดือนที่ต้องการคน (คนละกองกับกล่อง) · ตอนนี้แต่ละเดือน = `workFlowRowsOf` ของเดือนนั้น (ตัดปลายตามช่วงที่เลือก)
 * เหลือหาปลายเดือน = ยกมาของเดือนถัดไป · แถวรวม: ยกมา = เดือนแรก · ขอใหม่/ขอคนแทน/หาได้/ยกเลิก = ผลบวก · เหลือหา = เดือนสุดท้าย = กล่อง
 * คนแทนของช่วงยาวคิดจากผลรวมรายเดือน: ใบที่ ERP ปิดเพราะแจ้งเข้าครบในเดือนหนึ่ง แล้วมีคนแจ้งเข้าในเดือนถัดไป
 * ดูรายเดือนเป็นคนแทน แต่ดูช่วงยาวรวดเดียวจะถูกกลืนเป็นหาได้ของใบ ⇒ ใช้ตัวเลขรายเดือนเป็นหลัก (`workFlowReplacementByMonth`)
 */
export type WorkFlowMonthRow = Pick<
  WorkFlowRow,
  'requestNo' | 'departmentCode' | 'needYmd' | 'leadKind' | 'open' | 'carryIn' | 'newPositions' | 'replacement' | 'filled' | 'cancelled' | 'remaining'
>;
export type WorkFlowMonth = { month: string; rows: WorkFlowMonthRow[] };

/** ช่วง [from, to] → ทีละเดือน (ตัดหัวท้ายตามช่วง) */
export function workFlowMonthWindows(from: string, to: string): Array<{ month: string; from: string; to: string }> {
  const out: Array<{ month: string; from: string; to: string }> = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  for (let guard = 0; guard < 400 && Number.isFinite(y) && Number.isFinite(m); guard += 1) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > to.slice(0, 7)) break;
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    out.push({ month, from: `${month}-01` < from ? from : `${month}-01`, to: last > to ? to : last });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export const toWorkFlowMonthRow = (r: WorkFlowRow): WorkFlowMonthRow => ({
  requestNo: r.requestNo,
  departmentCode: r.departmentCode,
  needYmd: r.needYmd,
  leadKind: r.leadKind,
  open: r.open,
  carryIn: r.carryIn,
  newPositions: r.newPositions,
  replacement: r.replacement,
  filled: r.filled,
  cancelled: r.cancelled,
  remaining: r.remaining,
});

/** ยอดต่อเดือน (หน่วยอัตรา) — หาได้แล้ว = หาได้ของใบ + คนแทน (ตัวเดียวกับกล่องปิดแล้ว) */
export type FlowMonthRow = { month: string; carryIn: number; newPositions: number; replacement: number; found: number; cancelled: number; remaining: number };
export function buildFlowMonths(
  months: readonly WorkFlowMonth[],
  keep: (r: WorkFlowMonthRow) => boolean = () => true,
): FlowMonthRow[] {
  return months.map(({ month, rows }) => {
    const t: FlowMonthRow = { month, carryIn: 0, newPositions: 0, replacement: 0, found: 0, cancelled: 0, remaining: 0 };
    for (const r of rows) {
      if (!keep(r)) continue;
      t.carryIn += r.carryIn;
      t.newPositions += r.newPositions;
      t.replacement += r.replacement;
      t.found += r.filled + r.replacement;
      t.cancelled += r.cancelled;
      t.remaining += r.remaining;
    }
    return t;
  });
}

/** ตัวกรอง BU / ใบ ของแถวรายเดือน — กติกาเดียวกับ `scopeWorkFlowRows` */
export function scopeWorkFlowMonths(months: readonly WorkFlowMonth[], departmentFilter: readonly string[], allowed: Set<string> | null): WorkFlowMonth[] {
  return months.map((m) => ({ month: m.month, rows: scopeWorkFlowRows(m.rows, departmentFilter, allowed) }));
}

/** คนแทนรายใบ = ผลรวมของทุกเดือนในช่วง — ส่งเข้า `workFlowRowsOf(..., replacementOf)` ของช่วงยาว */
export function workFlowReplacementByMonth(months: readonly WorkFlowMonth[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of months) for (const r of m.rows) if (r.replacement > 0) out.set(r.requestNo, (out.get(r.requestNo) ?? 0) + r.replacement);
  return out;
}

import type { JobRequest } from '@/types';
import { dashboardCohortYmd } from '@/lib/jobUrgency';
import { positionBreakdownFromJob } from '@/lib/requestControl';
import type { DashboardActivityTrendPoint, DashboardKpi } from '@/lib/dashboard/types';
import { computeJobUrgency } from '@/lib/jobUrgency';
import type { RequestLeadKind } from '@/lib/requestLeadKind';
import { TH_MONTH_SHORT } from '@/lib/periodPick';
import { PREQUEST_LEDGER_PREFIX } from '@/lib/requestPenaltyLedger';

export type ThroughputRecord = {
  /** เลขที่ใบขอ**ดิบ** — คีย์จัดกลุ่มของ drill-down · ห้ามตัดนำหน้าทิ้ง (เลขท้ายซ้ำข้าม BU) */
  requestNo?: string;
  /** id เต็มของใบขอ (`siamraj-sql:<เลขดิบ>` / id ฝั่ง Jarvis) — ใช้เปิดใบจาก drill-down */
  jobId?: string;
  /** เลขที่ใบขอแบบที่โชว์บนจอ (ไม่มี = ใช้ requestNo) */
  requestNoDisplay?: string;
  unitName?: string;
  siteCode?: string;
  /** วันที่ต้องการคน */
  requiredDate?: string | null;
  /** ล่วงหน้า / ฉุกเฉิน / ฉุกเฉิน-ย้อนหลัง */
  leadKind?: RequestLeadKind;
  /** วันที่กรอกใบจริง (`requestDate` = วันอ้างอิงงวด = วันที่ต้องการคน) */
  submittedDate?: string | null;
  /** คนกรอกใบ — ตาราง "ใครคีย์" ของการ์ดเร่งด่วน */
  requesterName?: string;
  /** รหัส BU ของไซต์ — throughput เป็นยอดรวมจาก SQL ที่ไม่ผ่านตัวกรองฝั่ง client
   *  ถ้าไม่มีมิตินี้ KPI เข้ามา/ปิด/ยกเลิก จะไม่ขยับตาม BU ที่เลือก */
  departmentCode?: string;
  requestDate: string;
  closureDate: string | null;
  positionUnits: number;
  isOpen: boolean;
  kind?: 'filled' | 'cancelled' | 'remaining';
  requestActionName?: string;
  requestActionCode?: string;
  /** ค่าจาก classifyLifecycleKind / classifyLifecycleKindFromAction */
  lifecycleKind?: 'resignation' | 'replacement' | 'increase_headcount' | 'new_site' | 'other';
  /** รหัส/ชื่อเหตุผลที่หยุดใบใน ERP — แยกเหตุผลตอนกดเลขยกเลิก (`requestCancelReason.ts` · 24 พ.ย. 2569) */
  stopCode?: string | null;
  stopReason?: string | null;
};

export type ThroughputSummary = {
  /** ตำแหน่งที่ขอในช่วง (รวมทุกส่วนของใบขอ) */
  requested: number;
  /** ตำแหน่งที่ปิดในช่วง */
  closed: number;
  /** ตำแหน่งคงเหลือจากใบขอในช่วง */
  remaining: number;
  /** ปิดในช่วง + ขอในช่วง */
  closedSamePeriod: number;
  /** ปิดในช่วง + ขอก่อนช่วง (backlog) */
  closedBacklog: number;
};

export type CohortStockSummary = {
  requestPositions: number;
  filledPositions: number;
  cancelledPositions: number;
  remainingPositions: number;
  requestCount: number;
  filledRequestCount: number;
  cancelledRequestCount: number;
  remainingRequestCount: number;
};

function safeYmd(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const ymd = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
}

function inYmdRange(ymd: string, from: string, to: string): boolean {
  return ymd >= from && ymd <= to;
}

function resolveKind(r: ThroughputRecord): 'filled' | 'cancelled' | 'remaining' {
  if (r.kind === 'filled' || r.kind === 'cancelled' || r.kind === 'remaining') return r.kind;
  return r.isOpen ? 'remaining' : 'filled';
}

/** แยกอัตรา ขอ/ปิด/ยกเลิก/คงเหลือ ตามสถานะปัจจุบันของใบ */
export function jobsToThroughputRecords(jobs: JobRequest[], today = new Date()): ThroughputRecord[] {
  const out: ThroughputRecord[] = [];
  for (const j of jobs) {
    // เดือนที่เข้ามา = **วันที่ต้องการคน** (fallback วันที่กรอก) — เจ้าของเคาะ 20 ส.ค. 2569
    // ต้องตรงกับฝั่ง API (`effectiveRequestDateSql`) เพราะเส้นนี้เป็นทางถอยเมื่อไม่ใช่ sqlserver
    const requestDate = dashboardCohortYmd(j) || safeYmd(j.request_date) || safeYmd(j.submittedAt);
    if (!requestDate) continue;
    const requestNo = (j.request_no || j.externalId || j.id || '').trim() || undefined;
    const departmentCode = j.department_code?.trim().toUpperCase() || undefined;
    const jobId = (j.id || '').trim() || undefined;
    const requestNoDisplay = (j.request_no || '').trim() || requestNo;
    const unitName = (j.unit_name || '').trim() || undefined;
    const siteCode = j.site_code?.trim() || undefined;
    const requiredDate = safeYmd(j.required_date);
    const leadKind = computeJobUrgency(j, today).kind;
    const b = positionBreakdownFromJob(j);
    const closureDate =
      b.remainingPositions === 0
        ? safeYmd(j.closed_date) || safeYmd(j.request_date) || requestDate
        : null;

    const closedYmd = closureDate ?? safeYmd(j.closed_date) ?? requestDate;

    if (b.filledPositions > 0) {
      out.push({
        requestNo,
        jobId,
        requestNoDisplay,
        unitName,
        siteCode,
        requiredDate,
        leadKind,
        departmentCode,
        requestDate,
        closureDate: closedYmd,
        positionUnits: b.filledPositions,
        isOpen: false,
        kind: 'filled',
        requestActionName: j.request_action_name,
        requestActionCode: j.request_action_code,
        lifecycleKind: resolveLifecycleKind({
          requestDate,
          closureDate: closedYmd,
          positionUnits: b.filledPositions,
          isOpen: false,
          requestActionName: j.request_action_name,
          requestActionCode: j.request_action_code,
        }),
      });
    }
    if (b.cancelledPositions > 0) {
      out.push({
        requestNo,
        jobId,
        requestNoDisplay,
        unitName,
        siteCode,
        requiredDate,
        leadKind,
        departmentCode,
        requestDate,
        closureDate: closedYmd,
        positionUnits: b.cancelledPositions,
        isOpen: false,
        kind: 'cancelled',
        requestActionName: j.request_action_name,
        requestActionCode: j.request_action_code,
        lifecycleKind: resolveLifecycleKind({
          requestDate,
          closureDate: closedYmd,
          positionUnits: b.cancelledPositions,
          isOpen: false,
          requestActionName: j.request_action_name,
          requestActionCode: j.request_action_code,
        }),
      });
    }
    if (b.remainingPositions > 0) {
      out.push({
        requestNo,
        jobId,
        requestNoDisplay,
        unitName,
        siteCode,
        requiredDate,
        leadKind,
        departmentCode,
        requestDate,
        closureDate: null,
        positionUnits: b.remainingPositions,
        isOpen: true,
        kind: 'remaining',
        requestActionName: j.request_action_name,
        requestActionCode: j.request_action_code,
        lifecycleKind: resolveLifecycleKind({
          requestDate,
          closureDate: null,
          positionUnits: b.remainingPositions,
          isOpen: true,
          requestActionName: j.request_action_name,
          requestActionCode: j.request_action_code,
        }),
      });
    }
  }
  return out;
}

/**
 * กรอง throughput ตาม BU ที่เลือกบน dashboard
 *
 * throughput มาจาก SQL เป็นยอดรวม ไม่ได้ผ่าน filterUnitRequests เหมือน jobs
 * ถ้าไม่กรองที่นี่ KPI เข้ามา/ปิดแล้ว/ยกเลิก จะค้างที่ยอดทั้งบริษัทขณะที่ คงเหลือ ขยับตาม BU
 * แถวที่ไม่มี departmentCode ถูกเก็บไว้ (ไม่ตัดข้อมูลที่ระบุ BU ไม่ได้ออกเงียบ ๆ)
 */
export function filterThroughputByDepartment(
  records: ThroughputRecord[],
  departmentFilter: readonly string[],
): ThroughputRecord[] {
  // 23 พ.ย. 2569 เลือกได้หลาย BU — [] = ทั้งหมด
  const want = new Set(departmentFilter.map((d) => d.trim().toUpperCase()).filter((d) => d && d !== 'ALL'));
  if (want.size === 0) return records;
  return records.filter((r) => {
    const code = r.departmentCode?.trim().toUpperCase();
    if (!code) return true;
    return want.has(code);
  });
}

export function filterJobsForThroughput(
  jobs: JobRequest[],
  from: string,
  to: string,
  today = new Date(),
): JobRequest[] {
  return jobs.filter((j) => {
    const rd = dashboardCohortYmd(j);
    const cd =
      j.status === 'closed' || j.status === 'cancelled'
        ? safeYmd(j.closed_date) || rd
        : null;
    if (rd && inYmdRange(rd, from, to)) return true;
    if (cd && inYmdRange(cd, from, to)) return true;
    return false;
  });
}

export function sumThroughputInRange(
  records: ThroughputRecord[],
  from: string,
  to: string,
): ThroughputSummary {
  let requested = 0;
  let closed = 0;
  let remaining = 0;
  let closedSamePeriod = 0;
  let closedBacklog = 0;

  for (const r of records) {
    const kind = resolveKind(r);
    const inRequestPeriod = inYmdRange(r.requestDate, from, to);
    if (inRequestPeriod) {
      requested += r.positionUnits;
      if (kind === 'remaining') remaining += r.positionUnits;
    }
    if (kind === 'filled' && r.closureDate && inYmdRange(r.closureDate, from, to)) {
      closed += r.positionUnits;
      if (inRequestPeriod) closedSamePeriod += r.positionUnits;
      else closedBacklog += r.positionUnits;
    }
  }

  return { requested, closed, remaining, closedSamePeriod, closedBacklog };
}

/**
 * หาได้แล้ว / ยกเลิก ของ cohort แยกสองแถวของ "สถานะทำงาน" (เจ้าของ 23 พ.ย. 2569 "เพิ่มปิดได้กับยกเลิกมาที")
 * แถวล่วงหน้า = กติกาเดียวกับใบเปิด (`isAdvanceBeforeRequiredDate`): ชนิดล่วงหน้า + วันต้องการยังไม่ถึง
 * 🔴 สองแถวรวมกันต้องเท่า `sumCohortStockByRequestDate` (ตัวนับเดียวกัน · อัตราที่ยกเลิกไม่นับเป็นหาได้)
 */
export type WorkDoneKind = 'filled' | 'cancelled';
export type CohortDoneCounts = { positions: number; requests: number };
export type CohortDoneSplit = Record<WorkDoneKind, { main: CohortDoneCounts; advance: CohortDoneCounts }>;

export function isAdvanceNotDueRecord(r: Pick<ThroughputRecord, 'leadKind' | 'requiredDate'>, todayYmd: string): boolean {
  const required = (r.requiredDate ?? '').slice(0, 10);
  return r.leadKind === 'advance' && required.length === 10 && required > todayYmd;
}

/**
 * สถานะของใบที่จบแล้ว ใบละสถานะเดียว (เจ้าของ 12 ธ.ค. 2569 Choice "ใบละสถานะเดียว แบบหน้าหลัก" · QA ข้อ 22)
 * ใบที่ยังเปิด (`openKeys`) ไม่อยู่ในนี้ · ปิดแล้ว = จบและได้คนอย่างน้อย 1 · ยกเลิก = จบโดยไม่ได้คนเลย
 * ⇒ ยังไม่ปิด + ปิดแล้ว + ยกเลิก = ใบขอทั้งหมด พอดี · คีย์ใบ = id เต็ม › เลขที่ใบ (ตัวเดียวกับ `cohortDoneRequestKeys`)
 */
export function cohortDoneRequestStates(
  records: ThroughputRecord[],
  from: string,
  to: string,
  openKeys: ReadonlySet<string>,
  todayYmd: string,
): Map<string, { kind: WorkDoneKind; advance: boolean }> {
  const out = new Map<string, { kind: WorkDoneKind; advance: boolean }>();
  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to)) continue;
    const kind = resolveKind(r);
    if (kind === 'remaining') continue;
    const key = r.jobId?.trim() || r.requestNo?.trim();
    if (!key || openKeys.has(key)) continue;
    const cur = out.get(key);
    const advance = isAdvanceNotDueRecord(r, todayYmd);
    if (!cur) out.set(key, { kind, advance });
    else {
      if (kind === 'filled') cur.kind = 'filled';
      if (advance) cur.advance = true;
    }
  }
  return out;
}

export function sumCohortDoneByAdvance(
  records: ThroughputRecord[],
  from: string,
  to: string,
  todayYmd: string,
  /** มี = จำนวนใบนับใบละสถานะเดียว (`cohortDoneRequestStates`) · อัตรายังนับทุกแถวเหมือนเดิม */
  openKeys?: ReadonlySet<string>,
): CohortDoneSplit {
  const cell = () => ({ positions: 0, ids: new Set<string>() });
  const acc = { filled: { main: cell(), advance: cell() }, cancelled: { main: cell(), advance: cell() } };
  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to)) continue;
    const kind = resolveKind(r);
    if (kind === 'remaining') continue;
    const c = acc[kind][isAdvanceNotDueRecord(r, todayYmd) ? 'advance' : 'main'];
    c.positions += r.positionUnits;
    const id = r.requestNo?.trim();
    if (id && !openKeys) c.ids.add(id);
  }
  if (openKeys) {
    for (const [key, st] of cohortDoneRequestStates(records, from, to, openKeys, todayYmd)) acc[st.kind][st.advance ? 'advance' : 'main'].ids.add(key);
  }
  const out = (c: ReturnType<typeof cell>): CohortDoneCounts => ({ positions: c.positions, requests: c.ids.size });
  return {
    filled: { main: out(acc.filled.main), advance: out(acc.filled.advance) },
    cancelled: { main: out(acc.cancelled.main), advance: out(acc.cancelled.advance) },
  };
}

/** คีย์ใบ (id เต็ม › เลขที่ใบ) ของใบที่มีอัตราปิดแล้ว/ยกเลิกในช่วง — นับ "ใบขอทั้งหมด" ไม่ให้ซ้ำกับใบเปิด */
export function cohortDoneRequestKeys(records: ThroughputRecord[], from: string, to: string, todayYmd: string): { all: string[]; advance: string[] } {
  const all = new Set<string>();
  const advance = new Set<string>();
  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to) || resolveKind(r) === 'remaining') continue;
    const key = r.jobId?.trim() || r.requestNo?.trim();
    if (!key) continue;
    all.add(key);
    if (isAdvanceNotDueRecord(r, todayYmd)) advance.add(key);
  }
  return { all: [...all], advance: [...advance] };
}

/**
 * เทียบรายเดือนของกล่อง "ใบขอทั้งหมด" (เจ้าของ 23 พ.ย. 2569 "กดทั้งหมดก็เทียบเดือนให้ดูว่าเดือนไหนเข้าเยอะ เดือนไหนปิดเยอะ ยกเลิกเยอะ")
 * เดือน = เดือนของวันอ้างอิงใบ (`requestDate` = วันที่ต้องการคน · ตัวเดียวกับการ์ด เข้ามา/ปิดแล้ว/ยกเลิก)
 * ทุกเดือนในช่วงอยู่ครบแม้เป็น 0 · ต่อเดือน เข้ามา = ปิดแล้ว + ยกเลิก + เหลือหา · ผลรวมปิดแล้ว/ยกเลิก = กล่องด้านบน
 */
export type WorkMonthRow = { month: string; requested: number; filled: number; cancelled: number; remaining: number };
export function buildWorkMonths(records: ThroughputRecord[], from: string, to: string, filter?: (r: ThroughputRecord) => boolean): WorkMonthRow[] {
  const rows = new Map<string, WorkMonthRow>();
  const start = from.slice(0, 7);
  const end = to.slice(0, 7);
  let [y, m] = start.split('-').map(Number);
  for (let guard = 0; guard < 400 && Number.isFinite(y) && Number.isFinite(m); guard += 1) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) break;
    rows.set(key, { month: key, requested: 0, filled: 0, cancelled: 0, remaining: 0 });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to) || (filter && !filter(r))) continue;
    const row = rows.get(r.requestDate.slice(0, 7));
    if (!row) continue;
    const units = Number(r.positionUnits) || 0;
    row.requested += units;
    const kind = resolveKind(r);
    if (kind === 'filled') row.filled += units;
    else if (kind === 'cancelled') row.cancelled += units;
    else row.remaining += units;
  }
  return [...rows.values()];
}

/** cohort ตามเดือน/ช่วงที่เปิดใบ — รวมปิดแล้ว (ไม่ใช่แค่ใบเปิดใน feed) */
export function sumCohortStockByRequestDate(
  records: ThroughputRecord[],
  from: string,
  to: string,
): CohortStockSummary {
  let requestPositions = 0;
  let filledPositions = 0;
  let cancelledPositions = 0;
  let remainingPositions = 0;
  const all = new Set<string>();
  const filledIds = new Set<string>();
  const cancelledIds = new Set<string>();
  const remainingIds = new Set<string>();

  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to)) continue;
    const kind = resolveKind(r);
    requestPositions += r.positionUnits;
    const id = r.requestNo?.trim();
    if (id) all.add(id);

    if (kind === 'filled') {
      filledPositions += r.positionUnits;
      if (id) filledIds.add(id);
    } else if (kind === 'cancelled') {
      cancelledPositions += r.positionUnits;
      if (id) cancelledIds.add(id);
    } else {
      remainingPositions += r.positionUnits;
      if (id) remainingIds.add(id);
    }
  }

  return {
    requestPositions,
    filledPositions,
    cancelledPositions,
    remainingPositions,
    requestCount: all.size,
    filledRequestCount: filledIds.size,
    cancelledRequestCount: cancelledIds.size,
    remainingRequestCount: remainingIds.size,
  };
}

/**
 * อัตราที่ยังต้องหาต่อใบ ของใบที่ต้องการคนในช่วง — ชุดเดียวกับ `sumCohortStockByRequestDate` (ผลรวม = `remainingPositions`)
 * ใช้แยกกล่องสถานะทำงานให้มาจากใบชุดเดียวกับกล่อง "ทั้งหมด" (23 พ.ย. 2569 เจ้าของเห็น "ถึงเวลาหาแล้ว 18 + ล่วงหน้า 0 = 17")
 * คีย์ = `requestNo` ของ record (ใบขอชั่วคราวมีคำนำหน้า) · จับกับใบด้วย `throughputKeysOfJob`
 */
export function cohortRemainingByRequest(records: ThroughputRecord[], from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of records) {
    if (!inYmdRange(r.requestDate, from, to) || resolveKind(r) !== 'remaining') continue;
    const id = r.requestNo?.trim();
    if (!id) continue;
    out.set(id, (out.get(id) ?? 0) + r.positionUnits);
  }
  return out;
}

/**
 * คีย์ที่เป็นไปได้ของใบใน feed เทียบกับ `requestNo` ของ throughput (เรียงจากแน่นอนสุด) — ใบ ERP = เลขที่ใบ · ใบขอชั่วคราว = คำนำหน้า + เลขที่ใบ
 * ลองทุกรหัสแบบ `buildRequestKeySet` (บางเส้นตั้ง externalId บางเส้นไม่ได้ตั้ง) · ใบขอชั่วคราวห้ามใช้เลขเปล่า (ซ้ำใบจริงได้)
 */
export function throughputKeysOfJob(j: Pick<JobRequest, 'id' | 'request_no'> & { externalId?: string | null }): string[] {
  const id = (j.id || '').trim();
  if (id.startsWith('siamraj-pre:')) return [`${PREQUEST_LEDGER_PREFIX}${id.slice('siamraj-pre:'.length).trim()}`];
  const out = [(j.externalId || '').trim(), id.startsWith('siamraj-sql:') ? id.slice('siamraj-sql:'.length).trim() : '', (j.request_no || '').trim()];
  return [...new Set(out.filter(Boolean))];
}

export function buildStockKpisFromCohort(
  summary: CohortStockSummary,
  _scopeHint: string,
): DashboardKpi[] {
  const posReq = (positions: number, requests: number) =>
    `${positions.toLocaleString('th-TH')} อัตรา · ${requests.toLocaleString('th-TH')} ใบขอ`;

  return [
    {
      id: 'total_requests',
      label: 'เข้ามา',
      value: summary.requestPositions,
      secondaryCount: summary.requestCount,
      secondaryLabel: 'ใบขอ',
      description: `อัตราที่ต้องการคนในช่วง · ${posReq(summary.requestPositions, summary.requestCount)} · ไม่หายเมื่อปิด/ยกเลิก`,
      trendPercent: null,
    },
    {
      id: 'closed',
      label: 'หาได้แล้ว',
      value: summary.filledPositions,
      secondaryCount: summary.filledRequestCount,
      secondaryLabel: 'ใบขอที่มีการหาได้',
      description: posReq(summary.filledPositions, summary.filledRequestCount),
      trendPercent: null,
    },
    {
      id: 'cancelled',
      label: 'ยกเลิก',
      value: summary.cancelledPositions,
      secondaryCount: summary.cancelledRequestCount,
      secondaryLabel: 'ใบขอ',
      description: posReq(summary.cancelledPositions, summary.cancelledRequestCount),
      trendPercent: null,
    },
    {
      id: 'remaining',
      label: 'เหลือหา',
      value: summary.remainingPositions,
      secondaryCount: summary.remainingRequestCount,
      secondaryLabel: 'ใบขอ',
      description: `ยังต้องหา · ${posReq(summary.remainingPositions, summary.remainingRequestCount)} · เข้ามา − ปิดแล้ว − ยกเลิก`,
      trendPercent: null,
    },
  ];
}

/**
 * กราฟรายเดือนแบบ cohort ตามเดือนที่เปิดใบ:
 * เข้ามาคงที่ · ปิด/ยกเลิก/คงเหลืออัปเดตตามสถานะปัจจุบัน
 * resignations/replacements/... = แตกยอด「เข้ามา」ตามประเภท (= รวมต้องเท่า requestedPositions)
 */
export function enrichActivityTrendWithThroughput(
  points: DashboardActivityTrendPoint[],
  records: ThroughputRecord[],
): DashboardActivityTrendPoint[] {
  const requestedMap = new Map<string, number>();
  const filledMap = new Map<string, number>();
  const cancelledMap = new Map<string, number>();
  const remainingMap = new Map<string, number>();
  const intakeByType = new Map<
    string,
    {
      resignation: number;
      replacement: number;
      increase_headcount: number;
      new_site: number;
      other: number;
    }
  >();

  const ensureType = (month: string) => {
    const cur = intakeByType.get(month) ?? {
      resignation: 0,
      replacement: 0,
      increase_headcount: 0,
      new_site: 0,
      other: 0,
    };
    intakeByType.set(month, cur);
    return cur;
  };

  for (const r of records) {
    const reqMonth = r.requestDate.slice(0, 7);
    requestedMap.set(reqMonth, (requestedMap.get(reqMonth) ?? 0) + r.positionUnits);
    const life = resolveLifecycleKind(r);
    const typed = ensureType(reqMonth);
    typed[life] += r.positionUnits;

    const kind = resolveKind(r);
    if (kind === 'filled') {
      filledMap.set(reqMonth, (filledMap.get(reqMonth) ?? 0) + r.positionUnits);
    } else if (kind === 'cancelled') {
      cancelledMap.set(reqMonth, (cancelledMap.get(reqMonth) ?? 0) + r.positionUnits);
    } else {
      remainingMap.set(reqMonth, (remainingMap.get(reqMonth) ?? 0) + r.positionUnits);
    }
  }

  return points.map((p) => {
    const month = p.date.slice(0, 7);
    const requested = requestedMap.get(month) ?? 0;
    const filled = filledMap.get(month) ?? 0;
    const cancelled = cancelledMap.get(month) ?? 0;
    const remaining =
      remainingMap.get(month) ?? Math.max(0, requested - filled - cancelled);
    const typed = intakeByType.get(month) ?? {
      resignation: 0,
      replacement: 0,
      increase_headcount: 0,
      new_site: 0,
      other: 0,
    };
    const closeRatePercent =
      requested > 0 ? Math.round((filled / requested) * 1000) / 10 : null;
    return {
      ...p,
      resignations: typed.resignation,
      replacements: typed.replacement,
      increaseHeadcount: typed.increase_headcount,
      newSite: typed.new_site,
      other: typed.other,
      newOpenings: typed.increase_headcount + typed.new_site + typed.other,
      requestedPositions: requested,
      closedPositions: filled,
      filledPositions: filled,
      cancelledPositions: cancelled,
      remainingPositions: remaining,
      closeRatePercent,
    };
  });
}

function resolveLifecycleKind(
  r: ThroughputRecord,
): 'resignation' | 'replacement' | 'increase_headcount' | 'new_site' | 'other' {
  /** จำแนกจากรหัส/ชื่อ ERP ก่อน — กัน lifecycleKind ค้างเป็น other จาก deploy เก่า */
  const fromMeta = classifyFromErpMeta(r.requestActionCode, r.requestActionName);
  if (fromMeta !== 'other') return fromMeta;

  const raw = (r.lifecycleKind || '').trim();
  if (
    raw === 'resignation' ||
    raw === 'replacement' ||
    raw === 'increase_headcount' ||
    raw === 'new_site'
  ) {
    return raw;
  }
  if (raw === 'ลาออก' || raw === 'resignations') return 'resignation';
  if (raw === 'เปลี่ยนตัว' || raw === 'เปลี่ยนคน' || raw === 'replacements') return 'replacement';
  if (raw === 'เพิ่มอัตรา' || raw === 'increaseHeadcount') return 'increase_headcount';
  if (raw === 'เปิดไซต์' || raw === 'เปิดไซด์' || raw === 'newSite') return 'new_site';
  return 'other';
}

/** แม็ปรหัส/ชื่อ st_ms_request → ประเภท Life Cycle */
function classifyFromErpMeta(
  actionCode?: string | null,
  actionName?: string | null,
): 'resignation' | 'replacement' | 'increase_headcount' | 'new_site' | 'other' {
  const action = (actionName || '').trim();
  const codeRaw = (actionCode || '').trim();
  const code = codeRaw.toUpperCase();
  switch (codeRaw) {
    case '001':
      return 'new_site';
    case '002':
    case '003':
      return 'increase_headcount';
    case '004':
      return 'replacement';
    case '005':
    case '006':
    case '013':
    case '014':
      return 'resignation';
    default:
      break;
  }
  if (/ลาออก|พ้นสภาพ|ลาคลอด|ลาบวช|resign/i.test(action) || code === 'RESIGN') return 'resignation';
  if (/เปลี่ยนคน|เปลี่ยนตัว|ส่งคนแทน|replacement|ทดแทน/i.test(action) || code === 'REPLACE') {
    return 'replacement';
  }
  if (/เพิ่มอัตรา|เพิ่มคน|เพิ่มตำแหน่ง/i.test(action) || code === 'ADD' || code === 'INCREASE') {
    return 'increase_headcount';
  }
  if (/เปิดไซต์|เปิดไซท์|เปิดไซด์/i.test(action) || code === 'SITE' || code === 'NEWSITE') {
    return 'new_site';
  }
  return 'other';
}

/**
 * ทับเส้นคงเหลือด้วยอัตราจากคิวเปิด (เท่าการ์ดคงเหลือ)
 * — ไม่ใช้ remaining จาก throughput ที่รวมใบนอก staffing queue
 */
export function applyOpenQueueRemainingToActivityTrend(
  points: DashboardActivityTrendPoint[],
  openRemainingJobs: JobRequest[],
): DashboardActivityTrendPoint[] {
  const remainingMap = new Map<string, number>();
  for (const j of openRemainingJobs) {
    if (j.status === 'closed' || j.status === 'cancelled') continue;
    const rem = positionBreakdownFromJob(j).remainingPositions;
    if (rem <= 0) continue;
    const ymd = dashboardCohortYmd(j) || safeYmd(j.request_date) || safeYmd(j.submittedAt);
    if (!ymd) continue;
    const month = ymd.slice(0, 7);
    remainingMap.set(month, (remainingMap.get(month) ?? 0) + rem);
  }

  return points.map((p) => ({
    ...p,
    remainingPositions: remainingMap.get(p.date.slice(0, 7)) ?? 0,
  }));
}

/**
 * แท่ง "เข้ามารายเดือน" บน hero แบบไม่ขึ้นกับงวดที่เลือก (1 พ.ย. 2569 — Dashboard เปิดมาที่เดือนก่อน)
 * เลขเดียวกับ `requestedPositions` ของ `enrichActivityTrendWithThroughput` (รวม positionUnits ตามเดือนของ requestDate)
 * เดือนที่ไม่มีใบ = 0 (ห้ามหาย)
 */
export function monthlyIntakePoints(
  records: ThroughputRecord[],
  from: string,
  to: string,
): DashboardActivityTrendPoint[] {
  const sums = new Map<string, number>();
  for (const r of records) {
    if (!r.requestDate || r.requestDate < from || r.requestDate > to) continue;
    const m = r.requestDate.slice(0, 7);
    sums.set(m, (sums.get(m) ?? 0) + r.positionUnits);
  }
  const out: DashboardActivityTrendPoint[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push({
      date: `${key}-01`,
      label: `${TH_MONTH_SHORT[m - 1]} ${y + 543}`,
      resignations: 0,
      replacements: 0,
      newOpenings: 0,
      requestedPositions: sums.get(key) ?? 0,
    });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * ═══ ปิดแล้ว / ยกเลิก ตามวันเหตุการณ์ (เจ้าของ 30 พ.ย. 2569) — ชั้นคู่ขนานของ `sumCohortDoneByAdvance` ═══
 * "ปิดแล้วต้องนับว่าใบที่ปิดแล้วใน erp … นับวันที่แจ้งเข้าสิ่ว่าแจ้งเข้าวันไหน" · "กล่องยกเลิกก็นับวันที่ยกเลิกเหมือนกัน"
 * + "แล้วจะรู้ได้ไงว่าแจ้งเข้าไปกี่คน"
 * แถวมาจาก `?done=1` (`listSiamrajSqlServerDoneEvents`) — `closureDate` = วันแจ้งเข้าคนสุดท้าย (ปิดแล้ว) / วันยกเลิก (ยกเลิก)
 * แยกแถวล่วงหน้าด้วยกติกาเดียวกับใบเปิด (`isAdvanceNotDueRecord`)
 * แจ้งเข้า = ทุกการแจ้งเข้าในช่วง (รวมใบที่ยังหาไม่ครบ) · ของใบที่ปิดแล้ว = ไม่เกินอัตราที่ปิด (ส่วนที่เหลือ = แจ้งเข้าก่อนช่วง)
 */
export type DoneEventInform = { requestNo: string; departmentCode?: string; count: number };
export type DoneEventSplit = CohortDoneSplit & {
  /** แจ้งเข้าในช่วง (คน) ทุกใบ · ของใบที่ปิดในช่วง · ปิดแล้วที่แจ้งเข้าก่อนช่วง (อัตรา) — ชุดหลักรวมล่วงหน้า */
  informs: { main: DoneInformCounts; advance: DoneInformCounts };
};
export type DoneInformCounts = { all: number; onClosed: number; closedBefore: number };

export function sumDoneByEvent(
  records: readonly ThroughputRecord[],
  informs: readonly DoneEventInform[],
  from: string,
  to: string,
  todayYmd: string,
): DoneEventSplit {
  const cell = () => ({ positions: 0, ids: new Set<string>() });
  const acc = { filled: { main: cell(), advance: cell() }, cancelled: { main: cell(), advance: cell() } };
  const filledByReq = new Map<string, { units: number; advance: boolean }>();
  const advanceReq = new Set<string>();
  for (const r of records) {
    const kind = resolveKind(r);
    if (kind === 'remaining' || !r.closureDate || !inYmdRange(r.closureDate, from, to)) continue;
    const adv = isAdvanceNotDueRecord(r, todayYmd);
    const c = acc[kind][adv ? 'advance' : 'main'];
    c.positions += r.positionUnits;
    const id = r.requestNo?.trim();
    if (id) {
      c.ids.add(id);
      if (adv) advanceReq.add(id);
      if (kind === 'filled') filledByReq.set(id, { units: (filledByReq.get(id)?.units ?? 0) + r.positionUnits, advance: adv });
    }
  }
  const inf = () => ({ all: 0, onClosed: 0, closedBefore: 0 });
  const informMain = inf();
  const informAdv = inf();
  const seen = new Set<string>();
  for (const i of informs) {
    const id = i.requestNo.trim();
    const n = Math.max(0, Number(i.count) || 0);
    const target = advanceReq.has(id) ? informAdv : informMain;
    target.all += n;
    const f = filledByReq.get(id);
    if (f && !seen.has(id)) {
      seen.add(id);
      target.onClosed += Math.min(n, f.units);
    }
  }
  for (const [id, f] of filledByReq) {
    const target = f.advance ? informAdv : informMain;
    target.closedBefore += f.units;
  }
  informMain.closedBefore -= informMain.onClosed;
  informAdv.closedBefore -= informAdv.onClosed;
  const out = (c: ReturnType<typeof cell>): CohortDoneCounts => ({ positions: c.positions, requests: c.ids.size });
  return {
    filled: { main: out(acc.filled.main), advance: out(acc.filled.advance) },
    cancelled: { main: out(acc.cancelled.main), advance: out(acc.cancelled.advance) },
    informs: { main: informMain, advance: informAdv },
  };
}

/** เดือนของกล่องปิดแล้ว/ยกเลิกตามวันเหตุการณ์ — กราฟรายเดือนของกล่องใช้วันเดียวกับเลข */
export function doneEventMonth(r: Pick<ThroughputRecord, 'closureDate' | 'requestDate'>): string {
  return (r.closureDate || r.requestDate || '').slice(0, 7);
}

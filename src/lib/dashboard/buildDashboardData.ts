import {
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { th } from 'date-fns/locale';
import type { JobRequest } from '@/types';
import {
  AGE_DAYS_DISPLAY_BUCKETS,
  computeJobUrgency,
  countAgeDaysBreakdown,
} from '@/lib/jobUrgency';
import { sumJobPositionUnits, jobPositionUnits } from '@/lib/jobPositionUnits';
import { pickUnitOrganizationDisplayName, NO_SITE_CODE_LABEL } from '@/lib/unitGroupName';
import { buildPriorityWorkQueue } from '@/lib/dashboard/priorityWorkQueue';
import { jobRequestDateYmd } from '@/components/shared/DateRangeCalendarPicker';
import { toYmdBangkok, toYmdLocal } from '@/lib/dateTh';
import { dashboardCohortYmd } from '@/lib/jobUrgency';
import { buildRemainingBridge } from '@/lib/dashboard/remainingBridge';
import { kpiTrendWindow, withKpiTrend } from '@/lib/dashboard/kpiTrend';
import type {
  DashboardActivityTrendPoint,
  DashboardData,
  DashboardFilters,
  DashboardKpi,
  DashboardPeriodPreset,
  DashboardRecruiterOverview,
  DashboardResponsibleRole,
  DashboardUnitOverview,
  DashboardSlaStatus,
  DashboardSortDir,
  DashboardSortKey,
  DashboardStatusBreakdown,
  DashboardTaskStatus,
  DashboardWorkItem,
  DashboardRequestControlSummary,
} from './types';
import {
  enrichActivityTrendWithThroughput,
  applyOpenQueueRemainingToActivityTrend,
  filterJobsForThroughput,
  jobsToThroughputRecords,
  sumThroughputInRange,
  sumCohortStockByRequestDate,
  cohortDoneRequestStates,
  sumCohortDoneByAdvance,
  sumDoneByEvent,
  type DoneEventInform,
  type DoneEventSplit,
  cohortDoneRequestKeys,
  cohortRemainingByRequest,
  throughputKeysOfJob,
  type CohortDoneSplit,
  buildStockKpisFromCohort,
  type ThroughputRecord,
} from './throughput';
import {
  buildExecutiveInsights,
  buildFlowView,
  buildFulfillmentBreakdown,
  buildFullyClosedCohortSummary,
  buildFulfillmentCohortSummary,
  buildLifecycleInsights,
  buildLifecycleTrend,
  buildRequestCohortSummary,
  buildRequestControlSummary,
  buildSlaSummary,
} from './buildRequestControlSummaries';
import {
  buildRequestStates,
  computeRequestControlSummaryV3,
} from './requestControlLedger';
import {
  mapFlowV3,
  mapFulfillmentBreakdownV3,
  mapSlaSummaryFromStates,
  mapSummaryV3ToDashboard,
  statesToRequestControlRecords,
} from './requestControlBridge';
import { lifecycleKindLabel, buildLifecycleBoardFromStockSources } from './lifecycle';
import {
  formatWorkPersonsSummary,
  resolveUnitRequestWorkStatus,
  UNIT_REQUEST_WORK_STATUS_LABELS,
  type UnitRequestWorkStatus,
} from '@/lib/unitRequestWorkStatus';
import { sumWorkFlow, workFlowAdvanceOf, workFlowRemainingByKey, type WorkFlowRow, type WorkFlowTotals } from '@/lib/dashboard/workFlow';
import { WORK_DONE_LABEL, WORK_OPEN_LABEL, WORK_TOP_TOTAL_LABEL, workDoneBoxId, workTopTotalId, WORK_STATUS_ADVANCE_HINT, WORK_STATUS_ADVANCE_ID, WORK_STATUS_ADVANCE_LABEL, advanceStatusBoxId, isAdvanceStatusBoxId, workStatusBoxIdOf } from '@/lib/dashboard/workStatusBox';
import {
  jobToRequestControlRecord,
  jobsToRequestControlRecords,
  mergeRequestControlJobs,
  positionBreakdownFromJob,
  REQUEST_CONTROL_STATUS_LABELS,
  type RequestControlStatus,
} from '@/lib/requestControl';
import type { SlaStatus } from '@/lib/jobSla';
import { URGENCY_FILTER_OPTIONS } from '@/lib/jobUrgency';
import { rangeText, TH_MONTH_SHORT } from '@/lib/periodPick';

export type PeriodRange = {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  label: string;
  previousLabel: string;
};

export const DASHBOARD_STATUS_LABELS: Record<DashboardTaskStatus, string> = {
  pending: 'รอดำเนินการ',
  in_progress: 'กำลังดำเนินการ',
  completed: 'ปิดใบขอ',
  overdue: 'ล่าช้า',
  cancelled: 'ยกเลิก',
  at_risk: 'เสี่ยงล่าช้า',
};

export const DASHBOARD_STATUS_COLORS: Record<DashboardTaskStatus, string> = {
  pending: '#94a3b8',
  in_progress: '#3b82f6',
  completed: '#22c55e',
  overdue: '#ef4444',
  cancelled: '#64748b',
  at_risk: '#f59e0b',
};

export const DEFAULT_DASHBOARD_FILTERS: DashboardFilters = {
  periodPreset: 'this_month',
  search: '',
  queueStatus: 'all',
};

function safeYmd(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const ymd = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
}

function ageDays(job: JobRequest, today = new Date()): number {
  const ymd = jobRequestDateYmd(job);
  if (!ymd) return 0;
  const d = parseISO(ymd);
  return Number.isNaN(d.getTime()) ? 0 : differenceInCalendarDays(today, d);
}

function actionText(job: JobRequest): string {
  return (job.request_action_name || '').trim();
}

function actionCode(job: JobRequest): string {
  return (job.request_action_code || '').trim().toUpperCase();
}

export function isResignationRequest(job: JobRequest): boolean {
  const action = actionText(job);
  if (/ลาออก|resign/i.test(action) || actionCode(job) === 'RESIGN') return true;
  // Jarvis manual entries — ไม่ใช้ resigned_employee_name จาก Siamraj (map จาก staff_fullname ทุกใบ)
  if (!job.readOnly) {
    return Boolean(job.resigned_first_name?.trim() || job.resigned_last_name?.trim());
  }
  return false;
}

/** เปลี่ยนตัว / ส่งคนแทน */
export function isReplacementRequest(job: JobRequest): boolean {
  if (isResignationRequest(job)) return false;
  const action = actionText(job);
  return (
    job.send_replacement === true ||
    /เปลี่ยน|ส่งคนแทน|replacement/i.test(action)
  );
}

/** เปิดงานใหม่ — งานที่ไม่ใช่ลาออกหรือเปลี่ยนตัว */
export function isNewOpeningRequest(job: JobRequest): boolean {
  return !isResignationRequest(job) && !isReplacementRequest(job);
}

export type RequestActivityKind = 'resignation' | 'replacement' | 'new_opening';

/** จำแนกแต่ละใบขอเป็นหนึ่งหมวด — ผลรวม 3 หมวด = งานทั้งหมด */
export function classifyRequestActivity(job: JobRequest): RequestActivityKind {
  if (isResignationRequest(job)) return 'resignation';
  if (isReplacementRequest(job)) return 'replacement';
  return 'new_opening';
}

export function mapJobToTaskStatus(job: JobRequest, today = new Date()): DashboardTaskStatus {
  if (job.status === 'closed') return 'completed';
  if (job.status === 'cancelled') return 'cancelled';

  const age = ageDays(job, today);
  const required = safeYmd(job.required_date);
  const pastRequired =
    required && differenceInCalendarDays(today, parseISO(required)) > 0;

  if (pastRequired || age > 14) return 'overdue';

  const urgency = computeJobUrgency(job).kind;
  if (urgency === 'urgent' || urgency === 'retroactive' || (age >= 7 && age <= 14)) {
    return 'at_risk';
  }

  if (job.status === 'in_progress' || job.recruiter_name?.trim()) return 'in_progress';
  return 'pending';
}

export function mapJobToSlaStatus(job: JobRequest, today = new Date()): DashboardSlaStatus {
  if (job.status === 'closed' || job.status === 'cancelled') return 'on_track';

  const required = safeYmd(job.required_date);
  if (!required) return 'on_track';

  const daysToRequired = differenceInCalendarDays(parseISO(required), today);
  if (daysToRequired < 0) return 'breached';
  if (daysToRequired <= 3 || computeJobUrgency(job).kind === 'urgent') return 'at_risk';
  return 'on_track';
}

function priorityScore(status: DashboardTaskStatus): number {
  switch (status) {
    case 'overdue':
      return 0;
    case 'at_risk':
      return 1;
    case 'pending':
      return 2;
    case 'in_progress':
      return 3;
    case 'completed':
      return 4;
    case 'cancelled':
      return 5;
    default:
      return 9;
  }
}

function nextActionFor(job: JobRequest, status: DashboardTaskStatus): string {
  if (status === 'completed') return 'ปิดงานแล้ว';
  if (status === 'cancelled') return 'ยกเลิกแล้ว';
  if (!job.recruiter_name?.trim()) return 'มอบหมายสรรหา';
  if (!job.screener_name?.trim()) return 'มอบหมายคัดสรร';
  if (job.send_replacement == null && isResignationRequest(job)) return 'ระบุส่งคนแทน';
  const work = resolveUnitRequestWorkStatus(job.work_status);
  if (work === 'on_hold') return 'ตามเรื่องที่ชะลอ';
  if (work === 'evaluating') return 'เริ่ม/ตามประเมิน';
  if (work === 'waiting_inform') return 'ติดตามแจ้งเข้า';
  if (work === 'waiting_interview') return 'นัด/ตามสัมภาษณ์';
  if (work === 'waiting_result') return 'ตามผลสัมภาษณ์';
  if (work === 'waiting_start') return 'ตามเริ่มงาน';
  if (work === 'daily_work') return 'ตามงานรายวัน';
  if (work === 'daily_pay') return 'ตามจ่ายรายวัน';
  if (status === 'overdue') return 'ติดตามด่วน';
  if (status === 'at_risk') return 'ติดตามความคืบหน้า';
  return 'ดูรายละเอียด';
}

function controlStatusToDashboardStatus(
  controlStatus: RequestControlStatus,
  slaStatus: SlaStatus | undefined,
  job: JobRequest,
  today: Date,
): DashboardTaskStatus {
  if (slaStatus === 'breached') return 'overdue';
  if (slaStatus === 'at_risk') return 'at_risk';
  switch (controlStatus) {
    case 'fully_closed':
      return 'completed';
    case 'cancelled_full':
    case 'partially_filled_cancelled_remaining':
      return 'cancelled';
    case 'partial':
      return 'in_progress';
    case 'open':
    default:
      return mapJobToTaskStatus(job, today);
  }
}

function requestKindLabel(kind: string): string {
  return URGENCY_FILTER_OPTIONS.find((o) => o.value === kind)?.label ?? kind;
}

export function jobToWorkItem(job: JobRequest, today = new Date()): DashboardWorkItem {
  const rec = jobToRequestControlRecord(job, today);
  const status = controlStatusToDashboardStatus(rec.controlStatus, rec.slaStatus, job, today);
  const workStatus = resolveUnitRequestWorkStatus(job.work_status);
  return {
    id: job.id,
    requestNo: rec.requestNo,
    unitName: job.unit_name || '—',
    destination: job.location_address || '—',
    ownerName: job.recruiter_name?.trim() || '—',
    screenerName: job.screener_name?.trim() || '—',
    status,
    slaStatus: rec.slaStatus ?? mapJobToSlaStatus(job, today),
    priority: priorityScore(status),
    requestDate: jobRequestDateYmd(job) || job.created_at?.slice(0, 10) || '',
    requiredDate: safeYmd(job.required_date) || '',
    updatedAt: safeYmd(job.closed_date) || jobRequestDateYmd(job) || job.created_at?.slice(0, 10) || '',
    nextAction: nextActionFor(job, status),
    requestAction: job.request_action_name || '',
    sendReplacement: job.send_replacement ?? null,
    resignedName: job.resigned_employee_name?.trim() || '',
    isResignation: isResignationRequest(job),
    requestPositions: rec.requestPositions,
    filledPositions: rec.filledPositions,
    cancelledPositions: rec.cancelledPositions,
    remainingPositions: rec.remainingPositions,
    effectiveRequestDate: rec.effectiveRequestDate,
    slaDueDate: rec.slaDueDate ?? '',
    daysOverdue: rec.daysOverdue ?? 0,
    lifecycleKind: lifecycleKindLabel(rec.lifecycleKind, rec.requestActionName),
    requestKind: requestKindLabel(rec.requestKind),
    controlStatus: REQUEST_CONTROL_STATUS_LABELS[rec.controlStatus],
    workStatus,
    workStatusLabel: UNIT_REQUEST_WORK_STATUS_LABELS[workStatus],
    workPersonName: formatWorkPersonsSummary(
      job.work_persons,
      job.work_person_first_name,
      job.work_person_last_name,
    ),
    workStatusDate: job.work_status_date?.slice(0, 10) || '',
  };
}

export function resolvePeriodRange(
  preset: DashboardPeriodPreset,
  custom?: { from: string; to: string },
  now = new Date(),
): PeriodRange {
  const weekOpts = { weekStartsOn: 1 as const };

  let fromDate: Date;
  let toDate: Date;

  switch (preset) {
    case 'this_week':
      fromDate = startOfWeek(now, weekOpts);
      toDate = endOfWeek(now, weekOpts);
      break;
    case 'last_week': {
      const lw = subWeeks(now, 1);
      fromDate = startOfWeek(lw, weekOpts);
      toDate = endOfWeek(lw, weekOpts);
      break;
    }
    case 'last_month': {
      const lm = subMonths(now, 1);
      fromDate = startOfMonth(lm);
      toDate = endOfMonth(lm);
      break;
    }
    case 'custom':
      if (custom?.from && custom?.to) {
        fromDate = parseISO(custom.from);
        toDate = parseISO(custom.to);
      } else {
        fromDate = startOfMonth(now);
        toDate = endOfMonth(now);
      }
      break;
    case 'this_month':
    default:
      fromDate = startOfMonth(now);
      toDate = endOfMonth(now);
  }

  const from = toYmdLocal(fromDate);
  const to = toYmdLocal(toDate);
  const span = differenceInCalendarDays(toDate, fromDate) + 1;
  const previousToDate = subDays(fromDate, 1);
  const previousFromDate = subDays(previousToDate, span - 1);

  // "6–12 ต.ค. 2569" ปี พ.ศ. (เดิม date-fns 'yyyy' ให้ปี ค.ศ. "2026" · รูปวันที่เดียวทั้งระบบ 12 ต.ค. 2569)
  const label = rangeText(from, toYmdLocal(toDate));
  const previousLabel = rangeText(toYmdLocal(previousFromDate), toYmdLocal(previousToDate));

  const fullYearLabel = (() => {
    if (from !== `${fromDate.getFullYear()}-01-01`) return null;
    if (to !== `${fromDate.getFullYear()}-12-31`) return null;
    return `ปี ${fromDate.getFullYear() + 543}`;
  })();

  return {
    from,
    to,
    previousFrom: toYmdLocal(previousFromDate),
    previousTo: toYmdLocal(previousToDate),
    label: fullYearLabel ?? label,
    previousLabel,
  };
}

/** ช่วงแนวโน้มรายเดือน: ม.ค. ถึงสิ้นเดือนปัจจุบัน (เปรียบเทียบข้ามเดือน) */
export function resolveYearToDateTrendRange(now = new Date()): {
  from: string;
  to: string;
  label: string;
} {
  const fromDate = startOfMonth(new Date(now.getFullYear(), 0, 1));
  const toDate = endOfMonth(now);
  const from = toYmdLocal(fromDate);
  const to = toYmdLocal(toDate);
  const label = `${monthYearTh(fromDate)} – ${monthYearTh(toDate)}`;
  return { from, to, label };
}

/**
 * โหมดทั้งหมด: กว้างพอให้ครอบคลุมใบเปิดใน feed
 * (คงเหลือรวมรายเดือน = การ์ดคงเหลือ เมื่อชุดใบตรงกัน)
 */
export function resolveOpenStockTrendRange(
  openJobs: JobRequest[],
  now = new Date(),
): {
  from: string;
  to: string;
  label: string;
} {
  const ytd = resolveYearToDateTrendRange(now);
  let earliest = ytd.from;
  // ปลายช่วงต้องครอบใบเปิดที่ต้องการคนเดือนหน้าด้วย (QA 12 ธ.ค. 2569 ข้อ 22 — ใบล่วงหน้า ม.ค.–ก.พ. 2570
  // 46 ใบ / 53 อัตรา หลุดจากการ์ดชนิดใบขอ ทั้งที่การ์ดใบขอทั้งหมดนับ)
  let latest = ytd.to;
  for (const j of openJobs) {
    const ymd = dashboardCohortYmd(j);
    if (ymd && ymd < earliest) earliest = `${ymd.slice(0, 7)}-01`;
    if (ymd && ymd > latest) latest = toYmdLocal(endOfMonth(parseISO(ymd)));
  }
  if (earliest >= ytd.from && latest <= ytd.to) return ytd;
  const fromDate = parseISO(earliest);
  const toDate = parseISO(latest);
  return {
    from: earliest,
    to: latest,
    label: `${monthYearTh(fromDate)} – ${monthYearTh(toDate)}`,
  };
}

function inYmdRange(ymd: string, from: string, to: string): boolean {
  return ymd >= from && ymd <= to;
}

export function filterJobsByRequestDate(jobs: JobRequest[], from: string, to: string, today = new Date()): JobRequest[] {
  void today;
  return jobs.filter((j) => {
    // งวด = วันที่ต้องการคน (fallback วันที่กรอก) — เจ้าของเคาะ 20 ส.ค. 2569
    const ymd = dashboardCohortYmd(j) || safeYmd(j.request_date) || safeYmd(j.submittedAt);
    return ymd ? inYmdRange(ymd, from, to) : false;
  });
}

/**
 * ช่วงวันที่เริ่มต้นสำหรับ Dashboard = **ทั้งหมด** (null) — เลขเหลือหาเท่าหน้าหลักตั้งแต่เปิดหน้า
 * เจ้าของ 11 ธ.ค. 2569 Choice "Dashboard เปิดมาที่ ทั้งหมด" (QA 5 ธ.ค. ข้อ 20/22: เปิดมาที่เดือนนี้แล้ว
 * เหลือหาไม่เท่าหน้าหลัก และ "ค้าง 30 วันขึ้นไป" ขึ้น 0 เสมอ) · แทน "เดือนนี้" ของ 9 พ.ย. 2569
 * อยากดูเดือนไหนกด "เดือนนี้" / "เดือนก่อน" / เลือกเดือนในตัวกรอง
 */
export function defaultDashboardDateRange(): { from: string; to: string } | null {
  return null;
}

function trendPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function countByStatus(jobs: JobRequest[], today: Date): Record<DashboardTaskStatus, number> {
  const counts: Record<DashboardTaskStatus, number> = {
    pending: 0,
    in_progress: 0,
    completed: 0,
    overdue: 0,
    cancelled: 0,
    at_risk: 0,
  };
  for (const j of jobs) {
    const units = jobPositionUnits(j);
    counts[mapJobToTaskStatus(j, today)] += units;
  }
  return counts;
}

function sumOpenRemainingPositions(jobs: JobRequest[]): number {
  return jobs
    .filter((j) => j.status !== 'closed' && j.status !== 'cancelled')
    .reduce((sum, j) => sum + jobPositionUnits(j), 0);
}

/** สรุปโหมดทั้งหมด — ไม่มีงวด: เหลือหา = ใบเปิดทั้งหมด (ตรงหน้ารายการหน่วยงาน) */
function buildAllOpenControlSummary(remaining: {
  remainingPositions: number;
  remainingRequests: number;
}): DashboardRequestControlSummary {
  const { remainingPositions, remainingRequests } = remaining;
  return {
    carriedOverPositions: remainingPositions,
    carriedOverRequests: remainingRequests,
    newRequestPositions: 0,
    newRequestRequests: 0,
    totalWorkloadPositions: remainingPositions,
    totalWorkloadRequests: remainingRequests,
    filledPositionsThisPeriod: 0,
    filledPositionsFromOldRequests: 0,
    filledPositionsFromCurrentMonthRequests: 0,
    fullyClosedPositionsThisPeriod: 0,
    fullyClosedRequestsThisPeriod: 0,
    partialRequests: 0,
    partialPositions: 0,
    cancelledPositionsThisPeriod: 0,
    cancelledRequestsThisPeriod: 0,
    remainingPositions,
    remainingRequests,
    endingBacklogPositions: remainingPositions,
    endingBacklogRequests: remainingRequests,
    startingBacklogPositions: remainingPositions,
    netBacklogChange: 0,
    resignationRequestPositions: 0,
    fillRatePercent: 0,
    fullCloseRatePercent: 0,
    fullClosureRatePercent: 0,
    backlogBurnRatePercent: 0,
    newDemandAbsorptionRatePercent: 0,
    resignationPressureRatio: 0,
    cancellationRatePercent: 0,
    fulfilledRequestsTouchedThisPeriod: 0,
    resolvedRequestsThisPeriod: 0,
    resolvedPositionsThisPeriod: 0,
    resolutionRatePercent: 0,
  };
}

/** เหลือหา: ทั้งหมด = ใบเปิดทุกใบ · มีงวด = เฉพาะใบที่**ต้องการคน**ในช่วง (want_date_from) */
function resolveRemainingKpi(
  openJobs: JobRequest[],
  period: PeriodRange | null,
  today: Date,
): { remainingPositions: number; remainingRequests: number } {
  let jobs = openJobs.filter((j) => j.status !== 'closed' && j.status !== 'cancelled');
  if (period) {
    jobs = filterJobsByRequestDate(jobs, period.from, period.to, today);
  }
  return {
    remainingPositions: jobs.reduce((sum, j) => sum + positionBreakdownFromJob(j).remainingPositions, 0),
    remainingRequests: jobs.filter((j) => positionBreakdownFromJob(j).remainingPositions > 0).length,
  };
}

/** ใบเปิดในสต็อก KPI — ทั้งหมด หรือเฉพาะใบที่**ต้องการคน**ในช่วง (want_date_from) */
function resolveOpenJobsForStockKpi(
  openJobs: JobRequest[],
  period: PeriodRange | null,
  today: Date,
): JobRequest[] {
  let jobs = openJobs.filter((j) => j.status !== 'closed' && j.status !== 'cancelled');
  if (period) {
    jobs = filterJobsByRequestDate(jobs, period.from, period.to, today);
  }
  return jobs;
}

/** ใบที่ยังต้องหาคน (ไม่ปิด/ไม่ยกเลิก + เหลืออัตรา) — ชุดที่กล่องสถานะทำงานนับ */
export function openRemainingJobsOf(jobs: readonly JobRequest[]): JobRequest[] {
  return jobs.filter((j) => j.status !== 'closed' && j.status !== 'cancelled' && positionBreakdownFromJob(j).remainingPositions > 0);
}

/** KPI สถานะทำงาน (นับอัตรา/ตำแหน่ง): ทั้งหมด = ผลรวมสถานะ · คงเหลือตำแหน่งอยู่แถว stock แยก
 *  totalOverride: โหมดมีงวดส่งยอด cohort มาให้ "ทั้งหมด" เท่าการ์ดคงเหลือ (ใบนอก feed ไม่มี work_status ให้แจก leaf)
 *  🔴 29 ต.ค. 2569 (เจ้าของ "การนับคงเดิมไว้ก่อน" · ร่าง 2): ใบขอชั่วคราว (`siamraj-pre:`) ไม่อยู่ในกล่องสถานะ —
 *  แยกกล่องของมันเอง · เดิม "ทั้งหมด" 326 แต่กล่องย่อยรวมใบชั่วคราวเป็น 370 → กดแล้วเลขไม่ตรงกล่อง
 *  🔴 18 พ.ย. 2569 ถอดกล่องแยกแล้ว — ใบชั่วคราวนับเข้ากล่องตามสถานะ (เจ้าของ "แยกออกมาทำไม ฉันสั่งไว้หรอ")
 *  ยอด cohort ที่เกินผลรวมสถานะ (ใบ ERP ที่ไม่อยู่ใน feed) ขึ้นเป็นกล่อง "ไม่มีสถานะ" ให้บวกกันลงตัว
 *  🔴 2 พ.ย. 2569 (เจ้าของ "เอา ใบขอชั่วคราวด้วย" หลังถามว่าทำไม เหลือหา 410 ≠ ทั้งหมด 374): โหมดทั้งหมด "ทั้งหมด" = ผลรวมสถานะ + ใบขอชั่วคราว
 *  = เท่าการ์ดเหลือหา · กล่องย่อยยังเป็นใบจริง บวกกล่องใบขอชั่วคราวข้างล่างแล้วลงตัว · โหมดมีงวดคงเดิม (เหลือหาเป็น cohort ERP ไม่มีใบชั่วคราวอยู่แล้ว) */
const emptyStatusCounts = (): Record<UnitRequestWorkStatus, number> => ({
  in_progress: 0,
  on_hold: 0,
  evaluating: 0,
  waiting_inform: 0,
  waiting_interview: 0,
  waiting_result: 0,
  waiting_start: 0,
  daily_work: 0,
  daily_pay: 0,
});

/** สถานะเรียงตามกล่องบนจอ (กำลังดำเนินการ → ชะลอ → … → จ่ายรายวัน) */
const STATUS_BOX_ORDER: readonly UnitRequestWorkStatus[] = [
  'in_progress',
  'on_hold',
  'evaluating',
  'waiting_inform',
  'waiting_interview',
  'waiting_result',
  'waiting_start',
  'daily_work',
  'daily_pay',
];

/**
 * กล่องสถานะทำงานของ Dashboard — สองแถว (เจ้าของ 22 พ.ย. 2569)
 * แถวบน `main` = ทั้งหมด + ใบที่ถึงเวลาหาแล้วแยกตามสถานะ · แถวล่าง `advance` = ล่วงหน้า (ยังไม่ถึงวันต้องการ) + แยกตามสถานะเดียวกัน
 * ใบไหนอยู่แถวไหน = `workStatusBoxIdOf` ตัวเดียวกับรายการตอนกดกล่อง · สองแถวรวมกัน = ทั้งหมด
 */
function buildWorkStatusKpis(
  jobs: JobRequest[],
  periodLabel?: string | null,
  totalOverride?: { positions: number; requests: number },
  today: Date = new Date(),
  /**
   * โหมดมีงวด: อัตราที่ยังต้องหาต่อใบจากชุดเดียวกับ `totalOverride` (`cohortRemainingByRequest`) — ใบนอกชุด = ไม่นับ
   * 🔴 23 พ.ย. 2569 เดิมนับจากใบใน feed ด้วยกติกาวันคนละแบบ ⇒ "ถึงเวลาหาแล้ว 18 + ล่วงหน้า 0 = 17" บวกไม่ลงตัว
   */
  cohortUnitsByKey?: Map<string, number>,
): { main: DashboardKpi[]; advance: DashboardKpi[] } {
  const group = () => ({ positions: emptyStatusCounts(), requests: emptyStatusCounts(), replacement: { yes: 0, no: 0, unset: 0 } });
  // กำลังดำเนินการสรรหา แยกตามช่อง "ส่งคนแทน" ในหน้าใบขอ (เจ้าของ 18 พ.ย. 2569) — สามค่าเหมือนหน้าใบขอ ยังไม่ระบุ ห้ามยุบเข้าไม่ส่ง
  const main = group();
  const advance = group();
  // 🔴 18 พ.ย. 2569 เจ้าของ "แยกใบขอชั่วคราวออกมาทำไม ฉันสั่งไว้หรอ" — ใบขอชั่วคราวนับรวมตามสถานะ (ข้อเคาะ 11 พ.ย. "นับรวมเหมือนหน้าหลัก")
  const usedKeys = new Set<string>();
  for (const j of jobs) {
    const status = resolveUnitRequestWorkStatus(j.work_status);
    let units: number;
    if (cohortUnitsByKey) {
      const key = throughputKeysOfJob(j).find((k) => cohortUnitsByKey.has(k));
      if (!key || usedKeys.has(key)) continue;
      usedKeys.add(key);
      units = cohortUnitsByKey.get(key) ?? 0;
    } else units = positionBreakdownFromJob(j).remainingPositions;
    if (units <= 0) continue;
    const g = isAdvanceStatusBoxId(workStatusBoxIdOf(j, today)) ? advance : main;
    g.positions[status] += units;
    g.requests[status] += 1;
    if (status === 'in_progress') g.replacement[j.send_replacement === true ? 'yes' : j.send_replacement === false ? 'no' : 'unset'] += units;
  }
  const sumOf = (c: Record<UnitRequestWorkStatus, number>) => Object.values(c).reduce((s, n) => s + n, 0);
  const mainTotal = sumOf(main.positions);
  const mainRequests = sumOf(main.requests);
  const advanceTotal = sumOf(advance.positions);
  const advanceRequests = sumOf(advance.requests);
  const leafTotal = mainTotal + advanceTotal;
  const leafRequests = mainRequests + advanceRequests;
  // 🔴 QA 15 พ.ย. 2569: โหมดมีงวดยอด cohort รวมใบขอชั่วคราวแล้ว ⇒ ส่วนที่เกินผลรวมสถานะขึ้นเป็น "ไม่มีสถานะ" (ไม่นับซ้ำ)
  const total = totalOverride?.positions ?? leafTotal;
  const totalRequests = totalOverride?.requests ?? leafRequests;
  const nonePositions = Math.max(total - leafTotal, 0);
  const noneRequests = Math.max(totalRequests - leafRequests, 0);
  const scopeHint = periodLabel ? `ใบเปิดในช่วงที่เลือก` : `ใบเปิดทั้งหมด`;
  const n = (v: number) => v.toLocaleString('th-TH');
  const leaf = (g: ReturnType<typeof group>, id: string, status: UnitRequestWorkStatus): DashboardKpi => ({
    id,
    label: status === 'in_progress' ? 'กำลังดำเนินการสรรหา' : UNIT_REQUEST_WORK_STATUS_LABELS[status],
    value: g.positions[status],
    secondaryCount: g.requests[status],
    secondaryLabel: 'ใบขอ',
    description:
      status === 'in_progress'
        ? `${scopeHint} · ส่งคนแทน ${n(g.replacement.yes)} + ไม่ส่งคนแทน ${n(g.replacement.no)} + ยังไม่ระบุ ${n(g.replacement.unset)} = ${n(g.positions.in_progress)} อัตรา · ${n(g.requests.in_progress)} ใบ`
        : `${scopeHint} · ${n(g.positions[status])} อัตรา · ${n(g.requests[status])} ใบ`,
    trendPercent: null,
  });

  const mainKpis: DashboardKpi[] = [
    {
      id: 'work_status_total',
      label: 'ทั้งหมด',
      value: total,
      secondaryCount: totalRequests,
      secondaryLabel: 'ใบขอ',
      description:
        nonePositions > 0
          ? `${scopeHint} · ถึงเวลาหาแล้ว ${n(mainTotal)} + ล่วงหน้า ${n(advanceTotal)} + ไม่มีสถานะ ${n(nonePositions)} = ${n(total)} อัตรา · ${n(totalRequests)} ใบ`
          : `${scopeHint} · ถึงเวลาหาแล้ว ${n(mainTotal)} + ล่วงหน้า ${n(advanceTotal)} = ${n(total)} อัตรา · ${n(totalRequests)} ใบ`,
      trendPercent: null,
    },
    ...STATUS_BOX_ORDER.map((status) => leaf(main, `work_status_${status}`, status)),
    ...(nonePositions > 0
      ? [
          {
            id: 'work_status_none',
            label: 'ไม่มีสถานะ',
            value: nonePositions,
            secondaryCount: noneRequests,
            secondaryLabel: 'ใบขอ',
            description: `${n(nonePositions)} อัตรา · ${n(noneRequests)} ใบ`,
            trendPercent: null,
          } satisfies DashboardKpi,
        ]
      : []),
  ];
  const advanceKpis: DashboardKpi[] = [
    {
      id: WORK_STATUS_ADVANCE_ID,
      label: WORK_STATUS_ADVANCE_LABEL,
      value: advanceTotal,
      secondaryCount: advanceRequests,
      secondaryLabel: 'ใบขอ',
      description: `${scopeHint} · ${WORK_STATUS_ADVANCE_HINT} · ${n(advanceTotal)} อัตรา · ${n(advanceRequests)} ใบ`,
      trendPercent: null,
    },
    ...STATUS_BOX_ORDER.map((status) => leaf(advance, advanceStatusBoxId(status), status)),
  ];
  return { main: mainKpis, advance: advanceKpis };
}

const thn = (v: number) => v.toLocaleString('th-TH');
/** ใบขอทั้งหมด − ปิดแล้ว − ยกเลิก = เหลือหา — บรรทัดเล็กของกล่องเหลือหา (ทั้งสองหน่วย) */
function flowRemainLine(t: WorkFlowTotals): string {
  const total = t.carryIn + t.newPositions + t.replacement;
  const totalReq = t.carryRequests + t.newRequests;
  return `${thn(total)} − ${thn(t.filled + t.replacement)} − ${thn(t.cancelled)} = ${thn(t.remaining)} อัตรา · ${thn(totalReq)} − ${thn(t.closedRequests)} − ${thn(t.cancelledRequests)} = ${thn(t.openRequests)} ใบ`;
}
function withFlowRemainLines(rows: { main: DashboardKpi[]; advance: DashboardKpi[] }, flow: { main: WorkFlowTotals; advance: WorkFlowTotals }): void {
  if (rows.main[0]) rows.main[0] = { ...rows.main[0], description: flowRemainLine(flow.main) };
  if (rows.advance[0]) rows.advance[0] = { ...rows.advance[0], description: flowRemainLine(flow.advance) };
}

/** แถวบนของสมการเดียว: ใบขอทั้งหมด (ยกมา + ขอใหม่) · ปิดแล้ว (หาได้แล้ว) · ยกเลิก — ชื่อกล่องเดิม (เจ้าของ "ไม่เปลี่ยนชื่อ") */
function flowTopKpis(t: WorkFlowTotals, advance: boolean): DashboardKpi[] {
  const total = t.carryIn + t.newPositions + t.replacement;
  const found = t.filled + t.replacement;
  const totalReq = t.carryRequests + t.newRequests;
  const from = (n: number, req: number) => (n === req ? '' : ` จาก ${thn(n)} ใบ`);
  // % ปิดแล้ว = หาได้แล้ว ÷ (ใบขอทั้งหมด − ยกเลิก) — เจ้าของ 1 ธ.ค. 2569 "ใบขอทั้งหมด - ยกเลิก แล้วปิดแล้วก็คิด % จากตรงนั้น"
  const doneBase = Math.max(0, total - t.cancelled);
  const donePct = doneBase > 0 ? Math.round((found / doneBase) * 100) : 0;
  return [
    {
      id: workTopTotalId(advance),
      label: WORK_TOP_TOTAL_LABEL,
      value: total,
      secondaryCount: totalReq,
      secondaryLabel: 'ใบขอ',
      description: `ยกมา ${thn(t.carryIn)} + ขอใหม่ ${thn(t.newPositions)} + ขอคนแทน ${thn(t.replacement)} = ${thn(total)} อัตรา · ยกมา ${thn(t.carryRequests)} + ขอใหม่ ${thn(t.newRequests)} = ${thn(totalReq)} ใบ`,
      trendPercent: null,
    },
    {
      id: workDoneBoxId('filled', advance),
      label: WORK_DONE_LABEL.filled,
      value: found,
      secondaryCount: t.closedRequests,
      secondaryLabel: 'ใบขอ',
      description: `${donePct}% ของ ${thn(total)} − ยกเลิก ${thn(t.cancelled)} = ${thn(doneBase)} อัตรา · ตามวันแจ้งเข้า · หาได้แล้ว ${thn(found)} อัตรา (คนแทน ${thn(t.replacement)})${from(t.filledFrom, t.closedRequests)} · ปิดแล้ว ${thn(t.closedRequests)} ใบ`,
      trendPercent: null,
      progressBase: doneBase,
    },
    {
      id: workDoneBoxId('cancelled', advance),
      label: WORK_DONE_LABEL.cancelled,
      value: t.cancelled,
      secondaryCount: t.cancelledRequests,
      secondaryLabel: 'ใบขอ',
      description: `ตามวันที่ยกเลิก · ${thn(t.cancelled)} อัตรา${from(t.cancelledFrom, t.cancelledRequests)} · ${thn(t.cancelledRequests)} ใบ`,
      trendPercent: null,
    },
  ];
}

/**
 * แถวบนสุดของสถานะทำงาน: ใบขอทั้งหมด · ปิดแล้ว · ยกเลิก (เจ้าของ 23 พ.ย. 2569) — ชุดหลัก = ทุกใบ (รวมล่วงหน้า) · ชุดล่วงหน้า = เฉพาะแถวล่วงหน้า
 * ใบขอทั้งหมด = "ทั้งหมด"/"ล่วงหน้า" ของแถวสถานะ (ยังต้องหา) + ปิดแล้ว + ยกเลิก · ปิดแล้ว/ยกเลิก = ยอดตามช่วงตัวเดียวกับการ์ดด้านบนของหน้า
 */
function buildWorkTopKpis(
  done: CohortDoneSplit,
  open: { all: { positions: number; requests: number }; advance: { positions: number; requests: number } },
  requests: { all: number; advance: number },
  scopeHint: string,
  /** ปิดแล้ว/ยกเลิกตามวันเหตุการณ์ (30 พ.ย. 2569) — มี = กล่องปิดแล้ว/ยกเลิกใช้ชุดนี้ · ใบขอทั้งหมดยังเป็น cohort วันต้องการคน */
  byEvent?: DoneEventSplit | null,
  /** สมการเดียว (30 พ.ย. 2569 ค่ำ) — มี = ทั้งแถวมาจากสมุดใบขอ ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา · ชนะ `byEvent` */
  flow?: { main: WorkFlowTotals; advance: WorkFlowTotals } | null,
): { main: DashboardKpi[]; advance: DashboardKpi[] } {
  const n = (v: number) => v.toLocaleString('th-TH');
  if (flow) return { main: flowTopKpis(flow.main, false), advance: flowTopKpis(flow.advance, true) };
  const doneOf = (src: CohortDoneSplit, kind: 'filled' | 'cancelled', advance: boolean) =>
    advance
      ? src[kind].advance
      : { positions: src[kind].main.positions + src[kind].advance.positions, requests: src[kind].main.requests + src[kind].advance.requests };
  const group = (advance: boolean): DashboardKpi[] => {
    const rest = advance ? open.advance : open.all;
    const filled = doneOf(done, 'filled', advance);
    const cancelled = doneOf(done, 'cancelled', advance);
    const total = rest.positions + filled.positions + cancelled.positions;
    const req = advance ? requests.advance : requests.all;
    const restLabel = WORK_OPEN_LABEL;
    const box = (kind: 'filled' | 'cancelled', c: { positions: number; requests: number }, description: string): DashboardKpi => ({
      id: workDoneBoxId(kind, advance),
      label: WORK_DONE_LABEL[kind],
      value: c.positions,
      secondaryCount: c.requests,
      secondaryLabel: 'ใบขอ',
      description,
      trendPercent: null,
    });
    const cohortLine = (c: { positions: number; requests: number }) => `${scopeHint} · ${n(c.positions)} อัตรา · ${n(c.requests)} ใบ`;
    let filledBox = box('filled', filled, cohortLine(filled));
    let cancelledBox = box('cancelled', cancelled, cohortLine(cancelled));
    if (byEvent) {
      // ปิดแล้ว = ใบที่ ERP ปิด นับเข้าวันแจ้งเข้าคนสุดท้าย · ยกเลิก = วันที่ยกเลิก — บวกลงตัวในกล่องตัวเอง
      const ef = doneOf(byEvent, 'filled', advance);
      const ec = doneOf(byEvent, 'cancelled', advance);
      const im = advance
        ? byEvent.informs.advance
        : {
            all: byEvent.informs.main.all + byEvent.informs.advance.all,
            onClosed: byEvent.informs.main.onClosed + byEvent.informs.advance.onClosed,
            closedBefore: byEvent.informs.main.closedBefore + byEvent.informs.advance.closedBefore,
          };
      filledBox = box(
        'filled',
        ef,
        `ตามวันแจ้งเข้า · ${n(ef.positions)} อัตรา = แจ้งเข้าในช่วง ${n(im.onClosed)} + ก่อนช่วง ${n(im.closedBefore)} · ${n(ef.requests)} ใบ · แจ้งเข้าในช่วง ${n(im.all)} คน = ใบปิดแล้ว ${n(im.onClosed)} + ใบ${WORK_OPEN_LABEL} ${n(im.all - im.onClosed)}`,
      );
      cancelledBox = box('cancelled', ec, `ตามวันที่ยกเลิก · ${n(ec.positions)} อัตรา · ${n(ec.requests)} ใบ`);
    }
    return [
      {
        id: workTopTotalId(advance),
        label: WORK_TOP_TOTAL_LABEL,
        value: total,
        secondaryCount: req,
        secondaryLabel: 'ใบขอ',
        description: `${byEvent ? `${scopeHint}: ` : ''}${restLabel} ${n(rest.positions)} + ปิดแล้ว ${n(filled.positions)} + ยกเลิก ${n(cancelled.positions)} = ${n(total)} อัตรา · ${n(req)} ใบ`,
        trendPercent: null,
      },
      filledBox,
      cancelledBox,
    ];
  };
  return { main: group(false), advance: group(true) };
}

/** KPI ชุดสั้น: เข้ามา / ปิดแล้ว / ยกเลิก / คงเหลือ (ตำแหน่ง) */
function buildStockKpis(jobs: JobRequest[], _periodLabel?: string | null): DashboardKpi[] {
  let requestPositions = 0;
  let filledPositions = 0;
  let cancelledPositions = 0;
  let remainingPositions = 0;
  let requestCount = 0;
  let filledRequestCount = 0;
  let cancelledRequestCount = 0;
  let remainingRequestCount = 0;

  for (const j of jobs) {
    const b = positionBreakdownFromJob(j);
    requestPositions += b.requestPositions;
    filledPositions += b.filledPositions;
    cancelledPositions += b.cancelledPositions;
    remainingPositions += b.remainingPositions;
    requestCount += 1;
    if (b.filledPositions > 0) filledRequestCount += 1;
    if (b.cancelledPositions > 0) cancelledRequestCount += 1;
    if (b.remainingPositions > 0) remainingRequestCount += 1;
  }

  const posReq = (positions: number, requests: number) =>
    `${positions.toLocaleString('th-TH')} อัตรา · ${requests.toLocaleString('th-TH')} ใบขอ`;

  return [
    {
      id: 'total_requests',
      label: 'เข้ามา',
      value: requestPositions,
      secondaryCount: requestCount,
      secondaryLabel: 'ใบขอ',
      description: `อัตราที่ขอ · ${posReq(requestPositions, requestCount)}`,
      trendPercent: null,
    },
    {
      id: 'closed',
      label: 'หาได้แล้ว',
      value: filledPositions,
      secondaryCount: filledRequestCount,
      secondaryLabel: 'ใบขอที่มีการหาได้',
      description: posReq(filledPositions, filledRequestCount),
      trendPercent: null,
    },
    {
      id: 'cancelled',
      label: 'ยกเลิก',
      value: cancelledPositions,
      secondaryCount: cancelledRequestCount,
      secondaryLabel: 'ใบขอ',
      description: posReq(cancelledPositions, cancelledRequestCount),
      trendPercent: null,
    },
    {
      id: 'remaining',
      label: 'เหลือหา',
      value: remainingPositions,
      secondaryCount: remainingRequestCount,
      secondaryLabel: 'ใบขอ',
      description: `ยังต้องหา · ${posReq(remainingPositions, remainingRequestCount)} · เข้ามา − ปิดแล้ว − ยกเลิก`,
      trendPercent: null,
    },
  ];
}

function buildKpis(
  current: JobRequest[],
  previous: JobRequest[],
  openJobs: JobRequest[],
  today: Date,
  hasPeriod: boolean,
  closedJobs: JobRequest[] = [],
  throughput?: {
    records: ThroughputRecord[];
    from: string;
    to: string;
    previousFrom: string;
    previousTo: string;
  },
): DashboardKpi[] {
  const curTotal = sumJobPositionUnits(current);
  const prevTotal = sumJobPositionUnits(previous);

  const throughputCur = throughput
    ? sumThroughputInRange(throughput.records, throughput.from, throughput.to)
    : null;
  const throughputPrev = throughput
    ? sumThroughputInRange(throughput.records, throughput.previousFrom, throughput.previousTo)
    : null;

  const requestedTotal = throughputCur?.requested ?? curTotal;
  const prevRequestedTotal = throughputPrev?.requested ?? prevTotal;
  const closedFromFeed = sumJobPositionUnits(closedJobs);
  const closedTotal =
    closedFromFeed > 0
      ? closedFromFeed
      : (throughputCur?.closed ?? 0);
  const prevClosedTotal = throughputPrev?.closed ?? 0;
  const closeRate = requestedTotal
    ? Math.round((closedTotal / requestedTotal) * 1000) / 10
    : 0;
  const prevCloseRate = prevRequestedTotal
    ? Math.round((prevClosedTotal / prevRequestedTotal) * 1000) / 10
    : 0;
  const closedBacklog = throughputCur?.closedBacklog ?? 0;
  const remainingTotal = hasPeriod
    ? (throughputCur?.remaining ?? sumOpenRemainingPositions(current))
    : sumOpenRemainingPositions(openJobs);
  const prevRemainingTotal = hasPeriod
    ? (throughputPrev?.remaining ?? sumOpenRemainingPositions(previous))
    : null;

  return [
    {
      id: 'total',
      label: 'งานทั้งหมด',
      value: requestedTotal,
      description: throughputCur
        ? 'ตำแหน่งที่ขอในช่วง (ย้อนหลัง=วันที่กรอก · ฉุกเฉิน/ล่วงหน้า=วันที่ต้องการ)'
        : hasPeriod
          ? 'ตำแหน่งเหลือหาตามตัวกรองในช่วงที่เลือก'
          : 'ตำแหน่งที่โหลดทั้งหมดตามตัวกรอง',
      trendPercent: trendPercent(requestedTotal, prevRequestedTotal),
    },
    {
      id: 'completed',
      label: 'ปิดใบงาน',
      value: closedTotal,
      description: throughputCur
        ? closedBacklog > 0
          ? `รวมงานค้างเก่าที่หาได้ในงวดนี้ ${closedBacklog.toLocaleString('th-TH')} อัตรา`
          : 'ตำแหน่งที่ปิดแล้วในช่วงที่เลือก'
        : closedFromFeed > 0
          ? 'ตำแหน่งที่ปิดแล้วจากรายการในช่วง'
          : 'ตำแหน่งที่ปิดงานแล้ว',
      trendPercent: trendPercent(closedTotal, prevClosedTotal),
    },
    {
      id: 'remaining',
      label: 'เหลือหาอีก',
      value: remainingTotal,
      description: hasPeriod
        ? 'ตำแหน่งเหลือหาจากใบขอในช่วงที่ยังเปิดอยู่'
        : 'ตำแหน่งเหลือหาที่ยังเปิดอยู่ทั้งหมด (ตามตัวกรอง)',
      trendPercent: hasPeriod && prevRemainingTotal != null
        ? trendPercent(remainingTotal, prevRemainingTotal)
        : null,
    },
    {
      id: 'success_rate',
      label: 'อัตราสำเร็จ',
      value: closeRate,
      description: '% ปิดได้เทียบขอมาในช่วงเดียวกัน',
      trendPercent: trendPercent(closeRate, prevCloseRate),
      format: 'percent',
    },
  ];
}

/** "ต.ค. 2569" — เดือน + ปี พ.ศ. (date-fns 'MMM yyyy' ให้ปี ค.ศ. เห็นบนจอเป็น "ต.ค. 2026") */
function monthYearTh(d: Date): string {
  return `${TH_MONTH_SHORT[d.getMonth()]} ${d.getFullYear() + 543}`;
}

function monthTrendLabel(d: Date, from: string, to: string): string {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return sameYear
    ? format(d, 'MMM', { locale: th })
    : monthYearTh(d);
}

function buildActivityTrend(jobs: JobRequest[], from: string, to: string, today = new Date()): DashboardActivityTrendPoint[] {
  void jobs;
  void today;
  /** โครงรายเดือนว่าง — เติมเข้ามา/ปิด/คงเหลือ + แตกประเภทจาก throughput ใน enrichActivityTrendWithThroughput */
  const points: DashboardActivityTrendPoint[] = [];
  let d = parseISO(`${from.slice(0, 7)}-01`);
  const endMonth = parseISO(`${to.slice(0, 7)}-01`);
  while (d <= endMonth) {
    const month = toYmdLocal(d).slice(0, 7);
    points.push({
      date: `${month}-01`,
      label: monthTrendLabel(d, from, to),
      resignations: 0,
      replacements: 0,
      newOpenings: 0,
      increaseHeadcount: 0,
      newSite: 0,
      other: 0,
    });
    d = addMonths(d, 1);
  }
  return points;
}

function buildStatusBreakdown(jobs: JobRequest[], today: Date): DashboardStatusBreakdown[] {
  const counts = countByStatus(jobs, today);
  return (Object.keys(counts) as DashboardTaskStatus[])
    .map((status) => ({
      status,
      label: DASHBOARD_STATUS_LABELS[status],
      count: counts[status],
      color: DASHBOARD_STATUS_COLORS[status],
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * ภาระงานตามรหัสไซต์ — group ด้วย `site_code` ไม่ใช่ชื่อหน่วยงาน
 *
 * ลูกค้ารายเดียวมีได้หลายไซต์ (ข้อมูลจริง: 147 รหัสไซต์ จาก 127 ชื่อลูกค้า) การ group
 * ด้วยชื่อจึงยุบหลายไซต์เป็นแท่งเดียวและมองไม่เห็นว่าไซต์ไหนหนักจริง
 * ใบที่ไม่มี `site_code` ไม่ถูกทิ้ง — รวมไว้ในถัง NO_SITE_CODE_LABEL ให้เห็นชัด
 */
function buildUnitOverview(jobs: JobRequest[], today: Date): DashboardUnitOverview[] {
  const map = new Map<string, { names: string[]; total: number; open: number; overdue: number }>();
  for (const j of jobs) {
    const rem = positionBreakdownFromJob(j).remainingPositions;
    if (rem <= 0) continue;
    if (j.status === 'closed' || j.status === 'cancelled') continue;
    const siteCode = j.site_code?.trim() || '';
    const row = map.get(siteCode) ?? { names: [], total: 0, open: 0, overdue: 0 };
    const rawName = j.unit_name?.trim();
    if (rawName) row.names.push(rawName);
    row.total += rem;
    row.open += rem;
    const st = mapJobToTaskStatus(j, today);
    if (st === 'overdue') row.overdue += rem;
    map.set(siteCode, row);
  }
  const totalAll = [...map.values()].reduce((s, r) => s + r.open, 0) || 1;
  return [...map.entries()]
    .map(([siteCode, row]) => ({
      name: siteCode || NO_SITE_CODE_LABEL,
      siteCode: siteCode || undefined,
      // ปกติ 1 ไซต์ = 1 ชื่อลูกค้า — ถ้าเจอหลายชื่อ (สะกดต่างกัน) เลือกชื่อกลางด้วย helper เดิม
      unitName: row.names.length > 0 ? pickUnitOrganizationDisplayName(row.names) : undefined,
      total: row.total,
      open: row.open,
      overdue: row.overdue,
      sharePercent: Math.round((row.open / totalAll) * 1000) / 10,
    }))
    .sort((a, b) => b.open - a.open || b.total - a.total || a.name.localeCompare(b.name, 'th'));
}

export function buildRecruiterOverview(
  jobs: JobRequest[],
  today: Date,
  closedJobs: JobRequest[] = [],
): DashboardRecruiterOverview[] {
  type Row = {
    name: string;
    role: DashboardResponsibleRole;
    total: number;
    completed: number;
    remaining: number;
  };
  const map = new Map<string, Row>();

  const add = (
    role: DashboardResponsibleRole,
    rawName: string | undefined,
    units: number,
    flags: { completed?: boolean; remaining?: boolean },
  ) => {
    const name = rawName?.trim() || 'ยังไม่มอบหมาย';
    const key = `${role}:${name}`;
    const row = map.get(key) ?? { name, role, total: 0, completed: 0, remaining: 0 };
    row.total += units;
    if (flags.completed) row.completed += units;
    if (flags.remaining) row.remaining += units;
    map.set(key, row);
  };

  for (const j of jobs) {
    const units = jobPositionUnits(j);
    const st = mapJobToTaskStatus(j, today);
    if (st === 'cancelled') {
      add('recruiter', j.recruiter_name, units, {});
      add('screener', j.screener_name, units, {});
      continue;
    }
    const flags =
      st === 'completed'
        ? { completed: true as const }
        : { remaining: true as const };
    add('recruiter', j.recruiter_name, units, flags);
    add('screener', j.screener_name, units, flags);
  }
  // ใบขอที่ปิดแล้วอยู่คนละ feed จาก open — รวมยอดปิดต่อผู้รับผิดชอบเข้ามาด้วย
  for (const j of closedJobs) {
    const units = jobPositionUnits(j);
    add('recruiter', j.recruiter_name, units, { completed: true });
    add('screener', j.screener_name, units, { completed: true });
  }

  const roleTotals: Record<DashboardResponsibleRole, number> = { recruiter: 0, screener: 0 };
  for (const row of map.values()) roleTotals[row.role] += row.total;

  return [...map.values()]
    .map((row) => ({
      name: row.name,
      role: row.role,
      total: row.total,
      completed: row.completed,
      remaining: row.remaining,
      sharePercent: Math.round((row.total / (roleTotals[row.role] || 1)) * 1000) / 10,
    }))
    .sort((a, b) => b.remaining - a.remaining || b.total - a.total);
}

export function applyDashboardFilters(
  items: DashboardWorkItem[],
  filters: DashboardFilters,
): DashboardWorkItem[] {
  const q = filters.search.trim().toLowerCase();
  return items.filter((item) => {
    if (filters.queueStatus !== 'all' && item.status !== filters.queueStatus) return false;
    if (!q) return true;
    const blob = [
      item.requestNo,
      item.unitName,
      item.destination,
      item.ownerName,
      item.screenerName,
      item.requestAction,
      item.resignedName,
      item.nextAction,
    ]
      .join(' ')
      .toLowerCase();
    return blob.includes(q);
  });
}

export function sortWorkQueue(
  items: DashboardWorkItem[],
  key: DashboardSortKey,
  dir: DashboardSortDir,
): DashboardWorkItem[] {
  const mul = dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    switch (key) {
      case 'priority':
        return (a.priority - b.priority) * mul;
      case 'ownerName':
        return a.ownerName.localeCompare(b.ownerName, 'th') * mul;
      case 'status':
        return a.status.localeCompare(b.status) * mul;
      case 'updatedAt':
        return a.updatedAt.localeCompare(b.updatedAt) * mul;
      case 'createdAt':
      default:
        return a.requestDate.localeCompare(b.requestDate) * mul;
    }
  });
}

export type BuildDashboardTrendInput = {
  jobs: JobRequest[];
  from: string;
  to: string;
  label: string;
  throughputRecords?: ThroughputRecord[];
  /** throughput ช่วงก่อน (กรองชุดเดียวกัน) — ลูกศรแนวโน้มบนการ์ด · null/ไม่ส่ง = ไม่มีลูกศร */
  previousThroughputRecords?: ThroughputRecord[] | null;
  /**
   * ปิดแล้ว/ยกเลิกตามวันเหตุการณ์ + แจ้งเข้า (เจ้าของ 30 พ.ย. 2569 · `?done=1` · กรองชุดเดียวกับ throughput)
   * มี = กล่อง "ปิดแล้ว"/"ยกเลิก" ของสถานะทำงานนับตามวันแจ้งเข้า/วันยกเลิก · ไม่มี (โหลดไม่ขึ้น/ปิดด้วย `?done=cohort`) = แบบเดิม
   */
  doneEvents?: { records: ThroughputRecord[]; informs: DoneEventInform[] } | null;
  /**
   * สมการเดียวของสถานะทำงาน (เจ้าของ 30 พ.ย. 2569 · `?flow=1` · กรองชุดเดียวกับ throughput) — มี = ใบขอทั้งหมด/ปิดแล้ว/ยกเลิก/เหลือหา
   * นับตามวันที่เกิดเรื่องจากสมุดใบขอ (ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา) · ไม่มี = ถอยไป `doneEvents` / แบบเดิม
   */
  workFlow?: WorkFlowRow[] | null;
};

function buildAgeDaysBreakdown(jobs: JobRequest[], today: Date) {
  const counts = countAgeDaysBreakdown(jobs, today);
  return AGE_DAYS_DISPLAY_BUCKETS.map((b) => ({
    bucket: b.id,
    label: b.label,
    count: counts[b.id],
  }));
}

export function buildDashboardData(
  scopedJobs: JobRequest[],
  previousScopedJobs: JobRequest[],
  period: PeriodRange | null,
  uiFilters: DashboardFilters,
  today = new Date(),
  trend?: BuildDashboardTrendInput,
  closedJobs: JobRequest[] = [],
  openJobs?: JobRequest[],
): DashboardData {
  const openJobSet = openJobs ?? scopedJobs;
  const workItems = scopedJobs.map((j) => jobToWorkItem(j, today));
  const filteredQueue = applyDashboardFilters(workItems, uiFilters);
  const sortedQueue = sortWorkQueue(filteredQueue, 'priority', 'asc');

  const periodLabel = period?.label ?? 'ทั้งหมดที่โหลด';
  const previousPeriodLabel = period?.previousLabel ?? '—';
  const trendJobs = trend?.jobs ?? scopedJobs;
  const openStockTrend =
    !trend && !period ? resolveOpenStockTrendRange(openJobSet, today) : null;
  const trendFrom = trend?.from ?? period?.from ?? openStockTrend?.from ?? toYmdLocal(today);
  const trendTo = trend?.to ?? period?.to ?? openStockTrend?.to ?? toYmdLocal(today);
  const activityTrendLabel = trend?.label ?? openStockTrend?.label ?? periodLabel;
  const throughputRecords =
    trend?.throughputRecords ??
    jobsToThroughputRecords(filterJobsForThroughput(trendJobs, trendFrom, trendTo));
  const activityJobs = period ? trendJobs : openJobSet;
  let activityTrend = enrichActivityTrendWithThroughput(
    buildActivityTrend(activityJobs, trendFrom, trendTo, today),
    throughputRecords,
  );

  const kpiThroughput =
    throughputRecords.length > 0 && period
      ? {
          records: throughputRecords,
          from: period.from,
          to: period.to,
          previousFrom: period.previousFrom,
          previousTo: period.previousTo,
        }
      : undefined;

  const closedBreakdown =
    kpiThroughput != null
      ? (() => {
          const s = sumThroughputInRange(kpiThroughput.records, kpiThroughput.from, kpiThroughput.to);
          return { samePeriod: s.closedSamePeriod, backlog: s.closedBacklog };
        })()
      : undefined;

  const mergedJobs = mergeRequestControlJobs(openJobSet, closedJobs);
  const periodFrom = period?.from ?? trendFrom;
  const periodTo = period?.to ?? trendTo;
  const remainingKpi = resolveRemainingKpi(openJobSet, period, today);

  const ledgerStates = period ? buildRequestStates(mergedJobs, periodFrom, periodTo, today) : [];
  const summaryV3 = period ? computeRequestControlSummaryV3(ledgerStates, periodFrom, periodTo) : null;
  const controlRecords =
    ledgerStates.length > 0
      ? statesToRequestControlRecords(ledgerStates)
      : jobsToRequestControlRecords(mergedJobs, today);

  let requestControlSummary = summaryV3
    ? mapSummaryV3ToDashboard(summaryV3)
    : period
      ? buildRequestControlSummary(controlRecords, periodFrom, periodTo, throughputRecords)
      : buildAllOpenControlSummary(remainingKpi);

  if (requestControlSummary && ledgerStates.length > 0) {
    const resignationPositions = ledgerStates
      .filter((s) => s.contributesToNewDemand || s.contributesToStartingBacklog)
      .filter((s) => s.lifecycleKind === 'resignation')
      .reduce((sum, s) => sum + s.requestPositions, 0);
    requestControlSummary = {
      ...requestControlSummary,
      resignationRequestPositions: resignationPositions,
      resignationPressureRatio:
        requestControlSummary.totalWorkloadPositions > 0
          ? Math.round((resignationPositions / requestControlSummary.totalWorkloadPositions) * 1000) / 10
          : 0,
    };
  }

  if (requestControlSummary) {
    requestControlSummary = {
      ...requestControlSummary,
      remainingPositions: remainingKpi.remainingPositions,
      remainingRequests: remainingKpi.remainingRequests,
    };
  }

  const requestCohortSummary = period
    ? buildRequestCohortSummary(controlRecords, periodFrom, periodTo)
    : undefined;
  const fulfillmentCohortSummary = period
    ? buildFulfillmentCohortSummary(controlRecords, periodFrom, periodTo, throughputRecords)
    : undefined;
  const fullyClosedCohortSummary = period
    ? buildFullyClosedCohortSummary(controlRecords, periodFrom, periodTo)
    : undefined;
  const fulfillmentBreakdown = summaryV3
    ? mapFulfillmentBreakdownV3(summaryV3)
    : period
      ? buildFulfillmentBreakdown(controlRecords, periodFrom, periodTo, throughputRecords)
      : undefined;
  const slaSummary = ledgerStates.length > 0 ? mapSlaSummaryFromStates(ledgerStates) : buildSlaSummary(controlRecords);
  const lifecycleTrend = buildLifecycleTrend(controlRecords, trendFrom, trendTo, throughputRecords);
  const lifecycleInsights = buildLifecycleInsights(lifecycleTrend);
  /** โหมดทั้งหมด = สต็อกใบเปิด ไม่ใช่สมการงวด — ไม่โชว์ flow / insight งวด */
  const flowViewBase =
    period == null
      ? undefined
      : summaryV3
        ? mapFlowV3(summaryV3)
        : requestControlSummary
          ? buildFlowView(requestControlSummary)
          : undefined;
  /**
   * ห้าม override ช่องปลายงวดด้วย KPI "คงเหลือ"
   *
   * เดิมทับด้วย `remainingKpi.remainingPositions` ซึ่งเป็น "เหลือหาของใบที่กรอกในงวดนี้"
   * คนละนิยามกับ "ยอดค้างปลายงวดทั้งกอง" ของ ledger → การ์ดโชว์สมการที่บวกลบไม่ลงตัว
   * (ต้นงวด 388 + ขอใหม่ 87 − หาได้ 7 − ยกเลิก 5 = 463 แต่โชว์ 18) และขัดกับ
   * netBacklogChange ของ summary เอง · ปล่อยให้ ledger เป็นเจ้าของเลขนี้ตัวเดียว
   */
  const flowView = flowViewBase;
  const executiveInsights =
    period && requestControlSummary
      ? buildExecutiveInsights(requestControlSummary, controlRecords, lifecycleInsights)
      : undefined;
  /**
   * "ต้องแก้วันนี้" — เดิม hard-code เป็น [] ทำให้การ์ดไม่เคยขึ้น
   * คิดทั้ง 2 โหมด (ไม่ผูกกับการเลือกช่วงเวลา) เพราะเป็นข้อมูลที่ต้องลงมือทันที
   * periodFrom = null ในโหมด "ทั้งหมด" → ตัวจัดอันดับข้ามเกณฑ์ "ใบข้ามงวด" ไปเอง
   */
  const priorityWorkQueue = buildPriorityWorkQueue(sortedQueue, controlRecords, period?.from ?? null);

  const stockJobs = resolveOpenJobsForStockKpi(openJobSet, period, today);
  const stockScopeHint = period
    ? `ใบขอที่ต้องการคนในช่วงที่เลือก (รวมปิด/ยกเลิกแล้ว)`
    : `ใบขอที่ต้องการคนในช่วงแนวโน้ม (รวมปิด/ยกเลิกแล้ว)`;
  const cohortStock =
    throughputRecords.length > 0
      ? sumCohortStockByRequestDate(throughputRecords, periodFrom, periodTo)
      : null;

  /** โหมดทั้งหมด: คงเหลือ = ที่ต้องหาจริงจากใบเปิดทั้งหมด (ไม่จำกัดแค่ cohort ในช่วงแนวโน้ม) */
  const openRemainingJobs = openRemainingJobsOf(period ? stockJobs : openJobSet);
  let openRemainingPositions = 0;
  for (const j of openRemainingJobs) {
    openRemainingPositions += positionBreakdownFromJob(j).remainingPositions;
  }
  const openRemainingRequests = openRemainingJobs.length;

  activityTrend = applyOpenQueueRemainingToActivityTrend(activityTrend, openRemainingJobs);

  const stockKpis =
    cohortStock != null
      ? buildStockKpisFromCohort(
          period
            ? /** โหมดมีงวด: เหลือหา = cohort ตามเดือนที่กรอกใบ (นับครบทุกใบในงวด รวมใบนอก feed) */
              cohortStock
            : {
                ...cohortStock,
                /** โหมดทั้งหมด: คงเหลือ = ที่ต้องหาจากใบเปิดจริง (ไม่ใช้ยอด remaining จาก throughput ที่รวมใบนอกคิว) */
                remainingPositions: openRemainingPositions,
                remainingRequestCount: openRemainingRequests,
              },
          stockScopeHint,
        ).map((kpi) =>
          !period && kpi.id === 'remaining'
            ? {
                ...kpi,
                description: `อัตราที่ยังต้องหาจากใบเปิดทั้งหมด · ${openRemainingPositions.toLocaleString('th-TH')} อัตรา · ${openRemainingRequests.toLocaleString('th-TH')} ใบขอ`,
              }
            : period && kpi.id === 'remaining'
              ? {
                  ...kpi,
                  description: `อัตราที่ยังต้องหาจากใบขอที่ต้องการคนในช่วง · ${cohortStock.remainingPositions.toLocaleString('th-TH')} อัตรา · ${cohortStock.remainingRequestCount.toLocaleString('th-TH')} ใบขอ`,
                }
              : kpi,
        )
      : buildStockKpis(stockJobs, period?.label ?? null);
  const kpis =
    period && cohortStock != null
      ? withKpiTrend(
          stockKpis,
          throughputRecords,
          trend?.previousThroughputRecords ?? null,
          kpiTrendWindow(period, toYmdLocal(today)),
        )
      : stockKpis;

  // โหมดมีงวด: กล่องสถานะแยกจากใบชุดเดียวกับยอด "ทั้งหมด" (cohort) · ใบใน cohort ที่ไม่อยู่ใน feed = ไม่มีสถานะ
  const todayYmd = toYmdBangkok(today);
  // สมการเดียว (30 พ.ย. 2569): เหลือหา = ยังต้องหา ณ ปลายช่วงจากสมุดใบขอ · กล่องสถานะแยกจากชุดเดียวกัน
  const flowRows = period && trend?.workFlow ? trend.workFlow : null;
  const flowSplit = flowRows ? sumWorkFlow(flowRows, workFlowAdvanceOf(openJobSet, today, todayYmd)) : null;
  const cohortUnits = flowRows
    ? workFlowRemainingByKey(flowRows)
    : period && cohortStock
      ? cohortRemainingByRequest(throughputRecords, periodFrom, periodTo)
      : undefined;
  const workStatusRows = buildWorkStatusKpis(
    cohortUnits ? openJobSet : openRemainingJobs,
    period?.label ?? null,
    flowSplit
      ? { positions: flowSplit.main.remaining, requests: flowSplit.main.openRequests }
      : period && cohortStock
        ? { positions: cohortStock.remainingPositions, requests: cohortStock.remainingRequestCount }
        : undefined,
    today,
    cohortUnits,
  );
  if (flowSplit) withFlowRemainLines(workStatusRows, flowSplit);
  // แถวบนสุด ใบขอทั้งหมด · ปิดแล้ว · ยกเลิก (23 พ.ย. 2569) — ใบนับไม่ซ้ำ: ใบเปิด ∪ ใบที่จบในช่วง · โหมดมีงวด = ใบของช่วง
  const doneKeys = cohortDoneRequestKeys(throughputRecords, periodFrom, periodTo, todayYmd);
  const statusTotal = workStatusRows.main[0];
  const advanceRest = workStatusRows.advance[0];
  const openIds = openRemainingJobs.map((j) => String(j.id));
  const advanceOpenIds = openRemainingJobs.filter((j) => isAdvanceStatusBoxId(workStatusBoxIdOf(j, today))).map((j) => String(j.id));
  // ใบละสถานะเดียว (เจ้าของ 12 ธ.ค. 2569 · QA ข้อ 22) — ใบที่ยังเปิดอยู่ไม่นับเป็นใบปิดแล้ว/ยกเลิก
  const workTop = buildWorkTopKpis(
    sumCohortDoneByAdvance(throughputRecords, periodFrom, periodTo, todayYmd, new Set(openIds)),
    {
      all: { positions: statusTotal.value, requests: statusTotal.secondaryCount ?? 0 },
      advance: { positions: advanceRest.value, requests: advanceRest.secondaryCount ?? 0 },
    },
    {
      all: period && cohortStock ? cohortStock.requestCount : new Set([...openIds, ...doneKeys.all]).size,
      // ใบละสถานะเดียว: ใบเปิดล่วงหน้า + ใบที่จบแล้วของชุดล่วงหน้า (ใบเปิดชุดหลักที่มีแถวล่วงหน้าไม่นับซ้ำ)
      advance: advanceOpenIds.length + [...cohortDoneRequestStates(throughputRecords, periodFrom, periodTo, new Set(openIds), todayYmd).values()].filter((x) => x.advance).length,
    },
    period ? 'ต้องการคนในช่วงที่เลือก' : 'ต้องการคนในช่วงแนวโน้ม',
    period && trend?.doneEvents ? sumDoneByEvent(trend.doneEvents.records, trend.doneEvents.informs, periodFrom, periodTo, todayYmd) : null,
    flowSplit,
  );
  const remainingBridge =
    !period && cohortStock
      ? buildRemainingBridge(
          openRemainingJobs,
          throughputRecords,
          periodFrom,
          periodTo,
          cohortStock.requestPositions - cohortStock.filledPositions - cohortStock.cancelledPositions,
        )
      : undefined;

  const lifecycleBoard = buildLifecycleBoardFromStockSources({
    throughputRecords,
    from: periodFrom,
    to: periodTo,
    remainingJobs: openRemainingJobs,
  });

  return {
    kpis,
    workStatusKpis: workStatusRows.main,
    workStatusAdvanceKpis: workStatusRows.advance,
    workStatusTopKpis: workTop.main,
    workOpenRequestIds: openIds,
    workStatusAdvanceTopKpis: workTop.advance,
    remainingBridge,
    activityTrend,
    unitOverview: buildUnitOverview(openRemainingJobs, today),
    ageDaysBreakdown: buildAgeDaysBreakdown(period ? stockJobs : openRemainingJobs, today),
    ageDaysRequestTotal: (period ? stockJobs : openRemainingJobs).length,
    ageDaysPositionTotal: period
      ? stockJobs.reduce((sum, j) => sum + positionBreakdownFromJob(j).remainingPositions, 0)
      : openRemainingPositions,
    closedBreakdown,
    fulfillmentBreakdown,
    requestControlSummary,
    requestCohortSummary,
    fulfillmentCohortSummary,
    fullyClosedCohortSummary,
    slaSummary,
    lifecycleTrend,
    lifecycleInsights,
    lifecycleBoard,
    flowView,
    executiveInsights,
    priorityWorkQueue,
    recruiterOverview: buildRecruiterOverview(scopedJobs, today, closedJobs),
    workQueue: sortedQueue,
    periodLabel,
    previousPeriodLabel,
    activityTrendLabel,
  };
}

/**
 * ตัวหารของแถบสัดส่วนการ์ดสถานะทำงาน = ผลรวมของ **สถานะย่อย** เท่านั้น
 * 🔴 QA 17 ต.ค. 2569: การ์ด "ทั้งหมด" (`work_status_total`) อยู่ในลิสต์เดียวกัน เดิมถูกบวกรวม ⇒ ทุก % เหลือครึ่ง
 */
export function workStatusPercentBase(list: ReadonlyArray<{ id: string; value: number }>): number {
  // 2 พ.ย. 2569: "ทั้งหมด" โหมดทั้งหมดรวมใบขอชั่วคราว (ไม่อยู่ในกล่องย่อย) ⇒ ตัวหาร = เลขการ์ด "ทั้งหมด" · ไม่มีการ์ดนี้ = ผลรวมกล่องย่อย
  const total = list.find((k) => k.id === 'work_status_total')?.value ?? 0;
  if (total > 0) return total;
  return list.filter((k) => k.id !== 'work_status_total').reduce((sum, k) => sum + (k.value || 0), 0);
}

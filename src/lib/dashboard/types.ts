import type { RemainingBridge } from '@/lib/dashboard/remainingBridge';
import type { LifecycleBoardSummary } from './lifecycle';

export type DashboardTaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'overdue'
  | 'cancelled'
  | 'at_risk';
export type DashboardSlaStatus =
  | 'on_track'
  | 'at_risk'
  | 'breached'
  | 'closed_on_time'
  | 'closed_late';

export type DashboardPeriodPreset =
  | 'this_week'
  | 'this_month'
  | 'last_week'
  | 'last_month'
  | 'custom';

export type DashboardStatusFilter = 'all' | DashboardTaskStatus;

export type DashboardActivityTrendPoint = {
  /** anchor date YYYY-MM-01 */
  date: string;
  label: string;
  /** แตกยอดเข้ามาตามประเภท (รวม resignations+…+other ต้องเท่า requestedPositions) */
  resignations: number;
  replacements: number;
  newOpenings: number;
  increaseHeadcount?: number;
  newSite?: number;
  /** เข้ามาประเภท "อื่นๆ" (นอกลาออก/เปลี่ยนตัว/เพิ่มอัตรา/เปิดไซต์) */
  other?: number;
  /** ตำแหน่งที่ขอ (ตามเดือนที่เปิดใบ — ไม่หายเมื่อปิดแล้ว) */
  requestedPositions?: number;
  /** ตำแหน่งที่ปิดได้/หาได้แล้ว (ตามเดือนที่เปิดใบ · สถานะปัจจุบัน) */
  closedPositions?: number;
  /** ตำแหน่งที่ปิดได้/หาได้แล้ว */
  filledPositions?: number;
  /** ใบขอที่ปิดครบ */
  fullyClosedRequests?: number;
  /** ตำแหน่งที่ยกเลิก (ตามเดือนที่เปิดใบ · สถานะปัจจุบัน) */
  cancelledPositions?: number;
  /** คงเหลือต่อเดือน (เข้ามา − ปิด − ยกเลิก · สถานะปัจจุบัน) */
  remainingPositions?: number;
  /** อัตราสำเร็จรายเดือน = ปิดได้ / ขอ (%) */
  closeRatePercent?: number | null;
};

export type DashboardFilters = {
  periodPreset: DashboardPeriodPreset;
  search: string;
  /** filter work queue table by analytics status */
  queueStatus: DashboardStatusFilter;
};

export type DashboardKpi = {
  id: string;
  label: string;
  value: number;
  description: string;
  trendPercent: number | null;
  /** เลขที่ใช้เทียบ เช่น "1–30 ก.ย. 2569 230" — ให้คนอ่านบวกลบเองได้ (`kpiTrend.ts`) */
  trendBase?: string;
  format?: 'number' | 'percent';
  /** จำนวนใบขอรอง — แสดงคู่กับตำแหน่งหลัก */
  secondaryCount?: number;
  secondaryLabel?: string;
  /** โหลดยอดไม่สำเร็จ — การ์ดขึ้น "—" ห้ามโชว์เลขสำรอง (QA 19 ต.ค. 2569: เคยขึ้น ยกเลิก 0) */
  unavailable?: boolean;
  /** ตัวหารของแถบสัดส่วนของกล่องนี้ — ไม่ส่ง = กล่องแรกของแถว (กล่องปิดแล้ว = ใบขอทั้งหมด − ยกเลิก · เจ้าของ 1 ธ.ค. 2569) */
  progressBase?: number;
};

export type DashboardWorkItem = {
  id: string;
  requestNo: string;
  unitName: string;
  destination: string;
  ownerName: string;
  screenerName: string;
  status: DashboardTaskStatus;
  slaStatus: DashboardSlaStatus;
  priority: number;
  requestDate: string;
  requiredDate: string;
  updatedAt: string;
  nextAction: string;
  requestAction: string;
  sendReplacement: boolean | null;
  resignedName: string;
  isResignation: boolean;
  requestPositions: number;
  filledPositions: number;
  cancelledPositions: number;
  remainingPositions: number;
  effectiveRequestDate: string;
  slaDueDate: string;
  daysOverdue: number;
  lifecycleKind: string;
  requestKind: string;
  controlStatus: string;
  dataQuality?: string;
  requestActionName?: string;
  siteCode?: string;
  fullClosureSlaStatus?: string;
  /** สถานะทำงาน Jarvis (pipeline) */
  workStatus?: string;
  workStatusLabel?: string;
  workPersonName?: string;
  workStatusDate?: string;
};

export type DashboardResponsibleRole = 'recruiter' | 'screener';

export type DashboardRecruiterOverview = {
  name: string;
  role: DashboardResponsibleRole;
  total: number;
  completed: number;
  /** ตำแหน่งที่ยังต้องหา (คงเหลือ) */
  remaining: number;
  sharePercent: number;
};

/** ภาระงานรวมตามชื่อหน่วยงาน/ลูกค้า (unit_name) */
export type DashboardUnitOverview = {
  /** ป้ายหลักที่โชว์บนกราฟ = รหัสไซต์ (site_code) */
  name: string;
  /** รหัสไซต์จริง — undefined = ใบขอนั้นไม่มี site_code */
  siteCode?: string;
  /** ชื่อหน่วยงาน/ลูกค้าของไซต์นั้น (ใช้ประกอบใน tooltip) */
  unitName?: string;
  total: number;
  open: number;
  overdue: number;
  sharePercent: number;
};

export type DashboardStatusBreakdown = {
  status: DashboardTaskStatus;
  label: string;
  count: number;
  color: string;
};

export type DashboardTrendPoint = DashboardActivityTrendPoint;

export type DashboardResignationMonthly = {
  month: string;
  label: string;
  resignations: number;
  replacements: number;
  newOpenings: number;
};

export type DashboardAgeDaysBreakdown = {
  bucket: '1-7' | '8-15' | '16-30' | '30+' | 'advance';
  label: string;
  count: number;
};

export type DashboardClosedBreakdown = {
  samePeriod: number;
  backlog: number;
};

export type DashboardFulfillmentBreakdown = {
  filledSamePeriod: number;
  filledBacklog: number;
  fullyClosedSamePeriod: number;
  fullyClosedBacklog: number;
};

export type DashboardRequestControlSummary = {
  carriedOverPositions: number;
  carriedOverRequests: number;
  newRequestPositions: number;
  newRequestRequests: number;
  totalWorkloadPositions: number;
  totalWorkloadRequests: number;
  filledPositionsThisPeriod: number;
  filledPositionsFromOldRequests: number;
  filledPositionsFromCurrentMonthRequests: number;
  fullyClosedPositionsThisPeriod: number;
  fullyClosedRequestsThisPeriod: number;
  partialRequests: number;
  partialPositions: number;
  cancelledPositionsThisPeriod: number;
  cancelledRequestsThisPeriod: number;
  remainingPositions: number;
  remainingRequests: number;
  endingBacklogRequests?: number;
  startingBacklogPositions: number;
  endingBacklogPositions: number;
  netBacklogChange: number;
  resignationRequestPositions: number;
  fillRatePercent: number;
  fullCloseRatePercent: number;
  /** alias — fullClosureRatePercent = fullyClosedRequests / totalWorkloadRequests */
  fullClosureRatePercent: number;
  backlogBurnRatePercent: number;
  newDemandAbsorptionRatePercent: number;
  resignationPressureRatio: number;
  cancellationRatePercent: number;
  /** v3 — ใบขอที่มีการหาได้ในงวด */
  fulfilledRequestsTouchedThisPeriod?: number;
  resolvedRequestsThisPeriod?: number;
  resolvedPositionsThisPeriod?: number;
  resolutionRatePercent?: number;
  dataQualityMode?: 'event_based' | 'snapshot_fallback' | 'mixed' | 'insufficient';
  reconciliationDiff?: number;
  reconciliationNote?: string;
};

export type DashboardFlowView = {
  startingBacklogPositions: number;
  newRequestPositions: number;
  totalWorkloadPositions: number;
  filledPositions: number;
  cancelledPositions: number;
  endingBacklogPositions: number;
  netBacklogChange: number;
  reconciliationDiff?: number;
  dataQualityMode?: 'event_based' | 'snapshot_fallback' | 'mixed' | 'insufficient';
};

export type DashboardSlaHighlight = {
  kind: 'unit' | 'owner';
  name: string;
  breachCount: number;
};

export type DashboardExecutiveInsights = {
  sentences: string[];
  slaHighlights: DashboardSlaHighlight[];
};

export type DashboardCohortRow = {
  id: 'backlog_from_previous_period' | 'new_this_period' | 'total';
  label: string;
  requestPositions: number;
  requestCount: number;
  filledPositions: number;
  cancelledPositions?: number;
  remainingPositions: number;
  fullyClosedRequests: number;
  resolvedRequests?: number;
  partialRequests: number;
  cancelledRequests: number;
};

export type DashboardRequestCohortSummary = {
  rows: DashboardCohortRow[];
};

export type DashboardFulfillmentCohortRow = {
  id:
    | 'requested_this_period_filled_this_period'
    | 'requested_before_period_filled_this_period'
    | 'total_filled_this_period';
  label: string;
  filledPositions: number;
  requestCount: number;
};

export type DashboardFulfillmentCohortSummary = {
  rows: DashboardFulfillmentCohortRow[];
};

export type DashboardFullyClosedCohortRow = {
  id:
    | 'requested_this_period_fully_closed_this_period'
    | 'requested_before_period_fully_closed_this_period'
    | 'total_fully_closed_this_period';
  label: string;
  requestCount: number;
  positionCount: number;
};

export type DashboardFullyClosedCohortSummary = {
  rows: DashboardFullyClosedCohortRow[];
};

export type DashboardSlaSummary = {
  onTrack: number;
  atRisk: number;
  breached: number;
  closedOnTime: number;
  closedLate: number;
  breachRatePercent: number;
};

export type DashboardLifecycleTrendPoint = {
  date: string;
  label: string;
  resignation: number;
  replacement: number;
  increaseHeadcount: number;
  newSite: number;
  other: number;
  requestedPositions: number;
  filledPositions: number;
  fullyClosedRequests: number;
  cancelledPositions: number;
  remainingPositions: number;
};

export type DashboardData = {
  kpis: DashboardKpi[];
  /** นับใบตามสถานะทำงาน (คู่กับ KPI ตำแหน่ง — คงเหลือแยกต่างหาก) */
  workStatusKpis: DashboardKpi[];
  /** แถวล่วงหน้า (ยังไม่ถึงวันต้องการ) แยกตามสถานะเดียวกับแถวบน — กล่องแรก = ล่วงหน้าทั้งแถว (22 พ.ย. 2569 · `workStatusBox.ts`) */
  workStatusAdvanceKpis?: DashboardKpi[];
  /** แถวบนสุด ใบขอทั้งหมด · ปิดแล้ว · ยกเลิก ของสถานะทำงาน / ของแถวล่วงหน้า (23 พ.ย. 2569) */
  workStatusTopKpis?: DashboardKpi[];
  workStatusAdvanceTopKpis?: DashboardKpi[];
  /** id ใบที่ยังเปิด (ชุดเดียวกับ "ยังไม่ปิด") — รายการกล่องปิดแล้ว/ยกเลิกตัดใบพวกนี้ออก ใบละสถานะเดียว (12 ธ.ค. 2569) */
  workOpenRequestIds?: string[];
  /** โหมดทั้งหมด: ยังเปิดในช่วง → เหลือหา แตกส่วนต่างให้เห็น (31 ต.ค. 2569 · `remainingBridge.ts`) */
  remainingBridge?: RemainingBridge;
  activityTrend: DashboardActivityTrendPoint[];
  unitOverview: DashboardUnitOverview[];
  ageDaysBreakdown: DashboardAgeDaysBreakdown[];
  ageDaysRequestTotal: number;
  ageDaysPositionTotal: number;
  closedBreakdown?: DashboardClosedBreakdown;
  fulfillmentBreakdown?: DashboardFulfillmentBreakdown;
  requestControlSummary?: DashboardRequestControlSummary;
  requestCohortSummary?: DashboardRequestCohortSummary;
  fulfillmentCohortSummary?: DashboardFulfillmentCohortSummary;
  fullyClosedCohortSummary?: DashboardFullyClosedCohortSummary;
  slaSummary?: DashboardSlaSummary;
  lifecycleTrend?: DashboardLifecycleTrendPoint[];
  lifecycleInsights?: string[];
  /** สรุป Life Cycle: เข้ามา/ปิดได้/ยกเลิก/คงเหลือ แยกประเภทใบขอ */
  lifecycleBoard?: LifecycleBoardSummary;
  flowView?: DashboardFlowView;
  executiveInsights?: DashboardExecutiveInsights;
  priorityWorkQueue: DashboardWorkItem[];
  dataQualitySummary?: {
    mode: 'event_based' | 'snapshot_fallback' | 'mixed' | 'insufficient';
    message?: string;
    reconciliationDiff?: number;
  };
  recruiterOverview: DashboardRecruiterOverview[];
  workQueue: DashboardWorkItem[];
  periodLabel: string;
  previousPeriodLabel: string;
  activityTrendLabel: string;
};

export type DashboardSortKey =
  | 'priority'
  | 'updatedAt'
  | 'createdAt'
  | 'ownerName'
  | 'status';

export type DashboardSortDir = 'asc' | 'desc';

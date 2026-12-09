import React, { useState } from 'react';
import { ChevronDown, Download, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import LoadErrorNotice from '@/components/shared/LoadErrorNotice';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { useHeaderSearch } from '@/hooks/useHeaderSearch';
import { DASH, TONE, type ToneKey } from '@/lib/designTokens';
import type { DashboardActivityTrendPoint, DashboardData, DashboardFilters, DashboardResponsibleRole, DashboardStatusFilter } from '@/lib/dashboard/types';
import type { UnitRequestFilterState } from '@/hooks/useSiamrajUnitRequestFilters';
import type { DateRangeYmd } from '@/components/shared/DateRangeCalendarPicker';
import DashboardFilterBar from './DashboardFilterBar';
import DashboardWorkMonths from './DashboardWorkMonths';
import DashboardWorkFlowMonths from './DashboardWorkFlowMonths';
import { WORK_OPEN_LABEL, WORK_REMAIN_LABEL, WORK_STATUS_ADVANCE_LABEL, WORK_STATUS_DUE_ID, WORK_STATUS_DUE_LABEL, parseWorkDoneBoxId } from '@/lib/dashboard/workStatusBox';
import type { WorkMonthRow } from '@/lib/dashboard/throughput';
import type { FlowMonthRow } from '@/lib/dashboard/workFlow';
import DashboardKpiCard from './DashboardKpiCard';
import DashboardChartSection from './DashboardChartSection';
import DashboardHeroStrip from './DashboardHeroStrip';
import DashboardLeadKindChart from './DashboardLeadKindChart';
import DashboardStatusLeadPanel from './DashboardStatusLeadPanel';
import type { JobRequest } from '@/types';
import DashboardSlaByLeadKind from './DashboardSlaByLeadKind';
import DashboardUnitOverviewChart from './DashboardUnitOverviewChart';
import DashboardDriverOverview from './DashboardDriverOverview';
import DashboardExpandablePanel from './DashboardExpandablePanel';
import type { DashboardWorkItem } from '@/lib/dashboard/types';
import type { LeadKindBreakdown } from '@/lib/dashboard/leadKindBreakdown';
import type { StatusLeadPanel } from '@/lib/dashboard/statusLeadPanel';
import { workStatusPercentBase } from '@/lib/dashboard/buildDashboardData';
import type { RequestLeadKind } from '@/lib/requestLeadKind';
import type { SlaByLeadKind, SlaCellKey } from '@/lib/dashboard/slaByLeadKind';

type FilterOptions = {
  departmentOptions: { value: string; label: string }[];
  jobSubtypeOptions: { value: string; label: string }[];
  unitOptions: string[];
  recruiters: string[];
  screeners: string[];
  opls: string[];
  unassignedRecruiterCount: number;
  unassignedScreenerCount: number;
  unassignedOplCount: number;
};

type Props = {
  data: DashboardData;
  filters: DashboardFilters;
  onFiltersChange: (patch: Partial<DashboardFilters>) => void;
  dateRange: DateRangeYmd | null;
  /** กดแท่ง "เข้ามารายเดือน" → กรองทั้งหน้าเป็นเดือนนั้น */
  onMonthClick?: (monthStartYmd: string, label: string) => void;
  selectedMonth?: string | null;
  /** แท่งเข้ามารายเดือนบน hero ที่ไม่ขึ้นกับงวด (เลือกเดือนแล้วยังเห็นทุกเดือนให้กดสลับ) · ไม่ส่ง = ใช้ data.activityTrend */
  heroTrend?: DashboardActivityTrendPoint[] | null;
  onDateRangeChange: (range: DateRangeYmd | null) => void;
  unitFilters: UnitRequestFilterState;
  onUnitFiltersChange: (patch: Partial<UnitRequestFilterState>) => void;
  siamrajPrimary: boolean;
  filterOptions: FilterOptions;
  lockedDepartmentCode?: string | null;
  loading?: boolean;
  /**
   * โหลดใบขอไม่ได้ — ขึ้นแถบแจ้ง + ปุ่มโหลดใหม่ แทนตัวเลขทั้งหน้า
   * 🔴 QA 5 ต.ค. 2569: เดิมไม่ดู error เลย โหลดพัง = ทุกการ์ดขึ้น 0 เหมือนไม่มีงานค้าง
   */
  loadError?: string | null;
  /** เส้นเสริมล้ม (ยอดตามช่วง/ใบปิด) — ใบเปิดยังโหลดได้ จึงยังวาดหน้า แต่ต้องบอกบนสุด (QA 17 ต.ค. 2569) */
  partialError?: string | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  onExport?: () => void;
  onViewItem: (item: DashboardWorkItem) => void;
  /**
   * กดการ์ด KPI · ส่ง `expectedRequests` (ยอด "ใบขอ" ที่การ์ดโชว์) ไปด้วย เพื่อให้
   * ตัวเปิดลิสต์บอกได้ว่ารายการที่ดึงมาได้ครบตามเลขบนการ์ดหรือไม่ — ยอดบางตัวนับจาก
   * ยอดรวมฝั่ง ERP ซึ่ง**รวมใบที่อยู่นอก feed ของกล่องงาน** ลิสต์จึงน้อยกว่าได้เป็นปกติ
   */
  onKpiClick?: (kpiId: string, label: string, expectedRequests?: number | null) => void;
  /** กล่องที่กดอยู่ (29 ต.ค. 2569 · สถานะทำงาน / ใบขอชั่วคราว / เข้ามา หาได้แล้ว ยกเลิก คงเหลือ)
   *  — การ์ดเร่งด่วนเปลี่ยนเป็นใบของกล่องนี้ · null = การ์ดเดิม */
  /** `months` = กด "ใบขอทั้งหมด" ของสถานะทำงาน → เทียบรายเดือนแทนรายการใบ (23 พ.ย. 2569) */
  statusPick?: {
    kpiId: string;
    label: string;
    panel: StatusLeadPanel;
    amountLabel: string;
    note?: string | null;
    months?: WorkMonthRow[];
    /** สมการเดียวทีละเดือน (9 ธ.ค. 2569) — มี = ตารางเทียบรายเดือนแบบ ยกมา + ขอใหม่ + ขอคนแทน − ปิดแล้ว − ยกเลิก = เหลือหา */
    flowMonths?: FlowMonthRow[];
  } | null;
  onStatusPickClear?: () => void;
  onOpenJob?: (job: JobRequest) => void;
  /** กราฟ ทั้งหมด/ฉุกเฉิน/ล่วงหน้า (18 ส.ค. 2569) — ไม่ส่ง = ไม่แสดงกราฟ (เช่นโหมด demo) */
  leadKindBreakdown?: LeadKindBreakdown | null;
  leadKindMismatch?: string | null;
  onLeadKindClick?: (kind: RequestLeadKind, label: string) => void;
  onAgeBucketClick?: (bucket: DashboardData['ageDaysBreakdown'][number]['bucket'], label: string) => void;
  onSiteClick?: (siteCode: string | undefined, label: string) => void;
  /**
   * ตาราง "ปิดทัน / ไม่ทัน ตามชนิดใบขอ" (เจ้าของสั่ง 22 ส.ค. 2569)
   * ไม่ส่ง `slaByLeadKind` = ไม่แสดงตาราง (โหมด demo / ยังโหลดไม่เสร็จ)
   */
  slaByLeadKind?: SlaByLeadKind | null;
  /** ชุดใบปิดของช่วงที่กำลังดูถูกดึงมาแล้วหรือยัง (ดูเหตุผลใน DashboardSlaByLeadKind) */
  slaClosedLoaded?: boolean;
  /** ปุ่มดึงชุดใบปิดจากในตาราง SLA — โหมด "ทั้งหมด" เท่านั้น */
  onLoadClosedForSla?: () => void;
  onSlaCellClick?: (kind: RequestLeadKind | null, cell: SlaCellKey, label: string) => void;
  onSlaRowClick?: (kind: RequestLeadKind | null, label: string) => void;
  /** false = ยังไม่ได้ดึงชุดใบปิด (โหมด "ทั้งหมด") → ช่อง "ปิด" ต่อคนต้องโชว์ "—" ไม่ใช่ 0 */
  closedTotalsAvailable?: boolean;
  /** โหมด "ทั้งหมด" ใบปิดถูกดึงตอนกางแผงผู้รับผิดชอบเท่านั้น (ช่วงเต็มใช้เวลานาน) */
  onRecruiterPanelOpen?: () => void;
  closedTotalsLoading?: boolean;
  onRecruiterClick?: (name: string, role: DashboardResponsibleRole) => void;
};

const DashboardShell: React.FC<Props> = ({
  data,
  filters,
  onFiltersChange,
  dateRange,
  onMonthClick,
  selectedMonth,
  heroTrend,
  onDateRangeChange,
  unitFilters,
  onUnitFiltersChange,
  siamrajPrimary,
  filterOptions,
  lockedDepartmentCode = null,
  loading,
  loadError,
  partialError = null,
  refreshing,
  onRefresh,
  onExport,
  onViewItem,
  onKpiClick,
  statusPick = null,
  onStatusPickClear,
  onOpenJob,
  leadKindBreakdown,
  leadKindMismatch,
  onLeadKindClick,
  onAgeBucketClick,
  onSiteClick,
  slaByLeadKind,
  slaClosedLoaded,
  onLoadClosedForSla,
  onSlaCellClick,
  onSlaRowClick,
  closedTotalsAvailable = true,
  onRecruiterPanelOpen,
  closedTotalsLoading = false,
  onRecruiterClick,
}) => {
  /**
   * 🔴 ช่องค้นหาอยู่บนแถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 "ทั้งระบบ")
   * ความหมายเดิมทุกอย่าง: กรอง **เฉพาะไฟล์ CSV** ตัวเลข/กราฟบนหน้าไม่เปลี่ยน — คำในช่องยังบอกไว้
   */
  const searchInHeader = useHeaderSearch({
    value: filters.search,
    onChange: (v) => onFiltersChange({ search: v }),
    placeholder: 'กรองไฟล์ CSV',
  });
  const [showUnitOverview, setShowUnitOverview] = useState(false);
  const [showRecruiterOverview, setShowRecruiterOverview] = useState(false);
  const [showLifecycle, setShowLifecycle] = useState(false);
  /**
   * Wave 2.3 (5 ก.ย. 2569): บนมือถือแผงตัวกรองกินจอแรกทั้งจอ — คนใหม่เปิดหน้ามา
   * เห็นแต่ dropdown ยังไม่เห็นตัวเลขสักตัว ⇒ **พับไว้ ค่าตั้งต้นปิด**
   * ⚠️ ตัวกรองทุกช่องยังอยู่ครบ ไม่มีตัวไหนถูกถอด · เดสก์ท็อป (md ขึ้นไป) เหมือนเดิมทุกอย่าง
   */
  const isMobile = useIsMobile();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeSiteCount = data.unitOverview.filter((u) => u.open > 0).length;
  const siteOpenTotal = data.unitOverview.reduce((sum, u) => sum + u.open, 0);
  /**
   * หัวแผงภาระงานแยกสรรหา/คัดสรร — QA 17 ต.ค. 2569: เดิมรวมสองหน้าที่ ใบเดียวนับสองรอบ (คงเหลือ 964 = 482 × 2)
   * และนับแถว (คน × หน้าที่) เป็น "คน" ⇒ หัวกับตอนกางไม่ตรงกัน
   */
  const recruiterRoleSummary = (['recruiter', 'screener'] as const).map((role) => {
    const rows = data.recruiterOverview.filter((r) => r.role === role);
    return {
      label: role === 'recruiter' ? 'สรรหา' : 'คัดสรร',
      people: rows.length,
      remaining: rows.reduce((sum, r) => sum + r.remaining, 0),
    };
  });
  // ใบขอชั่วคราวอยู่ในข้อมูลแนวโน้มแล้ว (เจ้าของ 11 พ.ย. 2569 "นับรวมเหมือนหน้าหลัก") — เลิกบวกแยก (บวกซ้ำ)
  const remainingKpiValue = data.kpis.find((k) => k.id === 'remaining')?.value ?? 0;


  /** แผงตัวกรองชุดเดียว — มือถือเอาไปใส่ Collapsible · เดสก์ท็อปวางตรง ๆ เหมือนเดิม */
  const filterBar = (
    <DashboardFilterBar
      dateRange={dateRange}
      onDateRangeChange={onDateRangeChange}
      unitFilters={unitFilters}
      onUnitFiltersChange={onUnitFiltersChange}
      siamrajPrimary={siamrajPrimary}
      filterOptions={filterOptions}
      queueStatus={filters.queueStatus}
      onQueueStatusChange={(queueStatus: DashboardStatusFilter) => onFiltersChange({ queueStatus })}
      lockedDepartmentCode={lockedDepartmentCode}
    />
  );

  return (
    <div className="min-h-full bg-slate-100/60 dark:bg-transparent pb-24">
      <div className="bg-white/95 dark:bg-slate-900/90">
        <div className="mx-auto w-full max-w-[1760px] px-3 md:px-5 py-4 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              {/* หัวหลักเป็นไทย + คง EN เดิมเป็นบรรทัดรองตัวเล็กจาง (เจ้าของเคาะ 5 ก.ย. 2569) */}
              <h1 className="text-xl md:text-2xl font-medium text-slate-900 dark:text-slate-100">ศูนย์ควบคุมใบขอ</h1>
              <p className="text-xs font-medium text-slate-400 dark:text-slate-500">Request Control Tower</p>
            </div>
            <div className={cn('flex flex-col sm:flex-row gap-2 w-full lg:w-auto', !searchInHeader && 'lg:min-w-[420px]')}>
              {searchInHeader ? null : (
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500" />
                {/**
                 * 🔴 ช่องนี้กรอง **เฉพาะไฟล์ CSV** — ไม่มีผลกับตัวเลข/กราฟบนหน้านี้
                 * (`filters.search` ถูกใช้ที่ `applyDashboardFilters` → `data.workQueue`
                 * ซึ่งมีผู้ใช้เดียวคือปุ่ม Export CSV · ตารางที่ควรแสดงเป็น dead code)
                 * เจ้าของเคาะ 23 ส.ค. 2569: เขียนกำกับให้ชัด ไม่ถอดช่องออก
                 */}
                <input
                  value={filters.search}
                  onChange={(e) => onFiltersChange({ search: e.target.value })}
                  placeholder="ค้นหาเพื่อกรองไฟล์ CSV (ไม่เปลี่ยนตัวเลขบนหน้า)"
                  title="ช่องนี้กรองข้อมูลในไฟล์ที่กด Export CSV เท่านั้น — ตัวเลขและกราฟบนหน้านี้ไม่เปลี่ยน"
                  className="w-full rounded-full border-0 bg-slate-100 dark:bg-slate-800 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 shadow-inner placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              )}
              <div className="flex gap-2">
                {onExport ? (
                  <button
                    type="button"
                    onClick={onExport}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-700 dark:text-slate-300 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 dark:hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4" />
                    Export CSV
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1760px] px-3 md:px-5 py-5">
        {loading ? (
          /**
           * Wave 2.3: โหลดครั้งแรกเคยเป็นจอเปล่า + บรรทัด "กำลังโหลดข้อมูล…" บรรทัดเดียว
           * ⇒ คนอ่านไม่รู้ว่าหน้านี้จะมีอะไร (หรือพังไปแล้ว) · ใส่โครงกระดูกทรงเดียวกับ
           * ของจริง (ตัวกรอง + hero + การ์ด KPI) — **ไม่มีตัวเลขปลอมสักตัว**
           */
          <div
            className="grid grid-cols-1 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)] gap-5"
            aria-busy="true"
          >
            <Skeleton className="hidden h-[28rem] w-full rounded-2xl lg:block" />
            <div className="space-y-5 min-w-0">
              <p className="text-sm text-slate-600 dark:text-slate-400">กำลังโหลดข้อมูล…</p>
              <Skeleton className="h-40 w-full rounded-2xl" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-24 w-full rounded-2xl" />
                ))}
              </div>
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className={cn('flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm', TONE.danger.soft, TONE.danger.value)}
          >
            <span>โหลดใบขอไม่ได้ · {loadError}</span>
            {onRefresh ? (
              <Button type="button" size="sm" variant="outline" onClick={onRefresh} disabled={refreshing}>
                <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} aria-hidden />
                โหลดใหม่
              </Button>
            ) : null}
          </div>
        ) : (
          <>
          {partialError ? <LoadErrorNotice message={partialError} onRetry={onRefresh} className="mb-4" /> : null}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)] gap-5">
            {isMobile ? (
              <Collapsible open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
                <CollapsibleTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    className={cn(
                      DASH.panel,
                      'h-auto w-full justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground hover:bg-muted/50',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <SlidersHorizontal aria-hidden />
                      ตัวกรอง
                    </span>
                    <span className="flex items-center gap-1 text-xs font-normal text-slate-500 dark:text-slate-400">
                      {mobileFiltersOpen ? 'ซ่อน' : 'กดเพื่อกรอง'}
                      <ChevronDown
                        className={cn('transition-transform', mobileFiltersOpen && 'rotate-180')}
                        aria-hidden
                      />
                    </span>
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-3">{filterBar}</CollapsibleContent>
              </Collapsible>
            ) : (
              filterBar
            )}

            <div className="space-y-5 min-w-0">
              {/* hero เข้ม "ต้องลงมือตอนนี้" — ถังอายุเดิมยกขึ้นมาไว้บนสุด + แท่งเข้ามารายเดือน */}
              <DashboardHeroStrip
                items={data.ageDaysBreakdown}
                requestTotal={data.ageDaysRequestTotal}
                positionTotal={data.ageDaysPositionTotal}
                remainingPositions={remainingKpiValue}
                siteCount={activeSiteCount}
                inRange={dateRange != null}
                trend={heroTrend && heroTrend.length >= 2 ? heroTrend : data.activityTrend}
                trendLabel={data.activityTrendLabel || data.periodLabel}
                onBucketClick={onAgeBucketClick}
                onMonthClick={onMonthClick}
                selectedMonth={selectedMonth}
              />

              <div className="space-y-3">
                {/*
                 * 9 พ.ย. 2569 ถอด "สรุปอัตราในช่วงที่เลือก" (เข้ามา − หาได้ − ยกเลิก = เหลือหา) — เจ้าของ "ตามร่างทั้งหมด":
                 * Dashboard = ไล่ SLA · สมการใบขออยู่หน้าหลักที่เดียว (นับต่างแบบกันแล้วงง · ได้บางส่วนแล้วยกเลิกเคยนับซ้ำทั้งสองกล่อง)
                 */}
                {/* การ์ดขาว + กล่องเทาตัวเลขใหญ่ แบบกล่องสมการหน้าหลัก (เจ้าของ 9 พ.ย. 2569 "ทำ Dashboard ให้สวยแบบเดียวกันด้วย") */}
                <div className={cn(DASH.panel, 'p-4 sm:p-6')} data-testid="dashboard-work-status">
                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-lg font-medium text-foreground">สถานะทำงาน</p>
                    <p className="text-sm text-muted-foreground">นับอัตรา</p>
                  </div>
                  {/* ใช้การ์ดทรงเดียวกับ "สรุปอัตราในช่วงที่เลือก" ตามที่เจ้าของสั่ง — กวาดตาอ่านง่ายกว่าชิป
                      ครบทุกสถานะเท่าเดิม (ตัวเลข 0 ก็ยังอยู่ ไม่ซ่อน) · กดแล้วเปิดลิสต์ใบขอสถานะนั้นเหมือนเดิม */}
                  {/* เจ้าของสั่ง 10 ส.ค. 2569: "แถวละ 5 จะได้พอดีกัน" และ "ไม่เป็น visual control เลย"
                      → ใส่แถบสัดส่วนเทียบยอดรวมของทุกสถานะ ทำให้กวาดตาแล้วเห็นทันทีว่าอัตรา
                      ไปกองอยู่สถานะไหน ไม่ต้องอ่านเลขทีละใบแล้วเทียบในหัวเอง
                      (การ์ดตัวเดียวกับ KPI ด้านบนอยู่แล้ว — มันรองรับ `progressPercent` มาแต่แรก
                      แค่ไม่เคยถูกส่งค่าให้) */}
                  {(() => {
                    const list = data.workStatusKpis ?? [];
                    // 🔴 QA 17 ต.ค. 2569: การ์ด "ทั้งหมด" อยู่ในลิสต์เดียวกัน ห้ามบวกซ้ำเป็นตัวหาร — ตัวหาร = เลขของ "ทั้งหมด" (ทั้งสองแถว)
                    const total = workStatusPercentBase(list);
                    // สีพาสเทลแยกเรื่อง (เจ้าของ 23 พ.ย. 2569): ใบขอทั้งหมด = เทา ("เอาสีอื่นไม่งั้นงงตีกับยังไม่ปิด") ·
                    // ยังไม่ปิด + แถวสถานะ = ฟ้า · ปิดแล้ว = เขียว · ยกเลิก = ชมพู
                    const washOf = (id: string) => {
                      const done = parseWorkDoneBoxId(id);
                      return done ? (done.kind === 'filled' ? 'success' : 'danger') : 'info';
                    };
                    // แถบสัดส่วนเทียบกล่องแรกของแถวนั้น (แถวบนสุด = ใบขอทั้งหมด · แถวสถานะ = ทั้งหมด)
                    const tiles = (rows: typeof list, base = total, totalId?: string) =>
                      rows.map((kpi) => (
                        <DashboardKpiCard
                          key={kpi.id}
                          surface="tile"
                          kpi={kpi}
                          progressPercent={(() => {
                            const b = kpi.progressBase ?? base;
                            return b > 0 ? Math.round((kpi.value / b) * 100) : 0;
                          })()}
                          wash={kpi.id === totalId ? 'neutral' : washOf(kpi.id)}
                          selected={statusPick?.kpiId === kpi.id}
                          onClick={onKpiClick ? () => onKpiClick(kpi.id, kpi.label, kpi.secondaryCount ?? null) : undefined}
                        />
                      ));
                    const advance = data.workStatusAdvanceKpis ?? [];
                    const top = data.workStatusTopKpis ?? [];
                    const advanceTop = data.workStatusAdvanceTopKpis ?? [];
                    /**
                     * แถวบน 3 กล่อง ใบขอทั้งหมด · ปิดแล้ว · ยกเลิก · "ยังไม่ปิด" อยู่หัวแถวสถานะ (เจ้าของ 23 พ.ย. 2569
                     * "ย้ายมาไว้กับพวก กำลังดำเนินการสรรหา จะได้รู้ว่าพวกนั้นรวมแล้วได้ยอดไหน") — กล่องแรกของแถวสถานะ (id เดิม) ใช้ชื่อ ยังไม่ปิด
                     */
                    const withOpen = (topRow: typeof list, rows: typeof list) =>
                      rows.length ? { topRow, rows: [{ ...rows[0], label: WORK_OPEN_LABEL }, ...rows.slice(1)] } : { topRow, rows };
                    /**
                     * ═══ คงเหลือ = ถึงวันแล้ว + ล่วงหน้า (เจ้าของ 27 พ.ย. 2569 · Choice "แบ่งสองช่องในกล่อง") ═══
                     * > "ใบขอทั้งหมด > ปิดแล้ว > ยกเลิก > คงเหลือ · คงเหลือคือยอดของ ยังไม่ปิดทั้ง ถึงวันแล้ว กับ ล่วงหน้า"
                     * แถวบนมี "คงเหลือ" ต่อท้าย (กล่องรวมเดิม `work_status_total`) แบ่งสองช่องในกล่อง กดแต่ละช่องดูใบได้
                     * แถวสถานะนำด้วย "ถึงวันแล้ว" (`WORK_STATUS_DUE_ID` = คงเหลือ − ล่วงหน้า) ⇒ แถวสถานะบวกกันได้เลขหัวแถวเสมอ
                     * ตัวตัดสินใบ = `jobInWorkStatusBox` ตัวเดิม (เลขกับรายการตอนกดเท่ากัน)
                     */
                    const remain = list[0];
                    const advanceAll = advance[0];
                    const dueKpi =
                      remain && advanceAll
                        ? {
                            ...remain,
                            id: WORK_STATUS_DUE_ID,
                            label: WORK_STATUS_DUE_LABEL,
                            value: Math.max(remain.value - advanceAll.value, 0),
                            secondaryCount: Math.max((remain.secondaryCount ?? 0) - (advanceAll.secondaryCount ?? 0), 0),
                            description: `ถึงวันที่ต้องการคนแล้ว · ยังไม่ปิด`,
                          }
                        : null;
                    const mainView = dueKpi ? { topRow: top, rows: [dueKpi, ...list.slice(1)] } : withOpen(top, list);
                    const advanceView = withOpen(advanceTop, advance);
                    const part = (kpi: (typeof list)[number], dot: string) => (
                      <Button
                        key={kpi.id}
                        type="button"
                        variant="outline"
                        onClick={onKpiClick ? () => onKpiClick(kpi.id, kpi.label, kpi.secondaryCount ?? null) : undefined}
                        aria-pressed={statusPick?.kpiId === kpi.id}
                        className={cn(
                          'h-auto min-w-0 flex-1 flex-col items-start gap-0 whitespace-normal rounded-xl bg-card px-3 py-2 text-left font-normal',
                          statusPick?.kpiId === kpi.id && 'ring-2 ring-ring',
                        )}
                        data-testid={`dashboard-remain-part-${kpi.id}`}
                      >
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className={cn('size-2 rounded-full', dot)} aria-hidden />
                          {kpi.label}
                        </span>
                        <span className="text-xl font-medium tabular-nums text-foreground">
                          {kpi.value.toLocaleString('th-TH')}
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            · {(kpi.secondaryCount ?? 0).toLocaleString('th-TH')} ใบ
                          </span>
                        </span>
                      </Button>
                    );
                    const remainTile =
                      remain && dueKpi && advanceAll ? (
                        <div className={cn('space-y-2 rounded-xl p-4', TONE.info.wash)} data-testid="dashboard-remain">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={onKpiClick ? () => onKpiClick(remain.id, WORK_REMAIN_LABEL, remain.secondaryCount ?? null) : undefined}
                            aria-pressed={statusPick?.kpiId === remain.id}
                            className={cn(
                              'block h-auto w-full whitespace-normal p-0 text-left font-normal hover:bg-transparent',
                              statusPick?.kpiId === remain.id && 'ring-2 ring-ring',
                            )}
                          >
                            <span className="block text-sm text-slate-600 dark:text-slate-400">{WORK_REMAIN_LABEL}</span>
                            <span className="mt-1.5 block text-4xl font-medium tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                              {remain.value.toLocaleString('th-TH')}
                              <span className="ml-1.5 text-sm font-normal text-slate-600 dark:text-slate-400">
                                · {(remain.secondaryCount ?? 0).toLocaleString('th-TH')} ใบขอ
                              </span>
                            </span>
                            {/* สมการของกล่อง (30 พ.ย. 2569 "บวกลบไม่ลงตัวปะ") — ใบขอทั้งหมด − ปิดแล้ว − ยกเลิก = เหลือหา */}
                            {remain.description ? (
                              <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{remain.description}</span>
                            ) : null}
                          </Button>
                          {/* แถบแบ่งสองท่อนตามสัดส่วน ถึงวันแล้ว | ล่วงหน้า */}
                          <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10" aria-hidden>
                            <span className={cn('h-full', TONE.info.dot)} style={{ width: `${remain.value > 0 ? (dueKpi.value / remain.value) * 100 : 0}%` }} />
                            <span className={cn('h-full', TONE.violet.dot)} style={{ width: `${remain.value > 0 ? (advanceAll.value / remain.value) * 100 : 0}%` }} />
                          </div>
                          <div className="flex items-stretch gap-1.5">
                            {part(dueKpi, TONE.info.dot)}
                            <span className="self-center text-sm text-muted-foreground" aria-hidden>
                              +
                            </span>
                            {part({ ...advanceAll, label: WORK_STATUS_ADVANCE_LABEL }, TONE.violet.dot)}
                          </div>
                        </div>
                      ) : null;
                    return (
                      <>
                        {/* แถวบนสุด ใบขอทั้งหมด · ปิดแล้ว · ยกเลิก · คงเหลือ (เจ้าของ 23 + 27 พ.ย. 2569) · ใต้ลงมาแถวสถานะ นำด้วย ถึงวันแล้ว */}
                        {mainView.topRow.length ? (
                          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="dashboard-work-top">
                            {tiles(mainView.topRow, mainView.topRow[0]?.value ?? 0, mainView.topRow[0]?.id)}
                            {remainTile}
                          </div>
                        ) : null}
                        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">{tiles(mainView.rows, total)}</div>
                        {/* แถวล่วงหน้า (เจ้าของ 22 พ.ย. 2569 "ล่วงหน้าแยกออกมาแล้วเป็นอีกแถวที่บอกสถานะ") — ใบล่วงหน้าที่ยังไม่ถึงวันต้องการ
                            แยกตามสถานะเดียวกับแถวบน · กล่องแรก = ล่วงหน้าทั้งแถว · สองแถวรวมกัน = ทั้งหมด */}
                        {advance.length ? (
                          <div className="mt-5 space-y-3" data-testid="dashboard-work-status-advance">
                            <p className="text-base font-medium text-foreground">ล่วงหน้า · ยังไม่ถึงวันต้องการ</p>
                            {advanceView.topRow.length ? (
                              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-testid="dashboard-work-advance-top">
                                {tiles(advanceView.topRow, advanceView.topRow[0]?.value ?? 0, advanceView.topRow[0]?.id)}
                              </div>
                            ) : null}
                            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">{tiles(advanceView.rows, advance[0]?.value ?? 0)}</div>
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* กราฟ ทั้งหมด/ฉุกเฉิน/ล่วงหน้า — วางใต้การ์ด KPI ให้เห็นทันทีโดยไม่ต้องกางแผง
                  (เจ้าของสั่ง 18 ส.ค. 2569) · เลขชุดเดียวกับการ์ด「เข้ามา」 เปลี่ยนตามตัวกรองเอง */}
              {statusPick?.flowMonths ? (
                <DashboardWorkFlowMonths
                  key={statusPick.kpiId}
                  label={statusPick.label}
                  rows={statusPick.flowMonths}
                  onMonthClick={onMonthClick}
                  onClear={() => onStatusPickClear?.()}
                />
              ) : statusPick?.months ? (
                <DashboardWorkMonths
                  key={statusPick.kpiId}
                  label={statusPick.label}
                  rows={statusPick.months}
                  onMonthClick={onMonthClick}
                  onClear={() => onStatusPickClear?.()}
                />
              ) : statusPick ? (
                <DashboardStatusLeadPanel
                  key={statusPick.kpiId}
                  label={statusPick.label}
                  panel={statusPick.panel}
                  amountLabel={statusPick.amountLabel}
                  note={statusPick.note}
                  onClear={() => onStatusPickClear?.()}
                  onOpenJob={onOpenJob}
                />
              ) : leadKindBreakdown ? (
                <DashboardLeadKindChart
                  breakdown={leadKindBreakdown}
                  scopeLabel={data.activityTrendLabel || data.periodLabel}
                  mismatchNote={leadKindMismatch ?? null}
                  onSliceClick={onLeadKindClick}
                />
              ) : null}

              {/* ต่อจากกราฟชนิดใบขอทันที — คนอ่านเพิ่งเห็นว่า "ฉุกเฉิน/ล่วงหน้ามีกี่ใบ"
                  คำถามถัดไปคือ "แล้วปิดทันไหม" (เจ้าของสั่งตรง 22 ส.ค. 2569) */}
              {slaByLeadKind ? (
                <DashboardSlaByLeadKind
                  table={slaByLeadKind}
                  onCellClick={onSlaCellClick}
                  onRowClick={onSlaRowClick}
                  closedLoaded={slaClosedLoaded}
                  onLoadClosed={onLoadClosedForSla}
                  loadingClosed={closedTotalsLoading}
                />
              ) : null}

              {/* ⚠️ การ์ด "ต้องแก้วันนี้" (DashboardPriorityQueue) ถูกเอาออก 10 ส.ค. 2569 ตามที่เจ้าของสั่ง
                  — ตัวคำนวณ `priorityWorkQueue` ยังอยู่ใน buildDashboardData และยังมีเทสต์คุม
                  เผื่อเอากลับมา
                  ⚠️ การ์ด "สมการงานค้าง" (DashboardFlowView) ถูกเอาออก 1 พ.ย. 2569 ตามที่เจ้าของสั่ง
                  ("ถ้าใช่เอาออก" — โผล่มาเองหลังหน้าเปิดที่เดือนก่อน) · `data.flowView` ยังคำนวณอยู่ เผื่อเอากลับมา */}

              {/* แผงรองยุบเป็นแถวกดขยาย (กติกา mockup ข้อ 02)
                  ⚠️ "สรุปผู้บริหาร" + "รายละเอียด Control Tower" ถอดออก 2 พ.ย. 2569 ตามที่เจ้าของสั่ง ("เอาออก")
                  — ตัวคำนวณ executiveInsights / requestCohortSummary / fulfillmentBreakdown ยังอยู่ใน buildDashboardData */}
              <DashboardExpandablePanel
                title="ภาระงานตามรหัสไซต์"
                subtitle={
                  activeSiteCount > 0
                    ? `เหลือหา ${siteOpenTotal.toLocaleString('th-TH')} อัตรา · ${activeSiteCount.toLocaleString('th-TH')} ไซต์ · กดเพื่อดู`
                    : 'กดเพื่อดูรายละเอียด'
                }
                open={showUnitOverview}
                onOpenChange={setShowUnitOverview}
              >
                <DashboardUnitOverviewChart
                  items={data.unitOverview}
                  periodLabel={data.periodLabel}
                  onSiteClick={onSiteClick}
                  hideHeader
                />
              </DashboardExpandablePanel>
              <DashboardExpandablePanel
                title="ภาระงานตามผู้รับผิดชอบ"
                subtitle={
                  data.recruiterOverview.length > 0
                    ? `${recruiterRoleSummary
                        .map((r) => `${r.label} ${r.people.toLocaleString('th-TH')} คน เหลือหา ${r.remaining.toLocaleString('th-TH')}`)
                        .join(' · ')} · กดเพื่อดู`
                    : 'กดเพื่อดูรายละเอียด'
                }
                open={showRecruiterOverview}
                onOpenChange={(open) => {
                  setShowRecruiterOverview(open);
                  if (open) onRecruiterPanelOpen?.();
                }}
              >
                <DashboardDriverOverview
                  items={data.recruiterOverview}
                  closedTotalsLoading={closedTotalsLoading}
                  onRecruiterClick={onRecruiterClick}
                  hideHeader
                  closedTotalsAvailable={closedTotalsAvailable}
                />
              </DashboardExpandablePanel>
              <DashboardExpandablePanel
                title="แนวโน้มรายเดือน"
                subtitle="เข้ามา / หาได้แล้ว / ยกเลิก / เหลือหา — กดเพื่อดู"
                open={showLifecycle}
                onOpenChange={setShowLifecycle}
              >
                <DashboardChartSection data={data} />
              </DashboardExpandablePanel>
            </div>
          </div>
          </>
        )}
      </div>
    </div>
  );
};

export default DashboardShell;

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { lockedBuOf, viewableBusOf } from '@/lib/userViewableBus';
import { unitLabel } from '@/lib/unitDisplay';
import { useLockedColumnWidths } from '@/hooks/useLockedColumnWidths';
import { conveyorLabel } from '@/lib/soRecruitNav';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/components/shared/PageHeader';
import type { JobRequest } from '@/types';
import { JOB_TYPE_LABELS } from '@/types';
import { jobSectorLabel, publicJobPositionLabel, requestActionOrTypeLabel } from '@/lib/unitRequestDisplay';
import {
  UNIT_SECTOR_FILTER_OPTIONS,
  matchesAnyUnitSectorFilter,
  unitSectorLabel,
} from '@/lib/unitSector';
import SearchField from '@/components/shared/SearchField';
import { useHeaderSearch } from '@/hooks/useHeaderSearch';
import { FilterSelect } from '@/components/shared/FilterSelect';
import { FilterMultiSelect } from '@/components/shared/FilterMultiSelect';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { toast } from '@/hooks/use-toast';
import { useUnitRequestsFeed } from '@/hooks/useUnitRequestsFeed';
import { navigateToUnitRequest, shouldOpenInNewTabFromEvent } from '@/lib/jobNavigation';
import { ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import Term from '@/components/shared/Term';
import JobUrgencyBadge from '@/components/jobs/JobUrgencyBadge';
import UnitRequestReplacementBadge from '@/components/jobs/UnitRequestReplacementBadge';
import RequestGapsLine from '@/components/jobs/RequestGapsLine';
import { matchesRequestGapFilter, REQUEST_GAP_FILTER_OPTIONS } from '@/lib/publishReadiness';
import { APPLICANT_PRESENCE_FILTER_OPTIONS, boardApplicantsPathOfJob, matchesApplicantPresenceFilter } from '@/lib/jobListApplicants';
import { fetchJobApplicantBreakdown } from '@/lib/publicApplicationsApi';
import { buildJobKeyIndex } from '@/lib/jobKeyIndex';
import PrequestBadge from '@/components/jobs/PrequestBadge';
import { UnitRequestNotePreview } from '@/components/jobs/UnitRequestNoteField';
import { UnitRequestWorkStatusBadge } from '@/components/jobs/UnitRequestWorkStatusField';
import {
  resolveUnitRequestWorkStatus,
  UNIT_REQUEST_WORK_STATUS_LABELS,
  UNIT_REQUEST_WORK_STATUS_OPTIONS,
} from '@/lib/unitRequestWorkStatus';
import { formatYmdDmyBe, toYmdBangkok } from '@/lib/dateTh';
import { DASH } from '@/lib/designTokens';
import { jobPositionUnits, remainingPositionsOf } from '@/lib/jobPositionUnits';
import {
  AGE_DAYS_MULTI_OPTIONS,
  compareJobsForListSort,
  getJobAgeChipInfo,
  JOB_AGE_CHIP_META,
  getJobRequestSubmittedDate,
  JOB_LIST_SORT_OPTIONS,
  matchesAnyAgeDaysFilter,
  matchesAnyNoteFilter,
  matchesAnyReplacementFilter,
  matchesAnyUrgencyFilter,
  REPLACEMENT_FILTER_OPTIONS,
  URGENCY_FILTER_OPTIONS,
} from '@/lib/jobUrgency';
import {
  compareJobsByTableColumn,
  JOB_LIST_TABLE_COLUMN_LABEL,
  toggleTableSort,
  type JobListTableColumn,
} from '@/lib/jobListTableSort';
import { JOB_STAFF_ROSTER_CHANGED_EVENT } from '@/lib/jobStaffRemote';
import { buildRecruiterNameOptions, buildScreenerNameOptions, buildOplNameOptions, countJobsByStaffName, countUnassignedRecruiters, countUnassignedScreeners, countUnassignedOpls, matchesAnyRecruiterFilter, matchesAnyScreenerFilter, matchesAnyOplFilter, STAFF_ASSIGNEE_UNASSIGNED, STAFF_ASSIGNEE_UNASSIGNED_LABEL } from '@/lib/jobStaffNames';
import {
  departmentFilterOptions,
  filterUnitRequestsByAnyDepartment,
  extractJobSubtypeLabel,
  filterUnitRequestsByAnyJobSubtype,
  jobSubtypeFilterOptions,
} from '@/lib/siamrajUnitFilters';
import {
  groupedUnitFilterOptions,
  matchesUnitOrganizationFilter,
  matchesAnyUnitOrganizationFilter,
  unitOrganizationKey,
} from '@/lib/unitGroupName';
import { cleanedAddressSummary } from '@/lib/districtMatch';
import ListPaginationBar from '@/components/shared/ListPaginationBar';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchSiamrajClosedRequests, fetchSiamrajUnitRequest } from '@/lib/siamrajUnitRequestsApi';
import { friendlyErrorText } from '@/lib/friendlyError';
import LoadErrorNotice from '@/components/shared/LoadErrorNotice';
import { boardScrapPathOfRequest, fetchScrapCountsByRequest, type ScrapCountsByRequest } from '@/lib/scrapCandidatesApi';
import { Button } from '@/components/ui/button';
import BulkScrapDialog from '@/components/jobs/BulkScrapDialog';
import { requestNoMatchesSearch } from '@/lib/siamrajRequestNo';
import { getTotalPages } from '@/lib/pagination';
import {
  JOB_LIST_DEFAULTS,
  buildJobListSearchParams,
  jobListReturnTo,
  mergeJobListState,
  parseJobListSearchParams,
} from '@/lib/jobListPageState';
import { saveJobListLastUrl, saveUnitLastPath } from '@/lib/jobUnitSessionState';
import { usePageTitle } from '@/hooks/usePageTitle';

function formatSubmittedDate(job: JobRequest): string {
  const d = getJobRequestSubmittedDate(job);
  if (!d) return '—';
  // ตัดวันตามปฏิทินกรุงเทพ (เหมือน jobUrgency.submittedDateYmd) — toISOString (UTC) เลื่อน
  // ย้อน 1 วันทุกแถว ไม่ตรงกับหน้ารายละเอียดที่ใช้ formatYmdDmyBe(job.request_date) ตรง ๆ
  return formatYmdDmyBe(toYmdBangkok(d));
}

/**
 * ชิป「ผ่านมา」— ข้อความ + สี + tooltip มาจาก `getJobAgeChipInfo` **ที่เดียว**
 *
 * 🔴 **ห้ามแยกข้อความกับสีไปอ่านคนละฟังก์ชัน** (บั๊กเดิมที่เจ้าของทัก 19 ส.ค. 2569:
 * ข้อความว่า "ล่วงหน้า" แต่สีมาจากอายุที่นับวันจากวันที่กรอก → ใบล่วงหน้าได้สี "ด่วน"
 * ส้ม และ tooltip ขึ้นคำว่า "ด่วน" · *"ล่วงหน้าสีอะไรก็สีนั้น … มาทำล่วงหน้าหลาย ๆ สี
 * ให้งงทำไม"*) — ตอนนี้ใบล่วงหน้าเป็น**เขียวชุดเดียวเสมอ** ไม่ว่ากรอกไว้นานแค่ไหน
 *
 * `withPrefix` = การ์ดบนมือถือ (ไม่มีหัวคอลัมน์บอก) · ตารางไม่ต้องเพราะหัวคอลัมน์เขียนว่า "ผ่านมา"
 */
const JobAgeChip: React.FC<{ job: JobRequest; withPrefix?: boolean }> = ({ job, withPrefix }) => {
  const info = getJobAgeChipInfo(job);
  return (
    <span
      className={cn('jarvis-chip whitespace-nowrap', JOB_AGE_CHIP_META[info.level].chipCls)}
      title={info.title}
    >
      {withPrefix ? info.cardText : info.text}
    </span>
  );
};

const SIAMRAJ_REQUEST_NO_RE = /^[a-z]{2,4}\d{4,}$/i;

function looksLikeSiamrajRequestNo(value: string): boolean {
  return SIAMRAJ_REQUEST_NO_RE.test(value.trim());
}

/** คำในช่องค้นหาของหน้าใบขอ — ใช้ทั้งแถบบนและทางถอย */
const JOB_LIST_SEARCH_PLACEHOLDER = 'เลขที่ใบขอ, Code site, หน่วยงาน...';

const JobListPage: React.FC = () => {
  // ชื่อแท็บเบราว์เซอร์ (QA 5 ธ.ค. 2569 ข้อ 33 — เดิมขึ้นแค่ชื่อระบบ)
  usePageTitle('ใบขอ');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const { user } = useAuth();
  /** admin เห็นทุกแผนก · คนที่ดูได้ BU เดียวถูกล็อก · ดูหลาย BU (ดูเพิ่ม · 28 ต.ค. 2569) = เลือกได้ในชุดของตัวเอง */
  const lockedDepartmentCode = lockedBuOf(user);
  const viewableBus = viewableBusOf(user);

  const listState = useMemo(() => parseJobListSearchParams(searchParams), [searchParams]);
  const {
    filter,
    search,
    unitFilter,
    departmentFilter: departmentFilterRaw,
    jobSubtypeFilter,
    positionFilter,
    recruiterFilter,
    screenerFilter,
    oplFilter,
    urgencyFilter,
    workStatusFilter,
    noteFilter,
    replacementFilter,
    sectorFilter,
    ageDaysFilter,
    gapFilter,
    applicantFilter,
    sort,
    tableSort,
    page,
    pageSize,
  } = listState;
  // ต้อง memo — ถ้าสร้าง array ใหม่ทุก render จะทำให้ useMemo/useEffect ที่ผูกอยู่ด้านล่างรันไม่จบ
  const departmentFilter = useMemo(
    () => (lockedDepartmentCode ? [lockedDepartmentCode] : departmentFilterRaw),
    [lockedDepartmentCode, departmentFilterRaw],
  );

  const returnTo = jobListReturnTo(location.pathname, location.search);
  const openJob = useCallback(
    (job: JobRequest, e?: { metaKey: boolean; ctrlKey: boolean; button: number; altKey?: boolean }) => {
      // เปิดแท็บใหม่เฉพาะตอนกด Ctrl/⌘ หรือคลิกกลางเท่านั้น (ไม่มีค่า preference แล้ว)
      navigateToUnitRequest(job, navigate, {
        returnTo,
        openInNewTab: e ? shouldOpenInNewTabFromEvent(e) : false,
      });
    },
    [navigate, returnTo],
  );

  const updateListState = useCallback(
    (patch: Partial<typeof listState>) => {
      // ใช้รูปแบบฟังก์ชัน — merge จาก URL ล่าสุดเสมอ กันแก้หลายฟิลเตอร์ติด ๆ กันแล้วทับกันเอง
      setSearchParams(
        (prev) => buildJobListSearchParams(mergeJobListState(parseJobListSearchParams(prev), patch)),
        { replace: true },
      );
    },
    [setSearchParams],
  );
  /** ช่องค้นหาอยู่บนแถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 "ทั้งระบบ") — ค้นเรื่องเดิม เขียน URL เหมือนเดิม */
  const searchInHeader = useHeaderSearch({
    value: search,
    onChange: (v) => updateListState({ search: v }),
    placeholder: JOB_LIST_SEARCH_PLACEHOLDER,
  });

  /**
   * ยอดคนกรอกต่อใบ (เจ้าของ 16 พ.ย. 2569) — ตัวเดียวกับกล่องงาน · null = ยังโหลดไม่เสร็จ/โหลดไม่ได้ (ห้ามขึ้น 0)
   * คีย์ของยอดเป็น job_id ฝั่งเรา (`sql:`) ⇒ เทียบสองคีย์ผ่าน jobKeyIndex เหมือนกล่องงาน
   */
  const [applicantCounts, setApplicantCounts] = useState<Record<string, number> | null>(null);
  /** โทรแล้วต่อใบ (AI หรือเจ้าหน้าที่ · 2 ธ.ค. 2569 Choice "โทรแล้ว/คนกรอก") — ไม่มีคีย์ = server ยังบอกไม่ได้ */
  const [calledCounts, setCalledCounts] = useState<Record<string, number> | null>(null);
  const [applicantCountsFailed, setApplicantCountsFailed] = useState(false);
  const [applicantCountsRev, setApplicantCountsRev] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchJobApplicantBreakdown()
      .then((b) => {
        if (cancelled) return;
        setApplicantCounts(b.counts);
        const called: Record<string, number> = {};
        for (const [k, v] of Object.entries(b.aiCounts)) if (typeof v.called === 'number') called[k] = v.called;
        setCalledCounts(called);
        setApplicantCountsFailed(false);
      })
      .catch(() => {
        if (!cancelled) setApplicantCountsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applicantCountsRev]);
  const applicantKeyIdx = useMemo(
    () => buildJobKeyIndex(Object.entries(applicantCounts ?? {}).map(([k, n]) => [k, { key: k, n }] as const)),
    [applicantCounts],
  );
  const applicantCountOf = useCallback(
    (j: JobRequest): number | null => (applicantCounts ? (applicantKeyIdx.get(j.id)?.n ?? 0) : null),
    [applicantCounts, applicantKeyIdx],
  );
  /** คนกรอกที่โทรแล้วของใบ — ใบที่มีคนกรอกแต่ server ไม่ส่งยอดโทร = null (ขึ้นขีด ไม่ใช่ 0) · ไม่มีคนกรอก = 0 */
  const calledCountOf = useCallback(
    (j: JobRequest): number | null => {
      if (!calledCounts) return null;
      const key = applicantKeyIdx.get(j.id)?.key;
      if (!key) return 0;
      return calledCounts[key] ?? null;
    },
    [calledCounts, applicantKeyIdx],
  );
  /**
   * รายชื่อจาก Scrap ต่อใบ (เจ้าของ 17 พ.ย. 2569 รูปตารางใบขอ "เพิ่ม Scrap มาด้วย") — ผูกด้วยเลขใบขอจริงใน ERP
   * null = ยังโหลดไม่เสร็จ/โหลดไม่ได้ (ขีด ไม่ใช่ 0) · ใบขอล่วงหน้าสั่ง Scrap ไม่ได้ = ขีด
   */
  const [scrapCounts, setScrapCounts] = useState<ScrapCountsByRequest | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchScrapCountsByRequest()
      .then((c) => !cancelled && setScrapCounts(c))
      .catch(() => !cancelled && setScrapCounts(null));
    return () => {
      cancelled = true;
    };
  }, [applicantCountsRev]);
  const scrapCountOf = useCallback(
    (j: JobRequest): number | null => {
      const no = /^siamraj-sql:(.+)$/.exec(j.id)?.[1]?.toUpperCase();
      if (!scrapCounts || !no) return null;
      return scrapCounts.counts[no] ?? 0;
    },
    [scrapCounts],
  );
  /** โทรแล้วจากรายชื่อ Scrap ของใบ (19 พ.ย. 2569 "โทรเท่าไหร่/จำนวน Scrap") — null = ยังโหลด */
  const scrapCalledOf = useCallback(
    (j: JobRequest): number | null => {
      const no = /^siamraj-sql:(.+)$/.exec(j.id)?.[1]?.toUpperCase();
      if (!scrapCounts || !no) return null;
      return scrapCounts.called[no] ?? 0;
    },
    [scrapCounts],
  );

  /** กดเลขคนกรอก = แท็บผู้สมัครของกล่องงาน กรองใบนั้น ขึ้นทุกคน เลขตรงกับคอลัมน์ (16 พ.ย. 2569) */
  const openApplicantsOfJob = useCallback(
    (j: JobRequest) => navigate(boardApplicantsPathOfJob(applicantKeyIdx.get(j.id)?.key ?? j.id), { state: { backTo: returnTo } }),
    [navigate, applicantKeyIdx, returnTo],
  );

  /**
   * จำนวนตัวกรองที่ถูกเลือกอยู่จริง — ใช้ทั้งป้ายบนหัวและตัดสินว่าจะกางกล่องไหม
   * ⚠️ `filter` (ใบขอเปิด/ปิด) ค่าตั้งต้นคือ 'active' จึงนับเฉพาะตอนถูกเปลี่ยน
   * ⚠️ แผนกที่ถูก**ล็อกด้วยสิทธิ์**ไม่นับ — ผู้ใช้ไม่ได้เลือกเอง และปลดไม่ได้
   */
  const activeFilterCount = useMemo(() => {
    const lists = [
      lockedDepartmentCode ? [] : departmentFilterRaw,
      unitFilter,
      jobSubtypeFilter,
      positionFilter,
      recruiterFilter,
      screenerFilter,
      oplFilter,
      urgencyFilter,
      workStatusFilter,
      noteFilter,
      replacementFilter,
      sectorFilter,
      ageDaysFilter,
      gapFilter,
      applicantFilter,
    ];
    let n = lists.reduce((acc, v) => acc + (Array.isArray(v) ? v.length : v ? 1 : 0), 0);
    /**
     * 🔴 เทียบกับ **ค่าตั้งต้นจริง** (`JOB_LIST_DEFAULTS.filter` = 'all') ห้าม hardcode
     * เคยเขียน `!== 'active'` แล้วพัง: เปิดหน้าเปล่า ๆ ได้ 'all' ⇒ นับเป็น 1 ตลอด
     * ⇒ กล่องกางทุกครั้งและขึ้นป้าย "เลือกอยู่ 1" ทั้งที่ไม่ได้เลือกอะไร
     */
    if (filter !== JOB_LIST_DEFAULTS.filter) n += 1;
    return n;
  }, [
    lockedDepartmentCode,
    departmentFilterRaw,
    unitFilter,
    jobSubtypeFilter,
    positionFilter,
    recruiterFilter,
    screenerFilter,
    oplFilter,
    urgencyFilter,
    workStatusFilter,
    noteFilter,
    replacementFilter,
    sectorFilter,
    ageDaysFilter,
    gapFilter,
    applicantFilter,
    filter,
  ]);

  /** กางเองเมื่อมีตัวกรองติดอยู่ — ไม่งั้นเลขน้อยลงโดยไม่มีอะไรบอกว่าเพราะอะไร */
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** ป๊อป Scrap ทั้งหน้า (เจ้าของ 23 พ.ย. 2569 "Scraping ทีเดียวได้ทั้งหน้า") — ใบ = แถวที่ตารางแสดงอยู่ */
  const [bulkScrapOpen, setBulkScrapOpen] = useState(false);
  useEffect(() => {
    if (activeFilterCount > 0) setFiltersOpen(true);
  }, [activeFilterCount]);

  const [staffRosterRev, setStaffRosterRev] = useState(0);

  const [lookupJob, setLookupJob] = useState<JobRequest | null>(null);
  const { jobs: openJobs, loading, refreshing, siamrajPrimary, loadError, refetch } = useUnitRequestsFeed();
  /**
   * ใบที่ปิดแล้ว 30 วันล่าสุด — โหลดเมื่อเลือก "ปิดแล้ว" เท่านั้น (เจ้าของเคาะ 18 ต.ค. 2569 "เลือกปิดแล้วก็ต้องโชว์ปิดแล้วมาสิ่")
   * เดิมฟีดมีแต่ใบเปิด ⇒ ตัวกรองปิดแล้วได้ 0 ทุกครั้ง · เส้นเดียวกับที่ Dashboard ใช้ (`?closed=1`)
   */
  const [closedJobs, setClosedJobs] = useState<JobRequest[] | null>(null);
  const [closedLoading, setClosedLoading] = useState(false);
  const [closedError, setClosedError] = useState<string | null>(null);
  const [closedRev, setClosedRev] = useState(0);
  /**
   * 🔴 ดึงใบปิดเฉพาะตอนเลือก "ปิดแล้ว" (เจ้าของ 19 ต.ค. 2569 *"ใบขอที่ถูกปิดไปแล้วทำไมมันเด้งกลับมา"*)
   * เดิม (18 ต.ค.) ดึงทุกครั้งที่ไม่ใช่ "เปิดอยู่" ⇒ ค่าเริ่ม "ทั้งหมด" ขึ้น 445 = เปิด 344 + ใบปิด 101 ใบเด้งกลับมา
   */
  const wantClosed = siamrajPrimary && filter === 'closed';
  useEffect(() => {
    if (!wantClosed) return;
    let alive = true;
    const to = toYmdBangkok(new Date());
    const from = toYmdBangkok(new Date(Date.now() - 29 * 86_400_000));
    setClosedLoading(true);
    setClosedError(null);
    fetchSiamrajClosedRequests(from, to)
      .then((rows) => alive && setClosedJobs(rows))
      .catch((e: unknown) => alive && setClosedError(friendlyErrorText(e, 'โหลดใบที่ปิดแล้วไม่สำเร็จ')))
      .finally(() => alive && setClosedLoading(false));
    return () => {
      alive = false;
    };
  }, [wantClosed, closedRev]);
  const jobs = useMemo(() => {
    if (!wantClosed || !closedJobs) return openJobs;
    const seen = new Set(openJobs.map((j) => j.id));
    return [...openJobs, ...closedJobs.filter((j) => !seen.has(j.id))];
  }, [openJobs, closedJobs, wantClosed]);

  useEffect(() => {
    saveUnitLastPath('/jobs/list');
    saveJobListLastUrl(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const fn = () => setStaffRosterRev((x) => x + 1);
    window.addEventListener(JOB_STAFF_ROSTER_CHANGED_EVENT, fn);
    return () => window.removeEventListener(JOB_STAFF_ROSTER_CHANGED_EVENT, fn);
  }, []);

  useEffect(() => {
    if (!siamrajPrimary) {
      setLookupJob(null);
      return;
    }
    const q = search.trim();
    if (!looksLikeSiamrajRequestNo(q)) {
      setLookupJob(null);
      return;
    }
    let cancelled = false;
    void fetchSiamrajUnitRequest(q)
      .then((job) => {
        if (!cancelled) setLookupJob(job);
      })
      .catch(() => {
        if (!cancelled) setLookupJob(null);
      });
    return () => {
      cancelled = true;
    };
  }, [search, siamrajPrimary]);

  const recruiters = useMemo(() => {
    void staffRosterRev;
    return buildRecruiterNameOptions(jobs);
  }, [staffRosterRev, jobs]);

  const screeners = useMemo(() => {
    void staffRosterRev;
    return buildScreenerNameOptions(jobs);
  }, [staffRosterRev, jobs]);

  const opls = useMemo(() => {
    void staffRosterRev;
    return buildOplNameOptions(jobs);
  }, [staffRosterRev, jobs]);

  const departmentOptions = useMemo(
    () => (siamrajPrimary ? departmentFilterOptions(jobs) : []),
    [jobs, siamrajPrimary],
  );

  const departmentScopedJobs = useMemo(
    () => (siamrajPrimary ? filterUnitRequestsByAnyDepartment(jobs, departmentFilter) : jobs),
    [jobs, siamrajPrimary, departmentFilter],
  );

  const jobSubtypeOptions = useMemo(
    () => (siamrajPrimary ? jobSubtypeFilterOptions(departmentScopedJobs) : []),
    [departmentScopedJobs, siamrajPrimary],
  );

  const subtypeScopedJobs = useMemo(
    () => (siamrajPrimary ? filterUnitRequestsByAnyJobSubtype(departmentScopedJobs, jobSubtypeFilter) : departmentScopedJobs),
    [departmentScopedJobs, siamrajPrimary, jobSubtypeFilter],
  );


  const scopedJobs = subtypeScopedJobs;

  /** ตำแหน่ง — ป้ายเดียวกับคอลัมน์ตำแหน่งในตาราง · ใบมากสุดก่อน (เจ้าของ 20 พ.ย. 2569 "เพิ่มตัวกรอง ตำแหน่งให้หน่อย") */
  const positionOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of scopedJobs) {
      const p = publicJobPositionLabel(j);
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'))
      .map(([p, n]) => ({ value: p, label: `${p} (${n})` }));
  }, [scopedJobs]);

  const unitOptions = useMemo(
    () => groupedUnitFilterOptions(scopedJobs),
    [scopedJobs],
  );

  const unitScopeNames = useMemo(
    () => scopedJobs.map((j) => j.unit_name),
    [scopedJobs],
  );

  const recruiterFilterScope = useMemo(() => {
    return scopedJobs.filter((j) => {
      if (!matchesAnyUnitOrganizationFilter(j.unit_name, unitFilter, unitScopeNames)) return false;
      if (!matchesAnyScreenerFilter(j, screenerFilter)) return false;
      if (!matchesAnyOplFilter(j, oplFilter)) return false;
      return true;
    });
  }, [scopedJobs, unitFilter, screenerFilter, oplFilter, unitScopeNames]);

  const screenerFilterScope = useMemo(() => {
    return scopedJobs.filter((j) => {
      if (!matchesAnyUnitOrganizationFilter(j.unit_name, unitFilter, unitScopeNames)) return false;
      if (!matchesAnyRecruiterFilter(j, recruiterFilter)) return false;
      if (!matchesAnyOplFilter(j, oplFilter)) return false;
      return true;
    });
  }, [scopedJobs, unitFilter, recruiterFilter, oplFilter, unitScopeNames]);

  const oplFilterScope = useMemo(() => {
    return scopedJobs.filter((j) => {
      if (!matchesAnyUnitOrganizationFilter(j.unit_name, unitFilter, unitScopeNames)) return false;
      if (!matchesAnyRecruiterFilter(j, recruiterFilter)) return false;
      if (!matchesAnyScreenerFilter(j, screenerFilter)) return false;
      return true;
    });
  }, [scopedJobs, unitFilter, recruiterFilter, screenerFilter, unitScopeNames]);

  const unassignedRecruiterCount = useMemo(
    () => countUnassignedRecruiters(recruiterFilterScope),
    [recruiterFilterScope],
  );

  const unassignedScreenerCount = useMemo(
    () => countUnassignedScreeners(screenerFilterScope),
    [screenerFilterScope],
  );

  const unassignedOplCount = useMemo(
    () => countUnassignedOpls(oplFilterScope),
    [oplFilterScope],
  );

  const recruiterCounts = useMemo(
    () => countJobsByStaffName(recruiterFilterScope, 'recruiter_name'),
    [recruiterFilterScope],
  );

  const screenerCounts = useMemo(
    () => countJobsByStaffName(screenerFilterScope, 'screener_name'),
    [screenerFilterScope],
  );

  const oplCounts = useMemo(
    () => countJobsByStaffName(oplFilterScope, 'opl_name'),
    [oplFilterScope],
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();

    const pool = (() => {
      if (!lookupJob || !q) return scopedJobs;
      const lookupNo = (lookupJob.request_no || '').toLowerCase();
      if (!requestNoMatchesSearch(q, lookupJob.request_no)) return scopedJobs;
      /**
       * 🔴 ใบที่ปิดแล้ว (ยกเลิก/หยุด/หาได้ครบ) ห้ามโผล่ในรายการใบเปิด (เจ้าของ 20 ต.ค. 2569:
       * *"LBM6910003 LBM6910004 ยกเลิกแล้วทำไมไม่หาย … ฉันยังเห็นอยู่เลยหน้าใบขอ"* · กติกา "ถ้าปิดก็คือปิด")
       * เดิมค้นด้วยเลขใบขอ = ดึงใบนั้นตรงจาก ERP มาต่อท้ายเสมอ ตัวกรองตั้งต้น "ทั้งหมด" จึงไม่กันใบปิด
       * ⇒ ใบปิดขึ้นเฉพาะตอนเลือก "ปิดแล้ว"
       */
      if (lookupJob.status === 'closed' && filter !== 'closed') return scopedJobs;
      if (scopedJobs.some((j) => (j.request_no || '').toLowerCase() === lookupNo)) {
        return scopedJobs;
      }
      return [...scopedJobs, lookupJob];
    })();

    return pool
      .filter((j) => {
        if (!matchesAnyUnitOrganizationFilter(j.unit_name, unitFilter, unitScopeNames)) return false;
        if (!matchesAnyRecruiterFilter(j, recruiterFilter)) return false;
        if (!matchesAnyScreenerFilter(j, screenerFilter)) return false;
        if (!matchesAnyOplFilter(j, oplFilter)) return false;
        if (!matchesAnyUrgencyFilter(j, urgencyFilter)) return false;
        if (positionFilter.length > 0 && !positionFilter.includes(publicJobPositionLabel(j))) return false;
        if (
          workStatusFilter.length > 0 &&
          !workStatusFilter.includes(resolveUnitRequestWorkStatus(j.work_status))
        ) {
          return false;
        }
      if (!matchesAnyNoteFilter(j, noteFilter)) return false;
      if (!matchesAnyReplacementFilter(j, replacementFilter)) return false;
      if (!matchesAnyUnitSectorFilter(j.unit_sector, sectorFilter)) return false;
      if (!matchesAnyAgeDaysFilter(j, ageDaysFilter)) return false;
      if (!matchesRequestGapFilter(j, gapFilter)) return false;
      if (!matchesApplicantPresenceFilter(applicantCountOf(j), applicantFilter)) return false;
        if (filter === 'all') return true;
        if (filter === 'closed') return j.status === 'closed';
        return j.status !== 'closed';
      })
      .filter((j) => {
        if (requestNoMatchesSearch(q, j.request_no)) return true;
        // 🔴 ค้นด้วย Code site ได้ (เจ้าของสั่ง 1 ต.ค. 2569: *"หน้าใบขอ ทำให้ ตอนค้นหา ค้นด้วย Code site ได้หน่อย"*)
        return `${j.unit_name} ${j.site_code || ''} ${j.work_site_name || ''} ${j.request_no || ''} ${j.department_code || ''} ${j.department_name || ''} ${j.location_address} ${j.request_action_name || ''} ${j.job_description_code_1 || ''} ${j.job_description_code_2 || ''} ${j.list_note || ''} ${JOB_TYPE_LABELS[j.job_type]} ${jobSectorLabel(j)} ${j.resigned_employee_name || ''} ${j.submittedByName || ''} ${j.recruiter_name || ''} ${j.screener_name || ''} ${j.opl_name || ''}`
          .toLowerCase()
          .includes(q);
      })
      // กดหัวคอลัมน์แล้วใช้อันนั้น (ทับ dropdown) — ไม่มีค่าก็ใช้ dropdown ตามเดิม
      .sort((a, b) =>
        tableSort
          ? compareJobsByTableColumn(a, b, tableSort, undefined, { applicantCount: applicantCountOf, scrapCount: scrapCountOf })
          : compareJobsForListSort(a, b, sort),
      );
  }, [scopedJobs, filter, search, unitFilter, positionFilter, recruiterFilter, screenerFilter, oplFilter, urgencyFilter, workStatusFilter, noteFilter, replacementFilter, sectorFilter, ageDaysFilter, gapFilter, applicantFilter, applicantCountOf, scrapCountOf, sort, tableSort, unitScopeNames, lookupJob]);

  const totalPages = getTotalPages(filtered.length, pageSize);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);
  const lockedCols = useLockedColumnWidths(paginated.length > 0);

  // เมื่อตัวเลือกเปลี่ยน (เช่นเปลี่ยนแผนก) ให้ตัดเฉพาะค่าที่เลือกไว้แล้วไม่มีอยู่แล้ว
  useEffect(() => {
    if (jobSubtypeFilter.length === 0) return;
    const valid = jobSubtypeFilter.filter((v) => jobSubtypeOptions.some((o) => o.value === v));
    if (valid.length !== jobSubtypeFilter.length) updateListState({ jobSubtypeFilter: valid });
  }, [departmentFilter, jobSubtypeOptions, jobSubtypeFilter, updateListState]);


  useEffect(() => {
    if (unitFilter.length === 0) return;
    const valid = unitFilter.filter((v) =>
      unitOptions.some((o) => unitOrganizationKey(o) === unitOrganizationKey(v)),
    );
    if (valid.length !== unitFilter.length) updateListState({ unitFilter: valid });
  }, [departmentFilter, jobSubtypeFilter, unitOptions, unitFilter, updateListState]);

  useEffect(() => {
    // don't clamp while the feed is still loading — filtered is momentarily empty
    // on mount (e.g. returning from a detail page), which would reset page 2 → 1
    if (loading) return;
    if (page > totalPages) updateListState({ page: totalPages });
  }, [loading, page, totalPages, updateListState]);

  const pageFrom = filtered.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageTo = Math.min(page * pageSize, filtered.length);

  return (
    <div>
      <PageHeader
        /* 🔴 ชื่อหัวหน้าต้อง = ชื่อเมนู เสมอ (audit คนใหม่ 26 ส.ค. 2569) */
        title={conveyorLabel('requests')}
        subtitle={
          // ระหว่างโหลด/ล้ม ห้ามขึ้น "0 งาน" (QA 17 ต.ค. 2569)
          loading && jobs.length === 0
            ? 'กำลังโหลด…'
            : loadError && jobs.length === 0
              ? 'โหลดไม่สำเร็จ'
              : siamrajPrimary
            ? filtered.length > 0
              ? `${filtered.length} ใบขอ · แสดง ${pageFrom}–${pageTo}`
              : '0 ใบขอ'
            : filtered.length > 0
              ? `${filtered.length} งาน · แสดง ${pageFrom}–${pageTo}`
              : '0 งาน'
        }
        backPath="/"
        actions={
          // ช่องค้นหาอยู่คู่ปุ่มรีเฟรชบนหัวหน้า — ของที่ใช้บ่อยสุดอยู่ใกล้มือ ไม่ต้องเลื่อนหาในกล่องตัวกรอง
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBulkScrapOpen(true)}
              disabled={paginated.length === 0}
              data-testid="job-list-bulk-scrap"
            >
              <Search aria-hidden />
              Scrap ทั้งหน้า
            </Button>
            {/* ทางถอยตอนไม่มีแถบบน — ปกติช่องค้นหาอยู่แถบบนซ้ายกระดิ่งแล้ว */}
            {searchInHeader ? null : (
              <div className="w-full min-w-0 max-w-[200px] sm:max-w-[280px]">
                <label htmlFor="job-list-search" className="sr-only">
                  ค้นหา
                </label>
                <SearchField
                  id="job-list-search"
                  compact
                  type="text"
                  placeholder={JOB_LIST_SEARCH_PLACEHOLDER}
                  value={search}
                  onChange={(e) => updateListState({ search: e.target.value })}
                />
              </div>
            )}
          </div>
        }
      />

      <BulkScrapDialog open={bulkScrapOpen} onOpenChange={setBulkScrapOpen} jobs={paginated} />

      {/* แถบ หน่วยงาน · จับคู่กับงาน · การติดต่อ ถอดแล้ว (เจ้าของ 11 พ.ย. 2569 "เอาออกจากหน้า ใบขอ") — จับคู่/การติดต่ออยู่หน้างานสรรหา */}
      <div className="px-4 md:px-6 space-y-4">
        {wantClosed && closedLoading ? <p className="text-sm text-muted-foreground">กำลังโหลดใบที่ปิดแล้ว…</p> : null}
        {wantClosed && closedError ? <LoadErrorNotice message={closedError} onRetry={() => setClosedRev((n) => n + 1)} /> : null}
        {applicantCountsFailed ? <LoadErrorNotice message="โหลดยอดคนกรอกไม่ได้" onRetry={() => setApplicantCountsRev((n) => n + 1)} /> : null}
        {loadError && (
          <div className="text-sm text-destructive rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2">
            {loadError}
          </div>
        )}

        {/* ตัวกรองเป็นแถบบนเต็มความกว้าง — ช่องกรองครบทุกช่อง อยู่ในกริดเดียวกันหมด
            (ค้นหาย้ายขึ้นไปอยู่คู่ปุ่มรีเฟรชบนหัวหน้า · สถานะใบขอกลายเป็นช่องกรองตัวหนึ่ง) */}
        {/* 🔴 **หุบเป็นค่าตั้งต้น** (audit มุมพนักงานใหม่ 26 ส.ค. 2569):
            เดิมตัวกรอง 13 ช่องกินจอแรกทั้งหน้า ตารางอยู่ใต้ fold ⇒ คนใหม่เปิดมาแล้ว
            **ไม่เห็นงานสักใบ** เห็นแต่ช่องเปล่าที่ยังไม่รู้ว่าต้องเลือกอะไร
            ⚠️ ถ้ามีตัวกรองที่เลือกไว้อยู่ ต้อง**กางเอง** ไม่งั้นเลขจะดูน้อยโดยไม่รู้สาเหตุ */}
        <div className={cn(DASH.cardLg, 'p-3 md:p-4')}>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="flex w-full items-center gap-2 text-left text-sm font-medium text-foreground"
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden />
            ตัวกรอง
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                เลือกอยู่ {activeFilterCount}
              </span>
            ) : (
              <span className="text-xs font-normal text-muted-foreground">{search.trim() ? 'กรองด้วยคำค้นอยู่' : 'แสดงทุกใบอยู่'}</span>
            )}
            <ChevronRight
              className={cn('ml-auto h-4 w-4 shrink-0 transition-transform', filtersOpen && 'rotate-90')}
              aria-hidden
            />
          </button>
          <div
            className={cn(
              'grid gap-3',
              filtersOpen ? 'mt-3' : 'hidden',
              siamrajPrimary ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2',
            )}
          >
          {/* สถานะใบขอ (ทั้งหมด/ดำเนินการ/ปิดแล้ว) — เดิมเป็นปุ่มลอย ย้ายมาเป็นช่องกรองตัวแรกของกริด */}
          <FilterSelect
            id="job-list-status"
            label="ใบขอเปิด / ปิด"
            value={filter}
            onChange={(v) => updateListState({ filter: v as typeof filter })}
          >
            {/* ใบขอ ERP: ค่าเริ่ม (all) โหลดเฉพาะใบที่ยังเปิด — เดิมเขียน "ทั้งหมด" ทั้งที่ใบปิด 30 วันไม่อยู่ในนั้น (QA 15 พ.ย. 2569)
                ⇒ เขียนตามของจริง · ตัวเลือก active ซ้ำกับค่าเริ่ม จึงไม่ขึ้น (ลิงก์เก่า ?f=active ยังเปิดได้) */}
            {siamrajPrimary ? (
              <option value="all">ยังเปิดอยู่</option>
            ) : (
              <>
                <option value="all">ทั้งหมด</option>
                <option value="active">ยังดำเนินการอยู่</option>
              </>
            )}
            {siamrajPrimary && filter === 'active' ? <option value="active">ยังเปิดอยู่</option> : null}
            <option value="closed">ปิดแล้ว (30 วันล่าสุด)</option>
          </FilterSelect>

          {siamrajPrimary ? (
            <FilterMultiSelect
              id="job-list-department"
              label={lockedDepartmentCode ? `แผนก (ล็อก ${lockedDepartmentCode})` : 'แผนก'}
              summaryNoun="แผนก"
              values={departmentFilter}
              disabled={Boolean(lockedDepartmentCode)}
              onChange={(v) => {
                if (lockedDepartmentCode) return;
                updateListState({ departmentFilter: v });
              }}
              options={
                lockedDepartmentCode
                  ? [{ value: lockedDepartmentCode, label: lockedDepartmentCode }]
                  : departmentOptions
                      .filter((o) => o.value !== 'all' && (!viewableBus || viewableBus.includes(o.value)))
                      .map((o) => ({ value: o.value, label: o.label }))
              }
            />
          ) : null}

          {siamrajPrimary ? (
            <FilterMultiSelect
              id="job-list-subtype"
              label="ลักษณะงานย่อย"
              summaryNoun="ลักษณะงาน"
              values={jobSubtypeFilter}
              onChange={(v) => updateListState({ jobSubtypeFilter: v })}
              options={jobSubtypeOptions.filter((o) => o.value !== 'all').map((o) => ({ value: o.value, label: o.label }))}
            />
          ) : null}

          <FilterMultiSelect
            id="job-list-position"
            label="ตำแหน่ง"
            summaryNoun="ตำแหน่ง"
            values={positionFilter}
            onChange={(v) => updateListState({ positionFilter: v })}
            options={positionOptions}
          />

          <FilterMultiSelect
            id="job-list-recruiter"
            label="เจ้าหน้าที่สรรหา"
            summaryNoun="คน"
            values={recruiterFilter}
            onChange={(v) => updateListState({ recruiterFilter: v })}
            options={[
              {
                value: STAFF_ASSIGNEE_UNASSIGNED,
                label: `${STAFF_ASSIGNEE_UNASSIGNED_LABEL} (${unassignedRecruiterCount})`,
              },
              ...recruiters.map((n) => ({ value: n, label: `${n} (${recruiterCounts.get(n) ?? 0})` })),
            ]}
          />

          <FilterMultiSelect
            id="job-list-screener"
            label="เจ้าหน้าที่คัดสรร"
            summaryNoun="คน"
            values={screenerFilter}
            onChange={(v) => updateListState({ screenerFilter: v })}
            options={[
              {
                value: STAFF_ASSIGNEE_UNASSIGNED,
                label: `${STAFF_ASSIGNEE_UNASSIGNED_LABEL} (${unassignedScreenerCount})`,
              },
              ...screeners.map((n) => ({ value: n, label: `${n} (${screenerCounts.get(n) ?? 0})` })),
            ]}
          />

          <FilterMultiSelect
            id="job-list-opl"
            label="เจ้าหน้าที่ OPL"
            summaryNoun="คน"
            values={oplFilter}
            onChange={(v) => updateListState({ oplFilter: v })}
            options={[
              {
                value: STAFF_ASSIGNEE_UNASSIGNED,
                label: `${STAFF_ASSIGNEE_UNASSIGNED_LABEL} (${unassignedOplCount})`,
              },
              ...opls.map((n) => ({ value: n, label: `${n} (${oplCounts.get(n) ?? 0})` })),
            ]}
          />

          <FilterMultiSelect
            id="job-list-urgency"
            label="สถานะใบขอ"
            summaryNoun="สถานะ"
            values={urgencyFilter}
            onChange={(v) => updateListState({ urgencyFilter: v as typeof urgencyFilter })}
            options={URGENCY_FILTER_OPTIONS.filter((o) => o.value !== 'all').map((o) => ({ value: o.value, label: o.label }))}
          />

          <FilterMultiSelect
            id="job-list-work-status"
            label="สถานะทำงาน"
            summaryNoun="สถานะ"
            values={workStatusFilter}
            onChange={(v) => updateListState({ workStatusFilter: v as typeof workStatusFilter })}
            options={UNIT_REQUEST_WORK_STATUS_OPTIONS.map((status) => ({
              value: status,
              label: UNIT_REQUEST_WORK_STATUS_LABELS[status],
            }))}
          />

          <FilterMultiSelect
            id="job-list-note-filter"
            label="หมายเหตุ"
            summaryNoun="แบบ"
            values={noteFilter}
            onChange={(v) => updateListState({ noteFilter: v as typeof noteFilter })}
            options={[
              { value: 'has', label: 'มีหมายเหตุ' },
              { value: 'empty', label: 'ไม่มีหมายเหตุ' },
            ]}
          />

          <FilterMultiSelect
            id="job-list-replacement-filter"
            label="ส่งคนแทน"
            summaryNoun="แบบ"
            values={replacementFilter}
            onChange={(v) => updateListState({ replacementFilter: v as typeof replacementFilter })}
            options={REPLACEMENT_FILTER_OPTIONS.filter((o) => o.value !== 'all').map((o) => ({ value: o.value, label: o.label }))}
          />

          <FilterMultiSelect
            id="job-list-sector"
            label="ราชการ / เอกชน"
            summaryNoun="ประเภท"
            values={sectorFilter}
            onChange={(v) => updateListState({ sectorFilter: v as typeof sectorFilter })}
            options={UNIT_SECTOR_FILTER_OPTIONS}
          />

          <FilterMultiSelect
            id="job-list-age"
            label="วันผ่านมา"
            summaryNoun="ช่วง"
            values={ageDaysFilter}
            onChange={(v) => updateListState({ ageDaysFilter: v as typeof ageDaysFilter })}
            options={AGE_DAYS_MULTI_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          />

          <FilterMultiSelect
            id="job-list-gap"
            label="ข้อมูลใบขอ"
            summaryNoun="แบบ"
            values={gapFilter}
            onChange={(v) => updateListState({ gapFilter: v as typeof gapFilter })}
            options={REQUEST_GAP_FILTER_OPTIONS}
          />

          <FilterMultiSelect
            id="job-list-applicants"
            label="คนกรอก"
            summaryNoun="แบบ"
            values={applicantFilter}
            onChange={(v) => updateListState({ applicantFilter: v as typeof applicantFilter })}
            options={APPLICANT_PRESENCE_FILTER_OPTIONS}
          />

          {/* dropdown กับการกดหัวคอลัมน์เป็นตัวเรียง**คนละตัว** — เลือก dropdown = ล้าง
              การเรียงจากคอลัมน์ทิ้ง เพื่อให้มีตัวที่มีผลจริงทีละหนึ่งตัวเท่านั้น */}
          <FilterSelect
            id="job-list-sort"
            label="เรียงลำดับ"
            value={sort}
            onChange={(v) => updateListState({ sort: v as typeof sort, tableSort: null })}
          >
            {JOB_LIST_SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </FilterSelect>
          </div>
        </div>

        {loading ? (
          isMobile ? (
            // ─── Mobile skeleton cards ───────────────────────────────────────
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="glass-card rounded-3xl p-4 border border-white/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-3 w-40" />
                  <div className="grid grid-cols-2 gap-1 pt-1">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            // ─── Desktop skeleton table ──────────────────────────────────────
            <div className={cn(DASH.card, 'overflow-x-auto')}>
              <table className="w-full text-sm min-w-[1000px]">
                <thead>
                  <tr className={cn('border-b', DASH.divider, DASH.tableHead)}>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap"><Term k="request_no">เลขที่ใบขอ</Term></th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap"><Term k="days_elapsed">ผ่านมา</Term></th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">หน่วยงาน</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">ราชการ/เอกชน</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">วันที่กรอก</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">วันที่ต้องการ</th>
                    <th className="px-1.5 py-3 text-center font-medium whitespace-nowrap"><Term k="remaining">เหลือหา</Term></th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">ประเภทใบขอ</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">ตำแหน่ง</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">ลักษณะงานย่อย</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap">ผู้ลาออก</th>
                    <th className="px-1.5 py-3 text-left font-medium whitespace-nowrap"><Term k="recruit_vs_selection">ผู้รับผิดชอบ</Term></th>
                    <th className="px-1.5 py-3 text-center font-medium whitespace-nowrap"><Term k="substitute">ส่งคนแทน</Term></th>
                    <th className="px-1.5 py-3 text-center font-medium whitespace-nowrap"><Term k="work_status">สถานะทำงาน</Term></th>
                    <th className="px-1.5 py-3 text-left font-medium min-w-[180px]">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 10 }).map((_, i) => (
                    <tr key={i} className="border-b border-border/50">
                      <td className="px-1.5 py-3"><Skeleton className="h-4 w-24" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-5 w-14 rounded-full" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-5 w-14 rounded-full" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-36" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-16" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-20" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-20" /></td>
                      <td className="px-1.5 py-3 text-center"><Skeleton className="h-3 w-6 mx-auto" /></td>
                      <td className="px-1.5 py-3 text-center"><Skeleton className="h-3 w-6 mx-auto" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-24" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-24" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-20" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-20" /></td>
                      <td className="px-1.5 py-3 space-y-1">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-3 w-20" />
                      </td>
                      <td className="px-1.5 py-3 text-center"><Skeleton className="h-5 w-16 rounded-full mx-auto" /></td>
                      <td className="px-1.5 py-3 text-center"><Skeleton className="h-5 w-14 rounded-full mx-auto" /></td>
                      <td className="px-1.5 py-3"><Skeleton className="h-3 w-32" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filtered.length === 0 ? (
          <div className="text-sm text-muted-foreground py-8 text-center">ไม่พบใบขอ</div>
        ) : isMobile ? (
          <div className={cn('space-y-3', refreshing && 'opacity-50 pointer-events-none transition-opacity')}>
            {paginated.map((j) => (
              <div
                key={j.id}
                className="glass-card rounded-3xl p-4 border border-white/70"
              >
                <button
                  type="button"
                  onClick={(e) => openJob(j, e)}
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between mb-2 gap-2">
                    <span className="flex flex-wrap items-center gap-1.5 font-medium text-foreground text-sm">
                      {j.request_no || j.unit_name}
                      <PrequestBadge job={j} compact />
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <JobAgeChip job={j} withPrefix />
                    </div>
                  </div>

                  {/* 🔴 จุดทำงานชื่อเดียว (เจ้าของสั่งแก้ทั้งระบบ 3 ก.ย. 2569 หลังเจอ
                      "สมิติเวช ศรีราชา" ขึ้นจอทั้งที่คนไปทำงานที่ชลบุรี · สั่งย้ำอีกรอบว่า
                      ห้ามขึ้นชื่อคู่สัญญาต่อท้าย เดี๋ยวงง) */}
                  <div className="text-xs font-medium text-foreground/90">{unitLabel(j)}</div>

                  <div className="text-xs text-muted-foreground mt-1">
                    {requestActionOrTypeLabel(j)}
                    {j.job_description_code_1 ? ` • ${j.job_description_code_1}` : ''}
                    {j.job_description_code_2 ? ` • ${j.job_description_code_2}` : ''}
                    {j.resigned_employee_name ? ` • ${j.resigned_employee_name}` : ''}
                  </div>

                  <div className="text-xs text-muted-foreground mt-1 grid gap-0.5">
                    <span>วันที่กรอก: {formatSubmittedDate(j)}</span>
                    <span>วันที่ต้องการ: {formatYmdDmyBe(j.required_date)}</span>
                    <span>
                      ตำแหน่ง: ขอ {j.request_positions ?? jobPositionUnits(j)}
                      {j.filled_positions != null ? ` · หาได้ ${j.filled_positions}` : ''}
                      {' · เหลือหา '}
                      {remainingPositionsOf(j)}
                      {` · คนกรอก ${applicantCountOf(j) == null ? '—' : `${calledCountOf(j) ?? '—'}/${applicantCountOf(j)}`}`}
                      {` · โทร/Scrap ${scrapCountOf(j) == null ? '—' : `${scrapCalledOf(j) ?? 0}/${scrapCountOf(j)}`}`}
                    </span>
                  </div>
                  <RequestGapsLine job={j} className="mt-1" />

                  <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
                    {(() => {
                      const loc = cleanedAddressSummary(j.location_address || '');
                      if (loc.line) {
                        return (
                          <>
                            <div className="text-foreground/80">
                              {[
                                loc.province ? `จ.${loc.province}` : null,
                                loc.district
                                  ? loc.district.startsWith('เขต') || loc.district.startsWith('อำเภอ')
                                    ? loc.district
                                    : `อ.${loc.district}`
                                  : null,
                                loc.subdistrict || null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                            <div className="line-clamp-2">{j.location_address}</div>
                          </>
                        );
                      }
                      return <div className="line-clamp-2">{j.location_address || '—'}</div>;
                    })()}
                  </div>

                  {(j.recruiter_name || j.screener_name || j.opl_name) && (
                    <div className="text-xs text-muted-foreground mt-1">
                      ผู้รับผิดชอบ:{' '}
                      {[
                        j.opl_name ? `OPL ${j.opl_name}` : null,
                        j.recruiter_name ? `สรรหา ${j.recruiter_name}` : null,
                        j.screener_name ? `คัดสรร ${j.screener_name}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}

                  <div className="flex items-center justify-end mt-2 text-xs gap-2">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <PrequestBadge job={j} compact />
                      <UnitRequestReplacementBadge value={j.send_replacement} spare={j.replacement_spare} compact />
                      <UnitRequestWorkStatusBadge
                        status={j.work_status}
                        firstName={j.work_person_first_name}
                        lastName={j.work_person_last_name}
                        persons={j.work_persons}
                        compact
                      />
                      <JobUrgencyBadge job={j} />
                    </div>
                  </div>
                </button>

                {j.list_note?.trim() ? (
                  <div className="mt-3 pt-3 border-t border-border/50">
                    <p className="text-[10px] text-muted-foreground mb-1">หมายเหตุ</p>
                    <UnitRequestNotePreview note={j.list_note} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className={cn(DASH.card, 'overflow-x-auto', refreshing && 'opacity-50 pointer-events-none transition-opacity')}>
            {/* คอลัมน์ล็อกกว้างตั้งแต่ขึ้นข้อมูลครั้งแรก — กดเรียง/เปลี่ยนหน้าแล้วหัวคอลัมน์ไม่เลื่อน (11 พ.ย. 2569) */}
            <table ref={lockedCols.ref} className={cn('w-full text-sm min-w-[1000px]', lockedCols.widths && 'table-fixed')}>
              {lockedCols.widths ? (
                <colgroup>
                  {lockedCols.widths.map((w, i) => (
                    <col key={i} style={{ width: w }} />
                  ))}
                </colgroup>
              ) : null}
              <thead>
                {/* 🔴 หัวคอลัมน์กดเรียงได้**ทุกอัน** (เจ้าของสั่ง 20 ส.ค. 2569) —
                    กดซ้ำ = สลับขึ้น/ลง · ตรรกะอยู่ที่ lib/jobListTableSort (มีเทสต์) */}
                <tr className={cn('border-b', DASH.divider, DASH.tableHead)}>
                  {(
                    [
                      ['request_no', 'left'],
                      ['age', 'left'],
                      ['unit', 'left'],
                      ['sector', 'left'],
                      ['submitted', 'left'],
                      ['required', 'left'],
                      ['remaining', 'center'],
                      ['applicants', 'center'],
                      ['scrap', 'center'],
                      ['request_type', 'left'],
                      ['position', 'left'],
                      ['subtype', 'left'],
                      ['resigned', 'left'],
                      ['assignee', 'left'],
                      ['send_replacement', 'center'],
                      ['work_status', 'center'],
                      ['note', 'left'],
                    ] as Array<[JobListTableColumn, 'left' | 'center']>
                  ).map(([col, align]) => {
                    // ป้ายชื่อคอลัมน์มาจาก JOB_LIST_TABLE_COLUMN_LABEL ที่เดียว (ไม่พิมพ์ซ้ำ)
                    const label = JOB_LIST_TABLE_COLUMN_LABEL[col];
                    const active = tableSort?.column === col;
                    return (
                      <th
                        key={col}
                        aria-sort={active ? (tableSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                        className={cn(
                          // 🔴 หัวคอลัมน์ **ตัดบรรทัดได้** (เจ้าของสั่ง 25 ส.ค. 2569:
                          // *"ทำให้มันเห็นครบ ๆ เพราะตอนนี้ข้อมูลตกหน้าจอ"*)
                          // เดิม whitespace-nowrap ทำให้ป้ายยาว ๆ อย่าง "ลักษณะงานย่อย"
                          // ดันคอลัมน์กว้าง 158px ทั้งที่ค่าจริงคือ "ชนิดที่ 2"
                          // วัดจริงก่อนแก้: ตารางกว้าง 1,798px ในกล่อง 1,306px = ตกขอบ 492px
                          'px-1.5 py-3 align-bottom font-medium',
                          align === 'center' ? 'text-center' : 'text-left',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateListState({ tableSort: toggleTableSort(tableSort, col), page: 1 })
                          }
                          title={`เรียงตาม ${label}`}
                          className={cn(
                            'inline-flex items-start gap-0.5 rounded-md py-0.5 text-left transition-colors hover:text-foreground',
                            align === 'center' && 'justify-center',
                            active ? 'font-medium text-foreground' : '',
                          )}
                        >
                          {label}
                          {/* 🔴 ลูกศรสองตัวเสมอ ตัวที่ใช้อยู่เข้ม (เจ้าของ 11 พ.ย. 2569 "กดแล้วเลื่อน เม้าต้องขยับตาม") —
                              เดิมกดแล้วเหลือตัวเดียว หัวคอลัมน์แคบลง ตารางเลื่อนทั้งแถว */}
                          <span aria-hidden className="text-[10px] leading-none">
                            <span className={active && tableSort.dir === 'asc' ? '' : 'opacity-25'}>▲</span>
                            <span className={active && tableSort.dir === 'desc' ? '' : 'opacity-25'}>▼</span>
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {paginated.map((j) => (
                  <tr
                    key={j.id}
                    onClick={(e) => openJob(j, e)}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        openJob(j, e);
                      }
                    }}
                    /* 🔴 ทุกแถวกดได้แต่ไม่มีอะไรบอก (audit คนใหม่ 26 ส.ค. 2569 —
                       รู้ได้ตอนเอาเมาส์ไปชี้เท่านั้น) ⇒ ใส่ทั้ง title และลูกศรจาง
                       ท้ายเลขที่ใบขอ แบบเดียวกับบอร์ดทีมบนหน้าแรกที่ทำถูกอยู่แล้ว */
                    title="กดที่แถวเพื่อเปิดรายละเอียดใบขอนี้"
                    className={cn('group/jobrow cursor-pointer border-b', DASH.tableRow)}
                  >
                    <td className={cn('px-1.5 py-3 whitespace-nowrap', DASH.cellStrong)}>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {j.request_no || '—'}
                        <PrequestBadge job={j} compact />
                        <ChevronRight
                          className="h-3 w-3 shrink-0 text-slate-300 transition-colors group-hover/jobrow:text-slate-600 dark:text-slate-700 dark:group-hover/jobrow:text-slate-300"
                          aria-hidden
                        />
                      </span>
                    </td>
                    {/* ชิปอายุใบขอ (mockup rev.3 ข้อ 05) — 4 ระดับตามวันที่ค้าง
                        \+ "ล่วงหน้า" อีกระดับที่เป็นเขียวชุดเดียวเสมอ (19 ส.ค. 2569)
                        เกณฑ์ถังไม่เปลี่ยน · ดู JobAgeChip ข้างบน */}
                    <td className="px-1.5 py-3 text-xs whitespace-nowrap">
                      <JobAgeChip job={j} />
                    </td>
                    {/* ตัวหนังสือในตารางใช้ DASH.cell* (slate + คู่ dark ชัดเจน) เพื่อคุมคอนทราสต์
                        ของตารางเองให้แน่นอน — บั๊กเดิมที่ branding เขียน --foreground ทับ inline
                        บน <html> จนไม่สลับตามธีมนั้น แก้แล้วที่ brandingStorage.applyBrandSurfaceVars()
                        และมีเทสต์คุมที่ tests/api/brandingSurfaceTheme.test.ts */}
                    <td className={cn('px-1.5 py-3 text-xs', DASH.cell)}>
                      {unitLabel(j)}
                      <RequestGapsLine job={j} className="mt-0.5" />
                    </td>
                    {/* ราชการ/เอกชน — **อ่านอย่างเดียว** (เจ้าของสั่ง 25 ส.ค. 2569:
                        *"เอาไปบอกด้วยว่าเป็นอะไร แต่ถ้าจะเลือกต้องมาเลือกข้างใน"*)
                        ⚠️ ห้ามเอา dropdown กลับมาที่นี่ — เคยอยู่ตรงนี้แล้วเจ้าของสั่งย้ายออก (รอบ 39) */}
                    <td className={cn('px-1.5 py-3 text-xs whitespace-nowrap', DASH.cellMuted)}>
                      {unitSectorLabel(j.unit_sector)}
                    </td>
                    <td className={cn('px-1.5 py-3 text-xs whitespace-nowrap', DASH.cellMuted)}>{formatSubmittedDate(j)}</td>
                    <td className={cn('px-1.5 py-3 text-xs whitespace-nowrap', DASH.cellMuted)}>{formatYmdDmyBe(j.required_date)}</td>
                    <td className={cn('px-1.5 py-3 text-center text-xs tabular-nums whitespace-nowrap', DASH.cellStrong)}>
                      {remainingPositionsOf(j)}
                    </td>
                    {/* คนกรอก (16 พ.ย. 2569) — กดเลขไปรายชื่อของใบนั้น · ยังไม่รู้ยอด = ขีด ไม่ใช่ 0 */}
                    <td className="px-1.5 py-3 text-center text-xs tabular-nums whitespace-nowrap">
                      {(() => {
                        const n = applicantCountOf(j);
                        if (n == null) return <span className={DASH.cellMuted}>—</span>;
                        return (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="h-auto p-0 text-xs tabular-nums"
                            onClick={(e) => {
                              e.stopPropagation();
                              openApplicantsOfJob(j);
                            }}
                          >
                            {/* โทรแล้ว/คนกรอก (2 ธ.ค. 2569) — เดิมพลาดใช้เลขโทรของ Scrap (OPL6905114 ขึ้น 0/163) */}
                            {calledCountOf(j)?.toLocaleString('en-US') ?? '—'}/{n.toLocaleString('en-US')}
                          </Button>
                        );
                      })()}
                    </td>
                    {/* Scrap (17 พ.ย. 2569) — กดเลขไปแท็บผู้สมัคร ▾ Scrap เลือกใบนี้ไว้ · 0 = ยังไม่มีรายชื่อ (ไม่ใช่ลิงก์)
                        19 พ.ย. 2569 "โทรเท่าไหร่/จำนวน Scrap" = โทรแล้ว/รายชื่อ เช่น 3/12 */}
                    <td className="px-1.5 py-3 text-center text-xs tabular-nums whitespace-nowrap">
                      {(() => {
                        const n = scrapCountOf(j);
                        if (n == null) return <span className={DASH.cellMuted}>—</span>;
                        if (n === 0) return <span className={DASH.cellMuted}>0/0</span>;
                        return (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="h-auto p-0 text-xs tabular-nums"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(boardScrapPathOfRequest(j.id.replace(/^siamraj-sql:/, '')), { state: { backTo: returnTo } });
                            }}
                          >
                            {(scrapCalledOf(j) ?? 0).toLocaleString('en-US')}/{n.toLocaleString('en-US')}
                          </Button>
                        );
                      })()}
                    </td>
                    <td className={cn('px-1.5 py-3 text-xs', DASH.cellMuted)}>{requestActionOrTypeLabel(j)}</td>
                    <td className={cn('px-1.5 py-3 text-xs', DASH.cellMuted)}>{j.job_description_code_1 || '—'}</td>
                    <td className={cn('px-1.5 py-3 text-xs', DASH.cellMuted)}>{extractJobSubtypeLabel(j)}</td>
                    <td className={cn('px-1.5 py-3 text-xs', DASH.cellMuted)}>{j.resigned_employee_name || '—'}</td>
                    {/* ผู้รับผิดชอบ — เจ้าของสั่ง 25 ส.ค. 2569 (รอบสี่สิบเอ็ด): หน้ารายการ
                        **คงของเดิมสามบรรทัด** · ที่สั่งให้เป็นบรรทัดเดียวคือในหน้าใบขอ */}
                    <td className="px-1.5 py-3">
                      {j.recruiter_name || j.screener_name || j.opl_name ? (
                        <div className={cn('text-xs leading-tight whitespace-nowrap', DASH.cell)}>
                          <div>
                            <span className={DASH.muted}>OPL </span>
                            {j.opl_name || '—'}
                          </div>
                          <div>
                            <span className={DASH.muted}>สรรหา </span>
                            {j.recruiter_name || '—'}
                          </div>
                          <div>
                            <span className={DASH.muted}>คัดสรร </span>
                            {j.screener_name || '—'}
                          </div>
                        </div>
                      ) : (
                        <span className={cn('text-xs', DASH.cellMuted)}>—</span>
                      )}
                    </td>
                    <td className="px-1.5 py-3 text-center">
                      <PrequestBadge job={j} compact />
                      <UnitRequestReplacementBadge value={j.send_replacement} spare={j.replacement_spare} compact />
                    </td>
                    <td className="px-1.5 py-3 text-center">
                      <div className="inline-flex flex-col items-center gap-1">
                        <UnitRequestWorkStatusBadge
                          status={j.work_status}
                          firstName={j.work_person_first_name}
                          lastName={j.work_person_last_name}
                          persons={j.work_persons}
                          compact
                        />
                        <JobUrgencyBadge job={j} compact />
                      </div>
                    </td>
                    <td className="px-3 py-2 max-w-[200px]">
                      <UnitRequestNotePreview note={j.list_note} />
                    </td>
                  </tr>
                ))}
              </tbody>
              {/* แถวรวมท้ายตาราง (เจ้าของ 9 ธ.ค. 2569 "เอาอัตรากับใบของแต่ละหน้ารวมไว้ด้านล่าง") —
                  เลขอัตราอยู่ใต้คอลัมน์ "เหลือหา" ตรงแนว · นิยามเดียวกับเลขในคอลัมน์ (`remainingPositionsOf` ใบปิด = 0) */}
              <tfoot>
                {(
                  [
                    ['หน้านี้', paginated],
                    ['ทั้งหมดตามตัวกรอง', filtered],
                  ] as const
                ).map(([label, rows]) => (
                  <tr key={label} className={cn('border-t', DASH.divider)} data-testid={`job-list-total-${label === 'หน้านี้' ? 'page' : 'all'}`}>
                    <td colSpan={6} className={cn('px-1.5 py-3 text-xs whitespace-nowrap', DASH.cellStrong)}>
                      {label} · {rows.length.toLocaleString('en-US')} ใบ
                    </td>
                    <td className={cn('px-1.5 py-3 text-center text-xs tabular-nums whitespace-nowrap', DASH.cellStrong)}>
                      {rows.reduce((n, j) => n + remainingPositionsOf(j), 0).toLocaleString('en-US')} อัตรา
                    </td>
                    <td colSpan={10} />
                  </tr>
                ))}
              </tfoot>
            </table>
          </div>
        )}

        {filtered.length > 0 ? (
          <ListPaginationBar
            page={page}
            pageSize={pageSize}
            totalItems={filtered.length}
            totalPages={totalPages}
            pageFrom={pageFrom}
            pageTo={pageTo}
            onPageChange={(nextPage) => updateListState({ page: nextPage })}
            onPageSizeChange={(nextSize) => updateListState({ pageSize: nextSize })}
          />
        ) : null}
      </div>
    </div>
  );
};

export default JobListPage;

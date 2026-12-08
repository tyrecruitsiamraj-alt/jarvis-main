import { isNoCallView, noCallViewOf, ownBoxReasons, type NoCallReason, type NoCallView } from '@/lib/applicantNoCall';
import { fetchNoCallReasons, setApplicationNoCall } from '@/lib/applicantNoCallApi';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GlassTabIndicator, glassTabClass, glassTabsListClass } from '@/components/ui/tabs';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronDown, ChevronRight, Download, FileSpreadsheet, RotateCcw, Settings2, X } from 'lucide-react';
import FilterChips from '@/components/shared/FilterChips';
import RmKpiStrip from '@/components/recruit-rm/RmKpiStrip';
import FilterChipsDropdown from '@/components/shared/FilterChipsDropdown';
import { cn } from '@/lib/utils';
import { DASH, TONE } from '@/lib/designTokens';
import { PagePager } from '@/components/shared/PagePager';
import { getTotalPages, PAGE_SIZE_OPTIONS, type PageSizeOption } from '@/lib/pagination';
import DateRangeCalendarPicker, { type DateRangeYmd } from '@/components/shared/DateRangeCalendarPicker';
import RmSearchBar, { RM_SEARCH_PLACEHOLDER } from '@/components/recruit-rm/RmSearchBar';
import { useHeaderSearch } from '@/hooks/useHeaderSearch';
import RmTable from '@/components/recruit-rm/RmTable';
import { MyCallsSection } from '@/pages/matching/MyCallsPage';
import AddApplicantDialog from '@/components/recruit-rm/AddApplicantDialog';
import ImportApplicantsDialog from '@/components/recruit-rm/ImportApplicantsDialog';
import ApplicantContactDialog from '@/components/recruit-rm/ApplicantContactDialog';
import NoCallBoxManagerDialog from '@/components/recruit-rm/NoCallBoxManagerDialog';
import ScrapCandidateDialog from '@/components/recruit-rm/ScrapCandidateDialog';
import SendDocumentsSection from '@/components/documents/SendDocumentsSection';
import { fetchDocumentSettingsBrief } from '@/lib/documents/documentsStaffApi';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  EMPTY_RM_FILTERS,
  RM_ROW_ACTION_LABEL,
  RM_TABS,
  RM_TAB_LABEL,
  filterApplications,
  isInRmTab,
  isInRmListView,
  rmListViewFromParam,
  rmShownViewOf,
  RM_LIST_VIEWS,
  RM_LIST_VIEWS_SHOWN,
  RM_LIST_VIEW_DEFAULT,
  RM_LIST_VIEW_LABEL,
  RM_AI_SEND_BLOCKED,
  aiSendBlockedReasonOf,
  type RmListView,
  telHref,
  type RmRowAction,
  type RmTab,
} from '@/lib/recruitRm';
import {
  chooseApplicationCall,
  fetchAllJobApplications,
  fetchJobApplications,
  fetchRmPage,
  markApplicationDialed,
  recordAppointmentAttendance,
  setApplicationCancelled,
  setJobApplicationLead,
  type CallChoiceOutcome,
  type PublicApplication,
  type RmPageResponse,
} from '@/lib/publicApplicationsApi';
import { downloadApplicantExport } from '@/lib/applicantExport';
import { summarizeCallChoice } from '@/lib/callChoiceSummary';
import CallChoiceConfirmDialog from '@/components/recruit-rm/CallChoiceConfirmDialog';
import { ATTENDANCE_LABEL, type AttendanceResult } from '@/lib/appointmentAttendance';
import { SCREENING_LABEL, isScreeningResult, type ScreeningResult } from '@/lib/appointmentScreening';
import {
  APPOINTMENT_CHIPS,
  APPOINTMENT_KPI_IDS,
  APPOINTMENT_KPI_TONE,
  appointmentEquation,
  appointmentChipCount,
  buildAppointmentBoard,
  isInAppointmentChip,
  type AppointmentChip,
} from '@/lib/appointmentBoard';
import { sortByBoxEntered } from '@/lib/rmBoxEnteredAt';
import { buildRmListModel, type RmListState } from '@/lib/rmListModel';
import { buildRmJobLookups } from '@/lib/rmLookups';
import { CONTACT_CHIPS, CONTACT_KPI_TONE, contactEquation, isInContactChip, type ContactChip } from '@/lib/recruitRm';
import {
  RM_APPOINTMENT_SCOPES,
  RM_APPOINTMENT_SCOPE_LABEL,
  canSeeEveryoneAppointments,
  isRmAppointmentScope,
  type RmAppointmentScope,
} from '@/lib/recruitRm';
import { formatYmdTh, toYmdBangkok } from '@/lib/dateTh';
import { buildAppointmentPlaces, isInAppointmentPlace, placeKeyOf, shiftYmd } from '@/lib/appointmentPlaces';
import AppointmentPlacesCard from '@/components/recruit-rm/AppointmentPlacesCard';
import AppointmentPrintSheet, { type AppointmentPrintGroup } from '@/components/recruit-rm/AppointmentPrintSheet';
import { appointmentTimeOf } from '@/lib/appointmentTime';
import { RM_BUCKET_LABEL, isRmBucket } from '@/lib/recruitRmOverviewApi';
import { LEAD_VIEW_LABEL } from '@/lib/recruitLead';
import { fetchCallHoldsByPhones, type CallHold } from '@/lib/callHoldsApi';
import { IRECRUIT_ADD_PENDING_REASON, RM_JOB_ALL_PARAM, RM_OPEN_PARAM, applicantRecruiterName, canHoldApplication } from '@/lib/recruitRm';
import { choiceCountdown } from '@/lib/callChoiceGuard';
import { useAuth } from '@/contexts/AuthContext';
import { useRolePermissions } from '@/contexts/RolePermissionsContext';
import {
  FilterSheetButton,
  FilterPopoverPanel,
  type FilterExtraSection,
} from '@/components/jobs/BoardFilterPanel';
import type { JobRequest } from '@/types';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { bindJobOptions } from '@/lib/bindJobPicker';

/** ค่าในช่องเลือกใบขอ = ส่งบททักทายทั่วไปแทนการผูกใบขอ */
const GREET_OPTION = '__greet__';
import { publicJobPositionLabel } from '@/lib/unitRequestDisplay';
import {
  SCRAP_RESULT_LABEL,
  SCRAP_RESULT_ORDER,
  isScrapApplication,
  type ScrapCandidateRow,
  type ScrapOrderView,
  type ScrapResult,
} from '@/lib/scrapCandidates';
import {
  SCRAP_LIST_VIEWS,
  SCRAP_LIST_VIEW_LABEL,
  SCRAP_AI_SEND_BLOCKED,
  buildScrapWorkRows,
  countScrapViews,
  isScrapListView,
  isScrapVirtualId,
  scrapResultOfRow,
  type ScrapListView,
  type ScrapWorkRow,
} from '@/lib/scrapApplicants';
import { fetchScrapCandidatesAll, fetchScrapCandidatesOfJob, resolveScrapApplicationIds } from '@/lib/scrapCandidatesApi';

/** ผลประเมินที่เลือกบนแท็บ Scrap (`?sres=`) */
const SCRAP_RESULT_PARAM = 'sres';
import {
  APPLICANT_FACET_ATTACH,
  applicantPrimaryFacets,
  APPLICANT_FILTER_PARAM_PREFIX,
  EMPTY_APPLICANT_FILTER_STATE,
  applyApplicantFilters,
  buildApplicantFacets,
  countSelectedApplicantValues,
  readApplicantFilterState,
  toggleApplicantFacetValue,
  writeApplicantFilterState,
  type ApplicantFacetFacts,
  type ApplicantFacetKey,
  type ApplicantFilterState,
} from '@/lib/applicantFilters';
import { friendlyErrorText } from '@/lib/friendlyError';
import {
  SelectionContactDialogs,
  SelectionContactRows,
  selectionRowMatchesKeyword,
  useSelectionContacts,
} from '@/components/matching/SelectionContactRows';
import { isInSelectionChip, type SelectionContactRow } from '@/lib/selectionContacts';
import LoadErrorNotice from '@/components/shared/LoadErrorNotice';

/** แท็บของพื้นที่นี้ → `?view=` ของบอร์ดรับสมัคร · ชื่อแท็บใช้ `RM_TAB_LABEL` ชุดเดียวกับแถบแท็บของบอร์ด */
const RM_TAB_BOARD_VIEW: Record<RmTab, string> = { candidates: 'list', contact: 'contact', appointments: 'appointments' };


/**
 * พื้นที่ทำงาน "รายชื่อผู้สมัคร" — เนื้อของหน้างานสรรหา (RM) เดิมทั้งก้อน
 *
 * เจ้าของเคาะ 11 ส.ค. 2569 รอบหก: รวมหน้า RM เข้ากับบอร์ดรับสมัครเป็นแท็บสลับมุมมอง
 * ("แยกกล่องงาน แต่ยังดึงเก็บไปแบบหน้า RM ได้") — component นี้คือมุมมองฝั่ง list
 * ถูก mount โดย `StaffJobBoardPage` (ไม่ใช่ใน JobBoardView — กันโค้ด RM รั่วเข้า
 * bundle หน้าสมัครสาธารณะ) · หน้า `/recruit/rm` เดิมเหลือเป็น redirect เข้าบอร์ด
 *
 * ⚠️ ไม่มี RecruitFunnelPanel ในนี้ — บอร์ดมีแผงภาพรวมของตัวเองอยู่แล้ว (โชว์ทั้งสองมุมมอง)
 * ⚠️ แท็บอยู่ใน `?tab=` เหมือนเดิม และต้อง **คง query param อื่นไว้** (`?view=` ของบอร์ด)
 *    — สร้าง URLSearchParams จากของเดิมเสมอ ห้ามเขียนทับทั้งก้อน
 *
 * ═══ ของที่ยังไม่ได้ต่อ (ขึ้นข้อความบอกตรง ๆ ไม่ปล่อยกดแล้วเงียบ) ═══
 * TODO(api) ระบบ Lead (เก็บ/ลบ Lead) — ยังไม่มีตารางฝั่งเรา
 * TODO(api) ปุ่ม "ช่องทาง"/"สร้างลิงก์" บนแถบนี้ — ของจริงอยู่ที่แถบบอร์ด (มุมมองกล่องงาน)
 */

const PAGE_SIZE_DEFAULT: PageSizeOption = 20;
/**
 * ชุดแรกที่ขอก่อน (ใบสมัครล่าสุดตามเวลาเข้า) — ขึ้นตารางได้เฉพาะเมื่อหน้าที่ดูอยู่ "ครบและเรียงถูกแน่นอน" (`partialPageSure`)
 * 2 ธ.ค. 2569 วัดจากข้อมูลจริง 4,843 ใบ: 600 ใบพอให้หน้าแรกของ รอโทร/ไม่สนใจ/คุยแล้วไม่ได้คำตอบ/ไม่รับสาย ขึ้นได้ (ขอ 600 ใช้ ~0.5 วิ)
 * กล่อง "สนใจ" เรียงตามเวลาเข้ากล่อง ต้องใช้เกือบทั้งหมด (4,409) ⇒ รอชุดเต็มเสมอ
 */
const FIRST_BATCH = 600;

/** ปุ่ม ของฉัน/ทุกคน แท็บการติดต่อ — จำในเครื่องนี้ (QA 5 ธ.ค. 2569 ข้อ 35) */
const CONTACT_SCOPE_KEY = 'jarvis:rm:contact-scope';

function isRmTab(v: string | null): v is RmTab {
  return !!v && (RM_TABS as readonly string[]).includes(v);
}

const RmWorkspace: React.FC<{
  /**
   * แท็บที่ถูกคุมจากข้างนอก (เจ้าของสั่ง 13 ส.ค. 2569: "การติดต่อ"/"ติดตามนัดหมาย"
   * เป็นแท็บระดับบอร์ดแล้ว) — ส่งมา = ล็อกแท็บนั้นและซ่อนแถบแท็บย่อยข้างใน
   * ไม่ส่ง = พฤติกรรมเดิม (อ่านจาก ?tab= · มีแถบแท็บของตัวเอง)
   */
  tab?: RmTab;
  /**
   * ใบขอที่หน้ากล่องงานโหลดไว้ (เปิดอยู่ + ปิดแล้ว) — ใช้บอก "เจ้าหน้าที่สรรหาของใบขอ" ให้หัวข้อกรองดูเป็นคน
   * (เจ้าของสั่ง 30 ก.ย. 2569) · ไม่ส่ง/ยังโหลดไม่ขึ้น = ไม่มีหัวข้อนี้
   */
  jobs?: readonly JobRequest[];
  /**
   * เพิ่มค่า = โหลดรายชื่อใหม่ — ปุ่มรีเฟรชย้ายขึ้นไปแถวหัวหน้า (เจ้าของสั่ง 4 ต.ค. 2569:
   * *"ปุ่มรีเฟรช ย้ายขึ้นไปแทนปุ่มสร้างลิงก์"*) · แถวรีเฟรชในนี้ถูกถอดตอนคุมจากข้างนอก
   */
  refreshKey?: number;
  /**
   * วันที่สมัคร คุมจากข้างนอก — ปุ่มปฏิทินอยู่ข้างรีเฟรชบนแถวหัวหน้า (เจ้าของสั่ง 5 ต.ค. 2569:
   * *"Filter วันที่ย้ายไปข้างๆปุ่ม Refresh ทั้งหน้า ผู้สมัคร การติดต่อ ติดตามการนัดหมาย"*)
   * ส่งมา = หัวข้อ "วันที่สมัคร" หายจากแถบกรองข้าง · ไม่ส่ง = ทางถอยแบบเดิม (อยู่ในแถบกรอง)
   */
  dateRange?: DateRangeYmd | null;
  onDateRangeChange?: (next: DateRangeYmd | null) => void;
  /**
   * ช่องบนแถวหัวข้างปุ่มวันที่ (เจ้าของสั่ง 14 ต.ค. 2569 "เอานำเข้า Excel กับ รายงาน ไปไว้แถวเดียวกับ [ปุ่มวันที่] เอาไว้ข้างๆกันเลย")
   * มี = แท็บผู้สมัครวาง 2 ปุ่มนี้ที่ช่องนี้แทนแถวปุ่มทำงาน · ไม่มี (หน้าเดี่ยว) = อยู่แถวปุ่มทำงานตามเดิม
   */
  headerActionsSlot?: HTMLElement | null;
  /**
   * แท็บ Scrap แบบแท็บผู้สมัคร (เจ้าของ 25 พ.ย. 2569 "เลือกเพื่อส่ง Ai โทรได้แบบผู้สมัครเลย" · `scrapApplicants.ts`)
   * ใช้กับแท็บผู้สมัครเท่านั้น — แถว = รายชื่อจาก So Scraping (ใบเสมือน) + ใบที่สร้างจาก Scrap แล้ว · ชิปของ Scrap + ผลประเมิน
   */
  scrap?: boolean;
  /**
   * ล็อกใบขอเดียว — แท็บผู้สมัคร/Scrap ในหน้าใบขอ (เจ้าของ 25 พ.ย. 2569 "แท็บผู้สมัครแบบหน้าผู้สมัคร" · "แท็บ Scrap แบบใหม่")
   * โหลดเฉพาะใบนั้น (เส้นเดียวกับ "ดูรายชื่อ" ทุกคนของใบ) · ใบจาก Scrap อยู่แท็บ Scrap ไม่ขึ้นแท็บผู้สมัคร
   */
  lockedJobId?: string;
}> = ({ tab: controlledTab, jobs, refreshKey = 0, dateRange: controlledDateRange, onDateRangeChange, headerActionsSlot = null, scrap = false, lockedJobId }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  /** ดูรายชื่อของกล่องลอยกล่องเดียว (ปุ่มบนการ์ดกล่อง) = ฟอร์มเพิ่ม/นำเข้าเลือกกล่องนั้นไว้ให้ (8 ธ.ค. 2569) */
  const filteredKindCode = (() => {
    const jobs = searchParams.getAll(`${APPLICANT_FILTER_PARAM_PREFIX}job`);
    return jobs.length === 1 && jobs[0].startsWith('standalone:') ? jobs[0].slice('standalone:'.length) : null;
  })();
  const tabParam = searchParams.get('tab');
  const tab: RmTab = controlledTab ?? (isRmTab(tabParam) ? tabParam : 'candidates');
  /**
   * มุมมองย่อยของแท็บ "รายชื่อผู้สมัคร" (เจ้าของสั่ง 13 ส.ค. 2569 ให้แบ่ง 3 อัน)
   * เก็บใน `?list=` เพื่อให้ refresh/แชร์ลิงก์แล้วยังอยู่มุมมองเดิม — แพตเทิร์นเดียวกับ ?tab=
   */
  const listParam = searchParams.get('list');
  // ค่าเริ่ม = รายชื่อคนที่สนใจ (เจ้าของสั่ง 14 ต.ค. 2569 "Default หน้า ผู้สมัครใน menu งานสรรหา ให้เป็น รายชื่อคนที่สนใจ")
  // "รายชื่อทั้งหมด" จึงต้องมี ?list=all ชัด ๆ · ลิงก์จากตัวเลขที่ต้องการทุกคน (ยังไม่ถูกโทร ฯลฯ) ส่ง list=all มาเอง
  // ลิงก์เก่า ?list=<ชิปที่ถูกยุบ 3 พ.ย. 2569> แปลงเป็นชิปที่รวมมัน (rmListViewFromParam)
  // กล่องของเหตุผล "ไม่โทร" (`?list=nocall:<id>` · 26 พ.ย. 2569) ใช้ได้ทั้งแท็บผู้สมัครและแท็บ Scrap
  /**
   * เลือกได้หลายกล่อง (เจ้าของ 2 ธ.ค. 2569 "ทำให้เลือกหลายอันได้หน่อย") — `?list=a,b` · กล่องแรก = `listView` (ใช้กับกติกาที่เป็นกล่องเดียว)
   * มี "ทั้งหมด" = ทั้งหมด · ค่าที่อ่านไม่ออกตัดทิ้ง · ไม่เหลือ = ค่าเริ่ม
   */
  const listViews: Array<RmListView | NoCallView> = useMemo(() => {
    const parsed = (listParam ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x): RmListView | NoCallView | null => (isNoCallView(x) ? x : (rmListViewFromParam(x) ?? null)))
      .filter((x): x is RmListView | NoCallView => x !== null);
    const uniq = [...new Set(parsed)];
    if (uniq.includes('all')) return ['all'];
    return uniq.length > 0 ? uniq : [RM_LIST_VIEW_DEFAULT];
  }, [listParam]);
  const listView: RmListView | NoCallView = listViews[0];
  const multiView = listViews.length > 1;
  /** แท็บ Scrap — ชิปของตัวเอง (`?list=` ร่วมกัน ค่าเริ่ม = รายชื่อทั้งหมด) + ผลประเมิน (`?sres=`) */
  const scrapMode = scrap && tab === 'candidates';
  // ลิงก์เก่า ?list=not_sent (กล่องถอด 26 พ.ย. 2569) → พร้อมส่ง AI
  const scrapView: ScrapListView | NoCallView = isNoCallView(listParam)
    ? listParam
    : isScrapListView(listParam)
      ? listParam
      : listParam === 'not_sent'
        ? 'ready'
        : 'all';
  const sresParam = searchParams.get(SCRAP_RESULT_PARAM);
  const scrapResult: ScrapResult | null = SCRAP_RESULT_ORDER.find((x) => x === sresParam) ?? null;
  const [scrapRows, setScrapRows] = useState<ScrapCandidateRow[]>([]);
  /** คำสั่ง Scrap ต่อเลขใบขอ — ป๊อปรายละเอียดคนที่ยังไม่มีใบ (26 พ.ย. 2569) */
  const [scrapOrders, setScrapOrders] = useState<Record<string, ScrapOrderView[]>>({});
  const [scrapDetailId, setScrapDetailId] = useState<string | null>(null);

  const [rows, setRows] = useState<PublicApplication[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * ชุดแรก (ใบล่าสุด) ขึ้นแล้ว กำลังโหลดที่เหลือ — แถวกดทำงานได้ แต่ยอดในชิป/แท็บ/แถบหน้าขึ้น "…" จนครบ (ห้ามโชว์ยอดครึ่งเดียว)
   * เจ้าของ 2 ธ.ค. 2569 Choice "หน้าแรกก่อน ที่เหลือตามหลัง" — เดิมรอทั้ง 4,500 ใบ ~20 วิ กว่าแถวแรกจะขึ้น
   */
  const [partial, setPartial] = useState(false);
  /** เวลาเข้าของใบที่เก่าสุดในชุดแรก — ใบที่เข้าหลังจากนี้อยู่ในชุดแรกครบแน่นอน (server เรียงเวลาเข้าใหม่สุดก่อน) */
  const [partialCutoff, setPartialCutoff] = useState<number | null>(null);
  const countsLoading = loading || partial;
  const [loadError, setLoadError] = useState<string | null>(null);
  /**
   * ช่องค้นหา: ตัวที่พิมพ์ (`keywordInput`) แยกจากตัวที่ใช้กรอง (`keyword`) — รอพิมพ์เสร็จ 350 มิลลิวินาทีค่อยกรอง
   * (เจ้าของ 2 ธ.ค. 2569 "ถ้าค้นหาก็รอพิมพ์เสร็จค่อยค้นหา ไม่ต้องค้นหาทุกตัวอักษร" · เดิมกรอง 4,500 แถวใหม่ทุกตัวอักษร)
   */
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeywordNow] = useState('');
  const setKeyword = (v: string) => {
    setKeywordInput(v);
    setKeywordNow(v);
  };
  useEffect(() => {
    if (keywordInput === keyword) return;
    const t = setTimeout(() => {
      setKeywordNow(keywordInput);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- นับเวลาใหม่ทุกครั้งที่พิมพ์
  }, [keywordInput]);
  /**
   * 🔴 ช่องค้นหาของแท็บผู้สมัครอยู่บนแถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 "ทั้งระบบ")
   * ค้นเรื่องเดิม (ชื่อ/นามสกุล/เบอร์/ชื่องาน) · กด Enter = กลับหน้าแรกของตาราง เหมือนปุ่ม "ค้นหา" เดิม
   */
  const searchInHeader = useHeaderSearch({
    value: keywordInput,
    onChange: (v) => setKeywordInput(v),
    placeholder: RM_SEARCH_PLACEHOLDER,
    // Enter = ค้นทันที ไม่ต้องรอ
    onSubmit: () => {
      setKeywordNow(keywordInput);
      setPage(1);
    },
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_DEFAULT);
  /** ข้อความบอกว่ายังไม่ได้ต่อของจริง — ดีกว่าปุ่มที่กดแล้วเงียบ */
  const [notice, setNotice] = useState<string | null>(null);
  /**
   * ข้อความแจ้งหลังกด "เก็บไปโทรเอง" มีปุ่มพาไปแท็บการติดตาม (เจ้าของสั่ง 30 ก.ย. 2569: *"พอเก็บแล้วเข้าไปหน้า
   * การโทรของฉัน"* → Choice "อยู่หน้าเดิม มีปุ่มพาไป") · ข้อความอื่นไม่มีปุ่ม
   */
  const [noticeGoContact, setNoticeGoContact] = useState(false);
  /** ตั้งข้อความแจ้ง — ทุกทางผ่านตัวนี้ (ปุ่มพาไปการติดตามโผล่เฉพาะที่สั่งให้โผล่) */
  const say = (text: string | null, goContact = false) => {
    setNotice(text);
    setNoticeGoContact(goContact);
  };
  /** แถบกรองซ้าย (จอ xl) กางอยู่ไหม — ค่าตั้งต้นพับ */
  /** แผงตัวกรองลอยทับตาราง (25 พ.ย. 2569) — เปิดหน้ามาหุบเสมอ ไม่จำค่าเดิม (ลอยทับตั้งแต่เปิดหน้า = บังรายชื่อ) */
  const [filterOpen, setFilterOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  /** นำเข้าผู้สมัครจาก Excel (1 ต.ค. 2569) */
  const [importOpen, setImportOpen] = useState(false);
  /** dialog รายละเอียด+บันทึกผลติดต่อ (ลิสต์ข้อ 7) — เปิดจากปุ่ม "ดูรายละเอียด"/"บันทึกผลนัดหมาย" */
  const [contactApp, setContactApp] = useState<PublicApplication | null>(null);
  /** ใบประวัติ (แท็บผู้สมัคร) — คนละป๊อปกับ `contactApp` ของแท็บการติดตาม */
  const [profileApp, setProfileApp] = useState<PublicApplication | null>(null);
  /**
   * ส่งเอกสารจากปุ่มบนแถวแท็บการติดต่อ (เจ้าของ 23 พ.ย. 2569 "ปุ่มอยู่ตรงหน้าเลยไม่ต้องกดเข้าไป")
   * ป๊อปเล็กที่มีแค่กล่อง "ส่งเอกสาร" ตัวเดียวกับในข้อมูลผู้สมัคร (สร้างลิงก์ · คัดลอก · ใครเปิดลิงก์ · ส่งแล้ว)
   */
  const [docsApp, setDocsApp] = useState<PublicApplication | null>(null);
  const [docsEnabled, setDocsEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchDocumentSettingsBrief()
      .then((s) => alive && setDocsEnabled(s.enabled))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const { user } = useAuth();
  const { isFunctionEnabled } = useRolePermissions();
  /** การติดต่อ "ทุกคน" — เฉพาะ role ที่เจ้าของเปิดสิทธิ์ (ค่าเริ่ม Admin + Supervisor · 10 พ.ย. 2569) · ตั้งค่า › สิทธิ์ฟังก์ชัน */
  const canSeeEveryoneContact = isFunctionEnabled('contact_view_all');
  /** ล็อกโทรของแถวในหน้า (คีย์ = application id) — โชว์ 🔒 + กันกดซ้ำ */
  const [holdByRef, setHoldByRef] = useState<Record<string, CallHold>>({});
  const [holdingSelected, setHoldingSelected] = useState(false);
  /**
   * มุมมอง "คลังสำรอง (Lead)" — ใบที่ถูกปัดออกจากรายชื่อทำงาน
   * เก็บใน `?lead=1` เพื่อให้ refresh/แชร์ลิงก์แล้วยังอยู่มุมมองเดิม (แพตเทิร์นเดียวกับ ?tab=)
   * ⚠️ การกรองอยู่ฝั่ง server — ลิสต์ปกติไม่เคยมีแถว Lead ติดมาให้ต้องกรองซ้ำ
   */
  const leadView = !scrapMode && searchParams.get('lead') === '1';
  /** มุมมองใบที่ "ยกเลิกข้อมูลผู้สมัคร" (135 · 4 ต.ค. 2569) — เฉพาะแท็บผู้สมัคร · กู้คืนได้จากแถว */
  const cancelledView = !scrapMode && searchParams.get('cancelled') === '1';
  /** กำลังยิง "ถอย Lead" ของแท็บการติดต่อ — ปิดปุ่มกันกดซ้อน */
  const [releasing, setReleasing] = useState(false);
  /**
   * ชิปกรองแบบ C (เจ้าของเคาะ 5 ต.ค. 2569 "การ์ดเดิมแต่กระชับ" ทุกแท็บ) — การติดต่อ: ทั้งหมด/ยังไม่โทร/โทรแล้ว ·
   * ติดตามนัดหมาย: นัดทั้งหมด/มา/ไม่มา/รอผล (แทนกล่องตัวเลข 4 ใบ) · ไม่ผูก URL (ของคนที่นั่งดู)
   */
  // `?chip=` = ลิงก์จากหน้าหลักเปิดชิปนั้นเลย (เจ้าของ 10 พ.ย. 2569 "กดไปเพื่อดูว่าชื่อฉันอย่างเดียวเหลือเท่าไหร่")
  const [contactChip, setContactChip] = useState<ContactChip>(() => {
    const c = searchParams.get('chip');
    return CONTACT_CHIPS.some((x) => x.id === c) ? (c as ContactChip) : 'all';
  });
  // ?appt=overdue = เปิดชิปเลยวันนัดเลย (ลิงก์ตรง · แถบแดงที่เคยส่งมาถอดแล้ว 22 ต.ค. 2569)
  const [appointmentChip, setAppointmentChip] = useState<AppointmentChip>(() =>
    searchParams.get('appt') === 'overdue' ? 'overdue' : 'all',
  );
  const apptParam = searchParams.get('appt');
  useEffect(() => {
    if (apptParam === 'overdue') setAppointmentChip('overdue');
  }, [apptParam]);
  // ย้ายแท็บ/กดกล่องอื่นแล้ว ข้อความแจ้งหายไปด้วย (เจ้าของ 20 ต.ค. 2569 "ไม่ต้องโชว์ทุกกล่อง" — เดิมค้างตามไปทุกกล่อง)
  useEffect(() => {
    say(null);
  }, [tab, listView, contactChip, appointmentChip]);
  const [showAppointmentDays, setShowAppointmentDays] = useState(false);
  /**
   * แท็บติดตามนัดหมาย: ของฉัน / ทุกคน (QA รอบ 2 ข้อ 4 · เจ้าของ Choice 10 ต.ค. 2569) — ค่าเริ่ม "ของฉัน" = ของใครของมันแบบเดิม
   * ปุ่มโผล่เฉพาะ supervisor ขึ้นไป · ไม่ผูก URL (ของคนที่นั่งดู) · ออกจากแท็บนี้ = กลับไปลิสต์เดิมเอง
   */
  // 21 ต.ค. 2569 เจ้าของ "ให้เห็นไปหมดเลยว่า นัดมาทั้งหมดเท่าไหร่ ใครนัดมา" · Choice "ทุกคนเห็นหมด ค่าเริ่ม = ทุกคน"
  const [appointmentScope, setAppointmentScope] = useState<RmAppointmentScope>('all');
  /**
   * แท็บการติดต่อ: ของฉัน / ทุกคน (เจ้าของ 10 พ.ย. 2569 "ใครเก็บไปแล้วยังไม่โทรบ้าง" · Choice "แท็บการติดต่อมีปุ่ม ทุกคน")
   * ค่าเริ่ม = ของฉัน (การติดต่อของใครของมัน · 4 ต.ค. 2569) · ไม่ผูก URL
   */
  // 5 ธ.ค. 2569 QA ข้อ 35 — จำปุ่มที่กดล่าสุดในเครื่องนี้ (เดิมเปิดใหม่กลับ "ของฉัน" ทุกครั้ง Admin เห็น 0 ทุกการ์ด)
  const [contactScope, setContactScope] = useState<RmAppointmentScope>(() => {
    if (searchParams.get('scope') === 'all') return 'all';
    try {
      const kept = window.localStorage.getItem(CONTACT_SCOPE_KEY);
      if (kept && isRmAppointmentScope(kept)) return kept;
    } catch {
      /* เบราว์เซอร์ไม่ให้อ่าน = ค่าเริ่ม */
    }
    return 'mine';
  });
  /** ตารางนัดของวันแยกสถานที่ (แบบ iRecruit · 21 ต.ค. 2569) — วันที่ดู + สถานที่ที่กด (null = ไม่กรองรายชื่อ) */
  const todayYmd = toYmdBangkok(new Date());
  const [placeDay, setPlaceDay] = useState<string>(todayYmd);
  const [placePick, setPlacePick] = useState<{ ymd: string; key: string | null } | null>(null);

  /**
   * drill-down จากกล่อง Dashboard (`?bucket=` — S6) · เงื่อนไขกรองอยู่ฝั่ง server
   * (นิยามเดียวกับตัวนับบนกล่อง — เลขบนกล่องจึงเท่ากับแถวที่เห็นเสมอ)
   * โหมดนี้ **ข้ามตัวแบ่งแท็บ** — ถังหนึ่งมีได้ทั้ง Lead/claim/แถวปกติ ถ้าปล่อยให้
   * isInRmTab หั่นต่อ เลขจะไม่ตรงกล่องแล้วเหมือนของหาย
   */
  const bucket = !scrapMode && isRmBucket(searchParams.get('bucket')) ? searchParams.get('bucket') : null;
  const clearBucket = () => {
    const params = new URLSearchParams(searchParams);
    params.delete('bucket');
    // 🔴 **push ไม่ใช่ replace** (5 ก.ย. 2569) — นี่คือ "คนกดเปลี่ยนมุมมองเอง"
    // ถ้า replace ประวัติจะถูกทับ ⇒ กดย้อนกลับแล้ว **หลุดออกจากหน้านี้ไปเลย**
    // (เจ้าของทดสอบเจอเอง: อยู่กล่องงาน → กดแท็บรายชื่อผู้สมัคร → ย้อนกลับ → เด้งไปหน้าแรก)
    setSearchParams(params);
    setSelectedIds([]);
    setPage(1);
  };

  /**
   * นัดหมายของทุกคน — เฉพาะแท็บนี้ + supervisor ขึ้นไป + ไม่ได้อยู่มุมมองพิเศษ (?bucket/?lead/?cancelled มีเงื่อนไขของตัวเอง)
   * 🔴 ชุดที่ได้มีแต่แถวนัด ⇒ ห้ามเอาไปนับให้แท็บอื่น (ดู `elsewhere`)
   */
  const everyoneAppointments =
    tab === 'appointments' &&
    appointmentScope === 'all' &&
    canSeeEveryoneAppointments(user?.role) &&
    !bucket &&
    !leadView &&
    !cancelledView;
  /** การติดต่อของทุกคน — ได้แต่ใบที่มีคนเก็บ (เก็บไปโทร/Lead) พร้อมชื่อคนเก็บ ⇒ ห้ามนับให้แท็บอื่นเหมือนนัดของทุกคน */
  const everyoneContact = canSeeEveryoneContact && tab === 'contact' && contactScope === 'all' && !bucket && !leadView && !cancelledView;
  /**
   * ทุกคนของใบเดียว ("ดูรายชื่อ" จากการ์ดกล่องงาน · `RM_JOB_ALL_PARAM`) — ใช้เมื่อยังติ๊กใบเดียวกันอยู่ในแท็บผู้สมัคร
   * เอาตัวกรองใบออก = กลับเป็นรายชื่อปกติเอง
   */
  const jobAllParam = searchParams.get(RM_JOB_ALL_PARAM);
  const jobAll =
    tab === 'candidates' && lockedJobId
      ? lockedJobId
      : tab === 'candidates' && !scrapMode && !bucket && !leadView && !cancelledView && jobAllParam && searchParams.getAll(`${APPLICANT_FILTER_PARAM_PREFIX}job`).includes(jobAllParam)
        ? jobAllParam
        : null;
  /** ชุดที่โหลด: ของฉัน · นัดทุกคน · การติดต่อทุกคน · ทุกคนของใบเดียว */
  const rowsScope = jobAll ? `job:${jobAll}` : everyoneAppointments ? 'appointments' : everyoneContact ? 'contact' : 'mine';
  const everyoneView = rowsScope !== 'mine';
  /**
   * ═══ โหมดทีละหน้า (3 ธ.ค. 2569 เจ้าของ Choice "ทำทีละหน้าเต็มรูป" · `docs/plan-rm-paging-2569-12-03.md`) ═══
   * server คิดเลขทุกชิป/แท็บ/แถบกรองด้วยตัวคิดเดียวกับหน้านี้ (`rmListModel.ts`) แล้วส่งแค่แถวของหน้าที่ดู
   * (วัดจริง: รายชื่อทั้งก้อน 4.5 MB ถึงเครื่อง 4–14 วิ) · ไม่ใช้กับ ?bucket / แท็บ Scrap / ใบเดียว (ชุดเล็ก คิดในหน้านี้แบบเดิม)
   * เทียบบนเว็บจริงแล้ว 3 ธ.ค. 2569 (8 สภาพ: กล่องสนใจ/พร้อมส่ง/BU/ความใกล้/เพศ+จังหวัด/การติดต่อของฉัน-ทุกคน/นัดหมาย
   * ยอดรวม + แถวหน้าแรกตรงทุกช่อง · ชิปกล่อง 6 กล่องตรงจำนวนจริง) ⇒ เป็นค่าเริ่ม · ทางถอย `?rows=full` = โหลดทั้งก้อนแบบเดิม
   */
  const pagedMode = !bucket && !scrapMode && !jobAll && searchParams.get('rows') !== 'full';
  const [pageData, setPageData] = useState<RmPageResponse | null>(null);
  /** เวลาที่ขอของสด — server จำใบที่โหลด 60 วิต่อค่านี้ · เปลี่ยนหน้า/ตัวกรองใช้ค่าเดิม (ไม่โหลดใบใหม่) · กดทำงานแล้ว load() = ค่าใหม่ */
  const [pageRev, setPageRev] = useState(0);
  /** แถวที่เคยเห็นในหน้าก่อน ๆ — ติ๊กข้ามหน้าแล้วกดส่ง AI ยังรู้ชื่อ */
  const seenRows = useRef(new Map<string, PublicApplication>());
  /** สภาพหน้าจอล่าสุด (ประกาศทีหลังในไฟล์) — ตัวหาใบของ ?open= ใช้ */
  const listStateRef = useRef<RmListState | null>(null);

  /** ลำดับคำขอ — สลับของฉัน/ทุกคนเร็ว ๆ แล้วคำตอบเก่ามาทีหลัง ต้องไม่ทับรายชื่อที่เลือกอยู่ */
  const loadSeq = useRef(0);
  /** รายชื่อบนจอเป็นของชุดไหน (ของฉัน/ทุกคน) — สลับชุดแล้วเส้นล้ม ห้ามค้างรายชื่อชุดเก่าใต้ปุ่มชุดใหม่ (QA รอบ 3 ข้อ 23) */
  const rowsScopeRef = useRef<string | null>(null);
  /** ชุดเต็มยังไม่มา (ใช้ตัดสินว่าชุดแรกยังควรขึ้นไหม — state อ่านใน then ไม่ได้ค่าล่าสุด) */
  const loadingRef = useRef(true);
  const load = () => {
    if (pagedMode) {
      setLoadError(null);
      setPageRev(Date.now());
      return;
    }
    const seq = ++loadSeq.current;
    loadingRef.current = true;
    setLoading(true);
    setLoadError(null);
    // ชุดบนจอเป็นของชุดอื่น/ของโหมดทีละหน้า (แถวแค่หน้าเดียว) = ล้างก่อน ไม่ให้เลขคิดจากแถวไม่ครบ
    if (rowsScopeRef.current !== null && rowsScopeRef.current !== rowsScope) setRows([]);
    const appsReq = (jobAll ? fetchJobApplications(jobAll) : fetchAllJobApplications(leadView, bucket, cancelledView, everyoneAppointments, everyoneContact, bucket ? searchParams.get('bu') : null));
    // ชุดแรก 150 ใบล่าสุด (เฉพาะรายชื่อปกติ — ใบเดียว/กล่องจาก Dashboard/Scrap เล็กอยู่แล้ว หรือต้องครบก่อนจับคู่)
    setPartial(false);
    if (!jobAll && !bucket && !scrapMode) {
      void fetchAllJobApplications(leadView, null, cancelledView, everyoneAppointments, everyoneContact, null, FIRST_BATCH)
        .then((firstRows) => {
          // ชุดเต็มมาก่อนแล้ว = ไม่ต้องทำอะไร
          if (seq === loadSeq.current && loadingRef.current) {
            setRows(firstRows);
            rowsScopeRef.current = rowsScope;
            // ได้น้อยกว่าที่ขอ = ได้ครบทุกใบแล้ว (ไม่มีจุดตัด)
            setPartialCutoff(
              firstRows.length < FIRST_BATCH ? Number.NEGATIVE_INFINITY : Math.min(...firstRows.map((r) => new Date(r.created_at).getTime() || 0)),
            );
            setPartial(true);
            setLoading(false);
          }
        })
        .catch(() => {});
    }
    // แท็บ Scrap: รายชื่อสดจาก So Scraping คู่กับใบที่โหลด (จับคู่ใน `buildScrapWorkRows`) — อันใดล้ม = ทั้งชุดล้ม ไม่โชว์ครึ่งเดียว
    (scrapMode
      ? Promise.all([appsReq, lockedJobId ? fetchScrapCandidatesOfJob(lockedJobId) : fetchScrapCandidatesAll()]).then(([apps, sc]) => {
          if (seq === loadSeq.current) {
            setScrapRows(sc.rows);
            setScrapOrders(sc.orders ?? {});
          }
          return apps;
        })
      : appsReq
    )
      .then((next) => {
        if (seq === loadSeq.current) {
          setRows(next);
          rowsScopeRef.current = rowsScope;
          setPartial(false);
        }
      })
      .catch((e) => {
        if (seq === loadSeq.current) setLoadError(friendlyErrorText(e, 'โหลดรายชื่อผู้สมัครไม่สำเร็จ'));
      })
      .finally(() => {
        if (seq === loadSeq.current) {
          loadingRef.current = false;
          setLoading(false);
          setPartial(false);
        }
      });
  };
  useEffect(load, [leadView, bucket, cancelledView, refreshKey, scrapMode, rowsScope, pagedMode]);

  /**
   * `?open=<id>` — ลิงก์จากรายชื่อบนหน้าหลัก/ภาพรวม (เจ้าของ 9 พ.ย. 2569 "กดไปทำงานต่อได้") ·
   * เจอ = ค้นชื่อให้แถวขึ้นในรายชื่อ + เปิดป๊อปของคนนั้น · ไม่เจอ = บอกเหตุ · ใช้แล้วล้างออกจาก URL
   */
  const openParam = searchParams.get(RM_OPEN_PARAM);
  /**
   * ไม่เจอในรายชื่อของฉัน = อาจอยู่ในการติดต่อของคนอื่น (เก็บไปโทร/Lead ของคนอื่นซ่อนจากรายชื่อเรา · 4 ต.ค. 2569)
   * คนที่มีสิทธิ์ "การติดต่อ: ดูรายชื่อของทุกคน" → พาไปแท็บการติดต่อ "ทุกคน" แล้วหาอีกรอบ (ตรวจทั้งระบบ 10 พ.ย. 2569:
   * หัวหน้ากดชื่อในขั้นเก็บ/ติดต่อได้/นัดได้แล้วเจอ "ไม่เจอคนนี้" เกือบทุกครั้ง)
   */
  const openTriedEveryone = useRef(false);
  /** โหมดทีละหน้า: ถาม server ว่าใบนี้อยู่ในชุดที่โหลดไหม (แถวบนจอมีแค่หน้าเดียว) */
  const [openFound, setOpenFound] = useState<{ id: string; scope: string; row: PublicApplication | null } | null>(null);
  useEffect(() => {
    if (!pagedMode || !openParam || pageRev === 0) return;
    let alive = true;
    void fetchRmPage({
      state: listStateRef.current!,
      page: 1,
      size: pageSize,
      rev: pageRev,
      leadView,
      cancelledView,
      everyoneAppointments,
      everyoneContact,
      find: openParam,
    })
      .then((d) => alive && setOpenFound({ id: openParam, scope: rowsScope, row: d.found ?? null }))
      .catch(() => alive && setOpenFound({ id: openParam, scope: rowsScope, row: null }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ถามครั้งเดียวต่อลิงก์ต่อชุด
  }, [pagedMode, openParam, pageRev, rowsScope]);
  useEffect(() => {
    if (!openParam || loading || partial) return;
    if (pagedMode && !(openFound && openFound.id === openParam && openFound.scope === rowsScope)) return;
    // สลับไปทุกคนแล้ว รอจนรายชื่อชุดทุกคนโหลดเสร็จจริง (รอบแรกหลังสลับยังเป็นรายชื่อเดิม)
    if (openTriedEveryone.current && (pagedMode ? rowsScope : rowsScopeRef.current) !== 'contact') return;
    const found = pagedMode ? (openFound?.row ?? undefined) : rows.find((r) => r.id === openParam);
    if (!found && canSeeEveryoneContact && !everyoneContact) {
      if (openTriedEveryone.current) return; // รอรายชื่อทุกคนโหลด
      openTriedEveryone.current = true;
      const to = new URLSearchParams(searchParams);
      to.set('view', 'contact');
      setSearchParams(to, { replace: true });
      setContactScope('all');
      return;
    }
    openTriedEveryone.current = false;
    const next = new URLSearchParams(searchParams);
    next.delete(RM_OPEN_PARAM);
    setSearchParams(next, { replace: true });
    const row = found;
    if (!row) {
      say('ไม่เจอคนนี้ในรายชื่อ อาจเป็น Lead หรือถูกยกเลิกข้อมูลแล้ว');
      return;
    }
    setKeyword(row.full_name ?? '');
    setPage(1);
    setProfileApp(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ทำครั้งเดียวต่อลิงก์ หลังรายชื่อโหลดเสร็จ (รอบสองหลังสลับไปการติดต่อทุกคน)
  }, [openParam, loading, partial, everyoneContact, openFound]);

  const setCancelledView = (on: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (on) next.set('cancelled', '1');
    else next.delete('cancelled');
    setSearchParams(next);
    setSelectedIds([]);
    setPage(1);
    say(null);
  };

  /** สลับมุมมอง — ต้องคง query param อื่นไว้ (`?view=` ของบอร์ด · `?tab=` · `?list=`) */
  const setLeadView = (on: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (on) next.set('lead', '1');
    else next.delete('lead');
    setSearchParams(next);
    setSelectedIds([]);
    setPage(1);
    say(null);
  };

  /**
   * "ถอย Lead" จากแถวที่ติ๊ก (แท็บการติดต่อ · เจ้าของสั่ง 5 ต.ค. 2569) — ย้ายกลับแท็บผู้สมัคร
   * 🔴 เส้นเดียวกับปุ่ม "ถอย Lead" บนแถว (`release`) · server ทำครบ (ปลดจอง + ถอด Lead + คืนล็อกเบอร์)
   */
  const releaseSelected = async () => {
    if (selectedIds.length === 0 || releasing) return;
    setReleasing(true);
    say(null);
    try {
      const outcome = await chooseApplicationCall(selectedIds, 'release');
      say(summarizeCallChoice(outcome));
      setSelectedIds([]);
      load();
    } catch (e) {
      say(friendlyErrorText(e, 'ถอย Lead ไม่สำเร็จ'));
    } finally {
      setReleasing(false);
    }
  };

  /**
   * บันทึกผลติดตามนัด มา/ไม่มา (แท็บนัดหมาย · migration 089) — append-only ล่าสุดชนะ
   * server เป็นด่านตัดสิน (ก่อนวันนัด = 400) · เสร็จแล้ว reload ให้ชิปบนแถวอัปเดต
   */
  const onAttendance = (row: PublicApplication, result: AttendanceResult | ScreeningResult) => {
    if (!row.appointment_at) return;
    say(null);
    void recordAppointmentAttendance({
      applicationId: row.id,
      appointmentAt: row.appointment_at,
      result,
    })
      .then(() => {
        say(`บันทึกผลนัดของ ${row.full_name}: ${isScreeningResult(result) ? SCREENING_LABEL[result] : ATTENDANCE_LABEL[result]} แล้ว`);
        load();
      })
      .catch((e) => say(friendlyErrorText(e, 'บันทึกผลนัดไม่สำเร็จ')));
  };

  /**
   * ตัวกรองวันที่สมัคร (เจ้าของสั่ง 22 ส.ค. 2569: *"หน้าผู้สมัครขอเป็นแบบ filter แบบ
   * calendar ที่กดแล้วข้อมูลเปลี่ยนตามวันที่เลือก"*)
   *
   * ⚠️ ไม่ผูกกับ URL — ต่างจากแท็บ/มุมมอง/bucket ที่คนแชร์ลิงก์กันจริง
   * ช่วงวันเป็นของ "คนที่กำลังนั่งดู" ไม่ใช่ของลิงก์ (และ bucket drill-down
   * มีความหมายของช่วงเวลาอยู่ในตัวแล้ว)
   */
  const [ownDateRange, setOwnDateRange] = useState<DateRangeYmd | null>(null);
  const dateInHeader = onDateRangeChange !== undefined;
  const dateRange = dateInHeader ? (controlledDateRange ?? null) : ownDateRange;
  /** เปลี่ยนช่วงวัน = กลับหน้า 1 + ล้างที่ติ๊กไว้ (ของที่ติ๊กอาจหลุดออกจากชุดที่เห็นแล้ว) */
  const changeDateRange = (next: DateRangeYmd | null) => {
    if (onDateRangeChange) onDateRangeChange(next);
    else setOwnDateRange(next);
    setPage(1);
    setSelectedIds([]);
  };
  /** ช่วงวันเปลี่ยนจากปุ่มบนหัวหน้า — กลับหน้า 1 + ล้างที่ติ๊ก เหมือนกดในแถบกรอง */
  useEffect(() => {
    if (!dateInHeader) return;
    setPage(1);
    setSelectedIds([]);
  }, [dateInHeader, controlledDateRange?.from, controlledDateRange?.to]);

  /** ตัวกรองที่หน้านี้ใช้จริง — สามกลุ่มเดิมไม่มี UI แล้ว (ถอด 17 ส.ค. 2569) เหลือช่วงวันที่ */
  const rmFilters = useMemo(
    () => ({ ...EMPTY_RM_FILTERS, dateFrom: dateRange?.from ?? null, dateTo: dateRange?.to ?? null }),
    [dateRange],
  );

  /**
   * ═══ แถบกรองด้านซ้ายแบบ iRecruit (เจ้าของเคาะแบบร่าง 27 ก.ย. 2569: "เอาตามร่างเลย") ═══
   * ตรรกะทั้งหมดอยู่ `lib/applicantFilters` + `lib/facetEngine` (ตัวเดียวกับกล่องงาน)
   * ค่าที่ติ๊กอยู่ใน URL (`a.*`) · 🔴 โหมด drill-down (`?bucket=`) ไม่มีแถบกรอง — เลขต้องเท่ากล่องที่กดมา
   */
  const applicantFilterState = useMemo<ApplicantFilterState>(
    () => (bucket ? EMPTY_APPLICANT_FILTER_STATE : readApplicantFilterState(searchParams)),
    [bucket, searchParams],
  );
  /**
   * ตัวช่วยจากใบขอที่หน้ากล่องงานโหลดไว้ — ผู้สรรหา (แก้รายคนก่อน · 154) · หน่วยงาน · ความใกล้ (24 พ.ย.) · BU (26 พ.ย.)
   * ตัวเดียวกับ server โหมดทีละหน้า (`rmLookups.ts` · 3 ธ.ค. 2569)
   */
  const jobLookups = useMemo(() => buildRmJobLookups(jobs), [jobs]);
  const { jobRecruiterOf, recruiterOf, unitOf, areaOf, buOf } = jobLookups;
  const applicantFacts = useMemo<ApplicantFacetFacts>(
    () => ({ tab, now: new Date(), recruiterOf, areaOf, buOf }),
    [tab, recruiterOf, areaOf, buOf],
  );
  const commitApplicantFilters = (next: ApplicantFilterState) => {
    setSearchParams((prev) => writeApplicantFilterState(prev, next), { replace: true });
    setPage(1);
    setSelectedIds([]);
  };
  const toggleApplicantFacet = (key: ApplicantFacetKey, value: string) =>
    commitApplicantFilters(toggleApplicantFacetValue(applicantFilterState, key, value));
  const clearApplicantFacets = () => commitApplicantFilters(EMPTY_APPLICANT_FILTER_STATE);
  const applicantFacetCount = countSelectedApplicantValues(applicantFilterState);
  /** จำนวนที่ติ๊กทั้งแถบ (รวมวันที่สมัครเมื่ออยู่ในแถบ) — เลขบนปุ่มกางแถบ */
  const panelSelected = applicantFacetCount + (!dateInHeader && dateRange ? 1 : 0);
  /** ปุ่ม "ล้าง" ของแถบซ้าย = ล้างทุกอย่างในแถบ รวมวันที่สมัคร (อยู่ในแถบเดียวกัน) */
  const clearApplicantPanel = () => {
    clearApplicantFacets();
    // วันที่อยู่หัวหน้า = ไม่ใช่ของแถบนี้ ล้างแถบไม่แตะวันที่
    if (!dateInHeader && dateRange) changeDateRange(null);
  };
  /** วันที่สมัครเป็นหัวข้อหนึ่งในแถบกรอง (ตามแบบร่าง: "ช่องทาง · วันที่สมัคร" อยู่ในแถบซ้าย) */
  const applicantPanelSections: FilterExtraSection[] = dateInHeader
    ? []
    : [
    {
      key: 'applied',
      // เจ้าของ 2 ธ.ค. 2569 "วันที่สมัคร … เปลี่ยนเป็นวันที่กรอก"
      label: 'วันที่กรอก',
      selected: dateRange ? 1 : 0,
      content: <DateRangeCalendarPicker triggerVariant="filter" value={dateRange} onChange={changeDateRange} />,
    },
  ];

  /**
   * แท็บ Scrap (25 พ.ย. 2569) — แถวคนละหนึ่ง: ใบจริง (มีคนแตะแล้ว) หรือใบเสมือนจากรายชื่อ So Scraping
   * ข้อมูลใบขอ (ตำแหน่ง/หน่วยงาน/เจ้าหน้าที่สรรหา) ของใบเสมือนมาจากใบขอที่หน้ากล่องงานโหลดไว้
   */
  const scrapWork = useMemo<ScrapWorkRow[]>(() => {
    if (!scrapMode) return [];
    const byJob = new Map((jobs ?? []).map((j) => [j.id, j] as const));
    return buildScrapWorkRows(rows, scrapRows, (jobId) => {
      const j = byJob.get(jobId);
      return j ? { title: publicJobPositionLabel(j), unitName: j.unit_name ?? null, recruiterName: j.recruiter_name ?? null } : null;
    });
  }, [scrapMode, rows, scrapRows, jobs]);
  const scrapById = useMemo(() => new Map(scrapWork.map((w) => [w.app.id, w] as const)), [scrapWork]);
  /** แถวที่ตาราง/ป๊อปยืนยันใช้ — แท็บ Scrap = แถวของ Scrap · แท็บอื่น = ใบที่โหลด */
  const workRows = useMemo(() => (scrapMode ? scrapWork.map((w) => w.app) : rows), [scrapMode, scrapWork, rows]);
  /** ฐานของแท็บ Scrap ก่อนกดชิป — คำค้น/วันที่ชุดเดียวกับแท็บผู้สมัคร */
  const scrapBase = useMemo(
    () => (scrapMode ? filterApplications(workRows, 'candidates', rmFilters, keyword, false, true) : []),
    [scrapMode, workRows, rmFilters, keyword],
  );
  const scrapPick = useCallback(
    (r: PublicApplication, view: ScrapListView | NoCallView, result: ScrapResult | null) => {
      const w = scrapById.get(r.id);
      return Boolean(w) && (view === 'all' || w!.view === view) && (result === null || scrapResultOfRow(w!) === result);
    },
    [scrapById],
  );
  /** เลขบนชิป Scrap — ชิปมุมมองนับหลังเลือกผลประเมิน · ชิปผลประเมินนับหลังเลือกมุมมอง (เลขตรงกับที่เห็นเมื่อกด) */
  const scrapCountBase = useMemo(
    () => (scrapMode ? applyApplicantFilters(scrapBase, applicantFilterState, applicantFacts) : []),
    [scrapMode, scrapBase, applicantFilterState, applicantFacts],
  );
  const scrapViewCounts = useMemo(
    () => countScrapViews(scrapCountBase.filter((r) => scrapPick(r, 'all', scrapResult)).map((r) => scrapById.get(r.id)!)),
    [scrapCountBase, scrapPick, scrapResult, scrapById],
  );
  const scrapResultCounts = useMemo(() => {
    const inView = scrapCountBase.filter((r) => scrapPick(r, scrapView, null));
    const out = { all: inView.length } as Record<ScrapResult | 'all', number>;
    for (const k of SCRAP_RESULT_ORDER) out[k] = inView.filter((r) => scrapResultOfRow(scrapById.get(r.id)!) === k).length;
    return out;
  }, [scrapCountBase, scrapPick, scrapView, scrapById]);
  const setScrapParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams);
    if (value === null) params.delete(key);
    else params.set(key, value);
    setSearchParams(params);
    setSelectedIds([]);
    setPage(1);
  };

  /** หัวคอลัมน์ "เข้ากล่อง" (27 พ.ย. 2569 · `rmBoxEnteredAt.ts`) — null = ลำดับเดิมของกล่อง */
  const [enteredSort, setEnteredSort] = useState<'desc' | 'asc' | null>(null);
  const cycleEnteredSort = () => {
    setEnteredSort((v) => (v === null ? 'desc' : v === 'desc' ? 'asc' : null));
    setPage(1);
  };
  /**
   * สภาพหน้าจอที่มีผลต่อรายชื่อ (3 ธ.ค. 2569) — ตัวคิดเดียวกับ server (`rmListModel.ts`) ⇒ โหมดทีละหน้าได้เลขเท่าโหมดเดิม
   */
  const listState = useMemo<RmListState>(
    () => ({
      tab,
      listViews,
      keyword,
      dateFrom: dateRange?.from ?? null,
      dateTo: dateRange?.to ?? null,
      filter: applicantFilterState,
      everyoneContact,
      everyoneView,
      jobAll: Boolean(jobAll),
      lockedJob: Boolean(lockedJobId),
      enteredSort,
      contactChip,
      appointmentChip,
      placeDay,
      placePick,
    }),
    [tab, listViews, keyword, dateRange, applicantFilterState, everyoneContact, everyoneView, jobAll, lockedJobId, enteredSort, contactChip, appointmentChip, placeDay, placePick],
  );
  /** ตัวคิดของโหมดปกติ (ไม่ใช่ ?bucket / แท็บ Scrap) — คิดจากใบที่โหลดมา */
  const model = useMemo(
    () => buildRmListModel({ rows, state: listState, rmFilters, lookups: { recruiterOf, areaOf, buOf }, now: applicantFacts.now, contactChipIds: CONTACT_CHIPS.map((c) => c.id) }),
    [rows, listState, rmFilters, recruiterOf, areaOf, buOf, applicantFacts.now],
  );
  listStateRef.current = listState;

  /**
   * โหมดทีละหน้า — ขอเลข+แถวของหน้าที่ดูจาก server ทุกครั้งที่สภาพหน้าจอเปลี่ยน (ใบที่โหลดจำไว้ที่ server ตาม pageRev)
   * เปลี่ยนหน้า/ตัวกรอง = แถวเดิมค้างบนจอจนของใหม่มา (ไม่กระพริบเป็น "กำลังโหลด") · เปลี่ยนชุด (ของฉัน/ทุกคน/Lead/ยกเลิก) = ล้างก่อน
   */
  const pageSeq = useRef(0);
  const pageScopeKey = `${rowsScope}|${leadView ? 1 : 0}|${cancelledView ? 1 : 0}`;
  const pageScopeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pagedMode || pageRev === 0) return;
    const seq = ++pageSeq.current;
    const ctrl = new AbortController();
    if (pageScopeRef.current !== pageScopeKey) {
      pageScopeRef.current = pageScopeKey;
      setPageData(null);
      setRows([]);
      setLoading(true);
    }
    void fetchRmPage({
      state: listState,
      page,
      size: pageSize,
      rev: pageRev,
      leadView,
      cancelledView,
      everyoneAppointments,
      everyoneContact,
      signal: ctrl.signal,
    })
      .then((d) => {
        if (seq !== pageSeq.current) return;
        setPageData(d);
        setRows(d.rows);
        for (const r of d.rows) seenRows.current.set(r.id, r);
        rowsScopeRef.current = `paged:${rowsScope}`;
        setLoadError(null);
        if (d.page !== page) setPage(d.page);
      })
      .catch((e: unknown) => {
        if (seq === pageSeq.current && !ctrl.signal.aborted) setLoadError(friendlyErrorText(e, 'โหลดรายชื่อผู้สมัครไม่สำเร็จ'));
      })
      .finally(() => {
        if (seq === pageSeq.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ชุด (rowsScope ฯลฯ) อยู่ใน pageScopeKey แล้ว
  }, [pagedMode, pageRev, listState, page, pageSize, pageScopeKey]);
  const paged = pagedMode && pageData ? pageData : null;

  /** จำนวนต่อแท็บ — นิยามเดียวกับตัวกรอง (isInRmTab) เลขบนแท็บจึงตรงกับที่เห็นเสมอ */
  const tabCounts = paged ? paged.tabCounts : model.tabCounts;
  /** ชุดก่อนแถบซ้าย ของโหมด drill-down / Scrap (โหมดปกติอยู่ในตัวคิด) */
  const specialBase = useMemo(
    // โหมด drill-down: server กรองด้วยนิยามเดียวกับกล่องแล้ว — แสดงตามนั้นตรง ๆ (หั่นต่อด้วยแท็บ/ตัวกรอง = เลขไม่ตรงกล่อง)
    // แท็บ Scrap: ชิปของ Scrap แบ่งเอง (รวมคนที่มีคนเก็บไปแล้ว) จึงไม่หั่นด้วยแท็บ
    () => (bucket ? rows : scrapMode ? scrapBase.filter((r) => scrapPick(r, scrapView, scrapResult)) : null),
    [bucket, rows, scrapMode, scrapBase, scrapPick, scrapView, scrapResult],
  );
  const filtered = useMemo(() => {
    if (bucket) return rows;
    if (!specialBase) return model.filtered;
    // แท็บ Scrap — เรียงแบบเดียวกับแท็บผู้สมัคร (ตรรกะเดิมก่อนย้ายเข้าตัวคิด)
    const out = applyApplicantFilters(specialBase, applicantFilterState, applicantFacts);
    if (tab === 'candidates' && enteredSort) return sortByBoxEntered(out, enteredSort);
    return tab === 'candidates' && !multiView && listView === 'interested' ? sortByBoxEntered(out, 'desc') : out;
  }, [bucket, rows, specialBase, model.filtered, applicantFilterState, applicantFacts, tab, enteredSort, multiView, listView]);
  const applicantFacets = useMemo(
    () => (bucket ? [] : specialBase ? buildApplicantFacets(specialBase, applicantFilterState, applicantFacts) : paged ? paged.facets : model.facets),
    [bucket, specialBase, applicantFilterState, applicantFacts, model.facets, paged],
  );
  /** จำนวนหลังแถบกรอง (ก่อนชิปของแท็บ) — โหมดทีละหน้าได้จาก server */
  const filteredCount = paged ? paged.filteredCount : filtered.length;
  /**
   * 🔴 ตัวกรองนี้ได้ 0 คนในแท็บนี้ แต่มีคนในแท็บอื่น — บอกพร้อมปุ่มพาไป (27 ก.ย. 2569)
   * เจอจริงตอนตรวจ: กด "ดูรายชื่อ" จากการ์ดกล่องงาน → ผู้สมัครคนเดียวของใบนั้นถูก "เก็บไปโทรเอง"
   * แล้ว จึงอยู่แท็บการโทรของฉัน · แท็บนี้เลยขึ้น 0 คนทั้งที่การ์ดบอก 1 คน (อ่านแล้วนึกว่าพัง)
   * นับด้วยนิยามแท็บชุดเดียวกับตาราง (`filterApplications` + ตัวกรองชุดเดียวกัน) · โผล่เฉพาะตอนว่าง
   */
  // มุมมองทุกคน (นัด/การติดต่อ) มีแต่แถวของมุมนั้น — นับให้แท็บอื่นไม่ได้ (ตัวคิดเช็กให้แล้ว)
  const elsewhere = bucket || scrapMode ? [] : paged ? paged.elsewhere : model.elsewhere;
  const goToTab = (t: RmTab) =>
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      // บนบอร์ดรับสมัคร แท็บคุมด้วย ?view= · หน้าเดี่ยว (/recruit/rm) คุมด้วย ?tab=
      if (controlledTab) p.set('view', RM_TAB_BOARD_VIEW[t]);
      else p.set('tab', t);
      return p;
    });

  /** บอร์ดสรุปนัดต่อวัน (ข้อ 12 · 20 ส.ค. 2569) — คิดจากชุดเดียวกับตาราง เลขจึงตรงกันเสมอ */
  const appointmentBoard = useMemo(
    () => (specialBase ? buildAppointmentBoard(filtered) : paged ? paged.appointmentBoard : model.appointmentBoard),
    [specialBase, filtered, model.appointmentBoard, paged],
  );
  /** ตารางนัดรายสถานที่ของวันที่ดู — ชุดเดียวกับตาราง (ไม่ผ่านชิป) */
  const appointmentPlaces = useMemo(
    () => (specialBase ? buildAppointmentPlaces(filtered, placeDay) : paged ? paged.appointmentPlaces : model.appointmentPlaces),
    [specialBase, filtered, placeDay, model.appointmentPlaces, paged],
  );
  /**
   * ใบพิมพ์ "โหลดเป็น PDF" แบบฟอร์ม iRecruit (21 ต.ค. 2569) — หน้าละสถานที่+เวลาของวันที่ดู · กดแถวไว้ = พิมพ์แถวนั้น
   * ทุกคนในวันนั้น ไม่ใช่แค่หน้าที่แบ่งไว้ (เดิมพิมพ์แค่หน้าปัจจุบันของตาราง)
   */
  const printGroups = useMemo<AppointmentPrintGroup[]>(() => {
    const pickKey = placePick && placePick.ymd === placeDay ? placePick.key : null;
    return appointmentPlaces.places
      .filter((p) => pickKey === null || p.key === pickKey)
      .map((p) => ({
        key: p.key,
        ymd: placeDay,
        place: p.place,
        time: p.times.length > 0 ? p.times.join(' · ') : null,
        rows: (paged ? paged.dayRows : filtered)
          .filter((r) => isInAppointmentPlace(r, placeDay, p.key) && placeKeyOf(r) === p.key)
          .sort((a, b) => (appointmentTimeOf(a.appointment_at) ?? '').localeCompare(appointmentTimeOf(b.appointment_at) ?? '') || a.full_name.localeCompare(b.full_name, 'th')),
      }));
  }, [appointmentPlaces, filtered, paged, placeDay, placePick]);

  /** หมุดเวลาเดียวต่อการ render — ทุกป้ายนับถอยหลังจึงนับจากจุดเดียวกัน
   *  (แพตเทิร์นเดียวกับ RmTable ที่จับเวลาครั้งเดียวต่อ render ไม่ต้อง memo) */
  const now = new Date();

  // ก้อน "นัด → มาไหม" (ยอดทั้งระบบจาก /api/recruit-rm-overview) ถอดแล้ว 4 ต.ค. 2569 — ไม่ต้องโหลดอีก

  /** เลขบนปุ่มมุมมองย่อย — นับหลังตัวกรอง/คำค้นเดียวกัน เลขจึงตรงกับที่เห็นเสมอ */
  // แถบซ้ายกรองก่อนนับด้วย — เลขบนปุ่มมุมมองย่อยต้องตรงกับที่เห็นเมื่อกดเข้าไป (ตัวคิด `rmListModel.ts`)
  const listViewCounts = paged ? paged.listViewCounts : model.listViewCounts;

  /**
   * ═══ ปุ่ม "ไม่โทร" (เจ้าของ 26 พ.ย. 2569) — เลือกเหตุผล → ใบย้ายไปกล่องของเหตุผล · AI ไม่โทร ═══
   * กล่องของเหตุผลที่ "ไปกล่องตัวเอง" ต่อท้ายกลุ่มติดเรื่อง (ก่อนไม่สนใจ) · เลิกใช้แล้วยังขึ้นถ้ายังมีคนในกล่อง
   */
  const [noCallReasons, setNoCallReasons] = useState<NoCallReason[]>([]);
  /** ป๊อปจัดการกล่องไม่โทร — Admin เท่านั้น (4 ธ.ค. 2569) */
  const [boxManagerOpen, setBoxManagerOpen] = useState(false);
  const loadNoCallReasons = useCallback(() => {
    void fetchNoCallReasons()
      .then(setNoCallReasons)
      .catch(() => setNoCallReasons([]));
  }, []);
  useEffect(() => {
    loadNoCallReasons();
  }, [loadNoCallReasons]);
  const noCallChipsOf = (counts: Record<string, number>) =>
    ownBoxReasons(noCallReasons)
      .filter((r) => r.active || (counts[noCallViewOf(r.id)] ?? 0) > 0)
      .map((r) => ({ id: noCallViewOf(r.id), label: r.label }));
  const [noCallBusy, setNoCallBusy] = useState(false);
  const pickNoCall = async (reasonId: number | null, ids: string[]) => {
    if (noCallBusy) return;
    setNoCallBusy(true);
    try {
      const out = await setApplicationNoCall(ids, reasonId);
      const label = noCallReasons.find((r) => r.id === reasonId)?.label;
      say(
        [
          reasonId === null ? `ยกเลิกไม่โทร ${out.done} คน — กลับกล่องเดิม` : `ไม่โทร ${out.done} คน · ${label ?? ''}`.trim(),
          out.cancelledCalls > 0 ? `ยกเลิกสาย AI ที่ค้าง ${out.cancelledCalls} สาย` : null,
          out.skipped > 0 ? `ข้าม ${out.skipped} คน (นอกแผนก หรือคนอื่นเก็บไว้)` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      );
      setSelectedIds([]);
      load();
    } catch (e) {
      say(friendlyErrorText(e, 'บันทึกไม่โทรไม่สำเร็จ'));
    } finally {
      setNoCallBusy(false);
    }
  };

  const setListView = (next: RmListView | NoCallView) => setListViews([next]);
  const setListViews = (next: Array<RmListView | NoCallView>) => {
    const params = new URLSearchParams(searchParams);
    if (next.length === 1 && next[0] === RM_LIST_VIEW_DEFAULT) params.delete('list');
    else params.set('list', next.join(','));
    setSearchParams(params);
    setSelectedIds([]);
    setPage(1);
  };

  /**
   * การติดต่อตารางเดียว (เจ้าของ 11 พ.ย. 2569 "ไม่ต้องมีหน้าการติดต่อ 2 ที่" → "ทำเลย") — คนที่ฉันเก็บจากจับคู่งาน
   * อยู่บนสุดของตาราง ป้าย "จับคู่งาน" · ชิปชุดเดียวกันนับรวมสองทาง · มุมมองทุกคน/Lead/ยกเลิก ไม่มีแถวนี้
   * (เส้นจับคู่งานคืนเฉพาะของฉัน)
   */
  const matchVisible = !bucket && tab === 'contact' && !leadView && !cancelledView && !everyoneContact;
  const matchContacts = useSelectionContacts(matchVisible, refreshKey);
  const matchKeyed = useMemo(
    () => (matchVisible ? (matchContacts.rows ?? []).filter((r) => selectionRowMatchesKeyword(r, keyword)) : []),
    [matchVisible, matchContacts.rows, keyword],
  );
  const matchShown = useMemo(() => matchKeyed.filter((r) => isInSelectionChip(r, contactChip)), [matchKeyed, contactChip]);
  const [matchResultFor, setMatchResultFor] = useState<SelectionContactRow | null>(null);
  const [matchAiFor, setMatchAiFor] = useState<SelectionContactRow | null>(null);

  /** เลขบนชิปการติดต่อ — นับจากชุดเดียวกับตาราง (ก่อนกดชิป) · รวมคนจากจับคู่งาน */
  const contactChipCounts = useMemo(() => {
    const out = {} as Record<ContactChip, number>;
    for (const c of CONTACT_CHIPS) {
      const own = specialBase ? filtered.filter((r) => isInContactChip(r, c.id)).length : paged ? (paged.contactChipCounts[c.id] ?? 0) : model.contactChipCounts[c.id];
      out[c.id] = own + matchKeyed.filter((r) => isInSelectionChip(r, c.id)).length;
    }
    return out;
  }, [specialBase, filtered, model.contactChipCounts, paged, matchKeyed]);

  /** ชุดที่ตารางโชว์ = `filtered` + ชิปของแท็บ (ถัง drill-down ไม่กรองต่อ — เลขต้องเท่ากล่องที่กดมา) */
  const shown = useMemo(() => {
    if (bucket) return filtered;
    if (!specialBase) return model.shown;
    if (tab === 'contact') return filtered.filter((r) => isInContactChip(r, contactChip));
    if (tab === 'appointments') {
      const byChip = filtered.filter((r) => isInAppointmentChip(r, appointmentChip));
      return placePick ? byChip.filter((r) => isInAppointmentPlace(r, placePick.ymd, placePick.key)) : byChip;
    }
    return filtered;
  }, [bucket, specialBase, model.shown, filtered, tab, contactChip, appointmentChip, placePick]);

  /** จำนวนที่ตารางโชว์ทั้งหมด (ทุกหน้า) — โหมดทีละหน้าได้จาก server (`shown` = แถวหน้านี้เท่านั้น) */
  const shownTotal = paged ? paged.total : shown.length;
  const totalPages = getTotalPages(shownTotal, pageSize);
  const currentPage = Math.min(page, totalPages);
  /**
   * ระหว่างรอชุดเต็ม (`partial`) ตารางขึ้นได้เมื่อหน้าที่ดูอยู่ครบและเรียงถูกแน่นอนเท่านั้น (เจ้าของ 2 ธ.ค. 2569 "เพิ่มชุดแรกให้หน้าแรกเต็ม 20 คน"
   * — รอบแรกกล่องสนใจขึ้น 1–18 คนที่ไม่ใช่คนบนสุดจริง แล้วแถวขยับตอนชุดเต็มมา)
   * แน่นอน = รายการเรียงตามเวลาเข้า (ไม่ใช่กล่องสนใจ/เรียงตามเข้ากล่อง · แท็บผู้สมัคร) และใบในหน้านี้ทุกใบเข้าหลังจุดตัดของชุดแรก
   * ไม่แน่ใจ = ขึ้น "กำลังโหลด" รอชุดเต็ม (ห้ามขึ้นครึ่งเดียวแล้วขยับ)
   */
  const partialPageSure = useMemo(() => {
    if (pagedMode || !partial) return true;
    if (partialCutoff === null) return false;
    if (tab !== 'candidates' || listViews.includes('interested') || enteredSort) return false;
    const need = currentPage * pageSize;
    let sure = 0;
    for (const r of shown) {
      if ((new Date(r.created_at).getTime() || 0) > partialCutoff) sure += 1;
      else break;
      if (sure >= need) return true;
    }
    return partialCutoff === Number.NEGATIVE_INFINITY;
  }, [pagedMode, partial, partialCutoff, tab, listViews, enteredSort, currentPage, pageSize, shown]);
  const pageRows = useMemo(
    // โหมดทีละหน้า: `rows` = แถวของหน้านี้จาก server (แก้ในที่ได้ เช่น จดเวลากดโทร) — ไม่ต้องหั่นซ้ำ
    () => (pagedMode ? rows : shown.slice((currentPage - 1) * pageSize, currentPage * pageSize)),
    [pagedMode, rows, shown, currentPage, pageSize],
  );

  /**
   * โหลดสถานะล็อกของแถวในหน้านี้ — server จับคู่ด้วยเบอร์ E.164 แล้วคืน map คีย์ ref
   * อ่านไม่ได้ = ทุกแถวดูเป็น "ว่าง" ซึ่งยังปลอดภัย เพราะ server เป็นคนตัดสินตอนกดจริง
   */
  useEffect(() => {
    if (pageRows.length === 0) return;
    let cancelled = false;
    void fetchCallHoldsByPhones(pageRows.map((r) => r.phone).filter(Boolean)).then((map) => {
      if (cancelled) return;
      setHoldByRef((prev) => {
        // เขียนสถานะของ "แถวในหน้านี้" ใหม่ทั้งก้อน — มีล็อก = ตั้ง · ไม่มี = ลบคีย์ออก
        // ⚠️ ห้าม merge ทางเดียว: เดิมพอคืน/หมดอายุล็อก แถวยังโชว์ 📞 + ปุ่มโทร disabled
        // ค้างจนกว่าจะ reload ทั้งหน้า (กด "รีเฟรช" ก็ไม่ช่วยเพราะ load() ไม่แตะ holdByRef)
        // · map คีย์ด้วย candidateRef ของล็อก (= application id) → map.get(row.id)
        const next = { ...prev };
        for (const row of pageRows) {
          const hold = map.get(row.id);
          if (hold) next[row.id] = hold;
          else delete next[row.id];
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [pageRows]);

  const setTab = (next: RmTab) => {
    // ⚠️ ต่อยอดจาก params เดิมเสมอ — ?view= ของบอร์ดต้องรอด ไม่งั้นสลับแท็บแล้วเด้งกลับกล่องงาน
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params);
    // ล้างที่ติ๊กไว้ตอนสลับแท็บ — ปุ่ม action คนละชุด ติ๊กค้างข้ามแท็บแล้วสับสน
    setSelectedIds([]);
    say(null);
    setPage(1);
  };

  /** ปุ่มแถวที่ยังไม่ต่อของจริง — ขึ้นข้อความ ดีกว่ากดแล้วเงียบ */
  const todo = (what: string) => say(`${what} — ยังไม่ได้ต่อกับระบบจริง`);

  /**
   * "เก็บไปโทรเอง" — ปุ่มเดียวที่รวม claim + ล็อกเบอร์ (เจ้าของเคาะ 22 ส.ค. 2569)
   *
   * 🔴 ยิงเส้นเดียว `/api/application-call-choice` ให้ **server ทำทั้งสองอย่างในคำสั่งเดียว**
   * ห้ามให้หน้าเว็บยิงสองเส้นเอง: เดิมทำแบบนั้นแล้วมีสภาพครึ่ง ๆ (จองใบได้แต่เบอร์ไม่ถูกล็อก
   * = AI โทรทับ) โดยที่คนกดไม่รู้ · ตอนนี้ server รายงาน skipped กลับมาให้อ่านได้ทุกใบ
   */
  const keepForSelf = async (ids: string[]) => {
    if (ids.length === 0) return;
    say(null);
    try {
      // แท็บ Scrap: คนที่ยังไม่มีใบ สร้างใบก่อน แล้วเก็บด้วยเส้นเดียวกับผู้สมัคร (25 พ.ย. 2569)
      const resolved = scrapMode ? await resolveScrapApplicationIds(ids) : { ids, notes: [] as string[], skipped: [] as Array<{ name: string; reason: string }> };
      if (resolved.ids.length === 0) {
        say([resolved.skipped.length > 0 ? summarizeCallChoice({ choice: 'manual', done: 0, skipped: resolved.skipped }) : '', ...resolved.notes].filter(Boolean).join('\n') || 'ไม่มีรายชื่อที่เก็บได้');
        load();
        return;
      }
      const outcome = await chooseApplicationCall(resolved.ids, 'manual');
      say([summarizeCallChoice({ ...outcome, skipped: [...outcome.skipped, ...resolved.skipped] }), ...resolved.notes].join('\n'), tab !== 'contact');
      load(); // ใบย้ายแท็บ (claimed_by_me) + ป้ายล็อกเปลี่ยน ต้องเห็นทันที
    } catch (e) {
      say(friendlyErrorText(e, 'เก็บไปโทรเองไม่สำเร็จ'));
    }
  };

  /**
   * "ส่ง AI โทร" — ยิงสายจริง จึงต้องผ่าน popup ยืนยันรายชื่อทุกครั้ง (กติกาเจ้าของ)
   * เก็บ id ที่รอยืนยันไว้ก่อน แล้วยิงตอนกดยืนยันในป๊อป
   */
  const [aiConfirmIds, setAiConfirmIds] = useState<string[] | null>(null);
  const [aiSending, setAiSending] = useState(false);
  /**
   * ใบขอที่เลือกให้ใบที่ยังไม่ผูก (รายชื่อ iRecruit · นำเข้าไม่ผูกงาน — เจ้าของ 15 ต.ค. 2569)
   * AI โทรได้เฉพาะใบที่มีใบขอ ⇒ ต้องเลือกก่อนถึงกดส่งได้ · ใบที่ผูกอยู่แล้วไม่ถูกย้าย (server เช็คอีกชั้น)
   */
  const [bindJobId, setBindJobId] = useState('');
  /**
   * คนที่ติ๊กมาจากกล่องที่ส่ง AI ไม่ได้ (26 พ.ย. 2569 · `aiSendBlockedReasonOf`) — ไม่เข้าป๊อปยืนยัน ส่งเฉพาะคนที่ส่งได้
   * แล้วบอกในผลว่าข้ามใครเพราะอะไร (ทำไม่ได้ต้องเห็น)
   */
  const [aiPreSkipped, setAiPreSkipped] = useState<Array<{ name: string; reason: string }>>([]);
  /** หาแถวจาก id — แถวบนจอก่อน · โหมดทีละหน้ารวมแถวที่เคยเห็นในหน้าก่อน (ติ๊กข้ามหน้า) */
  const rowOf = (id: string): PublicApplication | undefined => workRows.find((r) => r.id === id) ?? seenRows.current.get(id);
  /** ส่งออก Excel = ทุกคนที่กรองอยู่ (ไม่ใช่แค่หน้านี้) — โหมดทีละหน้าขอครบจาก server ตอนกด */
  const exportShown = async () => {
    try {
      const all = pagedMode
        ? (
            await fetchRmPage({ state: listState, page: 1, size: pageSize, rev: pageRev, leadView, cancelledView, everyoneAppointments, everyoneContact, all: true })
          ).rows
        : shown;
      downloadApplicantExport(all, { recruiterOf });
    } catch (e) {
      say(friendlyErrorText(e, 'ส่งออกไม่สำเร็จ'));
    }
  };
  const askSendAi = (ids: string[]) => {
    if (ids.length === 0) return;
    say(null);
    const pre: Array<{ name: string; reason: string }> = [];
    const ok: string[] = [];
    for (const id of ids) {
      const row = rowOf(id);
      // แท็บ Scrap: คนที่ยังไม่มีใบในกล่องที่ส่งไม่ได้ (สมัครงานอื่นใน 14 วัน ฯลฯ) ข้ามก่อนส่ง — ไม่ไปให้ server ข้ามทีหลัง
      const scrapView = scrapMode ? scrapById.get(id)?.view : undefined;
      const scrapWhy = scrapView && isScrapListView(scrapView) ? (SCRAP_AI_SEND_BLOCKED[scrapView] ?? null) : null;
      const why = scrapWhy ?? (row ? aiSendBlockedReasonOf(row) : null);
      if (row && why) pre.push({ name: row.full_name, reason: why });
      else ok.push(id);
    }
    if (ok.length === 0) {
      say(summarizeCallChoice({ choice: 'ai', done: 0, skipped: pre }));
      return;
    }
    setAiPreSkipped(pre);
    setBindJobId('');
    setAiConfirmIds(ok);
  };
  const confirmSendAi = async () => {
    if (!aiConfirmIds || aiSending) return;
    setAiSending(true);
    try {
      const bindJob = aiUnbound.length > 0 ? (jobs ?? []).find((j) => j.id === bindJobId) : undefined;
      // แท็บ Scrap: คนที่ยังไม่มีใบ สร้างใบก่อน (บท AI "เห็นประวัติบนเว็บ …") แล้วส่งด้วยเส้นเดียวกับผู้สมัคร
      const resolved = scrapMode ? await resolveScrapApplicationIds(aiConfirmIds) : { ids: aiConfirmIds, notes: [] as string[], skipped: [] as Array<{ name: string; reason: string }> };
      if (resolved.ids.length === 0) {
        const pre = [...aiPreSkipped, ...resolved.skipped];
        say([...(pre.length > 0 ? [summarizeCallChoice({ choice: 'ai', done: 0, skipped: pre })] : []), ...resolved.notes].join('\n') || 'ไม่มีรายชื่อที่ส่งได้');
        setAiConfirmIds(null);
        setSelectedIds([]);
        load();
        return;
      }
      const outcome: CallChoiceOutcome = await chooseApplicationCall(
        resolved.ids,
        'ai',
        aiUnbound.length > 0 && bindJobId === GREET_OPTION
          ? 'greet'
          : bindJob
            ? { id: bindJob.id, title: publicJobPositionLabel(bindJob), unitName: bindJob.unit_name }
            : null,
      );
      say([summarizeCallChoice({ ...outcome, skipped: [...aiPreSkipped, ...resolved.skipped, ...outcome.skipped] }), ...resolved.notes].join('\n'));
      setAiConfirmIds(null);
      setSelectedIds([]);
      load();
    } catch (e) {
      say(friendlyErrorText(e, 'ส่ง AI โทรไม่สำเร็จ'));
      setAiConfirmIds(null);
    } finally {
      setAiSending(false);
    }
  };
  /** ชื่อของ id ที่รอยืนยัน — ป๊อปต้องโชว์ชื่อจริง ไม่ใช่แค่จำนวน */
  const aiConfirmNames = useMemo(
    () =>
      (aiConfirmIds ?? [])
        .map((id) => rowOf(id)?.full_name)
        .filter((n): n is string => Boolean(n)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rowOf อ่าน workRows + แถวที่เคยเห็น
    [aiConfirmIds, workRows],
  );
  /**
   * ใบที่ต้องเลือกใบขอก่อนส่ง AI = ยังไม่ผูก หรือ **ใบขอปิดแล้ว** (19 ต.ค. 2569 · คนกรอกลิงก์ของใบที่ปิดไปเป็นเดือน)
   * ใบปิด = ไม่อยู่ในใบขอที่ยังเปิดของกล่องงาน (โหลดไม่ขึ้น = ไม่เดา) · server เช็กกับ ERP อีกชั้นก่อนย้ายใบ
   */
  const openJobIds = useMemo(
    () => (jobs && jobs.length > 0 ? new Set(jobs.filter((j) => j.status !== 'closed').map((j) => j.id)) : null),
    [jobs],
  );
  const aiUnbound = useMemo(
    () =>
      (aiConfirmIds ?? [])
        .map((id) => rowOf(id))
        .filter((r): r is PublicApplication => Boolean(r))
        .filter((r) => !r.job_id?.trim() || (openJobIds !== null && !openJobIds.has(r.job_id.trim()))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rowOf อ่าน workRows + แถวที่เคยเห็น
    [aiConfirmIds, workRows, openJobIds],
  );
  const bindGroups = useMemo(() => {
    if (aiUnbound.length === 0) return [];
    // จังหวัด/งานที่บอก AI ในสายทักทาย (ถ้ามี) ใช้เรียงก่อนค่าในใบ — ใบไม่ถูกแก้ แต่ของที่เพิ่งบอกใหม่กว่า
    const { both, province, others } = bindJobOptions(
      jobs ?? [],
      aiUnbound.map((r) => ({
        province: r.ai_heard?.province ?? r.province,
        position_interest: r.ai_heard?.job ?? r.position_interest,
      })),
    );
    return [
      // บททักทายทั่วไป (15 ต.ค. 2569) — ยังไม่รู้จะผูกใบขอไหน
      { heading: 'ยังไม่รู้ใบขอ', options: [{ value: GREET_OPTION, label: 'ให้ AI ทักทายถามก่อน ไม่ระบุงาน', keywords: 'ทักทาย' }] },
      { heading: 'ตรงจังหวัดและตำแหน่ง', options: both },
      { heading: 'ตรงจังหวัด', options: province },
      { heading: 'ใบขออื่น', options: others },
    ].filter((g) => g.options.length > 0);
  }, [aiUnbound, jobs]);

  const onScrapVirtualAction = (action: RmRowAction, row: PublicApplication) => {
    switch (action) {
      case 'ai':
        askSendAi([row.id]);
        return;
      case 'call':
        void keepForSelf([row.id]);
        return;
      case 'bookmark':
        say(null);
        void resolveScrapApplicationIds([row.id], 'to_contact')
          .then((r) => {
            say(
              r.ids.length > 0 ? `เก็บ ${row.full_name} เข้า Lead แล้ว` : [...r.skipped.map((x) => `${x.name}: ${x.reason}`), ...r.notes].join(' · ') || 'เก็บเข้า Lead ไม่สำเร็จ',
              r.ids.length > 0,
            );
            load();
          })
          .catch((e: unknown) => say(friendlyErrorText(e, 'เก็บเข้า Lead ไม่สำเร็จ')));
        return;
      default:
        // ดูรายละเอียด (26 พ.ย. 2569 "กดดูรายละเอียดได้ไปเลย") — ป๊อปอ่านอย่างเดียว ไม่สร้างใบ
        say(null);
        setScrapDetailId(row.id);
    }
  };

  const onRowAction = (action: RmRowAction, row: PublicApplication) => {
    /**
     * แท็บ Scrap: คนที่ยังไม่มีใบ (ใบเสมือน) — ปุ่มเดียวกับผู้สมัคร แต่สร้างใบก่อนตอนกด (ไม่สร้างตอนเปิดดู)
     * ประวัติ/ผลโทรยังไม่มีจนกว่าจะส่ง AI หรือเก็บไปโทรเอง
     */
    if (scrapMode && isScrapVirtualId(row.id)) {
      onScrapVirtualAction(action, row);
      return;
    }
    if (action === 'docs') {
      setDocsApp(row);
      return;
    }
    // เพิ่มผู้สมัครเข้า iRecruit — ปุ่มกดไม่ได้จนกว่า iRecruit มีเส้นรับข้อมูล (กันไว้อีกชั้น ไม่ให้ตกไป "ยังไม่ได้ต่อ")
    if (action === 'irecruit') {
      say(IRECRUIT_ADD_PENDING_REASON);
      return;
    }
    // ไม่โทรทีละแถว (26 พ.ย. 2569) — ใบที่กดไว้แล้ว = ยกเลิกไม่โทร (กลับกล่องเดิม)
    // เลือกเหตุผลผ่านเมนูบนปุ่มแล้ว (27 พ.ย. 2569 · `onNoCallPick`) — ทางนี้เหลือแค่ยกเลิก หรือแถวที่ยังเลือกไม่ได้
    if (action === 'nocall') {
      if (row.no_call_reason_id != null) void pickNoCall(null, [row.id]);
      else if (isScrapVirtualId(row.id)) say('คนที่ยังไม่มีใบสมัคร กดส่ง AI โทรหรือเก็บไปโทรเองก่อน');
      else say('ยังโหลดเหตุผลไม่ได้ ลองรีเฟรชหน้า');
      return;
    }
    // ส่ง AI โทรทีละแถว (4 ต.ค. 2569) — ผ่านป๊อปยืนยันรายชื่อเหมือนปุ่มรวม (ยิงสายจริง)
    if (action === 'ai') {
      askSendAi([row.id]);
      return;
    }
    // กู้คืนใบที่ยกเลิกข้อมูล (135) — กลับเข้ารายชื่อหลักตามเดิม
    if (action === 'restore') {
      say(null);
      void setApplicationCancelled(row.id, false)
        .then(() => {
          say(`กู้คืน ${row.full_name} เข้ารายชื่อหลักแล้ว`);
          load();
        })
        .catch((e: unknown) => say(friendlyErrorText(e, 'กู้คืนไม่สำเร็จ')));
      return;
    }
    /**
     * "เก็บเข้า Lead" บนแถวผู้สมัคร — 🔴 เดิมไม่เคยต่อ (ตกไปที่ todo "ยังไม่ได้ต่อกับระบบจริง") · QA 5 ต.ค. 2569
     * ปุ่มเก็บ Lead บนแถวเครื่องมือถูกถอดเช้าวันเดียวกัน ⇒ ไม่เหลือทางเก็บ Lead · ตอนนี้ยิงเส้นเดียวกับป๊อปรายชื่อของใบงาน
     * เก็บแล้วชื่อไปแท็บการติดต่อ (Lead ของฉัน) + ข้อความมีปุ่มพาไป
     */
    if (action === 'bookmark') {
      say(null);
      void setJobApplicationLead(row.id, true)
        .then(() => {
          say(`เก็บ ${row.full_name} เข้า Lead แล้ว`, true);
          load();
        })
        .catch((e: unknown) => say(friendlyErrorText(e, 'เก็บเข้า Lead ไม่สำเร็จ')));
      return;
    }
    if (action === 'call') {
      // ปุ่มถูก disable ไว้แล้วถ้าจับไม่ได้ — เช็คซ้ำกันหลุดจาก keyboard/สคริปต์
      if (!canHoldApplication(row).ok || holdByRef[row.id]) return;
      void keepForSelf([row.id]);
      return;
    }
    /**
     * "กดโทร" — จดเวลาที่ยกหูโทรออก (095 · เจ้าของสั่ง 17 ส.ค. 2569 ข้อ 5)
     * อัปเดตแถวในหน้าเลยไม่ต้อง reload ทั้งลิสต์ (คนกดรัว ๆ ทีละหลายคน)
     * ⚠️ ล้มแล้วต้องบอก — ถ้าเงียบ คนจะคิดว่าจดแล้วทั้งที่ไม่ได้จด
     */
    if (action === 'dial') {
      say(null);
      // แบบ iRecruit (4 ต.ค. 2569): ยิงจดเวลาก่อน แล้วค่อยเปิดหน้าโทรของเครื่อง —
      // เปิดผ่านการคลิกลิงก์ ไม่ใช่เปลี่ยน URL หน้า (เปลี่ยนหน้าก่อน = คำขอจดเวลาอาจถูกยกเลิกเงียบ ๆ)
      const dialing = markApplicationDialed(row.id);
      const href = telHref(row.phone);
      if (href) {
        const link = document.createElement('a');
        link.href = href;
        link.click();
      }
      void dialing
        .then((r) => {
          setRows((prev) =>
            prev.map((x) =>
              x.id === row.id
                ? {
                    ...x,
                    dialed_first_at: r.dialed_first_at ?? undefined,
                    dialed_last_at: r.dialed_last_at ?? undefined,
                    dial_count: r.dial_count,
                  }
                : x,
            ),
          );
          // จดสำเร็จไม่ต้องขึ้นข้อความ (เจ้าของ 28 ต.ค. 2569 "ไม่ต้องโชว์เลย") — จดไม่สำเร็จยังบอกตามเดิม
        })
        .catch((e: unknown) => {
          say(friendlyErrorText(e, 'จดเวลาโทรไม่สำเร็จ'));
        });
      return;
    }
    /**
     * ดูรายละเอียด — 🔴 แท็บผู้สมัครเปิด **ใบประวัติ** (เจ้าของ Choice 1 ต.ค. 2569 "ใบประวัติเต็มหน้า":
     * *"กดไปก็ต้องขึ้นประวัติเข้าเลย"*) · แท็บการติดตาม/ติดตามนัดหมายยังเป็นป๊อปติดต่อ-นัดหมายเดิม (ลิสต์ข้อ 7 · 14 ส.ค. 2569)
     */
    if (action === 'view' && tab === 'candidates') {
      setProfileApp(row);
      return;
    }
    if (action === 'view' || action === 'rule') {
      setContactApp(row);
      return;
    }
    /**
     * "ลบออก" ในแท็บการติดตาม (เจ้าของสั่ง 1 ต.ค. 2569) — ส่งกลับแท็บผู้สมัครเป็นใบว่าง
     * 🔴 ยิงเส้นเดียว server ทำครบ (ปลดจอง + ถอด Lead + คืนล็อกเบอร์) — ห้ามยิงหลายเส้นเอง
     */
    if (action === 'release') {
      say(null);
      void chooseApplicationCall([row.id], 'release')
        .then((outcome) => {
          say(summarizeCallChoice(outcome));
          load(); // ใบย้ายกลับแท็บผู้สมัคร + ป้ายล็อกหาย ต้องเห็นทันที
        })
        .catch((e: unknown) => say(friendlyErrorText(e, 'ลบออกไม่สำเร็จ')));
      return;
    }
    todo(`"${RM_ROW_ACTION_LABEL[action]}" ของ ${row.full_name}`);
  };

  /** "เก็บไปโทรเอง" จากแถวที่ติ๊ก — ทำงานได้ทุกแท็บ (ปุ่มรวมของเจ้าของ 22 ส.ค. 2569) */
  const keepSelectedForSelf = async () => {
    if (selectedIds.length === 0 || holdingSelected) return;
    setHoldingSelected(true);
    try {
      await keepForSelf(pageRows.filter((r) => selectedIds.includes(r.id)).map((r) => r.id));
      setSelectedIds([]);
    } finally {
      setHoldingSelected(false);
    }
  };

  const toggleRow = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const toggleAll = () =>
    setSelectedIds((prev) =>
      pageRows.every((r) => prev.includes(r.id))
        ? prev.filter((id) => !pageRows.some((r) => r.id === id))
        : [...new Set([...prev, ...pageRows.map((r) => r.id)])],
    );

  /** ปุ่ม "จัดการกล่อง" ข้างตัวเลือกกล่อง — Admin เท่านั้น (เจ้าของ 4 ธ.ค. 2569 "เพิ่มผ่าน Ui นะแต่คนที่เพิ่มได้มีแค่ Admin") */
  const boxManagerButton =
    user?.role === 'admin' ? (
      <Button type="button" variant="outline" size="xs" onClick={() => setBoxManagerOpen(true)} data-testid="nocall-box-manage">
        <Settings2 aria-hidden />
        จัดการกล่อง
      </Button>
    ) : null;

  return (
    <div>
      {/* แถบแท็บย่อย — โผล่เฉพาะโหมดไม่ถูกคุมจากข้างนอก (ตอนนี้บอร์ดคุมด้วย ?view= แล้ว
          แถบนี้จึงไม่ขึ้นบนบอร์ด — คงไว้เผื่อ RmWorkspace ถูกใช้เดี่ยว ๆ ที่อื่น) */}
      {/* ⚠️ ป้าย "ข้อมูลผู้สมัคร · N รายการ" ถูกเอาออก (เจ้าของสั่ง 14 ส.ค. 2569) —
          ซ้ำกับ tab bar ระดับบอร์ดที่มีชื่อแท็บ+จำนวนอยู่แล้ว · เหลือแค่ปุ่มรีเฟรช */}
      {/* คุมจากข้างนอก (บอร์ด) = ปุ่มรีเฟรชอยู่แถวหัวหน้าแล้ว (4 ต.ค. 2569) — ไม่มีแถวนี้ */}
      {controlledTab ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {/* แถบกระจก (เจ้าของ 19 ต.ค. 2569 "เปลี่ยนเป็นกระจกทั้งหมด") — เดิมขีดเส้นใต้ */}
          <div className={cn(glassTabsListClass, 'h-auto flex-wrap justify-start rounded-2xl')} role="tablist">
        <GlassTabIndicator />
          {RM_TABS.map((t) => {
            const active = t === tab;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-current={active ? 'page' : undefined}
                className={glassTabClass(active)}
              >
                {RM_TAB_LABEL[t]}
                <span className={cn('ml-1.5 text-xs tabular-nums', active ? '' : DASH.muted)}>
                  {countsLoading ? '…' : loadError ? '—' : tabCounts[t].toLocaleString('th-TH')}
                </span>
              </button>
            );
          })}
          </div>
        </div>
      )}

      {/* แท็บย่อย 3 อันของ "รายชื่อผู้สมัคร" (เจ้าของสั่ง 13 ส.ค. 2569)
          แบ่งด้วย **ผลโทร** ไม่ใช่สถานะใบสมัคร · เห็นครบทั้ง 3 เสมอแม้ยอดเป็น 0
          (0 คือคำตอบ ไม่ใช่ช่องว่าง) · โผล่เฉพาะแท็บนี้ — แท็บอื่นมีความหมายของตัวเอง */}
      {/* แบบ C (เจ้าของเคาะ 5 ต.ค. 2569 · ทุกแท็บ): หัวแต่ละแท็บ = แถวชิปกรองมีตัวเลข ไม่มีกล่องตัวเลขใหญ่
          · ผู้สมัคร = มุมมองย่อย 3 อัน (URL ?list=) · การติดต่อ = ยังไม่โทร/โทรแล้ว · ติดตามนัดหมาย = มา/ไม่มา/รอผล
          · โหมด drill-down (?bucket=) ไม่มีชิป — เลขต้องเท่ากล่องที่กดมา */}
      {/* ตัวเลขรายวัน พับได้ (เจ้าของสั่ง 15 ต.ค. 2569 · Choice "พับได้บนแท็บผู้สมัคร") — เหนือแถวชิปมุมมอง */}
      {scrapMode ? (
        <div className="mt-4 flex flex-wrap items-center gap-2" data-testid="scrap-chips">
          {boxManagerButton}
          <FilterChipsDropdown
            ariaLabel="มุมมอง Scrap"
            value={scrapView}
            onChange={(v) => setScrapParam('list', v === 'all' ? null : v)}
            chips={SCRAP_LIST_VIEWS.flatMap((v) => {
              const countOf = (k: string) => (countsLoading ? null : loadError ? ('unknown' as const) : (scrapViewCounts[k] ?? 0));
              const chip = { id: v as ScrapListView | NoCallView, label: SCRAP_LIST_VIEW_LABEL[v], count: countOf(v) };
              return v === 'declined' ? [...noCallChipsOf(scrapViewCounts).map((c) => ({ ...c, count: countOf(c.id) })), chip] : [chip];
            })}
          />
          <FilterChipsDropdown<ScrapResult | 'all'>
            ariaLabel="ผลประเมินของ So Scraping"
            value={scrapResult ?? 'all'}
            onChange={(v) => setScrapParam(SCRAP_RESULT_PARAM, v === 'all' ? null : v)}
            chips={[
              { id: 'all' as const, label: 'ทุกผลประเมิน', count: countsLoading ? null : loadError ? 'unknown' : scrapResultCounts.all },
              ...SCRAP_RESULT_ORDER.map((k) => ({
                id: k,
                label: SCRAP_RESULT_LABEL[k],
                count: countsLoading ? null : loadError ? ('unknown' as const) : scrapResultCounts[k],
              })),
            ]}
          />
        </div>
      ) : !bucket && tab === 'candidates' ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {boxManagerButton}
          {/* 19 ต.ค. 2569 เจ้าของ "ทำเป็น Dropdown" — 11 ชิปล้น 2 แถว ⇒ ปุ่มเดียวกางดูครบพร้อมเลข */}
          <FilterChipsDropdown
            ariaLabel="มุมมองผู้สมัคร"
            value={listView}
            onChange={setListView}
            values={listViews}
            onChangeMany={setListViews}
            allId={'all' as RmListView | NoCallView}
            chips={RM_LIST_VIEWS_SHOWN.flatMap((v) => {
              // โหลดล้ม = ยังไม่รู้เลข (null = "—") ไม่ใช่ 0 (QA 5 ต.ค. 2569)
              const countOf = (k: string) => (countsLoading ? null : loadError ? ('unknown' as const) : (listViewCounts[k] ?? 0));
              const chip = { id: v as RmListView | NoCallView, label: RM_LIST_VIEW_LABEL[v], count: countOf(v) };
              // กล่องของเหตุผล "ไม่โทร" ต่อท้ายกลุ่มติดเรื่อง ก่อนไม่สนใจ (26 พ.ย. 2569)
              return v === 'declined' ? [...noCallChipsOf(listViewCounts).map((c) => ({ ...c, count: countOf(c.id) })), chip] : [chip];
            })}
          />
        </div>
      ) : null}
      {!bucket && tab === 'contact' ? (
        <div className="mt-4 space-y-2">
          {/* กล่องเลข 5 กล่อง + สมการ (แบบร่างรอบ 4 · เจ้าของ "ทำเลย" 23 พ.ย. 2569) — แทนชิปกรองเดิม ข้อมูลชุดเดียวกัน */}
          <RmKpiStrip
            testId="contact-kpi"
            ariaLabel="กรองการติดต่อ"
            value={contactChip}
            onChange={(next) => {
              setContactChip(next);
              setPage(1);
              setSelectedIds([]);
            }}
            items={CONTACT_CHIPS.map((c) => ({
              ...c,
              tone: CONTACT_KPI_TONE[c.id],
              count: countsLoading ? null : loadError ? 'unknown' : contactChipCounts[c.id],
            }))}
            equation={loading || loadError ? null : contactEquation(contactChipCounts)}
          />
        <div className="flex flex-wrap items-center gap-2">
          {/* ของฉัน / ทุกคน (เจ้าของ 10 พ.ย. 2569 "ใครเก็บไปแล้วยังไม่โทรบ้าง") — แบบเดียวกับแท็บติดตามนัดหมาย · มุมมอง Lead/ยกเลิกไม่มีปุ่มนี้ */}
          {canSeeEveryoneContact && !leadView && !cancelledView ? (
            <ToggleGroup
              type="single"
              size="xs"
              variant="outline"
              value={contactScope}
              onValueChange={(v) => {
                if (!isRmAppointmentScope(v)) return;
                setContactScope(v);
                try {
                  window.localStorage.setItem(CONTACT_SCOPE_KEY, v);
                } catch {
                  /* จำไม่ได้ = ครั้งหน้ากลับค่าเริ่ม */
                }
                setPage(1);
                setSelectedIds([]);
                say(null);
              }}
              aria-label="การติดต่อของใคร"
              data-testid="contact-scope"
            >
              {RM_APPOINTMENT_SCOPES.map((s) => (
                <ToggleGroupItem key={s} value={s}>
                  {RM_APPOINTMENT_SCOPE_LABEL[s]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
        </div>
        </div>
      ) : null}
      {!bucket && tab === 'appointments' ? (
        <div className="mt-4 space-y-2">
          {/* กล่องเลข 5 กล่อง + สมการ นัดทั้งหมด = รอผล + มา + ไม่มา (แบบร่างรอบ 4 · 23 พ.ย. 2569) · ชิปรองอยู่แถวล่าง */}
          <RmKpiStrip
            testId="appointment-kpi"
            ariaLabel="กรองผลนัด"
            value={appointmentChip}
            onChange={(next) => {
              setAppointmentChip(next);
              setPage(1);
              setSelectedIds([]);
            }}
            items={APPOINTMENT_KPI_IDS.map((id) => ({
              id,
              label: APPOINTMENT_CHIPS.find((c) => c.id === id)?.label ?? id,
              tone: APPOINTMENT_KPI_TONE[id],
              count: countsLoading ? null : loadError ? 'unknown' : appointmentChipCount(appointmentBoard, id),
            }))}
            equation={loading || loadError ? null : appointmentEquation(appointmentBoard)}
          />
        <div className="flex flex-wrap items-center gap-2">
          {/* ของฉัน / ทุกคน (QA รอบ 2 ข้อ 4 · Choice 10 ต.ค. 2569) — supervisor ขึ้นไปเท่านั้น · ToggleGroup ของ shadcn
              ขนาด xs เท่าชิปข้าง ๆ · มุมมอง Lead/ยกเลิก มีเงื่อนไขของตัวเอง ไม่มีปุ่มนี้ */}
          {canSeeEveryoneAppointments(user?.role) && !leadView && !cancelledView ? (
            <ToggleGroup
              type="single"
              size="xs"
              variant="outline"
              value={appointmentScope}
              /* กดซ้ำตัวเดิม Radix ส่งค่าว่างมา — ถือว่าไม่เปลี่ยน */
              onValueChange={(v) => {
                if (!isRmAppointmentScope(v)) return;
                setAppointmentScope(v);
                setPage(1);
                setSelectedIds([]);
                say(null);
              }}
              aria-label="นัดของใคร"
            >
              {RM_APPOINTMENT_SCOPES.map((s) => (
                <ToggleGroupItem key={s} value={s}>
                  {RM_APPOINTMENT_SCOPE_LABEL[s]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          <FilterChips
            ariaLabel="กรองผลนัด"
            value={appointmentChip}
            onChange={(next) => {
              setAppointmentChip(next);
              setPage(1);
              setSelectedIds([]);
            }}
            chips={APPOINTMENT_CHIPS.filter((c) => !APPOINTMENT_KPI_IDS.includes(c.id)).map((c) => ({
              id: c.id,
              label: c.label,
              // โหลดล้ม = "—" เหมือนแท็บอื่น (QA 17 ต.ค. 2569: เดิมขึ้น 0)
              count: countsLoading ? null : loadError ? 'unknown' : appointmentChipCount(appointmentBoard, c.id),
            }))}
          />
          {/* ตารางรายวัน (ข้อ 12 · 20 ส.ค. 2569) ยังอยู่ — กางจากปุ่มนี้แทนการวางค้างไว้หัวแท็บ */}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setShowAppointmentDays((v) => !v)}
            aria-expanded={showAppointmentDays}
          >
            <CalendarDays aria-hidden /> รายวัน
            <ChevronDown className={cn('transition-transform', showAppointmentDays && 'rotate-180')} aria-hidden />
          </Button>
        </div>
        </div>
      ) : null}

      {/* 🔴 แผงตัวกรองด้านข้าง — **กลับมาแล้วในหน้าตาแบบ iRecruit** (เจ้าของเคาะแบบร่าง 27 ก.ย. 2569:
          "เอาตามร่างเลย") · ของเดิมที่ถูกสั่งถอด 17 ส.ค. ("เอาออกจากทุกหน้าไปเลย") เป็นแถบซ้อนกันหลายชุด
          รอบนี้เป็นคำสั่งใหม่ (แจ้งเจ้าของแล้ว) · พับเก็บเปิดทีละหัวข้อ · หัวข้อไหนข้อมูลว่างซ่อนเอง */}

      {/* ตัวกรองวันที่สมัคร (เจ้าของสั่ง 22 ส.ค. 2569) — ใช้ปฏิทินตัวเดียวกับหน้า Dashboard
          ⚠️ ไม่โผล่ในโหมด drill-down (?bucket=) เพราะ server กรองมาแล้ว
          ถ้าให้กรองซ้ำที่นี่ เลขจะไม่ตรงกับกล่องที่กดมา */}
      {/* 🔴 **แถบกรองด้านซ้ายแบบ iRecruit** (เจ้าของสั่ง 28 ก.ย. 2569: *"หน้าอื่นๆพวก รายชื่อผู้สมัคร
          การโทรของฉัน ฯลฯ ทำแบบ Irecruit เลย"* → Choice "แถบกรองซ้ายตามแบบร่างที่เคาะไว้")
          · จอ sm (640px) ขึ้นไป = ปุ่มไอคอน + แผงลอยทับตาราง (`FilterPopoverPanel` · 25 พ.ย. 2569) · จอมือถือ = ปุ่มไอคอนเปิดแผง (แถวนี้)
          · 30 ก.ย. 2569 ย้ายจาก xl ลงมา sm — เจ้าของดูในจอกว้าง ~750px เลยไม่เคยเห็นแถบข้างรายชื่อ ·
            ค่าตั้งต้นพับ (ตารางได้เต็มกว้าง) · กางแล้วตารางเลื่อนข้างในได้ ชื่ออยู่คอลัมน์ซ้ายสุดจึงยังเห็น
          · แท็บกล่องงานยังเป็นปุ่มเดียว (แบบ A) — เจ้าของ: "หน้ากล่องงาน … เป็นช่องๆแบบเดิม"
          · วันที่สมัครเป็นหัวข้อหนึ่งในแถบ · โหมด drill-down (?bucket=) ไม่มีแถบกรอง (เลขต้องเท่ากล่องที่กดมา) */}
      {!bucket ? (
        /* จอมือถือ = ปุ่มไอคอนเปิดแผง · จอ sm ขึ้นไป = แถวนี้ซ่อน (ปุ่มไอคอนกางแถบอยู่ข้างรายชื่อ
           · หัวแถบมีปุ่มล้าง/ผลลัพธ์ของตัวเองแล้ว) */
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:hidden">
          <FilterSheetButton
            facets={applicantFacets}
            primary={applicantPrimaryFacets(tab)}
            attach={APPLICANT_FACET_ATTACH}
            onToggle={toggleApplicantFacet}
            sections={applicantPanelSections}
            onClear={clearApplicantPanel}
            resultText={`เหลือ ${filteredCount.toLocaleString('th-TH')} รายชื่อ`}
          />
          {panelSelected > 0 ? (
            <>
              <Button type="button" variant="outline" size="xs" onClick={clearApplicantPanel}>
                <RotateCcw aria-hidden /> ล้าง
              </Button>
              <span className={cn('text-xs', DASH.sub)}>
                เหลือ {filteredCount.toLocaleString('th-TH')} รายชื่อ
              </span>
            </>
          ) : null}
        </div>
      ) : null}
      {/* แถบ "กำลังดู: … — N คนข้างล่าง" ถูกถอด 27 ก.ย. 2569 (Clean — ไม่มีประโยคอธิบาย) */}
      {/* จอ sm ขึ้นไป: ปุ่มไอคอนข้างรายชื่อ · กด = แผงลอยทับตาราง (`FilterPopoverPanel` · 25 พ.ย. 2569) ตารางเต็มกว้างเสมอ */}
      <div className={cn('mt-5', !bucket && 'sm:flex sm:items-start sm:gap-3')}>
        {!bucket ? (
          <FilterPopoverPanel
            open={filterOpen}
            onOpenChange={setFilterOpen}
            facets={applicantFacets}
            primary={applicantPrimaryFacets(tab)}
            attach={APPLICANT_FACET_ATTACH}
            onToggle={toggleApplicantFacet}
            sections={applicantPanelSections}
            onClear={clearApplicantPanel}
            resultText={`เหลือ ${filteredCount.toLocaleString('th-TH')} รายชื่อ`}
          />
        ) : null}
        <div className="min-w-0 flex-1 space-y-4">
          {/* ⚠️ RmToolbar (ช่องทาง/สร้างลิงก์/เหตุผล) ถูกเอาออก (เจ้าของสั่ง 14 ส.ค. 2569:
              "กล่องช่องทาง ฯลฯ มีแค่หน้ากล่องงาน") — เครื่องมือพวกนี้เหลือที่ RecruitBoardTools
              บนกล่องงาน (view=board) เท่านั้น · เหลือแค่ค้นหา + เพิ่มผู้สมัคร + Lead */}
          {/* แบบ C (5 ต.ค. 2569): แถวปุ่มลอย ไม่มีกล่องครอบ · ปุ่มต่อแท็บตามที่เจ้าของสั่ง (ดูหัวไฟล์ RmSearchBar) */}
          <RmSearchBar
            hideSearch={searchInHeader}
            keyword={keyword}
            onKeywordChange={(v) => {
              setKeyword(v);
              setPage(1);
            }}
            onSearch={() => setPage(1)}
            selectedCount={selectedIds.length}
            /* เพิ่มข้อมูลผู้สมัคร + นำเข้า Excel + รายงาน มีแค่แท็บผู้สมัคร (เจ้าของสั่ง 4–5 ต.ค. 2569) */
            onAddApplicant={tab === 'candidates' && !scrapMode ? () => setAddOpen(true) : undefined}
            onImportApplicants={tab === 'candidates' && !scrapMode && !headerActionsSlot ? () => setImportOpen(true) : undefined}
            /* "เก็บไปโทรเอง" เหลือแท็บผู้สมัครแท็บเดียว — การติดต่อ: *"ไม่ต้องมีคำว่าเก็บไปโทรเองแล้ว"* (5 ต.ค. 2569) */
            onHoldSelected={tab === 'candidates' ? () => void keepSelectedForSelf() : undefined}
            holdingSelected={holdingSelected}
            onSendAiSelected={() => askSendAi(selectedIds)}
            /* ไม่โทรหลายคนทีเดียว (เจ้าของ 2 ธ.ค. 2569 "เพิ่มไม่โทรให้หน่อย" · 26 พ.ย. เคยถอด) — เหตุผลชุดเดียวกับปุ่มในแถว */
            noCallReasons={noCallReasons.filter((x) => x.active)}
            onNoCallSelected={tab === 'candidates' ? (reasonId) => void pickNoCall(reasonId, selectedIds) : undefined}
            noCallBusy={noCallBusy}
            /* กล่องที่ส่ง AI ไม่ได้ = ปุ่มรวมกดไม่ได้ พร้อมเหตุ (26 พ.ย. 2569) */
            sendAiBlockedReason={
              tab === 'candidates' && !bucket
                ? !scrapMode && multiView
                  ? null
                  : isNoCallView(scrapMode ? scrapView : listView)
                  ? 'กดไม่โทรไว้ — ยกเลิกไม่โทรก่อนถึงส่ง AI ได้'
                  : scrapMode && isScrapListView(scrapView) && SCRAP_AI_SEND_BLOCKED[scrapView]
                  ? SCRAP_AI_SEND_BLOCKED[scrapView]!
                  : ((RM_AI_SEND_BLOCKED as Partial<Record<string, string>>)[scrapMode ? scrapView : listView] ?? null)
                : null
            }
            /* "ถอย Lead" — การติดต่อ ติ๊กแล้วโผล่ (5 ต.ค. 2569) · ย้ายกลับแท็บผู้สมัคร */
            onReleaseSelected={tab === 'contact' ? () => void releaseSelected() : undefined}
            releasing={releasing}
            onExport={tab === 'candidates' && !scrapMode && !headerActionsSlot ? () => void exportShown() : undefined}
            exportCount={shownTotal}
            /* แท็บติดตามนัดหมาย: "โหลดเป็น PDF" (4 ต.ค. 2569) · window.print + print CSS เฉพาะก้อน rm-print-area */
            onPrintPdf={tab === 'appointments' ? () => window.print() : undefined}
            printDisabled={Boolean(loadError) || loading || (pagedMode ? shownTotal : rows.length) === 0}
          />
          {/* นำเข้า Excel + รายงาน ขึ้นแถวหัวข้างปุ่มวันที่ (14 ต.ค. 2569) — หน้าตาเดียวกับปุ่มเดิมใน `RmSearchBar` */}
          {tab === 'candidates' && !scrapMode && headerActionsSlot
            ? createPortal(
                <>
                  <Button variant="secondary" size="xs" type="button" onClick={() => setImportOpen(true)} className="shrink-0">
                    <FileSpreadsheet aria-hidden /> นำเข้า Excel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void exportShown()}
                    disabled={shownTotal === 0}
                    title={shownTotal === 0 ? 'ไม่มีรายชื่อให้ส่งออก' : `ส่งออก ${shownTotal} รายชื่อที่กรองอยู่ เป็นไฟล์ Excel (.csv)`}
                    className="shrink-0"
                  >
                    <Download aria-hidden /> รายงาน
                  </Button>
                </>,
                headerActionsSlot,
              )
            : null}

          {notice ? (
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                TONE.warn.soft,
                TONE.warn.value,
              )}
            >
              <span className="whitespace-pre-line" data-testid="rm-notice">{notice}</span>
              {noticeGoContact ? (
                <Button type="button" size="xs" variant="outline" onClick={() => goToTab('contact')}>
                  ไป{RM_TAB_LABEL.contact}
                  <ChevronRight aria-hidden />
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* ปุ่มเข้า "คลังสำรอง (Lead)" / "ดูที่ยกเลิก" ถอดจากแถวเครื่องมือแล้ว (เจ้าของสั่ง 5 ต.ค. 2569 — ผู้สมัครมี 5 ปุ่ม)
              ลิงก์เก่า ?lead=1 / ?cancelled=1 ยังเปิดได้ — ต้องมีทางกลับรายชื่อหลักเสมอ */}
          {leadView || cancelledView ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('whitespace-nowrap', TONE.violet.chip)}>
                {leadView ? 'คลังสำรอง (Lead)' : 'ใบที่ยกเลิกข้อมูล'}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => (leadView ? setLeadView(false) : setCancelledView(false))}
              >
                {LEAD_VIEW_LABEL.exit}
              </Button>
            </div>
          ) : null}

          {tab === 'appointments' ? (
            <div className="space-y-2 rm-appointments-head">
              {/* วันนี้ใครนัดไปที่ไหน (เจ้าของ 21 ต.ค. 2569 · แบบ iRecruit "ติดตามนัด") — กดแถวกรองรายชื่อข้างล่าง */}
              {!bucket ? (
                <AppointmentPlacesCard
                  ymd={placeDay}
                  isToday={placeDay === todayYmd}
                  total={appointmentPlaces.total}
                  places={appointmentPlaces.places}
                  picked={placePick && placePick.ymd === placeDay ? placePick.key : null}
                  loading={loading && rows.length === 0}
                  failed={Boolean(loadError)}
                  onShiftDay={(n) => {
                    setPlaceDay((d) => shiftYmd(d, n));
                    setPlacePick(null);
                    setPage(1);
                  }}
                  onToday={() => {
                    setPlaceDay(todayYmd);
                    setPlacePick(null);
                    setPage(1);
                  }}
                  onPick={(key) => {
                    setPlacePick(key === null ? null : { ymd: placeDay, key });
                    setPage(1);
                    setSelectedIds([]);
                  }}
                  onPrint={(key) => {
                    // ปุ่ม PDF บนแถว (แบบ iRecruit) — เลือกแถวนั้นก่อน แล้วพิมพ์หลังจอวาดใบพิมพ์ใหม่
                    setPlacePick({ ymd: placeDay, key });
                    window.setTimeout(() => window.print(), 300);
                  }}
                />
              ) : null}
              {/* 🔴 ประโยคสรุป "นัดสัมภาษณ์ N คน จากทั้งหมด…" ถอดออก · ปุ่ม "โหลดเป็น PDF" ย้ายไปแถวเครื่องมือ
                  คู่กับเพิ่มข้อมูลผู้สมัคร (RmSearchBar `onPrintPdf`) — เจ้าของสั่ง 4 ต.ค. 2569 */}

              {/* ก้อน "นัด → มาไหม (ยอดทั้งระบบ · ย้ายมาจากศูนย์คุมงานสรรหา)" ถอดทั้งก้อน (เจ้าของสั่ง 4 ต.ค. 2569)
                  เหลือบอร์ดสรุปนัดข้างล่าง (นับจากรายการในหน้า) · ถัง ?bucket=overdue_no_result ยังเปิดจากลิงก์เดิมได้ */}

              {/* บอร์ดสรุปนัด (เจ้าของสั่ง 20 ส.ค. 2569 ข้อ 12: *"มีบอร์ดแสดงว่านัดทั้งหมด
                  เท่าไหร่ มาเท่าไหร่ ไม่มาเท่าไหร่"* + รายวัน) — ตรรกะที่ appointmentBoard.ts
                  · สีจาก TONE ที่เดียว · "รอผล" ต้องเห็นเป็นเลข ไม่ใช่หาย */}
              {/* กล่องตัวเลข 4 ใบ → ชิปกรองหัวแท็บ (แบบ C · 5 ต.ค. 2569) · ตารางรายวันกางจากปุ่ม "รายวัน"
                  🔴 ว่าง = แถว "ไม่มีนัด" ไม่ใช่ตารางหาย */}
              {showAppointmentDays ? (
                <div className="space-y-2">
                  <div className="overflow-x-auto rounded-xl border border-border/70">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className={cn('text-left', DASH.tableHead)}>
                          <th className="px-3 py-2 font-medium">วันนัด</th>
                          <th className="px-3 py-2 text-center font-medium">นัดทั้งหมด</th>
                          {/* รอผลมาก่อน — มือถือเห็นโดยไม่ต้องปัด (QA 18 ต.ค. 2569) */}
                          <th className="px-3 py-2 text-center font-medium">รอผล</th>
                          <th className="px-3 py-2 text-center font-medium">มา</th>
                          <th className="px-3 py-2 text-center font-medium">ไม่มา</th>
                          <th className="px-3 py-2 text-center font-medium">เลื่อนนัด</th>
                          <th className="px-3 py-2 text-center font-medium">ผ่าน</th>
                          <th className="px-3 py-2 text-center font-medium">ไม่ผ่าน</th>
                        </tr>
                      </thead>
                      <tbody>
                        {/* โหลดล้ม = ไม่โชว์เลขรอบก่อน (QA 18 ต.ค. 2569) */}
                        {loadError ? (
                          <tr className={cn('border-t', DASH.tableRow)}>
                            <td colSpan={8} className={cn('px-3 py-3 text-center', DASH.cellMuted)}>
                              โหลดไม่สำเร็จ
                            </td>
                          </tr>
                        ) : appointmentBoard.days.length === 0 ? (
                          <tr className={cn('border-t', DASH.tableRow)}>
                            <td colSpan={8} className={cn('px-3 py-3 text-center', DASH.cellMuted)}>
                              ไม่มีนัด
                            </td>
                          </tr>
                        ) : null}
                        {(loadError ? [] : appointmentBoard.days).map((d) => (
                          <tr key={d.date} className={cn('border-t', DASH.tableRow)}>
                            <td className={cn('px-3 py-2 whitespace-nowrap', DASH.cellStrong)}>
                              {formatYmdTh(d.date)}
                            </td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', DASH.cell)}>{d.total}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', DASH.cellMuted)}>{d.pending}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', TONE.success.value)}>{d.showed}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', TONE.danger.value)}>{d.noShow}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', TONE.warn.value)}>{d.rescheduled}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', TONE.success.value)}>{d.passed}</td>
                            <td className={cn('px-3 py-2 text-center tabular-nums', TONE.danger.value)}>{d.notPassed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* แท็บ "การโทรของฉัน" มี 2 ส่วนที่ **ทำงานคนละแบบ** (เจ้าของสั่ง 14 ส.ค. 2569):
              1. เก็บไปโทรเอง (call hold ผูกเบอร์ · มาจากหน้า Matching + ปุ่มโทรในแท็บนี้) — MyCallsSection
                 เจ้าของ pain: "เก็บไปโทรเองแล้วไปอยู่ไหนหาไม่เจอ" → ให้มีที่ถาวรตรงนี้
              2. เก็บไปติดต่อ (claim บนใบสมัคร) — RmTable ด้านล่าง
              ⚠️ MyCallsSection ซ่อนตัวเองเมื่อไม่มีงานโทรค้าง (holds=0) — hint จึงบอกไว้เสมอ */}
          {tab === 'contact' ? (
            <>
              {/* ป้าย "2 ส่วนที่ทำงานคนละแบบ…" ถอดออก (เจ้าของสั่ง 4 ต.ค. 2569 — ห้ามประโยคอธิบายบนจอ) */}
              {/* บอร์ดรับสมัคร = พื้นที่ของทีมสรรหา → เห็นเฉพาะงานโทรเลนสรรหา
                  (คนยังไม่สมัคร) · คนที่เก็บจากจับคู่งาน (เลนคัดสรร) อยู่ในตารางเดียวกันข้างล่าง ป้าย "จับคู่งาน"
                  (เจ้าของ 11 พ.ย. 2569 "ไม่ต้องมีหน้าการติดต่อ 2 ที่" · แทนข้อ "ไม่ปนกัน" 16 ส.ค. 2569) */}
              {/* ใบสมัครที่เก็บไปโทรเองอยู่ในตารางแล้ว — ไม่แยกกล่องซ้ำ (เจ้าของ 8 ต.ค. 2569) */}
              <MyCallsSection lane="recruit" skipApplications />
              {matchVisible && matchContacts.error ? (
                <LoadErrorNotice message={matchContacts.error} onRetry={matchContacts.reload} />
              ) : null}
            </>
          ) : null}

          {loadError ? (
            <p className={cn('rounded-xl border px-3 py-2 text-[12px]', TONE.danger.soft, TONE.danger.value)}>
              {loadError}{' '}
              <Button type="button" size="xs" variant="outline" onClick={load}>
                ลองใหม่
              </Button>
            </p>
          ) : loading || !partialPageSure ? (
            <p className={cn('rounded-xl border px-3 py-6 text-center text-sm', DASH.card, DASH.muted)}>
              กำลังโหลดใบสมัคร…
            </p>
          ) : (
            <>
              {/* แถบบอกโหมด drill-down จากกล่อง dashboard — เลขต้องเท่ากล่องที่กดมา */}
              {bucket ? (
                <div
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                    TONE.primary.soft,
                  )}
                >
                  <span>
                    กำลังดูจากกล่อง: <b>{RM_BUCKET_LABEL[bucket]}</b> ({filtered.length} ใบ) —
                    มุมมองนี้รวมทุกแท็บ/ทุกสถานะ
                  </span>
                  <Button variant="ghost" size="sm" type="button" onClick={clearBucket} className="shrink-0">
                    <X aria-hidden /> ล้าง
                  </Button>
                </div>
              ) : null}
              {/* แถบ "ต้องเลือกวิธีโทร" ถอดแล้ว (เจ้าของ 17 พ.ย. 2569 Choice "ถอดแถบ ชื่ออยู่ชิปเดิม") — ชื่อที่ถูกปล่อยอยู่ในชิปของแท็บผู้สมัครตามผลจริง
                  ใครเห็นก็เก็บไปโทรได้ · แถวบอก "ปล่อยจาก …" · รายชื่อทั้งกองยังเปิดจากแจ้งเตือนได้ที่ ?bucket=awaiting_call_choice */}

              {/* rm-print-area: ตอนกด "โหลดเป็น PDF" print CSS จะโชว์เฉพาะก้อนนี้
                  (เฉพาะแท็บนัดหมาย — แท็บอื่นพิมพ์ทั้งหน้าตามปกติ) */}
              {elsewhere.length > 0 ? (
                <div className={cn('flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs', TONE.info.soft)}>
                  <span className={TONE.info.value}>ผู้สมัครตามตัวกรองนี้อยู่แท็บ</span>
                  {elsewhere.map((x) => (
                    <Button
                      key={x.tab}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => goToTab(x.tab)}
                    >
                      {RM_TAB_LABEL[x.tab]} {x.n.toLocaleString('th-TH')} คน
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className={tab === 'appointments' ? 'rm-print-area' : undefined}>
              {tab === 'appointments' ? <AppointmentPrintSheet groups={printGroups} /> : null}
              <div className={tab === 'appointments' ? 'print:hidden' : undefined}>
              <RmTable
                noCallReasons={noCallReasons}
                enteredSort={enteredSort}
                onEnteredSort={tab === 'candidates' && !bucket ? cycleEnteredSort : undefined}
                onNoCallPick={(row, reasonId) => void pickNoCall(reasonId, [row.id])}
                tab={tab}
                rows={pageRows}
                selectedIds={selectedIds}
                onToggleRow={toggleRow}
                onToggleAll={toggleAll}
                onAction={onRowAction}
                canReleaseOthers={user?.role === 'admin' || user?.role === 'supervisor'}
                docsEnabled={docsEnabled}
                holdByRef={holdByRef}
                onAttendance={onAttendance}
                unitOf={unitOf}
                recruiterOf={recruiterOf}
                areaOf={areaOf}
                actionsOverride={cancelledView ? ['view', 'restore'] : undefined}
                scrapOf={scrapMode ? (r) => scrapById.get(r.id) ?? null : undefined}
                extraRows={
                  currentPage === 1 && matchShown.length > 0 ? (
                    <SelectionContactRows rows={matchShown} onResult={setMatchResultFor} onSendAi={setMatchAiFor} />
                  ) : null
                }
                extraRowCount={currentPage === 1 ? matchShown.length : 0}
              />
              </div>
              </div>
              {/* ตัวแบ่งหน้าแบบเดียวทั้งระบบ ‹ 1/N › (`PagePager` · เจ้าของ Choice 12 ต.ค. 2569) */}
              <PagePager
                className="pt-2"
                page={currentPage}
                pageCount={totalPages}
                onPageChange={setPage}
                summary={
                  partial && !pagedMode
                    ? 'กำลังโหลดรายชื่อที่เหลือ…'
                    : `แสดง ${
                        shownTotal + matchShown.length === 0 ? 0 : currentPage === 1 ? 1 : matchShown.length + (currentPage - 1) * pageSize + 1
                      }–${matchShown.length + Math.min(currentPage * pageSize, shownTotal)} จาก ${shownTotal + matchShown.length}`
                }
                size={{
                  value: pageSize,
                  options: PAGE_SIZE_OPTIONS,
                  onChange: (s) => {
                    setPageSize(s as PageSizeOption);
                    setPage(1);
                  },
                }}
              />
            </>
          )}
        </div>
      </div>

      <SelectionContactDialogs
        resultFor={matchResultFor}
        aiFor={matchAiFor}
        onClose={() => {
          setMatchResultFor(null);
          setMatchAiFor(null);
        }}
        onDone={(message) => {
          setMatchResultFor(null);
          setMatchAiFor(null);
          if (message) say(message);
          matchContacts.reload();
        }}
      />

      <AddApplicantDialog
        open={addOpen}
        kindCode={filteredKindCode}
        onClose={() => setAddOpen(false)}
        onSaved={(created) => {
          // เบอร์เดิมเคยสมัคร = บอกเลยว่ากี่ครั้ง (21 ต.ค. 2569)
          const n = created?.apply_count ?? 1;
          say(n > 1 ? `บันทึกผู้สมัครแล้ว · เบอร์นี้สมัครมาแล้ว ${n} ครั้ง` : 'บันทึกผู้สมัครแล้ว');
          load(); // ใบใหม่ต้องโผล่ในตารางทันที ไม่ต้องให้กดรีเฟรชเอง
        }}
      />

      <ImportApplicantsDialog
        open={importOpen}
        kindCode={filteredKindCode}
        onClose={() => setImportOpen(false)}
        onSaved={(inserted) => {
          say(`นำเข้าผู้สมัครแล้ว ${inserted} คน`);
          load();
        }}
      />

      {/* ยืนยันก่อนให้ AI โทรจริง — โชว์รายชื่อ (Phase 5.9/5.12 · กติกา: ปุ่มที่ยิงสายต้องมีป๊อป) */}
      <CallChoiceConfirmDialog
        open={aiConfirmIds !== null}
        names={aiConfirmNames}
        busy={aiSending}
        onCancel={() => setAiConfirmIds(null)}
        onConfirm={() => void confirmSendAi()}
        confirmDisabled={aiUnbound.length > 0 && !bindJobId}
        extra={
          aiUnbound.length > 0 ? (
            <div className="space-y-1.5" data-testid="ai-bind-job">
              <p className="text-sm font-medium text-foreground">
                {aiUnbound.length === aiConfirmNames.length
                  ? 'ยังไม่มีใบขอหรือใบขอปิดแล้ว เลือกใบขอ หรือให้ AI ทักทายถามก่อน'
                  : `${aiUnbound.length} คนยังไม่มีใบขอหรือใบขอปิดแล้ว เลือกใบขอ หรือให้ AI ทักทายถามก่อน`}
              </p>
              <SearchableSelect
                value={bindJobId}
                onChange={setBindJobId}
                groups={bindGroups}
                placeholder="เลือกใบขอ"
                searchPlaceholder="ค้นหาหน่วยงาน ตำแหน่ง จังหวัด"
                emptyText="ไม่เจอใบขอ"
              />
            </div>
          ) : null
        }
      />

      {/* ดูข้อมูลของแท็บผู้สมัคร = ป๊อปแบบรูป iRecruit (4 ต.ค. 2569): แท็บ 6 อัน ไม่มีขั้นตอน 3 ขั้น + ยกเลิกข้อมูลผู้สมัคร
          (แทนใบประวัติเต็มหน้า 1 ต.ค.) · คนละโหมดของป๊อปตัวเดียวกับแท็บการติดต่อ */}


      <ScrapCandidateDialog
        row={scrapDetailId ? (scrapById.get(scrapDetailId) ?? null) : null}
        recruiterName={(() => {
          const w = scrapDetailId ? scrapById.get(scrapDetailId) : null;
          return w ? recruiterOf(w.app) : null;
        })()}
        orders={(() => {
          const req = scrapDetailId ? scrapById.get(scrapDetailId)?.scrap?.request_no : null;
          return req ? (scrapOrders[req.toUpperCase()] ?? []) : [];
        })()}
        onClose={() => setScrapDetailId(null)}
        onSendAi={() => {
          const id = scrapDetailId;
          setScrapDetailId(null);
          if (id) askSendAi([id]);
        }}
        onKeep={() => {
          const id = scrapDetailId;
          setScrapDetailId(null);
          if (id) void keepForSelf([id]);
        }}
      />

      {profileApp ? (
        <ApplicantContactDialog
          mode="profile"
          application={profileApp}
          recruiterName={recruiterOf(profileApp)}
          jobRecruiterName={jobRecruiterOf?.(profileApp) ?? null}
          onClose={() => setProfileApp(null)}
          onSaved={() => {
            say('บันทึกข้อมูลผู้สมัครแล้ว');
            load();
          }}
          onCancelled={() => {
            say(`ยกเลิกข้อมูล ${profileApp.full_name} แล้ว`);
            setProfileApp(null);
            load();
          }}
        />
      ) : null}

      <Dialog open={Boolean(docsApp)} onOpenChange={(v) => !v && setDocsApp(null)}>
        <DialogContent className="sm:max-w-lg" data-testid="row-send-documents">
          <DialogHeader>
            <DialogTitle>ส่งเอกสาร · {docsApp?.full_name}</DialogTitle>
          </DialogHeader>
          {docsApp ? <SendDocumentsSection applicationId={docsApp.id} autoCreate /> : null}
        </DialogContent>
      </Dialog>

      {user?.role === 'admin' ? (
        <NoCallBoxManagerDialog open={boxManagerOpen} onClose={() => setBoxManagerOpen(false)} reasons={noCallReasons} onChanged={loadNoCallReasons} />
      ) : null}

      {/* dialog รายละเอียด + ติดต่อสำเร็จ/ไม่สำเร็จ + นัด (ลิสต์ข้อ 7 · 14 ส.ค. 2569) */}
      <ApplicantContactDialog
        application={contactApp}
        recruiterName={contactApp ? recruiterOf(contactApp) : null}
        jobRecruiterName={contactApp ? (jobRecruiterOf?.(contactApp) ?? null) : null}
        /* แท็บติดตามนัดหมาย = ป๊อปติดตามนัด · แท็บการติดต่อ = ติดต่อ→นัดหมาย (4 ต.ค. 2569) */
        mode={tab === 'appointments' ? 'appointment' : 'contact'}
        onClose={() => setContactApp(null)}
        onSaved={(patch) => {
          say('บันทึกผลติดต่อแล้ว');
          // แถวบนจอเปลี่ยนทันที (4 ธ.ค. 2569 "กดลงผลก็ชอบค้าง") — เลขกล่อง/ย้ายแท็บตามมาเมื่อโหลดใหม่เสร็จ
          const id = contactApp?.id;
          if (patch && id) setRows((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
          load(); // สถานะใบเปลี่ยน (นัดได้ = converted) แถวอาจย้ายแท็บ — โหลดใหม่ให้เห็นทันที
        }}
      />
    </div>
  );
};

export default RmWorkspace;

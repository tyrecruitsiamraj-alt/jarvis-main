import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToneDot from '@/components/shared/ToneDot';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { unitOneLine } from '@/lib/unitDisplay';
import { conveyorLabel } from '@/lib/soRecruitNav';
import Term from '@/components/shared/Term';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import { useUrlDialogHistory } from '@/hooks/useUrlDialogHistory';
import AiCallFlowPanel from '@/components/matching/AiCallFlowPanel';
import SelectionRecallButton from '@/components/matching/SelectionRecallButton';
import SearchField from '@/components/shared/SearchField';
import { useHeaderSearch } from '@/hooks/useHeaderSearch';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { Phone, MapPin, Search, Users, RefreshCw, Building2, ExternalLink, LoaderCircle, ChevronDown, Plus } from 'lucide-react';
import EmergencyRequestDialog from '@/components/matching/EmergencyRequestDialog';
import { closeEmergencyRequest, linkEmergencyRequest } from '@/lib/emergencyRequestsApi';
import { cn } from '@/lib/utils';
import {
  SEARCH_LEGACY_POOL,
  SEARCH_LEGACY_POOL_AND_CALL,
} from '@/lib/candidateSearchLabels';
import { PAGE_SIZE_OPTIONS } from '@/lib/pagination';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { JobRequest } from '@/types';
import { useUnitRequestsFeed } from '@/hooks/useUnitRequestsFeed';
import { jobBoardCardTitle, jobRoleParts, unitRequestCardTitle, unitRequestSearchBlob } from '@/lib/unitRequestDisplay';
import { publicJobTitle } from '@/lib/publicJobTitle';
import { unitRequestPath } from '@/lib/jobNavigation';
import { formatYmdDmyBe } from '@/lib/dateTh';
import { apiFetch } from '@/lib/apiFetch';
import { friendlyErrorText } from '@/lib/friendlyError';
import {
  distantCandidateCount,
  isRecommendedTier,
  officialRemainingCount,
  proposalCounts,
  recommendedCandidateCount,
  requestPositionCount,
} from '@/lib/matchingProgress';
import { jobToRequestControlRecord } from '@/lib/requestControl';
import {
  filterAndSortMatchingJobs,
  type MatchingWorkflowFilter,
  type MatchingListSort,
} from '@/lib/matchingListFilter';
import {
  MATCH_GROUPS,
  isMatchGroup,
  isSalaryOver,
  matchGroupOf,
  type MatchGroup,
} from '@/lib/matchingGroups';
import { genderLabel } from '@/lib/genderRequirement';
import MatchPeopleTable, { type MatchPersonRow } from '@/components/matching/MatchPeopleTable';
import { APP_DEPARTMENT_CODES } from '@/lib/departmentCodes';
import { getJobAgeChipInfo, JOB_AGE_CHIP_META } from '@/lib/jobUrgency';
import { useAuth } from '@/contexts/AuthContext';
import {
  saveProposal,
  listProposalsForJob,
  listProposalsForJobs,
  listActiveProposals,
  cancelProposal,
  proposalKey,
  proposalStatusLabel,
  proposalStatusChip,
  ProposalConflictError,
  PROPOSAL_STATUS_TONE,
  isSolidProposalAction,
  type ProposalStatus,
  type ProposalConflictInfo,
  type CandidateProposal,
} from '@/lib/candidateProposalsApi';
import { DASH, TONE, type ToneKey } from '@/lib/designTokens';
import { matchBlockedText, type MatchBlocker } from '@/lib/matchProximity';
import {
  compareCandidatePriority,
  describePriorityScore,
  scoreCandidatePriority,
  screeningVerdicts,
  DEFAULT_PRIORITY_CONFIG,
  type CandidatePriorityScore,
  type CandidateScreening,
  type PriorityConfig,
  type PriorityVerdict,
} from '@/lib/candidatePriority';
import { fetchMatchPriorityState } from '@/lib/matchPriorityWeightsApi';
import MatchPriorityWeightsTab from '@/pages/settings/MatchPriorityWeightsTab';
import {
  fetchCandidateScreening,
  type CandidateScreeningRecord,
} from '@/lib/candidateScreeningApi';
/* หน้านี้ไม่มี "รับไปโทรเอง" แล้ว (เจ้าของสั่ง 11 ส.ค. 2569) — เหลืออ่านล็อกอย่างเดียว
   เพื่อบอกว่าใครถูกเจ้าหน้าที่รับไปตามอยู่ AI จะได้ไม่โทรทับ · ตัวจับ/ปล่อย/บันทึกผล
   ยังอยู่ครบใน callHoldsApi.ts และยังถูกใช้ที่ถัง "ต้องคนตาม" ในแถบการไหลของงาน */
import { acquireCallHold, fetchCallHoldsByPhones, type CallHold } from '@/lib/callHoldsApi';
import { partitionHoldTargets, summarizeAcquireResults, type HoldTarget } from '@/lib/callHoldsBulk';
import { CheckCircle2, X, PhoneCall, PhoneForwarded, UserCheck, UserX, SlidersHorizontal } from 'lucide-react';
import { cancelCallBatch, createCallBatch } from '@/lib/callBatchApi';
import { CALL_BATCH_UNDO_MINUTES, type CallBatch } from '@/lib/callBatch';
import ContactHistoryStrip from '@/components/matching/ContactHistoryStrip';
import type { BoardCandidateMatch } from '@/lib/boardCandidateTypes';
import { fetchCandidateJobMatches, type CandidateJobMatchItem } from '@/lib/candidateJobMatchesApi';
import CandidateChecklist from '@/components/matching/CandidateChecklist';
import ScreeningEditor from '@/components/matching/ScreeningEditor';
import {
  CallBatchUndoStrip,
  LumosCallBadgeRow,
  LumosJobStatChips,
  LumosJobSummaryStats,
  LumosSendBar,
} from '@/components/matching/LumosPanels';
import { cardNextAction } from '@/lib/matchingCardAction';
import { lumosProgressChip } from '@/lib/lumosStatCells';
import { EM_DASH } from '@/lib/displayFallback';
import TierCriteriaTooltip from '@/components/matching/TierCriteriaTooltip';
import AiEvaluationStatus from '@/components/matching/AiEvaluationStatus';
import { TIER_CRITERIA } from '@/lib/matchTierCriteria';
import {
  areaVerdict,
  boardCandidatePriority,
  normText,
  type CheckVerdict,
} from '@/lib/candidateVerdicts';
import { JOB_FAMILIES, classifyJobFamily, candidateMatchesFamily, fallbackKeywords } from '@/lib/jobFamilyLexicon';
import {
  type IrecruitCandidateMatch,
  type IrecruitMatchResult,
  matchTierTone,
  matchTierLabel,
} from '@/lib/irecruitMatchTypes';
import {
  listActiveJobPostingsForJob,
  jobPostingStatusChip,
  jobPostingStatusLabel,
  type JobPostingRequest,
} from '@/lib/jobPostingRequestsApi';
import { buildErpBranchDemandInput, parseErpBranchDemand } from '@/lib/erpBranchDemandParser';
import {
  distributeIrecruitMatchesToBranches,
  nearestBranchForArea,
  type BranchDemandItem,
  type NearestBranchAssignment,
} from '@/lib/distributeIrecruitToBranches';
import {
  fetchSiamrajUnitRequest,
  saveUnitRequestMeta,
  unitRequestNoteKey,
  type UnitBranchOverride,
} from '@/lib/siamrajUnitRequestsApi';
import {
  listLumosCallStatus,
  listLumosCallStatusWithPool,
  filterLumosPool,
  dispatchLumosCalls,
  cancelLumosCall,
  indexLumosCallStatus,
  boardPersonRef,
  irecruitPersonRef,
  summarizeLumosCallStatus,
  boardColumnBadge,
  type LumosCallStatus,
  type LumosPoolCandidate,
  type LumosJobCallSummaryRow,
  type LumosNextAction,
} from '@/lib/lumosDispatchApi';
import NewBadge from '@/components/common/NewBadge';
import { isNewRequestDate } from '@/lib/newBadge';

/**
 * คีย์ของ `holdByRef` — person_ref เต็มตัวตาม source ให้ตรงกับ boardPersonRef/irecruitPersonRef
 * ที่ฝั่ง read ใช้ · ห้ามใช้ id ดิบ (board 1805 กับ ir 1805 ชนกัน คนละคน)
 */
function holdRefKey(source: string, ref: string | number): string {
  if (source === 'irecruit') return `ir-${ref}`;
  if (source === 'application') return `app-${ref}`;
  return `card-${ref}`;
}

/** สถานะการเสนอ + id แถวจริงใน DB (ไว้ยกเลิก) — คีย์ = source#ref */
type ProposedRef = {
  id: string;
  status: ProposalStatus;
  branchName: string | null;
  proposedByName: string | null;
  reason: string | null;
  updatedAt: string;
};
type WorkflowFilter = MatchingWorkflowFilter;
type ProposalActionDraft = {
  candidateName: string;
  status: ProposalStatus;
  submit: (operatorName: string, reason: string) => Promise<void>;
};

type BoardMatchResult = {
  jobId: string;
  job_family_code: string;
  job_family_label: string;
  pool_size: number;
  matches: BoardCandidateMatch[];
  /** เป้า = อัตราที่ขอ × 3 — ต่ำกว่านี้ระบบค้นถังถัดไป (ไม่มีงาน → Re Use → Drop) */
  recommended_target?: number;
  fallback_used?: boolean;
  fallback_pool_size?: number;
  /** ใบขอ ERP ขาดช่องเหล่านี้ → ไม่จับคู่ (25 พ.ย. 2569 · `matchBlockersOf`) */
  blocked?: MatchBlocker[];
};
/** ผลจาก API — AI คิดที่ worker หลังบ้านเท่านั้น หน้าเว็บได้แค่ผลสำเร็จหรือสถานะรอ */
type BoardMatchResponse = BoardMatchResult & {
  computed_at?: string;
  /** ยังไม่มีผลของใบนี้ — ส่งเข้าคิวหลังบ้านให้แล้ว */
  pending?: boolean;
  /** สั่งค้นหาใหม่แล้ว — ผลที่เห็นคือของเดิม รอผลใหม่มาแทน */
  refresh_queued?: boolean;
  worker_active?: boolean;
  /** ใบสถานะไม่ใช่ดำเนินการ — ระบบไม่จับคู่ให้เอง ต้องกด "ค้นหาใหม่" (เจ้าของ 26 พ.ย. 2569) */
  manual_only?: boolean;
};

type IrecruitDisplayRow =
  | { kind: 'branch'; key: string; branch: BranchDemandItem; candidateCount: number }
  | {
      kind: 'candidate';
      key: string;
      match: IrecruitCandidateMatch;
      branchId: string | null;
      branchName: string | null;
    };
/** ลิสต์ใบขอแบบ server-side pagination (ปิดกลับเป็น client เดิมได้ด้วย env = rollback) */
const MATCHING_SERVER_LIST_ENABLED = import.meta.env.VITE_MATCHING_SERVER_LIST !== 'false';
/** ค่าเริ่มต้นจำนวนใบขอต่อหน้า — ผู้ใช้เลือกเองได้ (จำไว้ในเครื่อง) */
const MATCHING_LIST_BATCH_SIZE = 60;
/**
 * ตัวเลือกจำนวนต่อหน้า — เพดาน 100 ตรงกับที่ API ยอมรับ (pageSize > 100 ถูกตัดเป็น 100)
 *
 * เจ้าของสั่ง 22 ส.ค. 2569: *"ทุกหน้าที่มีข้อมูลเยอะๆ ทำเป็น Pagination เลือกได้ว่าจะโชว์
 * 10 20 30 40 ฯลฯ โดยทำเป็น Dropdown"* → เอาชุดกลางของระบบ (10/20/30/40/50) มาก่อน
 * แล้ว **คงตัวเลือกใหญ่ 60/100 ไว้** เพราะหน้านี้มีคนไล่ดูทีละร้อยใบจริง
 * (ถอด 100 ออก = ลดความสามารถที่เคยมี ซึ่งไม่ใช่สิ่งที่สั่ง)
 * ค่าที่เคยจำไว้ในเครื่องยังใช้ได้ทั้งหมด เพราะชุดใหม่ครอบชุดเดิม
 */
const MATCHING_PAGE_SIZE_OPTIONS = [...PAGE_SIZE_OPTIONS, 60, 100] as const;
const MATCHING_PAGE_SIZE_KEY = 'jarvis:matching-page-size';

function loadSavedPageSize(): number {
  try {
    const raw = Number(localStorage.getItem(MATCHING_PAGE_SIZE_KEY));
    return (MATCHING_PAGE_SIZE_OPTIONS as readonly number[]).includes(raw) ? raw : MATCHING_LIST_BATCH_SIZE;
  } catch {
    return MATCHING_LIST_BATCH_SIZE;
  }
}

/** สรุปยอดจาก /api/matching/list (นับตามชุดเต็มของ BU ที่เลือก) */
type ServerListSummary = {
  urgentTotal: number;
  urgentAnalyzed: number;
  urgentWithGreen: number;
  /** ยอดในหน่วย "ใบขอ" */
  scopedTotal?: number;
  withGreen?: number;
  withYellow?: number;
  noRecommend?: number;
  /** ในถัง "ยังไม่มีคน" แยก AI ดูแล้วไม่เจอ vs ยังไม่ได้ดู */
  noneAnalyzed?: number;
  noneUnanalyzed?: number;
  /** ใบขอขาดข้อมูล ค้นไม่ได้ (2 ธ.ค. 2569) */
  noneBlocked?: number;
  /** ยอดเดียวกันในหน่วย "อัตรา" — การ์ดสรุปโชว์อัตราเป็นเลขหลัก */
  positionsTotal?: number;
  positionsUrgent?: number;
  positionsGreen?: number;
  positionsYellow?: number;
  positionsNone?: number;
  /** 4 กล่องของหน้าจับคู่ (26 พ.ย. 2569 · `matchingGroups.ts`) — รวมกัน = scopedTotal */
  groups?: Record<MatchGroup, { jobs: number; positions: number }> & {
    noMatchAnalyzed: number;
    noMatchUnanalyzed: number;
    /** ใบขอขาดข้อมูล ค้นไม่ได้ — แยกจากยังไม่ได้ค้น (2 ธ.ค. 2569) */
    noMatchBlocked?: number;
  };
};

/**
 * เก็บผลลิสต์ครั้งล่าสุดไว้ระดับ module — กด back/สลับเมนูกลับมาแล้วเห็นข้อมูลเดิมทันที
 * (เดิมทุกครั้งที่กลับเข้าหน้า ต้องโหลดใหม่จากศูนย์ ~หลายวินาที จนดูเหมือนหน้าค้าง)
 * ข้อมูลอาจเก่ากว่าจริงชั่วครู่ — effect โหลดชุดใหม่มาแทนที่เองทันทีที่เข้าหน้า
 */
let lastServerList: {
  items: JobRequest[];
  total: number;
  page: number;
  unitOptions: string[];
  buCounts: Record<string, number>;
  summary: ServerListSummary | null;
  storedMatches: Record<string, { recommended: number; green?: number; computedAt: string }>;
  lumosSummary: Record<string, LumosJobCallSummaryRow>;
} | null = null;

function branchDemandItems(job: JobRequest): BranchDemandItem[] {
  const overrides = job.field_overrides?.branches;
  if (overrides?.length) {
    return overrides.map((branch, index) => ({
      ...branch,
      branch_id: branch.branch_id || `branch-${index + 1}`,
      branch_name_clean: branch.branch_name_clean,
      branch_name_raw: branch.address_raw || branch.branch_name_clean,
      requested_qty: branch.requested_qty,
      confidence: 100,
      district_hint: branch.district_hint,
      province_hint: branch.province_hint,
    }));
  }

  const parserInput = job.parser_override_text?.trim() || buildErpBranchDemandInput(job);
  return parseErpBranchDemand(parserInput).items.map((branch, index) => ({
    ...branch,
    branch_id: `branch-${index + 1}`,
    address_raw: branch.branch_name_raw,
    road: branch.branch_name_clean.match(/(?:ถ\.|ถนน)\s*([^,]+)/)?.[1]?.trim() || null,
    geocode_status: 'unverified' as const,
  }));
}

function nearestBranchForBoardCandidate(
  job: JobRequest,
  match: BoardCandidateMatch,
): NearestBranchAssignment | null {
  return nearestBranchForArea(
    {
      district_name: match.amphur_name,
      province_name: match.province_name,
      location_label: [match.amphur_name, match.province_name].filter(Boolean).join(' '),
    },
    branchDemandItems(job),
  );
}

/**
 * ความมั่นใจว่าผู้สมัครอยู่ใกล้สาขาไหน — สีมาจาก token กลาง (designTokens) ไม่เขียนสีซ้ำที่หน้านี้
 * ฟันธงได้ = success · ยังต้องเช็คเอง = warn · รู้แค่จังหวัด = info (ยังรอได้) · ไม่รู้เลย = neutral
 */
function boardBranchProximityMeta(assignment: NearestBranchAssignment | null): { label: string; cls: string } | null {
  // ระบุไม่ได้ = ไม่มีชิป — ชิปที่บอกว่า "ไม่รู้" ไม่ช่วยตัดสินใจ มีแต่ทำให้การ์ดรก
  // (เจ้าของติง 11 ส.ค. 2569 ว่าการ์ด "ดูรก ๆ") · เหตุผลเต็มยังดูได้ในรายละเอียด
  if (!assignment || assignment.proximity_rank === 4) return null;
  const branchName = assignment.branch.branch_name_clean;
  if (assignment.proximity_rank === 0) {
    return { label: `ใกล้สาขา ${branchName} · เขตตรง`, cls: cn(TONE.success.soft, TONE.success.value) };
  }
  if (assignment.proximity_rank === 1) {
    return { label: `น่าจะใกล้สาขา ${branchName}`, cls: cn(TONE.success.soft, TONE.success.value) };
  }
  if (assignment.proximity_rank === 2) {
    return { label: 'จังหวัดเดียวกับจุดงาน · ยังฟันธงสาขาไม่ได้', cls: cn(TONE.info.soft, TONE.info.value) };
  }
  return { label: 'อยู่ กทม./ปริมณฑล · ยังฟันธงสาขาไม่ได้', cls: cn(TONE.warn.soft, TONE.warn.value) };
}

function buildIrecruitDisplayRows(
  job: JobRequest,
  matches: IrecruitCandidateMatch[],
  includeDistant: boolean,
): IrecruitDisplayRow[] {
  const branches = branchDemandItems(job);
  if (branches.length <= 1) {
    return matches.map((match) => ({
      kind: 'candidate',
      key: `candidate-${match.id}`,
      match,
      branchId: branches[0]?.branch_id ?? null,
      branchName: branches[0]?.branch_name_clean ?? null,
    }));
  }

  const groups = distributeIrecruitMatchesToBranches(matches, branches, {
    perBranchLimit: 20,
    maxProximityRank: includeDistant ? 4 : 3,
  });
  return groups.flatMap((group, index): IrecruitDisplayRow[] => [
    {
      kind: 'branch',
      key: `branch-${index}-${group.branch_name_clean}`,
      branch: group,
      candidateCount: group.matches.length,
    },
    ...group.matches.map((match) => ({
      kind: 'candidate' as const,
      key: `branch-${index}-candidate-${match.id}`,
      match,
      branchId: group.branch_id ?? `branch-${index + 1}`,
      branchName: group.branch_name_clean,
    })),
  ]);
}

const ACTIVE_WORKFLOW_STATUSES: ProposalStatus[] = ['reserved', 'contacted', 'placed'];

function isActiveWorkflowStatus(status: ProposalStatus): boolean {
  return ACTIVE_WORKFLOW_STATUSES.includes(status);
}

/** สีสถานะการเสนอ — ใช้แหล่งกลางเดียวกับหน้าจองตัว (lib/candidateProposalsApi) */
function proposalStatusClass(status: ProposalStatus): string {
  return proposalStatusChip(status);
}

/**
 * Wave 2.2 (5 ก.ย. 2569): เดิม `min-h-8` = 32px — ผู้ทดสอบมือถือทักว่าปุ่มเล็กแตะยาก
 * ⇒ มือถือดันเป็น `min-h-9` (36px) · จอ sm ขึ้นไปกลับเป็น 32px ความหนาแน่นเท่าเดิม
 */
/**
 * ปุ่มเปลี่ยนสถานะผู้สมัคร — สีมาจากโทนของสถานะที่แหล่งกลาง (PROPOSAL_STATUS_TONE)
 * ไม่ประกาศสีสถานะซ้ำในหน้านี้: ติดต่อ=น้ำเงิน · จอง=ม่วง · ลงงาน=เขียว · ไม่ผ่าน=แดง
 * "ลงงานแล้ว" เป็นการปิดงานจริงจึงใช้ solid (บล็อกสีอิ่ม) ตัวเดียวในกลุ่ม ที่เหลือเป็นปุ่มพื้นจาง
 */
/**
 * 🔴 solid = **สถานะปัจจุบันจริงเท่านั้น** — เดิมปุ่ม "ลงงานแล้ว" ถูกทำเขียว solid
 * ตลอดเวลา (เจาะจง status === 'placed') คนที่ยังไม่ถูกกดอะไรเลยเปิดป๊อปมาก็เห็น
 * ปุ่มเขียวเด่นเหมือนระบบบอกว่าลงงานแล้ว ทั้งที่ยังอยู่ถัง To do
 * (เจ้าของทัก 21 ส.ค. 2569: *"คนนี้อยู่ใน Todo ทำ[ไม]บอกลงงานแล้ว"* — การ์ด #1808
 * ตรวจฐานแล้วไม่มี proposal สักแถว สถานะไม่ได้เพี้ยน เพี้ยนที่สีปุ่ม)
 */
/** สีบนปุ่มกลาง (`Button` variant outline · 1 พ.ย. 2569 เลิกปั้นปุ่มเอง) */
function proposalActionButtonClass(status: ProposalStatus, currentStatus?: ProposalStatus | null): string {
  const tone = TONE[PROPOSAL_STATUS_TONE[status]];
  if (isSolidProposalAction(status, currentStatus)) return cn('border-transparent', tone.solid);
  return cn(tone.soft, tone.softHover, tone.value);
}

function proposalRefFromItem(item: CandidateProposal): ProposedRef {
  return {
    id: item.id,
    status: item.status,
    branchName: item.branch_name,
    proposedByName: item.proposed_by_name,
    reason: item.reason,
    updatedAt: item.updated_at,
  };
}

function proposalActionLabel(status: ProposalStatus): string {
  if (status === 'contacted') return 'ติดต่อแล้ว';
  if (status === 'reserved') return 'จองตัว';
  if (status === 'placed') return 'ยืนยันลงงาน';
  if (status === 'rejected') return 'ไม่ผ่าน';
  if (status === 'cancelled') return 'ยกเลิกการจอง';
  return 'เสนอผู้สมัคร';
}

function suggestedProposalReason(status: ProposalStatus, aiReason?: string | null): string {
  if (status === 'reserved') return aiReason?.trim() || 'คุณสมบัติและความพร้อมสอดคล้องกับใบขอ';
  if (status === 'contacted') return 'ติดต่อเพื่อตรวจสอบความพร้อมและคุณสมบัติเพิ่มเติม';
  if (status === 'placed') return 'ผู้สมัครยืนยันวันเริ่มงาน สถานที่ และเงื่อนไขการลงงานแล้ว';
  if (status === 'rejected') return 'คุณสมบัติหรือความพร้อมยังไม่สอดคล้องกับใบขอ';
  if (status === 'cancelled') return 'ยกเลิกการจองเพื่อเปลี่ยนผู้สมัครหรือแก้ไขข้อมูล';
  return aiReason?.trim() || '';
}

/** ผลเช็คคุณสมบัติรายข้อ — โทนกลาง: ผ่าน=เขียว · ต้องดู=เหลือง · ไม่ผ่าน=แดง · ไม่รู้=เทา */
const CHECK_META: Record<CheckVerdict, { icon: string; tone: ToneKey }> = {
  pass: { icon: '', tone: 'success' },
  warn: { icon: '!', tone: 'warn' },
  fail: { icon: '×', tone: 'danger' },
  unknown: { icon: '?', tone: 'neutral' },
};

function CheckChip({ label, verdict }: { label: string; verdict: CheckVerdict }) {
  const meta = CHECK_META[verdict];
  return (
    <span className={TONE[meta.tone].chip}>
      {label}
      {meta.icon ? ` ${meta.icon}` : ''}
    </span>
  );
}

function formatCallWhen(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
}

/** ป้ายแดง "โทรกลับด่วน" — แสดงเมื่อ next_action.urgency === 'urgent' */
function LumosUrgentBadge({ nextAction }: { nextAction: LumosNextAction | null | undefined }) {
  if (nextAction?.urgency !== 'urgent') return null;
  return (
    <span
      title={nextAction.reason || 'AI แนะนำให้โทรกลับหาคนนี้ด่วน'}
      className={cn('inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-xs font-medium', TONE.danger.soft, TONE.danger.value)}
    >
      โทรกลับด่วน
    </span>
  );
}

function boardTierMeta(tier: BoardCandidateMatch['tier']): { label: string; tone: ToneKey } {
  // อิโมจิวงกลมสีถอดทั้งระบบ (5 ต.ค. 2569) — จุดสีวาดด้วย ToneDot จาก tone
  if (tier === 'green') return { label: 'ลงได้ทันที', tone: 'success' };
  if (tier === 'red') return { label: 'ห่างไกล', tone: 'danger' };
  return { label: 'พอได้ ต้องเช็ค', tone: 'warn' };
}

/** ข้อความตำแหน่งจากใบขอ (รวม job description + staff title) สำหรับ classify family */
function jobTitleText(j: JobRequest): string {
  const pick = (k: keyof JobRequest) => {
    const v = j[k];
    const s = v == null ? '' : String(v).trim();
    return s && s !== 'ไม่ระบุ' ? s : '';
  };
  return [pick('job_description_code_1'), pick('job_description_code_2'), pick('staff_title_name')]
    .filter(Boolean)
    .join(' ');
}

/**
 * `embedded` = ฝังเป็นมุมมอง "จับคู่งาน" ใต้แท็บ "โพสต์ประกาศ ▾" ของหน้างานสรรหา (เจ้าของ 11 พ.ย. 2569
 * "จับคู่งานย้ายไปไว้กับ โพสต์ประกาศ แบบกดแล้วมีลูกศรให้เลือก" · ทำตามแบบร่าง) — หัวหน้า/แท็บของหน้านี้ไม่ขึ้น (หน้าแม่มีแล้ว)
 */
/**
 * `lockedJob` = แท็บ "จับคู่งาน" ในหน้าใบขอ (เจ้าของ 25 พ.ย. 2569 "กดใบขอไหน … จับคู่งานก็ทำจากใบขอนั้นๆได้เลย" ·
 * Choice "แท็บจับคู่งานในใบขอ") — แผงจับคู่ของใบนั้นกางในหน้าเลย (ตัวเดียวกับแผงข้างของหน้านี้) ไม่มีลิสต์ใบขอ ไม่แตะ `?jobId=`
 * เก็บคนแล้วไปหน้าการติดต่อหลักตามเดิม (ไม่มีแท็บการติดต่อในใบขอ)
 */
const MatchingPage: React.FC<{ embedded?: boolean; lockedJob?: JobRequest | null }> = ({ embedded = false, lockedJob = null }) => {
  const locked = Boolean(lockedJob);
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  /** หน้า "งานโทร" ยังซ่อนไว้ให้แอดมิน — ลิงก์ที่ชี้ไปหน้านั้นต้องซ่อนตามกัน */
  // ในโหมด server-side list ไม่ต้องดึง feed 500 ใบมาที่ client — ใช้ serverItems แทน
  // skip=true → hook ไม่ยิง /api/siamraj/unit-requests?limit=500 เลย
  const { jobs: feedJobs, loading: feedLoading } = useUnitRequestsFeed({
    skip: MATCHING_SERVER_LIST_ENABLED || locked,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  /**
   * โฉมเดิมของหน้าจับคู่ = ทางถอย `?match=classic` (26 พ.ย. 2569 · เจ้าของ Choice "ทำตามแบบร่าง ถอดตามนี้")
   * โฉมใหม่: 4 กล่องของใบ · ป๊อปเหลือหัวใบ 2 บรรทัด → ตารางรายชื่อ → ปุ่มหลัก 2 ปุ่ม
   */
  const classic = searchParams.get('match') === 'classic';
  const [search, setSearch] = useState('');
  /** ช่องค้นหาอยู่บนแถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 "ทั้งระบบ") — ค้นเรื่องเดิมของหน้านี้ */
  const searchInHeader = useHeaderSearch({
    value: search,
    onChange: setSearch,
    placeholder: 'ค้นหา site / หน่วยงาน / ตำแหน่ง / สถานที่',
  });
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [unitFilter, setUnitFilter] = useState('');
  // โฉมใหม่เปิดมาที่กล่อง "มีคน ยังไม่ส่ง AI" (ใบที่มีคนให้โทรแต่ยังไม่ได้ส่ง)
  const [workflowFilter, setWorkflowFilter] = useState<WorkflowFilter>(() => (classic || locked ? 'all' : 'call_ready'));
  /** แยกดูตาม BU (department_code เช่น LBD) — '' = ทุก BU */
  const [buFilter, setBuFilter] = useState('');
  /** จำนวนใบขอต่อหน้า — ผู้ใช้เลือกเอง จำค่าไว้ในเครื่อง */
  const [pageSize, setPageSize] = useState<number>(loadSavedPageSize);
  /** การเรียงลิสต์ — 'default' = SLA/ด่วนก่อนเหมือนเดิม */
  const [sortBy, setSortBy] = useState<MatchingListSort>(() => (classic || locked ? 'default' : 'group'));
  const [clientPageNo, setClientPageNo] = useState(1);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const listScrollPendingRef = useRef(false);
  const [jobDetail, setJobDetail] = useState<JobRequest | null>(null);
  /**
   * ใบลาออกฉุกเฉินที่ทีมคีย์เอง (เจ้าของ 4 ธ.ค. 2569 "ให้คีย์มาตรงๆไปเลย") — ปุ่ม "+ ใบฉุกเฉิน" · แก้/ปิดใบจากหัวใบ
   * ป๊อปคีย์ห้ามซ้อนแผงใบ ⇒ กดแก้ใบ = ปิดแผงก่อนแล้วค่อยเปิดป๊อป · บันทึกแล้วเปิดใบให้หาคนต่อ
   */
  const [emgOpen, setEmgOpen] = useState(false);
  const [emgEditJob, setEmgEditJob] = useState<JobRequest | null>(null);
  const [emgConfirmClose, setEmgConfirmClose] = useState(false);
  const [emgCloseError, setEmgCloseError] = useState<string | null>(null);

  /**
   * ประวัติเบราว์เซอร์ของแผงรายละเอียดใบขอ — เปิด = push `?jobId=` · ย้อนกลับ = ปิดแผง
   * 🔴 ตัวเดียวกับที่ `PreCheckPage` ใช้ ห้ามทำพฤติกรรมสองหน้าไม่เหมือนกัน
   */
  const jobUrlHistory = useUrlDialogHistory({
    param: 'jobId',
    isOpen: !!jobDetail && !locked,
    onClose: () => setJobDetail(null),
  });
  const [localJobEditsById, setLocalJobEditsById] = useState<Record<string, Partial<JobRequest>>>({});

  // ── server-side pagination ของลิสต์ (/api/matching/list) — กรอง/เรียง/แบ่งหน้าที่ server
  // เริ่มจาก cache ของครั้งก่อน (ถ้ามี) → กลับเข้าหน้าแล้วเห็นทันที ระหว่างที่ effect โหลดชุดสดมาแทน
  const [serverItems, setServerItems] = useState<JobRequest[]>(() => lastServerList?.items ?? []);
  const [serverTotal, setServerTotal] = useState(() => lastServerList?.total ?? 0);
  const [serverPageNo, setServerPageNo] = useState(() => lastServerList?.page ?? 1);
  const [serverUnitOptions, setServerUnitOptions] = useState<string[]>(
    () => lastServerList?.unitOptions ?? [],
  );
  /** ยอดใบขอเปิดต่อ BU จาก /api/matching/list — ใช้วาดชิป "แยกดูตาม BU" */
  const [serverBuCounts, setServerBuCounts] = useState<Record<string, number>>(
    () => lastServerList?.buCounts ?? {},
  );
  const [serverSummary, setServerSummary] = useState<ServerListSummary | null>(
    () => lastServerList?.summary ?? null,
  );
  const [serverStoredMatches, setServerStoredMatches] = useState<
    Record<string, { recommended: number; green?: number; computedAt: string }>
  >(() => lastServerList?.storedMatches ?? {});
  /** สรุปผลโทร Lumos ต่อใบ (จาก /api/matching/list) — โชว์ข้างการ์ดในลิสต์ */
  const [serverLumosSummary, setServerLumosSummary] = useState<Record<string, LumosJobCallSummaryRow>>(
    () => lastServerList?.lumosSummary ?? {},
  );
  const [serverListLoading, setServerListLoading] = useState(
    MATCHING_SERVER_LIST_ENABLED && !lastServerList,
  );
  const [serverListError, setServerListError] = useState<string | null>(null);
  const serverFetchSeq = useRef(0);

  // ย้ายมาอยู่หลัง state declarations ทั้งหมด เพื่อหลีก TDZ error
  const jobs = MATCHING_SERVER_LIST_ENABLED ? serverItems : feedJobs;
  const loadingJobs = MATCHING_SERVER_LIST_ENABLED ? serverListLoading : feedLoading;

  // ── worker status badge ───────────────────────────────────────────────────
  const [workerStatus, setWorkerStatus] = useState<{
    enabled: boolean;
    started: boolean;
    queueSize: number;
    isIdle: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const r = await apiFetch('/api/matching/worker-status');
        if (!cancelled && r.ok) {
          const data = (await r.json()) as { enabled: boolean; started: boolean; queueSize: number; isIdle: boolean };
          setWorkerStatus(data);
        }
      } catch {
        // silent — status badge is non-critical
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 15_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, []);

  const fetchServerPage = async (page: number, append: boolean) => {
    const seq = ++serverFetchSeq.current;
    setServerListLoading(true);
    setServerListError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      const q = search.trim();
      if (q) params.set('q', q);
      if (urgentOnly) params.set('urgent', '1');
      if (unitFilter) params.set('unit', unitFilter);
      if (workflowFilter !== 'all') params.set('workflow', workflowFilter);
      if (buFilter) params.set('bu', buFilter);
      if (sortBy !== 'default') params.set('sort', sortBy);
      const r = await apiFetch(`/api/matching/list?${params.toString()}`);
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || `โหลดรายการไม่สำเร็จ (HTTP ${r.status})`);
      }
      const data = (await r.json()) as {
        items: JobRequest[];
        total: number;
        page: number;
        unitOptions?: string[];
        buCounts?: Record<string, number>;
        summary?: ServerListSummary;
        storedMatches?: Record<string, { recommended: number; green?: number; computedAt: string }>;
        lumosSummary?: Record<string, LumosJobCallSummaryRow>;
      };
      if (seq !== serverFetchSeq.current) return;
      setServerItems((prev) => (append ? [...prev, ...data.items] : data.items));
      setServerTotal(data.total);
      setServerPageNo(data.page);
      if (data.unitOptions) setServerUnitOptions(data.unitOptions);
      if (data.buCounts) setServerBuCounts(data.buCounts);
      if (data.summary) setServerSummary(data.summary);
      setServerStoredMatches((prev) =>
        append ? { ...prev, ...(data.storedMatches ?? {}) } : (data.storedMatches ?? {}),
      );
      setServerLumosSummary((prev) =>
        append ? { ...prev, ...(data.lumosSummary ?? {}) } : (data.lumosSummary ?? {}),
      );
      if (!append) {
        // เก็บไว้ระดับ module — กลับเข้าหน้านี้รอบหน้าเห็นชุดนี้ทันทีระหว่างรอโหลดสด
        lastServerList = {
          items: data.items,
          total: data.total,
          page: data.page,
          unitOptions: data.unitOptions ?? [],
          buCounts: data.buCounts ?? {},
          summary: data.summary ?? null,
          storedMatches: data.storedMatches ?? {},
          lumosSummary: data.lumosSummary ?? {},
        };
      }
    } catch (e) {
      if (seq === serverFetchSeq.current) {
        setServerListError(friendlyErrorText(e, 'โหลดรายการไม่สำเร็จ'));
      }
    } finally {
      if (seq === serverFetchSeq.current) setServerListLoading(false);
    }
  };

  useEffect(() => {
    if (!MATCHING_SERVER_LIST_ENABLED || locked) return;
    // debounce เฉพาะตอนพิมพ์ค้นหา — เปลี่ยน filter อื่นยิงทันที
    const t = window.setTimeout(() => void fetchServerPage(1, false), search.trim() ? 350 : 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, urgentOnly, unitFilter, workflowFilter, buFilter, pageSize, sortBy]);

  const [boardMatchById, setBoardMatchById] = useState<Record<string, BoardMatchResult>>({});
  /**
   * น้ำหนักเรียงผู้สมัคร — **ของใบขอที่เปิดอยู่ ถ้าใบนั้นตั้งเอง ไม่งั้นใช้ค่ากลาง**
   * (เจ้าของสั่ง 17 ส.ค. 2569: *"เอาไปใส่ตามใบขอได้ปะ เผื่อแต่ละใบให้น้ำหนักไม่เท่ากัน ·
   * ค่าที่ตั้งไว้ตั้งเป็น Default แล้วถ้าจะแก้ไขไรก็ไปแก้เอง"*)
   * โหลดพลาดใช้ค่าเริ่มต้นในโค้ด — ลิสต์ต้องเรียงได้เสมอ
   */
  const [priorityConfig, setPriorityConfig] = useState<PriorityConfig>(DEFAULT_PRIORITY_CONFIG);
  const [priorityOverridden, setPriorityOverridden] = useState(false);
  const [weightsDialogOpen, setWeightsDialogOpen] = useState(false);
  const priorityJobId = jobDetail?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    // ยิงใหม่ทุกครั้งที่เปลี่ยนใบขอ — ใบละน้ำหนักได้ ห้าม cache ข้ามใบ
    void fetchMatchPriorityState(priorityJobId ?? undefined).then((st) => {
      if (cancelled) return;
      setPriorityConfig(st.config);
      setPriorityOverridden(st.overridden);
    });
    return () => {
      cancelled = true;
    };
  }, [priorityJobId]);

  /**
   * ผลคัดกรอง (เหล้า/บุหรี่ + คดี) ของผู้สมัครในใบขอที่เปิดอยู่ — คีย์เป็น card_id (string)
   * บอร์ด iRecruit ไม่มีสองฟิลด์นี้ เราเก็บฝั่ง Jarvis เอง (ดู lib/candidateScreeningApi)
   * โหลดพลาด/ตารางยังไม่ถูก migrate = ว่าง → เกณฑ์เป็น unknown ไม่ถูกนับ ไม่ทำให้ลิสต์เพี้ยน
   */
  const [screeningByRef, setScreeningByRef] = useState<Record<string, CandidateScreeningRecord>>({});

  /**
   * ผลคัดกรองของผู้สมัครฝั่ง iRecruit — คีย์เป็น `id` ของ iRecruit (string)
   * ⚠ ต้องแยก map กับ `screeningByRef` ของบอร์ด ห้ามยุบรวมเป็นก้อนเดียว
   * เพราะ `card_id` ของบอร์ดกับ `id` ของ iRecruit เป็นเลขคนละชุดที่ชนกันได้
   * (เช่น 1805 มีทั้งสองฝั่ง แต่เป็นคนละคน) — ฝั่ง DB แยกด้วยคอลัมน์ `source` อยู่แล้ว
   */
  const [irScreeningByRef, setIrScreeningByRef] = useState<Record<string, CandidateScreeningRecord>>({});

  /** แถว iRecruit ที่กางฟอร์มบันทึกผลคัดกรองอยู่ (ทีละคน — กันลิสต์ยาวเกินจนอ่านไม่ไหว) */
  const [screeningOpenIrId, setScreeningOpenIrId] = useState<number | null>(null);

  /**
   * "คนนี้แมทอยู่กี่งาน" — คีย์ = card_id (string) · ค่า = ใบขอเปิดที่คนนั้นถูกแนะนำ
   * (เจ้าของสั่ง 12 ส.ค. 2569: บอกบนรายชื่อว่าคนนี้ match อยู่กี่งาน)
   */
  const [jobMatchesByCard, setJobMatchesByCard] = useState<Record<string, CandidateJobMatchItem[]>>({});

  /** โหลดผลคัดกรองของผู้สมัครทุกคนในใบขอที่เปิด — รอผลแมทมาก่อนจึงรู้ว่ามีใคร */
  const openJobMatches = jobDetail ? boardMatchById[jobDetail.id]?.matches : undefined;
  useEffect(() => {
    if (!openJobMatches?.length) return;
    const refs = openJobMatches.map((m) => String(m.card_id));
    let cancelled = false;
    void fetchCandidateScreening('board', refs).then((map) => {
      if (cancelled || map.size === 0) return;
      setScreeningByRef((prev) => {
        const next = { ...prev };
        for (const [ref, rec] of map) next[ref] = rec;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [openJobMatches]);

  /** โหลด "แมทอยู่กี่งาน" ของผู้สมัครในใบขอที่เปิด — จังหวะเดียวกับผลคัดกรองข้างบน */
  useEffect(() => {
    if (!openJobMatches?.length) return;
    let cancelled = false;
    void fetchCandidateJobMatches(openJobMatches.map((m) => m.card_id)).then((map) => {
      if (cancelled || Object.keys(map).length === 0) return;
      setJobMatchesByCard((prev) => ({ ...prev, ...map }));
    });
    return () => {
      cancelled = true;
    };
  }, [openJobMatches]);

  /**
   * งานโทรที่ถูก "รับไปโทรเอง" — คีย์เป็น candidateRef (card_id / iRecruit id)
   * ล็อกจริงผูกกับเบอร์ที่ฝั่ง server · อ่านล็อกไม่ได้/ยังไม่ migrate = ทุกการ์ดเป็น "ว่าง"
   * ซึ่งยังปลอดภัยเพราะ server เป็นคนตัดสินตอนกดรับอยู่ดี
   */
  const [holdByRef, setHoldByRef] = useState<Record<string, CallHold>>({});

  /**
   * โหลดสถานะล็อกของผู้สมัครในใบขอที่เปิด (คีย์ด้วยเบอร์ฝั่ง server)
   *
   * ⚠️ **holdByRef คีย์ด้วย person_ref เต็มตัว (`card-N`/`ir-N`/`app-N`) ห้ามใช้ id ดิบ**
   * — `card_id` ของบอร์ดกับ `id` ของ iRecruit เป็นเลขคนละชุดที่ชนกันได้ (1805 มีทั้งสอง
   * ฝั่ง แต่คนละคน) · คีย์ด้วย id ดิบ = เก็บ iRecruit 1805 ไปโทร แล้วการ์ดบอร์ด 1805
   * (คนละคน) ขึ้น 🔒 ผิด + หลุดจาก "ส่งทั้งหมด" เงียบ ๆ (กับดักเดียวกับ screeningByRef)
   */
  useEffect(() => {
    if (!openJobMatches?.length) return;
    const phones = openJobMatches.map((m) => m.mobile);
    let cancelled = false;
    void fetchCallHoldsByPhones(phones).then((map) => {
      if (cancelled || map.size === 0) return;
      setHoldByRef((prev) => {
        const next = { ...prev };
        // map คีย์ด้วย candidateRef ดิบ — ประกอบ person_ref ตาม source ก่อนเก็บ
        for (const hold of map.values()) next[holdRefKey(hold.source, hold.candidateRef)] = hold;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [openJobMatches]);

  const [boardLoadingId, setBoardLoadingId] = useState<string | null>(null);
  const [boardErrorById, setBoardErrorById] = useState<Record<string, string>>({});
  // #2 (ยุบ) — หาผู้สมัคร iRecruit + เสนอในหน้า match เลย (ไม่ต้องไป pre-check)
  const [irMatchById, setIrMatchById] = useState<Record<string, IrecruitMatchResult>>({});
  const [irLoadingId, setIrLoadingId] = useState<string | null>(null);
  const [irErrorById, setIrErrorById] = useState<Record<string, string>>({});
  /** สรุปผล "หาคนเพิ่ม + ส่ง AI ทันที" ต่อใบขอ (เลนคัดสรร · R2/R3) */
  const [irSendNotice, setIrSendNotice] = useState<Record<string, string>>({});

  /**
   * โหลดผลคัดกรองฝั่ง iRecruit ของใบขอที่เปิด — คู่กับ effect ของบอร์ดข้างบน
   * ยิงแยกกันเพราะ `source` ต่างกัน ผลจึงเป็นคนละชุด ห้ามรวมเป็นคำขอเดียว
   * (อยู่ตรงนี้ ไม่ใช่ข้างบนกับของบอร์ด เพราะต้องประกาศหลัง `irMatchById`)
   */
  const openJobIrMatches = jobDetail ? irMatchById[jobDetail.id]?.matches : undefined;
  useEffect(() => {
    if (!openJobIrMatches?.length) return;
    const refs = openJobIrMatches.map((m) => String(m.id));
    let cancelled = false;
    void fetchCandidateScreening('irecruit', refs).then((map) => {
      if (cancelled || map.size === 0) return;
      setIrScreeningByRef((prev) => {
        const next = { ...prev };
        for (const [ref, rec] of map) next[ref] = rec;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [openJobIrMatches]);
  // pool เบา ๆ สำหรับนับ "คนของเราน่าจะตรง" บนการ์ดตั้งแต่หน้าแรก (ไม่เรียก AI)
  const [pool, setPool] = useState<Array<{ card_id: number; job1_name: string | null; job2_name: string | null }>>([]);
  // ดูรายละเอียดพนักงานของเรา
  const [candDetail, setCandDetail] = useState<BoardCandidateMatch | null>(null);
  // การเสนอ/จองตัว/ลงงาน — สถานะล่าสุดต่อผู้สมัคร (คีย์ = source#ref) ต่อใบขอที่เปิดอยู่
  const [proposedByKey, setProposedByKey] = useState<Record<string, ProposedRef>>({});
  const [proposalsByJobId, setProposalsByJobId] = useState<Record<string, CandidateProposal[]>>({});
  const [activeProposalByCandidate, setActiveProposalByCandidate] = useState<Record<string, CandidateProposal>>({});
  const [proposingKey, setProposingKey] = useState<string | null>(null);
  const [proposeError, setProposeError] = useState<string | null>(null);
  const [proposalActionDraft, setProposalActionDraft] = useState<ProposalActionDraft | null>(null);
  const [proposalOperatorName, setProposalOperatorName] = useState('');
  const [proposalDecisionReason, setProposalDecisionReason] = useState('');
  const [proposalFormBusy, setProposalFormBusy] = useState(false);
  const [rosterOperatorNames, setRosterOperatorNames] = useState<string[]>([]);
  // ผู้สมัครถูกจองอยู่กับใบขออื่นแล้ว (409 จาก backend) — ให้เลือกยกเลิกอันเดิมแล้วจองใบนี้แทน
  const [conflictInfo, setConflictInfo] = useState<{
    message: string;
    conflict: ProposalConflictInfo;
    operatorName: string;
    decisionReason: string;
    retry: () => Promise<void>;
  } | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  // #3 กันเสนอซ้ำ — ซ่อนคนที่เสนอ/จอง/ลงแล้ว
  const [hideProposed, setHideProposed] = useState(false);
  // แสดงทางเลือกนอกพื้นที่/ห่างไกลเป็นค่าเริ่มต้น แต่ไม่นับรวมเป็น AI แนะนำ
  const [showDistantCandidates, setShowDistantCandidates] = useState(true);
  /**
   * คนที่ "ปฏิเสธงานใบนี้" ไปแล้ว — ซ่อนจากรายการของใบนี้ (เจ้าของสั่ง 11 ส.ค. 2569:
   * "ถ้าปฏิเสธงานไหนก็ไม่ต้องโชว์งานนั้นอีกและบันทึกว่าปฏิเสธงานนั้น ๆ")
   *
   * ⚠️ ซ่อน **เฉพาะใบนี้** ไม่ใช่ทั้งระบบ — ปฏิเสธงานนี้ไม่ได้แปลว่าเลิกหางาน
   * (นิยามเดียวกับ `declinedScope: 'job'` ใน callFollowupPolicy: ใบอื่นยังเสนอได้)
   * ส่วน "ไม่หางานแล้ว" (`scope: 'all'`) จัดการด้วยการพักเบอร์ที่ฝั่ง server อยู่แล้ว
   *
   * ⚠️ ซ่อนแบบ **ยังกดดูได้** ไม่ใช่ลบทิ้งจากสายตา — เจ้าหน้าที่ต้องตอบได้ว่า
   * "คนที่หายไปคือใคร ทำไมหาย" ไม่งั้นจะกลายเป็นข้อมูลหายเงียบซึ่งเป็นสิ่งที่
   * โปรเจกต์นี้กันมาตลอด · ค่าเริ่มต้นคือซ่อน ตามที่สั่ง
   */
  const [showDeclined, setShowDeclined] = useState(false);
  const [branchEditorOpen, setBranchEditorOpen] = useState(false);
  const [branchEditAgeMin, setBranchEditAgeMin] = useState('');
  const [branchEditAgeMax, setBranchEditAgeMax] = useState('');
  const [branchEditGender, setBranchEditGender] = useState('');
  const [branchDrafts, setBranchDrafts] = useState<UnitBranchOverride[]>([]);
  const [branchSaveBusy, setBranchSaveBusy] = useState(false);
  const [branchGeocodeBusyId, setBranchGeocodeBusyId] = useState<string | null>(null);
  const [branchEditorError, setBranchEditorError] = useState<string | null>(null);
  // #1 คำขอโพสหางานใหม่ — สร้าง ID ให้ทีมคอนเทนต์/สรรหารับไปทำต่อ
  const [jobPostingByJobId, setJobPostingByJobId] = useState<Record<string, JobPostingRequest>>({});
  /** คำขอ active ทุกประเภทต่อใบ — ใบเดียวมีได้ทั้ง Content และ Scraping (migration 080) */
  const [jobPostingsByJobId, setJobPostingsByJobId] = useState<Record<string, JobPostingRequest[]>>({});
  // ยืนยันก่อน "ค้นหาใหม่" (Rematching) — กันกดโดนแล้วสั่งคิดใหม่ทับผลเดิมโดยไม่ตั้งใจ
  const [rematchConfirmJobId, setRematchConfirmJobId] = useState<string | null>(null);
  /**
   * ยืนยันก่อนกด "หาคนเพิ่ม + ส่ง AI โทร"
   *
   * 🔴 ปุ่มนี้ **ยิงสายจริงทันที** (ค้นเจอ → เข้าคิว Lumos เขียว+เหลือง ไม่ต้องอนุมัติ)
   * แต่เดิมไม่มีการถามก่อนเลย ต่างจากปุ่มส่งโทรอื่นในหน้าเดียวกันที่มี popup ครบ
   * — กติกาโปรเจกต์: ปุ่มที่โทรหาคนจริงต้องเห็นสิ่งที่จะเกิดก่อนกด (กู้คืนไม่ได้)
   */
  const [irSendConfirmJobId, setIrSendConfirmJobId] = useState<string | null>(null);
  /** ใบที่รอผลจาก worker หลังบ้าน — baseline = computed_at เดิม (null = ยังไม่เคยมีผล) */
  const [boardWaitingById, setBoardWaitingById] = useState<Record<string, { baseline: string | null }>>({});

  // ── ส่งให้ Lumos โทร แบบคนติ๊กเลือกเอง (ไม่ส่งอัตโนมัติแล้ว) + ผลการโทรต่อคน
  /** สถานะการโทรต่อคนของใบขอที่เปิดอยู่ — คีย์ = person_ref ('card-<id>' / 'ir-<id>') */
  const [lumosStatusByRef, setLumosStatusByRef] = useState<Record<string, LumosCallStatus>>({});
  const [lumosSelectedBoard, setLumosSelectedBoard] = useState<number[]>([]);
  const [lumosSelectedIrecruit, setLumosSelectedIrecruit] = useState<number[]>([]);
  const [lumosConfirmOpen, setLumosConfirmOpen] = useState(false);
  /** popup "คนนี้แมทหลายงาน — ส่งไปงานไหนบ้าง" (เจ้าของสั่ง 12 ส.ค. 2569) */
  const [jobPickOpen, setJobPickOpen] = useState(false);
  /** งาน "อื่น" (นอกจากใบที่เปิด) ที่เลือกส่งเพิ่มต่อคน — คีย์ = card_id */
  const [extraJobsByCard, setExtraJobsByCard] = useState<Record<number, string[]>>({});
  const [lumosSending, setLumosSending] = useState(false);
  /** กำลังตั้งคิวเป็นชุด — แยกจาก lumosSending เพราะเป็นคนละปุ่มคนละปลายทาง */
  const [batchCreating, setBatchCreating] = useState(false);
  /**
   * ชุดที่ "ผู้ใช้คนนี้เพิ่งตั้งคิวในหน้านี้" — ไว้โชว์แถบนับถอยหลัง + ปุ่มยกเลิก
   * ไม่ได้ไปดึงรายการชุดทั้งระบบมา (นั่นคือแผงอนุมัติที่เจ้าของสั่งเอาออก)
   * ออกจากหน้าไปแล้วแถบหาย — ชุดยังเดินตามเวลาของมันต่อ ซึ่งตั้งใจให้เป็นแบบนั้น
   */
  const [pendingBatches, setPendingBatches] = useState<CallBatch[]>([]);
  const [batchCancellingId, setBatchCancellingId] = useState<string | null>(null);

  /* ⚠️ เคยอ่านโหมดส่งงาน (`dispatchModeCfg`) มาซ่อนปุ่ม "ส่ง AI โทร" ตอนจุดนั้นเปิดโหมด
     assist — โหมด assist ถูกถอดทิ้ง 11 ส.ค. 2569 พร้อมลูปอนุมัติ ตัวแปรนี้จึงตายตาม
     ตอนนี้ทั้งสองปุ่มโชว์เสมอ: "ส่ง AI โทร" = เข้าคิวทันที · "ตั้งคิวโทร" = หน่วง 10 นาที
     ถอนคำได้ — ไม่มีนโยบายอะไรที่ทำให้สองปุ่มขัดกันเองอีกแล้ว */
  const [lumosError, setLumosError] = useState<string | null>(null);
  const [lumosNotice, setLumosNotice] = useState<string | null>(null);
  /** กำลังวนจับล็อก "เก็บไปโทรเอง" — กันกดซ้ำระหว่างลูป */
  const [holdingSelf, setHoldingSelf] = useState(false);
  const [lumosExpandedRef, setLumosExpandedRef] = useState<string | null>(null);
  const [lumosCancellingRef, setLumosCancellingRef] = useState<string | null>(null);
  // หน้าต่างเลือกคนจาก pool "คนของเรา" — ใช้ตอนมีคนเพิ่มเข้ามาทีหลังแล้วใบขอด่วน
  // (รายชื่อในใบคือผลแมทรอบล่าสุด คนที่เพิ่งเข้าฐานทีหลังยังไม่อยู่ในนั้น
  //  ต้องค้นจาก pool แล้วดันเข้าคิวเอง — ไม่ใช่เพราะ auto-send เพราะโหมด auto ปิดอยู่ทุกจุด)
  const [lumosPickerOpen, setLumosPickerOpen] = useState(false);
  const [lumosPool, setLumosPool] = useState<LumosPoolCandidate[]>([]);
  const [lumosPoolLoading, setLumosPoolLoading] = useState(false);
  const [lumosPoolSearch, setLumosPoolSearch] = useState('');
  const [lumosInterviewPriority, setLumosInterviewPriority] = useState<'high' | 'medium' | 'low'>('medium');

  const lumosSelectedCount = lumosSelectedBoard.length + lumosSelectedIrecruit.length;

  /**
   * ในจำนวนที่ติ๊ก มีกี่คนที่ **ส่ง AI ได้จริง** (ยังไม่เคยเข้าคิวใบนี้) และกี่คนที่
   * **เก็บไปโทรเองได้** (ยังไม่มีใครถือ) — ตั้งแต่ 13 ส.ค. 2569 ติ๊กได้ทุกคนที่มีเบอร์
   * แล้วมาแยกที่ปุ่มแทน (เจ้าของทักว่า "กดติ๊กเลือกไม่ได้" เพราะเดิมปิดช่องติ๊ก
   * ตั้งแต่แรกเมื่อส่ง AI ไปแล้ว ทำให้เก็บไปโทรเองไม่ได้ไปด้วยทั้งที่เป็นคนละเรื่อง)
   */
  const lumosSelectedSendable = useMemo(() => {
    const board = lumosSelectedBoard.filter((id) => !lumosStatusByRef[boardPersonRef(id)]).length;
    const ir = lumosSelectedIrecruit.filter((id) => !lumosStatusByRef[irecruitPersonRef(id)]).length;
    return board + ir;
  }, [lumosSelectedBoard, lumosSelectedIrecruit, lumosStatusByRef]);

  const lumosSelectedHoldable = useMemo(() => {
    // `holdByRef` คีย์ด้วย person_ref เต็มตัว (card-N/ir-N) — board กับ ir แยกคีย์ ไม่ชนกัน
    const board = lumosSelectedBoard.filter((id) => !holdByRef[boardPersonRef(id)]).length;
    const ir = lumosSelectedIrecruit.filter((id) => !holdByRef[irecruitPersonRef(id)]).length;
    return board + ir;
  }, [lumosSelectedBoard, lumosSelectedIrecruit, holdByRef]);

  /**
   * person_ref ของคนที่ปฏิเสธ "ใบขอที่เปิดอยู่" — มาจากผลโทรของใบนี้ที่หน้าโหลดอยู่แล้ว
   * (`GET /api/lumos/dispatch?jobId=` → `listLumosCallStatusForJob`) ไม่ต้องยิงเพิ่ม
   *
   * ⚠️ ฝั่ง server อ่าน outcome ด้วย `coalesce(last_outcome, result->>'outcome')` แล้ว
   * ถ้าวันไหนมีคนแก้กลับไปอ่าน `result` ทางเดียว คนที่ปฏิเสธจะโผล่กลับมาให้เสนอใหม่
   * แบบเงียบ ๆ (ผลที่คนบันทึกเขียนแค่ last_outcome · ตั้งโทรซ้ำก็ล้าง result ทิ้ง)
   */
  const declinedRefs = useMemo(() => {
    const out = new Set<string>();
    for (const row of Object.values(lumosStatusByRef)) {
      if (row.outcome === 'declined') out.add(row.person_ref);
    }
    return out;
  }, [lumosStatusByRef]);

  /**
   * ⚠️ **นับเฉพาะคนที่ถูกซ่อนออกจากรายการนี้จริง ๆ** ไม่ใช่ทุกคนที่เคยปฏิเสธใบนี้
   *
   * เจอตอนตรวจกับข้อมูลจริง: ใบ OPL6907083 มีคนปฏิเสธ 1 คน (card-1756) แต่คนนั้น
   * **ไม่ได้อยู่ในผลแมทรอบปัจจุบันแล้ว** — แถบจึงขึ้นว่า "ซ่อนไว้ 1 คน" ทั้งที่ไม่ได้
   * ซ่อนใครเลย และกด "ดูว่าใครบ้าง" ก็ไม่มีใครโผล่ · เป็นอาการ "เลขถูกแต่ตอบผิดคำถาม"
   * แบบเดียวกับที่เจ้าของเคยทักเรื่อง funnel หน้า Follow (โชว์ 5,307 ทั้งที่ส่งเอง 1 คน)
   *
   * นับจากผลแมทที่กำลังจะแสดงจริง หลังผ่านตัวกรองตัวอื่นครบแล้ว
   */
  const hiddenDeclinedCount = useMemo(() => {
    if (!jobDetail) return 0;
    const board = (boardMatchById[jobDetail.id]?.matches ?? []).filter(
      (m) =>
        (showDistantCandidates || isRecommendedTier(m.tier)) &&
        !(hideProposed && proposedByKey[proposalKey('board', m.card_id)]) &&
        declinedRefs.has(boardPersonRef(m.card_id)),
    ).length;
    const ir = (irMatchById[jobDetail.id]?.matches ?? []).filter(
      (m) =>
        (showDistantCandidates || isRecommendedTier(m.tier)) &&
        !(hideProposed && proposedByKey[proposalKey('irecruit', m.id)]) &&
        declinedRefs.has(irecruitPersonRef(m.id)),
    ).length;
    return board + ir;
  }, [
    jobDetail,
    boardMatchById,
    irMatchById,
    declinedRefs,
    showDistantCandidates,
    hideProposed,
    proposedByKey,
  ]);

  /**
   * "อนุมัติทั้งใบ" — ทุกคนที่กำลังแสดงอยู่ในใบนี้และส่งได้จริง
   * (เจ้าของสั่ง 11 ส.ค. 2569: "กดอนุมัติทั้งใบงานให้ AI โทร หรือเลือกแล้วกดส่งก็ได้")
   *
   * ⚠️ ใช้เงื่อนไข "ส่งได้" **ชุดเดียวกับช่องติ๊ก** เป๊ะ (มีเบอร์ · ยังไม่เคยเข้าคิวใบนี้ ·
   * ไม่มีเจ้าหน้าที่ถืออยู่) ไม่งั้นกดอนุมัติทั้งใบแล้วได้จำนวนไม่ตรงกับที่ติ๊กเองทีละคน
   * ซึ่งอธิบายให้ผู้ใช้ไม่ได้ · และไม่รวมคนที่ปฏิเสธใบนี้ไปแล้ว (ถูกซ่อนอยู่)
   */
  // 🔴 ส่งทั้งใบ = เฉพาะคนที่ AI แนะนำ (เขียว/เหลือง) แม้จอโชว์คนห่างไกลอยู่ (QA 15 พ.ย. 2569)
  // เดิมตามสวิตช์โชว์คนไกล (เปิดเป็นค่าเริ่ม) ⇒ ป๊อปบอก "AI แนะนำ 2" แต่ปุ่มส่ง 4 รวมคนไกล/Drop · คนไกลติ๊กส่งเองทีละคนได้
  const approveAllTargets = useMemo(() => {
    if (!jobDetail) return { board: [] as number[], irecruit: [] as number[] };
    const board = (boardMatchById[jobDetail.id]?.matches ?? [])
      .filter(
        (m) =>
          isRecommendedTier(m.tier) &&
          !(hideProposed && proposedByKey[proposalKey('board', m.card_id)]) &&
          !declinedRefs.has(boardPersonRef(m.card_id)) &&
          Boolean(m.mobile) &&
          !lumosStatusByRef[boardPersonRef(m.card_id)] &&
          !holdByRef[boardPersonRef(m.card_id)],
      )
      .map((m) => m.card_id);
    const irecruit = (irMatchById[jobDetail.id]?.matches ?? [])
      .filter(
        (m) =>
          isRecommendedTier(m.tier) &&
          !(hideProposed && proposedByKey[proposalKey('irecruit', m.id)]) &&
          !declinedRefs.has(irecruitPersonRef(m.id)) &&
          Boolean(m.phone_number) &&
          !lumosStatusByRef[irecruitPersonRef(m.id)] &&
          !holdByRef[irecruitPersonRef(m.id)],
      )
      .map((m) => m.id);
    return { board, irecruit };
  }, [
    jobDetail,
    boardMatchById,
    irMatchById,
    declinedRefs,
    hideProposed,
    proposedByKey,
    lumosStatusByRef,
    holdByRef,
  ]);

  const approveAllCount = approveAllTargets.board.length + approveAllTargets.irecruit.length;

  /**
   * คนที่ AI แมทให้ทั้งหมด (ก่อนตัดคนที่ส่งแล้ว/ถูกถือ) — ใช้เลือกเหตุผลของปุ่ม
   * "ส่งทั้งหมดที่แมท" ตอนเป็น 0: มีคนแมทแต่ส่งครบแล้ว ≠ ยังไม่มีคนแมทเลย
   */
  const matchedTotalCount = useMemo(() => {
    if (!jobDetail) return 0;
    return (
      (boardMatchById[jobDetail.id]?.matches ?? []).length +
      (irMatchById[jobDetail.id]?.matches ?? []).length
    );
  }, [jobDetail, boardMatchById, irMatchById]);

  /**
   * "ส่งทั้งหมดที่แมท" = ติ๊กให้ครบแล้วเข้าเส้นทางส่งเส้นเดียวกับการติ๊กเอง
   * ⚠️ **ต้องผ่านหน้าต่างยืนยันเสมอ** — ปุ่มนี้ยิงสายจริงทีเดียวหลายสิบคน
   * หน้าต่างนั้นโชว์รายชื่อ+เบอร์ทุกคนและเตือนว่า "AI จะโทรหาคนเหล่านี้จริง" อยู่แล้ว
   * ⚠️ ส่ง targets.board เข้า beginSendFlow ตรง ๆ — state เพิ่งถูก set ใน tick นี้
   * ยังอ่านค่าใหม่ไม่ได้ (เดิมข้าม beginSendFlow ไปเลย จึงไม่มี popup เลือกงานเพิ่ม)
   */
  const approveWholeJob = () => {
    if (approveAllCount === 0) return;
    setLumosSelectedBoard(approveAllTargets.board);
    setLumosSelectedIrecruit(approveAllTargets.irecruit);
    beginSendFlow(approveAllTargets.board);
  };

  /** ชื่อ/เบอร์ของ card_id ที่เลือก — หาจากผลแมทก่อน ไม่เจอค่อยดูใน pool (คนเพิ่มใหม่) */
  const boardPersonLabel = (cardId: number): { name: string; phone: string | null } => {
    const fromMatch = (boardMatchById[jobDetail?.id ?? '']?.matches ?? []).find((m) => m.card_id === cardId);
    if (fromMatch) return { name: fromMatch.full_name, phone: fromMatch.mobile };
    const fromPool = lumosPool.find((c) => c.card_id === cardId);
    if (fromPool) return { name: fromPool.full_name, phone: fromPool.mobile };
    return { name: `การ์ด #${cardId}`, phone: null };
  };

  const openLumosPicker = async () => {
    if (!jobDetail) return;
    setLumosPickerOpen(true);
    setLumosPoolSearch('');
    setLumosPoolLoading(true);
    setLumosError(null);
    try {
      const { items, pool } = await listLumosCallStatusWithPool(jobDetail.id);
      setLumosStatusByRef(indexLumosCallStatus(items));
      setLumosPool(pool);
    } catch (e) {
      setLumosError(friendlyErrorText(e, 'โหลดรายชื่อคนของเราไม่สำเร็จ'));
    } finally {
      setLumosPoolLoading(false);
    }
  };

  const clearLumosSelection = () => {
    setLumosSelectedBoard([]);
    setLumosSelectedIrecruit([]);
    // งานอื่นที่เลือกไว้ใน popup ผูกกับการติ๊กรอบนี้ — ล้างพร้อมกันเสมอ
    setExtraJobsByCard({});
  };

  const toggleLumosBoard = (cardId: number) =>
    setLumosSelectedBoard((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );

  const toggleLumosIrecruit = (id: number) =>
    setLumosSelectedIrecruit((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const loadLumosStatus = async (jobId: string) => {
    try {
      setLumosStatusByRef(indexLumosCallStatus(await listLumosCallStatus(jobId)));
    } catch {
      // ไม่ให้ล้มการเปิดใบขอ — แค่ไม่มีป้ายผลการโทร
      setLumosStatusByRef({});
    }
  };

  /**
   * ตั้งคนที่ติ๊กไว้เป็น "ชุดคิวโทร" — เข้าคิวจริงเมื่อพ้นช่วงถอนคำ
   *
   * ⚠️ ไม่มีขั้นอนุมัติแล้ว (เจ้าของเคาะ 11 ส.ค. 2569) — API ตอบกลับมาเป็นชุดที่
   * `approved` พร้อม `releaseAt` อยู่ข้างหน้า · ตัวกันพลาดคือแถบถอนคำ ไม่ใช่คนอนุมัติ
   *
   * ⚠️ หนึ่งชุด = หนึ่งช่อง (บอร์ด→reminder · iRecruit→interview) API ตอบ 400 ถ้าส่งปนกัน
   * เลือกปนสองฝั่งจึงต้องยิงสองครั้ง = ได้ 2 ชุด ไม่ใช่ชุดเดียว
   * ถ้าครั้งที่สองล้ม ชุดแรกที่สร้างไปแล้วยังอยู่ — บอกผู้ใช้ตรง ๆ ว่าอะไรสำเร็จไปแล้ว
   * จะได้ไม่กดซ้ำจนเกิดชุดซ้อน (และชุดแรกก็ยังโผล่ในแถบถอนคำให้กดยกเลิกได้)
   */
  const createBatchFromSelection = async () => {
    if (!jobDetail || lumosSelectedCount === 0) return;
    setBatchCreating(true);
    setLumosError(null);
    setLumosNotice(null);
    const done: string[] = [];
    const created: CallBatch[] = [];
    try {
      if (lumosSelectedBoard.length > 0) {
        created.push(await createCallBatch({ jobId: jobDetail.id, boardCardIds: lumosSelectedBoard }));
        done.push(`คนของเรา ${lumosSelectedBoard.length} คน`);
      }
      if (lumosSelectedIrecruit.length > 0) {
        created.push(await createCallBatch({ jobId: jobDetail.id, irecruitIds: lumosSelectedIrecruit }));
        done.push(`iRecruit ${lumosSelectedIrecruit.length} คน`);
      }
      clearLumosSelection();
      setLumosNotice(
        `ตั้งคิวโทรแล้ว — ${done.join(' · ')} · เข้าคิวจริงในอีก ${CALL_BATCH_UNDO_MINUTES} นาที ยกเลิกได้จากแถบด้านล่าง`,
      );
    } catch (e) {
      const msg = friendlyErrorText(e, 'ตั้งคิวไม่สำเร็จ');
      setLumosError(done.length > 0 ? `${msg} (ที่ตั้งคิวสำเร็จแล้ว: ${done.join(' · ')})` : msg);
    } finally {
      // ชุดที่สร้างทันก่อนล้มต้องเข้าแถบถอนคำด้วย ไม่งั้นของที่ยิงไปแล้วไม่มีทางถอน
      if (created.length > 0) setPendingBatches((prev) => [...prev, ...created]);
      setBatchCreating(false);
    }
  };

  /** ถอนคำ — ยกเลิกชุดที่ยังไม่ถึงเวลาปล่อย (ชุดที่ปล่อยไปแล้ว API ตอบ 409) */
  const cancelPendingBatch = async (batchId: string) => {
    setBatchCancellingId(batchId);
    setLumosError(null);
    try {
      await cancelCallBatch(batchId, 'ถอนคำจากหน้า Matching');
      setPendingBatches((prev) => prev.filter((b) => b.id !== batchId));
      setLumosNotice('ยกเลิกชุดแล้ว — ไม่มีใครถูกโทรจากชุดนี้');
    } catch (e) {
      setLumosError(friendlyErrorText(e, 'ยกเลิกไม่สำเร็จ'));
    } finally {
      setBatchCancellingId(null);
    }
  };

  /**
   * ก่อนเปิดหน้าต่างยืนยันส่ง AI โทร — คนที่ติ๊กไว้ถ้าแมทหลายงาน ต้องมี popup
   * ให้เลือกก่อนว่าจะส่งไปงานไหนบ้าง (เจ้าของสั่ง 12 ส.ค. 2569)
   * ไม่มีใครแมทหลายงาน = ข้ามไปหน้าต่างยืนยันเลยเหมือนเดิม
   */
  /**
   * ⚠️ รับ boardIds เข้ามาได้ เพราะ "ส่งทั้งหมดที่แมท" เพิ่งเรียก setLumosSelectedBoard
   * ใน tick เดียวกัน — อ่านจาก state ตรง ๆ จะได้ค่าเก่า (stale) แล้วข้าม popup
   * "คนนี้แมทหลายงาน" ทั้งที่เป็นทางที่เจอเคสนั้นบ่อยที่สุด
   */
  const beginSendFlow = (boardIds: number[] = lumosSelectedBoard) => {
    const multi = boardIds.filter(
      (cardId) => (jobMatchesByCard[String(cardId)] ?? []).length >= 2,
    );
    if (multi.length === 0) {
      setExtraJobsByCard({});
      setLumosConfirmOpen(true);
      return;
    }
    // ค่าเริ่มต้น: ส่งเฉพาะใบที่เปิดอยู่ (ใบอื่นให้คนเลือกติ๊กเพิ่มเอง — ไม่เดาแทน)
    setExtraJobsByCard({});
    setJobPickOpen(true);
  };

  const sendSelectedToLumos = async () => {
    if (!jobDetail || lumosSelectedCount === 0) return;
    setLumosSending(true);
    setLumosError(null);
    setLumosNotice(null);
    try {
      const result = await dispatchLumosCalls({
        jobId: jobDetail.id,
        boardCardIds: lumosSelectedBoard,
        irecruitIds: lumosSelectedIrecruit,
        ...(lumosSelectedIrecruit.length > 0 ? { priority: lumosInterviewPriority } : {}),
      });
      // ส่งไป "งานอื่น" ที่เลือกไว้ใน popup — ยิงทีละใบ (API รับทีละ jobId)
      // ใบไหนล้มไม่ดึงทั้งก้อนลง: รวมผลแล้วรายงานตรง ๆ ว่าใบไหนไม่สำเร็จ
      const extraByJob = new Map<string, number[]>();
      for (const [cardIdStr, jobIds] of Object.entries(extraJobsByCard)) {
        const cardId = Number(cardIdStr);
        if (!lumosSelectedBoard.includes(cardId)) continue;
        for (const jid of jobIds) {
          if (jid === jobDetail.id) continue;
          extraByJob.set(jid, [...(extraByJob.get(jid) ?? []), cardId]);
        }
      }
      let extraQueued = 0;
      const extraFailed: string[] = [];
      for (const [jid, cardIds] of extraByJob) {
        try {
          const r = await dispatchLumosCalls({ jobId: jid, boardCardIds: cardIds, irecruitIds: [] });
          extraQueued += r.queued;
        } catch {
          const label =
            (jobMatchesByCard[String(cardIds[0])] ?? []).find((j) => j.jobId === jid)?.requestNo ?? jid;
          extraFailed.push(label);
        }
      }
      setExtraJobsByCard({});
      setLumosStatusByRef(indexLumosCallStatus(result.items));
      // pool ที่โหลดไว้ต้องรู้ว่าคนเหล่านี้ส่งแล้ว ไม่งั้นเปิด picker ซ้ำจะยังติ๊กได้
      const justSent = new Set(lumosSelectedBoard);
      setLumosPool((prev) =>
        prev.map((c) => (justSent.has(c.card_id) ? { ...c, already_sent: true } : c)),
      );
      clearLumosSelection();
      setLumosConfirmOpen(false);
      const parts = [`เข้าคิว AI โทร ${result.queued} คน`];
      if (result.duplicated.length > 0) parts.push(`เคยส่งไปแล้ว ${result.duplicated.length} คน (ไม่ส่งซ้ำ)`);
      if (result.skipped.length > 0) {
        parts.push(
          `ส่งไม่ได้ ${result.skipped.length} คน: ${result.skipped.map((s) => s.name).join(', ')} — ${result.skipped[0].reason}`,
        );
      }
      if (extraQueued > 0) parts.push(`ส่งไปงานอื่นที่เลือกไว้อีก ${extraQueued} รายการ`);
      if (extraFailed.length > 0) parts.push(`ส่งไปงาน ${extraFailed.join(', ')} ไม่สำเร็จ`);
      setLumosNotice(parts.join(' · '));
    } catch (e) {
      setLumosError(friendlyErrorText(e, 'ส่ง AI โทรไม่สำเร็จ'));
    } finally {
      setLumosSending(false);
    }
  };

  /**
   * "เก็บไปโทรเอง" — จับ call hold ให้ตัวเองแทนส่ง AI (เจ้าของเคาะ 11 ส.ค. 2569 รอบหก)
   * วน**ทีละคน** (sequential) — เลือกคนเดียวกันจากสองแหล่ง เบอร์เดียวกันตัวหลังจะเจอ
   * 409 ของตัวเราเอง ซึ่ง summarize นับเป็น "อยู่ในถังอยู่แล้ว" ไม่ใช่ conflict
   * ล็อกสำเร็จ = AI ไม่โทรทับ (insertQueueItems กรองเบอร์ที่ถูกถือทุกเส้นอยู่แล้ว)
   */
  /** `only` = ปุ่มบนแถว (โฉมใหม่ 26 พ.ย. 2569 แบบหน้าผู้สมัคร) — เก็บคนนั้นคนเดียว ไม่ยุ่งกับที่ติ๊กไว้ */
  const holdSelectedForSelf = async (only?: { board: number[]; irecruit: number[] }) => {
    const boardIds = only?.board ?? lumosSelectedBoard;
    const irIds = only?.irecruit ?? lumosSelectedIrecruit;
    if (!jobDetail || boardIds.length + irIds.length === 0 || holdingSelf) return;
    setHoldingSelf(true);
    setLumosError(null);
    setLumosNotice(null);
    try {
      const targets: HoldTarget[] = [
        ...boardIds.map((cardId): HoldTarget => {
          const m = openJobMatches?.find((x) => x.card_id === cardId);
          return {
            candidateRef: String(cardId),
            candidateName: m?.full_name ?? null,
            phone: m?.mobile ?? null,
            jobId: jobDetail.id,
            requestNo: jobDetail.request_no ?? null,
            source: 'board',
          };
        }),
        ...irIds.map((id): HoldTarget => {
          const m = openJobIrMatches?.find((x) => x.id === id);
          return {
            candidateRef: String(id),
            candidateName: m?.full_name ?? null,
            phone: m?.phone_number ?? null,
            jobId: jobDetail.id,
            requestNo: jobDetail.request_no ?? null,
            source: 'irecruit',
          };
        }),
      ];
      const { ready, noPhone, noJob } = partitionHoldTargets(targets);
      const results: Array<{ target: HoldTarget; result: Awaited<ReturnType<typeof acquireCallHold>> }> = [];
      for (const t of ready) {
        const result = await acquireCallHold({
          phone: t.phone!,
          source: t.source,
          candidateRef: t.candidateRef,
          candidateName: t.candidateName,
          jobId: t.jobId!,
          requestNo: t.requestNo ?? null,
        });
        results.push({ target: t, result });
        // อัปเดตป้าย 🔒 ทันที — คีย์ด้วย person_ref เต็มตัวตาม source ของการ์ดที่เลือก
        // (card-N/ir-N) ให้ตรงกับฝั่ง read · id ดิบชนกันข้าม board/iRecruit
        const hold = result.ok ? result.hold : result.heldBy;
        if (hold) setHoldByRef((prev) => ({ ...prev, [holdRefKey(t.source, t.candidateRef)]: hold }));
      }
      if (only) {
        setLumosSelectedBoard((prev) => prev.filter((id) => !only.board.includes(id)));
        setLumosSelectedIrecruit((prev) => prev.filter((id) => !only.irecruit.includes(id)));
      } else clearLumosSelection();
      const summary = summarizeAcquireResults({
        results,
        viewerName: user?.email ?? null,
        skippedNoPhone: noPhone.length,
        skippedNoJob: noJob.length,
      });
      // คนของเรา (บอร์ด) = แท็บการติดต่อของหน้านี้ · คนที่ยังไม่สมัคร (iRecruit) = แท็บการติดต่อของกล่องงาน (แยกเลนตามกติกา 16 ส.ค.)
      const where = [
        ready.some((t) => t.source === 'board') ? 'คนของเราอยู่แท็บ "การติดต่อ"' : null,
        ready.some((t) => t.source === 'irecruit') ? 'คนที่ยังไม่สมัครอยู่แท็บ "การติดต่อ" ของกล่องงาน' : null,
      ].filter(Boolean);
      setLumosNotice(where.length ? `${summary} — ${where.join(' · ')}` : summary);
    } catch (e) {
      setLumosError(friendlyErrorText(e, 'เก็บเข้าถังโทรไม่สำเร็จ'));
    } finally {
      setHoldingSelf(false);
    }
  };

  const cancelLumosForRef = async (row: LumosCallStatus) => {
    if (!jobDetail) return;
    setLumosCancellingRef(row.person_ref);
    setLumosError(null);
    try {
      const items = await cancelLumosCall({
        jobId: jobDetail.id,
        channel: row.channel,
        ref: row.person_ref,
      });
      setLumosStatusByRef(indexLumosCallStatus(items));
      setLumosNotice('ยกเลิกการส่งแล้ว');
    } catch (e) {
      setLumosError(friendlyErrorText(e, 'ยกเลิกไม่สำเร็จ'));
    } finally {
      setLumosCancellingRef((cur) => (cur === row.person_ref ? null : cur));
    }
  };

  useEffect(() => {
    apiFetch('/api/matching/board-candidates?pool=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.pool) setPool(d.pool);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch('/api/job-staff')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return;
        const names = [
          ...(Array.isArray(data.recruiters) ? data.recruiters : []),
          ...(Array.isArray(data.screeners) ? data.screeners : []),
          ...(Array.isArray(data.opls) ? data.opls : []),
        ].filter((name): name is string => typeof name === 'string' && Boolean(name.trim()));
        setRosterOperatorNames(names);
      })
      .catch(() => {});
  }, []);

  const proposalOperatorOptions = useMemo(() => {
    const names = [
      user?.full_name,
      user?.email,
      ...rosterOperatorNames,
      jobDetail?.recruiter_name,
      jobDetail?.screener_name,
      jobDetail?.opl_name,
    ];
    const unique = new Map<string, string>();
    for (const name of names) {
      const trimmed = name?.trim();
      if (trimmed && !unique.has(trimmed.toLowerCase())) unique.set(trimmed.toLowerCase(), trimmed);
    }
    return [...unique.values()].sort((a, b) => a.localeCompare(b, 'th'));
  }, [jobDetail, rosterOperatorNames, user]);

  const refreshActiveProposals = async () => {
    const items = await listActiveProposals();
    const next: Record<string, CandidateProposal> = {};
    for (const item of items) next[proposalKey(item.source, item.candidate_ref)] = item;
    setActiveProposalByCandidate(next);
  };

  useEffect(() => {
    if (jobs.length === 0) return;
    let cancelled = false;
    void listProposalsForJobs(jobs.map((job) => job.id)).then((byJob) => {
      if (!cancelled) {
        // ในโหมด server ใช้ serverItems (เปลี่ยนตามหน้า) → สะสมแทน replace
        // เพื่อไม่ให้ proposal ของหน้าก่อนหายเมื่อเปลี่ยนหน้า
        if (MATCHING_SERVER_LIST_ENABLED) {
          setProposalsByJobId((prev) => ({ ...prev, ...byJob }));
        } else {
          setProposalsByJobId(byJob);
        }
      }
    });
    void refreshActiveProposals();
    return () => {
      cancelled = true;
    };
  }, [jobs]);

  const syncSavedProposal = (saved: CandidateProposal) => {
    setProposedByKey((prev) => ({
      ...prev,
      [proposalKey(saved.source, saved.candidate_ref)]: proposalRefFromItem(saved),
    }));
    setProposalsByJobId((prev) => {
      const list = prev[saved.job_id] ?? [];
      const nextList = [saved, ...list.filter((item) => item.id !== saved.id)];
      return { ...prev, [saved.job_id]: nextList };
    });
    void refreshActiveProposals();
  };

  const clearBoardWaiting = (jobId: string) =>
    setBoardWaitingById((prev) => {
      if (!(jobId in prev)) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });

  // AI คิดที่ worker หลังบ้านเท่านั้น — GET นี้แค่ดึงผลที่ค้นเสร็จแล้ว (หรือส่งใบเข้าคิวถ้ายังไม่มี)
  const fetchBoardMatch = async (jobId: string, refresh = false) => {
    setBoardLoadingId(jobId);
    setBoardErrorById((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    try {
      const params = new URLSearchParams({ jobId });
      if (refresh) params.set('refresh', '1');
      const r = await apiFetch(`/api/matching/board-candidates?${params.toString()}`);
      if (!r.ok) {
        const data = (await r.json().catch(() => ({}))) as { message?: string; detail?: string; error?: string };
        throw new Error(data.message || data.detail || data.error || `ค้นหาไม่สำเร็จ (HTTP ${r.status})`);
      }
      const data = (await r.json()) as BoardMatchResponse;
      if (data.pending) {
        if (data.worker_active === false) {
          setBoardErrorById((prev) => ({
            ...prev,
            [jobId]: 'ระบบค้นหาหลังบ้านปิดอยู่ — ต้องเปิด MATCH_PRECOMPUTE_ENABLED บนเซิร์ฟเวอร์ก่อนจึงจะมีผลใหม่',
          }));
          return;
        }
        setBoardWaitingById((prev) => ({ ...prev, [jobId]: { baseline: null } }));
        return;
      }
      setBoardMatchById((prev) => ({ ...prev, [jobId]: data }));
      if (data.refresh_queued) {
        // สั่งคิดใหม่แล้ว — คงผลเดิมไว้ก่อน แล้วรอผลใหม่ (computed_at เปลี่ยน) มาแทน
        setBoardWaitingById((prev) => ({ ...prev, [jobId]: { baseline: data.computed_at ?? null } }));
      } else if (refresh && data.worker_active === false) {
        setBoardErrorById((prev) => ({
          ...prev,
          [jobId]: 'ระบบค้นหาหลังบ้านปิดอยู่ — แสดงผลเดิมไว้ก่อน (ต้องเปิด MATCH_PRECOMPUTE_ENABLED จึงจะคิดใหม่ได้)',
        }));
      } else {
        clearBoardWaiting(jobId);
      }
    } catch (e) {
      setBoardErrorById((prev) => ({ ...prev, [jobId]: friendlyErrorText(e, 'ค้นหาไม่สำเร็จ') }));
    } finally {
      setBoardLoadingId((current) => (current === jobId ? null : current));
    }
  };

  // ระหว่างรอ worker หลังบ้าน — เช็คผลซ้ำทุก 15 วิ เฉพาะใบที่เปิดดูอยู่ (ผลใหม่มาแล้วแสดงเองอัตโนมัติ)
  useEffect(() => {
    const jobId = jobDetail?.id;
    if (!jobId) return;
    const waiting = boardWaitingById[jobId];
    if (!waiting) return;
    const timer = setInterval(async () => {
      try {
        const r = await apiFetch(`/api/matching/board-candidates?jobId=${encodeURIComponent(jobId)}`);
        if (!r.ok) return;
        const data = (await r.json()) as BoardMatchResponse;
        if (data.pending) return;
        if (waiting.baseline && data.computed_at === waiting.baseline) return; // ยังเป็นผลเดิม
        setBoardMatchById((prev) => ({ ...prev, [jobId]: data }));
        clearBoardWaiting(jobId);
      } catch {
        /* เงียบ — รอบถัดไป */
      }
    }, 15_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobDetail?.id, boardWaitingById]);

  // เปิดใบขอ → หาคนของเราอัตโนมัติ + โหลดสถานะการเสนอ/คำขอโพสหางานที่เคยบันทึก
  const openJob = (j: JobRequest) => {
    /**
     * 🔴 เปิดรายละเอียด = **push `?jobId=` ลง URL** (Wave 3.3 · 5 ก.ย. 2569)
     * เดิมเปิดโดยไม่แตะ URL เลย ⇒ กดย้อนกลับแล้ว **หลุดออกจากหน้าทั้งหน้า**
     * ทั้งที่คนใช้แค่อยากปิดแผงกลับไปดูลิสต์เดิม · กติกาเต็มอยู่ที่ `useUrlDialogHistory`
     * แท็บในหน้าใบขอ (`lockedJob`) ไม่แตะ URL — แผงคือทั้งแท็บ ไม่มีอะไรให้ปิด
     */
    if (!locked) jobUrlHistory.openWithUrl(j.id);
    setJobDetail({ ...j, ...(localJobEditsById[j.id] || {}) });
    setEmgConfirmClose(false);
    setEmgCloseError(null);
    setShowDistantCandidates(true);
    setProposeError(null);
    // Lumos: เริ่มใหม่ทุกครั้งที่เปิดใบขอ (การเลือกผูกกับใบขอที่เปิดอยู่ใบเดียว)
    clearLumosSelection();
    setLumosStatusByRef({});
    setLumosError(null);
    setLumosNotice(null);
    setLumosExpandedRef(null);
    setLumosPickerOpen(false);
    setLumosPool([]);
    setLumosPoolSearch('');
    void loadLumosStatus(j.id);
    if (!boardMatchById[j.id] && boardLoadingId !== j.id) void fetchBoardMatch(j.id);
    void listProposalsForJob(j.id).then((items) => {
      setProposedByKey(() => {
        const next: Record<string, ProposedRef> = {};
        for (const p of items) next[proposalKey(p.source, p.candidate_ref)] = proposalRefFromItem(p);
        return next;
      });
      setProposalsByJobId((prev) => ({ ...prev, [j.id]: items }));
    });
    void listActiveJobPostingsForJob(j.id).then((items) => {
      if (items.length > 0) setJobPostingByJobId((prev) => ({ ...prev, [j.id]: items[0] }));
      setJobPostingsByJobId((prev) => ({ ...prev, [j.id]: items }));
    });
  };

  // เปิดจาก URL (?jobId=...) — เช่นลิงก์ "เปิดใบขอ" จากหน้ารายชื่อคนจอง/คำขอโพสหางาน
  // ⚠️ openJob() ไม่ idempotent (ล้าง lumosSelection/lumosStatusByRef/notice) — ต้องมี
  // fired-guard แบบเดียวกับ ?ir=1 · ไม่งั้นตอน ?ir=1 ถูกลบจาก URL (setSearchParams) effect
  // นี้ยิงซ้ำ → openJob เดิมอีกรอบ → ป้ายผลโทร Lumos ทั้งใบหาย + ติ๊กที่เลือกไว้ถูกล้าง
  const openedJobIdRef = React.useRef<string | null>(null);
  // แท็บจับคู่งานของใบขอ — เปิดแผงของใบนั้นครั้งเดียวต่อใบ
  useEffect(() => {
    if (!lockedJob || openedJobIdRef.current === lockedJob.id) return;
    openedJobIdRef.current = lockedJob.id;
    openJob(lockedJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- เปิดครั้งเดียวต่อใบ (openJob ล้างที่ติ๊กไว้ ห้ามยิงซ้ำ)
  }, [lockedJob?.id]);
  useEffect(() => {
    if (locked) return;
    const jobId = searchParams.get('jobId');
    if (!jobId) return;
    if (openedJobIdRef.current === jobId || jobDetail?.id === jobId) return;
    // หาจาก items ที่มีอยู่ก่อน (เร็ว)
    const job = jobs.find((j) => j.id === jobId);
    if (job) {
      openedJobIdRef.current = jobId;
      openJob(job);
      return;
    }
    // ในโหมด server: serverItems มีแค่หน้าปัจจุบัน → fetch เดี่ยวถ้ายังไม่โหลด
    if (MATCHING_SERVER_LIST_ENABLED && !serverListLoading) {
      openedJobIdRef.current = jobId;
      void fetchSiamrajUnitRequest(jobId)
        .then((j) => openJob(j))
        .catch(() => {
          openedJobIdRef.current = null; // ล้มเหลว → ให้ลองใหม่ได้
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, jobs, serverListLoading, jobDetail?.id]);

  /**
   * `?ir=1` — เปิดใบขอแล้ว **ค้นหาคนที่ยังไม่สมัครให้เลย** (ปุ่มบนการ์ดของบอร์ดรับสมัครงาน
   * เจ้าของสั่ง 13 ส.ค. 2569) · แพตเทิร์นเดียวกับ `openJobAndFindCandidates()` ใน PreCheckPage
   *
   * ⚠️ ต้องรอ **ผลค้น "คนของเรา" (boardMatch) มาก่อน** เพราะกล่อง iRecruit ทั้งกล่อง
   * ถูกซ่อนจนกว่าจะมีผลนั้น — ยิงก่อนแล้วผู้ใช้จะไม่เห็นอะไรเกิดขึ้นเลย
   * ⚠️ ล้าง `ir` ออกจาก URL ทันทีที่ยิง เพื่อไม่ให้ยิงซ้ำทุก re-render (คิวรี AI แพง)
   */
  const irAutoFiredRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (searchParams.get('ir') !== '1') return;
    const jobId = searchParams.get('jobId');
    if (!jobId || jobDetail?.id !== jobId) return;
    if (!boardMatchById[jobId]) return; // ยังไม่มีผลคนของเรา → กล่องยังไม่โผล่
    if (irAutoFiredRef.current === jobId) return;
    if (irMatchById[jobId] || irLoadingId === jobId) return;
    irAutoFiredRef.current = jobId;
    void fetchIrecruit(jobId);
    const next = new URLSearchParams(searchParams);
    next.delete('ir');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, jobDetail?.id, boardMatchById, irMatchById, irLoadingId]);

  // ตัวกรองจาก URL (?urgent=1&workflow=...&bu=LBD) — ลิงก์จากหน้าสรุปการไหลของงานบน HomePage
  useEffect(() => {
    if (searchParams.get('urgent') === '1') setUrgentOnly(true);
    const wf = searchParams.get('workflow');
    if (wf && (['all', 'sla', 'green', 'yellow', 'recommended', 'none', 'reserved'] as readonly string[]).includes(wf)) {
      setWorkflowFilter(wf as WorkflowFilter);
      // ลิงก์เดิมจากหน้าหลัก = ตัวกรองเดิม เรียงแบบเดิม (ไม่ใช่กล่องของโฉมใหม่)
      setSortBy((s) => (s === 'group' ? 'default' : s));
    } else if (isMatchGroup(wf)) {
      setWorkflowFilter(wf);
    }
    const bu = (searchParams.get('bu') || '').trim().toUpperCase();
    if (bu) setBuFilter(bu);
    // ครั้งเดียวตอน mount — หลังจากนั้นให้ผู้ใช้คุมเอง
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // บันทึกการเสนอ/จองตัว/ลงงาน "คนของเรา" (board) ลง DB
  const proposeBoard = async (
    job: JobRequest,
    m: BoardCandidateMatch,
    status: ProposalStatus,
    operatorName: string,
    decisionReason: string,
  ) => {
    const key = proposalKey('board', m.card_id);
    setProposingKey(key);
    setProposeError(null);
    try {
      const saved = await saveProposal({
        jobId: job.id,
        requestNo: job.request_no,
        source: 'board',
        candidateRef: m.card_id,
        candidateName: m.full_name,
        candidatePhone: m.mobile,
        candidatePosition: [m.job1_name, m.job2_name].filter(Boolean).join(' / ') || null,
        tier: m.tier,
        reason: decisionReason,
        operatorName,
        status,
      });
      syncSavedProposal(saved);
    } catch (e) {
      if (e instanceof ProposalConflictError) {
        setConflictInfo({
          message: e.message,
          conflict: e.conflict,
          operatorName,
          decisionReason,
          retry: () => proposeBoard(job, m, status, operatorName, decisionReason),
        });
      } else {
        setProposeError(friendlyErrorText(e, 'บันทึกการเสนอไม่สำเร็จ'));
      }
    } finally {
      setProposingKey((cur) => (cur === key ? null : cur));
    }
  };

  // ยกเลิกการเสนอ/จองที่มีอยู่ (ปลดล็อกให้เสนอใบขออื่นได้)
  const cancelExisting = async (key: string, operatorName: string, decisionReason: string) => {
    const ref = proposedByKey[key];
    if (!ref) return;
    setProposingKey(key);
    setProposeError(null);
    try {
      const cancelled = await cancelProposal(ref.id, { operatorName, reason: decisionReason });
      syncSavedProposal(cancelled);
    } catch (e) {
      setProposeError(friendlyErrorText(e, 'ยกเลิกไม่สำเร็จ'));
    } finally {
      setProposingKey((cur) => (cur === key ? null : cur));
    }
  };

  // ยกเลิกการจองเดิมที่ชนกัน แล้วลองเสนอใบขอนี้ใหม่อีกครั้ง
  const resolveConflict = async () => {
    if (!conflictInfo) return;
    setResolvingConflict(true);
    try {
      await cancelProposal(conflictInfo.conflict.id, {
        operatorName: conflictInfo.operatorName,
        reason: `ยกเลิกการจองเดิมเพื่อย้ายผู้สมัครมาใบขอใหม่ · ${conflictInfo.decisionReason}`,
      });
      await conflictInfo.retry();
      setConflictInfo(null);
    } catch (e) {
      setProposeError(friendlyErrorText(e, 'ยกเลิกไม่สำเร็จ'));
    } finally {
      setResolvingConflict(false);
    }
  };

  // ค้นหาผู้สมัครจากฐาน iRecruit สำหรับใบขอนี้ (inline ในหน้า match)
  /**
   * ค้นหาผู้สมัคร iRecruit · `send=true` = เลนคัดสรรกด "หาคนเพิ่ม + ส่ง AI ทันที"
   * (เจ้าของเคาะ 16 ส.ค.) — server ค้นเสร็จส่งเขียว+เหลืองเข้าคิว Lumos ทันที กัน 30 วัน
   * ไม่ต้องอนุมัติ · สรุปผลส่งขึ้น irSendNotice
   */
  const fetchIrecruit = async (jobId: string, refresh = false, send = false) => {
    setIrLoadingId(jobId);
    setIrErrorById((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    if (send) setIrSendNotice((prev) => ({ ...prev, [jobId]: '' }));
    try {
      const params = new URLSearchParams({ jobId });
      if (refresh) params.set('refresh', '1');
      if (send) params.set('send', '1');
      // สั่ง AI โทร = POST (เซิร์ฟเวอร์ไม่รับ send ผ่าน GET แล้ว · 15 พ.ย. 2569)
      const r = await apiFetch(`/api/matching/irecruit-candidates?${params.toString()}`, send ? { method: 'POST' } : undefined);
      if (!r.ok) {
        const data = (await r.json().catch(() => ({}))) as { message?: string; detail?: string; error?: string };
        throw new Error(data.message || data.detail || data.error || `ค้นหาไม่สำเร็จ (HTTP ${r.status})`);
      }
      const data = (await r.json()) as IrecruitMatchResult & {
        dispatch?: { queued: number; duplicated: string[]; skipped: Array<{ reason: string }>; cooldownSkipped: number } | null;
      };
      setIrMatchById((prev) => ({ ...prev, [jobId]: data }));
      if (send && data.dispatch) {
        const d = data.dispatch;
        const parts = [`ส่ง AI โทร ${d.queued} คน`];
        if (d.cooldownSkipped > 0) parts.push(`ข้าม ${d.cooldownSkipped} (เพิ่งติดต่อใน 30 วัน)`);
        if (d.duplicated.length > 0) parts.push(`เคยส่งแล้ว ${d.duplicated.length}`);
        if (d.skipped.length > 0) parts.push(`ส่งไม่ได้ ${d.skipped.length}`);
        setIrSendNotice((prev) => ({ ...prev, [jobId]: parts.join(' · ') }));
      }
    } catch (e) {
      setIrErrorById((prev) => ({ ...prev, [jobId]: friendlyErrorText(e, 'ค้นหาไม่สำเร็จ') }));
    } finally {
      setIrLoadingId((current) => (current === jobId ? null : current));
    }
  };

  // บันทึกการเสนอ/จองตัว/ลงงานผู้สมัคร iRecruit ลง DB (พร้อมเหตุผล)
  const proposeIrecruit = async (
    job: JobRequest,
    m: IrecruitCandidateMatch,
    status: ProposalStatus,
    operatorName: string,
    decisionReason: string,
    branchId?: string | null,
    branchName?: string | null,
  ) => {
    const key = proposalKey('irecruit', m.id);
    setProposingKey(key);
    setProposeError(null);
    try {
      const saved = await saveProposal({
        jobId: job.id,
        requestNo: job.request_no,
        source: 'irecruit',
        candidateRef: m.id,
        candidateName: m.full_name,
        candidatePhone: m.phone_number,
        candidatePosition: m.position_name || m.job_name_th || null,
        branchId,
        branchName,
        tier: m.tier,
        reason: decisionReason,
        operatorName,
        status,
      });
      syncSavedProposal(saved);
    } catch (e) {
      if (e instanceof ProposalConflictError) {
        setConflictInfo({
          message: e.message,
          conflict: e.conflict,
          operatorName,
          decisionReason,
          retry: () => proposeIrecruit(job, m, status, operatorName, decisionReason, branchId, branchName),
        });
      } else {
        setProposeError(friendlyErrorText(e, 'บันทึกการเสนอไม่สำเร็จ'));
      }
    } finally {
      setProposingKey((cur) => (cur === key ? null : cur));
    }
  };

  // เปิดฟอร์มเพิ่มผู้สมัครโดยเติมข้อมูลจาก iRecruit ให้ก่อน
  // ยังไม่สร้างข้อมูลจนกว่าผู้ใช้จะตรวจสอบและกดบันทึกในฟอร์ม
  // ⚠️ ตอนนี้**ไม่มีปุ่มไหนเรียกแล้ว** (ปุ่มต่อแถว iRecruit ถูกถอด 13 ส.ค. 2569
  // ตามคำสั่ง "ใต้ชื่อคนเหลือแค่ปุ่มที่บอก") — เก็บไว้เพราะจะกลับมาใช้ตอนสร้าง
  // "ที่จอง/เก็บรายละเอียดจากผลโทรสนใจ" · ถ้าถึงตอนนั้นไม่ใช้ ให้ลบทั้งฟังก์ชัน
  const openIrecruitCandidatePrefill = (
    job: JobRequest,
    match: IrecruitCandidateMatch,
    branchName?: string | null,
  ) => {
    const [first, ...rest] = match.full_name.trim().split(/\s+/);
    const params = new URLSearchParams();
    if (first) params.set('first_name', first);
    if (rest.length) params.set('last_name', rest.join(' '));
    if (match.phone_number) params.set('phone', match.phone_number);
    if (match.age != null) params.set('age', String(match.age));
    if (match.sex) params.set('sex', match.sex);
    if (match.province_name) params.set('province', match.province_name);
    if (match.district_name) params.set('district', match.district_name);
    if (match.location_label) params.set('location_label', match.location_label);
    if (match.position_name || match.job_name_th) {
      params.set('job_name', match.position_name || match.job_name_th || '');
    }

    const reason = [
      branchName ? `สาขาที่เลือก: ${branchName}` : '',
      match.reason?.trim(),
      job.request_no ? `จากใบขอ ${job.request_no}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    if (reason) params.set('reason', reason);
    params.set('returnTo', `/jobs/board?view=match&jobId=${encodeURIComponent(job.id)}`);
    navigate(`/matching/candidates/add?${params.toString()}`);
  };

  const openBranchEditor = (job: JobRequest) => {
    const drafts = branchDemandItems(job).map((branch, index): UnitBranchOverride => ({
      branch_id: branch.branch_id || `branch-${index + 1}`,
      branch_name_clean: branch.branch_name_clean,
      address_raw: branch.address_raw || branch.branch_name_raw || null,
      road: branch.road || null,
      subdistrict: branch.subdistrict || null,
      requested_qty: branch.requested_qty,
      district_hint: branch.district_hint,
      province_hint: branch.province_hint,
      postal_code: branch.postal_code || null,
      lat: branch.lat ?? null,
      lng: branch.lng ?? null,
      geocode_status: branch.geocode_status || 'unverified',
    }));
    setBranchEditAgeMin(job.age_range_min != null ? String(job.age_range_min) : '');
    setBranchEditAgeMax(job.age_range_max != null ? String(job.age_range_max) : '');
    setBranchEditGender(job.gender_requirement || '');
    setBranchDrafts(drafts);
    setBranchEditorError(null);
    setBranchEditorOpen(true);
  };

  const updateBranchDraft = (branchId: string, patch: Partial<UnitBranchOverride>) => {
    setBranchDrafts((current) =>
      current.map((branch) => (branch.branch_id === branchId ? { ...branch, ...patch } : branch)),
    );
  };

  const geocodeBranch = async (branch: UnitBranchOverride) => {
    const branchId = branch.branch_id || '';
    const address = [
      branch.branch_name_clean,
      branch.address_raw,
      branch.road,
      branch.subdistrict,
      branch.district_hint,
      branch.province_hint,
      branch.postal_code,
      'Thailand',
    ]
      .filter(Boolean)
      .join(' ');
    if (!address.trim()) return;
    setBranchGeocodeBusyId(branchId);
    setBranchEditorError(null);
    try {
      const response = await apiFetch(`/api/geocode?address=${encodeURIComponent(address)}`);
      const data = (await response.json().catch(() => ({}))) as {
        lat?: number | string;
        lng?: number | string;
        formatted_address?: string;
        message?: string;
      };
      const lat = Number(data.lat);
      const lng = Number(data.lng);
      if (!response.ok || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        updateBranchDraft(branchId, { lat: null, lng: null, geocode_status: 'not_found' });
        throw new Error(data.message || 'ค้นหาพิกัดสาขาไม่สำเร็จ');
      }
      updateBranchDraft(branchId, {
        lat,
        lng,
        address_raw: branch.address_raw || data.formatted_address || null,
        geocode_status: 'estimated',
      });
    } catch (error) {
      setBranchEditorError(error instanceof Error ? error.message : 'ค้นหาพิกัดสาขาไม่สำเร็จ');
    } finally {
      setBranchGeocodeBusyId(null);
    }
  };

  const saveBranchDrafts = async () => {
    if (!jobDetail) return;
    const branches = branchDrafts
      .map((branch, index): UnitBranchOverride => ({
        ...branch,
        branch_id: branch.branch_id || `branch-${index + 1}`,
        branch_name_clean: branch.branch_name_clean.trim(),
        requested_qty: Math.max(0, Math.floor(Number(branch.requested_qty) || 0)),
        district_hint: branch.district_hint?.trim() || null,
        province_hint: branch.province_hint?.trim() || null,
      }))
      .filter((branch) => branch.branch_name_clean);
    if (!branches.length) {
      setBranchEditorError('ต้องมีอย่างน้อย 1 สาขา');
      return;
    }
    setBranchSaveBusy(true);
    setBranchEditorError(null);
    try {
      const ageMin = branchEditAgeMin.trim() === '' ? null : Number(branchEditAgeMin);
      const ageMax = branchEditAgeMax.trim() === '' ? null : Number(branchEditAgeMax);
      if ((ageMin != null && !Number.isFinite(ageMin)) || (ageMax != null && !Number.isFinite(ageMax))) {
        setBranchEditorError('กรุณาระบุอายุเป็นตัวเลข');
        return;
      }
      if (ageMin != null && ageMax != null && ageMin > ageMax) {
        setBranchEditorError('อายุต่ำสุดต้องไม่มากกว่าอายุสูงสุด');
        return;
      }
      const gender = branchEditGender.trim() || null;
      const fieldOverrides = {
        ...(jobDetail.field_overrides || {}),
        age_min: ageMin,
        age_max: ageMax,
        gender,
        branches,
      };
      await saveUnitRequestMeta(unitRequestNoteKey(jobDetail), { field_overrides: fieldOverrides });
      const savedEdit: Partial<JobRequest> = {
        age_range_min: ageMin ?? undefined,
        age_range_max: ageMax ?? undefined,
        gender_requirement: gender ?? undefined,
        field_overrides: fieldOverrides,
      };
      setLocalJobEditsById((current) => ({
        ...current,
        [jobDetail.id]: { ...(current[jobDetail.id] || {}), ...savedEdit },
      }));
      setJobDetail((current) =>
        current
          ? {
              ...current,
              ...savedEdit,
            }
          : current,
      );
      setBoardMatchById((current) => {
        const next = { ...current };
        delete next[jobDetail.id];
        return next;
      });
      setIrMatchById((current) => {
        const next = { ...current };
        delete next[jobDetail.id];
        return next;
      });
      setBranchEditorOpen(false);
    } catch (error) {
      setBranchEditorError(error instanceof Error ? error.message : 'บันทึกสาขาไม่สำเร็จ');
    } finally {
      setBranchSaveBusy(false);
    }
  };

  const preferredOperatorName = (job: JobRequest): string =>
    job.recruiter_name?.trim() ||
    job.screener_name?.trim() ||
    job.opl_name?.trim() ||
    user?.full_name?.trim() ||
    proposalOperatorOptions[0] ||
    '';

  const prepareProposalAction = (
    draft: ProposalActionDraft,
    job: JobRequest,
    suggestedReason: string,
  ) => {
    setProposalOperatorName(preferredOperatorName(job));
    setProposalDecisionReason(suggestedReason);
    setProposalActionDraft(draft);
  };

  const openBoardProposalAction = (job: JobRequest, candidate: BoardCandidateMatch, status: ProposalStatus) => {
    prepareProposalAction(
      {
        candidateName: candidate.full_name,
        status,
        submit: (operatorName, reason) => proposeBoard(job, candidate, status, operatorName, reason),
      },
      job,
      suggestedProposalReason(status, candidate.reason),
    );
  };

  // ⚠️ ตอนนี้**ไม่มีปุ่มไหนเรียกแล้ว** (ปุ่มต่อแถว iRecruit ถูกถอด 13 ส.ค. 2569) —
  // เก็บไว้เพราะการจอง iRecruit จะย้ายไปทำจากผลโทร "สนใจ" · ถึงตอนนั้นไม่ใช้ให้ลบ
  const openIrecruitProposalAction = (
    job: JobRequest,
    candidate: IrecruitCandidateMatch,
    status: ProposalStatus,
    branchId?: string | null,
    branchName?: string | null,
  ) => {
    const reason = [
      branchName ? `สาขาที่เลือก: ${branchName}` : '',
      suggestedProposalReason(status, candidate.reason),
    ]
      .filter(Boolean)
      .join('\n');
    prepareProposalAction(
      {
        candidateName: candidate.full_name,
        status,
        submit: (operatorName, reason) =>
          proposeIrecruit(job, candidate, status, operatorName, reason, branchId, branchName),
      },
      job,
      reason,
    );
  };

  const openCancelProposalAction = (job: JobRequest, key: string, candidateName: string) => {
    prepareProposalAction(
      {
        candidateName,
        status: 'cancelled',
        submit: (operatorName, reason) => cancelExisting(key, operatorName, reason),
      },
      job,
      suggestedProposalReason('cancelled'),
    );
  };

  const submitProposalAction = async () => {
    if (!proposalActionDraft || !proposalOperatorName.trim() || !proposalDecisionReason.trim()) return;
    const draft = proposalActionDraft;
    const operatorName = proposalOperatorName.trim();
    const decisionReason = proposalDecisionReason.trim();
    // ปิดฟอร์มทันทีเพื่อไม่ให้ผู้ใช้รู้สึกว่าหน้าค้าง ระหว่าง API บันทึกให้การ์ดแสดงสถานะกำลังบันทึก
    setProposalActionDraft(null);
    setProposalDecisionReason('');
    setProposalFormBusy(true);
    try {
      await draft.submit(operatorName, decisionReason);
    } finally {
      setProposalFormBusy(false);
    }
  };

  const unitOptions = useMemo(() => {
    const names =
      MATCHING_SERVER_LIST_ENABLED && serverUnitOptions.length > 0
        ? serverUnitOptions
        : Array.from(
            new Set(
              jobs
                .filter((j) =>
                  buFilter ? (j.department_code || '').trim().toUpperCase() === buFilter : true,
                )
                .map((j) => j.unit_name)
                .filter(Boolean),
            ),
          ).sort((a, b) => a.localeCompare(b));
    return [
      { value: '', label: '— ทุกหน่วยงาน —' },
      ...names.map((name) => ({ value: name, label: name })),
    ];
  }, [jobs, serverUnitOptions, buFilter]);

  const clientRows = useMemo(
    () =>
      MATCHING_SERVER_LIST_ENABLED
        ? []
        : filterAndSortMatchingJobs(
            jobs,
            { search, urgentOnly, unitFilter, workflowFilter, buFilter, sort: sortBy },
            {
              hasReserved: (jobId) =>
                (proposalsByJobId[jobId] ?? []).some((item) => item.status === 'reserved'),
              matchesFor: (jobId) => boardMatchById[jobId]?.matches,
            },
          ),
    [jobs, search, urgentOnly, unitFilter, workflowFilter, buFilter, sortBy, proposalsByJobId, boardMatchById],
  );

  // เปลี่ยน BU = เปลี่ยนขอบเขต → ล้างหน่วยงานที่เลือกไว้ (คนละ BU มีหน่วยงานคนละชุด ไม่ล้างจะได้ลิสต์ว่าง)
  const selectBu = (code: string) => {
    setBuFilter(code);
    setUnitFilter('');
  };

  // ตัวเลือก BU ในตัวกรอง — server mode ใช้ facet จาก API, client mode นับจาก jobs ที่โหลดมา
  // ผู้ใช้ที่ถูกล็อก BU จะได้กลับมาแค่ BU เดียว → หน้าเว็บซ่อนช่อง BU ไปเลย
  const buOptions = useMemo(() => {
    const counts: Record<string, number> = MATCHING_SERVER_LIST_ENABLED
      ? serverBuCounts
      : jobs.reduce<Record<string, number>>((acc, j) => {
          const code = (j.department_code || '').trim().toUpperCase();
          if (code) acc[code] = (acc[code] ?? 0) + 1;
          return acc;
        }, {});
    const known = APP_DEPARTMENT_CODES.filter((c) => counts[c]);
    const extra = Object.keys(counts)
      .filter((c) => !(APP_DEPARTMENT_CODES as readonly string[]).includes(c))
      .sort();
    const codes = [...known, ...extra];
    if (codes.length <= 1) return codes.map((code) => ({ value: code, label: `BU ${code}` }));
    const total = codes.reduce((sum, code) => sum + (counts[code] ?? 0), 0);
    return [
      { value: '', label: `ทุก BU · ${total}` },
      ...codes.map((code) => ({ value: code, label: `${code} · ${counts[code] ?? 0}` })),
    ];
  }, [serverBuCounts, jobs]);

  // server mode: รายการถูกกรอง/เรียง/แบ่งหน้ามาจาก server แล้ว (สะสมทีละหน้า)
  const rows = MATCHING_SERVER_LIST_ENABLED ? serverItems : clientRows;
  const listTotal = MATCHING_SERVER_LIST_ENABLED ? serverTotal : clientRows.length;

  useEffect(() => {
    setClientPageNo(1);
  }, [search, urgentOnly, unitFilter, workflowFilter, buFilter, sortBy]);

  // แบ่งหน้าแบบชัดเจน (เปลี่ยนหน้า = แทนที่รายการ ไม่ต่อท้ายสะสม) — server ส่งมาทีละหน้าอยู่แล้ว
  const currentPage = MATCHING_SERVER_LIST_ENABLED ? serverPageNo : clientPageNo;
  const totalPages = Math.max(1, Math.ceil(listTotal / pageSize));
  const visibleRows = useMemo(
    () =>
      MATCHING_SERVER_LIST_ENABLED
        ? rows
        : rows.slice((clientPageNo - 1) * pageSize, clientPageNo * pageSize),
    [rows, clientPageNo, pageSize],
  );
  const pageRangeStart = listTotal === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const pageRangeEnd = Math.min((currentPage - 1) * pageSize + visibleRows.length, listTotal);

  // เปลี่ยนจำนวนต่อหน้า → กลับหน้า 1 เสมอ (หน้าเดิมอาจเลยจำนวนหน้าใหม่) + จำค่าไว้ใช้ครั้งต่อไป
  const changePageSize = (size: number) => {
    if (size === pageSize) return;
    setPageSize(size);
    setClientPageNo(1);
    try {
      localStorage.setItem(MATCHING_PAGE_SIZE_KEY, String(size));
    } catch {
      /* ไม่ให้ storage ที่ปิดอยู่ทำให้เปลี่ยนจำนวนต่อหน้าไม่ได้ */
    }
  };

  const goToPage = (page: number) => {
    const target = Math.min(Math.max(1, page), totalPages);
    if (target === currentPage) return;
    listScrollPendingRef.current = true;
    if (MATCHING_SERVER_LIST_ENABLED) void fetchServerPage(target, false);
    else setClientPageNo(target);
  };

  // เลื่อนกลับหัวลิสต์ "หลัง" หน้าเปลี่ยนจริง — เลื่อนตอนสั่ง fetch จะโดน re-render ยกเลิก
  useEffect(() => {
    if (!listScrollPendingRef.current) return;
    listScrollPendingRef.current = false;
    listTopRef.current?.scrollIntoView({ block: 'start' });
  }, [currentPage]);

  /** รายการเลขหน้าแบบย่อ: 1 … ก่อนหน้า ปัจจุบัน ถัดไป … สุดท้าย */
  const pageItems = useMemo<Array<number | '…'>>(() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
    const sorted = Array.from(pages).filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const items: Array<number | '…'> = [];
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) items.push('…');
      items.push(sorted[i]);
    }
    return items;
  }, [currentPage, totalPages]);

  // นับ "คนของเราน่าจะตรง" ต่อใบขอแบบเบา (ไม่เรียก AI) โชว์ตั้งแต่หน้าแรก
  // #6 แม่นขึ้น: classify ใบขอเข้า job family ก่อน แล้วนับผู้สมัครที่สกิลอยู่ family เดียวกัน
  //   (แทน keyword ดิบที่ over-count จากคำกว้าง ๆ) — fallback เป็น keyword overlap ถ้า classify ไม่ได้
  const quickCountPoolIndex = useMemo(() => {
    const texts = pool.map((candidate) => `${candidate.job1_name || ''} ${candidate.job2_name || ''}`.toLowerCase());
    const familyCounts = Object.fromEntries(
      JOB_FAMILIES.map((family) => [
        family.code,
        texts.reduce((count, text) => count + (candidateMatchesFamily(text, family.code) ? 1 : 0), 0),
      ]),
    ) as Record<(typeof JOB_FAMILIES)[number]['code'], number>;
    return { texts, familyCounts };
  }, [pool]);

  const quickCounts = useMemo(() => {
    const out: Record<string, number> = {};
    if (quickCountPoolIndex.texts.length === 0) return out;
    for (const j of rows) {
      const title = jobTitleText(j);
      const family = classifyJobFamily(title);
      if (family) {
        out[j.id] = quickCountPoolIndex.familyCounts[family] ?? 0;
        continue;
      }
      const kws = fallbackKeywords(title);
      out[j.id] =
        kws.length === 0
          ? 0
          : quickCountPoolIndex.texts.filter((text) => kws.some((keyword) => text.includes(keyword))).length;
    }
    return out;
  }, [rows, quickCountPoolIndex]);

  // #4 dashboard เล็ก — แยกคำแนะนำ AI ออกจากสถานะจอง/ลงงานจริง
  // ถ้าวิเคราะห์แล้วให้นับเฉพาะสีเขียว; ถ้ายังไม่วิเคราะห์ใช้ quick count และติดป้ายว่าเป็นประมาณการ
  const urgentSummary = useMemo(() => {
    if (MATCHING_SERVER_LIST_ENABLED && serverSummary) {
      // server mode: นับจากผล AI ที่เก็บถาวรทั้งชุด (ครอบคลุมทุกใบ ไม่ใช่แค่หน้าที่โหลด)
      return {
        total: serverSummary.urgentTotal,
        greenSuggested: serverSummary.urgentWithGreen,
        none: serverSummary.urgentTotal - serverSummary.urgentWithGreen,
        analyzedCount: serverSummary.urgentAnalyzed,
      };
    }
    const urgent = rows.filter((j) => j.urgency === 'urgent');
    let greenSuggested = 0;
    let analyzedCount = 0;
    for (const j of urgent) {
      const analyzed = boardMatchById[j.id];
      if (analyzed) analyzedCount++;
      const hasGreenSuggestion = analyzed
        ? analyzed.matches.some((match) => match.tier === 'green')
        : (quickCounts[j.id] ?? 0) > 0;
      if (hasGreenSuggestion) greenSuggested++;
    }
    return { total: urgent.length, greenSuggested, none: urgent.length - greenSuggested, analyzedCount };
  }, [rows, quickCounts, boardMatchById, serverSummary]);

  /**
   * แถบชิปกรองรายการ — แทน "ขั้น 1 ฝั่งงาน" เดิม (เจ้าของสั่ง 14 ส.ค. 2569:
   * "ขั้นฝั่งงานที่ต้องหา เอาออก แต่เพิ่ม Filter เป็น งานที่มีคนแนะนำ เรียงจากใบที่มี
   * คนเขียวแนะนำมากที่สุดลงมา กับ ไม่มีคนแนะนำ")
   *
   * ⚠️ นี่คือ **ทางกรองรายการทางเดียวที่เหลือ** (กล่องตัวกรองถูกถอด 10 ส.ค.) — ห้ามทำหาย
   * "มีคนแนะนำ" ตั้ง sort=green_desc อัตโนมัติ (เรียงเขียวมากสุดตามที่เจ้าของสั่ง)
   */
  /** แผง AI โทร พับอยู่เป็นค่าเริ่ม (15 ต.ค. 2569) · ยอดรวมมาจากแผงเอง */
  const [aiFlowOpen, setAiFlowOpen] = useState(false);
  const [aiFlowTotal, setAiFlowTotal] = useState<number | null>(null);
  const filterChips = useMemo(() => {
    const withRecommend =
      (serverSummary?.withGreen ?? urgentSummary.greenSuggested) + (serverSummary?.withYellow ?? 0);
    return [
      {
        key: 'all',
        label: 'ทั้งหมด',
        count: serverSummary?.scopedTotal ?? listTotal,
        active: !urgentOnly && workflowFilter === 'all',
        on: () => {
          setUrgentOnly(false);
          setWorkflowFilter('all');
          setSortBy('default');
        },
      },
      {
        key: 'urgent',
        // 1 พ.ย. 2569 คำชุดเดียวกับการ์ดโพสต์ประกาศ (`uiWords.ts` ชนิดใบ = ฉุกเฉิน/ล่วงหน้า)
        label: 'ฉุกเฉิน',
        count: serverSummary?.urgentTotal ?? urgentSummary.total,
        active: urgentOnly,
        on: () => {
          setUrgentOnly(true);
          setWorkflowFilter('all');
        },
      },
      {
        key: 'recommended',
        label: 'มีคนแนะนำ',
        count: withRecommend,
        active:
          workflowFilter === 'recommended' ||
          workflowFilter === 'green' ||
          workflowFilter === 'yellow',
        on: () => {
          setUrgentOnly(false);
          setWorkflowFilter('recommended');
          setSortBy('green_desc'); // เรียงเขียวมากสุดก่อน (เจ้าของสั่ง)
        },
      },
      {
        key: 'none',
        label: 'ไม่มีคนแนะนำ',
        count: serverSummary?.noRecommend ?? urgentSummary.none,
        active: workflowFilter === 'none',
        on: () => {
          setUrgentOnly(false);
          setWorkflowFilter('none');
        },
      },
    ];
  }, [serverSummary, listTotal, urgentSummary, urgentOnly, workflowFilter]);

  /**
   * ปิดรายละเอียด — ถ้าเราเป็นคน push `?jobId=` มาเอง ให้ **ถอยประวัติ** แทนการลบทิ้ง
   * (ไม่งั้นประวัติบวมขึ้นทุกครั้งที่เปิด-ปิด) · เข้ามาด้วยลิงก์ตรง = ลบทิ้งแบบเดิม
   * พฤติกรรมนี้ใช้ร่วมกับ `PreCheckPage` ที่ `useUrlDialogHistory` **ห้ามแยกกัน**
   */
  const closeJob = () => {
    if (locked) return;
    setJobDetail(null);
    jobUrlHistory.closeAndSyncUrl();
  };

  /**
   * คน 1 คนของ "คนของเรา" → 1 แถวในตารางโฉมใหม่ (26 พ.ย. 2569)
   * กล่องบนบอร์ดเป็นคอลัมน์ "มาจากกล่อง" (27 พ.ย. 2569) · คอลัมน์ "ตอนนี้" ถอดแล้ว 30 พ.ย. 2569 (คนที่ถูกเก็บ/ติดใบอื่นถูกซ่อนจากรายการอยู่แล้ว)
   */
  const boardPersonRowOf = (job: JobRequest, m: BoardCandidateMatch): MatchPersonRow => {
    const hold = holdByRef[boardPersonRef(m.card_id)];
    const branch = boardBranchProximityMeta(nearestBranchForBoardCandidate(job, m));
    return {
      id: m.card_id,
      name: m.nick_name ? `${m.full_name} (${m.nick_name})` : m.full_name,
      age: m.age,
      home: [m.amphur_name, m.province_name].filter(Boolean).join(' ') || null,
      near: branch ? { label: branch.label, rank: null } : m.area_label ? { label: m.area_label, rank: m.area_rank ?? null } : null,
      salary: m.required_salary,
      salaryOver: isSalaryOver(m.required_salary, job.total_income),
      // กล่องบนบอร์ด iRecruit ที่คนนี้อยู่ — ชื่อตรงตามบอร์ด (เจ้าของ 27 พ.ย. 2569 "บอกให้หน่อยว่าเอามาจากกล่องไหน")
      box: m.column_label?.trim() || null,
      called: Boolean(lumosStatusByRef[boardPersonRef(m.card_id)]),
      selectable: Boolean(m.mobile),
      selected: lumosSelectedBoard.includes(m.card_id),
      heldBy: hold ? (hold.mine ? 'คุณ' : hold.heldByName || 'เจ้าหน้าที่อีกคน') : null,
    };
  };

  /** ปุ่ม "ส่ง AI โทร" บนแถว (โฉมใหม่) — ส่งคนนั้นคนเดียว ผ่านป๊อปยืนยันตัวเดิม */
  const sendAiForBoardPerson = (cardId: number) => {
    setLumosSelectedIrecruit([]);
    setLumosSelectedBoard([cardId]);
    beginSendFlow([cardId]);
  };

  /** ปุ่ม "ค้นหาใหม่" — โฉมเดิมอยู่หัว "คนของเรา" · โฉมใหม่อยู่แถว "หาคนเพิ่ม" ใต้ตาราง */
  const rematchButtonFor = (jobId: string) => (
    <Button variant="outline" size="sm"
      type="button"
      disabled={boardLoadingId === jobId || !!boardWaitingById[jobId]}
      onClick={() => setRematchConfirmJobId(jobId)}
      className="disabled:cursor-wait"
    >
      <RefreshCw className={cn((boardLoadingId === jobId || boardWaitingById[jobId]) && 'animate-spin')} />
      {boardWaitingById[jobId] ? 'กำลังค้นหา…' : boardLoadingId === jobId ? 'กำลังโหลด…' : 'ค้นหาใหม่'}
    </Button>
  );

  /** แผงจับคู่ของใบที่เปิด — แผงข้าง (Sheet) ของหน้านี้ หรือทั้งแท็บจับคู่งานในหน้าใบขอ (`lockedJob`) */
  const jobPanelBody = (
    <>
          {jobDetail ? (
            <div className="mt-4 space-y-4">
              <Card className="space-y-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-base font-medium text-foreground">{unitRequestCardTitle(jobDetail)}</p>
                    {jobRoleParts(jobDetail).length ? (
                      <p className="text-sm text-foreground">{jobRoleParts(jobDetail).join(' · ')}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {jobDetail.is_emergency ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="emergency-request-edit"
                          onClick={() => {
                            const j = jobDetail;
                            setJobDetail(null);
                            setEmgEditJob(j);
                            setEmgOpen(true);
                          }}
                        >
                          แก้ใบ
                        </Button>
                        {emgConfirmClose ? (
                          <>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              data-testid="emergency-request-close-confirm"
                              onClick={async () => {
                                setEmgCloseError(null);
                                try {
                                  await closeEmergencyRequest(jobDetail.request_no ?? jobDetail.id);
                                  setEmgConfirmClose(false);
                                  setJobDetail(null);
                                  void fetchServerPage(1, false);
                                } catch (e) {
                                  setEmgCloseError(friendlyErrorText(e, 'ปิดใบไม่สำเร็จ'));
                                }
                              }}
                            >
                              ยืนยันปิดใบ
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => setEmgConfirmClose(false)}>
                              ไม่ปิด
                            </Button>
                          </>
                        ) : (
                          <Button type="button" variant="outline" size="sm" data-testid="emergency-request-close" onClick={() => setEmgConfirmClose(true)}>
                            ปิดใบ
                          </Button>
                        )}
                      </>
                    ) : null}
                    <Button type="button" variant="outline" size="sm" onClick={() => openBranchEditor(jobDetail)}>
                      <MapPin aria-hidden /> แก้เงื่อนไข/สาขา
                    </Button>
                    {/* อยู่ในหน้าใบขอแล้ว (แท็บจับคู่งาน) ไม่ต้องมีปุ่มพาไปใบขอ */}
                    {locked ? null : (
                    <Button asChild variant="outline" size="sm">
                      <Link to={unitRequestPath(jobDetail)} state={{ returnTo: '/jobs/board?view=match' }} onClick={() => setJobDetail(null)}>
                        ดูใบขอ <ExternalLink aria-hidden />
                      </Link>
                    </Button>
                    )}
                  </div>
                </div>
                {jobDetail.location_address ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">{jobDetail.location_address}</p>
                ) : null}
                {emgCloseError ? <p className={cn('text-xs', TONE.danger.value)}>{emgCloseError}</p> : null}
                {/* ใบฉุกเฉินขั้น 2: ERP ออกใบจริงตรงหลายใบ = ให้คนเลือก (ตรงใบเดียวระบบผูกเอง ทุก 10 นาที) */}
                {jobDetail.is_emergency ? (
                  (jobDetail.emergency_link_candidates ?? []).length > 0 ? (
                    <div className="space-y-2" data-testid="emergency-link-candidates">
                      <p className="text-xs text-foreground">ใบขอจริงตรง {(jobDetail.emergency_link_candidates ?? []).length} ใบ เลือกใบที่ใช่</p>
                      <div className="flex flex-wrap gap-2">
                        {(jobDetail.emergency_link_candidates ?? []).map((c) => (
                          <Button
                            key={c.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                              setEmgCloseError(null);
                              try {
                                await linkEmergencyRequest(jobDetail.request_no ?? jobDetail.id, c.id);
                                setJobDetail(null);
                                void fetchServerPage(1, false);
                              } catch (e) {
                                setEmgCloseError(friendlyErrorText(e, 'ผูกใบไม่สำเร็จ'));
                              }
                            }}
                          >
                            ผูกกับ {c.request_no}
                            {c.request_date ? ` · ${formatYmdDmyBe(c.request_date)}` : ''}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground" data-testid="emergency-link-waiting">รอเลขใบขอจาก ERP</p>
                  )
                ) : null}
                {/* โฉมใหม่ (26 พ.ย. 2569): หัวใบเหลือบรรทัดเดียว — ป้าย 7 อัน + แถวผลโทร + กล่องเลข 6 กล่องถอดออก */}
                {classic ? null : (
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums text-muted-foreground" data-testid="match-job-facts">
                    <span>
                      เหลือหา <b className="font-medium text-foreground">{officialRemainingCount(jobDetail)}</b> /{' '}
                      {requestPositionCount(jobDetail)} อัตรา
                    </span>
                    <span>
                      อายุ{' '}
                      <b className="font-medium text-foreground">
                        {jobDetail.age_range_min != null || jobDetail.age_range_max != null
                          ? `${jobDetail.age_range_min ?? '—'}–${jobDetail.age_range_max ?? '—'}`
                          : 'ไม่ระบุ'}
                      </b>
                    </span>
                    <span>
                      เพศ <b className="font-medium text-foreground">{genderLabel(jobDetail.gender_requirement)}</b>
                    </span>
                    <span>
                      เงิน <b className="font-medium text-foreground">{jobDetail.total_income.toLocaleString('th-TH')}</b> บาท
                    </span>
                    <span>
                      ต้องการ <b className="font-medium text-foreground">{formatYmdDmyBe(jobDetail.required_date)}</b>
                    </span>
                  </p>
                )}
                {classic ? (
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="font-normal">เพศ {jobDetail.gender_requirement || 'ไม่ระบุ'}</Badge>
                  <Badge variant="outline" className="font-normal">
                    อายุ{' '}
                    {jobDetail.age_range_min != null || jobDetail.age_range_max != null
                      ? `${jobDetail.age_range_min ?? '—'}–${jobDetail.age_range_max ?? '—'}`
                      : 'ไม่ระบุ'}
                  </Badge>
                  <Badge variant="outline" className="font-normal tabular-nums">
                    {jobDetail.total_income.toLocaleString()} บาท
                  </Badge>
                  <Badge variant="outline" className="font-normal">ต้องการ {formatYmdDmyBe(jobDetail.required_date)}</Badge>
                  <Badge
                    variant="outline"
                    className={cn(jobDetail.urgency === 'urgent' ? cn(TONE.danger.soft, TONE.danger.value) : 'font-normal')}
                  >
                    {jobDetail.urgency === 'urgent' ? 'ฉุกเฉิน' : 'ล่วงหน้า'}
                  </Badge>
                </div>
                ) : null}
                {/* ย้ายมาจากการ์ด (15 ต.ค. 2569 ตัดหนัก): ทำอะไรต่อ · AI แนะนำ · ผลโทรในใบนี้ · หาคนจากกองไม่สนใจ */}
                {!classic ? null : (() => {
                  const mc = boardMatchById[jobDetail.id]
                    ? recommendedCandidateCount(boardMatchById[jobDetail.id].matches)
                    : serverStoredMatches[jobDetail.id]?.recommended;
                  const action = cardNextAction(mc, serverLumosSummary[jobDetail.id]);
                  const progressChip = lumosProgressChip(proposalCounts(proposalsByJobId[jobDetail.id]));
                  return (
                    <div className="space-y-3 border-t border-border pt-3" data-testid="matching-detail-moved">
                      <div className="flex flex-wrap items-center gap-2">
                        {action ? <span className={cn(TONE[action.tone].chip, 'max-w-full truncate')}>{action.text}</span> : null}
                        {mc != null ? <span className={cn(TONE.success.chip, 'shrink-0')}>AI แนะนำ {mc}</span> : null}
                        <LumosJobStatChips s={serverLumosSummary[jobDetail.id]} />
                        {progressChip ? (
                          <span className={cn(TONE[progressChip.tone].chip, 'shrink-0 whitespace-nowrap tabular-nums')}>{progressChip.text}</span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* ผลโทรชุดเดียวของหน้าต่าง (20 ต.ค. 2569 ตัดชุดซ้ำ) — ตัวสรุปจากรายการใบขอยังไม่มา/ตามไม่ทัน
                            (เปิดจากลิงก์ตรงได้ 0 ทั้งที่โทรไปแล้ว 3) ⇒ ใช้ชุดที่นับจากสายรายคนของใบนี้เมื่อมากกว่า */}
                        {(() => {
                          const server = serverLumosSummary[jobDetail.id];
                          const live = summarizeLumosCallStatus(Object.values(lumosStatusByRef));
                          const s =
                            !server || live.sent > server.sent
                              ? { ...live, pendingApproval: server?.pendingApproval ?? 0, needsHuman: server?.needsHuman ?? 0 }
                              : server;
                          return <LumosJobSummaryStats s={s} variant="inline" />;
                        })()}
                        <SelectionRecallButton jobId={jobDetail.id} />
                      </div>
                    </div>
                  );
                })()}
              </Card>

              {(() => {
                const branches = branchDemandItems(jobDetail);
                if (!branches.length) return null;
                const nearbyCounts = new Map<string, number>();
                for (const match of (boardMatchById[jobDetail.id]?.matches || []).filter((item) => isRecommendedTier(item.tier))) {
                  const assignment = nearestBranchForArea(
                    {
                      district_name: match.amphur_name,
                      province_name: match.province_name,
                      location_label: [match.amphur_name, match.province_name].filter(Boolean).join(' '),
                    },
                    branches,
                  );
                  if (assignment && assignment.proximity_rank <= 1) {
                    const key = assignment.branch.branch_id || assignment.branch.branch_name_clean;
                    nearbyCounts.set(key, (nearbyCounts.get(key) || 0) + 1);
                  }
                }
                return (
                  <Card className="space-y-3 rounded-2xl p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">สาขา {branches.length} แห่ง</p>
                      <Button type="button" variant="outline" size="sm" onClick={() => openBranchEditor(jobDetail)}>
                        แก้ไข
                      </Button>
                    </div>
                    <div className="divide-y divide-border">
                      {branches.map((branch, index) => (
                        <div
                          key={branch.branch_id || `${branch.branch_name_clean}-${index}`}
                          className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-medium text-foreground">{branch.branch_name_clean || `สาขา ${index + 1}`}</p>
                            <p className="text-xs text-muted-foreground">
                              {[branch.road, branch.subdistrict, branch.district_hint, branch.province_hint]
                                .filter(Boolean)
                                .join(' · ') || branch.address_raw || 'ยังไม่มีที่อยู่'}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1 text-xs tabular-nums">
                            <span className="font-medium text-foreground">ต้องการ {branch.requested_qty} คน</span>
                            <span className="text-muted-foreground">
                              {boardMatchById[jobDetail.id]
                                ? `ใกล้สาขา ${nearbyCounts.get(branch.branch_id || branch.branch_name_clean) || 0} คน`
                                : 'รอประเมิน'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                );
              })()}

              {!classic ? null : (() => {
                const progress = proposalCounts(proposalsByJobId[jobDetail.id]);
                const recommended =
                  recommendedCandidateCount(boardMatchById[jobDetail.id]?.matches) +
                  recommendedCandidateCount(irMatchById[jobDetail.id]?.matches);
                const cells = [
                  // ขอมา=กลาง · AI แนะนำ=ฟ้า · สถานะการเสนอ 3 ช่องกลางดึงโทนจากแหล่งเดียวกับชิปสถานะ ·
                  // เหลือหา=เหลือง (ตาม token กลาง)
                  { label: 'ขอ', value: requestPositionCount(jobDetail), cls: TONE.neutral.value },
                  { label: 'AI แนะนำ', value: recommended, cls: TONE.info.value },
                  { label: 'ติดต่อ', value: progress.contacted, cls: TONE[PROPOSAL_STATUS_TONE.contacted].value },
                  { label: 'จอง', value: progress.reserved, cls: TONE[PROPOSAL_STATUS_TONE.reserved].value },
                  { label: 'ลงงาน', value: progress.placed, cls: TONE[PROPOSAL_STATUS_TONE.placed].value },
                  { label: 'เหลือหา', value: officialRemainingCount(jobDetail), cls: TONE.warn.value },
                ];
                // ตัวเลข 6 ช่องเรียงแถวเดียว ตัวเลขใหญ่ป้ายเล็ก · ตัดประโยคอธิบายใต้ช่องออก (20 ต.ค. 2569)
                return (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {cells.map((cell) => (
                      <div key={cell.label} className="space-y-1 rounded-xl border border-border bg-card px-2 py-3 text-center">
                        <p className={cn('text-lg font-medium leading-none tabular-nums', cell.cls)}>{cell.value}</p>
                        <p className="text-xs text-muted-foreground">{cell.label}</p>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* ── ขั้น 1 · คนของเรา (ผ่านสัมภาษณ์ รอลงงาน) ──────────────────────
                  เจ้าของทัก 13 ส.ค. 2569 ว่า drawer "ดูกลมกลืนกันมาก" — ทุกกล่องหน้าตา
                  คล้ายกันจนไม่รู้ว่าอ่านถึงไหนแล้ว · คั่นเป็นขั้นตามลำดับที่งานเดินจริง:
                  คนของเรา → คนที่ยังไม่สมัคร → หาไม่พอส่งต่อทีมอื่น
                  (ปุ่มลงมืออยู่ในแถบก้น drawer ที่เห็นตลอด ไม่เป็นหัวข้อของตัวเอง)
                  ⚠️ ใช้ "1./2./3./4." ไม่ใช่ "ขั้น N" — แถบการไหลของงานด้านบนของหน้า
                  ใช้คำว่า "ขั้น 1 · ฝั่งงาน / ขั้น 2 · ฝั่งการโทร" อยู่แล้ว ซ้ำกันแล้วสับสน */}
              <Separator />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <h3 className="text-sm font-medium text-foreground">คนของเรา</h3>
                  {classic && matchBlockedText(boardMatchById[jobDetail.id]?.blocked) ? (
                    <p className={cn('text-xs', TONE.warn.value)} data-testid="match-blocked">
                      {matchBlockedText(boardMatchById[jobDetail.id]?.blocked)}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {boardMatchById[jobDetail.id]
                      ? `แนะนำ ${recommendedCandidateCount(boardMatchById[jobDetail.id].matches)} จาก ${boardMatchById[jobDetail.id].pool_size} คน` +
                        (boardMatchById[jobDetail.id].recommended_target
                          ? ` · เป้า ${boardMatchById[jobDetail.id].recommended_target}`
                          : '')
                      : 'พร้อมลงงานทันที'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const proposedCount = (boardMatchById[jobDetail.id]?.matches ?? []).filter(
                      (m) => proposedByKey[proposalKey('board', m.card_id)],
                    ).length;
                    return proposedCount > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={hideProposed ? 'secondary' : 'outline'}
                        aria-pressed={hideProposed}
                        onClick={() => setHideProposed((v) => !v)}
                      >
                        {hideProposed ? 'แสดงทั้งหมด' : `ซ่อนที่เสนอแล้ว (${proposedCount})`}
                      </Button>
                    ) : null;
                  })()}
                  {(() => {
                    const distant =
                      distantCandidateCount(boardMatchById[jobDetail.id]?.matches) +
                      distantCandidateCount(irMatchById[jobDetail.id]?.matches);
                    return distant > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={showDistantCandidates ? 'secondary' : 'outline'}
                        aria-pressed={showDistantCandidates}
                        onClick={() => setShowDistantCandidates((current) => !current)}
                      >
                        {showDistantCandidates ? 'ซ่อนคนที่อยู่ไกล' : `คนที่อยู่ไกล (${distant})`}
                      </Button>
                    ) : null;
                  })()}
                  {classic ? rematchButtonFor(jobDetail.id) : null}
                </div>
              </div>

              {/* โฉมใหม่: ใบที่จับคู่ไม่ได้ บอกเหตุผลเป็นกล่องเด่น พร้อมปุ่มแก้ (เดิมเป็นตัวหนังสือเล็กสีส้ม) */}
              {!classic && matchBlockedText(boardMatchById[jobDetail.id]?.blocked) ? (
                <div
                  className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm', TONE.warn.soft, TONE.warn.value)}
                  data-testid="match-blocked"
                >
                  <span>{matchBlockedText(boardMatchById[jobDetail.id]?.blocked)}</span>
                  <Button type="button" size="sm" onClick={() => openBranchEditor(jobDetail)}>
                    แก้เงื่อนไข
                  </Button>
                </div>
              ) : null}

              {showDistantCandidates &&
              distantCandidateCount(boardMatchById[jobDetail.id]?.matches) +
                distantCandidateCount(irMatchById[jobDetail.id]?.matches) >
                0 ? (
                <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.warn.soft, TONE.warn.value)}>
                  รวมคนที่อยู่ไกลด้วย ไม่นับในยอดแนะนำ
                </p>
              ) : null}

              {/* ⚠️ กล่อง "หาได้ไม่ถึงเป้า + ปุ่มส่ง Content/Scraping" ย้ายไปรวมกับกล่อง
                  "หาคนไม่ได้เลย?" ท้าย drawer แล้ว (เจ้าของสั่ง 13 ส.ค. 2569: "ไปไว้ด้วยกัน")
                  — สองกล่องพูดเรื่องเดียวกันคือ "หาคนไม่พอ ทำไงต่อ" แต่เดิมอยู่คนละที่
                  ห่างกันครึ่งหน้าจอ และมีปุ่มส่งคำขอโพสคนละชุด */}

              {lumosNotice ? (
                <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.success.soft, TONE.success.num)}>
                  {lumosNotice}
                </p>
              ) : null}
              {lumosError ? (
                <p className={cn('rounded-xl border px-3 py-2 text-xs text-destructive', TONE.danger.soft)}>
                  {lumosError}
                </p>
              ) : null}

              {/* ใบขอด่วน + มีคนเพิ่มเข้า pool ทีหลัง → ดันเข้าคิวโทรเองได้ ไม่ต้องรอ AI แมทรอบใหม่
                  ⚠️ ข้อความเดิมบอกว่า "ถูกส่ง AI โทรอัตโนมัติแล้ว" ซึ่งไม่จริง —
                  โหมด auto ปิดอยู่ทุกจุด (manual ทุกทางตามที่เจ้าของเคาะ) ไม่มีใครถูกโทร
                  จนกว่าจะมีคนกดส่งเอง · ตัวเลขข้างล่างคือ 6 ช่องชุดเดียวกับบนการ์ด */}
              {/* ผลโทรของใบนี้อยู่หัวใบขอแล้ว (ตัดชุดซ้ำ) · คนที่เพิ่งเข้าฐานหลังแมทรอบล่าสุด หาได้จากปุ่มนี้ */}
              {/* โฉมใหม่ถอดแถวนี้ (เจ้าของ Choice 26 พ.ย. 2569 "ถอดตามนี้") */}
              {classic ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
                <p className="text-xs text-muted-foreground">คนที่เพิ่งเข้าฐานยังไม่อยู่ในผลแมท</p>
                <Button variant="outline" size="sm" type="button" onClick={() => void openLumosPicker()}>
                  <PhoneCall aria-hidden /> เลือกจากคนของเราทั้งหมด
                </Button>
              </div>
              ) : null}

              {/* ปุ่ม "อนุมัติทั้งใบ" เดิมย้ายไปอยู่ในแถบส่งโทรใต้ลิสต์แล้ว (ชื่อใหม่
                  "ส่งทั้งหมดที่แมท") — สี่ทางเลือกจึงอยู่ที่เดียวกัน เห็นพร้อมกันเสมอ
                  แทนที่จะกระจายเป็นกล่องที่โผล่ ๆ หาย ๆ คนละที่ */}

              {/* คนที่ปฏิเสธใบนี้ถูกซ่อนไว้ — บอกจำนวนเสมอ และกดดูได้
                  ⚠️ ห้ามซ่อนแบบไม่บอก: เจ้าหน้าที่ต้องตอบได้ว่า "คนที่หายไปคือใคร"
                  ไม่งั้นจะกลายเป็นข้อมูลหายเงียบ ซึ่งเป็นสิ่งที่โปรเจกต์นี้กันมาตลอด */}
              {hiddenDeclinedCount > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
                  <span className="text-xs text-muted-foreground tabular-nums">
                    ปฏิเสธใบนี้แล้ว {hiddenDeclinedCount.toLocaleString('th-TH')} คน{showDeclined ? '' : ' · ซ่อนไว้'}
                  </span>
                  <Button variant="ghost" size="sm" type="button" onClick={() => setShowDeclined((v) => !v)}>
                    {showDeclined ? 'ซ่อน' : 'ดูรายชื่อ'}
                  </Button>
                </div>
              ) : null}

              {boardLoadingId === jobDetail.id ? (
                <AiEvaluationStatus source="board" />
              ) : boardErrorById[jobDetail.id] ? (
                <p className="text-xs text-destructive">{boardErrorById[jobDetail.id]}</p>
              ) : boardMatchById[jobDetail.id] ? (
                <>
                {boardWaitingById[jobDetail.id] ? (
                  <p className={cn('flex items-center gap-2 rounded-xl border px-3 py-2 text-xs', TONE.info.soft, TONE.info.value)}>
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                    กำลังค้นหาใหม่ · ที่เห็นอยู่เป็นผลรอบก่อน
                  </p>
                ) : null}
                {(boardMatchById[jobDetail.id] as BoardMatchResponse).manual_only ? (
                  <p className="rounded-xl border border-border bg-card px-3 py-3 text-xs text-muted-foreground" data-testid="match-manual-only">
                    ใบนี้ไม่ได้อยู่สถานะดำเนินการ ระบบเลยไม่จับคู่ให้ · กด "ค้นหาใหม่" ถ้าจะหาคน
                  </p>
                ) : recommendedCandidateCount(boardMatchById[jobDetail.id].matches) === 0 &&
                !(showDistantCandidates && distantCandidateCount(boardMatchById[jobDetail.id].matches) > 0) ? (
                  <p className="rounded-xl border border-border bg-card px-3 py-3 text-xs text-muted-foreground">
                    ยังไม่มีคนของเราที่ตรงกับใบนี้
                  </p>
                ) : (
                  <div className="space-y-2">
                    {/* น้ำหนักที่ใช้เรียงลิสต์นี้ — ใบไหนตั้งเองได้ (เจ้าของสั่ง 17 ส.ค. 2569)
                        ต้องบอกให้เห็นว่ากำลังเรียงด้วยน้ำหนักชุดไหน ไม่งั้นเรียงเปลี่ยนแล้วไม่รู้ว่าทำไม */}
                    {classic ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        เรียงตามน้ำหนัก<span className="font-medium text-foreground">{priorityOverridden ? 'ของใบนี้' : 'ค่ากลาง'}</span>
                      </span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setWeightsDialogOpen(true)}>
                        <SlidersHorizontal aria-hidden /> ตั้งน้ำหนัก
                      </Button>
                    </div>
                    ) : null}
                    {/* เรียงตามลำดับความสำคัญของเจ้าของ: อายุ → ที่อยู่ → ประสบการณ์ → รายได้
                        (เกณฑ์แข็งพังตกท้าย · คะแนนเท่ากันคงลำดับจาก AI — sort ของ JS เป็น stable) */}
                    {(() => {
                    const sortedBoard = boardMatchById[jobDetail.id].matches
                      .filter((m) => showDistantCandidates || isRecommendedTier(m.tier))
                      .filter((m) => !(hideProposed && proposedByKey[proposalKey('board', m.card_id)]))
                      // ปฏิเสธงานนี้ไปแล้ว → ไม่เสนอใบนี้ให้เขาอีก (เจ้าของสั่ง 11 ส.ค. 2569)
                      .filter((m) => showDeclined || !declinedRefs.has(boardPersonRef(m.card_id)))
                      .map((m) => ({
                        m,
                        priority: boardCandidatePriority(
                          jobDetail,
                          m,
                          priorityConfig,
                          screeningByRef[String(m.card_id)],
                        ),
                      }))
                      .sort((a, b) => compareCandidatePriority(a.priority, b.priority));
                    // ═══ โฉมใหม่ (26 พ.ย. 2569): คนละ 1 แถวในตาราง · ลำดับคนเดิม (น้ำหนักความสำคัญ) ═══
                    if (!classic) {
                      return (
                        <MatchPeopleTable
                          rows={sortedBoard.map(({ m }) => boardPersonRowOf(jobDetail, m)).filter((r) => !r.heldBy) /* เก็บไปโทรแล้ว = ออกจากหน้านี้ทันที ไปอยู่หน้าการติดต่อ (27 พ.ย. 2569 "ทำเหมือนหน้าการติดต่อ") */}
                          selectedCount={lumosSelectedCount}
                          busy={lumosSending || holdingSelf}
                          onHoldSelected={() => void holdSelectedForSelf()}
                          onSendSelected={() => beginSendFlow()}
                          onHoldOne={(id) => void holdSelectedForSelf({ board: [id], irecruit: [] })}
                          onSendOne={sendAiForBoardPerson}
                          onToggle={toggleLumosBoard}
                          onToggleMany={(ids, on) =>
                            setLumosSelectedBoard((prev) =>
                              on ? [...new Set([...prev, ...ids])] : prev.filter((id) => !ids.includes(id)),
                            )
                          }
                          onOpen={(id) => {
                            const m = sortedBoard.find((x) => x.m.card_id === id)?.m;
                            if (m) setCandDetail(m);
                          }}
                          renderCall={(id) => {
                            const ref = boardPersonRef(id);
                            const row = lumosStatusByRef[ref];
                            return row ? (
                              <LumosCallBadgeRow
                                row={row}
                                expanded={lumosExpandedRef === ref}
                                onToggle={() => setLumosExpandedRef((cur) => (cur === ref ? null : ref))}
                                onCancel={() => void cancelLumosForRef(row)}
                                cancelling={lumosCancellingRef === ref}
                              />
                            ) : null;
                          }}
                        />
                      );
                    }
                    return sortedBoard.map(({ m, priority }) => {
                        const meta = boardTierMeta(m.tier);
                        const branchAssignment = nearestBranchForBoardCandidate(jobDetail, m);
                        const branchProximity = boardBranchProximityMeta(branchAssignment);
                        const candidateKey = proposalKey('board', m.card_id);
                        const proposed = proposedByKey[candidateKey];
                        const otherActive = activeProposalByCandidate[candidateKey];
                        const activeElsewhere = otherActive && otherActive.job_id !== jobDetail.id ? otherActive : null;
                        const lumosRef = boardPersonRef(m.card_id);
                        const lumosRow = lumosStatusByRef[lumosRef];
                        const holdRef = boardPersonRef(m.card_id);
                        const hold = holdByRef[holdRef];
                        const heldByOther = hold && !hold.mine ? hold : null;
                        const heldByMe = hold && hold.mine ? hold : null;
                        // คนที่มีเจ้าหน้าที่รับไปตามอยู่ = ห้ามส่ง AI ทับ
                        // (server กันอีกชั้นที่ insertQueueItems — ตรงนี้แค่ไม่ให้ติ๊กแล้วงง)
                        /**
                         * ⚠️ **ติ๊กได้ทุกคนที่มีเบอร์** — เจ้าของทัก 13 ส.ค. 2569 ว่า
                         * "มันกดติ๊กเลือกไม่ได้" · เดิมปิดช่องติ๊กเมื่อส่ง AI ไปแล้วหรือมีคนถือ
                         * ซึ่งทำให้ **"เก็บไปโทรเอง" ทำไม่ได้ไปด้วย** ทั้งที่เป็นคนละเรื่องกัน
                         * ตอนนี้ปิดเฉพาะ "ไม่มีเบอร์" (ทำอะไรกับคนนี้ไม่ได้เลยจริง ๆ)
                         * ส่วนปุ่มไหนใช้กับใครได้ ไปตัดสินที่แถบปุ่มแทน (lumosSendActions)
                         */
                        const canPickForLumos = Boolean(m.mobile);
                        return (
                        <div
                          key={m.card_id}
                          className={cn(
                            // การ์ดพื้นเรียบ สีระดับความตรงเหลือที่จุดหน้าชื่อจุดเดียว (20 ต.ค. 2569 — เดิมพื้นทั้งการ์ดเป็นสี)
                            'matching-candidate-card rounded-xl border border-border bg-card p-3',
                            lumosSelectedBoard.includes(m.card_id) && 'border-primary',
                            proposed ? 'opacity-70' : '',
                          )}
                        >
                        <div className="flex items-start gap-3">
                          <Checkbox
                            checked={lumosSelectedBoard.includes(m.card_id)}
                            disabled={!canPickForLumos}
                            onCheckedChange={() => toggleLumosBoard(m.card_id)}
                            aria-label={`เลือก ${m.full_name} ให้ AI โทร`}
                            title={
                              !m.mobile
                                ? 'ไม่มีเบอร์มือถือ — ให้ AI โทรไม่ได้'
                                : lumosRow
                                  ? 'ส่ง AI โทรไปแล้ว — ติ๊กได้ เผื่อเก็บไปโทรเอง'
                                  : 'เลือกให้ AI โทร'
                            }
                            className="mt-0.5 shrink-0"
                          />
                        <button
                          type="button"
                          onClick={() => setCandDetail(m)}
                          // บรรทัด "แตะเพื่อดูรายละเอียด →" ถูกถอด (การ์ดรก) — คงคำใบ้ไว้ใน title
                          title="แตะเพื่อดูรายละเอียด"
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">
                              <TierCriteriaTooltip tier={m.tier}>
                                <span
                                  tabIndex={0}
                                  aria-label={`เกณฑ์สี ${TIER_CRITERIA[m.tier].label}`}
                                  className="cursor-help rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <ToneDot tone={meta.tone} />
                                </span>
                              </TierCriteriaTooltip>{' '}
                              {m.full_name}
                              {m.nick_name ? ` (${m.nick_name})` : ''}{' '}
                              <LumosUrgentBadge nextAction={lumosRow?.next_action} />
                            </span>
                            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                              {/* ป้าย "แมทอยู่ N งาน" — เฉพาะคนที่แมทเกิน 1 ใบ (เจ้าของสั่ง 12 ส.ค. 2569)
                                  hover เห็นเลขใบขอทั้งหมด · N นับเฉพาะใบเปิดใน BU + tier เขียว/เหลือง */}
                              {(() => {
                                const others = jobMatchesByCard[String(m.card_id)] ?? [];
                                if (others.length < 2) return null;
                                return (
                                  <span
                                    title={`แมทอยู่ ${others.length} งาน: ${others
                                      .map((j) => j.requestNo || j.jobId)
                                      .join(' · ')}`}
                                    className={cn(
                                      'rounded-full border px-2 py-0.5 text-xs font-medium',
                                      TONE.violet.soft,
                                      TONE.violet.value,
                                    )}
                                  >
                                    แมท {others.length} งาน
                                  </span>
                                );
                              })()}
                              {(() => {
                                const colBadge = boardColumnBadge(m.column_label);
                                return colBadge ? (
                                  <span
                                    className={cn(
                                      'rounded-full border px-2 py-0.5 text-xs font-medium',
                                      colBadge.cls,
                                    )}
                                  >
                                    {colBadge.text}
                                  </span>
                                ) : null;
                              })()}
                              {proposed ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                                    proposalStatusClass(proposed.status),
                                  )}
                                >
                                  <CheckCircle2 className="h-3 w-3" aria-hidden /> {proposalStatusLabel(proposed.status)}
                                </span>
                              ) : null}
                              {activeElsewhere ? (
                                <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', TONE.violet.soft, TONE.violet.value)}>
                                  ติดใบขอ {activeElsewhere.request_no || activeElsewhere.job_id.slice(0, 8)}
                                </span>
                              ) : null}
                              <TierCriteriaTooltip tier={m.tier}>
                                <span
                                  tabIndex={0}
                                  className="cursor-help rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {meta.label}
                                </span>
                              </TierCriteriaTooltip>
                            </div>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span>สกิล: {[m.job1_name, m.job2_name].filter(Boolean).join(' / ') || 'ไม่ระบุ'}</span>
                            {m.amphur_name || m.province_name ? (
                              <span>{[m.amphur_name, m.province_name].filter(Boolean).join(' ')}</span>
                            ) : null}
                            {m.age ? <span>อายุ {m.age}</span> : null}
                            {m.required_salary ? <span>ขอ {m.required_salary.toLocaleString()} บ.</span> : null}
                            {m.mobile ? (
                              /**
                               * เบอร์ไว้อ่าน/ก๊อป ไม่ใช่ปุ่มโทร — เจ้าของสั่ง 11 ส.ค. 2569 ว่าหน้านี้
                               * ไม่มี "รับไปโทรเอง" แล้ว เหลือทางเดียวคือติ๊กเลือกแล้วส่งให้ AI โทร
                               * (เดิมแตะเบอร์แล้วจับล็อก + ต่อสายให้ทันที)
                               */
                              <span className={cn('inline-flex items-center gap-1 font-medium', DASH.cell)}>
                                <Phone className="h-3.5 w-3.5" aria-hidden /> {m.mobile}
                              </span>
                            ) : null}
                          </div>
                          {branchProximity ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span
                                title={branchAssignment?.proximity_reason || undefined}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                                  branchProximity.cls,
                                )}
                              >
                                <MapPin className="h-3 w-3" aria-hidden /> {branchProximity.label}
                              </span>
                            </div>
                          ) : null}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {/* คะแนนที่ใช้เรียงลิสต์นี้ — ชี้เมาส์ดูที่มาของคะแนนรายเกณฑ์ */}
                            <span
                              title={describePriorityScore(priority, priorityConfig).join('\n')}
                              className={cn(
                                'cursor-help rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums',
                                priority.hardFails > 0
                                  ? cn(TONE.danger.soft, TONE.danger.value)
                                  : cn(TONE.neutral.soft, TONE.neutral.value),
                              )}
                            >
                              {priority.percent}%
                            </span>
                            <CandidateChecklist
                              job={jobDetail}
                              tier={m.tier}
                              sex={m.sex_code}
                              age={m.age}
                              areaParts={[m.amphur_name, m.province_name]}
                              salary={m.required_salary}
                              screening={screeningByRef[String(m.card_id)]}
                            />
                          </div>
                          {m.reason ? <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{m.reason}</p> : null}
                          </button>
                        </div>
                        {lumosRow ? (
                          <LumosCallBadgeRow
                            row={lumosRow}
                            expanded={lumosExpandedRef === lumosRef}
                            onToggle={() => setLumosExpandedRef((cur) => (cur === lumosRef ? null : lumosRef))}
                            onCancel={() => void cancelLumosForRef(lumosRow)}
                            cancelling={lumosCancellingRef === lumosRef}
                          />
                        ) : null}

                        {/* ⚠️ ปุ่ม "รับไปโทรเอง"/"ดึงมาโทรเอง" + แผงบันทึกผลโทร (CallHoldPanel)
                            เคยอยู่ตรงนี้ — เจ้าของสั่งเอาออก 11 ส.ค. 2569:
                            "matching เสร็จ ก็มีติ๊กแล้วมีปุ่มว่าส่ง AI โทรแค่นั้น"

                            หน้านี้จึงเหลือทางเดียว: ติ๊กเลือก → ส่ง AI โทร
                            ยังโชว์ป้ายว่ามีคนถืออยู่ (ถ้ามี) เพราะเป็นเหตุผลที่ AI จะไม่โทรคนนั้น
                            — ซ่อนไปเลยจะกลายเป็น "ติ๊กแล้วส่งแต่ไม่มีอะไรเกิดขึ้น" โดยไม่บอกทำไม
                            ⚠️ ตัวล็อกฝั่ง API ยังอยู่ครบและยังกรองที่ insertQueueItems เหมือนเดิม
                            (ถังต้องคนตามในหน้า Follow ยังกด "รับไปตาม" ได้) เอาออกแค่หน้านี้ */}
                        {heldByOther || heldByMe ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className={TONE.neutral.chip}>
                              {heldByMe ? 'คุณ' : heldByOther?.heldByName || 'เจ้าหน้าที่อีกคน'}
                              {' '}รับไปตามอยู่ · AI จะไม่โทรทับ
                            </span>
                          </div>
                        ) : null}
                        </div>
                        );
                      });
                    })()}
                  </div>
                )}
                </>
              ) : boardWaitingById[jobDetail.id] ? (
                <p className={cn('flex items-center gap-2 rounded-xl border px-3 py-3 text-xs', TONE.info.soft, TONE.info.value)}>
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                  กำลังค้นหาคนให้ใบนี้ ผลจะขึ้นเองเมื่อเสร็จ
                </p>
              ) : null}

              {/* โฉมใหม่: ทางหาคนเพิ่มอยู่แถวเดียวใต้ตาราง (ค้นหาใหม่ · กองไม่สนใจ) — "คนที่ยังไม่สมัคร" คือกล่องถัดไป */}
              {classic ? null : (
                <div className="flex flex-wrap items-center gap-2" data-testid="match-find-more">
                  <span className="text-sm text-muted-foreground">หาคนเพิ่ม</span>
                  {rematchButtonFor(jobDetail.id)}
                  <SelectionRecallButton jobId={jobDetail.id} />
                </div>
              )}

              {/* #2 (ยุบ) — ไม่พอ? หาผู้สมัครจากฐาน iRecruit แล้วเสนอในหน้านี้เลย */}
              {boardMatchById[jobDetail.id] && !boardErrorById[jobDetail.id] ? (
                <div className="space-y-3">
                  <Separator />
                <div className="space-y-3">
                  {/* QA 17 ต.ค. 2569: จอ 375 แถวนี้ล้น (ปุ่ม shrink-0 กินที่ ข้อความเหลือ 2–4 ตัวต่อบรรทัด ปุ่มหลุดนอกจอ)
                      ⇒ จอแคบเรียงซ้อนลงมา · ตั้งแต่ sm ขึ้นไปเป็นแถวเดียวเหมือนเดิม */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    {/* เจ้าของสั่ง 13 ส.ค. 2569: เลิกเรียกชื่อระบบ ("iRecruit") มาเป็นคำที่บอก
                        ว่าได้อะไร — คนกลุ่มนี้คือคนในฐานที่ **ยังไม่ได้สมัครใบขอนี้** */}
                    <div className="space-y-1">
                      <h3 className="text-sm font-medium text-foreground">คนที่ยังไม่สมัคร</h3>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {irMatchById[jobDetail.id]
                          ? `แนะนำ ${recommendedCandidateCount(irMatchById[jobDetail.id].matches)} คน`
                          : 'ค้นจากคนในฐานที่ยังไม่ได้สมัครใบนี้'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
                      <Button variant="outline" size="sm"
                        type="button"
                        disabled={irLoadingId === jobDetail.id}
                        onClick={() => void fetchIrecruit(jobDetail.id, !!irMatchById[jobDetail.id])}
                        title={SEARCH_LEGACY_POOL.hint}
                      >
                        {irLoadingId === jobDetail.id ? (
                          'กำลังค้นหา…'
                        ) : irMatchById[jobDetail.id] ? (
                          <>
                            <RefreshCw aria-hidden /> {SEARCH_LEGACY_POOL.again}
                          </>
                        ) : (
                          <>
                            <Search aria-hidden /> {SEARCH_LEGACY_POOL.label}
                          </>
                        )}
                      </Button>
                      {/* เลนคัดสรร (16 ส.ค.): โทรหมดแล้วไม่มีคน → ค้นเจอส่ง AI ทันที
                          เขียว+เหลือง · ไม่ต้องอนุมัติ · กัน 30 วัน (server) */}
                      {/* โฉมใหม่ถอด (เจ้าของ 26 พ.ย. 2569 "ปุ่ม AI โทรอะไรไม่รู้เยอะแยะ … แบบหน้าผู้สมัคร") —
                          ค้นเจอแล้วติ๊กส่งด้วยปุ่ม "ส่ง AI โทร" ตัวเดียวกับคนของเรา */}
                      {classic ? (
                      <Button size="sm"
                        type="button"
                        disabled={irLoadingId === jobDetail.id}
                        onClick={() => setIrSendConfirmJobId(jobDetail.id)}
                        title={SEARCH_LEGACY_POOL_AND_CALL.hint}
                      >
                        <PhoneForwarded aria-hidden /> {SEARCH_LEGACY_POOL_AND_CALL.label}
                      </Button>
                      ) : null}
                    </div>
                  </div>
                  {irSendNotice[jobDetail.id] ? (
                    <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.success.soft, TONE.success.num)}>
                      {irSendNotice[jobDetail.id]}
                    </p>
                  ) : null}

                  {irLoadingId === jobDetail.id ? (
                    <AiEvaluationStatus source="irecruit" />
                  ) : irErrorById[jobDetail.id] ? (
                    <p className="text-xs text-destructive">{irErrorById[jobDetail.id]}</p>
                  ) : irMatchById[jobDetail.id] ? (
                    recommendedCandidateCount(irMatchById[jobDetail.id].matches) === 0 &&
                    !(showDistantCandidates && distantCandidateCount(irMatchById[jobDetail.id].matches) > 0) ? (
                      <p className="rounded-xl border border-border bg-card px-3 py-3 text-xs text-muted-foreground">ไม่พบคนที่ตรงกับใบนี้</p>
                    ) : (
                      <div className="space-y-2">
                        {buildIrecruitDisplayRows(
                          jobDetail,
                          irMatchById[jobDetail.id].matches
                            .filter((m) => showDistantCandidates || isRecommendedTier(m.tier))
                            .filter((m) => !(hideProposed && proposedByKey[proposalKey('irecruit', m.id)]))
                            // ปฏิเสธงานนี้ไปแล้ว → ไม่เสนอใบนี้อีก (กติกาเดียวกับฝั่งบอร์ด)
                            .filter((m) => showDeclined || !declinedRefs.has(irecruitPersonRef(m.id))),
                          showDistantCandidates,
                        ).map((row) => {
                            if (row.kind === 'branch') {
                              return (
                                <div
                                  key={row.key}
                                  className="mt-3 rounded-xl bg-muted px-3 py-2 first:mt-0"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="space-y-1">
                                      <p className="text-sm font-medium text-foreground">{row.branch.branch_name_clean}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {[row.branch.district_hint, row.branch.province_hint].filter(Boolean).join(' · ') ||
                                          row.branch.branch_name_raw}
                                      </p>
                                    </div>
                                    <div className="shrink-0 space-y-1 text-right text-xs tabular-nums">
                                      <p className="font-medium text-foreground">ต้องการ {row.branch.requested_qty} คน</p>
                                      <p className="text-muted-foreground">ใกล้สาขา {row.candidateCount} คน</p>
                                    </div>
                                  </div>
                                </div>
                              );
                            }
                            const m = row.match;
                            const branchId = row.branchId;
                            const branchName = row.branchName;
                            const key = proposalKey('irecruit', m.id);
                            const proposed = proposedByKey[key];
                            const busy = proposingKey === key;
                            const otherActive = activeProposalByCandidate[key];
                            const activeElsewhere = otherActive && otherActive.job_id !== jobDetail.id ? otherActive : null;
                            const lumosRef = irecruitPersonRef(m.id);
                            const lumosRow = lumosStatusByRef[lumosRef];
                            // เหตุผลเดียวกับฝั่งบอร์ด — ติ๊กได้ถ้ามีเบอร์ ปุ่มค่อยตัดสินว่าใครทำอะไรได้
                            const canPickForLumos = Boolean(m.phone_number);
                            return (
                              <div
                                key={row.key}
                                className={cn(
                                  'matching-candidate-card space-y-2 rounded-xl border border-border bg-card p-3',
                                  lumosSelectedIrecruit.includes(m.id) && 'border-primary',
                                  proposed ? 'opacity-70' : '',
                                )}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                                    <Checkbox
                                      checked={lumosSelectedIrecruit.includes(m.id)}
                                      disabled={!canPickForLumos}
                                      onCheckedChange={() => toggleLumosIrecruit(m.id)}
                                      aria-label={`เลือก ${m.full_name} ให้ AI โทรสัมภาษณ์`}
                                      title={
                                        !m.phone_number
                                          ? 'ไม่มีเบอร์โทร — ให้ AI โทรไม่ได้'
                                          : lumosRow
                                            ? 'ส่ง AI โทรไปแล้ว'
                                            : 'เลือกให้ AI โทรสัมภาษณ์'
                                      }
                                      className="shrink-0"
                                    />
                                    <TierCriteriaTooltip tier={m.tier}>
                                      <span
                                        tabIndex={0}
                                        aria-label={`เกณฑ์สี ${TIER_CRITERIA[m.tier].label}`}
                                        className="cursor-help rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        <ToneDot tone={matchTierTone(m.tier)} />
                                      </span>
                                    </TierCriteriaTooltip>{' '}
                                    {m.full_name}{' '}
                                    <LumosUrgentBadge nextAction={lumosRow?.next_action} />
                                  </span>
                                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                    {proposed ? (
                                      <span
                                        className={cn(
                                          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                                          proposalStatusClass(proposed.status),
                                        )}
                                      >
                                        <CheckCircle2 className="h-3 w-3" aria-hidden /> {proposalStatusLabel(proposed.status)}
                                      </span>
                                    ) : null}
                                    {activeElsewhere ? (
                                      <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', TONE.violet.soft, TONE.violet.value)}>
                                        ติดใบขอ {activeElsewhere.request_no || activeElsewhere.job_id.slice(0, 8)}
                                      </span>
                                    ) : null}
                                    <TierCriteriaTooltip tier={m.tier}>
                                      <span
                                        tabIndex={0}
                                        className="cursor-help rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        {matchTierLabel(m.tier)}
                                      </span>
                                    </TierCriteriaTooltip>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span>{m.position_name || m.job_name_th || 'ไม่ระบุตำแหน่ง'}</span>
                                  {m.location_label ? <span>{m.location_label}</span> : null}
                                  {m.age != null ? <span>อายุ {m.age}</span> : null}
                                  {m.phone_number ? (
                                    <a
                                      href={`tel:${m.phone_number}`}
                                      className={cn('inline-flex items-center gap-1 font-medium hover:underline', DASH.cell)}
                                    >
                                      <Phone className="h-3.5 w-3.5" aria-hidden /> {m.phone_number}
                                    </a>
                                  ) : null}
                                </div>
                                <CandidateChecklist
                                  job={jobDetail}
                                  tier={m.tier}
                                  sex={m.sex}
                                  age={m.age}
                                  areaParts={[m.district_name, m.province_name, m.location_label]}
                                  licenses={m.driving_licenses}
                                  screening={irScreeningByRef[String(m.id)]}
                                />
                                <div>
                                  <Button
                                    type="button"
                                    variant="link"
                                    size="xs"
                                    onClick={() => setScreeningOpenIrId((prev) => (prev === m.id ? null : m.id))}
                                    className="h-auto px-0 text-muted-foreground"
                                  >
                                    {screeningOpenIrId === m.id ? 'ปิดผลคัดกรอง' : 'ผลคัดกรอง เหล้า-บุหรี่ / คดี'}
                                  </Button>
                                  {screeningOpenIrId === m.id ? (
                                    <div className="mt-1.5">
                                      <ScreeningEditor
                                        source="irecruit"
                                        candidateRef={String(m.id)}
                                        candidateName={m.full_name}
                                        record={irScreeningByRef[String(m.id)]}
                                        onSaved={(rec) =>
                                          setIrScreeningByRef((prev) => ({ ...prev, [rec.candidateRef]: rec }))
                                        }
                                      />
                                    </div>
                                  ) : null}
                                </div>
                                {m.reason ? (
                                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{m.reason}</p>
                                ) : null}
                                {proposed ? (
                                  <div className="space-y-1 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                                    <p className="font-medium text-foreground">ผู้ดำเนินการ {proposed.proposedByName || 'ไม่ระบุ'}</p>
                                    {proposed.branchName ? <p>สาขา {proposed.branchName}</p> : null}
                                    <p>เหตุผล {proposed.reason || 'ไม่ระบุ'}</p>
                                  </div>
                                ) : null}
                                {/* ⚠️ แถบปุ่มต่อแถว (เพิ่มรายละเอียดผู้สมัคร · ติดต่อแล้ว · จองตัว ·
                                    ลงงานแล้ว · ไม่ผ่าน · ยกเลิก) เคยอยู่ตรงนี้ — เจ้าของสั่งเอาออก
                                    13 ส.ค. 2569: "ใต้ชื่อคนเอาปุ่มที่ฉันบอกไปไว้แค่นั้น"
                                    (3 ทาง: อนุมัติทั้งใบ / ติ๊กส่งโทร / เก็บไปโทรเอง — อยู่ที่แถบ
                                    LumosSendBar ใต้ลิสต์ ไม่ใช่ต่อแถว)
                                    ⚠️ ตัวจัดการ (openIrecruitProposalAction ฯลฯ) ยังอยู่ —
                                    การจอง/ลงงานฝั่ง iRecruit **ไม่มีปุ่มเหลือแล้ว** จนกว่าจะมี
                                    ที่จองใหม่จากผลโทร "สนใจ" (แจ้งเจ้าของแล้ว) · ฝั่งบอร์ดยังจอง
                                    ได้จาก dialog รายละเอียดคน (กดที่ชื่อ) */}
                                {lumosRow ? (
                                  <LumosCallBadgeRow
                                    row={lumosRow}
                                    expanded={lumosExpandedRef === lumosRef}
                                    onToggle={() =>
                                      setLumosExpandedRef((cur) => (cur === lumosRef ? null : lumosRef))
                                    }
                                    onCancel={() => void cancelLumosForRef(lumosRow)}
                                    cancelling={lumosCancellingRef === lumosRef}
                                  />
                                ) : null}
                              </div>
                            );
                          })}
                      </div>
                    )
                  ) : (
                    <p className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">ยังไม่ได้ค้น</p>
                  )}
                  {/* ⚠️ แถบเดียวกับข้างบนเป๊ะ — props ต้องเหมือนกันทุกตัว
                      เดิมตัวนี้ส่ง onSend={() => setLumosConfirmOpen(true)} ซึ่งข้าม
                      beginSendFlow → ติ๊กคนชุดเดียวกันแต่กดคนละแถบได้ flow ไม่เหมือนกัน
                      (ฝั่งนี้ไม่มี popup "คนนี้แมทหลายงาน") */}
                  {/* ⚠️ **แถบปุ่มของฝั่งนี้ถูกถอดออกแล้ว** (เจ้าของทัก 13 ส.ค. 2569:
                      "พอติ๊กแล้วข้อ 2 กลับไม่ขึ้นให้กด แต่ไปขึ้นข้อ 3 ตลกปะ")
                      เดิมมีแถบเดียวกันสองที่ ใช้ selection ก้อนเดียวกันและ handler ชุดเดียวกัน
                      → ติ๊กที่ไหนก็ขยับทั้งคู่ แต่ตัวเลขคนละชุดเพราะแถบล่างไม่ได้รับยอดที่แยกแล้ว
                      ตอนนี้เหลือ **แถบเดียวติดก้น drawer** เห็นตลอดไม่ว่าจะติ๊กจากลิสต์ไหน */}
                  {proposeError ? <p className="text-xs text-destructive">{proposeError}</p> : null}
                </div>
                </div>
              ) : null}

              {/* ── แถบสรุป + ปุ่มลงมือ — **แถบเดียวของทั้ง drawer** ─────────────────
                  เจ้าของทัก 13 ส.ค. 2569 สองรอบ:
                  1) "ติ๊กข้อ 2 แต่เลขไปขึ้นข้อ 3" — เดิมมีแถบเดียวกันสองที่ ใช้ selection
                     ก้อนเดียวกันแต่เลขคนละชุด → ยุบเหลือแถบเดียว
                  2) "ไม่ต้องตึง" — เคยทำ sticky ติดก้นจอแล้วเจ้าของไม่เอา
                     ตอนนี้เป็นกล่องธรรมดาไหลตามเนื้อหา อยู่เหนือกล่อง "หาคนไม่พอ" */}
              {/* โฉมใหม่: ปุ่มคู่อยู่เหนือตารางคนแล้ว (แบบหน้าผู้สมัคร) — แถบนี้ขึ้นเฉพาะใบที่ไม่มีตาราง
                  แต่ติ๊กคนที่ยังไม่สมัครไว้ (ไม่งั้นติ๊กแล้วไม่มีปุ่มให้กด) */}
              {classic ||
              (lumosSelectedIrecruit.length > 0 &&
                !(
                  boardMatchById[jobDetail.id] &&
                  !(boardMatchById[jobDetail.id] as BoardMatchResponse).manual_only &&
                  (recommendedCandidateCount(boardMatchById[jobDetail.id].matches) > 0 ||
                    (showDistantCandidates && distantCandidateCount(boardMatchById[jobDetail.id].matches) > 0))
                )) ? (
              <div className="space-y-2 border-t border-border pt-4">
                <LumosSendBar
                  simple={!classic}
                  count={lumosSelectedCount}
                  allCount={approveAllCount}
                  matchedCount={matchedTotalCount}
                  busy={lumosSending}
                  onClear={clearLumosSelection}
                  creatingBatch={batchCreating}
                  onCreateBatch={() => void createBatchFromSelection()}
                  onSend={beginSendFlow}
                  onSendAll={approveWholeJob}
                  onHoldSelf={() => void holdSelectedForSelf()}
                  holdingSelf={holdingSelf}
                  sendableCount={lumosSelectedSendable}
                  holdableCount={lumosSelectedHoldable}
                />
              </div>
              ) : null}
              {/* ชุดที่ตั้งคิวไว้ (ถอนคำได้ 10 นาที) — ขึ้นทั้งสองโฉม · ว่าง = ไม่มีอะไรบนจอ */}
              <CallBatchUndoStrip
                batches={pendingBatches}
                cancellingId={batchCancellingId}
                onCancel={(id) => void cancelPendingBatch(id)}
              />

              {/* ── ขั้น 4 · หาคนไม่พอ — ส่งต่อทีมอื่น ────────────────────────────
                  เจ้าของสั่ง 13 ส.ค. 2569: เอากล่อง "หาได้ไม่ถึงเป้า" มารวมที่นี่
                  ("ไปไว้ด้วยกัน") — เดิมแยกกันอยู่คนละที่ทั้งที่พูดเรื่องเดียวกัน
                  และมีปุ่มส่งคำขอโพสคนละชุดจนไม่รู้ว่าอันไหนใช้ทำอะไร */}
              {boardMatchById[jobDetail.id] ? (
                <Card className="space-y-3 rounded-2xl p-4">
                  <h3 className="text-sm font-medium text-foreground">หาคนไม่พอ</h3>

                  {/* สรุปว่าตอนนี้ได้เท่าไหร่จากเป้า — รายละเอียดพับเก็บ */}
                  {(() => {
                    const bm = boardMatchById[jobDetail.id];
                    if (!bm?.recommended_target) return null;
                    const got = recommendedCandidateCount(bm.matches);
                    const short = got < bm.recommended_target;
                    if (!short && !bm.fallback_used) return null;
                    return (
                      <details className="text-xs">
                        <summary className="cursor-pointer list-none font-medium text-foreground marker:hidden tabular-nums">
                          {short ? `ได้ ${got} จากเป้า ${bm.recommended_target} คน` : `ได้ครบเป้า ${got} คน`}
                        </summary>
                        <p className="mt-2 leading-relaxed text-muted-foreground">
                          เป้าคือ “อัตราที่ขอ × 3” ·{' '}
                          {short
                            ? `ค้นครบ 3 ถังแล้ว (ไม่มีงาน · Re Use · Drop) ได้ ${got} คน · หาเพิ่มได้ที่ "คนที่ยังไม่สมัคร"`
                            : `ค้นถังถัดไปให้แล้ว → รวมแนะนำ ${got} คน`}
                        </p>
                      </details>
                    );
                  })()}
                  {/* คำขอที่ส่งไปแล้ว — โชว์ ID + สถานะ เพื่อให้ตามงานกับทีมคอนเทนต์ได้
                      ⚠️ ส่งประเภทไหนไปแล้วซ่อน**เฉพาะปุ่มนั้น** อีกทางยังส่งเพิ่มได้
                      (migration 080 เปิดให้ใบเดียวมีทั้ง Content และ Scraping)
                      🔴 27 ก.ย. 2569 เจ้าของสั่ง "เอาแค่ปุ่ม" — สองปุ่มนี้ยังใช้อยู่ แต่หน้ารวม
                      `/matching/job-postings` ถูกถอด ⇒ ลิงก์ "ดูคำขอทั้งหมด" หายไปด้วย
                      (ไม่มีหน้าให้เปลี่ยนสถานะแล้ว — เจ้าของรับทราบว่าคำขอจะค้าง "รอดำเนินการ") */}
                  {(() => {
                    const active = jobPostingsByJobId[jobDetail.id] ?? [];
                    return (
                      <>
                        {active.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {active.map((x) => (
                              <span key={x.id} className="inline-flex items-center gap-1">
                                <span
                                  title={x.id}
                                  className={cn(
                                    'rounded-full border border-border px-2 py-0.5 text-xs tabular-nums text-muted-foreground',
                                  )}
                                >
                                  {x.id.slice(0, 8)}
                                </span>
                                <span className={cn(jobPostingStatusChip(x.status), 'jarvis-chip-sm')}>
                                  {x.request_type === 'scraping' ? 'Scraping' : 'Content'} ·{' '}
                                  {jobPostingStatusLabel(x.status)}
                                </span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {/* 🔴 สั่งโพสต์ + ขอ Scrap ย้ายไปป๊อปประกาศที่เดียว (เจ้าของ 20 ต.ค. 2569 Choice
                            "เอาออก สั่งจากป๊อปประกาศที่เดียว") — ที่นี่เหลือแค่สถานะของคำขอที่ส่งไปแล้ว */}
                      </>
                    );
                  })()}
                </Card>
              ) : null}

            </div>
          ) : null}
    </>
  );

  return (
    <div>
      <EmergencyRequestDialog
        open={emgOpen}
        job={emgEditJob}
        onClose={() => setEmgOpen(false)}
        onSaved={(saved) => {
          void fetchServerPage(1, false);
          openJob(saved);
        }}
      />
      {/* ช่องค้นหาอยู่แถวเดียวกับหัวเรื่องแบบหน้า Dashboard (เจ้าของสั่ง 10 ส.ค. 2569)
          เดิมอยู่ในกล่องตัวกรองใต้แผง funnel ซึ่งต้องเลื่อนลงไปหา */}
      {embedded || locked ? null : (
      <PageHeader
        /* 🔴 ชื่อหัวหน้าต้อง = ชื่อเมนู เสมอ — เดิมเป็น "Matching — คนของเรา" */
        title={conveyorLabel('matching')}
        /* คำโปรยใต้หัวเรื่องเอาออก (เจ้าของสั่ง 13 ส.ค. 2569) — หน้านี้คนใช้ทุกวันอยู่แล้ว */
        subtitle=""
        backPath="/matching"
        actions={
          searchInHeader ? undefined : (
            <SearchField
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหา site / หน่วยงาน / ตำแหน่ง / สถานที่"
              wrapperClassName="w-full sm:w-[26rem]"
            />
          )
        }
      />
      )}
      {locked ? null : (
      <div className={cn('space-y-4', !embedded && 'px-4 md:px-6')}>
        {/* การไหลของการโทร — เจ้าของสั่งให้มี "เฉพาะหน้านี้" (10 ส.ค. 2569)
            ใช้คอมโพเนนต์ตัวเดียวกับหน้า Follow ตัวเลข/นิยาม/โทนสีจึงมาจากที่เดียวกัน
            เริ่มที่ "ทั้งระบบ" เพราะงานโทรเกือบทั้งหมดออกจากหน้านี้อยู่แล้ว
            (ข้อมูลจริง: คนของเรา 5,280 + iRecruit 26 + Follow 1) แล้วกดสลับดูรายต้นทางได้
            หัวแผงบอกเสมอว่ากำลังดูต้นทางไหน จึงไม่ซ้ำรอย "เลขถูกแต่ตอบผิดคำถาม" */}
        {/* เจ้าของสั่ง 11 ส.ค. 2569: เอาการ์ดสรุปฝั่งงานเข้ามารวมกับการไหลของงาน
            "จะได้ติดตามได้ง่าย ๆ ในแบบ visual ที่ชัดเจน" — เดิมเป็นสองก้อนคนละที่
            คนอ่านต้องกวาดตาสองรอบแล้วต่อเรื่องเอาเองว่าอัตราที่ยังไม่มีคนกับสายที่โทรไป
            เกี่ยวกันยังไง · ตอนนี้อ่านรวดเดียว: มีอัตราเท่าไหร่ → AI หาคนได้แค่ไหน →
            โทรไปถึงไหนแล้ว
            ⚠️ การ์ดแถวฝั่งงาน **ยังเป็นตัวกรองรายการด้านล่างเหมือนเดิม** (กล่องตัวกรอง
            ถูกเอาออกไปแล้ว 10 ส.ค. นี่คือทางกรองทางเดียวที่เหลืออยู่ ห้ามทำหาย) */}
        {/* แผง "AI โทร" — 2 แถวสถานะเดียวกัน (AI · คนเก็บไปโทร) ในกรอบเดียว
            (เจ้าของสั่ง 14 ส.ค. 2569 · แทน CallFunnelPanel เดิมที่เป็น funnel 4 ช่อง)
            ⚠️ หน้า Follow ยังใช้ CallFunnelPanel อยู่ — แผงนี้เฉพาะหน้า Matching */}

        {/* แถบชิปกรองรายการ — แทน "ขั้น 1 ฝั่งงาน" เดิม (ทางกรองทางเดียวที่เหลือ ห้ามทำหาย)
            โฉมเดียวกับชิปเลนหน้าโพสต์ประกาศ (15 ต.ค. 2569): ปุ่ม xs · ทึบเมื่อเลือก · เลขต่อท้าย */}
        {/* ═══ โฉมใหม่ (26 พ.ย. 2569): 4 กล่องของใบ แทนชิปทั้งหมด/ฉุกเฉิน/มีคนแนะนำ/ไม่มีคนแนะนำ ═══
            กดกล่อง = ดูใบในกล่องนั้น เรียงตามกล่อง · บรรทัดสมการบอกว่า 4 กล่องรวมกันได้ทั้งหมด */}
        {classic ? null : (
          <div className="space-y-2" data-testid="matching-groups">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MATCH_GROUPS.map((g) => {
                const c = serverSummary?.groups?.[g.key];
                const on = workflowFilter === g.key;
                const loading = (loadingJobs || serverListLoading) && !c;
                return (
                  <Button
                    key={g.key}
                    type="button"
                    variant="outline"
                    data-testid={`matching-group-${g.key}`}
                    aria-pressed={on}
                    disabled={serverListLoading}
                    onClick={() => {
                      setUrgentOnly(false);
                      setWorkflowFilter(g.key);
                      setSortBy('group');
                    }}
                    className={cn(
                      'h-auto flex-col items-start gap-0 whitespace-normal rounded-xl px-3 py-2.5 text-left font-normal disabled:cursor-wait',
                      on && 'border-primary ring-1 ring-primary',
                    )}
                  >
                    <span className="block text-2xl font-medium tabular-nums text-foreground">
                      {loading ? '…' : (c?.jobs ?? 0).toLocaleString('th-TH')}
                    </span>
                    <span className="block text-sm text-foreground">{g.label}</span>
                    <span className="block text-xs tabular-nums text-muted-foreground">
                      {loading ? '…' : `${(c?.positions ?? 0).toLocaleString('th-TH')} อัตรา`}
                    </span>
                  </Button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {serverSummary?.groups ? (
                <p className="text-xs tabular-nums text-muted-foreground" data-testid="matching-groups-sum">
                  {MATCH_GROUPS.map((g) => serverSummary.groups![g.key].jobs.toLocaleString('th-TH')).join(' + ')} ={' '}
                  {MATCH_GROUPS.reduce((s, g) => s + serverSummary.groups![g.key].jobs, 0).toLocaleString('th-TH')} ใบ
                  {workflowFilter === 'no_match'
                    ? ` · ค้นแล้วไม่เจอ ${serverSummary.groups.noMatchAnalyzed.toLocaleString('th-TH')} ใบ · ข้อมูลไม่ครบ ${(serverSummary.groups.noMatchBlocked ?? 0).toLocaleString('th-TH')} ใบ · ยังไม่ได้ค้น ${serverSummary.groups.noMatchUnanalyzed.toLocaleString('th-TH')} ใบ`
                    : ''}
                </p>
              ) : null}
              {/* ปุ่มกางสถิติ "AI โทร" ถอดจากโฉมใหม่ (เจ้าของ 26 พ.ย. 2569 "ปุ่ม AI โทรอะไรไม่รู้เยอะแยะ … แบบหน้าผู้สมัคร") */}
              <Button
                type="button"
                size="sm"
                className="ml-auto"
                data-testid="emergency-request-new"
                onClick={() => {
                  setEmgEditJob(null);
                  setEmgOpen(true);
                }}
              >
                <Plus aria-hidden /> ใบฉุกเฉิน
              </Button>
            </div>
          </div>
        )}
        {classic ? (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="matching-filter-chips">
          {filterChips.map((c) => (
            <Button
              key={c.key}
              type="button"
              size="xs"
              variant={c.active ? 'default' : 'outline'}
              onClick={c.on}
              disabled={serverListLoading}
              aria-pressed={c.active}
              className="shrink-0"
            >
              {c.label}
              {/* ระหว่างโหลดยังไม่รู้เลข — ห้ามขึ้น 0 (QA 17 ต.ค. 2569) · 1 พ.ย. 2569 ชิปหน้าตาเดียวกับหน้าโพสต์ประกาศ (เลขไม่ระบายสี + หน่วยใบ) */}
              <span className="tabular-nums">
                {(loadingJobs || serverListLoading) && c.count === 0 ? '…' : `${c.count.toLocaleString('th-TH')} ใบ`}
              </span>
            </Button>
          ))}
          {/* แผง AI โทร พับเป็นปุ่มเดียว (15 ต.ค. 2569 ตัดหนัก) — กดแล้วกางแถวตัวเลข 2 แถวใต้แถบนี้ */}
          <Button
            type="button"
            size="xs"
            variant={aiFlowOpen ? 'secondary' : 'ghost'}
            onClick={() => setAiFlowOpen((v) => !v)}
            aria-expanded={aiFlowOpen}
            className="ml-auto shrink-0"
          >
            AI โทร
            <span className="tabular-nums">{aiFlowTotal === null ? '…' : aiFlowTotal.toLocaleString('th-TH')}</span>
            <ChevronDown className={cn('transition-transform', aiFlowOpen && 'rotate-180')} aria-hidden />
          </Button>
        </div>
        ) : null}
        <AiCallFlowPanel defaultSource="all" open={aiFlowOpen} onTotal={setAiFlowTotal} />

        {/* ⚠️ MyCallsSection ("โทรของฉัน") เคยอยู่ตรงนี้ (14 ส.ค. เช้า) — เจ้าของสั่งย้าย
            (14 ส.ค.): "เก็บไปโทรเองแล้วไปอยู่ไหนหาไม่เจอ · ให้ไปอยู่หน้าการติดต่อ"
            → Matching = ที่ "เก็บ" (action) · แท็บการติดต่อบนบอร์ด = ที่ "ดู+โทร" (ปลายทาง)
            เหมือนบอร์ด: เก็บไปติดต่อที่ dialog แล้วไปดูที่แท็บการติดต่อ · ตอนนี้ MyCallsSection
            อยู่ในแท็บการติดต่อ (RmWorkspace) แยกส่วนจาก list "เก็บไปติดต่อ" (claim) */}

        {/* ⚠️ แผง "ชุดส่งงานโทร" (CallBatchPanel) เคยอยู่ตรงนี้ — เจ้าของสั่งเอาออก 10 ส.ค. 2569
            เอาออกจากทุกหน้าแล้ว (หน้าหลัก → หน้านี้ → ไม่เอาเลย) และลบคอมโพเนนต์ทิ้ง

            **ทางตันที่ตามมาถูกปิดแล้ว 11 ส.ค. 2569** — เจ้าของเคาะว่าให้ข้ามขั้นอนุมัติ
            ปุ่มในแถบติ๊กเลือกจึงเป็น "ตั้งคิวโทร (n)" ที่สร้างชุด `approved` เลย
            แล้วคงช่วงถอนคำ 10 นาทีไว้เป็นตัวกันพลาด (ดู CallBatchUndoStrip ใต้แถบติ๊กเลือก)

            โหมด assist (ระบบจัดชุด คนอนุมัติ) ถูกถอดทิ้งในวันเดียวกัน — มันเป็นทางเดียว
            ที่เหลือที่ยังผลิตชุด `pending_approval` ได้ ซึ่งไม่มีใครอนุมัติได้แล้ว */}

        {/* ⚠️ กล่องตัวกรอง (ด่วนเท่านั้น · BU · หน่วยงาน · ชิปสถานะ 6 ตัว) เคยอยู่ตรงนี้
            — เจ้าของสั่งเอาออก 10 ส.ค. 2569

            **state ของตัวกรองยังอยู่ครบและยังทำงาน** (`urgentOnly` · `buFilter` · `unitFilter`
            · `workflowFilter`) เพราะยังมีทางตั้งค่าจากที่อื่น:
            - ลิงก์จากหน้าหลัก (`?workflow=none` / `?workflow=green`) และการ์ดสรุปด้านล่าง
              ซึ่งกดแล้วตั้ง workflowFilter ให้
            - URL param ที่แชร์กันไว้เดิมยังใช้ได้ ไม่พัง
            ถ้าวันไหนอยากได้ตัวกรองกลับมา เปิดบล็อกนี้คืนได้เลยโดยไม่ต้องแก้ตรรกะ */}

        {/* ⚠️ กล่องสรุป 5 ใบเคยอยู่ตรงนี้ — ย้ายขึ้นไปรวมในแถบ "การไหลของงาน" ด้านบน
            (เจ้าของสั่ง 11 ส.ค. 2569) · ตัวสร้างอยู่ที่ `demandFlowRow` ใกล้ ๆ state ของตัวกรอง
            ตรรกะการกดกรองไม่เปลี่ยนเลย เปลี่ยนแค่ที่วางกับหน้าตาให้เป็นชุดเดียวกับเส้นการโทร */}
        {/* ⚠️ บรรทัด "AI วิเคราะห์แล้ว N ใบ · ที่เหลือประมาณจากสกิล…" เคยอยู่ตรงนี้ —
            เจ้าของสั่งเอาออก 13 ส.ค. 2569 · ความหมายเดิมยังบอกอยู่ที่ชิปบนการ์ดแต่ละใบ
            ("AI แนะนำ N" ทึบ = ผ่าน AI แล้ว · "~N (ยังไม่ผ่าน AI)" เส้นประ = ประมาณ) */}

        {/* ⚠️ ชิป "ของฉันถืออยู่ n คน" เคยอยู่ตรงนี้ — เอาออกพร้อมปุ่มรับไปโทรเอง
            (เจ้าของสั่ง 11 ส.ค. 2569) หน้านี้ไม่มีทางรับงานโทรและไม่มีที่บันทึกผลแล้ว
            ชิปที่นับงานที่รับไว้จึงชี้ไปที่ที่ไม่มีอยู่ · งานที่ยังถืออยู่ดูได้ที่ถัง
            "ต้องคนตาม" ในแถบการไหลของงาน ซึ่งเป็นที่ที่กดรับมาแต่แรก */}

        {/* หัวลิสต์ — เจ้าของสั่ง 13 ส.ค. 2569 ให้เหลือแค่ของที่ใช้จริง:
            ตัดบรรทัด "ใบขอ N รายการ · แสดงลำดับ…" ออก (ยอดรวมอยู่บนแถบการไหลของงานแล้ว
            เลขหน้าอยู่ที่แถบเลขหน้าท้ายลิสต์) · "หน้าละ" กับ "เรียงตาม" เป็น dropdown
            แทนแถบปุ่ม 5 อัน (กินที่ทั้งบรรทัดโดยที่คนเลือกครั้งเดียวแล้วไม่แตะอีก) ·
            คู่มือ "สีบอกอายุใบขอ" ตัดออก (แถบสีซ้ายการ์ดมี title บอกเกณฑ์อยู่แล้ว) */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
          {loadingJobs || serverListLoading ? (
            <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>กำลังโหลดรายการ…</span>
            </p>
          ) : null}
          {/* มือถือ (QA 5 ธ.ค. 2569 ข้อ 27): ตัวเลือกยาว "เรียงตาม" เคยล้นขอบจอ ⇒ หดได้ ไม่ตรึงความกว้าง */}
          <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              <span>หน้าละ</span>
              <select
                value={pageSize}
                disabled={serverListLoading}
                onChange={(e) => changePageSize(Number(e.target.value))}
                className="rounded-lg border border-border bg-background px-2 py-1 text-xs font-medium tabular-nums text-foreground disabled:cursor-wait"
              >
                {MATCHING_PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 max-w-full items-center gap-1 text-xs text-muted-foreground">
              <span className="shrink-0">เรียงตาม</span>
              <select
                value={sortBy}
                disabled={serverListLoading}
                onChange={(e) => setSortBy(e.target.value as MatchingListSort)}
                className="min-w-0 max-w-full truncate rounded-lg border border-border bg-background px-2 py-1 text-xs font-medium text-foreground disabled:cursor-wait"
              >
                {(
                  [
                    ...(classic ? [] : ([['group', 'ตามกล่องที่เลือก']] as Array<[MatchingListSort, string]>)),
                    ['default', 'เลยกำหนดและฉุกเฉินก่อน'],
                    ['age_desc', 'ค้างนานสุด → ใหม่สุด'],
                    ['age_asc', 'ใหม่สุด → ค้างนานสุด'],
                    ['recommend', 'มีคนแนะนำก่อน'],
                    ['green_desc', 'ใบที่มีคนตรงสเปกมากสุดก่อน'],
                    ['no_recommend', 'ยังไม่มีคนแนะนำก่อน'],
                  ] as Array<[MatchingListSort, string]>
                ).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {/* ⚠️ ชิป "AI พร้อมแล้ว" (สถานะ idle) เคยอยู่ระหว่างสองชิปนี้ — เจ้าของสั่งเอาออก
                12 ส.ค. 2569 ("AI พร้อมแล้ว ไม่ต้องเอามาโชว์") · idle = ไม่มีข้อมูลให้ทำอะไรต่อ
                คงไว้เฉพาะสถานะที่คนต้องรู้: กำลังประมวลผล (มีของกำลังวิ่ง) กับ ปิดอยู่ */}
            {workerStatus?.started && workerStatus.queueSize > 0 ? (
              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', TONE.warn.soft, TONE.warn.value)}>
                <LoaderCircle className="h-2.5 w-2.5 animate-spin" /> AI กำลังประมวลผล {workerStatus.queueSize} ใบ
              </span>
            ) : workerStatus && !workerStatus.enabled ? (
              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', TONE.neutral.soft, DASH.muted)}>
                AI ปิดอยู่
              </span>
            ) : null}
          </div>
        </div>

        {/* การ์ดรวมใบขอ */}
        <div className="space-y-2.5" ref={listTopRef}>
          {serverListError ? (
            <p className={cn('rounded-xl border px-3.5 py-2.5 text-xs font-medium', TONE.danger.soft, TONE.danger.value)}>
              {serverListError} — ลองรีเฟรชหน้า
            </p>
          ) : null}
          {/* โหลดครั้งแรก (ยังไม่มีข้อมูลใน cache) — spinner ตัวเดียวพร้อมข้อความ
              ชัดกว่าการ์ดหลอก 8 ใบ ที่คนเข้าใจผิดว่าหน้าค้างแล้วกด refresh ซ้ำ */}
          {rows.length === 0 && (loadingJobs || serverListLoading) ? (
            <div className="glass-card flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/70 px-6 py-16 text-center">
              <LoaderCircle className="h-8 w-8 animate-spin text-primary" aria-hidden />
              <div>
                <p className="text-sm font-medium text-foreground">กำลังโหลดใบขอ…</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  ดึงใบขอจากระบบ <Term k="erp" /> พร้อมผลที่ AI คิดไว้ · ไม่ต้องกดซ้ำ
                </p>
              </div>
            </div>
          ) : null}
          {rows.length === 0 && !loadingJobs && !serverListLoading ? (
            <div className="glass-card rounded-2xl p-8 border border-white/70 text-center text-muted-foreground">
              <Search className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium text-foreground">ไม่พบใบขอตามเงื่อนไข</p>
            </div>
          ) : null}
          {/* ═══ การ์ดใบขอ — กริด 3 คอลัมน์แบบการ์ดหน้าโพสต์ประกาศ (เจ้าของ Choice 15 ต.ค. 2569 "แบบโพสต์ประกาศ") ═══
              เดิมการ์ดยาวเต็มแถว + แถบสีซ้าย + แถบผลโทร 6 ช่อง (ส่วนใหญ่ 0) · ตอนนี้: ชื่อ/ตำแหน่ง · ป้ายอายุมุมขวา ·
              ชิปทำต่อ · ที่อยู่/เงิน/วันที่ · ผลโทรบรรทัดเดียว · ก้นการ์ด = เหลือหา + ปุ่ม
              🔴 ป้ายอายุใช้ getJobAgeChipInfo ตัวเดียวกับโพสต์ประกาศ (ห้ามสเกลสีอายุชุดที่สอง) */}
          <div
            className={cn(
              'grid grid-cols-1 gap-3 transition-opacity duration-200 sm:grid-cols-2 lg:grid-cols-3',
              rows.length > 0 && serverListLoading && 'pointer-events-none opacity-50',
            )}
            data-testid="matching-job-grid"
          >
          {visibleRows.map((j) => {
            const matchCount = boardMatchById[j.id]
              ? recommendedCandidateCount(boardMatchById[j.id].matches)
              : serverStoredMatches[j.id]
                ? serverStoredMatches[j.id].recommended
                : undefined;
            const requested = requestPositionCount(j);
            const remaining = officialRemainingCount(j);
            const age = getJobAgeChipInfo(j);
            return (
              <Card
                key={j.id}
                role="button"
                tabIndex={0}
                onClick={() => openJob(j)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openJob(j);
                  }
                }}
                className="group flex h-full cursor-pointer flex-col gap-2 rounded-2xl p-3 shadow-sm transition-colors hover:border-primary/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                {/* ── ชื่อ + ตำแหน่ง · มุมขวา = ด่วน / ผ่านมากี่วัน ── */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    {/* ชื่อ/ตำแหน่ง/บรรทัดรอง — ตัวเดียวกับการ์ดโพสต์ประกาศ (BoardJobCard) */}
                    <h2 className="line-clamp-2 text-lg font-medium text-foreground group-hover:text-primary">
                      {jobBoardCardTitle(j)}
                      {isNewRequestDate(j.request_date) ? <NewBadge /> : null}
                    </h2>
                    <p className="line-clamp-1 text-base font-medium text-primary">{publicJobTitle(j)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {/* โฉมใหม่ถอดป้ายฉุกเฉิน (26 พ.ย. 2569) — ติด 211 จาก 320 ใบ ไม่ช่วยแยกใบไหนด่วนจริง */}
                    {classic && j.urgency === 'urgent' ? (
                      <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-sm font-medium text-destructive">ฉุกเฉิน</span>
                    ) : null}
                    <span className={cn('rounded-md border px-1.5 py-0.5 text-sm font-medium', JOB_AGE_CHIP_META[age.level].chipCls)} title={age.title}>
                      {age.cardText}
                    </span>
                  </div>
                </div>

                {/* ── ที่ไหน — ของอื่น (ชิปทำต่อ · AI แนะนำ · เงิน/วันที่ · ผลโทร · หาคนจากกองไม่สนใจ) อยู่ในป๊อปรายละเอียด
                    (เจ้าของ 15 ต.ค. 2569 "หน้าจับคู่ก็รก ดูไม่เป็นมืออาชีพ" · Choice "ตัดหนัก เหลือเท่าที่ต้องใช้") ── */}
                <p className={cn('flex min-w-0 items-start gap-1.5 text-sm', DASH.muted)}>
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="line-clamp-2 min-w-0">{j.location_address || EM_DASH}</span>
                </p>
                {/* โฉมใหม่: บรรทัดเดียวบอกว่าใบนี้มีคนแค่ไหน ตามกล่องของใบ (ตัวตัดสินเดียวกับกล่อง) */}
                {classic
                  ? null
                  : (() => {
                      const calls = serverLumosSummary[j.id];
                      const g = matchGroupOf(matchCount ?? 0, calls);
                      const text =
                        g === 'needs_human'
                          ? `รอตาม ${(calls?.needsHuman ?? 0).toLocaleString('th-TH')} คน · ส่ง AI แล้ว ${(calls?.sent ?? 0).toLocaleString('th-TH')} คน`
                          : g === 'ai_sent'
                            ? `แนะนำ ${(matchCount ?? 0).toLocaleString('th-TH')} คน · ส่ง AI แล้ว ${(calls?.sent ?? 0).toLocaleString('th-TH')} คน`
                            : g === 'call_ready'
                              ? `แนะนำ ${(matchCount ?? 0).toLocaleString('th-TH')} คน`
                              : 'ยังไม่มีคนแนะนำ';
                      return (
                        <p className="text-sm tabular-nums text-foreground" data-testid="matching-card-people">
                          {text}
                        </p>
                      );
                    })()}

                {/* ── ก้นการ์ด: เหลือหา + ปุ่มทำต่อ ── */}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <p className="text-sm text-foreground">
                    เหลือหา <b className={cn('tabular-nums', TONE.warn.value)}>{remaining}</b>
                    <span className={DASH.muted}> / {requested} อัตรา</span>
                  </p>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      openJob(j);
                    }}
                    className="shrink-0 rounded-lg"
                  >
                    <Users aria-hidden />
                    {boardLoadingId === j.id ? 'กำลังโหลด…' : matchCount != null ? `ดูคน ${matchCount}` : 'ดูคน'}
                  </Button>
                </div>
              </Card>
            );
          })}
          </div>
          {totalPages > 1 ? (
            <nav aria-label="เปลี่ยนหน้ารายการใบขอ" className="space-y-1.5 pt-1">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <Button type="button" variant="outline" size="sm" disabled={serverListLoading || currentPage <= 1} onClick={() => goToPage(currentPage - 1)}>
                  ← ก่อนหน้า
                </Button>
                {pageItems.map((item, idx) =>
                  item === '…' ? (
                    <span key={`gap-${idx}`} className="px-1 text-sm text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <Button
                      key={item}
                      type="button"
                      size="sm"
                      variant={item === currentPage ? 'default' : 'outline'}
                      disabled={serverListLoading}
                      onClick={() => goToPage(item)}
                      aria-current={item === currentPage ? 'page' : undefined}
                      className="min-w-9 tabular-nums"
                    >
                      {item}
                    </Button>
                  ),
                )}
                <Button type="button" variant="outline" size="sm" disabled={serverListLoading || currentPage >= totalPages} onClick={() => goToPage(currentPage + 1)}>
                  ถัดไป →
                </Button>
              </div>
              <p className="text-center text-xs text-muted-foreground">
                {serverListLoading
                  ? 'กำลังโหลด…'
                  : `แสดงลำดับ ${pageRangeStart.toLocaleString()}–${pageRangeEnd.toLocaleString()} จาก ${listTotal.toLocaleString()} ใบ`}
              </p>
            </nav>
          ) : null}
        </div>
      </div>
      )}

      {/* Drawer: คนของเรา ต่อใบขอ */}
      {/* 🔴 `backClose={false}` — แผงนี้ผูกกับ `?jobId=` อยู่แล้ว ปล่อยให้ตัวห่อกลาง
          ของ shadcn ปักประวัติซ้ำ = สองระบบแย่งกันจัดการ (ดู `useUrlDialogHistory`) */}
      {locked ? (
        <div data-testid="unit-match-panel">{jobPanelBody}</div>
      ) : (
      <Sheet backClose={false} open={!!jobDetail} onOpenChange={(o) => !o && closeJob()}>
        <SheetContent
          side="right"
          // โฉมใหม่เป็นตารางคน 7–8 คอลัมน์ — ป๊อปกว้างขึ้นให้เห็นครบไม่ต้องเลื่อนข้าง (ตรวจบนเว็บ 26 พ.ย. 2569)
          className={cn(
            'matching-sheet-scroll w-full overflow-y-auto [scrollbar-gutter:stable]',
            classic ? 'sm:max-w-xl' : 'sm:max-w-4xl',
          )}
        >
          {/* 20 ต.ค. 2569 เจ้าของ: "แก้หน้านี้ให้ดูสวย ดูง่าย ลดความเป็น AI · ใช้ shadcn · ระยะห่างเท่ากัน"
              ⇒ หัวใบขอเป็น Card เดียว · ป้ายเงื่อนไขเป็น Badge · ปุ่มเป็น Button · ตัดเลขใบขอที่ขึ้นซ้ำ */}
          <SheetHeader className="space-y-1">
            <SheetTitle className="text-foreground">จับคู่คนกับใบขอ</SheetTitle>
            {/* โฉมใหม่ถอดบรรทัดชื่อถังบนบอร์ด (ศัพท์ภายใน คนทั่วไปอ่านไม่ออก) — คงไว้ให้โปรแกรมอ่านจอ */}
            <SheetDescription className={classic ? undefined : 'sr-only'}>จากกล่อง ไม่มีงาน · Re Use · Drop</SheetDescription>
          </SheetHeader>
          {jobPanelBody}
        </SheetContent>
      </Sheet>
      )}

      <Dialog open={branchEditorOpen} onOpenChange={(open) => !branchSaveBusy && setBranchEditorOpen(open)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>แก้ไขเงื่อนไขและสาขาของใบขอ</DialogTitle>
            <DialogDescription>
              แก้เพศ ช่วงอายุ ชื่อสถานที่ ที่อยู่ จำนวนคน และพิกัด ก่อนใช้คัดและจัดผู้สมัคร
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <p className="mb-2 text-xs font-medium text-foreground">เงื่อนไขผู้สมัคร</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-muted-foreground">
                  เพศ
                  <select
                    value={branchEditGender}
                    onChange={(event) => setBranchEditGender(event.target.value)}
                    className="jarvis-soft-field mt-1 w-full"
                  >
                    <option value="">ไม่ระบุ</option>
                    <option value="ชาย">ชาย</option>
                    <option value="หญิง">หญิง</option>
                    {/* ค่าที่ทีม Online เลือกในป๊อปไล่งานขั้น 1 (26 ก.ย. 2569) — ไม่มีตัวเลือกนี้
                        แล้วเปิดใบที่ตั้ง "ไม่จำกัด" ไว้ ช่องจะโชว์ "ไม่ระบุ" ทั้งที่ค่าจริงไม่ใช่ */}
                    <option value="ไม่จำกัด">ไม่จำกัด</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  อายุต่ำสุด
                  <input
                    type="number"
                    min={15}
                    max={100}
                    value={branchEditAgeMin}
                    onChange={(event) => setBranchEditAgeMin(event.target.value)}
                    className="jarvis-soft-field mt-1 w-full"
                    placeholder="ไม่ระบุ"
                  />
                </label>
                <label className="text-xs font-medium text-muted-foreground">
                  อายุสูงสุด
                  <input
                    type="number"
                    min={15}
                    max={100}
                    value={branchEditAgeMax}
                    onChange={(event) => setBranchEditAgeMax(event.target.value)}
                    className="jarvis-soft-field mt-1 w-full"
                    placeholder="ไม่ระบุ"
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-foreground">สาขาปฏิบัติงาน</p>
                <p className="text-xs text-muted-foreground">แก้ผลที่ระบบแยกจากข้อความต้นทางได้ทุกช่อง</p>
              </div>
            </div>
            {branchDrafts.map((branch, index) => {
              const branchId = branch.branch_id || `branch-${index + 1}`;
              const hasCoordinate = Number.isFinite(branch.lat) && Number.isFinite(branch.lng);
              return (
                <div key={branchId} className="rounded-xl border border-border bg-muted/40 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">สาขา {index + 1}</p>
                    {branchDrafts.length > 1 ? (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        onClick={() => setBranchDrafts((current) => current.filter((item) => item.branch_id !== branchId))}
                        className={cn('h-auto px-0', TONE.danger.value)}
                      >
                        ลบสาขา
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
                    <label className="md:col-span-4 text-xs font-medium text-muted-foreground">
                      ชื่อสาขา/สถานที่
                      <input
                        value={branch.branch_name_clean}
                        onChange={(event) => updateBranchDraft(branchId, { branch_name_clean: event.target.value })}
                        className="jarvis-soft-field mt-1 w-full"
                        placeholder="เช่น สิงห์คอมเพล็กซ์"
                      />
                    </label>
                    <label className="md:col-span-2 text-xs font-medium text-muted-foreground">
                      จำนวนคน
                      <input
                        type="number"
                        min={0}
                        value={branch.requested_qty}
                        onChange={(event) => updateBranchDraft(branchId, { requested_qty: Number(event.target.value) })}
                        className="jarvis-soft-field mt-1 w-full"
                      />
                    </label>
                    <label className="md:col-span-6 text-xs font-medium text-muted-foreground">
                      ที่อยู่สาขา
                      <input
                        value={branch.address_raw || ''}
                        onChange={(event) =>
                          updateBranchDraft(branchId, {
                            address_raw: event.target.value,
                            geocode_status: 'unverified',
                          })
                        }
                        className="jarvis-soft-field mt-1 w-full"
                        placeholder="ข้อความที่อยู่ของสาขานี้"
                      />
                    </label>
                    <label className="md:col-span-2 text-xs font-medium text-muted-foreground">
                      ถนน
                      <input
                        value={branch.road || ''}
                        onChange={(event) => updateBranchDraft(branchId, { road: event.target.value, geocode_status: 'unverified' })}
                        className="jarvis-soft-field mt-1 w-full"
                        placeholder="สามเสน"
                      />
                    </label>
                    <label className="md:col-span-2 text-xs font-medium text-muted-foreground">
                      แขวง/ตำบล
                      <input
                        value={branch.subdistrict || ''}
                        onChange={(event) =>
                          updateBranchDraft(branchId, { subdistrict: event.target.value, geocode_status: 'unverified' })
                        }
                        className="jarvis-soft-field mt-1 w-full"
                      />
                    </label>
                    <label className="md:col-span-2 text-xs font-medium text-muted-foreground">
                      เขต/อำเภอ
                      <input
                        value={branch.district_hint || ''}
                        onChange={(event) =>
                          updateBranchDraft(branchId, { district_hint: event.target.value, geocode_status: 'unverified' })
                        }
                        className="jarvis-soft-field mt-1 w-full"
                      />
                    </label>
                    <label className="md:col-span-3 text-xs font-medium text-muted-foreground">
                      จังหวัด
                      <input
                        value={branch.province_hint || ''}
                        onChange={(event) =>
                          updateBranchDraft(branchId, { province_hint: event.target.value, geocode_status: 'unverified' })
                        }
                        className="jarvis-soft-field mt-1 w-full"
                      />
                    </label>
                    <label className="md:col-span-3 text-xs font-medium text-muted-foreground">
                      รหัสไปรษณีย์
                      <input
                        value={branch.postal_code || ''}
                        onChange={(event) =>
                          updateBranchDraft(branchId, { postal_code: event.target.value, geocode_status: 'unverified' })
                        }
                        className="jarvis-soft-field mt-1 w-full"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Button type="button" variant="outline" size="sm" disabled={branchGeocodeBusyId === branchId} onClick={() => void geocodeBranch(branch)}>
                      {branchGeocodeBusyId === branchId ? 'กำลังค้นหา…' : 'ค้นหาพิกัดจากที่อยู่'}
                    </Button>
                    {hasCoordinate ? (
                      <>
                        <span className="text-muted-foreground">
                          {Number(branch.lat).toFixed(6)}, {Number(branch.lng).toFixed(6)}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${branch.lat},${branch.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          ดูแผนที่
                        </a>
                        {branch.geocode_status !== 'confirmed' ? (
                          <Button type="button" size="sm" onClick={() => updateBranchDraft(branchId, { geocode_status: 'confirmed' })}>
                            ยืนยันพิกัดนี้
                          </Button>
                        ) : (
                          <span className={cn('font-medium', TONE.success.value)}>ยืนยันพิกัดแล้ว</span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {branch.geocode_status === 'not_found' ? 'ไม่พบพิกัด กรุณาแก้ที่อยู่' : 'ยังไม่ได้ตรวจพิกัด'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const id = globalThis.crypto?.randomUUID?.() || `branch-${Date.now()}`;
                setBranchDrafts((current) => [
                  ...current,
                  {
                    branch_id: id,
                    branch_name_clean: '',
                    address_raw: null,
                    requested_qty: 1,
                    district_hint: null,
                    province_hint: null,
                    geocode_status: 'unverified',
                  },
                ]);
              }}
              className="border-dashed"
            >
              + เพิ่มสาขา
            </Button>

            {jobDetail &&
            branchDrafts.reduce((sum, branch) => sum + (Number(branch.requested_qty) || 0), 0) !==
              requestPositionCount(jobDetail) ? (
              <p className={cn('rounded-lg border px-3 py-2 text-xs', TONE.warn.soft, TONE.warn.num)}>
                จำนวนรวมของสาขา {branchDrafts.reduce((sum, branch) => sum + (Number(branch.requested_qty) || 0), 0)} คน
                ไม่ตรงกับใบขอ {requestPositionCount(jobDetail)} คน — กรุณาตรวจสอบก่อนบันทึก
              </p>
            ) : null}
            {branchEditorError ? <p className="text-xs text-destructive">{branchEditorError}</p> : null}
            <div className="flex justify-end gap-2 border-t pt-3">
              <Button type="button" variant="outline" size="sm" disabled={branchSaveBusy} onClick={() => setBranchEditorOpen(false)}>
                ยกเลิก
              </Button>
              <Button type="button" size="sm" disabled={branchSaveBusy} onClick={() => void saveBranchDrafts()}>
                {branchSaveBusy ? 'กำลังบันทึก…' : 'บันทึกเงื่อนไขและสาขา'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* รายละเอียดพนักงานของเรา + เหตุผลที่ AI เลือก */}
      <Dialog open={!!candDetail} onOpenChange={(o) => !o && setCandDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              {candDetail ? <ToneDot tone={boardTierMeta(candDetail.tier).tone} /> : null} {candDetail?.full_name}
              {candDetail?.nick_name ? ` (${candDetail.nick_name})` : ''}
            </DialogTitle>
            <DialogDescription className="sr-only">รายละเอียดพนักงานของเราและเหตุผลที่ AI เลือก</DialogDescription>
          </DialogHeader>
          {candDetail ? (
            <div className="space-y-3">
              <span className="inline-flex rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                {boardTierMeta(candDetail.tier).label}
              </span>

              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
                <p className="text-xs font-medium text-foreground">ทำไม AI เลือกคนนี้</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {candDetail.reason || 'สกิลตรงกับใบขอ'}
                </p>
              </div>

              {jobDetail ? (
                <CandidateChecklist
                  job={jobDetail}
                  tier={candDetail.tier}
                  sex={candDetail.sex_code}
                  age={candDetail.age}
                  areaParts={[candDetail.amphur_name, candDetail.province_name]}
                  salary={candDetail.required_salary}
                  screening={screeningByRef[String(candDetail.card_id)]}
                />
              ) : null}

              {/* ก่อนยกหู: คนนี้ถูกติดต่ออะไรไปแล้วบ้าง (คน+AI รวมเส้นเวลาเดียว คีย์ด้วยเบอร์) */}
              <div className="rounded-xl border border-white/70 bg-white/40 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                <ContactHistoryStrip phone={candDetail.mobile} />
              </div>

              <ScreeningEditor
                source="board"
                candidateRef={String(candDetail.card_id)}
                candidateName={candDetail.full_name}
                record={screeningByRef[String(candDetail.card_id)]}
                onSaved={(rec) => setScreeningByRef((prev) => ({ ...prev, [rec.candidateRef]: rec }))}
              />

              <div className="rounded-xl border border-white/70 bg-white/40 dark:border-white/10 dark:bg-white/5 px-3 py-3 space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">สกิล/ตำแหน่ง</span>
                  <span className="text-right text-foreground">
                    {[candDetail.job1_name, candDetail.job2_name].filter(Boolean).join(' / ') || 'ไม่ระบุ'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">เพศ / อายุ</span>
                  <span className="text-right text-foreground">
                    {[candDetail.sex_code, candDetail.age ? `${candDetail.age} ปี` : ''].filter(Boolean).join(' · ') || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">พื้นที่</span>
                  <span className="text-right text-foreground">
                    {[candDetail.amphur_name, candDetail.province_name].filter(Boolean).join(' ') || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">เงินเดือนที่ขอ</span>
                  <span className="text-right text-foreground">
                    {candDetail.required_salary ? `${candDetail.required_salary.toLocaleString()} บาท` : '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">รหัสการ์ด</span>
                  <span className="text-right text-foreground">#{candDetail.card_id}</span>
                </div>
              </div>

              {candDetail.mobile ? (
                <a
                  href={`tel:${candDetail.mobile}`}
                  className={cn('inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium', TONE.info.solid)}
                >
                  <Phone className="h-4 w-4" /> โทร {candDetail.mobile}
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">ไม่มีเบอร์โทรในระบบ</p>
              )}

              {/* จองตัว / ลงงาน — บันทึกการเสนอลง DB */}
              {jobDetail ? (
                (() => {
                  const key = proposalKey('board', candDetail.card_id);
                  const current = proposedByKey[key];
                  const busy = proposingKey === key;
                  const otherActive = activeProposalByCandidate[key];
                  const activeElsewhere = otherActive && otherActive.job_id !== jobDetail.id ? otherActive : null;
                  return (
                    <div className="rounded-xl border border-border bg-muted/40 px-3 py-2.5 space-y-2">
                      {/* 🔴 บอก "สถานะตอนนี้" **เสมอ** (เจ้าของสั่ง 21 ส.ค. 2569: *"ให้คนไม่งง"*)
                          เดิมไม่มี proposal = ไม่โชว์ชิปอะไรเลย → คนอ่านปุ่มข้างล่างเป็นสถานะแทน
                          แล้วสรุปผิดว่า "ลงงานแล้ว" (เคสการ์ด #1808 ที่ยังอยู่ถัง To do) */}
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-foreground">เสนอคนนี้ให้ใบขอ</p>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                            current ? proposalStatusClass(current.status) : TONE.neutral.chip,
                          )}
                        >
                          {current ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" /> สถานะตอนนี้: {proposalStatusLabel(current.status)}
                            </>
                          ) : (
                            'สถานะตอนนี้: ยังไม่ได้เสนอ'
                          )}
                        </span>
                      </div>
                      {activeElsewhere ? (
                        <p className={cn('rounded-lg border px-2.5 py-2 text-xs', TONE.violet.soft, TONE.violet.num)}>
                          ผู้สมัครติดใบขอ {activeElsewhere.request_no || activeElsewhere.job_id} · {proposalStatusLabel(activeElsewhere.status)}
                        </p>
                      ) : null}
                      {current ? (
                        <div className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground">
                          <p className="font-medium">ผู้ดำเนินการ: {current.proposedByName || 'ไม่ระบุ'}</p>
                          <p className="mt-0.5 text-muted-foreground">เหตุผล: {current.reason || 'ไม่ระบุ'}</p>
                        </div>
                      ) : null}
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || !!activeElsewhere}
                          onClick={() => openBoardProposalAction(jobDetail, candDetail, 'contacted')}
                          className={proposalActionButtonClass('contacted', current?.status)}
                        >
                          <PhoneCall aria-hidden />
                          {busy ? 'กำลังบันทึก…' : current?.status === 'contacted' ? 'ติดต่อแล้ว' : 'ติดต่อแล้ว'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || !!activeElsewhere}
                          onClick={() => openBoardProposalAction(jobDetail, candDetail, 'reserved')}
                          className={proposalActionButtonClass('reserved', current?.status)}
                        >
                          <UserCheck aria-hidden />
                          {busy ? 'กำลังบันทึก…' : current?.status === 'reserved' ? 'จองตัวแล้ว' : 'จองตัว'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || !!activeElsewhere}
                          onClick={() => openBoardProposalAction(jobDetail, candDetail, 'placed')}
                          className={proposalActionButtonClass('placed', current?.status)}
                        >
                          <CheckCircle2 aria-hidden />
                          {busy ? 'กำลังบันทึก…' : current?.status === 'placed' ? 'ลงงานแล้ว' : 'ลงงานแล้ว'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => openBoardProposalAction(jobDetail, candDetail, 'rejected')}
                          className={proposalActionButtonClass('rejected', current?.status)}
                        >
                          <UserX aria-hidden />
                          {current?.status === 'rejected' ? 'ไม่ผ่าน' : 'ไม่ผ่าน'}
                        </Button>
                        {current && isActiveWorkflowStatus(current.status) ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => openCancelProposalAction(jobDetail, key, candDetail.full_name)}
                            className={TONE.danger.outline}
                          >
                            <X aria-hidden /> ยกเลิกการจอง
                          </Button>
                        ) : null}
                      </div>
                      {/* ประโยค "แถวนี้คือปุ่มกดเพื่อบันทึก…" (21 ส.ค. 2569) ถอดแล้ว — 1 พ.ย. 2569 เจ้าของ Choice "เอาออก" (ปุ่มกลางดูออกว่ากดได้) */}
                      {proposeError ? <p className="text-xs text-destructive">{proposeError}</p> : null}
                    </div>
                  );
                })()
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* หน้าจริง: ระบุผู้ดำเนินการและเหตุผลก่อนบันทึกทุกสถานะ */}
      <Dialog
        open={!!proposalActionDraft}
        onOpenChange={(open) => {
          if (!open && !proposalFormBusy) {
            setProposalActionDraft(null);
            setProposalDecisionReason('');
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-foreground">
              {proposalActionDraft ? `${proposalActionLabel(proposalActionDraft.status)}?` : 'ยืนยันสถานะผู้สมัคร'}
            </DialogTitle>
            <DialogDescription>
              {proposalActionDraft
                ? `${proposalActionLabel(proposalActionDraft.status)} · ${proposalActionDraft.candidateName}`
                : 'ระบุผู้ดำเนินการและเหตุผลก่อนบันทึก'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-foreground">ผู้ดำเนินการ / ผู้จอง</span>
              <select
                value={proposalOperatorName}
                onChange={(event) => setProposalOperatorName(event.target.value)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">— เลือกชื่อ —</option>
                {proposalOperatorName && !proposalOperatorOptions.includes(proposalOperatorName) ? (
                  <option value={proposalOperatorName}>{proposalOperatorName}</option>
                ) : null}
                {proposalOperatorOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-foreground">เหตุผลที่เลือก / เปลี่ยนสถานะ</span>
              <textarea
                value={proposalDecisionReason}
                onChange={(event) => setProposalDecisionReason(event.target.value)}
                rows={4}
                placeholder="ระบุเหตุผลจากการตรวจสอบจริง เช่น สกิลตรง พื้นที่ใกล้ และยืนยันพร้อมเริ่มงาน"
                className="mt-1 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" disabled={proposalFormBusy} onClick={() => setProposalActionDraft(null)}>
              กลับ
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={proposalFormBusy || !proposalOperatorName.trim() || !proposalDecisionReason.trim()}
              onClick={() => void submitProposalAction()}
            >
              {proposalFormBusy ? 'กำลังบันทึก…' : 'ยืนยันและบันทึก'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ผู้สมัครนี้ถูกจองอยู่กับใบขออื่นแล้ว — เลือกยกเลิกอันเดิมแล้วจองใบนี้แทน */}
      <Dialog open={!!conflictInfo} onOpenChange={(o) => !o && setConflictInfo(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-foreground">ผู้สมัครนี้ถูกจองอยู่แล้ว</DialogTitle>
            <DialogDescription className="sr-only">
              แจ้งเตือนเมื่อพยายามจองผู้สมัครที่มีการจองใบขออื่นอยู่ก่อนแล้ว
            </DialogDescription>
          </DialogHeader>
          {conflictInfo ? (
            <div className="space-y-3">
              <p className="text-sm text-foreground">{conflictInfo.message}</p>
              <p className="text-xs text-muted-foreground">
                จองอยู่กับใบขอ: {conflictInfo.conflict.request_no || conflictInfo.conflict.job_id} · สถานะ:{' '}
                {proposalStatusLabel(conflictInfo.conflict.status)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="destructive" size="sm" disabled={resolvingConflict} onClick={() => void resolveConflict()}>
                  {resolvingConflict ? 'กำลังยกเลิก…' : 'ยกเลิกใบเดิม แล้วจองใบนี้แทน'}
                </Button>
                <Button variant="ghost" size="sm"
                  type="button"
                  onClick={() => setConflictInfo(null)}
                  className="px-4 py-2"
                >
                  ปิด
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* ยืนยันก่อนค้นหาใหม่ (Rematching) — สั่งให้ worker หลังบ้านคิดใหม่ ผลใหม่ทับผลเดิม */}
      <Dialog open={!!rematchConfirmJobId} onOpenChange={(o) => !o && setRematchConfirmJobId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-foreground">ค้นหาใหม่ด้วย AI?</DialogTitle>
            <DialogDescription className="sr-only">
              ยืนยันให้ AI ประเมินและจัดอันดับคนของเราสำหรับใบขอนี้ใหม่
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-foreground">
              ระบบจะส่งใบนี้ให้ AI ที่หลังบ้านประเมินใหม่ทั้งหมด — ระหว่างรอยังเห็นผลเดิม
              และผลใหม่จะมาแทนที่อัตโนมัติเมื่อคิดเสร็จ (ปกติไม่กี่นาที)
            </p>
            <p className="text-xs text-muted-foreground">
              ถ้าไม่ต้องการคิดใหม่ ระบบจะคงผลเดิมไว้ (แสดงเฉพาะคนที่ยังพร้อม)
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm"
                type="button"
                onClick={() => setRematchConfirmJobId(null)}
                className="px-4 py-2"
              >
                ยกเลิก
              </Button>
              <Button size="sm"
                type="button"
                onClick={() => {
                  const id = rematchConfirmJobId;
                  setRematchConfirmJobId(null);
                  if (id) void fetchBoardMatch(id, true);
                }}
                className="px-4 py-2"
              >
                <RefreshCw aria-hidden /> ค้นหาใหม่
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ยืนยันก่อน "หาคนเพิ่ม + ส่ง AI โทร" — ปุ่มนี้เข้าคิวโทรจริงทันทีที่ค้นเจอ */}
      <Dialog
        open={!!irSendConfirmJobId}
        onOpenChange={(o) => !o && setIrSendConfirmJobId(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-foreground">ให้ AI โทรหาคนที่ยังไม่สมัคร?</DialogTitle>
            <DialogDescription className="sr-only">
              ยืนยันค้นหาคนที่ยังไม่สมัคร แล้วส่งคนที่ AI แนะนำเข้าคิวโทรของ Lumos
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-foreground">
              ระบบจะค้นคนที่ <b>ยังไม่สมัครงานนี้</b> แล้วส่งคนที่ AI แนะนำ (เขียว/เหลือง)
              <b> เข้าคิวให้ AI โทรทันที</b> โดยไม่ต้องอนุมัติอีกรอบ
            </p>
            <p className="text-xs text-muted-foreground">
              คนที่เคยปฏิเสธงานนี้ · เบอร์ที่มีคนถืออยู่ · และคนที่เพิ่งถูกโทรไปภายใน 30 วัน
              จะถูกตัดออกให้เองที่หลังบ้าน · โทรออกไปแล้วเรียกคืนไม่ได้
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm"
                type="button"
                onClick={() => setIrSendConfirmJobId(null)}
                className="px-4 py-2"
              >
                ยกเลิก
              </Button>
              <Button size="sm"
                type="button"
                onClick={() => {
                  const id = irSendConfirmJobId;
                  setIrSendConfirmJobId(null);
                  if (id) void fetchIrecruit(id, !!irMatchById[id], true);
                }}
                className="px-4 py-2"
              >
                <PhoneForwarded aria-hidden /> {SEARCH_LEGACY_POOL_AND_CALL.label}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ยืนยันก่อนส่งให้ Lumos โทร — AI จะโทรหาคนจริง จึงต้องเห็นรายชื่อครบก่อนกด */}
      {/* popup "คนนี้แมทหลายงาน — ส่งไปงานไหนบ้าง" (เจ้าของสั่ง 12 ส.ค. 2569)
          เด้งก่อนหน้าต่างยืนยัน เมื่อคนที่ติ๊กมีอย่างน้อย 1 คนแมท ≥ 2 งาน
          ใบที่เปิดอยู่ถูกส่งเสมอ (ติ๊กถาวร) · ใบอื่นเลือกเพิ่มได้ ไม่เดาแทน */}
      <Dialog open={jobPickOpen} onOpenChange={(o) => !o && setJobPickOpen(false)}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground">บางคนแมทอยู่หลายงาน — ส่งไปงานไหนบ้าง</DialogTitle>
            <DialogDescription>
              ใบที่เปิดอยู่ ({jobDetail?.request_no || jobDetail?.id}) ถูกส่งเสมอ · ติ๊กเพิ่มได้ถ้าจะให้
              AI เสนองานอื่นให้เขาด้วย (ระบบเสนอทีละงานอยู่แล้ว ไม่โทรถล่ม)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {jobDetail
              ? lumosSelectedBoard
                  .filter((cardId) => (jobMatchesByCard[String(cardId)] ?? []).length >= 2)
                  .map((cardId) => {
                    const person = boardPersonLabel(cardId);
                    const jobs = jobMatchesByCard[String(cardId)] ?? [];
                    const chosen = extraJobsByCard[cardId] ?? [];
                    return (
                      <div key={cardId} className={cn('rounded-xl border p-3', TONE.neutral.soft)}>
                        <p className="text-sm font-medium text-foreground">
                          {person.name}{' '}
                          <span className="text-xs font-normal text-muted-foreground">
                            แมทอยู่ {jobs.length} งาน
                          </span>
                        </p>
                        <div className="mt-1.5 space-y-1">
                          {jobs.map((j) => {
                            const isCurrent = j.jobId === jobDetail.id;
                            const checked = isCurrent || chosen.includes(j.jobId);
                            return (
                              <label
                                key={j.jobId}
                                className={cn(
                                  'flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1 text-xs',
                                  isCurrent ? 'opacity-70' : 'hover:bg-muted',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={isCurrent}
                                  onChange={() =>
                                    setExtraJobsByCard((prev) => {
                                      const cur = prev[cardId] ?? [];
                                      return {
                                        ...prev,
                                        [cardId]: cur.includes(j.jobId)
                                          ? cur.filter((x) => x !== j.jobId)
                                          : [...cur, j.jobId],
                                      };
                                    })
                                  }
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-default"
                                />
                                <span className="min-w-0">
                                  <span className="font-mono text-xs">{j.requestNo || j.jobId}</span>{' '}
                                  {j.position}
                                  {j.unit ? <span className="text-muted-foreground"> · {j.unit}</span> : null}
                                  {isCurrent ? (
                                    <span className={cn('ml-1 font-medium', TONE.info.value)}>(ใบนี้)</span>
                                  ) : null}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
              : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" type="button" onClick={() => setJobPickOpen(false)} >
                ยกเลิก
              </Button>
              <Button size="sm"
                type="button"
                onClick={() => {
                  setJobPickOpen(false);
                  setLumosConfirmOpen(true);
                }}
                >
                ถัดไป — ไปหน้ายืนยัน
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={lumosConfirmOpen} onOpenChange={(o) => !o && setLumosConfirmOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-foreground">ส่ง AI โทร {lumosSelectedCount} คน?</DialogTitle>
            <DialogDescription className="sr-only">
              ยืนยันส่งรายชื่อผู้สมัครที่เลือกเข้าคิว AI โทร
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <p className={cn('rounded-lg border px-2.5 py-2 text-xs', TONE.warn.soft, TONE.warn.num)}>
              AI จะโทรหาคนเหล่านี้จริง — ตรวจรายชื่อให้แน่ใจก่อนกดส่ง
            </p>
            {(() => {
              const boardNames = lumosSelectedBoard.map((cardId) => {
                const { name, phone } = boardPersonLabel(cardId);
                return { key: `card-${cardId}`, name, phone };
              });
              const irNames = (irMatchById[jobDetail?.id ?? '']?.matches ?? [])
                .filter((m) => lumosSelectedIrecruit.includes(m.id))
                .map((m) => ({ key: `ir-${m.id}`, name: m.full_name, phone: m.phone_number }));
              return (
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {boardNames.length > 0 ? (
                    <div>
                      <p className={cn('text-xs font-medium', TONE.success.num)}>
                        คนของเรา — แจ้งงาน/โทรตาม ({boardNames.length})
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {boardNames.map((p) => (
                          <li key={p.key} className="text-xs text-foreground">
                            • {p.name} <span className="text-muted-foreground">{p.phone || '(ไม่มีเบอร์)'}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {irNames.length > 0 ? (
                    <div>
                      <p className={cn('text-xs font-medium', TONE.primary.num)}>
                        ผู้สมัคร iRecruit — AI โทรสัมภาษณ์ ({irNames.length})
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {irNames.map((p) => (
                          <li key={p.key} className="text-xs text-foreground">
                            • {p.name} <span className="text-muted-foreground">{p.phone || '(ไม่มีเบอร์)'}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })()}
            {lumosSelectedIrecruit.length > 0 ? (
              <div className="rounded-lg border border-border bg-muted/40 px-2.5 py-2">
                <p className="mb-1.5 text-xs font-medium text-foreground">
                  ระดับความสำคัญ AI สัมภาษณ์
                </p>
                <div className="flex gap-2">
                  {(
                    [
                      { value: 'high', label: 'สูง', cls: cn(TONE.danger.soft, TONE.danger.value) },
                      { value: 'medium', label: 'ปกติ', cls: cn(TONE.warn.soft, TONE.warn.value) },
                      { value: 'low', label: 'ต่ำ', cls: cn(TONE.neutral.soft, TONE.neutral.value) },
                    ] as const
                  ).map(({ value, label, cls }) => (
                    <Button
                      key={value}
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-pressed={lumosInterviewPriority === value}
                      onClick={() => setLumosInterviewPriority(value)}
                      className={cn(lumosInterviewPriority === value ? cls : 'text-muted-foreground')}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm"
                type="button"
                onClick={() => setLumosConfirmOpen(false)}
                className="px-4 py-2"
              >
                ยกเลิก
              </Button>
              <Button size="sm"
                type="button"
                disabled={lumosSending}
                onClick={() => void sendSelectedToLumos()}
                className="px-4 py-2"
              >
                <PhoneCall aria-hidden />
                {lumosSending ? 'กำลังส่ง…' : `ยืนยันส่ง ${lumosSelectedCount} คน`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* เลือกคนจาก pool "คนของเรา" — ครอบคนที่เพิ่งเพิ่มเข้ามาและยังไม่เคยผ่าน AI แมท */}
      <Dialog open={lumosPickerOpen} onOpenChange={(o) => !o && setLumosPickerOpen(false)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-foreground">เลือกคนส่ง AI โทร</DialogTitle>
            <DialogDescription className="sr-only">
              เลือกผู้สมัครจาก pool คนของเราเพื่อส่งเข้าคิว AI โทร
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            <input
              type="search"
              value={lumosPoolSearch}
              onChange={(e) => setLumosPoolSearch(e.target.value)}
              placeholder="ค้นชื่อ / สกิล / พื้นที่ / เบอร์"
              className="w-full rounded-full border border-input bg-background px-3.5 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {lumosPoolLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                <LoaderCircle className="mx-auto mb-1.5 h-4 w-4 animate-spin text-primary" aria-hidden />
                กำลังโหลดรายชื่อคนของเรา…
              </p>
            ) : (
              (() => {
                const rows = filterLumosPool(lumosPool, lumosPoolSearch);
                if (lumosPool.length === 0) {
                  return <p className="py-6 text-center text-xs text-muted-foreground">ไม่มีคนในถังไม่มีงาน · Re Use · Drop</p>;
                }
                if (rows.length === 0) {
                  return <p className="py-6 text-center text-xs text-muted-foreground">ไม่พบคนที่ตรงกับคำค้น</p>;
                }
                return (
                  <>
                    <p className="text-xs text-muted-foreground">
                      pool {lumosPool.length} คน (ไม่มีงาน + Re Use + Drop) · แสดง {rows.length} ·
                      คนที่ส่งไปแล้วหรือไม่มีเบอร์เลือกไม่ได้
                    </p>
                    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                      {rows.map((c) => {
                        const selectable = Boolean(c.mobile) && !c.already_sent;
                        return (
                          <label
                            key={c.card_id}
                            className={cn(
                              'flex items-start gap-2 rounded-xl border px-2.5 py-2',
                              selectable
                                ? cn('cursor-pointer hover:bg-muted', TONE.neutral.outline)
                                : 'border-border bg-muted opacity-70',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={lumosSelectedBoard.includes(c.card_id)}
                              disabled={!selectable}
                              onChange={() => toggleLumosBoard(c.card_id)}
                              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium text-foreground">{c.full_name}</span>
                                {(() => {
                                  const colBadge = boardColumnBadge(c.column_label);
                                  return colBadge ? (
                                    <span
                                      className={cn(
                                        'rounded-full border px-1.5 py-0.5 text-xs font-medium',
                                        colBadge.cls,
                                      )}
                                    >
                                      {colBadge.text}
                                    </span>
                                  ) : null;
                                })()}
                                {c.already_sent ? (
                                  <span className="rounded-full border border-border bg-background px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                    ส่งไปแล้ว
                                  </span>
                                ) : null}
                                {!c.mobile ? (
                                  <span className={cn('rounded-full border px-1.5 py-0.5 text-xs font-medium', TONE.warn.soft, TONE.warn.num)}>
                                    ไม่มีเบอร์
                                  </span>
                                ) : null}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                                <span>สกิล: {c.skills || 'ไม่ระบุ'}</span>
                                {c.area ? <span>{c.area}</span> : null}
                                {c.age ? <span>อายุ {c.age}</span> : null}
                                {c.required_salary ? <span>ขอ {c.required_salary.toLocaleString()} บ.</span> : null}
                                {c.mobile ? <span className="font-medium text-primary">{c.mobile}</span> : null}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </>
                );
              })()
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <p className="text-xs font-medium text-foreground">เลือกไว้ {lumosSelectedBoard.length} คน</p>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="ghost" size="sm"
                  type="button"
                  onClick={() => setLumosPickerOpen(false)}
                  className="px-4 py-2"
                >
                  ปิด
                </Button>
                <Button size="sm"
                  type="button"
                  disabled={lumosSelectedCount === 0}
                  onClick={() => {
                    setLumosPickerOpen(false);
                    setLumosConfirmOpen(true);
                  }}
                  className="px-4 py-2"
                >
                  <PhoneCall aria-hidden /> ถัดไป ({lumosSelectedCount} คน)
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* น้ำหนักเรียงผู้สมัคร **ของใบขอที่เปิดอยู่** (เจ้าของสั่ง 17 ส.ค. 2569)
          ใช้ตัวแก้ตัวเดียวกับหน้า Settings — ส่ง requestNo เข้าไปเท่านั้น
          ไม่ทำตัวแก้ใหม่ เพราะกติกาการ normalize/เกณฑ์แข็งต้องเหมือนกันเป๊ะทั้งสองที่ */}
      <Dialog open={weightsDialogOpen} onOpenChange={setWeightsDialogOpen}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">น้ำหนักเรียงผู้สมัครของใบนี้</DialogTitle>
            <DialogDescription className="text-xs">
              {jobDetail?.request_no ? `${jobDetail.request_no} · ` : ''}
              {jobDetail ? unitOneLine(jobDetail) : ''}
            </DialogDescription>
          </DialogHeader>
          {jobDetail ? <MatchPriorityWeightsTab requestNo={jobDetail.id} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MatchingPage;

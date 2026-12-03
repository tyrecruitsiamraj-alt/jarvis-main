/**
 * ═══ ตัวคิดรายชื่อของหน้าผู้สมัคร / การติดต่อ / ติดตามนัดหมาย — ที่เดียว (3 ธ.ค. 2569 · `docs/plan-rm-paging-2569-12-03.md`) ═══
 * ย้ายมาจาก useMemo ใน RmWorkspace ทีละบรรทัด (ไม่เปลี่ยนตรรกะ) เพื่อให้หน้าเว็บกับ server เรียกตัวเดียวกัน
 * ⇒ โหมดโหลดทีละหน้า (server คิด แล้วส่งแค่หน้าที่ดู) ได้เลขเท่าโหมดเดิมโดยโครงสร้าง
 * ไม่ครอบ: ?bucket (server กรองให้แล้ว) · แท็บ Scrap (มีชิปของตัวเอง) — สองโหมดนี้ยังคิดในหน้าเว็บ
 */
import {
  RM_LIST_VIEWS,
  RM_TABS,
  filterApplications,
  isInContactChip,
  isInRmListView,
  isInRmTab,
  rmShownViewOf,
  type ContactChip,
  type RmFilters,
  type RmListView,
  type RmTab,
} from './recruitRm';
import { isNoCallView, type NoCallView } from './applicantNoCall';
import {
  applyApplicantFilters,
  buildApplicantFacets,
  countSelectedApplicantValues,
  type ApplicantFacetFacts,
  type ApplicantFilterState,
} from './applicantFilters';
import type { FacetView } from './facetEngine';
import type { ApplicantFacetKey } from './applicantFilters';
import { sortByBoxEntered } from './rmBoxEnteredAt';
import { buildAppointmentBoard, isInAppointmentChip, type AppointmentBoard, type AppointmentChip } from './appointmentBoard';
import { buildAppointmentPlaces, isInAppointmentPlace, type AppointmentPlaceSummary } from './appointmentPlaces';
import { isScrapApplication } from './scrapCandidates';
import type { PublicApplication } from './publicApplicationsApi';

export type RmPlacePick = { ymd: string; key: string | null };

/** สภาพหน้าจอที่มีผลต่อรายชื่อ — ส่งข้ามไป server ได้ (ไม่มีฟังก์ชัน) */
export type RmListState = {
  tab: RmTab;
  listViews: Array<RmListView | NoCallView>;
  keyword: string;
  dateFrom: string | null;
  dateTo: string | null;
  filter: ApplicantFilterState;
  /** แท็บการติดต่อ "ทุกคน" */
  everyoneContact: boolean;
  /** ชุดที่โหลดเป็นมุมมองทุกคน (นัด/การติดต่อ/ใบเดียว) — นับให้แท็บอื่นไม่ได้ */
  everyoneView: boolean;
  /** ทุกคนของใบเดียว (ดูรายชื่อจากการ์ด) */
  jobAll: boolean;
  /** ล็อกใบขอเดียว (แท็บผู้สมัครในหน้าใบขอ) */
  lockedJob: boolean;
  enteredSort: 'desc' | 'asc' | null;
  contactChip: ContactChip;
  appointmentChip: AppointmentChip;
  placeDay: string;
  placePick: RmPlacePick | null;
};

/** ตัวช่วยจากใบขอ (ผู้สรรหา · ความใกล้ · BU) — หน้าเว็บสร้างจากใบที่โหลดไว้ · server สร้างจากชุดเดียวกัน */
export type RmLookups = Pick<ApplicantFacetFacts, 'recruiterOf' | 'areaOf' | 'buOf'>;

export type RmListModel = {
  tabCounts: Record<RmTab, number>;
  /** เลขบนชิปมุมมองย่อยของแท็บผู้สมัคร (รวมกล่องของเหตุผลไม่โทร) */
  listViewCounts: Record<string, number>;
  facets: FacetView<ApplicantFacetKey>[];
  /** ชุดหลังแถบกรอง (ก่อนชิปของแท็บ) */
  filtered: PublicApplication[];
  /** เลขบนชิปการติดต่อ (เฉพาะใบสมัคร — คนจากจับคู่งานหน้าเว็บบวกเอง) */
  contactChipCounts: Record<ContactChip, number>;
  appointmentBoard: AppointmentBoard;
  appointmentPlaces: { total: number; places: AppointmentPlaceSummary[] };
  /** ชุดที่ตารางโชว์ เรียงแล้ว */
  shown: PublicApplication[];
  /** ตัวกรองได้ 0 ในแท็บนี้ แต่มีในแท็บอื่น */
  elsewhere: Array<{ tab: RmTab; n: number }>;
  /** นัดของวันที่ดู (ใบพิมพ์ "โหลดเป็น PDF" ทุกคนของวัน) — เฉพาะแท็บนัดหมาย */
  dayRows: PublicApplication[];
};

export function rmFiltersOf(state: Pick<RmListState, 'dateFrom' | 'dateTo'>, empty: RmFilters): RmFilters {
  return { ...empty, dateFrom: state.dateFrom, dateTo: state.dateTo };
}

export function buildRmListModel(input: {
  rows: PublicApplication[];
  state: RmListState;
  rmFilters: RmFilters;
  lookups: RmLookups;
  now: Date;
  /** ตัวเลขชิปของแท็บผู้สมัคร คิดเฉพาะเมื่ออยู่แท็บนั้น (ประหยัดตอน server คิดแท็บอื่น) */
  contactChipIds: readonly ContactChip[];
}): RmListModel {
  const { rows, state, rmFilters, lookups, now } = input;
  const { tab, listViews, keyword, everyoneContact, everyoneView, jobAll, lockedJob } = state;
  const facts: ApplicantFacetFacts = { tab, now, ...lookups };
  const multiView = listViews.length > 1;
  const listView = listViews[0];

  const tabCounts = {} as Record<RmTab, number>;
  for (const t of RM_TABS) tabCounts[t] = rows.filter((r) => isInRmTab(r, t)).length;

  /** ใบที่สร้างจาก Scrap ไม่ขึ้นแท็บผู้สมัคร · ดูทุกคนของใบเดียวยังเห็นครบ */
  const candidateRows = tab === 'candidates' && (!jobAll || lockedJob) ? rows.filter((r) => !isScrapApplication(r)) : rows;

  const base = filterApplications(candidateRows, tab, rmFilters, keyword, everyoneContact, jobAll);
  const baseFiltered = tab !== 'candidates' ? base : base.filter((r) => listViews.some((v) => isInRmListView(r, v)));

  const afterFacets = applyApplicantFilters(baseFiltered, state.filter, facts);
  const filtered =
    tab === 'candidates' && state.enteredSort
      ? sortByBoxEntered(afterFacets, state.enteredSort)
      : tab === 'candidates' && !multiView && listView === 'interested'
        ? sortByBoxEntered(afterFacets, 'desc')
        : afterFacets;

  const facets = buildApplicantFacets(baseFiltered, state.filter, facts);

  const facetCount = countSelectedApplicantValues(state.filter);
  const elsewhere =
    everyoneView || facetCount === 0 || filtered.length > 0
      ? []
      : RM_TABS.filter((t) => t !== tab)
          .map((t) => ({ tab: t, n: applyApplicantFilters(filterApplications(rows, t, rmFilters, keyword), state.filter, { ...facts, tab: t }).length }))
          .filter((x) => x.n > 0);

  const appointmentBoard = buildAppointmentBoard(filtered);
  const appointmentPlaces = buildAppointmentPlaces(filtered, state.placeDay);

  const listViewCounts: Record<string, number> = {};
  if (tab === 'candidates') {
    const lvBase = applyApplicantFilters(filterApplications(candidateRows, 'candidates', rmFilters, keyword, false, jobAll), state.filter, facts);
    for (const v of RM_LIST_VIEWS) listViewCounts[v] = lvBase.filter((r) => isInRmListView(r, v)).length;
    for (const r of lvBase) {
      const v = rmShownViewOf(r);
      if (isNoCallView(v)) listViewCounts[v] = (listViewCounts[v] ?? 0) + 1;
    }
  }

  const contactChipCounts = {} as Record<ContactChip, number>;
  for (const c of input.contactChipIds) contactChipCounts[c] = filtered.filter((r) => isInContactChip(r, c)).length;

  let shown = filtered;
  if (tab === 'contact') shown = filtered.filter((r) => isInContactChip(r, state.contactChip));
  else if (tab === 'appointments') {
    const byChip = filtered.filter((r) => isInAppointmentChip(r, state.appointmentChip));
    shown = state.placePick ? byChip.filter((r) => isInAppointmentPlace(r, state.placePick!.ymd, state.placePick!.key)) : byChip;
  }

  const dayRows = tab === 'appointments' ? filtered.filter((r) => isInAppointmentPlace(r, state.placeDay, null)) : [];

  return { tabCounts, listViewCounts, facets, filtered, contactChipCounts, appointmentBoard, appointmentPlaces, shown, elsewhere, dayRows };
}

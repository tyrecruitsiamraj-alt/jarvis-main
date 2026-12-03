/**
 * ═══ หน้าผู้สมัคร/การติดต่อ/นัดหมาย โหมดทีละหน้า (3 ธ.ค. 2569 · `docs/plan-rm-paging-2569-12-03.md`) ═══
 * server คิดเลขทุกชิป/แท็บ/แถบกรองด้วยตัวคิดเดียวกับหน้าเว็บ (`rmListModel.ts`) แล้วส่งแค่แถวของหน้าที่ดู
 * วัดจริงก่อนทำ: รายชื่อทั้งก้อน 4.5 MB ถึงเบราว์เซอร์ 4–14 วิ ทั้งที่ server เตรียมเสร็จ 1–1.8 วิ
 *
 * - อ่านสภาพหน้าจอจาก `?state=` (JSON) — ค่าที่อ่านไม่ออกใช้ค่าเริ่ม ไม่ล้ม
 * - ใบที่โหลด จำ 60 วิต่อ (คน · ชุด · rev) — กดเปลี่ยนหน้า/ตัวกรองไม่ต้องโหลดใหม่ · หน้าเว็บเพิ่ม rev ทุกครั้งที่ต้องการของสด
 * - ใบขอ (ผู้สรรหา · BU · ความใกล้) ชุดเดียวกับหน้ากล่องงาน: ใบเปิด 500 + ใบปิดย้อน N วัน (ค่าเริ่ม 30 เท่าหน้าเว็บ)
 */
import { RM_LIST_VIEW_DEFAULT, RM_TABS, CONTACT_CHIPS, isRmListView, type RmListView, type RmTab, type ContactChip } from '../../src/lib/recruitRm.js';
import { isNoCallView, type NoCallView } from '../../src/lib/applicantNoCall.js';
import { APPOINTMENT_CHIPS, type AppointmentChip } from '../../src/lib/appointmentBoard.js';
import { EMPTY_APPLICANT_FILTER_STATE, type ApplicantFilterState } from '../../src/lib/applicantFilters.js';
import type { RmListState } from '../../src/lib/rmListModel.js';
import { closedRangeForDays } from '../../src/lib/closedRequestRange.js';
import { toYmdBangkok } from '../../src/lib/dateTh.js';
import type { JobRequest } from '../../src/types/index.js';
import type { DepartmentScope } from './departmentScope.js';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ymdOrNull = (v: unknown): string | null => (typeof v === 'string' && YMD.test(v) ? v : null);
const bool = (v: unknown): boolean => v === true;

/** อ่านสภาพหน้าจอจาก JSON — ค่าที่อ่านไม่ออก = ค่าเริ่มของหน้า (ไม่ล้ม · ไม่เดาให้กว้างกว่าเดิม) */
export function parseRmListState(raw: unknown, now = new Date()): RmListState {
  let o: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.length <= 20_000) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) o = parsed as Record<string, unknown>;
    } catch {
      o = {};
    }
  }
  const tab: RmTab = (RM_TABS as readonly string[]).includes(o.tab as string) ? (o.tab as RmTab) : 'candidates';
  const views = Array.isArray(o.listViews)
    ? (o.listViews as unknown[]).filter((v): v is RmListView | NoCallView => typeof v === 'string' && (isRmListView(v) || isNoCallView(v)))
    : [];
  const sel: Record<string, string[]> = {};
  const rawSel = (o.filter as { selection?: unknown } | undefined)?.selection;
  if (rawSel && typeof rawSel === 'object') {
    for (const [k, v] of Object.entries(rawSel as Record<string, unknown>)) {
      if (Array.isArray(v)) sel[k] = v.filter((x): x is string => typeof x === 'string').slice(0, 500);
    }
  }
  const filter: ApplicantFilterState = Object.keys(sel).length ? ({ selection: sel } as ApplicantFilterState) : EMPTY_APPLICANT_FILTER_STATE;
  const contactChip: ContactChip = CONTACT_CHIPS.some((c) => c.id === o.contactChip) ? (o.contactChip as ContactChip) : 'all';
  const appointmentChip: AppointmentChip = APPOINTMENT_CHIPS.some((c) => c.id === o.appointmentChip) ? (o.appointmentChip as AppointmentChip) : 'all';
  const pp = o.placePick as { ymd?: unknown; key?: unknown } | null | undefined;
  return {
    tab,
    listViews: views.includes('all') ? ['all'] : views.length ? [...new Set(views)] : [RM_LIST_VIEW_DEFAULT],
    keyword: typeof o.keyword === 'string' ? o.keyword.slice(0, 200) : '',
    dateFrom: ymdOrNull(o.dateFrom),
    dateTo: ymdOrNull(o.dateTo),
    filter,
    everyoneContact: bool(o.everyoneContact),
    everyoneView: bool(o.everyoneView),
    jobAll: bool(o.jobAll),
    lockedJob: bool(o.lockedJob),
    enteredSort: o.enteredSort === 'asc' || o.enteredSort === 'desc' ? o.enteredSort : null,
    contactChip,
    appointmentChip,
    placeDay: ymdOrNull(o.placeDay) ?? toYmdBangkok(now),
    placePick: pp && ymdOrNull(pp.ymd) ? { ymd: pp.ymd as string, key: typeof pp.key === 'string' ? pp.key : null } : null,
  };
}

/** แคชอายุสั้นในหน่วยความจำ — ขอซ้อนกันรอผลก้อนเดียว · ล้มแล้วไม่จำ */
export function shortCache<T>(ttlMs: number, max = 60) {
  const m = new Map<string, { at: number; p: Promise<T> }>();
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.p;
    if (m.size >= max) {
      for (const [k, v] of m) if (Date.now() - v.at >= ttlMs) m.delete(k);
      if (m.size >= max) m.clear();
    }
    const p = load();
    m.set(key, { at: Date.now(), p });
    p.catch(() => m.delete(key));
    return p;
  };
}

export const RM_PAGE_ROWS_TTL_MS = 60_000;
export const RM_PAGE_SIZES = [10, 20, 50, 100] as const;

export function pageSizeOf(raw: unknown): number {
  const n = Number(raw);
  return (RM_PAGE_SIZES as readonly number[]).includes(n) ? n : 20;
}

export function closedDaysOf(raw: unknown): number {
  const n = Number(raw);
  return [30, 90, 180, 365].includes(n) ? n : 30;
}

/** ใบขอชุดเดียวกับหน้ากล่องงาน — ใบเปิด (limit 500 ผ่านสำเนาเดิม) + ใบปิดย้อน N วัน (แนบผู้รับผิดชอบเหมือนเส้นใบปิด) */
export async function loadBoardJobs(
  departmentScope: DepartmentScope,
  closedDays: number,
  deps: {
    listOpen: (scope: DepartmentScope) => Promise<readonly unknown[]>;
    listClosed: (q: { from: string; to: string; departmentScope: DepartmentScope }) => Promise<unknown[]>;
  },
): Promise<JobRequest[]> {
  const { from, to } = closedRangeForDays(closedDays);
  const [open, closed] = await Promise.all([deps.listOpen(departmentScope), deps.listClosed({ from, to, departmentScope })]);
  return [...(open as JobRequest[]), ...(closed as JobRequest[])];
}

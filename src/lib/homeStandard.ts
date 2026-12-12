/**
 * ═══ หน้าหลักโฉมใหม่ตามเดโม (เจ้าของ 8 ธ.ค. 2569 · `HomeOverviewPage layout="v6"`) ═══
 * > "ช่วยแก้เฉพาะหน้าหลักใน Jarvis ตามเดโมที่แนบ … ช่องที่เดโมระบุว่า "รอเชื่อมประวัติ" ให้ตรวจและเชื่อมข้อมูลจริงจากระบบ ห้ามเดาตัวเลข"
 * ตัวรวมเลขของหน้าใหม่ — ทุกตัวต่อยอดจากตัวตัดสินเดิม ไม่มีนิยามใหม่ของขั้นผู้สมัคร:
 * - ขั้นผู้สมัคร/ช่องทาง = `buildApplicantFunnel` · `funnelChannelOf` (หน้าหลักเดิม)
 * - ใบขอที่ยังขาดคน = แถว `/api/recruit-stuck` (ตัวเดียวกับภาพรวม "ติดตรงไหน") · ยอดย้อนหลัง = ยอดที่จดทุกคืน (`part=daily`)
 * - งานรายคน = `/api/staff-activity` (นิยามเดียวกับแท็บงานรายคน)
 * ไฟล์นี้ pure — เทสต์ `tests/api/homeStandard2569-12-08.test.ts` (ทุกก้อนบวกลงตัว)
 */
import type { RecruitAppFact, RecruitBacklog } from './recruitOverviewTypes';
import type { StuckDailyRow, StuckRequest } from './recruitStuck';
import type { StaffActivityKind, StaffActivityRow } from './staffActivity';
import { buildApplicantFunnel, FUNNEL_CHANNELS, funnelChannelOf, type FunnelChannel } from './homeOverviewFunnel';
import { normalizeTrendBu } from './trends/bu';
import { NO_PROVINCE } from './recruitRequestTab';
import type { ProportionItem } from './homeProportion';
import { AGE_BUCKETS, dimValueOf, GENDER_LABEL, GENDER_UNKNOWN, HOME_UNKNOWN } from './recruitAudience';

export { NO_PROVINCE };

export const NO_BU = 'ไม่ระบุ BU';
const HOUR_MS = 3_600_000;
export const CALL_WITHIN_HOURS = 24;

const idsOf = (list: readonly RecruitAppFact[]) => list.map((f) => f.id).filter((v): v is string => Boolean(v));
/** BU ของใบสมัคร — ชุดแปลงเดียวกับกราฟ BU (LML → LM) · ไม่รู้ = ไม่ระบุ BU */
export const appBuOf = (f: Pick<RecruitAppFact, 'bu'>): string => normalizeTrendBu(f.bu ?? null) ?? NO_BU;

/** ใบที่ AI ว่าสนใจ — ขั้น "สนใจ" ของเส้นผู้สมัครเดิม (ตัวตัดสินเดียว) */
function interestedOf(apps: readonly RecruitAppFact[]): RecruitAppFact[] {
  const ids = new Set(buildApplicantFunnel(apps)[2].ids);
  return apps.filter((f) => f.id && ids.has(f.id));
}

export type IdRow = { key: string; label: string; value: number; ids: string[] };
const idRow = (key: string, label: string, list: readonly RecruitAppFact[]): IdRow => ({ key, label, value: list.length, ids: idsOf(list) });

/**
 * งานที่ต้องตาม (การ์ดบนสุด) — **ค้างทั้งหมดถึงวันนี้ ไม่ตัดตามช่วงวันกรอก** (QA 12 ธ.ค. 2569 ข้อ 19–20 เจ้าของ Choice "ค้างทั้งหมดถึงวันนี้")
 * เลขชุดเดียวกับการ์ด "ต้องทำ" ของภาพรวม (`toBacklog` · กดดูชื่อ = `?todo=` ถังเดียวกัน) · ดูแลหลังเริ่มงานเลยรอบ (ข้อ 23) = นิยามเดียวกับหน้าดูแล
 * 1) AI ว่าสนใจ มีคนเก็บชื่อแล้ว ยังไม่โทร · 2) AI ว่าสนใจ ยังไม่มีใครเก็บชื่อ · 3) นัดเลยวัน ยังไม่ลงผล · 4) ดูแลหลังเริ่มงาน เลยรอบโทร
 * null = ยังโหลด/อ่านไม่ได้ (ขึ้นขีด ไม่ขึ้น 0)
 */
export type TodoRow = { key: 'heldNoCall' | 'noHolder' | 'apptNoResult' | 'aftercareOverdue'; label: string; value: number | null };
export function followUpTodoRows(backlog: RecruitBacklog | null, aftercareOverdue: number | null): TodoRow[] {
  const w = backlog?.waitingStaff ?? null;
  const held = w && typeof w.held === 'number' ? w.held : null;
  return [
    { key: 'heldNoCall', label: 'AI ว่าสนใจ มีคนเก็บชื่อแล้ว ยังไม่โทร', value: held },
    { key: 'noHolder', label: 'AI ว่าสนใจ ยังไม่มีใครเก็บชื่อ', value: w && held !== null ? w.total - held : null },
    { key: 'apptNoResult', label: 'นัดเลยวันแล้ว ยังไม่ลงผลมา/ไม่มา', value: backlog?.appointments?.overdue ?? null },
    { key: 'aftercareOverdue', label: 'ดูแลหลังเริ่มงาน เลยรอบโทร', value: aftercareOverdue },
  ];
}

/**
 * รับชื่อแล้วโทรทันไหม (เดโม "รอเชื่อมประวัติ") — นับจากเวลาที่ AI ได้คำตอบว่าสนใจ (`aiAnswerAt`)
 * ถึงเวลาที่เจ้าหน้าที่ลงมือครั้งแรกหลังคำตอบนั้น (`staffFirstAt`) · 4 ถังรวมกัน = คนที่ AI ว่าสนใจ (ไม่มีเวลาคำตอบ = ถังของตัวเอง)
 */
export function callWithin24h(apps: readonly RecruitAppFact[], nowMs: number): { total: number; rows: IdRow[] } {
  const list = interestedOf(apps);
  const limit = CALL_WITHIN_HOURS * HOUR_MS;
  const b = { within: [] as RecruitAppFact[], late: [] as RecruitAppFact[], waiting: [] as RecruitAppFact[], overdue: [] as RecruitAppFact[], noTime: [] as RecruitAppFact[] };
  for (const f of list) {
    const start = f.aiAnswerAt ? Date.parse(f.aiAnswerAt) : NaN;
    if (!Number.isFinite(start)) {
      b.noTime.push(f);
      continue;
    }
    const first = f.staffFirstAt ? Date.parse(f.staffFirstAt) : NaN;
    // เจ้าหน้าที่ลงมือไปก่อน AI ได้คำตอบ = โทรทัน (เจ้าของ 12 ธ.ค. 2569 Choice · QA ข้อ 20 — เดิมตก "ยังไม่โทร")
    const before = !Number.isFinite(first) && f.staffLastAt ? Date.parse(f.staffLastAt) <= start : false;
    if (before) b.within.push(f);
    else if (Number.isFinite(first)) (first - start <= limit ? b.within : b.late).push(f);
    else (nowMs - start < limit ? b.waiting : b.overdue).push(f);
  }
  const rows = [
    idRow('within', `โทรภายใน ${CALL_WITHIN_HOURS} ชม.`, b.within),
    idRow('late', `โทรหลัง ${CALL_WITHIN_HOURS} ชม.`, b.late),
    idRow('waiting', `ยังไม่โทร ยังไม่ถึง ${CALL_WITHIN_HOURS} ชม.`, b.waiting),
    idRow('overdue', `ยังไม่โทร เลย ${CALL_WITHIN_HOURS} ชม.แล้ว`, b.overdue),
  ];
  if (b.noTime.length) rows.push(idRow('noTime', 'ไม่มีเวลาที่ AI ได้คำตอบ', b.noTime));
  return { total: list.length, rows };
}

/**
 * จัดใบสมัครเข้าช่องตามตัวตัดสินของแผงสรรหา (`prescreenItemOf` · `afterPrescreenItemOf` · `appointmentItemOf` ใน `homeProportion.ts`)
 * ขั้น → ช่อง (เลข + id) · ทุกช่องรวมกัน = `total` · ใบที่ตัวตัดสินคืน null = ไม่อยู่ในเรื่องนี้
 */
export type LadderPart = { key: string; label: string; value: number; ids: string[]; stuck?: boolean };
export type LadderStep = { step: string; title: string; value: number; parts: LadderPart[] };
export function ladderOf(apps: readonly RecruitAppFact[], itemOf: (a: RecruitAppFact) => ProportionItem | null): { total: number; steps: LadderStep[] } {
  const steps = new Map<string, { title: string; parts: Map<string, LadderPart> }>();
  let total = 0;
  for (const a of apps) {
    const it = itemOf(a);
    if (!it) continue;
    total += 1;
    const st = steps.get(it.step) ?? { title: it.stepTitle, parts: new Map<string, LadderPart>() };
    const part = st.parts.get(it.key) ?? { key: it.key, label: it.label, value: 0, ids: [], ...(it.stuck ? { stuck: true } : {}) };
    part.value += 1;
    if (a.id) part.ids.push(a.id);
    st.parts.set(it.key, part);
    steps.set(it.step, st);
  }
  return {
    total,
    steps: [...steps.entries()].map(([step, st]) => {
      const parts = [...st.parts.values()].sort((x, y) => y.value - x.value);
      return { step, title: st.title, value: parts.reduce((n, p) => n + p.value, 0), parts };
    }),
  };
}

/** ผลตามขั้นของกลุ่มหนึ่ง (ช่องทาง/BU) — ขั้นเดิม 6 ขั้น + มา */
export type StageCounts = { applied: number; ai: number; interested: number; staff: number; booked: number; showed: number; ids: string[] };
export function stageCountsOf(apps: readonly RecruitAppFact[]): StageCounts {
  const f = buildApplicantFunnel(apps);
  const booked = f[5];
  return {
    applied: f[0].value,
    ai: f[1].value,
    interested: f[2].value,
    staff: f[3].value,
    booked: booked.value,
    showed: booked.rows.find((r) => r.key === 'showed')?.value ?? 0,
    ids: f[0].ids,
  };
}

export type GroupStageRow = StageCounts & { key: string; label: string };

/** ผลตามช่องทางสมัคร — ช่องทางรวมกัน = ใบสมัครทั้งหมด (ช่องทางที่ไม่มีคน ไม่ขึ้น ยกเว้นแถวรวม) */
export function channelStageRows(apps: readonly RecruitAppFact[]): GroupStageRow[] {
  const by = new Map<FunnelChannel, RecruitAppFact[]>();
  for (const f of apps) {
    const c = funnelChannelOf(f);
    by.set(c, [...(by.get(c) ?? []), f]);
  }
  return FUNNEL_CHANNELS.filter((c) => (by.get(c)?.length ?? 0) > 0).map((c) => ({ key: c, label: c, ...stageCountsOf(by.get(c) ?? []) }));
}

/** ผลตาม BU — BU รวมกัน = ใบสมัครทั้งหมด · เรียงมาก → น้อย · ไม่ระบุ BU ท้ายสุด */
export function buStageRows(apps: readonly RecruitAppFact[]): GroupStageRow[] {
  const by = new Map<string, RecruitAppFact[]>();
  for (const f of apps) {
    const k = appBuOf(f);
    by.set(k, [...(by.get(k) ?? []), f]);
  }
  return [...by.entries()]
    .map(([k, list]) => ({ key: k, label: k, ...stageCountsOf(list) }))
    .sort((a, b) => (a.key === NO_BU ? 1 : b.key === NO_BU ? -1 : b.applied - a.applied || a.key.localeCompare(b.key)));
}

/** ช่องทางย่อยของช่องทางหลัก — ส่วนที่สองของป้ายช่องทาง (Facebook · กลุ่ม…) หรือกลุ่มที่ลงทะเบียนใน iRecruit · ไม่มี = "ไม่มีช่องทางย่อย" */
export const NO_SUB_CHANNEL = 'ไม่มีช่องทางย่อย';
export function subChannelOf(f: Pick<RecruitAppFact, 'channelLabel' | 'sourceSub'>): string {
  const parts = (f.channelLabel ?? '').split(' · ').map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1 && !/^irecruit$/i.test(parts[0])) return parts.slice(1).join(' · ');
  return f.sourceSub?.trim() || NO_SUB_CHANNEL;
}
export function subChannelRows(apps: readonly RecruitAppFact[], channel: FunnelChannel): GroupStageRow[] {
  const by = new Map<string, RecruitAppFact[]>();
  for (const f of apps) {
    if (funnelChannelOf(f) !== channel) continue;
    const k = subChannelOf(f);
    by.set(k, [...(by.get(k) ?? []), f]);
  }
  return [...by.entries()].map(([k, list]) => ({ key: k, label: k, ...stageCountsOf(list) })).sort((a, b) => b.applied - a.applied || a.key.localeCompare(b.key, 'th'));
}

/**
 * ช่องทางย่อยแบบกางเป็นชั้น (เจ้าของ 11 ธ.ค. 2569 "ช่องทางหลักพอกดแล้วกางช่องย่อยลงมา")
 * ชั้น 2 = ส่วนแรกของช่องทางย่อย (Facebook Ads · Facebook Page · Facebook Group · JobThai …)
 * ชั้น 3 = ส่วนที่เหลือ (ชื่อกลุ่ม/เพจ) — ใบที่ไม่มีชื่อ = "ไม่ระบุชื่อ" · มีชั้น 3 เฉพาะแถวที่มีชื่ออย่างน้อยหนึ่งใบ
 * ทุกชั้นรวมกัน = ชั้นแม่ (ไม่ทิ้งใบไหน)
 */
export const NO_SUB_NAME = 'ไม่ระบุชื่อ';
export type ChannelTreeRow = GroupStageRow & { children: GroupStageRow[] };
export function subChannelTree(apps: readonly RecruitAppFact[], channel: FunnelChannel): ChannelTreeRow[] {
  const by = new Map<string, Map<string, RecruitAppFact[]>>();
  for (const f of apps) {
    if (funnelChannelOf(f) !== channel) continue;
    const [head, ...rest] = subChannelOf(f).split(' · ');
    const name = rest.join(' · ').trim() || NO_SUB_NAME;
    const kids = by.get(head) ?? new Map<string, RecruitAppFact[]>();
    kids.set(name, [...(kids.get(name) ?? []), f]);
    by.set(head, kids);
  }
  const order = (a: GroupStageRow, b: GroupStageRow) => b.applied - a.applied || a.key.localeCompare(b.key, 'th');
  return [...by.entries()]
    .map(([head, kids]) => {
      const all = [...kids.values()].flat();
      const named = [...kids.keys()].some((k) => k !== NO_SUB_NAME);
      const children = named
        ? [...kids.entries()].map(([k, list]) => ({ key: `${head} · ${k}`, label: k, ...stageCountsOf(list) })).sort((a, b) => (a.label === NO_SUB_NAME ? 1 : b.label === NO_SUB_NAME ? -1 : order(a, b)))
        : [];
      return { key: head, label: head, ...stageCountsOf(all), children };
    })
    .sort(order);
}

/**
 * รายชื่อแยก จังหวัดที่อยู่ / เพศ / อายุ × ช่องทางหลัก (เจ้าของ 11 ธ.ค. 2569 "รู้หมดว่ามีจังหวัดอะไรบ้าง อย่างละเท่าไหร่")
 * ค่าของแต่ละใบมาจาก `dimValueOf` ตัวเดียวกับภาพรวม · ทุกคอลัมน์รวมกัน = ยอดสมัครของช่องทางนั้น (มีแถว "ไม่ระบุ")
 * เพศ/อายุ ขึ้นครบทุกแถวแม้เป็น 0 · จังหวัด ขึ้นเฉพาะที่มีคน เรียงมาก → น้อย ไม่ระบุท้ายสุด
 */
export type AudienceKind = 'home' | 'gender' | 'age';
export type AudienceCell = { count: number; ids: string[] };
export type AudienceRow = { key: string; total: AudienceCell; by: Partial<Record<FunnelChannel, AudienceCell>> };
export function channelAudienceRows(apps: readonly RecruitAppFact[], kind: AudienceKind): { channels: FunnelChannel[]; rows: AudienceRow[] } {
  const present = new Set<FunnelChannel>();
  const rows = new Map<string, AudienceRow>();
  const fixed = kind === 'gender' ? [...Object.values(GENDER_LABEL), GENDER_UNKNOWN] : kind === 'age' ? [...AGE_BUCKETS] : [];
  for (const k of fixed) rows.set(k, { key: k, total: { count: 0, ids: [] }, by: {} });
  const add = (c: AudienceCell, f: RecruitAppFact) => {
    c.count += 1;
    if (f.id) c.ids.push(f.id);
  };
  for (const f of apps) {
    const ch = funnelChannelOf(f);
    present.add(ch);
    const key = dimValueOf(f, kind);
    const row = rows.get(key) ?? { key, total: { count: 0, ids: [] }, by: {} };
    rows.set(key, row);
    add(row.total, f);
    add((row.by[ch] ??= { count: 0, ids: [] }), f);
  }
  const list = [...rows.values()];
  if (kind === 'home') list.sort((a, b) => (a.key === HOME_UNKNOWN ? 1 : b.key === HOME_UNKNOWN ? -1 : b.total.count - a.total.count || a.key.localeCompare(b.key, 'th')));
  return { channels: FUNNEL_CHANNELS.filter((c) => present.has(c)), rows: list };
}

/** สัดส่วน (เลข + %) ของกลุ่ม — % ปัดจำนวนเต็มของยอดรวม */
export type ShareRow = { key: string; label: string; value: number; pct: number };
export function sharesOf(entries: ReadonlyArray<{ key: string; label?: string; value: number }>): { total: number; rows: ShareRow[] } {
  const total = entries.reduce((n, e) => n + e.value, 0);
  return {
    total,
    rows: entries
      .filter((e) => e.value > 0)
      .map((e) => ({ key: e.key, label: e.label ?? e.key, value: e.value, pct: total > 0 ? Math.round((e.value / total) * 100) : 0 }))
      .sort((a, b) => b.value - a.value),
  };
}

// ─── ใบขอที่ยังขาดคน ─────────────────────────────────────────────────────────

/** ใบที่ยังขาดคน = ใบที่ยังไม่จบ (ไม่ครบ ไม่ยกเลิก) และยังเหลือหา — ตัวเดียวกับภาพรวม "ติดตรงไหน" */
export const isShortRequest = (r: Pick<StuckRequest, 'state' | 'remaining'>) => r.state !== 'filled' && r.state !== 'cancelled' && Number(r.remaining) > 0;
export const requestBuOf = (r: Pick<StuckRequest, 'bu'>) => normalizeTrendBu(r.bu ?? null) ?? NO_BU;

export const NO_DISTRICT = 'ไม่ระบุอำเภอ';
export type AreaDistrict = { district: string; requests: number; remaining: number; jobIds: string[] };
export type AreaRow = { province: string; requests: number; remaining: number; jobIds: string[]; districts: AreaDistrict[] };
const byShortage = <T extends { requests: number; remaining: number }>(none: (r: T) => boolean) => (a: T, b: T) =>
  none(a) ? 1 : none(b) ? -1 : b.remaining - a.remaining || b.requests - a.requests;
/**
 * พื้นที่ที่ยังขาดคน — รวมตามจังหวัดที่ทำงานของใบ · เรียงยังขาดมาก → น้อย · ไม่รู้จังหวัด ท้ายสุด
 * แต่ละจังหวัดมีอำเภอที่ยังขาด (กดจังหวัดแล้วกาง — เจ้าของ 4 พ.ย. 2569 "งานค้างที่จังหวัดไหน อำเภอไหน" ·
 * ย้ำ 11 ธ.ค. 2569 "กดสมุทรปราการ โชว์มาว่าอำเภอในสมุทรปราการที่ขาดมีอำเภอไหนบ้าง") · ผลรวมอำเภอ = ยอดจังหวัด
 */
export function areaRows(reqs: readonly StuckRequest[]): AreaRow[] {
  const m = new Map<string, AreaRow>();
  const dm = new Map<string, Map<string, AreaDistrict>>();
  for (const r of reqs) {
    if (!isShortRequest(r)) continue;
    const p = r.province?.trim() || NO_PROVINCE;
    const d = r.district?.trim() || NO_DISTRICT;
    const cur = m.get(p) ?? { province: p, requests: 0, remaining: 0, jobIds: [], districts: [] };
    const dmap = dm.get(p) ?? new Map<string, AreaDistrict>();
    const dcur = dmap.get(d) ?? { district: d, requests: 0, remaining: 0, jobIds: [] };
    for (const t of [cur, dcur]) {
      t.requests += 1;
      t.remaining += Number(r.remaining) || 0;
      if (r.jobId) t.jobIds.push(r.jobId);
    }
    m.set(p, cur);
    dmap.set(d, dcur);
    dm.set(p, dmap);
  }
  for (const [p, row] of m) row.districts = [...(dm.get(p)?.values() ?? [])].sort(byShortage<AreaDistrict>((x) => x.district === NO_DISTRICT));
  return [...m.values()].sort(byShortage<AreaRow>((x) => x.province === NO_PROVINCE));
}

/** ยังขาดคนแยก BU (อัตรา) จากแถวใบ — รวม = ยอดบนการ์ด */
export function shortByBu(reqs: readonly StuckRequest[]): { total: number; rows: ShareRow[] } {
  const m = new Map<string, number>();
  for (const r of reqs) if (isShortRequest(r)) m.set(requestBuOf(r), (m.get(requestBuOf(r)) ?? 0) + (Number(r.remaining) || 0));
  return sharesOf([...m.entries()].map(([key, value]) => ({ key, value })));
}

/** ยอดที่จดทุกคืน → ต่อวัน (ใบ + อัตรา) · วันที่ไม่มีแถว = ยังไม่ได้จด (ไม่ใช่ 0) */
export type DayStock = { day: string; requests: number; positions: number };
export function dailyStock(rows: readonly StuckDailyRow[]): DayStock[] {
  const m = new Map<string, DayStock>();
  for (const r of rows) {
    const cur = m.get(r.day) ?? { day: r.day, requests: 0, positions: 0 };
    cur.requests += r.requests;
    cur.positions += r.positions;
    m.set(r.day, cur);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// ─── กราฟรายเดือน → รายวัน ───────────────────────────────────────────────────

export type TimeBar = { key: string; label: string; value: number | null };
const THAI_MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const shortMonthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${THAI_MONTH_SHORT[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`;
};

/** เดือน (YYYY-MM) ย้อน `count` เดือนถึงเดือนของ `to` */
export function monthsBack(to: string, count: number): string[] {
  const [y, m] = to.split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const t = y * 12 + (m - 1) - i;
    out.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`);
  }
  return out;
}
const lastDayOfMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/**
 * แท่งรายเดือน/รายวันจากค่ารายวัน — `mode`: `sum` = ยอดที่เกิด (ใบสมัคร · การสั่งงาน) · `last` = ยอดคงค้าง ณ สิ้นเดือน (ใบขอที่ยังขาด)
 * `firstDay` = วันแรกที่มีข้อมูล — ก่อนนั้น = null (ขีด ไม่ใช่ 0) · หลัง `lastDay` ไม่ขึ้น
 */
export function monthBars(values: ReadonlyMap<string, number>, months: readonly string[], mode: 'sum' | 'last', firstDay: string | null, lastDay: string): TimeBar[] {
  return months.map((month) => {
    const end = `${month}-${String(lastDayOfMonth(month)).padStart(2, '0')}`;
    if (!firstDay || end < firstDay) return { key: month, label: shortMonthLabel(month), value: null };
    if (mode === 'sum') {
      let n = 0;
      for (const [d, v] of values) if (d.startsWith(month)) n += v;
      return { key: month, label: shortMonthLabel(month), value: n };
    }
    const days = [...values.keys()].filter((d) => d.startsWith(month) && d <= lastDay).sort();
    return { key: month, label: shortMonthLabel(month), value: days.length ? (values.get(days[days.length - 1]) ?? null) : null };
  });
}

export function dayBars(values: ReadonlyMap<string, number>, month: string, mode: 'sum' | 'last', firstDay: string | null, lastDay: string): TimeBar[] {
  const out: TimeBar[] = [];
  for (let d = 1; d <= lastDayOfMonth(month); d++) {
    const ymd = `${month}-${String(d).padStart(2, '0')}`;
    if (ymd > lastDay) break;
    const has = values.has(ymd);
    const value = !firstDay || ymd < firstDay ? null : has ? (values.get(ymd) ?? 0) : mode === 'sum' ? 0 : null;
    out.push({ key: ymd, label: String(d), value });
  }
  return out;
}

// ─── การสั่งงาน ──────────────────────────────────────────────────────────────

/** ประเภทการสั่งงาน (คำเดียวกับแท็บงานรายคน) — Gen link = สร้างลิงก์ · โพสต์เอง = ติ๊กโพสต์แล้ว */
export const ORDER_KINDS: ReadonlyArray<{ key: Extract<StaffActivityKind, 'autopost' | 'links' | 'manualPosted' | 'scrap'>; label: string; unit: string }> = [
  { key: 'autopost', label: 'Autopost', unit: 'ใบ' },
  { key: 'links', label: 'Gen link', unit: 'ลิงก์' },
  { key: 'manualPosted', label: 'โพสต์เอง', unit: 'ครั้ง' },
  { key: 'scrap', label: 'Scrap', unit: 'ใบ' },
];
export type OrderKind = (typeof ORDER_KINDS)[number]['key'];

export type OrderPerson = { userId: string; name: string } & Record<OrderKind, number>;
/** การสั่งงานแยกผู้ทำ — แถวงานรายคน (คน × วัน) รวมเป็นคน · คนที่ไม่มีการสั่งงานเลยไม่ขึ้น */
export function orderPeople(rows: readonly StaffActivityRow[]): OrderPerson[] {
  const m = new Map<string, OrderPerson>();
  for (const r of rows) {
    const cur = m.get(r.userId) ?? { userId: r.userId, name: r.name, autopost: 0, links: 0, manualPosted: 0, scrap: 0 };
    for (const k of ORDER_KINDS) cur[k.key] += Number(r[k.key]) || 0;
    m.set(r.userId, cur);
  }
  return [...m.values()]
    .filter((p) => ORDER_KINDS.some((k) => p[k.key] > 0))
    .sort((a, b) => ORDER_KINDS.reduce((n, k) => n + b[k.key] - a[k.key], 0) || a.name.localeCompare(b.name, 'th'));
}

/** ยอดรวมต่อประเภท (ผู้ทำที่เลือก หรือทุกคน) — รวม = ผลรวมตารางแยกผู้ทำ */
export function orderTotals(rows: readonly StaffActivityRow[], userId: string | null): Record<OrderKind, number> {
  const out = { autopost: 0, links: 0, manualPosted: 0, scrap: 0 } as Record<OrderKind, number>;
  for (const r of rows) {
    if (userId && r.userId !== userId) continue;
    for (const k of ORDER_KINDS) out[k.key] += Number(r[k.key]) || 0;
  }
  return out;
}

/** ค่ารายวันของประเภทที่เลือก (null = ทุกประเภทรวม) — กราฟรายเดือน → รายวัน */
export function orderDayValues(rows: readonly StaffActivityRow[], kind: OrderKind | null, userId: string | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (userId && r.userId !== userId) continue;
    const v = kind ? Number(r[kind]) || 0 : ORDER_KINDS.reduce((n, k) => n + (Number(r[k.key]) || 0), 0);
    if (v) m.set(r.day, (m.get(r.day) ?? 0) + v);
  }
  return m;
}

/** การสั่งงานแยก BU ของผู้ทำ (BU ของคนทำ) — รวม = ยอดรวมของประเภทนั้น */
export function orderByBu(rows: readonly StaffActivityRow[], kind: OrderKind | null, userId: string | null): { total: number; rows: ShareRow[] } {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (userId && r.userId !== userId) continue;
    const v = kind ? Number(r[kind]) || 0 : ORDER_KINDS.reduce((n, k) => n + (Number(r[k.key]) || 0), 0);
    if (!v) continue;
    const bu = normalizeTrendBu(r.bu ?? null) ?? NO_BU;
    m.set(bu, (m.get(bu) ?? 0) + v);
  }
  return sharesOf([...m.entries()].map(([key, value]) => ({ key, value })));
}

/** ค้นแบบไม่สนตัวพิมพ์ · คำว่าง = ทุกแถว */
export const matchText = (q: string, ...fields: Array<string | null | undefined>) => {
  const s = q.trim().toLowerCase();
  return !s || fields.some((f) => (f ?? '').toLowerCase().includes(s));
};

/** แบ่งหน้า — หน้าเกิน = หน้าสุดท้าย */
export function pageOf<T>(rows: readonly T[], page: number, size: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages };
}

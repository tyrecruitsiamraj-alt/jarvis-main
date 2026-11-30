/**
 * ═══ GET /api/recruit-stuck — ใบขอที่เหลือหา ติดตรงไหน + เทียบเดือน (หน้าภาพรวมงานสรรหาโฉมใหม่ · เจ้าของ 4 พ.ย. 2569) ═══
 *
 * > *"ใบขอมา มาแล้วไปประกาศแล้ว แต่ปิดไม่ได้เพราะไม่มีคนนะ หรือ มีคนแต่คนไม่โทรนะ หรือ ปิดไม่ได้เพราะไม่ได้โพสต์ด้วยซ้ำ
 * > แล้วต้องบอกเลยว่า อ้อใบนี้ของใครรับผิดชอบบ้าง ช้าที่ใครเท่าไหร่"*
 *
 * อ่านอย่างเดียว · ส่งข้อเท็จจริงต่อใบ (`StuckRequest`) ตัวตัดสินเหตุอยู่ที่เดียว `src/lib/recruitStuck.ts`
 * - ใบขอ = ใบที่ยังเปิดชุดเดียวกับเมนูใบขอ (`readUnitRequestListThroughCache` · ขอบเขตแผนก + BU เดียวกับภาพรวม)
 * - คน = `loadFactsForJobs` ทุกช่วงเวลาของใบ (นิยามเดียวกับภาพรวม/เส้น 12 ขั้น) · ประกาศ = `job_public_releases` · ลิงก์ = `recruit_posting_links`
 * - โพสต์ = คำสั่ง Autopost ล่าสุดของใบ (`listLatestJobPostingsForBoard`)
 * - เทียบเดือน = ต่อ (เดือน, ใบขอ) ย้อน 6 เดือน ให้หน้าเว็บรวมเฉพาะใบที่ผ่านตัวกรอง (รวมทุกใบ = ยอดเดิม)
 * ก้อนไหนอ่านไม่ได้ = null + เหตุ (ห้ามส่ง 0 แทน)
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { withCancelReasonTags } from '../_lib/requestCancelReasons.js';
import { dbQuery } from '../_lib/postgres.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { loadMatchingBuScope, loadUserDepartmentScope } from '../_lib/departmentScope.js';
import { pickDashboardBuSet, appBuJoin, buMatchSql, appBuSql, inBuSet } from '../_lib/homeBuSql.js';
import { logError } from '../_lib/logger.js';
import { readUnitRequestListThroughCache } from './siamraj-unit-requests.js';
import { attachRequestRecruiters, loadFactsForJobs, toRequestRows } from './recruit-overview.js';
import { personStagesOf } from '../../src/lib/personStage.js';
import { openJobBoxOf } from '../../src/lib/jobBoxGroups.js';
import { listLatestJobPostingsForBoard } from '../_lib/jobPostingRequests.js';
import { loadErpExtras, loadOnlineRequestRows, loadReleaseMatches, type ErpExtra } from '../_lib/homeOnlineSql.js';
import { loadInformDaysByPhone } from '../_lib/applicantSourceSql.js';
import { ERP_INFORM_SINCE, informedByPhone, phone9Of } from '../../src/lib/applicantSourceMatch.js';
import { aiResultOf, countsOf } from '../../src/lib/requestPipeline.js';
import { computeJobUrgency, getJobRequestAgeDays } from '../../src/lib/jobUrgency.js';
import { requestLeadKindFromYmd } from '../../src/lib/requestLeadKind.js';
import { boardProvinceOf, drivingSubtypeOf, UNSPECIFIED } from '../../src/lib/boardFilters.js';
import { districtMatcherFor } from '../../src/lib/districtMatch.js';
import { getDistrictOptionsForProvince } from '../../src/lib/thaiDistricts.js';
import { publicJobTitle } from '../../src/lib/publicJobTitle.js';
import { jobUnitSectorOf } from '../../src/lib/unitRequestDisplay.js';
import { onlineRequestStateOf, type OnlineRequestRow } from '../../src/lib/homeOnline.js';
import { toBangkokYmd } from '../_lib/businessDate.js';
import { loadPenaltyLedgerRaw } from '../_lib/siamrajPenaltyLedgerSql.js';
import { buildPenaltyLedger, ledgerJobIdOf, requestFlowDays, requestFlowRole, type LedgerRequest, type RequestFlowRole } from '../../src/lib/requestPenaltyLedger.js';
import { normalizeTrendBu, trendBuFromSiteCode } from '../../src/lib/trends/bu.js';
import { APPOINTMENT_AT_SQL } from '../_lib/applicantOverviewSql.js';
import { monthWindowsOf, stuckReasonOf, type StuckDailyRow, type StuckMonthBlock, type StuckMonthRow, type StuckMonthlyRow, type StuckPostStatus, type StuckRequest, type StuckState } from '../../src/lib/recruitStuck.js';
import { loadRequestDaily, loadRequestStatusAt, type RequestStatusRow } from '../_lib/requestDailySnapshot.js';
import { resolveUnitRequestWorkStatus } from '../../src/lib/unitRequestWorkStatus.js';
import type { RecruitAppFact } from '../../src/lib/recruitOverviewTypes.js';
import type { JobRequest } from '../../src/types/index.js';

const POSTINGS = tableInAppSchema('recruit_postings');
const LINKS = tableInAppSchema('recruit_posting_links');
const APPS = tableInAppSchema('public_job_applications');
const CANCELLATIONS = tableInAppSchema('application_cancellations');
const MONTHS_BACK = 6;

export type RecruitStuckResponse = {
  generatedAt: string;
  today: string;
  bu: string | null;
  /** ช่วงที่ใช้คิด "ขอใหม่" */
  window: { from: string; to: string };
  requests: StuckRequest[] | null;
  monthly: StuckMonthlyRow[] | null;
  /** ยอดใบขอเหลือหา ณ สิ้นวัน (`part=daily`) */
  daily?: StuckDailyRow[] | null;
  /** ใบขอทีละเดือนของช่วง (`part=months`) — กราฟรายเดือนของก้อนใบขอ */
  months?: StuckMonthBlock[] | null;
  errors: Partial<Record<'requests' | 'monthly' | 'daily' | 'months', string>>;
};

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const POST_STATUSES: StuckPostStatus[] = ['pending', 'in_progress', 'posted', 'completed', 'filled', 'cancelled', 'rejected'];

/** จังหวัด/อำเภอ/ตำบลของใบ — กติกาเดียวกับตัวกรองกล่องงาน (ที่ทีมพิมพ์ › อ่านจากที่อยู่) */
function placeOf(job: JobRequest): { province: string | null; district: string | null; subdistrict: string | null } {
  const prov = boardProvinceOf(job);
  const province = prov && prov !== UNSPECIFIED ? prov : null;
  const typed = (job.override_district ?? '').trim();
  let district: string | null = typed || null;
  if (!district && province) {
    const matches = districtMatcherFor(job.location_address || '');
    district = getDistrictOptionsForProvince(province).find(matches) ?? null;
  }
  return { province, district, subdistrict: text(job.override_subdistrict) };
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** ช่วงของหน้า (ตัวเดียวกับภาพรวม) · ไม่ส่ง/ผิดรูป = 7 วันล่าสุด */
export function stuckWindowOf(from: unknown, to: unknown, today: string): Win {
  const okTo = typeof to === 'string' && YMD.test(to) ? to : today;
  if (typeof from === 'string' && YMD.test(from) && from <= okTo) return { from, to: okTo };
  const d = new Date(`${okTo}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  return { from: d.toISOString().slice(0, 10), to: okTo };
}

/**
 * `part` (9 พ.ย. 2569 "ตามร่างทั้งหมด" · หน้าโหลดช้า): ค่าเริ่ม = ใบขอ (ตอนเปิดหน้า) · `monthly` = เทียบเดือนอย่างเดียว (โหลดตอนกางการ์ด)
 * เทียบเดือนอ่านย้อน 6 เดือน (throughput + ERP + แจ้งเข้า) — เดิมโหลดทุกครั้งที่เปิดหน้า
 */
export type StuckPart = 'requests' | 'monthly' | 'daily' | 'months';
export async function buildRecruitStuck(
  user: AuthedReq['user'],
  requestedBu: unknown,
  range: { from?: unknown; to?: unknown } = {},
  now = new Date(),
  part: StuckPart = 'requests',
): Promise<RecruitStuckResponse> {
  const [departmentScope, buScope] = await Promise.all([loadUserDepartmentScope(user), loadMatchingBuScope(user)]);
  const picked = pickDashboardBuSet(buScope, requestedBu);
  const buSet = picked.buSet;
  const today = toBangkokYmd(now);
  const win = stuckWindowOf(range.from, range.to, today);
  const body: RecruitStuckResponse = { generatedAt: now.toISOString(), today, bu: picked.bu, window: win, requests: null, monthly: null, errors: {} };
  if (buScope.mode === 'none') return body;
  if (part === 'daily') {
    try {
      body.daily = await loadRequestDaily({ from: win.from, to: win.to, buSet });
    } catch (e) {
      logError('recruit-stuck: daily', e);
      body.errors.daily = 'อ่านยอดรายวันไม่ได้';
    }
    return body;
  }
  if (part === 'months') {
    try {
      // ตัวโหลดเดียวกับใบขอของหน้า ทีละเดือน (ข้ามส่วนผู้สมัคร/ประกาศ/โพสต์ ที่กราฟไม่ใช้) — ทีละ 3 เดือนกันฐานหนัก
      const wins = monthWindowsOf(win.from, win.to);
      const out: StuckMonthBlock[] = [];
      for (let i = 0; i < wins.length; i += 3) {
        const chunk = await Promise.all(
          wins.slice(i, i + 3).map(async (w) => ({
            ...w,
            rows: (await loadStuckRequests(departmentScope, buSet, { from: w.from, to: w.to }, today, { lite: true })).map(monthRowOf),
            // เดือนที่จบแล้ว = สถานะ ณ วันล่าสุดที่จดในเดือนนั้น (193) · เดือนนี้ใช้สถานะสดของหน้าเว็บ
            statusAt: w.to < today ? await loadRequestStatusAt(w.from, w.to) : null,
          })),
        );
        out.push(...chunk);
      }
      body.months = out;
    } catch (e) {
      logError('recruit-stuck: months', e);
      body.errors.months = 'อ่านยอดรายเดือนไม่ได้';
    }
    return body;
  }

  const skip = Promise.resolve(null);
  const [reqR, monR] = await Promise.allSettled([
    part === 'requests' ? loadStuckRequests(departmentScope, buSet, win, today, { appsInWindow: true }) : skip,
    part === 'monthly' ? loadMonthly(departmentScope, buSet, body.today) : skip,
  ]);
  if (reqR.status === 'fulfilled') body.requests = reqR.value;
  else {
    logError('recruit-stuck: requests', reqR.reason);
    body.errors.requests = 'อ่านใบขอที่เหลือหาไม่ได้';
  }
  if (monR.status === 'fulfilled') body.monthly = monR.value;
  else {
    logError('recruit-stuck: monthly', monR.reason);
    body.errors.monthly = 'อ่านยอดรายเดือนไม่ได้';
  }
  return body;
}

type Scope = Awaited<ReturnType<typeof loadUserDepartmentScope>>;

const monthRowOf = (r: StuckRequest): StuckMonthRow => ({
  jobId: r.jobId,
  requestNo: r.requestNo,
  day: r.day,
  flow: r.flow,
  bu: r.bu,
  recruiter: r.recruiter,
  screener: r.screener,
  leadKind: r.leadKind,
  requested: r.requested,
  filled: r.filled,
  cancelled: r.cancelled,
  remaining: r.remaining,
  state: r.state,
  inRange: r.inRange,
});

/** ใบขอที่ยังเปิดทั้งระบบ ณ วันนี้ — ตัวจดยอดรายวัน (`requestDailySnapshot`) · ชุดเดียวกับหน้าภาพรวม */
export async function loadOpenStuckRequestsAll(now = new Date()): Promise<StuckRequest[]> {
  const today = toBangkokYmd(now);
  const rows = await loadStuckRequests({ mode: 'all' }, null, { from: today, to: today }, today);
  return rows.filter((r) => (r.state ?? 'open') === 'open');
}
type Win = { from: string; to: string };
const SQL_PREFIX = 'siamraj-sql:';

/** ใบที่ยังเปิด (เมนูใบขอ) → แถวรูปเดียวกับใบขอในช่วง ให้ตัวอ่านพื้นที่/ประเภทงานตัวเดียวกัน (`toRequestRows`) */
function onlineRowOfJob(j: JobRequest, x: ErpExtra | undefined): OnlineRequestRow {
  const id = String(j.id);
  const requested = Number(j.request_positions ?? j.position_units ?? 0) || 0;
  const filled = Number(j.filled_positions ?? 0) || 0;
  const cancelled = Number(j.cancelled_positions ?? 0) || 0;
  const subtype = drivingSubtypeOf(j);
  return {
    requestNo: String(j.request_no ?? id),
    jobId: id,
    day: String(j.request_date ?? '').slice(0, 10),
    bu: text(j.department_code),
    requested,
    filled,
    cancelled,
    remaining: Math.max(0, requested - filled - cancelled),
    unitName: text(j.work_site_name) ?? text(j.unit_name),
    industry: text(x?.industry),
    sector: jobUnitSectorOf(j),
    position: text(publicJobTitle(j)),
    releasedAt: null,
    applications: 0,
    siteCode: text(j.site_code),
    subtype: subtype === UNSPECIFIED ? null : subtype,
    leadKind: null,
    erp: x ? { siteName: text(x.site_name), province: text(x.province_name), workAddr: text(x.work_addr), customerGroup: text(x.customer_group) } : null,
  };
}

/** ใบที่ไม่อยู่ในสมุดใบขอ (เช่น ใบที่ทีมคีย์เองนอก ERP) — สถานะจากตัวเลขในใบ · ยกเลิกบางส่วน = ยกเลิก (ไม่ได้คนครบ) */
const STATE_OF: Record<ReturnType<typeof onlineRequestStateOf>, StuckState> = { open: 'open', fullyClosed: 'filled', partialCancelled: 'cancelled', cancelledAll: 'cancelled' };
/** บทบาทในสมการช่วง (`requestFlowRole` ตัวเดียวกับสมการหน้าหลัก) → สถานะของหน้า */
const stateOfRole = (r: RequestFlowRole): StuckState => (r.closed ? 'filled' : r.cancelledReq ? 'cancelled' : 'open');

/** ใบในสมการที่ไม่อยู่ในใบเปิด/ใบจริงในช่วง (ยกมาที่จบในช่วง · ใบขอชั่วคราวที่จบแล้ว) → แถวรูปเดียวกัน จากสมุดใบขอ + ข้อมูล ERP */
function onlineRowOfLedger(r: LedgerRequest, role: RequestFlowRole, x: ErpExtra | undefined): OnlineRequestRow {
  const filled = Math.min(r.qty, r.filled);
  return {
    requestNo: r.prequest ? r.requestNo.slice(r.requestNo.indexOf(' ') + 1) : r.requestNo,
    jobId: ledgerJobIdOf(r),
    day: r.keyYmd,
    bu: r.prequest ? normalizeTrendBu(r.bu) : trendBuFromSiteCode(r.site),
    requested: r.qty,
    filled,
    cancelled: Math.max(0, r.qty - filled - role.remaining),
    remaining: role.remaining,
    unitName: text(r.unit),
    industry: text(x?.industry),
    sector: null,
    position: text(r.position),
    releasedAt: null,
    applications: 0,
    siteCode: text(r.site || null),
    subtype: null,
    leadKind: null,
    erp: x ? { siteName: text(x.site_name), province: text(x.province_name), workAddr: text(x.work_addr), customerGroup: text(x.customer_group) } : null,
  };
}

/**
 * ═══ ใบของหน้า · สมการ ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = เหลือหา (หน่วยใบ) ═══
 * 🔴 ใบขอจริง: นิยามเดียวกับสมการหน้าหลัก (`requestFlowRole` ในสมุดใบขอ · review 9 พ.ย. 2569 เจ้าของเลือก "เหมือนหน้าหลัก")
 *    ยกมา = เปิดอยู่ก่อนวันเริ่มช่วง · ขอใหม่ = คีย์ในช่วง · ปิดแล้ว = ได้คนครบในช่วง · ยกเลิก = จบในช่วงโดยไม่ครบ (รวมยกเลิกบางส่วน) · เหลือหา = เปิดปลายช่วง
 *    เดิมยกมา = "ยังเปิดวันนี้" ⇒ ใบยกมาที่ปิด/ยกเลิกระหว่างช่วงหายจากทั้งสองกล่อง เลขไม่ตรงหน้าหลัก
 * ใบขอชั่วคราว (ไม่อยู่ในสมุด): ยังเปิด = ยกมา/ขอใหม่ตามวันที่ขอ
 * พื้นที่/ประเภทงาน = `toRequestRows` ตัวเดียวกับแท็บใบขอเดิม · อ่านไม่ได้ = ที่ทีมพิมพ์ในใบ/ที่อยู่ของใบ (`placeOf`)
 */
/**
 * `appsInWindow` = ผู้สมัครของแต่ละใบนับเฉพาะใบสมัครที่เข้ามาในช่วงที่เลือก (เจ้าของ 18 พ.ย. 2569
 * "เลือกช่วง 1-17 ข้อมูลทั้งหน้าต้องตามช่วง" · Choice "นับเฉพาะคนที่สมัครในช่วง") — ใบขอยังเป็นชุดเดิม
 * ตัวจดยอดรายวัน (`loadOpenStuckRequestsAll`) ไม่ส่ง = นับทุกวันเหมือนเดิม
 */
async function loadStuckRequests(
  departmentScope: Scope,
  buSet: readonly string[] | null,
  win: Win,
  today: string,
  /** `lite` = เอาแค่ตัวเลข/สถานะของใบ (กราฟรายเดือน) ไม่อ่านผู้สมัคร ทะเบียนประกาศ ลิงก์ คำขอโพสต์ */
  opts: { appsInWindow?: boolean; lite?: boolean } = {},
): Promise<StuckRequest[]> {
  const toEff = win.to > today ? today : win.to;
  const [all, ranged, raw] = await Promise.all([
    readUnitRequestListThroughCache({ limit: 500, departmentScope }).then((r) => r.value as unknown as JobRequest[]),
    loadOnlineRequestRows({ from: win.from, to: win.to, bu: buSet, departmentScope }),
    loadPenaltyLedgerRaw(departmentScope),
  ]);
  // สมุดใบขอชุดเดียวกับหน้าหลัก (`home-money`) — BU ของสมุดเป็นรหัสยาว แปลงก่อนเทียบ
  const ledger = buildPenaltyLedger(
    // เหตุผลหยุดใบกลุ่ม "ได้คนแล้ว" = ปิดแล้ว (30 พ.ย. 2569) — ชุดเดียวกับหน้าหลัก
    await withCancelReasonTags(raw.rows.filter((r) => inBuSet(normalizeTrendBu(r.bu), buSet))),
    raw.informs,
    today,
    { from: win.from, to: toEff },
    {},
  );
  // คีย์ด้วย id ของใบ (siamraj-sql: / siamraj-pre:) — ใบขอชั่วคราวเลขซ้ำใบจริงได้
  const roleById = new Map<string, { r: LedgerRequest; role: RequestFlowRole }>();
  for (const r of ledger.requests) {
    const role = requestFlowRole(r, win.from, toEff);
    if (role.relevant && (role.carry || role.isNew)) roleById.set(ledgerJobIdOf(r).toUpperCase(), { r, role });
  }
  const roleOf = (jobId: string) => roleById.get(jobId.trim().toUpperCase());

  const openJobs = all.filter((j) => j.status === 'open' && (buSet === null || (j.department_code != null && buSet.includes(j.department_code))));
  const jobById = new Map(openJobs.map((j) => [String(j.id), j]));
  const rangedIds = new Set(ranged.map((r) => r.jobId ?? `${SQL_PREFIX}${r.requestNo}`));
  const carriedJobs = openJobs.filter((j) => !rangedIds.has(String(j.id)));
  const seenIds = new Set([...ranged.map((r) => (r.jobId ?? `${SQL_PREFIX}${r.requestNo}`).toUpperCase()), ...carriedJobs.map((j) => String(j.id).toUpperCase())]);
  // ใบในสมการที่ไม่อยู่ในใบเปิดตอนนี้และไม่ใช่ใบจริงที่คีย์ในช่วง — ยกมาที่จบในช่วง · ใบขอชั่วคราวที่จบแล้ว
  const unseen = [...roleById.entries()].filter(([id]) => !seenIds.has(id)).map(([, v]) => v);
  const realNos = [
    ...carriedJobs.filter((j) => String(j.id).startsWith(SQL_PREFIX)).map((j) => String(j.request_no ?? '').trim()),
    ...unseen.filter((v) => !v.r.prequest).map((v) => v.r.requestNo.trim()),
  ].filter(Boolean);
  // อ่าน ERP ไม่ได้ = ไม่มีพื้นที่/อุตสาหกรรมของใบยกมา (แถวยังอยู่ · ตัวกรองขึ้น "ไม่ระบุ") — จด log ไว้ ไม่ทำทั้งหน้าล่ม
  const extras = realNos.length
    ? await loadErpExtras(realNos).catch((e) => {
        logError('recruit-stuck: ERP ของใบยกมา', e);
        return new Map<string, ErpExtra>();
      })
    : new Map<string, ErpExtra>();
  type Base = { online: OnlineRequestRow; job: JobRequest | null; inRange: boolean; state: StuckState };
  const base: Base[] = [];
  for (const r of ranged) {
    const jobId = r.jobId ?? `${SQL_PREFIX}${r.requestNo}`;
    const v = roleOf(jobId);
    // ใบขอชั่วคราวที่จบ = ปิดแล้ว (หน่วยใบ) แต่อัตราที่ไม่ได้คน = ยกเลิก (เจ้าของ 11 พ.ย. 2569 "จบ = ยกเลิกอัตรา")
    // เดิมหาได้ 0 ยกเลิก 0 ⇒ สมการอัตราหน้าภาพรวมขาด 50 อัตรา (19 พ.ย. 2569)
    const online = v?.r.prequest && v.role.closed ? { ...r, jobId, remaining: 0, cancelled: Math.max(0, r.requested - r.filled) } : { ...r, jobId };
    base.push({ online, job: jobById.get(jobId) ?? null, inRange: true, state: v ? stateOfRole(v.role) : STATE_OF[onlineRequestStateOf(r)] });
  }
  for (const j of carriedJobs) {
    const jobId = String(j.id);
    const real = jobId.startsWith(SQL_PREFIX);
    const v = roleOf(jobId);
    // ใบจริง/ใบขอชั่วคราวที่ไม่อยู่ในสมการช่วงของสมุด (เช่น เปิดในเมนูแต่ไม่เหลืออัตรา) = ไม่อยู่ในสมการ ตรงกับหน้าหลัก
    if ((real || jobId.startsWith('siamraj-pre:')) && !v) continue;
    const online = onlineRowOfJob(j, real ? extras.get(String(j.request_no ?? '').trim()) : undefined);
    const state = v ? stateOfRole(v.role) : STATE_OF[onlineRequestStateOf(online)];
    if (!v && state !== 'open') continue;
    base.push({ online, job: j, inRange: v ? v.role.isNew : false, state });
  }
  for (const v of unseen) base.push({ online: onlineRowOfLedger(v.r, v.role, v.r.prequest ? undefined : extras.get(v.r.requestNo.trim())), job: null, inRange: v.role.isNew, state: stateOfRole(v.role) });
  if (base.length === 0) return [];

  const jobIds = base.map((b) => b.online.jobId as string);
  const [rows, facts, releases, links, postings] = await Promise.all([
    toRequestRows(base.map((b) => b.online)),
    opts.lite ? [] : loadFactsForJobs(jobIds, null),
    // จับคู่ทะเบียนประกาศตัวเดียวกับกล่องงาน (QA 15 พ.ย. 2569: เดิมเทียบ job_id ตรง ๆ ⇒ ยังไม่ประกาศ 166 vs กล่องงาน 164)
    opts.lite
      ? (new Map() as Awaited<ReturnType<typeof loadReleaseMatches>>)
      : loadReleaseMatches(
          jobIds,
          base.filter((b) => b.state === 'open').map((b) => b.online.jobId as string),
        ),
    opts.lite
      ? { rows: [] as Array<{ job_id: string; n: number }> }
      : dbQuery<{ job_id: string; n: number }>(
          `select p.job_id, count(l.id)::int as n from ${POSTINGS} p join ${LINKS} l on l.posting_id = p.id where p.job_id = any($1::text[]) and p.status = 'open' group by p.job_id`,
          [jobIds],
        ),
    opts.lite ? [] : listLatestJobPostingsForBoard(),
  ]);
  await attachRequestRecruiters(rows);
  const factsBy = new Map<string, RecruitAppFact[]>();
  const inWin = (f: RecruitAppFact) => {
    const d = f.createdAt ? toBangkokYmd(new Date(f.createdAt)) : null;
    return d !== null && d >= win.from && d <= win.to;
  };
  for (const f of facts) {
    if (!f.jobId) continue;
    if (opts.appsInWindow && !inWin(f)) continue;
    const list = factsBy.get(f.jobId);
    if (list) list.push(f);
    else factsBy.set(f.jobId, [f]);
  }
  const relBy = releases;
  const linkBy = new Map(links.rows.map((r) => [r.job_id, Number(r.n)]));
  const postBy = new Map<string, StuckPostStatus>();
  for (const p of postings) if (p.request_type === 'content' && POST_STATUSES.includes(p.status as StuckPostStatus) && !postBy.has(p.job_id)) postBy.set(p.job_id, p.status as StuckPostStatus);

  const ledgerOf = (jobId: string) => roleOf(jobId)?.r ?? null;
  /** ยอดตามช่วง + รายวัน (เทียบเดือน 20 พ.ย. 2569) — ใบในสมุดใบขอเท่านั้น */
  const flowOfRow = (jobId: string): StuckRequest['flow'] => {
    const v = roleOf(jobId);
    if (!v) return undefined;
    const days = requestFlowDays(v.r, win.from, toEff, v.role);
    return { carryIn: v.role.carryIn, new: v.role.newPositions, filled: v.role.filled, cancelled: v.role.cancelled, remaining: v.role.remaining, newDay: v.role.newPositions ? v.r.keyYmd : null, fillDays: days.fill, cancelDays: days.cancel };
  };
  return base.map((b, i) => {
    const id = b.online.jobId as string;
    const flow = flowOfRow(id);
    const row = rows[i];
    const j = b.job;
    const fs = factsBy.get(id) ?? [];
    const counts = countsOf(fs, 0, 0);
    const rel = relBy.get(id);
    const signals = {
      released: Boolean(rel),
      links: linkBy.get(id) ?? 0,
      post: postBy.get(id) ?? null,
      counts,
      uncalled: fs.filter((f) => !f.calledByAi && !f.calledByStaff).length,
      queued: fs.filter((f) => f.aiQueued).length,
    };
    const state = b.state;
    // พื้นที่: ตัวอ่านของแท็บใบขอ › ที่ทีมพิมพ์ในใบ/ที่อยู่ของใบ (ตัวกรองกล่องงาน)
    const place = j && (!row.province || !row.district) ? placeOf(j) : null;
    const province = row.province ?? place?.province ?? null;
    // อำเภอจากที่อยู่ของใบ ใช้ได้เมื่อจังหวัดตรงกัน (กันอำเภอของอีกจังหวัด)
    const samePlace = place && place.province === province;
    return {
      ...row,
      province,
      district: row.district ?? (samePlace ? place.district : null),
      subdistrict: row.subdistrict ?? (samePlace ? place.subdistrict : null),
      siteName: row.siteName ?? text(j?.work_site_name),
      released: signals.released,
      applications: counts.apps,
      recruiter: row.recruiter ?? text(j?.recruiter_name),
      // ชนิดใบ (ล่วงหน้า/ฉุกเฉิน/ย้อนหลัง) — ใบเปิด = เกณฑ์ของใบ (`computeJobUrgency`) · ใบที่จบแล้ว = วันคีย์/วันที่ต้องการจากสมุดใบขอ
      // (เจ้าของ 19 พ.ย. 2569 ภาพรวมก้อนใบขอ "แยกล่วงหน้าออกมาด้วย" · Filter เลือกหลายอันได้)
      leadKind: j ? computeJobUrgency(j).kind : ledgerOf(id) ? requestLeadKindFromYmd(ledgerOf(id)!.keyYmd, ledgerOf(id)!.needYmd) : null,
      // คนที่ AI ได้คำตอบว่าสนใจ / ลงวันนัดแล้ว — ตัวนับเดียวกับ `countsOf` (aiYes · appointed) ⇒ กดเลขแล้วเห็นชื่อชุดเดียวกัน
      aiYesIds: fs.filter((f) => f.calledByAi && aiResultOf(f) === 'yes').map((f) => f.id ?? '').filter(Boolean),
      apptIds: fs.filter((f) => f.appointmentAt).map((f) => f.id ?? '').filter(Boolean),
      ageDays: state === 'open' && j ? getJobRequestAgeDays(j) : null,
      bu: b.online.bu,
      screener: text(j?.screener_name),
      signals,
      reason: stuckReasonOf(signals),
      releasedAt: rel ? rel.firstAt : null,
      releasedBy: rel ? rel.by : null,
      // ผู้สมัครแต่ละคนอยู่สถานะไหน (เจ้าของ 17 พ.ย. 2569 "ใบที่มีชื่อปิดไม่ได้เพราะติดที่ไหน") — เฉพาะใบที่ยังเปิด
      ...(state === 'open' && fs.length ? { people: personStagesOf(fs, new Date()) } : {}),
      // ยังต้องหาคน / เริ่มงานแล้ว — ตัวแบ่งเดียวกับหัวหน้าโพสต์ประกาศ (ใบที่ไม่มีงานในระบบ = ยังต้องหาคน)
      sourcing: j ? openJobBoxOf(j) === 'sourcing' : true,
      state,
      inRange: b.inRange,
      ...(flow ? { flow } : {}),
    } satisfies StuckRequest;
  });
}

/** สถานะทำงานของใบที่ยังเปิดทั้งระบบ — ตัวจดสถานะรายวัน (193) · ชุดเดียวกับที่ก้อนใบขอแบ่งสถานะ (`workStatusOfRemaining`) */
export async function loadOpenWorkStatusesAll(): Promise<RequestStatusRow[]> {
  const jobs = (await readUnitRequestListThroughCache({ limit: 500, departmentScope: { mode: 'all' } })).value as unknown as JobRequest[];
  return jobs.filter((j) => j.status === 'open').map((j) => ({ jobId: String(j.id), workStatus: resolveUnitRequestWorkStatus(j.work_status) }));
}
const monthOf = (ymd: string) => ymd.slice(0, 7);
function monthsBack(today: string, n: number): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1 - n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
}

/** ยอดต่อ (เดือน, ใบขอ) ย้อน 6 เดือน — ใบขอเข้ามา · รายชื่อที่กรอก · นัดได้ · ได้ลงงาน (แจ้งเข้า ERP หลังวันกรอก) */
async function loadMonthly(departmentScope: Scope, buSet: readonly string[] | null, today: string): Promise<StuckMonthlyRow[]> {
  const from = monthsBack(today, MONTHS_BACK - 1);
  const acc = new Map<string, StuckMonthlyRow>();
  const row = (month: string, jobId: string) => {
    const k = `${month}|${jobId}`;
    let r = acc.get(k);
    if (!r) {
      r = { month, jobId, requests: 0, apps: 0, booked: 0, informed: informs ? 0 : null };
      acc.set(k, r);
    }
    return r;
  };
  const [reqs, apps, informs] = await Promise.all([
    loadOnlineRequestRows({ from, to: today, bu: buSet, departmentScope }),
    dbQuery<{ id: string; job_id: string | null; day: string; phone: string | null; booked: boolean }>(
      `select a.id::text as id, a.job_id, to_char(timezone('Asia/Bangkok', a.created_at), 'YYYY-MM-DD') as day, a.phone_e164 as phone,
              ((${APPOINTMENT_AT_SQL}) is not null) as booked
         from ${APPS} a ${appBuJoin('a')}
        where not coalesce(a.is_lead, false)
          and not exists (select 1 from ${CANCELLATIONS} cx where cx.application_id = a.id)
          and a.created_at >= ($1::date::timestamp at time zone 'Asia/Bangkok')
          and ${buMatchSql(appBuSql('a'), '$2')}`,
      [from, buSet],
    ).then((r) => r.rows),
    loadInformDaysByPhone(ERP_INFORM_SINCE).catch((e) => {
      logError('recruit-stuck: informs', e);
      return null;
    }),
  ]);
  for (const r of reqs) row(monthOf(r.day), r.jobId ?? '').requests += 1;
  for (const a of apps) {
    const r = row(monthOf(a.day), a.job_id ?? '');
    r.apps += 1;
    if (a.booked) r.booked += 1;
    if (informs && r.informed !== null && informedByPhone(informs, phone9Of(a.phone)) === true) r.informed += 1;
  }
  return [...acc.values()].sort((a, b) => a.month.localeCompare(b.month) || a.jobId.localeCompare(b.jobId));
}

async function handler(req: AuthedReq, res: ApiRes) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    res.setHeader?.('Allow', 'GET');
    return sendError(res, 405, 'Method not allowed');
  }
  try {
    const q = req.query?.part;
    const part: StuckPart = q === 'monthly' || q === 'daily' || q === 'months' ? q : 'requests';
    const body = await buildRecruitStuck(req.user, req.query?.bu, { from: req.query?.from, to: req.query?.to }, new Date(), part);
    res.setHeader?.('Cache-Control', 'no-store');
    return res.status(200).json(body);
  } catch (e) {
    return handleApiError(res, e, 'recruit-stuck', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');

/**
 * ข้อมูลงานสำหรับ **บทผู้สมัครผ่านลิงก์** (เจ้าของ 5 ต.ค. 2569) — พื้นที่ (ตำบล อำเภอ จังหวัด) · ช่วงอายุ · รายได้ + สวัสดิการ
 *
 * 🔴 ไม่ทำให้ใบสมัครล้ม/ช้า: ใบขออ่านผ่านสำเนา (`listSiamrajUnitRequests` ตัวเดียวกับหน้า /apply) · อัตราเงินยิง ERP
 *    ทั้งหมดมีเพดานเวลา — ช้า/ล่ม = คืนเท่าที่รู้ บรรทัดที่ไม่มีข้อมูลหายจากบทเอง (ไม่พูดเลขที่ไม่รู้)
 * 🔴 ค่าที่ทีม Online ตั้งเอง (จังหวัด/อำเภอ/ตำบล · รายได้) ชนะของ ERP — เหมือนที่ผู้สมัครเห็นบนหน้า /apply
 */
import { listSiamrajUnitRequests } from './siamrajUnitRequests.js';
import { attachNotes } from '../_handlers/siamraj-unit-requests.js';
import {
  fetchJobBenefitRates,
  fetchPrequestBenefitRates,
  monthlyGuaranteedIncome,
  parseJobRef,
  requestNoFromJobRef,
  speakableBenefitLine,
} from './siamrajJobBenefits.js';
import { EMERGENCY_NO_PREFIX } from './emergencyRequests.js';
import { publicSafeAddressParts } from '../../src/lib/publicJobPrivacy.js';
import { averageBelowBase, incomeShownOf, spokenMonthlyIncome, type IncomeShown } from '../../src/lib/incomeShown.js';
import { resignedMonthlyNetAverage } from '../../src/lib/resignedIncome.js';
import { publicJobTitle } from '../../src/lib/publicJobTitle.js';
import { boardProvinceOf } from '../../src/lib/boardFilters.js';
import { UNSPECIFIED } from '../../src/lib/facetEngine.js';
import type { JobRequest, ResignedIncomeMonth } from '../../src/types/index.js';
import { speakableAgeRange, speakableWorkArea, speakableWorkTime, type ApplyScriptFacts } from './lumosCallScript.js';
import { logError, logWarn } from './logger.js';

export type ApplyJobFacts = Pick<ApplyScriptFacts, 'workArea' | 'ageRange' | 'monthlyIncome' | 'baseSalary' | 'benefitLine' | 'workSchedule' | 'baseOnly' | 'dailyWage'> & {
  /**
   * ชื่อจุดทำงานจากใบขอ (work_site_name → unit_name) — 🔴 ใบสมัครหลายใบไม่ได้เก็บชื่อหน่วยงานไว้
   * เดิม AI จึงพูดว่า "งานนี้ทำที่ หน่วยงานของเรา" (เจอในบทที่ส่งจริง 5 ต.ค. 2569)
   */
  unitName?: string | null;
  /** false = ใบขอไม่อยู่ในชุดใบเปิด (ปิดแล้ว/ไม่เจอ) — ตัวส่งเช็กว่าปิดจริงไหมแล้วบอกเหตุให้ถูก (19 ต.ค. 2569) */
  found?: boolean;
  /** ชื่อตำแหน่งสั้นแบบหน้าประกาศ (`publicJobTitle` เช่น "พนักงานขับรถ ผู้บริหาร") — แทนหัวข้อประกาศยาว ๆ (6 ต.ค. 2569) */
  positionTitle?: string | null;
  /** อ่านใบขอได้จริงไหม — false = ล้ม/เกินเวลา (แยกจาก "ใบไม่มีรายได้" · ตัวส่งใช้ตัดสินว่าไม่ส่งเพราะอะไร) */
  loaded?: boolean;
};

const DEFAULT_TIMEOUT_MS = 4000;
/** อ่านกล่องงาน (ฐานเรา) — เผื่อเวลาหลัง ERP ไม่ทัน */
const BOX_TIMEOUT_MS = 2000;

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

/** ฐานเงินเดือนที่ทีมตั้งเอง (บรรทัด "ฐานเงินเดือน" ในรายการรายได้ · ต่อเดือนเท่านั้น) — ชนะของ ERP เหมือนการ์ด (`jobIncomeLine`) */
function manualMonthlyBase(job: Record<string, unknown>): number | null {
  const display = job.income_display as { period?: string; lines?: Array<{ label?: string; amount?: number }> } | null | undefined;
  if (!display || display.period !== 'monthly' || !Array.isArray(display.lines)) return null;
  const line = display.lines.find((l) => l?.label === 'ฐานเงินเดือน' && typeof l.amount === 'number' && l.amount > 0);
  return line ? (line.amount as number) : null;
}

/** ค่ารายได้ที่ทีมตั้งเองบนใบ (ต่อเดือน) — ตั้งแบบรายวัน = ไม่ใช้ (คนละหน่วยกับประโยค "เดือนละ") */
function manualMonthlyIncome(job: Record<string, unknown>): number | null {
  const display = job.income_display as { period?: string; total?: number } | null | undefined;
  if (display && display.period === 'monthly' && typeof display.total === 'number' && display.total > 0) {
    return display.total;
  }
  if (display) return null;
  const fo = job.field_overrides as { total_income?: number | null } | null | undefined;
  return typeof fo?.total_income === 'number' && fo.total_income > 0 ? fo.total_income : null;
}

/**
 * ค่าแรงต่อวันที่ทีมตั้งเอง (กล่องรายได้แบบรายวัน · เจ้าของ 28 ต.ค. 2569 "ถ้ามีรายวันแบบวันละเท่าไหร่ก็พูดอันนั้นไป")
 * ยอดรวมของกล่อง · ไม่มียอดรวม = บวกทุกบรรทัด · ไม่ใช่รายวัน = null
 */
export function manualDailyWage(job: Record<string, unknown>): number | null {
  const display = job.income_display as { period?: string; total?: number; lines?: Array<{ amount?: number }> } | null | undefined;
  if (!display || display.period !== 'daily') return null;
  if (typeof display.total === 'number' && display.total > 0) return display.total;
  const sum = (display.lines ?? []).reduce((n, l) => n + (typeof l?.amount === 'number' && l.amount > 0 ? l.amount : 0), 0);
  return sum > 0 ? sum : null;
}

async function loadFacts(jobId: string): Promise<ApplyJobFacts> {
  const out: ApplyJobFacts = { loaded: true };
  const items = (await listSiamrajUnitRequests({ limit: 500, mode: 'all', withEmergency: true })) as unknown as Array<Record<string, unknown>>;
  const found = items.find((j) => String(j.id ?? '') === jobId);
  if (!found) return { ...out, found: false };
  // สำเนาเป็นของกลาง — แนบค่าที่ทีมตั้งลงสำเนาของเราเอง ห้ามแตะ object ในแคช
  const job = { ...found };
  await attachNotes([job]);

  out.unitName = String(job.work_site_name ?? '').trim() || String(job.unit_name ?? '').trim() || null;
  try {
    out.positionTitle = publicJobTitle(job as unknown as JobRequest).trim() || null;
  } catch {
    out.positionTitle = null;
  }
  /**
   * 🔴 พื้นที่ไม่ตัดบรรทัดทิ้ง (เจ้าของ 6 ต.ค. 2569) — ไม่มีตำบล/อำเภอ = จังหวัด (ตัวเดียวกับตัวกรองจังหวัดบนหน้า)
   * ไม่มีจังหวัดด้วย = ตัวประกอบบทใช้ชื่อหน่วยงานแทน (`applyValues`)
   */
  const province = boardProvinceOf(job as unknown as JobRequest);
  out.workArea =
    speakableWorkArea(publicSafeAddressParts(job as never)) ||
    (province && province !== UNSPECIFIED ? speakableWorkArea({ province }) : '') ||
    null;
  /**
   * เวลาทำงาน (เจ้าของ 6 ต.ค. 2569 · Choice "เพิ่มแค่เวลาทำงาน") — ค่าที่วางจากโพสต์ (`field_overrides.work_schedule`)
   * ชนะ ERP แล้วใน `attachNotes` · หยิบแค่ช่วงวัน + ช่วงเวลา (`speakableWorkTime`) · หาไม่เจอ = บรรทัดหายเอง
   */
  out.workSchedule = speakableWorkTime(job.work_schedule as string | null | undefined) || null;
  out.ageRange =
    speakableAgeRange(job.age_range_min as number | null | undefined, job.age_range_max as number | null | undefined) ||
    null;

  // ทีมตั้งรายได้แบบรายวัน = พูดค่าแรงวันละ อย่างเดียว (ค่าที่ทีมตั้งชนะ ERP · ไม่พูดรายเดือนของ ERP ปนให้ขัดกัน)
  const daily = manualDailyWage(job);
  if (daily) {
    out.dailyWage = daily;
    return out;
  }
  const manual = manualMonthlyIncome(job);
  // รายได้รวม หรือ เฉลี่ย ที่ทีมเลือกทีละใบขอ — AI พูดตาม (เจ้าของ Choice 14 ต.ค. 2569 "AI ต้องตาม")
  const { shown, average } = spokenIncomeChoiceOf(job);
  /**
   * 🔴 ใบขอล่วงหน้า (siamraj-pre:) ก็มีอัตราใน ERP คนละตาราง (11 ธ.ค. 2569) — เดิมอ่านแค่ใบขอจริง
   *    ใบล่วงหน้าที่ป๊อปโชว์ "ฐานเงินเดือน 18,000" ตกด่าน "ยังไม่ตั้งรายได้" ผู้สมัคร 8 คนไม่ถูกส่ง AI 2 สัปดาห์
   *    ERP ล้ม = throw ตามเดิม (ตัวส่งบอก "อ่านไม่ทัน" ไม่ใช่ "ไม่มีรายได้")
   */
  // ใบฉุกเฉิน (`siamraj-pre:EMG-0001`) ทีมคีย์เอง ไม่มีใน ERP — ห้ามไปถาม ERP (ล่มเมื่อไรใบฉุกเฉินจะไม่ถูกส่ง AI · QA 12 ธ.ค. 2569 ข้อ 12)
  const parsed = parseJobRef(jobId);
  const ref = parsed && !parsed.no.startsWith(EMERGENCY_NO_PREFIX) ? parsed : null;
  if (ref) {
    const rates = (await (ref.prequest ? fetchPrequestBenefitRates : fetchJobBenefitRates)([ref.no])).get(ref.no) ?? [];
    if (rates.length > 0) {
      const erp = monthlyGuaranteedIncome(rates);
      /**
       * 🔴 ทีมไม่ได้ตั้งรายได้เอง = บอกแค่ฐานจาก ERP (เจ้าของ Choice 15 ต.ค. 2569) — ยอดรวมของ ERP บวกค่าเดินทาง/ค่าโทรศัพท์
       *    ต่อวัน×30 ซึ่งไม่ตรงของจริง · เลือก "เฉลี่ย" ไว้ = พูดเฉลี่ยตามเดิม · ไม่มีฐาน = ถอยไปยอดรวมเดิม
       */
      const erpOnly = manual === null || manual === undefined;
      // ฐานเงินเดือน (14 ต.ค. 2569 "เติมฐานเงินเดือนในบทโทร AI ด้วย") — ทีมตั้ง → ERP · ตัวเดียวกับการ์ด
      const base = manualMonthlyBase(job) ?? (erp.base || null);
      const useBaseOnly = erpOnly && erp.base > 0 && !(shown === 'average' && average !== null && average > 0);
      out.monthlyIncome = useBaseOnly ? erp.base : spokenMonthlyIncome(shown, manual ?? (erp.total || null), average, base);
      if (useBaseOnly) out.baseOnly = true;
      out.baseSalary = base;
      out.benefitLine = speakableBenefitLine(rates) || null;
      return withBaseOnlyWhenAverageBelow(out, shown, average);
    }
  }
  out.baseSalary = manualMonthlyBase(job);
  out.monthlyIncome = spokenMonthlyIncome(shown, manual, average, out.baseSalary);
  return withBaseOnlyWhenAverageBelow(out, shown, average);
}

/** เลือกเฉลี่ยแต่ต่ำกว่าฐาน (27 พ.ย. 2569 · `averageBelowBase`) = พูดแค่ฐาน ไม่พูด "รายได้ประมาณ…" */
function withBaseOnlyWhenAverageBelow(out: ApplyJobFacts, shown: IncomeShown, average: number | null): ApplyJobFacts {
  if (shown !== 'average' || !averageBelowBase(average, out.baseSalary)) return out;
  out.monthlyIncome = out.baseSalary ?? null;
  out.baseOnly = true;
  return out;
}

/** ตัวเลือกรายได้ของใบขอ + รายได้เฉลี่ย (สูตรเดียวกับการ์ด `resignedMonthlyNetAverage`) — job ต้องแนบ notes แล้ว */
function spokenIncomeChoiceOf(job: Record<string, unknown>): { shown: IncomeShown; average: number | null } {
  const shown = incomeShownOf(job.field_overrides as { income_shown?: string | null } | null | undefined);
  const average =
    shown === 'average'
      ? (resignedMonthlyNetAverage(
          job.resigned_income_3m as ResignedIncomeMonth[] | null | undefined,
          (job.lastWorkingDay as string | null | undefined) ?? null,
        )?.amount ?? null)
      : null;
  return { shown, average };
}

/**
 * ใบขอที่ทีมเลือก "รายได้เฉลี่ย" → เลขเฉลี่ยที่ AI ต้องพูด (คีย์ = job ref) · ใบอื่นไม่อยู่ใน map (พูดรายได้รวมตามเดิม)
 * ใช้กับเส้นเติมรายได้ตอนยิง (`lumosPayloadIncome.ts` · เลน Match) — ล้ม = map ว่าง (พูดแบบเดิม)
 * `base` = ฐานที่ทีมตั้งเอง (ไม่มี = null · ตัวเติมใช้ฐาน ERP) — ตัวเติมเทียบ `averageBelowBase` (27 พ.ย. 2569)
 */
export async function loadAverageIncomeChoices(
  jobRefs: readonly string[],
): Promise<Map<string, { average: number; base: number | null }>> {
  const out = new Map<string, { average: number; base: number | null }>();
  const refs = [...new Set(jobRefs.filter(Boolean))];
  if (refs.length === 0) return out;
  // 1) อ่านตัวเลือกจากฐานเราก่อน — ไม่มีใบไหนเลือกเฉลี่ย = ไม่แตะ feed ใบขอ (ตัวยิงวิ่งทุกนาที ห้ามยิงระบบงานหลักทุกรอบ)
  const stubs: Array<Record<string, unknown>> = refs.map((ref) => ({ id: ref, request_no: requestNoFromJobRef(ref) ?? undefined }));
  await attachNotes(stubs);
  const wanted = new Set(
    stubs
      .filter((j) => incomeShownOf(j.field_overrides as { income_shown?: string | null } | null | undefined) === 'average')
      .map((j) => String(j.id)),
  );
  if (wanted.size === 0) return out;
  // 2) เฉพาะใบที่เลือกเฉลี่ย — หยิบสลิปคนเก่าจากสำเนาใบขอ (ตัวเดียวกับหน้า /apply)
  const items = (await listSiamrajUnitRequests({ limit: 500, mode: 'all', withEmergency: true })) as unknown as Array<Record<string, unknown>>;
  const jobs = items.filter((j) => wanted.has(String(j.id ?? ''))).map((j) => ({ ...j }));
  if (jobs.length === 0) return out;
  await attachNotes(jobs);
  for (const job of jobs) {
    const { shown, average } = spokenIncomeChoiceOf(job);
    if (shown === 'average' && average !== null && average > 0) out.set(String(job.id), { average, base: manualMonthlyBase(job) });
  }
  return out;
}

/**
 * ข้อมูลจาก **กล่องงานอย่างเดียว** (ค่าที่ทีม Online ตั้งในป๊อปประกาศ · ฐานเราเอง ไม่ยิง ERP)
 * 🔴 เจ้าของ 9 ต.ค. 2569: *"erp ไม่ตอบสนอง ทำไมมันไม่แนบตามกล่องอะ ในเมื่อฉันใช้กล่องงานเป็น script"*
 * เดิม ERP ช้าเกิน 4 วิ = ไม่ส่ง AI ทั้งที่รายได้ตั้งไว้ในกล่องแล้ว ⇒ ERP ไม่ทัน ให้ใช้ค่าจากกล่อง
 * มีรายได้ในกล่อง (ต่อเดือน) เท่านั้นถึงนับว่าใช้ได้ — ไม่มี = คืน null (ตัวส่งบอกเหตุ "อ่านไม่ทัน" ตามเดิม)
 * บรรทัดที่ต้องใช้ ERP (สวัสดิการจากอัตราเงิน · ชื่อจุดทำงาน · ชื่อตำแหน่ง) หายจากบทเอง ไม่พูดเลขที่ไม่รู้
 */
async function loadBoxFacts(jobId: string): Promise<ApplyJobFacts | null> {
  const job: Record<string, unknown> = { id: jobId, request_no: requestNoFromJobRef(jobId) ?? undefined };
  await attachNotes([job]);
  const income = manualMonthlyIncome(job);
  const daily = manualDailyWage(job);
  if (!income && !daily) return null;
  const province = String(job.override_province ?? '').trim();
  return {
    loaded: true,
    monthlyIncome: daily ? null : income,
    baseSalary: daily ? null : manualMonthlyBase(job),
    dailyWage: daily,
    workArea: speakableWorkArea(publicSafeAddressParts(job as never)) || (province ? speakableWorkArea({ province }) : '') || null,
    workSchedule: speakableWorkTime(job.work_schedule as string | null | undefined) || null,
    ageRange:
      speakableAgeRange(job.age_range_min as number | null | undefined, job.age_range_max as number | null | undefined) || null,
  };
}

/** ข้อมูลงานของบทผู้สมัครผ่านลิงก์ — ล้ม/เกินเวลา = ใช้ค่าจากกล่องงาน (ถ้ามีรายได้) · ไม่มีเลย = `{}` */
export async function loadApplyScriptFacts(jobId: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ApplyJobFacts> {
  // อ่านกล่องงานไปพร้อมกัน (ฐานเรา เร็ว) — ERP ไม่ทันจะได้ไม่ต้องรอเพิ่ม
  const box = loadBoxFacts(jobId).catch((e) => {
    logError('apply-script.facts.box_failed', e, { jobId });
    return null;
  });
  const full = await withTimeout(
    loadFacts(jobId).catch((e) => {
      logError('apply-script.facts.failed', e, { jobId });
      return {} as ApplyJobFacts;
    }),
    timeoutMs,
    {},
  );
  if (full.loaded) return full;
  const fromBox = await withTimeout(box, BOX_TIMEOUT_MS, null);
  if (fromBox) {
    logWarn('apply-script.facts.box_only', { jobId });
    return fromBox;
  }
  return full;
}

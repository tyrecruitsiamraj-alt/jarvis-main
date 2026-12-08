import { buildIncomeDisplay } from '../../src/lib/incomeBreakdown.js';
import {
  withRbac,
  sendError,
  handleApiError,
  type ApiRes,
  type AuthedReq,
} from '../_lib/http.js';
import {
  getSiamrajDbSource,
  isSiamrajUnitRequestsEnabled,
  listSiamrajUnitRequests,
  dropClosedFromCache,
  listSiamrajThroughput,
  listSiamrajDoneEvents,
  listSiamrajUnits,
  listSiamrajClosedRequests,
  getSiamrajUnitRequestById,
} from '../_lib/siamrajUnitRequests.js';
import { ageSeconds, pinUnitRequestKey, readThroughCache } from '../_lib/unitRequestCache.js';
import { fetchJobBenefitChipsAndIncomesById } from '../_lib/siamrajJobBenefits.js';
import { getSiamrajSqlServerConfig } from '../_lib/siamrajSqlServer.js';
import { getSiamrajSqlServerRequestRateLines } from '../_lib/siamrajSqlServerRequests.js';
import { getUnitAssignmentsMap } from '../_lib/siamrajUnitAssignments.js';
import { pickByUnitRequestKeys, readUnitRequestKeys } from '../_lib/unitRequestKeys.js';
import { getUnitNotesMap } from '../_lib/siamrajUnitNotes.js';
import { getUnitWorkStatusMap } from '../_lib/siamrajUnitWorkStatus.js';
import { attachUnitSector } from '../_lib/unitSectorStore.js';
import { loadUserDepartmentScope, type DepartmentScope } from '../_lib/departmentScope.js';
import { enqueuePrecomputeJobs } from '../_lib/matchPrecomputeWorker.js';
import { logInfo, logWarn } from '../_lib/logger.js';
import { enrichJobsWithUrgency } from '@/lib/jobUrgency';
import { canSeeDrawRate, hideDrawRateOnLines, hideDrawRateOnRequests } from '../_lib/drawRateVisibility.js';
import { listPrequestThroughput } from '../_lib/siamrajPrequestThroughput.js';
import { listDashboardWorkFlow } from '../_lib/dashboardWorkFlow.js';

function getQuery(req: AuthedReq, key: string): string {
  const v = req.query?.[key];
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

/**
 * คีย์ทุกรูปที่ของชิ้นเดียวกันอาจถูกบันทึกไว้ — ใช้ตอน**อ่านกลับ**เท่านั้น
 *
 * 🔴 **ทำไมต้องหาหลายรูป** (แก้ 22 ก.ย. 2569 · เจ้าของแจ้งว่าบันทึกแล้วหาย)
 * ERP บางแถวเก็บ `request_no` เป็น**ตัวเลขล้วน** (`6907001`) แล้วเราเติม prefix
 * ให้ตอนแสดงผล (`SQ6907001`) ⇒ ใบเดียวกันมีสองชื่อ และของที่คนบันทึกไว้ก่อนวันนี้
 * ถูกเขียนด้วย `externalId` (เลขล้วน) ส่วนฝั่งอ่านหาด้วย `request_no` (มี prefix)
 * ⇒ ลงฐานครบแต่จอไม่เห็น
 *
 * หลักฐานในฐาน production: ใบเดียวกันมีทั้ง `6907001` และ `SQ6907001` อยู่จริง
 * ทั้งใน `siamraj_unit_notes` และ `siamraj_unit_assignments`
 *
 * ⚠️ ตัวเขียนใช้คีย์เดียว (`request_no` ก่อน — ดู `unitRequestNoteKey`)
 * ตัวนี้มีไว้กู้ของเก่าที่เขียนไว้แล้วเท่านั้น ห้ามเอาไปใช้ตอนเขียน
 */
// 🔴 ใบขอล่วงหน้ามีคีย์เดียว ห้ามถอยไปเลขเปล่า (23 ก.ย. 2569 · ของเก่าย้ายคีย์ไปแล้ว — ดู 09-editing-map.md)
// ตัวอ่านคีย์ย้ายไป `api/_lib/unitRequestKeys.ts` (26 พ.ย. 2569) — ตัวคิดผลจับคู่ใช้กติกาเดียวกัน
const readKeysOf = readUnitRequestKeys;
const pickByKeys = pickByUnitRequestKeys;

/**
 * แปะผู้รับผิดชอบ (สรรหา/คัดสรร) จาก PostgreSQL ลงในใบขอที่อ่านมาจาก Siamraj (read-only)
 * เป็นข้อมูลเสริม — ถ้าดึงจาก PG ไม่ได้ ปล่อยผ่านโดยไม่ทำให้ feed ล่ม
 */
export async function attachAssignments(items: unknown[]): Promise<void> {
  const list = items as Array<Record<string, unknown>>;
  try {
    const keys = [...new Set(list.flatMap(readKeysOf))];
    if (keys.length === 0) return;
    const map = await getUnitAssignmentsMap(keys);
    if (map.size === 0) return;
    for (const it of list) {
      const a = pickByKeys(map, readKeysOf(it));
      if (!a) continue;
      it.recruiter_name = a.recruiter_name;
      it.screener_name = a.screener_name;
      it.opl_name = a.opl_name;
      // 🔴 ทีม online (097) เคยตกหล่นตรงนี้ — บันทึกลงฐานได้แต่อ่านกลับเป็น null เสมอ
      // (เจอ 18 ส.ค. 2569 ตอนต่อช่องผู้รับผิดชอบทีม online บนหน้ากล่องงาน)
      it.online_name = a.online_name;
    }
  } catch (e) {
    /**
     * ผู้รับผิดชอบเป็นข้อมูลเสริม — ไม่ทำให้ feed หลักล่ม
     * 🔴 **แต่ต้อง log** (แก้ 22 ก.ย. 2569) — ของเดิมกลืนเงียบ ⇒ เวลา PG อ่านไม่ได้
     * ค่าที่คนบันทึกไว้จะหายจากจอโดยไม่มีใครรู้ว่าเพราะอะไร แยกไม่ออกจาก "ไม่ได้บันทึก"
     */
    logWarn('siamraj.attachAssignments.failed', {
      message: e instanceof Error ? e.message : String(e),
      items: list.length,
    });
  }
}

export async function attachNotes(items: unknown[]): Promise<void> {
  const list = items as Array<Record<string, unknown>>;
  try {
    const keys = [...new Set(list.flatMap(readKeysOf))];
    if (keys.length === 0) return;
    const map = await getUnitNotesMap(keys);
    if (map.size === 0) return;
    for (const it of list) {
      const n = pickByKeys(map, readKeysOf(it));
      if (!n) continue;
      it.list_note = n.note;
      it.send_replacement = n.send_replacement ?? null;
      it.replacement_spare = n.replacement_spare === true;
      it.parser_override_text = n.parser_override_text ?? null;
      // apply field overrides ที่ผู้ใช้แก้เอง (persist) ทับค่าจาก ERP
      const fo = n.field_overrides;
      if (fo) {
        /**
         * เกณฑ์ความเร่งเฉพาะใบ (10 ก.ย. 2569) — แนบดิบ ๆ ให้หน้าเว็บ
         * ฝั่งหน้าเว็บ resolve เองที่ `jobLeadRules(job)` (ไม่ได้ตั้ง = ค่ากลาง)
         * 🔴 ต้องแนบ**ทุกเส้นที่ส่งใบขอออกมา** ไม่งั้นหน้าหนึ่งวัดด้วยเกณฑ์ใบ อีกหน้าวัดด้วย
         * ค่ากลาง แล้วเลขสองหน้าไม่ตรงกันโดยไม่มีใครรู้
         */
        if (fo.lead_rules) it.lead_rules = fo.lead_rules;
        /**
         * ค่าที่ใบขอเขียนไว้ก่อนทับ (6 ต.ค. 2569 ป๊อปประกาศหน้าเดียว) — ปุ่ม "ใบขอ" ข้างกล่องอายุ/วันเวลาทำงาน
         * ต้องโชว์ของ ERP แม้ทีม Online แก้ทับไปแล้ว (แบบเดียวกับ `erp_gender_requirement`)
         */
        if (fo.age_min !== undefined || fo.age_max !== undefined) {
          it.erp_age_range_min = it.age_range_min ?? null;
          it.erp_age_range_max = it.age_range_max ?? null;
        }
        if (fo.age_min !== undefined) it.age_range_min = fo.age_min;
        if (fo.age_max !== undefined) it.age_range_max = fo.age_max;
        if (fo.gender !== undefined && fo.gender !== null) {
          /**
           * 🔴 เก็บค่าที่ใบขอเขียนไว้ก่อนทับ (26 ก.ย. 2569) — ป๊อปไล่งานต้องโชว์
           * "ใบขอเขียนว่า … → ทีม Online เลือก …" (เจ้าของ: ใบขออาจมาไม่ถูกแต่แรก
           * ทีม Online ต้องเห็นทั้งของเดิมและของที่ตัวเองแก้) · ไม่แตะช่องอื่น
           */
          it.erp_gender_requirement = it.gender_requirement ?? null;
          it.gender_requirement = fo.gender;
        }
        if (fo.branches !== undefined) it.branch_override = fo.branches;
        /**
         * ที่อยู่/รายได้/สวัสดิการที่เจ้าหน้าที่แก้เองจากกล่องงาน (17 ส.ค. 2569)
         * ⚠️ ทับเฉพาะเมื่อ**ตั้งค่าไว้จริง** (ไม่ใช่ null) — null แปลว่า "ใช้ค่า ERP"
         * ต่างจาก age/gender ข้างบนที่ null = ล้างค่าโดยตั้งใจ (พฤติกรรมเดิม ห้ามเปลี่ยน)
         */
        if (fo.province) it.override_province = fo.province;
        if (fo.district) it.override_district = fo.district;
        if (fo.subdistrict) it.override_subdistrict = fo.subdistrict;
        if (fo.total_income != null) {
          // ค่า ERP ไว้ให้ตัวจับคู่ตัดสิน "ขาดรายได้" (`matchBlockersOf` · 25 พ.ย. 2569 ERP เท่านั้น)
          it.erp_total_income = it.total_income ?? null;
          it.total_income = fo.total_income;
        }
        if (fo.benefits && fo.benefits.length > 0) it.extra_benefits = fo.benefits;
        // วันเวลาทำงาน + คุณสมบัติที่ตั้งเอง (6 ต.ค. 2569 · วางข้อความโพสต์) — null = ใช้ค่า ERP / ไม่มี
        if (fo.work_schedule) {
          it.erp_work_schedule = it.work_schedule ?? null;
          it.work_schedule = fo.work_schedule;
        }
        // รายละเอียดงาน/คุณสมบัติ: ค่าตั้งต้น = ERP (3 พ.ย. 2569 erpJobText.ts) · ทีมแก้แล้วทับ · เก็บของ ERP ไว้ให้ป๊อปโชว์คู่
        if (fo.requirements && fo.requirements.length > 0) {
          it.erp_requirements = it.requirements ?? null;
          it.requirements = fo.requirements;
        }
        if (fo.job_details && fo.job_details.length > 0) {
          it.erp_job_details = it.job_details ?? null;
          it.job_details = fo.job_details;
        }
        // ข้อความประกาศที่แก้ใน Autopost (28 ต.ค. 2569) — ขึ้นหน้าสมัคร (ตัดบรรทัดลิงก์ที่ชั้นสาธารณะ)
        if (fo.post_caption) it.public_post_text = fo.post_caption;
        // ข้อความโพสต์ที่แก้ (8 ธ.ค. 2569) — แยกจากการ์ดผู้สมัคร · null = กลับไปใช้ข้อความร่าง (ส่ง null ให้จอรู้ว่าไม่ใช่ใบเก่า)
        if ('post_text' in fo) it.post_text_edited = fo.post_text ?? null;
        /**
         * รายได้แบบแยกส่วนที่ตั้งเอง (20 ส.ค. 2569) — แนบเป็น income_display
         * ผ่าน buildIncomeDisplay ให้เลข balance แล้ว (บรรทัด "อื่น ๆ" ถูกเติมที่นี่)
         * ป๊อปกล่องงานจะได้เห็นเหมือนที่ผู้สมัครเห็นเป๊ะ
         */
        if (fo.income) {
          const display = buildIncomeDisplay(fo.income);
          if (display) it.income_display = display;
        }
        it.field_overrides = fo;
      }
    }
  } catch (e) {
    /* หมายเหตุเป็นข้อมูลเสริม — แต่ต้อง log เหตุผลเดียวกับ attachAssignments */
    logWarn('siamraj.attachNotes.failed', {
      message: e instanceof Error ? e.message : String(e),
      items: list.length,
    });
  }
}

export async function attachWorkStatus(items: unknown[]): Promise<void> {
  const list = items as Array<Record<string, unknown>>;
  try {
    const keys = [...new Set(list.flatMap(readKeysOf))];
    if (keys.length === 0) return;
    const map = await getUnitWorkStatusMap(keys);
    if (map.size === 0) return;
    for (const it of list) {
      const w = pickByKeys(map, readKeysOf(it));
      if (!w) continue;
      it.work_status = w.status;
      it.work_person_first_name = w.person_first_name;
      it.work_person_last_name = w.person_last_name;
      it.work_status_date = w.status_date;
      it.work_persons = w.persons;
      it.work_held_persons = w.held_persons;
    }
  } catch (e) {
    /* สถานะทำงานเป็นข้อมูลเสริม — แต่ต้อง log เหตุผลเดียวกับ attachAssignments */
    logWarn('siamraj.attachWorkStatus.failed', {
      message: e instanceof Error ? e.message : String(e),
      items: list.length,
    });
  }
}

/**
 * แนบสวัสดิการจากอัตราจริงใน ERP ให้ใบขอ — ชุดเดียวกับที่หน้าประกาศสาธารณะโชว์
 * 🔴 คีย์ด้วย **id เต็ม** (`siamraj-sql:` / `siamraj-pre:`) ไม่ใช่เลขที่ใบเปล่า —
 * เลขที่ใบของใบปกติกับใบล่วงหน้าซ้ำกันจริง 23 ใบ (บทเรียนเดียวกับฝั่งสาธารณะ)
 */
async function attachErpBenefits(items: Array<Record<string, unknown>>): Promise<void> {
  const ids = items.map((it) => String(it.id || '')).filter(Boolean);
  if (ids.length === 0) return;
  // ถาม ERP ครั้งเดียว ได้ทั้งชิปสวัสดิการและรายได้ต่อเดือน (2 ต.ค. 2569)
  const { chips, incomes } = await fetchJobBenefitChipsAndIncomesById(ids);
  if (chips.size === 0 && incomes.size === 0) return;
  for (const it of items) {
    const key = String(it.id || '');
    const found = chips.get(key);
    if (found && found.length > 0) it.benefits = found;
    /**
     * รายได้ต่อเดือนจากอัตรา ERP — **ตัวเดียวกับหน้าสาธารณะ** (`api/_handlers/public/jobs.ts` · `fetchMonthlyIncomesById`)
     * 🔴 เดิม feed นี้ไม่มี ⇒ กล่องงานเห็นแค่เลขดิบไม่รู้หน่วย ทั้งที่คนนอกเห็น "บาท/เดือน" — ชิป "ขาดรายได้" เตือนผิด 225 ใบ (วัด 2 ต.ค. 2569)
     * ⚠️ ไม่ทับ `total_income` (ฟิลด์เดิมมีคนใช้ทั้งระบบ) · ของที่ทีม Online ตั้งเอง (income_display / total_income ใน field_overrides)
     *    ชนะที่ฝั่งจอ (`publicIncomeOf`) — ที่นี่แนบของ ERP อย่างเดียว เพราะ `attachNotes` วิ่งขนานกัน
     */
    const income = incomes.get(key);
    if (income) {
      it.monthly_income = income.total;
      it.monthly_income_base = income.base;
      it.monthly_income_items = income.items;
    }
  }
}

/**
 * ═══ ใบขอชุดเต็มพร้อมของแนบ อ่านผ่านสำเนาชั้นนอก — **ที่เดียว** ═══
 *
 * 🔴 เส้นนี้ช้าที่สุดของระบบ — วัดจริง 10 วิตอนเร็ว ตาย 60 วิตอนช้า และตาย 4 ใน 6 ครั้ง
 * ⇒ อ่านผ่านสำเนาอายุสั้น · `fresh` = ข้ามสำเนาไปถามสด (ปุ่มรีเฟรชบนจอ)
 * ⚠️ ถามใหม่ไม่ได้แต่มีสำเนาเก่า = ส่งของเก่าไปพร้อมบอกอายุ · ไม่มีสำเนาเลย = พังให้เห็น
 * (รายละเอียดกติกาอยู่หัวไฟล์ `unitRequestCache.ts`)
 *
 * แยกออกมาจากตัว handler 5 ก.ย. 2569 (Wave 3.1) เพื่อให้ **ตัวอุ่นสำเนาตอนบูต**
 * เดินเส้นเดียวกันเป๊ะ — คีย์สำเนา, ของแนบ และลำดับต้องเหมือนกัน ไม่งั้นอุ่นแล้วไม่ตรงคีย์
 * ⚠️ ห้ามแตะรูปข้อมูล/นิยามตัวเลขใด ๆ ในนี้ — ย้ายโค้ดมาเฉย ๆ
 */
export function readUnitRequestListThroughCache(opts: {
  limit: number;
  mode?: string;
  departmentScope: DepartmentScope;
  fresh?: boolean;
  /** อุ่นคีย์นี้ต่อตลอดเวลาทำงานแม้ไม่มีคนอ่าน (`pinUnitRequestKey` · 28 ต.ค. 2569) */
  pin?: boolean;
}) {
  const { limit, mode, departmentScope, fresh } = opts;
  const cacheKey = JSON.stringify(['list', limit, mode ?? '', departmentScope ?? null]);
  if (opts.pin) pinUnitRequestKey(cacheKey);
  // ชั้นนอกก็ตัดใบที่เพิ่งปิดใน ERP ออกทุกครั้งที่ตอบ (เจ้าของ 19 ต.ค. 2569 "ถ้าปิดก็คือปิด" — `dropClosedFromCache`)
  return readThroughCache(
    cacheKey,
    async () => {
      // 🔴 ส่ง `fresh` ต่อลงไปด้วย — สำเนาอยู่ **สองชั้น** แล้ว (ชั้นนี้ + ในตัว
      // `listSiamrajUnitRequests`) ถ้าไม่ส่งต่อ ปุ่มรีเฟรชจะข้ามได้แค่ชั้นนอก
      // แล้วได้ของเก่ากลับมาเหมือนเดิม (5 ก.ย. 2569)
      const rows = await listSiamrajUnitRequests({ limit, mode, departmentScope, fresh });
      await Promise.all([
        attachAssignments(rows),
        attachNotes(rows),
        attachWorkStatus(rows),
        // ราชการ/เอกชนของจริง — `job_category` ที่ feed ส่งมาเป็นค่าโครงสร้าง เชื่อไม่ได้
        attachUnitSector(rows),
        /**
         * 🔴 สวัสดิการจากอัตราจริงใน ERP (31 ส.ค. 2569)
         *
         * เดิมเส้นนี้ **ไม่เคยแนบมาเลย** มีแต่ฝั่งหน้าสาธารณะ ⇒ ป๊อปกล่องงานที่ให้
         * ติ๊กเลือกสวัสดิการเห็น 0 รายการทุกใบ ทั้งที่ของจริงมีครบ 100% ของประกาศ
         * (วัดแล้ว: 117/117 ใบมีสวัสดิการ เฉลี่ยใบละ 3-4 รายการ)
         *
         * ⚠️ error-safe อยู่แล้วที่ `fetchJobBenefitChipsById` — ERP ล่มก็แค่ไม่มีชิป
         * และอยู่ใต้สำเนาอายุสั้นแล้ว จึงยิงอย่างมาก 1 ครั้งต่อ 90 วินาที
         */
        attachErpBenefits(rows),
      ]);
      return rows;
    },
    { fresh },
  ).then(async (outcome) => ({ ...outcome, value: await dropClosedFromCache(outcome) }));
}

/**
 * ═══ อุ่นสำเนาใบขอตอนบูต — คนแรกของวันไม่ต้องจ่ายค่ารอแทนคนทั้งออฟฟิศ ═══
 *
 * Wave 3.1 ของ `docs/plan-quality-100-2569-09-05.md` (5 ก.ย. 2569)
 * วัดจริงก่อนแก้ (สำเนาเย็น): `/api/siamraj/unit-requests?limit=500` = **4.4 วินาที**
 *
 * 🔴 ใช้เฉพาะ **เซิร์ฟเวอร์ที่อยู่ยาว** (`npm run api:local` / on-prem) —
 * บน Vercel serverless คอนเทนเนอร์ตื่นมาตอบไม่กี่ request ก็หลับ การอุ่นตอนบูตจะกลายเป็น
 * งานเพิ่มให้ทุก cold start แทนที่จะช่วย (ตัว stale-while-revalidate ใน `unitRequestCache`
 * คือทางที่ได้ผลกับทั้งสองแบบ)
 *
 * 🔴 **ห้ามบล็อกการเปิดรับ request** — fire-and-forget · ล้มก็แค่กลับไปเป็นพฤติกรรมเดิม
 * ⚠️ อุ่นได้เฉพาะ scope กลาง (`{ mode: 'all' }` limit 500) = ของ admin และเส้นที่ไม่ผูก BU
 * คนที่ล็อก BU เดี่ยวยังต้องโหลดของตัวเองรอบแรก (คีย์สำเนาคนละตัว) — ตั้งใจให้เป็นแบบนั้น
 * เพราะอุ่นทุก BU = ยิงระบบงานหลัก 5 รอบตอนบูตโดยยังไม่มีใครขอ
 */
export function warmUnitRequestListCache(): void {
  if (!isSiamrajUnitRequestsEnabled()) return;
  const started = Date.now();
  void readUnitRequestListThroughCache({ limit: 500, departmentScope: { mode: 'all' }, pin: true })
    .then((outcome) => {
      logInfo('siamrajUnitRequests.warmed', {
        ms: Date.now() - started,
        count: Array.isArray(outcome.value) ? outcome.value.length : null,
        source: outcome.source,
      });
    })
    .catch((e: unknown) => {
      logWarn('siamrajUnitRequests.warmFailed', {
        ms: Date.now() - started,
        message: e instanceof Error ? e.message : String(e),
      });
    });
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate');
    }

    if (method === 'GET' && getQuery(req, 'meta') === '1') {
      // ⚠ ห้ามคืนรายละเอียด infra (host/IP ของ DB, ชื่อ database, schema) ให้ client —
      // เป็นข้อมูล reconnaissance ให้ผู้โจมตี และ frontend ไม่ได้ใช้ค่าพวกนี้เลย
      // คืนแค่ "ต่อ SQL Server ได้ไหม" เป็น boolean พอ
      return res.status(200).json({
        enabled: isSiamrajUnitRequestsEnabled(),
        dbSource: getSiamrajDbSource(),
        sqlServerConfigured: !!getSiamrajSqlServerConfig(),
        postgresFallback: false,
        readOnly: true,
        mode: process.env.SIAMRAJ_UNIT_REQUESTS_MODE || 'staffing_queue',
      });
    }

    if (method !== 'GET') {
      return sendError(res, 405, 'Method not allowed', 'Read-only feed from Siamraj');
    }

    if (!isSiamrajUnitRequestsEnabled()) {
      return sendError(
        res,
        503,
        'Service unavailable',
        'ตั้งค่า SIAMRAJ_SCHEMA / SO_OPERATION_SCHEMA หรือ DB_HOST+DB_USER+DB_NAME บนเซิร์ฟเวอร์ก่อน',
      );
    }

    const departmentScope = await loadUserDepartmentScope(req.user);

    const id = getQuery(req, 'id');
    if (id) {
      // หน้ารายละเอียดต้องเปิดใบที่ปิด/ยกเลิกแล้วได้ (drill-down บน Dashboard ชี้มาที่ใบพวกนี้)
      const item = await getSiamrajUnitRequestById(id, departmentScope, { includeClosed: true });
      if (!item) return sendError(res, 404, 'Not found', 'ไม่พบใบขอ');
      await attachAssignments([item]);
      await attachNotes([item]);
      await attachWorkStatus([item]);
      await attachUnitSector([item]);
      /**
       * 🔴 สวัสดิการ + รายได้ต่อเดือนจากอัตรา ERP — ตัวเดียวกับ feed รายการ/หน้า /apply (6 ต.ค. 2569)
       * เดิมเส้นใบเดียวไม่แนบ ⇒ ตัวอย่าง "ผู้สมัครจะเห็นแบบนี้" ในป๊อปโพสต์ประกาศขาด เบี้ยขยัน/ค่าเดินทาง/ค่าโทรศัพท์
       * ทั้งที่หน้า /apply กับการ์ดหน้ารวมมีครบ (เจ้าของถาม "เห็นภาพเดียวกันยัง") · ล้ม = ไม่มีชิป ห้ามทำหน้าล่ม
       */
      try {
        await attachErpBenefits([item as unknown as Record<string, unknown>]);
      } catch {
        /* ข้อมูลเสริม */
      }
      /**
       * บรรทัดอัตราของใบขอ (อัตราจ่าย/อัตราเบิก) — **เฉพาะหน้ารายละเอียด**
       * ใบละ ~15 บรรทัด ⇒ ใส่ใน feed รายการจะพองขึ้น 15 เท่าโดยไม่มีใครใช้
       * อ่านไม่ได้ = ลิสต์ว่าง (ข้อมูลเสริม ห้ามทำหน้าล่ม)
       */
      const rateLines = await getSiamrajSqlServerRequestRateLines(
        String((item as { request_no?: string }).request_no || ''),
      );
      /**
       * 🔴 **ห้ามให้เบราว์เซอร์เก็บคำตอบนี้** (แก้ 22 ก.ย. 2569)
       *
       * เส้นนี้เป็นเส้นเดียวของไฟล์ที่ **ไม่เคยตั้ง `Cache-Control`** (เส้น `?meta=1`
       * และ `?units=1` ตั้งไว้ตั้งแต่แรก) ⇒ เบราว์เซอร์ heuristic-cache ได้เอง
       * ⇒ บันทึกหมายเหตุ/ผู้รับผิดชอบเสร็จ กลับมาเปิดใบเดิมแล้วได้คำตอบเก่า
       * = "บันทึกแล้วหาย" ทั้งที่ของลงฐานครบ
       *
       * ⚠️ ฝั่งเรียกก็ไม่ได้ส่ง `cache: 'no-store'` ต่างจากตัวอื่นในไฟล์เดียวกัน
       * (`src/lib/siamrajUnitRequestsApi.ts` → `fetchSiamrajUnitRequest`) — แก้ทั้งสองฝั่ง
       */
      res.setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate');
      // อัตราเบิกเห็นเฉพาะ supervisor ขึ้นไป (17 ต.ค. 2569) — ตัดที่นี่ ไม่ใช่ซ่อนบนจอ
      const seeDraw = canSeeDrawRate(req.user.role);
      const [shown] = seeDraw ? [item] : hideDrawRateOnRequests([item]);
      return res.status(200).json({ ...(shown as object), rate_lines: seeDraw ? rateLines : hideDrawRateOnLines(rateLines) });
    }

    /**
     * `?units=1` — รายชื่อหน่วยงานทั้งชุด (read-only) สำหรับกล่องเลือกหน่วยงานหน้า Follow
     * เจ้าของแจ้ง 18 ส.ค. 2569 ว่ากล่องเดิม "ขึ้นไม่ครบ" เพราะยุบมาจากใบขอที่ยังเปิด
     * เท่านั้น (152 หน่วยงาน) · ชุดนี้เอาทุกหน่วยงานที่มีใบขอตั้งแต่ปี 2567 (~1,054)
     * ⚠️ ผูก department scope เหมือนเส้นใบขอ — ห้ามให้คน BU หนึ่งเห็นชื่อลูกค้าของ BU อื่น
     * ⚠️ ไม่เพิ่ม route ใหม่ (โหมดบนเส้นเดิม) — แพตเทิร์นเดียวกับ ?throughput=1 / ?closed=1
     */
    if (getQuery(req, 'units') === '1') {
      const sinceYear = Number(getQuery(req, 'since') || '2024');
      const units = await listSiamrajUnits({
        sinceYear: Number.isFinite(sinceYear) ? sinceYear : 2024,
        departmentScope,
      });
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(200).json({ items: units, total: units.length });
    }

    if (getQuery(req, 'throughput') === '1') {
      const from = getQuery(req, 'from');
      const to = getQuery(req, 'to');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return sendError(res, 400, 'Bad request', 'ต้องระบุ from และ to เป็น YYYY-MM-DD');
      }
      // ใบขอชั่วคราวนับรวมเหมือนหน้าหลัก (เจ้าของ 11 พ.ย. 2569) — อ่านไม่ได้ = ล้มทั้งเส้น (ห้ามโชว์เลขขาดเงียบ ๆ)
      const [erp, pre] = await Promise.all([
        listSiamrajThroughput({ from, to, departmentScope }),
        getSiamrajDbSource() === 'sqlserver' ? listPrequestThroughput({ from, to, departmentScope }) : Promise.resolve([]),
      ]);
      return res.status(200).json([...erp, ...pre]);
    }

    /**
     * ปิดแล้ว/ยกเลิก ตามวันเหตุการณ์ + ยอดแจ้งเข้า (เจ้าของ 30 พ.ย. 2569 — กล่อง "ปิดแล้ว"/"ยกเลิก" ของสถานะทำงาน)
     * ชั้นคู่ขนาน: เส้น `throughput=1` (cohort ตามวันที่ต้องการคน) ไม่เปลี่ยน
     */
    if (getQuery(req, 'done') === '1') {
      const from = getQuery(req, 'from');
      const to = getQuery(req, 'to');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return sendError(res, 400, 'Bad request', 'ต้องระบุ from และ to เป็น YYYY-MM-DD');
      }
      return res.status(200).json(await listSiamrajDoneEvents({ from, to, departmentScope }));
    }

    // สถานะทำงานของ Dashboard แบบสมการเดียว (30 พ.ย. 2569) — แถวรายใบจากสมุดใบขอชุดเดียวกับหน้าหลัก
    if (getQuery(req, 'flow') === '1') {
      const from = getQuery(req, 'from');
      const to = getQuery(req, 'to');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return sendError(res, 400, 'Bad request', 'ต้องระบุ from และ to เป็น YYYY-MM-DD');
      }
      if (getSiamrajDbSource() !== 'sqlserver') return res.status(200).json({ rows: [] });
      return res.status(200).json(await listDashboardWorkFlow({ from, to, departmentScope }));
    }

    if (getQuery(req, 'closed') === '1') {
      const from = getQuery(req, 'from');
      const to = getQuery(req, 'to');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return sendError(res, 400, 'Bad request', 'ต้องระบุ from และ to เป็น YYYY-MM-DD');
      }
      // `limit` (ไม่บังคับ) — Dashboard โหมดทั้งหมดขอครบทุกใบ (29 ต.ค. 2569) · ค่าผิด = ค่าเริ่ม
      const rawLimit = Number(getQuery(req, 'limit'));
      const closedLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : undefined;
      const items = await listSiamrajClosedRequests({ from, to, departmentScope, limit: closedLimit });
      // แนบชื่อผู้รับผิดชอบเหมือนเส้นใบเปิด — ไม่งั้น "ปิดแล้ว" ต่อคนใน
      // ภาระงานตามผู้รับผิดชอบ (buildRecruiterOverview) จะเป็น 0 เพราะยอดไปกองที่ "ยังไม่มอบหมาย"
      await attachAssignments(items);
      await attachUnitSector(items);
      return res.status(200).json(canSeeDrawRate(req.user.role) ? items : hideDrawRateOnRequests(items));
    }

    const limit = Number(getQuery(req, 'limit') || '200');
    const mode = getQuery(req, 'mode');
    /**
     * 🔴 เส้นนี้ช้าที่สุดของระบบ — วัดจริง 10 วิตอนเร็ว ตาย 60 วิตอนช้า และตาย 4 ใน 6 ครั้ง
     * ⇒ อ่านผ่านสำเนาอายุสั้น · `?fresh=1` = ข้ามสำเนาไปถามสด (ปุ่มรีเฟรชบนจอ)
     * ⚠️ ถามใหม่ไม่ได้แต่มีสำเนาเก่า = ส่งของเก่าไปพร้อมบอกอายุ · ไม่มีสำเนาเลย = พังให้เห็น
     * (รายละเอียดกติกาอยู่หัวไฟล์ `unitRequestCache.ts`)
     */
    const fresh = getQuery(req, 'fresh') === '1';
    const outcome = await readUnitRequestListThroughCache({ limit, mode, departmentScope, fresh });
    // ใบขอจริง + ใบ Pre Order รูปไม่เท่ากัน ⇒ ประกาศเป็นอาเรย์ของ union (TS เดาไม่ได้เมื่อเป็น union ของอาเรย์)
    const items: readonly (typeof outcome.value)[number][] = outcome.value;
    // หน้าจอเอาไปเขียนว่า "ข้อมูลเมื่อ X นาทีที่แล้ว" — ไม่แตะรูปคำตอบเดิม (ยังเป็น array)
    res.setHeader?.('x-data-age-seconds', String(ageSeconds(outcome.fetchedAt)));
    res.setHeader?.('x-data-source', outcome.source);
    // Push ให้ precompute worker — urgency ต้องคิดก่อนเพื่อให้ priority sort ถูกต้อง
    enqueuePrecomputeJobs(enrichJobsWithUrgency(items as Parameters<typeof enrichJobsWithUrgency>[0]));
    return res.status(200).json(canSeeDrawRate(req.user.role) ? items : hideDrawRateOnRequests(items));
  } catch (e) {
    return handleApiError(res, e, 'siamraj-unit-requests');
  }
}

export default withRbac(handler, 'siamraj-unit-requests');

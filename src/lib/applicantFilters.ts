/**
 * ═══ แถบกรองแบบ iRecruit ของแท็บฝั่งผู้สมัคร — ตรรกะล้วน ═══
 *
 * เจ้าของเคาะ 26–27 ก.ย. 2569: หลักการ iRecruit ที่ทำบนกล่องงาน ให้มีที่ **แท็บอื่นในกล่องงาน**
 * ด้วย · ดูแบบร่างแล้วสั่ง *"เอาตามร่างเลย"* — ใช้กับ รายชื่อผู้สมัคร · การโทรของฉัน · ติดตามนัดหมาย
 * (แท็บคำขอโพสต์งานใหม่ เจ้าของบอกไม่ต้อง — ดูทีละกล่องแล้วเอาขึ้นเลย)
 *
 * ⚠️ 17 ส.ค. 2569 เจ้าของเคยสั่งถอดแผงกรองด้านข้างของหน้านี้ "ออกจากทุกหน้า" — รอบนี้เป็นคำสั่งใหม่
 *    (แจ้งเจ้าของแล้ว) · หน้าตาเป็นแบบ iRecruit (พับเก็บ เปิดทีละหัวข้อ) ไม่ใช่แถบซ้อนกันแบบเดิม
 *
 * 🔴 อัลกอริทึมกรอง/นับ/URL อยู่ที่ `facetEngine.ts` ตัวเดียวกับกล่องงาน — ไฟล์นี้มีแค่ "หัวข้อ"
 * 🔴 "สนใจ / ไม่สนใจ" ใช้กติกาเดียวกับแท็บย่อย (`applicantCallOutcome.ts`) — ห้ามนิยามใหม่
 * 🔴 ไม่แตะฐานข้อมูล — กรองจากรายชื่อที่หน้าโหลดมาแล้ว
 */
import type { PublicApplication } from '@/lib/publicApplicationsApi';
import { channelPathOf } from '@/lib/channelSub';
import type { RmTab } from '@/lib/recruitRm';
import { isInterestedApplicant, isNotInterestedApplicant } from '@/lib/applicantCallOutcome';
import { ATTENDANCE_LABEL } from '@/lib/appointmentAttendance';
import { toYmdBangkok } from '@/lib/dateTh';
import { fullDaysSince } from '@/lib/fullDays';
import { aiAnswerTextOf } from '@/lib/applicantAiAnswerText';
import {
  CONTACT_STATE_LABEL,
  CONTACT_STATE_ORDER,
  PROCESS_STATE_LABEL,
  PROCESS_STEP_LABEL,
  applicantContactStateOf,
  applicantProcessOf,
} from '@/lib/applicantProcess';
import { RM_LICENSE_TYPES } from '@/lib/recruitRmMasters';
import { APP_DEPARTMENT_CODES } from '@/lib/departmentCodes';
import { APPLICANT_AREA_LABEL, APPLICANT_AREA_ORDER, type ApplicantArea } from '@/lib/applicantArea';
import {
  TREE_SEP,
  UNSPECIFIED,
  applyFacetDefs,
  parseRangeValue,
  rangeValue,
  buildFacetViews,
  countSelectedValues,
  describeSelection,
  readSelectionParams,
  toggleSelection,
  writeSelectionParams,
  type FacetDef,
  type FacetState,
  type FacetView,
} from '@/lib/facetEngine';

export type ApplicantFacetKey =
  | 'apptWhen'
  | 'apptPlace'
  | 'attendance'
  | 'recruiter'
  | 'call'
  | 'aiStatus'
  | 'step'
  | 'status'
  | 'contactState'
  | 'license'
  | 'job'
  | 'position'
  | 'province'
  | 'district'
  | 'age'
  | 'education'
  | 'days'
  | 'channel'
  | 'gender'
  | 'bu'
  | 'area';

/**
 * ของที่ต้องรู้ตอนคิดค่า — แท็บ (หัวข้อนัดหมายโผล่เฉพาะแท็บนัด) + เวลาปัจจุบัน (ส่งเข้ามาให้เทสต์ได้) +
 * ตัวบอก "เจ้าหน้าที่สรรหาของใบขอที่คนนี้สมัคร" (หน้ารู้จากชุดใบขอที่โหลดไว้ · ไม่ส่ง = ไม่มีหัวข้อนี้)
 */
export type ApplicantFacetFacts = {
  tab: RmTab;
  now: Date;
  recruiterOf?: (r: PublicApplication) => string | null;
  /** ผู้สมัครอยู่ใกล้งานแค่ไหน (`applicantArea.ts` · 24 พ.ย. 2569) — หน้ารู้จากใบขอที่โหลดไว้ · ไม่ส่ง = ไม่มีหัวข้อนี้ */
  areaOf?: (r: PublicApplication) => ApplicantArea;
  /**
   * BU ของใบขอที่สมัคร (ไซต์ก่อน แผนกทีหลัง · `jobBuOf`) — ไม่ส่ง/หาใบขอไม่เจอ = BU ที่ตีตราบนใบสมัคร
   * (เจ้าของ 26 พ.ย. 2569 "ทำไม ไอซ์มาโชว์ เพราะฉันเลือก Lbd" — ใบของ LAO6911009 ไซต์ LBA แต่ใบสมัครตีตรา LBD ตามแผนกคนคีย์)
   */
  buOf?: (r: PublicApplication) => string | null;
};

export type ApplicantFilterState = FacetState<ApplicantFacetKey>;
export const EMPTY_APPLICANT_FILTER_STATE: ApplicantFilterState = { selection: {} };

type Def = FacetDef<PublicApplication, ApplicantFacetKey, ApplicantFacetFacts, ApplicantFilterState>;

const trimOr = (v: unknown): string => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t || UNSPECIFIED;
};

const DAY_MS = 86_400_000;
/** จำนวนวันจากวันที่ a ถึง b (YYYY-MM-DD โซนไทย) */
function ymdDiffDays(a: string, b: string): number {
  const ta = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const tb = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round((tb - ta) / DAY_MS);
}

function ymdOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : toYmdBangkok(d);
}

const CALL_LABEL: Record<string, string> = {
  interested: 'สนใจ',
  pending: 'ยังติดต่อไม่ได้',
  not_interested: 'ไม่สนใจ',
  none: 'ยังไม่โทร',
};

/**
 * ผลโทรล่าสุดของใบ — 🔴 สนใจ/ไม่สนใจ ใช้ตัวตัดสินเดียวกับแท็บย่อย (เทียบเวลาผลโทร vs ผลติดต่อ)
 * ที่เหลือ: มีร่องรอยการติดต่อ (ผลโทร/ผลติดต่อ/กดโทร) = "ยังติดต่อไม่ได้" · ไม่มีเลย = "ยังไม่โทร"
 */
export function applicantCallValue(r: PublicApplication): string {
  if (isInterestedApplicant(r)) return 'interested';
  if (isNotInterestedApplicant(r)) return 'not_interested';
  if (r.last_call_outcome || typeof r.last_contact_ok === 'boolean' || (r.dial_count ?? 0) > 0) {
    return 'pending';
  }
  return 'none';
}

const APPT_LABEL: Record<string, string> = {
  past: 'เลยวันนัดแล้ว',
  today: 'วันนี้',
  next7: '7 วันข้างหน้า',
  later: 'หลังจากนั้น',
};

const GENDER_LABEL: Record<string, string> = { male: 'ชาย', female: 'หญิง', other: 'อื่น ๆ' };

/** ป้ายของ "ไม่ระบุ" ต่อหัวข้อ */
function unspecifiedLabel(key: ApplicantFacetKey): string {
  if (key === 'apptWhen') return 'ยังไม่มีนัด';
  if (key === 'attendance') return 'ยังไม่บันทึก';
  if (key === 'job') return 'ไม่ระบุใบขอ';
  if (key === 'recruiter') return 'ไม่ระบุเจ้าหน้าที่';
  return 'ไม่ระบุ';
}

const onlyAppointments = (facts: ApplicantFacetFacts) => facts.tab === 'appointments';
/**
 * แท็บที่ใช้ตัวกรองชุด 13 หัวข้อ (เจ้าของสั่ง 15 ต.ค. 2569 "เอาแค่หน้า ผู้สมัคร กับ การติดต่อ")
 * ติดตามนัดหมายคงแบบเดิม · โพสต์ประกาศเป็นตัวกรองกล่องงานคนละชุด (`boardFilters`) ไม่เกี่ยว
 */
export const isRecruitFilterTab = (tab: RmTab): boolean => tab === 'candidates' || tab === 'contact';
const notRecruitTab = (facts: ApplicantFacetFacts) => !isRecruitFilterTab(facts.tab);

/**
 * หัวข้อตามลำดับบนจอ (ตามแบบร่างที่เจ้าของเคาะ) — หัวข้อนัดหมายขึ้นก่อนในแท็บนัด
 * (แท็บอื่นไม่มีหัวข้อพวกนี้ — `available`)
 */
const FACETS: readonly Def[] = [
  {
    key: 'apptWhen',
    label: 'วันนัด',
    ui: 'chip',
    order: ['past', 'today', 'next7', 'later'],
    labelOf: (v) => APPT_LABEL[v] ?? v,
    available: onlyAppointments,
    values: (r, facts) => {
      const d = ymdOf(r.appointment_at);
      if (!d) return [UNSPECIFIED];
      const diff = ymdDiffDays(toYmdBangkok(facts.now), d);
      return [diff < 0 ? 'past' : diff === 0 ? 'today' : diff <= 7 ? 'next7' : 'later'];
    },
  },
  {
    key: 'apptPlace',
    label: 'สถานที่นัด',
    ui: 'check',
    searchable: true,
    available: onlyAppointments,
    values: (r) => [trimOr(r.appointment_place)],
  },
  {
    key: 'attendance',
    label: 'ผลมา/ไม่มา',
    ui: 'check',
    order: ['showed', 'no_show', 'rescheduled'],
    labelOf: (v) => ATTENDANCE_LABEL[v as keyof typeof ATTENDANCE_LABEL] ?? v,
    available: onlyAppointments,
    values: (r) => [r.attendance_result && r.attendance_result in ATTENDANCE_LABEL ? r.attendance_result : UNSPECIFIED],
  },
  {
    /**
     * ═══ เจ้าหน้าที่สรรหา — ดูเป็นคน (เจ้าของสั่ง 30 ก.ย. 2569) ═══
     * > *"Filter ต้องดูเป็นคนได้ เลือกชื่อเจ้าหน้าที่สรรหา แล้วขึ้นมาเฉพาะรายชื่อของเขา เช่น เลือก แบงค์
     * >  ก็ขึ้นชื่อคนที่สนใจของแบงค์มา"*
     * "ของแบงค์" = ใบขอที่คนนี้สมัคร **ตั้งแบงค์เป็นเจ้าหน้าที่สรรหาไว้** (ช่องผู้รับผิดชอบของใบขอ ·
     * `siamraj_unit_assignments.recruiter_name`) — วัดจริง 30 ก.ย.: แบงค์ถือ 190 ใบขอ มีผู้สมัคร 7 คน ·
     * ไม่ใช่คนที่กดเก็บ (เก็บแล้วไปอยู่แท็บการติดตามของคนเก็บเอง) และไม่ใช่ผู้รับผิดชอบลิงก์ (ทีม Online)
     * ใบขอยังโหลดไม่ขึ้น = ไม่มีหัวข้อนี้ (ห้ามตัดแถวทิ้ง — engine กันให้)
     */
    key: 'recruiter',
    label: 'เจ้าหน้าที่สรรหา',
    ui: 'check',
    searchable: true,
    showAll: true,
    available: (facts) => Boolean(facts.recruiterOf),
    values: (r, facts) => [trimOr(facts.recruiterOf?.(r))],
  },
  {
    key: 'call',
    label: 'ผลโทรล่าสุด',
    ui: 'check',
    order: ['interested', 'pending', 'not_interested', 'none'],
    labelOf: (v) => CALL_LABEL[v] ?? v,
    values: (r) => [applicantCallValue(r)],
  },
  {
    /**
     * สถานะการตอบของ AI (เจ้าของ 22 ต.ค. 2569) — ค่า = คำบรรทัดบนของคอลัมน์ "คำตอบกับ AI" ตรงตัว
     * (`aiAnswerTextOf` ตัวเดียวกับตาราง) เช่น "AI โทรแล้ว 1 ครั้ง ไม่รับสาย" · "ส่ง AI แล้ว ยังไม่มีผล"
     */
    key: 'aiStatus',
    label: 'สถานะการตอบของ AI',
    ui: 'check',
    searchable: true,
    available: (facts) => isRecruitFilterTab(facts.tab),
    values: (r, facts) => [aiAnswerTextOf(r, facts.now.getTime()).text],
  },
  /**
   * ═══ ขั้นตอน · สถานะ · สถานะการติดต่อ — เติมจาก iRecruit (เจ้าของ 4 ต.ค. 2569) ═══
   * คิดจากตัวเดียวกับคอลัมน์ "สถานะ" (`applicantProcessOf`) — ตัวกรองกับตารางต้องพูดตรงกัน
   */
  {
    key: 'step',
    label: 'ขั้นตอน',
    ui: 'check',
    order: ['contact', 'appointment', 'follow'],
    labelOf: (v) => PROCESS_STEP_LABEL[v as keyof typeof PROCESS_STEP_LABEL] ?? v,
    values: (r) => [applicantProcessOf(r).step],
  },
  {
    key: 'status',
    label: 'สถานะ',
    ui: 'check',
    order: Object.keys(PROCESS_STATE_LABEL),
    labelOf: (v) => PROCESS_STATE_LABEL[v as keyof typeof PROCESS_STATE_LABEL] ?? v,
    values: (r) => [applicantProcessOf(r).state],
  },
  {
    key: 'contactState',
    label: 'สถานะการติดต่อ',
    ui: 'check',
    order: [...CONTACT_STATE_ORDER],
    labelOf: (v) => CONTACT_STATE_LABEL[v as keyof typeof CONTACT_STATE_LABEL] ?? v,
    values: (r) => [applicantContactStateOf(r)],
  },
  {
    /**
     * ใบขอที่สมัคร — 🔴 **คีย์ด้วย `job_id` ไม่ใช่ชื่องาน** (27 ก.ย. 2569)
     * ปุ่ม "ดูรายชื่อ" บนการ์ดกล่องงานพามาแท็บนี้พร้อมติ๊กใบนั้นให้ (เจ้าของสั่งห้ามเด้งไปหน้าใบขอ)
     * ชื่องานที่ผู้สมัครเห็นตอนสมัครเปลี่ยนตามประกาศได้ ⇒ เทียบด้วยชื่อแล้วหลุด ·
     * ใบสมัครที่ไม่มี `job_id` (ประกาศลอย) ใช้ชื่องานแทน · คำบนจอ = ชื่องาน (ดู `buildApplicantFacets`)
     */
    key: 'job',
    label: 'ใบขอที่สมัคร',
    ui: 'check',
    searchable: true,
    values: (r) => [applicantJobValue(r)],
  },
  {
    /** ⚠️ ผู้สมัครพิมพ์เอง — มีคำพิมพ์ผิดปน (เช่น "พยักงานขับรถ") โชว์ตามจริง ไม่เดาแก้ */
    key: 'position',
    label: 'ตำแหน่งที่สนใจ',
    ui: 'check',
    searchable: true,
    values: (r) => [trimOr(r.position_interest)],
  },
  {
    key: 'province',
    label: 'จังหวัดผู้สมัคร',
    ui: 'check',
    searchable: true,
    values: (r) => [trimOr(r.province)],
  },
  {
    /** อำเภอ — โผล่เมื่อเลือกจังหวัดแล้วเท่านั้น (แบบเดียวกับกล่องงาน) */
    key: 'district',
    label: 'อำเภอผู้สมัคร',
    ui: 'check',
    searchable: true,
    available: notRecruitTab,
    values: (r, _facts, state) => {
      const provinces = (state.selection.province ?? []).filter((p) => p !== UNSPECIFIED);
      if (provinces.length === 0) return [];
      const prov = trimOr(r.province);
      return provinces.includes(prov) ? [trimOr(r.district)] : [];
    },
  },
  {
    /** แถบลาก 0 ถึงอายุมากสุดในรายชื่อ (เจ้าของ 25 พ.ย. 2569 "ขอเป็นแบบลาก เริ่มจาก 0 ถึง n") · ไม่กรอกอายุ = ไม่ผ่านเมื่อเลือกช่วง */
    key: 'age',
    label: 'ช่วงอายุ',
    ui: 'range',
    unit: 'ปี',
    values: (r) => (typeof r.age === 'number' && Number.isFinite(r.age) ? [String(Math.round(r.age))] : [UNSPECIFIED]),
  },
  {
    /** ใบขับขี่ (เติมจาก iRecruit 4 ต.ค. 2569) — คนหนึ่งมีได้หลายใบ = อยู่หลายค่า · ไม่ได้กรอก = ไม่ระบุ */
    key: 'license',
    label: 'ใบขับขี่',
    ui: 'check',
    available: notRecruitTab,
    order: [...RM_LICENSE_TYPES],
    values: (r) => {
      const list = (r.license_types ?? []).filter((t) => typeof t === 'string' && t.trim());
      return list.length > 0 ? list : [UNSPECIFIED];
    },
  },
  {
    key: 'education',
    label: 'วุฒิการศึกษา',
    ui: 'check',
    values: (r) => [trimOr(r.education)],
  },
  {
    key: 'days',
    label: 'สมัครมาแล้ว',
    ui: 'range',
    unit: 'วัน',
    /**
     * 🔴 ครบ 24 ชม. = 1 วัน — ตัวนับเดียวกับคอลัมน์ "สมัครมาแล้ว" (`fullDaysSince` · เจ้าของเคาะ 30 ก.ย. 2569)
     * แถบลาก 0 ถึงจำนวนวันมากสุดในรายชื่อ (เจ้าของ 25 พ.ย. 2569)
     */
    values: (r, facts) => {
      const n = fullDaysSince(r.created_at, facts.now);
      return n === null ? [UNSPECIFIED] : [String(n)];
    },
  },
  {
    /**
     * ช่องทางรองเท่านั้น (เจ้าของ 28 ต.ค. 2569 "ขึ้นแค่ช่องทางรอง" · Tiktok/TikTok รวมเป็นตัวเดียว) — `subChannelOf`
     * ช่องทางจากตารางช่องทาง (แม่นกว่า) ก่อน · ไม่มีค่อยใช้ที่ผู้สมัครเลือกเอง
     */
    key: 'channel',
    label: 'ช่องทาง',
    ui: 'tree',
    /**
     * เป็นชั้น หลัก › รอง › กลุ่ม (เจ้าของ 25 พ.ย. 2569 · แทน "ขึ้นแค่ช่องทางรอง" 28 ต.ค.) — `channelPathOf`
     * แถวมีค่าทุกชั้นของตัวเอง ⇒ ติ๊กหลัก = ได้ทุกรองใต้หลักนั้น · แถบโชว์ชั้นถัดไปเมื่อเลือกชั้นบน
     */
    values: (r) => {
      const path = channelPathOf(r.channel_label, r.referral_source);
      if (path.length === 0) return [UNSPECIFIED];
      return path.map((_, i) => path.slice(0, i + 1).join(TREE_SEP));
    },
  },
  {
    /** BU ของใบสมัคร (เจ้าของ 24 พ.ย. 2569 "หน้าผู้สมัครให้แยกดูแบบ Bu ได้") — ใบขอ = BU ของใบขอ · กล่องลอย = BU ของประกาศ */
    key: 'bu',
    label: 'BU',
    ui: 'check',
    order: [...APP_DEPARTMENT_CODES],
    values: (r, facts) => [trimOr(facts.buOf?.(r) ?? r.department_code)],
  },
  {
    /** ใกล้งานแค่ไหน (Choice 24 พ.ย. 2569 "ยังขึ้นในรายชื่อ แต่บอกว่าไกลแค่ไหน") — ตัวคิด `applicantArea.ts` */
    key: 'area',
    label: 'ใกล้งานแค่ไหน',
    ui: 'check',
    order: [...APPLICANT_AREA_ORDER],
    labelOf: (v) => APPLICANT_AREA_LABEL[v as ApplicantArea] ?? v,
    available: (facts) => Boolean(facts.areaOf),
    values: (r, facts) => [facts.areaOf ? facts.areaOf(r) : UNSPECIFIED],
  },
  {
    key: 'gender',
    label: 'เพศ',
    ui: 'check',
    order: ['male', 'female', 'other'],
    labelOf: (v) => GENDER_LABEL[v] ?? v,
    values: (r) => [r.gender && r.gender in GENDER_LABEL ? r.gender : UNSPECIFIED],
  },
];

export const APPLICANT_FACET_KEYS: readonly ApplicantFacetKey[] = FACETS.map((f) => f.key);
const FACET_BY_KEY = new Map(FACETS.map((f) => [f.key, f]));

export function applicantFacetLabel(key: ApplicantFacetKey): string {
  return FACET_BY_KEY.get(key)?.label ?? key;
}

export function applicantFacetValueLabel(key: ApplicantFacetKey, value: string): string {
  if (value === UNSPECIFIED) return unspecifiedLabel(key);
  const def = FACET_BY_KEY.get(key);
  if (def?.ui === 'range') {
    const r = parseRangeValue(value);
    return r ? `${r[0]}–${r[1]} ${def.unit ?? ''}`.trim() : value;
  }
  // ช่องทางเป็นชั้น — คำบนจอ = ชื่อชั้นสุดท้าย (ชั้นบนอยู่บรรทัดแม่ในแถบอยู่แล้ว)
  if (def?.ui === 'tree') {
    const at = value.lastIndexOf(TREE_SEP);
    return at === -1 ? value : value.slice(at + TREE_SEP.length);
  }
  return def?.labelOf ? def.labelOf(value) : value;
}

export function applyApplicantFilters(
  rows: readonly PublicApplication[],
  state: ApplicantFilterState,
  facts: ApplicantFacetFacts,
): PublicApplication[] {
  return applyFacetDefs(rows, FACETS, state, facts);
}

/** ค่าหัวข้อ "ใบขอที่สมัคร" ของใบที่มาจากกล่องลอย — ปุ่ม "ดูรายชื่อ" บนการ์ดกล่องลอยติ๊กค่านี้ */
export const standaloneJobValue = (kind: string) => `standalone:${kind}`;

/**
 * ค่าของหัวข้อ "ใบขอที่สมัคร" — `job_id` ก่อน · กล่องลอย = ประเภทกล่อง (16 พ.ย. 2569) · ไม่มีทั้งคู่ค่อยใช้ชื่องาน
 */
export function applicantJobValue(r: PublicApplication): string {
  const id = (r.job_id ?? '').trim();
  if (id) return id;
  const kind = (r.standalone_kind ?? '').trim();
  return kind ? standaloneJobValue(kind) : trimOr(r.job_title || r.unit_name);
}

/**
 * คำบนจอของหัวข้อ "ใบขอที่สมัคร" — ค่าเป็น `job_id` จึงต้องแปลงเป็นชื่องานจากแถวจริง
 * ชื่อซ้ำกันคนละใบ = ต่อท้ายเลขที่ใบขอให้แยกออก · ไม่มีแถวของใบนั้นเลย = บอกเลขที่ใบขอ
 */
export function applicantJobLabels(
  rows: readonly PublicApplication[],
  opts: { byUnit?: boolean } = {},
): (value: string) => string {
  const titleById = new Map<string, string>();
  const kindLabel = new Map<string, string>();
  for (const r of rows) {
    if (!r.job_id && r.standalone_kind && !kindLabel.has(standaloneJobValue(r.standalone_kind))) {
      kindLabel.set(standaloneJobValue(r.standalone_kind), `กล่องลอย · ${r.standalone_kind_label || r.standalone_kind}`);
    }
    const id = (r.job_id ?? '').trim();
    // byUnit = หัวข้อ "หน่วยงาน" (15 ต.ค. 2569) — ชื่อหน่วยงานก่อน ไม่มีค่อยชื่องาน (ประกาศลอยไม่มีหน่วยงาน)
    const name = opts.byUnit ? r.unit_name?.replace(/\s+/g, ' ') || r.job_title : r.job_title || r.unit_name;
    if (id && !titleById.has(id)) titleById.set(id, applicantFacetValueLabel('job', trimOr(name)));
  }
  const idsPerTitle = new Map<string, number>();
  for (const t of titleById.values()) idsPerTitle.set(t, (idsPerTitle.get(t) ?? 0) + 1);
  const requestNo = (id: string) => id.slice(id.lastIndexOf(':') + 1);
  return (value) => {
    const kind = kindLabel.get(value);
    if (kind) return kind;
    if (value.startsWith('standalone:')) return `กล่องลอย · ${value.slice('standalone:'.length)}`;
    const title = titleById.get(value);
    if (title) return (idsPerTitle.get(title) ?? 0) > 1 ? `${title} · ${requestNo(value)}` : title;
    if (value.includes(':')) return `ใบขอ ${requestNo(value)}`;
    return applicantFacetValueLabel('job', value);
  };
}

export function buildApplicantFacets(
  rows: readonly PublicApplication[],
  state: ApplicantFilterState,
  facts: ApplicantFacetFacts,
): FacetView<ApplicantFacetKey>[] {
  const recruitTabs = isRecruitFilterTab(facts.tab);
  const jobLabel = applicantJobLabels(rows, { byUnit: recruitTabs });
  const views = buildFacetViews(rows, FACETS, state, facts, (key, value) =>
    key === 'job' ? jobLabel(value) : applicantFacetValueLabel(key, value),
  );
  if (!recruitTabs) return views;
  return views.map((v) => ({ ...v, label: RECRUIT_TAB_FACET_LABEL[v.key] ?? v.label }));
}

/**
 * ═══ ตัวกรองแท็บผู้สมัคร + การติดต่อ (เจ้าของสั่ง 15 ต.ค. 2569 "เอาคำตามนี้" · "เอาแค่หน้า ผู้สมัคร กับ การติดต่อ") ═══
 * 13 หัวข้อตามลำดับนี้ · คำบนจอตามเจ้าของ · ข้อมูลผู้สรรหา/ใบขับขี่/อำเภอ ถอด (Choice "ถอดทั้ง 3")
 * แท็บติดตามนัดหมายคงแบบเดิม (`APPLICANT_PRIMARY_FACETS` + คำเดิม)
 * ⚠️ "หน่วยงาน" ยังคีย์ด้วย `job_id` (ปุ่ม "ดูรายชื่อ" จากการ์ดกล่องงานติ๊กใบขอให้) — แค่คำบนจอเป็นชื่อหน่วยงาน
 */
export const RECRUIT_TAB_FACETS: readonly ApplicantFacetKey[] = [
  // ลำดับตามเจ้าของ 25 พ.ย. 2569 (ตำแหน่งขึ้นมาใต้ BU) · ทุกหัวข้อเรียงลงมา ไม่มีปุ่มวางต่อกัน
  'bu',
  'position',
  'recruiter',
  'step',
  'status',
  'contactState',
  'call',
  'aiStatus',
  'job',
  'province',
  'area',
  'days',
  'age',
  'education',
  'channel',
  'gender',
];
const RECRUIT_TAB_FACET_LABEL: Partial<Record<ApplicantFacetKey, string>> = {
  recruiter: 'เจ้าหน้าที่',
  job: 'หน่วยงาน',
  province: 'จังหวัด',
  days: 'จำนวนวันที่ผ่านมา',
  position: 'ตำแหน่ง',
  age: 'อายุ',
  // เจ้าของ 25 พ.ย. 2569 "เปลี่ยนเป็น"
  aiStatus: 'คำตอบ AI',
  area: 'ระยะห่าง',
};

/** ลำดับหัวข้อของแถบกรองตามแท็บ */
export function applicantPrimaryFacets(tab: RmTab): readonly ApplicantFacetKey[] {
  return isRecruitFilterTab(tab) ? RECRUIT_TAB_FACETS : APPLICANT_PRIMARY_FACETS;
}

/**
 * หัวข้อที่ได้ Dropdown ของตัวเองบนแท็บผู้สมัคร (แบบเดียวกับกล่องงาน — เจ้าของเลือก 27 ก.ย. 2569)
 * หัวข้อนัดหมายมีเฉพาะแท็บติดตามนัดหมาย (engine ตัดให้เองในแท็บอื่น) · ที่เหลืออยู่ใน "ตัวกรองอื่น"
 */
export const APPLICANT_PRIMARY_FACETS: readonly ApplicantFacetKey[] = [
  'apptWhen',
  'apptPlace',
  'attendance',
  'bu',
  'recruiter',
  // ขั้นตอน/สถานะ/สถานะการติดต่อ ขึ้นต้นแบบ iRecruit (4 ต.ค. 2569)
  'step',
  'status',
  'contactState',
  'call',
  'job',
  'province',
  'area',
  'days',
];
export const APPLICANT_FACET_ATTACH: Partial<Record<ApplicantFacetKey, ApplicantFacetKey>> = {
  district: 'province',
};

export function countSelectedApplicantValues(state: ApplicantFilterState): number {
  return countSelectedValues(state, APPLICANT_FACET_KEYS);
}

/** สลับค่า — เอาจังหวัดออกแล้วอำเภอของจังหวัดนั้นที่ติ๊กไว้หลุดตาม */
export function toggleApplicantFacetValue(
  state: ApplicantFilterState,
  key: ApplicantFacetKey,
  value: string,
): ApplicantFilterState {
  const def = FACET_BY_KEY.get(key);
  // แถบลาก — ค่าเดียวแทนของเดิม · ลากเต็มแถบ (0 ถึงสูงสุด) ส่งค่าว่างมา = ไม่กรอง
  if (def?.ui === 'range') {
    const r = value ? parseRangeValue(value) : null;
    return { ...state, selection: { ...state.selection, [key]: r ? [rangeValue(r[0], r[1])] : [] } };
  }
  // ชั้นช่องทาง — ติ๊กลูก = เอาแม่/บรรพบุรุษออก (เจาะลง) · เอาแม่ออก = ลูกหลานหลุดตาม
  if (def?.ui === 'tree') {
    const cur = state.selection[key] ?? [];
    const isAncestor = (a: string, b: string) => b.startsWith(`${a}${TREE_SEP}`);
    const next = cur.includes(value)
      ? cur.filter((v) => v !== value && !isAncestor(value, v))
      : [...cur.filter((v) => !isAncestor(v, value)), value];
    return { ...state, selection: { ...state.selection, [key]: next } };
  }
  const selection = toggleSelection(state.selection, key, value);
  if (key === 'province' && (selection.province ?? []).filter((p) => p !== UNSPECIFIED).length === 0) {
    selection.district = [];
  }
  return { ...state, selection };
}

export function describeApplicantFilters(state: ApplicantFilterState): string {
  return describeSelection(state, APPLICANT_FACET_KEYS, applicantFacetLabel, applicantFacetValueLabel);
}

/**
 * ตัวกรองอยู่ใน URL — prefix `a.` (คนละชุดกับ `f.` ของกล่องงาน · สลับแท็บแล้วไม่ชนกัน)
 * ต่อยอดจาก params เดิมเสมอ (`view` `tab` `list` `lead` `bucket` ต้องรอด)
 */
export const APPLICANT_FILTER_PARAM_PREFIX = 'a.';

export function readApplicantFilterState(params: URLSearchParams): ApplicantFilterState {
  return { selection: readSelectionParams(params, APPLICANT_FILTER_PARAM_PREFIX, APPLICANT_FACET_KEYS) };
}

export function writeApplicantFilterState(
  params: URLSearchParams,
  state: ApplicantFilterState,
): URLSearchParams {
  return writeSelectionParams(params, APPLICANT_FILTER_PARAM_PREFIX, APPLICANT_FACET_KEYS, state.selection);
}

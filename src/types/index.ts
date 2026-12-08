import type { UnitSector } from '@/lib/unitSector';
import type { UnitRequestWorkStatus } from '@/lib/unitRequestWorkStatus';
import type { RequestLeadRulesOverride } from '@/lib/requestLeadKind';

// ============ AUTH & USERS ============
/** sale = ฝ่ายขาย (22 ต.ค. 2569 เจ้าของ "ทำบทบาท sale ไว้รอ") — อ่านอย่างเดียวชุดเดียวกับ OPL จนกว่าหน้าประเมิน Tier เสร็จ */
export type UserRole = 'admin' | 'supervisor' | 'staff' | 'opl' | 'sale';

export interface User {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: UserRole;
  avatar_url?: string;
  is_active: boolean;
  created_at: string;
  /** แผนกที่ล็อกสิทธิ์เห็นใบขอ เช่น LBD — ไม่มี = เห็นทุกแผนก (admin มักว่าง) */
  department_code?: string;
  /** เบอร์โทร (E.164) — ใช้เป็น admin_phone ส่งให้ Lumos ตอน AI โทรผู้สมัครสัมภาษณ์ไม่สำเร็จ */
  phone?: string;
  /**
   * ชื่อเล่นไทย (114) — ชื่อที่คนเรียกกันจริง · `full_name` เป็นชื่ออังกฤษจาก Microsoft
   * `null` = ยังไม่ได้ตั้ง (ต่างจาก "ไม่มีชื่อเล่น")
   */
  nickname?: string | null;
  /**
   * สายงานที่อยู่: recruiter/screener/opl/online (114) — **คนละเรื่องกับ `role`**
   * (`role` = สิทธิ์ในระบบ · สายงาน = งานที่ทำ) · `[]` = ยังไม่ได้ตั้ง
   */
  job_lanes?: string[];
  /** BU ที่ดูเพิ่มนอกจาก `department_code` (164 · 26 ต.ค. 2569) · `[]` = ดูแค่ BU หลัก */
  extra_department_codes?: string[];
}

// ============ EMPLOYEES (WL) ============
export type EmployeeStatus = 'active' | 'inactive' | 'suspended';

export interface Employee {
  id: string;
  employee_code: string;
  /** คำนำหน้า เช่น นาย นางสาว */
  title_prefix?: string;
  first_name: string;
  last_name: string;
  nickname?: string;
  phone: string;
  /** ฐานเงินเดือน (บาท) — แสดงใน Monthly Planner */
  base_salary?: number;
  status: EmployeeStatus;
  position: string;
  /** แผนก / BU เช่น LBD, LBA */
  department_code?: string;
  join_date: string;
  address?: string;
  lat?: number;
  lng?: number;
  reliability_score: number; // 0-100
  utilization_rate: number; // 0-100
  total_days_worked: number;
  total_income: number;
  total_cost: number;
  total_issues: number;
  avatar_url?: string;
  created_at: string;
}

export interface TrainingRecord {
  id: string;
  employee_id: string;
  training_name: string;
  training_date: string;
  result: 'passed' | 'failed' | 'pending';
  notes?: string;
}

// ============ WORK CALENDAR ============
export type WorkStatus = 'normal_work' | 'cancel_by_employee' | 'late' | 'cancel_by_client' | 'no_show' | 'day_off' | 'available';

export interface WorkCalendarEntry {
  id: string;
  employee_id: string;
  work_date: string;
  client_id?: string;
  client_name?: string;
  shift?: string;
  status: WorkStatus;
  income?: number;
  cost?: number;
  issue_reason_id?: string;
  issue_reason?: string;
  notes?: string;
  assigned_by?: string;
  created_at: string;
  updated_at: string;
}

export interface IssueReason {
  id: string;
  name: string;
  category: string;
  is_active: boolean;
}

// ============ CLIENTS / WORKPLACES ============
export interface ClientWorkplace {
  id: string;
  name: string;
  address: string;
  lat?: number;
  lng?: number;
  contact_person?: string;
  contact_phone?: string;
  default_income: number;
  default_cost: number;
  default_shift: string;
  job_type: JobType;
  job_category: JobCategory;
  is_active: boolean;
  created_at: string;
}

// ============ JOB MODULE ============
export type JobType = 'thai_executive' | 'foreign_executive' | 'central' | 'valet_parking';
export type JobCategory = 'private' | 'government' | 'bank';
export type JobUrgency = 'urgent' | 'advance';
export type JobStatus = 'open' | 'in_progress' | 'closed' | 'cancelled';
export type JobRequestSource = 'jarvis' | 'siamraj';

/** รายได้จริงหนึ่งงวดของคนที่ออก (จาก `wg2_ppayment_*`) */
/**
 * รายได้จริงหนึ่งงวดของคนที่ออก — **ยอดแบบใบแจ้งเงินเดือน (eSlip)**
 * เจ้าของเคาะ 27 ส.ค. 2569: *"เอายอด eSlip เพราะต้องการยอดที่เขารับจริง ๆ ของ Site นั้น ๆ"*
 * แหล่ง: `wg2_payment_head` + `wg2_payment_tax` (จ่ายจริง) **แยกตามไซต์อยู่แล้วในฐาน**
 */
export type ResignedIncomeMonth = {
  /** วันเริ่มงวด `YYYY-MM-DD` */
  from: string | null;
  /** วันจบงวด — งวดสุดท้ายของคนที่ออกมักไม่เต็มงวด */
  to: string | null;
  /** เงินได้รวมของงวดนั้น (`seq_paid`) — `null` = อ่านไม่ได้ ห้ามอ่านเป็น 0 บาท */
  pay: number | null;
  /** เงินหักรวมของงวดนั้น (`seq_deduct`) — ภาษี · ประกันสังคม · เงินประกัน · หนี้อื่น */
  deduct: number | null;
  /** **สุทธิที่เขารับจริง** = เงินได้ − เงินหัก (วัดแล้วไม่มีงวดไหนติดลบ) */
  net: number | null;
};

/** บรรทัดอัตราหนึ่งรายการบนใบขอ ERP (`st_request_p3_rate`) */
export type UnitRequestRateLine = {
  seq: number;
  fee_name: string | null;
  /** บรรทัดค่าจ้างหลัก — ตัวที่ feed เอาไปทำ `total_income` */
  is_wage: boolean;
  /** อัตราจ่าย */
  payment_rate: number | null;
  /** อัตราเบิก */
  draw_rate: number | null;
  remark: string | null;
};

export interface JobRequest {
  id: string;
  source?: JobRequestSource;
  readOnly?: boolean;
  externalId?: string;
  submittedByName?: string;
  submittedByEmail?: string;
  submittedAt?: string;
  request_action_code?: string;
  request_action_name?: string;
  site_code?: string;
  department_code?: string;
  department_name?: string;
  /** ประเภทสัญญา Siamraj — C = Cls (รถอย่างเดียว) */
  contract_type_code?: string;
  contract_type_name?: string;
  /**
   * 🔴 **อัตราตามเงื่อนไข ไม่ใช่เงินที่ได้รับจริง** — มาจาก `hr_staff_changing`
   * ซึ่งเป็นตารางเงื่อนไข/อัตรา (มี divide, begin/end date, สถานะพนักงาน · แถวรายวันค่าซ้ำกัน)
   * เคสจริง: อัตรา 19,588 ทุกงวด แต่จ่ายจริง 20,345 / 21,220 / 20,927 — ไม่ตรงสักงวด
   * `draw` = อัตราฝั่งพนักงาน · `fee` = อัตราที่เก็บลูกค้า — **คนละความหมาย ห้ามรวมกัน**
   * ⚠️ `undefined`/`null` = **ไม่รู้** (236/298 ใบที่เปิดอยู่) ห้ามแสดงเป็น 0
   */
  resigned_wage_draw_rate?: number | null;
  resigned_wage_fee_rate?: number | null;
  resigned_wage_effective_date?: string | null;
  /**
   * **รายได้จริงของคนที่ออก แยกรายงวด ย้อนหลัง 3 เดือน** (เจ้าของสั่ง 25 ส.ค. 2569:
   * *"ไม่ได้เอาแบบเฉลี่ย ขอดูแบบย้อนหลัง 3 เดือนเลย"*)
   * 🔴 **3 เดือนจริง ไม่ใช่ 3 งวด** (เจ้าของเคาะ 26 ก.ย. 2569) — งวดครึ่งเดือนได้ 6 งวด ·
   * เต็มเดือน 3 งวด · ตัดหน้าต่างที่ API ที่เดียว (`src/lib/resignedIncome.ts`)
   *
   * 🔴 `null` = **อ่านค่าไม่ได้/ไม่รู้** ต่างจากลิสต์ว่างที่แปลว่า "ไม่มีงวดจ่ายเลย"
   * ⚠️ `pay` = ฝั่งอัตราจ่าย (ตัวเดียวกับ `total_income` ที่ประกาศให้ผู้สมัคร) ·
   * `draw` = ฝั่งอัตราเบิก ซึ่ง **เป็น 0 อยู่ 72/238 ใบ** ⇒ ห้ามใช้เป็นตัวหลัก
   * ⚠️ งวดสุดท้าย**มักไม่เต็มเดือน** (ออกกลางเดือน) ⇒ ต้องโชว์ช่วงวันของแต่ละงวดเสมอ
   */
  resigned_income_3m?: ResignedIncomeMonth[] | null;
  /**
   * บรรทัดอัตราของใบขอ (อัตราจ่าย/อัตราเบิก) — **มีเฉพาะตอนโหลดหน้ารายละเอียด**
   * `undefined` = ยังไม่ได้โหลด (feed รายการไม่ส่งมา เพราะใบละ ~15 บรรทัด)
   */
  rate_lines?: UnitRequestRateLine[];
  position_units?: number;
  /** จำนวนตำแหน่งที่ขอมา (Siamraj request_qty) */
  request_positions?: number;
  /** จำนวนที่หาได้แล้ว / แจ้งเข้า */
  filled_positions?: number;
  /** จำนวนที่ยกเลิก / ปิดค้าง */
  cancelled_positions?: number;
  /** วันที่แจ้งเข้า (YMD) — ยังไม่มี adapter ไหนส่งมา ledger จึง fallback เป็น closed_date */
  inform_date?: string;
  /** วันที่ยกเลิก (YMD) — ใบขอที่ปิดแล้วจาก SQL Server ส่งค่านี้มา */
  cancel_date?: string;
  /**
   * เหตุการณ์หาได้/ยกเลิกรายครั้งพร้อมวันที่ — ถ้ามีค่านี้ ledger จะใช้แทน snapshot
   * (`filled_positions`/`cancelled_positions`) ทำให้ยอดรายงวดแม่นขึ้นและเลิกเป็น snapshot_fallback
   * ยังไม่มี adapter ไหนส่งมา — โครงรอไว้ให้ตรงกับ `FulfillmentLedgerEvent`
   */
  fulfillment_events?: Array<{
    eventDate: string | null;
    eventType: 'informed' | 'cancelled';
    positionQty: number;
    sourceTable?: string;
    sourceId?: string;
    isDateReliable?: boolean;
    reliabilityNote?: string;
  }>;
  lastWorkingDay?: string;
  contact_phone?: string;
  contact_name?: string;
  siamraj_status?: string;
  need_staff?: boolean;
  staff_title_code?: string;
  staff_title_name?: string;
  job_description_code_1?: string;
  job_description_code_2?: string;
  gender_requirement?: string;
  /**
   * ค่าเพศที่ **ใบขอ ERP เขียนไว้** ก่อนทีม Online เลือกทับ (26 ก.ย. 2569)
   * มีเฉพาะใบที่ `field_overrides.gender` ตั้งไว้แล้ว · ไม่มี = `gender_requirement` คือค่า ERP
   */
  erp_gender_requirement?: string | null;
  /** อายุ/วันเวลาทำงานที่ใบขอ ERP เขียนไว้ก่อนทีม Online แก้ทับ (6 ต.ค. 2569 · ปุ่ม "ใบขอ" ป๊อปประกาศหน้าเดียว) — ไม่มีคีย์ = ไม่ได้ทับ */
  erp_age_range_min?: number | null;
  erp_age_range_max?: number | null;
  /** รายได้ที่ใบขอ ERP เขียนไว้ก่อนทีมแก้ทับ (25 พ.ย. 2569 · ตัวจับคู่ตัดสิน "ขาดรายได้") — ไม่มีคีย์ = ไม่ได้ทับ */
  erp_total_income?: number | null;
  erp_work_schedule?: string | null;
  /** รายละเอียดงาน/คุณสมบัติที่ใบขอ ERP เขียนไว้ก่อนทีมแก้ทับ (3 พ.ย. 2569) — ไม่มีคีย์ = ไม่ได้ทับ */
  erp_job_details?: string[] | null;
  erp_requirements?: string[] | null;
  request_no?: string;
  resigned_title_prefix?: string;
  resigned_first_name?: string;
  resigned_last_name?: string;
  resigned_age?: number;
  resigned_reason?: string;
  resigned_employee_name?: string;
  unit_name: string;
  /**
   * จุดทำงานจริงจาก ERP (`ms_site.site_name` ตัดหางตำแหน่ง/จำนวนคน) — โชว์คู่กับ
   * `unit_name` ที่เป็น**นิติบุคคลคู่สัญญา** · `null` เมื่อชื่อซ้ำกันหรือไม่มีข้อมูล
   *
   * 🔴 เจอของจริง: ไซต์ `69LBDL0044` คู่สัญญาคือ "สมิติเวช ศรีราชา" แต่คนไปทำงานที่
   * **สมิติเวช ชลบุรี** ⇒ ชื่อคู่สัญญาตอบไม่ได้ว่าไปที่ไหน
   * ห้ามเอาช่องนี้ไปแทน `unit_name` ในตรรกะใด ๆ — `unit_name` เป็นกุญแจแมตช์ WL
   */
  work_site_name?: string | null;
  request_date: string;
  required_date: string;
  urgency: JobUrgency;
  total_income: number;
  location_address: string;
  /**
   * สถานที่ปฏิบัติงาน — ชื่อสถานที่/บริษัทที่ไปประจำ (ERP `st_request_p2.work_place1`)
   * ต่างจาก `location_address` ที่รวม work_place1-3 (มีที่อยู่/ผู้ใช้บริการปนมา) และเป็นตัวที่
   * ตัวกรองจังหวัด-อำเภอใช้ — ช่องนี้ไว้อ่านอย่างเดียว ไม่เอาไปกรอง
   */
  work_place?: string;
  /** สัญชาติเจ้านาย (ERP `st_request_p2.boss_nationality`) — เป็นข้อความอิสระ ~40% ของใบขอเท่านั้นที่กรอก */
  boss_nationality?: string;
  lat?: number;
  lng?: number;
  job_type: JobType;
  /**
   * 🔴 **ใบขอจาก ERP เชื่อค่านี้ไม่ได้** — feed ทั้งสี่เส้นฮาร์ดโค้ด `'private'` มาตลอด
   * เพราะ ERP ไม่มีฟิลด์นี้ · ของจริงอยู่ที่ `unit_sector` ข้างล่าง
   * (ค่านี้เป็นของจริงเฉพาะงานที่สร้างในตาราง `jobs` ของเราเอง)
   */
  job_category: JobCategory;
  /**
   * ราชการ/เอกชน ที่ทีมระบุเองระดับหน่วยงาน (migration 108 · คีย์ `site_code`)
   * - `undefined` = แถวนี้ไม่ใช่ใบขอจาก ERP (ให้ใช้ `job_category`)
   * - `null` = ใบขอจาก ERP ที่ **ยังไม่มีใครระบุ** (ห้ามเดาเป็นเอกชน)
   */
  unit_sector?: UnitSector | null;
  recruiter_id?: string;
  recruiter_name?: string;
  /** เจ้าหน้าที่สรรหา + เบอร์ (หน้า /apply · API สาธารณะแนบให้ · 20 ต.ค. 2569) */
  recruiter_contact?: { name: string; phone: string };
  screener_id?: string;
  screener_name?: string;
  /** เจ้าหน้าที่ OPL (แยกจากสรรหา/คัดสรร) */
  opl_name?: string;
  /** ทีม online ที่รับผิดชอบใบขอ (097) — คนละช่องกับสรรหา/คัดสรร/OPL */
  online_name?: string;
  age_range_min?: number;
  age_range_max?: number;
  vehicle_required?: string;
  work_schedule?: string;
  /** คุณสมบัติผู้สมัคร (6 ต.ค. 2569) — มาจาก `field_overrides.requirements` · ขึ้นการ์ดหน้าสมัคร */
  requirements?: string[];
  /** รายละเอียดงาน (6 ต.ค. 2569) — จุดรับนาย · จุดส่งนาย · รถที่ใช้ · มาจาก `field_overrides.job_details` · ขึ้นการ์ดหน้าสมัคร */
  job_details?: string[];
  /** ข้อความประกาศที่แก้ใน Autopost (28 ต.ค. 2569) — มาจาก `field_overrides.post_caption` · ขึ้นการ์ดหน้าสมัคร (ตัดบรรทัดลิงก์) */
  public_post_text?: string;
  /**
   * ข้อความโพสต์ที่แก้ในป๊อปสั่งโพสต์ (8 ธ.ค. 2569) — มาจาก `field_overrides.post_text` · ไม่ขึ้นหน้าสมัคร
   * null = ใช้ข้อความที่ระบบร่าง · undefined = ใบเก่าที่ยังไม่เคยแยก (ใช้ `public_post_text`) — ดู `savedPostTextOf`
   */
  post_text_edited?: string | null;
  /**
   * สวัสดิการที่โชว์บนประกาศได้ เช่น ["โอที ~75 บาท/ชม.", "เบี้ยขยัน", "ค่าเดินทาง"]
   * (เจ้าของเคาะ 16 ส.ค. 2569 — กติกาเดียวกับที่ AI พูดตอนโทร)
   * ⚠️ ทุกตัวเลขเป็น **อัตราจ่าย** ไม่ใช่อัตราเบิก · undefined = ใบนี้ไม่มีข้อมูล/ERP อ่านไม่ได้
   */
  benefits?: string[];
  /**
   * รายได้ต่อเดือน = ค่าแรงหลัก + รายได้มั่นคง (เจ้าของนิยาม 16 ส.ค. 2569)
   * ⚠️ **ต่างจาก `total_income`** ซึ่งเป็นอัตราค่าแรงหลักดิบจาก ERP (บางใบเป็น**ต่อวัน**
   * เช่น 410 = ค่าแรงรายวัน วัดเจอ 20 จาก 200 ใบ) — ฟิลด์นี้แปลงเป็นต่อเดือนแล้วเสมอ
   * undefined = คิดไม่ได้/ERP อ่านไม่ได้ → ให้ถอยไปแสดง total_income เหมือนเดิม
   */
  monthly_income?: number;
  monthly_income_base?: number;
  monthly_income_items?: Array<{ label: string; monthly: number }>;
  /**
   * รายได้เฉลี่ยต่อเดือน (สุทธิของคนเก่าในไซต์นี้) — หน้าสาธารณะได้จาก server เท่านั้น (ไม่ส่ง eSlip ออกไป)
   * ฝั่งเจ้าหน้าที่คิดจาก `resigned_income_3m` ด้วยสูตรเดียวกัน · `jobAverageIncome` (5 ต.ค. 2569)
   */
  average_income?: number;
  /**
   * รายได้แบบแยกส่วนที่**เจ้าหน้าที่ตั้งเอง** (20 ส.ค. 2569) — มาก่อน breakdown
   * อัตโนมัติจาก ERP เสมอ · ผ่าน `buildIncomeDisplay` มาแล้ว = เลข balance เสมอ
   * (บรรทัด "อื่น ๆ" ถูกเติมให้แล้ว) · undefined = ไม่ได้ตั้ง ใช้การแสดงแบบเดิม
   */
  income_display?: {
    period: 'daily' | 'monthly';
    lines: Array<{ label: string; amount: number }>;
    total: number;
  };
  penalty_per_day: number;
  /** ลดมูลค่าต่อวัน (ERP `st_request_p3.abs_customer_deduct`) — ใบขอมีค่าปรับ/ลดมูลค่า อย่างใดอย่างหนึ่งหรือทั้งคู่ (22 ต.ค. 2569) */
  deduct_per_day?: number;
  days_without_worker: number;
  total_penalty: number;
  status: JobStatus;
  closed_date?: string;
  created_at: string;
  /** หมายเหตุจากรายการงานทั้งหมด (เก็บใน PostgreSQL สำหรับใบขอ Siamraj) */
  list_note?: string;
  /** ส่งคนแทน (true) / ไม่ส่งคนแทน (false) — null = ยังไม่เลือก */
  send_replacement?: boolean | null;
  /** ส่งคนแทนแบบ Spare (27 ต.ค. 2569) — นับเป็นต้องส่งคนแทน (send_replacement = true) */
  replacement_spare?: boolean;
  /** ข้อความ ERP ที่ override เพื่อใช้แตกสาขาแบบถาวร */
  parser_override_text?: string | null;
  /**
   * ค่าที่เจ้าหน้าที่แก้เองจากกล่องงาน เพื่อให้ประกาศสาธารณะถูกต้อง (17 ส.ค. 2569)
   * ⚠️ ที่อยู่จาก ERP เป็นข้อความก้อนเดียว ตัวถอดจังหวัด/อำเภอเดาผิดได้
   * ค่าพวกนี้จึงมาก่อนค่าที่เดาจากที่อยู่ดิบเสมอ
   */
  override_province?: string | null;
  override_district?: string | null;
  override_subdistrict?: string | null;
  /** สวัสดิการที่ติ๊กเพิ่มเอง (คีย์จาก `src/lib/extraBenefits.ts`) — คนละชุดกับ `benefits` จาก ERP */
  extra_benefits?: string[] | null;
  /**
   * ใบขอ**ล่วงหน้า** (`st_prequest_*` · 17 ส.ค. 2569) — ลูกค้าแจ้งไว้ก่อน
   * ยังไม่ถูกแปลงเป็นใบขอจริง · ทำงานเหมือนใบขอทุกอย่าง แค่ติดป้ายให้รู้
   */
  is_prequest?: boolean;
  /**
   * ใบลาออกฉุกเฉินที่ทีมคีย์เองในหน้าจับคู่งาน (4 ธ.ค. 2569 · `api/_lib/emergencyRequests.ts`)
   * เป็นใบขอชั่วคราวด้วย (`is_prequest`) · id `siamraj-pre:EMG-0001` · ไม่นับในตัวเลขหน้าภาพรวม
   */
  is_emergency?: boolean;
  /** ใบขับขี่ที่ต้องมี — มีเฉพาะใบฉุกเฉิน */
  license_required?: string;
  /** รุ่นรถที่ขับ — มีเฉพาะใบฉุกเฉิน */
  vehicle_model?: string;
  /** ใบฉุกเฉิน: ใบขอจริงที่ตรงหลายใบ รอคนเลือกผูก (ตรงใบเดียวระบบผูกเอง · `api/_lib/emergencyLink.ts`) */
  emergency_link_candidates?: Array<{ id: string; request_no: string; role: string; request_date: string | null }>;
  /** วันสิ้นสุดที่ลูกค้าอยากได้ — มีเฉพาะใบขอล่วงหน้า */
  wanted_until_date?: string;
  /** หน่วยของอัตราค่าแรง: M ต่อเดือน · D ต่อวัน · H ต่อชั่วโมง */
  rate_unit?: string;
  work_status?: UnitRequestWorkStatus | null;
  work_person_first_name?: string | null;
  work_person_last_name?: string | null;
  /** วันที่ตามสถานะ (YMD) — แจ้งเข้า / นัดสัมภาษณ์ / เริ่มงาน */
  work_status_date?: string | null;
  /** รายชื่อคนในสถานะทำงาน (หลายคนต่อใบได้) */
  work_persons?: Array<{ first_name: string; last_name: string; status_date: string | null }> | null;
  /** ชื่อที่เก็บไว้ตอนสถานะดำเนินการ — ไม่โชว์ แต่เปลี่ยนกลับเป็นสถานะที่ต้องมีชื่อแล้วขึ้นให้ (3 พ.ย. 2569) */
  work_held_persons?: Array<{ first_name: string; last_name: string; status_date: string | null }> | null;
  /** สาขาที่ผู้ใช้แก้เอง (persist) — ใช้แทนผลแตกสาขาจาก ERP */
  branch_override?: Array<{
    branch_id?: string;
    branch_name_clean: string;
    address_raw?: string | null;
    road?: string | null;
    subdistrict?: string | null;
    requested_qty: number;
    district_hint: string | null;
    province_hint: string | null;
    postal_code?: string | null;
    lat?: number | null;
    lng?: number | null;
    geocode_status?: 'unverified' | 'estimated' | 'confirmed' | 'not_found';
  }> | null;
  /**
   * เกณฑ์ความเร่งเฉพาะใบนี้ (ตั้งที่หน้าใบขอ 10 ก.ย. 2569) — ไม่ตั้ง/ไม่มี = ใช้ค่ากลาง
   *
   * ⚠️ **ห้ามอ่านตรง ๆ** ให้ผ่าน `jobLeadRules(job)` เพื่อให้ fallback เหมือนกันทุกที่
   * แนบมาจากฝั่ง API (`attachNotes`) ทุกเส้นที่ส่งใบขอออกมา
   */
  lead_rules?: RequestLeadRulesOverride | null;
  /** รอบรับเงิน — หน้าสาธารณะได้ค่าที่คิดแล้วจาก API · ฝั่งเจ้าหน้าที่อ่านผ่าน `payCyclesOf(job)` (4 ต.ค. 2569) */
  pay_cycles?: string[];
  /** override ฟิลด์ใบขอที่ผู้ใช้แก้เอง (อายุ/เพศ/สาขา) */
  field_overrides?: {
    age_min?: number | null;
    age_max?: number | null;
    gender?: string | null;
    branches?: Array<{
      branch_id?: string;
      branch_name_clean: string;
      address_raw?: string | null;
      road?: string | null;
      subdistrict?: string | null;
      requested_qty: number;
      district_hint: string | null;
      province_hint: string | null;
      postal_code?: string | null;
      lat?: number | null;
      lng?: number | null;
      geocode_status?: 'unverified' | 'estimated' | 'confirmed' | 'not_found';
    }> | null;
    /** รายได้รวมที่ตั้งเอง (ของเดิม) — ใช้เมื่อไม่ได้ตั้งรายได้แบบแยกส่วน */
    total_income?: number | null;
    /** สวัสดิการ (20 ส.ค. 2569 เป็น freetext · ค่าเก่าเป็นคีย์ยังอ่านได้) */
    benefits?: string[] | null;
    /** รอบรับเงิน (4 ต.ค. 2569) — 'monthly' | 'weekly' | 'daily' · กติกาอยู่ `src/lib/payCycle.ts` */
    pay_cycles?: string[] | null;
    /** วันเวลาทำงานที่แก้เอง (6 ต.ค. 2569 · วางข้อความโพสต์) — ทับ `work_schedule` จาก ERP · กติกา `src/lib/postText.ts` */
    work_schedule?: string | null;
    /** คุณสมบัติผู้สมัคร (6 ต.ค. 2569) */
    requirements?: string[] | null;
    /** รายละเอียดงาน (6 ต.ค. 2569) — จุดรับ/ส่งนาย · รถที่ใช้ */
    job_details?: string[] | null;
    /** รายได้แบบแยกส่วนที่ตั้งเอง — โครงอยู่ที่ `src/lib/incomeBreakdown.ts` */
    income?: {
      period: 'daily' | 'monthly';
      lines: Array<{ label: string; amount: number }>;
      total: number | null;
    } | null;
    /** หน้าสาธารณะเห็นช่องไหน (22 ก.ย. 2569) — `false` = ซ่อน · ไม่มีคีย์ = โชว์ */
    public_visibility?: {
      income?: boolean;
      benefits?: boolean;
      ot?: boolean;
      boss_nationality?: boolean;
      required_date?: boolean;
      /** รายได้เฉลี่ย (ยอดของคนเก่า · 5 ต.ค. 2569) */
      average_income?: boolean;
    } | null;
    /**
     * รายได้ที่ผู้สมัครเห็น + AI พูด (เจ้าของ Choice 14 ต.ค. 2569 "เลือกทีละใบขอ" · "AI ต้องตาม")
     * 'total' = รายได้รวม · 'average' = รายได้เฉลี่ย · null/ไม่มี = ทั้งสอง (ค่าเริ่ม) · ฐานเงินเดือนขึ้นเสมอ
     */
    income_shown?: 'total' | 'average' | null;
  } | null;
}

export interface JobAssignment {
  id: string;
  job_id: string;
  candidate_id: string;
  candidate_name: string;
  assignment_type: 'start' | 'replacement' | 'trial';
  start_date: string;
  end_date?: string;
  status: 'sent' | 'passed' | 'failed' | 'started' | 'cancelled';
  trial_days?: number;
  created_at: string;
}

// ============ CANDIDATES ============
/** 1. พนักงานประจำ 2. WL (แสดงในเมนูพนักงาน WL) 3. EX */
export type CandidateStaffingTrack = 'regular' | 'wl' | 'ex';

export type CandidateStatus = 'inprocess' | 'drop' | 'done' | 'waiting_interview' | 'interviewed' | 'waiting_to_start' | 'no_job';
export type Gender = 'male' | 'female' | 'other';
export type YesNo = 'yes' | 'no';
export type DrivingResult = 'passed' | 'failed' | 'not_tested';

export interface Candidate {
  id: string;
  /** คำนำหน้า เช่น นาย นางสาว (ไม่บังคับ) */
  title_prefix?: string;
  first_name: string;
  last_name: string;
  phone: string;
  age: number;
  gender: Gender;
  drinking: YesNo;
  smoking: YesNo;
  tattoo: YesNo;
  van_driving: DrivingResult;
  sedan_driving: DrivingResult;
  address: string;
  lat?: number;
  lng?: number;
  application_date: string;
  first_contact_date?: string;
  first_work_date?: string;
  status: CandidateStatus;
  /** พนักงานประจำ (Ex) หรือ WL — ค่าเริ่มต้น ex */
  staffing_track?: CandidateStaffingTrack;
  responsible_recruiter?: string;
  risk_percentage: number;
  created_at: string;
}

export interface CandidateInterview {
  id: string;
  candidate_id: string;
  interview_date: string;
  location: string;
  client_name: string;
  attended: boolean;
  result?: 'passed' | 'failed' | 'pending';
  notes?: string;
}

export interface CandidateWorkHistory {
  id: string;
  candidate_id: string;
  client_name: string;
  work_type: 'replacement' | 'start';
  start_date: string;
  end_date?: string;
  status: 'completed' | 'ongoing' | 'cancelled';
}

// ============ AUDIT LOG ============
export interface AuditLog {
  id: string;
  user_id: string;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  old_value?: string;
  new_value?: string;
  timestamp: string;
}

// ============ REFERENCE DATA ============
export interface ReferenceData {
  id: string;
  category: string;
  value: string;
  label: string;
  is_active: boolean;
  sort_order: number;
}

// ============ HELPERS ============
export const WORK_STATUS_COLORS: Record<WorkStatus, string> = {
  normal_work: 'bg-status-normal',
  cancel_by_employee: 'bg-status-cancel-employee',
  late: 'bg-status-late',
  cancel_by_client: 'bg-status-cancel-client',
  no_show: 'bg-status-no-show',
  day_off: 'bg-muted',
  available: 'bg-secondary',
};

export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  normal_work: 'ปกติ',
  cancel_by_employee: 'ยกเลิก (พนง.)',
  late: 'มาสาย',
  cancel_by_client: 'ยกเลิก (ลูกค้า)',
  no_show: 'No Show',
  day_off: 'วันหยุด',
  available: 'ว่าง',
};

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  thai_executive: 'ผู้บริหารคนไทย',
  foreign_executive: 'ผู้บริหารต่างชาติ',
  central: 'ส่วนกลาง',
  valet_parking: 'Valet Parking',
};

export const JOB_CATEGORY_LABELS: Record<JobCategory, string> = {
  private: 'เอกชน',
  government: 'ราชการ',
  bank: 'ธนาคาร',
};

export const CANDIDATE_STATUS_LABELS: Record<CandidateStatus, string> = {
  inprocess: 'In Process',
  drop: 'Drop',
  done: 'Done',
  waiting_interview: 'รอสัมภาษณ์',
  interviewed: 'สัมภาษณ์แล้ว',
  waiting_to_start: 'รอเริ่มงาน',
  no_job: 'ไม่มีงาน',
};

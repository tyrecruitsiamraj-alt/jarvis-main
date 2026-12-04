/**
 * ═══ ใบลาออกฉุกเฉินที่ทีมคีย์เอง (เจ้าของ 4 ธ.ค. 2569 · migration 206) ═══
 * > "เรื่องคีย์ฉุกเฉินเพื่อ match คน" — ข้อความ "แจ้งลาออกกรณีฉุกเฉิน" มาก่อน ERP ออกใบขอ
 *
 * เป็น **ใบขอชั่วคราว** ตามคำของระบบ (ใบที่ทีมคีย์เอง ยังไม่เข้า ERP) ⇒ ใช้ช่องทางเดียวกับใบพรี:
 * id = `siamraj-pre:EMG-0001` · ธง `is_prequest` + `is_emergency` · รูปข้อมูลเดียวกับ `mapPrequestRow`
 * ⇒ ป้าย "ใบขอชั่วคราว" · คีย์ของที่บันทึกฝั่งเรา (id เต็ม) · ตัวจับคู่ · ตัวส่ง AI ใช้ของเดิมได้หมด
 * เลขขึ้นต้น `EMG-` ไม่ชนเลขใบพรีของ ERP (BU+ปีเดือน+ลำดับ)
 *
 * 🔴 กติกาเจ้าของ:
 * - ปุ่มอยู่แท็บจับคู่งาน · จำนวนคน/เพศ/อายุ/รายได้/ใบขับขี่ บังคับกรอก
 * - **ไม่นับ**ในตัวเลขขอมา/เหลือหาของหน้าภาพรวม ⇒ `listSiamrajUnitRequests` ใส่ให้เฉพาะผู้เรียกที่ขอ `withEmergency`
 *   (หน้าจับคู่ · ตัวส่ง AI) · เปิดใบเดียวด้วย id ได้เสมอ (`getSiamrajUnitRequestById`)
 * - ผูกกับใบจริงอัตโนมัติ = ขั้นที่ 2 (ยังไม่ทำ) · ตอนนี้ปิดใบเองจากหน้าจอ
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { siamrajSqlQuery } from './siamrajSqlServer.js';
import { normalizeSiamrajWorkAddress } from './siamrajSqlServerRequests.js';
import { inferJobTypeFromDescription } from './siamrajJobMapping.js';
import { jobAllowedByDepartmentScope, type DepartmentScope } from './departmentScope.js';

const TABLE = tableInAppSchema('emergency_requests');
export const EMERGENCY_NO_PREFIX = 'EMG-';
const PREQUEST_PREFIX = 'siamraj-pre:';

export const EMERGENCY_GENDERS = ['ชาย', 'หญิง', 'ไม่จำกัด'] as const;
/** ใบขับขี่ที่ต้องมี — "ไม่ต้องมี" สำหรับตำแหน่งที่ไม่ขับรถ */
export const EMERGENCY_LICENSES = ['ไม่ต้องมี', 'รถยนต์ส่วนบุคคล', 'ท.1', 'ท.2', 'ท.3', 'ท.4', 'รถจักรยานยนต์'] as const;

export type EmergencyRequestRow = {
  id: string;
  request_no: string;
  site_code: string;
  unit_name: string;
  department_code: string | null;
  position: string;
  headcount: number;
  required_date: Date | string;
  work_time: string | null;
  work_place: string;
  gender: string;
  age_min: number | null;
  age_max: number | null;
  income: number;
  license: string;
  vehicle: string | null;
  resigned_name: string | null;
  resigned_reason: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  status: 'open' | 'closed' | 'linked';
  created_by_name: string | null;
  /** ขั้น 2 (208): ใบจริงที่ผูกแล้ว · ใบจริงที่ตรงหลายใบรอคนเลือก */
  linked_job_id?: string | null;
  link_candidates?: Array<{ id: string; request_no: string; role: string; request_date: string | null }> | null;
  created_at: Date | string;
};

/** เลขใบ `EMG-0001` (ส่งมาแบบมี/ไม่มี `siamraj-pre:` ก็ได้) — ไม่ใช่ใบฉุกเฉิน = null */
export function emergencyNoOf(idOrNo: string | null | undefined): string | null {
  const t = String(idOrNo ?? '').trim();
  const no = t.startsWith(PREQUEST_PREFIX) ? t.slice(PREQUEST_PREFIX.length) : t;
  return /^EMG-\d{4,}$/.test(no) ? no : null;
}

export const isEmergencyId = (id: string | null | undefined): boolean => emergencyNoOf(id) !== null;

const ymd = (v: Date | string): string => {
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
};

/** แถวในตาราง → รูปเดียวกับใบขอชั่วคราวจาก ERP (`mapPrequestRow`) */
export function mapEmergencyRow(r: EmergencyRequestRow) {
  const reqDate = ymd(r.created_at);
  const requirements = [r.license === 'ไม่ต้องมี' ? null : `มีใบขับขี่ ${r.license}`].filter((x): x is string => Boolean(x));
  const details = [r.vehicle ? `รถ ${r.vehicle}` : null].filter((x): x is string => Boolean(x));
  return {
    id: `${PREQUEST_PREFIX}${r.request_no}`,
    externalId: r.request_no,
    source: 'siamraj' as const,
    readOnly: true,
    is_prequest: true as const,
    /** 🔴 ใบฉุกเฉินที่ทีมคีย์เอง — ตัวนับหน้าภาพรวมต้องข้าม · หน้าจับคู่ใช้เปิดปุ่มแก้/ปิดใบ */
    is_emergency: true as const,
    emergency_uuid: r.id,
    request_no: r.request_no,
    submittedByName: r.created_by_name ?? undefined,
    request_date: reqDate,
    created_at: new Date(r.created_at).toISOString(),
    required_date: ymd(r.required_date),
    unit_name: r.unit_name,
    site_code: r.site_code,
    department_code: r.department_code ?? undefined,
    location_address: r.work_place,
    work_place: r.work_place,
    work_schedule: r.work_time ?? undefined,
    job_details: details,
    requirements,
    license_required: r.license,
    vehicle_model: r.vehicle ?? undefined,
    contact_name: r.contact_name ?? undefined,
    contact_phone: r.contact_phone ?? undefined,
    resigned_employee_name: r.resigned_name ?? undefined,
    resigned_reason: r.resigned_reason ?? undefined,
    staff_title_name: r.position,
    job_description_code_1: r.position,
    age_range_min: r.age_min ?? undefined,
    age_range_max: r.age_max ?? undefined,
    gender_requirement: r.gender,
    request_positions: r.headcount,
    position_units: r.headcount,
    filled_positions: 0,
    cancelled_positions: 0,
    status: r.status === 'open' ? ('open' as const) : ('closed' as const),
    urgency: 'urgent' as const,
    total_income: r.income,
    rate_unit: 'M',
    job_type: inferJobTypeFromDescription(r.position),
    job_category: 'private' as const,
    penalty_per_day: 0,
    days_without_worker: 0,
    total_penalty: 0,
    /** ใบจริงที่ตรงหลายใบ — หน้าจับคู่ให้คนกดเลือก (ตรงใบเดียวระบบผูกเอง · `emergencyLink.ts`) */
    emergency_link_candidates: r.link_candidates ?? [],
  };
}

/** ใบฉุกเฉินนี้ผูกกับใบจริงแล้ว → id ใบจริง · ยังไม่ผูก/ไม่ใช่ใบฉุกเฉิน = null */
export async function emergencyLinkedJobId(idOrNo: string): Promise<string | null> {
  const no = emergencyNoOf(idOrNo);
  if (!no) return null;
  const { rows } = await dbQuery<{ linked_job_id: string | null }>(
    `select linked_job_id from ${TABLE} where request_no = $1 and status = 'linked' limit 1`,
    [no],
  );
  return rows[0]?.linked_job_id ?? null;
}

export type EmergencyJob = ReturnType<typeof mapEmergencyRow>;

/** ใบฉุกเฉินที่ยังเปิด ตามสิทธิ์แผนก — ตารางเล็ก อ่านสดทุกครั้ง (คีย์แล้วขึ้นทันที ไม่รอสำเนา) */
export async function listOpenEmergencyJobs(scope?: DepartmentScope): Promise<EmergencyJob[]> {
  // กรอง BU ที่ฐานก่อนตัดจำนวน (QA 5 ธ.ค. 2569 · เดิมตัด 200 ใบทั้งบริษัทก่อนแล้วค่อยกรอง = บาง BU มองไม่เห็นใบตัวเอง)
  const codes = !scope || scope.mode === 'all' ? null : scope.mode === 'none' ? [] : scope.codes;
  if (codes && codes.length === 0) return [];
  const { rows } = await dbQuery<EmergencyRequestRow>(
    `select * from ${TABLE} where status = 'open' and ($1::text[] is null or upper(btrim(department_code)) = any($1::text[]))
      order by created_at desc limit 500`,
    [codes ? codes.map((c) => c.toUpperCase()) : null],
  );
  return rows.map(mapEmergencyRow);
}

/** เปิดใบเดียว · `includeClosed` = หน้ารายละเอียด/เส้นแก้ไข (เส้น AI/จับคู่ห้ามส่ง) */
export async function getEmergencyJob(idOrNo: string, options?: { includeClosed?: boolean }): Promise<EmergencyJob | null> {
  const no = emergencyNoOf(idOrNo);
  if (!no) return null;
  const { rows } = await dbQuery<EmergencyRequestRow>(`select * from ${TABLE} where request_no = $1 limit 1`, [no]);
  const row = rows[0];
  if (!row) return null;
  if (row.status !== 'open' && !options?.includeClosed) return null;
  return mapEmergencyRow(row);
}

export type EmergencySite = { siteCode: string; unitName: string; departmentCode: string | null; workPlace: string | null };

/**
 * รหัสไซต์ → ชื่อหน่วยงาน · BU · ที่ทำงานจากใบขอล่าสุดของไซต์ (อ่าน ERP อย่างเดียว)
 * ไม่พบไซต์ = null
 */
export async function lookupEmergencySite(siteCode: string): Promise<EmergencySite | null> {
  const code = siteCode.trim().toUpperCase();
  if (!/^[0-9A-Z]{4,20}$/.test(code)) return null;
  const rows = await siamrajSqlQuery<{
    site_code: string;
    site_name: string | null;
    department_code: string | null;
    customer_name: string | null;
    wp1: string | null;
    wp2: string | null;
    wp3: string | null;
  }>(
    `SELECT TOP 1 RTRIM(SS.site_code) AS site_code, RTRIM(SS.site_name) AS site_name, RTRIM(SS.department_code) AS department_code,
            (SELECT TOP 1 z.customer_name FROM st_site_contract_p1 z WHERE z.contract_no = A.contract_no) AS customer_name,
            LTRIM(RTRIM(B.work_place1)) AS wp1, LTRIM(RTRIM(B.work_place2)) AS wp2, LTRIM(RTRIM(B.work_place3)) AS wp3
       FROM ms_site SS
       LEFT JOIN st_request_head A ON A.site_code = SS.site_code
       LEFT JOIN st_request_p2 B ON B.request_no = A.request_no
      WHERE SS.site_code = @code
      ORDER BY A.request_date DESC`,
    { code },
  );
  const r = rows[0];
  if (!r) return null;
  const place = normalizeSiamrajWorkAddress([r.wp1, r.wp2, r.wp3].filter((x) => x && x.trim()).join(' '));
  return {
    siteCode: r.site_code,
    unitName: (r.customer_name || r.site_name || r.site_code).trim(),
    departmentCode: r.department_code?.trim() || null,
    workPlace: place || null,
  };
}

export type EmergencyInput = {
  site_code: string;
  unit_name: string;
  department_code: string | null;
  position: string;
  headcount: number;
  required_date: string;
  work_time: string | null;
  work_place: string;
  gender: string;
  age_min: number | null;
  age_max: number | null;
  income: number;
  license: string;
  vehicle: string | null;
  resigned_name: string | null;
  resigned_reason: string | null;
  contact_name: string | null;
  contact_phone: string | null;
};

const str = (v: unknown, max = 300): string | null => {
  const s = typeof v === 'string' ? v.normalize('NFC').trim() : '';
  return s ? s.slice(0, max) : null;
};
const int = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[,\s]/g, '')) : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** ตรวจช่องจากฟอร์ม — คืนค่าที่สะอาด หรือรายการช่องที่ขาด (คำบนจอ) */
export function parseEmergencyInput(body: Record<string, unknown>): { ok: true; value: Omit<EmergencyInput, 'unit_name' | 'department_code'> } | { ok: false; missing: string[] } {
  const v = {
    site_code: (str(body.site_code, 20) ?? '').toUpperCase(),
    position: str(body.position, 120) ?? '',
    headcount: int(body.headcount) ?? 0,
    required_date: str(body.required_date, 10) ?? '',
    work_time: str(body.work_time, 120),
    work_place: str(body.work_place, 500) ?? '',
    gender: str(body.gender, 20) ?? '',
    age_min: int(body.age_min),
    age_max: int(body.age_max),
    income: int(body.income) ?? 0,
    license: str(body.license, 40) ?? '',
    vehicle: str(body.vehicle, 120),
    resigned_name: str(body.resigned_name, 160),
    resigned_reason: str(body.resigned_reason, 160),
    contact_name: str(body.contact_name, 160),
    contact_phone: str(body.contact_phone, 40),
  };
  const ageOk = (a: number | null) => a === null || (a >= 15 && a <= 80);
  const missing = [
    !/^[0-9A-Z]{4,20}$/.test(v.site_code) ? 'รหัสไซต์' : null,
    !v.position ? 'ตำแหน่ง' : null,
    !(v.headcount >= 1 && v.headcount <= 999) ? 'จำนวนคน' : null,
    !/^\d{4}-\d{2}-\d{2}$/.test(v.required_date) ? 'วันที่ต้องการ' : null,
    !v.work_place ? 'สถานที่ทำงาน' : null,
    !(EMERGENCY_GENDERS as readonly string[]).includes(v.gender) ? 'เพศ' : null,
    (v.age_min === null && v.age_max === null) || !ageOk(v.age_min) || !ageOk(v.age_max) || (v.age_min !== null && v.age_max !== null && v.age_min > v.age_max)
      ? 'อายุ'
      : null,
    !(v.income > 0) ? 'รายได้' : null,
    !(EMERGENCY_LICENSES as readonly string[]).includes(v.license) ? 'ใบขับขี่' : null,
  ].filter((x): x is string => Boolean(x));
  return missing.length ? { ok: false, missing } : { ok: true, value: v };
}

const COLS = [
  'site_code', 'unit_name', 'department_code', 'position', 'headcount', 'required_date', 'work_time', 'work_place',
  'gender', 'age_min', 'age_max', 'income', 'license', 'vehicle', 'resigned_name', 'resigned_reason', 'contact_name', 'contact_phone',
] as const;

/** ชื่อเล่นของคนคีย์ (ชุดเดียวกับคนนำเข้า) — ไม่มี = ส่วนหน้า @ ของอีเมล (QA 5 ธ.ค. 2569 · เดิมโชว์อีเมลเต็ม) */
async function nicknameOf(userId: string, email: string | null): Promise<string | null> {
  const fallback = email ? email.split('@')[0] : null;
  try {
    const { rows } = await dbQuery<{ n: string | null }>(
      `select coalesce(nullif(btrim(nickname), ''), nullif(btrim(full_name), '')) as n from ${tableInAppSchema('users')} where id::text = $1 limit 1`,
      [userId],
    );
    return rows[0]?.n ?? fallback;
  } catch {
    return fallback;
  }
}

export async function createEmergencyRequest(input: EmergencyInput, actor: { id: string; name: string | null }): Promise<EmergencyRequestRow> {
  const vals = COLS.map((c) => input[c]);
  const name = await nicknameOf(actor.id, actor.name);
  const { rows } = await dbQuery<EmergencyRequestRow>(
    `insert into ${TABLE} (${COLS.join(', ')}, created_by, created_by_name)
     values (${COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${COLS.length + 1}, $${COLS.length + 2})
     returning *`,
    [...vals, actor.id, name],
  );
  return rows[0];
}

export async function getEmergencyRow(no: string): Promise<EmergencyRequestRow | null> {
  const { rows } = await dbQuery<EmergencyRequestRow>(`select * from ${TABLE} where request_no = $1 limit 1`, [no]);
  return rows[0] ?? null;
}

export async function updateEmergencyRequest(no: string, input: EmergencyInput): Promise<EmergencyRequestRow | null> {
  const vals = COLS.map((c) => input[c]);
  const { rows } = await dbQuery<EmergencyRequestRow>(
    `update ${TABLE} set ${COLS.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now()
      where request_no = $1 and status = 'open' returning *`,
    [no, ...vals],
  );
  return rows[0] ?? null;
}

export async function closeEmergencyRequest(no: string, actorId: string): Promise<EmergencyRequestRow | null> {
  const { rows } = await dbQuery<EmergencyRequestRow>(
    `update ${TABLE} set status = 'closed', closed_at = now(), closed_by = $2, updated_at = now()
      where request_no = $1 and status = 'open' returning *`,
    [no, actorId],
  );
  return rows[0] ?? null;
}

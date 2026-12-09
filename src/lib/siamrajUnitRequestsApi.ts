import { apiFetch, HttpError } from '@/lib/apiFetch';
import { readErrorMessage, readJsonSafe } from '@/lib/api';
import type { JobRequest } from '@/types';
import type { WorkFlowMonth, WorkFlowRow } from '@/lib/dashboard/workFlow';

export type SiamrajFeedMeta = {
  enabled: boolean;
  dbSource?: 'postgres' | 'sqlserver' | null;
  // ไม่รับ host/database/schema ของ DB มาฝั่ง client อีกต่อไป (กันหลุด infra) — ใช้แค่ boolean
  sqlServerConfigured?: boolean;
  readOnly: boolean;
  mode: string;
};

export async function fetchSiamrajFeedMeta(): Promise<SiamrajFeedMeta> {
  const r = await apiFetch('/api/siamraj/unit-requests?meta=1', { cache: 'no-store' });
  /**
   * 🔴 อ่าน meta ไม่ได้ = feed ล้ม ห้ามแปลว่า "ปิดอยู่" (QA 5 ต.ค. 2569: บอร์ดสลับไปอ่าน /api/jobs ตารางเก่าเงียบ ๆ
   * ขึ้น "ทั้งหมด 11 · ประกาศ 0" แทน 346 ใบ ไม่มีคำเตือนสักบรรทัด) · ปิดจริง server ตอบ 200 + enabled:false
   */
  if (!r.ok) throw new HttpError(r.status, 'อ่านใบขอจากระบบงานหลักไม่ได้');
  return readJsonSafe<SiamrajFeedMeta>(r);
}

/**
 * ผลของการโหลดใบขอ + **อายุของข้อมูล**
 *
 * 🔴 ฝั่ง server อ่านผ่านสำเนาอายุสั้น (เส้นนี้ช้า 10-60 วิและตายบ่อย) จึงต้องบอกคนใช้งาน
 * ตรง ๆ ว่ากำลังดูของเมื่อไหร่ — ของเก่าที่บอกอายุ ดีกว่าจอค้างหรือจอพัง
 * แต่ **ห้ามแอบส่งของเก่าเงียบ ๆ** (ดูหัวไฟล์ `api/_lib/unitRequestCache.ts`)
 */
export type UnitRequestsResult = {
  items: JobRequest[];
  /** ข้อมูลชุดนี้ไปเอามาจากระบบงานหลักเมื่อกี่วินาทีที่แล้ว — `null` = ไม่รู้ */
  ageSeconds: number | null;
  /**
   * `stale-revalidating` = สำเนาเกินอายุ ฝั่ง server ตอบของเก่ามาก่อนแล้วกำลังเติมของใหม่
   * (ระบบงานหลักยังดี แค่ช้า) · `stale-after-error` = ถามใหม่ไม่สำเร็จ เลยหยิบสำเนาเก่ามาให้
   */
  source: 'live' | 'cache' | 'stale-revalidating' | 'stale-after-error' | null;
};

export async function fetchSiamrajUnitRequestsWithMeta(
  limit = 200,
  opts: { fresh?: boolean } = {},
): Promise<UnitRequestsResult> {
  const qs = `limit=${limit}${opts.fresh ? '&fresh=1' : ''}`;
  const r = await apiFetch(`/api/siamraj/unit-requests?${qs}`, { cache: 'no-store' });
  if (!r.ok) {
    throw new HttpError(r.status, await readErrorMessage(r, 'โหลดใบขอจาก Siamraj ไม่สำเร็จ'));
  }
  const rawAge = r.headers.get('x-data-age-seconds');
  const age = rawAge === null ? null : Number(rawAge);
  return {
    items: await readJsonSafe<JobRequest[]>(r),
    ageSeconds: Number.isFinite(age) ? age : null,
    source: (r.headers.get('x-data-source') as UnitRequestsResult['source']) ?? null,
  };
}

/** รูปเดิม — ที่เรียกอยู่แล้วไม่ต้องแก้ */
export async function fetchSiamrajUnitRequests(limit = 200): Promise<JobRequest[]> {
  return (await fetchSiamrajUnitRequestsWithMeta(limit)).items;
}

export async function fetchSiamrajUnitRequest(id: string): Promise<JobRequest> {
  /**
   * 🔴 `cache: 'no-store'` — ตัวนี้เคยเป็นเส้นเดียวในไฟล์ที่ไม่ได้ใส่ (แก้ 22 ก.ย. 2569)
   * ⇒ บันทึกเสร็จแล้วเปิดใบเดิมซ้ำ เบราว์เซอร์คืนคำตอบเก่าจากแคชของตัวเอง
   * = ค่าที่เพิ่งบันทึกไม่โผล่ ทั้งที่ลงฐานครบ ("บันทึกแล้วหาย")
   */
  const r = await apiFetch(`/api/siamraj/unit-requests?id=${encodeURIComponent(id)}`, {
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดรายละเอียดใบขอไม่สำเร็จ'));
  return readJsonSafe<JobRequest>(r);
}

export type SiamrajThroughputRecord = {
  /** เลขที่ใบขอ**ดิบ** — คีย์จัดกลุ่ม ห้ามตัดนำหน้าทิ้ง */
  requestNo?: string;
  /** id เต็มของใบขอ (`siamraj-sql:<เลขดิบ>`) — ใช้เปิดใบจาก drill-down */
  jobId?: string;
  /** เลขที่ใบขอแบบที่โชว์บนจอ */
  requestNoDisplay?: string;
  unitName?: string;
  siteCode?: string;
  requiredDate?: string | null;
  leadKind?: 'retroactive' | 'urgent' | 'advance';
  /** รหัส BU ของไซต์ — ใช้กรอง KPI เข้ามา/ปิด/ยกเลิก ตาม BU ที่เลือก */
  departmentCode?: string;
  requestDate: string;
  closureDate: string | null;
  positionUnits: number;
  isOpen: boolean;
  kind?: 'filled' | 'cancelled' | 'remaining';
  requestActionName?: string;
  requestActionCode?: string;
  lifecycleKind?: 'resignation' | 'replacement' | 'increase_headcount' | 'new_site' | 'other';
};

export async function fetchSiamrajThroughput(from: string, to: string): Promise<SiamrajThroughputRecord[]> {
  const params = new URLSearchParams({ throughput: '1', from, to });
  const r = await apiFetch(`/api/siamraj/unit-requests?${params}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดสถิติขอ/ปิดไม่สำเร็จ'));
  const data = await readJsonSafe<SiamrajThroughputRecord[]>(r);
  return Array.isArray(data) ? data : [];
}

/**
 * ปิดแล้ว/ยกเลิกตามวันเหตุการณ์ + แจ้งเข้าในช่วง (เจ้าของ 30 พ.ย. 2569) — กล่อง "ปิดแล้ว"/"ยกเลิก" ของสถานะทำงาน
 * `records[].closureDate` = วันแจ้งเข้าคนสุดท้าย (ปิดแล้ว) / วันยกเลิก · `informs` = ใบแจ้งเข้าในช่วงต่อใบขอ
 */
export type SiamrajDoneEvents = { records: SiamrajThroughputRecord[]; informs: Array<{ requestNo: string; departmentCode?: string; count: number }> };
export async function fetchSiamrajDoneEvents(from: string, to: string): Promise<SiamrajDoneEvents> {
  const params = new URLSearchParams({ done: '1', from, to });
  const r = await apiFetch(`/api/siamraj/unit-requests?${params}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดยอดปิดแล้วตามวันแจ้งเข้าไม่สำเร็จ'));
  const data = await readJsonSafe<SiamrajDoneEvents>(r);
  return { records: Array.isArray(data?.records) ? data.records : [], informs: Array.isArray(data?.informs) ? data.informs : [] };
}

/** สถานะทำงานแบบสมการเดียว (30 พ.ย. 2569) — แถวรายใบของช่วง ยกมา · ขอใหม่ · หาได้ · ยกเลิก · เหลือหา (`src/lib/dashboard/workFlow.ts`) */
export async function fetchDashboardWorkFlow(from: string, to: string): Promise<{ rows: WorkFlowRow[]; months: WorkFlowMonth[] }> {
  const params = new URLSearchParams({ flow: '1', from, to });
  const r = await apiFetch(`/api/siamraj/unit-requests?${params}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดสมการใบขอไม่สำเร็จ'));
  const data = await readJsonSafe<{ rows?: WorkFlowRow[]; months?: WorkFlowMonth[] }>(r);
  return { rows: Array.isArray(data?.rows) ? data.rows : [], months: Array.isArray(data?.months) ? data.months : [] };
}

/** รายการใบขอที่ปิด/แจ้งเข้าในช่วง — สำหรับ drill-down การ์ด "ปิดใบขอ" (position_units = จำนวนที่ปิด) */
export async function fetchSiamrajClosedRequests(from: string, to: string, limit?: number): Promise<JobRequest[]> {
  const params = new URLSearchParams({ closed: '1', from, to });
  if (limit) params.set('limit', String(limit));
  const r = await apiFetch(`/api/siamraj/unit-requests?${params}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดรายการใบขอที่ปิดไม่สำเร็จ'));
  const data = await readJsonSafe<JobRequest[]>(r);
  return Array.isArray(data) ? data : [];
}

/** บันทึกผู้รับผิดชอบ (สรรหา/คัดสรร) ของใบขอ Siamraj — เก็บใน PostgreSQL ฝั่ง Jarvis */
export async function saveSiamrajUnitAssignment(
  requestNo: string,
  payload: {
    recruiter_name?: string | null;
    screener_name?: string | null;
    opl_name?: string | null;
    online_name?: string | null;
  },
): Promise<void> {
  const r = await apiFetch('/api/siamraj/unit-assignments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_no: requestNo, ...payload }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'บันทึกผู้รับผิดชอบไม่สำเร็จ'));
}

export async function saveUnitRequestNote(requestNo: string, note: string): Promise<void> {
  await saveUnitRequestMeta(requestNo, { note: note.trim() || null });
}

export type UnitBranchOverride = {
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
};
export type UnitFieldOverrides = {
  /**
   * รายได้ที่ผู้สมัครเห็น + AI พูด (เจ้าของ Choice 14 ต.ค. 2569 "เลือกทีละใบขอ" · "AI ต้องตาม")
   * 'total' = รายได้รวม · 'average' = รายได้เฉลี่ย · null/ไม่มี = ทั้งสอง (ค่าเริ่ม) · ฐานเงินเดือนขึ้นเสมอ
   */
  income_shown?: 'total' | 'average' | null;
  age_min?: number | null;
  age_max?: number | null;
  gender?: string | null;
  branches?: UnitBranchOverride[] | null;
  /**
   * ค่าที่เจ้าหน้าที่แก้เองเพื่อให้ประกาศสาธารณะถูกต้อง (17 ส.ค. 2569)
   * null = กลับไปใช้ค่าจาก ERP · ต้องตรงกับ `UnitFieldOverrides` ฝั่ง API
   * (`api/_lib/siamrajUnitNotes.ts`) ไม่งั้น sanitizer ตัดทิ้งเงียบ
   */
  province?: string | null;
  district?: string | null;
  subdistrict?: string | null;
  total_income?: number | null;
  /** ตั้งแต่ 20 ส.ค. 2569 เก็บเป็นข้อความอิสระ (freetext จำกัด 5 รายการ) · คีย์เก่ายังอ่านได้ */
  benefits?: string[] | null;
  /** รอบรับเงิน (4 ต.ค. 2569) — 'monthly' | 'weekly' | 'daily' · กติกาอยู่ `src/lib/payCycle.ts` */
  pay_cycles?: string[] | null;
  /** วันเวลาทำงาน + คุณสมบัติ (6 ต.ค. 2569) — ต้องตรงกับฝั่ง API (`siamrajUnitNotes.ts`) */
  work_schedule?: string | null;
  requirements?: string[] | null;
  /** รายละเอียดงาน (6 ต.ค. 2569) — จุดรับ/ส่งนาย · รถที่ใช้ */
  job_details?: string[] | null;
  /** ข้อความประกาศที่แก้ใน Autopost (28 ต.ค. 2569) — ขึ้นหน้าสมัครด้วย · ต้องตรงกับ `siamrajUnitNotes.ts` */
  post_caption?: string | null;
  /** ข้อความโพสต์ที่แก้ (8 ธ.ค. 2569) — แยกจากการ์ดผู้สมัคร · ต้องตรงกับ `siamrajUnitNotes.ts` */
  post_text?: string | null;
  /** รายได้แบบแยกส่วน — โครง/เพดานอยู่ที่ `src/lib/incomeBreakdown.ts` */
  income?: import('@/lib/incomeBreakdown').IncomeBreakdown | null;
  /**
   * หน้าสาธารณะเห็นช่องไหนบ้าง (22 ก.ย. 2569) — `false` = ซ่อนทั้งช่อง
   * ไม่มีคีย์ = โชว์ · ต้องตรงกับ shape ฝั่ง API (`siamrajUnitNotes.ts`) ไม่งั้น sanitizer ตัดทิ้ง
   */
  public_visibility?: {
    income?: boolean;
    benefits?: boolean;
    ot?: boolean;
    boss_nationality?: boolean;
    required_date?: boolean;
  } | null;
};

export async function saveUnitRequestMeta(
  requestNo: string,
  payload: {
    note?: string | null;
    send_replacement?: boolean | null;
    replacement_spare?: boolean;
    parser_override_text?: string | null;
    field_overrides?: UnitFieldOverrides | null;
  },
): Promise<void> {
  const r = await apiFetch('/api/siamraj/unit-notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_no: requestNo, ...payload }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'บันทึกข้อมูลใบขอไม่สำเร็จ'));
}

/**
 * เขียน `field_overrides` **เฉพาะบางคีย์** โดยอ่านก้อนล่าสุดจากฐานก่อนต่อ (26 ก.ย. 2569)
 *
 * 🔴 API เขียนทับทั้งก้อน (ไม่ merge) — ป๊อปไล่งานมีหลายขั้นที่เขียนก้อนเดียวกัน
 * (ขั้น 1 เพศ · ขั้น 2 ที่อยู่ · ขั้น 3 รายได้) ถ้าเอาสำเนาในจอมาต่อแล้วอีกขั้นเพิ่ง
 * auto-save ไป จะทับของขั้นนั้นหายเงียบ ๆ (อาการ "บันทึกแล้วหาย" ที่เจ้าของเจอมาแล้ว)
 * @returns ก้อนที่เพิ่งบันทึก — เอาไปแปะในจอต่อได้เลย
 */
export async function saveUnitFieldOverridesPatch(
  requestNo: string,
  patch: Partial<UnitFieldOverrides>,
): Promise<UnitFieldOverrides> {
  const r = await apiFetch(`/api/siamraj/unit-notes?request_no=${encodeURIComponent(requestNo)}`, {
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'อ่านข้อมูลล่าสุดของใบขอไม่สำเร็จ'));
  const current = (await r.json()) as { field_overrides?: UnitFieldOverrides | null };
  const next: UnitFieldOverrides = { ...(current.field_overrides ?? {}), ...patch };
  await saveUnitRequestMeta(requestNo, { field_overrides: next });
  return next;
}

export type UnitWorkStatusPersonPayload = {
  first_name: string;
  last_name: string;
  status_date?: string | null;
};

export type UnitWorkStatusPayload = {
  status: string;
  persons?: UnitWorkStatusPersonPayload[];
  person_first_name?: string | null;
  person_last_name?: string | null;
  status_date?: string | null;
};

export type UnitWorkStatusRecord = UnitWorkStatusPayload & {
  request_no: string;
  persons?: UnitWorkStatusPersonPayload[];
  /** ชื่อที่เก็บไว้ตอนดำเนินการ (3 พ.ย. 2569) */
  held_persons?: UnitWorkStatusPersonPayload[];
  updated_at: string | null;
};

export async function saveUnitRequestWorkStatus(
  requestNo: string,
  payload: UnitWorkStatusPayload,
): Promise<UnitWorkStatusRecord> {
  const r = await apiFetch('/api/siamraj/unit-work-status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_no: requestNo, ...payload }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'บันทึกสถานะทำงานไม่สำเร็จ'));
  return readJsonSafe<UnitWorkStatusRecord>(r);
}

/**
 * คีย์ที่ใช้ผูกของที่เราบันทึกเอง (หมายเหตุ · ผู้รับผิดชอบ · สถานะทำงาน · field overrides)
 * เข้ากับใบขอของระบบงานหลัก
 *
 * 🔴 **`request_no` มาก่อน `externalId`** (แก้ 22 ก.ย. 2569 — เจ้าของแจ้งว่า
 * *"ใบขอเวลากรอก หรือ แก้ไขต่างๆ มันไม่บันทึก บันทึกแล้วชอบหาย"*)
 *
 * ของเดิมเรียง `externalId || request_no` แต่ฝั่งอ่านกลับ (`attachNotes` /
 * `attachAssignments` ใน `api/_handlers/siamraj-unit-requests.ts`) เรียง
 * `request_no || externalId` — **สลับกัน**
 *
 * ปกติไม่มีใครเห็นปัญหาเพราะสองค่านี้เท่ากัน แต่ ERP บางแถวเก็บ `request_no`
 * เป็น**ตัวเลขล้วน** (`6907001`) แล้วเราเติม prefix ให้ตอนแสดงผล (`SQ6907001`)
 * ⇒ `externalId` = `6907001` · `request_no` = `SQ6907001` ⇒ **เขียนคีย์หนึ่ง
 * อ่านอีกคีย์หนึ่ง** ⇒ ลงฐานครบแต่หน้าจอไม่เห็น = "บันทึกแล้วหาย"
 *
 * หลักฐานในฐาน production: ใบเดียวกันมีทั้ง `6907001` และ `SQ6907001`
 * อยู่ใน `siamraj_unit_notes` / `siamraj_unit_assignments` พร้อมกัน
 *
 * ⚠️ ของเก่าที่เขียนด้วยคีย์เลขล้วนยังอ่านได้ — ฝั่งอ่านกลับหาทั้งสองรูป
 *
 * ═══════════════════════════════════════════════════════════════════════
 * 🔴 **ใบขอล่วงหน้าใช้ id เต็มเป็นคีย์** (23 ก.ย. 2569 — เจ้าของแจ้ง
 * *"ใบขอที่เลขเหมือนกันทำไมแก้แล้วมันดันซ้ำกัน แก้ใบไหนก็ควรขึ้นแค่ของใบนั้นสิ"*)
 *
 * ใบขอจริง (`siamraj-sql:`) กับใบขอล่วงหน้า (`siamraj-pre:`) **เลขที่ใบซ้ำกันได้**
 * เพราะสองระบบใช้รูปเดียวกัน (BU+ปีเดือน+running) · วัดจริง 23 ก.ย.: เปิดอยู่
 * 279 ใบจริง + 11 ใบล่วงหน้า ชนกัน 1 เลข (`OPL6909001` — ใบจริงคือ "ลาออก/ยาสกาว่า"
 * ส่วนใบล่วงหน้าคือ "เปิดไซด์/คุณอังคาร" คนละเรื่องกันสิ้นเชิง)
 * ⇒ คีย์ด้วยเลขเปล่า = สองใบใช้แถวเดียวกัน แก้ใบหนึ่งขึ้นอีกใบ
 *
 * ⚠️ **ใบขอจริงยังใช้เลขเปล่าเหมือนเดิม** — ตั้งใจ เพราะของเก่า 1,990+ แถวเขียนไว้
 * ด้วยเลขเปล่า (และบางแถวเป็นเลขล้วนแบบไม่มี prefix ดูย่อหน้าบน) เปลี่ยนคีย์ใบจริง
 * = ของที่คนบันทึกไว้หายทั้งกอง · แยกเฉพาะใบล่วงหน้าพอ เพราะฝั่งที่ชนคือใบล่วงหน้า
 */
export function unitRequestNoteKey(job: JobRequest): string {
  const id = (job.id || '').trim();
  if (id.startsWith(PREQUEST_ID_PREFIX)) return id;
  return (job.request_no || job.externalId || job.id).trim();
}

/** ขึ้นต้น id ของใบขอล่วงหน้า — ต้องตรงกับ `PREQUEST_ID_PREFIX` ฝั่ง API */
export const PREQUEST_ID_PREFIX = 'siamraj-pre:';

/** คีย์นี้เป็นของใบขอล่วงหน้าไหม — ใช้ได้ทั้งฝั่งอ่านและฝั่งเขียน */
export function isPrequestKey(key: string): boolean {
  return (key || '').trim().startsWith(PREQUEST_ID_PREFIX);
}

export function isSiamrajJob(job: JobRequest): boolean {
  return (
    job.source === 'siamraj' ||
    job.id.startsWith('siamraj:') ||
    job.id.startsWith('siamraj-sql:') ||
    // ใบขอล่วงหน้า (17 ส.ค. 2569) — ไม่รู้จัก prefix นี้ = ลิงก์เปิดใบพาไป /jobs/<id> ซึ่งไม่มีหน้า
    job.id.startsWith('siamraj-pre:')
  );
}

export function siamrajExternalId(job: JobRequest): string | null {
  if (job.externalId) return job.externalId;
  if (job.id.startsWith('siamraj-sql:')) return job.id.slice('siamraj-sql:'.length);
  if (job.id.startsWith('siamraj-pre:')) return job.id.slice('siamraj-pre:'.length);
  if (job.id.startsWith('siamraj:')) return job.id.slice('siamraj:'.length);
  return null;
}

/**
 * คีย์ใบขอที่ใบสมัครเก็บไว้ (`job_applications.job_id`) — ใบสมัครเก็บด้วย id เต็ม `siamraj-sql:OPL…`
 * แต่ route หน้ารายละเอียดใบขอเป็นเลขเปล่า · มี id จากใบขอที่โหลดได้ = ใช้ตัวนั้น · ไม่มี = เติม prefix ให้เลขเปล่า
 * (QA 17 ต.ค. 2569: แท็บผู้สมัคร/การติดต่อขึ้น 0 ทุกใบเพราะส่งเลขเปล่าไปค้น)
 */
export function applicationsJobKey(routeId: string, loadedJobId?: string | null): string {
  const loaded = (loadedJobId || '').trim();
  if (loaded) return loaded;
  const raw = (routeId || '').trim();
  return raw.includes(':') ? raw : `siamraj-sql:${raw}`;
}

/** ผู้รับผิดชอบของ **ทุกใบ** — Dashboard ใช้กรองกราฟ/การ์ดตามเจ้าหน้าที่ (18 ส.ค. 2569) */
export async function fetchAllUnitAssignees(): Promise<
  Array<{
    request_no: string;
    recruiter_name: string | null;
    screener_name: string | null;
    opl_name: string | null;
    online_name: string | null;
  }>
> {
  const r = await apiFetch('/api/siamraj/unit-assignments?all=1', { cache: 'no-store' });
  if (!r.ok) return [];
  const data = await readJsonSafe<{ items?: Array<{ request_no: string; recruiter_name: string | null; screener_name: string | null; opl_name: string | null; online_name: string | null }> }>(r);
  return Array.isArray(data.items) ? data.items : [];
}

/**
 * ประวัติ "ใครแก้อะไรไป" ของใบขอ (เจ้าของสั่ง 18 ส.ค. 2569 ค่ำ)
 * อ่านจาก audit_logs ผ่านเส้น scoped — โหลดพัง = คืน [] (ประวัติล้มห้ามพาหน้าหลักล้ม)
 */
export async function fetchUnitEditLog(
  requestNo: string,
): Promise<import('@/lib/unitEditLog').UnitEditLogItem[]> {
  const r = await apiFetch(
    `/api/siamraj/unit-history?request_no=${encodeURIComponent(requestNo)}`,
    { cache: 'no-store' },
  );
  if (!r.ok) throw new Error(`โหลดประวัติไม่สำเร็จ (HTTP ${r.status})`);
  const data = await readJsonSafe<{ items?: import('@/lib/unitEditLog').UnitEditLogItem[] }>(r);
  return Array.isArray(data.items) ? data.items : [];
}

/**
 * รายชื่อ **หน่วยงานทั้งชุด** (ตั้งแต่ปี 2567) — กล่องเลือกหน่วยงานของหน้า Follow
 * เจ้าของแจ้ง 18 ส.ค. 2569 ว่ากล่องเดิมขึ้นไม่ครบเพราะยุบมาจากใบขอที่ยังเปิดเท่านั้น
 * โหลดพัง = คืน [] แล้วกล่องถอยไปใช้ชุดจากใบขอเปิดเหมือนเดิม (ห้ามบล็อกงาน)
 */
export async function fetchAllUnitOptions(): Promise<import('@/lib/boardUnitPicker').BoardUnitOption[]> {
  const r = await apiFetch('/api/siamraj/unit-requests?units=1', { cache: 'no-store' });
  if (!r.ok) return [];
  const data = await readJsonSafe<{
    items?: Array<{
      siteCode: string;
      unitName: string;
      openRequests: number;
      totalRequests: number;
      lastRequestDate: string | null;
      sampleRequestNo: string | null;
    }>;
  }>(r);
  return (data.items ?? []).map((u) => ({
    siteCode: u.siteCode,
    unitName: u.unitName,
    openRequests: Number(u.openRequests) || 0,
    // ชุดนี้ไม่มีรายละเอียดอัตรา/ตำแหน่ง — ตัวที่มีใบขอเปิดจะถูกทับด้วยชุดละเอียดตอน merge
    remainingPositions: 0,
    sampleRequestNo: u.sampleRequestNo,
    roles: [],
    totalRequests: Number(u.totalRequests) || 0,
    lastRequestDate: u.lastRequestDate,
  }));
}

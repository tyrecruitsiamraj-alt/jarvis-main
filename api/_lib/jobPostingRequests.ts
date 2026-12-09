import { dbQuery, isPgUniqueViolation } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { phoneBoxPausedSince, type PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts.js';

const table = tableInAppSchema('job_posting_requests');
const MAX_TEXT = 400;
const MAX_LONG_TEXT = 2000;

export type JobPostingStatus = 'pending' | 'in_progress' | 'posted' | 'completed' | 'filled' | 'cancelled' | 'rejected';
export type JobPostingRequestType = 'content' | 'scraping';
/** `rejected` = So Scraping ตีกลับ — บนจอ "ไม่สำเร็จ" (157 · 20 ต.ค. 2569 · คำเปลี่ยน 4 พ.ย. 2569) */
const STATUSES: JobPostingStatus[] = ['pending', 'in_progress', 'posted', 'completed', 'filled', 'cancelled', 'rejected'];
const REQUEST_TYPES: JobPostingRequestType[] = ['content', 'scraping'];
/**
 * สถานะที่ถือว่า "ยังเปิดอยู่" — กันสร้างคำขอซ้ำต่อใบขอเดียวกัน (ตรงกับ partial unique index 157)
 * 🔴 20 ต.ค. 2569 เจ้าของ Choice "ได้ หลังโพสต์แล้ว" ⇒ ถอด posted ออก (เดิม 080 รวม posted = โพสต์แล้วสั่งรอบใหม่ไม่ได้)
 */
const ACTIVE_STATUSES: JobPostingStatus[] = ['pending', 'in_progress'];

export type JobPostingRequest = {
  id: string;
  job_id: string;
  request_no: string | null;
  request_type: JobPostingRequestType;
  status: JobPostingStatus;
  reason: string | null;
  notes: string | null;
  requested_by_user_id: string | null;
  requested_by_name: string | null;
  /** ข้อมูลใบขอ (ตำแหน่ง/พื้นที่/รายได้ ฯลฯ) ที่แนบไว้ตอนสร้าง — null สำหรับคำขอเก่าก่อนมีฟีเจอร์ */
  job_snapshot: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

type Row = {
  id: string;
  job_id: string;
  request_no: string | null;
  request_type: string;
  status: string;
  reason: string | null;
  notes: string | null;
  requested_by_user_id: string | null;
  requested_by_name: string | null;
  job_snapshot?: unknown;
  created_at: string | Date;
  updated_at: string | Date;
};

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COLS_BASE =
  'id, job_id, request_no, request_type, status, reason, notes, requested_by_user_id, requested_by_name, created_at, updated_at';
/**
 * รายการ (บอร์ด · ตัวแจ้งเตือน · ประวัติใบ) ไม่ดึงผลรายกลุ่มของ phone-box (`phone_box_posts`) — 3 ธ.ค. 2569 เจ้าของ "หน้าสรรหาโหลดช้ามาก"
 * ก้อนนี้โตเป็น 3.2 MB จาก ~3,000 โพสต์ตั้งแต่เริ่มเก็บ 2 ธ.ค. · หน้ากล่องงานดึงทั้งก้อนทุกครั้งที่เปิด (เส้นนี้ 7–12 วิ)
 * ⇒ ใช้เฉพาะตอนเปิดสถานะ phone-box ของใบเดียว (`getJobPostingRequestById`) · ตัวเฝ้า/ยอดต่อใบอ่านด้วย SQL ของตัวเอง
 */
const COLS = `${COLS_BASE}, job_snapshot - 'phone_box_posts' as job_snapshot`;
const COLS_FULL = `${COLS_BASE}, job_snapshot`;

function isMissingTable(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /job_posting_requests/i.test(msg) && /(does not exist|relation)/i.test(msg);
}

/** คอลัมน์ job_snapshot ยังไม่ถูก migrate (055) — อ่านแบบไม่มี snapshot แทน */
function isMissingSnapshotCol(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /job_snapshot/i.test(msg) && /(column|does not exist)/i.test(msg);
}

/** SELECT ที่ fallback อ่านแบบไม่มี job_snapshot เมื่อ env ยังไม่ migrate 055 */
async function selectPostings(tail: string, params: unknown[], opts: { phoneBoxPosts?: boolean } = {}): Promise<JobPostingRequest[]> {
  try {
    const { rows } = await dbQuery<Row>(`select ${opts.phoneBoxPosts ? COLS_FULL : COLS} from ${table} ${tail}`, params);
    return rows.map(mapRow);
  } catch (e) {
    if (isMissingSnapshotCol(e)) {
      const { rows } = await dbQuery<Row>(`select ${COLS_BASE} from ${table} ${tail}`, params);
      return rows.map(mapRow);
    }
    throw e;
  }
}

function toIso(v: string | Date | null): string {
  if (v == null) return '';
  return v instanceof Date ? v.toISOString() : String(v);
}

function trimTo(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}

function mapRow(r: Row): JobPostingRequest {
  return {
    id: r.id,
    job_id: r.job_id,
    request_no: r.request_no,
    request_type: REQUEST_TYPES.includes(r.request_type as JobPostingRequestType)
      ? (r.request_type as JobPostingRequestType)
      : 'content',
    status: (STATUSES as string[]).includes(r.status) ? (r.status as JobPostingStatus) : 'pending',
    reason: r.reason,
    notes: r.notes,
    requested_by_user_id: r.requested_by_user_id,
    requested_by_name: r.requested_by_name,
    job_snapshot:
      r.job_snapshot && typeof r.job_snapshot === 'object'
        ? (r.job_snapshot as Record<string, unknown>)
        : null,
    created_at: toIso(r.created_at),
    updated_at: toIso(r.updated_at),
  };
}

export function normalizeJobPostingStatus(v: unknown): JobPostingStatus | null {
  return typeof v === 'string' && (STATUSES as string[]).includes(v) ? (v as JobPostingStatus) : null;
}

export function normalizeJobPostingRequestType(v: unknown): JobPostingRequestType | null {
  return typeof v === 'string' && REQUEST_TYPES.includes(v as JobPostingRequestType)
    ? (v as JobPostingRequestType)
    : null;
}

/**
 * คำขอที่ยัง active อยู่ของใบขอนี้ (ถ้ามี)
 * ระบุ `requestType` = ดูเฉพาะประเภทนั้น (Content กับ Scraping มีพร้อมกันได้ตั้งแต่ 080)
 */
export async function getActiveJobPostingForJob(
  jobId: string,
  requestType?: JobPostingRequestType,
): Promise<JobPostingRequest | null> {
  const key = jobId.trim();
  if (!key) return null;
  try {
    const rows = requestType
      ? await selectPostings(
          `where job_id = $1 and status = ANY($2::text[]) and request_type = $3
             order by created_at desc limit 1`,
          [key, ACTIVE_STATUSES, requestType],
        )
      : await selectPostings(
          `where job_id = $1 and status = ANY($2::text[]) order by created_at desc limit 1`,
          [key, ACTIVE_STATUSES],
        );
    return rows[0] ?? null;
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

/** คำขอ active ทุกประเภทของใบขอนี้ — หน้าเว็บใช้ตัดสินว่าปุ่มไหนควรซ่อน */
export async function listActiveJobPostingsForJob(jobId: string): Promise<JobPostingRequest[]> {
  const key = jobId.trim();
  if (!key) return [];
  try {
    return await selectPostings(
      `where job_id = $1 and status = ANY($2::text[]) order by created_at desc`,
      [key, ACTIVE_STATUSES],
    );
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

/**
 * คำขอล่าสุดต่อประเภทของใบนี้ (ทุกสถานะ) — ป๊อปประกาศโชว์ผลที่ So Scraping เขียนกลับ (โพสต์แล้ว / เสร็จ / ไม่สำเร็จ)
 * ไม่ใช่แค่ที่ยังเปิด (20 ต.ค. 2569 เจ้าของ: "สั่งแล้วดูไม่ได้จะตามงานยังไง")
 */
export async function listLatestJobPostingsForJob(jobId: string): Promise<JobPostingRequest[]> {
  const key = jobId.trim();
  if (!key) return [];
  try {
    const rows = await selectPostings(`where job_id = $1 order by created_at desc limit 50`, [key]);
    return latestPerType(rows);
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

function latestPerType(rows: JobPostingRequest[]): JobPostingRequest[] {
  const seen = new Set<string>();
  const out: JobPostingRequest[] = [];
  for (const r of rows) {
    const k = `${r.job_id}|${r.request_type}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

/** ป้ายสถานะบนการ์ดกล่องงาน — คำขอล่าสุดต่อ (ใบ, ประเภท) ย้อน `days` วัน */
export async function listLatestJobPostingsForBoard(days = 90): Promise<JobPostingRequest[]> {
  try {
    // ใบล่าสุดต่อ (ใบ, ประเภท) เลือกที่ฐาน (3 ธ.ค. 2569 หน้าช้า) — เดิมดึงทุกใบ 90 วันพร้อม snapshot มาทิ้งที่ server
    const rows = await selectPostings(
      `where id in (select distinct on (job_id, request_type) id from ${table}
                     where created_at > now() - make_interval(days => $1::int)
                     order by job_id, request_type, created_at desc)
       order by created_at desc limit 5000`,
      [days],
    );
    return latestPerType(rows);
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

/**
 * คำขอที่สถานะเพิ่งเปลี่ยนเป็น โพสต์แล้ว / เสร็จ / ไม่สำเร็จ — ตัวแจ้งเตือนคนสั่ง (กันซ้ำด้วย dedupe_key ของแจ้งเตือน)
 */
export async function listRecentlyResolvedJobPostings(hours = 48): Promise<JobPostingRequest[]> {
  try {
    return await selectPostings(
      `where status in ('posted', 'completed', 'rejected') and requested_by_user_id is not null
         and (updated_at > now() - make_interval(hours => $1::int) or created_at > now() - interval '14 days')
       order by updated_at desc limit 500`,
      // So Scraping อาจไม่แตะ updated_at ตอนเปลี่ยนสถานะ ⇒ ดูคำขอ 14 วันล่าสุดด้วย (แจ้งครั้งเดียวด้วย dedupe_key)
      [hours],
    );
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

export type ListJobPostingsFilter = { status?: JobPostingStatus };

/** รายการคำขอทั้งหมด (สำหรับหน้าให้ทีมอื่นมาหยิบงานต่อ) */
export async function listJobPostingRequests(filter?: ListJobPostingsFilter): Promise<JobPostingRequest[]> {
  try {
    if (filter?.status) {
      return await selectPostings(`where status = $1 order by created_at desc`, [filter.status]);
    }
    return await selectPostings(`order by created_at desc`, []);
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

export type CreateJobPostingInput = {
  jobId: string;
  requestNo?: string | null;
  requestType?: JobPostingRequestType;
  reason?: unknown;
  userId?: string | null;
  userName?: string | null;
  /** ข้อมูลใบขอ (ตำแหน่ง/พื้นที่/รายได้ ฯลฯ) แนบให้ทีมคอนเทนต์ปลายทาง — เก็บลง job_snapshot */
  jobSnapshot?: Record<string, unknown> | null;
  /**
   * สถานะตอนสร้าง — ไม่ส่ง = pending (So Scraping หยิบเฉพาะ pending)
   * 'in_progress' = ใบที่ Jarvis ส่ง phone-box เอง (18 พ.ย. 2569) — So Scraping ต้องไม่เห็นเป็นงานรอทำแม้ชั่วขณะ
   */
  initialStatus?: 'in_progress';
};

/**
 * สร้างคำขอโพสหางานใหม่ — ถ้ามีคำขอ active **ประเภทเดียวกัน** อยู่แล้ว คืนอันเดิม (ไม่สร้างซ้ำ)
 * กันซ้ำสองชั้น: เช็คก่อน insert + partial unique index กันแข่งกันเขียนพร้อมกัน
 *
 * ⚠️ ตั้งแต่ migration 080 กันซ้ำระดับ **(ใบขอ, ประเภท)** ไม่ใช่ระดับใบขอ —
 * ใบเดียวส่งได้ทั้ง Content และ Scraping (เจ้าของสั่ง 13 ส.ค. 2569) · ของเดิมกด
 * ประเภทที่สองแล้วได้คำขอเดิมกลับมาเงียบ ๆ = ปุ่มที่กดแล้วไม่เกิดอะไร
 */
export async function createJobPostingRequest(input: CreateJobPostingInput): Promise<JobPostingRequest> {
  const jobId = input.jobId.trim();
  if (!jobId) throw new Error('job_id is required');

  const existing = await getActiveJobPostingForJob(jobId, input.requestType ?? 'content');
  if (existing) return existing;

  const userId = input.userId && uuidRe.test(input.userId) ? input.userId : null;
  const snapshot =
    input.jobSnapshot && typeof input.jobSnapshot === 'object' ? JSON.stringify(input.jobSnapshot) : null;
  const params = [
    jobId,
    trimTo(input.requestNo, MAX_TEXT),
    input.requestType ?? 'content',
    trimTo(input.reason, MAX_LONG_TEXT),
    userId,
    trimTo(input.userName, MAX_TEXT),
    snapshot,
    input.initialStatus ?? 'pending',
  ];

  const insert = (withSnapshot: boolean) =>
    dbQuery<Row>(
      withSnapshot
        ? `insert into ${table} (job_id, request_no, request_type, reason, requested_by_user_id, requested_by_name, job_snapshot, status)
           values ($1, $2, $3, $4, $5::uuid, $6, $7::jsonb, $8)
           returning ${COLS}`
        : `insert into ${table} (job_id, request_no, request_type, reason, requested_by_user_id, requested_by_name)
           values ($1, $2, $3, $4, $5::uuid, $6)
           returning ${COLS_BASE}`,
      withSnapshot ? params : params.slice(0, 6),
    );

  try {
    let rows: Row[];
    try {
      ({ rows } = await insert(true));
    } catch (e) {
      // ยังไม่ migrate 055 (ไม่มีคอลัมน์ job_snapshot) — เก็บแบบเดิมไปก่อน ไม่ให้ผู้ใช้พัง
      const msg = e instanceof Error ? e.message : String(e);
      if (!/job_snapshot/i.test(msg)) throw e;
      ({ rows } = await insert(false));
    }
    return mapRow(rows[0]);
  } catch (e) {
    if (isPgUniqueViolation(e)) {
      // unique index ระดับ (job_id, request_type) ตั้งแต่ migration 080 — ต้องกู้ด้วย
      // requestType เดิม ไม่งั้นคืนคำขอ active "ประเภทไหนก็ได้" (ล่าสุด) กลับไป → กด Scraping
      // แต่ได้ id ของคำขอ Content คนละใบ (เหมือนตอนเช็คก่อน insert ที่ :203)
      const race = await getActiveJobPostingForJob(jobId, input.requestType ?? 'content');
      if (race) return race;
    }
    throw e;
  }
}

/** อัปเดตสถานะ/หมายเหตุของคำขอ (เช่น รับไปทำ → in_progress, โพสแล้ว → posted, ได้คนแล้ว → filled) */
/** คำขอตาม id — ใช้เช็คสิทธิ์ BU ก่อนแก้ (request_no ของคำขอต้องอยู่ในแผนกที่ผู้ใช้เห็นได้) */
export async function getJobPostingRequestById(id: string): Promise<JobPostingRequest | null> {
  const key = id.trim();
  if (!key || !uuidRe.test(key)) return null;
  try {
    // ใบเดียว = ดึงครบรวมผล phone-box (ป๊อปสถานะ phone-box อ่าน/เขียนช่องนี้)
    const rows = await selectPostings(`where id = $1 limit 1`, [key], { phoneBoxPosts: true });
    return rows[0] ?? null;
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

export async function updateJobPostingRequest(
  id: string,
  patch: { status?: unknown; notes?: unknown },
): Promise<JobPostingRequest | null> {
  const key = id.trim();
  if (!key || !uuidRe.test(key)) throw new Error('valid job posting id is required');

  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (patch.status !== undefined) {
    const status = normalizeJobPostingStatus(patch.status);
    if (!status) throw new Error('invalid status');
    sets.push(`status = $${idx++}`);
    params.push(status);
  }
  if (patch.notes !== undefined) {
    sets.push(`notes = $${idx++}`);
    params.push(trimTo(patch.notes, MAX_LONG_TEXT));
  }
  if (sets.length === 0) throw new Error('nothing to update');

  sets.push('updated_at = now()');
  params.push(key);

  const setSql = sets.join(', ');
  try {
    const { rows } = await dbQuery<Row>(
      `update ${table} set ${setSql} where id = $${idx} returning ${COLS}`,
      params,
    );
    return rows[0] ? mapRow(rows[0]) : null;
  } catch (e) {
    if (!isMissingSnapshotCol(e)) throw e;
    const { rows } = await dbQuery<Row>(
      `update ${table} set ${setSql} where id = $${idx} returning ${COLS_BASE}`,
      params,
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }
}

/**
 * ยกเลิกใบที่ค้าง (ยังเป็น pending) แล้วสั่งใหม่ได้ (เจ้าของ 4 พ.ย. 2569 ฉบับ 9) — DB ตัดสินด้วย `where status = 'pending'`
 * So Scraping เริ่มงานไปแล้ว (in_progress ฯลฯ) = ยกเลิกไม่ได้ คืนสถานะปัจจุบัน · ใบ cancelled So Scraping ไม่หยิบไปทำ
 */
export async function cancelPendingJobPostingRequest(
  id: string,
  notes: string,
): Promise<{ ok: true; item: JobPostingRequest } | { ok: false; status: JobPostingStatus | null }> {
  const key = id.trim();
  if (!key || !uuidRe.test(key)) throw new Error('valid job posting id is required');
  const { rows } = await dbQuery<Row>(
    `update ${table} set status = 'cancelled', notes = $2, updated_at = now() where id = $1 and status = 'pending' returning ${COLS_BASE}`,
    [key, trimTo(notes, MAX_LONG_TEXT)],
  );
  if (rows[0]) return { ok: true, item: mapRow(rows[0]) };
  const cur = await getJobPostingRequestById(key);
  return { ok: false, status: cur?.status ?? null };
}


/** เติมค่าเข้า job_snapshot (เช่น เลขคำขอของ phone-box หลังส่ง · 18 พ.ย. 2569) — ค่าเดิมคงไว้ */
export async function mergeJobPostingSnapshot(id: string, patch: Record<string, unknown>): Promise<void> {
  if (!uuidRe.test(id.trim())) return;
  await dbQuery(`update ${table} set job_snapshot = coalesce(job_snapshot, '{}'::jsonb) || $2::jsonb, updated_at = now() where id = $1`, [
    id.trim(),
    JSON.stringify(patch),
  ]);
}

/**
 * บัญชี phone-box ที่ถูกพักอยู่ (9 ธ.ค. 2569 · ป๊อปเตือนแทนคำว่า "ใช้ได้") — accountId → เวลาใบล่าสุดที่ตีกลับเพราะพัก
 * ดูใบล่าสุด 3 ใบต่อบัญชีใน 14 วัน (อ่านอย่างเดียว · ตัดสินที่ `phoneBoxPausedSince`)
 */
export async function listPhoneBoxPausedAccounts(): Promise<Map<string, string>> {
  const { rows } = await dbQuery<{ acc: string; created_at: Date | string; posts: unknown }>(
    `select acc, created_at, posts from (
       select job_snapshot->>'phone_box_account_id' as acc, created_at, job_snapshot->'phone_box_posts' as posts,
              row_number() over (partition by job_snapshot->>'phone_box_account_id' order by created_at desc) as rn
         from ${table}
        where job_snapshot->>'sent_via' = 'phone-box' and job_snapshot->>'phone_box_account_id' is not null
          and created_at > now() - interval '14 days'
     ) x where rn <= 3 order by acc, created_at desc`,
  );
  const byAcc = new Map<string, Array<{ created_at: string; posts: PhoneBoxTrackedPost[] }>>();
  for (const r of rows) {
    const list = byAcc.get(r.acc) ?? [];
    list.push({ created_at: new Date(r.created_at).toISOString(), posts: Array.isArray(r.posts) ? (r.posts as PhoneBoxTrackedPost[]) : [] });
    byAcc.set(r.acc, list);
  }
  const out = new Map<string, string>();
  for (const [acc, list] of byAcc) {
    const since = phoneBoxPausedSince(list);
    if (since) out.set(acc, since);
  }
  return out;
}

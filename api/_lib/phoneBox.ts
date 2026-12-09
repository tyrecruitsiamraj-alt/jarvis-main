/**
 * ═══ phone-box — มือถือโพสต์กลุ่ม Facebook (เจ้าของ 16 พ.ย. 2569 "ฉันจะใส่กุญแจให้ ถ้าใส่แล้วนายเช็คได้ไหม") ═══
 * https://phone-box.sosiamraj.com · header `Authorization: Bearer <key>` · เรียกจาก server เท่านั้น ไม่ส่ง key ไปหน้าจอ
 * - key + URL ใส่ที่ ตั้งค่า › เชื่อมระบบภายนอก (ตาราง `app_outbound_api_keys` เข้ารหัสตัวเดียวกับ So Scraping)
 * - อ่าน: health · devices · accounts · กลุ่มของแต่ละบัญชี
 * - สั่งโพสต์ (18 พ.ย. 2569 เจ้าของ "ยิงไป phone box ... ไม่ปนไปกับ RM009 เพื่อลดโอกาสถูกปิด"):
 *   บัญชีที่ติ๊กไว้ (`phone_box_post_accounts` · ตั้งค่า › เชื่อมระบบภายนอก) — Autopost ที่เลือกบัญชีนี้ส่ง POST /v1/posts
 *   ทีละกลุ่มแทน So Scraping · กติกาเจ้าของ 17 พ.ย.: ได้ 202 = นับว่าโพสต์แล้ว · ห้ามส่งซ้ำ (request_id เดิมเท่านั้น)
 */
import { dbQuery, isPgUndefinedTable } from './postgres.js';
import { parsePhoneBoxPost, phoneBoxGroupNamesOf } from '../../src/lib/phoneBoxPosts.js';
import { tableInAppSchema } from './schema.js';
import { decryptApiKey, encryptApiKey } from './aiSettingsStore.js';

const KEYS = tableInAppSchema('app_outbound_api_keys');
export const PHONE_BOX_KEY_NAME = 'phone-box';
export const PHONE_BOX_DEFAULT_BASE_URL = 'https://phone-box.sosiamraj.com';
const TIMEOUT_MS = 10_000;

type KeyRow = { base_url: string; key_enc: string | null; key_hint: string | null; updated_by: string | null; updated_at: Date | string | null };

export class PhoneBoxError extends Error {
  constructor(message: string) {
    super(message);
  }
}

async function loadRow(): Promise<KeyRow | null> {
  try {
    const { rows } = await dbQuery<KeyRow>(`select base_url, key_enc, key_hint, updated_by, updated_at from ${KEYS} where name = $1`, [PHONE_BOX_KEY_NAME]);
    return rows[0] ?? null;
  } catch (e) {
    if (isPgUndefinedTable(e)) return null;
    throw e;
  }
}

export type PhoneBoxKeyView = { configured: boolean; hint: string | null; base_url: string; updated_by: string | null; updated_at: string | null };

export async function getPhoneBoxKeyView(): Promise<PhoneBoxKeyView> {
  const r = await loadRow();
  return {
    configured: Boolean(r?.key_enc && decryptApiKey(r.key_enc)),
    hint: r?.key_hint ?? null,
    base_url: r?.base_url ?? PHONE_BOX_DEFAULT_BASE_URL,
    updated_by: r?.updated_by ?? null,
    updated_at: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

/** key ที่บันทึกไว้ (ถอดแล้ว) · ไม่มี = null */
export async function savedPhoneBoxKey(): Promise<string | null> {
  return decryptApiKey((await loadRow())?.key_enc ?? null);
}

/** บันทึก key/URL — ไม่ส่ง key = คงตัวเดิม · clear = ลบ */
export async function savePhoneBoxKey(input: { key: string | null; baseUrl: string; clear: boolean }, by: string | null): Promise<void> {
  const enc = input.key ? encryptApiKey(input.key) : null;
  const hint = input.key ? (input.key.length <= 8 ? '••••' : `••••${input.key.slice(-4)}`) : null;
  await dbQuery(
    `insert into ${KEYS} (name, base_url, key_enc, key_hint, updated_by, updated_at)
     values ($1, $2, $3, $4, $5, now())
     on conflict (name) do update set
       base_url = excluded.base_url,
       key_enc = case when $6 then null when $3::text is not null then $3 else ${KEYS}.key_enc end,
       key_hint = case when $6 then null when $3::text is not null then $4 else ${KEYS}.key_hint end,
       updated_by = excluded.updated_by, updated_at = now()`,
    [PHONE_BOX_KEY_NAME, input.baseUrl, enc, hint, by, input.clear],
  );
}

export type PhoneBoxDevice = {
  serial: string;
  accountId: string | null;
  accountName: string | null;
  online: boolean;
  adbState: string;
  facebookOpen: boolean | null;
  groups: number | null;
  groupsMapped: number | null;
};
export type PhoneBoxStatus = { ok: true; status: string; onlineDevices: number; devices: PhoneBoxDevice[] } | { ok: false; message: string };

type RawDevice = {
  serial?: unknown;
  account_id?: unknown;
  account_name?: unknown;
  adb_state?: unknown;
  device_online?: unknown;
  facebook_foreground?: unknown;
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** อุปกรณ์จาก /v1/devices → แถวบนจอ (ยังไม่มีกลุ่ม) */
export function devicesOf(body: unknown): PhoneBoxDevice[] {
  const list = (body as { devices?: unknown } | null)?.devices;
  if (!Array.isArray(list)) return [];
  return (list as RawDevice[]).map((d) => ({
    serial: str(d.serial) ?? '—',
    accountId: str(d.account_id),
    accountName: str(d.account_name),
    online: d.device_online === true,
    adbState: str(d.adb_state) ?? '—',
    facebookOpen: typeof d.facebook_foreground === 'boolean' ? d.facebook_foreground : null,
    groups: null,
    groupsMapped: null,
  }));
}

async function getJson(baseUrl: string, path: string, key: string, fetchImpl: typeof fetch): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: ctrl.signal });
  } catch {
    throw new PhoneBoxError('ติดต่อ phone-box ไม่ได้ ลองใหม่อีกครั้ง');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new PhoneBoxError('กุญแจ phone-box ไม่ถูกต้อง');
  if (res.status === 503) throw new PhoneBoxError('phone-box ตอบว่าเครื่องหลักยังไม่พร้อม (503)');
  if (!res.ok) throw new PhoneBoxError(`phone-box ตอบ ${res.status} ลองใหม่อีกครั้ง`);
  return res.json().catch(() => null);
}

export type PhoneBoxAccountState = { paused: boolean; reason: string | null; until: string | null };

/**
 * สถานะพักบัญชีจาก GET /v1/accounts (phone-box เปิดให้ 9 ธ.ค. 2569 หลังคำขอของ Jarvis)
 * `posting_paused` · `paused_reason` (ไทย) · `paused_until` (ISO หรือ null) · คีย์ = account_id
 */
export function accountStatesOf(body: unknown): Map<string, PhoneBoxAccountState> {
  const out = new Map<string, PhoneBoxAccountState>();
  const list = (body as { accounts?: unknown } | null)?.accounts;
  if (!Array.isArray(list)) return out;
  for (const a of list as Array<Record<string, unknown>>) {
    const id = str(a.account_id);
    if (!id) continue;
    const until = str(a.paused_until);
    out.set(id, { paused: a.posting_paused === true, reason: str(a.paused_reason), until: until && Number.isFinite(Date.parse(until)) ? until : null });
  }
  return out;
}

/** อ่านสถานะพักของทุกบัญชี (GET อย่างเดียว) · อ่านไม่ได้ = throw ให้ผู้เรียกตัดสิน */
export async function readPhoneBoxAccountStates(baseUrl: string, key: string, fetchImpl: typeof fetch = fetch): Promise<Map<string, PhoneBoxAccountState>> {
  return accountStatesOf(await getJson(baseUrl, '/v1/accounts', key, fetchImpl));
}

/** อ่านสถานะทั้งหมด (GET อย่างเดียว) — เครื่อง · บัญชีที่ผูก · จำนวนกลุ่มของแต่ละบัญชี */
export async function readPhoneBoxStatus(baseUrl: string, key: string, fetchImpl: typeof fetch = fetch): Promise<PhoneBoxStatus> {
  try {
    const health = (await getJson(baseUrl, '/v1/health', key, fetchImpl)) as { status?: unknown; online_devices?: unknown } | null;
    const devices = devicesOf(await getJson(baseUrl, '/v1/devices', key, fetchImpl));
    for (const d of devices) {
      if (!d.accountId) continue;
      const g = (await getJson(baseUrl, `/v1/accounts/${encodeURIComponent(d.accountId)}/groups`, key, fetchImpl)) as { groups?: unknown } | null;
      const groups = Array.isArray(g?.groups) ? (g.groups as Array<{ destination_mapped?: unknown }>) : [];
      d.groups = groups.length;
      d.groupsMapped = groups.filter((x) => x?.destination_mapped === true).length;
    }
    return {
      ok: true,
      status: str(health?.status) ?? '—',
      onlineDevices: typeof health?.online_devices === 'number' ? health.online_devices : devices.filter((d) => d.online).length,
      devices,
    };
  } catch (e) {
    if (e instanceof PhoneBoxError) return { ok: false, message: e.message };
    throw e;
  }
}

/** ชื่อกลุ่มของบัญชีที่ phone-box (GET อย่างเดียว) · อ่านไม่ได้ = null — ใช้จำกัดกลุ่มในป๊อป Autopost (25 พ.ย. 2569) */
export async function readPhoneBoxAccountGroupNames(baseUrl: string, key: string, accountId: string, fetchImpl: typeof fetch = fetch): Promise<string[] | null> {
  try {
    return phoneBoxGroupNamesOf(await getJson(baseUrl, `/v1/accounts/${encodeURIComponent(accountId)}/groups`, key, fetchImpl));
  } catch {
    return null;
  }
}

/* ═══ บัญชีที่ Autopost ส่งผ่าน phone-box ═══ */
const ROUTES = tableInAppSchema('phone_box_post_accounts');

export type PhoneBoxRoute = { accountId: string; accountName: string; enabled: boolean; updatedBy: string | null; updatedAt: string | null };

export async function listPhoneBoxRoutes(): Promise<PhoneBoxRoute[]> {
  try {
    const { rows } = await dbQuery<{ account_id: string; account_name: string; enabled: boolean; updated_by: string | null; updated_at: Date | string | null }>(
      `select account_id, account_name, enabled, updated_by, updated_at from ${ROUTES} order by account_name`,
    );
    return rows.map((r) => ({
      accountId: r.account_id,
      accountName: r.account_name,
      enabled: r.enabled,
      updatedBy: r.updated_by,
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    }));
  } catch (e) {
    if (isPgUndefinedTable(e)) return [];
    throw e;
  }
}

/** ติ๊ก/ถอนบัญชีจากหน้าตั้งค่า — ชื่อบัญชีใช้จับคู่กับบัญชีของ So Scraping ที่เลือกใน Autopost */
export async function setPhoneBoxRoute(input: { accountId: string; accountName: string; enabled: boolean }, by: string | null): Promise<void> {
  await dbQuery(
    `insert into ${ROUTES} (account_id, account_name, enabled, updated_by, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (account_id) do update set account_name = excluded.account_name, enabled = excluded.enabled,
       updated_by = excluded.updated_by, updated_at = now()`,
    [input.accountId, input.accountName, input.enabled, by],
  );
}

const nameKey = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** บัญชีของ So Scraping ที่เลือก (ชื่อ) → บัญชี phone-box ที่เปิดส่งไว้ · ไม่ตรง = null (ไป So Scraping ตามเดิม) */
export function phoneBoxRouteFor(routes: readonly PhoneBoxRoute[], accountName: string | null | undefined): PhoneBoxRoute | null {
  const k = nameKey(accountName);
  if (!k) return null;
  return routes.find((r) => r.enabled && nameKey(r.accountName) === k) ?? null;
}

export type PhoneBoxPostResult = {
  requestId: string;
  groupName: string;
  ok: boolean;
  status: number | null;
  postId: string | null;
  message: string | null;
  /** จากคำตอบ 2xx (2 ธ.ค. 2569 — ตัวเฝ้าอ่านต่อจาก status_url) */
  statusUrl?: string | null;
  postStatus?: string | null;
};

/** ส่งซ้ำได้กี่ครั้งเมื่อเครือข่ายขัดข้อง/phone-box ตอบ 5xx — **request_id เดิมเสมอ** (phone-box กันซ้ำด้วยตัวนี้) */
export const PHONE_BOX_SEND_TRIES = 3;

/**
 * POST /v1/posts หนึ่งกลุ่ม — ตอบ 2xx = ส่งแล้ว · 4xx = บอกเหตุ ไม่ลองซ้ำ
 * เครือข่ายขัดข้อง/หมดเวลา/5xx = ลองซ้ำด้วย request_id เดิม (เจ้าของ 2 ธ.ค. 2569 ข้อ 2 · ไม่สร้างคำขอใหม่)
 */
export async function sendPhoneBoxPost(
  baseUrl: string,
  key: string,
  body: { request_id: string; account_id: string; group_name: string; content: string },
  fetchImpl: typeof fetch = fetch,
  waitMs = 1_500,
): Promise<PhoneBoxPostResult> {
  const base = { requestId: body.request_id, groupName: body.group_name };
  let last: PhoneBoxPostResult = { ...base, ok: false, status: null, postId: null, message: 'ติดต่อ phone-box ไม่ได้' };
  for (let attempt = 1; attempt <= PHONE_BOX_SEND_TRIES; attempt += 1) {
    if (attempt > 1 && waitMs > 0) await new Promise((r) => setTimeout(r, waitMs * (attempt - 1)));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}/v1/posts`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch {
      last = { ...base, ok: false, status: null, postId: null, message: 'ติดต่อ phone-box ไม่ได้' };
      continue;
    } finally {
      clearTimeout(timer);
    }
    const json = (await res.json().catch(() => null)) as { message?: unknown; error?: unknown; detail?: unknown } | null;
    if (res.ok) {
      const p = parsePhoneBoxPost(json);
      return { ...base, ok: true, status: res.status, postId: p.post_id ?? null, message: null, statusUrl: p.status_url ?? null, postStatus: p.status ?? null };
    }
    // 423 = บัญชีถูกพักระหว่างเปิดป๊อปกับกดส่ง (phone-box 9 ธ.ค. 2569) — message เป็นไทยมาแล้ว ส่งต่อตรง ๆ ไม่ลองซ้ำ
    const message = str(json?.message) ?? str(json?.error) ?? str(json?.detail) ?? `phone-box ตอบ ${res.status}`;
    last = { ...base, ok: false, status: res.status, postId: null, message };
    if (res.status < 500) return last;
  }
  return last;
}

export type PhoneBoxPostView = { postId: string; groupName: string | null; status: string; published: boolean | null; reason: string | null };

/** สถานะคำขอโพสต์ (GET /v1/posts/{id}) — อ่านอย่างเดียว */
export async function readPhoneBoxPost(baseUrl: string, key: string, postId: string, fetchImpl: typeof fetch = fetch): Promise<PhoneBoxPostView> {
  const b = (await getJson(baseUrl, `/v1/posts/${encodeURIComponent(postId)}`, key, fetchImpl)) as {
    status?: unknown;
    group_name?: unknown;
    published?: unknown;
    reason?: unknown;
  } | null;
  return {
    postId,
    groupName: str(b?.group_name),
    status: str(b?.status) ?? '—',
    published: typeof b?.published === 'boolean' ? b.published : null,
    reason: str(b?.reason),
  };
}

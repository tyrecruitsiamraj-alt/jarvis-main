/**
 * ═══ So Scraping options API — บัญชี · กลุ่ม · เครื่อง · บัญชี JobThai/JobBKK (เจ้าของ 26 ต.ค. 2569 "ทำเลย ตามเอกสาร") ═══
 * GET {base_url}/api/integrations/jarvis/options · header `x-api-key` — เรียกจาก server เท่านั้น ไม่ส่ง key ไปหน้าจอ
 * - ดึงใหม่ทุกครั้งที่เปิดฟอร์ม/กดส่ง (เอกสาร: ข้อมูลเปลี่ยนตลอด ห้าม cache)
 * - key ใส่ที่ ตั้งค่า › เชื่อมระบบภายนอก (ตาราง `app_outbound_api_keys` · migration 163 · เข้ารหัสตัวเดียวกับ ai_connections)
 * - ยังไม่ได้ใส่ key = อ่านจากฐานของ So Scraping แบบเดิม (`source: 'db'`) — ทางถอยจนกว่าจะได้ key
 * - ใส่ key แล้วเรียกไม่ได้ (401 / ล่ม) = บอกตรง ๆ ไม่ถอยไปฐานเงียบ ๆ
 */
import { getPhoneBoxKeyView, listPhoneBoxRoutes, phoneBoxRouteFor, readPhoneBoxAccountGroupNames, readPhoneBoxAccountStates, savedPhoneBoxKey } from './phoneBox.js';
import { limitToPhoneBoxGroups } from '../../src/lib/phoneBoxPosts.js';
import { dbQuery, isPgUndefinedTable } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { decryptApiKey, encryptApiKey } from './aiSettingsStore.js';
import { listSoAccountDepartments, listSoGroups, listSoAccounts, listSoWorkers } from './soScrapingGroups.js';
import { phoneBoxPausedWarning, soProvincesOf } from '../../src/lib/soScraping.js';
import { parseSoOptions, withSoDepartments, type SoOptions } from '../../src/lib/soScraping.js';

const KEYS = tableInAppSchema('app_outbound_api_keys');
export const SO_OPTIONS_KEY_NAME = 'so-scraping';
export const SO_DEFAULT_BASE_URL = 'https://so-scraping.vercel.app';
export const SO_OPTIONS_PATH = '/api/integrations/jarvis/options';
export const SO_START_PATH = '/api/integrations/jarvis/start';
const TIMEOUT_MS = 10_000;
/**
 * เริ่มงานรอนานกว่าอ่านข้อมูล (8 ธ.ค. 2569) — So Scraping ตอบ start ช้าได้ถึง ~18 วิ (วัดจากเวลาที่รอบเครื่องเกิดจริง) (ตรวจรายชื่อใบ + เข้าคิวเครื่อง)
 * เดิมใช้ 10 วิเหมือนอ่าน ⇒ ป๊อปขึ้น "ติดต่อไม่ได้" 5 ครั้งใน 30 วัน ทั้งที่ So Scraping เริ่มงานจริงทุกครั้ง
 */
const START_TIMEOUT_MS = 30_000;
/** ถามสถานะหลัง start ไม่ตอบ — รวมทั้งหมดต้องไม่เกิน proxy_read_timeout 60 วิของ nginx (30 + 5 + 3 + 5) */
const TAKEN_TIMEOUT_MS = 5_000;
export const SO_START_UNREACHABLE = 'ติดต่อระบบ So Scraping ไม่ได้ คำสั่งบันทึกแล้ว กดเริ่มงานอีกครั้งได้';

type KeyRow = { base_url: string; key_enc: string | null; key_hint: string | null; updated_by: string | null; updated_at: Date | string | null };

export class SoOptionsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function loadKeyRow(): Promise<KeyRow | null> {
  try {
    const { rows } = await dbQuery<KeyRow>(`select base_url, key_enc, key_hint, updated_by, updated_at from ${KEYS} where name = $1`, [SO_OPTIONS_KEY_NAME]);
    return rows[0] ?? null;
  } catch (e) {
    if (isPgUndefinedTable(e)) return null; // ยังไม่รัน 163
    throw e;
  }
}

export type SoKeyView = { configured: boolean; hint: string | null; base_url: string; updated_by: string | null; updated_at: string | null };

export async function getSoKeyView(): Promise<SoKeyView> {
  const r = await loadKeyRow();
  return {
    // ถอดไม่ออก (AUTH_JWT_SECRET เปลี่ยน) = ถือว่ายังไม่มี ให้ใส่ใหม่
    configured: Boolean(r?.key_enc && decryptApiKey(r.key_enc)),
    hint: r?.key_hint ?? null,
    base_url: r?.base_url ?? SO_DEFAULT_BASE_URL,
    updated_by: r?.updated_by ?? null,
    updated_at: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

/** ตรวจ URL — https เท่านั้น ไม่มี path ต่อท้าย */
export function normalizeSoBaseUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export const soKeyHint = (key: string) => (key.length <= 8 ? '••••' : `••••${key.slice(-4)}`);

/** บันทึก key/URL — ไม่ส่ง key = คง key เดิม · clear = ลบ key (กลับไปอ่านจากฐานแบบเดิม) */
export async function saveSoKey(input: { key: string | null; baseUrl: string; clear: boolean }, by: string | null): Promise<void> {
  const enc = input.key ? encryptApiKey(input.key) : null;
  const hint = input.key ? soKeyHint(input.key) : null;
  await dbQuery(
    `insert into ${KEYS} (name, base_url, key_enc, key_hint, updated_by, updated_at)
     values ($1, $2, $3, $4, $5, now())
     on conflict (name) do update set
       base_url = excluded.base_url,
       key_enc = case when $6 then null when $3::text is not null then $3 else ${KEYS}.key_enc end,
       key_hint = case when $6 then null when $3::text is not null then $4 else ${KEYS}.key_hint end,
       updated_by = excluded.updated_by, updated_at = now()`,
    [SO_OPTIONS_KEY_NAME, input.baseUrl, enc, hint, by, input.clear],
  );
}

/** เรียก options API ด้วย key/URL ที่ให้มา — ใช้ทั้งตอนใช้งานจริงและปุ่มทดสอบ */
export async function callSoOptions(baseUrl: string, key: string, fetchImpl: typeof fetch = fetch, requestNo: string | null = null): Promise<SoOptions> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    // ส่งเลขใบขอ = So Scraping เติม groups[].repost_wait ให้กลุ่มที่ใบนี้เพิ่งลงไม่ถึง 2 วัน (สเปค 6.2)
    const qs = requestNo ? `?request_no=${encodeURIComponent(requestNo)}` : '';
    res = await fetchImpl(`${baseUrl}${SO_OPTIONS_PATH}${qs}`, { headers: { 'x-api-key': key, accept: 'application/json' }, signal: ctrl.signal });
  } catch {
    throw new SoOptionsError('ติดต่อระบบ So Scraping ไม่ได้ ลองใหม่อีกครั้ง', 502);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new SoOptionsError('key ของ So Scraping ไม่ถูกต้อง — แก้ที่ ตั้งค่า › เชื่อมระบบภายนอก', 502);
  if (!res.ok) throw new SoOptionsError(`ระบบ So Scraping ตอบ ${res.status} ลองใหม่อีกครั้ง`, 502);
  const parsed = parseSoOptions(await res.json().catch(() => null));
  if (!parsed) throw new SoOptionsError('ข้อมูลจากระบบ So Scraping ผิดรูป', 502);
  return parsed;
}

/** ฐานของ So Scraping แบบเดิม (ยังไม่ได้ใส่ key) — สถานะคิดแค่ พัก / ครบโควต้า / พร้อม · ไม่มีบัญชี Scrap */
async function optionsFromDb(): Promise<SoOptions> {
  const [accounts, groups, workers, accountBus] = await Promise.all([listSoAccounts(), listSoGroups(), listSoWorkers(), listSoAccountDepartments()]);
  const accountBu = new Map(accountBus.map((a) => [a.id, a.department]));
  const online = new Map(workers.map((w) => [w.name, w.online]));
  return {
    source: 'db',
    accounts: accounts.map((a) => {
      const paused = Boolean(a.pausedUntil && Date.parse(a.pausedUntil) > Date.now());
      const full = a.dailyCap !== null && a.postedToday >= a.dailyCap;
      return {
        id: a.id,
        name: a.name,
        worker: a.preferredWorker,
        workerOnline: a.preferredWorker ? online.get(a.preferredWorker) === true : false,
        postedToday: a.postedToday,
        dailyCap: a.dailyCap,
        remainingToday: a.dailyCap === null ? null : Math.max(0, a.dailyCap - a.postedToday),
        pausedUntil: a.pausedUntil,
        pauseReason: a.pauseReason,
        queue: { running: 0, queued: 0 },
        status: paused ? 'paused' : full ? 'full' : 'ready',
        warning: null,
        // ทางถอย: แนะนำ = พร้อม + เครื่องหลักออนไลน์ (API ตัดสินละเอียดกว่า)
        recommended: !paused && !full && Boolean(a.preferredWorker && online.get(a.preferredWorker)),
        needsVerificationSince: null,
        groupIds: a.groupIds,
        sessionWorkers: a.preferredWorker ? [a.preferredWorker] : [],
        department: accountBu.get(a.id) ?? null,
        // ทางถอยอ่านฐานตรง ไม่คิดสถานะกลุ่ม = ทุกกลุ่ม "ยังไม่เคยลอง"
        groupStatus: [],
        sortRank: null,
      };
    }),
    groups: groups.map((g) => ({ id: g.id, fbGroupId: null, name: g.name, url: null, accountIds: [], lastPostedAt: null, stats30d: null, department: g.department, sector: g.sector ?? null, ...soProvincesOf(g.province), blocked: null, repostWait: null })),
    // ฐานเดิมอ่านแค่เครื่องโพสต์ (kind autopost)
    workers: workers.map((w) => ({
      name: w.name,
      online: w.online,
      lastSeen: w.lastSeen,
      load: 0,
      kinds: ['autopost'],
      postQueue: { running: 0, queued: 0 },
      scrapeQueue: { running: 0, queued: 0 },
      fbAccountIds: accounts.filter((a) => a.preferredWorker === w.name).map((a) => a.id),
      recommended: { post: w.name === workers.find((x) => x.online)?.name, scrape: false },
    })),
    scrapeAccounts: [],
  };
}

/** key + URL ที่ใช้งานได้ — ยังไม่ใส่/ถอดไม่ออก = null */
export async function loadSoKey(): Promise<{ baseUrl: string; key: string } | null> {
  const row = await loadKeyRow();
  const key = decryptApiKey(row?.key_enc ?? null);
  return row && key ? { baseUrl: row.base_url || SO_DEFAULT_BASE_URL, key } : null;
}

export async function fetchSoOptions(requestNo: string | null = null): Promise<SoOptions> {
  const k = await loadSoKey();
  if (!k) return withPhoneBoxAccounts(await optionsFromDb());
  // options API ยังไม่ส่งธุรกิจของกลุ่ม/บัญชี — เติมจากฐานของ So Scraping (อ่านอย่างเดียว · อ่านไม่ได้ = ไม่ระบุธุรกิจ) · 2 พ.ย. 2569
  const [o, groups, accounts] = await Promise.all([callSoOptions(k.baseUrl, k.key, fetch, requestNo), listSoGroups(), listSoAccountDepartments()]);
  return withPhoneBoxAccounts(withSoDepartments(o, { groups, accounts }));
}

/**
 * บัญชีที่ติ๊กส่งผ่าน phone-box (18 พ.ย. 2569) — สถานะ/โควต้า/เครื่องของ So Scraping (RM009) ไม่เกี่ยวแล้ว
 * ⇒ ให้เลือกได้เสมอ + ป้าย `phoneBox` · อ่านตารางไม่ได้ = คงค่าเดิม
 */
async function withPhoneBoxAccounts(o: SoOptions): Promise<SoOptions> {
  const routes = await listPhoneBoxRoutes().catch(() => []);
  if (routes.length === 0) return o;
  const key = await savedPhoneBoxKey().catch(() => null);
  const baseUrl = key ? (await getPhoneBoxKeyView()).base_url : '';
  /**
   * สถานะพักบัญชีจาก phone-box เอง (GET /v1/accounts · 9 ธ.ค. 2569 แทนการเดาจากใบที่ตีกลับ)
   * พัก = `paused` เลือกไม่ได้ทั้งป๊อปและ server (`soPickError`) · เจ้าของ Choice "เลือกไม่ได้ + บอกเหตุ"
   * อ่านไม่ได้ = ยังเลือกได้ (ส่งแล้ว phone-box ตอบ 423 พร้อมเหตุภาษาไทยเอง) แต่ป๊อปบอกว่าอ่านสถานะไม่ได้
   */
  const states = key ? await readPhoneBoxAccountStates(baseUrl, key).catch(() => null) : null;
  const marked = o.accounts.map((a) => {
    const route = phoneBoxRouteFor(routes, a.name);
    if (!route) return a;
    const st = states?.get(route.accountId);
    const base = { ...a, phoneBox: true, phoneBoxStateUnknown: states === null, dailyCap: null, remainingToday: null, pendingGroups: 0, workerOnline: true };
    return st?.paused
      ? { ...base, status: 'paused' as const, warning: phoneBoxPausedWarning(st.reason, st.until), pausedUntil: st.until, pauseReason: st.reason }
      : { ...base, status: 'ready' as const, warning: null, pausedUntil: null, pauseReason: null };
  });
  /**
   * กลุ่มของบัญชีมือถือ = เฉพาะกลุ่มที่บัญชีอยู่จริงที่ phone-box (เจ้าของ 25 พ.ย. 2569 "ส่งกลุ่มมาไม่ตรง … ไม่ใช่กลุ่มของ account นั้น")
   * ใช้ทั้งป๊อป (รายชื่อให้ติ๊ก) และ server (`soPickError` → `soGroupsOfAccount`) · ไม่มีกุญแจ/อ่านไม่ได้ = ไม่มีกลุ่ม (ไม่ส่งมั่ว)
   */
  let groups = o.groups;
  const accounts: SoOptions['accounts'] = [];
  for (const a of marked) {
    if (!a.phoneBox) {
      accounts.push(a);
      continue;
    }
    const route = phoneBoxRouteFor(routes, a.name)!;
    const names = key ? await readPhoneBoxAccountGroupNames(baseUrl, key, route.accountId) : null;
    const r = limitToPhoneBoxGroups(a, groups, names);
    groups = r.groups;
    accounts.push(r.account);
  }
  return { ...o, accounts, groups };
}

/**
 * ผลเรียก start (เอกสารรอบ 3 · 26 ต.ค. 2569) — บันทึกคำขอแล้วเรียกให้ So Scraping เริ่มงานทันที
 * 200 เริ่มแล้ว · 409 เริ่มไปแล้ว (เรียกซ้ำได้) · 422 ข้อมูลไม่ครบ (คำสั่งค้าง แก้แล้วเรียกใหม่) · 404 ไม่พบเลขใบ · 401 key ผิด
 */
export type SoStartResult =
  | { state: 'started'; worker: string | null; preflightQueued: boolean; queued: boolean | null; message: string | null; skippedGroups?: number }
  | { state: 'already' }
  | { state: 'error'; message: string }
  | { state: 'skipped' };

export async function callSoStart(
  baseUrl: string,
  key: string,
  requestNo: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = START_TIMEOUT_MS,
): Promise<SoStartResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}${SO_START_PATH}`, {
      method: 'POST',
      headers: { 'x-api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ request_no: requestNo }),
      signal: ctrl.signal,
    });
  } catch {
    return { state: 'error', message: SO_START_UNREACHABLE };
  } finally {
    clearTimeout(timer);
  }
  const body = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  if (res.status === 200) {
    return {
      state: 'started',
      worker: text(body.worker),
      preflightQueued: body.preflight_queued === true,
      queued: typeof body.queued === 'boolean' ? body.queued : null,
      message: text(body.message),
      // ข้ามกลุ่มที่ใบนี้เพิ่งลงไม่ถึง 2 วัน (สเปค 6.4) — message บอกชื่อกลุ่ม + เวลาที่โพสต์ได้อีก
      skippedGroups: Array.isArray(body.skipped_groups) ? body.skipped_groups.length : 0,
    };
  }
  if (res.status === 409) return { state: 'already' };
  if (res.status === 422) return { state: 'error', message: text(body.error) ?? 'ข้อมูลไม่ครบ So Scraping เริ่มงานไม่ได้' };
  if (res.status === 404) return { state: 'error', message: `So Scraping ไม่พบใบ ${requestNo}` };
  if (res.status === 401 || res.status === 403) return { state: 'error', message: 'key ของ So Scraping ไม่ถูกต้อง — แก้ที่ ตั้งค่า › เชื่อมระบบภายนอก' };
  return { state: 'error', message: `ระบบ So Scraping ตอบ ${res.status} กดเริ่มงานอีกครั้งได้` };
}

export const SO_STATUS_PATH = '/api/integrations/jarvis/status';

/**
 * ข้อความรอบล่าสุดของงานโพสต์ (`run_message` เช่น "ข้าม 3 กลุ่มที่เพิ่งลง โพสต์ได้อีก 4 พ.ย. 09:21") — สเปค 6.4 "หน้าใบงานก็เห็น"
 * ยังไม่ใส่ key / เรียกไม่ได้ = null (ข้อมูลเสริม ไม่ทำให้หน้าใบขอพัง)
 */
export async function fetchSoRunMessage(requestNo: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  return (await fetchSoStatusOf(requestNo, 'content', fetchImpl))?.runMessage ?? null;
}

/**
 * สถานะของใบจาก So Scraping (`/status`) — `issues` = เหตุที่ยังเริ่ม/ทำไม่ได้ เป็นคำไทยจากฝั่งนั้น เช่น "บัญชี Burkhart Debe ถูกพักอยู่"
 * (เจ้าของ 4 พ.ย. 2569 ฉบับ 9 "ใบที่ค้างหรือไม่สำเร็จ ต้องสั่งใหม่ได้") · ยังไม่ใส่ key / เรียกไม่ได้ / ไม่พบ = null (ข้อมูลเสริม)
 */
export type SoStatusInfo = { issues: string[]; runMessage: string | null };
export async function fetchSoStatusOf(
  requestNo: string,
  type: 'content' | 'scraping',
  fetchImpl: typeof fetch = fetch,
): Promise<SoStatusInfo | null> {
  const k = await loadSoKey();
  if (!k) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${k.baseUrl}${SO_STATUS_PATH}?request_no=${encodeURIComponent(requestNo)}`, {
      headers: { 'x-api-key': k.key, accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const body = ((await res.json().catch(() => null)) ?? {}) as { requests?: unknown };
    const list = Array.isArray(body.requests) ? (body.requests as Array<Record<string, unknown>>) : [];
    const hit = list.find((r) => r && r.type === type && String(r.request_no ?? '').trim() === requestNo);
    if (!hit) return null;
    const msg = hit.run_message;
    const issues = Array.isArray(hit.issues) ? hit.issues.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean) : [];
    return { issues, runMessage: typeof msg === 'string' && msg.trim() ? msg.trim() : null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * So Scraping รับใบนี้ไปแล้วหรือยัง (ถาม `/status`) — ใบออกจาก pending หรือมีรอบเครื่องแล้ว = รับแล้ว
 * ถามไม่ได้/ไม่พบ = null (ไม่รู้) · ใช้หลังเรียก start แล้วไม่ได้คำตอบ ก่อนบอกคนว่าติดต่อไม่ได้
 */
export async function soRequestTaken(baseUrl: string, key: string, requestNo: string, fetchImpl: typeof fetch = fetch): Promise<boolean | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TAKEN_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${baseUrl}${SO_STATUS_PATH}?request_no=${encodeURIComponent(requestNo)}`, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const body = ((await res.json().catch(() => null)) ?? {}) as { requests?: unknown };
    const list = Array.isArray(body.requests) ? (body.requests as Array<Record<string, unknown>>) : [];
    const hit = list.find((r) => r && String(r.request_no ?? '').trim() === requestNo && r.type !== 'unknown');
    if (!hit) return null;
    const st = typeof hit.jarvis_status === 'string' ? hit.jarvis_status : '';
    return (st !== '' && st !== 'pending') || (typeof hit.run_status === 'string' && hit.run_status !== '');
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * เรียก start ด้วย key ที่บันทึกไว้ — ยังไม่ใส่ key = ข้าม (So Scraping หยิบคำขอ pending เองแบบเดิม)
 * 🔴 ไม่ได้คำตอบ ≠ ไม่ได้เริ่ม (8 ธ.ค. 2569 ป๊อปเตือนผิด 5/5 ครั้ง) — ถามสถานะซ้ำก่อน รับแล้ว = เริ่มแล้ว · ยังไม่รับจริงค่อยบอกติดต่อไม่ได้
 */
export async function startSoRequest(
  requestNo: string | null,
  deps: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; key?: { baseUrl: string; key: string } | null } = {},
): Promise<SoStartResult> {
  const k = deps.key !== undefined ? deps.key : await loadSoKey();
  if (!k || !requestNo) return { state: 'skipped' };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const r = await callSoStart(k.baseUrl, k.key, requestNo, fetchImpl);
  if (r.state !== 'error' || r.message !== SO_START_UNREACHABLE) return r;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  for (let i = 0; i < 2; i += 1) {
    if (await soRequestTaken(k.baseUrl, k.key, requestNo, fetchImpl)) {
      return { state: 'started', worker: null, preflightQueued: false, queued: null, message: null };
    }
    if (i < 1) await sleep(3_000);
  }
  return r;
}

/**
 * ═══ เรียกตารางโพสต์รายกลุ่มจาก So Scraping (เจ้าของ 11 พ.ย. 2569 · ข้อ 13 ของ JARVIS_OPTIONS_PROMPT.md) ═══
 * ใช้ key เดิม (`loadSoKey` แบบ `fetchSoStatusOf`) · key ไม่ออกไปหน้าจอ · เรียกไม่ได้ = โยนข้อความไทยที่บอกเหตุ
 */
import { loadSoKey } from './soScrapingOptions.js';
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { markPhoneBoxRows, parseSoPostGroups, SO_POST_GROUPS_PAGE_SIZE, type PhoneBoxOrderRef, type SoPostGroupRow, type SoPostGroupStatus, type SoPostGroups } from '../../src/lib/soPostGroups.js';
import type { PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts.js';

export const SO_POST_GROUPS_PATH = '/api/integrations/jarvis/post-groups';
const TIMEOUT_MS = 15_000;

export class SoPostGroupsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type SoPostGroupsQuery = { from: string; to: string; bu: string | null; page: number; pageSize?: number };

export async function callSoPostGroups(
  baseUrl: string,
  key: string,
  q: SoPostGroupsQuery,
  fetchImpl: typeof fetch = fetch,
): Promise<SoPostGroups> {
  const params = new URLSearchParams({ from: q.from, to: q.to, page: String(q.page), page_size: String(q.pageSize ?? SO_POST_GROUPS_PAGE_SIZE) });
  if (q.bu) params.set('bu', q.bu);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}${SO_POST_GROUPS_PATH}?${params.toString()}`, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      signal: ctrl.signal,
    });
  } catch {
    throw new SoPostGroupsError(`ติดต่อ So Scraping ไม่ได้ (${baseUrl})`, 502);
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.status === 401 || res.status === 403) {
    throw new SoPostGroupsError('key ของ So Scraping ไม่ถูกต้อง — แก้ที่ ตั้งค่า › เชื่อมระบบภายนอก', 502);
  }
  if (!res.ok || !body) {
    const why = typeof body?.error === 'string' && body.error.trim() ? body.error.trim() : `So Scraping ตอบ ${res.status}`;
    throw new SoPostGroupsError(why, 502);
  }
  return parseSoPostGroups(body);
}

/** ใช้ key ที่บันทึกไว้ — ยังไม่ใส่ key = บอกตรง ๆ (การ์ดยังอยู่ ขึ้นเหตุ) */
export async function fetchSoPostGroups(q: SoPostGroupsQuery, fetchImpl: typeof fetch = fetch): Promise<SoPostGroups> {
  const k = await loadSoKey();
  if (!k) throw new SoPostGroupsError('ยังไม่ได้ใส่ key ของ So Scraping — ตั้งค่า › เชื่อมระบบภายนอก', 503);
  return callSoPostGroups(k.baseUrl, k.key, q, fetchImpl);
}

/**
 * ทุกแถวของช่วง (ไล่ทีละ 200 แถว · สูงสุด 50 หน้า) — ใช้ทำ "กดช่องสถานะแล้วดูเหตุ" กับ "ยอดต่อใบบนการ์ดโพสต์ประกาศ"
 * (เจ้าของ 12 พ.ย. 2569) · เก็บไว้ 3 นาทีต่อช่วง/BU (So Scraping คำนวณใหม่ทั้งช่วงทุกครั้งที่เรียก)
 */
const ALL_TTL_MS = 3 * 60_000;
const SO_MAX_PAGE_SIZE = 200;
/** ดึงพร้อมกันไม่เกินกี่หน้า — ฐานใช้ร่วมกับ So Scraping/ระบบอื่น */
const SO_PAGE_PARALLEL = 2;
const allCache = new Map<string, { at: number; p: Promise<{ statuses: SoPostGroupStatus[]; reasonGroups: SoPostGroupStatus[]; rows: SoPostGroupRow[] }> }>();

export async function fetchAllSoPostGroupRows(
  q: { from: string; to: string; bu: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<{ statuses: SoPostGroupStatus[]; reasonGroups: SoPostGroupStatus[]; rows: SoPostGroupRow[] }> {
  const key = `${q.from}|${q.to}|${q.bu ?? ''}`;
  const hit = allCache.get(key);
  if (hit && Date.now() - hit.at < ALL_TTL_MS) return hit.p;
  const p = (async () => {
    const k = await loadSoKey();
    if (!k) throw new SoPostGroupsError('ยังไม่ได้ใส่ key ของ So Scraping — ตั้งค่า › เชื่อมระบบภายนอก', 503);
    const first = await callSoPostGroups(k.baseUrl, k.key, { ...q, page: 1, pageSize: SO_MAX_PAGE_SIZE }, fetchImpl);
    /**
     * หน้าที่เหลือดึงทีละ 2 หน้า (4 ธ.ค. 2569) — เดิมยิงพร้อมกันทุกหน้า So Scraping คำนวณใหม่ทั้งช่วงทุกหน้า
     * ⇒ วัดในฐานจริง: คำสั่งหนักชุดเดียวกัน 24 ตัวพร้อมกันเป็นระลอก ตัวละ 8–9 วิ หน้าผู้สมัคร/การติดต่อของ Jarvis
     * (ฐานเดียวกัน) โหลดรายชื่อ 15 วิ · ฐานใช้ร่วมหลายระบบ ห้ามยิงพร้อมกันจนช่องต่อฐานเต็ม (24 พ.ย. 2569)
     */
    const pages = Array.from({ length: Math.min(first.pages, 50) - 1 }, (_, i) => i + 2);
    const rest: Awaited<ReturnType<typeof callSoPostGroups>>[] = [];
    for (let i = 0; i < pages.length; i += SO_PAGE_PARALLEL) {
      const batch = await Promise.all(
        pages.slice(i, i + SO_PAGE_PARALLEL).map((page) => callSoPostGroups(k.baseUrl, k.key, { ...q, page, pageSize: SO_MAX_PAGE_SIZE }, fetchImpl)),
      );
      rest.push(...batch);
    }
    return { statuses: first.statuses, reasonGroups: first.reasonGroups, rows: [...first.rows, ...rest.flatMap((r) => r.rows)] };
  })();
  allCache.set(key, { at: Date.now(), p });
  p.catch(() => allCache.delete(key));
  return p;
}

/**
 * ใบที่ส่งผ่าน phone-box ในช่วง (วันสั่งตามปฏิทินกรุงเทพ) — อ่านไม่ได้ = ไม่มี (ตารางยังขึ้นตาม So Scraping)
 * ใช้ทั้งรายการโพสต์ (`so-post-groups`) และยอดต่อใบบนการ์ด (`so-post-summary`) — 2 ธ.ค. 2569 เจ้าของ "งานนี้ไม่สำเร็จเยอะจังอะ":
 * การ์ด OPL6905114 ขึ้นไม่สำเร็จ 246 เพราะยอดต่อใบไม่ได้นับแถว phone-box เป็นเผยแพร่แล้ว (รายการนับ ⇒ สองจอไม่ตรงกัน)
 */
export async function loadPhoneBoxOrders(from: string, to: string): Promise<PhoneBoxOrderRef[]> {
  try {
    const { rows } = await dbQuery<{ request_no: string | null; account: string | null; posts: PhoneBoxTrackedPost[] | null }>(
      `select request_no, job_snapshot->>'account_name' as account, job_snapshot->'phone_box_posts' as posts
         from ${tableInAppSchema('job_posting_requests')}
        where job_snapshot->>'sent_via' = 'phone-box'
          and (created_at at time zone 'Asia/Bangkok')::date between $1::date and $2::date`,
      [from, to],
    );
    return rows
      .filter((r) => r.request_no && r.account)
      .map((r) => ({ requestNo: r.request_no as string, account: r.account as string, posts: Array.isArray(r.posts) ? r.posts : [] }));
  } catch {
    return [];
  }
}

/**
 * แถวโพสต์ต่อกลุ่มของช่วง + แทนผลของใบที่ส่งผ่าน phone-box (ทางเดียวที่ทุกจอใช้ · 8 ธ.ค. 2569)
 * เดิมป๊อป "ทำอะไรไปแล้ว" อ่านแถว So Scraping ตรง ๆ — รอบที่ส่ง phone-box ขึ้น "ไม่ทราบสาเหตุ" ทั้งที่การ์ดใบเดียวกันนับเผยแพร่แล้ว
 */
export async function fetchPostGroupRowsWithPhoneBox(q: { from: string; to: string; bu: string | null }) {
  const [all, phoneBox] = await Promise.all([fetchAllSoPostGroupRows(q), loadPhoneBoxOrders(q.from, q.to)]);
  const label = (k: string) => all.statuses.find((x) => x.key === k)?.label;
  const rows = markPhoneBoxRows(all.rows, phoneBox, label('posted') ?? 'เผยแพร่แล้ว', { failed: label('failed'), waiting: label('waiting') });
  return { ...all, rows };
}

/**
 * ═══ ติดตามผลโพสต์ Autopost ที่ส่งผ่าน phone-box (เจ้าของ 2 ธ.ค. 2569 สเปก 7 ข้อ) ═══
 * - ตอนส่ง (POST /v1/posts) เก็บ id · request_id · status_url ไว้กับใบสั่งโพสต์ (`job_snapshot.phone_box_posts`)
 * - ตัวเฝ้า (เซิร์ฟเวอร์จริงเท่านั้น) อ่าน GET <base><status_url> ทุก 60 วิ สำหรับงานที่รอ/กำลังส่ง
 *   รอแอดมินอนุมัติ / ต้องตรวจบน Facebook / สำเร็จแต่ยังไม่มีลิงก์ = อ่านซ้ำทุก 10 นาที (ผลอาจมาทีหลัง)
 *   ห้ามสร้างโพสต์ใหม่จากสถานะไหนเลย — อ่านอย่างเดียว · อ่านไม่ได้ = เก็บสถานะเดิม ลองรอบหน้า
 * - งานเก่า: ไล่ GET /v1/posts ทีละหน้า (page_size=100) จับคู่ด้วย id หรือ request_id เดิมเท่านั้น
 *   (request_id = `jarvis-<เลขใบสั่ง>-<ลำดับ>` จึงรู้แน่ว่าเป็นของใบไหน)
 * key/URL จากที่ตั้งค่า (`phoneBox.ts`) · เรียกจาก server เท่านั้น
 */
import { dbQuery, dbTransaction, isPgUndefinedTable } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { getPhoneBoxKeyView, savedPhoneBoxKey } from './phoneBox.js';
import { isProductionRuntime } from './runtime.js';
import { logError, logInfo } from './logger.js';
import {
  parsePhoneBoxPost,
  phoneBoxOrderStatusOwnedBySystem,
  phoneBoxOrderVerdict,
  PHONE_BOX_ACTIVE_STATUSES,
  PHONE_BOX_RECHECK_STATUSES,
  type PhoneBoxTrackedPost,
} from '../../src/lib/phoneBoxPosts.js';

const ORDERS = tableInAppSchema('job_posting_requests');
const TIMEOUT_MS = 10_000;
export const PHONE_BOX_TRACK_EVERY_MS = 60_000;
/** สถานะที่ผลอาจเปลี่ยนทีหลัง (รออนุมัติ/ต้องตรวจ/สำเร็จแต่ยังไม่มีลิงก์) — อ่านซ้ำห่างกว่านี้ */
export const PHONE_BOX_RECHECK_EVERY_MS = 10 * 60_000;
/** ใบที่สั่งเกินนี้ไม่ตามแล้ว (กันอ่านไปเรื่อย ๆ ไม่มีวันจบ) */
export const PHONE_BOX_TRACK_DAYS = 14;
/** อ่านไม่เกินกี่โพสต์ต่อรอบ — ใบละ ~30 กลุ่ม · รอบละไม่ถึงนาที */
const MAX_READS_PER_TICK = 150;
/** ตั้งสถานะทุกใบ phone-box จากผลรายกลุ่มทุกกี่นาที (รอบแรกตอนเปิดเครื่อง = แก้ใบย้อนหลัง) */
const ORDER_SYNC_EVERY_MS = 10 * 60_000;
/** ไล่งานเก่าทั้งหมดทุกกี่ชั่วโมง (รอบแรกตอนเปิดเครื่อง) */
const BACKFILL_EVERY_MS = 6 * 60 * 60_000;

/** path ที่ต่อกับ base URL ได้ — ต้องเป็น /v1/posts/<id> ของ phone-box เท่านั้น (ไม่ยิงไป host อื่นตามที่ API ส่งมา) */
export function statusPathOf(p: Pick<PhoneBoxTrackedPost, 'status_url' | 'post_id'>): string | null {
  const u = (p.status_url ?? '').trim();
  if (/^\/v1\/posts\/[A-Za-z0-9_-]+$/.test(u)) return u;
  return p.post_id && /^[A-Za-z0-9_-]+$/.test(p.post_id) ? `/v1/posts/${p.post_id}` : null;
}

/** ถึงเวลาอ่านแล้วหรือยัง — สถานะจบแล้ว (สำเร็จมีลิงก์/ล้มเหลว/ยกเลิก) ไม่อ่านอีก */
export function isDueForCheck(p: PhoneBoxTrackedPost, now: number): boolean {
  if (!statusPathOf(p)) return false;
  const last = p.checked_at ? new Date(p.checked_at).getTime() : 0;
  const age = now - (Number.isFinite(last) ? last : 0);
  const st = p.status ?? '';
  if (!st || PHONE_BOX_ACTIVE_STATUSES.has(st)) return age >= PHONE_BOX_TRACK_EVERY_MS - 5_000;
  if (PHONE_BOX_RECHECK_STATUSES.has(st) || (st === 'submitted' && !p.post_url)) return age >= PHONE_BOX_RECHECK_EVERY_MS - 5_000;
  if (st === 'submitted' || st === 'failed' || st === 'cancelled' || st === 'send_failed' || st === 'not_found') return false;
  // สถานะที่ไม่รู้จัก = ยังไม่จบ อ่านต่อแบบช้า
  return age >= PHONE_BOX_RECHECK_EVERY_MS - 5_000;
}

async function getPost(baseUrl: string, key: string, path: string, fetchImpl: typeof fetch): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw Object.assign(new Error(`phone-box ตอบ ${res.status}`), { httpStatus: res.status });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** อ่านสถานะล่าสุดของโพสต์หนึ่งรายการ — อ่านไม่ได้ = คืนของเดิม + จดเวลาที่ลอง (ไม่ทับสถานะ) */
export async function refreshTrackedPost(
  baseUrl: string,
  key: string,
  p: PhoneBoxTrackedPost,
  nowIso: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ post: PhoneBoxTrackedPost; ok: boolean }> {
  const path = statusPathOf(p);
  if (!path) return { post: p, ok: false };
  try {
    const got = parsePhoneBoxPost(await getPost(baseUrl, key, path, fetchImpl));
    // id ที่ตอบมาต้องเป็นตัวเดียวกัน — ไม่ตรง = ไม่เชื่อ
    if (got.post_id && p.post_id && got.post_id !== p.post_id) return { post: { ...p, checked_at: nowIso, check_error: 'phone-box ตอบรหัสไม่ตรง' }, ok: false };
    return { post: { ...p, ...got, checked_at: nowIso, check_error: null }, ok: true };
  } catch (e) {
    // 404 = phone-box ไม่มีรายการนี้แล้ว (เจอจริง 2 ธ.ค. 2569: 17 รายการของใบช่วงแรก) — จบ ไม่อ่านซ้ำทุกนาที
    if ((e as { httpStatus?: number }).httpStatus === 404) {
      return { post: { ...p, status: 'not_found', checked_at: nowIso, check_error: null }, ok: true };
    }
    return { post: { ...p, checked_at: nowIso, check_error: e instanceof Error ? e.message.slice(0, 200) : 'อ่านไม่ได้' }, ok: false };
  }
}

type OrderRow = { id: string; posts: PhoneBoxTrackedPost[] | null };

/**
 * รวมผลรอบนี้เข้ากับของในฐาน "ตอนเขียน" (QA 5 ธ.ค. 2569) — ระหว่างรอบอ่าน (ยิง HTTP นานได้หลายนาที) webhook อาจบันทึกสถานะใหม่แล้ว
 * งานไหนในฐานไม่เหมือนตอนที่เราอ่านมา = มีคนอื่นเขียนก่อน ⇒ เก็บของในฐาน ไม่เขียนทับ · งานใหม่ที่ตัวไล่เจอ = เติมท้าย
 * จับคู่ด้วย request_id (ไม่มีค่อยใช้ลำดับ) · ตรรกะล้วน เทสต์ได้
 */
export function mergeOntoCurrent(
  current: readonly PhoneBoxTrackedPost[],
  before: readonly PhoneBoxTrackedPost[],
  after: readonly PhoneBoxTrackedPost[],
): PhoneBoxTrackedPost[] {
  const keyOf = (p: PhoneBoxTrackedPost, i: number) => p.request_id || `#${i}`;
  const beforeBy = new Map(before.map((p, i) => [keyOf(p, i), p] as const));
  const afterBy = new Map(after.map((p, i) => [keyOf(p, i), p] as const));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const seen = new Set<string>();
  const out = current.map((cur, i) => {
    const k = keyOf(cur, i);
    seen.add(k);
    const b = beforeBy.get(k);
    const a = afterBy.get(k);
    return a && b && same(b, cur) ? a : cur;
  });
  after.forEach((p, i) => {
    const k = keyOf(p, i);
    if (!seen.has(k) && !beforeBy.has(k)) out.push(p);
  });
  return out;
}

async function savePosts(orderId: string, before: readonly PhoneBoxTrackedPost[], after: readonly PhoneBoxTrackedPost[]): Promise<void> {
  // ตารางนี้ So Scraping อ่าน/เขียนด้วย — ธุรกรรมสั้น + รอล็อกไม่เกิน 3 วิ (บทเรียน 24 พ.ย. 2569 ช่องต่อฐานเต็ม)
  await dbTransaction(async (client) => {
    await client.query(`set local lock_timeout = '3s'`);
    await client.query(`set local statement_timeout = '10s'`);
    const { rows } = await client.query<{ posts: PhoneBoxTrackedPost[] | null }>(
      `select job_snapshot->'phone_box_posts' as posts from ${ORDERS}
        where id = $1::uuid and job_snapshot->>'sent_via' = 'phone-box' for update`,
      [orderId],
    );
    if (!rows[0]) return;
    const merged = mergeOntoCurrent(Array.isArray(rows[0].posts) ? rows[0].posts : [], before, after);
    await client.query(
      `update ${ORDERS}
          set job_snapshot = jsonb_set(coalesce(job_snapshot, '{}'::jsonb), '{phone_box_posts}', $2::jsonb, true)
        where id = $1::uuid`,
      [orderId, JSON.stringify(merged)],
    );
  });
}

/**
 * ตั้งสถานะใบหนึ่งใบจากผลรายกลุ่มที่เก็บไว้ — กติกาเดียวกับ So Scraping (`phoneBoxOrderVerdict` · เจ้าของ 9 ธ.ค. 2569)
 * แก้ด้วย id ทีละใบ · เขียนเฉพาะเมื่อสถานะต้องเปลี่ยน และสถานะเดิมยังเป็นของระบบ (ใบที่คนตีกลับ/ยกเลิกเองไม่แตะ)
 * update มีเงื่อนไขสถานะเดิม — ใครเปลี่ยนไปก่อน = ไม่ทับ
 */
export async function syncPhoneBoxOrderStatus(orderId: string, now = Date.now()): Promise<{ from: string; to: string } | null> {
  return dbTransaction(async (client) => {
    await client.query(`set local lock_timeout = '3s'`);
    await client.query(`set local statement_timeout = '10s'`);
    const { rows } = await client.query<{ status: string; notes: string | null; created_at: Date | string; posts: PhoneBoxTrackedPost[] | null }>(
      `select status, notes, created_at, job_snapshot->'phone_box_posts' as posts from ${ORDERS}
        where id = $1::uuid and job_snapshot->>'sent_via' = 'phone-box'`,
      [orderId],
    );
    const r = rows[0];
    if (!r || !phoneBoxOrderStatusOwnedBySystem(r.status, r.notes)) return null;
    const posts = Array.isArray(r.posts) ? r.posts : [];
    const v = phoneBoxOrderVerdict(posts, new Date(r.created_at).getTime(), now);
    if (!v || v.status === r.status) return null;
    // ใบที่ปิดแล้ว (posted/rejected) ไม่ถอยกลับเป็น in_progress — แบบ So Scraping (ปิดแล้วสลับได้แค่ posted↔rejected)
    // ถอยกลับ = ชน unique index กันสั่งซ้ำ (job_id, request_type) เมื่อใบขอมีใบใหม่กำลังทำอยู่ + ทำให้สั่งใหม่ไม่ได้ (9 ธ.ค. 2569 รอบแรกค้างเพราะข้อนี้)
    if (v.status === 'in_progress') return null;
    const note =
      v.note ?? (r.status === 'rejected' ? `ส่ง phone-box · ได้ลิงก์โพสต์ภายหลัง ${posts.filter((p) => p.post_url).length} กลุ่ม` : null);
    const done = await client.query(
      `update ${ORDERS} set status = $2, notes = coalesce($3, notes), updated_at = now()
        where id = $1::uuid and status = $4 returning id`,
      [orderId, v.status, note, r.status],
    );
    return done.rowCount ? { from: r.status, to: v.status } : null;
  });
}

export type PhoneBoxOrderSyncRun = { orders: number; changed: number; failed: number; byChange: Record<string, number> };

/** ทุกใบที่ส่งผ่าน phone-box (ไม่จำกัดวัน — ใบเก่าที่ขึ้นโพสต์แล้วทั้งที่ไม่มีลิงก์ถูกแก้ด้วย · เจ้าของเลือก 9 ธ.ค. 2569) */
export async function runPhoneBoxOrderStatusSync(now = Date.now()): Promise<PhoneBoxOrderSyncRun> {
  const out: PhoneBoxOrderSyncRun = { orders: 0, changed: 0, failed: 0, byChange: {} };
  let ids: string[] = [];
  try {
    const { rows } = await dbQuery<{ id: string }>(
      `select id::text as id from ${ORDERS}
        where job_snapshot->>'sent_via' = 'phone-box' and status in ('in_progress', 'posted', 'rejected')
        order by created_at`,
    );
    ids = rows.map((r) => r.id);
  } catch (e) {
    if (isPgUndefinedTable(e)) return out;
    throw e;
  }
  for (const id of ids) {
    out.orders += 1;
    // ใบหนึ่งพัง (ล็อกรอนาน ฯลฯ) ไม่หยุดทั้งรอบ — เก็บไว้ใน log แล้วไปใบถัดไป
    const c = await syncPhoneBoxOrderStatus(id, now).catch((e: unknown) => {
      out.failed += 1;
      logError('phoneBox.orderStatus.one', e, { id });
      return null;
    });
    if (!c) continue;
    out.changed += 1;
    const k = `${c.from}→${c.to}`;
    out.byChange[k] = (out.byChange[k] ?? 0) + 1;
  }
  return out;
}

async function loadOrders(sinceDays: number | null): Promise<OrderRow[]> {
  try {
    const { rows } = await dbQuery<OrderRow>(
      `select id::text as id, job_snapshot->'phone_box_posts' as posts from ${ORDERS}
        where job_snapshot->>'sent_via' = 'phone-box'
          ${sinceDays === null ? '' : `and created_at >= now() - interval '${Math.floor(sinceDays)} days'`}
        order by created_at desc`,
    );
    return rows;
  } catch (e) {
    if (isPgUndefinedTable(e)) return [];
    throw e;
  }
}

export type PhoneBoxTrackRun = { orders: number; read: number; changed: number; failed: number; skipped?: string };

/** หนึ่งรอบ: อ่านเฉพาะโพสต์ที่ถึงเวลา แล้วเขียนกลับทีละใบ */
export async function runPhoneBoxTrackingOnce(fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<PhoneBoxTrackRun> {
  const out: PhoneBoxTrackRun = { orders: 0, read: 0, changed: 0, failed: 0 };
  const key = await savedPhoneBoxKey();
  if (!key) return { ...out, skipped: 'ยังไม่ได้ใส่กุญแจ phone-box' };
  const baseUrl = (await getPhoneBoxKeyView()).base_url;
  const nowIso = new Date(now).toISOString();
  const orders = await loadOrders(PHONE_BOX_TRACK_DAYS);
  const picked = pickDueReads(orders.map((o) => (Array.isArray(o.posts) ? o.posts : [])), now, MAX_READS_PER_TICK);
  for (const [oi, postIdx] of picked) {
    const order = orders[oi];
    const posts = order.posts as PhoneBoxTrackedPost[];
    out.orders += 1;
    const next = [...posts];
    for (const pi of postIdx) {
      const p = posts[pi];
      out.read += 1;
      const r = await refreshTrackedPost(baseUrl, key, p, nowIso, fetchImpl);
      if (!r.ok) out.failed += 1;
      if (r.post.status !== p.status || r.post.reason !== p.reason || r.post.post_url !== p.post_url) out.changed += 1;
      next[pi] = r.post;
    }
    await savePosts(order.id, posts, next);
    await syncPhoneBoxOrderStatus(order.id, now).catch((e: unknown) => logError('phoneBox.orderStatus.one', e, { id: order.id }));
  }
  return out;
}

/**
 * เลือกโพสต์ที่ถึงเวลาอ่าน — **รอนานสุดก่อน** ข้ามทุกใบ ไม่เกิน `max` (4 ธ.ค. 2569)
 * เดิมไล่จากใบใหม่สุดแล้วตัดที่ 150 ⇒ วันที่มี 17 ใบ (~300 โพสต์) ใบใหม่กินโควตาทุกรอบ ใบเช้าของ Jannie ไม่ถูกอ่าน ~10 นาที
 * คืน Map<ลำดับใบ, ลำดับโพสต์ที่จะอ่าน[]> (ตรรกะล้วน · เทสต์ได้)
 */
export function pickDueReads(ordersPosts: ReadonlyArray<readonly PhoneBoxTrackedPost[]>, now: number, max: number): Map<number, number[]> {
  const due: Array<{ oi: number; pi: number; last: number }> = [];
  ordersPosts.forEach((posts, oi) =>
    posts.forEach((p, pi) => {
      if (!isDueForCheck(p, now)) return;
      const t = p.checked_at ? new Date(p.checked_at).getTime() : 0;
      due.push({ oi, pi, last: Number.isFinite(t) ? t : 0 });
    }),
  );
  due.sort((a, b) => a.last - b.last || a.oi - b.oi || a.pi - b.pi);
  const out = new Map<number, number[]>();
  for (const d of due.slice(0, Math.max(0, max))) out.set(d.oi, [...(out.get(d.oi) ?? []), d.pi]);
  return out;
}

/** request_id ของ Jarvis → เลขใบสั่ง (`jarvis-<uuid>-<ลำดับ>`) · รูปอื่น = null (ไม่ใช่ของเรา) */
export function orderIdOfRequestId(requestId: string | null | undefined): string | null {
  const m = /^jarvis-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d+$/i.exec((requestId ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}

/**
 * จับคู่ผลจากรายการของ phone-box กับโพสต์ที่ใบเก็บไว้ — อัปเดตเฉพาะที่ id หรือ request_id ตรงกันแน่นอน
 * โพสต์ที่ phone-box มีแต่ใบยังไม่ได้เก็บ (ตอนส่งได้คำตอบไม่ครบ) เติมได้เมื่อ request_id ชี้มาที่ใบนี้ตรงตัว
 */
export function mergeBackfill(
  orderId: string,
  posts: readonly PhoneBoxTrackedPost[],
  apiPosts: ReadonlyArray<Partial<PhoneBoxTrackedPost>>,
  nowIso: string,
): { posts: PhoneBoxTrackedPost[]; changed: number; added: number } {
  const byId = new Map<string, Partial<PhoneBoxTrackedPost>>();
  const byReq = new Map<string, Partial<PhoneBoxTrackedPost>>();
  for (const a of apiPosts) {
    if (a.post_id) byId.set(a.post_id, a);
    if (a.request_id) byReq.set(a.request_id, a);
  }
  let changed = 0;
  const seenReq = new Set<string>();
  const seenId = new Set<string>();
  const next = posts.map((p) => {
    const hit = (p.post_id && byId.get(p.post_id)) || (p.request_id && byReq.get(p.request_id)) || null;
    if (p.request_id) seenReq.add(p.request_id);
    if (p.post_id) seenId.add(p.post_id);
    if (!hit) return p;
    // id ต่างกันทั้งที่ request_id ตรง = ไม่แน่นอน ไม่แตะ
    if (p.post_id && hit.post_id && p.post_id !== hit.post_id) return p;
    if (hit.post_id) seenId.add(hit.post_id);
    const merged: PhoneBoxTrackedPost = { ...p, ...hit, checked_at: nowIso, check_error: null };
    if (merged.status !== p.status || merged.post_url !== p.post_url || merged.reason !== p.reason || merged.post_id !== p.post_id) changed += 1;
    return merged;
  });
  let added = 0;
  for (const a of apiPosts) {
    if (!a.request_id || orderIdOfRequestId(a.request_id) !== orderId.toLowerCase()) continue;
    if (seenReq.has(a.request_id) || (a.post_id && seenId.has(a.post_id))) continue;
    next.push({ group_name: a.group_name ?? null, ...a, checked_at: nowIso, check_error: null } as PhoneBoxTrackedPost);
    added += 1;
  }
  return { posts: next, changed, added };
}

export type PhoneBoxBackfillRun = { pages: number; apiPosts: number; orders: number; changed: number; added: number; skipped?: string };

/** ไล่ GET /v1/posts ทุกหน้า (page_size=100) แล้วจับคู่กับทุกใบที่ส่งผ่าน phone-box */
export async function runPhoneBoxBackfill(fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<PhoneBoxBackfillRun> {
  const out: PhoneBoxBackfillRun = { pages: 0, apiPosts: 0, orders: 0, changed: 0, added: 0 };
  const key = await savedPhoneBoxKey();
  if (!key) return { ...out, skipped: 'ยังไม่ได้ใส่กุญแจ phone-box' };
  const baseUrl = (await getPhoneBoxKeyView()).base_url;
  const byOrder = new Map<string, Array<Partial<PhoneBoxTrackedPost>>>();
  let page = 1;
  let totalPages = 1;
  do {
    const b = (await getPost(baseUrl, key, `/v1/posts?page=${page}&page_size=100`, fetchImpl)) as { posts?: unknown; total_pages?: unknown } | null;
    const list = Array.isArray(b?.posts) ? b!.posts : [];
    totalPages = Math.min(Number(b?.total_pages) || 1, 500);
    out.pages += 1;
    for (const raw of list) {
      const p = parsePhoneBoxPost(raw);
      const oid = orderIdOfRequestId(p.request_id);
      if (!oid) continue;
      out.apiPosts += 1;
      byOrder.set(oid, [...(byOrder.get(oid) ?? []), p]);
    }
    page += 1;
  } while (page <= totalPages);
  const nowIso = new Date(now).toISOString();
  for (const order of await loadOrders(null)) {
    const api = byOrder.get(order.id.toLowerCase());
    if (!api) continue;
    const posts = Array.isArray(order.posts) ? order.posts : [];
    const m = mergeBackfill(order.id, posts, api, nowIso);
    if (m.changed === 0 && m.added === 0) continue;
    out.orders += 1;
    out.changed += m.changed;
    out.added += m.added;
    await savePosts(order.id, posts, m.posts);
  }
  return out;
}

export type PhoneBoxReconcile = {
  since: string;
  jarvis: { orders: number; posts: number };
  phoneBox: { orders: number; posts: number };
  /** มีใน Jarvis แต่ phone-box ไม่มี request_id นี้ */
  missingInPhoneBox: Array<{ request_id: string; request_no: string | null; group_name: string | null; status: string | null }>;
  /** phone-box มี request_id ของ Jarvis แต่ Jarvis ไม่มีงานนี้ */
  missingInJarvis: Array<{ request_id: string; group_name: string | null; status: string | null }>;
  /** มีทั้งสองฝั่งแต่สถานะไม่ตรง (ผลตอนเทียบ — Jarvis อาจยังไม่ได้อ่านรอบล่าสุด) */
  statusDiff: Array<{ request_id: string; jarvis: string | null; phoneBox: string | null }>;
  skipped?: string;
};

/**
 * เทียบงานของ Jarvis กับรายการของ phone-box ราย request_id (เจ้าของ 4 ธ.ค. 2569 — ทีม phone-box ขอ "แจ้งเฉพาะรายการที่ไม่ตรง")
 * 🔴 อ่านอย่างเดียว ไม่เขียนฐาน ไม่สร้างงาน · เทียบเฉพาะใบที่สั่งตั้งแต่ `since`
 */
export async function reconcilePhoneBox(sinceIso: string, fetchImpl: typeof fetch = fetch): Promise<PhoneBoxReconcile> {
  const out: PhoneBoxReconcile = { since: sinceIso, jarvis: { orders: 0, posts: 0 }, phoneBox: { orders: 0, posts: 0 }, missingInPhoneBox: [], missingInJarvis: [], statusDiff: [] };
  const key = await savedPhoneBoxKey();
  if (!key) return { ...out, skipped: 'ยังไม่ได้ใส่กุญแจ phone-box' };
  const baseUrl = (await getPhoneBoxKeyView()).base_url;
  const { rows } = await dbQuery<{ id: string; request_no: string | null; posts: PhoneBoxTrackedPost[] | null }>(
    `select id::text as id, request_no, job_snapshot->'phone_box_posts' as posts from ${ORDERS}
      where job_snapshot->>'sent_via' = 'phone-box' and created_at >= $1::timestamptz`,
    [sinceIso],
  );
  const mine = new Map<string, { request_no: string | null; post: PhoneBoxTrackedPost }>();
  const myOrders = new Set<string>();
  for (const r of rows) {
    myOrders.add(r.id.toLowerCase());
    for (const p of Array.isArray(r.posts) ? r.posts : []) if (p.request_id) mine.set(p.request_id, { request_no: r.request_no, post: p });
  }
  out.jarvis = { orders: rows.length, posts: mine.size };
  const theirs = new Map<string, Partial<PhoneBoxTrackedPost>>();
  const theirOrders = new Set<string>();
  let page = 1;
  let totalPages = 1;
  do {
    const b = (await getPost(baseUrl, key, `/v1/posts?page=${page}&page_size=100`, fetchImpl)) as { posts?: unknown; total_pages?: unknown } | null;
    totalPages = Math.min(Number(b?.total_pages) || 1, 500);
    for (const raw of Array.isArray(b?.posts) ? b!.posts : []) {
      const p = parsePhoneBoxPost(raw);
      const oid = orderIdOfRequestId(p.request_id);
      // นับเฉพาะงานของใบที่อยู่ในช่วง (phone-box ไม่ได้กรองวันให้)
      if (!oid || !p.request_id || !myOrders.has(oid)) continue;
      theirs.set(p.request_id, p);
      theirOrders.add(oid);
    }
    page += 1;
  } while (page <= totalPages);
  out.phoneBox = { orders: theirOrders.size, posts: theirs.size };
  for (const [rid, m] of mine) {
    const t = theirs.get(rid);
    if (!t) out.missingInPhoneBox.push({ request_id: rid, request_no: m.request_no, group_name: m.post.group_name ?? null, status: m.post.status ?? null });
    else if ((t.status ?? null) !== (m.post.status ?? null)) out.statusDiff.push({ request_id: rid, jarvis: m.post.status ?? null, phoneBox: t.status ?? null });
  }
  for (const [rid, t] of theirs) if (!mine.has(rid)) out.missingInJarvis.push({ request_id: rid, group_name: t.group_name ?? null, status: t.status ?? null });
  return out;
}

let running = false;
let stopped = false;

/** เปิดเฉพาะเซิร์ฟเวอร์จริง (ฐานบนเครื่อง dev = ฐานจริง แต่ไม่ให้เครื่อง dev วิ่งเขียน) · ปิดด้วย PHONE_BOX_TRACKING_ENABLED=false */
export function isPhoneBoxTrackingEnabled(production = isProductionRuntime()): boolean {
  if ((process.env.PHONE_BOX_TRACKING_ENABLED || '').trim().toLowerCase() === 'false') return false;
  return production;
}

export function startPhoneBoxTrackingWorker(): boolean {
  if (!isPhoneBoxTrackingEnabled()) return false;
  if (running) return true;
  running = true;
  stopped = false;
  void (async () => {
    let lastBackfill = 0;
    let lastOrderSync = 0;
    while (!stopped) {
      try {
        if (Date.now() - lastBackfill >= BACKFILL_EVERY_MS) {
          lastBackfill = Date.now();
          const b = await runPhoneBoxBackfill();
          logInfo('phoneBox.backfill', b);
          lastOrderSync = 0;
        }
        if (Date.now() - lastOrderSync >= ORDER_SYNC_EVERY_MS) {
          lastOrderSync = Date.now();
          const s = await runPhoneBoxOrderStatusSync();
          if (s.changed > 0 || s.failed > 0) logInfo('phoneBox.orderStatus', s);
        }
        const r = await runPhoneBoxTrackingOnce();
        if (r.read > 0 || r.skipped) logInfo('phoneBox.track', r);
      } catch (e) {
        logError('phoneBox.track', e);
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, PHONE_BOX_TRACK_EVERY_MS);
        t.unref?.();
      });
    }
    running = false;
  })();
  return true;
}

export function stopPhoneBoxTrackingWorker(): void {
  stopped = true;
}

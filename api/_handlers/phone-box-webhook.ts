/**
 * ═══ POST /api/integrations/phone-box/status — phone-box แจ้งสถานะโพสต์กลับมาที่ Jarvis (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "เพิ่ม webhook ให้ Jarvis รับสถานะงานจาก phone-box โดยใช้ request_id เดิมจับคู่กับงาน รองรับ status, reason และ post_url
 * >  ถ้าได้รับข้อมูลซ้ำ ให้อัปเดตงานเดิม"
 *
 * ยืนยันตัว: `Authorization: Bearer <key>` (หรือ `x-api-key`) · key ชื่อ `phone-box-webhook` · ออก/ยกเลิกได้ที่ ตั้งค่า › เชื่อมระบบภายนอก
 * body: `{ event_id?, request_id, status, reason?, post_url?, id? }` — หรือส่งเป็นรายการ `{ posts: [...] }` (ไม่เกิน 100)
 * - event_id ซ้ำกับตัวล่าสุดของงานนั้น = ข้าม (ตอบ duplicate) · ทีม phone-box ขอ 4 ธ.ค. 2569
 * - จับคู่ด้วย request_id เดิม (`jarvis-<เลขใบสั่ง>-<ลำดับ>`) เท่านั้น · ไม่ใช่ของเรา/ไม่พบ = ตอบว่าไม่พบ ไม่สร้างงานใหม่
 * - ส่งซ้ำ = อัปเดตแถวเดิม (ตัวเทียบ `mergeBackfill` ตัวเดียวกับตัวไล่งานเก่า) · ไม่มีอะไรเปลี่ยน = ไม่เขียนฐาน
 * - ตัวอ่านสถานะทุก 60 วิ (`phoneBoxTracking.ts`) ยังทำงานคู่กัน เป็นทางสำรองเมื่อ webhook ไม่มา
 */
import { sendError, type ApiReq, type ApiRes } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { dbTransaction } from '../_lib/postgres.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { logError, logInfo, logWarn } from '../_lib/logger.js';
import { withIntegrationKey } from '../_lib/integrationKeyAuth.js';
import { mergeBackfill, orderIdOfRequestId, syncPhoneBoxOrderStatus } from '../_lib/phoneBoxTracking.js';
import { parsePhoneBoxPost, PHONE_BOX_ACTIVE_STATUSES, type PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts.js';

export const PHONE_BOX_WEBHOOK_PATH = '/api/integrations/phone-box/status';
export const PHONE_BOX_WEBHOOK_KEY_NAME = 'phone-box-webhook';
const ORDERS = tableInAppSchema('job_posting_requests');
const MAX_ITEMS = 100;

export type PhoneBoxWebhookResult = { request_id: string | null; matched: boolean; changed: boolean; note?: string };

/** แปลง body เป็นรายการโพสต์ — รับทั้งตัวเดียวและ `{ posts: [...] }` */
export function webhookItems(body: unknown): unknown[] {
  if (body && typeof body === 'object' && Array.isArray((body as { posts?: unknown }).posts)) return (body as { posts: unknown[] }).posts;
  return [body];
}

/** อัปเดตใบเดียวในธุรกรรมสั้น (ล็อกแถวกันชนกับตัวอ่านทุก 60 วิ · รอล็อกไม่เกิน 3 วิ — ตารางนี้ So Scraping ใช้ด้วย) */
async function applyToOrder(
  orderId: string,
  items: Partial<PhoneBoxTrackedPost>[],
  nowIso: string,
): Promise<{ found: boolean; changed: number; matchedReqs: Set<string>; duplicates: Set<string>; stale: Set<string> }> {
  return dbTransaction(async (client) => {
    await client.query(`set local lock_timeout = '3s'`);
    await client.query(`set local statement_timeout = '10s'`);
    const { rows } = await client.query<{ posts: PhoneBoxTrackedPost[] | null }>(
      `select job_snapshot->'phone_box_posts' as posts from ${ORDERS}
        where id = $1::uuid and job_snapshot->>'sent_via' = 'phone-box' for update`,
      [orderId],
    );
    if (rows.length === 0) return { found: false, changed: 0, matchedReqs: new Set<string>(), duplicates: new Set<string>(), stale: new Set<string>() };
    const posts = Array.isArray(rows[0].posts) ? rows[0].posts : [];
    // event_id เดิมของงานนั้น = ส่งซ้ำ ข้าม (ไม่เขียนทับด้วยข้อมูลเก่า)
    const lastEvent = new Map(posts.filter((p) => p.request_id).map((p) => [p.request_id as string, p.last_event_id ?? null] as const));
    const duplicates = new Set<string>();
    // สถานะจบแล้ว (โพสต์สำเร็จ/ล้ม) ห้ามถอยกลับเป็น "กำลังทำ" — เหตุการณ์เก่าที่มาถึงทีหลัง (QA 5 ธ.ค. 2569)
    const statusOf = new Map(posts.filter((p) => p.request_id).map((p) => [p.request_id as string, p.status ?? null] as const));
    const stale = new Set<string>();
    const fresh = items.filter((it) => {
      const dup = Boolean(it.last_event_id) && lastEvent.get(it.request_id as string) === it.last_event_id;
      if (dup) duplicates.add(it.request_id as string);
      const cur = statusOf.get(it.request_id as string);
      const old = !dup && Boolean(cur) && !PHONE_BOX_ACTIVE_STATUSES.has(cur as string) && PHONE_BOX_ACTIVE_STATUSES.has(String(it.status ?? ''));
      if (old) stale.add(it.request_id as string);
      return !dup && !old;
    });
    const merged = mergeBackfill(orderId, posts, fresh, nowIso);
    const eventChanged = fresh.some((it) => it.last_event_id && lastEvent.get(it.request_id as string) !== it.last_event_id);
    const matchedReqs = new Set(merged.posts.map((p) => p.request_id).filter((r): r is string => Boolean(r)));
    if (merged.changed > 0 || merged.added > 0 || eventChanged) {
      await client.query(
        `update ${ORDERS}
            set job_snapshot = jsonb_set(coalesce(job_snapshot, '{}'::jsonb), '{phone_box_posts}', $2::jsonb, true)
          where id = $1::uuid`,
        [orderId, JSON.stringify(merged.posts)],
      );
    }
    // ผลที่มาช้ากว่าสถานะจบแล้ว ≠ event ซ้ำ — ตอบเหตุจริง + จด log (QA 12 ธ.ค. 2569 ข้อ 13 · เดิมรวมเป็น "duplicate event_id" เงียบ ๆ)
    if (stale.size > 0) logWarn('phone-box.webhook.stale', { orderId, requests: [...stale], statuses: [...stale].map((r) => statusOf.get(r)) });
    return { found: true, changed: merged.changed + merged.added, matchedReqs, duplicates, stale };
  });
}

async function handler(req: ApiReq, res: ApiRes): Promise<void> {
  if ((req.method || 'GET').toUpperCase() !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed', 'POST เท่านั้น');
  }
  const body = await readJsonBody(req);
  const raw = webhookItems(body);
  if (raw.length === 0 || raw.length > MAX_ITEMS) return sendError(res, 400, 'Bad request', `ส่งได้ครั้งละ 1–${MAX_ITEMS} รายการ`);

  const nowIso = new Date().toISOString();
  const results: PhoneBoxWebhookResult[] = [];
  const byOrder = new Map<string, Partial<PhoneBoxTrackedPost>[]>();
  for (const r of raw) {
    const p = parsePhoneBoxPost(r);
    const ev = r && typeof r === 'object' ? (r as { event_id?: unknown }).event_id : null;
    if (typeof ev === 'string' && ev.trim()) p.last_event_id = ev.trim().slice(0, 200);
    const rid = p.request_id ?? null;
    if (!rid || !p.status) {
      results.push({ request_id: rid, matched: false, changed: false, note: 'ต้องมี request_id และ status' });
      continue;
    }
    const orderId = orderIdOfRequestId(rid);
    if (!orderId) {
      results.push({ request_id: rid, matched: false, changed: false, note: 'request_id ไม่ใช่งานที่ Jarvis ส่ง' });
      continue;
    }
    byOrder.set(orderId, [...(byOrder.get(orderId) ?? []), p]);
  }

  try {
    for (const [orderId, items] of byOrder) {
      const out = await applyToOrder(orderId, items, nowIso);
      // ผลเปลี่ยน = ตั้งสถานะใบตามกติกา So Scraping ทันที (9 ธ.ค. 2569) · พังไม่ทำให้ webhook ล้ม — ตัวเฝ้าทำซ้ำทุก 10 นาที
      if (out.found && out.changed > 0) {
        await syncPhoneBoxOrderStatus(orderId).catch((e: unknown) => logError('phoneBox.orderStatus.one', e, { id: orderId }));
      }
      for (const it of items) {
        const matched = out.found && out.matchedReqs.has(it.request_id as string);
        const dup = out.duplicates.has(it.request_id as string);
        const late = out.stale.has(it.request_id as string);
        results.push({
          request_id: it.request_id ?? null,
          matched,
          changed: matched && !dup && !late && out.changed > 0,
          ...(late
            ? { note: 'stale: งานนี้จบแล้ว ไม่รับสถานะที่ยังไม่จบ' }
            : dup
              ? { note: 'duplicate event_id' }
              : matched
                ? {}
                : { note: 'ไม่พบงานนี้ใน Jarvis' }),
        });
      }
    }
  } catch (e) {
    logError('phone-box.webhook', e);
    return sendError(res, 503, 'Service Unavailable', 'บันทึกสถานะไม่สำเร็จ ลองส่งใหม่');
  }

  const matched = results.filter((r) => r.matched).length;
  logInfo('phone-box.webhook', { items: results.length, matched, changed: results.filter((r) => r.changed).length });
  // รายการเดียวที่ไม่พบ = 404 ให้ phone-box รู้ · หลายรายการ = 200 พร้อมผลรายตัว
  if (results.length === 1 && !results[0].matched) return sendError(res, 404, 'Not found', results[0].note ?? 'ไม่พบงานนี้ใน Jarvis');
  res.status(200).json({ ok: true, matched, results });
}

export default withIntegrationKey(PHONE_BOX_WEBHOOK_KEY_NAME, handler);

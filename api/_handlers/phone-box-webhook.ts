/**
 * ═══ POST /api/integrations/phone-box/status — phone-box แจ้งสถานะโพสต์กลับมาที่ Jarvis (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "เพิ่ม webhook ให้ Jarvis รับสถานะงานจาก phone-box โดยใช้ request_id เดิมจับคู่กับงาน รองรับ status, reason และ post_url
 * >  ถ้าได้รับข้อมูลซ้ำ ให้อัปเดตงานเดิม"
 *
 * ยืนยันตัว: header `x-api-key` (key ชื่อ `phone-box-webhook` · ออก/ยกเลิกได้ที่ ตั้งค่า › เชื่อมระบบภายนอก)
 * body: `{ request_id, status, reason?, post_url?, id? }` — หรือส่งเป็นรายการ `{ posts: [...] }` (ไม่เกิน 100)
 * - จับคู่ด้วย request_id เดิม (`jarvis-<เลขใบสั่ง>-<ลำดับ>`) เท่านั้น · ไม่ใช่ของเรา/ไม่พบ = ตอบว่าไม่พบ ไม่สร้างงานใหม่
 * - ส่งซ้ำ = อัปเดตแถวเดิม (ตัวเทียบ `mergeBackfill` ตัวเดียวกับตัวไล่งานเก่า) · ไม่มีอะไรเปลี่ยน = ไม่เขียนฐาน
 * - ตัวอ่านสถานะทุก 60 วิ (`phoneBoxTracking.ts`) ยังทำงานคู่กัน เป็นทางสำรองเมื่อ webhook ไม่มา
 */
import { sendError, type ApiReq, type ApiRes } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { dbTransaction } from '../_lib/postgres.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { logError, logInfo } from '../_lib/logger.js';
import { withIntegrationKey } from '../_lib/integrationKeyAuth.js';
import { mergeBackfill, orderIdOfRequestId } from '../_lib/phoneBoxTracking.js';
import { parsePhoneBoxPost, type PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts.js';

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
async function applyToOrder(orderId: string, items: Partial<PhoneBoxTrackedPost>[], nowIso: string): Promise<{ found: boolean; changed: number; matchedReqs: Set<string> }> {
  return dbTransaction(async (client) => {
    await client.query(`set local lock_timeout = '3s'`);
    await client.query(`set local statement_timeout = '10s'`);
    const { rows } = await client.query<{ posts: PhoneBoxTrackedPost[] | null }>(
      `select job_snapshot->'phone_box_posts' as posts from ${ORDERS}
        where id = $1::uuid and job_snapshot->>'sent_via' = 'phone-box' for update`,
      [orderId],
    );
    if (rows.length === 0) return { found: false, changed: 0, matchedReqs: new Set<string>() };
    const posts = Array.isArray(rows[0].posts) ? rows[0].posts : [];
    const merged = mergeBackfill(orderId, posts, items, nowIso);
    const matchedReqs = new Set(merged.posts.map((p) => p.request_id).filter((r): r is string => Boolean(r)));
    if (merged.changed > 0 || merged.added > 0) {
      await client.query(
        `update ${ORDERS}
            set job_snapshot = jsonb_set(coalesce(job_snapshot, '{}'::jsonb), '{phone_box_posts}', $2::jsonb, true)
          where id = $1::uuid`,
        [orderId, JSON.stringify(merged.posts)],
      );
    }
    return { found: true, changed: merged.changed + merged.added, matchedReqs };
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
      for (const it of items) {
        const matched = out.found && out.matchedReqs.has(it.request_id as string);
        results.push({ request_id: it.request_id ?? null, matched, changed: matched && out.changed > 0, ...(matched ? {} : { note: 'ไม่พบงานนี้ใน Jarvis' }) });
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

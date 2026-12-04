// @vitest-environment node
/**
 * phone-box แจ้งสถานะกลับด้วย webhook (เจ้าของ 4 ธ.ค. 2569) — จับคู่ request_id เดิม · ส่งซ้ำอัปเดตแถวเดิม · ไม่สร้างงานใหม่
 * + คำบนจอ: awaiting_executor = "รับงานแล้ว รอคิว" · อ่านไม่ได้ = "ตรวจสถานะไม่ได้ชั่วคราว" คงสถานะล่าสุด
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { webhookItems } from '../../api/_handlers/phone-box-webhook';
import { mergeBackfill } from '../../api/_lib/phoneBoxTracking';
import { parsePhoneBoxPost, phoneBoxStatusText } from '../../src/lib/phoneBoxPosts';
import { INTEGRATIONS } from '../../src/lib/integrationKeys';

const ORDER = '3f2a9c1e-5b7d-4e2a-9f10-6c8d2b4a7e91';
const RID = `jarvis-${ORDER}-3`;

describe('webhook phone-box', () => {
  it('รับทั้งตัวเดียวและ { posts: [...] }', () => {
    expect(webhookItems({ request_id: RID, status: 'submitted' })).toHaveLength(1);
    expect(webhookItems({ posts: [{}, {}] })).toHaveLength(2);
  });
  it('ส่งซ้ำ = อัปเดตแถวเดิม ไม่เพิ่มแถว · สถานะ/เหตุ/ลิงก์ตามที่ส่ง', () => {
    const posts = [{ request_id: RID, post_id: 'p_77', group_name: 'หางานบางนา', status: 'awaiting_executor' }];
    const hit = parsePhoneBoxPost({ request_id: RID, status: 'submitted', reason: null, post_url: 'https://facebook.com/groups/1/posts/2' });
    const once = mergeBackfill(ORDER, posts, [hit], '2026-12-04T03:00:00.000Z');
    expect(once.posts).toHaveLength(1);
    expect(once.posts[0]).toMatchObject({ status: 'submitted', post_url: 'https://facebook.com/groups/1/posts/2', post_id: 'p_77' });
    const twice = mergeBackfill(ORDER, once.posts, [hit], '2026-12-04T03:01:00.000Z');
    expect(twice.posts).toHaveLength(1);
    expect(twice.changed).toBe(0);
  });
  it('ลงทะเบียนเส้น · ออกกุญแจได้จากหน้าตั้งค่า', () => {
    expect(readFileSync('api/_handlers/registry.ts', 'utf8')).toContain("'/api/integrations/phone-box/status': phoneBoxWebhookHandler");
    expect(INTEGRATIONS.find((i) => i.name === 'phone-box-webhook')?.endpoints).toEqual(['/api/integrations/phone-box/status']);
  });
});

describe('คำสถานะบนจอ', () => {
  it('รับงานแล้ว รอคิว · ตรวจไม่ได้ชั่วคราวคงสถานะล่าสุด', () => {
    expect(phoneBoxStatusText({ status: 'awaiting_executor' }).text).toBe('รับงานแล้ว รอเครื่องโพสต์');
    expect(phoneBoxStatusText({ status: 'awaiting_executor', check_error: 'phone-box ตอบ 502' }).text).toBe('ตรวจสถานะไม่ได้ชั่วคราว · ล่าสุด รับงานแล้ว รอเครื่องโพสต์');
    expect(phoneBoxStatusText({ status: null, check_error: 'timeout' }).text).toBe('ตรวจสถานะไม่ได้ชั่วคราว');
  });
});

import { pickDueReads } from '../../api/_lib/phoneBoxTracking';
describe('ตัวอ่านสถานะทุก 60 วิ อ่านงานที่รอนานสุดก่อน', () => {
  it('ใบเก่าที่ไม่ได้อ่านนานได้คิวก่อนใบใหม่ · ไม่เกินโควตา', () => {
    const now = Date.parse('2026-12-04T06:50:00Z');
    const fresh = { request_id: 'a', status: 'awaiting_executor', status_url: '/v1/posts/a1', checked_at: '2026-12-04T06:48:30Z' };
    const stale = { request_id: 'b', status: 'awaiting_executor', status_url: '/v1/posts/b1', checked_at: '2026-12-04T06:40:00Z' };
    const picked = pickDueReads([[fresh, fresh], [stale]], now, 1);
    expect([...picked]).toEqual([[1, [0]]]);
    expect([...pickDueReads([[fresh, fresh], [stale]], now, 10).values()].flat()).toHaveLength(3);
  });
});

import { integrationKeyOf } from '../../api/_lib/integrationKeyAuth';
describe('Bearer key + event_id', () => {
  it('รับ key จาก Authorization: Bearer หรือ x-api-key', () => {
    expect(integrationKeyOf({ headers: { authorization: 'Bearer abc123' } } as never)).toBe('abc123');
    expect(integrationKeyOf({ headers: { 'x-api-key': 'k1' } } as never)).toBe('k1');
    expect(integrationKeyOf({ headers: {} } as never)).toBe('');
  });
  it('event_id ซ้ำ = ข้าม · เทียบงานกับ phone-box อ่านอย่างเดียว', () => {
    const h = readFileSync('api/_handlers/phone-box-webhook.ts', 'utf8');
    expect(h).toContain("lastEvent.get(it.request_id as string) === it.last_event_id");
    const t = readFileSync('api/_lib/phoneBoxTracking.ts', 'utf8');
    const fn = t.slice(t.indexOf('export async function reconcilePhoneBox'), t.indexOf('let running = false;'));
    expect(fn).not.toMatch(/update |insert |savePosts|sendPhoneBoxPost/);
  });
});

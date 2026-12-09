import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PHONE_BOX_UNCONFIRMED_GRACE_MS,
  phoneBoxOrderStatusOwnedBySystem,
  phoneBoxOrderVerdict,
  soStatusOfPhoneBox,
  type PhoneBoxTrackedPost,
} from '@/lib/phoneBoxPosts';

/**
 * เจ้าของ 9 ธ.ค. 2569 "สถานะทำไมไม่ทำให้เหมือนกับทาง So Scraping ไปเลย" + "แก้ย้อนหลังด้วย"
 * ทีม phone-box: 202 = รับเข้าคิว · นับโพสต์แล้วเมื่อได้ post_url เท่านั้น · uncertain = ต้องตรวจผล ห้ามส่งซ้ำ
 */
const SENT = Date.parse('2026-12-01T02:00:00Z');
const post = (status: string | null, extra: Partial<PhoneBoxTrackedPost> = {}): PhoneBoxTrackedPost => ({
  post_id: 'pb_test',
  request_id: 'jarvis-00000000-0000-4000-8000-000000000001-1',
  group_name: 'กลุ่มทดสอบ',
  status,
  reason: null,
  post_url: null,
  ...extra,
});

describe('สถานะใบสั่งโพสต์ที่ส่งผ่าน phone-box', () => {
  it('มีกลุ่มที่ได้ลิงก์ = โพสต์แล้ว (แม้กลุ่มอื่นยังรอ)', () => {
    const v = phoneBoxOrderVerdict([post('submitted', { post_url: 'https://www.facebook.com/groups/1/posts/2' }), post('awaiting_executor')], SENT, SENT + 1000);
    expect(v).toEqual({ status: 'posted', note: null });
  });
  it('ยังมีกลุ่มรอคิว/กำลังโพสต์/ยังไม่ได้อ่าน = กำลังทำ', () => {
    for (const st of ['awaiting_executor', 'preparing', 'submitting', null, 'something_new']) {
      expect(phoneBoxOrderVerdict([post(st), post('failed')], SENT, SENT + 10 * PHONE_BOX_UNCONFIRMED_GRACE_MS)?.status).toBe('in_progress');
    }
  });
  it('โพสต์แล้วไม่มีลิงก์ / ต้องตรวจผล / รอแอดมิน = รอ 24 ชม. จากวันสั่ง แล้วค่อยตีกลับ', () => {
    const posts = [post('uncertain'), post('submitted'), post('pending_approval')];
    expect(phoneBoxOrderVerdict(posts, SENT, SENT + PHONE_BOX_UNCONFIRMED_GRACE_MS - 1)?.status).toBe('in_progress');
    expect(phoneBoxOrderVerdict(posts, SENT, SENT + PHONE_BOX_UNCONFIRMED_GRACE_MS)?.status).toBe('rejected');
  });
  it('จบหมดไม่ได้ลิงก์ = ตีกลับ พร้อมเหตุจาก phone-box นับเป็นกลุ่ม', () => {
    const cancel = 'ยกเลิกงานค้าง 8 ธ.ค. 2569 ถ้ายังต้องการโพสต์ ให้สั่งใหม่';
    const v = phoneBoxOrderVerdict([post('cancelled', { reason: cancel }), post('cancelled', { reason: cancel }), post('failed')], SENT, SENT + 1000);
    expect(v?.status).toBe('rejected');
    expect(v?.note).toBe(`ตีกลับ: ส่งผ่าน phone-box ไม่ได้ลิงก์โพสต์สักกลุ่ม · ${cancel} 2 กลุ่ม · ล้มเหลว 1 กลุ่ม`);
  });
  it('ไม่มีรายกลุ่ม = ไม่ตัดสิน', () => {
    expect(phoneBoxOrderVerdict([], SENT, SENT)).toBeNull();
  });
  it('เขียนทับเฉพาะสถานะที่ระบบตั้งเอง — ใบที่คนตีกลับ/ยกเลิกไม่แตะ', () => {
    expect(phoneBoxOrderStatusOwnedBySystem('in_progress', null)).toBe(true);
    expect(phoneBoxOrderStatusOwnedBySystem('posted', 'ส่ง phone-box (บัญชี) 3/3 กลุ่ม')).toBe(true);
    expect(phoneBoxOrderStatusOwnedBySystem('rejected', 'ตีกลับ: ส่งผ่าน phone-box ไม่ได้ลิงก์โพสต์สักกลุ่ม · ล้มเหลว 1 กลุ่ม')).toBe(true);
    expect(phoneBoxOrderStatusOwnedBySystem('rejected', 'ส่ง phone-box (บัญชี) 0/3 กลุ่ม')).toBe(true);
    expect(phoneBoxOrderStatusOwnedBySystem('rejected', 'ตีกลับ: รูปไม่ตรงตำแหน่ง')).toBe(false);
    expect(phoneBoxOrderStatusOwnedBySystem('cancelled', null)).toBe(false);
    expect(phoneBoxOrderStatusOwnedBySystem('pending', null)).toBe(false);
  });
  it('รายกลุ่มนับเผยแพร่แล้วเมื่อได้ลิงก์เท่านั้น', () => {
    expect(soStatusOfPhoneBox('submitted', null)).toBe('waiting');
    expect(soStatusOfPhoneBox('submitted', 'https://www.facebook.com/groups/1/posts/2')).toBe('posted');
    expect(soStatusOfPhoneBox('cancelled', null)).toBe('failed');
  });
  it('ตัวเฝ้าตั้งสถานะใบหลังบันทึกผลทุกครั้ง + รอบเต็มทุก 10 นาที (รอบแรก = แก้ย้อนหลัง) · update มีเงื่อนไขสถานะเดิม', () => {
    const src = readFileSync('api/_lib/phoneBoxTracking.ts', 'utf8');
    expect(src).toContain('await syncPhoneBoxOrderStatus(order.id, now).catch(');
    expect(src).toContain('runPhoneBoxOrderStatusSync()');
    expect(src).toContain('where id = $1::uuid and status = $4 returning id');
  });
  it('🔴 ใบที่ปิดแล้วไม่ถอยกลับเป็น in_progress (ชน unique index กันสั่งซ้ำ ทำรอบแรกบนเว็บจริงค้าง 9 ธ.ค. 2569) · ใบเดียวพังไม่หยุดทั้งรอบ', () => {
    const src = readFileSync('api/_lib/phoneBoxTracking.ts', 'utf8');
    const fn = src.slice(src.indexOf('export async function syncPhoneBoxOrderStatus'), src.indexOf('export type PhoneBoxOrderSyncRun'));
    expect(fn).toContain("if (v.status === 'in_progress') return null;");
    const all = src.slice(src.indexOf('export async function runPhoneBoxOrderStatusSync'), src.indexOf('async function loadOrders'));
    expect(all).toContain('syncPhoneBoxOrderStatus(id, now).catch(');
  });
  it('webhook ของ phone-box ตั้งสถานะใบทันทีเมื่อผลเปลี่ยน', () => {
    const wh = readFileSync('api/_handlers/phone-box-webhook.ts', 'utf8');
    expect(wh).toContain('await syncPhoneBoxOrderStatus(orderId).catch(');
  });
});

/**
 * แบบโพสต์ใหม่ 2 แบบ (เจ้าของ 8 ธ.ค. 2569 "รูป แล้ว แคปชั่นไปไว้ใต้คอมเม้น" · "โพสต์สั้น 130 ตัวอักษร" · Choice "เพิ่มทั้ง 2 แบบ")
 * - รูป + คอมเมนต์ (image_comment): ตัวโพสต์มีแค่รูป · ข้อความเต็ม + ลิงก์สมัครเป็นคอมเมนต์แรก · phone-box ยังไม่ได้
 * - ข้อความสั้นอย่างเดียว (short_only): ≤130 ตัว ไม่มีลิงก์ ไม่มีคอมเมนต์ · แนบรูปได้ · phone-box ส่งได้เมื่อไม่แนบรูป
 * ข้อมูลในไฟล์นี้เป็นข้อมูลสมมติ
 */
import { describe, expect, it } from 'vitest';
import {
  SO_POST_MODE_LABEL,
  SO_POST_STYLE_PARTS,
  soModeHasShortText,
  soPostModeOf,
  soPostOrderError,
  soPostSnapshot,
  soPostStyleFromValue,
  soPostStyleOf,
  soSnapshotError,
} from '@/lib/soScraping';
import { phoneBoxPostsOf } from '@/lib/phoneBoxPosts';

const LINK = 'https://jarvis.example/apply/p/abc1234';
const CAPTION = `รับสมัครพนักงานขับรถ\n💰 รายได้ 18,000++ บาท/เดือน\nสมัครงานได้ที่ : ${LINK}`;
const SHORT = 'รับสมัครพนักงานขับรถ รายได้ 18,000++ บาท/เดือน โทร 0900000000 (คุณทดสอบ)';
const AUTOPOST = { account_id: 'acc-1', apply_link: LINK, group_ids: ['g1'] };

describe('ข้อความสั้นอย่างเดียว', () => {
  it('ข้อความที่ส่งไปโพสต์ = ข้อความสั้น · ไม่ต้องมีข้อความเต็ม/ลิงก์', () => {
    const snap = soPostSnapshot({}, { mode: 'short_only', caption: CAPTION, groupIds: ['g1'], shortText: `  ${SHORT} ` });
    expect(snap).toMatchObject({ post_mode: 'short_only', caption: SHORT, short_text: SHORT });
    expect(soPostOrderError({ mode: 'short_only', caption: '', groupIds: ['g1'], shortText: SHORT })).toBeNull();
    expect(soSnapshotError('content', { ...AUTOPOST, ...snap })).toBeNull();
  });
  it('ไม่มีข้อความสั้น / เกิน 130 = ส่งไม่ได้', () => {
    expect(soPostOrderError({ mode: 'short_only', caption: CAPTION, groupIds: ['g1'], shortText: '' })).toBe('ใส่ข้อความสั้นก่อนสั่งโพสต์');
    expect(soPostOrderError({ mode: 'short_only', caption: CAPTION, groupIds: ['g1'], shortText: 'ก'.repeat(131) })).toBe('ข้อความสั้นเกิน 130 ตัว');
  });
  it('phone-box ได้ข้อความสั้นไปโพสต์', () => {
    const snap = soPostSnapshot({}, { mode: 'short_only', caption: CAPTION, groupIds: ['g1'], shortText: SHORT });
    expect(phoneBoxPostsOf({ ...snap, apply_link: LINK }, [{ id: 'g1', name: 'กลุ่มทดสอบ' }])).toEqual([{ groupId: 'g1', groupName: 'กลุ่มทดสอบ', content: SHORT }]);
  });
});

describe('รูป + คอมเมนต์', () => {
  it('ข้อความเต็มต้องมีลิงก์สมัคร (เป็นคอมเมนต์แรก) · ไม่ส่ง short_text', () => {
    const snap = soPostSnapshot({}, { mode: 'image_comment', caption: CAPTION, groupIds: ['g1'], shortText: SHORT });
    expect(snap).toMatchObject({ post_mode: 'image_comment', caption: CAPTION });
    expect(snap).not.toHaveProperty('short_text');
    expect(soSnapshotError('content', { ...AUTOPOST, ...snap })).toBeNull();
    expect(soSnapshotError('content', { ...AUTOPOST, ...snap, caption: 'รับสมัครพนักงานขับรถ' })).toBe('ข้อความประกาศต้องมีลิงก์สมัครที่เลือก');
    expect(soPostOrderError({ mode: 'image_comment', caption: '', groupIds: ['g1'] })).toBe('ใส่ข้อความประกาศก่อนสั่งโพสต์');
  });
});

describe('ช่องแบบโพสต์ ↔ post_mode', () => {
  it('แต่ละแบบบอกว่าข้อความสั้น/ข้อความเต็ม/รูป อยู่ไหน', () => {
    expect(SO_POST_STYLE_PARTS.image_comment).toEqual({ shortText: false, caption: 'comment', image: 'required' });
    expect(SO_POST_STYLE_PARTS.short_only).toEqual({ shortText: true, caption: null, image: 'optional' });
    expect(soPostModeOf('short_only', true)).toBe('short_only');
    expect(soPostModeOf('image_comment', false)).toBe('image_comment');
    expect(soModeHasShortText('short_only')).toBe(true);
    expect(soModeHasShortText('image_comment')).toBe(false);
  });
  it('สั่งซ้ำจากใบเดิมได้แบบเดิมกลับมา · ค่าแปลก = ข้อความเต็ม', () => {
    for (const s of ['full', 'short', 'short_only', 'image_comment', 'image_only'] as const) {
      expect(soPostStyleOf(soPostModeOf(s, false))).toBe(s);
      expect(soPostStyleFromValue(s)).toBe(s);
    }
    expect(soPostStyleOf('caption_image')).toBe('full');
    expect(soPostStyleOf(undefined)).toBe('full');
    expect(soPostStyleFromValue('x')).toBe('full');
    expect(SO_POST_MODE_LABEL.short_only).toBe('ข้อความสั้นอย่างเดียว');
    expect(SO_POST_MODE_LABEL.image_comment).toBe('รูป + คอมเมนต์');
  });
});

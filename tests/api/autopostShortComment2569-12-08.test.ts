/**
 * Autopost แบบรูป + ข้อความสั้น (เจ้าของ 8 ธ.ค. 2569 Choice "ทำเลย เลือกตอนสั่ง")
 * ตัวโพสต์ = รูป + ข้อความสั้น ≤130 · ข้อความเต็ม + ลิงก์สมัคร = คอมเมนต์แรก (So Scraping คอมเมนต์ให้) · phone-box ยังไม่รับ
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHORT_POST_MAX, SO_POST_MODE_LABEL, SO_POST_MODES, soPostModeOf, soPostOrderError, soPostSnapshot, soSnapshotError } from '@/lib/soScraping';
import { SHORT_POST_MAX as CAPTION_SHORT_MAX } from '@/lib/autopostCaption';

const LINK = 'https://jarvis.example/apply/p/abc1234';
const CAPTION = `รับสมัครพนักงานรับรถจอด\n💰 รายได้ 18,200++ บาท/เดือน\nโทรติดต่อ : 0900000000 (คุณทดสอบ)\nสมัครงานได้ที่ : ${LINK}`;
const SHORT = 'รับสมัครพนักงานรับรถจอด รายได้ 18,200++ บาท/เดือน โซนลาดพร้าว โทร 0900000000 (คุณทดสอบ)';

describe('แบบโพสต์ short_comment', () => {
  it('มีในรายการแบบโพสต์ · ความยาวข้อความสั้นนิยามที่เดียว (130)', () => {
    expect(SO_POST_MODES).toContain('short_comment');
    expect(SO_POST_MODE_LABEL.short_comment).toBe('ข้อความสั้น + คอมเมนต์');
    expect(SHORT_POST_MAX).toBe(130);
    expect(CAPTION_SHORT_MAX).toBe(SHORT_POST_MAX);
  });
  it('snapshot มี short_text เฉพาะแบบนี้ · ข้อความเต็มยังมีลิงก์สมัคร', () => {
    const snap = soPostSnapshot({ position: 'พนักงานรับรถจอด' }, { mode: 'short_comment', caption: CAPTION, groupIds: ['g1'], shortText: `  ${SHORT}  ` });
    expect(snap).toMatchObject({ post_mode: 'short_comment', short_text: SHORT, caption: CAPTION });
    const other = soPostSnapshot({}, { mode: 'caption_image', caption: CAPTION, groupIds: ['g1'], shortText: SHORT });
    expect(other).not.toHaveProperty('short_text');
  });
  it('ไม่มีข้อความสั้น / เกิน 130 = ส่งไม่ได้ (หน้าเว็บและ server ตัวเดียวกัน)', () => {
    expect(soPostOrderError({ mode: 'short_comment', caption: CAPTION, groupIds: ['g1'], shortText: '' })).toBe('ใส่ข้อความสั้นก่อนสั่งโพสต์');
    expect(soPostOrderError({ mode: 'short_comment', caption: CAPTION, groupIds: ['g1'], shortText: 'ก'.repeat(131) })).toBe('ข้อความสั้นเกิน 130 ตัว');
    expect(soPostOrderError({ mode: 'short_comment', caption: CAPTION, groupIds: ['g1'], shortText: SHORT })).toBeNull();
    const base = { post_mode: 'short_comment', caption: CAPTION, group_ids: ['g1'], account_id: 'acc-1', apply_link: LINK };
    expect(soSnapshotError('content', base)).toBe('ใส่ข้อความสั้นก่อนสั่งโพสต์');
    expect(soSnapshotError('content', { ...base, short_text: SHORT })).toBeNull();
  });
});

describe('ป๊อป Autopost + เส้นส่ง', () => {
  const dialog = readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8');
  const api = readFileSync('api/_handlers/matching-job-postings.ts', 'utf8');
  it('แบบสั้น: ช่องข้อความโพสต์ร่างจากตัวเดียวกับโพสต์เอง · ข้อความเต็มเป็นคอมเมนต์แรก · ส่ง shortText ไปในใบสั่ง', () => {
    expect(dialog).toContain('buildShortPostText(job, { contact, caption })');
    expect(dialog).toContain('data-testid="autopost-short-text"');
    expect(dialog).toContain("{parts.caption === 'comment' ? 'คอมเมนต์แรก' : 'ข้อความประกาศ'}");
    expect(dialog).toContain('{ mode, caption: finalCaption, groupIds: picked, shortText, background: withImage ? null : postBg }');
  });
  it('หน้าตาแบบโพสต์เอง: ช่องแบบโพสต์ชุดกลาง + รูป (ไม่แนบ / แนบ) · ข้อความสั้นไม่บังคับรูป', () => {
    expect(dialog).toContain('options={SO_POST_STYLE_OPTIONS}');
    expect(dialog).toContain('testId="autopost-style"');
    expect(dialog).toContain('data-testid="autopost-attach"');
    expect(dialog).toContain('const mode: SoPostMode = soPostModeOf(postStyle, attachImage);');
    expect(dialog).toContain("const withImage = parts.image === 'required' || attachImage;");
    expect(soPostModeOf('short', false)).toBe('short_comment');
    expect(soPostModeOf('short', true)).toBe('short_comment');
    expect(soPostModeOf('full', true)).toBe('caption_image');
    expect(soPostModeOf('full', false)).toBe('caption_only');
    expect(soPostModeOf('image_only', false)).toBe('image_only');
  });
  it('phone-box ไม่รับแบบนี้ ทั้งในป๊อปและที่ server', () => {
    expect(dialog).toContain("parts.caption === 'comment' && (box || account?.phoneBox)");
    expect(api).toContain("if (jobSnapshot.post_mode === 'short_comment' || jobSnapshot.post_mode === 'image_comment') {");
  });
});

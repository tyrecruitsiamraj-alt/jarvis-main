/** พื้นหลังสีของโพสต์ข้อความสั้น (เจ้าของ 9 ธ.ค. 2569 เลือกสีในป๊อปสั่งโพสต์) */
import { describe, expect, it } from 'vitest';
import { SO_POST_BACKGROUNDS, SO_POST_BG_DEFAULT, soPostBgOf, soPostSnapshot } from '@/lib/soScraping';
import { FB_POST_BG } from '@/lib/designTokens';

const base = { position: 'พนักงานขับรถ', location: 'สาทร' };
const groups = ['111', '222'];

describe('soPostSnapshot post_bg', () => {
  it('ข้อความสั้น + คอมเมนต์ ไม่แนบรูป = ส่งเลขพื้นหลัง', () => {
    const s = soPostSnapshot(base, { mode: 'short_comment', caption: 'ข้อความเต็ม', groupIds: groups, shortText: 'รับสมัครคนขับรถ', background: 2 });
    expect(s.post_bg).toBe(2);
  });
  it('ข้อความสั้นอย่างเดียว = ส่งเลขพื้นหลัง', () => {
    const s = soPostSnapshot(base, { mode: 'short_only', caption: '', groupIds: groups, shortText: 'รับสมัครคนขับรถ', background: 5 });
    expect(s.post_bg).toBe(5);
  });
  it('ไม่มีพื้นหลัง (0) / แนบรูป (null) / แบบข้อความเต็ม = ไม่มีช่อง post_bg', () => {
    expect(soPostSnapshot(base, { mode: 'short_comment', caption: 'x', groupIds: groups, shortText: 'y', background: 0 })).not.toHaveProperty('post_bg');
    expect(soPostSnapshot(base, { mode: 'short_comment', caption: 'x', groupIds: groups, shortText: 'y', background: null })).not.toHaveProperty('post_bg');
    expect(soPostSnapshot(base, { mode: 'caption_only', caption: 'x', groupIds: groups, background: 2 })).not.toHaveProperty('post_bg');
    expect(soPostSnapshot(base, { mode: 'image_comment', caption: 'x', groupIds: groups, background: 2 })).not.toHaveProperty('post_bg');
  });
});

describe('soPostBgOf', () => {
  it('ค่าเริ่ม = แดง · เรียงตามแถวพื้นหลังของ Facebook (ไม่มีพื้นหลัง ม่วง แดง ดำ …)', () => {
    expect(SO_POST_BG_DEFAULT).toBe(2);
    expect(SO_POST_BACKGROUNDS.map((b) => b.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('ทุกพื้นหลังที่เลือกได้มีสีให้วาดตัวอย่าง', () => {
    for (const b of SO_POST_BACKGROUNDS) if (b.value) expect(FB_POST_BG[b.value]).toBeTruthy();
  });
  it('อ่านเลขจากใบเดิม · อ่านไม่ออก = ค่าเริ่ม', () => {
    expect(soPostBgOf(3)).toBe(3);
    expect(soPostBgOf('7')).toBe(7);
    expect(soPostBgOf(0)).toBe(0);
    expect(soPostBgOf(99)).toBe(SO_POST_BG_DEFAULT);
    expect(soPostBgOf('abc')).toBe(SO_POST_BG_DEFAULT);
  });
});

describe('ป๊อปใบขอ 3 แท็บ ขนาดคงที่ (เจ้าของ 9 ธ.ค. 2569 "กรอบมันย่อๆหุบๆ")', () => {
  it('กว้าง·สูงเท่ากันทุกแท็บ ไม่สลับตามแท็บ', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/jobs/JobBoardView.tsx', 'utf8');
    expect(src).toContain("stepsPopup ? 'h-[min(92dvh,860px)] w-[min(calc(100vw-1.25rem),80rem)]'");
    expect(src).not.toContain("postingView === 'order'\n                ? 'w-");
  });
});

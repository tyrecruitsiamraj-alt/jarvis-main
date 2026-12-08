/**
 * โพสต์เอง = Autopost ที่คนโพสต์เอง · phone-box = Autopost ที่ส่งไปมือถือ (เจ้าของ 8 ธ.ค. 2569
 * "Phone box ก็คือ Autopost แต่แค่ส่งไป phone box · โพสต์เองก็ไม่ต่างกับ Autopost มันแค่โพสต์เอง")
 * - แบบโพสต์ชุดเดียวกันทั้งสองป๊อป (`SO_POST_STYLE_OPTIONS` · 5 แบบตั้งแต่ 8 ธ.ค. 2569)
 * - phone-box ยังรับรูปไม่ได้ ⇒ บอกบนจอและ server ไม่รับ (เคยส่งไปแค่ข้อความ รูปหายเงียบ)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SO_POST_STYLE_OPTIONS } from '@/lib/soScraping';

const read = (p: string) => readFileSync(p, 'utf8');

describe('แบบโพสต์ชุดเดียวกัน', () => {
  it('Autopost กับโพสต์เองใช้ตัวเลือกชุดเดียวกัน', () => {
    expect(SO_POST_STYLE_OPTIONS.map((o) => o.label)).toEqual(['ข้อความเต็ม', 'ข้อความสั้น + คอมเมนต์', 'ข้อความสั้นอย่างเดียว', 'รูป + คอมเมนต์', 'รูปอย่างเดียว']);
    for (const p of ['src/components/jobs/AutopostDialog.tsx', 'src/components/jobs/ManualPostPanel.tsx']) {
      const src = read(p);
      expect(src).toContain('options={SO_POST_STYLE_OPTIONS}');
      expect(src).not.toContain("{ value: 'short', label:");
    }
  });
  it('โพสต์เองแบบรูปอย่างเดียว: ต้องมีรูป ไม่ตรวจข้อความ ไม่มีปุ่มคัดลอกข้อความ · เปิดกลุ่ม = นับว่าโพสต์', () => {
    const manual = read('src/components/jobs/ManualPostPanel.tsx');
    expect(manual).toContain('const withImage = imageFixed || attachImage;');
    expect(manual).toContain('const captionBad = parts.caption !== null &&');
    expect(manual).toContain('(withImage && !postImageId)');
    expect(manual).toContain('{noPostText ? null : (');
    expect(manual).toContain('if (noPostText && r) {');
    // ตัวแปรต้องประกาศก่อน effect รูปที่ใช้ (ใช้ก่อนประกาศ = ป๊อปพังทั้งอัน)
    expect(manual.indexOf('const withImage = imageFixed || attachImage;')).toBeLessThan(manual.indexOf('}, [withImage, postImageId]);'));
    const field = read('src/components/jobs/PostImageField.tsx');
    expect(field).toContain('{fixed ? null : (');
  });
  it('phone-box แนบรูปไม่ได้ — ป๊อปบอก และ server ไม่รับ', () => {
    const auto = read('src/components/jobs/AutopostDialog.tsx');
    expect(auto).toContain("...(withImage && (box || account?.phoneBox) ? ['phone-box ยังแนบรูปไม่ได้");
    const api = read('api/_handlers/matching-job-postings.ts');
    expect(api).toContain("if (jobSnapshot.post_mode === 'caption_image' || jobSnapshot.post_mode === 'image_only' || jobSnapshot.post_mode === 'image_comment' || jobSnapshot.image_url) {");
    expect(api.indexOf("'phone-box ยังแนบรูปไม่ได้")).toBeLessThan(api.indexOf('const posts = phoneBoxPostsOf(jobSnapshot, options.groups);'));
  });
});

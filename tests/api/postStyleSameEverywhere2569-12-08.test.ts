/**
 * โพสต์เอง = Autopost ที่คนโพสต์เอง · phone-box = Autopost ที่ส่งไปมือถือ (เจ้าของ 8 ธ.ค. 2569
 * "Phone box ก็คือ Autopost แต่แค่ส่งไป phone box · โพสต์เองก็ไม่ต่างกับ Autopost มันแค่โพสต์เอง")
 * - แบบโพสต์ 3 ตัวเลือกเหมือนกันทั้งสองป๊อป (ข้อความเต็ม / ข้อความสั้น + คอมเมนต์ / รูปอย่างเดียว)
 * - phone-box ยังรับรูปไม่ได้ ⇒ บอกบนจอและ server ไม่รับ (เคยส่งไปแค่ข้อความ รูปหายเงียบ)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const LABELS = ["{ value: 'full', label: 'ข้อความเต็ม' }", "{ value: 'short', label: 'ข้อความสั้น + คอมเมนต์' }", "{ value: 'image_only', label: 'รูปอย่างเดียว' }"];

describe('แบบโพสต์ชุดเดียวกัน', () => {
  it('Autopost กับโพสต์เองมี 3 ตัวเลือกเหมือนกัน', () => {
    const auto = read('src/components/jobs/AutopostDialog.tsx');
    const manual = read('src/components/jobs/ManualPostPanel.tsx');
    for (const l of LABELS) {
      expect(auto).toContain(l);
      expect(manual).toContain(l);
    }
  });
  it('โพสต์เองแบบรูปอย่างเดียว: ต้องมีรูป ไม่ตรวจข้อความ ไม่มีปุ่มคัดลอกข้อความ · เปิดกลุ่ม = นับว่าโพสต์', () => {
    const manual = read('src/components/jobs/ManualPostPanel.tsx');
    expect(manual).toContain('const withImage = imageOnly || attachImage;');
    expect(manual).toContain('const captionBad = !imageOnly &&');
    expect(manual).toContain('(withImage && !postImageId)');
    expect(manual).toContain('{imageOnly ? null : (');
    expect(manual).toContain('if (imageOnly && r) {');
    // ตัวแปรต้องประกาศก่อน effect รูปที่ใช้ (ใช้ก่อนประกาศ = ป๊อปพังทั้งอัน)
    expect(manual.indexOf('const withImage = imageOnly || attachImage;')).toBeLessThan(manual.indexOf('}, [withImage, postImageId]);'));
    const field = read('src/components/jobs/PostImageField.tsx');
    expect(field).toContain('{fixed ? null : (');
  });
  it('phone-box แนบรูปไม่ได้ — ป๊อปบอก และ server ไม่รับ', () => {
    const auto = read('src/components/jobs/AutopostDialog.tsx');
    expect(auto).toContain("...(withImage && (box || account?.phoneBox) ? ['phone-box ยังแนบรูปไม่ได้");
    const api = read('api/_handlers/matching-job-postings.ts');
    expect(api).toContain("if (jobSnapshot.post_mode === 'caption_image' || jobSnapshot.post_mode === 'image_only' || jobSnapshot.image_url) {");
    expect(api.indexOf("'phone-box ยังแนบรูปไม่ได้")).toBeLessThan(api.indexOf('const posts = phoneBoxPostsOf(jobSnapshot, options.groups);'));
  });
});

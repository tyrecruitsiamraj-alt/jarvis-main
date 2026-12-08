// @vitest-environment node
/**
 * 8 ธ.ค. 2569 — โพสต์เอง: กดเปิดกลุ่ม = คัดลอกรูปให้ด้วย · การ์ดบอท LINE มีเบอร์เจ้าหน้าที่สรรหาเมื่อลิงก์ไม่ได้ใส่เบอร์
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('โพสต์เอง คัดลอกรูปตอนเปิดกลุ่ม', () => {
  const src = readFileSync('src/components/jobs/ManualPostPanel.tsx', 'utf8');
  it('แนบรูป = ปุ่ม "เปิดกลุ่ม + คัดลอกรูป" · คัดลอก PNG ก่อนแล้วค่อยเปิดกลุ่ม · คัดลอกไม่ได้บอกทางโหลดรูป', () => {
    // withImage = แนบรูป หรือแบบรูปอย่างเดียว (8 ธ.ค. 2569)
    expect(src).toContain("withImage && postImageId ? 'เปิดกลุ่ม + คัดลอกรูป' : 'เปิดกลุ่ม'");
    expect(src).toMatch(/navigator\.clipboard\.write\(\[new ClipboardItem\(\{ 'image\/png': png \}\)\]\),[\s\S]*?1500\)\),[\s\S]*?window\.open\(url, '_blank', 'noopener,noreferrer'\);/);
    expect(src).toContain('คัดลอกรูปไม่ได้ กด "โหลดรูป" แล้วแนบเอง');
  });
});

describe('การ์ดบอท LINE มีเบอร์', () => {
  it('ลิงก์ไม่มีเบอร์ผู้ติดต่อ = ใช้ชื่อ + เบอร์เจ้าหน้าที่สรรหาของใบขอ', () => {
    const h = readFileSync('api/_handlers/public/apply-link.ts', 'utf8');
    expect(h).toContain('const useRecruiter = !posting.contactPhone?.trim() && !!recruiter?.phone?.trim();');
    expect(h).toMatch(/contactName,\s*\n\s*contactPhone,/);
  });
});

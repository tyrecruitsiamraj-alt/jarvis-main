/**
 * ข้อความโพสต์แยกจากการ์ด "ผู้สมัครจะเห็นแบบนี้" — 8 ธ.ค. 2569
 * เจ้าของ: "ถ้าแก้เม้นก็ไม่แก้ที่ผู้สมัครจะเห็นด้วยได้ไหม" → Choice แยกกัน + ปุ่ม "แก้ในการ์ดผู้สมัครด้วย"
 * และ "ทำป๊อปสั่งโพสต์ของจริงตามแบบร่างเลย" — 2 คอลัมน์ · ข้อความเต็มขึ้นเฉพาะแบบที่ใช้ · บอกว่าลิงก์สมัครพาไปไหน
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cardUsesPostText, savedPostTextOf } from '@/lib/postText';
import { cleanFieldOverrides } from '../../api/_lib/siamrajUnitNotes';

const read = (f: string) => readFileSync(f, 'utf8');

describe('ข้อความโพสต์ที่เปิดมา', () => {
  it('มี post_text = ใช้ข้อความนั้น · null = ข้อความร่าง (ไม่ตกไปใช้ของการ์ด)', () => {
    expect(savedPostTextOf({ post_text_edited: 'รับสมัครพนักงานขับรถ', public_post_text: 'การ์ด' })).toBe('รับสมัครพนักงานขับรถ');
    expect(savedPostTextOf({ post_text_edited: null, public_post_text: 'การ์ด' })).toBeNull();
  });
  it('ใบเก่าที่ยังไม่เคยแยก (ไม่มีคีย์) = ข้อความที่การ์ดใช้อยู่ ของที่ทีมแก้ไว้ไม่หาย', () => {
    expect(savedPostTextOf({ public_post_text: ' ข้อความเก่า ' })).toBe('ข้อความเก่า');
    expect(savedPostTextOf({})).toBeNull();
  });
  it('API เก็บ post_text · null คงคีย์ไว้ (จอรู้ว่าไม่ใช่ใบเก่า)', () => {
    expect(cleanFieldOverrides({ post_text: ' ก ' })?.post_text).toBe('ก');
    const cleared = cleanFieldOverrides({ post_text: null });
    expect(cleared && 'post_text' in cleared).toBe(true);
    expect(cleared?.post_text).toBeNull();
    expect(read('api/_handlers/siamraj-unit-requests.ts')).toContain("if ('post_text' in fo) it.post_text_edited = fo.post_text ?? null;");
  });
});

describe('ปุ่ม แก้ในการ์ดผู้สมัครด้วย', () => {
  it('เทียบแบบที่หน้าสมัครเห็น (ตัดบรรทัดลิงก์)', () => {
    expect(cardUsesPostText('รับสมัคร\n💰 รายได้ 20,000', 'รับสมัคร\n💰 รายได้ 20,000\nสมัครงานได้ที่ : https://x.test/apply/p/AB12')).toBe(true);
    expect(cardUsesPostText('รับสมัคร', 'รับสมัครด่วน')).toBe(false);
    expect(cardUsesPostText(null, 'รับสมัคร')).toBe(false);
  });
  it('แก้ข้อความ = บันทึก post_text อย่างเดียว · กดปุ่มถึงบันทึก post_caption · ถอนได้', () => {
    for (const f of ['src/components/jobs/AutopostDialog.tsx', 'src/components/jobs/ManualPostPanel.tsx']) {
      const src = read(f);
      expect(src).toContain('usePostTextSaveOnLeave(noteKey, ');
      expect(read('src/hooks/usePostTextSave.ts')).toContain('saveUnitFieldOverridesPatch(key, { post_text: pending.text })');
      expect(src).not.toContain('{ post_caption: pending.text }');
      expect(src).toContain('<PostCardSync job={job} postText={caption}');
      expect(src).toContain('<ApplyPathLine job={job} linkWhere={parts.caption}');
    }
    const sync = read('src/components/jobs/PostCardSync.tsx');
    expect(sync).toContain('แก้ในการ์ดผู้สมัครด้วย');
    expect(sync).toContain('การ์ดกลับไปใช้ข้อมูลใบขอ');
    expect(sync).toContain('การ์ดผู้สมัครใช้ข้อความนี้แล้ว');
  });
});

describe('ป๊อปตามแบบร่าง', () => {
  it('ข้อความเต็มขึ้นเฉพาะแบบที่ใช้: ในโพสต์ หรือ คอมเมนต์แรก', () => {
    for (const f of ['src/components/jobs/AutopostDialog.tsx', 'src/components/jobs/ManualPostPanel.tsx']) {
      const src = read(f);
      expect(src).toContain("{parts.caption === 'post' ? captionBlock : null}");
      expect(src).toContain("{parts.caption === 'comment' ? captionBlock : null}");
      expect(src).toContain('xl:grid-cols-2');
    }
  });
  it('ลิงก์สมัครพาไป LINE เมื่อ BU เปิดสวิตช์ · ไม่มีลิงก์บอกตรง ๆ', () => {
    const src = read('src/components/jobs/PostCardSync.tsx');
    expect(src).toContain('กดแล้วไปแชท LINE');
    expect(src).toContain('กดแล้วไปฟอร์มสมัคร');
    expect(src).toContain('ไม่มีลิงก์สมัคร');
  });
});

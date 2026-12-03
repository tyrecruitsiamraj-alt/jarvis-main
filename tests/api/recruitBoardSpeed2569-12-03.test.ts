// @vitest-environment node
/**
 * ═══ หน้ากล่องงาน/งานสรรหาโหลดช้า (เจ้าของ 3 ธ.ค. 2569 "ตอนนี้หน้า สรรหา โหลดข้อมูลช้ามาก") ═══
 * วัดบนเว็บจริง: รายการใบสั่งโพสต์ 7–12 วิ · ตั้งค่าเอกสาร 8.3 วิทุกครั้ง · รอเหตุจาก So Scraping 4 วิทุกครั้ง
 * 1. รายการใบสั่งโพสต์ไม่ดึงผลรายกลุ่ม phone-box (3.2 MB) · บอร์ดเลือกใบล่าสุดต่อ (ใบ, ประเภท) ที่ฐาน — 5.8 MB → 1.3 MB
 * 2. หน้างานสรรหาถามตั้งค่าเอกสารแบบสั้น ไม่รอรายชื่อโมเดลจากเซิร์ฟเวอร์ AI (ติดต่อไม่ได้ = รอ 8 วิ)
 * 3. เหตุค้างจาก So Scraping จำ 3 นาทีต่อใบ
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');

describe('ใบสั่งโพสต์', () => {
  const src = read('api/_lib/jobPostingRequests.ts');
  it('รายการตัดผล phone-box ออก · ใบเดียวยังได้ครบ (ป๊อปสถานะ phone-box อ่าน/เขียนช่องนี้)', () => {
    expect(src).toContain("const COLS = `${COLS_BASE}, job_snapshot - 'phone_box_posts' as job_snapshot`;");
    expect(src).toContain("selectPostings(`where id = $1 limit 1`, [key], { phoneBoxPosts: true })");
  });
  it('บอร์ดเลือกใบล่าสุดต่อ (ใบ, ประเภท) ที่ฐาน', () => {
    expect(src).toMatch(/select distinct on \(job_id, request_type\) id from \$\{table\}/);
  });
  it('ที่เขียน snapshot เป็นการรวม ไม่ใช่เขียนทับ (อ่านแบบตัดแล้วเขียนกลับไม่ทำให้ผล phone-box หาย)', () => {
    expect(src).toContain("set job_snapshot = coalesce(job_snapshot, '{}'::jsonb) || $2::jsonb");
  });
});

describe('ตั้งค่าเอกสารแบบสั้น', () => {
  it('?brief=1 ตอบแค่เปิดใช้ไหม · หน้างานสรรหาใช้แบบสั้น', () => {
    expect(read('api/_handlers/document-settings.ts')).toContain("if (!isAdmin || one(req.query?.brief) === '1') return res.status(200).json(base);");
    const ws = read('src/components/recruit-rm/RmWorkspace.tsx');
    expect(ws).toContain('fetchDocumentSettingsBrief()');
    expect(ws).not.toContain('fetchDocumentSettings()');
  });
});

describe('เหตุค้างจาก So Scraping', () => {
  it('จำ 3 นาทีต่อใบ (ทั้งผลที่ได้และผลว่าง)', () => {
    const src = read('api/_handlers/matching-job-postings.ts');
    expect(src).toContain('const STUCK_ISSUE_TTL_MS = 3 * 60_000;');
    expect(src).toContain('stuckIssueCache.set(key, { at: Date.now(), issues });');
  });
});

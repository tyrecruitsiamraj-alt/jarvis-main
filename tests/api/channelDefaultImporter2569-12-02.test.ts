/**
 * คนนำเข้าตามช่องทาง (เจ้าของ 2 ธ.ค. 2569)
 * "ให้เป็นว่านไปถ้ามาจาก Tiktok live แต่ถ้ามาจาก line broadcast ให้เป็นเจมส์" + Choice "ปิด เปลี่ยนไม่ได้"
 * - ใบที่ไม่มีคนกด (ไม่มีลิงก์ + ไม่มี created_by_name) = คนนำเข้าที่ตั้งไว้ที่ช่องทาง › ของช่องทางหลัก
 * - ตั้งจากหน้าจัดช่องทาง (ไม่ฝังชื่อในโค้ด) · ป๊อปรายละเอียดผู้สมัครแก้คนนำเข้าทับไม่ได้
 * - ตัวตัดสินที่เดียว (`channelImporterSql`) ใช้ทั้งใบประวัติและหน้าภาพรวมสรรหา
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { channelImporterSql } from '../../api/_lib/recruitPostings';

const read = (p: string) => readFileSync(p, 'utf8');

describe('ตัวตัดสินคนนำเข้าตามช่องทาง', () => {
  const sql = channelImporterSql('a');

  it('🔴 ใช้เฉพาะใบที่ไม่มีคนกด — ไม่มีลิงก์ และไม่มี created_by_name', () => {
    expect(sql).toMatch(/a\.link_id is null and nullif\(btrim\(a\.created_by_name\), ''\) is null/);
  });

  it('จับช่องทางด้วย channel_id ก่อน · ไม่มี id ค่อยเทียบชื่อ "หลัก · รอง" (LINE Broadcast เก็บเป็นชื่อ)', () => {
    expect(sql).toContain('cc.id = a.channel_id');
    expect(sql).toContain("cp.name || ' · ' || cc.name");
    expect(sql).toMatch(/a\.channel_id is null\s+and lower\(btrim/);
  });

  it('ช่องทางรองไม่ได้ตั้ง = ใช้คนนำเข้าของช่องทางหลัก', () => {
    expect(sql.indexOf('cc.default_importer_user_id')).toBeLessThan(sql.indexOf('cp.default_importer_user_id'));
  });

  it('ใบประวัติและหน้าภาพรวมสรรหาใช้ตัวตัดสินเดียวกัน ไม่เขียนซ้ำ', () => {
    expect(read('api/_handlers/job-applications.ts')).toContain("${channelImporterSql('a')}");
    const ov = read('api/_handlers/recruit-overview.ts');
    expect(ov).toContain("${channelImporterSql('a')}");
    // ไม่มีคนกด: คนนำเข้าของช่องทางมาก่อนเจ้าหน้าที่สรรหาของใบขอ
    expect(ov.indexOf("${channelImporterSql('a')}")).toBeLessThan(ov.indexOf('ua.recruiter_name), \'\') from ${UNIT_ASSIGN}'));
  });
});

describe('ตั้งจากหน้าจอ', () => {
  it('migration เพิ่มคอลัมน์อย่างเดียว + lock_timeout', () => {
    const m = read('migrations/205_channel_default_importer.sql');
    expect(m).toContain("set lock_timeout = '5s'");
    expect(m).toContain('add column if not exists default_importer_user_id uuid null');
    expect(m).not.toMatch(/\bupdate\b|\bdelete\b|\bdrop\b/i);
  });

  it('API รับ defaultImporterUserId และเช็กว่าเป็นบัญชีที่ยังใช้งาน', () => {
    expect(read('api/_handlers/recruit-channels.ts')).toContain('defaultImporterUserId:');
    expect(read('api/_lib/recruitPostings.ts')).toContain("throw new Error('ไม่พบผู้ใช้ที่เลือก หรือบัญชีถูกปิดแล้ว')");
  });

  it('หน้าจัดช่องทางมีช่องเลือกคนนำเข้าต่อแถว', () => {
    const page = read('src/pages/recruit/RecruitChannelsPage.tsx');
    expect(page).toContain('aria-label={`คนนำเข้าของ ${row.name}`}');
    expect(page).toContain("fetchResponsibleNames('online')");
    expect(page).toContain('updateRecruitChannel(row.id, { defaultImporterUserId: userId })');
  });

  it('🔴 ป๊อปรายละเอียดผู้สมัคร: คนนำเข้าแสดงอย่างเดียว แก้ทับไม่ได้', () => {
    const panel = read('src/components/recruit-rm/ApplicantInfoPanel.tsx');
    expect(panel).toContain('<Field label="คนนำเข้า">{show(applicantResponsibleName(a, jobRecruiter))}</Field>');
    expect(panel).not.toContain('aria-label="คนนำเข้า"');
  });
});

// @vitest-environment node
/**
 * ลิงก์สมัครพาไป LIFF ของ OA (เจ้าของ 8 ธ.ค. 2569 Choice "ลิงก์เดิมพาไป LIFF" · migration 209)
 * https://liff.line.me/<LIFF ID>?code=<รหัส apply-link> แทนแชต "สมัครงาน #รหัส" · ไม่ตั้ง LIFF = แชตแบบเดิม
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lineApplyTargetUrl, lineApplyUrl, lineLiffUrl, normalizeLiffId } from '../../src/lib/buLineIds';

describe('ลิงก์ LIFF', () => {
  it('รูปลิงก์ตามที่ทีมบอทส่งมา', () => {
    expect(lineLiffUrl('2013049913-QJlRtz7Z', 'c2dfzkv')).toBe('https://liff.line.me/2013049913-QJlRtz7Z?code=c2dfzkv');
  });
  it('ตั้ง LIFF = ลิงก์ LIFF · ไม่ตั้ง = แชต OA เดิม', () => {
    expect(lineApplyTargetUrl('@soworkjob', '2013049913-QJlRtz7Z', 'abc1234')).toBe('https://liff.line.me/2013049913-QJlRtz7Z?code=abc1234');
    expect(lineApplyTargetUrl('@soworkjob', null, 'abc1234')).toBe(lineApplyUrl('@soworkjob', 'abc1234'));
    expect(lineApplyTargetUrl('@soworkjob', undefined, 'abc1234')).toBe(lineApplyUrl('@soworkjob', 'abc1234'));
  });
  it('ค่าที่พิมพ์: ID ตรง ๆ หรือวางลิงก์ทั้งก้อน · ว่าง = ลบ · ผิดรูป = invalid', () => {
    expect(normalizeLiffId(' 2013050538-8EYq26ca ')).toBe('2013050538-8EYq26ca');
    expect(normalizeLiffId('https://liff.line.me/2013050106-xNK7Xpy4?code={code}')).toBe('2013050106-xNK7Xpy4');
    expect(normalizeLiffId('')).toBeNull();
    expect(normalizeLiffId(null)).toBeNull();
    expect(normalizeLiffId('@soworkjob')).toBe('invalid');
    expect(normalizeLiffId('2013050106-xNK7 Xpy4')).toBe('invalid');
  });
});

describe('ฝั่ง server + จอ', () => {
  it('apply-link ใช้ LIFF เฉพาะ BU ที่เปิดสวิตช์ (ยังรับสมัคร) · คอลัมน์เพิ่มอย่างเดียว', () => {
    const link = readFileSync('api/_handlers/public/apply-link.ts', 'utf8');
    expect(link).toContain('const liffId = lineId ? (await getBuLiffIds())[postingBu] : undefined;');
    expect(link).toContain('lineOaUrl: lineId ? lineApplyTargetUrl(lineId, liffId, link.code) : null,');
    const mig = readFileSync('migrations/209_bu_line_liff.sql', 'utf8');
    expect(mig).toContain("set lock_timeout = '5s';");
    expect(mig).toContain('add column if not exists liff_id text null');
  });
  it('ตั้ง LIFF ได้เฉพาะ admin · จดบันทึก · ช่องในหน้าตั้งค่า', () => {
    const h = readFileSync('api/_handlers/bu-line-ids.ts', 'utf8');
    expect(h).toMatch(/role !== 'admin'[\s\S]*'liffId' in body/);
    expect(h).toContain("action: 'bu-line-id.liff'");
    const tab = readFileSync('src/pages/settings/LineIdsTab.tsx', 'utf8');
    expect(tab).toContain('data-testid={`line-liff-${bu}`}');
    const page = readFileSync('src/pages/public/PublicPostingApplyPage.tsx', 'utf8');
    // คอม + LIFF = ปุ่มสมัครทาง LINE แทน QR · ยังมีกรอกบนเว็บแทน
    expect(page).toContain('data-testid="apply-line-desktop-liff"');
    expect(page).toContain('<a href={desktopLineUrl}>สมัครทาง LINE</a>');
    expect(page).toContain('data-testid="apply-line-desktop-web"');
  });
});

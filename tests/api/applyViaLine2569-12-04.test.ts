// @vitest-environment node
/**
 * ลิงก์สมัครพาไปแชต LINE OA ของ BU (เจ้าของ 4 ธ.ค. 2569 "แค่เปลี่ยนจากไปหน้ากรอก เป็นไปหน้า แอดไลน์" · migration 207)
 * สเปกที่ทีมบอทตกลง: line.me/R/oaMessage/{%40OA}/?{"สมัครงาน #" + code} · บอทเปิดรหัสด้วย nohit=1 + Bearer key line-bot
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lineApplyMessage, lineApplyUrl } from '../../src/lib/buLineIds';

describe('ลิงก์เปิดแชต LINE OA', () => {
  it('@ เป็น %40 · ข้อความ "สมัครงาน #รหัส" เข้ารหัสทั้งก้อน', () => {
    expect(lineApplyMessage('66acbu2')).toBe('สมัครงาน #66acbu2');
    expect(lineApplyUrl('@soworkjob', '66acbu2')).toBe(
      `https://line.me/R/oaMessage/%40soworkjob/?${encodeURIComponent('สมัครงาน #66acbu2')}`,
    );
    // ID ที่ไม่มี @ ก็เติมให้
    expect(lineApplyUrl('so.green', 'abc')).toContain('/oaMessage/%40so.green/?');
  });
});

describe('ฝั่ง server', () => {
  const link = readFileSync('api/_handlers/public/apply-link.ts', 'utf8');
  it('บอทเปิดรหัสไม่นับคลิกซ้ำ · ชื่อคนสร้างให้เฉพาะคำขอที่มี key', () => {
    expect(link).toContain("const noHit = getQuery(req, 'nohit') === '1';");
    expect(link).toContain('countHit: !isSignedInViewer(req) && !noHit');
    expect(link).toContain("const botFields = botKey === 'valid' ? await botLinkFields(");
  });
  it('พาไป LINE เฉพาะ BU ที่เปิดสวิตช์ และยังรับสมัคร', () => {
    expect(link).toContain("status !== 'closed' && posting.departmentCode ? await getApplyLineTargets() : {}");
    const lib = readFileSync('api/_lib/buLineIds.ts', 'utf8');
    expect(lib).toContain('where apply_via_line = true');
    expect(readFileSync('migrations/207_bu_line_apply.sql', 'utf8')).toContain('apply_via_line boolean not null default false');
  });
  it('key ของระบบภายนอกรับทั้ง x-api-key และ Bearer (ทีมบอทใช้ Bearer)', () => {
    const auth = readFileSync('api/_lib/integrationKeyAuth.ts', 'utf8');
    expect(auth).toMatch(/integrationKeyStatus[\s\S]*?const key = integrationKeyOf\(req\);/);
  });
});

describe('หน้าจอ', () => {
  it('หน้าลิงก์พาไป LINE (มีปุ่มกดเองเผื่อเด้งไม่ได้) · สวิตช์ต่อ BU ในตั้งค่า', () => {
    const page = readFileSync('src/pages/public/PublicPostingApplyPage.tsx', 'utf8');
    expect(page).toContain('window.location.replace(data.lineOaUrl);');
    expect(page).toContain('data-testid="apply-line-redirect"');
    // คอมพิวเตอร์ไม่มีแอป LINE (7 ธ.ค. 2569) — QR + กรอกบนเว็บแทน · มือถือเด้งเหมือนเดิม
    expect(page).toContain("data.lineOaUrl && data.status !== 'closed' && isMobileDevice()");
    expect(page).toContain('data-testid="apply-line-desktop"');
    expect(page).toContain('data-testid="apply-line-desktop-web"');
    const tab = readFileSync('src/pages/settings/LineIdsTab.tsx', 'utf8');
    expect(tab).toContain('data-testid={`line-apply-${bu}`}');
    expect(tab).toContain('disabled={!saved?.[bu] || busy !== null}');
  });
});

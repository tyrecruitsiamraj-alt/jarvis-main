// @vitest-environment node
/**
 * QA ทั้งระบบ 5 ธ.ค. 2569 รอบต่อ (`docs/qa-2569-12-05.md`) — ข้อ 34 · 42 (ข้อมูลสมมติทั้งหมด)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { soAccountProblems, soRejectReason } from '../../src/lib/soScraping';

describe('ข้อ 34 · ข้อความ error ดิบของเครื่องโพสต์ไม่ขึ้นการ์ด', () => {
  it('รหัสเครือข่าย/คำสั่งเบราว์เซอร์ = "เครื่องโพสต์เปิด Facebook ไม่ได้"', () => {
    expect(soRejectReason('ตีกลับ: รอบโพสต์หยุดก่อนจบ (page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://www.facebook.com/)')).toBe(
      'รอบโพสต์หยุดก่อนจบ (เครื่องโพสต์เปิด Facebook ไม่ได้)',
    );
  });
  it('ข้อความที่อ่านมาจากหน้า Facebook ถูกตัดทิ้ง เหลือแค่ว่าไม่รับโพสต์', () => {
    expect(soRejectReason('ตีกลับ: ไม่สำเร็จ 1 กลุ่ม · กลุ่มหางานตัวอย่าง: Facebook ไม่รับโพสต์: พนักงานตัวอย่าง · OPL0000001 → กลุ่ม 123 — สร้างโพสต์สมมติ')).toBe(
      'ไม่สำเร็จ 1 กลุ่ม · กลุ่มหางานตัวอย่าง: Facebook ไม่รับโพสต์',
    );
  });
  it('ข้อความคนอ่านรู้เรื่องอยู่แล้วคงเดิม', () => {
    expect(soRejectReason('ตีกลับ: โควต้าค้นหาวันนี้เต็มแล้ว')).toBe('โควต้าค้นหาวันนี้เต็มแล้ว');
  });
  it('บัญชีเว็บหางานหมดอายุ = เตือนบนหัวหน้าครั้งเดียว · เกิน 3 วัน/ไม่ใช่ปัญหาบัญชี = ไม่เตือน', () => {
    const now = Date.parse('2026-12-05T10:00:00+07:00');
    const at = '2026-12-04T10:00:00+07:00';
    const out = soAccountProblems(
      [
        { status: 'rejected', notes: 'ตีกลับ: บัญชีเว็บหางานของ XX หมดอายุ', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: บัญชีเว็บหางานของ XX หมดอายุ', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: โควต้าค้นหาวันนี้เต็มแล้ว', updated_at: at },
        { status: 'rejected', notes: 'ตีกลับ: YY ยังไม่มีบัญชีค้นหา', updated_at: '2026-11-20T10:00:00+07:00' },
        { status: 'completed', notes: 'ตีกลับ: บัญชีเว็บหางานของ ZZ หมดอายุ', updated_at: at },
      ],
      now,
    );
    expect(out).toEqual(['บัญชีเว็บหางานของ XX หมดอายุ']);
  });
});

describe('ข้อ 42 · ใบขอที่ ERP ปิดหายจากป๊อปกดย่อยหน้าหลักตามรอบเดียวกับหน้าหลัก', () => {
  it('server ไม่จำผลทั้งก้อน · ใบขอเปิดอ่านทุกครั้ง · หน้าเว็บจำแค่ 20 วิ', () => {
    const h = readFileSync('api/_handlers/home-drill.ts', 'utf8');
    expect(h).not.toContain('cache.set(key, { at: Date.now(), body })');
    expect(h).toContain('const [{ rows, flags }, openJobIds] = await Promise.all([');
    expect(readFileSync('src/lib/homeDrillApi.ts', 'utf8')).toContain('const KEEP_MS = 20_000;');
  });
});

describe('ภาพรวมคิดไว้ล่วงหน้า (เจ้าของ 5 ธ.ค. 2569 Choice "คิดไว้ล่วงหน้า") — ช่วงอ่านอย่างเดียวบังคับที่ตัวฐาน', () => {
  it('ใน runReadOnly ทุกคำสั่งห่อด้วย BEGIN READ ONLY · นอกช่วงใช้ทางเดิม (pool ปลอม ไม่ต่อฐานจริง)', async () => {
    const sent: string[] = [];
    const client = { query: async (t: string) => (sent.push(t), { rows: [{ ok: 1 }] }), release: () => sent.push('release') };
    const fake = { connect: async () => client, query: async (t: string) => (sent.push(`pool:${t}`), { rows: [] }) };
    const g = globalThis as unknown as { __jarvisPgPool?: { pool: unknown } };
    const before = g.__jarvisPgPool;
    const envBefore = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgres://fake.invalid/none';
    g.__jarvisPgPool = { pool: fake };
    try {
      const { dbQuery, runReadOnly, outsideReadOnly } = await import('../../api/_lib/postgres');
      await runReadOnly(() => dbQuery('select 1'));
      expect(sent.slice(0, 1)).toEqual(['BEGIN READ ONLY']);
      expect(sent).toContain('select 1');
      expect(sent).toContain('COMMIT');
      sent.length = 0;
      await runReadOnly(() => outsideReadOnly(() => dbQuery('select 2')));
      expect(sent).toEqual(['pool:select 2']);
      sent.length = 0;
      await dbQuery('select 3');
      expect(sent).toEqual(['pool:select 3']);
    } finally {
      g.__jarvisPgPool = before;
      if (envBefore === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = envBefore;
    }
  });
  it('ตัวเตรียมคิดใน runReadOnly · ชุดอายุ < 75 วิ · ก้อนล้ม = ไม่ใช้ชุดนั้น · สำเนาใบขอรีเฟรชนอกช่วง · เซิร์ฟเวอร์จริงเท่านั้น', () => {
    const h = readFileSync('api/_handlers/recruit-overview.ts', 'utf8');
    expect(h).toContain('const body = await runReadOnly(async () => {');
    expect(h).toContain('export const OVERVIEW_PREPARED_MAX_AGE_MS = 75_000;');
    expect(h).toContain("if (Object.keys(body.errors ?? {}).length > 0) {");
    expect(readFileSync('api/_lib/unitRequestCache.ts', 'utf8')).toContain('const value = await outsideReadOnly(load);');
    expect(readFileSync('server/local-api.ts', 'utf8')).toContain('startRecruitOverviewPrepareWorker(isProductionRuntime());');
  });
});

describe('ข้อ 38 · ดูแลหลังเริ่มงานเลยรอบ → เตือนคนดูแล · ค้างเกิน 2 วันเตือนหัวหน้า BU (เจ้าของ Choice 5 ธ.ค. 2569)', () => {
  const now = new Date('2026-12-05T09:00:00+07:00');
  it('รอบ preset: ลงผลตั้งแต่วันรอบแล้ว = ไม่เลย · ยังไม่ลงผล = เลยตั้งแต่วันรอบแรก', async () => {
    const { presetOverdueSince } = await import('../../src/lib/aftercareRounds');
    expect(presetOverdueSince('2026-11-20', null, now)).toBe('2026-11-23');
    expect(presetOverdueSince('2026-11-20', '2026-11-28T10:00:00+07:00', now)).toBeNull();
    expect(presetOverdueSince('2026-11-01', '2026-11-05T10:00:00+07:00', now)).toBe('2026-11-08');
    expect(presetOverdueSince(null, null, now)).toBeNull();
  });
  it('แยกคนที่ต้องเตือน: คนดูแลทุกคนที่เลยรอบ · BU เมื่อค้างเกิน 2 วันหรือไม่มีคนดูแล · ไม่มีไซต์ใช้ BU ของคนดูแล', async () => {
    const { planAftercareReminders } = await import('../../api/_lib/aftercareReminder');
    const base = { phone_e164: '+66800000000', bu: null, start_date: null, last_contact_at: null, has_plan: true };
    const out = planAftercareReminders(
      [
        { ...base, owner_id: 'u-1', owner_bu: 'LBD', plan_overdue_since: '2026-12-04T15:00:00+07:00' },
        { ...base, owner_id: 'u-1', owner_bu: 'LBD', plan_overdue_since: '2026-11-30T15:00:00+07:00' },
        { ...base, owner_id: null, owner_bu: null, bu: 'LM', plan_overdue_since: '2026-12-05T08:00:00+07:00' },
        { ...base, owner_id: 'u-2', owner_bu: 'LBA', plan_overdue_since: null },
      ],
      now,
    );
    expect(out.overdue).toBe(3);
    expect([...out.byOwner]).toEqual([['u-1', 2]]);
    expect(Object.fromEntries(out.byBu)).toEqual({ LBD: 1, LM: 1 });
  });
  it('เปิดเฉพาะเซิร์ฟเวอร์จริง · หน้าดูแลใช้นิยามเดียวกัน', () => {
    expect(readFileSync('server/local-api.ts', 'utf8')).toContain('startAftercareReminderWorker(isProductionRuntime());');
    expect(readFileSync('src/pages/aftercare/AftercarePage.tsx', 'utf8')).toContain('presetOverdueSince(p.start_date, p.last_contact?.created_at, now) !== null');
  });
});

describe('ข้อ 39 · ลิงก์เอกสารหมดอายุ สร้างใหม่ได้จากหน้ารายละเอียดเอกสาร', () => {
  it('ไม่มีลิงก์ที่ใช้ได้ = ปุ่มสร้างลิงก์ใหม่ (ตัวเดียวกับปุ่มส่งเอกสาร)', () => {
    const src = readFileSync('src/components/documents/DocumentPacketSheet.tsx', 'utf8');
    expect(src).toContain('!inv.revokedAt && !inv.submittedAt && Date.parse(inv.expiresAt) > Date.now()');
    expect(src).toContain('const made = await createDocumentLink(applicationId);');
    expect(src).toContain('data-testid="sheet-new-link"');
  });
});

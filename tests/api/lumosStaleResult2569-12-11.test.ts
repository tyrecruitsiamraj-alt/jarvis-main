// @vitest-environment node
/**
 * ═══ ผลที่มาถึงทีหลังแต่โทรก่อน ห้ามทับผลที่ใหม่กว่า (เจ้าของสั่ง 11 ธ.ค. 2569) ═══
 *
 * ตอนดึงผลที่เคยตอบ 400 กลับเข้าคิว 27 พ.ย. ผล "ขอโทรกลับ" ของสายเก่าทับผลของสายโทรกลับ
 * ที่ Lumos โทรไปแล้ว ⇒ จอขึ้นว่ายังค้างทั้งที่จบแล้ว
 * 🔴 ด่าน:
 * 1. SQL เทียบ `scheduled_at` ของผลเดิมกับผลใหม่ · เก่ากว่า = ไม่ update แถวนั้น
 * 2. เก่ากว่าทุกแถว ⇒ คืน 'stale' · ไม่ตามงานต่อ (ห้ามโทรซ้ำ/ย้ายใบจากผลเก่า)
 * 3. ใหม่กว่า/ไม่มีเวลา ⇒ บันทึกและตามงานต่อเหมือนเดิม
 * 4. กล่องรับผลจดว่า "โทรก่อนผลที่อยู่ในคิว" และนับว่าจับคู่ได้ (Lumos ไม่ต้องส่งซ้ำ)
 * 5. เผื่อ 30 นาที — Lumos โทรซ้อนได้ ผล "สนใจ" ที่เริ่มก่อน 1 นาทีต้องบันทึก (คิว 45864)
 * (ตรวจ SQL จริงกับ Postgres ทดสอบในเครื่องแล้ว — ไฟล์นี้คุมโครง)
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbQuery = vi.fn();
const followup = vi.fn();
const introFill = vi.fn();

vi.mock('../../api/_lib/postgres.js', () => ({
  dbQuery: (...a: unknown[]) => dbQuery(...a),
  isPgUndefinedTable: () => false,
}));
vi.mock('../../api/_lib/callFollowup.js', () => ({
  applyCallFollowupToQueueRow: (...a: unknown[]) => followup(...a),
  listSuppressedPhoneMap: vi.fn(),
  listSuppressedPhones: vi.fn(),
}));
vi.mock('../../api/_lib/introCallFill.js', () => ({
  fillApplicationFromIntroCall: (...a: unknown[]) => introFill(...a),
}));

const { applyLumosResult, buildApplyLumosResultSql, LUMOS_STALE_RESULT_NOTE, LUMOS_STALE_RESULT_MARGIN_MINUTES } = await import(
  '../../api/_lib/lumosDispatch.js'
);

const CLIENT = 'siamraj-sql:OPL0000001::app-00000000-0000-4000-8000-000000000001::interview::r2';
const OLD_RESULT = { outcome: 'reschedule_requested', scheduled_at: '2026-11-11T04:09:38.409452+00:00' };

beforeEach(() => {
  dbQuery.mockReset();
  followup.mockReset().mockResolvedValue(undefined);
  introFill.mockReset().mockResolvedValue(undefined);
});

describe('SQL บันทึกผล', () => {
  const sql = buildApplyLumosResultSql('jarvis_rm.lumos_dispatch_queue', 'client_candidate_id', true);

  it('เทียบ scheduled_at ของผลเดิมกับผลใหม่ แล้ว update เฉพาะแถวที่ไม่เก่ากว่า', () => {
    expect(sql).toContain("result->>'scheduled_at'");
    expect(sql).toContain("$4::jsonb->>'scheduled_at'");
    // 🔴 สายโทรซ้อน: "สนใจ" ที่เริ่มก่อน 1 นาทีต้องไม่ถูกทิ้ง ⇒ เผื่อ 30 นาที
    expect(LUMOS_STALE_RESULT_MARGIN_MINUTES).toBe(30);
    expect(sql).toContain("+ interval '30 minutes'");
    expect(sql).toMatch(/where q\.id = hit\.id and not hit\.stale/);
    expect(sql).toMatch(/select id, stale from hit/);
  });

  it('แปลงเวลาเฉพาะค่าที่ตรงรูป ISO — ค่าแปลกห้ามทำให้ผลทั้งก้อนล้ม', () => {
    expect(sql).toMatch(/case when coalesce\(result->>'scheduled_at', ''\) ~ '\^\[0-9\]\{4\}/);
    expect(sql).toMatch(/coalesce\(case when .* end \+ interval '30 minutes', false\) as stale/s);
  });

  it('ยัง stamp first_result_at แบบ coalesce + last_result_at (088) · ไม่มี stamp เมื่อฐานยังไม่ migrate', () => {
    expect(sql).toContain('first_result_at = coalesce(first_result_at, now())');
    expect(sql).toContain('last_result_at = now()');
    expect(buildApplyLumosResultSql('t', 'client_candidate_id', false)).not.toMatch(/first_result_at|last_result_at/);
  });
});

describe('applyLumosResult', () => {
  it('🔴 ผลเก่ากว่าผลในคิว ⇒ คืน stale · ไม่ตามงานต่อ', async () => {
    dbQuery.mockImplementation((sql: string) =>
      Promise.resolve({ rows: /with hit as/.test(sql) ? [{ id: 32715, stale: true }] : [] }),
    );
    const out = await applyLumosResult('interview', CLIENT, 'failed', OLD_RESULT, 'reschedule_requested');
    expect(out).toBe('stale');
    expect(followup).not.toHaveBeenCalled();
    expect(introFill).not.toHaveBeenCalled();
  });

  it('ผลใหม่กว่า ⇒ บันทึกและตามงานต่อจากแถวนั้น', async () => {
    dbQuery.mockImplementation((sql: string) =>
      Promise.resolve({ rows: /with hit as/.test(sql) ? [{ id: 32715, stale: false }] : [] }),
    );
    const out = await applyLumosResult('interview', CLIENT, 'failed', { outcome: 'no_answer' }, 'no_answer');
    expect(out).toBe(true);
    expect(followup).toHaveBeenCalledWith(expect.objectContaining({ queueId: 32715, outcome: 'no_answer' }));
  });

  it('หลายแถว: แถวที่เก่ากว่าไม่ตามงาน · ตามงานจากแถวที่บันทึกจริง', async () => {
    dbQuery.mockImplementation((sql: string) =>
      Promise.resolve({ rows: /with hit as/.test(sql) ? [{ id: 1, stale: true }, { id: 2, stale: false }] : [] }),
    );
    expect(await applyLumosResult('interview', CLIENT, 'failed', { outcome: 'busy' }, 'busy')).toBe(true);
    expect(followup).toHaveBeenCalledTimes(1);
    expect(followup.mock.calls[0][0].queueId).toBe(2);
  });

  it('ไม่เจอแถว ⇒ false เหมือนเดิม', async () => {
    dbQuery.mockResolvedValue({ rows: [] });
    expect(await applyLumosResult('interview', CLIENT, 'failed', OLD_RESULT)).toBe(false);
  });
});

describe('ขารับผลทั้งสองช่อง', () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

  it.each(['api/_handlers/lumos-interview.ts', 'api/_handlers/lumos-reminder.ts'])(
    '%s จดกล่องรับว่าเก่ากว่า และนับว่าจับคู่ได้',
    (file) => {
      const src = read(file);
      expect(src).toContain('LUMOS_STALE_RESULT_NOTE');
      expect(src).toContain('matched: ok !== false');
      expect(src).toMatch(/ok === 'stale'\s*\?\s*LUMOS_STALE_RESULT_NOTE/);
    },
  );

  it('คำในกล่องรับเป็นคำคน', () => {
    expect(LUMOS_STALE_RESULT_NOTE).toBe('ผลนี้โทรก่อนผลที่อยู่ในคิว — ไม่ทับ');
  });
});

describe('ถอดปุ่มยกเลิกสายบทเก่า (เจ้าของสั่ง 11 ธ.ค. 2569)', () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  it('ไม่เหลือการ์ด เส้น API หรือตัวยิง', () => {
    expect(read('src/pages/settings/IntegrationKeysTab.tsx')).not.toContain('LumosStaleScriptCancelCard');
    expect(read('api/_handlers/registry.ts')).not.toContain('lumos-stale-script-cancel');
    expect(read('api/_lib/aiAssistant/functionGate.ts')).not.toContain('lumos-stale-script-cancel');
    expect(read('api/_lib/lumosPushClient.ts')).not.toContain('cancelInterviewWithStatus');
  });
});

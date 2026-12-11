// @vitest-environment node
/**
 * ยกเลิกสายบทเก่า 19 สายที่ค้างที่ Lumos (เจ้าของ 11 ธ.ค. 2569 Choice "ทำปุ่ม 19 สาย")
 * ด่านที่ห้ามหลุด: ยิงด้วยรหัสสายล่าสุด (ไม่ใช่รหัสใน payload) · ทีละสาย · จดก่อนยิง · Lumos ยกเลิกไม่ตรงสาย = หยุดทั้งชุด ไม่ยิงซ้ำ
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Rec = { queueId: number; outcome: string; eventId: string | null; expectedLumosId: string | null };
const audit: Array<{ at: number; value: string }> = [];
let clock = 0;
/** แถวคิวสมมติ — รหัสรอบโทรซ้ำ `::r2` ต่างจาก payload เสมอ */
const queue = new Map<number, Record<string, unknown>>();

vi.mock('../../api/_lib/postgres.js', () => ({
  dbQuery: vi.fn(async (sql: string, params: unknown[] = []) => {
    if (/where q\.id = any\(\$1::bigint\[\]\)/.test(sql)) {
      return { rows: [...queue.values()] };
    }
    if (/select created_at, user_name, new_value from/.test(sql)) {
      return {
        rows: [...audit].sort((a, b) => b.at - a.at).map((a) => ({ created_at: new Date(a.at), user_name: 'admin@example.com', new_value: a.value })),
      };
    }
    if (/select result->>'interview_id' as lumos_id/.test(sql)) {
      return { rows: [{ lumos_id: queue.get(Number(params[0]))?.lumos_id ?? null }] };
    }
    if (/insert into .*audit_logs/s.test(sql)) {
      clock += 1;
      audit.push({ at: clock, value: String(params[4]) });
      return { rows: [] };
    }
    return { rows: [] };
  }),
}));

const ok = (id: number, extra: Record<string, unknown> = {}) => ({
  id: String(id),
  job_ref: 'siamraj-sql:OPL0000001',
  name: 'ผู้สมัครทดสอบ',
  callback_at: '2026-11-11T04:09:38Z',
  last_result_at: '2026-11-11T04:14:36Z',
  client_interview_id: `siamraj-sql:OPL0000001::app-${id}::interview::r2`,
  lumos_id: `lumos-${id}`,
  outcome: 'reschedule_requested',
  changed: false,
  other_open: 0,
  other_new: 0,
  ...extra,
});

const records = () => audit.map((a) => JSON.parse(a.value) as Rec);
const noWait = async () => {};

describe('ยกเลิกสายบทเก่าที่ Lumos', () => {
  beforeEach(async () => {
    audit.length = 0;
    clock = 0;
    queue.clear();
    const { STALE_SCRIPT_QUEUE_IDS } = await import('../../api/_lib/lumosStaleScriptCancel');
    for (const id of STALE_SCRIPT_QUEUE_IDS) queue.set(id, ok(id));
  });

  it('ชุดที่เจ้าของเลือก 19 สาย · ไม่มี 2 สายเสี่ยง (35456 · 36227)', async () => {
    const { STALE_SCRIPT_QUEUE_IDS } = await import('../../api/_lib/lumosStaleScriptCancel');
    expect(STALE_SCRIPT_QUEUE_IDS).toHaveLength(19);
    expect(new Set(STALE_SCRIPT_QUEUE_IDS).size).toBe(19);
    expect(STALE_SCRIPT_QUEUE_IDS).not.toContain(35456);
    expect(STALE_SCRIPT_QUEUE_IDS).not.toContain(36227);
  });

  it('ข้ามสายที่สถานะเปลี่ยนหลังวันที่ตรวจ หรือเบอร์มีสายอื่นค้าง', async () => {
    const { blockReason } = await import('../../api/_lib/lumosStaleScriptCancel');
    const base = { client_interview_id: 'x::r2', lumos_id: 'l', outcome: 'reschedule_requested', changed: false, other_open: 0, other_new: 0 };
    expect(blockReason(base)).toBeNull();
    expect(blockReason({ ...base, other_open: 1 })).toMatch('รอโทร');
    expect(blockReason({ ...base, other_new: 1 })).toMatch('สายใหม่');
    expect(blockReason({ ...base, changed: true })).toMatch('ผลโทรใหม่');
    expect(blockReason({ ...base, outcome: 'completed' })).toMatch('ไม่ใช่ขอให้โทรกลับ');
    expect(blockReason({ ...base, lumos_id: null })).toMatch('ไม่มีรหัส');
  });

  it('ตัดสินจากสาย Lumos ที่ถูกยกเลิก: ตรง = ยกเลิกแล้ว · ไม่ตรง/ไม่บอก = หยุด', async () => {
    const { judgeEvent } = await import('../../api/_lib/lumosStaleScriptCancel');
    expect(judgeEvent({ status: 'imported', resolved_id: 'a' }, 'a')).toBe('verified');
    expect(judgeEvent({ status: 'imported', resolved_id: 'b' }, 'a')).toBe('mismatch');
    expect(judgeEvent({ status: 'imported', resolved_id: null }, 'a')).toBe('no_id');
    expect(judgeEvent({ status: 'pending' }, 'a')).toBe('checking');
    expect(judgeEvent({ status: 'discarded' }, 'a')).toBe('refused');
  });

  it('🔴 ยิงด้วยรหัสสายล่าสุด ทีละสาย และจดก่อนยิงทุกครั้ง', async () => {
    const { cancelNextStaleScriptCall, writeStaleCancelRecord, STALE_SCRIPT_QUEUE_IDS } = await import('../../api/_lib/lumosStaleScriptCancel');
    const fired: string[] = [];
    const order: string[] = [];
    const deps = {
      cancel: async (id: string) => {
        order.push(`cancel:${records().length}`);
        fired.push(id);
        return { httpStatus: 202, eventId: `ev-${fired.length}`, message: null };
      },
      eventStatus: async (ev: string) => {
        const n = Number(ev.replace('ev-', ''));
        return { status: 'imported', resolved_id: `lumos-${STALE_SCRIPT_QUEUE_IDS[n - 1]}` };
      },
      record: (r: Parameters<typeof writeStaleCancelRecord>[1]) => writeStaleCancelRecord({ userId: null, userName: 'admin@example.com' }, r),
      wait: noWait,
    };
    const step = await cancelNextStaleScriptCall(deps);
    expect(step.kind).toBe('step');
    expect(fired).toEqual([`siamraj-sql:OPL0000001::app-${STALE_SCRIPT_QUEUE_IDS[0]}::interview::r2`]);
    // จด "sending" ก่อน DELETE แล้วค่อยจดผล
    expect(order).toEqual(['cancel:1']);
    expect(records().map((r) => r.outcome)).toEqual(['sending', 'verified']);

    // กดซ้ำ = สายถัดไป ไม่ยิงสายเดิมซ้ำ
    await cancelNextStaleScriptCall(deps);
    expect(fired[1]).toContain(`app-${STALE_SCRIPT_QUEUE_IDS[1]}`);
  });

  it('🔴 Lumos ยกเลิกไม่ตรงสาย = หยุดทั้งชุด กดอีกก็ไม่ยิง', async () => {
    const { cancelNextStaleScriptCall, writeStaleCancelRecord } = await import('../../api/_lib/lumosStaleScriptCancel');
    let fired = 0;
    const deps = {
      cancel: async () => {
        fired += 1;
        return { httpStatus: 202, eventId: 'ev', message: null };
      },
      eventStatus: async () => ({ status: 'imported', resolved_id: 'other-call' }),
      record: (r: Parameters<typeof writeStaleCancelRecord>[1]) => writeStaleCancelRecord({ userId: null, userName: 'admin@example.com' }, r),
      wait: noWait,
    };
    const first = await cancelNextStaleScriptCall(deps);
    expect(first.kind).toBe('stopped');
    const again = await cancelNextStaleScriptCall(deps);
    expect(again.kind).toBe('stopped');
    expect(fired).toBe(1);
  });

  it('🔴 จดผลหลังยิงไม่ได้ = ค้าง "sending" แล้วหยุดทั้งชุด ไม่ยิงสายเดิมซ้ำ', async () => {
    const { cancelNextStaleScriptCall, writeStaleCancelRecord } = await import('../../api/_lib/lumosStaleScriptCancel');
    let fired = 0;
    let writes = 0;
    const deps = {
      cancel: async () => {
        fired += 1;
        return { httpStatus: 202, eventId: 'ev', message: null };
      },
      eventStatus: async () => ({ status: 'imported', resolved_id: 'x' }),
      record: async (r: Parameters<typeof writeStaleCancelRecord>[1]) => {
        writes += 1;
        if (writes > 1) throw new Error('db down');
        await writeStaleCancelRecord({ userId: null, userName: 'admin@example.com' }, r);
      },
      wait: noWait,
    };
    await expect(cancelNextStaleScriptCall(deps)).rejects.toThrow('db down');
    writes = -100; // จดได้แล้ว
    const again = await cancelNextStaleScriptCall(deps);
    expect(again.kind).toBe('stopped');
    expect(fired).toBe(1);
  });

  it('Lumos ยังไม่ตอบ = กดอีกครั้งถามผลเดิมก่อน ไม่ยิงซ้ำ · 404 = ไม่มีสายนี้แล้ว ไปสายถัดไป', async () => {
    const { cancelNextStaleScriptCall, writeStaleCancelRecord, STALE_SCRIPT_QUEUE_IDS } = await import('../../api/_lib/lumosStaleScriptCancel');
    let fired = 0;
    let answer: { status: string; resolved_id?: string } = { status: 'pending' };
    const deps = {
      cancel: async () => {
        fired += 1;
        return fired === 2 ? { httpStatus: 404, eventId: null, message: 'Not found' } : { httpStatus: 202, eventId: 'ev-1', message: null };
      },
      eventStatus: async () => answer,
      record: (r: Parameters<typeof writeStaleCancelRecord>[1]) => writeStaleCancelRecord({ userId: null, userName: 'admin@example.com' }, r),
      wait: noWait,
    };
    expect((await cancelNextStaleScriptCall(deps)).kind).toBe('stopped');
    answer = { status: 'imported', resolved_id: `lumos-${STALE_SCRIPT_QUEUE_IDS[0]}` };
    expect((await cancelNextStaleScriptCall(deps)).kind).toBe('step');
    expect(fired).toBe(1);
    expect(records().at(-1)?.outcome).toBe('verified');
    const nf = await cancelNextStaleScriptCall(deps);
    expect(nf.kind).toBe('step');
    expect(records().at(-1)?.outcome).toBe('not_found');
  });

  it('ไม่แตะคิว ใบสมัคร หรือการพักเบอร์ · แอดมินเท่านั้น · ปุ่มอยู่หน้าเชื่อมระบบภายนอก', () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    const lib = read('api/_lib/lumosStaleScriptCancel.ts');
    expect(lib).not.toMatch(/update\s+\$\{queueTable\}/i);
    expect(lib).not.toMatch(/public_job_applications|candidate_call_suppression|suppressPhone/);
    expect(read('api/_handlers/lumos-stale-script-cancel.ts')).toContain("req.user.role !== 'admin'");
    expect(read('api/_handlers/registry.ts')).toContain("'/api/lumos-stale-script-cancel'");
    expect(read('src/pages/settings/IntegrationKeysTab.tsx')).toContain('<LumosStaleScriptCancelCard />');
  });
});

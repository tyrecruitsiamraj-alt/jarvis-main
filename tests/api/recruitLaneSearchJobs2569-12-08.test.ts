// @vitest-environment node
/**
 * ค้นหาผู้สมัครเพิ่มทำต่อเบื้องหลัง (8 ธ.ค. 2569) — เว็บจริงตัดคำขอ /api ที่ 60 วิ AI จัดอันดับนานกว่า → 504 ทุกครั้ง
 * งานเดียวต่อ key · ถามซ้ำได้ผลเดิม · ล้มแล้วเริ่มใหม่ · ส่ง AI โทรเฉพาะคำขอที่ได้ผลแล้ว
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { __resetLaneSearchJobs, LANE_RESULT_TTL_MS, laneSearch, settleWithin } from '../../api/_lib/recruitLaneSearchJobs';

beforeEach(() => __resetLaneSearchJobs());

describe('งานค้นเบื้องหลัง', () => {
  it('ถามซ้ำระหว่างค้น = งานเดิม ไม่เริ่ม AI ใหม่', async () => {
    let starts = 0;
    let finish!: (v: string) => void;
    const start = () => {
      starts++;
      return new Promise<string>((r) => (finish = r));
    };
    const a = laneSearch('siamraj-sql:OPL0000001|', start);
    expect(await settleWithin(a, 5)).toEqual({ pending: true });
    const b = laneSearch('siamraj-sql:OPL0000001|', start);
    expect(starts).toBe(1);
    finish('ผล');
    expect(await settleWithin(b, 50)).toEqual({ pending: false, value: 'ผล' });
    // เสร็จแล้วถามอีก = ผลเดิมทันที
    expect(await laneSearch('siamraj-sql:OPL0000001|', start)).toBe('ผล');
    expect(starts).toBe(1);
  });

  it('refresh หลังเสร็จ = ค้นใหม่ · ระหว่างค้นไม่เริ่มซ้อน', async () => {
    let starts = 0;
    const start = async () => `รอบ ${++starts}`;
    expect(await laneSearch('standalone:valet|', start)).toBe('รอบ 1');
    expect(await laneSearch('standalone:valet|', start, { refresh: true })).toBe('รอบ 2');
  });

  it('ล้ม = ลบงานทิ้ง ครั้งหน้าเริ่มใหม่', async () => {
    let starts = 0;
    const start = async () => {
      starts++;
      if (starts === 1) throw new Error('AI ไม่ตอบ');
      return 'ได้';
    };
    await expect(laneSearch('k|', start)).rejects.toThrow('AI ไม่ตอบ');
    expect(await laneSearch('k|', start)).toBe('ได้');
  });

  it('ผลเก่าเกิน 10 นาที = ค้นใหม่', async () => {
    let starts = 0;
    const start = async () => ++starts;
    const t0 = Date.now();
    await laneSearch('k|', start, { now: t0 });
    await laneSearch('k|', start, { now: t0 + LANE_RESULT_TTL_MS + 60_000 });
    expect(starts).toBe(2);
  });
});

describe('เส้น API + หน้าเว็บ', () => {
  it('ยังไม่เสร็จ = 202 ก่อนแตะคิว · หน้าเว็บถามซ้ำโดยไม่ส่ง refresh', () => {
    const h = readFileSync('api/_handlers/matching-recruit-lane.ts', 'utf8');
    const i202 = h.indexOf('return res.status(202).json({ pending: true });');
    expect(i202).toBeGreaterThan(0);
    expect(h.indexOf('enqueueLumosInterviewForRecruitLane(job')).toBeGreaterThan(i202);
    const api = readFileSync('src/lib/recruitLaneApi.ts', 'utf8');
    expect(api).toContain("params.delete('refresh');");
    expect(api).toContain('while (r.status === 202)');
  });
});

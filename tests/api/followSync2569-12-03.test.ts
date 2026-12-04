// @vitest-environment node
/**
 * ═══ หน้าติดตาม: จำสายไว้ในเครื่อง โหลดเฉพาะวันนัดที่เปลี่ยน (เจ้าของ 3 ธ.ค. 2569 · ทาง ก) ═══
 * วัดจริง: เปิดทีไรโหลด 26,127 สาย 20 วิ · ตัวคิดทุกตัวบนหน้ายังได้สายครบชุดเหมือนเดิม
 * ผลเสียที่สัญญา: เก็บไม่เกินวันเดียว · ออกจากระบบล้างทันที · แยกผู้ดู/สิทธิ์ · ใช้ไม่ได้ = โหลดเต็มแบบเดิม
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { followDayDigest } from '../../api/_handlers/follow';
import { chunkFollowDays, diffFollowDays, sortFollowLikeServer } from '../../src/lib/followSyncCache';
import type { FollowEntry } from '../../src/lib/followApi';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const row = (id: string, scheduled_at: string | null, extra: Record<string, unknown> = {}) =>
  ({ id, scheduled_at, created_at: '2026-12-01T03:00:00.000Z', call_status: 'pending', ...extra }) as unknown as FollowEntry;

describe('ลายนิ้วมือต่อวันนัด (server)', () => {
  it('แยกตามวันที่ไทย · ไม่มีวันนัด = none · ลำดับแถวไม่มีผล', () => {
    const a = followDayDigest([row('b', '2026-12-02T18:00:00.000Z'), row('a', '2026-12-03T01:00:00.000Z'), row('c', null)]);
    expect(Object.keys(a).sort()).toEqual(['2026-12-03', 'none']);
    expect(a['2026-12-03'].n).toBe(2);
    const b = followDayDigest([row('a', '2026-12-03T01:00:00.000Z'), row('c', null), row('b', '2026-12-02T18:00:00.000Z')]);
    expect(b).toEqual(a);
  });
  it('ช่องใดในแถวเปลี่ยน (เช่น ผลโทร) = ลายนิ้วมือของวันนั้นเปลี่ยน วันอื่นไม่เปลี่ยน', () => {
    const before = followDayDigest([row('a', '2026-12-03T01:00:00.000Z'), row('x', '2026-11-01T01:00:00.000Z')]);
    const after = followDayDigest([row('a', '2026-12-03T01:00:00.000Z', { call_status: 'completed' }), row('x', '2026-11-01T01:00:00.000Z')]);
    expect(after['2026-12-03'].h).not.toBe(before['2026-12-03'].h);
    expect(after['2026-11-01'].h).toBe(before['2026-11-01'].h);
  });
});

describe('เครื่อง: เทียบ · แบ่งก้อน · เรียง', () => {
  it('โหลดเฉพาะวันที่ลายนิ้วมือไม่ตรง/ยังไม่มี · ลบวันที่หายจาก server', () => {
    const cached = new Map([
      ['2026-12-01', { h: 'same' }],
      ['2026-12-02', { h: 'old' }],
      ['2026-11-01', { h: 'gone' }],
    ]);
    const d = diffFollowDays({ '2026-12-01': { n: 1, h: 'same' }, '2026-12-02': { n: 2, h: 'new' }, '2026-12-03': { n: 3, h: 'x' } }, cached);
    expect(d.fetch.sort()).toEqual(['2026-12-02', '2026-12-03']);
    expect(d.remove).toEqual(['2026-11-01']);
  });
  it('ก้อนละไม่เกิน ~2,500 สาย', () => {
    const digest = { a: { n: 2000, h: '' }, b: { n: 1000, h: '' }, c: { n: 100, h: '' } };
    expect(chunkFollowDays(['a', 'b', 'c'], digest)).toEqual([['a'], ['b', 'c']]);
  });
  it('เรียงแบบเส้นเดิม: created_at ใหม่ก่อน · เท่ากัน id มากก่อน', () => {
    const rows = [row('a', null, { created_at: '2026-12-01T00:00:00.000Z' }), row('c', null, { created_at: '2026-12-02T00:00:00.000Z' }), row('b', null, { created_at: '2026-12-01T00:00:00.000Z' })];
    expect(sortFollowLikeServer(rows).map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('ต่อสายครบ + กติกาที่สัญญา', () => {
  it('ทั้งตาราง = ผ่านที่เก็บ · กรองหัวข้อ/กลุ่ม = เส้นเดิม · ซิงก์ล้ม = โหลดเต็ม', () => {
    const api = read('src/lib/followApi.ts');
    expect(api).toContain('return withFollowDayCalls(await listFollowEntriesSynced());');
    // 4 ธ.ค. 2569 ปิดไว้ (วัดจริงช้ากว่าโหลดเต็ม) — ปิดอยู่ต้องล้างที่เก็บในเครื่อง
    expect(api).toContain('const FOLLOW_SYNC_ON = false;');
    expect(api).toContain('void clearFollowSyncCache();');
    expect(api).toContain('return listFollowEntriesFull(filter);');
  });
  it('เก็บไม่เกินวันเดียว · ออกจากระบบล้างทันที · แยกผู้ดู', () => {
    const cache = read('src/lib/followSyncCache.ts');
    expect(cache).toContain("if (!meta || meta.savedOn !== today) {");
    expect(read('src/contexts/AuthContext.tsx')).toContain('await clearFollowSyncCache();');
    expect(read('api/_handlers/follow.ts')).toContain("createHash('sha1').update(`${req.user.sub}|${JSON.stringify(buSet)}`)");
  });
  it('server: ลายนิ้วมือคิดจาก SELECT ตัวเดียวกับรายการปกติ', () => {
    const h = read('api/_handlers/follow.ts');
    expect(h.match(/followSelectSql\(/g)?.length).toBeGreaterThanOrEqual(3);
    expect(h).toContain("if (req.query?.sync === 'digest' || req.query?.sync === 'days') return await followSync(req, res);");
  });
});

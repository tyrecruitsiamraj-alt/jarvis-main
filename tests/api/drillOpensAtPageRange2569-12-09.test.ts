/**
 * กดกล่องหน้าหลักแล้วป๊อปเปิดที่ช่วงวันที่ที่เลือกบนหน้า (เจ้าของ 9 ธ.ค. 2569
 * "พอกดรายชื่อช่วงนี้ไม่ขึ้นมาเลย ทำไมขึ้นเป็นรายเดือนมาอีกอะ ก็เลือกวันที่แล้ว") · ข้อมูลสมมติ
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDrillPayload, drillBuShares, drillIds, drillScopeOfRange, type DrillSource } from '@/lib/homeDrill';
import type { RecruitAppFact } from '@/lib/recruitOverviewTypes';

let seq = 0;
const src = (createdAt: string, bu: string | null): DrillSource => ({
  fact: { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, createdAt, bu, jobId: 'siamraj-sql:OPL6912001', phoneOk: true, calledByAi: false, calledByStaff: false } as RecruitAppFact,
  entry: { source: null, createdBy: null, channelLabel: null },
});
const p = buildDrillPayload(
  [src('2026-12-09T03:00:00Z', 'LBD'), src('2026-12-09T04:00:00Z', 'LBA'), src('2026-12-05T03:00:00Z', 'LBD'), src('2026-11-28T03:00:00Z', 'LBD')],
  '2026-01-01',
  '2026-12-09',
  null,
  Date.parse('2026-12-09T05:00:00Z'),
);

describe('ป๊อปเปิดที่ช่วงวันที่บนหน้า', () => {
  it('วันเดียว = วันนั้น · หลายวันเดือนเดียว = เดือนนั้นนับเฉพาะช่วง · ข้ามเดือน = ช่วงล้วน · ไม่เลือก = 12 เดือน', () => {
    expect(drillScopeOfRange({ from: '2026-12-09', to: '2026-12-09' })).toEqual({ month: '2026-12', day: '2026-12-09' });
    expect(drillScopeOfRange({ from: '2026-12-01', to: '2026-12-09' })).toEqual({ month: '2026-12', from: '2026-12-01', to: '2026-12-09' });
    expect(drillScopeOfRange({ from: '2026-11-25', to: '2026-12-09' })).toEqual({ from: '2026-11-25', to: '2026-12-09' });
    expect(drillScopeOfRange(null)).toEqual({});
  });
  it('ยอดในป๊อปเท่ากับช่วงที่เลือก', () => {
    expect(drillBuShares(p, 'applied', drillScopeOfRange({ from: '2026-12-09', to: '2026-12-09' })).total).toBe(2);
    expect(drillBuShares(p, 'applied', drillScopeOfRange({ from: '2026-12-01', to: '2026-12-09' })).total).toBe(3);
    expect(drillIds(p, 'applied', drillScopeOfRange({ from: '2026-11-25', to: '2026-12-09' }))).toHaveLength(4);
    expect(drillBuShares(p, 'applied', {}).total).toBe(4);
  });
  it('หน้าหลักส่งช่วงวันที่เข้าป๊อป (ไม่เลือกวันที่ = ไม่ส่ง)', () => {
    expect(readFileSync('src/pages/HomeOverviewPage.tsx', 'utf8')).toContain('range={win.from ? range : null}');
    expect(readFileSync('src/components/home-overview/TimeDrillSheet.tsx', 'utf8')).toContain('setScope(drillScopeOfRange(range))');
    // โหลดข้อมูลป๊อปไว้ก่อนหลังเลขบนหน้าขึ้น — กดแล้วไม่ต้องรอ 13 วิ
    expect(readFileSync('src/pages/HomeOverviewPage.tsx', 'utf8')).toContain('fetchHomeDrill(bu).catch(() => undefined)');
  });
});

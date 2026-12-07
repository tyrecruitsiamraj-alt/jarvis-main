// @vitest-environment node
/**
 * หน้าหลัก: การ์ด "ส่งคนแทน" นับใบ (เจ้าของ 7 ธ.ค. 2569 Choice "นับใบ แยกการ์ด")
 * 1 ใบในเมนูส่งคนแทนของ iRecruit = หลายสาย (16:00 วันก่อน · ก่อน 1 ชม. · ก่อน 15 นาที) · ผลของใบใช้กติกาผลรายคน (ข้อมูลสมมติ)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { replaceSlipKey } from '../../api/_lib/homeLumosSummarySql';
import { buildFollowPersonCells, type FollowPersonCallRow } from '../../src/lib/homeLumosSummary';

describe('ใบส่งคนแทน', () => {
  it('กุญแจใบ = เลขใบ iRecruit · สายที่เพิ่มเอง = นับแบบผลรายคน', () => {
    expect(replaceSlipKey('irecruit-replace:SQT-000AA0000:lead60:abc123', '812345678|window')).toBe('slip:SQT-000AA0000');
    expect(replaceSlipKey(null, '812345678|window')).toBe('812345678|window');
  });
  it('สายของใบเดียวกันรวมเป็น 1 ใบ · สายไหนได้ "ไป" = ใบนั้นไป', () => {
    const row = (key: string, bucket: FollowPersonCallRow['bucket']): FollowPersonCallRow => ({ key, bu: 'LBD', team: 'replacement', bucket });
    const cells = buildFollowPersonCells([row('slip:A', 'went'), row('slip:A', 'failed'), row('slip:B', 'failed'), row('slip:B', 'waiting')]);
    const n = (b: string) => cells.filter((c) => c.bucket === b).reduce((s, c) => s + c.n, 0);
    expect(n('went')).toBe(1);
    expect(n('waiting')).toBe(1);
    expect(cells.reduce((s, c) => s + c.n, 0)).toBe(2);
  });
  it('หน้าหลักมีการ์ดส่งคนแทนแยกจากติดตาม · กดแล้วไปแท็บติดตามส่งคนแทน', () => {
    const src = readFileSync('src/pages/HomeOverviewPage.tsx', 'utf8');
    expect(src).toContain('testId="v5-kpi-replace"');
    expect(src).toContain("navigate(withRange('/follow?view=replace', range))");
    expect(src).toContain('label="ติดตามก่อนเริ่มงาน"');
  });
});

/**
 * คอลัมน์ "วันที่เริ่มงาน" ตารางใบขอบน Dashboard (เจ้าของ 2 ธ.ค. 2569 Choice "วันที่คนเริ่มงานจริง")
 * ERP ไม่มีวันเริ่มงานของใบขอแยก (`employ_from` ว่าง 2,182/2,185 ใบปีนี้) ⇒ ใช้วันแจ้งเข้าของคนที่หาได้ (คนแรก – คนล่าสุด)
 * ตัวอย่างจริง: LBM6903001 ต้องการคน 1/3/2569 · หาได้ 35 คน เข้าจริง 18–24 มี.ค. 2569
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('วันที่เริ่มงานต่อใบขอ', () => {
  it('อ่านวันแจ้งเข้าจาก ERP เฉพาะใบที่ไม่ถูกยกเลิก และใช้ inform_date ไม่ใช่ begin_date (วันเริ่มสัญญา)', () => {
    const lib = read('api/_lib/erpInformDates.ts');
    const fn = lib.slice(lib.indexOf('export async function erpStartDatesByRequestNos'));
    expect(fn).toContain("activeInformWhereSql('IH')");
    expect(fn).toContain('MIN(CONVERT(date, IH.inform_date))');
    expect(fn).toContain('MAX(CONVERT(date, IH.inform_date))');
    expect(fn).not.toContain('begin_date');
    // เลขที่ใบขอส่งเป็นพารามิเตอร์ ไม่ต่อสตริงลง SQL
    expect(fn).toContain('@r${i}');
  });

  it('เส้นเดิมรับ requestNos เพิ่ม (สิทธิ์เดิม · อ่านอย่างเดียว)', () => {
    const h = read('api/_handlers/erp-inform-dates.ts');
    expect(h).toContain('erpStartDatesByRequestNos(nos)');
    expect(h).toContain('byRequest');
  });

  it('ตารางมีคอลัมน์ วันที่เริ่มงาน ถัดจาก ต้องการคน · ยังไม่มีคนเข้า = "—" · ยังโหลด = "…"', () => {
    const ui = read('src/components/dashboard/analytics/DashboardStatusLeadPanel.tsx');
    expect(ui.indexOf('>ต้องการคน<')).toBeLessThan(ui.indexOf('>วันที่เริ่มงาน<'));
    expect(ui).toContain("if (!s) return '—';");
    expect(ui).toContain("failed ? 'โหลดไม่ได้' : '…'");
    expect(ui).toContain('fetchRequestStartDates(need)');
  });
});

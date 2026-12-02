/**
 * 5 ต.ค. 2569:
 * - แท็บผู้สมัคร: ปุ่ม "รอเก็บใบสมัคร" ถอดออก (เจ้าของสั่ง) — ลิงก์เก่า ?list=collect ถอยไปรายชื่อทั้งหมด
 * - ป๊อปนัดหมาย "ลงหน่วยงาน" = ชื่อหน่วยงาน + ตำแหน่ง (เลขที่ใบขอ) · พิมพ์ค้นได้
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RM_LIST_VIEWS, RM_LIST_VIEWS_SHOWN, RM_LIST_VIEW_DEFAULT, isShownRmListView } from '../../src/lib/recruitRm';

describe('ปุ่มมุมมองแท็บผู้สมัคร', () => {
  it('โชว์ 3 ปุ่ม ไม่มีรอเก็บใบสมัคร · นิยาม collect ยังอยู่', () => {
    // + "อายุเกิน" (5 ต.ค. 2569 · 58 ปีขึ้นไป AI ไม่โทร)
    // ลำดับเต็มคุมที่ src/lib/recruitRmRestViews.test.ts (26 พ.ย. 2569 "ไม่ได้ส่ง AI" แยกเป็นกล่องตามเรื่อง)
    expect(RM_LIST_VIEWS_SHOWN).toContain('over_age');
    expect(RM_LIST_VIEWS_SHOWN).not.toContain('not_sent');
    expect(RM_LIST_VIEWS).toContain('collect');
    expect(isShownRmListView('collect')).toBe(false);
    expect(isShownRmListView('interested')).toBe(true);
  });
  it('RmWorkspace วาดจากชุดที่โชว์ และ ?list=collect ถอยไปค่าเริ่ม (รายชื่อคนที่สนใจ · 14 ต.ค. 2569)', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/recruit-rm/RmWorkspace.tsx'), 'utf8');
    // 26 พ.ย. 2569 + กล่องของเหตุผลไม่โทร (`nocall:<id>`) ต่อท้ายกลุ่มติดเรื่อง
    expect(src).toContain('RM_LIST_VIEWS_SHOWN.flatMap((v)');
    // เลือกหลายกล่อง (2 ธ.ค. 2569): อ่านทีละค่าใน ?list=a,b · ไม่เหลือ = ค่าเริ่ม
    expect(src).toContain('rmListViewFromParam(x) ?? null');
    expect(src).toContain('return uniq.length > 0 ? uniq : [RM_LIST_VIEW_DEFAULT];');
    expect(RM_LIST_VIEW_DEFAULT).toBe('interested');
  });
});

describe('ลงหน่วยงาน = ชื่อ + ค้นได้', () => {
  it('ใช้ SearchableSelect · ป้าย = ชื่อจุดทำงาน · ตำแหน่ง (เลขที่ใบขอ) · บันทึกคำเดียวกัน', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/recruit-rm/ApplicantContactDialog.tsx'), 'utf8');
    expect(src).toContain('<SearchableSelect');
    expect(src).toContain('label: appointmentUnitLabel(j)');
    expect(src).toContain("jobLabel: booked ? (selectedJob ? appointmentUnitLabel(selectedJob) : 'หาล่วงหน้า') : null");
    expect(src).not.toContain('unitRequestCardTitle(j)');
  });
});

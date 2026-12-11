/**
 * ใบโพสต์ที่กดโพสต์แล้วแต่ยังหาโพสต์ในกลุ่มไม่เจอ — 11 ธ.ค. 2569
 * So Scraping จดลง notes ขึ้นต้น "รอยืนยันโพสต์:" · เดิมป๊อปขึ้น "So Scraping กำลังโพสต์ใบนี้อยู่" ทั้งที่เครื่องโพสต์เสร็จแล้ว
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { soConfirmWaitReason, soStatusView, soStuckLine } from '@/lib/soScraping';

const NOTE =
  'รอยืนยันโพสต์: กดโพสต์แล้ว 1 กลุ่ม แต่ยังหาโพสต์ในกลุ่มไม่เจอ (แอดมินกลุ่มอาจยังไม่อนุมัติ) · ระบบหาต่อถึง 12 ธ.ค. 08:35 ถ้ายังไม่เจอจะตีกลับ';
const at = '2026-12-11T01:33:00.000Z';

describe('ใบโพสต์รอยืนยันโพสต์', () => {
  it('กำลังทำ + notes รอยืนยันโพสต์ = ป้าย "รอยืนยันโพสต์" พร้อมเหตุและเวลา', () => {
    const r = { status: 'in_progress', created_at: at, notes: NOTE };
    expect(soConfirmWaitReason(r)).toBe(
      'กดโพสต์แล้ว 1 กลุ่ม แต่ยังหาโพสต์ในกลุ่มไม่เจอ (แอดมินกลุ่มอาจยังไม่อนุมัติ) · ระบบหาต่อถึง 12 ธ.ค. 08:35 ถ้ายังไม่เจอจะตีกลับ',
    );
    const v = soStatusView(r, Date.parse(at));
    expect(v.label).toBe('รอยืนยันโพสต์');
    expect(v.open).toBe(true);
    expect(soStuckLine(r)).toBe(NOTE);
  });

  it('กำลังโพสต์จริง (ไม่มี notes) = "กำลังทำ" เหมือนเดิม', () => {
    expect(soConfirmWaitReason({ status: 'in_progress', notes: null })).toBeNull();
    expect(soStatusView({ status: 'in_progress', created_at: at }, Date.parse(at)).label).toBe('กำลังทำ');
  });

  it('ใบจบแล้วที่ notes ค้างคำนี้ ไม่ขึ้นรอยืนยัน', () => {
    expect(soConfirmWaitReason({ status: 'posted', notes: NOTE })).toBeNull();
    expect(soConfirmWaitReason({ status: 'rejected', notes: NOTE })).toBeNull();
  });

  it('ป๊อปสั่งโพสต์และการ์ดสถานะโชว์เหตุรอยืนยัน', () => {
    expect(readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8')).toMatch(/soConfirmWaitReason\(runningOrder\)/);
    expect(readFileSync('src/components/jobs/OrderPostButton.tsx', 'utf8')).toMatch(/soConfirmWaitReason\(req\)/);
  });
});

describe('สถานะรายกลุ่ม "รอยืนยัน" (unconfirmed) จาก So Scraping', () => {
  it('การ์ดใบนับเป็น "รอ" · สามช่องยังบวกได้สั่งทั้งหมด', async () => {
    const { postGroupBuckets } = await import('@/lib/jobPostActions');
    const b = postGroupBuckets(5, { posted: 2, unconfirmed: 1, pending_approval: 1, failed: 1 });
    expect(b).toEqual({ posted: 2, waiting: 2, failed: 1 });
    expect(b.posted + b.waiting + b.failed).toBe(5);
  });

  it('ป้ายสีเหลือง และหน้าภาพรวม 8 เรื่องนับเข้าช่องรอ', () => {
    expect(readFileSync('src/components/dashboard-trends/stuck/SoPostGroupsCard.tsx', 'utf8')).toMatch(/unconfirmed: 'warn'/);
    expect(readFileSync('src/components/dashboard-trends/topics/RecruitTopicsView.tsx', 'utf8')).toMatch(/c\.unconfirmed \?\? 0/);
  });
});

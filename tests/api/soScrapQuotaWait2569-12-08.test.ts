/**
 * ใบ Scrap ที่รอคิว (โควต้าเว็บหางานวันนี้เต็ม) ต้องบอกว่ารออะไร ถึงเมื่อไร — 8 ธ.ค. 2569
 * 26 พ.ย. เจ้าของ: เก็บไว้ในคิวแล้ว Jarvis ขึ้นแค่ "กำลังทำ" คนสั่งไม่รู้ว่ารออยู่
 * So Scraping จดเหตุลง notes ขึ้นต้น "รอคิว:" (src/core/scrape-task-result.js → quotaWaitNote)
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { soStatusView, soStuckLine, soWaitReason } from '@/lib/soScraping';

const WAIT = 'รอคิว: โควต้าค้นหาวันนี้เต็มแล้ว จะค้นต่อเอง 9 ธ.ค. 00:05';
const at = '2026-12-08T09:00:00.000Z';

describe('ใบ Scrap รอคิว', () => {
  it('กำลังทำ + notes รอคิว = ป้าย "รอคิว" พร้อมเหตุและเวลา', () => {
    const r = { status: 'in_progress', created_at: at, notes: WAIT };
    expect(soWaitReason(r)).toBe('โควต้าค้นหาวันนี้เต็มแล้ว จะค้นต่อเอง 9 ธ.ค. 00:05');
    expect(soStatusView(r, Date.parse(at)).label).toBe('รอคิว');
    expect(soStatusView(r, Date.parse(at)).open).toBe(true);
    expect(soStuckLine(r)).toBe(WAIT);
  });

  it('กำลังทำจริง (ไม่มี notes / notes อื่น) = "กำลังทำ" เหมือนเดิม', () => {
    expect(soStatusView({ status: 'in_progress', created_at: at }, Date.parse(at)).label).toBe('กำลังทำ');
    expect(soWaitReason({ status: 'in_progress', notes: 'เจอบางส่วน: ผ่านเกณฑ์ 3/20 คน' })).toBeNull();
  });

  it('ใบจบแล้วที่ notes ค้างคำว่ารอคิว ไม่ขึ้นรอคิว', () => {
    expect(soWaitReason({ status: 'completed', notes: WAIT })).toBeNull();
    expect(soWaitReason({ status: 'rejected', notes: WAIT })).toBeNull();
  });

  it('ป๊อปสั่ง Scrap โชว์เหตุรอคิวใต้สถานะ', () => {
    const src = readFileSync('src/components/jobs/OrderPostButton.tsx', 'utf8');
    expect(src).toMatch(/soWaitReason\(req\)/);
  });
});

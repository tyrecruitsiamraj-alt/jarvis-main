/**
 * ยอด Autopost ต่อใบบนการ์ด ต้องนับแถว "ส่งผ่าน phone-box" เป็นเผยแพร่แล้ว เหมือนรายการโพสต์ (เจ้าของ 2 ธ.ค. 2569 "งานนี้ไม่สำเร็จเยอะจังอะ")
 * ต้นเหตุ: การ์ด OPL6905114 ขึ้น ไม่สำเร็จ 246 จาก 267 กลุ่ม — 161 กลุ่มคือส่งผ่าน phone-box ที่ So Scraping บอกว่า "ไม่ได้ลอง"
 * รายการโพสต์ (`so-post-groups`) แก้เป็นเผยแพร่แล้วแล้ว แต่ยอดต่อใบ (`so-post-summary`) ไม่ได้แก้ ⇒ สองจอไม่ตรงกัน
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markPhoneBoxRows, summarizeSoPostGroups, type SoPostGroupRow } from '../../src/lib/soPostGroups';

const read = (p: string) => readFileSync(p, 'utf8');

describe('ยอดต่อใบนับ phone-box เป็นเผยแพร่แล้ว', () => {
  it('🔴 so-post-summary ใช้ตัวโหลด phone-box ตัวเดียวกับรายการโพสต์ ก่อนสรุปยอด', () => {
    const sum = read('api/_handlers/so-post-summary.ts');
    // 8 ธ.ค. 2569 รวมเป็นตัวเดียว `fetchPostGroupRowsWithPhoneBox` (ป๊อป/การ์ด/รายการใช้ร่วม)
    expect(sum).toContain('fetchPostGroupRowsWithPhoneBox({ from: SO_POST_SUMMARY_FROM, to, bu: null })');
    expect(sum.indexOf('fetchPostGroupRowsWithPhoneBox(')).toBeLessThan(sum.indexOf('summarizeSoPostGroups('));
    // ตัวโหลดอยู่ที่เดียว — รายการโพสต์ใช้ตัวเดียวกัน ไม่มีสำเนาในไฟล์ handler
    expect(read('api/_handlers/so-post-groups.ts')).not.toContain('async function loadPhoneBoxOrders');
    expect(read('api/_lib/soPostGroups.ts')).toContain('export async function loadPhoneBoxOrders');
  });

  // 9 ธ.ค. 2569 เผยแพร่แล้วเมื่อได้ลิงก์เท่านั้น (กติกา So Scraping) · ยังไม่รู้ผลจาก phone-box = รอ ไม่ใช่ไม่สำเร็จ
  it('แถวไม่ได้ลองของบัญชี/ใบที่ส่งผ่าน phone-box ย้ายจากไม่สำเร็จไปรอในยอดต่อใบ (ยังไม่มีลิงก์)', () => {
    const row = (status: string, account: string): SoPostGroupRow =>
      ({ requestNo: 'OPL6905114', account, status, statusLabel: status, groupName: 'กลุ่ม', orderedAt: '2026-11-24T10:00:00Z' }) as unknown as SoPostGroupRow;
    const rows = [row('not_tried_unknown', 'บัญชี ก'), row('not_tried_unknown', 'บัญชี ก'), row('failed', 'บัญชี ข'), row('posted', 'บัญชี ข')];
    const marked = markPhoneBoxRows(rows, [{ requestNo: 'OPL6905114', account: 'บัญชี ก' }], 'เผยแพร่แล้ว');
    const s = summarizeSoPostGroups({ total: marked.length, rows: marked, statuses: [{ key: 'posted', label: 'เผยแพร่แล้ว' }] } as never) as {
      byRequest: Record<string, { total: number; counts: Record<string, number> }>;
    };
    expect(s.byRequest.OPL6905114.counts.posted).toBe(1);
    expect(s.byRequest.OPL6905114.counts.waiting).toBe(2);
    expect(s.byRequest.OPL6905114.counts.failed).toBe(1);
    expect(s.byRequest.OPL6905114.counts.not_tried_unknown ?? 0).toBe(0);
  });
});

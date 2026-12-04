// @vitest-environment node
/**
 * รายชื่อผู้สมัครแนบข้อมูล 15 ก้อนพร้อมกันทีละ 3 (4 ธ.ค. 2569 "กดลงผลก็ชอบค้าง") — ช่องต่อฐานมี 10 ห้ามกินหมด
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { concurrencyLimit } from '../../api/_lib/concurrencyLimit';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('จำกัดงานพร้อมกัน', () => {
  it('วิ่งพร้อมกันไม่เกินที่กำหนด · ได้ผลครบตามลำดับ · งานล้มไม่หยุดคิว', async () => {
    const gate = concurrencyLimit(3);
    let now = 0;
    let peak = 0;
    const job = (v: number, fail = false) =>
      gate(async () => {
        now += 1;
        peak = Math.max(peak, now);
        await wait(5);
        now -= 1;
        if (fail) throw new Error('x');
        return v;
      });
    const ps = [job(1), job(2, true), job(3), job(4), job(5), job(6)];
    const out = await Promise.allSettled(ps);
    expect(peak).toBe(3);
    expect(out.map((o) => (o.status === 'fulfilled' ? o.value : 'err'))).toEqual([1, 'err', 3, 4, 5, 6]);
  });
  it('รายชื่อผู้สมัครใช้ตัวจำกัด 3 และแนบตามลำดับเดิม', () => {
    const h = readFileSync('api/_handlers/job-applications.ts', 'utf8');
    expect(h).toContain('const gate = concurrencyLimit(3);');
    expect(h).toContain('await Promise.all([pre.apptByPhone, pre.apptByApp]);');
    expect(h.indexOf('await Promise.all([pre.apptByPhone, pre.apptByApp]);')).toBeLessThan(h.indexOf('await pre.attendance;'));
    expect(h).not.toContain('await loadLatestContactResults(items.map');
  });
});

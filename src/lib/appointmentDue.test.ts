/**
 * นัดเลยวันแล้ว = นัดก่อนวันนี้ (เวลาไทย) · เจ้าของ 11 ธ.ค. 2569 "นัดวันที่ 1 วันนี้วันที่ 2 ยังไม่มีคนลงผลใช่ไหม" → Choice "นับเฉพาะนัดก่อนวันนี้"
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAppointmentOverdue } from './appointmentDue';
import { followUpTodoRows } from './homeStandard';

// 2 ธ.ค. 2569 14:00 เวลาไทย
const now = new Date('2026-12-02T07:00:00.000Z');

describe('isAppointmentOverdue', () => {
  it('นัดเมื่อวาน = เลยวัน · นัดวันนี้ที่ผ่านเวลาแล้ว = ยังไม่นับ · นัดพรุ่งนี้ = ไม่นับ', () => {
    expect(isAppointmentOverdue('2026-12-01T03:00:00.000Z', now)).toBe(true);
    expect(isAppointmentOverdue('2026-12-02T03:00:00.000Z', now)).toBe(false);
    expect(isAppointmentOverdue('2026-12-03T03:00:00.000Z', now)).toBe(false);
  });
  it('ขอบเที่ยงคืนตามเวลาไทย ไม่ใช่ UTC', () => {
    // 1 ธ.ค. 23:30 ไทย = 1 ธ.ค. 16:30 UTC → เลยวัน
    expect(isAppointmentOverdue('2026-12-01T16:30:00.000Z', now)).toBe(true);
    // 2 ธ.ค. 00:30 ไทย = 1 ธ.ค. 17:30 UTC → วันนี้ ยังไม่นับ
    expect(isAppointmentOverdue('2026-12-01T17:30:00.000Z', now)).toBe(false);
  });
  it('ไม่มีวันนัด / ค่าเสีย = ไม่นับ', () => {
    expect(isAppointmentOverdue(null, now)).toBe(false);
    expect(isAppointmentOverdue('ไม่ใช่วันที่', now)).toBe(false);
  });
});

describe('การ์ดหน้าหลัก "นัดเลยวันแล้ว" ใช้ตัวเดียวกัน', () => {
  it('หน้าหลักอ่านนัดเลยวันจากงานค้างของ server (ถังเดียวกับภาพรวม · QA 12 ธ.ค. 2569 ข้อ 19)', () => {
    const backlog = { uncalled: { total: 0, d0_3: 0, d4_7: 0, over7: 0, inQueue: 0, badPhone: 0 }, waitingStaff: { total: 0, d0: 0, d1_3: 0, over3: 0, held: 0 }, appointments: { overdue: 3, next7: 1 } };
    expect(followUpTodoRows(backlog, null).find((r) => r.key === 'apptNoResult')?.value).toBe(3);
    expect(followUpTodoRows(null, null).every((r) => r.value === null)).toBe(true);
  });
  it('SQL ฝั่ง server ใช้เที่ยงคืนวันนี้เวลาไทย · ป๊อปรายชื่อมีวันนัด · ที่นัด', () => {
    const sql = readFileSync('api/_lib/applicantOverviewSql.ts', 'utf8');
    expect(sql).toContain("export const START_OF_TODAY_BKK_SQL = `(date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')`;");
    expect(sql).toContain('${APPOINTMENT_AT_SQL} < ${START_OF_TODAY_BKK_SQL}');
    expect(sql).not.toMatch(/APPOINTMENT_AT_SQL\} < now\(\)\n/);
    const dlg = readFileSync('src/components/dashboard-trends/JourneyNamesDialog.tsx', 'utf8');
    expect(dlg).toContain('<TableHead>วันนัด · ที่นัด</TableHead>');
    expect(dlg).toContain("return picked.sort((x, y) => (y.appointment_at ?? '').localeCompare(x.appointment_at ?? '')");
    expect(readFileSync('api/_handlers/recruit-overview.ts', 'utf8')).toContain('as appointment_place,');
  });
});

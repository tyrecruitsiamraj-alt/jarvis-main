// @vitest-environment node
/**
 * ใบที่ ERP หยุด (Stop) ด้วยเหตุผลกลุ่ม "ได้คนแล้ว" = ปิดแล้ว + หาได้แล้ว (เจ้าของ 29 พ.ย. 2569 · Choice 30 พ.ย. "ทั้ง 5 ข้อ")
 * เลือกจาก WL · เลือกจาก พนง.Site · งานรายวัน · เวียนกำลังคนในไซต์ · Head hunter ส่งได้แล้ว
 * ยกเลิกใบ (ไม่มีเหตุผล) / เหตุผลยกเลิก = ยกเลิกเหมือนเดิม · สมการ ยกมา + ขอใหม่ − ปิดแล้ว − ยกเลิก = ดำเนินการ ต้องลงตัว
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPenaltyLedger, requestFlow, requestFlowDays, requestFlowRole, type PenaltyInform, type PenaltyRequestRow } from '@/lib/requestPenaltyLedger';

const TODAY = '2026-11-29';
const range = { from: '2026-11-01', to: TODAY };
const row = (p: Partial<PenaltyRequestRow>): PenaltyRequestRow => ({
  requestNo: 'OPL6911020',
  site: 'LBD001',
  bu: 'LBD',
  unit: 'หน่วยงาน',
  position: 'พนักงานขับรถ',
  qty: 3,
  keyYmd: '2026-11-02',
  needYmd: '2026-11-05',
  endYmd: '2026-11-12',
  stopCode: '12',
  stopReason: 'เลือกจาก WL',
  workDays: null,
  finePerDay: 0,
  deductPerDay: 0,
  ...p,
});
// แจ้งเข้าผ่านระบบได้ 1 คน · อีก 2 อัตราได้คนจาก WL แล้วหยุดใบ 12 พ.ย.
const informs: PenaltyInform[] = [{ requestNo: 'OPL6911020', startYmd: '2026-11-06', recordYmd: '2026-11-05', qty: 1 }];

describe('Stop เหตุผลได้คนแล้ว = ปิดแล้ว', () => {
  it('ปิดแล้ว 1 ใบ · หาได้ 3 (รวม 2 อัตราที่ได้จาก WL) · ยกเลิก 0 · สมการลงตัว', () => {
    const [r] = buildPenaltyLedger([row({ stopGotPerson: true })], informs, TODAY, range, {}).requests;
    const role = requestFlowRole(r, range.from, range.to);
    expect([role.closed, role.cancelledReq, role.filled, role.cancelled, role.remaining]).toEqual([true, false, 3, 0, 0]);
    // แตกรายวันรวมเท่ายอด — 2 อัตราที่ได้จาก WL ลงวันหยุดใบ
    expect(requestFlowDays(r, range.from, range.to, role)).toEqual({ fill: [['2026-11-06', 1], ['2026-11-12', 2]], cancel: [] });
    const f = requestFlow([r], range.from, range.to);
    expect(f.carryInRequests + f.newRequests - f.closedRequests - f.cancelledRequests).toBe(f.remainingRequests);
    expect(f.carryIn + f.newPositions - f.filled - f.cancelled).toBe(f.remaining);
  });

  it('Stop เหตุผลยกเลิก / ยกเลิกใบไม่มีเหตุผล = ยกเลิกเหมือนเดิม', () => {
    for (const p of [{ stopCode: '11', stopReason: 'ลูกค้ายกเลิก(ไม่เอาคนแล้ว)' }, { stopCode: null, stopReason: null }]) {
      const [r] = buildPenaltyLedger([row(p)], informs, TODAY, range, {}).requests;
      const role = requestFlowRole(r, range.from, range.to);
      expect([role.closed, role.cancelledReq, role.filled, role.cancelled]).toEqual([false, true, 1, 2]);
    }
  });

  it('หยุดใบหลังปลายช่วง = ยังดำเนินการในช่วงนั้น', () => {
    const [r] = buildPenaltyLedger([row({ stopGotPerson: true, endYmd: '2026-12-02' })], informs, TODAY, range, {}).requests;
    const role = requestFlowRole(r, range.from, range.to);
    expect([role.closed, role.cancelledReq, role.open, role.remaining]).toEqual([false, false, true, 2]);
  });

  it('ตัวตัดสินที่เดียว: ธงมาจาก effectiveCancelReason กลุ่ม got_person (รายการกลาง + เหตุผลที่ทีมใส่ทับ) · ใช้ทุกเส้นที่คิดสมุด', () => {
    const lib = readFileSync('api/_lib/requestCancelReasons.ts', 'utf8');
    expect(lib).toContain("const gotPerson = eff.group === 'got_person';");
    expect(lib).toContain('stopGotPerson: true');
    for (const p of ['api/_handlers/home-money.ts', 'api/_handlers/home-drill.ts', 'api/_handlers/recruit-stuck.ts']) {
      expect(readFileSync(p, 'utf8'), p).toContain('withCancelReasonTags(');
    }
    expect(readFileSync('src/lib/requestPenaltyLedger.ts', 'utf8')).toContain('const endsFull = r.endedFull === true || r.stopGotPerson === true;');
  });
});

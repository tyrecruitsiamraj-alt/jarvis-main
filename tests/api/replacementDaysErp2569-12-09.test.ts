// @vitest-environment node
/**
 * หักวันที่ส่งคนแทนจาก ERP (เมนู XP-1050) แทนติ๊ก "ต้องส่งคนแทน" ยกเว้นทั้งใบ
 * (เจ้าของ 9 ธ.ค. 2569 Choice "หักวันที่ส่งคนแทนออก (แนะนำ)") · fixture เป็นข้อมูลสมมติทั้งหมด
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expandReplacementRanges, mergeReplacementDays, REPLACEMENT_VACANCY_ABSENCE_CODES } from '../../src/lib/replacementDays';
import { buildPenaltyLedger, type PenaltyRequestRow } from '../../src/lib/requestPenaltyLedger';
import { computeJobPenaltyFields } from '../../src/lib/jobPenalty';
import type { JobRequest } from '../../src/types';

const read = (p: string) => readFileSync(p, 'utf8');
const row = (over: Partial<PenaltyRequestRow> = {}): PenaltyRequestRow => ({
  requestNo: 'OPL6910001',
  site: '69LBDL9001',
  bu: 'LBD',
  unit: 'หน่วยงานตัวอย่าง',
  position: 'ขับรถ',
  qty: 2,
  keyYmd: '2026-10-01',
  needYmd: '2026-10-01',
  endYmd: null,
  workDays: 'วันจันทร์ - วันศุกร์',
  finePerDay: 500,
  deductPerDay: 400,
  ...over,
});

describe('ช่วงวันส่งคนแทน → ไซต์ → วัน', () => {
  it('ขยายช่วงเป็นรายวัน · รวมคนในวันเดียวกัน · ตัดตาม since/today · ไซต์ว่างไม่นับ', () => {
    const out = expandReplacementRanges(
      [
        { site: '69LBDL9001 ', beginYmd: '2026-09-29', endYmd: '2026-10-02', qty: 1 },
        { site: '69LBDL9001', beginYmd: '2026-10-02', endYmd: '2026-10-02', qty: 1 },
        { site: '69LBDL9001', beginYmd: '2026-10-08', endYmd: '2026-10-20', qty: 1 },
        { site: '', beginYmd: '2026-10-01', endYmd: '2026-10-01', qty: 1 },
      ],
      '2026-10-01',
      '2026-10-09',
    );
    expect(out).toEqual({ '69LBDL9001': [['2026-10-01', 1], ['2026-10-02', 2], ['2026-10-08', 1], ['2026-10-09', 1]] });
  });
  it('รวม iRecruit กับ ERP = ค่าที่มากกว่าต่อไซต์ต่อวัน (คนเดียวกันห้ามบวกซ้ำ)', () => {
    expect(mergeReplacementDays({ A: [['2026-10-01', 1], ['2026-10-02', 2]] }, { A: [['2026-10-02', 1], ['2026-10-03', 1]], B: [['2026-10-01', 1]] }, null)).toEqual({
      A: [['2026-10-01', 1], ['2026-10-02', 2], ['2026-10-03', 1]],
      B: [['2026-10-01', 1]],
    });
  });
  it('นับเฉพาะเหตุตำแหน่งว่าง — ลาป่วย/ลากิจ/พักร้อน (001–003) ไม่หักให้ใบขอ', () => {
    expect(REPLACEMENT_VACANCY_ABSENCE_CODES).toContain('007');
    expect(REPLACEMENT_VACANCY_ABSENCE_CODES).toContain('008');
    for (const leave of ['001', '002', '003', '004', '005', '006']) expect(REPLACEMENT_VACANCY_ABSENCE_CODES).not.toContain(leave as never);
  });
});

describe('สมุดค่าปรับหักวันที่ส่งคนแทน · ติ๊กไม่ยกเว้นทั้งใบแล้ว', () => {
  it('วันที่มีคนแทนหักคนที่ขาด · วันอื่นคิดเต็ม', () => {
    // 1,2,5,6,7 ต.ค. = 5 วันทำงาน × ขาด 2 คน = 10 คน-วัน · คนแทน 1 คน 3 วัน = หัก 3
    const reps = expandReplacementRanges([{ site: '69LBDL9001', beginYmd: '2026-10-05', endYmd: '2026-10-07', qty: 1 }], '2026-01-01', '2026-10-07');
    const { requests } = buildPenaltyLedger([row()], [], '2026-10-07', { from: '2026-10-01', to: '2026-10-07' }, reps);
    expect(requests[0].amount.need).toMatchObject({ personDays: 7, coveredPersonDays: 3, coveredDays: 3, fine: 3500, deduct: 2800 });
  });
  it('ไม่มีคนแทนเลย = คิดเต็ม (ไม่มีช่องติ๊กยกเว้นแล้ว)', () => {
    const { requests } = buildPenaltyLedger([row()], [], '2026-10-07', { from: '2026-10-01', to: '2026-10-07' });
    expect(requests[0].amount.need.personDays).toBe(10);
  });
  it('เมนูใบขอ: ติ๊ก "ต้องส่งคนแทน" ไม่ทำให้ค่าปรับเป็น 0 แล้ว', () => {
    const job = { status: 'open', required_date: '2026-10-01', unit_name: 'หน่วยงานตัวอย่าง', penalty_per_day: 500, send_replacement: true } as unknown as JobRequest;
    expect(computeJobPenaltyFields(job, new Map(), new Date('2026-10-07T05:00:00Z')).total_penalty).toBeGreaterThan(0);
  });
  it('จอบอกว่าใบนี้ส่งคนแทนกี่วัน (รายการใบเสียมากสุด + กางใบ + ตารางป๊อปเสียเงิน)', () => {
    expect(read('src/lib/homeExec.ts')).toContain('replacedDays: r.amount?.need?.coveredDays ?? 0');
    expect(read('src/pages/HomeOverviewPage.tsx')).toContain('ส่งคนแทน ${NUM.format(r.replacedDays)} วัน');
    expect(read('src/pages/HomeOverviewPage.tsx')).toContain('ส่งคนแทนแล้ว (คน-วัน)');
    expect(read('src/components/home-exec/ExecDrill.tsx')).toContain('ส่งคนแทน {NUM.format(a.coveredDays ?? 0)} วัน');
  });
  it('ตัวยกเว้นทั้งใบถูกถอดหมด · หน้าหลักและแท็บใบขอรวมคนแทน ERP', () => {
    expect(existsSync('src/lib/penaltyWaiver.ts')).toBe(false);
    for (const f of ['src/lib/requestPenaltyLedger.ts', 'src/lib/requestPipeline.ts', 'src/lib/jobPenalty.ts', 'api/_handlers/home-money.ts']) {
      expect(read(f)).not.toContain('penaltyWaivedByReplacement');
    }
    expect(read('api/_handlers/home-money.ts')).toContain('mergeReplacementDays(irecruitReplacements, erpReplacements)');
    expect(read('api/_handlers/request-pipeline.ts')).toContain('mergeReplacementDays(repl?.bySite, replErp)');
    const sql = read('api/_lib/siamrajReplacementDays.ts');
    expect(sql).toContain('EXISTS (SELECT 1 FROM st_sent_replace_head S WHERE S.replace_no = H.replace_no');
    expect(sql).toContain("ISNULL(T.is_cancel, 'N') <> 'Y'");
  });
});

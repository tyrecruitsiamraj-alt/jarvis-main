// @vitest-environment node
/**
 * ═══ ERP ไม่ทัน → ใช้ค่าจากกล่องงาน (เจ้าของ 9 ต.ค. 2569) ═══
 * > *"erp ไม่ตอบสนอง ทำไมมันไม่แนบตามกล่องอะ ในเมื่อฉันใช้กล่องงานเป็น script"*
 * เดิม: ERP ช้าเกิน 4 วิ ⇒ "อ่านรายได้ของใบขอไม่ทัน" ไม่ส่ง AI ทั้งที่ตั้งรายได้ในกล่องแล้ว
 *
 * 🔴 ด่าน:
 * 1. ERP ไม่ทัน + กล่องมีรายได้ต่อเดือน ⇒ ส่งได้ด้วยค่าจากกล่อง (loaded)
 * 2. ERP ไม่ทัน + กล่องไม่มีรายได้ ⇒ ไม่ loaded (ตัวส่งบอก "อ่านไม่ทัน" ตามเดิม · ห้ามโทรโดยไม่รู้รายได้)
 * 3. ERP ทัน ⇒ ใช้ทางเดิม (สวัสดิการจากอัตราเงินยังอยู่)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let erpHangs = true;
let boxOverrides: Record<string, unknown> | null = null;

vi.mock('../../api/_lib/siamrajUnitRequests.js', () => ({
  listSiamrajUnitRequests: () =>
    erpHangs
      ? new Promise(() => undefined)
      : Promise.resolve([
          { id: 'siamraj-sql:R1', request_no: 'R1', unit_name: 'หน่วยงาน ERP', work_site_name: null },
          { id: 'siamraj-pre:P1', request_no: 'P1', unit_name: 'หน่วยงานใบล่วงหน้า', work_site_name: null },
        ]),
}));
vi.mock('../../api/_handlers/siamraj-unit-requests.js', () => ({
  attachNotes: async (items: Array<Record<string, unknown>>) => {
    if (!boxOverrides) return;
    for (const it of items) Object.assign(it, boxOverrides);
  },
}));
vi.mock('../../api/_lib/siamrajJobBenefits.js', () => ({
  requestNoFromJobRef: (id: string) => (id.startsWith('siamraj-sql:') ? 'R1' : null),
  parseJobRef: (id: string) => (id.startsWith('siamraj-pre:') ? { no: 'P1', prequest: true } : { no: 'R1', prequest: false }),
  fetchJobBenefitRates: async () => new Map([['R1', [{ name: 'ค่าแรง', amount: 12000 }]]]),
  fetchPrequestBenefitRates: async () => new Map([['P1', [{ name: 'เงินเดือน', amount: 18000 }]]]),
  monthlyGuaranteedIncome: () => ({ total: 12000 }),
  speakableBenefitLine: () => 'มีเบี้ยขยัน',
}));

const { loadApplyScriptFacts, loadAverageIncomeChoices } = await import('../../api/_lib/applyScriptFacts.js');

beforeEach(() => {
  erpHangs = true;
  boxOverrides = null;
});

describe('loadApplyScriptFacts — ERP ไม่ทัน', () => {
  it('🔴 กล่องมีรายได้ต่อเดือน ⇒ ส่งได้ด้วยค่าจากกล่อง', async () => {
    boxOverrides = {
      income_display: { period: 'monthly', total: 15000 },
      override_province: 'ชลบุรี',
      work_schedule: 'จันทร์–ศุกร์ 08:00–17:00',
    };
    const f = await loadApplyScriptFacts('siamraj-sql:R1', 30);
    expect(f.loaded).toBe(true);
    expect(f.monthlyIncome).toBe(15000);
    expect(f.workArea).toMatch(/ชลบุรี/);
    expect(f.benefitLine ?? null).toBeNull();
  });

  it('🔴 กล่องไม่มีรายได้ ⇒ ไม่ loaded (ไม่โทรโดยไม่รู้รายได้)', async () => {
    boxOverrides = { override_province: 'ชลบุรี' };
    const f = await loadApplyScriptFacts('siamraj-sql:R1', 30);
    expect(f.loaded).toBeFalsy();
  });

  it('รายได้แบบรายวันในกล่อง ⇒ ใช้เป็นค่าแรงวันละ ไม่ปนรายเดือน (28 ต.ค. 2569 "ถ้ามีรายวันก็พูดอันนั้นไป")', async () => {
    boxOverrides = { income_display: { period: 'daily', total: 500 } };
    const f = await loadApplyScriptFacts('siamraj-sql:R1', 30);
    expect(f.loaded).toBe(true);
    expect(f.dailyWage).toBe(500);
    expect(f.monthlyIncome).toBeNull();
  });

  it('🔴 ใบขอล่วงหน้า: อัตราจาก ERP ตารางใบล่วงหน้า = มีรายได้ ส่ง AI ได้ (11 ธ.ค. 2569 ป๊อปโชว์ 18,000 แต่ตกด่าน)', async () => {
    erpHangs = false;
    const f = await loadApplyScriptFacts('siamraj-pre:P1', 500);
    expect(f.loaded).toBe(true);
    expect(Number(f.monthlyIncome)).toBeGreaterThan(0);
  });

  it('ERP ทัน ⇒ ทางเดิม (กล่องทับรายได้ · สวัสดิการจาก ERP ยังอยู่)', async () => {
    erpHangs = false;
    boxOverrides = { income_display: { period: 'monthly', total: 15000 } };
    const f = await loadApplyScriptFacts('siamraj-sql:R1', 500);
    expect(f.loaded).toBe(true);
    expect(f.monthlyIncome).toBe(15000);
    expect(f.benefitLine).toBe('มีเบี้ยขยัน');
  });
});

describe('รายได้รวม หรือ เฉลี่ย ที่ทีมเลือก — AI พูดตาม (เจ้าของ Choice 14 ต.ค. 2569)', () => {
  const month = (from: string, to: string, net: number) => ({ from, to, pay: net, deduct: 0, net });
  it('เลือกเฉลี่ย + มีสลิปคนเก่า ⇒ พูดเลขเฉลี่ย · เลือกรวม/ไม่เลือก ⇒ รายได้รวมเหมือนเดิม', async () => {
    erpHangs = false;
    const slips = { resigned_income_3m: [month('2026-07-01', '2026-07-31', 13400), month('2026-08-01', '2026-08-31', 13400)] };
    boxOverrides = { ...slips, field_overrides: { income_shown: 'average' } };
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).monthlyIncome).toBe(13400);
    boxOverrides = { ...slips, field_overrides: { income_shown: 'total' } };
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).monthlyIncome).toBe(12000);
    boxOverrides = { ...slips };
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).monthlyIncome).toBe(12000);
  });

  it('🔴 เลือกเฉลี่ยแต่ต่ำกว่าฐาน ⇒ พูดแค่ฐาน (เจ้าของ Choice 27 พ.ย. 2569 · ของจริง LAO6911017 เฉลี่ย 9,180 ฐาน 14,000)', async () => {
    erpHangs = false;
    boxOverrides = {
      resigned_income_3m: [month('2026-09-01', '2026-09-30', 9180), month('2026-10-01', '2026-10-31', 9180)],
      income_display: { period: 'monthly', total: 19000, lines: [{ label: 'ฐานเงินเดือน', amount: 14000 }] },
      field_overrides: { income_shown: 'average' },
    };
    const f = await loadApplyScriptFacts('siamraj-sql:R1', 500);
    expect(f.baseOnly).toBe(true);
    expect(f.baseSalary).toBe(14000);
    expect(f.monthlyIncome).toBe(14000);
    const choices = await loadAverageIncomeChoices(['siamraj-sql:R1']);
    expect(choices.get('siamraj-sql:R1')).toEqual({ average: 9180, base: 14000 });
  });

  it('เลือกเฉลี่ยแต่ไม่มีสลิปคนเก่า ⇒ พูดรายได้รวม (ไม่เงียบเรื่องเงิน)', async () => {
    erpHangs = false;
    boxOverrides = { field_overrides: { income_shown: 'average' } };
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).monthlyIncome).toBe(12000);
  });
});

describe('loadAverageIncomeChoices (เลน Match เติมรายได้ตอนยิง)', () => {
  it('🔴 ไม่มีใบไหนเลือกเฉลี่ย ⇒ ไม่แตะ feed ใบขอ (feed ค้างก็ไม่รอ)', async () => {
    erpHangs = true;
    boxOverrides = { field_overrides: { income_shown: 'total' } };
    expect((await loadAverageIncomeChoices(['siamraj-sql:R1'])).size).toBe(0);
  });
});

describe('ฐานเงินเดือนของบท AI (14 ต.ค. 2569)', () => {
  it('ทีมตั้งบรรทัด "ฐานเงินเดือน" (ต่อเดือน) ⇒ ใช้ค่านั้น · ไม่ตั้ง ⇒ ใช้ฐานจาก ERP', async () => {
    erpHangs = false;
    boxOverrides = { income_display: { period: 'monthly', total: 20000, lines: [{ label: 'ฐานเงินเดือน', amount: 11000 }] } };
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).baseSalary).toBe(11000);
    boxOverrides = null;
    expect((await loadApplyScriptFacts('siamraj-sql:R1', 500)).baseSalary ?? null).toBeNull();
  });
});

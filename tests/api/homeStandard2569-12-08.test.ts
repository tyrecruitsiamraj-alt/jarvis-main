import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  areaRows,
  NO_DISTRICT,
  buStageRows,
  callWithin24h,
  channelStageRows,
  dailyStock,
  dayBars,
  followUpTodoRows,
  ladderOf,
  monthBars,
  monthsBack,
  NO_BU,
  NO_PROVINCE,
  orderByBu,
  orderPeople,
  orderTotals,
  pageOf,
  shortByBu,
  subChannelRows,
  subChannelTree,
  channelAudienceRows,
  NO_SUB_NAME,
} from '@/lib/homeStandard';
import { appointmentItemOf, prescreenItemOf } from '@/lib/homeProportion';
import { buildApplicantFunnel } from '@/lib/homeOverviewFunnel';
import type { RecruitAppFact } from '@/lib/recruitOverviewTypes';
import type { StuckDailyRow, StuckRequest } from '@/lib/recruitStuck';
import type { StaffActivityRow } from '@/lib/staffActivity';

/**
 * หน้าหลักโฉมเดโม (เจ้าของ 8 ธ.ค. 2569) — "ตรวจว่ายอด กราฟ และรายละเอียดตรงกันเมื่อเปลี่ยนวันหรือ BU"
 * ทุกก้อนต้องบวกลงตัวกับยอดรวม · ข้อมูลสมมติทั้งหมด (repo public)
 */
const NOW = Date.parse('2026-12-08T07:00:00Z');
let seq = 0;
const app = (over: Partial<RecruitAppFact>): RecruitAppFact =>
  ({
    id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
    createdAt: '2026-12-03T03:00:00Z',
    jobId: 'siamraj-sql:OPL6912001',
    bu: 'LBD',
    channelLabel: null,
    referralSource: null,
    calledByAi: false,
    calledByStaff: false,
    aiAnswer: null,
    aiAnswerAt: null,
    staffFirstAt: null,
    logOk: null,
    appointmentAt: null,
    attendance: null,
    appointmentFailed: false,
    phoneOk: true,
    ...over,
  }) as RecruitAppFact;

const apps: RecruitAppFact[] = [
  // AI ว่าสนใจ · คนโทรใน 3 ชม. · ติดต่อได้ · นัดแล้วมา
  app({ channelLabel: 'Facebook Group · กลุ่มหางานตัวอย่าง', calledByAi: true, aiAnswer: 'said_yes', aiAnswerAt: '2026-12-03T04:00:00Z', calledByStaff: true, staffFirstAt: '2026-12-03T07:00:00Z', logOk: true, appointmentAt: '2026-12-05T02:00:00Z', attendance: 'showed', claimedBy: 'เอ' }),
  // AI ว่าสนใจ · คนโทรหลัง 30 ชม.
  app({ channelLabel: 'Facebook Group · กลุ่มหางานตัวอย่าง', bu: 'LM', calledByAi: true, aiAnswer: 'said_yes', aiAnswerAt: '2026-12-03T04:00:00Z', calledByStaff: true, staffFirstAt: '2026-12-04T10:00:00Z', logOk: true, appointmentAt: '2026-12-07T02:00:00Z', claimedBy: 'บี' }),
  // AI ว่าสนใจ · มีคนเก็บ ยังไม่โทร · เลย 24 ชม.
  app({ channelLabel: 'Tiktok · Tiktok Live', calledByAi: true, aiAnswer: 'said_yes', aiAnswerAt: '2026-12-05T04:00:00Z', claimedBy: 'เอ' }),
  // AI ว่าสนใจ · ยังไม่มีใครเก็บ · ยังไม่ถึง 24 ชม.
  app({ channelLabel: 'Tiktok · Tiktok Live', bu: null, calledByAi: true, aiAnswer: 'said_yes', aiAnswerAt: '2026-12-08T01:00:00Z' }),
  app({ channelLabel: 'Webjob · JOBBKK', calledByAi: true, aiAnswer: 'said_no', aiAnswerAt: '2026-12-04T01:00:00Z' }),
  app({ channelLabel: 'Webjob · JOBBKK', bu: 'SN', calledByAi: true, aiAnswer: 'no_pickup', aiAnswerAt: '2026-12-04T01:00:00Z' }),
  app({ aiQueued: true, bu: 'SN' }),
  app({}),
];

describe('งานที่ต้องตาม + โทรทัน 24 ชม. (เดโม "รอเชื่อมประวัติ")', () => {
  it('งานที่ต้องตาม: ค้างทั้งหมดถึงวันนี้จาก server · มีคนเก็บ + ไม่มีคนเก็บ = รอเจ้าหน้าที่โทร · เลยรอบดูแล (QA 12 ธ.ค. 2569)', () => {
    const backlog = { uncalled: { total: 0, d0_3: 0, d4_7: 0, over7: 0, inQueue: 0, badPhone: 0 }, waitingStaff: { total: 9, d0: 0, d1_3: 0, over3: 9, held: 4 }, appointments: { overdue: 2, next7: 0 } };
    const t = Object.fromEntries(followUpTodoRows(backlog, 11).map((r) => [r.key, r.value]));
    expect(t).toEqual({ heldNoCall: 4, noHolder: 5, apptNoResult: 2, aftercareOverdue: 11 });
  });
  it('4 ถังรวมกัน = คนที่ AI ว่าสนใจ (ขั้นสนใจของเส้นผู้สมัครเดิม)', () => {
    const r = callWithin24h(apps, NOW);
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x.value]));
    expect(by).toEqual({ within: 1, late: 1, waiting: 1, overdue: 1 });
    // เจ้าหน้าที่ลงมือก่อน AI ได้คำตอบ = โทรทัน (เจ้าของ 12 ธ.ค. 2569 Choice)
    const before = app({ calledByAi: true, aiAnswer: 'said_yes', aiAnswerAt: '2026-12-06T04:00:00Z', calledByStaff: true, staffLastAt: '2026-12-04T02:00:00Z', claimedBy: 'เอ' });
    const r2 = callWithin24h([...apps, before], NOW);
    expect(r2.rows.find((x) => x.key === 'within')!.value).toBe(2);
    expect(r2.rows.find((x) => x.key === 'overdue')!.value).toBe(1);
    expect(r.total).toBe(buildApplicantFunnel(apps)[2].value);
    expect(r.rows.reduce((n, x) => n + x.value, 0)).toBe(r.total);
  });
});

describe('ช่องทาง/BU บวกลงตัวกับใบสมัคร', () => {
  it('ช่องทางรวม = BU รวม = ใบสมัครทั้งหมด · ทุกขั้น', () => {
    const ch = channelStageRows(apps);
    const bu = buStageRows(apps);
    for (const k of ['applied', 'ai', 'interested', 'staff', 'booked', 'showed'] as const) {
      expect(ch.reduce((n, r) => n + r[k], 0), k).toBe(bu.reduce((n, r) => n + r[k], 0));
    }
    expect(bu.reduce((n, r) => n + r.applied, 0)).toBe(apps.length);
    expect(bu.at(-1)!.key).toBe(NO_BU);
  });
  it('ช่องทางย่อยรวม = ช่องทางหลัก', () => {
    const fb = channelStageRows(apps).find((r) => r.key === 'Facebook')!;
    const sub = subChannelRows(apps, 'Facebook');
    expect(sub.reduce((n, r) => n + r.applied, 0)).toBe(fb.applied);
    expect(sub[0].label).toBe('กลุ่มหางานตัวอย่าง');
  });
  it('🔴 ช่องทางย่อยกางเป็นชั้น: ประเภทย่อย → ชื่อกลุ่ม · ทุกชั้นรวมกัน = ชั้นแม่ (เจ้าของ 11 ธ.ค. 2569)', () => {
    const list = [
      app({ id: 't1', channelLabel: 'Facebook · Facebook Group · กลุ่มหางานขับรถตัวอย่าง' }),
      app({ id: 't2', channelLabel: 'Facebook · Facebook Group · กลุ่มหางานขับรถตัวอย่าง' }),
      app({ id: 't3', channelLabel: 'Facebook · Facebook Group' }),
      app({ id: 't4', channelLabel: 'Facebook · Facebook Ads' }),
    ];
    const tree = subChannelTree(list, 'Facebook');
    const group = tree.find((r) => r.key === 'Facebook Group')!;
    expect(group.applied).toBe(3);
    expect(group.children.map((c) => [c.label, c.applied])).toEqual([
      ['กลุ่มหางานขับรถตัวอย่าง', 2],
      [NO_SUB_NAME, 1],
    ]);
    // ไม่มีชื่อเลยสักใบ = ไม่มีชั้น 3 (กดไม่ได้)
    expect(tree.find((r) => r.key === 'Facebook Ads')!.children).toEqual([]);
    expect(tree.reduce((n, r) => n + r.applied, 0)).toBe(list.length);
  });
  it('🔴 จังหวัด/เพศ/อายุ × ช่องทาง: ทุกคอลัมน์รวม = ยอดสมัครของช่องทาง · ชื่อจังหวัดซ้ำรวมกัน (เจ้าของ 11 ธ.ค. 2569)', () => {
    const list = [
      app({ id: 'a1', channelLabel: 'Facebook · Facebook Ads', homeProvince: 'กรุงเทพมหานคร', gender: 'male', age: 30 }),
      app({ id: 'a2', channelLabel: 'Facebook · Facebook Ads', homeProvince: 'จังหวัดกรุงเทพมหานคร', gender: 'female', age: 22 }),
      app({ id: 'a3', channelLabel: 'Tiktok · Tiktok Live', homeProvince: 'ชลบุรี', gender: null, age: null }),
      app({ id: 'a4', channelLabel: 'Tiktok · Tiktok Live', homeProvince: null, gender: 'male', age: 50 }),
    ];
    const ch = channelStageRows(list);
    for (const kind of ['home', 'gender', 'age'] as const) {
      const m = channelAudienceRows(list, kind);
      for (const c of m.channels) {
        expect(m.rows.reduce((n, r) => n + (r.by[c]?.count ?? 0), 0), `${kind} ${c}`).toBe(ch.find((r) => r.key === c)!.applied);
      }
    }
    const home = channelAudienceRows(list, 'home');
    expect(home.rows.map((r) => [r.key, r.total.count])).toEqual([
      ['กรุงเทพมหานคร', 2],
      ['ชลบุรี', 1],
      ['ไม่ระบุจังหวัด', 1],
    ]);
    // เพศ ขึ้นครบทุกแถวแม้เป็น 0
    expect(channelAudienceRows(list, 'gender').rows.map((r) => [r.key, r.total.count])).toEqual([
      ['ชาย', 2],
      ['หญิง', 1],
      ['อื่น ๆ', 0],
      ['ไม่ระบุเพศ', 1],
    ]);
  });
  it('ช่องของแผงสรรหารวม = ยอดของเรื่อง', () => {
    const pre = ladderOf(apps, (a) => prescreenItemOf(a, undefined, null));
    expect(pre.total).toBe(apps.length);
    expect(pre.steps.reduce((n, s) => n + s.value, 0)).toBe(pre.total);
    const appt = ladderOf(apps, (a) => appointmentItemOf(a, NOW));
    expect(appt.steps.flatMap((s) => s.parts).reduce((n, p) => n + p.value, 0)).toBe(appt.total);
  });
});

const req = (over: Partial<StuckRequest>): StuckRequest =>
  ({ requestNo: 'OPL6912001', jobId: 'siamraj-sql:OPL6912001', bu: 'LBD', province: 'ชลบุรี', state: 'open', remaining: 2, reason: 'no_apps', applications: 0, ...over }) as StuckRequest;

describe('ใบขอที่ยังขาดคน + พื้นที่', () => {
  const reqs = [
    req({}),
    req({ requestNo: 'OPL6912002', jobId: 'siamraj-sql:OPL6912002', remaining: 3 }),
    req({ requestNo: 'LMS6912003', jobId: 'siamraj-sql:LMS6912003', bu: 'LML', province: 'ระยอง', remaining: 1 }),
    req({ requestNo: 'LMS6912004', jobId: 'siamraj-sql:LMS6912004', bu: 'LML', province: null, remaining: 4 }),
    req({ requestNo: 'OPL6912005', jobId: 'siamraj-sql:OPL6912005', state: 'filled', remaining: 0 }),
    req({ requestNo: 'OPL6912006', jobId: 'siamraj-sql:OPL6912006', state: 'cancelled', remaining: 5 }),
  ];
  it('พื้นที่รวม = แยก BU รวม = ใบที่ยังขาด · ไม่รู้จังหวัดอยู่ท้าย · BU รหัสไซต์แปลงเป็น BU เดียว', () => {
    const area = areaRows(reqs);
    expect(area.map((r) => r.province)).toEqual(['ชลบุรี', 'ระยอง', NO_PROVINCE]);
    const split = shortByBu(reqs);
    expect(area.reduce((n, r) => n + r.remaining, 0)).toBe(10);
    expect(split.total).toBe(10);
    expect(split.rows.map((r) => r.key).sort()).toEqual(['LBD', 'LM']);
  });
  it('🔴 กดจังหวัดกางอำเภอที่ยังขาด · ผลรวมอำเภอ = ยอดจังหวัด · ไม่รู้อำเภออยู่ท้าย (เจ้าของ 11 ธ.ค. 2569)', () => {
    const list = [
      req({ requestNo: 'OPL6912101', jobId: 'siamraj-sql:OPL6912101', province: 'สมุทรปราการ', district: 'บางพลี', remaining: 2 }),
      req({ requestNo: 'OPL6912102', jobId: 'siamraj-sql:OPL6912102', province: 'สมุทรปราการ', district: 'บางพลี', remaining: 1 }),
      req({ requestNo: 'OPL6912103', jobId: 'siamraj-sql:OPL6912103', province: 'สมุทรปราการ', district: 'เมืองสมุทรปราการ', remaining: 5 }),
      req({ requestNo: 'OPL6912104', jobId: 'siamraj-sql:OPL6912104', province: 'สมุทรปราการ', district: null, remaining: 9 }),
      req({ requestNo: 'OPL6912105', jobId: 'siamraj-sql:OPL6912105', province: 'สมุทรปราการ', district: 'บางบ่อ', state: 'filled', remaining: 0 }),
    ];
    const [smp] = areaRows(list);
    expect(smp.province).toBe('สมุทรปราการ');
    expect(smp.districts.map((d) => [d.district, d.requests, d.remaining])).toEqual([
      ['เมืองสมุทรปราการ', 1, 5],
      ['บางพลี', 2, 3],
      [NO_DISTRICT, 1, 9],
    ]);
    expect(smp.districts.reduce((n, d) => n + d.remaining, 0)).toBe(smp.remaining);
    expect(smp.districts.reduce((n, d) => n + d.requests, 0)).toBe(smp.requests);
    expect(smp.districts.flatMap((d) => d.jobIds).sort()).toEqual([...smp.jobIds].sort());
  });
  it('ยอดที่จดทุกคืน: เดือน = ยอดวันสุดท้ายที่จด · ก่อนเริ่มจด = ขีด (ไม่ใช่ 0)', () => {
    const rows: StuckDailyRow[] = [
      { day: '2026-11-20', bu: 'LBD', phase: 'a', started: true, requests: 2, positions: 5 },
      { day: '2026-11-20', bu: 'LM', phase: 'a', started: false, requests: 1, positions: 2 },
      { day: '2026-11-30', bu: 'LBD', phase: 'a', started: true, requests: 2, positions: 4 },
      { day: '2026-12-07', bu: 'LBD', phase: 'a', started: true, requests: 3, positions: 9 },
    ];
    const stock = dailyStock(rows);
    expect(stock[0]).toEqual({ day: '2026-11-20', requests: 3, positions: 7 });
    const values = new Map(stock.map((d) => [d.day, d.positions]));
    const m = monthBars(values, monthsBack('2026-12-08', 3), 'last', stock[0].day, '2026-12-08');
    expect(m.map((b) => b.value)).toEqual([null, 4, 9]);
    const d = dayBars(values, '2026-11', 'last', stock[0].day, '2026-12-08');
    expect(d[0].value).toBeNull();
    expect(d[19].value).toBe(7);
    expect(d[20].value).toBeNull();
  });
});

describe('การสั่งงาน', () => {
  const row = (over: Partial<StaffActivityRow>): StaffActivityRow =>
    ({ userId: 'u1', name: 'เอ', bu: 'LBD', day: '2026-12-03', autopost: 0, scrap: 0, links: 0, manualPosted: 0, contacts: 0, appts: 0, ...over }) as StaffActivityRow;
  const rows = [row({ autopost: 2, links: 1 }), row({ day: '2026-12-04', scrap: 1 }), row({ userId: 'u2', name: 'บี', bu: 'LML', manualPosted: 3 }), row({ userId: 'u3', name: 'ซี', contacts: 5 })];
  it('แยกผู้ทำรวม = ยอดรวม · คนที่ไม่มีการสั่งงานไม่ขึ้น · แยก BU รวม = ยอดรวม', () => {
    const people = orderPeople(rows);
    expect(people.map((p) => p.name)).toEqual(['เอ', 'บี']);
    const t = orderTotals(rows, null);
    expect(t).toEqual({ autopost: 2, links: 1, manualPosted: 3, scrap: 1 });
    expect(orderByBu(rows, null, null).total).toBe(7);
    expect(orderByBu(rows, 'autopost', 'u1').total).toBe(2);
  });
});

describe('หน้า', () => {
  it('แบ่งหน้า 10 แถว หน้าเกิน = หน้าสุดท้าย', () => {
    const p = pageOf(Array.from({ length: 23 }, (_, i) => i), 9, 10);
    expect(p).toMatchObject({ page: 3, pages: 3 });
    expect(p.rows).toEqual([20, 21, 22]);
  });
  // 9 ธ.ค. 2569 เจ้าของ "หน้าหลักใหม่ใช้เลย" — โฉมเดโมเป็นค่าตั้งต้น · โฉม Codex เหลือที่ ?home=v5 (ไม่จำ)
  it('โฉมเดโม = ค่าตั้งต้นหน้าหลัก · โฉม Codex เป็นทางถอย ?home=v5 (ไม่จำ) · ห้ามเขียน CSS เอง', () => {
    const v = readFileSync('src/lib/homeV3.ts', 'utf8');
    expect(v).toContain(": v === 'classic' ? 'classic' : 'v6';");
    expect(v).toContain("forced === 'v5' || forced === 'v6') window.localStorage.removeItem(HOME_V3_KEY);");
    const page = readFileSync('src/pages/HomePage.tsx', 'utf8');
    expect(page).toContain('<HomeOverviewPage layout="v6" />');
    expect(page).toContain('<HomeOverviewPage layout="v5" />');
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toContain('--gradient-mauve:');
    expect(css).not.toMatch(/\.hs-[a-z]/);
  });
});

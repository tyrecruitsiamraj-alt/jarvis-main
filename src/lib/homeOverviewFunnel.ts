/**
 * ═══ หน้าหลักสรุปหน้าเดียว — เส้นผู้สมัคร 6 ขั้น + แถบช่องทางใต้ทุกขั้น (เจ้าของ 28 ต.ค. 2569) ═══
 * > *"กรอกมาเนี่ย Ai คัดกรองให้แล้วอย่างละเท่าไหร่ · คนมาโทรต่อจาก Ai เท่าไหร่ · ติดต่อสำเร็จ ไม่สำเร็จ · นัดได้ นัดไม่ได้ ·
 * > นัดแล้วมา ไม่มา · คนกรอกมาเนี่ยมาจากไหน"* → Choice แถบช่องทางใต้ทุกขั้น · iRecruit เป็นแท่งของตัวเอง
 * ข้อเท็จจริงต่อใบชุดเดียวกับแท็บภาพรวมงานสรรหา (`/api/recruit-overview` · `RecruitAppFact`) — ไม่มีนิยามใหม่ · pure
 * 🔴 ทุกขั้น: แถบช่องทางรวมกัน = เลขของขั้น · แถวย่อยรวมกัน = เลขของขั้น (31 ต.ค. 2569 ไม่มีข้อยกเว้นแล้ว)
 *    เทสต์ `tests/api/homeOverviewFunnel.test.ts`
 */
import { appliedYmd } from './recruitOverview';
import { aiBranchOf } from './recruitPersonJourney';
import type { RecruitAppFact } from './recruitOverviewTypes';
import { FOUR_MAIN_OTHER, fourMainOf } from './channelFourMain';
import { funnelPlaceOf, type FunnelGroupKey } from './channelFunnel';
import { APPLICANT_CALLED, APPLICANT_NOT_CALLED, applicantCallBucketOf } from './recruitRequestTab';

/**
 * 4 ช่องทางหลักของหน้าช่องทาง + อื่น ๆ (ป้ายที่ไม่เข้า 4 หลัก / ไม่รู้ช่องทาง — ขึ้นเมื่อมีคน) · ไม่มี "ไม่ระบุ" (เจ้าของ "ไม่เอาไม่ระบุ")
 * 🔴 15 พ.ย. 2569 เจ้าของ Choice "กระจายตามช่องทางต้นทาง" — ใบจาก iRecruit ไม่มีแถบของตัวเองแล้ว (แทนข้อเคาะ 28 ต.ค. "นับเป็น iRecruit ทั้งหมด")
 * QA เจอหน้าหลัก Facebook 848 + iRecruit 86 แต่ภาพรวม Facebook 921 จากคนชุดเดียวกัน
 */
export const FUNNEL_CHANNELS = ['Facebook', 'Tiktok', 'Webjob', 'Offline', FOUR_MAIN_OTHER] as const;
export type FunnelChannel = (typeof FUNNEL_CHANNELS)[number];

const GROUP_CHANNEL: Record<FunnelGroupKey, FunnelChannel> = {
  facebook: 'Facebook',
  tiktok: 'Tiktok',
  webjob: 'Webjob',
  offline: 'Offline',
  unknown: FOUR_MAIN_OTHER,
};

/**
 * ช่องทางของใบ — กติกาแยกช่องทางตัวเดียวกับกราฟช่องทาง (`fourMainOf`) ห้ามเขียนซ้ำ
 * - ใบจาก iRecruit (ป้ายขึ้นต้น iRecruit) = ช่องทางที่ลงทะเบียนใน iRecruit ตามตารางช่องทางหน้าภาพรวม (`funnelPlaceOf`)
 *   ไม่รู้ช่องทาง = อื่น ๆ
 * - ป้าย "หลัก · รอง" = ตัดสินจากส่วนหัว
 * - ไม่มีป้าย = ช่องทางที่ผู้สมัครเลือกในฟอร์มเก่า (referral) · ไม่มีอะไรเลย = กรอกผ่านเว็บสมัครงานของเรา ⇒ Webjob
 *   (เจ้าของ 28 ต.ค. 2569 Choice "ย้ายเข้า Webjob · เว็บสมัครงาน So Recruit" · ฟอร์มบังคับเลือกช่องทางแล้ว)
 */
export function funnelChannelOf(f: Pick<RecruitAppFact, 'channelLabel' | 'referralSource' | 'sourceChannel'>): FunnelChannel {
  const parts = (f.channelLabel ?? '').split(' · ').map((p) => p.trim()).filter(Boolean);
  if (parts.length && /^irecruit$/i.test(parts[0])) return GROUP_CHANNEL[funnelPlaceOf(f).group];
  // ใบจาก Scrap ("Scrap · JobThai" · "Scrap · JobBKK") = ช่องทางคือเว็บที่ตามหลัง — แบบเดียวกับหน้าภาพรวม
  // (QA 12 ธ.ค. 2569 ข้อ 16 · เดิมหัว "Scrap" ไม่ใช่ช่องทางหลัก ใบ Scrap 1,260 ใบไปอยู่ "อื่น ๆ" บนหน้าหลัก แต่ภาพรวมนับเป็น Webjob)
  if (parts.length > 1 && /^scrap$/i.test(parts[0])) return fourMainOf(parts.slice(1).join(' · '));
  if (parts.length) return fourMainOf(parts[0]);
  const r = (f.referralSource ?? '').trim();
  if (r === 'facebook') return 'Facebook';
  if (r === 'tiktok') return 'Tiktok';
  if (r === 'flyer') return 'Offline';
  // บอท LINE So Work = Tiktok · Tiktok Live (เจ้าของ 9 พ.ย. 2569 · ยืนยันซ้ำ QA 12 ธ.ค. 2569 · เดิมไป อื่น ๆ)
  if (r === 'line_oa') return 'Tiktok';
  return 'Webjob';
}

export type FunnelTone = 'success' | 'warn' | 'danger' | 'neutral';
/** `ids` = id ใบของแถว/ขั้น — กดเลขแล้วเปิดรายชื่อ (เจ้าของ 9 พ.ย. 2569 "บอกชื่อกดไปต้องเห็นชื่อ") · ใบที่ไม่มี id ไม่อยู่ในรายชื่อ */
export type FunnelRow = { key: string; label: string; value: number; tone: FunnelTone; ids: string[] };
export type FunnelStepKey = 'applied' | 'ai' | 'interested' | 'staff' | 'reached' | 'booked';
export type FunnelStep = {
  key: FunnelStepKey;
  label: string;
  value: number;
  /** ขั้นที่รวมคนจากนอกขั้นก่อนหน้า — บอกที่มา (เช่น คนโทรต่อ = จากคนที่สนใจ + จากกลุ่มอื่น) */
  from?: string;
  rows: FunnelRow[];
  channels: Record<FunnelChannel, number>;
  ids: string[];
};

const emptyChannels = (): Record<FunnelChannel, number> =>
  Object.fromEntries(FUNNEL_CHANNELS.map((c) => [c, 0])) as Record<FunnelChannel, number>;

function channelsOf(list: readonly RecruitAppFact[]): Record<FunnelChannel, number> {
  const out = emptyChannels();
  for (const f of list) out[funnelChannelOf(f)] += 1;
  return out;
}

/** ใบที่กรอกในช่วง (ไทย) — คำตอบของ `/api/recruit-overview` มีใบของช่วงที่เทียบติดมาด้วย */
export function appsInWindow(apps: readonly RecruitAppFact[], from: string, to: string): RecruitAppFact[] {
  return apps.filter((f) => {
    const d = appliedYmd(f);
    return d != null && d >= from && d <= to;
  });
}

const idsOf = (list: readonly RecruitAppFact[]) => list.map((f) => f.id).filter((v): v is string => Boolean(v));
const NUM = new Intl.NumberFormat('th-TH');

/**
 * 6 ขั้นต่อกันเป็นสายเดียว (เจ้าของ 31 ต.ค. 2569 Choice "เรียงใหม่ ทุกขั้นบวกลบลงตัว")
 * กรอกมา → AI โทรแล้ว → สนใจ → คนโทรต่อ → ติดต่อได้ → นัดได้ · แถวย่อยของทุกขั้นรวมกัน = เลขของขั้น
 * เลขของขั้นถัดไป = แถวหนึ่งของขั้นก่อน ยกเว้นคนโทรต่อ (โทรคนที่ไม่ได้ตอบสนใจด้วย ⇒ `from` บอกที่มา)
 * เดิม "AI คัดกรอง" ซ้ำกับ AI โทรแล้ว · หัว "นัดหมาย" ใช้เลขติดต่อได้ · หัว "มาตามนัด" ใช้เลขนัดได้ · "รับไปโทรในช่วงนี้" บวกไม่ลง
 */
export function buildApplicantFunnel(apps: readonly RecruitAppFact[]): FunnelStep[] {
  // 🔴 แบ่งด้วยตัวตัดสินเดียวกับภาพรวมงานสรรหา (`applicantCallBucketOf`) — QA 15 พ.ย. 2569: หน้าหลักไม่แยก "คนโทรเอง"
  // และนับเบอร์ใช้ไม่ได้ที่ค้างคิวเป็นรอ AI ⇒ "รอ AI 177 · ยังไม่โทร 176" แต่ภาพรวม "รอ AI 127 · ยังไม่โทร 114 · คนโทรเอง 112"
  const bucketIs = (keys: readonly string[]) => apps.filter((f) => keys.includes(applicantCallBucketOf(f)));
  const aiCalled = bucketIs(APPLICANT_CALLED);
  const staffOnly = bucketIs(['staff']);
  const aiQueued = bucketIs(['queued']);
  const notCalled = bucketIs(APPLICANT_NOT_CALLED);
  // 🔴 ผล AI ตัวตัดสินเดียวกับหน้าภาพรวมงานสรรหา (`aiBranchOf`) — เดิมหน้าหลักแบ่งเอง "ไม่สนใจ 209 · อื่น ๆ 104"
  // แต่ภาพรวมได้ "ไม่สนใจ 301 · คนละพื้นที่ 11 · ยังสรุปไม่ได้ 1" จากคนกลุ่มเดียวกัน (ตรวจทั้งระบบ 10 พ.ย. 2569 · รวมผล Codex)
  const aiOf = (k: ReturnType<typeof aiBranchOf>) => aiCalled.filter((f) => aiBranchOf(f) === k);
  const interested = aiOf('yes');
  const no = aiOf('no');
  const noPickup = aiOf('noPickup');
  const outOfArea = aiOf('outOfArea');
  const aiOther = aiOf('other');
  const staffCalled = apps.filter((f) => f.calledByStaff);
  const staffOfInterested = interested.filter((f) => f.calledByStaff);
  const staffNotYet = interested.filter((f) => !f.calledByStaff);
  const reached = staffCalled.filter((f) => f.logOk === true);
  const unreached = staffCalled.filter((f) => f.logOk !== true);
  const booked = reached.filter((f) => Boolean(f.appointmentAt));
  const notBooked = reached.filter((f) => !f.appointmentAt);
  const showed = booked.filter((f) => f.attendance === 'showed');
  const noShow = booked.filter((f) => f.attendance === 'no_show');
  const moved = booked.filter((f) => f.attendance === 'rescheduled');
  const pending = booked.filter((f) => f.attendance !== 'showed' && f.attendance !== 'no_show' && f.attendance !== 'rescheduled');
  const otherStaff = staffCalled.length - staffOfInterested.length;
  const row = (key: string, label: string, list: readonly RecruitAppFact[], tone: FunnelTone): FunnelRow => ({ key, label, value: list.length, tone, ids: idsOf(list) });

  return [
    {
      key: 'applied',
      label: 'กรอกมา',
      value: apps.length,
      rows: [
        row('aiCalled', 'AI โทรแล้ว', aiCalled, 'neutral'),
        row('staffOnly', 'ทีมโทรเอง', staffOnly, 'neutral'),
        row('aiQueued', 'รอ AI โทร', aiQueued, 'warn'),
        row('notCalled', 'ยังไม่โทร', notCalled, 'warn'),
      ],
      channels: channelsOf(apps),
      ids: idsOf(apps),
    },
    {
      key: 'ai',
      label: 'AI โทรแล้ว',
      value: aiCalled.length,
      rows: [
        row('yes', 'สนใจ', interested, 'success'),
        // เจ้าของ 8 ธ.ค. 2569 Choice "แยกทั้ง 2 หน้า" — แยกเหมือนหน้าภาพรวม (`recruitIntakeFlow` AI_ROWS) รู้ว่ารับแต่วางเท่าไหร่
        row('noPickup', 'ไม่รับสาย', noPickup.filter((f) => f.aiAnswer !== 'picked_silent'), 'neutral'),
        row('silent', 'รับแล้ววาง', noPickup.filter((f) => f.aiAnswer === 'picked_silent'), 'neutral'),
        row('no', 'ไม่สนใจ · ไม่ใช่เจ้าตัว', no, 'neutral'),
        row('outOfArea', 'คนละพื้นที่', outOfArea, 'neutral'),
        row('other', 'คุยแล้วสรุปไม่ได้', aiOther, 'neutral'),
      ],
      channels: channelsOf(aiCalled),
      ids: idsOf(aiCalled),
    },
    {
      key: 'interested',
      label: 'สนใจ',
      value: interested.length,
      rows: [row('staffCalled', 'คนโทรต่อแล้ว', staffOfInterested, 'success'), row('staffNotYet', 'ยังไม่มีคนโทรต่อ', staffNotYet, 'warn')],
      channels: channelsOf(interested),
      ids: idsOf(interested),
    },
    {
      key: 'staff',
      label: 'คนโทรต่อ',
      value: staffCalled.length,
      from: `สนใจ ${NUM.format(staffOfInterested.length)} + กลุ่มอื่น ${NUM.format(otherStaff)}`,
      rows: [row('reached', 'ติดต่อได้', reached, 'success'), row('unreached', 'ติดต่อไม่ได้', unreached, 'danger')],
      channels: channelsOf(staffCalled),
      ids: idsOf(staffCalled),
    },
    {
      key: 'reached',
      label: 'ติดต่อได้',
      value: reached.length,
      rows: [row('booked', 'นัดได้', booked, 'success'), row('notBooked', 'นัดไม่ได้', notBooked, 'danger')],
      channels: channelsOf(reached),
      ids: idsOf(reached),
    },
    {
      key: 'booked',
      label: 'นัดได้',
      value: booked.length,
      rows: [
        row('showed', 'มา', showed, 'success'),
        row('noShow', 'ไม่มา', noShow, 'danger'),
        ...(moved.length > 0 ? [row('moved', 'เลื่อนนัด', moved, 'neutral')] : []),
        row('pending', 'รอผล', pending, 'warn'),
      ],
      channels: channelsOf(booked),
      ids: idsOf(booked),
    },
  ];
}

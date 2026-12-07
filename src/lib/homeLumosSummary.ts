/**
 * ═══ สรุปแบบบอท Lumos บนหน้าหลัก (เจ้าของ 7 ต.ค. 2569) ═══
 * เจ้าของส่งรูปบอท "MILO / LUMOS · สะสมเดือนนี้" แล้วสั่ง *"หน้าหลักทำให้มันตอบได้แบบรูปบอทที่ส่งให้"*
 * Choice: *"ฉันแค่อยากให้มันบอกได้แบบที่บอทสรุปมาให้"* · ช่วง = ปฏิทินบนหน้าหลัก · ส่วน = งานติดตาม + งานรับสมัคร + งานเก่า
 *
 * งานติดตาม (เจ้าของ: *"แล้วคนอะ บอกแล้วไงต้องรู้ทั้งคนและ Ai"*) = **ทุกรายชื่อของการ์ด แยก AI โทร / คนโทร** · วัน = วันนัดโทร
 *   ⇒ AI + คน = กล่อง "ทั้งหมด" ของการ์ดพอดี (หน่วยเดียวกัน)
 *   AI: ผลจากคิว Lumos — completed = มีผล · failed = ล้มเหลว · cancelled/ยกเลิกสาย = ยกเลิก · ที่เหลือ = รอ
 *   คน: ผลที่คนลง — ติดต่อไม่ได้ (no_answer) = ล้มเหลว · ผลอื่น = มีผล · ไม่มีผลแต่ยกเลิก = ยกเลิก · ที่เหลือ = รอ
 *   มีผล แตกเป็น ไป / ไม่ไป / ขอเลื่อน / สรุปไม่ได้ (เจ้าของ "แตกเลย") ด้วยหมวดของหน้าติดตาม (`categorizeFollowRows`)
 *   — มีผลแต่สายถูกยกเลิกทีหลัง = ยกเลิก · มีผลแต่หน้าติดตามนับไม่รับสาย = ล้มเหลว (ลาป่วยที่หน้าติดตามนับสรุปไม่ได้ = คงเดิม · เจ้าของ Choice)
 * งานรับสมัคร = นับ "งานที่ส่งให้ AI" จากคิว (`lumos_dispatch_queue`) แบบที่บอทนับ
 *   งานรับสมัคร = คิว interview · วัน = วันที่เข้าคิว
 *   งานเก่า = คิว interview ที่เข้าก่อนช่วงนี้และยังรออยู่
 * ช่อง: มีผล (completed) · รอ (pending/delivered/อื่น ๆ) · ล้มเหลว (failed) · ยกเลิก (cancelled) ⇒ รวมทุกช่อง = ทั้งหมดเสมอ
 * (บอทไม่มีช่องยกเลิก — ของเราแยกให้เห็น เลขจะได้บวกกันลง)
 */
export type LumosBucket = { total: number; done: number; waiting: number; failed: number; cancelled: number };

export type HomeLumosSummaryResponse = {
  generated_at: string;
  from: string | null;
  to: string | null;
  bu: string | null;
  follow: { ai: FollowBucket; staff: FollowBucket } | null;
  /** แยก BU × เรื่อง × ใครโทร × ผล (ติดตาม) */
  followByBu?: FollowBuCell[];
  /** ติดตามนับเป็นคน (29 ต.ค. 2569) — `buildFollowPersonCells` */
  followPeople?: FollowPersonCell[];
  /** ใบส่งคนแทน (เมนูส่งคนแทนของ iRecruit · 7 ธ.ค. 2569) — ทีมส่งคนแทนเท่านั้น · ผลของใบใช้กติกาผลรายคน */
  followSlips?: FollowPersonCell[];
  applicants: LumosBucket | null;
  /** ใบสมัครก่อนช่วงนี้ที่ยังรอ AI */
  backlog: number | null;
  error: string | null;
};

export const lumosBucketAddsUp = (b: LumosBucket) => b.done + b.waiting + b.failed + b.cancelled === b.total;

export const emptyLumosBucket = (): LumosBucket => ({ total: 0, done: 0, waiting: 0, failed: 0, cancelled: 0 });

export const sumLumosBuckets = (a: LumosBucket, b: LumosBucket): LumosBucket => ({
  total: a.total + b.total,
  done: a.done + b.done,
  waiting: a.waiting + b.waiting,
  failed: a.failed + b.failed,
  cancelled: a.cancelled + b.cancelled,
});

/** งานติดตาม — ช่องแยกกันขาด · รวมทุกช่อง = ทั้งหมด */
export type FollowBucket = {
  total: number;
  went: number;
  notWent: number;
  /** วันหยุด · ลางาน (14 ต.ค. 2569 · คนลงผล) — ไม่ปนกับไม่ไป */
  dayOff: number;
  leave: number;
  reschedule: number;
  unclear: number;
  waiting: number;
  failed: number;
  cancelled: number;
};
export const FOLLOW_BUCKET_KEYS = ['went', 'notWent', 'dayOff', 'leave', 'reschedule', 'unclear', 'waiting', 'failed', 'cancelled'] as const;
export type FollowBucketKey = (typeof FOLLOW_BUCKET_KEYS)[number];
/**
 * ช่องที่นับว่า "โทรแล้ว" — การ์ดผลโทร · ตาราง BU · ป๊อปกล่อง AI โทร/คนโทร ใช้ตัวเดียวกัน
 * (QA 10 ต.ค. 2569 ป๊อปกับการ์ดนับคนละแบบ · เจ้าของเลือก "นับทีละสายตามผลจริง")
 */
export const FOLLOW_CALLED_KEYS: readonly FollowBucketKey[] = ['went', 'notWent', 'dayOff', 'leave', 'reschedule', 'unclear', 'failed'];
/** ชุดเดียวกับ `FOLLOW_CALLED_KEYS` ตามลำดับแถวผลโทรบนหน้าหลัก (วันหยุด/ลางานต่อท้ายล้มเหลว · เจ้าของ 14 ต.ค. 2569) — เทสต์คุมว่าสมาชิกครบ */
export const FOLLOW_CALLED_DISPLAY_ORDER: readonly FollowBucketKey[] = ['went', 'notWent', 'reschedule', 'unclear', 'failed', 'dayOff', 'leave'];
export const emptyFollowBucket = (): FollowBucket => ({
  total: 0,
  went: 0,
  notWent: 0,
  dayOff: 0,
  leave: 0,
  reschedule: 0,
  unclear: 0,
  waiting: 0,
  failed: 0,
  cancelled: 0,
});
// `?? 0` — ช่องที่เพิ่มทีหลัง (วันหยุด/ลางาน 14 ต.ค. 2569) ยังไม่มีในคำตอบของ API รุ่นเก่าระหว่าง deploy = 0 ไม่ใช่ NaN
export const followBucketSum = (b: FollowBucket) => FOLLOW_BUCKET_KEYS.reduce((n, k) => n + (b[k] ?? 0), 0);
export const followBucketAddsUp = (b: FollowBucket) => followBucketSum(b) === b.total;
export const sumFollowBuckets = (a: FollowBucket, b: FollowBucket): FollowBucket => {
  const out = emptyFollowBucket();
  out.total = a.total + b.total;
  for (const k of FOLLOW_BUCKET_KEYS) out[k] = (a[k] ?? 0) + (b[k] ?? 0);
  return out;
};

/**
 * ช่องของสายที่ "มีผล" (ขั้นแรกตัดด้วยผลคิว/ผลที่คนลง) → แตกด้วยหมวดของหน้าติดตาม
 * `result` = ผลของหน้าติดตาม (`journeyResultOf`) — ไป / ไม่ไป / ขอเลื่อน / สรุปไม่ได้ / ไม่รับสาย / ยกเลิก / รอโทร
 */
export function doneBucketOf(result: string): FollowBucketKey {
  switch (result) {
    case 'agreed':
      return 'went';
    case 'lost':
      return 'notWent';
    case 'dayOff':
      return 'dayOff';
    case 'leave':
      return 'leave';
    case 'reschedule':
      return 'reschedule';
    case 'unreachable':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'unclear';
  }
}

/**
 * ═══ แยก BU (เจ้าของ 7 ต.ค. 2569) ═══
 * *"Bu แต่ละ Bu ใช้ไปเท่าไหร่ ใช้ไปกับเรื่องอะไร อย่างละเท่าไหร่ ผล … ยังไง Bu ไหนใช้คนเยอะ ใช้ Ai เยอะ"*
 * เซิร์ฟเวอร์ส่งช่องย่อย BU × เรื่อง (แท็บ) × ใครโทร × ผล · หน้าเลือกเรื่อง/ใครโทรแล้วรวมเอง ⇒ ทุกแถวบวกกันได้ยอดของการ์ดพอดี
 */
export type FollowTeamKey = 'main' | 'replacement';
export type FollowBuCell = { bu: string | null; team: FollowTeamKey; caller: 'ai' | 'manual'; bucket: FollowBucketKey; n: number };

/**
 * ผลรายคน (เจ้าของ 29 ต.ค. 2569 *"264 คือคนหรือสาย มันต้องบอกแบบนี้ กี่คน กี่สาย ไปกี่คน ไม่ไปกี่คน"*)
 * คน = เบอร์ 9 หลักท้าย + วันนัดโทร (เวลาไทย) — คนแทนโดนโทร 2–3 สายต่อวัน (16:00 วันก่อน · ก่อน 1 ชม. · ก่อน 15 นาที)
 * ผลของคน: ผลชี้ขาดก่อน (ไป › ไม่ไป › ลางาน › วันหยุด › ขอเลื่อน) · ไม่มี = ยังมีสายรอ → รอโทร · แล้วค่อยสรุปไม่ได้ › ไม่รับสาย
 * ไม่นับสายยกเลิก (ชุดเดียวกับการ์ด) ⇒ รวมทุกช่องของคน = จำนวนคน
 */
export type FollowPersonCell = { bu: string | null; team: FollowTeamKey; bucket: FollowBucketKey; n: number };
export const FOLLOW_PERSON_PRIORITY: readonly FollowBucketKey[] = ['went', 'notWent', 'leave', 'dayOff', 'reschedule', 'waiting', 'unclear', 'failed'];

export function followPersonBucket(keys: readonly FollowBucketKey[]): FollowBucketKey {
  return FOLLOW_PERSON_PRIORITY.find((k) => keys.includes(k)) ?? 'cancelled';
}

/** กุญแจของคน — ไม่มีเบอร์ = นับแยกทีละสาย (ไม่เดารวม) */
export function followPersonKey(phone: unknown, ymd: string, fallbackId: string): string {
  const p = String(phone ?? '').replace(/\D/g, '').slice(-9);
  return p ? `${p}|${ymd}` : `id:${fallbackId}`;
}

/** สายหนึ่งของคน (ไม่ยกเลิก) — ชื่อ/เบอร์/id/เวลานัดใช้กับรายชื่อ (ตัวนับไม่ใช้) */
export type FollowPersonCallRow = {
  key: string;
  bu: string | null;
  team: FollowTeamKey;
  bucket: FollowBucketKey;
  name?: string | null;
  phone?: string | null;
  id?: string;
  at?: string | null;
};

/**
 * คนหนึ่งในรายชื่อติดตามของช่วง (เจ้าของ 9 พ.ย. 2569 "ทำแผงติดตามให้กดเห็นชื่อด้วย")
 * `entryId` = สายล่าสุดของคน — ลิงก์เปิดคนนั้นที่หน้าติดตาม (`followPersonLink`)
 */
export type FollowPersonName = {
  bu: string | null;
  team: FollowTeamKey;
  bucket: FollowBucketKey;
  name: string | null;
  phone: string | null;
  calls: number;
  entryId: string;
};

/**
 * รวมสายเป็นคน — 🔴 ตัวตัดสินเดียวของ "ผลรายคน" ทั้งตัวนับ (`buildFollowPersonCells`) และรายชื่อ ⇒ กดเลขแล้วรายชื่อเท่าเลข
 * ใช้ BU/เรื่อง/ชื่อของสายแรกของคน
 */
export function groupFollowPeople(rows: readonly FollowPersonCallRow[]): FollowPersonName[] {
  const people = new Map<string, { first: FollowPersonCallRow; keys: FollowBucketKey[]; latest: FollowPersonCallRow }>();
  for (const r of rows) {
    const p = people.get(r.key);
    if (!p) {
      people.set(r.key, { first: r, keys: [r.bucket], latest: r });
      continue;
    }
    p.keys.push(r.bucket);
    if ((r.at ?? '') > (p.latest.at ?? '')) p.latest = r;
  }
  return [...people.values()].map((p) => ({
    bu: p.first.bu,
    team: p.first.team,
    bucket: followPersonBucket(p.keys),
    name: p.first.name ?? null,
    phone: p.first.phone ?? null,
    calls: p.keys.length,
    entryId: p.latest.id ?? '',
  }));
}

/** รวมคนตาม BU/เรื่อง/ผล — `rows` = สายที่ไม่ยกเลิก */
export function buildFollowPersonCells(rows: readonly FollowPersonCallRow[]): FollowPersonCell[] {
  const cells = new Map<string, FollowPersonCell>();
  for (const p of groupFollowPeople(rows)) {
    const ck = `${p.bu ?? ''}|${p.team}|${p.bucket}`;
    const c = cells.get(ck) ?? { bu: p.bu, team: p.team, bucket: p.bucket, n: 0 };
    c.n += 1;
    cells.set(ck, c);
  }
  return [...cells.values()];
}

/** `?summary=lumos&people=1` — รายชื่อคนติดตามของช่วง (โหลดตอนกดเท่านั้น · สิทธิ์เท่ารายชื่อของก้อนติดตาม) */
export type FollowPeopleResponse = { generated_at: string; from: string | null; to: string | null; people: FollowPersonName[]; error: string | null };

/** เปิดคนนั้นที่หน้าติดตาม — แท็บตามทีม · `?open=<สาย>` ค้นชื่อ + เปิดป๊อปแผนของเขา */
export const FOLLOW_OPEN_PARAM = 'open';
export const followPersonLink = (p: Pick<FollowPersonName, 'entryId' | 'team'>) =>
  `/follow?${p.team === 'replacement' ? 'view=replace&' : ''}${FOLLOW_OPEN_PARAM}=${encodeURIComponent(p.entryId)}`;
export type FollowBuRow = { bu: string | null; total: number; ai: number; staff: number; buckets: Record<FollowBucketKey, number> };

const emptyBuckets = (): Record<FollowBucketKey, number> =>
  Object.fromEntries(FOLLOW_BUCKET_KEYS.map((k) => [k, 0])) as Record<FollowBucketKey, number>;

export function followBuTable(
  cells: readonly FollowBuCell[],
  team: 'all' | FollowTeamKey,
  caller: 'all' | 'ai' | 'manual',
): { rows: FollowBuRow[]; total: FollowBuRow } {
  const byBu = new Map<string, FollowBuRow>();
  const total: FollowBuRow = { bu: null, total: 0, ai: 0, staff: 0, buckets: emptyBuckets() };
  for (const c of cells) {
    if (team !== 'all' && c.team !== team) continue;
    if (caller !== 'all' && c.caller !== caller) continue;
    const k = c.bu ?? '';
    const row = byBu.get(k) ?? { bu: c.bu, total: 0, ai: 0, staff: 0, buckets: emptyBuckets() };
    for (const r of [row, total]) {
      r.total += c.n;
      if (c.caller === 'ai') r.ai += c.n;
      else r.staff += c.n;
      r.buckets[c.bucket] += c.n;
    }
    byBu.set(k, row);
  }
  // มากไปน้อย · ไม่ระบุ BU ไว้ท้าย
  const rows = [...byBu.values()].sort((a, b) => (a.bu === null ? 1 : 0) - (b.bu === null ? 1 : 0) || b.total - a.total);
  return { rows, total };
}

/**
 * ผลโทรแบ่งก้อนละ BU (เจ้าของ 7 ต.ค. 2569 ดึก: *"Bu เอาไปรวมตรงผลเลย · Lbd Ai โทรเท่านี้ คนโทรเท่านี้ ไป ไม่ไป ฯลฯ
 * แยก Ai กับคน แยกเรื่อง · Lba เท่าไหร่ · Bu ไหนไม่มีก็ไม่ต้องโชว์"*)
 * ก้อน = BU ที่มีงาน (มากไปน้อย · ไม่ระบุไว้ท้าย) · แถว = เรื่อง × ใครโทร **ครบ 4 แถวเสมอ** (0 ก็ขึ้น) · รวมของก้อน = ผลรวมทุกแถว
 */
export type FollowBuBlockRow = { team: FollowTeamKey; caller: 'ai' | 'manual'; total: number; buckets: Record<FollowBucketKey, number> };
export type FollowBuBlock = { bu: string | null; sum: FollowBuRow; rows: FollowBuBlockRow[] };

export function followBuBlocks(cells: readonly FollowBuCell[]): FollowBuBlock[] {
  const { rows } = followBuTable(cells, 'all', 'all');
  return rows
    .filter((r) => r.total > 0)
    .map((sum) => {
      const mine = cells.filter((c) => (c.bu ?? null) === sum.bu);
      const out: FollowBuBlockRow[] = [];
      for (const team of ['main', 'replacement'] as const) {
        for (const caller of ['ai', 'manual'] as const) {
          const buckets = emptyBuckets();
          let total = 0;
          for (const c of mine) {
            if (c.team !== team || c.caller !== caller) continue;
            buckets[c.bucket] += c.n;
            total += c.n;
          }
          // ครบทุกเรื่อง × ใครโทรเสมอ แม้เป็น 0 (เจ้าของ "ทุกอย่างต้องรายงานเพื่อเปรียบเทียบระหว่างคนกับ Ai")
          out.push({ team, caller, total, buckets });
        }
      }
      return { bu: sum.bu, sum, rows: out };
    });
}

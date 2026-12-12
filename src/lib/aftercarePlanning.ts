import type { FollowEntry } from '@/lib/followApi';
import type { AftercarePerson } from '@/lib/aftercareApi';
import { phoneKey } from '@/lib/followDuplicateGuard';
import { buildAftercareRounds, presetOverdueSince, type AftercareRound } from '@/lib/aftercareRounds';
import { followRoundState, type FollowPlanningRound } from '@/lib/followPlanning';
import { effectiveCallOutcome } from '@/lib/followStaffCall';

/**
 * ═══ ปฏิทิน Planning ของหน้า "ดูแลหลังเริ่มงาน" (เจ้าของสั่ง 1 ก.ย. 2569) ═══
 *
 * > *"หน้าดูแลหลังเริ่มงาน ก็ขอเป็นภาพแบบ Planning ให้เห็นว่าแต่ละวัน
 * >  ต้องโทรหาใครอะไรยังไงบ้าง"*
 *
 * รูปเดียวกับปฏิทินหน้าติดตาม (แถว = คน · คอลัมน์ = วัน) แต่ **ช่องมีของสองชนิด**:
 *
 * 1. **รอบที่ครบกำหนด** (3/7/30 วันหลังเริ่มงาน) — คำนวณจาก `start_date`
 *    เป็นแค่ "วันที่ควรโทร" ยังไม่ใช่สายจริง
 * 2. **สายที่ตั้งไว้/โทรไปแล้วจริง** — รายการในหน้าติดตามที่ `topic` = ถามความเป็นอยู่ฯ
 *    และเบอร์ตรงกัน (โครง Follow เดิมทั้งชุด — หน้านี้ไม่มีระบบโทรของตัวเอง)
 *
 * 🔴 **สองอย่างนี้ห้ามปนกัน** — "ถึงกำหนดแล้ว" ไม่ได้แปลว่า "โทรแล้ว"
 * ถ้าวาดรวมเป็นก้อนเดียว จอจะบอกว่าทำแล้วทั้งที่ยังไม่มีใครโทร
 * ⚠️ ไม่รู้วันเริ่มงาน = ไม่มีรอบให้คำนวณ ⇒ **ไม่มีแถวในปฏิทิน** (จอต้องบอกแยกว่ามีกี่คน)
 */

export type AftercareCell = {
  /** รอบ preset ที่ครบกำหนดวันนั้น — `null` = วันนั้นไม่ใช่วันครบรอบ */
  round: AftercareRound | null;
  /** สายจริงของวันนั้น (เรียงตามเวลา) — ว่าง = ยังไม่มีใครตั้งสาย */
  calls: FollowPlanningRound[];
};

export type AftercareMonthRow = {
  person: AftercarePerson;
  rounds: AftercareRound[];
  /** YYYY-MM-DD → ช่อง (เฉพาะวันที่มีของ) */
  byDay: Map<string, AftercareCell>;
};

/** ตัวจัดรูประดับโมดูล (กติกา `new Intl.*` · 12 ต.ค. 2569 แก้คู่กับหน้าติดตาม — เดิมสร้างใหม่ทุกสาย) */
const BKK_HM = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
const BKK_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' });

const bangkokTime = (iso: string): string | null => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return BKK_HM.format(d);
};

const bangkokYmd = (iso: string): string | null => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return BKK_YMD.format(d);
};

/**
 * แถวของปฏิทินดูแลหลังเริ่มงานในเดือนนั้น
 *
 * `calls` = รายการติดตามที่หัวข้อเป็นการถามความเป็นอยู่ (หน้าเรียกกรองมาให้แล้ว)
 * — จับคู่กับคนด้วย **เลข 9 ตัวท้ายของเบอร์** เหมือนที่ระบบใช้จับกลุ่มทุกที่
 */
export function buildAftercareMonthRows(
  people: readonly AftercarePerson[],
  calls: readonly FollowEntry[],
  month: string,
  now: Date = new Date(),
): AftercareMonthRow[] {
  const callsByPhone = new Map<string, FollowEntry[]>();
  for (const c of calls) {
    const key = phoneKey(c.recipient_phone);
    if (!key) continue;
    const list = callsByPhone.get(key);
    if (list) list.push(c);
    else callsByPhone.set(key, [c]);
  }

  const out: AftercareMonthRow[] = [];
  for (const person of people) {
    /**
     * 🔴 QA 17 ต.ค. 2569: คนที่มีสายจริงแล้ว (ไม่นับที่ยกเลิก) = ใช้แผนจริง ไม่วาดรอบ preset ซ้อน
     * เดิมวาด "ครบ 3/7 วัน · เลยกำหนด · ยังไม่ได้ตั้งสาย" ให้ 11 คนที่ตั้งสายไว้แล้ว ขณะที่การ์ดบนหัวนับ "เลยรอบ 1 คน"
     * — กติกาเดียวกับการ์ด (`realPlanOf` ใน AftercarePage: มีแผนจริงใช้แผนจริง ไม่มีค่อยถอยไป preset)
     */
    const personKey = phoneKey(person.phone_e164);
    const hasRealPlan = Boolean(personKey && (callsByPhone.get(personKey) ?? []).some((c) => !c.cancelled));
    const rounds = hasRealPlan ? [] : buildAftercareRounds(person.start_date, now);
    const byDay = new Map<string, AftercareCell>();
    const touch = (ymd: string): AftercareCell => {
      const cur = byDay.get(ymd) ?? { round: null, calls: [] };
      byDay.set(ymd, cur);
      return cur;
    };

    for (const r of rounds) {
      if (r.date.slice(0, 7) !== month) continue;
      touch(r.date).round = r;
    }
    /**
     * รอบที่เลยกำหนดตั้งแต่เดือนก่อนและยังไม่ได้ตั้งสาย — ยกมาไว้ช่องวันนี้ (QA 5 ธ.ค. 2569: การ์ดบอก "เลยรอบ 11 คน"
     * แต่ปฏิทินเดือนนี้ขึ้น "ไม่มีใครถึงกำหนดโทร" เพราะรอบของคนเหล่านี้อยู่เดือน ต.ค.) · ยกเฉพาะรอบล่าสุดของคน ไม่วาดซ้อน
     */
    const todayYmd = bangkokYmd(now.toISOString());
    if (todayYmd && todayYmd.slice(0, 7) === month) {
      const carried = [...rounds].filter((r) => r.overdue && r.date.slice(0, 7) < month).pop();
      if (carried && !byDay.get(todayYmd)?.round) touch(todayYmd).round = carried;
    }

    const key = phoneKey(person.phone_e164);
    for (const entry of key ? (callsByPhone.get(key) ?? []) : []) {
      if (!entry.scheduled_at) continue;
      const ymd = bangkokYmd(entry.scheduled_at);
      if (!ymd || ymd.slice(0, 7) !== month) continue;
      touch(ymd).calls.push({
        entry,
        state: followRoundState(entry, now),
        time: bangkokTime(entry.scheduled_at),
        ymd,
      });
    }

    // เดือนนี้ไม่มีทั้งรอบและสาย = ไม่ต้องมีแถว (ปฏิทินคือ "เดือนนี้ต้องโทรใครวันไหน")
    if (byDay.size === 0) continue;
    for (const cell of byDay.values()) {
      cell.calls.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
    }
    out.push({ person, rounds, byDay });
  }

  // คนที่มีของเร็วที่สุดในเดือนอยู่บน — คนที่ต้องโทรก่อนควรอยู่ต้นตาราง
  const firstDay = (r: AftercareMonthRow): string => [...r.byDay.keys()].sort()[0] ?? '9999-12-31';
  return out.sort((a, b) => firstDay(a).localeCompare(firstDay(b)));
}

/**
 * คนที่ยังไม่รู้วันเริ่มงาน **และยังไม่มีสายจริง** — ขึ้นปฏิทินไม่ได้ ต้องบอกแยกว่าค้างอยู่กี่คน
 * 🔴 QA 17 ต.ค. 2569: เดิมนับคนที่ตั้งสายไว้แล้วด้วย ⇒ ปฏิทินบอก 1 คน การ์ดบนหัวบอก 0 · ส่ง `calls` = นิยามเดียวกับการ์ด
 */
export function aftercareMissingStartDate(
  people: readonly AftercarePerson[],
  calls: readonly FollowEntry[] = [],
): AftercarePerson[] {
  const planned = new Set(
    calls.filter((c) => !c.cancelled).map((c) => phoneKey(c.recipient_phone)).filter(Boolean),
  );
  return people.filter((p) => !p.start_date && !p.closed_at && !planned.has(phoneKey(p.phone_e164)));
}

/**
 * ═══ แผนจริงของคนหนึ่งคน (Journey ข้อ 14-15 · 3 ต.ค. 2569) ═══
 *
 * เจ้าของ: หน้าดูแลหลังเริ่มงานต้องใช้ **รอบที่ตั้งไว้ตอนกดย้าย** (การ์ดติดตามครบ)
 * ไม่ใช่คิดใหม่จากวันเริ่มงาน — เดิมคนที่ย้ายมาพร้อมรอบแล้วยังขึ้น "ตั้งรอบโทรไม่ได้"
 * เพราะวันเริ่มงานว่าง ทั้งที่สายรออยู่ในหน้าติดตามแล้ว (เลขสองหน้าไม่ตรงกัน)
 *
 * มีแผนจริง = ใช้แผนจริงเป็นหลัก · ไม่มี = ถอยไปรอบ preset จากวันเริ่มงานเหมือนเดิม
 */
export type AftercareRealPlan = {
  /** สายที่ไม่ถูกยกเลิก เรียงตามเวลานัด */
  calls: FollowEntry[];
  /** นัดข้างหน้าที่ใกล้สุด — null = ไม่มีนัดเหลือ */
  next: FollowEntry | null;
  /** เลยเวลานัดแล้วยังไม่มีผลและยังไม่ปิด */
  overdue: number;
  /** เวลานัดของสายแรกที่เลย (ตัวเตือนใช้นับ "ค้างเกิน 2 วัน") · null = ไม่มีสายเลย */
  overdueSince: string | null;
  /** มีผลโทรหรือปิดงานแล้ว */
  done: number;
};

/** แผนจริงจับคู่คนด้วยเบอร์ 9 ตัวท้าย (คีย์เดียวกับการจับกลุ่มทุกที่) — คีย์ของ Map = phoneKey */
export function buildAftercareRealPlans(
  calls: readonly FollowEntry[],
  now: Date = new Date(),
): Map<string, AftercareRealPlan> {
  const byPhone = new Map<string, FollowEntry[]>();
  for (const c of calls) {
    if (c.cancelled) continue;
    const key = phoneKey(c.recipient_phone);
    if (!key) continue;
    const list = byPhone.get(key);
    if (list) list.push(c);
    else byPhone.set(key, [c]);
  }
  const out = new Map<string, AftercareRealPlan>();
  for (const [key, list] of byPhone) {
    list.sort((a, b) => String(a.scheduled_at ?? '').localeCompare(String(b.scheduled_at ?? '')));
    let next: FollowEntry | null = null;
    let overdue = 0;
    let overdueSince: string | null = null;
    let done = 0;
    for (const e of list) {
      /* "มีผลแล้ว" นิยามเดียวกับหน้าติดตาม — ผลที่คนลงเองทับผลคิว */
      if (e.completed_at || effectiveCallOutcome(e)) {
        done += 1;
        continue;
      }
      const t = e.scheduled_at ? new Date(e.scheduled_at).getTime() : Number.NaN;
      if (!Number.isNaN(t) && t < now.getTime()) {
        overdue += 1;
        overdueSince ??= e.scheduled_at ?? null;
      } else if (!next) next = e;
    }
    out.set(key, { calls: list, next, overdue, overdueSince, done });
  }
  return out;
}

/** บรรทัดสรุปใต้ชื่อเมื่อมีแผนจริง — คู่กับ `aftercareRoundsSummary` ของรอบ preset */
export function aftercareRealPlanSummary(plan: AftercareRealPlan): string {
  const n = (v: number) => v.toLocaleString('th-TH');
  const parts = [`ตั้งรอบไว้ ${n(plan.calls.length)} สาย`];
  if (plan.done > 0) parts.push(`มีผลแล้ว ${n(plan.done)}`);
  if (plan.overdue > 0) parts.push(`เลยกำหนด ${n(plan.overdue)}`);
  return parts.join(' · ');
}

/**
 * คนที่ "เลยรอบโทร" — นิยามเดียวของหน้าดูแลหลังเริ่มงาน (การ์ดบนหัว) และหน้าหลัก "งานที่ต้องตาม" (QA 12 ธ.ค. 2569 ข้อ 23)
 * มีแผนจริง (ตั้งสายตอนกดย้าย) = แผนนั้นมีสายเลยกำหนด · ไม่มีแผน = รอบ 3/7/30 วันที่เลยแล้วยังไม่มีผลโทร (`presetOverdueSince`)
 * นับเฉพาะคนที่ยังเปิดอยู่ (ไม่ปิดดูแล)
 */
export function aftercareOverduePeople(
  people: readonly AftercarePerson[],
  plans: ReadonlyMap<string, AftercareRealPlan>,
  now: Date = new Date(),
): AftercarePerson[] {
  return people.filter((p) => {
    if (p.closed_at) return false;
    const key = phoneKey(p.phone_e164);
    const plan = key ? (plans.get(key) ?? null) : null;
    if (plan) return plan.overdue > 0;
    return presetOverdueSince(p.start_date, p.last_contact?.created_at, now) !== null;
  });
}

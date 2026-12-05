/**
 * ═══ ดูแลหลังเริ่มงาน: เลยรอบที่ควรโทร → เตือน (QA 5 ธ.ค. 2569 ข้อ 38) ═══
 * เจ้าของ Choice "เตือนคนดูแล ค้างเกิน 2 วันเตือนหัวหน้า BU" — เดิมการ์ดขึ้น "เลยรอบ 11 คน" แต่ไม่มีใครถูกเตือน
 *
 * - เลยรอบ = นิยามเดียวกับการ์ดหน้าดูแล: มีแผนจริง (สายติดตามหัวข้อดูแล) = สายที่เลยเวลาแล้วยังไม่มีผล/ไม่ปิด
 *   · ไม่มีแผนจริง = รอบ 3/7/30 วันที่ผ่านแล้วและยังไม่ลงผลตั้งแต่วันรอบนั้น (`presetOverdueSince`)
 * - คนดูแล = คนเพิ่มแผนติดตามเดิม · เพิ่มเอง = คนย้ายเข้าหน้าดูแล (ตัวเดียวกับ "เจ้าของงาน" บนหน้า)
 * - ค้างเกิน 2 วัน หรือไม่รู้ว่าใครดูแล = เตือนหัวหน้า BU (Supervisor ของ BU ไซต์นั้น · ไม่มีไซต์ = BU ของคนดูแล)
 *   หา BU ไม่ได้ หรือ BU นั้นไม่มี Supervisor = เตือน Admin (ไม่มีคนรับ = ส่งขึ้นไปอีกชั้น)
 * - วันละครั้งต่อคน (dedupe ตามวัน) ตั้งแต่ 08:00 เวลาไทย · เขียนแค่ตารางแจ้งเตือน · ล้มแล้วกลืน
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { notifyRoles, notifyUsers } from './appNotifications.js';
import { logError, logInfo } from './logger.js';
import { aftercareBuSql } from './homeBuSql.js';
import { normalizeTrendBu } from '../../src/lib/trends/bu.js';
import { AFTERCARE_TOPIC, presetOverdueSince } from '../../src/lib/aftercareRounds.js';
import { bangkokDayHour, isReminderDue } from './appointmentResultReminder.js';

const PEOPLE = tableInAppSchema('aftercare_people');
const FOLLOW = tableInAppSchema('follow_entries');
const CONTACTS = tableInAppSchema('aftercare_contacts');
const QUEUE = tableInAppSchema('lumos_dispatch_queue');
const USERS = tableInAppSchema('users');

export const ESCALATE_AFTER_DAYS = 2;

const LAST9 = (col: string) => `right(regexp_replace(coalesce(${col}, ''), '[^0-9]', '', 'g'), 9)`;

/** คนที่ยังดูแลอยู่ + ข้อมูลพอคิด "เลยรอบ" · $1 = หัวข้อสายดูแล */
export function aftercareOverdueSql(): string {
  return `
  select a.phone_e164, ${aftercareBuSql('a')} as bu, a.start_date::text as start_date,
         coalesce(f0.created_by, a.moved_by)::text as owner_id,
         nullif(btrim(ou.department_code), '') as owner_bu,
         (select max(c.created_at) from ${CONTACTS} c where c.phone_e164 = a.phone_e164) as last_contact_at,
         exists (select 1 from ${FOLLOW} f
                  where f.topic = $1 and f.cancelled_at is null and ${LAST9('f.recipient_phone')} = ${LAST9('a.phone_e164')}) as has_plan,
         (select min(f.scheduled_at) from ${FOLLOW} f
            left join ${QUEUE} q on q.channel = 'reminder' and q.job_ref = 'follow' and q.person_ref = 'follow-' || f.id::text
           where f.topic = $1 and f.cancelled_at is null and ${LAST9('f.recipient_phone')} = ${LAST9('a.phone_e164')}
             and f.completed_at is null and f.scheduled_at < now()
             and coalesce(btrim(f.staff_call_outcome), '') = ''
             and coalesce(btrim(coalesce(q.last_outcome, q.result->>'outcome')), '') = '') as plan_overdue_since
    from ${PEOPLE} a
    left join ${FOLLOW} f0 on f0.id = a.from_follow_id
    left join ${USERS} ou on ou.id = coalesce(f0.created_by, a.moved_by)
   where a.closed_at is null`;
}

export type AftercareOverdueRow = {
  phone_e164: string;
  bu: string | null;
  start_date: string | null;
  owner_id: string | null;
  /** BU ของคนดูแล — ใช้เมื่อคนนี้ไม่มีรหัสไซต์ (วัด 5 ธ.ค. 2569: ไม่มีไซต์ 11 จาก 11 คน) */
  owner_bu?: string | null;
  last_contact_at: string | Date | null;
  has_plan: boolean;
  plan_overdue_since: string | Date | null;
};

const iso = (v: string | Date | null): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

/** เลยรอบตั้งแต่วันไหน (`YYYY-MM-DD` เวลาไทย) · null = ไม่เลย */
export function overdueSinceOf(r: AftercareOverdueRow, now: Date): string | null {
  if (r.has_plan) {
    const at = iso(r.plan_overdue_since);
    return at ? new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }) : null;
  }
  return presetOverdueSince(r.start_date, iso(r.last_contact_at), now);
}

const daysBetween = (fromYmd: string, toYmd: string) => Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000);

/** แยกว่าใครต้องถูกเตือน — คนดูแล (ทุกคนที่เลยรอบ) · BU (ค้างเกิน 2 วัน หรือไม่มีคนดูแล) */
export function planAftercareReminders(
  rows: readonly AftercareOverdueRow[],
  now: Date,
): { byOwner: Map<string, number>; byBu: Map<string, number>; overdue: number; noBu: number } {
  const today = bangkokDayHour(now).day;
  const byOwner = new Map<string, number>();
  const byBu = new Map<string, number>();
  let overdue = 0;
  let noBu = 0;
  for (const r of rows) {
    const since = overdueSinceOf(r, now);
    if (!since) continue;
    overdue += 1;
    if (r.owner_id) byOwner.set(r.owner_id, (byOwner.get(r.owner_id) ?? 0) + 1);
    if (!r.owner_id || daysBetween(since, today) > ESCALATE_AFTER_DAYS) {
      const bu = normalizeTrendBu(r.bu ?? '') ?? normalizeTrendBu(r.owner_bu ?? '') ?? null;
      if (bu) byBu.set(bu, (byBu.get(bu) ?? 0) + 1);
      else noBu += 1;
    }
  }
  return { byOwner, byBu, overdue, noBu };
}

export async function runAftercareReminderOnce(now: Date = new Date()): Promise<{ overdue: number; owners: number; bus: number; noBu: number }> {
  const { rows } = await dbQuery<AftercareOverdueRow>(aftercareOverdueSql(), [AFTERCARE_TOPIC]);
  const { byOwner, byBu, overdue, noBu } = planAftercareReminders(rows, now);
  const { day } = bangkokDayHour(now);
  const th = (n: number) => n.toLocaleString('th-TH');
  for (const [ownerId, n] of byOwner) {
    await notifyUsers([ownerId], {
      type: 'aftercare_overdue',
      title: `ดูแลหลังเริ่มงาน เลยรอบที่ควรโทร ${th(n)} คน`,
      body: 'ยังไม่ลงผลการโทรดูแล',
      link: '/aftercare',
      dedupeKey: `aftercare-overdue:${day}`,
    });
  }
  let noHead = noBu;
  if (byBu.size > 0) {
    const { rows: sups } = await dbQuery<{ id: string; department_code: string | null; extra_department_codes: string[] | null }>(
      `select id::text as id, department_code, extra_department_codes from ${USERS} where role = 'supervisor' and is_active = true`,
    );
    for (const [bu, n] of byBu) {
      const heads = sups
        .filter((u) => [u.department_code, ...(u.extra_department_codes ?? [])].some((c) => c && (normalizeTrendBu(c) ?? c) === bu))
        .map((u) => u.id);
      if (heads.length === 0) {
        noHead += n;
        continue;
      }
      await notifyUsers(heads, {
        type: 'aftercare_overdue_bu',
        title: `ดูแลหลังเริ่มงาน ${bu} ค้างโทรเกิน ${ESCALATE_AFTER_DAYS} วัน ${th(n)} คน`,
        body: 'คนดูแลยังไม่ลงผล',
        link: '/aftercare',
        dedupeKey: `aftercare-overdue-bu:${bu}:${day}`,
      });
    }
  }
  if (noHead > 0) {
    await notifyRoles(['admin'], {
      type: 'aftercare_overdue_bu',
      title: `ดูแลหลังเริ่มงาน ค้างโทรไม่มีหัวหน้ารับ ${th(noHead)} คน`,
      body: 'หา BU หรือหัวหน้า BU ของคนนี้ไม่ได้',
      link: '/aftercare',
      dedupeKey: `aftercare-overdue-admin:${day}`,
    });
  }
  return { overdue, owners: byOwner.size, bus: byBu.size, noBu: noHead };
}

let running = false;
let lastRunDay: string | null = null;
const CHECK_EVERY_MS = 30 * 60_000;

/** เซิร์ฟเวอร์จริงเท่านั้น · ปิดด้วย AFTERCARE_REMINDER_ENABLED=false */
export function startAftercareReminderWorker(production: boolean): boolean {
  if ((process.env.AFTERCARE_REMINDER_ENABLED || '').trim().toLowerCase() === 'false' || !production) return false;
  if (running) return true;
  running = true;
  void (async () => {
    for (;;) {
      const now = new Date();
      if (isReminderDue(now, lastRunDay)) {
        try {
          const out = await runAftercareReminderOnce(now);
          lastRunDay = bangkokDayHour(now).day;
          logInfo('aftercareReminder.sent', out);
        } catch (e) {
          logError('aftercareReminder', e);
        }
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, CHECK_EVERY_MS);
        t.unref?.();
      });
    }
  })();
  return true;
}

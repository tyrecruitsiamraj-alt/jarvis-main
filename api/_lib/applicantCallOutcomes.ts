import { dbQuery, dbTransaction, isPgUndefinedTable } from './postgres.js';
import { toE164Thai } from './thaiPhone.js';
import { tableInAppSchema } from './schema.js';
import { LATEST_AI_RESULT_LATERAL } from './applicantOverviewSql.js';
import { INTEREST_VOCAB, classifyCallMicro, type CallMicroOutcome } from '../../src/lib/callMicroOutcome.js';
import { GREETING_JOB_REF, parseGreetingAnswers, type GreetingHeard } from '../../src/lib/greetingCall.js';

/**
 * ผลโทรล่าสุดของ "หลายเบอร์" ในคิวรีเดียว — ใช้ทำแท็บ "รายชื่อที่สนใจ" ของกล่องงาน
 * (เจ้าของเคาะ 13 ส.ค. 2569: ที่สนใจ = คนที่ตอบสนใจ **ตอนโทร** ไม่ใช่สถานะใบสมัคร)
 *
 * ⚠️ **คีย์คือเบอร์ E.164 ไม่ใช่ id** — คนคนเดียวมีหลายรหัสตามต้นทาง (ใบสมัคร / บอร์ด /
 * iRecruit) แต่เบอร์ที่ดังมีเบอร์เดียว · กติกาเดียวกับล็อก "รับไปโทรเอง"
 *
 * ⚠️ **ต้องรวมสองแหล่ง**: ผลจาก AI (คิว Lumos) กับผลที่ **คน** บันทึกหลังโทรเอง
 * (candidate_call_holds) — ดูแค่แหล่งเดียวจะตกหล่นครึ่งหนึ่งของงานจริง
 * และอ่าน outcome ของคิวด้วย `coalesce(last_outcome, result->>'outcome')` เสมอ
 * (ผลที่คนบันทึกเขียนแค่ last_outcome · ตอนตั้งโทรซ้ำระบบล้าง result ทิ้ง)
 */

/** `by` = ผลนี้มาจาก AI (คิว Lumos) หรือคน (บันทึกผลหลังโทรเอง) — การ์ดใบขอบอก "ล่าสุด AI/คนโทร" (เจ้าของ 11 พ.ย. 2569) */
export type ApplicantCallOutcome = { outcome: string | null; at: string | null; by: 'ai' | 'staff' };

/** ชื่อคีย์เบอร์ใน payload ต่างกันตามช่อง — ชุดเดียวกับ PAYLOAD_PHONE_KEYS ใน lumosDispatch */
const QUEUE_PHONE_EXPR = `coalesce(payload->>'recipient_phone', payload->>'phone')`;

type AiOutcomeRow = { phone: string; outcome: string | null; at: string };
/** byPhones=false = ทุกเบอร์ เอาแถวล่าสุดต่อเบอร์ (ผลเท่ากับดึงทุกแถวแล้วเลือกล่าสุดด้วย `take`) */
const aiOutcomeSql = (byPhones: boolean) => `select ${byPhones ? '' : `distinct on (${QUEUE_PHONE_EXPR}) `}${QUEUE_PHONE_EXPR} as phone,
          coalesce(last_outcome, result->>'outcome') as outcome,
          updated_at as at
     from lumos_dispatch_queue
    where ${byPhones ? `${QUEUE_PHONE_EXPR} = any($1::text[]) and ` : ''}coalesce(last_outcome, result->>'outcome') is not null${
      byPhones ? '' : `\n    order by ${QUEUE_PHONE_EXPR}, updated_at desc`
    }`;
let aiOutcomeSnapshot: { at: number; map: Map<string, AiOutcomeRow> } | null = null;

export async function loadLatestCallOutcomeByPhone(
  phones: Array<string | null | undefined>,
): Promise<Map<string, ApplicantCallOutcome>> {
  const keys = [...new Set(phones.map((p) => toE164Thai(p || '')).filter((p): p is string => !!p))];
  const out = new Map<string, ApplicantCallOutcome>();
  if (keys.length === 0) return out;

  const take = (phone: string, outcome: string | null, at: string | null, by: 'ai' | 'staff') => {
    if (!outcome || !at) return;
    const prev = out.get(phone);
    // ผลล่าสุดชนะ — เทียบเวลาเสมอ ไม่ใช่ "แหล่งไหนมาก่อน" (คนกับ AI ส่งไม้ต่อกันได้)
    if (!prev || !prev.at || at > prev.at) out.set(phone, { outcome, at, by });
  };

  // ฝั่ง AI — คิว Lumos (มีชุดเตรียมล่วงหน้าอายุ < 90 วิ = ใช้ชุดนั้น · ผลฝั่งนี้มาจาก Lumos อย่างเดียว)
  try {
    const snap = aiOutcomeSnapshot;
    if (snap && Date.now() - snap.at < AI_ANSWER_SNAPSHOT_MAX_AGE_MS) {
      for (const k of keys) {
        const hit = snap.map.get(k);
        if (hit) take(k, hit.outcome, hit.at, 'ai');
      }
    } else {
      const { rows } = await dbQuery<AiOutcomeRow>(aiOutcomeSql(true), [keys]);
      for (const r of rows) take(r.phone, r.outcome, r.at, 'ai');
    }
  } catch (e) {
    // ตารางยังไม่ migrate = ไม่มีผลจาก AI ให้แสดง ไม่ใช่เหตุให้ทั้งลิสต์พัง
    if (!isPgUndefinedTable(e)) throw e;
  }

  // ฝั่งคน — ผลที่บันทึกหลังโทรเอง
  try {
    const { rows } = await dbQuery<{ phone: string; outcome: string | null; at: string }>(
      // ⚠️ ตารางนี้ไม่มีคอลัมน์ "เวลาที่บันทึกผล" แยกต่างหาก — `updated_at` ขยับตอนบันทึกผล
      // จึงเป็นตัวแทนที่ใกล้ที่สุด (ถอยไป held_at ถ้าค่าเพี้ยน)
      `select phone_e164 as phone, result_outcome as outcome,
              coalesce(updated_at, released_at, held_at) as at
         from candidate_call_holds
        where phone_e164 = any($1::text[]) and result_outcome is not null`,
      [keys],
    );
    for (const r of rows) take(r.phone, r.outcome, r.at, 'staff');
  } catch (e) {
    if (!isPgUndefinedTable(e)) throw e;
  }

  return out;
}

/**
 * ═══ สถานะสายล่าสุดของ "หลายเบอร์" (21 ก.ย. 2569) ═══
 *
 * เจ้าของสั่งให้แท็บ "รายชื่อ" ในกล่องงาน *"บอกสถานะว่า กำลังโทร โทรแล้ว หรืออะไรต่าง ๆ
 * รายงานแบบหน้าการติดตาม"*
 *
 * ต่างจาก `loadLatestCallOutcomeByPhone` ตรงที่ตัวนั้นเอาเฉพาะแถวที่ **มีผลแล้ว**
 * ⇒ คนที่ยังอยู่ในคิว/AI เพิ่งรับไปโทร จะไม่มีอะไรบอกเลย ซึ่งคือช่องที่เจ้าของทัก
 *
 * ⚠️ คีย์เป็นเบอร์ E.164 เหมือนกัน · แถวล่าสุดของเบอร์นั้นชนะ (เทียบ `updated_at`)
 */
export type ApplicantCallState = {
  status: string | null;
  at: string | null;
  /** 14 ต.ค. 2569 — ป้าย "รอ AI โทร" บอกครบ: ครั้งที่ (รวมรอบที่รออยู่) · เวลาโทรซ้ำ · ธงโทรซ้ำ · ผลรอบก่อน */
  attempts?: number | null;
  nextAt?: string | null;
  followup?: string | null;
  lastOutcome?: string | null;
  pushState?: string | null;
  importStatus?: string | null;
  /** เวลาที่ส่งรอบล่าสุดถึง Lumos — รอบแรกเงียบเกิน 30 นาที = ป้ายแดง (14 ต.ค. 2569) */
  sentAt?: string | null;
  /**
   * คิวก่อนหน้า (3 พ.ย. 2569 เจ้าของ "บอกไปเลยว่าส่งกี่โมง คิวก่อนหน้าเท่าไหร่") — สาย AI สรรหาที่ส่งถึง Lumos ก่อนสายนี้แล้วยังไม่มีผล
   * Lumos ไม่บอกเวลาโทร ⇒ บอกแค่สิ่งที่รู้แน่ · null = ไม่ใช่สายที่รอสายแรก
   */
  queueAhead?: number | null;
};

export async function loadLatestCallStateByPhone(
  phones: Array<string | null | undefined>,
): Promise<Map<string, ApplicantCallState>> {
  const keys = [...new Set(phones.map((p) => toE164Thai(p || '')).filter((p): p is string => !!p))];
  const out = new Map<string, ApplicantCallState>();
  if (keys.length === 0) return out;

  try {
    const { rows } = await dbQuery<{
      phone: string;
      status: string | null;
      at: string;
      attempts: number | null;
      next_at: string | null;
      followup: string | null;
      last_outcome: string | null;
      push_state: string | null;
      import_status: string | null;
      sent_at: string | null;
    }>(
      `select distinct on (${QUEUE_PHONE_EXPR})
              ${QUEUE_PHONE_EXPR} as phone, status, updated_at as at,
              attempt_count as attempts, next_attempt_at as next_at, followup_state as followup, last_outcome,
              push_state, lumos_import_status as import_status, push_started_at as sent_at
         from lumos_dispatch_queue
        where ${QUEUE_PHONE_EXPR} = any($1::text[])
        order by ${QUEUE_PHONE_EXPR}, updated_at desc`,
      [keys],
    );
    // เวลาส่งของสายที่ยังรอสายแรกทั้งหมด (เรียงแล้ว) — นับคิวก่อนหน้าด้วย binary search ไม่ต้องคิวรีทีละคน
    const { rows: waiting } = await dbQuery<{ sent_at: string }>(
      `select push_started_at as sent_at from lumos_dispatch_queue
        where channel = 'interview' and status = 'pending' and result is null
          and push_state = 'pushed' and followup_state is null and push_started_at is not null
          -- เกิน 24 ชม. ยังไม่มีผล = ไม่ได้รอคิวแล้ว (เกณฑ์เดียวกับ AI_FIRST_LATE_MINUTES) — ไม่นับเป็นคิวก่อนหน้า
          and push_started_at > now() - interval '24 hours'
        order by push_started_at`,
    );
    const waitTimes = waiting.map((w) => new Date(w.sent_at).getTime());
    const countBefore = (t: number) => {
      let lo = 0;
      let hi = waitTimes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (waitTimes[mid] < t) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    for (const r of rows) {
      const firstWait = r.status === 'pending' && !r.followup && r.push_state === 'pushed' && r.sent_at;
      out.set(r.phone, {
        queueAhead: firstWait ? countBefore(new Date(r.sent_at as string).getTime()) : null,
        status: r.status,
        at: r.at,
        attempts: r.attempts,
        nextAt: r.next_at ? new Date(r.next_at).toISOString() : null,
        followup: r.followup,
        lastOutcome: r.last_outcome,
        pushState: r.push_state,
        importStatus: r.import_status,
        sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
      });
    }
  } catch (e) {
    // ตารางยังไม่ migrate = ไม่มีสถานะให้แสดง ไม่ใช่เหตุให้ทั้งลิสต์พัง
    if (!isPgUndefinedTable(e)) throw e;
  }
  return out;
}

/**
 * วันนัดสัมภาษณ์ล่าสุดของ "หลายเบอร์" — แท็บติดตามนัดหมายใช้ตัวนี้
 *
 * ⚠️ **จงใจไม่อ่านจาก `candidate_interviews`** — ตารางนั้นผูกด้วย `candidate_id`
 * (ตาราง `candidates` ซึ่งบนฐานมีแถวเดียว) ส่วนแถวในแท็บคือ **ใบสมัคร** ที่ไม่มี
 * คอลัมน์ `candidate_id` เลย ต่อกันไม่ได้จริง ๆ · วันนัดจึงเก็บที่แถวผลโทร
 * (migration 085) แล้วจับคู่ด้วยเบอร์ เหมือนผลโทรด้านบน
 *
 * ⚠️ คีย์เป็นเบอร์ **ไม่ใช่ id ใบสมัคร** — คนเดียวถูกดึงไปโทรได้จากหลายต้นทาง
 * (source `application` / `board` / `irecruit`) นัดที่เกิดจากต้นทางไหนก็ต้องเห็น
 */
export async function loadAppointmentByPhone(
  phones: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const keys = [...new Set(phones.map((p) => toE164Thai(p || '')).filter((p): p is string => !!p))];
  const out = new Map<string, string>();
  if (keys.length === 0) return out;

  try {
    const { rows } = await dbQuery<{ phone: string; at: string }>(
      `select phone_e164 as phone, appointment_at as at
         from candidate_call_holds
        where phone_e164 = any($1::text[]) and appointment_at is not null`,
      [keys],
    );
    // นัดล่าสุดชนะ — นัดใหม่ทับนัดเก่าเสมอ (เลื่อนนัดคือเรื่องปกติของงานนี้)
    for (const r of rows) {
      const prev = out.get(r.phone);
      if (!prev || r.at > prev) out.set(r.phone, r.at);
    }
  } catch (e) {
    // ตาราง/คอลัมน์ยังไม่ migrate = ยังไม่มีวันนัดให้แสดง ไม่ใช่เหตุให้ทั้งลิสต์พัง
    if (!isPgUndefinedTable(e) && !isUndefinedColumn(e)) throw e;
  }

  return out;
}

/** 42703 undefined_column — ยังไม่รัน migration 085 (กติกาข้อ 9: กลืนเฉพาะเคสนี้) */
function isUndefinedColumn(e: unknown): boolean {
  return (
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703'
  );
}

/**
 * ═══ คำตอบล่าสุดที่ผู้สมัครตอบ AI ต่อใบ — แท็บผู้สมัครคอลัมน์ "คำตอบกับ AI" (เจ้าของสั่ง 30 ก.ย. 2569) ═══
 *
 * > *"ตรงรายชื่อ โชว์ … คำตอบที่ตอบกับ Ai มา"* → Choice "ผลสั้น ๆ + วันที่โทร"
 * 🔴 หลักฐานชุดเดียวกับแผงผลโทรหน้าหลัก (`LATEST_AI_RESULT_LATERAL` — คิวของใบ + เบอร์เดียวกันหลังกรอกใบ) ·
 *    จัดถังด้วยคลังคำ "ถามความสนใจ" (`classifyCallMicro` + `INTEREST_VOCAB`) ตัวเดียวกัน ⇒ คำบนตารางตรงกับหน้าหลัก
 * 🔴 สรุป/ถอดเสียงใช้จัดถังในนี้เท่านั้น — ส่งออกแค่ถังกับเวลา
 * คีย์ = id ใบสมัคร (ไม่ใช่เบอร์ — คำตอบเป็นของใบนี้ ไม่ใช่ของเลนอื่นก่อนกรอกใบ)
 */
export type ApplicantAiAnswer = { micro: CallMicroOutcome; at: string | null };

type AiAnswerRow = { id: string; outcome: string | null; summary: string | null; reply: string | null; at: string | Date | null };

const aiAnswerSql = (byIds: boolean) => `select a.id::text as id, air.outcome, air.summary, air.reply, air.at
     from ${tableInAppSchema('public_job_applications')} a
     ${LATEST_AI_RESULT_LATERAL}
    where ${byIds ? 'a.id = any($1::uuid[]) and ' : ''}air.outcome is not null`;

function aiAnswerMapOf(rows: readonly AiAnswerRow[]): Map<string, ApplicantAiAnswer> {
  const out = new Map<string, ApplicantAiAnswer>();
  for (const r of rows) {
    const micro = classifyCallMicro({ outcome: r.outcome, summary: r.summary, reply: r.reply }, INTEREST_VOCAB);
    if (!micro) continue; // จัดถังไม่ได้ = ไม่ขึ้นคำตอบ (ห้ามเดา) — ตารางถอยไปบอกสถานะคิว
    const at = r.at ? new Date(r.at) : null;
    out.set(r.id, { micro, at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null });
  }
  return out;
}

/**
 * ═══ คำตอบตอน AI โทร "คิดไว้ล่วงหน้า" (เจ้าของ 5 ธ.ค. 2569 Choice "เก็บในหน่วยความจำ อ่านอย่างเดียว") ═══
 * วัดบนเว็บจริง: ก้อนนี้ช้าสุดของหน้าผู้สมัคร/การติดต่อ (0.7–1.5 วิ) · คำตอบมาจาก Lumos อย่างเดียว ปุ่มบนจอไม่ทำให้เปลี่ยน
 * - ตัวเตรียมทำใหม่ทุก 30 วิ เฉพาะช่วงที่มีคนเปิดหน้าภายใน 15 นาที (ไม่มีคนใช้ = ไม่ถามฐาน)
 * - 🔴 อ่านฐานในธุรกรรม read only (ฐานปฏิเสธคำสั่งเขียนทุกชนิด) + ตัดที่ 20 วิ · ไม่เขียนตารางใด ๆ
 * - ชุดที่เตรียมเก่ากว่า 90 วิ / ยังไม่มี / เตรียมล้ม = ดึงสดแบบเดิม (ไม่มีทางได้ของค้างเกิน 90 วิ)
 */
export const AI_ANSWER_SNAPSHOT_MAX_AGE_MS = 90_000;
let aiAnswerSnapshot: { at: number; map: Map<string, ApplicantAiAnswer> } | null = null;
let aiAnswerDemandAt = 0;

export async function loadLatestAiAnswerByApplication(ids: readonly string[]): Promise<Map<string, ApplicantAiAnswer>> {
  const out = new Map<string, ApplicantAiAnswer>();
  const keys = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (keys.length === 0) return out;
  aiAnswerDemandAt = Date.now();
  const snap = aiAnswerSnapshot;
  if (snap && Date.now() - snap.at < AI_ANSWER_SNAPSHOT_MAX_AGE_MS) {
    for (const k of keys) {
      const hit = snap.map.get(k);
      if (hit) out.set(k, hit);
    }
    return out;
  }
  try {
    const { rows } = await dbQuery<AiAnswerRow>(aiAnswerSql(true), [keys]);
    return aiAnswerMapOf(rows);
  } catch (e) {
    // ตารางคิวยังไม่ migrate = ไม่มีคำตอบให้แสดง ไม่ใช่เหตุให้ทั้งลิสต์พัง
    if (!isPgUndefinedTable(e)) throw e;
  }
  return out;
}

/** เตรียมชุดคำตอบของทุกใบ — ธุรกรรม read only ที่ตัวฐาน (เขียนไม่ได้แน่นอน) · คืนจำนวนใบที่มีคำตอบ */
export async function refreshCallSnapshots(): Promise<number> {
  const startedAt = Date.now();
  const { answers, outcomes, greetings } = await dbTransaction(async (client) => {
    await client.query('set transaction read only');
    await client.query(`set local statement_timeout = '20s'`);
    return {
      answers: (await client.query<AiAnswerRow>(aiAnswerSql(false))).rows,
      outcomes: (await client.query<AiOutcomeRow>(aiOutcomeSql(false))).rows,
      greetings: (await client.query<GreetingRow>(GREETING_SQL, [GREETING_JOB_REF])).rows,
    };
  });
  // เวลาของชุด = ตอนเริ่มอ่าน (ผลที่เข้ามาระหว่างอ่านถือว่ายังไม่อยู่ในชุด)
  const map = aiAnswerMapOf(answers);
  aiAnswerSnapshot = { at: startedAt, map };
  aiOutcomeSnapshot = { at: startedAt, map: new Map(outcomes.map((r) => [r.phone, r] as const)) };
  greetingSnapshot = { at: startedAt, map: new Map(greetings.map((r) => [r.person_ref, r.transcript] as const)) };
  return map.size;
}

/** ล้างชุดที่เตรียมไว้ (เทสต์) */
export function resetAiAnswerSnapshot(): void {
  aiAnswerSnapshot = null;
  aiOutcomeSnapshot = null;
  greetingSnapshot = null;
  aiAnswerDemandAt = 0;
}

const AI_SNAPSHOT_EVERY_MS = 30_000;
const AI_SNAPSHOT_IDLE_MS = 15 * 60_000;
let aiSnapshotRunning = false;

/** เซิร์ฟเวอร์จริงเท่านั้น · ปิดด้วย AI_ANSWER_SNAPSHOT_ENABLED=false */
export function startAiAnswerSnapshotWorker(production: boolean): boolean {
  if ((process.env.AI_ANSWER_SNAPSHOT_ENABLED || '').trim().toLowerCase() === 'false' || !production) return false;
  if (aiSnapshotRunning) return true;
  aiSnapshotRunning = true;
  void (async () => {
    for (;;) {
      if (Date.now() - aiAnswerDemandAt < AI_SNAPSHOT_IDLE_MS) {
        try {
          await refreshCallSnapshots();
        } catch (e) {
          // เตรียมล้ม = คำขอถัดไปดึงสดเอง (ชุดเก่าหมดอายุใน 90 วิ)
          console.warn('[ai-answer-snapshot] refresh failed', e instanceof Error ? e.message : e);
        }
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, AI_SNAPSHOT_EVERY_MS);
        t.unref?.();
      });
    }
  })();
  return true;
}

/**
 * "บอก AI" จากสายทักทายทั่วไป (15 ต.ค. 2569) — อ่านจากบทสนทนาสายทักทายล่าสุดที่มีผล
 * 🔴 ไม่เขียนทับใบ (เจ้าของ: "เอาป้ายบอกว่า เขาอยู่จังหวัดนี้ ไม่แก้เอง ไม่ยืนยัน") · อ่านไม่ออก = ไม่มีป้าย
 * `asked` = ค่าในใบที่ AI ถามยืนยัน (ตอบรับเฉย ๆ = ค่าเดิม)
 */
export async function loadGreetingHeard(
  apps: ReadonlyArray<{ id: string; province?: string | null; position_interest?: string | null }>,
): Promise<Map<string, GreetingHeard>> {
  const out = new Map<string, GreetingHeard>();
  const byRef = new Map(apps.filter((a) => /^[0-9a-f-]{36}$/i.test(a.id)).map((a) => [`app-${a.id}`, a]));
  if (byRef.size === 0) return out;
  try {
    const transcripts = await greetingTranscripts();
    for (const [ref, app] of byRef) {
      const t = transcripts.get(ref);
      if (t === undefined) continue;
      const heard = parseGreetingAnswers(t, { province: app.province, positionInterest: app.position_interest });
      if (heard.province || heard.age != null || heard.job) out.set(app.id, heard);
    }
  } catch (e) {
    if (!isPgUndefinedTable(e)) throw e;
  }
  return out;
}

/**
 * บทสนทนาสายทักทายล่าสุดต่อคน — จำไว้ 30 วิ ใช้ร่วมทุกคำขอ (4 ธ.ค. 2569 เจ้าของ "ทำต่อเรื่องลดเวลาโหลด")
 * เดิมทุกครั้งที่ใครเปิดหน้าผู้สมัคร/การติดต่อ ดึงบทสนทนา ~1,700 สาย (~4.6 MB) จากฐานมาอ่านใหม่ · ในฐาน 0.2 วิ + ส่ง/อ่าน รวม 0.15–0.56 วิ
 * ป้าย "บอก AI" ช้าได้สูงสุด 30 วิหลังสายจบ (ผลสายเขียนลงคิวจากหลายเส้น ล้างทุกเส้นเสี่ยงหลุด จึงใช้อายุสั้นแทน)
 */
const GREETING_TTL_MS = 30_000;
let greetingCache: { at: number; p: Promise<Map<string, unknown>> } | null = null;
/** ชุดที่ตัวเตรียมล่วงหน้าอ่านไว้ (read only) — อายุ < 90 วิ = ใช้ก่อนแคช 30 วิ */
let greetingSnapshot: { at: number; map: Map<string, unknown> } | null = null;
type GreetingRow = { person_ref: string; transcript: unknown };
const GREETING_SQL = `select distinct on (person_ref) person_ref, result->'transcript' as transcript
     from ${tableInAppSchema('lumos_dispatch_queue')}
    where channel = 'interview' and job_ref = $1 and person_ref like 'app-%'
      and jsonb_typeof(result->'transcript') = 'array'
    order by person_ref, updated_at desc`;
function greetingTranscripts(): Promise<Map<string, unknown>> {
  const snap = greetingSnapshot;
  if (snap && Date.now() - snap.at < AI_ANSWER_SNAPSHOT_MAX_AGE_MS) return Promise.resolve(snap.map);
  if (greetingCache && Date.now() - greetingCache.at < GREETING_TTL_MS) return greetingCache.p;
  const p = (async () => {
    const { rows } = await dbQuery<GreetingRow>(GREETING_SQL, [GREETING_JOB_REF]);
    return new Map(rows.map((r) => [r.person_ref, r.transcript] as const));
  })();
  greetingCache = { at: Date.now(), p };
  p.catch(() => {
    if (greetingCache?.p === p) greetingCache = null;
  });
  return p;
}

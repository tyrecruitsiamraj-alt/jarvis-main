/**
 * นัด AI โทรสัมภาษณ์รอบใหม่ทั้งชุด ตามเวลาที่สั่ง (เจ้าของ 2 ธ.ค. 2569)
 *
 * ใช้กับ 2 เรื่อง:
 * - `resume` — กลุ่ม "คุยแล้วแต่สัมภาษณ์ไม่จบ": บทโทรต่อ (เปิดสาย "ครั้งก่อนสายหลุด…" แล้วถามต่อจากข้อที่ค้าง)
 *   คนที่ตอบเกินครึ่งโทรก่อน (`at`) ที่เหลือโทรหลังจากนั้น (`laterAt`)
 * - `silent` — สายที่ส่งถึง Lumos แล้วไม่มีผลกลับเกิน 24 ชม. (`push_gave_up`): ส่งบทเดิมใหม่ (แบบปุ่ม "ส่ง AI ใหม่" แต่นัดเวลา)
 *
 * ทางเดียวกับโทรซ้ำ: แถวคิวเดิม → `retry_scheduled` + `next_attempt_at` แล้วตัวส่งซ้ำ (ทุกนาที) ยิงเป็นงานใหม่ที่ Lumos ตามเวลา
 * (รหัสรอบใหม่ `::r<n>` ไม่ชนงานเดิม) · ไม่ยิง Lumos จากเส้นนี้เอง
 * ข้าม: ใบไม่มีแล้ว · กดไม่โทร · มีเจ้าหน้าที่เก็บ/Lead · ยกเลิกข้อมูล · ใบขอปิดแล้ว · อายุเกิน · มีสายที่ยังรอผลจริงอยู่
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { isOverAge, overAgeReason } from '../../src/lib/applicantAge.js';
import { appBusOf, loadAiAgePolicy } from './aiAgePolicyStore.js';
import { isRequestClosedForApply } from './requestClosedForApply.js';
import { answeredQuestionCount, RESUME_SCRIPT_KEY, resumePayloadOf } from './lumosInterviewOutcome.js';

const queueTbl = tableInAppSchema('lumos_dispatch_queue');
const appsTbl = tableInAppSchema('public_job_applications');
const cancelTbl = tableInAppSchema('application_cancellations');

export type RestartMode = 'resume' | 'silent';
export type RestartOutcome = {
  scheduled: number;
  /** นัดรอบแรก (ตอบเกินครึ่ง) · รอบหลัง */
  early: number;
  late: number;
  skipped: Array<{ id: string; name: string; reason: string }>;
};

type Row = {
  app_id: string;
  full_name: string | null;
  age: number | null;
  job_id: string | null;
  no_call_reason_id: number | null;
  claimed_by: string | null;
  is_lead: boolean | null;
  cancelled: boolean;
  q_id: string | null;
  status: string | null;
  result: unknown;
  payload: unknown;
  push_state: string | null;
  followup_state: string | null;
  job_ref: string | null;
};

/** แถวคิวที่ยังรอผลจริง (ยังไม่จบ ไม่ใช่แถวที่ระบบปิดไว้แล้วแต่สถานะค้าง) */
export function isLiveQueueRow(r: Pick<Row, 'status' | 'result' | 'followup_state' | 'push_state'>): boolean {
  if (r.result != null) return false;
  if (r.status !== 'pending' && r.status !== 'delivered') return false;
  return r.followup_state !== 'closed' && r.followup_state !== 'needs_human';
}

/** ตอบเกินครึ่งของบท (ไม่นับข้อทัก) — โทรก่อน */
export function answeredOverHalf(result: unknown): boolean {
  const qs = result && typeof result === 'object' ? (result as { questions?: unknown }).questions : null;
  const total = Array.isArray(qs) ? qs.length - 1 : 0;
  return total > 0 && answeredQuestionCount(result) * 2 > total;
}

export async function scheduleInterviewRestart(
  appIds: readonly string[],
  opts: { mode: RestartMode; at: Date; laterAt?: Date },
): Promise<RestartOutcome> {
  const out: RestartOutcome = { scheduled: 0, early: 0, late: 0, skipped: [] };
  if (appIds.length === 0) return out;
  const { rows } = await dbQuery<Row>(
    `select a.id::text as app_id, a.full_name, a.age, a.job_id, a.no_call_reason_id, a.claimed_by, a.is_lead,
            exists (select 1 from ${cancelTbl} c where c.application_id = a.id) as cancelled,
            q.id::text as q_id, q.status, q.result, q.payload, q.push_state, q.followup_state, q.job_ref
       from ${appsTbl} a
       left join lateral (
         select * from ${queueTbl} q
          where q.channel = 'interview' and q.person_ref = 'app-' || a.id::text
          order by q.updated_at desc, q.id desc
          limit 1
       ) q on true
      where a.id = any($1::uuid[])`,
    [[...appIds]],
  );
  const found = new Set(rows.map((r) => r.app_id));
  for (const id of appIds) if (!found.has(id)) out.skipped.push({ id, name: '', reason: 'ไม่พบใบสมัคร' });

  await loadAiAgePolicy();
  const bu = await appBusOf(rows.map((r) => r.app_id));
  const closedJobs = new Map<string, boolean>();
  const jobClosed = async (jobId: string) => {
    if (!closedJobs.has(jobId)) closedJobs.set(jobId, await isRequestClosedForApply(jobId));
    return closedJobs.get(jobId)!;
  };

  for (const r of rows) {
    const name = r.full_name ?? '';
    const skip = (reason: string) => out.skipped.push({ id: r.app_id, name, reason });
    if (r.no_call_reason_id != null) { skip('กดไม่โทรไว้'); continue; }
    if (r.claimed_by || r.is_lead) { skip('มีเจ้าหน้าที่เก็บไปโทรเอง / เป็น Lead'); continue; }
    if (r.cancelled) { skip('ยกเลิกข้อมูลผู้สมัครแล้ว'); continue; }
    if (!r.q_id) { skip('ไม่เคยส่ง AI สัมภาษณ์'); continue; }
    if (isOverAge(r.age, bu.get(r.app_id))) { skip(overAgeReason(bu.get(r.app_id))); continue; }
    const jobRef = (r.job_ref ?? '').trim();
    if (jobRef.startsWith('siamraj-sql:') && (await jobClosed(jobRef))) { skip('ใบขอปิดแล้ว'); continue; }

    let payload: Record<string, unknown> | null = null;
    let early = true;
    if (opts.mode === 'silent') {
      if (!(r.status === 'pending' && r.result == null && r.push_state === 'push_gave_up' && r.followup_state === 'needs_human')) {
        skip('ไม่ใช่สายที่ส่งถึงแล้วเงียบ'); continue;
      }
    } else {
      if (isLiveQueueRow(r)) { skip('อยู่ในคิว AI อยู่แล้ว'); continue; }
      if (r.result == null) { skip('ไม่มีผลรอบก่อน ทำบทโทรต่อไม่ได้'); continue; }
      payload = resumePayloadOf(r.payload, r.result);
      if (!payload) { skip('อ่านบทรอบก่อนไม่ได้'); continue; }
      early = answeredOverHalf(r.result);
    }
    const at = early || !opts.laterAt ? opts.at : opts.laterAt;
    // DB ตัดสินอีกชั้น: แถวต้องยังเป็นสภาพที่อ่านมา (ผลใหม่เพิ่งเข้า/มีคนส่งไปแล้ว = ไม่แตะ)
    const { rows: done } = await dbQuery<{ id: string }>(
      opts.mode === 'silent'
        ? `update ${queueTbl}
              set followup_state = 'retry_scheduled', next_attempt_at = $2::timestamptz, push_error = null, updated_at = now()
            where id = $1::bigint and status = 'pending' and result is null
              and push_state = 'push_gave_up' and followup_state = 'needs_human'
            returning id::text`
        : `update ${queueTbl}
              set status = 'pending', result = null, delivered_at = null, delivery_count = 0,
                  attempt_count = coalesce(attempt_count, 1) + 1,
                  next_attempt_at = $2::timestamptz, followup_state = 'retry_scheduled', push_error = null,
                  payload = $3::jsonb, script_key = $4, updated_at = now()
            where id = $1::bigint
              and (result is not null or status not in ('pending', 'delivered') or followup_state in ('closed', 'needs_human'))
            returning id::text`,
      opts.mode === 'silent' ? [r.q_id, at.toISOString()] : [r.q_id, at.toISOString(), JSON.stringify(payload), RESUME_SCRIPT_KEY],
    );
    if (done.length === 0) { skip('สายเปลี่ยนสถานะระหว่างสั่ง'); continue; }
    out.scheduled += 1;
    if (at === opts.at) out.early += 1;
    else out.late += 1;
  }
  return out;
}

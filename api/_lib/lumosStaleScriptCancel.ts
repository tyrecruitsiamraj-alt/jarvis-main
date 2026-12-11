/**
 * ═══ ยกเลิกสายบทเก่าที่ค้างที่ Lumos 19 สาย (เจ้าของ 11 ธ.ค. 2569 Choice "ทำปุ่ม 19 สาย") ═══
 *
 * ที่มา: ทีมที่ฟังบทแจ้งว่าคิว Lumos ยังมีบทเก่าที่พูด "คุณชื่อผู้รับ}" ค้าง 22 รายการ (waiting 21 · scheduled 31 ธ.ค. 1)
 * ฐานเรามี 21 สายที่ผลล่าสุด = ขอให้โทรกลับ (5–22 พ.ย.) แล้วไม่มีผลกลับอีก ⇒ เจ้าของเลือก 19 สาย:
 *   14 สาย เบอร์ไม่มีสายอื่นในระบบเลย + 5 สาย สายอื่นของเบอร์จบแน่แล้ว
 *   ข้าม 2 สาย (35456 · 36227) เพราะมีสายใหม่ 1–2 ธ.ค. ที่ Lumos อาจยังโทรซ้ำ · นัด 31 ธ.ค. รอรหัสจาก Lumos
 *
 * 🔴 กติกา (ห้ามเปลี่ยนโดยไม่ถามเจ้าของ):
 * - ยิงด้วยรหัส **สายล่าสุดที่ Lumos ส่งผลมา** (`result->>'client_interview_id'`) — 13 ใน 19 เป็นรอบโทรซ้ำ `::r<n>`
 *   ยิงด้วยรหัสใน payload = ยกเลิกสายที่จบไปแล้ว = แบบ 9 ต.ค. 2569 ที่ไปโดนสายอื่นของเบอร์เดียวกัน
 * - ยกเลิกระดับสาย (`DELETE interviews/{id}`) ไม่แตะคิว ใบสมัคร หรือการพักเบอร์ในฐานเรา
 * - ยิงทีละสาย (POST ละสาย) · ถาม Lumos ว่าคำสั่งไปยกเลิกสายไหน (`resolved_id`) ต้องตรงกับ `result->>'interview_id'`
 *   ไม่ตรง / Lumos ไม่บอก = หยุดทันที และไม่ยิงสายไหนอีก
 * - ก่อนยิงเช็กซ้ำทุกครั้ง: เบอร์นี้มีสายอื่นค้าง (pending/delivered) หรือมีสายใหม่หลังวันที่ตรวจ = ข้าม ·
 *   แถวนี้มีผลใหม่หลังวันที่ตรวจ = ข้าม (สถานะเปลี่ยนแล้ว ไม่ใช่ชุดที่เจ้าของเลือก)
 * - ผลทุกสายจดใน `audit_logs` (action `lumos.stale_script_cancel`) — ดูย้อนหลังที่การ์ดบนจอ ไม่มีตารางใหม่
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { logInfo, logWarn } from './logger.js';

const queueTable = tableInAppSchema('lumos_dispatch_queue');
const auditTable = tableInAppSchema('audit_logs');

export const STALE_SCRIPT_CANCEL_ACTION = 'lumos.stale_script_cancel';

/** 19 สายที่เจ้าของเลือก (11 ธ.ค. 2569) — ลำดับ = ลำดับที่ยิง (ปลอดภัยก่อน) */
export const STALE_SCRIPT_QUEUE_IDS: readonly number[] = [
  // เบอร์ไม่มีสายอื่นในระบบเลย
  31191, 32142, 32180, 32715, 32758, 32801, 32822, 32834, 32835, 35413, 35629, 35658, 35730, 36354,
  // สายอื่นของเบอร์จบแน่แล้ว
  30929, 30967, 35700, 35688, 36332,
];

/** วันที่ตรวจรายการ — สาย/ผลที่เกิดหลังจากนี้ = สถานะเปลี่ยนแล้ว ข้ามไว้ก่อน */
export const STALE_SCRIPT_REVIEWED_AT = '2026-12-11T00:00:00+07:00';

export type StaleCancelOutcome =
  /** Lumos ยืนยันว่ายกเลิกสายนี้ (รหัสฝั่ง Lumos ตรง) */
  | 'verified'
  /** Lumos ไม่มีสายนี้แล้ว (404) — ไม่มีอะไรถูกยกเลิก */
  | 'not_found'
  /** Lumos ไม่รับคำสั่ง (failed/discarded) — ไม่มีอะไรถูกยกเลิก */
  | 'refused'
  /** จดก่อนยิง — ถ้าค้างอยู่สถานะนี้ (จดผลหลังยิงไม่ได้) = หยุดทั้งชุด ไม่ยิงซ้ำ */
  | 'sending'
  /** ยิงแล้ว Lumos ยังไม่ตอบผล — กดอีกครั้งจะถามผลก่อน ไม่ยิงซ้ำ */
  | 'checking'
  /** 🔴 Lumos ไปยกเลิกสายอื่น — หยุดทั้งหมด */
  | 'mismatch'
  /** 🔴 Lumos ไม่บอกว่ายกเลิกสายไหน — หยุดทั้งหมด (ยืนยันไม่ได้) */
  | 'no_id'
  /** ยิงไม่สำเร็จ (เครือข่าย/5xx) — ไม่รู้ว่าถึงไหม หยุดไว้ก่อน */
  | 'error';

export type StaleCancelRecord = {
  queueId: number;
  outcome: StaleCancelOutcome;
  clientInterviewId: string;
  expectedLumosId: string | null;
  eventId: string | null;
  eventStatus: string | null;
  resolvedId: string | null;
  error: string | null;
};

export type StaleCancelRow = {
  queueId: number;
  name: string | null;
  jobRef: string;
  /** เวลาที่ผู้สมัครขอให้โทรกลับ (ผลล่าสุด) */
  callbackAt: string | null;
  lastResultAt: string | null;
  /** รหัสสายล่าสุดที่ Lumos ส่งผลมา = รหัสที่ยิง */
  clientInterviewId: string | null;
  /** เหตุที่ยังยิงไม่ได้ตอนนี้ (null = ยิงได้) */
  blocked: string | null;
  /** ผลล่าสุดของสายนี้จากบันทึก (null = ยังไม่เคยยิง) */
  last: (StaleCancelRecord & { at: string; byName: string | null }) | null;
};

/** ผลที่จบแล้ว ไม่ยิงซ้ำ */
const DONE: ReadonlySet<StaleCancelOutcome> = new Set(['verified', 'not_found', 'refused']);
/** ผลที่ต้องหยุดทั้งชุด */
export const STOP_ALL: ReadonlySet<StaleCancelOutcome> = new Set(['mismatch', 'no_id', 'error', 'sending']);

const iso = (v: unknown): string | null => {
  if (v == null || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

type RawRow = {
  id: string;
  job_ref: string;
  name: string | null;
  callback_at: string | null;
  last_result_at: Date | string | null;
  client_interview_id: string | null;
  lumos_id: string | null;
  outcome: string | null;
  changed: boolean;
  other_open: number;
  other_new: number;
};

/** ผลล่าสุดต่อสายจากบันทึก */
async function latestRecords(): Promise<Map<number, StaleCancelRecord & { at: string; byName: string | null }>> {
  const { rows } = await dbQuery<{ created_at: Date | string; user_name: string | null; new_value: unknown }>(
    `select created_at, user_name, new_value from ${auditTable} where action = $1 order by created_at desc`,
    [STALE_SCRIPT_CANCEL_ACTION],
  );
  const out = new Map<number, StaleCancelRecord & { at: string; byName: string | null }>();
  for (const r of rows) {
    const v = (typeof r.new_value === 'string' ? JSON.parse(r.new_value) : r.new_value) as StaleCancelRecord | null;
    if (!v || typeof v.queueId !== 'number' || out.has(v.queueId)) continue;
    out.set(v.queueId, { ...v, at: new Date(r.created_at).toISOString(), byName: r.user_name });
  }
  return out;
}

/** รายการ 19 สาย + เช็กความปลอดภัยสด ๆ + ผลล่าสุด (อ่านอย่างเดียว) */
export async function listStaleScriptCancels(): Promise<StaleCancelRow[]> {
  const key9 = (col: string) => `right(regexp_replace(coalesce(${col}, ''), '\\D', '', 'g'), 9)`;
  const phone = (alias: string) => key9(`${alias}.payload->>'recipient_phone', ${alias}.payload->>'phone'`);
  const { rows } = await dbQuery<RawRow>(
    `select q.id::text, q.job_ref,
            q.payload->>'candidate_name' as name,
            q.result->>'scheduled_at' as callback_at,
            q.last_result_at,
            q.result->>'client_interview_id' as client_interview_id,
            q.result->>'interview_id' as lumos_id,
            q.result->>'outcome' as outcome,
            (q.last_result_at >= $2::timestamptz) as changed,
            (select count(*) from ${queueTable} o
              where o.id <> q.id and ${phone('o')} = ${phone('q')}
                and o.status in ('pending', 'delivered'))::int as other_open,
            (select count(*) from ${queueTable} o
              where o.id <> q.id and ${phone('o')} = ${phone('q')}
                and (o.created_at >= $2::timestamptz or o.last_result_at >= $2::timestamptz))::int as other_new
       from ${queueTable} q
      where q.id = any($1::bigint[])`,
    [[...STALE_SCRIPT_QUEUE_IDS], STALE_SCRIPT_REVIEWED_AT],
  );
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const records = await latestRecords();
  return STALE_SCRIPT_QUEUE_IDS.map((id) => {
    const r = byId.get(id);
    const last = records.get(id) ?? null;
    if (!r) {
      return { queueId: id, name: null, jobRef: '', callbackAt: null, lastResultAt: null, clientInterviewId: null, blocked: 'ไม่เจอสายนี้ในระบบ', last };
    }
    return {
      queueId: id,
      name: r.name,
      jobRef: r.job_ref,
      callbackAt: iso(r.callback_at),
      lastResultAt: iso(r.last_result_at),
      clientInterviewId: r.client_interview_id,
      blocked: blockReason(r),
      last,
    };
  });
}

/** เหตุที่ยิงไม่ได้ (pure · เทสต์ได้) */
export function blockReason(r: Pick<RawRow, 'client_interview_id' | 'lumos_id' | 'outcome' | 'changed' | 'other_open' | 'other_new'>): string | null {
  if (!r.client_interview_id || !r.lumos_id) return 'ไม่มีรหัสสายจาก Lumos';
  if (r.outcome !== 'reschedule_requested') return 'ผลล่าสุดไม่ใช่ขอให้โทรกลับแล้ว';
  if (r.changed) return 'มีผลโทรใหม่หลังวันที่ตรวจ';
  if (Number(r.other_open) > 0) return 'เบอร์นี้มีสายอื่นรอโทรอยู่';
  if (Number(r.other_new) > 0) return 'เบอร์นี้มีสายใหม่หลังวันที่ตรวจ';
  return null;
}

/** ตัดสินผลจากสถานะ event ของ Lumos (pure · เทสต์ได้) */
export function judgeEvent(
  ev: { status?: string | null; resolved_id?: string | null; error?: string | null },
  expectedLumosId: string | null,
): StaleCancelOutcome {
  const s = ev.status ?? '';
  if (s === 'failed' || s === 'discarded') return 'refused';
  if (s !== 'imported') return 'checking';
  if (!ev.resolved_id) return 'no_id';
  return ev.resolved_id === expectedLumosId ? 'verified' : 'mismatch';
}

export type StaleCancelDeps = {
  /** DELETE ที่ Lumos — คืนรหัส HTTP ตรง ๆ (`cancelInterviewWithStatus`) */
  cancel: (clientInterviewId: string) => Promise<{ httpStatus: number; eventId: string | null; message: string | null }>;
  eventStatus: (eventId: string) => Promise<{ status?: string | null; resolved_id?: string | null; error?: string | null }>;
  /** จดผลลงบันทึก — 🔴 ต้อง throw เมื่อจดไม่ได้ (จดไม่ได้แล้วกดซ้ำ = ยิงสายเดิมซ้ำ = แบบ 9 ต.ค.) */
  record: (r: StaleCancelRecord) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
};

/** จดผลหนึ่งสายลง `audit_logs` ตรง ๆ — ตัวจดกลาง (`auditFromAuthed`) กลืน error ใช้ไม่ได้กับงานนี้ */
export async function writeStaleCancelRecord(actor: { userId: string | null; userName: string }, r: StaleCancelRecord): Promise<void> {
  await dbQuery(
    `insert into ${auditTable} (user_id, user_name, action, entity_type, entity_id, new_value)
     values ($1::uuid, $2, $3, 'lumos_dispatch_queue', $4, $5)`,
    [actor.userId, actor.userName, STALE_SCRIPT_CANCEL_ACTION, String(r.queueId), JSON.stringify(r)],
  );
}

export type StaleCancelStep =
  | { kind: 'done' }
  | { kind: 'stopped'; reason: string; record: StaleCancelRecord | null }
  | { kind: 'step'; record: StaleCancelRecord };

async function pollEvent(deps: StaleCancelDeps, eventId: string, expected: string | null) {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: { status?: string | null; resolved_id?: string | null; error?: string | null } = {};
  for (let i = 0; i < 4; i += 1) {
    await wait(2500);
    try {
      last = await deps.eventStatus(eventId);
    } catch (e) {
      last = { status: null, error: e instanceof Error ? e.message : String(e) };
    }
    const outcome = judgeEvent(last, expected);
    if (outcome !== 'checking') return { outcome, ev: last };
  }
  return { outcome: 'checking' as const, ev: last };
}

/**
 * ทำทีละสาย: ① มีสายที่หยุดทั้งชุด = ไม่ทำอะไร · ② มีสายที่ยัง "รอผล" = ถามผลสายนั้นก่อน (ไม่ยิงซ้ำ)
 * ③ หยิบสายแรกที่ยังไม่จบและยิงได้ → DELETE ด้วยรหัสสายล่าสุด → ถามผล → ตัดสิน
 * จดก่อนยิง (`sending`) และหลังได้ผลทุกครั้งผ่าน `deps.record` — จดไม่ได้ = หยุด ไม่ยิงต่อ
 */
export async function cancelNextStaleScriptCall(deps: StaleCancelDeps): Promise<StaleCancelStep> {
  const rows = await listStaleScriptCancels();

  const stopped = rows.find((r) => r.last && STOP_ALL.has(r.last.outcome));
  if (stopped?.last) {
    return { kind: 'stopped', reason: `หยุดไว้ตั้งแต่สาย ${stopped.queueId}`, record: null };
  }

  const pending = rows.find((r) => r.last?.outcome === 'checking');
  if (pending?.last) {
    const prev = pending.last;
    if (!prev.eventId) return { kind: 'stopped', reason: `สาย ${pending.queueId} ไม่มีเลขคำสั่งให้ถามผล`, record: null };
    const { outcome, ev } = await pollEvent(deps, prev.eventId, prev.expectedLumosId);
    const record: StaleCancelRecord = {
      ...prev,
      outcome,
      eventStatus: ev.status ?? null,
      resolvedId: ev.resolved_id ?? null,
      error: ev.error ?? null,
    };
    await deps.record(record);
    logInfo('lumos.staleCancel.recheck', { queueId: prev.queueId, outcome });
    return STOP_ALL.has(outcome) || outcome === 'checking'
      ? { kind: 'stopped', reason: outcome === 'checking' ? 'Lumos ยังไม่ตอบผล' : 'ผลไม่ตรง', record }
      : { kind: 'step', record };
  }

  const next = rows.find((r) => !(r.last && DONE.has(r.last.outcome)) && !r.blocked && r.clientInterviewId);
  if (!next || !next.clientInterviewId) return { kind: 'done' };

  // ค่าที่ต้องตรง — อ่านจากผลที่ Lumos เคยส่งมาให้เรา
  const { rows: idRows } = await dbQuery<{ lumos_id: string | null }>(
    `select result->>'interview_id' as lumos_id from ${queueTable} where id = $1`,
    [next.queueId],
  );
  const expected = idRows[0]?.lumos_id ?? null;
  const base: StaleCancelRecord = {
    queueId: next.queueId,
    outcome: 'error',
    clientInterviewId: next.clientInterviewId,
    expectedLumosId: expected,
    eventId: null,
    eventStatus: null,
    resolvedId: null,
    error: null,
  };

  // จดก่อนยิง — จดไม่ได้ = ไม่ยิง (throw ออกไป)
  await deps.record({ ...base, outcome: 'sending' });
  const finish = async (rec: StaleCancelRecord, stop: string | null): Promise<StaleCancelStep> => {
    await deps.record(rec);
    logInfo('lumos.staleCancel', { queueId: rec.queueId, outcome: rec.outcome });
    return stop ? { kind: 'stopped', reason: stop, record: rec } : { kind: 'step', record: rec };
  };

  let eventId: string | null = null;
  try {
    const r = await deps.cancel(next.clientInterviewId);
    if (r.httpStatus === 404) return finish({ ...base, outcome: 'not_found', error: r.message }, null);
    if (r.httpStatus < 200 || r.httpStatus >= 300) {
      logWarn('lumos.staleCancel.http', { queueId: next.queueId, status: r.httpStatus, message: r.message });
      return finish({ ...base, outcome: 'error', error: `HTTP ${r.httpStatus} ${r.message ?? ''}`.trim() }, 'ยิงไม่สำเร็จ');
    }
    eventId = r.eventId;
  } catch (e) {
    logWarn('lumos.staleCancel.error', { queueId: next.queueId, error: e instanceof Error ? e.message : String(e) });
    return finish({ ...base, outcome: 'error', error: e instanceof Error ? e.message : String(e) }, 'ยิงไม่สำเร็จ');
  }
  if (!eventId) return finish({ ...base, outcome: 'no_id', error: 'ไม่มี event_id' }, 'Lumos ไม่ให้เลขคำสั่ง');

  const { outcome, ev } = await pollEvent(deps, eventId, expected);
  const record: StaleCancelRecord = {
    ...base,
    outcome,
    eventId,
    eventStatus: ev.status ?? null,
    resolvedId: ev.resolved_id ?? null,
    error: ev.error ?? null,
  };
  if (STOP_ALL.has(outcome)) return finish(record, 'ผลไม่ตรง');
  if (outcome === 'checking') return finish(record, 'Lumos ยังไม่ตอบผล');
  return finish(record, null);
}

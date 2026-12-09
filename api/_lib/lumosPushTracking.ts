/**
 * ═══ ส่งสายเข้า Lumos แบบ "จดผลทุกครั้ง" — ใบสมัคร + เลน Match (เจ้าของเคาะ 28 ก.ย. 2569) ═══
 *
 * 🔴 ทำไมต้องจด: Lumos **ไม่มาดึงคิวเราแล้ว** (วัด 28 ก.ย.: `delivery_count` = 0 ทุกแถว) ⇒ ทางเดียวที่สายไปถึงคือ push
 * ของเดิม push ครั้งเดียวแบบไม่รอผล แล้วแค่ log เมื่อล้ม (คอมเมนต์เดิมบอก "Lumos โทรดึงได้เอง" ซึ่งไม่จริงแล้ว)
 * ⇒ ใบสมัคร OPL6909083 3 ใบค้าง 2–4 วัน · ระบบยังนับว่า "อยู่ในคิว AI" จึงไม่มีใครโทรเลย
 *
 * ตัวนี้จด `push_state` ที่แถวคิวทุกครั้ง (migration 123) ให้ `lumosPushRetryWorker` หยิบแถวที่ล้มไปส่งซ้ำ
 * - ยิง **ทีละแถว** ด้วย `Idempotency-Key = <ช่อง>-<id คิว>` ตัวเดิมทุกครั้ง + รหัสลูกค้าเดิมใน payload
 *   ⇒ ครั้งก่อนถึงจริง (แต่เราไม่รู้) Lumos ตอบผลเดิม ไม่สร้างสายที่สอง (วัดแล้วกับช่อง reminder — คีย์เดิม = ผลเดิม)
 * - ช่อง `interview` (ใบสมัคร `app-` · iRecruit `ir-`) ยิงด้วย `pushInterviews` · ช่อง `reminder` (คนของเรา `card-`)
 *   ยิงด้วย `pushReminders` · 🔴 **ไม่ใช้กับงานติดตาม** (แผนหลายรอบ มีตัวส่งซ้ำของตัวเอง `followPushRetryWorker`)
 * - ยังไม่ migrate 123 = ยิงเหมือนเดิมแต่ไม่จด (คิวห้ามหยุดเดินเพราะคอลัมน์เสริม · กติกาข้อ 9)
 * ⚠️ ไม่แตะเวลานัดของ payload ตอนส่งครั้งแรก — พฤติกรรมเดิมเป๊ะ (ตัวส่งซ้ำเป็นคนเลื่อนเวลาเอง)
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { errorSummaryText, logError, logInfo, logWarn } from './logger.js';
import { enrichPayloadsWithIncome } from './lumosPayloadIncome.js';
import { firstEventIdOf } from './lumosEventId.js';
import { getCallFollowupPolicy } from './callFollowupPolicyStore.js';
import { DEFAULT_CALL_FOLLOWUP_POLICY, policyForQueueRef } from '../../src/lib/callFollowupPolicy.js';
import { isQuietAt } from '../../src/lib/lumosPushRetryPolicy.js';
import {
  getLumosPushConfig,
  pushInterviews,
  pushReminders,
  type LumosPushInterviewRecord,
  type LumosPushReminderRecord,
  type LumosPushResponse,
} from './lumosPushClient.js';

const queueTable = tableInAppSchema('lumos_dispatch_queue');

export type LumosPushChannel = 'interview' | 'reminder';
/** แถวที่เข้าคิวตอนช่วงห้ามโทร — ยังไม่ยิง รอตัวส่งซ้ำยิงตอนพ้นช่วง (`lumosPushRetryWorker` หยิบด้วยค่านี้) */
export const QUIET_WAIT_PUSH_STATE = 'quiet_wait';
export type LumosPushRow = { id: string; payload: unknown };

/** 42703 = คอลัมน์ยังไม่มี (ยังไม่ migrate 123) */
function isUndefinedColumn(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703';
}

/** จดสถานะแบบกลืน error — จดไม่ได้ต้องไม่ทำให้การยิงล้ม */
async function mark(sql: string, params: unknown[], what: string): Promise<boolean> {
  try {
    await dbQuery(sql, params);
    return true;
  } catch (e) {
    if (isUndefinedColumn(e)) {
      logWarn('lumos.push.track.missing', {
        hint: 'ยังไม่ได้รัน migration 123 — ยิงได้แต่ไม่จดผล (ตัวส่งซ้ำยังไม่ทำงาน)',
      });
    } else {
      logError(`lumos.push.track: ${what}`, e);
    }
    return false;
  }
}

/**
 * รอบที่เจ้าหน้าที่ส่ง AI ใหม่ให้แถวเดิมที่จบไปแล้ว (2 ธ.ค. 2569) — ติดป้าย `::g<เวลา>` ไว้ใน `client_interview_id`
 * (ผลจับกลับด้วย `client_candidate_id` ไม่เปลี่ยน) · ไม่มีป้าย = '' (แถวปกติ คีย์เดิมทุกอย่าง)
 */
export function reviveGenOf(payload: unknown): string {
  const id = payload && typeof payload === 'object' ? String((payload as Record<string, unknown>).client_interview_id ?? '') : '';
  const m = /::g(\d+)(?:::r\d+)?$/.exec(id);
  return m ? m[1] : '';
}

/**
 * คีย์กันซ้ำประจำแถว — ต้องเหมือนเดิมทุกครั้งที่ยิงแถวนี้ (รอบแรก + ทุกรอบส่งซ้ำ)
 * แถวที่ถูกส่งใหม่หลังจบแล้วต่อท้าย `-g<เวลา>` — คีย์เดิม Lumos ตอบผลเก่าแล้วไม่โทร (บทเรียนแผนติดตาม 13 ก.ย. 2569)
 */
export const idempotencyKeyForRow = (channel: LumosPushChannel, id: string, payload?: unknown) => {
  const gen = reviveGenOf(payload);
  return gen ? `${channel}-${id}-g${gen}` : `${channel}-${id}`;
};

async function pushOne(channel: LumosPushChannel, payload: Record<string, unknown>, key: string): Promise<LumosPushResponse> {
  return channel === 'interview'
    ? pushInterviews([payload as unknown as LumosPushInterviewRecord], key)
    : pushReminders([payload as unknown as LumosPushReminderRecord], key);
}

/**
 * ยิงทีละแถวและจดผล — คืนจำนวนที่ถึง/ไม่ถึง
 * `patchPayload` = ใช้กับรอบส่งซ้ำ (เลื่อนเวลานัด) · รอบแรกไม่ส่ง = payload เดิมเป๊ะ
 * `keyFor` = คีย์กันซ้ำของรอบโทรซ้ำ (ครั้งที่ต่างกันต้องคนละคีย์ ไม่งั้น Lumos ตอบผลเดิมแล้วไม่โทร) · ไม่ส่ง = คีย์ประจำแถว
 */
export async function pushQueueRowsTracked(
  channel: LumosPushChannel,
  rows: readonly LumosPushRow[],
  patchPayload?: (payload: Record<string, unknown>) => Record<string, unknown>,
  keyFor?: (id: string) => string,
): Promise<{ pushed: number; failed: number }> {
  const out = { pushed: 0, failed: 0 };
  if (rows.length === 0 || !getLumosPushConfig()) return out;
  // รายได้ + สวัสดิการ — เติมตอนยิง (แทนจังหวะ "Lumos มาดึงคิว" ที่ตายไปแล้ว · เจ้าของ 5 ต.ค. 2569) · ล้มไม่ขวางการยิง
  await enrichPayloadsWithIncome(rows.map((r) => r.payload));
  for (const row of rows) {
    if (!row.payload || typeof row.payload !== 'object') {
      out.failed += 1;
      await mark(
        `update ${queueTable} set push_state = 'push_failed', push_failed_at = coalesce(push_failed_at, now()),
                push_error = $2 where id = $1::bigint`,
        [row.id, 'ไม่มี payload ในคิว — ส่งไม่ได้'],
        'no payload',
      );
      continue;
    }
    const payload = patchPayload
      ? patchPayload({ ...(row.payload as Record<string, unknown>) })
      : (row.payload as Record<string, unknown>);
    await mark(
      `update ${queueTable}
          set push_state = 'push_pending', push_started_at = now(), push_attempts = push_attempts + 1
        where id = $1::bigint`,
      [row.id],
      'started',
    );
    try {
      const res = await pushOne(channel, payload, keyFor ? keyFor(row.id) : idempotencyKeyForRow(channel, row.id, payload));
      // 🔴 ตอบ 202 แต่ไม่รับรายการ (accepted 0 / status failed) = ไม่ถึงเหมือนกัน — ห้ามจดว่าถึง
      if (res && (res.status === 'failed' || (typeof res.accepted === 'number' && res.accepted < 1))) {
        throw new Error(`Lumos ไม่รับรายการ (status ${String(res.status)} · accepted ${String(res.accepted)})`);
      }
      out.pushed += 1;
      await mark(
        `update ${queueTable}
            set push_state = 'pushed', pushed_at = coalesce(pushed_at, now()), push_error = null
          where id = $1::bigint`,
        [row.id],
        'pushed',
      );
      // เลขอ้างอิงของ Lumos — ตัวตรวจ "Lumos รับเข้าจริงไหม" ถามต่อจากเลขนี้ (`lumosQueueImportWatch.ts` · 14 ต.ค. 2569)
      // เดิมจดแค่งานติดตาม ⇒ ใบสมัครที่ Lumos ไม่รับ เราไม่รู้จนเงียบครบ 24 ชม. · แยกคำสั่งไว้ คอลัมน์ไม่มี = แค่ไม่จด
      await mark(
        `update ${queueTable}
            set push_event_id = $2, push_accepted_at = now(),
                lumos_import_status = null, lumos_import_error = null, lumos_import_checked_at = null
          where id = $1::bigint`,
        [row.id, firstEventIdOf(res)],
        'event id',
      );
    } catch (e) {
      out.failed += 1;
      await mark(
        `update ${queueTable}
            set push_state = 'push_failed', push_failed_at = coalesce(push_failed_at, now()), push_error = $2
          where id = $1::bigint`,
        [row.id, errorSummaryText(e, 300)],
        'failed',
      );
      logWarn('lumos.push.failed', { channel, queueId: row.id, reason: errorSummaryText(e, 200) });
    }
  }
  return out;
}

/**
 * รอบแรกตอนเข้าคิว — หาแถวคิวของคนที่เพิ่งเข้า (ช่องเดียวกัน · ใบขอเดียวกัน) แล้วยิงแบบจดผล
 * ⚠️ ผู้เรียกไม่ต้องรอ (fire-and-forget แบบเดิม) — ล้มทุกกรณีต้องกลืน
 */
export async function pushQueuedRows(
  channel: LumosPushChannel,
  jobRef: string,
  personRefs: readonly string[],
): Promise<void> {
  if (personRefs.length === 0 || !getLumosPushConfig()) return;
  try {
    const { rows: all } = await dbQuery<{ id: string; payload: unknown; next_attempt_at: string | Date | null }>(
      `select id::text as id, payload, next_attempt_at from ${queueTable}
        where channel = $1 and job_ref = $2 and person_ref = any($3::text[])
        order by id`,
      [channel, jobRef, [...personRefs]],
    );
    // เลื่อนไปวันถัดไปเพราะเบอร์นี้ครบโควต้าโทรวันนี้แล้ว (เพดานวันละ 2 ครั้ง · 2 ธ.ค. 2569) — ยังไม่ยิง จด quiet_wait ให้ตัวส่งซ้ำยิงตามเวลานัด
    const notDue = all.filter((r) => r.next_attempt_at && new Date(r.next_attempt_at).getTime() > Date.now() + 5 * 60_000);
    for (const row of notDue) {
      await mark(
        `update ${queueTable} set push_state = '${QUIET_WAIT_PUSH_STATE}', push_error = null where id = $1::bigint`,
        [row.id],
        'deferred',
      );
    }
    const rows = all.filter((r) => !notDue.includes(r));
    // ช่วงห้ามโทร (เจ้าของ 24 พ.ย. 2569 ตั้ง 20:00–08:00 · เฉพาะสายผู้สมัคร) — เดิมรอบแรกยิงทันทีไม่ดูเวลา
    // ⇒ คนกรอกตอนตี 4 ถูกโทรตอนตี 4 · ตอนนี้จด `quiet_wait` ให้ตัวส่งซ้ำยิงตอนพ้นช่วง (เวลานัด = next_attempt_at ที่เข้าคิวตั้งไว้)
    // อ่านนโยบายไม่ได้ = ค่าเริ่มต้นในโค้ด (ห้าม 19:00–08:00 · 9 ธ.ค. 2569) — เข้มไว้ก่อน
    // แถวพวกนี้คือแถวที่เพิ่งเข้าคิว/ฟื้นจากยกเลิก (`added`) ⇒ จดทับ push_state เดิมได้ (แถวฟื้นอาจค้าง 'pushed' ของรอบก่อน)
    const policy = policyForQueueRef(await getCallFollowupPolicy().catch(() => DEFAULT_CALL_FOLLOWUP_POLICY), jobRef);
    if (isQuietAt(new Date(), policy)) {
      for (const row of rows) {
        await mark(
          `update ${queueTable} set push_state = '${QUIET_WAIT_PUSH_STATE}', push_error = null
            where id = $1::bigint`,
          [row.id],
          'quiet wait',
        );
      }
      logInfo('lumos.push.quietWait', { channel, jobRef, rows: rows.length });
      return;
    }
    const r = await pushQueueRowsTracked(channel, rows);
    logInfo('lumos.push', { channel, jobRef, rows: rows.length, ...r });
  } catch (e) {
    logError('lumos.push: ยิงรอบแรกไม่สำเร็จ (ตัวส่งซ้ำจะตามต่อถ้าจดสถานะไว้แล้ว)', e, { channel, jobRef });
  }
}

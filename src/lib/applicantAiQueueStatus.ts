import type { ToneKey } from '@/lib/designTokens';
import { CALL_OUTCOME_LABEL } from '@/lib/callOutcomeTone';
import type { CallOutcome } from '@/lib/callFollowupPolicy';

/**
 * ═══ ป้าย "รอ AI โทร" แบบบอกครบ — แท็บผู้สมัคร (เจ้าของ Choice 14 ต.ค. 2569 "บอกครบ + แก้คนที่ตกหล่น") ═══
 *
 * > *"รอ Ai โทรบางคนผ่านมา 2 วันแล้วนะ"*
 * เดิมแถวคิวที่ยัง `pending` ขึ้น "รอ AI โทร" เหมือนกันหมด ทั้งที่จริงแบ่งได้ 4 แบบ:
 * - ส่งรอบแรก ยังไม่มีผล → "รอ AI โทร"
 * - AI โทรแล้ว ไม่ติด ตั้งโทรซ้ำไว้ → "AI โทรแล้ว 2 ครั้ง ไม่รับสาย" + "โทรซ้ำ 15 ต.ค. 14:00"
 *   (เลยเวลานัดโทรซ้ำเกิน 15 นาทียังไม่มีผล → เตือน "นัดโทรซ้ำ … ยังไม่มีผล")
 * - AI โทรครบแล้วยังไม่ได้คำตอบ (`needs_human`) → ให้เจ้าหน้าที่โทร
 * - ส่งแล้วเงียบเกิน 24 ชม. (`push_gave_up`) หรือ Lumos ไม่รับสาย (`lumos_import_status` failed/discarded)
 *
 * `attempt_count` = ครั้งที่กำลังจะโทร (ตัวตั้งโทรซ้ำ +1 ตอนตั้ง · `callFollowup.ts`) ⇒ ระหว่างรอ โทรไปแล้ว = attempt − 1
 * ส่วน `needs_human` ที่มาจากผลโทร (ไม่ใช่ส่งแล้วเงียบ) ไม่ +1 ⇒ โทรไปแล้ว = attempt
 */
export type AiQueueKind = 'waiting' | 'first_late' | 'retry' | 'retry_late' | 'needs_human' | 'silent' | 'not_imported';

export type AiQueueStatus = {
  kind: AiQueueKind;
  label: string;
  sub: string | null;
  tone: ToneKey;
  /** สายที่ AI จะไม่โทรแล้ว หรือเลยนัดแล้วยังไม่โทร — ชิป "AI ไม่ได้ผล" */
  atRisk: boolean;
};

export type AiQueueInput = {
  last_call_status?: string | null;
  last_call_attempts?: number | null;
  last_call_next_at?: string | null;
  last_call_followup?: string | null;
  last_call_prev_outcome?: string | null;
  last_call_push_state?: string | null;
  last_call_import_status?: string | null;
  last_call_sent_at?: string | null;
  /** สายที่ส่งก่อนหน้าแล้วยังรอโทร — Lumos ไม่บอกเวลาโทร บอกแค่ที่รู้แน่ (3 พ.ย. 2569) */
  last_call_queue_ahead?: number | null;
};

/** เลยเวลานัดโทรซ้ำกี่นาทีถึงเตือน — ตัวเดียวกับงานติดตาม (`OVERDUE_ALERT_MINUTES`) */
export const AI_RETRY_LATE_MINUTES = 15;
/**
 * รอบแรกส่งถึง Lumos แล้วเงียบกี่นาทีถึงขึ้นแดง (เจ้าของ 14 ต.ค. 2569 "แก้แบบที่บอกยัง" — ยังเห็น "รอ AI โทร" ค้าง)
 * 🔴 3 พ.ย. 2569 เปลี่ยน 30 นาที → 24 ชม. (เจ้าของ Choice "อยู่ รอโทร จนครบ 24 ชม.") — วันนั้นส่ง 456 คนในชั่วโมงเดียว
 * Lumos โทรได้ราว 100 สาย/ชม. คนที่ยังรอคิวไปโผล่ "AI ไม่ได้ผล" 131 คน กดส่ง AI ซ้ำก็ข้ามหมด (อยู่ในคิวแล้ว) ⇒ เกิน 24 ชม. ค่อยนับว่าไม่ได้ผล
 */
export const AI_FIRST_LATE_MINUTES = 24 * 60;

const DATE_TIME = new Intl.DateTimeFormat('th-TH', {
  timeZone: 'Asia/Bangkok',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function whenText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? DATE_TIME.format(new Date(t)) : null;
}

function outcomeText(code: string | null | undefined): string {
  const c = (code ?? '').trim();
  return c ? (CALL_OUTCOME_LABEL[c as CallOutcome] ?? c) : '';
}

function calledText(n: number, outcome: string | null | undefined): string {
  return [`AI โทรแล้ว ${n} ครั้ง`, outcomeText(outcome)].filter(Boolean).join(' ');
}

/** null = ไม่ใช่แถวที่ยังรอฝั่ง AI (ให้ป้ายเดิมทำงาน) */
export function aiQueueStatusOf(r: AiQueueInput, now: number = Date.now()): AiQueueStatus | null {
  if (r.last_call_status !== 'pending') return null;
  const attempts = Math.max(1, Math.trunc(Number(r.last_call_attempts) || 1));
  const followup = (r.last_call_followup ?? '').trim();
  const imp = (r.last_call_import_status ?? '').trim();

  if (imp === 'failed' || imp === 'discarded') {
    const done = attempts - 1;
    return {
      kind: 'not_imported',
      label: 'Lumos ไม่รับสาย',
      sub: done > 0 ? calledText(done, r.last_call_prev_outcome) : 'AI ยังไม่ได้โทร',
      tone: 'danger',
      atRisk: true,
    };
  }

  if (followup === 'needs_human') {
    if (r.last_call_push_state === 'push_gave_up') {
      const done = attempts - 1;
      return {
        kind: 'silent',
        label: done > 0 ? calledText(done, r.last_call_prev_outcome) : 'ส่ง AI แล้วไม่มีผล',
        // 19 ต.ค. 2569 — กติกา "ส่ง AI แล้วต้อง AI" ⇒ ไม่บอกให้คนโทร · กดส่ง AI ใหม่บนแถวได้ (รอบใหม่ที่ Lumos)
        sub: done > 0 ? `รอบที่ ${attempts} ไม่มีผลเกิน 24 ชม. กดส่ง AI ใหม่ได้` : 'เกิน 24 ชม. กดส่ง AI ใหม่ได้',
        tone: 'danger',
        atRisk: true,
      };
    }
    return {
      kind: 'needs_human',
      label: calledText(attempts, r.last_call_prev_outcome),
      sub: 'ให้เจ้าหน้าที่โทร',
      tone: 'warn',
      atRisk: true,
    };
  }

  // ตั้งโทรซ้ำไว้ (retry_scheduled) หรือส่งรอบโทรซ้ำไปแล้ว (followup ว่าง แต่มีผลรอบก่อน)
  if (attempts > 1 && (followup === 'retry_scheduled' || r.last_call_prev_outcome)) {
    const at = whenText(r.last_call_next_at);
    const late =
      r.last_call_next_at != null && Date.parse(r.last_call_next_at) < now - AI_RETRY_LATE_MINUTES * 60_000;
    const label = calledText(attempts - 1, r.last_call_prev_outcome);
    if (late) {
      return { kind: 'retry_late', label, sub: `นัดโทรซ้ำ ${at} ยังไม่มีผล`, tone: 'danger', atRisk: true };
    }
    return { kind: 'retry', label, sub: at ? `โทรซ้ำ ${at}` : null, tone: 'warn', atRisk: false };
  }

  // กด "ส่ง AI ใหม่" แล้ว (ตั้งโทรซ้ำตอนนี้ · ยังไม่มีผลรอบใหม่) = รอโทร ไม่ใช่ "ยังไม่มีผล" ของรอบเก่า
  // (เจ้าของ 27 ต.ค. 2569 "พอกดส่งแล้วมันไม่หาย งงกลัวส่งซ้ำ" — แถวย้ายไปรอโทร ได้ผลแล้วค่อยแยกตามผล)
  if (followup === 'retry_scheduled') {
    const at = whenText(r.last_call_next_at);
    return { kind: 'waiting', label: 'ส่ง AI ใหม่แล้ว รอโทร', sub: at ? `โทร ${at}` : null, tone: 'neutral', atRisk: false };
  }
  // ไม่มีช่วงห้ามโทรแล้ว (9 พ.ย. 2569) — นับช้าจากเวลาส่ง
  const sent = Date.parse(r.last_call_sent_at ?? '');
  // เข้าคิวแล้วแต่นัดโทรทีหลัง (เบอร์ครบวันละ 2 ครั้ง · เจ้าของ 2 ธ.ค. 2569) = รอโทร บอกเวลาที่จะโทร
  const next = Date.parse(r.last_call_next_at ?? '');
  if (!Number.isFinite(sent) && Number.isFinite(next) && next > now) {
    return { kind: 'waiting', label: 'รอ AI โทร', sub: `โทร ${whenText(r.last_call_next_at)}`, tone: 'neutral', atRisk: false };
  }
  if (Number.isFinite(sent) && sent > now) {
    return { kind: 'waiting', label: 'รอ AI โทร', sub: `โทร ${whenText(new Date(sent).toISOString())}`, tone: 'neutral', atRisk: false };
  }
  if (Number.isFinite(sent) && sent < now - AI_FIRST_LATE_MINUTES * 60_000) {
    return { kind: 'first_late', label: 'ส่ง AI แล้ว ยังไม่มีผล', sub: `ส่ง ${whenText(r.last_call_sent_at)}`, tone: 'danger', atRisk: true };
  }
  // ส่งแล้ว รอคิว Lumos (3 พ.ย. 2569 เจ้าของ "บอกไปเลยว่าส่งกี่โมง คิวก่อนหน้าเท่าไหร่") — ไม่เดาเวลาโทร
  const parts = [
    Number.isFinite(sent) ? `ส่ง ${whenText(r.last_call_sent_at)}` : null,
    typeof r.last_call_queue_ahead === 'number' ? `คิวก่อนหน้า ${r.last_call_queue_ahead.toLocaleString('th-TH')} คน` : null,
  ].filter(Boolean);
  return { kind: 'waiting', label: 'รอ AI โทร', sub: parts.length ? parts.join(' · ') : null, tone: 'neutral', atRisk: false };
}

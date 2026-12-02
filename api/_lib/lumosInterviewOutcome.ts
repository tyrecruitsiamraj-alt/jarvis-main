/**
 * แปลศัพท์ผลโทรของ **ช่องสัมภาษณ์** ให้เป็นชุดเดียวกับช่องแจ้งเตือน
 *
 * ที่มา: ตรวจ 17 ส.ค. 2569 เจอว่าสองช่องใช้คนละคำสำหรับเรื่องเดียวกัน
 *   - ช่องแจ้งเตือน (reminder) ส่ง `confirmed` = คุยติดและเขาตอบรับ
 *   - ช่องสัมภาษณ์ (interview) ส่ง `completed` = คุยจบครบทุกคำถาม
 * `completed` **ไม่อยู่ใน `CALL_OUTCOMES`** ตัวตามงานจึงเงียบทั้งชุด: ไม่เด้งแจ้งเตือน
 * ให้เจ้าหน้าที่ · ไม่ปิดลูปโทร · ไม่บังใบขออื่น · แท็บ "รายชื่อที่สนใจ" ว่างตลอด
 * (พิสูจน์ด้วยการยิงผลจริง: แจ้งเตือน 0 ครั้ง · ถูกนับเป็น "ตอบสนใจแล้ว" 0 แถว)
 *
 * แปลที่ **ขอบทางเข้า** จุดเดียว (`lumos-interview.ts`) แล้วปลายทางทั้งหมดทำงานต่อได้เอง
 * โดยไม่ต้องรู้ว่าผลมาจากช่องไหน — ดีกว่าไปไล่เติมคำว่า `completed` ทุกที่ที่เทียบ outcome
 *
 * ⚠️ **ผลดิบที่เก็บลง `result` ยังเป็นคำเดิมของ Lumos** — ที่แปลคือค่าที่ส่งต่อให้
 * ตัวตามงาน (`last_outcome`) เท่านั้น หลักฐานว่าเขาส่งอะไรมาจริงต้องไม่ถูกทับ
 *
 * ไฟล์นี้ pure — เทสต์ที่ `tests/api/lumosInterviewOutcome.test.ts`
 */
import { isCallOutcome, type CallOutcome } from '../../src/lib/callFollowupPolicy.js';
import { stripThaiNamePrefix } from './lumosCallScript.js';

/**
 * คำของช่องสัมภาษณ์ที่ต้องแปล — คำอื่น (`declined` · `no_answer` · `busy` ·
 * `unresponsive` · `failed` · `wrong_person`) ตรงกับชุดกลางอยู่แล้ว ปล่อยผ่าน
 */
const INTERVIEW_OUTCOME_ALIAS: Record<string, CallOutcome> = {
  completed: 'confirmed',
  /**
   * 26 พ.ย. 2569 — คำที่ Lumos ส่งมาตั้งแต่ 21 ต.ค. แต่เราไม่เคยรับ (ตอบ 400) ดู `VALID_OUTCOMES` ใน `lumos-interview.ts`
   * `rejected` = ปลายทางไม่รับ ดังราว 65 วิแล้วตัด (ended_reason "SIP 487 … Request Terminated (ring 65s)") = ไม่รับสาย
   * `automated_service` = เข้าระบบฝากข้อความ ("กรุณาฝากข้อความหลังจากได้ยินเสียงสัญญาณ") = ไม่ได้คุยกับคน = ไม่รับสาย
   * `reschedule_requested` อยู่ในชุดกลางอยู่แล้ว ปล่อยผ่าน
   */
  rejected: 'no_answer',
  automated_service: 'no_answer',
};

/**
 * คืนคำที่ระบบตามงานรู้จัก · คำที่แปลไม่ได้และไม่อยู่ในชุดกลาง = `null`
 * (ผู้เรียกต้องข้ามการตามงาน ไม่ใช่เดาแทนคน — กติกาเดิมของ `applyCallFollowupToQueueRow`)
 */
export function normalizeInterviewOutcome(outcome: string | null | undefined, result?: unknown): CallOutcome | null {
  const raw = (outcome ?? '').trim();
  if (!raw) return null;
  // ขอคุยกับเจ้าหน้าที่ (27 พ.ย. 2569) — ดู `isStaffCallbackRequest`
  if (raw === 'declined' && isStaffCallbackRequest(result)) return 'confirmed';
  // คุยจบแต่ผลบอกไม่สนใจ/ยังไม่ตัดสินใจ = ใช้ผลที่ Lumos บอก (เจ้าของ 2 ธ.ค. 2569 Choice "ใช้ผลที่ Lumos บอก")
  if (raw === 'completed') {
    const verdict = interviewVerdictOf(result);
    if (verdict === 'not_interested') return 'declined';
    if (verdict === 'undecided') return 'unresponsive';
  }
  const alias = INTERVIEW_OUTCOME_ALIAS[raw];
  if (alias) return alias;
  return isCallOutcome(raw) ? raw : null;
}

/**
 * ═══ ผู้สมัครขอคุยกับเจ้าหน้าที่ (เจ้าของ Choice 27 พ.ย. 2569 "ขอคุยเจ้าหน้าที่ → ส่งให้คนโทร") ═══
 * Lumos ส่ง outcome `declined` (ไม่คุยกับ AI ต่อ) แต่แนบ `next_action.type = 'callback_requested'`
 * เช่น "ผู้สมัครขอคุยกับเจ้าหน้าที่ ควรให้คนโทรกลับ" · เดิมเราอ่านแค่ outcome ⇒ ปิดเป็นไม่สนใจ + พักเบอร์ 30 วัน
 * ไม่มีใครโทรกลับ (คุณพันธสัญญา OPL6904029 · 24 พ.ย. 2569 · ตลอดมา 47 ราย)
 * ⇒ ตัวตามงานเห็นเป็น `confirmed` (กล่องสนใจ ให้คนโทรต่อ · ไม่พักเบอร์) · ผลดิบใน `result` ยังเป็น `declined` ตามที่ Lumos ส่ง
 * เฉพาะ `declined` — `reschedule_requested` ที่แนบ callback มา AI นัดโทรใหม่เองตามกติกาเดิมอยู่แล้ว
 */
export function isStaffCallbackRequest(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const next = (result as { next_action?: unknown }).next_action;
  if (!next || typeof next !== 'object') return false;
  return (next as { type?: unknown }).type === 'callback_requested';
}

/** เหตุผลที่ Lumos แนบมากับคำขอโทรกลับ ("ผู้สมัครขอคุยกับเจ้าหน้าที่ ควรให้คนโทรกลับ") · ไม่มี = '' */
export function callbackReasonOf(result: unknown): string {
  if (!isStaffCallbackRequest(result)) return '';
  const reason = ((result as { next_action: { reason?: unknown } }).next_action).reason;
  return typeof reason === 'string' ? reason.trim() : '';
}

/**
 * ═══ ผลการตัดสินใจที่ Lumos แนบมากับสาย "คุยจบ" (`interview_outcome_status`) — เจ้าของ 2 ธ.ค. 2569 ═══
 * เดิมเราอ่านแค่ `outcome = completed` แล้วแปลเป็นสนใจทุกสาย · ตั้งแต่ 1 พ.ย. 2569 สาย assistant_closing_no_tool
 * ที่คุยจบแต่บอก not_interested 79 สาย · undecided 49 สาย ไปอยู่กล่องสนใจผิด
 * not_interested = ไม่สนใจ · undecided = คุยแล้วไม่ได้คำตอบ · อื่น ๆ (interested/ไม่มีค่า) = ตามเดิม
 */
export function interviewVerdictOf(result: unknown): 'not_interested' | 'undecided' | null {
  if (!result || typeof result !== 'object') return null;
  const v = (result as { interview_outcome_status?: unknown }).interview_outcome_status;
  return v === 'not_interested' || v === 'undecided' ? v : null;
}

/* ═══ สายหลุดกลางสัมภาษณ์ → นัดโทรกลับเองภายใน 2 ชม. (เจ้าของ 2 ธ.ค. 2569 Choice "ทำ") ═══
 * แจ้งปัญหา: คุยแล้วแต่สัมภาษณ์ไม่จบ 312 คน — เดิม unresponsive = ปิดเรื่อง ไม่โทรอีก
 * ระบบนับเองจากผลที่ Lumos ส่งมา (ended_reason + transcript + questions) ไม่ต้องรอ Lumos ทำเพิ่ม
 * pure — เทสต์ `tests/api/interviewDropCallback2569-12-02.test.ts`
 */

/** เหตุที่สายจบแบบ "คุยอยู่แล้วหลุด" (ขอคุยคน wants_human ไม่นับ — ให้คนโทร) */
export const DROP_ENDED_REASONS: ReadonlySet<string> = new Set(['candidate_disconnected', 'idle_timeout']);
/** ตอบไปแล้วอย่างน้อยกี่ข้อถึงโทรกลับ */
export const DROP_CALLBACK_MIN_ANSWERS = 3;
/**
 * โทรกลับได้ถึงรอบที่เท่าไร (นับรวมสายแรก) — เพดานของตัวเอง ไม่ผูกเพดานในหน้าตั้งค่า (ตั้งไว้ 1 ตั้งแต่ 24 พ.ย. ⇒ ไม่เคยได้โทรกลับ)
 * 3 = โทรกลับได้ 2 รอบต่อใบ แล้วชื่อไปตามกล่องปกติ (ตรงกับกล่อง "ไม่รับสาย 3 ครั้ง")
 */
export const DROP_CALLBACK_MAX_ATTEMPTS = 3;
/** โทรกลับหลังหลุดกี่นาที (ภายใน 2 ชม.) */
export const DROP_CALLBACK_AFTER_MIN = 60;
/** ช่วงที่โทรกลับได้ (เวลากรุงเทพ) — นอกช่วง = เลื่อนเป็น 09:00 */
export const DROP_CALLBACK_FROM_HOUR = 9;
export const DROP_CALLBACK_TO_HOUR = 19;

const squash = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, '') : '');

/**
 * ผู้สมัครตอบคำถามสัมภาษณ์ไปแล้วกี่ข้อ — คำถามที่ AI ถามแล้ว (ข้อความ AI มีต้นคำถามจากบท) และมีคำตอบจากผู้สมัครตามมา
 * ข้อแรก (ทัก + ยังสนใจไหม) ไม่นับ · บท/บทสนทนาไม่มี = 0
 */
export function answeredQuestionCount(result: unknown): number {
  if (!result || typeof result !== 'object') return 0;
  const r = result as { transcript?: unknown; questions?: unknown };
  const tr = Array.isArray(r.transcript) ? (r.transcript as Array<{ role?: unknown; text?: unknown }>) : [];
  const qs = Array.isArray(r.questions) ? (r.questions as unknown[]) : [];
  let answered = 0;
  for (let qi = 1; qi < qs.length; qi += 1) {
    const key = squash(qs[qi]).slice(0, 14);
    if (key.length < 6) continue;
    const at = tr.findIndex((t) => t.role === 'agent' && squash(t.text).includes(key));
    if (at < 0) continue;
    if (tr.slice(at + 1, at + 4).some((t) => t.role === 'candidate' && squash(t.text))) answered += 1;
  }
  return answered;
}

/**
 * ข้อสุดท้ายที่ผู้สมัครตอบแล้ว (ลำดับในบท) — ใช้ตัดบทโทรต่อ · ข้อแรก (ทัก) ไม่นับ · ไม่มีข้อที่ตอบ = 0
 * นับแบบเดียวกับ `answeredQuestionCount` (AI พูดต้นคำถามจากบท แล้วมีคำตอบของผู้สมัครตามมาภายใน 3 ช่วง)
 */
export function lastAnsweredQuestionIndex(result: unknown): number {
  if (!result || typeof result !== 'object') return 0;
  const r = result as { transcript?: unknown; questions?: unknown };
  const tr = Array.isArray(r.transcript) ? (r.transcript as Array<{ role?: unknown; text?: unknown }>) : [];
  const qs = Array.isArray(r.questions) ? (r.questions as unknown[]) : [];
  let last = 0;
  for (let qi = 1; qi < qs.length; qi += 1) {
    const key = squash(qs[qi]).slice(0, 14);
    if (key.length < 6) continue;
    const at = tr.findIndex((t) => t.role === 'agent' && squash(t.text).includes(key));
    if (at < 0) continue;
    if (tr.slice(at + 1, at + 4).some((t) => t.role === 'candidate' && squash(t.text))) last = qi;
  }
  return last;
}

/** ประโยคเปิดสายรอบโทรต่อ — คำของเจ้าของ (2 ธ.ค. 2569 ข้อความแจ้ง "คุยแล้วแต่สัมภาษณ์ไม่จบ") ห้ามแต่งเพิ่ม */
export const RESUME_OPENING = 'ครั้งก่อนสายหลุดไประหว่างคุย ขอคุยต่ออีกประมาณ 2 นาทีนะคะ';

/**
 * บทโทรต่อจากข้อที่ค้าง (เจ้าของ 2 ธ.ค. 2569 "AI ไม่ต้องถามข้อที่ผู้สมัครตอบไปแล้วซ้ำ ให้ถามต่อจากข้อที่ค้าง")
 * ข้อแรก = ทักชื่อ + ประโยคเปิดสาย · ต่อด้วยข้อถัดจากข้อสุดท้ายที่ตอบแล้ว (บทเดิมจากผลรอบก่อน ไม่มี = บทในคิว)
 * ตอบครบทุกข้อแล้ว = เหลือข้อปิดท้าย · อ่านบทไม่ได้ = null (ใช้บทเดิมทั้งชุด)
 */
export function buildResumeQuestions(input: {
  result: unknown;
  questions?: readonly unknown[] | null;
  candidateName?: string | null;
}): string[] | null {
  const fromResult = input.result && typeof input.result === 'object' ? (input.result as { questions?: unknown }).questions : null;
  const qs = (Array.isArray(fromResult) && fromResult.length > 0 ? fromResult : input.questions ?? [])
    .filter((q): q is string => typeof q === 'string' && q.trim().length > 0);
  if (qs.length < 2) return null;
  const last = lastAnsweredQuestionIndex({ ...(input.result as object), questions: qs });
  const rest = qs.slice(Math.min(last + 1, qs.length - 1));
  const name = (input.candidateName ?? '').trim();
  return [name ? `คุณ${name} คะ ${RESUME_OPENING}` : RESUME_OPENING, ...rest];
}

/** ป้ายบทในคิว (`lumos_dispatch_queue.script_key`) ของรอบโทรต่อ — ตัวส่งซ้ำใช้ป้ายนี้แยกจากโทรซ้ำคนไม่รับสาย */
export const RESUME_SCRIPT_KEY = 'interview_resume';

/** payload รอบโทรต่อ = payload เดิม เปลี่ยนเฉพาะ `questions` · ทำบทต่อไม่ได้ = null */
export function resumePayloadOf(payload: unknown, result: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const questions = buildResumeQuestions({
    result,
    questions: Array.isArray(p.questions) ? (p.questions as unknown[]) : null,
    candidateName: stripThaiNamePrefix(typeof p.candidate_name === 'string' ? p.candidate_name : null),
  });
  return questions ? { ...p, questions } : null;
}

/** สายนี้หลุดหลังผู้สมัครตอบไปแล้ว ≥ 3 ข้อไหม */
export function isDropAfterAnswers(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const ended = (result as { ended_reason?: unknown }).ended_reason;
  if (typeof ended !== 'string' || !DROP_ENDED_REASONS.has(ended)) return false;
  return answeredQuestionCount(result) >= DROP_CALLBACK_MIN_ANSWERS;
}

/** เวลาโทรกลับ: หลุด + 60 นาที · ก่อน 09:00 = 09:00 วันนั้น · ตั้งแต่ 19:00 = 09:00 วันถัดไป (เวลากรุงเทพ) */
export function dropCallbackAt(now: Date): Date {
  const BKK = 7 * 3_600_000;
  const at = new Date(now.getTime() + DROP_CALLBACK_AFTER_MIN * 60_000);
  const local = new Date(at.getTime() + BKK);
  const h = local.getUTCHours();
  if (h >= DROP_CALLBACK_FROM_HOUR && h < DROP_CALLBACK_TO_HOUR) return at;
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + (h >= DROP_CALLBACK_TO_HOUR ? 86_400_000 : 0);
  return new Date(day + DROP_CALLBACK_FROM_HOUR * 3_600_000 - BKK);
}

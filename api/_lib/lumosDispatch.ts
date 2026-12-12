/**
 * Lumos outbound dispatch — คิวส่งข้อมูลให้ Lumos
 *
 * เส้นทางข้อมูล:
 *   1. AI match "คนของเรา" เสร็จ → enqueue channel "reminder" **อัตโนมัติ** (green/yellow)
 *      → Lumos ดึงไปโทรตาม/แจ้งงานผ่าน GET /api/lumos/reminder/contacts
 *   2. กด "ค้นหา iRecruit" → enqueue channel "interview" **อัตโนมัติ** (green/yellow)
 *      → Lumos ดึงไปให้ AI โทรสัมภาษณ์ผ่าน GET /api/lumos/interview/candidates
 *   3. หน้า Follow — คนกรอกรายชื่อเอง → enqueue channel "reminder"
 *   4. **ส่งเองแบบเลือก** (POST /api/lumos/dispatch) — ใช้ตอนมีคนเพิ่มเข้ามาทีหลัง
 *      หรืออยากดันคนที่ auto ไม่ส่ง (เช่น tier red) เข้าคิวทันทีเพราะใบขอด่วน
 *
 * auto-send กับส่งเองใช้ตรรกะ enqueue ตัวเดียวกัน ต่างกันแค่ใครเลือกและการรายงานผล:
 *   - auto  = เลือกให้เอง (green/yellow) · error กลืน (ห้ามทำ flow matching พัง)
 *   - ส่งเอง = คนติ๊กเลือก · throw/คืนผลให้ผู้ใช้รู้ว่าเข้าคิวจริงไหม
 *
 * ทุก enqueue กันซ้ำด้วย unique (channel, job_ref, person_ref) — คนเดิมในใบเดิมส่งครั้งเดียว
 */
import { fillApplicationFromIntroCall } from './introCallFill.js';
import { isStaffKeyedApplication } from '../../src/lib/greetingCall.js';
import { KEEP_PUSH_FAILED_SQL } from '../../src/lib/followDispatchState.js';
import { dbQuery, isPgUndefinedTable } from './postgres.js';
import { isOverAge, overAgeReason } from '../../src/lib/applicantAge.js';
import { appBusOf, loadAiAgePolicy } from './aiAgePolicyStore.js';
import { callAtForPreference } from '../../src/lib/callTimePreference.js';

/**
 * ช่วงที่ผู้สมัครสะดวกให้โทร (เลือกในฟอร์มสมัคร · `extra_answers.callTime` · เจ้าของ 4 ธ.ค. 2569)
 * → เวลาเริ่มโทร (ISO) ต่อใบ · อยู่ในช่วงแล้ว/ไม่ได้เลือก/ได้ทุกช่วง = ไม่มีในแผนที่ (โทรตามปกติ) · อ่านไม่ได้ = โทรตามปกติ
 */
export async function appCallAtOf(ids: readonly string[], now: Date = new Date()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [id, pref] of await appCallTimePrefOf(ids)) {
    const at = callAtForPreference(pref, now);
    if (at) out.set(id, at.toISOString());
  }
  return out;
}

/** ช่วงที่ผู้สมัครเลือก (`extra_answers.callTime`) ต่อใบ · ไม่ได้เลือก = ไม่มีในแผนที่ · อ่านไม่ได้ = แผนที่ว่าง */
async function appCallTimePrefOf(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  try {
    const { rows } = await dbQuery<{ id: string; call_time: string | null }>(
      `select id::text as id, extra_answers->>'callTime' as call_time from ${tableInAppSchema('public_job_applications')}
        where id::text = any($1::text[]) and extra_answers ? 'callTime'`,
      [ids],
    );
    for (const r of rows) if (r.call_time) out.set(r.id, r.call_time);
  } catch {
    /* ยังไม่มีช่อง/อ่านไม่ได้ = โทรตามปกติ */
  }
  return out;
}

/**
 * ติดเพดานวันละ 2 ครั้งต่อเบอร์ → เลื่อนไปพรุ่งนี้ 09:00 **หรือช่วงที่ผู้สมัครเลือก** (เช้า/บ่าย/เย็น) ถ้า 09:00 อยู่นอกช่วง
 * (QA 12 ธ.ค. 2569 ข้อ 15 · เดิม 09:00 เสมอ ผู้สมัครที่เลือก "บ่าย" ถูกโทรตอนเช้า) · ใช้ทั้งตัวเข้าคิวและตัวยิงซ้ำ
 */
export async function cappedCallAt(personRef: string, now: Date = new Date()): Promise<Date> {
  const morning = nextMorningBangkok(now);
  const m = /^app-(.+)$/.exec(personRef);
  if (!m) return morning;
  const pref = (await appCallTimePrefOf([m[1]])).get(m[1]);
  return callAtForPreference(pref, morning) ?? morning;
}
import { AI_BLOCK_REASON } from '../../src/lib/aiBlockReasons.js';
import { spokenScriptProblem } from './spokenScriptCheck.js';
import { notifyRoles } from './appNotifications.js';
import { GREETING_JOB_REF } from '../../src/lib/greetingCall.js';
import { isRequestClosedForApply } from './requestClosedForApply.js';
import { loadApplyScriptFacts, type ApplyJobFacts } from './applyScriptFacts.js';
import { tableInAppSchema } from './schema.js';
import { errorSummaryText, logWarn, logInfo, logError } from './logger.js';
import type { FollowDispatchState } from '@/lib/followDispatchState';
import { applyCallFollowupToQueueRow, listSuppressedPhoneMap, listSuppressedPhones } from './callFollowup.js';
import { countPendingApprovalByJob, releaseDueCallBatches } from './callBatchStore.js';
import type { BoardMatchResult } from './boardCandidateMatcher.js';
import type { IrecruitMatchResult } from './irecruitCandidateMatcher.js';
import { listHeldPhones } from './candidateCallHolds.js';
import {
  fetchJobBenefitRates,
  monthlyGuaranteedIncome,
  parseJobRef,
  requestNoFromJobRef,
  speakableBenefitLine,
} from './siamrajJobBenefits.js';
import {
  phonesContactedAboutJob,
  phonesContactedAnyJob,
  phonesDeclinedThisUnit,
} from './applicationRotationSql.js';
import { toE164Thai } from './thaiPhone.js';
import { bangkokIso } from './bangkokIso.js';
import { pushQueuedRows } from './lumosPushTracking.js';
import { ensureCallScriptsFresh } from './callScriptStore.js';
import { MATCH_RANK_UNKNOWN, matchRankFromTier } from '../../src/lib/matchRank.js';
import { replaceScriptOf } from '../../src/lib/irecruitReplaceSync.js';
import { buildJobBrief, SPOKEN_START_DATE } from './lumosJobBrief.js';
import {
  activeScriptFingerprint,
  activeScriptSource,
  appendExtraInfoToPayload,
  buildExtraInfoSentence,
  buildFollowMessage,
  buildReplaceFollowMessage,
  replaceDayWord,
  buildOfferMessage,
  buildOfferQuestions,
  buildApplyQuestions,
  buildAppliedQuestions,
  buildScrapQuestions,
  buildGreetingQuestions,
  buildIntroQuestions,
  buildScreeningQuestions,
  type ApplyScriptFacts,
  type EditableScriptKey,
} from './lumosCallScript.js';
import { scrapWebByApplicationId } from './scrapApplicationWeb.js';
import { SCRAP_NAME_HIDDEN, SCRAP_NAME_MISSING } from '../../src/lib/scrapCandidates.js';
import { getCallFollowupPolicy } from './callFollowupPolicyStore.js';
import {
  CONFIRMED_FOCUS_DAYS,
  DEFAULT_CALL_FOLLOWUP_POLICY,
  shiftOutOfQuietHours,
  policyForQueueRef,
  suppressionReasonText,
} from '../../src/lib/callFollowupPolicy.js';
import {
  AI_CALL_DAY_END_HOUR,
  AI_CALL_NEXT_DAY_HOUR,
  bangkokAt,
  paceSlot,
  paceSummary,
  type AiCallPace,
  type AiCallPaceSummary,
} from '../../src/lib/aiCallPacing.js';
import { cancelPushedInterview, cancelPushedReminder, getLumosPushConfig, pushReminders } from './lumosPushClient.js';
import { firstEventIdOf } from './lumosEventId.js';
import type { LumosPushReminderRecord } from './lumosPushClient.js';
import { resolveInterviewAdminPhone } from './interviewAdminPhone.js';
import { isPlaceholderPhone } from '../../src/lib/followPhoneGuard.js';
import { staffNameOfPhone } from './followStaffName.js';
import { cancelFollowPlanAtLumos } from './followLumosCancel.js';

const queueTable = tableInAppSchema('lumos_dispatch_queue');
/** ใช้จดผล push กลับลงแถวติดตาม (dispatch_state) — ดู markFollowDispatchState */
const followEntriesTable = tableInAppSchema('follow_entries');

// ─── Utils ────────────────────────────────────────────────────────────────────

/** re-export ให้ผู้ใช้เดิมไม่พัง — ตัวจริงอยู่ที่ ./thaiPhone.ts (ตัดวง import กับ callHolds) */
export { toE164Thai };

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * ใส่ `admin_phone` ให้ทุก item ในคิวสัมภาษณ์ — เรียกครั้งเดียวต่อใบขอ (ไม่ใช่ต่อผู้สมัคร)
 * เพราะเบอร์ผู้รับผิดชอบเป็นค่าเดียวกันทั้งใบ — กันยิง DB ซ้ำต่อคน
 */
/**
 * คีย์ของตารางเจ้าหน้าที่ประจำใบ (`siamraj_unit_assignments`) จาก job ref — กติกาเดียวกับ `unitRequestNoteKey`
 * ใบจริง = เลขเปล่า · ใบล่วงหน้า = id เต็ม (เลขชนใบจริง 64%) · เดิมใช้ `requestNoFromJobRef` ที่รับแค่ใบจริง
 * ใบล่วงหน้าจึงได้เบอร์หัวหน้าสุ่มแทนคนประจำใบ (QA 12 ธ.ค. 2569 ข้อ 12)
 */
export function assignmentKeyOfJobRef(jobRef: string): string | null {
  const ref = parseJobRef(jobRef);
  if (!ref) return null;
  return ref.prequest ? jobRef.trim() : ref.no;
}

async function attachInterviewAdminPhone(
  items: Array<{ payload: LumosInterviewPayload }>,
  requestNo: string | null,
): Promise<void> {
  if (items.length === 0) return;
  const adminPhone = await resolveInterviewAdminPhone(requestNo);
  if (!adminPhone) return;
  for (const item of items) item.payload.admin_phone = adminPhone;
}

/** ป้ายตำแหน่งจากใบขอ — ใช้ในข้อความ/คำถามที่ส่งให้ Lumos */
export function jobPositionLabel(job: Record<string, unknown>, familyLabel?: string | null): string {
  const parts = [str(job.job_description_code_1), str(job.job_description_code_2)]
    .filter((v) => v && v !== 'ไม่ระบุ');
  return parts.join(' ') || str(job.staff_title_name) || (familyLabel || '').trim() || 'ตามใบขอ';
}

// ─── Payload builders (pure — มี unit test) ──────────────────────────────────

export type LumosReminderPayload = {
  client_contact_id: string;
  recipient_name: string;
  recipient_phone: string;
  /**
   * เบอร์เจ้าหน้าที่ — AI โทรหาเบอร์นี้เมื่อโทรหาผู้รับไม่สำเร็จ (E.164)
   * ⚠️ คนละเรื่องกับเบอร์ที่ AI **พูด** ให้ผู้รับโทรกลับ (อันนั้นอยู่ใน `steps[].message`)
   */
  admin_phone?: string;
  title: string;
  language: string;
  tone: string;
  steps: Array<{ type: 'remind' | 'follow_up' | 'confirmation'; message: string; scheduled_at: string }>;
};

export function buildReminderPayload(
  job: Record<string, unknown>,
  result: Pick<BoardMatchResult, 'jobId' | 'request_no'> & { job_family_label: string | null },
  match: { card_id: number; full_name: string; mobile: string | null },
  now = new Date(),
): LumosReminderPayload | null {
  const phone = toE164Thai(match.mobile);
  if (!phone || !match.full_name) return null;
  const position = jobPositionLabel(job, result.job_family_label);
  const unit = str(job.unit_name) || 'หน่วยงานของเรา';
  // วันที่ต้อง "พูดออกเสียงแล้วเข้าใจ" — เดิมส่ง 2026-08-01 ดิบ AI เลยอ่านเป็นตัวเลขเรียง
  const requiredDate = SPOKEN_START_DATE;
  // รายละเอียดงานที่ผู้สมัครถามเป็นอย่างแรกเสมอ (ที่ไหน · เวลาไหน · ต้องมีรถไหม)
  // เดิมไม่ได้บอกเลย เขาเลยต้องรอเจ้าหน้าที่โทรกลับมาตอบเรื่องพื้นฐานที่สุด
  const brief = buildJobBrief(job);
  return {
    client_contact_id: `${result.jobId}::card-${match.card_id}`,
    recipient_name: match.full_name,
    recipient_phone: phone,
    title: `แจ้งงาน ${position} — ${unit}`,
    language: 'th',
    tone: 'professional',
    steps: [
      {
        type: 'remind',
        // 🔴 ไม่มีตัวเลขรายได้ตรงนี้ — เดิมพูด `total_income` ดิบซึ่งเป็น payment_rate
        // ที่ยังไม่รู้หน่วย (รายวัน 2,608 แถวจาก 16,264) → เติมตอนเสิร์ฟจาก ERP แทน
        message: buildOfferMessage({
          candidateName: match.full_name,
          position,
          unit,
          placeForTravel: brief.workPlace || unit,
          startDate: requiredDate,
          requestNo: result.request_no || result.jobId,
          detail: brief.detail,
        }),
        scheduled_at: now.toISOString(),
      },
    ],
  };
}

export type LumosInterviewPayload = {
  client_candidate_id: string;
  client_interview_id: string;
  candidate_name: string;
  phone: string;
  /** เบอร์เจ้าหน้าที่ — AI โทรหาเมื่อโทรหาผู้สมัครไม่สำเร็จ ใส่ตอน enqueue (ดู resolveInterviewAdminPhone) */
  admin_phone?: string;
  position: string;
  scheduled_at: string;
  questions: string[];
  type: string;
  language: string;
  tone: string;
  skills?: string[];
  priority?: 'high' | 'medium' | 'low';
};

export function buildInterviewPayload(
  job: Record<string, unknown>,
  result: Pick<IrecruitMatchResult, 'jobId' | 'request_no'> & { job_family_label: string | null },
  match: { id: number; full_name: string; phone_number: string | null; job_name_th: string | null; position_name: string | null },
  now = new Date(),
  priority?: 'high' | 'medium' | 'low',
): LumosInterviewPayload | null {
  const phone = toE164Thai(match.phone_number);
  if (!phone || !match.full_name) return null;
  const position = jobPositionLabel(job, result.job_family_label);
  const unit = str(job.unit_name) || 'หน่วยงานของเรา';
  const skills = [match.job_name_th, match.position_name]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  const brief = buildJobBrief(job);
  /**
   * ฝั่ง interview ไม่มีช่องข้อความอิสระเหมือน reminder — ที่พูดได้คือ `questions`
   * จึงเอารายละเอียดงานไปผูกกับคำถามให้เป็นคำถามที่ "บอกข้อมูลไปในตัว"
   * (ถามเรื่องเดินทางโดยระบุสถานที่จริง · ถามเรื่องเวลาโดยบอกเวลาจริง)
   *
   * คนจาก iRecruit **ยังไม่ได้สมัครงานใบนี้** → บท Part 1 (สัมภาษณ์เบื้องต้น)
   */
  const placeForTravel = brief.workPlace && brief.workPlace !== unit ? brief.workPlace : unit;
  return {
    client_candidate_id: `${result.jobId}::ir-${match.id}`,
    client_interview_id: `${result.jobId}::ir-${match.id}::interview`,
    candidate_name: match.full_name,
    phone,
    position,
    scheduled_at: now.toISOString(),
    questions: buildScreeningQuestions({
      candidateName: match.full_name,
      position,
      unit,
      placeForTravel,
      workSchedule: brief.workSchedule,
      needsOwnVehicle: brief.needsOwnVehicle,
      startDate: SPOKEN_START_DATE,
    }),
    type: 'phone',
    language: 'th',
    tone: 'professional',
    ...(skills.length ? { skills } : {}),
    ...(priority ? { priority } : {}),
  };
}

/** ข้อความที่ AI จะอ่านออกเสียง — ตัดอิโมจิ/สัญลักษณ์ภาพ · ยุบช่องว่าง */
export function speechText(v: string): string {
  return v.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * payload สำหรับ **ใบสมัครจากบอร์ดรับสมัคร** (S8 · เจ้าของเคาะ 15 ส.ค. 2569:
 * "เมื่อมีคนกรอกรายชื่อเข้ามาผ่านหน้าสาธารณะ...ส่งให้ Lumos โทร" — อัตโนมัติทันทีที่กรอก)
 *
 * ใช้ช่อง interview (โทรถามความสนใจ-คัดกรอง) · personRef = `app-<uuid>`
 * ข้อมูลงานใช้ snapshot บนใบ (job_title/unit_name) — ไม่ต้องยิง ERP (เส้นนี้ถูกเรียก
 * จาก /api/public/apply ซึ่งห้ามแตะ ERP เด็ดขาด)
 */
export function buildApplicationInterviewPayload(
  app: {
    id: string;
    full_name: string;
    phone: string | null;
    job_id: string | null;
    job_title?: string | null;
    unit_name?: string | null;
    position_interest?: string | null;
  },
  now = new Date(),
  /**
   * มีค่า = ผู้สมัครกรอกเองผ่านลิงก์ ⇒ ใช้ **บทผู้สมัครผ่านลิงก์** (5 ต.ค. 2569) พร้อมพื้นที่/อายุ/รายได้ของใบขอ
   * ไม่มี = บทเสนองานแบบเดิม (ใบที่เจ้าหน้าที่คีย์/นำเข้า)
   */
  applyFacts?: ApplyJobFacts | null,
  /** ข้อมูลใบขอ (ชื่อจุดทำงาน) — ใช้ได้ทั้งบทเสนองานและบทผู้สมัครผ่านลิงก์ */
  jobFacts?: ApplyJobFacts | null,
  /** ใบที่สร้างจากรายชื่อ Scrap = ชื่อเว็บหางาน ("JobBKK"/"JobThai") ⇒ บทคนจาก Scrap (25 พ.ย. 2569) */
  scrapWeb?: string | null,
): LumosInterviewPayload | null {
  const phone = toE164Thai(app.phone);
  if (!phone || !app.full_name?.trim() || !app.job_id) return null;
  // หัวข้อประกาศบางใบมีอิโมจิ ("📍รพ.สมิติเวช") — AI อ่านออกเสียงไม่ได้/อ่านแปลก ⇒ ตัดก่อนพูด (5 ต.ค. 2569)
  // 🔴 ชื่อตำแหน่งจากใบขอก่อน (6 ต.ค. 2569) — หัวข้อประกาศบางใบยาวทั้งก้อน ("ขับรถผู้บริหารญี่ปุ่น รับนายแถวสุขุมวิท ส่งแถว…")
  const position =
    speechText(jobFacts?.positionTitle || applyFacts?.positionTitle || app.job_title || app.position_interest || '') ||
    'งานที่เปิดรับ';
  // 🔴 ชื่อจุดทำงานจากใบขอก่อน (ตรวจทั้งระบบ 10 พ.ย. 2569) — unit_name บนใบมาจากหน้าสาธารณะ ใครยิงตรงก็ใส่ข้อความเองได้
  // แล้ว AI อ่านให้คนที่ถูกโทรฟัง · ใบขออ่านไม่ได้ค่อยใช้ของบนใบ · ไม่มีทั้งคู่ = "หน่วยงานของเรา"
  const unit = speechText((jobFacts?.unitName ?? '').trim() || (app.unit_name || '').trim()) || 'หน่วยงานของเรา';
  return {
    client_candidate_id: `${app.job_id}::app-${app.id}`,
    client_interview_id: `${app.job_id}::app-${app.id}::interview`,
    candidate_name: app.full_name.trim(),
    phone,
    position,
    scheduled_at: now.toISOString(),
    // เขากรอกใบสมัครมาเองแล้ว → บท Part 2 (เสนองาน) ไม่ใช่บทแนะนำตัวหาคนแปลกหน้า
    // ⚠️ เส้นนี้ถูกเรียกจาก /api/public/apply ซึ่งห้ามยิง ERP — ข้อมูลงานมีแค่ snapshot
    // บนใบ (ไม่มีเวลาทำงาน/เงื่อนไขรถ) บทจึงสั้นกว่าเส้นอื่นโดยตั้งใจ
    questions: applyFacts
      ? buildApplyQuestions({ candidateName: app.full_name, position, unit, placeForTravel: unit, ...applyFacts })
      : scrapWeb
        ? // คนจาก Scrap ไม่ได้สมัครกับเรา — ห้ามพูด "เคยฝากใบสมัคร" (เจ้าของ 25 พ.ย. 2569)
          buildScrapQuestions({ ...keyedFacts(app.full_name, position, unit, jobFacts), web: scrapWeb })
        : // ใบที่เจ้าหน้าที่คีย์/นำเข้า = บทของตัวเอง ลำดับ Journey เดียวกับบทสมัครผ่านลิงก์ (6 ต.ค. 2569)
          buildAppliedQuestions(keyedFacts(app.full_name, position, unit, jobFacts)),
    type: 'phone',
    language: 'th',
    tone: 'professional',
  };
}

/** ค่าของบทใบที่ไม่ได้กรอกเองผ่านลิงก์ (คีย์/นำเข้า/Scrap) — ชุดเดียวกันทั้งสองบท */
function keyedFacts(candidateName: string, position: string, unit: string, jobFacts?: ApplyJobFacts | null): ApplyScriptFacts {
  return {
    candidateName,
    position,
    unit,
    workArea: jobFacts?.workArea,
    ageRange: jobFacts?.ageRange,
    monthlyIncome: jobFacts?.monthlyIncome,
    baseSalary: jobFacts?.baseSalary,
    dailyWage: jobFacts?.dailyWage,
    baseOnly: jobFacts?.baseOnly,
    benefitLine: jobFacts?.benefitLine,
    workSchedule: jobFacts?.workSchedule,
  };
}

/**
 * payload ของ **เลนสรรหา** (R2b) — คนที่ยังไม่สมัคร จาก 3 แหล่งรวมกัน
 *
 * ใช้ตัวเดียวทุกแหล่งเพื่อให้คนที่รับสายได้ยินเหมือนกันหมด (เจ้าของ: *"Format ก็ทำให้
 * มันเท่ากัน"*) — ต่างกันแค่ `ref` ที่ผูกกลับไปยังฐานต้นทาง
 * `ref` ต้องเป็น person_ref เต็ม (`ir-` / `app-` / `card-`) แล้ว client_candidate_id
 * จะออกมาเป็น `<jobId>::<ref>` = รูปแบบเดียวกับเส้นเดิมเป๊ะ
 */
export function buildRecruitLaneInterviewPayload(
  job: Record<string, unknown>,
  result: { jobId: string; job_family_label: string | null },
  candidate: { ref: string; full_name: string; phone_number: string | null; position_text: string },
  now = new Date(),
): LumosInterviewPayload | null {
  const phone = toE164Thai(candidate.phone_number);
  if (!phone || !candidate.full_name.trim() || !candidate.ref.trim()) return null;
  const position = jobPositionLabel(job, result.job_family_label);
  const unit = str(job.unit_name) || 'หน่วยงานของเรา';
  const brief = buildJobBrief(job);
  const placeForTravel = brief.workPlace && brief.workPlace !== unit ? brief.workPlace : unit;
  const skills = candidate.position_text.trim() ? [candidate.position_text.trim()] : [];
  return {
    client_candidate_id: `${result.jobId}::${candidate.ref}`,
    client_interview_id: `${result.jobId}::${candidate.ref}::interview`,
    candidate_name: candidate.full_name.trim(),
    phone,
    position,
    scheduled_at: now.toISOString(),
    // เลนสรรหา = คนที่ยังไม่ได้สมัครงานใบนี้ → บท Part 1 (สัมภาษณ์เบื้องต้น)
    questions: buildScreeningQuestions({
      candidateName: candidate.full_name,
      position,
      unit,
      placeForTravel,
      workSchedule: brief.workSchedule,
      needsOwnVehicle: brief.needsOwnVehicle,
      startDate: SPOKEN_START_DATE,
    }),
    type: 'phone',
    language: 'th',
    tone: 'professional',
    ...(skills.length ? { skills } : {}),
  };
}

/**
 * ส่งใบสมัครเข้าคิว AI โทร — ใช้ทั้งเส้น auto (ตอนกรอกเสร็จ · flag
 * APPLICATION_AUTO_DISPATCH_ENABLED) และปุ่ม manual ในกล่องงาน
 * กันชั้นเดิมครบที่ insertQueueItems (held + suppressed) · แถวยกเลิก revive ได้
 */
export async function enqueueLumosInterviewForApplications(
  jobId: string,
  applications: Array<{
    id: string;
    full_name: string;
    phone: string | null;
    job_id: string | null;
    job_title?: string | null;
    unit_name?: string | null;
    position_interest?: string | null;
    /** อายุที่ผู้สมัครกรอก — 58 ปีขึ้นไป AI ไม่โทร (`applicantAge.ts` · เจ้าของ 5 ต.ค. 2569) · ไม่รู้ = ส่งได้ */
    age?: number | null;
    /**
     * คนคีย์ใบ — `null` = ผู้สมัครกรอกเองผ่านลิงก์ ⇒ บทผู้สมัครผ่านลิงก์ (5 ต.ค. 2569)
     * มีชื่อ = เจ้าหน้าที่คีย์/นำเข้า ⇒ บทเสนองาน · ไม่ส่งคีย์นี้มา (undefined) = ไม่รู้ ⇒ บทเสนองานแบบเดิม
     */
    created_by_name?: string | null;
  }>,
  opts?: {
    autoPush?: boolean;
    /**
     * ใบที่ถูกย้ายจากใบขอปิดแล้วมาใบนี้ = AI เสนองานใหม่ (เจ้าของ 26 พ.ย. 2569 Choice "นับด้วย")
     * ⇒ เข้ากติกาเดียวกับจับคู่งาน: AI เสนอแล้วภายใน N วัน/มีงานอื่นเสนออยู่ = ไม่ส่ง · โทรรอบเดียวแล้วส่งให้คน
     */
    offerIds?: ReadonlySet<string>;
    /** เจ้าหน้าที่กดส่ง AI เอง — แถวเดิมที่จบแล้วเปิดโทรใหม่ได้ (`REVIVE_FINISHED_ON_CONFLICT` · 2 ธ.ค. 2569) */
    reviveFinished?: boolean;
    /** ส่งอัตโนมัติ (กรอกเอง · ตัวส่งซ้ำ) = โทรตามช่วงที่ผู้สมัครเลือก (`appCallAtOf` · 4 ธ.ค. 2569) · คนกดส่งเอง = ไม่ส่งค่านี้ */
    respectCallTime?: boolean;
    /** คนกดส่งเป็นก้อน — คิดเวลาโทรเสร็จ ส่วนที่เลย 19:00 เลื่อนไปวันรุ่งขึ้น 09:00 (`aiCallPacing.ts` · 9 ธ.ค. 2569) */
    pace?: boolean;
  },
): Promise<LumosDispatchOutcome> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  // อายุที่ AI ไม่โทร ตาม BU ของใบ (ตั้งค่า › อายุที่ AI ไม่โทร · 30 พ.ย. 2569) — โหลดค่าก่อนตัดสินทุกครั้ง
  await loadAiAgePolicy();
  const appBu = await appBusOf(applications.map((a) => a.id));
  const callAt = opts?.respectCallTime ? await appCallAtOf(applications.map((a) => a.id)) : new Map<string, string>();
  const skipped: LumosDispatchOutcome['skipped'] = [];
  const items: Array<{ personRef: string; payload: LumosInterviewPayload; matchRank: number | null; scheduledFor?: string | null }> = [];
  // ข้อมูลใบขอ (ชื่อจุดทำงาน · พื้นที่ · อายุ · รายได้) — อ่านครั้งเดียวต่อใบขอ มีเพดานเวลา (ล้ม = บทสั้นลง ไม่ทำให้ส่งไม่ได้)
  const applyFacts = applications.some((a) => !isOverAge(a.age, appBu.get(a.id))) ? await loadApplyScriptFacts(jobId) : null;
  const requestClosed = applyFacts?.found === false ? await isRequestClosedForApply(jobId) : false;
  // ใบจากรายชื่อ Scrap → บท "เห็นประวัติบนเว็บ …" (25 พ.ย. 2569) · ถามช่องทางจากฐานทุกใบ (บางเส้นไม่ได้ส่งคนคีย์มา)
  // อ่านไม่ได้ = ใบของ So Scraping ไม่ส่ง (ห้ามตกไปบท "เคยฝากใบสมัคร") · ใบอื่นส่งตามเดิม
  let scrapWeb = new Map<string, string>();
  let scrapWebUnread = false;
  try {
    scrapWeb = await scrapWebByApplicationId(applications.map((a) => a.id));
  } catch (e) {
    scrapWebUnread = true;
    logWarn('lumos.dispatch.scrapWeb: อ่านช่องทางไม่ได้', { error: errorSummaryText(e) });
  }
  for (const app of applications) {
    if (scrapWebUnread && app.created_by_name !== null) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: FACTS_UNREAD_REASON });
      continue;
    }
    // คนจาก Scrap ที่ไม่มีชื่อ (ซ่อนชื่อบน JobThai) — AI ต้องเรียกชื่อตอนทัก ⇒ ไม่ส่ง ให้เจ้าหน้าที่โทรเอง
    if (scrapWeb.has(app.id) && isScrapNoName(app.full_name)) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: SCRAP_NO_NAME_REASON });
      continue;
    }
    // 🔴 อายุเกิน = ไม่เข้าคิวเลย ทุกเส้น (กรอกเสร็จ · ปุ่มส่ง AI · ตัวส่งเองหลังรอเลือกวิธีโทร) — ชื่อไปกล่อง "อายุเกิน" บนแท็บผู้สมัคร
    if (isOverAge(app.age, appBu.get(app.id))) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: overAgeReason(appBu.get(app.id)) });
      continue;
    }
    // 🔴 ไม่มีรายได้ = ไม่ส่ง AI (6 ต.ค. 2569) · อ่านใบขอไม่ทัน = ไม่ส่งเหมือนกัน (fail-safe ไปทางไม่ส่ง) แต่บอกคนละเหตุ
    if (!applyFacts?.loaded) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: FACTS_UNREAD_REASON });
      continue;
    }
    // ใบขอปิดแล้ว (19 ต.ค. 2569) — เดิมตกด่านรายได้แล้วบอกผิดว่า "ยังไม่ตั้งรายได้" ทั้งที่ใบปิดไปเป็นเดือน
    if (requestClosed) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: REQUEST_CLOSED_REASON });
      continue;
    }
    // รายเดือน หรือ ค่าแรงรายวันที่ทีมตั้ง (28 ต.ค. 2569) — อย่างใดอย่างหนึ่งพอให้ AI บอกเงินได้
    if (!(Number(applyFacts.monthlyIncome) > 0) && !(Number(applyFacts.dailyWage) > 0)) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: NO_INCOME_REASON });
      continue;
    }
    const payload = buildApplicationInterviewPayload(
      app,
      undefined,
      app.created_by_name === null ? (applyFacts ?? {}) : null,
      applyFacts,
      scrapWeb.get(app.id) ?? null,
    );
    if (!payload) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: NO_PHONE_REASON });
      continue;
    }
    // ใบสมัครไม่มี tier จาก AI แมท — null = MATCH_RANK_UNKNOWN (เท่าเหลือง) ตอนเสิร์ฟ · ใบที่ย้ายมา = สายเสนองาน (ติดกติกา 30 วัน)
    items.push({ personRef: `app-${app.id}`, payload, matchRank: opts?.offerIds?.has(app.id) ? MATCH_RANK_UNKNOWN : null, scheduledFor: callAt.get(app.id) ?? null });
  }
  await attachInterviewAdminPhone(items, assignmentKeyOfJobRef(jobId));
  const { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript, pace } = await insertQueueItems('interview', jobId, items, {
    reviveFinished: opts?.reviveFinished === true,
    pace: opts?.pace === true,
  });
  const addedSet = new Set(added);
  const heldSet = new Set(held);
  /**
   * 🔴 "ไม่ได้ส่ง" ทุกเหตุผลรวมที่เดียว — เดิมนับ `duplicated` โดยตัดแค่ held/declined
   * ⇒ คนที่ถูก **พักเบอร์** หรือ **กันไว้ก่อนเพราะตรวจไม่ได้** ถูกนับเป็น "เคยส่งแล้ว"
   * ทั้งที่ไม่เคยส่ง · รายงานบนจอเลยบอกผิดทาง
   */
  const skippedSet = new Set([...held, ...suppressed, ...declined, ...guarded, ...employed, ...matchBusy, ...badScript]);
  const nameByRef = new Map(applications.map((a) => [`app-${a.id}`, a.full_name]));
  for (const ref of held) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: HELD_REASON });
  for (const ref of suppressed) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
  }
  for (const ref of declined) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: DECLINED_REASON });
  }
  for (const ref of employed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: EMPLOYED_REASON });
  for (const ref of matchBusy) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: MATCH_BUSY_REASON });
  for (const ref of badScript) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: BAD_SCRIPT_REASON });
  for (const ref of guarded) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: GUARDED_REASON });
  }
  const declinedSet = new Set(declined);
  const duplicated = items
    .map((i) => i.personRef)
    .filter((ref) => !addedSet.has(ref) && !skippedSet.has(ref));
  logInfo('lumos.dispatch.application', {
    jobId,
    requested: applications.length,
    queued: added.length,
    duplicated: duplicated.length,
    held: held.length,
    suppressed: suppressed.length,
    skipped: skipped.length,
  });
  if (opts?.autoPush && added.length > 0 && getLumosPushConfig()) {
    /**
     * 🔴 ยิงแบบจดผลทีละแถว (28 ก.ย. 2569) — **Lumos ไม่มาดึงคิวเองแล้ว** ยิงล้มครั้งเดียวเคยทำใบสมัครค้างถาวร
     * (OPL6909083 3 ใบ 2–4 วัน) · ล้ม = จด `push_failed` ให้ `lumosPushRetryWorker` ส่งซ้ำทุกนาที
     * ไม่รอให้จบก่อนตอบ — ผล enqueue ไม่ได้ขึ้นกับ push (retry ในคำขอใช้เวลาได้ ~17 วิ ไม่ควรให้คนรอ)
     */
    void pushQueuedRows('interview', jobId, added);
  }
  return { queued: added.length, duplicated, skipped, pace };
}

// ─── ทักทายทั่วไป: ใบที่ไม่ผูกใบขอ (เจ้าของ 15 ต.ค. 2569) ───────────────────

// job_ref 'greet' (ไม่ใช่ใบขอ · `src/lib/greetingCall.ts`) — ไม่มีรายได้/พื้นที่งานให้พูด ⇒ ไม่ผ่านด่านรายได้
// ตอบ "ไม่หางานแล้ว" = พักเบอร์ทุกใบขอ (`callFollowup.ts`)
export { GREETING_JOB_REF };

export function buildGreetingPayload(
  app: {
    id: string;
    full_name: string;
    phone: string | null;
    position_interest?: string | null;
    province?: string | null;
    created_by_name?: string | null;
  },
  now = new Date(),
): LumosInterviewPayload | null {
  const phone = toE164Thai(app.phone);
  if (!phone || !app.full_name?.trim()) return null;
  return {
    client_candidate_id: `${GREETING_JOB_REF}::app-${app.id}`,
    client_interview_id: `${GREETING_JOB_REF}::app-${app.id}::interview`,
    candidate_name: app.full_name.trim(),
    phone,
    position: speechText(app.position_interest || '') || 'งานที่เปิดรับ',
    scheduled_at: now.toISOString(),
    questions: isStaffKeyedApplication(app.created_by_name)
      ? buildIntroQuestions({ candidateName: app.full_name })
      : buildGreetingQuestions({
          candidateName: app.full_name,
          positionInterest: app.position_interest,
          province: app.province,
        }),
    type: 'phone',
    language: 'th',
    tone: 'professional',
  };
}

/**
 * ส่งบททักทายทั่วไปเข้าคิว AI (ปุ่มส่ง AI → เลือก "ให้ AI ทักทายถามก่อน") — คอขวด `insertQueueItems` ตัวเดิม
 * (ด่านคนถือเบอร์ · เบอร์ที่พัก · ปฏิเสธ ครบ) · อายุเกิน = ไม่ส่ง
 */
export async function enqueueLumosGreetingForApplications(
  applications: Array<{
    id: string;
    full_name: string;
    phone: string | null;
    position_interest?: string | null;
    province?: string | null;
    age?: number | null;
    created_by_name?: string | null;
  }>,
  opts?: {
    autoPush?: boolean;
    /** เจ้าหน้าที่กดส่งเอง (2 ธ.ค. 2569) */ reviveFinished?: boolean;
    /** โทรตามช่วงที่ผู้สมัครเลือก (4 ธ.ค. 2569) */ respectCallTime?: boolean;
    /** คนกดส่งเป็นก้อน — คิดเวลาโทรเสร็จ (9 ธ.ค. 2569) */ pace?: boolean;
  },
): Promise<LumosDispatchOutcome> {
  await ensureCallScriptsFresh();
  await loadAiAgePolicy();
  const appBu = await appBusOf(applications.map((a) => a.id));
  const callAt = opts?.respectCallTime ? await appCallAtOf(applications.map((a) => a.id)) : new Map<string, string>();
  const skipped: LumosDispatchOutcome['skipped'] = [];
  const items: Array<{ personRef: string; payload: LumosInterviewPayload; matchRank: number | null; scheduledFor?: string | null }> = [];
  for (const app of applications) {
    if (isOverAge(app.age, appBu.get(app.id))) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: overAgeReason(appBu.get(app.id)) });
      continue;
    }
    const payload = buildGreetingPayload(app);
    if (!payload) {
      skipped.push({ ref: `app-${app.id}`, name: app.full_name, reason: NO_PHONE_REASON });
      continue;
    }
    items.push({ personRef: `app-${app.id}`, payload, matchRank: null, scheduledFor: callAt.get(app.id) ?? null });
  }
  await attachInterviewAdminPhone(items, null);
  const { added, held, suppressed, declined, guarded, employed, suppressedWhy, badScript, pace } = await insertQueueItems('interview', GREETING_JOB_REF, items, {
    reviveFinished: opts?.reviveFinished === true,
    pace: opts?.pace === true,
  });
  const nameByRef = new Map(applications.map((a) => [`app-${a.id}`, a.full_name]));
  const reasons: Array<[readonly string[], string]> = [
    [held, HELD_REASON],
    [declined, DECLINED_REASON],
    [guarded, GUARDED_REASON],
    [employed, EMPLOYED_REASON],
    [badScript, BAD_SCRIPT_REASON],
  ];
  for (const [refs, reason] of reasons) {
    for (const ref of refs) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason });
  }
  for (const ref of suppressed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
  const done = new Set([...added, ...held, ...suppressed, ...declined, ...guarded, ...employed, ...badScript]);
  const duplicated = items.map((i) => i.personRef).filter((ref) => !done.has(ref));
  logInfo('lumos.dispatch.greeting', { requested: applications.length, queued: added.length, skipped: skipped.length });
  if (opts?.autoPush && added.length > 0 && getLumosPushConfig()) {
    void pushQueuedRows('interview', GREETING_JOB_REF, added);
  }
  return { queued: added.length, duplicated, skipped, pace };
}

// ─── Enqueue (คนกดส่งเอง — ต้องรายงานผลกลับให้ผู้ใช้) ───────────────────────

/**
 * ชื่อคีย์ของเบอร์ใน payload — **ต่างกันตามช่อง**
 * reminder (คนของเรา) ใช้ `recipient_phone` · interview (iRecruit) ใช้ `phone`
 *
 * ⚠️ เดิมอ่านแค่ `recipient_phone` → ฝั่ง iRecruit ได้ null ทุกแถว แปลว่า
 * **ล็อก "รับไปโทรเอง" และการพักเบอร์ไม่เคยมีผลกับช่อง interview เลย**
 * (โค้ดข้ามการเช็คทั้งสองอย่างเมื่อไม่มีเบอร์) — อาการคือ AI โทรทับคนที่เจ้าหน้าที่
 * รับไปโทรเองอยู่ และโทรหาคนที่บอกว่า "ไม่หางานแล้ว" เฉพาะทางฝั่ง iRecruit
 * ที่เดียวกับที่ `phoneFromPayload()` ใน callFollowup.ts อ่านครบทั้งสองคีย์อยู่แล้ว
 */
const PAYLOAD_PHONE_KEYS = ['recipient_phone', 'phone'] as const;

/** เบอร์ผู้รับใน payload ฝั่ง SQL — ต้องตรงกับ PAYLOAD_PHONE_KEYS เสมอ */
const phoneExprFor = (alias: string): string =>
  `coalesce(${PAYLOAD_PHONE_KEYS.map((k) => `${alias}.payload->>'${k}'`).join(', ')})`;

/** อ่านเบอร์ผู้รับออกจาก payload — ใช้เทียบกับล็อก "รับไปโทรเอง" และรายการพักเบอร์ */
function payloadPhone(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  for (const key of PAYLOAD_PHONE_KEYS) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

/**
 * on-conflict ที่ **ชุบชีวิตแถวที่ถูกยกเลิก** แทนการเงียบ (`do nothing` เดิม)
 *
 * ⚠️ unique `(channel, job_ref, person_ref)` เป็น constraint เต็มตาราง (migration 059)
 * แถว `cancelled` จึงยังกินสิทธิ์คู่ (คน, ใบ) นั้นอยู่ · `do nothing` เดิมทำให้ส่งซ้ำ
 * คนเดิม+ใบเดิมไม่ได้เลย — เงียบ ๆ ได้ 0 แถว (เจอตอนล้างคิว 4,849 แถวเป็น cancelled)
 *
 * `where ... status = 'cancelled'` = revive เฉพาะแถวที่ยกเลิกแล้ว · แถว active
 * (pending/delivered/มีผล) ยังกันซ้ำเหมือนเดิม (update ไม่ผ่านเงื่อนไข → ไม่ returning →
 * นับเป็น duplicated) · **ต้อง reset `result` + `delivery_count` ด้วย** ไม่งั้น
 * `takePendingLumosItems()` ไม่หยิบ (มันกรอง `result is null` และ `delivery_count < MAX`)
 */
// ⚠️ **ห้ามเพิ่ม first_delivered_at / first_result_at / last_result_at ลงรายการ reset นี้**
// (migration 088) — สามคอลัมน์นั้นคือหลักฐานประวัติแบบเขียนครั้งเดียว ใช้คิด "โทรแล้ว/
// เวลารอโทร" บน dashboard · revive แล้วล้าง = ประวัติการโทรจริงหายเงียบ (มีเทสต์ guard คุม)
const REVIVE_CANCELLED_SET = `set status = 'pending', result = null, last_outcome = null,
        delivered_at = null, delivery_count = 0, attempt_count = 1,
        followup_state = null, next_attempt_at = excluded.next_attempt_at,
        payload = excluded.payload, updated_at = now()`;
const REVIVE_CANCELLED_ON_CONFLICT = `on conflict (channel, job_ref, person_ref) do update
        ${REVIVE_CANCELLED_SET}, match_rank = excluded.match_rank
        where ${queueTable}.status = 'cancelled'`;
const REVIVE_CANCELLED_ON_CONFLICT_NO_RANK = `on conflict (channel, job_ref, person_ref) do update
        ${REVIVE_CANCELLED_SET}
        where ${queueTable}.status = 'cancelled'`;

/**
 * ═══ เจ้าหน้าที่กด "ส่ง AI" เอง = เปิดแถวที่ **จบแล้ว** ให้โทรใหม่ด้วย (2 ธ.ค. 2569) ═══
 * แจ้งปัญหา: ส่ง AI แล้วถูกข้าม 198 คน "อยู่ในคิว AI อยู่แล้ว" ทั้งที่แถวเดิมจบไปแล้ว
 * (นายอัสรี ดามิ คิว 44175 · failed/no_answer 29 พ.ย. — ไม่มีอะไรรอโทร) ต้นเหตุ: revive แค่ `cancelled`
 * ⇒ `failed`/`completed` ของคู่ (คน, ใบ) เดิมกินสิทธิ์ไว้ แล้วถูกนับเป็น duplicated
 * ยังอยู่ในคิวจริง = `pending` (รอโทร/รอรอบถัดไป) · `delivered` (Lumos ถือสายอยู่) → กันซ้ำเหมือนเดิม
 * 🔴 ใช้ได้เฉพาะเส้นที่คนกดเอง (`application-call-choice`) — ตัวส่งอัตโนมัติ (ทุก 5 นาที/รายได้พร้อม/รอเลือกวิธีโทร)
 * ใช้ตัวเดิม ไม่งั้นมันวนโทรคนที่จบไปแล้วทุกรอบ · ประวัติ first_result_at / last_result_at ไม่ถูกล้าง (ชุด SET เดียวกัน)
 */
/**
 * ส่งใหม่หลังจบแล้ว = **นับครั้งต่อ** ไม่เริ่ม 1 ใหม่ (เจ้าของ 2 ธ.ค. 2569 "ส่งครบ 3 ครั้งย้ายชื่อไปเลย")
 * เดิมรีเซ็ตเป็น 1 ทุกครั้ง ⇒ กดส่ง AI ซ้ำกี่รอบก็ยังนับ 1 ชื่อไม่เคยถึงกล่อง "ไม่รับสาย 3 ครั้ง"
 * แถวที่ถูกยกเลิก (ยังไม่เคยโทรจริง) = 1 ตามเดิม
 */
const REVIVE_FINISHED_SET = REVIVE_CANCELLED_SET.replace(
  'attempt_count = 1',
  `attempt_count = case when ${queueTable}.status = 'cancelled' then 1 else coalesce(${queueTable}.attempt_count, 1) + 1 end`,
);
const REVIVE_FINISHED_ON_CONFLICT = `on conflict (channel, job_ref, person_ref) do update
        ${REVIVE_FINISHED_SET}, match_rank = excluded.match_rank
        where ${queueTable}.status in ('cancelled', 'failed', 'completed')`;
const REVIVE_FINISHED_ON_CONFLICT_NO_RANK = `on conflict (channel, job_ref, person_ref) do update
        ${REVIVE_FINISHED_SET}
        where ${queueTable}.status in ('cancelled', 'failed', 'completed')`;

/**
 * insert คิว — คืน ref ที่เข้าคิวใหม่จริง (`added`) กับ ref ที่ไม่ส่งเพราะคนถือไปโทรเอง (`held`)
 *
 * **คอขวดเดียวของการเข้าคิวทุกเส้น** (auto / คนติ๊กเลือก / หน้า Follow) — กรองล็อกที่นี่
 * ที่เดียวจึงครอบทุกทางเข้า: เบอร์ที่เจ้าหน้าที่กด "รับไปโทรเอง" ไว้ AI จะไม่แตะ
 * ตารางล็อกยังไม่ถูก migrate ก็ไม่พัง — listHeldPhones() คืนเซ็ตว่าง
 */
/**
 * 🔴 กันเสนอซ้ำใบที่เคยปฏิเสธ — **ถาวร** (เจ้าของสั่ง 16 ส.ค. 2569) วางที่คอขวดนี้
 * เพื่อครอบทุกทางเข้า (auto / คนติ๊กเลือก / เส้นชวนกลับ) · ยกเว้น job_ref='follow'
 * (ตารางโทรตามคนละเรื่อง — ปฏิเสธหัวข้อหนึ่งไม่ได้แปลว่าห้ามตามเรื่องอื่นตลอดไป)
 */
/**
 * ═══ "สายนี้ AI ใช้บทชุดไหน" ═══
 *
 * เดาได้จากคอขวดเข้าคิวโดยไม่ต้องให้ทุกจุดที่เรียกส่งมาเอง:
 *   ช่อง interview            → บทสัมภาษณ์เบื้องต้น (คนยังไม่ได้สมัครใบนี้)
 *   ช่อง reminder + job_ref 'follow' → บทติดตาม (งานตามนัดที่เจ้าหน้าที่ตั้งเอง)
 *   ช่อง reminder อื่น ๆ       → บทเสนองาน (คนที่ติดต่อเรามาแล้ว)
 *
 * ⚠️ ผูกกับกติกา `job_ref='follow'` ที่ใช้อยู่แล้วในไฟล์นี้ (ดูตัวกรอง "ปฏิเสธถาวร")
 * เปลี่ยนค่านั้นเมื่อไหร่ ต้องแก้ที่นี่ด้วย
 */
function scriptKeyFor(channel: 'reminder' | 'interview', jobRef: string): EditableScriptKey {
  if (channel === 'interview') return jobRef === GREETING_JOB_REF ? 'greet' : 'interview';
  return jobRef === 'follow' ? 'follow' : 'offer';
}

/**
 * จดป้ายบทลงแถวคิว — **แยกจาก insert โดยตั้งใจ**
 *
 * 🔴 ห้ามให้เรื่องนี้ทำให้คิวเข้าไม่ได้ · เป็นข้อมูลไว้ย้อนตรวจ ไม่ใช่ของที่สายต้องใช้
 * ⇒ ยังไม่ได้รัน migration 112 ก็แค่ไม่มีป้าย คิวเดินปกติ (แพตเทิร์นเดียวกับ
 *   `first_delivered_at` ของ 088)
 * 🔴 **ไม่ยัดลง payload** เพราะ payload ถูกส่งให้ Lumos ทั้งก้อน และ Lumos กลืน field
 *   ที่ไม่รู้จักแบบเงียบ ๆ — เพิ่มเข้า payload ได้ต่อเมื่อฝั่งนั้นยืนยันว่ารับได้
 */
/**
 * งานติดตามหนึ่งแถวใช้ **สองบท** (สายแรก + รอบถัดไป) — ป้ายจึงต้องครอบทั้งคู่
 * ไม่งั้นแก้บทรอบสองแล้วลายนิ้วมือไม่ขยับ ย้อนดูไม่รู้ว่าเปลี่ยนอะไรไป
 */
function dispatchScriptFingerprint(key: EditableScriptKey): string {
  if (key !== 'follow') return activeScriptFingerprint(key);
  return `${activeScriptFingerprint('follow')}+${activeScriptFingerprint('follow_repeat')}`;
}

/** แก้บทไหนก็ตามในงานติดตาม ถือว่าเป็นฉบับแก้ */
function dispatchScriptSource(key: EditableScriptKey): 'default' | 'custom' {
  if (key !== 'follow') return activeScriptSource(key);
  return activeScriptSource('follow') === 'custom' || activeScriptSource('follow_repeat') === 'custom'
    ? 'custom'
    : 'default';
}

async function stampScriptTag(
  ids: number[],
  channel: 'reminder' | 'interview',
  jobRef: string,
): Promise<void> {
  if (ids.length === 0) return;
  const key = scriptKeyFor(channel, jobRef);
  try {
    await dbQuery(
      `update ${queueTable}
          set script_key = $2, script_source = $3, script_fingerprint = $4
        where id = any($1::bigint[])`,
      [ids, key, dispatchScriptSource(key), dispatchScriptFingerprint(key)],
    );
  } catch (e) {
    if (!isUndefinedColumnError(e)) throw e;
    logError('lumos.queue.script_tag.missing', {
      hint: 'ยังไม่ได้รัน migration 112 — คิวเดินปกติแต่ไม่มีป้ายบอกว่าใช้บทไหน',
    });
  }
}

/**
 * ═══ ได้งานแล้ว = ห้ามส่ง AI เสนองาน (เจ้าของ 25 พ.ย. 2569 "คนที่ได้งานแล้วห้ามส่ง AI เสนองาน") ═══
 * เคสจริง: วรรณา เริ่มงาน 24/11 (มีสายติดตามเริ่มงาน · ERP ยังไม่แจ้งเข้า การ์ดยังอยู่ในกอง) → กด "หาคนเพิ่ม + ส่ง AI โทร"
 * ของใบอื่น 25/11 09:51 AI โทรเสนองานใหม่
 * นิยาม: เบอร์มีสายติดตามงาน (เริ่มงาน · ส่งคนแทน · เรียนงาน · ดูแลหลังเริ่มงาน) ที่ไม่ถูกยกเลิก ภายใน `EMPLOYED_FOLLOW_DAYS` วัน
 * ยกเว้นผลล่าสุดของเบอร์นั้นคือ "ไม่ไปเริ่มงาน" (`no_show_start`) — คนนั้นยังหางานอยู่
 * วางที่ `insertQueueItems` ⇒ ครอบทุกเส้นเสนองาน (กดส่งเอง · ส่งทั้งชุด · ตัวส่งอัตโนมัติ · ชุดโทร)
 */
export const EMPLOYED_FOLLOW_DAYS = 60;
export async function phonesWithWork(phones: readonly string[]): Promise<Set<string>> {
  const list = [...new Set(phones.filter(Boolean))];
  if (list.length === 0) return new Set();
  const { rows } = await dbQuery<{ phone: string }>(
    `select f.recipient_phone as phone
       from ${followEntriesTable} f
      where f.recipient_phone = any($1::text[])
        and f.cancelled_at is null
        and f.scheduled_at > now() - make_interval(days => $2)
      group by f.recipient_phone
     having coalesce((array_agg(f.outcome_code order by coalesce(f.completed_at, f.scheduled_at) desc)
                       filter (where f.outcome_code is not null))[1], '') <> 'no_show_start'`,
    [list, EMPLOYED_FOLLOW_DAYS],
  );
  return new Set(rows.map((r) => r.phone));
}

/**
 * 🔴 จับคู่งาน: **AI เสนองานคนนี้ไปแล้วใน N วัน (ตั้งค่า `matchOfferCooldownDays` · ค่าเริ่ม 30) = ส่ง AI อีกไม่ได้ · มีใบอื่นเสนอค้าง = ยังไม่ส่ง** (เจ้าของ 25 พ.ย. 2569
 * "ถ้า Ai เสนอไปแล้วภายใน 30 วันส่ง Ai อีกไม่ได้ดีกว่าไหม" + Choice "ติดด้วย ทุกทาง" — รวมปุ่มส่ง AI ที่เจ้าหน้าที่กดเอง)
 * เจอจริง: คนเดียวถูกจับคู่ 113 ใบ · คน "ไม่ได้สมัคร" โดนโทร 6 ครั้งจาก 2 ใบในวันเดียว
 * ⚠️ ด่านนี้ต้องอยู่ตอนเข้าคิว — สายจับคู่ส่งเข้า Lumos ทันที (push) ตัวกันตอนเสิร์ฟ (`buildTakePendingSql`) ไม่ได้ใช้
 * ใช้เฉพาะแถวจับคู่ (`match_rank` มีค่า) · ผู้สมัครที่กรอกเองไม่โดน · อยากคุยกับคนนั้น = เจ้าหน้าที่ "เก็บไปโทรเอง"
 * คืนเหตุต่อเบอร์: open = มีใบอื่นเสนออยู่ยังไม่มีผล · recent = AI โทรเสนองาน (จับคู่) ได้ผลแล้วใน `cooldownDays` วัน
 */
export async function phonesBusyForMatchOffer(
  phones: readonly string[],
  jobRef: string,
  cooldownDays: number,
): Promise<Map<string, 'open' | 'recent'>> {
  const list = [...new Set(phones.filter(Boolean))];
  const out = new Map<string, 'open' | 'recent'>();
  if (list.length === 0) return out;
  const ph = phoneExprFor('q');
  const { rows } = await dbQuery<{ phone: string; reason: 'open' | 'recent' }>(
    `select ${ph} as phone,
            case when bool_or(q.status in ('pending', 'delivered') and q.result is null and q.last_outcome is null and q.job_ref <> $2)
                 then 'open' else 'recent' end as reason
       from ${queueTable} q
      where q.match_rank is not null
        and ${ph} = any($1::text[])
        and (
          (q.status in ('pending', 'delivered') and q.result is null and q.last_outcome is null and q.job_ref <> $2)
          or ((q.result is not null or q.last_outcome is not null)
              and coalesce(q.last_result_at, q.first_result_at, q.updated_at) >= now() - make_interval(days => $3::int))
        )
      group by ${ph}`,
    [list, jobRef, Math.max(1, Math.round(cooldownDays))],
  );
  for (const r of rows) out.set(r.phone, r.reason);
  return out;
}

/**
 * 🔴 AI โทรเบอร์เดียวได้ไม่เกินวันละ `AI_CALLS_PER_PHONE_PER_DAY` ครั้ง (เจ้าของ 2 ธ.ค. 2569 Choice "ไม่เกิน 2 ครั้ง/วัน")
 * นับสายสัมภาษณ์ของวันนี้ (เวลากรุงเทพ) = ผลที่ Lumos ส่งกลับวันนี้ (นับต่อสาย `interview_id`) + สายที่ส่งไปวันนี้แล้วยังรอผล
 * ครบแล้ว = ไม่ทิ้ง ไม่ข้าม: เข้าคิวไว้แล้วเลื่อนไปโทรวันถัดไป 09:00 (ชื่อขึ้น "รอโทร" ไม่ค้างในกล่องที่ต้องทำ)
 */
export const AI_CALLS_PER_PHONE_PER_DAY = 2;
const resultInboxTable = tableInAppSchema('lumos_result_inbox');
export async function aiCallsTodayByPhone(phones: readonly string[]): Promise<Map<string, number>> {
  const list = [...new Set(phones.filter(Boolean))];
  const out = new Map<string, number>();
  if (list.length === 0) return out;
  const ph = phoneExprFor('q');
  const { rows } = await dbQuery<{ phone: string; n: number }>(
    `with today as (select (now() at time zone 'Asia/Bangkok')::date as d)
     select phone, count(*)::int as n from (
       select distinct i.payload->>'phone' as phone, coalesce(i.payload->>'interview_id', i.id::text) as k
         from ${resultInboxTable} i, today
        where i.channel = 'interview' and i.payload->>'phone' = any($1::text[])
          and (i.received_at at time zone 'Asia/Bangkok')::date = today.d
       union
       select ${ph} as phone, 'q' || q.id::text as k
         from ${queueTable} q, today
        where q.channel = 'interview' and q.status in ('pending', 'delivered') and q.result is null
          and q.push_state = 'pushed' and ${ph} = any($1::text[])
          and (q.push_started_at at time zone 'Asia/Bangkok')::date = today.d
          -- ผลของรอบที่ส่งไปมาแล้ว (นับจากกล่องผลข้างบนแล้ว) — แถวที่ถูกตั้งโทรซ้ำกลับเป็น pending/result null ห้ามนับซ้ำ (QA 5 ธ.ค. 2569)
          and (q.last_result_at is null or q.last_result_at < q.push_started_at)
     ) x group by phone`,
    [list],
  );
  for (const r of rows) out.set(r.phone, Number(r.n) || 0);
  return out;
}

/**
 * สายสัมภาษณ์ที่ยังรอโทร (ไม่รวมงานติดตาม) ณ ตอนนี้ — ใช้คิดเวลาโทรเสร็จตอนกดส่ง AI เป็นก้อน (`src/lib/aiCallPacing.ts` · 9 ธ.ค. 2569)
 * `today` = ส่งแล้วยังไม่มีผล + รอส่งก่อน 19:00 ของวัน `startAt` · `next` = เลื่อนไปวันรุ่งขึ้น 09:00 เป็นต้นไปแล้ว
 * นับแถวที่ขยับใน 20 ชม. ล่าสุด + แถวที่ตั้งเวลาโทรไว้ข้างหน้า — แถวค้างเก่าที่ Lumos ไม่เคยตอบไม่ทำให้ทั้งวันเต็ม
 */
export async function aiCallBacklog(startAt: Date): Promise<{ today: number; next: number }> {
  const { rows } = await dbQuery<{ today: number; next: number }>(
    `select count(*) filter (where coalesce(q.next_attempt_at, now()) < $1::timestamptz)::int as today,
            count(*) filter (where q.next_attempt_at >= $2::timestamptz)::int as next
       from ${queueTable} q
      where q.channel = 'interview' and q.job_ref <> 'follow'
        and q.status in ('pending', 'delivered') and q.result is null
        -- แถวที่ตั้งเวลาโทรไว้ข้างหน้า (เลื่อนข้ามวัน/ติดเพดาน) นับเสมอ ไม่ว่าจะเข้าคิวมานานแค่ไหน
        -- เดิมหลุดจากยอดหลัง 20 ชม. เพราะตอนเลื่อนไม่แตะ updated_at ⇒ เวลาโทรเสร็จที่โชว์เร็วกว่าจริง (QA 12 ธ.ค. 2569 ข้อ 5)
        and (q.next_attempt_at > now()
             or greatest(q.created_at, q.updated_at, coalesce(q.push_accepted_at, q.created_at)) >= now() - interval '20 hours')`,
    [bangkokAt(startAt, AI_CALL_DAY_END_HOUR).toISOString(), bangkokAt(startAt, AI_CALL_NEXT_DAY_HOUR, 1).toISOString()],
  );
  return { today: Number(rows[0]?.today) || 0, next: Number(rows[0]?.next) || 0 };
}

/** 09:00 ของวันถัดไป (เวลากรุงเทพ) */
export function nextMorningBangkok(now: Date = new Date()): Date {
  const BKK = 7 * 3_600_000;
  const local = new Date(now.getTime() + BKK);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 9) - BKK);
}

async function insertQueueItems(
  channel: 'reminder' | 'interview',
  jobRef: string,
  /**
   * `matchRank` = ลำดับจาก tier ของ AI (ดู src/lib/matchRank.ts) · ไม่ส่ง = ท้ายแถว
   * `scheduledFor` = เวลาที่ **เร็วสุด**ที่จะเสิร์ฟแถวนี้ให้ Lumos (ISO) — ใช้กับ Follow
   * ตั้งตาราง (แถววันอนาคตต้องไม่ถูกเสิร์ฟ+bump มาโทรวันนี้) · จะ max กับ quiet-hours
   */
  items: Array<{ personRef: string; payload: unknown; matchRank?: number | null; scheduledFor?: string | null }>,
  /**
   * `reviveFinished` = เจ้าหน้าที่กดส่งเอง เปิดแถวที่จบแล้ว (failed/completed) ให้โทรใหม่ — ตัวส่งอัตโนมัติห้ามใช้
   * `pace` = กดส่งเป็นก้อน: คิดเวลาโทรเสร็จจาก 200 สาย/ชม. ส่วนที่เลย 19:00 เลื่อนไปวันรุ่งขึ้น 09:00 (`aiCallPacing.ts` · 9 ธ.ค. 2569)
   */
  insertOpts?: { reviveFinished?: boolean; pace?: boolean },
): Promise<{
  added: string[];
  held: string[];
  suppressed: string[];
  declined: string[];
  /**
   * 🔴 **กันไว้ก่อนเพราะ "ตรวจไม่ได้" ไม่ใช่ "ติดเงื่อนไข"** (แยกออกมา 25 ส.ค. 2569)
   *
   * เดิมเคสนี้ถูกยัดรวมไปกับ `held` ทำให้รายงานบอกว่า "เจ้าหน้าที่รับไปโทรเอง"
   * ทั้งที่ไม่มีใครรับ · ตามหาสาเหตุไม่เจอเลยว่างานหายไปไหน
   * (เจอจริง: รายการติดตาม 24 ส.ค. 2569 ไม่เข้าคิวโดยไม่มีใครรู้)
   *
   * ต่างกันตรง **แก้ได้ไหม**: `held` ต้องรอเจ้าหน้าที่ปล่อยเบอร์ ·
   * `guarded` แค่ลองส่งใหม่ก็ผ่าน (ตอนนั้นอ่านตารางไม่ได้ชั่วคราว)
   */
  guarded: string[];
  /** ได้งานแล้ว (`phonesWithWork`) — สายเสนองานไม่ส่ง · ไม่มีผลกับสายติดตาม (เจ้าของ 25 พ.ย. 2569) */
  employed: string[];
  /** จับคู่งาน: AI เสนองานคนนี้ไปแล้วใน N วัน (ตั้งค่า) / มีใบอื่นเสนออยู่ (`phonesBusyForMatchOffer` · 25 พ.ย. 2569) */
  matchBusy: string[];
  /** เหตุจริงของคนใน `suppressed` (personRef → คำบนจอ) */
  suppressedWhy: Map<string, string>;
  /** คำที่ AI จะพูดมี { } เหลือ หรือ "คุณคุณ" — ไม่เข้าคิว + แจ้งทีม (`spokenScriptProblem` · 8 ธ.ค. 2569) */
  badScript: string[];
  /** มีเมื่อ `insertOpts.pace` — โทรเสร็จกี่โมง · เลื่อนไปวันรุ่งขึ้นกี่สาย */
  pace?: AiCallPaceSummary | null;
}> {
  const added: string[] = [];
  /** id ของแถวที่เพิ่ง insert สำเร็จ — ใช้จดป้ายบทท้ายลูป */
  const insertedIds: number[] = [];
  const held: string[] = [];
  const suppressed: string[] = [];
  const guarded: string[] = [];
  const declined: string[] = [];
  const employed: string[] = [];
  const matchBusy: string[] = [];
  /** เหตุจริงของเบอร์ที่ถูกพัก ต่อคน (26 พ.ย. 2569) — ไม่มี = ใช้ `SUPPRESSED_REASON` */
  const suppressedWhy = new Map<string, string>();
  const badScript: string[] = [];
  const badScriptWhy: string[] = [];
  if (items.length === 0) return { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript };

  let heldPhones: Set<string>;
  try {
    heldPhones = await listHeldPhones();
  } catch {
    // อ่านล็อกไม่ได้ = ไม่กรอง ดีกว่าหยุดส่งงานทั้งระบบ (เสี่ยงโทรซ้ำ < เสี่ยงงานไม่วิ่ง)
    heldPhones = new Set();
  }

  // เบอร์ที่ถูกพัก ("ไม่หางานแล้ว" / เบอร์เสีย) — ห้ามโทรอีกไม่ว่าจากใบขอไหน
  // อันนี้ต่างจากล็อก: ถ้าอ่านไม่ได้ต้อง **ไม่ส่ง** ดีกว่าเผลอโทรคนที่บอกว่าเลิกหางานแล้ว
  let suppressedPhones: Set<string> | null;
  try {
    suppressedPhones = await listSuppressedPhones({ forFollow: jobRef === 'follow' });
  } catch {
    suppressedPhones = null;
  }
  const suppressedPhoneOf = new Map<string, string>();

  // เบอร์ที่เคยปฏิเสธ **หน่วยงานนี้** — ไม่เสนอซ้ำตลอดไป (ไม่ใช่แค่ 30 วัน · Phase 6.8)
  // 🔴 เดิมกันแค่ระดับใบขอ → คนที่บอกไม่เอาไซต์หนึ่งยังถูกเสนอไซต์เดิมซ้ำผ่านใบขอใบอื่น
  // ตอนนี้กันทุกใบขอของไซต์เดียวกัน (jobSiteMap) · ไม่รู้ไซต์ = กันระดับใบขอเหมือนเดิม
  // อ่านไม่ได้ = ไม่กรอง (ตารางเดียวกับคิวเอง — ถ้าพังจริง insert ข้างล่างก็พังอยู่ดี)
  let declinedPhones: Set<string>;
  try {
    declinedPhones =
      jobRef === 'follow'
        ? new Set()
        : await phonesDeclinedThisUnit(
            jobRef,
            items.map((i) => payloadPhone(i.payload)).filter((p): p is string => Boolean(p)),
          );
  } catch {
    declinedPhones = new Set();
  }

  // 🔴 ได้งานแล้วห้ามส่ง AI เสนองาน (เจ้าของ 25 พ.ย. 2569 — วรรณา เริ่มงาน 24/11 แล้ว AI โทรเสนองานใหม่ 25/11 09:51)
  // สายติดตาม (`follow`) ไม่ใช้ด่านนี้ · อ่านไม่ได้ = กันไว้ก่อน (`guarded` — กดส่งใหม่ได้) ดีกว่าเสนองานคนที่ทำงานอยู่
  let employedPhones: Set<string> | null = new Set();
  if (jobRef !== 'follow') {
    try {
      employedPhones = await phonesWithWork(items.map((i) => payloadPhone(i.payload)).filter((p): p is string => Boolean(p)));
    } catch {
      employedPhones = null;
    }
  }

  // จับคู่งาน: AI เสนอแล้วใน N วัน (ตั้งค่า) / มีใบอื่นค้าง = ไม่ส่ง (`phonesBusyForMatchOffer`) — อ่านไม่ได้ = กันไว้ก่อน (`guarded`)
  const matchPhones = items.filter((i) => i.matchRank != null).map((i) => payloadPhone(i.payload)).filter((p): p is string => Boolean(p));
  let busyMatchPhones: Map<string, 'open' | 'recent'> | null = new Map();
  if (matchPhones.length > 0) {
    try {
      const cooldown = (await getCallFollowupPolicy().catch(() => DEFAULT_CALL_FOLLOWUP_POLICY)).matchOfferCooldownDays;
      busyMatchPhones = await phonesBusyForMatchOffer(matchPhones, jobRef, cooldown);
    } catch {
      busyMatchPhones = null;
    }
  }

  // "โทรได้ช่วงกี่โมง" ต้องมีผลกับ **ของใหม่** ด้วย ไม่ใช่แค่โทรซ้ำ — เดิมคิวใหม่
  // ไม่มี next_attempt_at ทำให้งานที่กดส่งตอน 19:55 ถูก Lumos หยิบไปโทรตอน 21:00 ได้
  // ตั้งเวลาให้พ้นช่วงห้ามโทรตั้งแต่ตอนเข้าคิว (takePendingLumosItems กรองคอลัมน์นี้อยู่แล้ว)
  // อ่านนโยบายไม่ได้ = ใช้ค่าเริ่มต้น (ห้ามโทร 19:00–08:00 · 9 ธ.ค. 2569) — เข้มไว้ก่อน ปลอดภัยกว่า
  // เพดานวันละ 2 ครั้งต่อเบอร์ (สายสัมภาษณ์ · ไม่ใช่งานติดตาม) — อ่านไม่ได้ = ไม่เลื่อน (ด่านอื่นกันโทรผิดคนอยู่แล้ว · เพดานนี้กันโทรถี่)
  let callsToday = new Map<string, number>();
  if (channel === 'interview' && jobRef !== 'follow') {
    try {
      callsToday = await aiCallsTodayByPhone(items.map((i) => payloadPhone(i.payload)).filter((p): p is string => Boolean(p)));
    } catch {
      callsToday = new Map();
    }
  }

  let nextAttemptAt: string | null = null;
  try {
    // งานติดตามเริ่มงานไม่ใช้ช่วงห้ามโทร — โทรตามเวลานัด (`policyForQueueRef` · เจ้าของ 24 พ.ย. 2569)
    const policy = policyForQueueRef(await getCallFollowupPolicy().catch(() => DEFAULT_CALL_FOLLOWUP_POLICY), jobRef);
    const now = new Date();
    const shifted = shiftOutOfQuietHours(now, policy);
    if (shifted.getTime() > now.getTime()) nextAttemptAt = shifted.toISOString();
  } catch {
    nextAttemptAt = null;
  }

  // กดส่งเป็นก้อน → ช่องเวลาโทรทีละสาย (เจ้าของ 9 ธ.ค. 2569)
  // อ่านคิวไม่ได้ = ยังเว้นช่องเวลาของก้อนนี้เอง (นับคิวเดิมเป็น 0) ไม่ยิงทั้งก้อนพร้อมกัน (QA 12 ธ.ค. 2569 ข้อ 6 · ล้มต้องไปทางช้า)
  let pace: AiCallPace | null = null;
  if (insertOpts?.pace && channel === 'interview' && jobRef !== 'follow') {
    const now = new Date();
    const startAt = nextAttemptAt ? new Date(nextAttemptAt) : now;
    try {
      const backlog = await aiCallBacklog(startAt);
      pace = { now, startAt, backlogToday: backlog.today, backlogNext: backlog.next };
    } catch (e) {
      logWarn('lumos.queue.pace: อ่านคิวที่รอโทรไม่ได้ — เว้นช่องเวลาเฉพาะก้อนนี้', { jobRef, error: errorSummaryText(e) });
      pace = { now, startAt, backlogToday: 0, backlogNext: 0 };
    }
  }
  /** สายของก้อนนี้ที่เข้าคิวแล้วกี่สาย = ลำดับของสายถัดไป (ตามลำดับที่กด) */
  let paced = 0;

  for (const item of items) {
    // 🔴 ตรวจคำที่ AI จะพูดก่อนด่านอื่น — บทผิด = ไม่ส่งสายนี้เลย (เจ้าของ 8 ธ.ค. 2569 "ถ้าเจอให้หยุดส่งและแจ้งทีม")
    const scriptProblem = spokenScriptProblem(item.payload);
    if (scriptProblem) {
      badScript.push(item.personRef);
      badScriptWhy.push(scriptProblem);
      continue;
    }
    const phone = payloadPhone(item.payload);
    if (phone) {
      if (heldPhones.has(phone)) {
        held.push(item.personRef);
        continue;
      }
      if (suppressedPhones === null) {
        // อ่านรายการพักเบอร์ไม่ได้ → กันไว้ก่อน · 🔴 นับเป็น `guarded` **ไม่ใช่ `held`**
        // (เดิมยัดรวมกับ held แล้วรายงานโกหกว่า "เจ้าหน้าที่รับไปโทรเอง" ทั้งที่ไม่มีใครรับ)
        guarded.push(item.personRef);
        continue;
      }
      if (suppressedPhones.has(phone)) {
        suppressed.push(item.personRef);
        suppressedPhoneOf.set(item.personRef, phone);
        continue;
      }
      if (declinedPhones.has(phone)) {
        declined.push(item.personRef);
        continue;
      }
      if (employedPhones === null) {
        guarded.push(item.personRef);
        continue;
      }
      if (employedPhones.has(phone)) {
        employed.push(item.personRef);
        continue;
      }
      if (item.matchRank != null) {
        if (busyMatchPhones === null) {
          guarded.push(item.personRef);
          continue;
        }
        if (busyMatchPhones.has(phone)) {
          matchBusy.push(item.personRef);
          continue;
        }
      }
    }
    // เวลาเสิร์ฟเร็วสุด = ช้ากว่าเสมอระหว่าง quiet-hours (nextAttemptAt) กับ scheduledFor
    // ของรายการ (Follow ตั้งตาราง: วันอนาคตต้องรอถึงวันนั้นก่อนเสิร์ฟ ไม่งั้น bump มาโทรวันนี้)
    let itemNextAttempt = nextAttemptAt;
    if (phone && (callsToday.get(phone) ?? 0) >= AI_CALLS_PER_PHONE_PER_DAY) {
      const capAt = (await cappedCallAt(item.personRef)).toISOString();
      itemNextAttempt = !itemNextAttempt || capAt > itemNextAttempt ? capAt : itemNextAttempt;
    } else if (phone && channel === 'interview' && jobRef !== 'follow' && !item.scheduledFor) {
      // เบอร์เดียวกันหลายใบขอในรอบเดียวกัน — นับสายที่กำลังจะโทรวันนี้ด้วย (QA 5 ธ.ค. 2569 · เดิมนับครั้งเดียวก่อนวน เกินเพดานได้)
      callsToday.set(phone, (callsToday.get(phone) ?? 0) + 1);
    }
    if (item.scheduledFor) {
      const sched = new Date(item.scheduledFor);
      if (!Number.isNaN(sched.getTime())) {
        // ช้าสุดระหว่าง ช่วงห้ามโทร/เพดานวันละ 2 ครั้ง (`itemNextAttempt`) กับเวลานัดของรายการ — เดิมทับเพดานรายวันทิ้ง
        const base = itemNextAttempt ? new Date(itemNextAttempt) : new Date();
        itemNextAttempt = (sched.getTime() > base.getTime() ? sched : base).toISOString();
      }
    }
    // ช่องเวลาของก้อนนี้ — ช้าสุดระหว่างช่องกับเวลาที่ตั้งไว้แล้ว (ช่วงห้ามโทร/เพดานวันละ 2) · ใบที่ผู้สมัครเลือกเวลาเองไม่แตะ
    const paceAt = pace && !item.scheduledFor ? paceSlot(paced, pace) : null;
    if (paceAt && (!itemNextAttempt || paceAt.getTime() > new Date(itemNextAttempt).getTime())) {
      itemNextAttempt = paceAt.toISOString();
    }
    // คนกดส่งเอง (เปิดแถวที่จบแล้วได้) — ติดป้ายรอบ `::g<เวลา>` ที่รหัสสาย ให้ Lumos เห็นเป็นงานใหม่ (คีย์กันซ้ำเปลี่ยนตาม · `reviveGenOf`)
    // ผลยังจับกลับด้วย `client_candidate_id` เดิม · แถวใหม่ที่ไม่ชนก็ติดได้ไม่เสียหาย
    const payloadOut =
      insertOpts?.reviveFinished && channel === 'interview' && item.payload && typeof item.payload === 'object'
        ? {
            ...(item.payload as Record<string, unknown>),
            client_interview_id: `${String((item.payload as Record<string, unknown>).client_interview_id ?? '').replace(/::g\d+$/, '')}::g${Date.now()}`,
          }
        : item.payload;
    const base = [channel, jobRef, item.personRef, JSON.stringify(payloadOut), itemNextAttempt];
    const rank = item.matchRank ?? null;
    let rows: Array<{ id: number }>;
    try {
      ({ rows } = await dbQuery<{ id: number }>(
        `insert into ${queueTable} (channel, job_ref, person_ref, payload, next_attempt_at, match_rank)
         values ($1, $2, $3, $4::jsonb, $5, $6)
         ${insertOpts?.reviveFinished ? REVIVE_FINISHED_ON_CONFLICT : REVIVE_CANCELLED_ON_CONFLICT}
         returning id`,
        [...base, rank],
      ));
    } catch (e) {
      // ⚠️ ยังไม่รัน 084 → **ต้องยังเข้าคิวได้** ไม่งั้นการส่งงานพังทั้งระบบเพราะคอลัมน์เสริม
      if (!isUndefinedColumnError(e)) throw e;
      ({ rows } = await dbQuery<{ id: number }>(
        `insert into ${queueTable} (channel, job_ref, person_ref, payload, next_attempt_at)
         values ($1, $2, $3, $4::jsonb, $5)
         ${insertOpts?.reviveFinished ? REVIVE_FINISHED_ON_CONFLICT_NO_RANK : REVIVE_CANCELLED_ON_CONFLICT_NO_RANK}
         returning id`,
        base,
      ));
    }
    if (rows.length > 0) {
      added.push(item.personRef);
      insertedIds.push(rows[0].id);
      if (pace && !item.scheduledFor) paced += 1;
    }
  }
  // จดว่าแถวพวกนี้ใช้บทชุดไหน — ล้มก็ไม่กระทบการเข้าคิว (ดู stampScriptTag)
  await stampScriptTag(insertedIds, channel, jobRef);
  // เหตุจริงของเบอร์ที่ถูกพัก + พักถึงวันไหน (26 พ.ย. 2569) — อ่านไม่ได้ = คำสำรอง ไม่กระทบการเข้าคิว
  if (suppressed.length > 0) {
    try {
      const why = await listSuppressedPhoneMap({ forFollow: jobRef === 'follow' });
      for (const [ref, phone] of suppressedPhoneOf) {
        const w = why.get(phone);
        if (w) suppressedWhy.set(ref, suppressionReasonText(w.reason, w.until));
      }
    } catch {
      /* คำสำรอง */
    }
  }
  if (badScript.length > 0) await reportBadScript(channel, jobRef, badScript, badScriptWhy);
  return {
    added,
    held,
    suppressed,
    declined,
    guarded,
    employed,
    matchBusy,
    suppressedWhy,
    badScript,
    pace: pace ? paceSummary(paced, pace) : null,
  };
}

/** บทผิด → log + แจ้ง admin/supervisor วันละครั้งต่อบท (ตัวส่งอัตโนมัติวนทุก 5 นาที ห้ามแจ้งรัว) · แจ้งไม่ได้ก็ไม่ล้มงานหลัก */
async function reportBadScript(channel: 'reminder' | 'interview', jobRef: string, refs: string[], why: string[]): Promise<void> {
  const key = scriptKeyFor(channel, jobRef);
  logWarn('lumos.queue.bad_script', { channel, jobRef, scriptKey: key, count: refs.length, refs: refs.slice(0, 20), why: why[0] });
  const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  await notifyRoles(['admin', 'supervisor'], {
    type: 'call_script_bad',
    title: `AI ไม่โทร ${refs.length} คน — บทพูดมีคำผิด`,
    body: why[0] ?? null,
    link: '/settings?tab=callScripts',
    dedupeKey: `call_script_bad:${key}:${day}`,
  });
}

export type LumosDispatchOutcome = {
  /** เข้าคิวใหม่สำเร็จกี่คน */
  queued: number;
  /** เคยส่งคนนี้ในใบขอนี้ไปแล้ว — ไม่ส่งซ้ำ */
  duplicated: string[];
  /** ส่งไม่ได้ พร้อมเหตุผล (เช่น ไม่มีเบอร์มือถือที่แปลงเป็น E.164 ได้) */
  skipped: Array<{ ref: string; name: string; reason: string }>;
  /** กดส่งเป็นก้อน (`pace`) — โทรเสร็จกี่โมง · เลื่อนไปวันรุ่งขึ้นกี่สาย (9 ธ.ค. 2569) */
  pace?: AiCallPaceSummary | null;
};

/**
 * ข้อความเหตุที่ไม่ส่งทั้งหมดอยู่ `src/lib/aiBlockReasons.ts` ที่เดียว (26 พ.ย. 2569) — แท็บผู้สมัครอ่านข้อความเดียวกันกลับไปแยกกล่อง
 * 🔴 ใบขอไม่มีรายได้ = AI ไม่โทร (6 ต.ค. 2569) · อ่านใบขอไม่ทัน = ไม่ส่งเหมือนกันแต่บอกคนละเหตุ (กดส่งใหม่ได้เลย)
 * 🔴 GUARDED คนละเรื่องกับ HELD — "ระบบตรวจไม่ได้" ไม่ใช่ "มีคนจองไปแล้ว" ต้องบอกว่าลองใหม่ได้ (เจอจริง 24 ส.ค. 2569)
 */
const NO_PHONE_REASON = AI_BLOCK_REASON.noPhone;
export const NO_INCOME_REASON = AI_BLOCK_REASON.noIncome;
export const FACTS_UNREAD_REASON = AI_BLOCK_REASON.factsUnread;
export const REQUEST_CLOSED_REASON = AI_BLOCK_REASON.requestClosed;
const HELD_REASON = AI_BLOCK_REASON.held;
export const SCRAP_NO_NAME_REASON = AI_BLOCK_REASON.scrapNoName;
const isScrapNoName = (name: string | null | undefined) => {
  const n = (name ?? '').trim();
  return !n || n === SCRAP_NAME_HIDDEN || n === SCRAP_NAME_MISSING;
};
/** สำรองเมื่อไม่รู้เหตุ — ปกติใช้ `suppressionReasonText` บอกเหตุจริง + วันที่ (26 พ.ย. 2569) */
const SUPPRESSED_REASON = AI_BLOCK_REASON.suppressed;
const DECLINED_REASON = AI_BLOCK_REASON.declined;
const EMPLOYED_REASON = AI_BLOCK_REASON.employed;
/** จับคู่งาน 1 คน 1 ใบ (`phonesBusyForMatchOffer` · 25 พ.ย. 2569) */
const MATCH_BUSY_REASON = AI_BLOCK_REASON.matchBusy;
const GUARDED_REASON = AI_BLOCK_REASON.guarded;
const BAD_SCRIPT_REASON = AI_BLOCK_REASON.badScript;

/** ผู้สมัคร "คนของเรา" ที่คนติ๊กเลือก → คิว reminder */
export async function enqueueLumosReminderForSelected(
  job: Record<string, unknown>,
  result: Pick<BoardMatchResult, 'jobId' | 'request_no'> & { job_family_label: string | null },
  /** `tier` มาจากผล AI แมท — ไม่มีก็ส่งได้ แค่ไปต่อท้ายคิว (ดู src/lib/matchRank.ts) */
  selected: Array<{
    card_id: number;
    full_name: string;
    mobile: string | null;
    tier?: string | null;
  }>,
  opts?: { autoPush?: boolean },
): Promise<LumosDispatchOutcome> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  const skipped: LumosDispatchOutcome['skipped'] = [];
  const items: Array<{ personRef: string; payload: LumosReminderPayload; matchRank: number }> = [];
  for (const m of selected) {
    const payload = buildReminderPayload(job, result, m);
    if (!payload) {
      skipped.push({ ref: `card-${m.card_id}`, name: m.full_name, reason: NO_PHONE_REASON });
      continue;
    }
    items.push({ personRef: `card-${m.card_id}`, payload, matchRank: matchRankFromTier(m.tier) });
  }
  const { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript } = await insertQueueItems('reminder', result.jobId, items);
  const addedSet = new Set(added);
  const heldSet = new Set(held);
  /**
   * 🔴 "ไม่ได้ส่ง" ทุกเหตุผลรวมที่เดียว — เดิมนับ `duplicated` โดยตัดแค่ held/declined
   * ⇒ คนที่ถูก **พักเบอร์** หรือ **กันไว้ก่อนเพราะตรวจไม่ได้** ถูกนับเป็น "เคยส่งแล้ว"
   * ทั้งที่ไม่เคยส่ง · รายงานบนจอเลยบอกผิดทาง
   */
  const skippedSet = new Set([...held, ...suppressed, ...declined, ...guarded, ...employed, ...matchBusy, ...badScript]);
  const nameByRef = new Map(selected.map((m) => [`card-${m.card_id}`, m.full_name]));
  for (const ref of held) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: HELD_REASON });
  for (const ref of suppressed) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
  }
  for (const ref of declined) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: DECLINED_REASON });
  }
  for (const ref of employed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: EMPLOYED_REASON });
  for (const ref of matchBusy) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: MATCH_BUSY_REASON });
  for (const ref of badScript) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: BAD_SCRIPT_REASON });
  for (const ref of guarded) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: GUARDED_REASON });
  }
  const declinedSet = new Set(declined);
  const duplicated = items
    .map((i) => i.personRef)
    .filter((ref) => !addedSet.has(ref) && !skippedSet.has(ref));
  logInfo('lumos.dispatch.reminder.manual', {
    jobId: result.jobId,
    requested: selected.length,
    queued: added.length,
    duplicated: duplicated.length,
    held: held.length,
    suppressed: suppressed.length,
    skipped: skipped.length,
  });
  if (opts?.autoPush && added.length > 0 && getLumosPushConfig()) {
    // 🔴 ยิงแบบจดผล (28 ก.ย. 2569 · เจ้าของ: "ถ้าอันไหนให้ส่งก็ส่งไปเลยแล้วก็เข้าคิวโทร") — Lumos ไม่ดึงคิวเองแล้ว
    // ล้ม = จด push_failed ให้ `lumosPushRetryWorker` ส่งซ้ำ · ไม่รอให้จบก่อนตอบ (เหมือนเลนใบสมัคร)
    void pushQueuedRows('reminder', result.jobId, added);
  }
  return { queued: added.length, duplicated, skipped };
}

/** ผู้สมัครจากฐาน iRecruit ที่คนติ๊กเลือก → คิว interview */
export async function enqueueLumosInterviewForSelected(
  job: Record<string, unknown>,
  result: Pick<IrecruitMatchResult, 'jobId' | 'request_no'> & { job_family_label: string | null },
  selected: Array<{
    id: number;
    full_name: string;
    phone_number: string | null;
    job_name_th: string | null;
    position_name: string | null;
    tier?: string | null;
  }>,
  priority?: 'high' | 'medium' | 'low',
  /** `pace` = คนกดส่งเป็นก้อน (QA 12 ธ.ค. 2569 ข้อ 15) — ตัวส่งอัตโนมัติห้ามส่ง (ข้อเคาะ 9 ธ.ค.) */
  opts?: { autoPush?: boolean; pace?: boolean },
): Promise<LumosDispatchOutcome> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  const skipped: LumosDispatchOutcome['skipped'] = [];
  const items: Array<{ personRef: string; payload: LumosInterviewPayload; matchRank: number }> = [];
  for (const m of selected) {
    const payload = buildInterviewPayload(job, result, m, new Date(), priority);
    if (!payload) {
      skipped.push({ ref: `ir-${m.id}`, name: m.full_name, reason: NO_PHONE_REASON });
      continue;
    }
    items.push({ personRef: `ir-${m.id}`, payload, matchRank: matchRankFromTier(m.tier) });
  }
  await attachInterviewAdminPhone(items, assignmentKeyOfJobRef(result.jobId) ?? result.request_no ?? null);
  const { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript } = await insertQueueItems('interview', result.jobId, items, { pace: opts?.pace === true });
  const addedSet = new Set(added);
  const heldSet = new Set(held);
  /**
   * 🔴 "ไม่ได้ส่ง" ทุกเหตุผลรวมที่เดียว — เดิมนับ `duplicated` โดยตัดแค่ held/declined
   * ⇒ คนที่ถูก **พักเบอร์** หรือ **กันไว้ก่อนเพราะตรวจไม่ได้** ถูกนับเป็น "เคยส่งแล้ว"
   * ทั้งที่ไม่เคยส่ง · รายงานบนจอเลยบอกผิดทาง
   */
  const skippedSet = new Set([...held, ...suppressed, ...declined, ...guarded, ...employed, ...matchBusy, ...badScript]);
  const nameByRef = new Map(selected.map((m) => [`ir-${m.id}`, m.full_name]));
  for (const ref of held) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: HELD_REASON });
  for (const ref of suppressed) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
  }
  for (const ref of declined) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: DECLINED_REASON });
  }
  for (const ref of employed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: EMPLOYED_REASON });
  for (const ref of matchBusy) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: MATCH_BUSY_REASON });
  for (const ref of badScript) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: BAD_SCRIPT_REASON });
  for (const ref of guarded) {
    skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: GUARDED_REASON });
  }
  const declinedSet = new Set(declined);
  const duplicated = items
    .map((i) => i.personRef)
    .filter((ref) => !addedSet.has(ref) && !skippedSet.has(ref));
  logInfo('lumos.dispatch.interview.manual', {
    jobId: result.jobId,
    requested: selected.length,
    queued: added.length,
    duplicated: duplicated.length,
    held: held.length,
    suppressed: suppressed.length,
    skipped: skipped.length,
  });
  if (opts?.autoPush && added.length > 0 && getLumosPushConfig()) {
    // 🔴 ยิงแบบจดผล (28 ก.ย. 2569) — เหมือนเลน reminder ด้านบน
    void pushQueuedRows('interview', result.jobId, added);
  }
  return { queued: added.length, duplicated, skipped };
}

// ─── Auto-send (เรียกจาก flow matching — ห้ามพังงานหลัก) ─────────────────────
// ใช้ตรรกะเดียวกับเส้นที่คนกดเอง เพียงแต่เลือกให้อัตโนมัติ (green/yellow) และกลืน error

/** ผล AI match "คนของเรา" (green/yellow) → คิว reminder อัตโนมัติ */
export async function enqueueLumosReminderForBoardMatch(
  job: Record<string, unknown>,
  result: BoardMatchResult,
): Promise<void> {
  try {
    const auto = result.matches.filter((m) => m.tier === 'green' || m.tier === 'yellow');
    if (auto.length === 0) return;
    // โหมด auto เท่านั้นที่มาถึงตรงนี้ (ผู้เรียกเช็ค `isAutoDispatchEnabled`) — เข้าคิวแล้วต้อง push จริง (29 ก.ย. 2569)
    const outcome = await enqueueLumosReminderForSelected(job, result, auto, { autoPush: true });
    if (outcome.queued > 0) {
      logInfo('lumos.dispatch.reminder.auto', {
        jobId: result.jobId,
        queued: outcome.queued,
        matched: auto.length,
      });
    }
  } catch (e) {
    logError('lumos.dispatch.reminder.fail', {
      jobId: result.jobId,
      message: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * ผลกดค้นหา iRecruit (green/yellow) → คิว interview
 * เจ้าของเคาะ 16 ส.ค.: เลนคัดสรร "ค้นเจอแล้วส่ง AI ทันที ไม่ต้องอนุมัติ" (เขียว+เหลือง)
 * · กัน 30 วันต่องาน (R1) — คนเพิ่งถูกโทรเรื่องงานนี้ไม่ส่งซ้ำ
 * · OT/สวัสดิการติดไปเองตอนเสิร์ฟคิว (takePendingLumosItems · ช่อง interview)
 * คืน outcome ให้ผู้เรียกรายงาน (ถ้าเรียกจาก auto flow เดิมไม่สนใจค่าคืนก็ได้)
 */
export async function enqueueLumosInterviewForIrecruit(
  job: Record<string, unknown>,
  result: IrecruitMatchResult,
): Promise<LumosDispatchOutcome & { cooldownSkipped: number }> {
  const empty = { queued: 0, duplicated: [] as string[], skipped: [], cooldownSkipped: 0 };
  try {
    const auto = result.matches.filter((m) => m.tier === 'green' || m.tier === 'yellow');
    if (auto.length === 0) return empty;

    // กัน 30 วัน — เบอร์ที่เพิ่งถูกติดต่อเรื่องงานนี้ ตัดออกก่อนเข้าคิว
    const phones = auto
      .map((m) => toE164Thai(m.phone_number))
      .filter((p): p is string => Boolean(p));
    const recentlyContacted = await phonesContactedAboutJob(result.jobId, phones);
    const eligible = auto.filter((m) => {
      const e164 = toE164Thai(m.phone_number);
      return !e164 || !recentlyContacted.has(e164); // เบอร์แปลงไม่ได้ปล่อยผ่าน (โดนคัดที่ payload อยู่แล้ว)
    });
    const cooldownSkipped = auto.length - eligible.length;
    if (eligible.length === 0) return { ...empty, cooldownSkipped };

    // เข้าคิวแล้วต้อง push จริง (29 ก.ย. 2569) — Lumos ไม่ดึงคิวเองแล้ว
    const outcome = await enqueueLumosInterviewForSelected(job, result, eligible, undefined, { autoPush: true });
    if (outcome.queued > 0) {
      logInfo('lumos.dispatch.interview.auto', {
        jobId: result.jobId,
        queued: outcome.queued,
        matched: auto.length,
        cooldownSkipped,
      });
    }
    return { ...outcome, cooldownSkipped };
  } catch (e) {
    logError('lumos.dispatch.interview.fail', {
      jobId: result.jobId,
      message: e instanceof Error ? e.message : String(e),
    });
    return empty;
  }
}

/**
 * payload ของเส้น "ชวนกลับ" ในเลนคัดสรร (16 ส.ค. 2569) — คนที่**สมัครไว้แล้ว**
 * แต่เคยปฏิเสธงานอื่น · คำถามแรกต้องอ้างว่าเขาเคยสมัครกับเรา ไม่ใช่แนะนำตัวใหม่
 * (ถ้าใช้ประโยคของเลนสรรหา เขาจะงงว่าไปเอาเบอร์มาจากไหน ทั้งที่เขากรอกให้เราเอง)
 */
export function buildRecallInterviewPayload(
  job: Record<string, unknown>,
  result: { jobId: string; job_family_label: string | null },
  candidate: { ref: string; full_name: string; phone_number: string | null; position_text: string },
  now = new Date(),
): LumosInterviewPayload | null {
  const phone = toE164Thai(candidate.phone_number);
  if (!phone || !candidate.full_name.trim() || !candidate.ref.trim()) return null;
  const position = jobPositionLabel(job, result.job_family_label);
  const unit = str(job.unit_name) || 'หน่วยงานของเรา';
  const brief = buildJobBrief(job);
  const placeForTravel = brief.workPlace && brief.workPlace !== unit ? brief.workPlace : unit;
  const skills = candidate.position_text.trim() ? [candidate.position_text.trim()] : [];
  return {
    client_candidate_id: `${result.jobId}::${candidate.ref}`,
    client_interview_id: `${result.jobId}::${candidate.ref}::interview`,
    candidate_name: candidate.full_name.trim(),
    phone,
    position,
    scheduled_at: now.toISOString(),
    // สมัครไว้แล้วแต่เคยปฏิเสธงานอื่น → บท Part 2 + ถามก่อนว่ายังหางานอยู่ไหม
    questions: buildOfferQuestions(
      {
        candidateName: candidate.full_name,
        position,
        unit,
        placeForTravel,
        workSchedule: brief.workSchedule,
        needsOwnVehicle: brief.needsOwnVehicle,
        startDate: SPOKEN_START_DATE,
      },
      { askStillLooking: true },
    ),
    type: 'phone',
    language: 'th',
    tone: 'professional',
    ...(skills.length ? { skills } : {}),
  };
}

/** คนหนึ่งคนในผลแมทเลนสรรหา — รับเป็นรูปโครงสร้าง ไม่ import type ข้ามไฟล์ (กันวง import) */
type RecruitLaneDispatchInput = {
  source: 'irecruit' | 'so_recruit' | 'checklist' | 'declined';
  ref: string;
  full_name: string;
  phone_number: string | null;
  position_text: string;
  source_label: string;
  tier: string;
};

export type RecruitLaneDispatchOutcome = LumosDispatchOutcome & {
  /** ข้ามเพราะเพิ่งติดต่อเรื่องงานนี้ภายใน 30 วัน */
  cooldownSkipped: number;
  /** ข้ามเพราะเป็นใบสนใจของฐานใหม่ที่เพิ่งถูกโทรเรื่องงานอื่นภายใน 30 วัน */
  leadCooldownSkipped: number;
  /** เข้าคิวได้กี่คนต่อแหล่ง — ป้ายบอกแหล่งบนสรุปตอนส่ง (เจ้าของขอ) */
  queuedBySource: Record<'irecruit' | 'so_recruit' | 'checklist' | 'declined', number>;
};

/**
 * ผลแมท **เลนสรรหา** (green/yellow) → คิว interview ทันที (R2b · เจ้าของเคาะ 16 ส.ค.)
 *
 * กติกาตัด — ชุดเดียวกับเลนคัดสรร บวกข้อพิเศษของกองใบสนใจ:
 *   1. เพิ่งติดต่อ**เรื่องงานนี้**ใน 30 วัน → ข้าม (ทุกแหล่ง · R1)
 *   2. เป็นใบสนใจฐานใหม่ (`so_recruit`) ที่เพิ่งถูกโทร**เรื่องงานไหนก็ได้**ใน 30 วัน → ข้าม
 *      (คนกลุ่มนี้แค่ทิ้งเบอร์ว่าสนใจ ยังไม่ได้สมัครใบไหน — กันโดนหลายสายวันเดียวกัน)
 *   3. ล็อก "รับไปโทรเอง" + เบอร์ที่ถูกพัก → กันที่ `insertQueueItems` เหมือนทุกเส้น
 * คืนผลให้ผู้เรียกรายงาน · error กลืน (ปุ่มค้นหาต้องไม่พังเพราะคิวมีปัญหา)
 */
export async function enqueueLumosInterviewForRecruitLane(
  job: Record<string, unknown>,
  result: { jobId: string; job_family_label: string | null; matches: RecruitLaneDispatchInput[] },
  /** `pace` = คนกดส่งเป็นก้อน (QA 12 ธ.ค. 2569 ข้อ 15) — ตัวส่งอัตโนมัติห้ามส่ง (ข้อเคาะ 9 ธ.ค.) */
  humanOpts?: { pace?: boolean },
): Promise<RecruitLaneDispatchOutcome> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  const empty: RecruitLaneDispatchOutcome = {
    queued: 0,
    duplicated: [],
    skipped: [],
    cooldownSkipped: 0,
    leadCooldownSkipped: 0,
    queuedBySource: { irecruit: 0, so_recruit: 0, checklist: 0, declined: 0 },
  };
  try {
    const auto = result.matches.filter((m) => m.tier === 'green' || m.tier === 'yellow');
    if (auto.length === 0) return empty;

    const e164ByRef = new Map<string, string>();
    for (const m of auto) {
      const e164 = toE164Thai(m.phone_number);
      if (e164) e164ByRef.set(m.ref, e164);
    }
    const phones = [...new Set(e164ByRef.values())];

    const [contactedThisJob, contactedAnyJob] = await Promise.all([
      phonesContactedAboutJob(result.jobId, phones),
      // ยิงเฉพาะตอนมีใบสนใจอยู่ในกอง — กองอื่นไม่ใช้เกณฑ์นี้
      auto.some((m) => m.source === 'so_recruit')
        ? phonesContactedAnyJob(
            auto
              .filter((m) => m.source === 'so_recruit')
              .map((m) => e164ByRef.get(m.ref))
              .filter((p): p is string => Boolean(p)),
          )
        : Promise.resolve(new Set<string>()),
    ]);

    let cooldownSkipped = 0;
    let leadCooldownSkipped = 0;
    const eligible: RecruitLaneDispatchInput[] = [];
    for (const m of auto) {
      const e164 = e164ByRef.get(m.ref);
      // เบอร์แปลงไม่ได้ปล่อยผ่าน — โดนคัดที่ payload อยู่แล้ว (รายงานเป็น "ส่งไม่ได้")
      if (e164 && contactedThisJob.has(e164)) {
        cooldownSkipped += 1;
        continue;
      }
      if (e164 && m.source === 'so_recruit' && contactedAnyJob.has(e164)) {
        leadCooldownSkipped += 1;
        continue;
      }
      eligible.push(m);
    }
    if (eligible.length === 0) return { ...empty, cooldownSkipped, leadCooldownSkipped };

    const skipped: LumosDispatchOutcome['skipped'] = [];
    const items: Array<{ personRef: string; payload: LumosInterviewPayload; matchRank: number }> = [];
    const sourceByRef = new Map<string, RecruitLaneDispatchInput['source']>();
    const nameByRef = new Map<string, string>();
    for (const m of eligible) {
      sourceByRef.set(m.ref, m.source);
      // ชื่อในรายงานติดป้ายแหล่งไว้ด้วย — คนอ่านสรุปจะได้รู้ว่าต้องตามเอกสารแบบไหน
      nameByRef.set(m.ref, `${m.full_name} (${m.source_label})`);
      const payload = buildRecruitLaneInterviewPayload(job, result, m);
      if (!payload) {
        skipped.push({ ref: m.ref, name: nameByRef.get(m.ref) || m.ref, reason: NO_PHONE_REASON });
        continue;
      }
      items.push({ personRef: m.ref, payload, matchRank: matchRankFromTier(m.tier) });
    }

    await attachInterviewAdminPhone(items, assignmentKeyOfJobRef(result.jobId));
    const { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript } = await insertQueueItems('interview', result.jobId, items, { pace: humanOpts?.pace === true });
    const addedSet = new Set(added);
    const heldSet = new Set(held);
  /**
   * 🔴 "ไม่ได้ส่ง" ทุกเหตุผลรวมที่เดียว — เดิมนับ `duplicated` โดยตัดแค่ held/declined
   * ⇒ คนที่ถูก **พักเบอร์** หรือ **กันไว้ก่อนเพราะตรวจไม่ได้** ถูกนับเป็น "เคยส่งแล้ว"
   * ทั้งที่ไม่เคยส่ง · รายงานบนจอเลยบอกผิดทาง
   */
  const skippedSet = new Set([...held, ...suppressed, ...declined, ...guarded, ...employed, ...matchBusy, ...badScript]);
    for (const ref of held) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: HELD_REASON });
    for (const ref of suppressed) {
      skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
    }
    for (const ref of declined) {
      skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: DECLINED_REASON });
    }
    for (const ref of employed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: EMPLOYED_REASON });
    for (const ref of matchBusy) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: MATCH_BUSY_REASON });
    for (const ref of badScript) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: BAD_SCRIPT_REASON });
    const declinedSet = new Set(declined);
    const duplicated = items
      .map((i) => i.personRef)
      .filter((ref) => !addedSet.has(ref) && !skippedSet.has(ref));

    const queuedBySource = { irecruit: 0, so_recruit: 0, checklist: 0, declined: 0 };
    for (const ref of added) {
      const s = sourceByRef.get(ref);
      if (s) queuedBySource[s] += 1;
    }

    logInfo('lumos.dispatch.recruit-lane', {
      jobId: result.jobId,
      matched: auto.length,
      queued: added.length,
      ...queuedBySource,
      duplicated: duplicated.length,
      cooldownSkipped,
      leadCooldownSkipped,
      held: held.length,
      suppressed: suppressed.length,
    });

    // 🔴 เข้าคิวแล้วต้องส่งถึง Lumos จริง (29 ก.ย. 2569) — Lumos ไม่ดึงคิวเองแล้ว (เดิมเส้นนี้แค่เข้าคิวแล้วค้าง)
    // ยิงแบบจดผล ล้มแล้ว `lumosPushRetryWorker` ตามต่อ · ไม่รอให้จบก่อนตอบ
    if (added.length > 0 && getLumosPushConfig()) void pushQueuedRows('interview', result.jobId, added);

    return {
      queued: added.length,
      duplicated,
      skipped,
      cooldownSkipped,
      leadCooldownSkipped,
      queuedBySource,
    };
  } catch (e) {
    logError('lumos.dispatch.recruit-lane.fail', {
      jobId: result.jobId,
      message: e instanceof Error ? e.message : String(e),
    });
    return empty;
  }
}

/**
 * ผลแมทเส้น "ชวนกลับ" (เขียว/เหลือง) → คิว interview ทันที (เลนคัดสรร · 16 ส.ค. 2569)
 *
 * กติกาตัด: cooldown 30 วัน**ต่องานนี้** (คนละงานกับที่เขาเคยปฏิเสธอยู่แล้ว —
 * คนที่ปฏิเสธใบนี้ถูกตัดตั้งแต่คิวรีของกอง) + ล็อก/พักเบอร์ที่คอขวดเดิม
 */
export async function enqueueLumosInterviewForRecall(
  job: Record<string, unknown>,
  result: { jobId: string; job_family_label: string | null; matches: RecruitLaneDispatchInput[] },
  /** `pace` = คนกดส่งเป็นก้อน (QA 12 ธ.ค. 2569 ข้อ 15) — ตัวส่งอัตโนมัติห้ามส่ง (ข้อเคาะ 9 ธ.ค.) */
  humanOpts?: { pace?: boolean },
): Promise<RecruitLaneDispatchOutcome> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  const empty: RecruitLaneDispatchOutcome = {
    queued: 0,
    duplicated: [],
    skipped: [],
    cooldownSkipped: 0,
    leadCooldownSkipped: 0,
    queuedBySource: { irecruit: 0, so_recruit: 0, checklist: 0, declined: 0 },
  };
  try {
    const auto = result.matches.filter((m) => m.tier === 'green' || m.tier === 'yellow');
    if (auto.length === 0) return empty;

    const e164ByRef = new Map<string, string>();
    for (const m of auto) {
      const e164 = toE164Thai(m.phone_number);
      if (e164) e164ByRef.set(m.ref, e164);
    }
    const recentlyContacted = await phonesContactedAboutJob(result.jobId, [
      ...new Set(e164ByRef.values()),
    ]);

    let cooldownSkipped = 0;
    const eligible: RecruitLaneDispatchInput[] = [];
    for (const m of auto) {
      const e164 = e164ByRef.get(m.ref);
      if (e164 && recentlyContacted.has(e164)) {
        cooldownSkipped += 1;
        continue;
      }
      eligible.push(m);
    }
    if (eligible.length === 0) return { ...empty, cooldownSkipped };

    const skipped: LumosDispatchOutcome['skipped'] = [];
    const items: Array<{ personRef: string; payload: LumosInterviewPayload; matchRank: number }> = [];
    const nameByRef = new Map<string, string>();
    for (const m of eligible) {
      nameByRef.set(m.ref, `${m.full_name} (${m.source_label})`);
      const payload = buildRecallInterviewPayload(job, result, m);
      if (!payload) {
        skipped.push({ ref: m.ref, name: nameByRef.get(m.ref) || m.ref, reason: NO_PHONE_REASON });
        continue;
      }
      items.push({ personRef: m.ref, payload, matchRank: matchRankFromTier(m.tier) });
    }

    await attachInterviewAdminPhone(items, assignmentKeyOfJobRef(result.jobId));
    const { added, held, suppressed, declined, guarded, employed, matchBusy, suppressedWhy, badScript } = await insertQueueItems('interview', result.jobId, items, { pace: humanOpts?.pace === true });
    const addedSet = new Set(added);
    const heldSet = new Set(held);
  /**
   * 🔴 "ไม่ได้ส่ง" ทุกเหตุผลรวมที่เดียว — เดิมนับ `duplicated` โดยตัดแค่ held/declined
   * ⇒ คนที่ถูก **พักเบอร์** หรือ **กันไว้ก่อนเพราะตรวจไม่ได้** ถูกนับเป็น "เคยส่งแล้ว"
   * ทั้งที่ไม่เคยส่ง · รายงานบนจอเลยบอกผิดทาง
   */
  const skippedSet = new Set([...held, ...suppressed, ...declined, ...guarded, ...employed, ...matchBusy, ...badScript]);
    for (const ref of held) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: HELD_REASON });
    for (const ref of suppressed) {
      skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: suppressedWhy.get(ref) ?? SUPPRESSED_REASON });
    }
    for (const ref of declined) {
      skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: DECLINED_REASON });
    }
    for (const ref of employed) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: EMPLOYED_REASON });
    for (const ref of matchBusy) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: MATCH_BUSY_REASON });
    for (const ref of badScript) skipped.push({ ref, name: nameByRef.get(ref) || ref, reason: BAD_SCRIPT_REASON });
    const declinedSet = new Set(declined);
    const duplicated = items
      .map((i) => i.personRef)
      .filter((ref) => !addedSet.has(ref) && !skippedSet.has(ref));

    logInfo('lumos.dispatch.recall', {
      jobId: result.jobId,
      matched: auto.length,
      queued: added.length,
      duplicated: duplicated.length,
      cooldownSkipped,
      held: held.length,
      suppressed: suppressed.length,
    });

    // 🔴 เข้าคิวแล้วต้องส่งถึง Lumos จริง (29 ก.ย. 2569) — Lumos ไม่ดึงคิวเองแล้ว (เดิมเส้นนี้แค่เข้าคิวแล้วค้าง)
    // ยิงแบบจดผล ล้มแล้ว `lumosPushRetryWorker` ตามต่อ · ไม่รอให้จบก่อนตอบ
    if (added.length > 0 && getLumosPushConfig()) void pushQueuedRows('interview', result.jobId, added);

    return {
      queued: added.length,
      duplicated,
      skipped,
      cooldownSkipped,
      leadCooldownSkipped: 0,
      queuedBySource: { irecruit: 0, so_recruit: 0, checklist: 0, declined: added.length },
    };
  } catch (e) {
    logError('lumos.dispatch.recall.fail', {
      jobId: result.jobId,
      message: e instanceof Error ? e.message : String(e),
    });
    return empty;
  }
}

// ─── สถานะการโทรต่อคน (ระดับ 1: badge ในการ์ด Matching) ──────────────────────

export type LumosNextAction = {
  type: string;
  urgency: 'urgent' | 'normal' | 'not urgent';
  due_at: string;
  reason: string;
};

export type LumosCallStatusRow = {
  channel: 'reminder' | 'interview';
  /** 'card-<id>' สำหรับคนของเรา · 'ir-<id>' สำหรับผู้สมัคร iRecruit */
  person_ref: string;
  status: 'pending' | 'delivered' | 'completed' | 'failed' | 'cancelled';
  outcome: string | null;
  summary: string | null;
  next_action: LumosNextAction | null;
  delivery_count: number;
  sent_at: string;
  updated_at: string;
};

type QueueStatusSqlRow = {
  channel: string;
  person_ref: string;
  status: string;
  outcome: string | null;
  summary: string | null;
  next_action_raw: LumosNextAction | null;
  delivery_count: number;
  created_at: string | Date;
  updated_at: string | Date;
};

const iso = (v: string | Date): string => (v instanceof Date ? v.toISOString() : String(v));

/**
 * สถานะ+ผลการโทรของทุกคนที่ส่งไปแล้วในใบขอนี้ (ทั้ง 2 เส้น)
 *
 * ⚠️ **อ่าน outcome ด้วย `coalesce(last_outcome, result->>'outcome')`** — กับดักเดิม
 * ของโปรเจกต์ที่โดนมาแล้วสามที่ (funnel หน้า Follow · แถบตัวเลขต่อใบขอ · ที่นี่):
 * ผลที่ **คน** บันทึกเขียนแค่ `last_outcome` ไม่ได้เขียน `result` และตอนตั้งโทรซ้ำ
 * ก็ **ล้าง `result` ทิ้ง** → อ่าน `result` อย่างเดียวจะเห็นเป็น "ยังไม่มีผล" เงียบ ๆ
 * ตรงนี้สำคัญเป็นพิเศษเพราะหน้า Matching ใช้ค่านี้ตัดสินว่าจะซ่อนคนที่ปฏิเสธงานนี้
 * อ่านพลาด = เอาคนที่ปฏิเสธไปแล้วกลับมาเสนอใหม่
 */
export async function listLumosCallStatusForJob(jobId: string): Promise<LumosCallStatusRow[]> {
  const { rows } = await dbQuery<QueueStatusSqlRow>(
    /**
     * ⚠️ รวมสองสายที่ทำขนานกัน 17 ส.ค. 2569 — merge ต่อบรรทัดจน SQL พัง (ไม่มี conflict
     * marker เพราะเป็นการเพิ่มบรรทัดติดกัน) · เก็บ `next_action` ของอีกสาย และคง
     * `coalesce(last_outcome, ...)` ของสายนี้ไว้ตามกติกา (เทสต์ outcomeReadGuard คุมอยู่):
     * ผลที่คนบันทึกเขียนแค่ `last_outcome` อ่าน `result` ทางเดียว = ผลของคนหายเงียบ
     */
    `select channel, person_ref, status, delivery_count, created_at, updated_at,
            coalesce(last_outcome, result->>'outcome') as outcome,
            result->>'summary' as summary,
            result->'next_action' as next_action_raw
       from ${queueTable}
      where job_ref = $1 and status <> 'cancelled'
      order by created_at asc`,
    [jobId],
  );
  return rows.map((r) => ({
    channel: r.channel === 'interview' ? 'interview' : 'reminder',
    person_ref: r.person_ref,
    status: (['pending', 'delivered', 'completed', 'failed', 'cancelled'] as const).includes(
      r.status as 'pending',
    )
      ? (r.status as LumosCallStatusRow['status'])
      : 'pending',
    outcome: r.outcome,
    summary: r.summary,
    next_action: r.next_action_raw ?? null,
    delivery_count: Number(r.delivery_count) || 0,
    sent_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  }));
}

// ─── สรุปผลโทรต่อใบขอ (โชว์ข้างการ์ดในลิสต์ Matching) ────────────────────────

export type LumosJobCallSummary = {
  /** ยังไม่ได้โทรเพราะติดขั้นอนุมัติ (รอกด + อนุมัติแล้วแต่ยังอยู่ในช่วงถอนคำ) */
  pendingApproval: number;
  /** ส่งเข้าคิวแล้ว (ไม่นับที่ถูกยกเลิก) */
  sent: number;
  /** มีผลโทรกลับมาจริง (ไม่นับที่ Lumos ยกเลิกสายเอง) */
  called: number;
  confirmed: number;
  declined: number;
  no_answer: number;
  /** ผู้สมัครขอให้โทรกลับ — นัดใหม่ไว้แล้ว */
  reschedule: number;
  /** AI เอาไม่อยู่แล้ว ต้องให้คนตาม */
  needsHuman: number;
};

type JobSummarySqlRow = {
  job_ref: string;
  sent: string;
  called: string;
  confirmed: string;
  declined: string;
  no_answer: string;
  reschedule: string;
  needs_human: string;
};

/**
 * ⚠️ **อ่าน outcome ด้วย `coalesce(last_outcome, result->>'outcome')`**
 *
 * ผลที่ **คน** บันทึก (`applyHumanCallFollowup`) เขียนแค่ `last_outcome`/`followup_state`
 * ไม่ได้เขียน `result` · และตอนตั้งโทรซ้ำก็ **ล้าง `result` ทิ้ง** (`result = null`)
 * เดิมคิวรีนี้อ่าน `result->>'outcome'` อย่างเดียว ผลจากคนกับผลของรอบก่อนโทรซ้ำ
 * จึงหายไปจากตัวเลขข้างการ์ดแบบเงียบ ๆ (funnel หน้า Follow แก้ไปแล้ว ที่นี่ตกหล่น)
 *
 * ตรวจกับฐานจริง 10 ส.ค. 2569: ตอนนี้สองสูตรให้เลขเท่ากันเป๊ะ (ยังไม่มีผลที่คนบันทึก)
 * = เปลี่ยนแล้วตัวเลขวันนี้ไม่ขยับ แต่กันไม่ให้หายตอนเริ่มมีคนบันทึกผลเอง
 */
const JOB_SUMMARY_SQL = `
  select job_ref,
         count(*) filter (where status <> 'cancelled')                          as sent,
         count(*) filter (where oc is not null and oc <> 'cancelled')           as called,
         count(*) filter (where oc = 'confirmed')                               as confirmed,
         count(*) filter (where oc = 'declined')                                as declined,
         count(*) filter (where oc in ('no_answer', 'unresponsive'))            as no_answer,
         count(*) filter (where oc = 'reschedule_requested')                    as reschedule,
         count(*) filter (where followup_state = 'needs_human')                 as needs_human
    from (
      select job_ref, status, followup_state,
             coalesce(last_outcome, result->>'outcome') as oc
        from {{queue}}
       where job_ref <> 'follow'
    ) t
   group by job_ref`;

/** สูตรเดิมสำหรับกรณีที่ยังไม่ได้รัน migration 070 (ไม่มีคอลัมน์ last_outcome/followup_state) */
const JOB_SUMMARY_SQL_LEGACY = `
  select job_ref,
         count(*) filter (where status <> 'cancelled')                                as sent,
         count(*) filter (where result is not null
                            and coalesce(result->>'outcome', '') <> 'cancelled')      as called,
         count(*) filter (where result->>'outcome' = 'confirmed')                     as confirmed,
         count(*) filter (where result->>'outcome' = 'declined')                      as declined,
         count(*) filter (where result->>'outcome' in ('no_answer', 'unresponsive'))  as no_answer,
         0 as reschedule,
         0 as needs_human
    from {{queue}}
   where job_ref <> 'follow'
   group by job_ref`;

/** 42703 undefined_column — โค้ดใหม่ขึ้นก่อน migration 070 */
function isUndefinedColumn(e: unknown): boolean {
  return (
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703'
  );
}

/** รวมผลคิว Lumos ต่อใบขอในคำสั่งเดียว — เฉพาะเส้นใบขอ (ไม่รวมหน้า Follow) */
export async function loadLumosJobCallSummaryMap(): Promise<Map<string, LumosJobCallSummary>> {
  const map = new Map<string, LumosJobCallSummary>();

  let rows: JobSummarySqlRow[];
  try {
    ({ rows } = await dbQuery<JobSummarySqlRow>(JOB_SUMMARY_SQL.replace('{{queue}}', queueTable)));
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
    ({ rows } = await dbQuery<JobSummarySqlRow>(
      JOB_SUMMARY_SQL_LEGACY.replace('{{queue}}', queueTable),
    ));
  }

  // ชุดที่ยังไม่ถูกปล่อย — คนละตารางกัน จึงต้องอ่านแยกแล้วมาต่อกัน
  // ⚠️ **ห้ามครอบ .catch() ตรงนี้** — ตารางยังไม่ migrate ถูกกลืนไปแล้วข้างใน (คืน map ว่าง)
  // ที่เหลือคือ DB ล้มจริง ซึ่งถ้ากลืนจะได้การ์ดที่เขียนว่า "รออนุมัติ 0" ทั้งที่แปลว่า
  // "เช็คไม่ได้" — โกหกในทางที่อันตราย (คนอ่านจะคิดว่าไม่มีใครรอให้กดอนุมัติ)
  // ตรงกับกติกาเดียวกับ callFollowupPolicyStore: กลืนเฉพาะ 42P01 ที่เหลือโยนต่อ
  const pending = await countPendingApprovalByJob();

  for (const r of rows) {
    map.set(r.job_ref, {
      pendingApproval: pending.get(r.job_ref) ?? 0,
      sent: Number(r.sent) || 0,
      called: Number(r.called) || 0,
      confirmed: Number(r.confirmed) || 0,
      declined: Number(r.declined) || 0,
      no_answer: Number(r.no_answer) || 0,
      reschedule: Number(r.reschedule) || 0,
      needsHuman: Number(r.needs_human) || 0,
    });
  }

  // ใบที่ "มีแต่ชุดรออนุมัติ ยังไม่เคยเข้าคิวเลย" ไม่มีแถวใน queue — ต้องเติมเอง
  // ไม่งั้นการ์ดใบนั้นจะว่างเปล่าทั้งที่มีคนรอให้กดอนุมัติอยู่
  for (const [jobRef, n] of pending) {
    if (map.has(jobRef) || n <= 0) continue;
    map.set(jobRef, {
      pendingApproval: n,
      sent: 0,
      called: 0,
      confirmed: 0,
      declined: 0,
      no_answer: 0,
      reschedule: 0,
      needsHuman: 0,
    });
  }

  return map;
}

/**
 * ยกเลิกรายการที่ส่งผิด — ได้ผลเฉพาะที่ยังไม่มีผลกลับ
 * 🔴 25 พ.ย. 2569: ส่งถึง Lumos แล้ว (push) ต้องยกเลิกที่ Lumos ด้วย — เดิมเปลี่ยนแค่สถานะฝั่งเรา
 *    จอขึ้น "ยกเลิกแล้ว" แต่ Lumos ยังถือสายไว้โทร (เจอตอนจะยกเลิก 2 สาย OPL6911035 ที่จับคู่คนไกล)
 *    ยกเลิกเฉพาะแถวที่ยังไม่มีผล (แผนที่จบแล้วห้ามยกเลิกซ้ำ — ไปโดนแผนอื่นของเบอร์เดียวกัน) · ล้มที่ Lumos = log ไม่ throw
 */
export async function cancelLumosQueueItem(
  jobId: string,
  channel: 'reminder' | 'interview',
  personRef: string,
): Promise<boolean> {
  const { rows } = await dbQuery<{ id: number; pushed: boolean; client_id: string | null }>(
    `update ${queueTable}
        set status = 'cancelled', updated_at = now()
      where job_ref = $1 and channel = $2 and person_ref = $3
        and result is null and status in ('pending', 'delivered')
      returning id, (push_state = 'pushed' or pushed_at is not null) as pushed,
                coalesce(payload->>'client_interview_id', payload->>'client_contact_id') as client_id`,
    [jobId, channel, personRef],
  );
  if (getLumosPushConfig()) {
    for (const r of rows.filter((x) => x.pushed)) {
      try {
        if (channel === 'interview') await cancelPushedInterview(r.client_id || `${jobId}::${personRef}::interview`);
        else if (r.client_id) await cancelPushedReminderIgnoringMissing(r.client_id);
      } catch (e) {
        logError('lumos.dispatch.cancel.lumos failed (คิวฝั่งเรายกเลิกแล้ว)', e, { queueId: r.id });
      }
    }
  }
  return rows.length > 0;
}

// ─── Follow (คนกรอกรายชื่อเองในหน้า Follow) ─────────────────────────────────

export type FollowEntryInput = {
  id: string;
  recipient_name: string;
  /** E.164 แล้ว (handler validate ก่อนเรียก) */
  recipient_phone: string;
  topic: string;
  note?: string | null;
  /** เบอร์เจ้าหน้าที่ผู้ติดตาม — AI พูดให้ผู้สมัครโทรกลับ (ไม่ใช่เบอร์ที่ระบบโทรออก) */
  staffPhone?: string | null;
  scheduled_at: Date;
  /**
   * รอบเวลาของวันนั้น (HH:MM) — 1 แถว = 1 วัน = 1 plan (16 ส.ค.) · หลาย step ในวันเดียว
   * รับสายยืนยัน → Lumos `stop_early` หยุด step ที่เหลือของวันนั้น (พรุ่งนี้เป็นแถว/plan ใหม่)
   * ว่าง/ไม่ส่ง = รอบเดียวที่ scheduled_at (แบบเดิม)
   */
  callTimes?: string[] | null;
  /**
   * รอบนี้คือ "สายที่เท่าไหร่" (migration 113) — **คนเลือกเอง** ตอนตั้งรอบ
   *
   * 🔴 ทำไมต้องมี: โหมดตั้งเวลาเป็นรอบ ๆ สร้าง **หนึ่งแถวต่อหนึ่งรอบ** แถวเดี่ยวจึงไม่รู้
   * ว่าตัวเองเป็นรอบที่เท่าไหร่ ⇒ ก่อนหน้านี้ทุกแถวใช้บท "สายแรก" หมด ทั้งที่จอเขียนว่า
   * รอบ 2 ใช้บทรอบถัดไป (จอกับของจริงไม่ตรงกันตั้งแต่ 31 ส.ค. 2569)
   *
   * ไม่ส่ง/null = สายแรก — ของเดิมที่เรียกอยู่จึงไม่ต้องแก้
   */
  callRound?: number | null;
  /** ชื่อเจ้าหน้าที่ผู้ติดตาม — ใช้แนะนำตัวต้นสาย (1 ก.ย. 2569) · ไม่มี = ทักทายโดยไม่เอ่ยชื่อ */
  staffName?: string | null;
  /** หน่วยงานที่ไปทำงาน — บทถามว่า "ไปหน่วยงาน...แล้วใช่ไหม" */
  unitName?: string | null;
};

/** ISO เวลาไทย `…+07:00` — ย้ายไป `./bangkokIso.ts` แล้ว (ส่งออกชื่อเดิมต่อที่นี่) */
export { bangkokIso };

/** ประกอบ ISO (เวลาไทย +07:00) ของ "วันเดียวกับ scheduled_at + เวลา HH:MM" */
function dayAtTime(day: Date, hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  const ymd = day.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  if (!m) return bangkokIso(day);
  const hh = String(Math.min(23, Number(m[1]))).padStart(2, '0');
  return `${ymd}T${hh}:${m[2]}:00+07:00`;
}

export function buildFollowReminderPayload(
  rawEntry: FollowEntryInput,
  rawAdminPhone?: string | null,
): LumosReminderPayload {
  // 🔴 เบอร์ตัวอย่าง 0812345678 ห้ามถึงหู/ถึงมือ AI ทั้งเบอร์ที่พูดและเบอร์ฉุกเฉิน (QA รอบ 3 ข้อ 4) — ทุกเส้นของ Follow ผ่านตรงนี้
  const entry = isPlaceholderPhone(rawEntry.staffPhone) ? { ...rawEntry, staffPhone: null } : rawEntry;
  const adminPhone = rawAdminPhone && !isPlaceholderPhone(rawAdminPhone) ? rawAdminPhone : null;
  // ⚠️ เบอร์ที่ AI **พูด** ให้ผู้สมัครโทรกลับ ไปได้ทางเดียวคือ `steps[].message`
  // (ช่องนั้นคือสิ่งที่ถึงหูผู้รับ) — ส่วน `admin_phone` เป็นเบอร์ที่ **AI โทรไปหา**
  // เมื่อติดต่อผู้รับไม่ได้ คนละเรื่องกัน จึงต้องมีทั้งสองทาง
  /**
   * 🔴 **สายแรกกับสายรอบถัดไปพูดคนละบท** (เจ้าของสั่ง 31 ส.ค. 2569:
   * *"การติดตามต้องมี 2 บทอะ เพราะโทรรอบแรกกับรอบที่ 2 มันไม่เหมือนกันอะ"*)
   *
   * ของเดิมสร้างข้อความครั้งเดียวแล้วยัดให้ทุกรอบ ⇒ รอบสองพูดคำต่อคำเหมือนรอบแรก
   * ทั้งที่เพิ่งคุยกันไป ฟังแล้วเหมือนหุ่นยนต์ที่ไม่รู้ว่าเคยโทรมา
   *
   * `type` ก็เปลี่ยนตามให้ตรงความหมาย — รอบแรกเป็น `remind` (แจ้งครั้งแรก)
   * รอบถัดไปเป็น `follow_up` · ทั้งสองค่าอยู่ในชุดที่ Lumos รับอยู่แล้ว ไม่ใช่ของใหม่
   */
  const messageFor = (round: 'first' | 'repeat') =>
    buildFollowMessage(
      {
        recipientName: entry.recipient_name,
        topic: entry.topic,
        note: entry.note,
        staffPhone: entry.staffPhone,
        staffName: entry.staffName,
        unitName: entry.unitName,
      },
      round,
    );
  /**
   * สายแรกของงานนี้คือสายที่เท่าไหร่ — คนเลือกเองตอนตั้งรอบ (113) · ไม่ระบุ = 1
   * step ถัดไปในวันเดียวกันนับต่อจากนี้ (สายที่ 2 + อีก 1 step = สายที่ 3)
   */
  const baseRound = Number.isInteger(entry.callRound) && (entry.callRound as number) >= 1
    ? (entry.callRound as number)
    : 1;
  const roundOf = (stepIndex: number): 'first' | 'repeat' =>
    baseRound + stepIndex === 1 ? 'first' : 'repeat';
  /**
   * 🔴 ติดตามส่งคนแทนพูดบทของตัวเอง (เจ้าของสั่ง 8 ต.ค. 2569) — สาย 1 คอนเฟิร์ม "พรุ่งนี้มีไปทำงาน เวลา … คอนเฟิร์มไหม"
   * สาย 2–3 ถามว่าออกเดินทางแล้วหรือยัง · ของเดิมใช้บทติดตามทั่วไป สายแรกจึงถาม "ถึงหน่วยงานแล้วใช่ไหม"
   */
  const stepMessage = (stepIndex: number, at: string): string => {
    const atMs = Date.parse(at);
    const replace = replaceScriptOf({
      topic: entry.topic,
      note: entry.note,
      callRound: baseRound + stepIndex,
      callAtMs: atMs,
    });
    if (!replace) return messageFor(roundOf(stepIndex));
    const callYmd = Number.isFinite(atMs)
      ? new Date(atMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
      : '';
    return buildReplaceFollowMessage(
      { recipientName: entry.recipient_name, staffName: entry.staffName, unitName: entry.unitName },
      replace.kind,
      {
        dayWord: replace.workYmd && callYmd ? replaceDayWord(callYmd, replace.workYmd) : null,
        startTime: replace.startTime,
      },
    );
  };
  // หลายรอบในวันเดียว → หลาย step (เวลาต่างกัน) · Lumos หยุดที่เหลือเองเมื่อยืนยัน (stop_early)
  const times = (entry.callTimes || []).filter((t) => /^\d{1,2}:\d{2}$/.test((t || '').trim()));
  const steps =
    times.length > 0
      ? times.map((t, i) => {
          const at = dayAtTime(entry.scheduled_at, t);
          return {
            type: (roundOf(i) === 'first' ? 'remind' : 'follow_up') as 'remind' | 'follow_up',
            message: stepMessage(i, at),
            scheduled_at: at,
          };
        })
      : [
          {
            type: (roundOf(0) === 'first' ? 'remind' : 'follow_up') as 'remind' | 'follow_up',
            message: stepMessage(0, bangkokIso(entry.scheduled_at)),
            scheduled_at: bangkokIso(entry.scheduled_at),
          },
        ];
  return {
    /**
     * 🔴 **ห้ามมี `::` ในรหัสอ้างอิง** (18 ส.ค. 2569: Lumos ดึงไปแล้วแต่ไม่ขึ้น
     * หน้าแจ้งเตือน — ข้อสงสัยหนึ่งคือฝั่งเขาใช้ `::` เป็นตัวคั่นภายในแล้วรายการพังเงียบ)
     * ใช้ `follow-<id>` ให้ตรงกับ person_ref ไปเลย
     *
     * ตัวรับผล (`applyLumosResult`) จับคู่ด้วยค่าใน payload ของแถวนั้นเอง
     * (`payload->>'client_contact_id' = <ค่าที่ Lumos ส่งกลับ>`) — แถวเก่าที่ค้างคิว
     * ด้วยรูป `follow::<id>` จึงยังจับคู่ได้เหมือนเดิม รองรับสองรูปแบบโดยไม่ต้องแปลง
     */
    client_contact_id: `follow-${entry.id}`,
    recipient_name: entry.recipient_name,
    recipient_phone: entry.recipient_phone,
    // ไม่มีเบอร์ = ไม่ส่งคีย์นี้เลย (ดีกว่าส่งค่าว่าง/เบอร์ผิดไปให้ AI โทร)
    ...(adminPhone ? { admin_phone: adminPhone } : {}),
    title: entry.topic,
    language: 'th',
    tone: 'professional',
    steps,
  };
}

/**
 * ═══ หลายรอบของคนเดียวกัน = **แผนเดียวหลาย step** (เจ้าของสั่ง 11 ก.ย. 2569) ═══
 *
 * > *"จะเพิ่มว่า 1 สายโทรกี่รอบก็ต้องโทรทุกรอบ เว้นแต่ว่าถ้าสายไหนมีการรายงานผลว่า
 * >  ไม่ไปแล้ว ยกเลิก อะไรพวกนี้"*
 *
 * ของเดิมส่ง **1 รอบ = 1 แผนแยกกัน** ไปที่เบอร์เดียวกัน ⇒ แผนหลังไปทับแผนแรก
 * (วัดจริง 11 ก.ย.: สายที่นัดทีหลังได้ผล 7/16 · สายที่นัดก่อนได้ผล 1/16)
 *
 * Lumos ออกแบบมาให้ 1 แผนมีหลาย step อยู่แล้ว และมี `stop_early` หยุด step ที่เหลือ
 * เองเมื่อได้คำตอบชัด — ตรงกับข้อ 2 ของเจ้าของพอดี **ไม่ต้องเขียนตรรกะหยุดเอง**
 *
 * ⚠️ ยืม `buildFollowReminderPayload` ของแต่ละแถวมาต่อกัน **ห้ามประกอบข้อความเอง**
 * — บทของสายแรกกับสายถัดไปไม่เหมือนกัน (31 ส.ค. 2569) ตรรกะนั้นอยู่ที่นั่นที่เดียว
 */
export function buildFollowPlanPayload(
  entries: readonly FollowEntryInput[],
  adminPhone?: string | null,
): LumosReminderPayload {
  const sorted = [...entries].sort(
    (a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime(),
  );
  const leader = sorted[0];
  const base = buildFollowReminderPayload(leader, adminPhone);
  // แถวหนึ่งอาจมีหลาย step อยู่แล้ว (callTimes) — flatMap จึงถูกกว่า map
  const steps = sorted.flatMap((e) => buildFollowReminderPayload(e, adminPhone).steps);
  return { ...base, steps };
}

/**
 * ใส่คิว + ดันแผนเดียวที่มีทุกรอบไปหา Lumos
 *
 * 🔴 **หนึ่งแถวคิวต่อหนึ่งรอบเหมือนเดิม** — ทั้งหน้าจอผูกกับแถวต่อรอบ (สถานะ · ผล ·
 * ปุ่มแก้เวลา) เปลี่ยนแค่ **สิ่งที่ยิงออกไป** ไม่ใช่โครงข้อมูล
 *
 * แถวหัวขบวน (`step_position = 0`) ถือ payload ของ **ทั้งแผน** ไว้ — เป็นแถวเดียว
 * ที่ถูก push (และถูกส่งซ้ำ) · แถวที่เหลือเก็บ payload ของตัวเองไว้อ้างอิงเฉย ๆ
 * ⚠️ ถ้าเผลอ push แถวที่เหลือด้วย จะกลายเป็นหลายแผนที่เบอร์เดียวกัน = กลับไปทับกันเหมือนเดิม
 *
 * `plan_ref` + `step_position` คือตัวผูกผลกลับเข้าแถวของรอบนั้น (ดู `applyLumosResult`)
 */
export async function enqueueFollowReminderPlan(
  entries: readonly FollowEntryInput[],
): Promise<Map<string, FollowDispatchState>> {
  const out = new Map<string, FollowDispatchState>();
  if (entries.length === 0) return out;
  // 🔴 1 เบอร์ 1 วัน = 1 แผน (9 ต.ค. 2569) — ส่งมาหลายวัน/หลายเบอร์ แบ่งก่อนเสมอ
  const plans = groupFollowPlans(entries);
  if (plans.length > 1) {
    for (const plan of plans) for (const [id, st] of await enqueueFollowReminderPlan(plan)) out.set(id, st);
    return out;
  }
  if (entries.length === 1) {
    out.set(entries[0].id, await enqueueFollowReminder(entries[0]));
    return out;
  }

  await ensureCallScriptsFresh();
  const sorted = [...entries].sort(
    (a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime(),
  );
  const leader = sorted[0];
  const adminPhone =
    (leader.staffPhone ? toE164Thai(leader.staffPhone) : null) ||
    (await resolveInterviewAdminPhone(null));
  const planPayload = buildFollowPlanPayload(sorted, adminPhone);
  const planRef = `follow-${leader.id}`;

  /**
   * แต่ละแถวเข้าคิวด้วย payload ของตัวเอง **ยกเว้นหัวขบวนที่ถือแผนทั้งก้อน**
   * (ตัวจับผลแบบถอยหลังใช้ `payload->>'client_contact_id'` ซึ่งต้องไม่ซ้ำกันข้ามแถว)
   */
  const items = sorted.map((e) => {
    const own = buildFollowReminderPayload(e, adminPhone);
    return {
      personRef: `follow-${e.id}`,
      payload: e.id === leader.id ? planPayload : own,
      scheduledFor: own.steps[0]?.scheduled_at ?? e.scheduled_at.toISOString(),
    };
  });

  const { added, held, suppressed, guarded: guardedRaw, badScript } = await insertQueueItems('reminder', 'follow', items);
  // บทผิด = ไม่เข้าคิว · ติดตามไม่มีสถานะแยก จึงขึ้น "กันไว้ก่อน" (ต้องมีคนจัดการ) — เหตุจริงอยู่ในแจ้งเตือน (8 ธ.ค. 2569)
  const guarded = [...guardedRaw, ...badScript];
  logInfo('lumos.dispatch.followPlan', {
    planRef,
    rounds: sorted.length,
    steps: planPayload.steps.length,
    added,
    held,
    suppressed,
    guarded,
  });

  const stateOf = (id: string): FollowDispatchState => {
    const ref = `follow-${id}`;
    if (held.includes(ref)) return 'held';
    if (suppressed.includes(ref)) return 'suppressed';
    if (guarded.includes(ref)) return 'guarded';
    // เข้าคิวแล้ว หรือชน unique เดิม (ส่งไปแล้วรอบก่อน) — ทั้งคู่ถือว่าอยู่ในคิว
    return 'queued';
  };
  for (const e of sorted) out.set(e.id, stateOf(e.id));

  // จดว่าแถวไหนอยู่แผนไหน ลำดับที่เท่าไหร่ — ต้องทำก่อน push เพราะผลอาจกลับมาเร็วมาก
  await stampPlanSteps(planRef, sorted.map((e) => `follow-${e.id}`));

  if (sorted.some((e) => out.get(e.id) === 'queued')) {
    // ดันครั้งเดียวทั้งแผน (ไม่รอให้จบ — เหตุผลเดียวกับ enqueueFollowReminder)
    // เบอร์นี้วันนี้มีแผนอื่นรอโทรอยู่แล้ว ⇒ รวมเป็นแผนเดียวแทนการส่งแผนที่สอง
    await pushOrMergeFollowPlan(
      sorted.map((e) => e.id),
      () => launchFollowPush(leader.id, planPayload),
    );
  }
  return out;
}

/**
 * ส่งแผนใหม่ — หรือถ้าเบอร์เดียวกันวันเดียวกันมีสาย AI อื่นรอโทรอยู่ในแผนอื่น ⇒ `replanFollowSetWithLumos` รวมเป็นแผนเดียว
 * (ยกเลิกแผนเดิมที่ Lumos ก่อน แล้วส่งใหม่ทั้งก้อน · ตัวรวมรอแผนที่กำลังส่งของเบอร์นั้นให้จบก่อน)
 */
async function pushOrMergeFollowPlan(ids: readonly string[], push: () => void): Promise<void> {
  let others: string[] = [];
  try {
    others = (await followPhoneDayMates(ids)).filter((id) => !ids.includes(id));
  } catch (e) {
    // อ่านไม่ได้ = ส่งแบบเดิม (ไม่ส่งเลยแย่กว่า) แต่ต้องมีร่องรอย
    logError('lumos.dispatch.follow: หาสายเบอร์เดียวกันวันเดียวกันไม่สำเร็จ — ส่งแผนแยก', e, { ids });
  }
  if (others.length === 0) {
    push();
    return;
  }
  logInfo('lumos.dispatch.follow.merge', { ids, others });
  const merge = replanFollowSetWithLumos({ memberIds: [...ids, ...others], cancelledIds: [], resolveStaffName: staffNameOfPhone })
    .then((r) => {
      if (r.reason) logWarn('lumos.dispatch.follow.merge: ไม่ครบ', { ids, reason: r.reason });
    })
    .catch((e) => logError('lumos.dispatch.follow.merge ล้ม', e, { ids }));
  void merge;
}

/** ส่งแผนแบบไม่รอ + จดว่าเบอร์นี้มีแผนกำลังส่งอยู่ (ตัวรวมแผนรอได้) */
function launchFollowPush(followId: string, payload: LumosReminderPayload): void {
  trackFollowPush(payload.recipient_phone, pushFollowReminderToLumos(followId, payload));
}

/**
 * จด `plan_ref`/`step_position` ให้แถวในแผนเดียวกัน — ลำดับตาม array ที่ส่งเข้ามา
 * ⚠️ ฐานที่ยังไม่ได้รัน migration 117 จะไม่มีคอลัมน์ ⇒ ข้ามไปเงียบ ๆ ได้
 * (ผลจะถอยไปจับด้วย `client_contact_id` แบบเดิม ซึ่งยังถูกสำหรับแถวหัวขบวน)
 */
async function stampPlanSteps(planRef: string, personRefs: readonly string[]): Promise<void> {
  try {
    for (let i = 0; i < personRefs.length; i += 1) {
      await dbQuery(
        `update ${queueTable}
            set plan_ref = $2, step_position = $3
          where channel = 'reminder' and job_ref = 'follow' and person_ref = $1`,
        [personRefs[i], planRef, i],
      );
    }
  } catch (e) {
    if (!isUndefinedColumnError(e)) throw e;
    logWarn('lumos.dispatch.followPlan: ยังไม่ได้รัน migration 117', { planRef });
  }
}

/** รายชื่อ Follow ที่คนกรอก → คิว reminder (throw ให้ handler จัดการ เพราะผู้ใช้ต้องรู้ว่าเข้าคิวไหม) */
/**
 * 🔴 **คืนผลออกไป ไม่ใช่ log ทิ้ง** (เจ้าของสั่ง 25 ส.ค. 2569)
 *
 * เดิมคืน `void` แล้ว log อย่างเดียว ⇒ เวลาระบบ "ไม่ส่ง" (ซึ่งมีหลายทางและถูกต้องทั้งนั้น)
 * **ไม่มีอะไรไปถึงคนใช้งานเลย** · รายการติดตาม 24 ส.ค. 2569 หายเงียบแบบนี้
 * กว่าจะรู้ต้องไล่ฐานย้อนหลังทีละตาราง
 */
export async function enqueueFollowReminder(
  entry: FollowEntryInput,
): Promise<FollowDispatchState> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  /**
   * 🔴 `admin_phone` ของเลน Follow — เจ้าของสั่งเพิ่ม 27 ส.ค. 2569
   * ลำดับ: **เบอร์เจ้าหน้าที่ที่คนกรอกเลือกไว้กับรายการนี้** มาก่อนเสมอ (เขาเจาะจงเอง)
   * ไม่มีค่อยถอยไปใช้ตัวหาเบอร์กลางตัวเดียวกับเลนสัมภาษณ์ (ผู้รับผิดชอบใบขอ →
   * สุ่ม supervisor) · หาไม่ได้เลย = ไม่ส่งคีย์นี้ ไม่ใช่ส่งค่าว่าง
   * ⚠️ รายการ Follow ไม่ผูกกับเลขที่ใบขอ จึงส่ง `null` เข้าไป = ข้ามขั้นผู้รับผิดชอบ
   */
  const adminPhone =
    (entry.staffPhone ? toE164Thai(entry.staffPhone) : null) ||
    (await resolveInterviewAdminPhone(null));
  const payload = buildFollowReminderPayload(entry, adminPhone);
  // แถวตั้งตาราง (มีหลายรอบ) เสิร์ฟเร็วสุด = รอบแรกของวันนั้น (step แรก) — กันวันอนาคตถูก bump มาโทรก่อน
  const scheduledFor = payload.steps[0]?.scheduled_at ?? entry.scheduled_at.toISOString();
  const { added, held, suppressed, guarded: guardedRaw, badScript } = await insertQueueItems('reminder', 'follow', [
    { personRef: `follow-${entry.id}`, payload, scheduledFor },
  ]);
  const guarded = [...guardedRaw, ...badScript];
  logInfo('lumos.dispatch.follow', { followId: entry.id, added, held, suppressed, guarded });
  if (added.length > 0) {
    // ไม่รอ push ให้จบก่อนตอบ — ผลคืน 'queued' ไม่ได้ขึ้นกับ push สำเร็จอยู่แล้ว
    // (แถวเข้าคิวแล้วเสมอ, retry ใน lumosFetch ใช้เวลาได้ถึงวินาทีกว่า ไม่ควรให้คนกดปุ่มรอ —
    // เจอจริง 8 ก.ย. 2569: เพิ่มติดตามทีละแถวจากหน้าเว็บ 16 แถว รอ push ครบก่อนตอบทุกแถว)
    await pushOrMergeFollowPlan([entry.id], () => launchFollowPush(entry.id, payload));
    return 'queued';
  }
  if (held.length > 0) return 'held';
  if (suppressed.length > 0) return 'suppressed';
  if (guarded.length > 0) return 'guarded';
  // ไม่เข้าถังไหนเลย = ชน unique เดิม (ส่งซ้ำ) — ถือว่าอยู่ในคิวแล้ว (push ไปแล้วตอนสร้างครั้งแรก)
  return 'queued';
}

/**
 * 🔴 **ส่งแผนซ้ำต้องใช้รหัสใหม่** (เจ้าของ 21 ต.ค. 2569 "แก้ที่เรา + ส่งรายชื่อ")
 * ส่งซ้ำด้วย `client_contact_id` เดิม ⇒ DELETE ทีหลังไม่ได้ผล (4 วัน: โทรหลังยกเลิก 51/61 สาย · ส่งครั้งเดียว 1/45)
 * รหัสใหม่ = `<รหัสแผน>-g<วินาที>` จดลง `lumos_client_id` (159) ให้ `cancelFollowPlanAtLumos` ยิงรหัสนี้
 */
export function followGenerationClientId(planRef: string, now = new Date()): string {
  return `${planRef}-g${Math.floor(now.getTime() / 1000)}`;
}

/** รหัสที่ Lumos ส่งกลับ → รหัสแผนของเรา · ตัด `-r<n>` (รอบโทรซ้ำ) แล้วตัด `-g<เวลา>` (ส่งแผนซ้ำ) */
export function followPlanRefOfClientId(clientId: string): string {
  const noRetry = clientId.replace(/-r\d+$/, '');
  return noRetry.startsWith('follow-') ? noRetry.replace(/-g\d+$/, '') : noRetry;
}

/**
 * แปลง payload ของคิวเป็น record สำหรับดันตรงไปหา Lumos (push mode)
 *
 * 🔴 ต้อง bump เวลาที่ผ่านมาแล้วก่อนส่งเสมอ — Lumos บังคับ scheduled_at เป็น
 * "now or future" ไม่งั้น**ปัดทิ้งตอน ingest แบบเงียบ ๆ** (เคสจริง 18 ส.ค. 2569)
 * เวลาใน Follow เป็นเวลาที่คนเลือกเอง (เช่นบ่ายสองตั้งรายการให้โทร 09:00 วันนี้)
 * เส้น poll แก้เรื่องนี้ตอนเสิร์ฟด้วย bumpScheduledAtForward — push ไม่ผ่านจุดเสิร์ฟ
 * จึงต้องทำเองที่นี่ (ตัวเดียวกัน: อดีต → now+10 นาที · ทุกค่าเขียนเป็นเวลาไทย +07:00)
 */
export function buildFollowPushRecord(
  payload: LumosReminderPayload,
  now = new Date(),
): LumosPushReminderRecord {
  return bumpScheduledAtForward(payload, now) as unknown as LumosPushReminderRecord;
}

/**
 * ดันรายการ Follow ตรงไปหา Lumos ทันทีหลังเข้าคิว (เจ้าของสั่ง 26 ส.ค. 2569:
 * "กรอกจากระบบเรา แล้วไปขึ้นเขาเลย") — แพตเทิร์นเดียวกับ autoPush ของเลนอื่น:
 * best-effort · push ล้มห้ามทำให้การสร้างรายการล้ม เพราะแถวยังอยู่ในคิว
 * Lumos โทรดึงได้เอง (pull เป็นทางถอยเสมอ) · ไม่ได้ตั้ง env push = ข้ามเงียบ
 *
 * Idempotency-Key = follow-<id> — หนึ่งรายการติดตามส่งได้ครั้งเดียว
 * กันเคสยิงซ้ำ (retry/กดเบิ้ล) กลายเป็นสายที่สองไปหาคนจริง
 */
async function pushFollowReminderToLumos(
  followId: string,
  payload: LumosReminderPayload,
): Promise<void> {
  if (!getLumosPushConfig()) return;
  try {
    const ack = await pushReminders(buildFollowPushRecord(payload), `follow-${followId}`);
    logInfo('lumos.push.follow.ok', { followId, accepted: ack?.accepted });
    /**
     * 🔴 **จดหลักฐานว่าเขารับไปแล้วจริง** (11 ก.ย. 2569) — ก่อนหน้านี้เรารู้แค่
     * "ยิงแล้วไม่ error" พอไม่มีผลกลับมาก็เถียงกันไม่จบว่าของไม่ถึง หรือถึงแล้วเขาไม่โทร
     * `event_id` คือเลขอ้างอิงร่วมกับฝั่งเขา ถามตรง ๆ ได้เลย
     */
    await recordPushAck(followId, ack);
    // ส่งซ้ำสำเร็จหลังเคยล้ม — ต้องล้างธงทิ้ง ไม่งั้นจอเตือนค้างทั้งที่ถึงแล้ว
    await markFollowDispatchState(followId, 'queued', 'push_failed');
  } catch (e) {
    logError('lumos.push.follow failed (ยังอยู่ในคิว — Lumos โทรดึงได้เอง)', e, { followId });
    /**
     * 🔴 **จดลงแถวด้วย ไม่ใช่ log อย่างเดียว** (10 ก.ย. 2569)
     *
     * เดิมล้มแล้วเงียบ: แถวยังขึ้นบนจอว่า "รอ AI โทร" ตลอดไป คนนั่งรอสายที่ไม่มีวันออก
     * — เป็นความเงียบชนิดเดียวกับเคส 24 ส.ค. 2569 ที่ทำให้ต้องมี `followDispatchState.ts`
     * ตั้งแต่แรก · ตอนสอบสวนสายรอบ 1 ที่ค้าง 51 รายการ (10 ก.ย.) แยกไม่ออกเลยว่า
     * **ส่งไม่ถึง** หรือ **ส่งถึงแล้วแต่ Lumos เงียบ** เพราะไม่มีใครจดไว้
     *
     * ⚠️ จดแบบ best-effort — จดไม่ลงก็ห้ามโยนต่อ (ตัวเรียกเป็น `void` ไม่มีใครรับ)
     */
    await markFollowDispatchState(followId, 'push_failed', 'queued', pushErrorText(e), true);
  }
}

/**
 * ทุกแถวที่อยู่ในแผนเดียวกับรายการนี้ (รวมตัวมันเอง)
 * แถวเดี่ยว/ฐานที่ยังไม่ migrate 117 ⇒ คืนแค่ตัวมันเอง
 */
async function planMemberIds(followId: string): Promise<string[]> {
  try {
    const { rows } = await dbQuery<{ id: string }>(
      `select f.id
         from ${followEntriesTable} f
         join ${queueTable} q
           on q.channel = 'reminder' and q.job_ref = 'follow'
          and q.person_ref = 'follow-' || f.id::text
        where q.plan_ref is not null
          and q.plan_ref = (
            select q2.plan_ref from ${queueTable} q2
             where q2.channel = 'reminder' and q2.job_ref = 'follow'
               and q2.person_ref = $1
          )`,
      [`follow-${followId}`],
    );
    const ids = rows.map((r) => r.id);
    return ids.includes(followId) ? ids : [...ids, followId];
  } catch {
    return [followId];
  }
}

/** จด `event_id` ที่ Lumos ตอบกลับลงแถวคิว — best-effort ล้มก็แค่ไม่มีหลักฐาน */
async function recordPushAck(followId: string, ack: unknown): Promise<void> {
  const eventId = firstEventIdOf(ack);
  try {
    await dbQuery(
      // event ใหม่ = ผลนำเข้าเดิมใช้ไม่ได้ ล้างให้ตัวถาม (`followLumosWatch.ts`) ถามใหม่ (14 ต.ค. 2569)
      `update ${queueTable}
          set push_event_id = $2, push_accepted_at = now(),
              lumos_import_status = null, lumos_import_error = null, lumos_import_checked_at = null
        where channel = 'reminder' and job_ref = 'follow' and person_ref = $1`,
      [`follow-${followId}`, eventId],
    );
  } catch (e) {
    if (!isUndefinedColumnError(e)) {
      logWarn('lumos.push.follow: จด event_id ไม่สำเร็จ', {
        followId,
        reason: e instanceof Error ? e.message : String(e),
      });
    }
    // ยังไม่ได้รัน migration 118 — ข้ามไปเงียบ ๆ (ไม่ใช่เรื่องคอขาดบาดตาย)
  }
  // ส่งแผนรหัสนี้ใหม่แล้ว = แผนนี้วิ่งอยู่อีกครั้ง — ล้างเครื่องหมาย "จบแล้ว" (141) ไม่งั้นยกเลิกครั้งหน้าจะถูกข้าม
  try {
    await dbQuery(
      `update ${queueTable} set lumos_plan_closed_at = null
        where channel = 'reminder' and job_ref = 'follow' and person_ref = $1`,
      [`follow-${followId}`],
    );
  } catch (e) {
    // ยังไม่ได้รัน migration 141 — ข้ามไปเงียบ ๆ
    if (!isUndefinedColumnError(e)) {
      logWarn('lumos.push.follow: ล้างเครื่องหมายแผนจบไม่สำเร็จ', {
        followId,
        reason: e instanceof Error ? e.message : String(e),
      });
    }
  }
}

/**
 * จดรหัสที่จะส่งให้ Lumos ลงแถวหัวขบวน **ก่อน push** (159 · 21 ต.ค. 2569)
 * ส่งไม่ผ่าน ตัวส่งซ้ำ (`followPushRetryWorker`) ใช้รหัสเดิมนี้ = Lumos ตัดซ้ำให้ · ยกเลิกยิงรหัสนี้
 * โยน error เมื่อจดไม่ได้ — ห้ามส่งแผนที่เรายกเลิกไม่ได้ · ยังไม่ migrate = ข้าม (ยกเลิกใช้รหัสแถวแบบเดิม)
 */
async function rememberLumosClientId(followId: string, lumosClientId: string): Promise<void> {
  try {
    await dbQuery(
      `update ${queueTable} set lumos_client_id = $2
        where channel = 'reminder' and job_ref = 'follow' and person_ref = $1`,
      [`follow-${followId}`, lumosClientId],
    );
  } catch (e) {
    if (!isUndefinedColumnError(e)) throw e;
  }
}


/**
 * ข้อความสั้นที่เอาไปโชว์บนจอได้ — **ต้องบอกเหตุจริง ไม่ใช่แค่ "fetch failed"**
 *
 * 🔴 `pushReminders` โยนสองแบบ: (1) Lumos ตอบ 4xx/5xx ⇒ ข้อความมีสถานะ+เหตุจากเขา
 * (2) ต่อไม่ถึงเลย ⇒ `fetch()` ของ Node โยน `TypeError: fetch failed` เปล่า ๆ
 * เหตุจริงซ่อนใน `.cause` · `errorSummaryText` คลี่ให้ (ตัวเดียวกับที่ `logError` ใช้)
 *
 * ⚠️ ข้อความที่ได้มีแต่สถานะ/รหัส network/body ที่ Lumos ตอบ — **ไม่มีคีย์หรือ payload**
 * (คอลัมน์นี้ถูกส่งออกไปให้จอผู้ใช้เห็น)
 */
function pushErrorText(e: unknown): string {
  return errorSummaryText(e, 300);
}

/**
 * เปลี่ยน `dispatch_state` ของรายการติดตาม — เปลี่ยนเฉพาะเมื่อค่าปัจจุบันตรงกับ `from`
 *
 * เงื่อนไข `from` กันไม่ให้ทับสถานะที่มีความหมายกว่า (`held`/`suppressed`/`no_phone`
 * ฯลฯ ซึ่งแปลว่า **ตั้งใจไม่ส่ง**) — เคสนั้นไม่มีการ push อยู่แล้ว
 */
async function markFollowDispatchState(
  followId: string,
  to: FollowDispatchState,
  from: FollowDispatchState,
  error: string | null = null,
  /**
   * 🔴 13 ต.ค. 2569 (ไล่ "อะไรที่จะไม่โทร" A9): push ล้มเร็วกว่าที่ผู้เรียกจดสถานะ (แถวยังเป็น null)
   * ⇒ เดิมธง push_failed ไม่ติด แล้วผู้เรียกเขียน "queued" ทับ ⇒ ตัวส่งซ้ำไม่เห็น · จอบอกส่งแล้ว
   */
  fromNullToo = false,
): Promise<void> {
  /**
   * 🔴 **ติดธงทั้งแผน ไม่ใช่แค่แถวหัวขบวน** (แก้ 11 ก.ย. 2569)
   *
   * แผนเดียวมีหลายสาย แต่ push ครั้งเดียวที่หัวขบวน · ของเดิมติดธงแถวเดียว
   * ⇒ สายที่ 2 ขึ้นจอว่า "ส่งแล้ว" ทั้งที่ไม่มีอะไรถูกส่งเลย = **จอโกหก**
   * (เจ้าของเห็นเองจากเคส "ไบรโอนี่ คิคิ": ร1 push_failed · ร2 queued)
   */
  const ids = await planMemberIds(followId);
  try {
    await dbQuery(
      `update ${followEntriesTable}
          set dispatch_state = $2, dispatch_error = $4
        where id = any($1::uuid[]) and (dispatch_state = $3 or ($5::boolean and dispatch_state is null))`,
      [ids, to, from, error, fromNullToo],
    );
  } catch (e) {
    /**
     * ฐานที่ยังไม่ได้รัน migration 116 ไม่มีคอลัมน์ `dispatch_error` — ถอยไปเขียน
     * เฉพาะสถานะ ดีกว่าไม่จดอะไรเลยแล้วกลับไปเงียบแบบเดิม
     */
    try {
      await dbQuery(
        `update ${followEntriesTable} set dispatch_state = $2
          where id = any($1::uuid[]) and (dispatch_state = $3 or ($4::boolean and dispatch_state is null))`,
        [ids, to, from, fromNullToo],
      );
    } catch (e2) {
      logError('lumos.push.follow: จด dispatch_state ไม่สำเร็จ', e2, { followId, to });
      return;
    }
    logWarn('lumos.push.follow: จดเหตุผลไม่ได้ (ยังไม่ได้ migrate 116?)', {
      followId,
      reason: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * ยกเลิกรายการ Follow ในคิว — ฝั่งเราได้ผลเฉพาะแถวที่ Lumos ยังไม่ดึงไป (pending)
 *
 * 🔴 เมื่อเปิด push mode ต้องแจ้งยกเลิกฝั่ง Lumos ด้วยเสมอ — record ไปอยู่ในระบบเขา
 * ตั้งแต่ตอนสร้างแล้ว ยกเลิกแค่คิวฝั่งเรา = AI ยังโทรหาคนจริงเรื่องงานที่ยกเลิกไปแล้ว
 * (กู้คืนไม่ได้) · best-effort เหมือนตอน push: แจ้งไม่สำเร็จแค่ log ไม่ทำให้การยกเลิกล้ม
 * และยิงแม้คิวฝั่งเราไม่มีแถว pending (Lumos อาจถือ record อยู่โดยที่ฝั่งเราปิดไปแล้ว)
 *
 * 🔴 **รอบที่อยู่ในแผนเดียวกับรอบอื่น ต้องส่งแผนใหม่ — ห้ามยกเลิกด้วยรหัสของรอบเอง**
 * (ไล่ทดสอบ 1 ต.ค. 2569 · เจ้าของ Choice "กดยกเลิกรอบแล้ว AI ยังโทร → แก้")
 * Lumos รู้จักแผนหลายรอบด้วยรหัสของหัวขบวน (`plan_ref`) เท่านั้น ของเดิมยกเลิกด้วย `follow-<id>` ของรอบ:
 * · รอบหลังของชุด → Lumos ไม่มีรหัสนั้น (404) ขั้นยังอยู่ในแผน **AI โทรตามเวลาเดิม** (เจอจริง 3 สายที่ถูกยกเลิกไปแล้ว)
 * · หัวขบวน → ยกเลิกทั้งแผน รอบที่เหลือหายเงียบทั้งที่จอยังขึ้นว่ารอโทร
 * ⇒ แถวที่มีรอบอื่นอยู่แผนเดียวกัน: ยกเลิกแถวนี้แล้ว `resyncFollowPlanWithLumos` (ยกเลิกแผนเดิมก่อน + ส่งรอบที่เหลือเป็นแผนใหม่)
 *   ไม่เหลือรอบที่ส่งได้ = ยกเลิกแผนเดิมทิ้งทั้งก้อน · ต้องส่ง `resolveStaffName` มา (ประกอบบทของแผนใหม่)
 * ⚠️ ผู้เรียกต้องติดธง `cancelled_at` ของแถวนี้ก่อนเรียก — ไม่งั้นแผนใหม่ดึงแถวนี้กลับเข้าไป
 */
export async function cancelFollowReminder(
  followId: string,
  resolveStaffName?: (phone: string | null) => Promise<string | null>,
): Promise<boolean> {
  const ownRef = `follow-${followId}`;
  /** แผนที่แถวนี้อยู่ + มีรอบอื่นอยู่แผนเดียวกันไหม — อ่านก่อนเปลี่ยนสถานะคิว */
  let planRef: string | null = null;
  let sharedPlan = false;
  try {
    const { rows: planRows } = await dbQuery<{ plan_ref: string | null; others: string | null }>(
      `select q.plan_ref,
              (select count(*) from ${queueTable} o
                where o.channel = 'reminder' and o.job_ref = 'follow'
                  and o.plan_ref = q.plan_ref and o.person_ref <> q.person_ref)::text as others
         from ${queueTable} q
        where q.channel = 'reminder' and q.job_ref = 'follow' and q.person_ref = $1
        limit 1`,
      [ownRef],
    );
    planRef = planRows[0]?.plan_ref ?? null;
    sharedPlan = planRef != null && Number(planRows[0]?.others ?? 0) > 0;
  } catch (e) {
    // ยังไม่รัน 117 (ไม่มี plan_ref) = ไม่มีแผนหลายรอบ ⇒ ยกเลิกด้วยรหัสของรอบเหมือนเดิม
    if (!isUndefinedColumnError(e)) throw e;
  }

  const { rows } = await dbQuery<{ id: number }>(
    `update ${queueTable}
        set status = 'cancelled', updated_at = now()
      where channel = 'reminder' and job_ref = 'follow'
        and person_ref = $1 and status = 'pending'
      returning id`,
    [ownRef],
  );
  if (getLumosPushConfig()) {
    try {
      if (sharedPlan && planRef && resolveStaffName) {
        const resync = await resyncFollowPlanWithLumos(followId, resolveStaffName);
        if (resync.rounds === 0) await cancelPushedReminderIgnoringMissing(planRef);
        logInfo('lumos.push.follow.cancel.plan', { followId, planRef, ...resync });
      } else {
        // แผนที่จบแล้วไม่ส่งซ้ำ (9 ต.ค. 2569 — ยกเลิกซ้ำแล้วไปโดนแผนใหม่ของเบอร์เดียวกัน)
        const outcome = await cancelFollowPlanAtLumos(planRef ?? ownRef);
        logInfo('lumos.push.follow.cancel.ok', { followId, outcome });
      }
    } catch (e) {
      logError('lumos.push.follow.cancel failed (คิวฝั่งเรายกเลิกแล้ว)', e, { followId });
    }
  }
  return rows.length > 0;
}

/**
 * ยกเลิกแผนติดตามที่ Lumos — 404 (เขาไม่มี record นี้แล้ว/ไม่เคยถึง) ถือว่าสำเร็จ · error อื่นโยนต่อ
 * 🔴 9 ต.ค. 2569: แผนที่จบแล้ว **ไม่ส่งซ้ำ** — ยกเลิกแผนที่จบแล้วซ้ำ = แผนใหม่ของเบอร์เดียวกันโดนยกเลิกตาม (ดู `followLumosCancel`)
 */
export async function cancelPushedReminderIgnoringMissing(clientContactId: string): Promise<void> {
  await cancelFollowPlanAtLumos(clientContactId);
}

/**
 * 🔴 **แก้รายการ Follow แล้วต้องแก้บทพูดในคิวด้วย** (เจ้าของสั่ง 17 ส.ค. 2569 — "เพิ่มให้แก้ไขได้")
 *
 * payload ถูกสร้างตอน **เข้าคิว** ไม่ใช่ตอนเสิร์ฟ — แก้แถวในฐานเฉย ๆ แล้วไม่แตะคิว
 * = AI ยังโทรไปพูดชื่อ/เรื่อง/เบอร์ติดต่อกลับ**ชุดเก่า** โดยที่หน้าจอโชว์ชุดใหม่
 * (พังเงียบสนิท ไม่มีอะไรเตือน)
 *
 * ⚠️ ได้ผลเฉพาะแถวที่ **Lumos ยังไม่ดึงไป** (`status='pending'`) — ดึงไปแล้วเรียกคืนไม่ได้
 * คืนจำนวนแถวที่แก้ได้จริง เพื่อให้ฝั่ง API บอกคนใช้ได้ว่า "สายที่ออกไปแล้วใช้ข้อมูลเดิม"
 *
 * ⚠️ **ช่องโหว่ push mode (รู้แล้ว ตั้งใจยังไม่ปิด — 26 ส.ค. 2569):** ตอนสร้างเรา push
 * record ไปหา Lumos แล้ว การแก้ตรงนี้อัปเดตแค่คิวฝั่งเรา ⇒ ฝั่ง Lumos ยังถือบทพูดชุดเก่า
 * ยังไม่ wire re-push เพราะไม่รู้ว่า Lumos เจอ client_contact_id ซ้ำแล้ว "ทับ" หรือ
 * "สร้างซ้ำ" — ถ้าสร้างซ้ำ = คนจริงโดนโทรสองสาย ซึ่งแย่กว่าบทพูดเก่า · รอยืนยันจากทีม Lumos
 */
export async function refreshFollowReminderPayload(entry: FollowEntryInput): Promise<number> {
  // บทฉบับแก้จากหน้าตั้งค่า — โหลดก่อนประกอบบทเสมอ (ล้มก็ใช้บทเดิม ไม่ทำให้สายล้ม)
  await ensureCallScriptsFresh();
  /**
   * 🔴 `admin_phone` ของเลน Follow — เจ้าของสั่งเพิ่ม 27 ส.ค. 2569
   * ลำดับ: **เบอร์เจ้าหน้าที่ที่คนกรอกเลือกไว้กับรายการนี้** มาก่อนเสมอ (เขาเจาะจงเอง)
   * ไม่มีค่อยถอยไปใช้ตัวหาเบอร์กลางตัวเดียวกับเลนสัมภาษณ์ (ผู้รับผิดชอบใบขอ →
   * สุ่ม supervisor) · หาไม่ได้เลย = ไม่ส่งคีย์นี้ ไม่ใช่ส่งค่าว่าง
   * ⚠️ รายการ Follow ไม่ผูกกับเลขที่ใบขอ จึงส่ง `null` เข้าไป = ข้ามขั้นผู้รับผิดชอบ
   */
  const adminPhone =
    (entry.staffPhone ? toE164Thai(entry.staffPhone) : null) ||
    (await resolveInterviewAdminPhone(null));
  const payload = buildFollowReminderPayload(entry, adminPhone);
  const scheduledFor = payload.steps[0]?.scheduled_at ?? entry.scheduled_at.toISOString();
  const { rows } = await dbQuery<{ id: number }>(
    `update ${queueTable}
        set payload = $2, next_attempt_at = $3, updated_at = now()
      where channel = 'reminder' and job_ref = 'follow'
        and person_ref = $1 and status = 'pending'
      returning id`,
    [`follow-${entry.id}`, JSON.stringify(payload), scheduledFor],
  );
  logInfo('lumos.dispatch.follow.refresh', { followId: entry.id, updated: rows.length });
  return rows.length;
}

/**
 * ═══ แก้รายการแล้ว **ส่งแผนใหม่ให้ Lumos** (เจ้าของสั่ง 13 ก.ย. 2569) ═══
 *
 * ปิดรูที่จดค้างไว้ตั้งแต่ 26 ส.ค. 2569 ว่า *"แก้ตรงนี้อัปเดตแค่คิวฝั่งเรา ⇒ ฝั่ง Lumos
 * ยังถือบทพูดชุดเก่า"* · วันนี้พิสูจน์แล้วว่ามันกัดจริงกับงานของวันพรุ่งนี้ 3 ใน 10 คน:
 *
 * | คน | เวลาในฐานเรา | เวลาที่ Lumos ถืออยู่ |
 * | --- | --- | --- |
 * | พัฒนายุทธ | 07:00 , 08:00 | **07:00 เท่านั้น** |
 * | กันตพงศ์ | 07:00 , 08:00 | 07:00 , **20:00** (เวลาก่อนแก้) |
 * | ปัญญาพร | 05:50 , 06:50 | **ไม่มีของพรุ่งนี้เลย** (โทรไปแล้ววันนี้ตามเวลาเดิม) |
 *
 * ⇒ ทั้งสามรายเป็นแถวที่ถูก **กดแก้ไขหลังส่งไปแล้ว** · อีก 7 คนที่ไม่ได้แก้ ครบถูกต้องหมด
 *
 * 🔴 **วิธีที่เลือก: ยกเลิกของเดิมที่ Lumos ก่อน แล้วค่อยส่งแผนใหม่ทั้งก้อน**
 * ไม่ใช่ push ทับ — เพราะยังไม่มีใครยืนยันว่า Lumos เจอ `client_contact_id` ซ้ำแล้ว
 * "ทับ" หรือ "สร้างเพิ่ม" · ถ้าสร้างเพิ่ม = คนจริงโดนโทรซ้ำ ซึ่งแย่กว่าบทพูดเก่า
 * ส่วนเส้น DELETE เรารู้ว่าใช้ได้จริง (ใช้ตอนยกเลิกอยู่แล้ว)
 *
 * ⚠️ **Idempotency-Key ต้องเปลี่ยนทุกครั้งที่ส่งใหม่** — ของเดิมใช้ `follow-<id>` คงที่
 * เพื่อกันยิงซ้ำกลายเป็นสายที่สอง · ถ้าใช้คีย์เดิมหลังยกเลิก Lumos จะตอบด้วยผลเก่า
 * แล้วแผนใหม่ไม่เข้าระบบเขาเลย ⇒ ต่อท้ายด้วยเวลาที่ส่งใหม่
 *
 * ⚠️ **รอบที่โทรไปแล้วหรือยกเลิกแล้ว ห้ามเอากลับเข้าแผนใหม่** — ไม่งั้นคนที่รับสายไปแล้ว
 * โดนโทรซ้ำเรื่องเดิม · เอาเฉพาะแถวที่ยัง `pending` และยังไม่ถูกยกเลิก/ปิดงาน
 */
export type FollowPlanResync = {
  /** จำนวนรอบที่ประกอบเป็นแผนใหม่ (0 = ไม่มีอะไรต้องส่ง) */
  rounds: number;
  /** ยกเลิกของเดิมฝั่ง Lumos ได้ไหม (`false` ทั้งที่มี `rounds` = เสี่ยงของเก่าค้าง) */
  cancelled: boolean;
  /** ส่งแผนใหม่ออกไปแล้วหรือยัง */
  pushed: boolean;
  /** เหตุผลเมื่อไม่ได้ทำอะไร — ต้องบอกคนกด ไม่ใช่เงียบ */
  reason?: string;
};

type FollowPlanRow = {
  id: string;
  recipient_name: string;
  recipient_phone: string;
  topic: string;
  note: string | null;
  staff_phone: string | null;
  unit_name: string | null;
  scheduled_at: string | Date;
  /** เวลาโทรหลายรอบในแถวเดียว (คอลัมน์เป็น text[]) */
  call_times: string[] | null;
  call_round: number | null;
};

export async function resyncFollowPlanWithLumos(
  entryId: string,
  resolveStaffName: (phone: string | null) => Promise<string | null>,
): Promise<FollowPlanResync> {
  if (!getLumosPushConfig()) return { rounds: 0, cancelled: false, pushed: false, reason: 'push ปิดอยู่' };

  // แถวเดิมที่เคยถูกส่ง — `plan_ref` คือ client_contact_id ที่ Lumos รู้จัก
  let oldPlanRef = `follow-${entryId}`;
  try {
    const { rows } = await dbQuery<{ plan_ref: string | null }>(
      `select plan_ref from ${queueTable}
        where channel = 'reminder' and job_ref = 'follow' and person_ref = $1
        limit 1`,
      [`follow-${entryId}`],
    );
    if (rows[0]?.plan_ref) oldPlanRef = rows[0].plan_ref;
  } catch (e) {
    if (!isUndefinedColumnError(e)) throw e;
  }

  const { rows: members } = await dbQuery<FollowPlanRow>(
    `select f.id, f.recipient_name, f.recipient_phone, f.topic, f.note,
            f.staff_phone, f.unit_name, f.scheduled_at, f.call_times, f.call_round
       from ${followEntriesTable} f
       join ${queueTable} q
         on q.channel = 'reminder' and q.job_ref = 'follow'
        and q.person_ref = 'follow-' || f.id::text
      where q.status = 'pending'
        and f.cancelled_at is null and f.completed_at is null
        and coalesce(q.plan_ref, q.person_ref) = $1
        -- 🔴 **รอบที่เลยเวลานัดมาแล้ว ห้ามใส่กลับเข้าแผนใหม่**
        -- Lumos รับแต่เวลา "ตอนนี้หรืออนาคต" ⇒ ใส่เวลาที่ผ่านมาแล้วเข้าไป
        -- เขาอาจโทรทันที = คนจริงโดนโทรซ้ำรอบที่เพิ่งคุยไป (แถวยัง pending อยู่ได้
        -- ตั้งสองชั่วโมงเพราะผลกลับช้า — ห้ามใช้สถานะคิวเป็นตัวตัดสินอย่างเดียว)
        and f.scheduled_at > now()
      order by f.scheduled_at`,
    [oldPlanRef],
  );
  if (members.length === 0) {
    return {
      rounds: 0,
      cancelled: false,
      pushed: false,
      reason: 'ไม่มีรอบที่ยังส่งได้ (โทรไปแล้ว ยกเลิกแล้ว หรือเลยเวลานัดหมดแล้ว)',
    };
  }

  /**
   * 🔴 เบอร์เดียวกันวันเดียวกันมีสาย AI รอโทรอยู่ในแผนอื่น (9 ต.ค. 2569) ⇒ ส่งแผนนี้แผนเดียวจะกลายเป็น 2 แผนในวันเดียว
   * ⇒ ให้ตัวรวม (`replanFollowSetWithLumos`) ยกเลิกทุกแผนที่เกี่ยวแล้วส่งเป็นแผนเดียวต่อเบอร์ต่อวัน
   */
  const memberIdList = members.map((m) => String(m.id));
  const others = (await followPhoneDayMates(memberIdList)).filter((id) => !memberIdList.includes(id));
  if (others.length > 0) {
    const r = await replanFollowSetWithLumos({ memberIds: [...memberIdList, ...others], cancelledIds: [], resolveStaffName });
    return {
      rounds: r.rounds,
      cancelled: r.cancelledOld,
      pushed: r.plans > 0 && r.pushedPlans === r.plans,
      reason: r.reason,
    };
  }

  await ensureCallScriptsFresh();
  const entries: FollowEntryInput[] = [];
  for (const m of members) {
    entries.push({
      id: m.id,
      recipient_name: m.recipient_name,
      recipient_phone: m.recipient_phone,
      topic: m.topic,
      note: m.note,
      staffPhone: m.staff_phone,
      staffName: await resolveStaffName(m.staff_phone),
      unitName: m.unit_name,
      scheduled_at: new Date(String(m.scheduled_at)),
      callTimes: m.call_times,
      callRound: m.call_round,
    });
  }

  const leader = entries[0];
  const adminPhone =
    (leader.staffPhone ? toE164Thai(leader.staffPhone) : null) ||
    (await resolveInterviewAdminPhone(null));
  const planPayload = buildFollowPlanPayload(entries, adminPhone);
  const newPlanRef = `follow-${leader.id}`;

  // ① ยกเลิกของเดิมก่อนเสมอ — ห้ามให้มีสองแผนวิ่งอยู่ที่เบอร์เดียวกัน
  let cancelled = false;
  try {
    // 404 = เขาไม่มี record นี้อยู่แล้ว · แผนที่จบแล้วไม่ส่งซ้ำ (9 ต.ค. 2569) — ทั้งคู่ถือว่าไม่มีของเก่าค้าง
    await cancelFollowPlanAtLumos(oldPlanRef);
    cancelled = true;
  } catch (e) {
    logError('lumos.push.follow.resync: ยกเลิกของเดิมไม่สำเร็จ', e, { oldPlanRef });
  }
  if (!cancelled) {
    return {
      rounds: entries.length,
      cancelled: false,
      pushed: false,
      reason: 'ยกเลิกของเดิมที่ Lumos ไม่สำเร็จ — ยังไม่ส่งใหม่ เพราะจะกลายเป็นโทรซ้ำสองสาย',
    };
  }

  // ② เขียน payload/ลำดับใหม่ลงคิวก่อน push (ผลอาจกลับมาเร็วมาก)
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const own = buildFollowReminderPayload(e, adminPhone);
    const payload = i === 0 ? planPayload : own;
    await dbQuery(
      `update ${queueTable}
          set payload = $2, next_attempt_at = $3, updated_at = now()
        where channel = 'reminder' and job_ref = 'follow' and person_ref = $1
          and status = 'pending'`,
      [`follow-${e.id}`, JSON.stringify(payload), own.steps[0]?.scheduled_at ?? e.scheduled_at.toISOString()],
    );
  }
  await stampPlanSteps(newPlanRef, entries.map((e) => `follow-${e.id}`));
  try {
    await dbQuery(
      `update ${queueTable}
          set push_event_id = null, push_accepted_at = null
        where channel = 'reminder' and job_ref = 'follow' and plan_ref = $1`,
      [newPlanRef],
    );
  } catch (e) {
    if (!isUndefinedColumnError(e)) throw e;
  }

  // ③ ส่งใหม่ทั้งแผน — คีย์ต้องใหม่ ไม่งั้นโดนกันซ้ำแล้วของใหม่ไม่เข้า
  let pushed = false;
  try {
    const lumosClientId = followGenerationClientId(newPlanRef);
    await rememberLumosClientId(leader.id, lumosClientId);
    const ack = await pushReminders(
      buildFollowPushRecord({ ...planPayload, client_contact_id: lumosClientId }),
      lumosClientId,
    );
    await recordPushAck(leader.id, ack);
    await markFollowDispatchState(leader.id, 'queued', 'push_failed');
    pushed = true;
    logInfo('lumos.push.follow.resync.ok', {
      oldPlanRef,
      newPlanRef,
      rounds: entries.length,
      steps: planPayload.steps.length,
    });
  } catch (e) {
    logError('lumos.push.follow.resync: ส่งแผนใหม่ไม่สำเร็จ', e, { newPlanRef });
    await markFollowDispatchState(leader.id, 'push_failed', 'queued', pushErrorText(e), true);
  }

  return {
    rounds: entries.length,
    cancelled,
    pushed,
    reason: pushed ? undefined : 'ยกเลิกของเดิมแล้วแต่ส่งแผนใหม่ไม่สำเร็จ — ตัวส่งซ้ำจะลองให้เอง',
  };
}

/** วันที่ (ปฏิทินไทย) ของสายติดตาม — ใช้แบ่ง "แผนละวัน" · ประกาศระดับโมดูล (กติกา `new Intl.*`) */
const FOLLOW_PLAN_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * ═══ 🔴 1 เบอร์ 1 วัน = 1 แผน (เจ้าของ 9 ต.ค. 2569 "ถ้ามันผิดที่เราก็ต้องแก้ที่เรา") ═══
 *
 * เคสจริง 9 ต.ค. 2569: สลับสายส่งคนแทนเป็น AI ทีละสาย ⇒ เบอร์เดียวมี 2 แผนในวันเดียว (07:00 กับ 07:45)
 * Lumos โทรแค่แผนเดียวไป 7 ใน 10 เบอร์ — อาการเดียวกับ 11 ก.ย. 2569 ("1 รอบ = 1 แผน แผนหลังทับแผนแรก")
 * ⇒ ทุกทางที่ส่งแผน (สร้าง · แก้ทั้งชุด · ส่งใหม่) ต้องรวม **ทุกสาย AI ที่ยังรอโทรของเบอร์นั้นในวันนั้น** เป็นแผนเดียว
 * และกลุ่มต้องแยกด้วย **เบอร์ + วัน** ไม่ใช่วันอย่างเดียว (เดิม `replanFollowSetWithLumos` แบ่งแค่วัน —
 * รอบดึง iRecruit ที่แก้ชื่อหลายคนพร้อมกัน = สายของหลายคนรวมแผนเดียวไปโทรเบอร์หัวขบวน)
 */
export function followPlanKey(e: { recipient_phone: string; scheduled_at: Date }): string {
  return `${e.recipient_phone}|${FOLLOW_PLAN_DAY.format(e.scheduled_at)}`;
}

/** แบ่งสายเป็นแผน: เบอร์ + วัน (ไทย) · ในแผนเรียงตามเวลา · หัวขบวน = สายแรก */
export function groupFollowPlans<T extends { recipient_phone: string; scheduled_at: Date }>(entries: readonly T[]): T[][] {
  const byKey = new Map<string, T[]>();
  const sorted = [...entries].sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime());
  for (const e of sorted) {
    const key = followPlanKey(e);
    byKey.set(key, [...(byKey.get(key) ?? []), e]);
  }
  return [...byKey.values()].sort((a, b) => a[0].scheduled_at.getTime() - b[0].scheduled_at.getTime());
}

/**
 * สาย AI ที่ยังรอโทร (คิว pending · ยังไม่ถึงเวลา · ยังไม่ปิด/ยกเลิก) ที่ **เบอร์เดียวกัน วันเดียวกัน** กับแถวที่ส่งมา
 * (รวมตัวมันเองถ้าเข้าเงื่อนไข) — ใช้ขยายชุดก่อนส่งแผน ให้เหลือแผนเดียวต่อเบอร์ต่อวัน
 */
export async function followPhoneDayMates(ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { rows } = await dbQuery<{ id: string }>(
    `select distinct m.id::text as id
       from ${followEntriesTable} t
       join ${followEntriesTable} m
         on m.recipient_phone = t.recipient_phone
        and (m.scheduled_at at time zone 'Asia/Bangkok')::date = (t.scheduled_at at time zone 'Asia/Bangkok')::date
       join ${queueTable} mq
         on mq.channel = 'reminder' and mq.job_ref = 'follow'
        and mq.person_ref = 'follow-' || m.id::text and mq.status = 'pending'
      where t.id = any($1::uuid[])
        and m.cancelled_at is null and m.completed_at is null
        and coalesce(m.call_mode, 'ai') = 'ai'
        and m.scheduled_at > now()`,
    [[...ids]],
  );
  return rows.map((r) => r.id);
}

/**
 * แผนที่กำลังส่งอยู่ (ยังไม่ได้คำตอบจาก Lumos) แยกตามเบอร์ — ตัวรวมแผนต้องรอให้จบก่อนยกเลิกของเดิม
 * ไม่งั้น: สร้างสาย A (ส่งแบบไม่รอ) → อีกเสี้ยววิสร้างสาย B เบอร์เดียวกัน → ยกเลิกแผน A ก่อนที่ A จะถึง Lumos
 * → A ถึงทีหลัง = กลับมาเป็น 2 แผน · เซิร์ฟเวอร์เป็น process เดียว (docker-compose `app`) ⇒ ล็อกในหน่วยความจำพอ
 */
const inflightFollowPush = new Map<string, Promise<unknown>>();

function trackFollowPush(phone: string, p: Promise<unknown>): void {
  const prev = inflightFollowPush.get(phone);
  const next = Promise.allSettled([prev, p]).then(() => undefined);
  inflightFollowPush.set(phone, next);
  void next.then(() => {
    if (inflightFollowPush.get(phone) === next) inflightFollowPush.delete(phone);
  });
}

async function awaitFollowPushes(phones: Iterable<string>): Promise<void> {
  await Promise.allSettled([...new Set(phones)].map((ph) => inflightFollowPush.get(ph)));
}

export type FollowSetReplan = {
  /** สายของ AI ที่อยู่ในแผนใหม่ (รอโทรอยู่จริงในคิว) */
  rounds: number;
  /** จำนวนแผนที่ต้องส่ง (แผนละวัน) */
  plans: number;
  /** ยกเลิกแผนเดิมที่ Lumos สำเร็จหมดไหม (ไม่สำเร็จ = ไม่ส่งใหม่) */
  cancelledOld: boolean;
  /** แผนที่ส่งออกไปแล้ว */
  pushedPlans: number;
  /** สถานะการส่งของสายที่เพิ่งเข้าคิวรอบนี้ (สายใหม่ / สลับจากคนโทรมาเป็น AI) */
  states: Record<string, FollowDispatchState>;
  /** เหตุผลเมื่อไม่ครบ — ต้องบอกคนกด ไม่ใช่เงียบ */
  reason?: string;
};

/**
 * ═══ แก้ตารางทั้งชุดแล้ว **ส่งแผนใหม่ให้ Lumos** (เจ้าของ Choice 1 ต.ค. 2569 "แก้ตารางหลังบันทึกไม่ได้ → แก้") ═══
 *
 * ผู้เรียก (`PATCH /api/follow` action `replace_schedule`) แก้แถวในฐานเสร็จก่อนแล้ว — ยกเลิกสายที่เอาออก ·
 * ย้ายเวลา/สลับคนโทร · เพิ่มสายใหม่ · ตัวนี้ทำให้ Lumos ถือชุดเดียวกับในฐาน:
 * ① รหัสแผนเดิมทุกตัวที่เกี่ยว (แถวที่ยังอยู่ + แถวที่เพิ่งยกเลิก) → **ยกเลิกที่ Lumos ก่อนเสมอ** (404 = ไม่มีของค้าง)
 *    ยกเลิกไม่สำเร็จ ⇒ **ห้ามส่งใหม่** (สองแผนที่เบอร์เดียว = คนจริงโดนโทรซ้ำ) — กติกาเดียวกับ `resyncFollowPlanWithLumos`
 * ② แถวในแผนใหม่ = แถวที่ส่งมา + แถวอนาคตที่ยังรอโทรในแผนเดิม (ยกเลิกแผนเดิมทั้งก้อนแล้วขั้นอื่นต้องไม่หายไปด้วย)
 *    เฉพาะ AI · ยังไม่ยกเลิก/ปิด · **เวลาอนาคตเท่านั้น** (Lumos รับแต่เวลาอนาคต · ใส่เวลาที่ผ่านแล้ว = โทรทันที)
 * ③ แถวที่ยังไม่มีคิว (สายใหม่) → `insertQueueItems` (คอขวดเดียว: พักเบอร์/บล็อก/กันไว้ ครบ) + จดสถานะก่อน push
 * ④ ส่ง **แผนละวัน** (รูปเดียวกับตอนสร้าง · แผนที่ Lumos รับจริงมาตลอดยาวสุดวันเดียว) · คีย์ใหม่ทุกครั้ง
 * ⚠️ ผู้เรียกต้องเช็ค `isAutoDispatchEnabled('follow_entry')` ก่อน (เหมือนทางสร้าง)
 */
export async function replanFollowSetWithLumos(input: {
  memberIds: readonly string[];
  cancelledIds: readonly string[];
  resolveStaffName: (phone: string | null) => Promise<string | null>;
  /** ไม่สั่งยกเลิกแผนเดิมที่ Lumos — ใช้เฉพาะวันที่แผนไม่เคยถูกส่ง (`push_day` · 26 ต.ค. 2569) */
  skipCancelOld?: boolean;
}): Promise<FollowSetReplan> {
  const states: Record<string, FollowDispatchState> = {};
  /**
   * 🔴 ขยายชุดเป็น "ทุกสาย AI ที่รอโทรของเบอร์เดียวกันวันเดียวกัน" (9 ต.ค. 2569) — แก้ทีละสายแล้วต้องไม่เหลือ 2 แผนในวันเดียว
   * แถวที่เพิ่งยกเลิก/สลับเป็นคนโทรไม่ถูกดึงกลับ (ตัวหาเพื่อนกรองเฉพาะ AI ที่ยังเปิดอยู่)
   */
  const mates = await followPhoneDayMates([...input.memberIds, ...input.cancelledIds]);
  const memberIds = [...new Set([...input.memberIds, ...mates])].filter((id) => !input.cancelledIds.includes(id));
  const touchedRefs = [...memberIds, ...input.cancelledIds].map((id) => `follow-${id}`);

  // ① รหัสแผนเดิมที่ Lumos รู้จัก
  let oldRefs: string[] = [];
  if (touchedRefs.length > 0) {
    try {
      const { rows } = await dbQuery<{ ref: string | null }>(
        `select distinct coalesce(plan_ref, person_ref) as ref from ${queueTable}
          where channel = 'reminder' and job_ref = 'follow' and person_ref = any($1::text[])`,
        [touchedRefs],
      );
      oldRefs = rows.map((r) => r.ref ?? '').filter(Boolean);
    } catch (e) {
      // ยังไม่รัน 117 (ไม่มี plan_ref) — ทุกแถวเป็นแผนของตัวเอง
      if (!isUndefinedColumnError(e)) throw e;
      const { rows } = await dbQuery<{ ref: string }>(
        `select distinct person_ref as ref from ${queueTable}
          where channel = 'reminder' and job_ref = 'follow' and person_ref = any($1::text[])`,
        [touchedRefs],
      );
      oldRefs = rows.map((r) => r.ref).filter(Boolean);
    }
  }

  // ② แถวที่ต้องอยู่ในแผนใหม่
  const { rows: members } = await dbQuery<FollowPlanRow>(
    `select f.id, f.recipient_name, f.recipient_phone, f.topic, f.note,
            f.staff_phone, f.unit_name, f.scheduled_at, f.call_times, f.call_round
       from ${followEntriesTable} f
      where f.cancelled_at is null and f.completed_at is null
        and f.scheduled_at > now()
        and coalesce(f.call_mode, 'ai') = 'ai'
        and (
          f.id = any($1::uuid[])
          or exists (
            select 1 from ${queueTable} q
             where q.channel = 'reminder' and q.job_ref = 'follow'
               and q.person_ref = 'follow-' || f.id::text and q.status = 'pending'
               and coalesce(q.plan_ref, q.person_ref) = any($2::text[])
          )
        )
      order by f.scheduled_at`,
    [memberIds, oldRefs],
  );
  const entries: FollowEntryInput[] = [];
  for (const m of members) {
    entries.push({
      id: m.id,
      recipient_name: m.recipient_name,
      recipient_phone: m.recipient_phone,
      topic: m.topic,
      note: m.note,
      staffPhone: m.staff_phone,
      staffName: await input.resolveStaffName(m.staff_phone),
      unitName: m.unit_name,
      scheduled_at: new Date(String(m.scheduled_at)),
      callTimes: m.call_times,
      callRound: m.call_round,
    });
  }

  // ③ สายที่ยังไม่มีคิว → เข้าคิวด้วยบทของตัวเอง (คอขวดเดียวของทุกเส้น)
  const refsOf = (list: readonly FollowEntryInput[]) => list.map((e) => `follow-${e.id}`);
  if (entries.length > 0) {
    /**
     * 🔴 แถวคิวที่ **ยกเลิกไปแล้ว** ไม่นับว่า "มีคิว" (1 ต.ค. 2569 — สลับ AI → คนโทร → AI กลับ):
     * ตอนสลับเป็นคนโทร แถวคิวถูกตั้ง `cancelled` · สลับกลับเป็น AI แล้วถ้านับว่ามีคิว ⇒ ไม่เข้าคิวใหม่ ·
     * ไม่อยู่ใน `live` ⇒ **ไม่อยู่ในแผน AI ไม่โทร เงียบ ๆ** · ให้ไปผ่าน `insertQueueItems` (revive แถวที่ยกเลิก + ด่านครบ)
     */
    const { rows: existing } = await dbQuery<{ person_ref: string }>(
      `select person_ref from ${queueTable}
        where channel = 'reminder' and job_ref = 'follow' and person_ref = any($1::text[])
          and status <> 'cancelled'`,
      [refsOf(entries)],
    );
    const inQueue = new Set(existing.map((r) => r.person_ref));
    const fresh = entries.filter((e) => !inQueue.has(`follow-${e.id}`));
    if (fresh.length > 0) {
      await ensureCallScriptsFresh();
      const items: Array<{ personRef: string; payload: unknown; scheduledFor: string }> = [];
      for (const e of fresh) {
        const adminPhone = (e.staffPhone ? toE164Thai(e.staffPhone) : null) || (await resolveInterviewAdminPhone(null));
        const own = buildFollowReminderPayload(e, adminPhone);
        items.push({
          personRef: `follow-${e.id}`,
          payload: own,
          scheduledFor: own.steps[0]?.scheduled_at ?? e.scheduled_at.toISOString(),
        });
      }
      const { held, suppressed, guarded: guardedRaw, badScript } = await insertQueueItems('reminder', 'follow', items);
      const guarded = [...guardedRaw, ...badScript];
      for (const e of fresh) {
        const ref = `follow-${e.id}`;
        const state: FollowDispatchState = held.includes(ref)
          ? 'held'
          : suppressed.includes(ref)
            ? 'suppressed'
            : guarded.includes(ref)
              ? 'guarded'
              : 'queued';
        states[e.id] = state;
        // จดก่อน push — ถ้า push ล้ม `markFollowDispatchState` จะเปลี่ยน queued → push_failed ได้ถูกแถว
        try {
          await dbQuery(`update ${followEntriesTable} set dispatch_state = $2 where id = $1 and ${KEEP_PUSH_FAILED_SQL}`, [e.id, state]);
        } catch (err) {
          if (!isUndefinedColumnError(err)) throw err;
        }
      }
    }
  }

  // เฉพาะสายที่รอโทรอยู่จริงในคิว (โดนพักเบอร์/กันไว้ = ไม่อยู่ในแผน)
  let live: FollowEntryInput[] = [];
  if (entries.length > 0) {
    const { rows: pending } = await dbQuery<{ person_ref: string }>(
      `select person_ref from ${queueTable}
        where channel = 'reminder' and job_ref = 'follow' and status = 'pending'
          and person_ref = any($1::text[])`,
      [refsOf(entries)],
    );
    const pendingSet = new Set(pending.map((r) => r.person_ref));
    live = entries.filter((e) => pendingSet.has(`follow-${e.id}`));
  }
  // 🔴 แผน = เบอร์ + วัน (เดิมแบ่งแค่วัน — สายของหลายคนในวันเดียวรวมแผนเดียวไปโทรเบอร์หัวขบวน)
  const dayPlans = groupFollowPlans(live);

  if (!getLumosPushConfig()) {
    return { rounds: live.length, plans: dayPlans.length, cancelledOld: false, pushedPlans: 0, states, reason: 'push ปิดอยู่' };
  }

  // ④-ก ยกเลิกแผนเดิมทุกตัวก่อน — ไม่สำเร็จแม้ตัวเดียว = ไม่ส่งใหม่
  // รอแผนที่กำลังส่งของเบอร์เหล่านี้ให้ถึง Lumos ก่อน (ยกเลิกก่อนมันถึง = มันถึงทีหลังแล้วค้างเป็นแผนที่สอง)
  await awaitFollowPushes(entries.map((e) => e.recipient_phone));
  for (const ref of input.skipCancelOld ? [] : oldRefs) {
    try {
      await cancelPushedReminderIgnoringMissing(ref);
    } catch (e) {
      logError('lumos.push.follow.replan: ยกเลิกแผนเดิมไม่สำเร็จ', e, { ref });
      return {
        rounds: live.length,
        plans: dayPlans.length,
        cancelledOld: false,
        pushedPlans: 0,
        states,
        reason: 'ยกเลิกแผนเดิมที่ Lumos ไม่สำเร็จ — ยังไม่ส่งใหม่ เพราะจะกลายเป็นโทรซ้ำสองสาย',
      };
    }
  }

  // ④-ข ส่งแผนละวัน
  let pushedPlans = 0;
  for (const dayEntries of dayPlans) {
    const leader = dayEntries[0];
    const adminPhone =
      (leader.staffPhone ? toE164Thai(leader.staffPhone) : null) || (await resolveInterviewAdminPhone(null));
    const planPayload = buildFollowPlanPayload(dayEntries, adminPhone);
    const planRef = `follow-${leader.id}`;
    for (let i = 0; i < dayEntries.length; i += 1) {
      const e = dayEntries[i];
      const own = buildFollowReminderPayload(e, adminPhone);
      await dbQuery(
        `update ${queueTable}
            set payload = $2, next_attempt_at = $3, updated_at = now()
          where channel = 'reminder' and job_ref = 'follow' and person_ref = $1
            and status = 'pending'`,
        [`follow-${e.id}`, JSON.stringify(i === 0 ? planPayload : own), own.steps[0]?.scheduled_at ?? e.scheduled_at.toISOString()],
      );
    }
    await stampPlanSteps(planRef, refsOf(dayEntries));
    try {
      await dbQuery(
        `update ${queueTable}
            set push_event_id = null, push_accepted_at = null
          where channel = 'reminder' and job_ref = 'follow' and plan_ref = $1`,
        [planRef],
      );
    } catch (e) {
      if (!isUndefinedColumnError(e)) throw e;
    }
    try {
      const lumosClientId = followGenerationClientId(planRef);
      await rememberLumosClientId(leader.id, lumosClientId);
      const ack = await pushReminders(
        buildFollowPushRecord({ ...planPayload, client_contact_id: lumosClientId }),
        lumosClientId,
      );
      await recordPushAck(leader.id, ack);
      await markFollowDispatchState(leader.id, 'queued', 'push_failed');
      pushedPlans += 1;
    } catch (e) {
      logError('lumos.push.follow.replan: ส่งแผนใหม่ไม่สำเร็จ', e, { planRef });
      await markFollowDispatchState(leader.id, 'push_failed', 'queued', pushErrorText(e), true);
    }
  }
  logInfo('lumos.push.follow.replan', {
    oldRefs: oldRefs.length,
    rounds: live.length,
    plans: dayPlans.length,
    pushedPlans,
  });
  return {
    rounds: live.length,
    plans: dayPlans.length,
    cancelledOld: true,
    pushedPlans,
    states,
    reason: pushedPlans === dayPlans.length ? undefined : 'ส่งแผนใหม่บางวันไม่สำเร็จ — ตัวส่งซ้ำจะลองให้เอง',
  };
}

/**
 * ═══ ปลดบล็อกเบอร์แล้ว **เอาสายที่ถูกทิ้งไปกลับเข้าคิว** (17 ก.ย. 2569) ═══
 *
 * เคสจริง: เบอร์หนึ่งถูกพักอัตโนมัติวันที่ 17 · รอบของวันที่ 18 ถูกตั้งไว้แล้วแต่ตอนเข้าคิว
 * โดนปัดเป็น `dispatch_state = 'suppressed'` **โดยไม่มีแถวในคิวเลย**
 * ⇒ ปลดบล็อกทีหลังก็ไม่มีอะไรพากลับ · ตัวส่งซ้ำ (`followPushRetryWorker`) ก็ช่วยไม่ได้
 * เพราะมันตามจากแถวคิวที่มีอยู่แล้วเท่านั้น ⇒ สายหายเงียบทั้งที่คนปลดบล็อกให้แล้ว
 *
 * ตัวนี้เติมช่องนั้น: ปลดเบอร์เมื่อไหร่ ให้รอบที่ **ยังไม่ถึงเวลา** ของเบอร์นั้นเข้าคิวใหม่
 *
 * 🔴 เอาเฉพาะรอบที่ `scheduled_at > now()` — รอบที่เลยเวลาแล้วห้ามส่ง
 * (Lumos รับแต่เวลาอนาคต ใส่เวลาที่ผ่านมาแล้วเขาอาจโทรทันที = โทรย้อนหลังใส่คนจริง)
 */
/**
 * 🔴 13 ต.ค. 2569 (ไล่ "อะไรที่จะไม่โทร" A5 · A7): กู้ครอบ 3 สถานะที่ไม่มีแถวคิว — เดิมกู้แค่ `suppressed`
 *   - `held` เบอร์ถูกคนรับไปโทรเอง → ปล่อยเบอร์แล้วไม่มีอะไรพากลับเข้าคิว
 *   - `guarded` ตอนนั้นอ่านบัญชีห้ามโทรไม่ได้ → ไม่มีตัวไหนลองใหม่เลย
 * ตัวส่งจริง (`enqueueFollowReminderPlan`) ตรวจห้ามโทร/รับไปโทรเองซ้ำทุกครั้ง ⇒ ยังติดอยู่ก็ได้สถานะเดิมกลับมา ไม่ส่ง
 */
const RECOVERABLE_DISPATCH_STATES = ['suppressed', 'held', 'guarded'] as const;

/** รอบที่ถูกปัดทิ้ง (พักเบอร์ / รับไปโทรเอง / ตรวจไม่ได้) และยัง **ไม่มีแถวในคิว** เลย — ตัวตั้งต้นของการกู้ */
async function listSuppressedFollowRows(): Promise<Array<FollowPlanRow & { dispatch_state: string }>> {
  try {
    const { rows } = await dbQuery<FollowPlanRow & { dispatch_state: string }>(
      `select f.id, f.recipient_name, f.recipient_phone, f.topic, f.note,
              f.staff_phone, f.unit_name, f.scheduled_at, f.call_times, f.call_round, f.dispatch_state
         from ${followEntriesTable} f
        where f.dispatch_state = any($1::text[])
          and f.cancelled_at is null and f.completed_at is null
          and f.scheduled_at > now()
          -- ไม่มีแถวคิวอยู่แล้วเท่านั้น — มีอยู่แล้วแปลว่าส่งไปแล้ว ห้ามซ้อน
          and not exists (
            select 1 from ${queueTable} q
             where q.channel = 'reminder' and q.job_ref = 'follow'
               and q.person_ref = 'follow-' || f.id::text
          )
        order by f.scheduled_at`,
      [[...RECOVERABLE_DISPATCH_STATES]],
    );
    return rows;
  } catch (e) {
    // ฐานยังไม่มีคอลัมน์ dispatch_state (ก่อน migration 109) — ไม่มีอะไรให้กู้
    if (isPgUndefinedTable(e) || isUndefinedColumnError(e)) return [];
    throw e;
  }
}

/**
 * เบอร์ที่ยัง **ค้างอยู่จริง** และตอนนี้ไม่ได้ถูกพักแล้ว — ใช้โดยตัวกู้อัตโนมัติ
 * (บล็อกหมดอายุเองก็นับ ไม่ใช่เฉพาะตอนคนกดปลด)
 */
export async function listPhonesWithStuckSuppressedFollows(): Promise<string[]> {
  const rows = await listSuppressedFollowRows();
  if (rows.length === 0) return [];
  const blocked = await listSuppressedPhones({ forFollow: true });
  const held = await listHeldPhones();
  const out = new Set<string>();
  for (const r of rows) {
    const phone = toE164Thai(r.recipient_phone);
    if (!phone) continue;
    // ยังติดอยู่ = ข้าม (ไม่ลองส่งทุกนาทีให้เปลือง) · ตรวจไม่ได้ = ลองใหม่ทุกรอบ
    if (r.dispatch_state === 'suppressed' && blocked.has(phone)) continue;
    if (r.dispatch_state === 'held' && held.has(phone)) continue;
    out.add(phone);
  }
  return [...out];
}

export async function requeueSuppressedFollowEntries(
  phoneE164: string,
  resolveStaffName: (phone: string | null) => Promise<string | null>,
): Promise<{ requeued: number; states: Record<string, FollowDispatchState> }> {
  const out: { requeued: number; states: Record<string, FollowDispatchState> } = {
    requeued: 0,
    states: {},
  };
  const rows = await listSuppressedFollowRows();
  const mine = rows.filter((r) => toE164Thai(r.recipient_phone) === phoneE164);
  if (mine.length === 0) return out;

  const entries: FollowEntryInput[] = [];
  for (const m of mine) {
    const phone = toE164Thai(m.recipient_phone);
    if (!phone) continue;
    entries.push({
      id: m.id,
      recipient_name: m.recipient_name,
      recipient_phone: phone,
      topic: m.topic,
      note: m.note,
      staffPhone: m.staff_phone,
      staffName: await resolveStaffName(m.staff_phone),
      unitName: m.unit_name,
      scheduled_at: new Date(String(m.scheduled_at)),
      callTimes: m.call_times,
      callRound: m.call_round,
    });
  }
  if (entries.length === 0) return out;

  const states = await enqueueFollowReminderPlan(entries);
  for (const e of entries) {
    const state = states.get(e.id) ?? 'off';
    out.states[e.id] = state;
    if (state === 'queued') out.requeued += 1;
    try {
      await dbQuery(
        `update ${followEntriesTable} set dispatch_state = $2
          where id = $1 and dispatch_state = any($3::text[])`,
        [e.id, state, [...RECOVERABLE_DISPATCH_STATES]],
      );
    } catch (e2) {
      logError('lumos.requeueSuppressed: จด dispatch_state ไม่สำเร็จ', e2, { followId: e.id });
    }
  }
  logInfo('lumos.requeueSuppressed', { phone: phoneE164, found: entries.length, requeued: out.requeued });
  return out;
}

// ─── Serve + result (เรียกจาก lumos endpoints) ───────────────────────────────

/**
 * Lumos spec บังคับ scheduled_at ต้องเป็น "now or future" — ถ้าเวลาที่เก็บไว้เลยมาแล้ว
 * (เช่น เข้าคิวก่อน Lumos มาดึงหลายนาที) ให้ขยับไปอนาคต ณ ตอนเสิร์ฟ
 * มิฉะนั้นฝั่ง Lumos จะปัดรายการทิ้งตอน ingest แบบเงียบ ๆ
 *
 * 18 ส.ค. 2569 (เคส follow ไม่ขึ้นหน้าแจ้งเตือนทั้งที่ดึงไปแล้ว) ปรับสองอย่าง:
 * - เผื่อล่วงหน้า **10 นาที** (เดิม 2) — เผื่อรอบ ingest/ตั้งสายฝั่งเขาช้ากว่าที่คิด
 * - เวลาที่เสิร์ฟออกทุกค่า **เขียนเป็นเวลาไทย +07:00** (instant เดิม ไม่เลื่อนเวลา)
 *   ครอบทุก payload ณ จุดเสิร์ฟที่เดียว — แถวเก่าในคิวที่เก็บรูป UTC ก็ถูกแปลงตอนออก
 */
export function bumpScheduledAtForward(payload: unknown, now = new Date()): unknown {
  if (typeof payload !== 'object' || payload === null) return payload;
  const p = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
  const floor = bangkokIso(new Date(now.getTime() + 10 * 60_000));
  const bump = (v: unknown): string | unknown => {
    if (typeof v !== 'string' || !v) return floor;
    const t = new Date(v);
    return Number.isNaN(t.getTime()) || t.getTime() < now.getTime() ? floor : bangkokIso(t);
  };
  if ('scheduled_at' in p) p.scheduled_at = bump(p.scheduled_at);
  if (Array.isArray(p.steps)) {
    p.steps = p.steps.map((s) =>
      typeof s === 'object' && s !== null
        ? { ...(s as Record<string, unknown>), scheduled_at: bump((s as Record<string, unknown>).scheduled_at) }
        : s,
    );
  }
  return p;
}

const MAX_DELIVERIES = 5;
const REDELIVER_AFTER_MINUTES = 30;

/**
 * เงื่อนไข "แถวนี้ถึงคิวเสิร์ฟแล้ว" — ใช้ทั้งกับแถวที่กำลังพิจารณาและแถวคู่แข่งของเบอร์เดียวกัน
 * ต้องเป็นชุดเดียวกันเป๊ะ ไม่งั้น "ใบที่มาก่อน" จะนับรวมใบที่ยังเสิร์ฟไม่ได้ แล้วบังใบอื่นค้าง
 */
const SERVE_ELIGIBLE = (a: string) => `
  ${a}.result is null
  and ${a}.delivery_count < ${MAX_DELIVERIES}
  and (${a}.next_attempt_at is null or ${a}.next_attempt_at <= now())
  and (
    ${a}.status = 'pending'
    or (${a}.status = 'delivered' and ${a}.delivered_at < now() - interval '${REDELIVER_AFTER_MINUTES} minutes')
  )`;

/**
 * เสิร์ฟรายการให้ Lumos แบบ at-least-once:
 * - pending เสิร์ฟทันที · delivered ที่ยังไม่มีผลกลับเกิน 30 นาที เสิร์ฟซ้ำ (กันของหายเงียบ)
 * - หยุดถาวรเมื่อ Lumos POST ผลกลับ (completed/failed/cancelled) หรือครบ 5 ครั้ง
 *
 * ⚠️ **หนึ่งเบอร์ = หนึ่งใบขอที่กำลังเสนออยู่** (เจ้าของกำหนด: เสนอทีละงาน)
 * คนเดียวอยู่ในผลแมทได้หลายใบมาก — ข้อมูลจริง card 1805 อยู่ใน **113 ใบขอ**
 * เดิมคิวเสิร์ฟตาม created_at ล้วน ไม่มีเงื่อนไข "เบอร์นี้มีสายค้างอยู่แล้ว"
 * คนคนเดียวจึงถูกโทรถล่มจากหลายใบพร้อมกัน · กันไว้ 2 ชั้น:
 *
 *   1. **สายกำลังเดิน** — เบอร์นี้มีแถวที่เพิ่งส่งให้ Lumos ไปและยังไม่มีผลกลับ → ยังไม่เสิร์ฟใบอื่น
 *   2. **ใบที่มาก่อนได้ก่อน** — ในบรรดาแถวที่ถึงคิวของเบอร์เดียวกัน เสิร์ฟแถวแรกตาม
 *      (created_at, id) เท่านั้น · ที่เหลือรอจนใบนั้นได้ผล
 *   3. **สนใจใบไหนแล้ว บังใบอื่น** — ตอบ `confirmed` ไว้กับใบไหน ใบอื่นของคนคนนั้น
 *      หยุดเสนอจนพ้น `CONFIRMED_FOCUS_DAYS` · ใบเดิมยังเดินต่อได้ (`k.job_ref <> c.job_ref`)
 *
 * ปลดชั้นที่ 3 ได้ 3 ทาง: มีคนบันทึกผลใหม่ทับใบนั้น (last_outcome เปลี่ยน ไม่ใช่
 * `confirmed` แล้ว) · ยกเลิกแถวนั้น · หรือพ้นเพดานเวลา — **ไม่มีทางที่คนจะค้างถาวร**
 * ⚠️ ยังไม่ได้ผูกกับ "คนถูกจองแล้ว" (`candidate_proposals`) — ถูกจองแล้วยังนับเป็น
 * บังใบอื่นตามเวลาเหมือนเดิม ซึ่งเป็นทิศทางที่ปลอดภัยกว่า (ไม่เสนองานให้คนที่มีงานแล้ว)
 *
 * ทั้งสองชั้น **ข้ามช่อง** (reminder ↔ interview) เพราะคนเดียวอยู่ได้ทั้งสองคิว
 * เบอร์เดียวกันคือคนเดียวกันเสมอ — กันเฉพาะในช่องตัวเองจะกันไม่อยู่จริง
 *
 * ⚠️ แถวที่ไม่มีเบอร์ใน payload จะไม่บังใครและไม่ถูกใครบัง (`null = null` เป็นเท็จใน SQL)
 * ซึ่งถูกแล้ว — ไม่มีเบอร์ก็ไม่รู้ว่าเป็นคนเดียวกันไหม
 *
 * วัดกับข้อมูลจริงแล้ว (11 ส.ค. 2569 · อ่านอย่างเดียว): ช่อง reminder มีแถวที่ถึงคิว
 * **2,816 แถว → เสิร์ฟจริง 126 แถว = 126 คน** (เฉลี่ยคนละ ~22 ใบขอ) · คิวรี 19 ms
 * ไม่ต้องมี index เพิ่ม — ถ้าวันไหนคิวโตจนช้า ค่อยทำ expression index ของเบอร์
 *
 * export ไว้ให้เทสต์อ่าน — เงื่อนไขพวกนี้พังแล้วเงียบสนิท (ยังตอบ 200 · Lumos ยังได้งาน
 * แค่ได้คนเดิมหลายใบพร้อมกัน) เทสต์โครงสร้าง SQL จึงเป็นด่านเดียวที่จับได้
 */
/**
 * นิพจน์ลำดับความสำคัญ — `withRank = false` แทนด้วยค่าคงที่เดียวกันทั้งสองฝั่ง
 * ผลลัพธ์จึงเท่ากับพฤติกรรมเดิมเป๊ะ (เรียงตามคิวเก่าก่อน) สำหรับฐานที่ยังไม่รัน 084
 *
 * ⚠️ **ต้อง coalesce เสมอ** — `match_rank` เป็น null ได้ (คิวเก่า · งานจาก Follow)
 * ปล่อย NULL เข้า row comparison แล้วผลเป็น NULL ไม่ใช่ true → ชั้นกัน
 * "หนึ่งเบอร์ = หนึ่งใบขอที่กำลังเสนอ" หลุด แล้วคนเดียวจะโดนหลายสายพร้อมกัน
 */
/** 42703 undefined_column — โค้ดใหม่ขึ้นก่อน migration (กติกาข้อ 9: กลืนเฉพาะเคสนี้) */
function isUndefinedColumnError(e: unknown): boolean {
  return (
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703'
  );
}

const rankExprFor = (alias: string, withRank: boolean) =>
  withRank ? `coalesce(${alias}.match_rank, ${MATCH_RANK_UNKNOWN})` : String(MATCH_RANK_UNKNOWN);

export function buildTakePendingSql(withRank: boolean): string {
  const rank = (a: string) => rankExprFor(a, withRank);
  return `update ${queueTable} q
    set status = 'delivered', delivered_at = now(), updated_at = now(),
        delivery_count = q.delivery_count + 1
  where q.id in (
    select c.id from ${queueTable} c
     where c.channel = $1
       -- นัดโทรซ้ำไว้แล้ว: ห้ามเสิร์ฟก่อนถึงเวลา (ดู api/_lib/callFollowup.ts)
       and ${SERVE_ELIGIBLE('c')}
       -- ชั้นที่ 1: เบอร์นี้มีสายที่ส่งไปแล้วและยังไม่มีผลกลับ (ข้ามช่อง)
       and not exists (
         select 1 from ${queueTable} f
          where f.id <> c.id
            and ${phoneExprFor('f')} = ${phoneExprFor('c')}
            and f.result is null
            and f.status = 'delivered'
            and f.delivered_at >= now() - interval '${REDELIVER_AFTER_MINUTES} minutes'
       )
       -- ชั้นที่ 2: ในบรรดาใบที่ถึงคิวของเบอร์เดียวกัน เอาใบที่มาก่อนใบเดียว (ข้ามช่อง)
       and not exists (
         select 1 from ${queueTable} e
          where e.id <> c.id
            and ${phoneExprFor('e')} = ${phoneExprFor('c')}
            and ${SERVE_ELIGIBLE('e')}
            -- ⚠️ คะแนนนำหน้าลำดับเวลา — คนที่ AI ให้เขียวต้องได้เสนอก่อน
            -- แม้ใบขอนั้นจะเข้าคิวทีหลัง (เจ้าของเคาะ: ใช้ tier ของ AI)
            and (${rank('e')}, e.created_at, e.id) < (${rank('c')}, c.created_at, c.id)
       )
       -- ชั้นที่ 3: ตอบว่าสนใจใบไหนไว้แล้ว → บังใบ**อื่น**ไว้จนพ้นเพดานเวลา
       and not exists (
         select 1 from ${queueTable} k
          where ${phoneExprFor('k')} = ${phoneExprFor('c')}
            and k.job_ref <> c.job_ref
            -- ⚠️ coalesce กับ result->>'outcome' — ผลที่คนบันทึกเขียนแค่ last_outcome
            -- และแถวก่อน migration 070 มีแต่ result · อ่านทางเดียวจะนับหายเงียบ ๆ
            and coalesce(k.last_outcome, k.result->>'outcome') = 'confirmed'
            and k.updated_at >= now() - interval '${CONFIRMED_FOCUS_DAYS} days'
       )
     order by ${rank('c')} asc, c.created_at asc
     limit $2
     for update skip locked
  )
  returning q.id, q.job_ref, q.payload`;
}

/**
 * คิวรีเสิร์ฟตัวจริง — export ไว้ให้เทสต์อ่านโครงสร้าง (เงื่อนไขพวกนี้พังแล้วเงียบสนิท)
 * ⚠️ ฐานที่ยังไม่รัน 084 ใช้ `TAKE_PENDING_SQL_NO_RANK` แทน (ดู takePendingLumosItems)
 */
export const TAKE_PENDING_SQL = buildTakePendingSql(true);
export const TAKE_PENDING_SQL_NO_RANK = buildTakePendingSql(false);

export async function takePendingLumosItems(
  channel: 'reminder' | 'interview',
  limit: number,
): Promise<unknown[]> {
  // ชุดที่อนุมัติแล้วและพ้นช่วงถอนคำ → ปล่อยเข้าคิวก่อนเสิร์ฟ (แทน cron —
  // Lumos ดึงคิวเป็นระยะอยู่แล้ว) · ล้มก็ไม่กระทบการเสิร์ฟคิวเดิม
  try {
    await releaseDueCallBatches();
  } catch (e) {
    logError('call-batch.release.failed', e);
  }

  const params = [channel, Math.min(Math.max(limit, 1), 500)];
  let rows: Array<{ id: number; job_ref: string; payload: unknown }>;
  try {
    ({ rows } = await dbQuery<{ id: number; job_ref: string; payload: unknown }>(TAKE_PENDING_SQL, params));
  } catch (e) {
    // ⚠️ ยังไม่รัน 084 → **ห้ามให้คิวหยุดเดิน** (Lumos จะไม่ได้งานเลย ซึ่งแย่กว่าเรียงผิด)
    // ถอยไปคิวรีที่ไม่มี match_rank = พฤติกรรมเดิมเป๊ะ (เรียงตามคิวเก่าก่อน)
    if (!isUndefinedColumnError(e)) throw e;
    logError('lumos.serve.match_rank.missing', {
      hint: 'ยังไม่ได้รัน migration 084 — คิวยังเดินแต่เรียงตามลำดับเข้าคิว ไม่ใช่คะแนน AI',
    });
    ({ rows } = await dbQuery<{ id: number; job_ref: string; payload: unknown }>(
      TAKE_PENDING_SQL_NO_RANK,
      params,
    ));
  }

  // stamp "Lumos ดึงงานไปครั้งแรก" (088) — post-update แยกจากคิวรีเสิร์ฟ โดยตั้งใจ:
  // ยัด first_delivered_at เข้า SET ของ TAKE_PENDING_SQL จะต้องมี variant คูณสอง
  // (084×088) · coalesce = idempotent เสิร์ฟซ้ำไม่ทับค่าแรก · ล้ม/ยังไม่รัน 088
  // ห้ามกระทบการเสิร์ฟ (delivered_at เดิมยังบอกรอบล่าสุดอยู่)
  if (rows.length > 0) {
    try {
      await dbQuery(
        `update ${queueTable}
            set first_delivered_at = coalesce(first_delivered_at, now())
          where id = any($1::bigint[])`,
        [rows.map((r) => r.id)],
      );
    } catch (e) {
      if (!isUndefinedColumnError(e)) throw e;
      logError('lumos.serve.stamps.missing', {
        hint: 'ยังไม่ได้รัน migration 088 — เสิร์ฟได้ปกติแต่ไม่มี first_delivered_at',
      });
    }
  }

  /**
   * เติม **รายได้ต่อเดือน + สวัสดิการ** ตอนเสิร์ฟ (เจ้าของสั่ง 15 ส.ค. 2569:
   * "OT ชั่วโมงละเท่าไหร่ เบี้ยขยัน ค่าโทรศัพท์ ถ้าหน่วยงานไหนมีส่งไปด้วย"
   * · 16 ส.ค.: บทพูดต้องบอกรายได้ด้วย)
   *
   * ทำไมตอนเสิร์ฟ ไม่ใช่ตอนเข้าคิว:
   * - เส้น auto เข้าคิวจาก /api/public/apply ซึ่ง **ห้ามยิง ERP เด็ดขาด** — เติมตรงนี้
   *   ทั้งเส้น auto/manual/iRecruit ได้ข้อมูลเท่ากันหมด
   * - ข้อมูลสดเสมอ (อัตราเปลี่ยนก็ได้ค่าล่าสุด ไม่ค้างใน payload เก่า)
   * - 🔴 **หน่วยของค่าแรงรู้ได้ที่นี่ที่เดียว** — `total_income` ตอนประกอบ payload คือ
   *   `payment_rate` ดิบ ไม่มีหน่วย (รายวัน 2,608 แถวจาก 16,264) พูดออกไปตรง ๆ
   *   = บอกเลขผิดสูงสุด 30 เท่า · ที่นี่มี `fee_unit_code_1` จึงคิดเป็นรายเดือนได้
   * ⚠️ ERP ล่ม/ช้า = เสิร์ฟแบบไม่พูดเรื่องเงินเลย (คิวหยุดเดินแย่กว่าขาดข้อมูลเสริม
   *   และ "ไม่พูด" ปลอดภัยกว่า "พูดเลขที่ไม่รู้หน่วย")
   * ⚠️ ทำทั้งสองช่อง — reminder ก็ต้องมี เพราะเลขรายได้ถูกถอดออกจากบทตอนประกอบแล้ว
   */
  if (rows.length > 0) {
    try {
      const byNo = await fetchJobBenefitRates(
        rows.map((r) => requestNoFromJobRef(r.job_ref)).filter((v): v is string => Boolean(v)),
      );
      if (byNo.size > 0) {
        for (const r of rows) {
          const no = requestNoFromJobRef(r.job_ref);
          const rates = no ? byNo.get(no) : undefined;
          if (!rates || rates.length === 0) continue;
          const sentence = buildExtraInfoSentence({
            // อัตรา ERP ล้วน = บอกแค่ฐาน (เจ้าของ Choice 15 ต.ค. 2569) — ไม่มีฐาน = ถอยไปยอดรวมเดิม
            monthlyIncome: monthlyGuaranteedIncome(rates).base || monthlyGuaranteedIncome(rates).total,
            baseSalary: monthlyGuaranteedIncome(rates).base,
            baseOnly: monthlyGuaranteedIncome(rates).base > 0,
            benefitLine: speakableBenefitLine(rates),
          });
          if (!sentence) continue;
          appendExtraInfoToPayload(r.payload, sentence);
        }
      }
    } catch (e) {
      logError('lumos.serve.benefits.failed', e, {
        hint: 'อ่านอัตราจาก ERP ไม่ได้ — เสิร์ฟแบบไม่มีรายได้/สวัสดิการ (คิวยังเดินปกติ)',
      });
    }
  }

  return rows.map((r) => bumpScheduledAtForward(r.payload));
}

/** เวลา ISO ที่ Lumos ส่งมา — ไม่ตรงรูป = ไม่แปลง (แปลงพังแล้วผลทั้งก้อนล้ม) */
const LUMOS_RESULT_TS_RE =
  '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\\.[0-9]+)?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$';

/** ผลที่เริ่มโทรก่อนผลในคิวเกินเท่านี้ = เก่ากว่า ไม่ทับ (สายที่โทรซ้อนกันห่างไม่เกินนาที) */
export const LUMOS_STALE_RESULT_MARGIN_MINUTES = 30;

/** `true` = บันทึกแล้ว · `'stale'` = เจอแถวแต่ผลนี้โทรก่อนผลที่อยู่ ไม่ทับ · `false` = ไม่เจอแถว */
export type LumosApplyOutcome = boolean | 'stale';

/** คำในกล่องรับผล สำหรับใบที่โทรก่อนผลที่อยู่ในคิว */
export const LUMOS_STALE_RESULT_NOTE = 'ผลนี้โทรก่อนผลที่อยู่ในคิว — ไม่ทับ';

/**
 * 🔴 **ผลที่มาถึงทีหลังแต่โทรก่อน ห้ามทับผลที่ใหม่กว่า** (เจ้าของสั่ง 11 ธ.ค. 2569)
 * ตอนดึงผลที่เคยตอบ 400 กลับเข้าคิว 27 พ.ย. ผล "ขอโทรกลับ" ของสายเก่าทับผลของสายโทรกลับ
 * ที่ Lumos โทรไปแล้ว (เช่น คิว 32715 · 32835) จอเลยขึ้นว่ายังค้างทั้งที่จบแล้ว
 * ตัวเทียบ = `scheduled_at` ของผล = เวลา**เริ่ม**สาย (วัด 30 วัน ~25,000 ผล ไม่มีผลไหนมาถึงก่อนเวลานี้)
 * ⚠️ เวลาเริ่ม ไม่ใช่เวลาจบ — Lumos โทรซ้อนได้ (คิว 45864: สาย "สนใจ" เริ่ม 12:05 จบทีหลังสายไม่รับที่เริ่ม 12:06)
 *    เทียบตรง ๆ จะทิ้งผล "สนใจ" ⇒ นับว่าเก่ากว่าเมื่อเริ่มก่อนเกิน 30 นาทีเท่านั้น
 *    (วัด 60 วัน: ผลที่มาสลับลำดับเองมี 3 ใบ ห่างกันไม่เกิน 1 นาที · ที่ทับผิดห่างกันเป็นชั่วโมง)
 * ไม่มีเวลาฝั่งใดฝั่งหนึ่ง หรือห่างไม่เกิน 30 นาที (รวม Lumos ส่งซ้ำ) = บันทึกตามเดิม
 * ผลเก่ากว่า = แถวไม่ขยับเลย ไม่ตามงานต่อ แต่นับว่าจับคู่ได้ (กล่องรับจดว่าเก่ากว่า)
 *
 * ⚠️ stamp `first_result_at` **ใน UPDATE เดียวกับผล** (migration 088) — เวลานี้คือหลักฐาน
 * "ถูกโทรแล้ว" ของ dashboard เขียนครั้งเดียวด้วย coalesce ห้ามมี reset ที่ไหนล้าง (มีเทสต์คุม)
 * · `withStamps=false` = ฐานยังไม่รัน 088 (คิวห้ามหยุดเดิน)
 * พารามิเตอร์: $1 channel · $2 รหัส · $3 status · $4 ผล (json) · ($5 step เมื่อจับด้วยแผน)
 */
export function buildApplyLumosResultSql(table: string, idField: string, withStamps: boolean): string {
  const ts = (expr: string) =>
    `case when coalesce(${expr}, '') ~ '${LUMOS_RESULT_TS_RE}' then (${expr})::timestamptz end`;
  const staleExpr = `coalesce(${ts(`result->>'scheduled_at'`)} > ${ts(`$4::jsonb->>'scheduled_at'`)} + interval '${LUMOS_STALE_RESULT_MARGIN_MINUTES} minutes', false)`;
  return `with hit as (
       select id, ${staleExpr} as stale
         from ${table}
        where channel = $1 and payload->>'${idField}' = $2
     ), upd as (
       update ${table} q
          set status = $3, result = $4::jsonb, updated_at = now()${
            withStamps
              ? `,
              first_result_at = coalesce(first_result_at, now()),
              last_result_at = now()`
              : ''
          }
         from hit
        where q.id = hit.id and not hit.stale
     )
     select id, stale from hit`;
}

/** ผูกผลจาก Lumos กลับเข้าคิว — หาแถวจาก client id ใน payload */
export async function applyLumosResult(
  channel: 'reminder' | 'interview',
  clientId: string,
  status: 'completed' | 'failed' | 'cancelled',
  result: unknown,
  /**
   * คำผลที่ใช้ "ตามงานต่อ" — ไม่ส่ง = อ่านจาก `result.outcome` ตามเดิม
   * ช่องสัมภาษณ์ส่งคำที่แปลแล้วเข้ามา (`completed` → `confirmed`) เพราะสองช่อง
   * ใช้ศัพท์คนละชุด · **ผลดิบใน `result` ยังเป็นคำเดิมของ Lumos ไม่ถูกทับ**
   */
  outcomeForFollowup?: string | null,
): Promise<LumosApplyOutcome> {
  const idField = channel === 'reminder' ? 'client_contact_id' : 'client_candidate_id';
  /**
   * 🔴 **แผนเดียวหลายรอบ: ผลต้องเข้าแถวของรอบนั้น ไม่ใช่ทับกันที่แถวเดียว**
   * (เจ้าของสั่ง 11 ก.ย. 2569: *"ส่งผลกลับมาทุกสาย"*)
   *
   * ผลที่ Lumos ส่งกลับผูกด้วย `client_contact_id` ของ **แผน** (= แถวหัวขบวน)
   * ทุก step จึงมี id เดียวกันหมด — ตัวแยกคือ `step_position`
   * ลองจับด้วย `plan_ref + step_position` ก่อนเสมอ · ไม่เจอค่อยถอยไปวิธีเดิม
   * (แถวเก่าที่เป็นแผนเดี่ยวไม่มีสองคอลัมน์นี้ · ฐานที่ยังไม่ migrate 117 ก็ไม่มี)
   */
  const stepPosition = readStepPosition(result);
  const applySql = (withStamps: boolean) => buildApplyLumosResultSql(queueTable, idField, withStamps);
  const params = [channel, clientId, status, JSON.stringify(result ?? null)];
  type HitRow = { id: number; stale?: boolean | null };
  let rows: HitRow[] = [];
  /** เจอแถวแล้ว: มีแถวที่บันทึกจริง = ตามงานต่อจากแถวนั้น · เก่ากว่าทุกแถว = ไม่แตะอะไร */
  const finish = async (hits: HitRow[]): Promise<LumosApplyOutcome> => {
    const fresh = hits.find((h) => !h.stale);
    if (!fresh) {
      logWarn('lumos.result.stale', { channel, clientId, queueIds: hits.map((h) => h.id) });
      return 'stale';
    }
    await runFollowupForResult(fresh.id, result, outcomeForFollowup);
    return true;
  };
  // แผนที่ส่งซ้ำมีรหัส `-g<เวลา>` ต่อท้าย (21 ต.ค. 2569) — จับแถวด้วยรหัสแผนของเรา
  // รอบโทรซ้ำ (`-r<n>`) เป็นแผนสายเดียวของแถวนั้น ห้ามจับด้วย step ของแผนหัวขบวน — ไปทางเดิมด้านล่าง
  const baseKey = channel === 'reminder' ? followPlanRefOfClientId(clientId) : clientId;
  const planKey = channel === 'reminder' && /-r\d+$/.test(clientId) ? clientId : baseKey;

  if (stepPosition !== null) {
    const planSql = (withStamps: boolean) =>
      `${applySql(withStamps).replace(
        `where channel = $1 and payload->>'${idField}' = $2`,
        'where channel = $1 and plan_ref = $2 and step_position = $5',
      )}`;
    try {
      ({ rows } = await dbQuery<HitRow>(planSql(true), [channel, planKey, status, params[3], stepPosition]));
    } catch (e) {
      // ไม่มีคอลัมน์ (ยังไม่ migrate 117) หรือไม่มี stamp 088 — ถอยไปทางเดิมทั้งคู่
      if (!isUndefinedColumnError(e)) throw e;
      try {
        ({ rows } = await dbQuery<HitRow>(planSql(false), [channel, planKey, status, params[3], stepPosition]));
      } catch (e2) {
        if (!isUndefinedColumnError(e2)) throw e2;
        rows = [];
      }
    }
    if (rows.length > 0) return finish(rows);
  }

  const applyById = async (id: string): Promise<HitRow[]> => {
    const p = [channel, id, status, JSON.stringify(result ?? null)];
    try {
      return (await dbQuery<HitRow>(applySql(true), p)).rows;
    } catch (e) {
      if (!isUndefinedColumnError(e)) throw e;
      logError('lumos.result.stamps.missing', {
        hint: 'ยังไม่ได้รัน migration 088 — ผลถูกบันทึกแต่ไม่มี first_result_at (เวลารอโทรจะไม่แม่น)',
      });
      return (await dbQuery<HitRow>(applySql(false), p)).rows;
    }
  };
  rows = await applyById(clientId);
  /**
   * 🔴 รอบโทรซ้ำของช่อง reminder ส่งไปด้วย `client_contact_id` ต่อท้าย `-r<ครั้งที่>` (29 ก.ย. 2569 ·
   * `lumosPushRetryWorker`) ให้ Lumos นับเป็นงานใหม่ ไม่ไปทับแผนเดิมของคนนั้น ⇒ ผลที่กลับมาต้องถอยไปจับรหัสเดิมของแถว
   */
  const baseId = baseKey;
  if (rows.length === 0 && baseId !== clientId) rows = await applyById(baseId);
  if (rows.length === 0) return false;
  return finish(rows);
}

/** ลำดับ step ที่ Lumos ส่งกลับ — `null` = ผลนี้ไม่ได้มาจากแผนหลาย step */
function readStepPosition(result: unknown): number | null {
  if (typeof result !== 'object' || result === null) return null;
  const v = (result as Record<string, unknown>).step_position;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * ได้ผลแล้วต้องมีคนทำอะไรต่อ — ไม่รับสายก็โทรซ้ำ ขอเลื่อนก็นัดใหม่ ครบเพดานก็ส่งให้คนตาม
 * เดิมจบแค่บันทึกผล งานเลยตายคาที่ · error ที่นี่ห้ามทำให้ ingest ล้ม (Lumos จะยิงซ้ำ)
 */
async function runFollowupForResult(
  queueId: number,
  result: unknown,
  outcomeForFollowup?: string | null,
): Promise<void> {
  // สายโทรเบื้องต้น (ใบเพิ่มเอง ไม่ผูกหน่วยงาน · 21 ต.ค. 2569) — เติมอายุ/จังหวัดลงใบเฉพาะช่องที่ว่าง · กลืน error เอง
  await fillApplicationFromIntroCall(queueId);
  const outcome = outcomeForFollowup ?? readOutcome(result);
  if (!outcome) return;
  try {
    await applyCallFollowupToQueueRow({ queueId, outcome, result });
  } catch (e) {
    logError('lumos.followup.failed', e, { queueId, outcome });
  }
}

/** ดึง outcome ออกจากผลที่ Lumos ส่งมา (รูปแบบต่างกันเล็กน้อยระหว่าง 2 ช่อง) */
function readOutcome(result: unknown): string | null {
  if (typeof result !== 'object' || result === null) return null;
  const r = result as Record<string, unknown>;
  return typeof r.outcome === 'string' && r.outcome.trim() ? r.outcome.trim() : null;
}

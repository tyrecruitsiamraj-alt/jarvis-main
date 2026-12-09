/**
 * POST /api/application-call-choice { ids: string[], choice: 'manual' | 'ai' | 'release', job_id?, job_title?, unit_name? }
 *
 * `job_id` (เฉพาะ `ai` · เจ้าของ 15 ต.ค. 2569) = ใบที่ยังไม่ผูกใบขอ (รายชื่อ iRecruit · นำเข้าไม่ผูกงาน) ผูกใบขอนี้ก่อนส่ง
 *   คนเลือกใบขอเองในป๊อปยืนยัน · ใบที่ผูกอยู่แล้วไม่ย้าย · ใบขอต้องอยู่ใน BU ตัวเองและยังเปิดอยู่
 * `greeting: true` (เฉพาะ `ai` · 15 ต.ค. 2569) = ใบที่ยังไม่ผูกใบขอ ส่ง **บททักทายทั่วไป** (ยังหางานไหม · งาน · จังหวัด · อายุ)
 *   ใบที่ผูกใบขออยู่แล้วส่งบทของใบขอตามเดิม · ไม่ผูกใบขอให้ ไม่แก้ข้อมูลในใบ
 *
 * เส้นเดียวของ **"ใครจะโทรหาคนนี้"** — ใช้สองที่ที่เจ้าของเคาะให้เป็นเรื่องเดียวกัน:
 *
 * 1. **ปุ่ม "เก็บไปโทรเอง"** (Phase 3 ข้อ ② · เจ้าของเคาะ 22 ส.ค. 2569)
 *    เดิมเป็นสองปุ่มที่คนงงว่าต่างกันตรงไหน: "เก็บไปติดต่อ" (claim บนใบ) กับ
 *    "ดึงเข้าถังโทร" (hold ที่เบอร์ กัน AI โทรทับ) → **รวมเป็นปุ่มเดียว**
 *    กดทีเดียวได้ทั้งสองอย่าง = จองใบ + ล็อกเบอร์ (`choice: 'manual'`)
 *
 * 2. **กอง "เลือกวิธีโทร"** (Phase 5.9) — ใบที่ worker ถอด claim เพราะดองเกิน 1 วัน
 *    ต้องเลือก [โทรเอง] (`manual`) หรือ [ส่ง AI โทร] (`ai`) · ไม่เลือกใน 1 วัน
 *    worker ส่ง AI เอง (`auto_ai` — เส้นนี้ไม่รับค่านั้น คนเลือกเองไม่ใช่ auto)
 *
 * 🔴 กติกาที่ห้ามพลาด
 * - claim กับ hold **คนละกุญแจ** (ใบ vs เบอร์ E.164) จึงต้องยิงทั้งคู่ · hold คือตัวที่
 *   กัน AI โทรทับจริง (`listHeldPhones()` ใน insertQueueItems) — claim อย่างเดียวไม่กัน
 * - ใบไม่มีเบอร์/ไม่ผูกใบขอ = เก็บใบอย่างเดียว ไม่รายงาน (AI โทรใบแบบนี้ไม่ได้อยู่แล้ว · เจ้าของ 8 ต.ค. 2569 "เอาออกไม่ต้องบอก")
 * - ส่ง AI ผ่าน `enqueueLumosInterviewForApplications()` → `insertQueueItems()` เท่านั้น
 *   (คอขวดเดียวที่มีด่าน held/suppressed/declined/quiet-hours ครบ)
 * - เลือกแล้วต้องออกจากกองรอ (`call_choice` ไม่เป็น null) ไม่งั้น worker ส่ง AI ทับคนที่
 *   เพิ่งกดเก็บไปโทรเอง
 *
 * 3. **ปุ่ม "ลบออก" ในแท็บการติดตาม** (`choice: 'release'` · เจ้าของสั่ง 1 ต.ค. 2569)
 *    ส่งใบกลับแท็บผู้สมัครเป็น **ใบว่าง ใครก็เก็บได้** (Choice ของเจ้าของ) = ปลดจอง + ถอด Lead
 *    + คืนล็อกเบอร์ที่ตัวเองถือ — **ยิงเส้นเดียว server ทำครบ** (บทเรียนเดียวกับข้อ 1: หน้าเว็บ
 *    ยิงหลายเส้นเองแล้วได้สภาพครึ่ง ๆ) · 🔴 **AI ไม่โทรเอง**: ไม่ล้าง `call_choice` และไม่ตั้ง
 *    `unclaimed_at` ⇒ ใบไม่เข้ากอง "เลือกวิธีโทร" ที่ worker ส่ง AI เองเมื่อครบ 1 วัน (fail-safe)
 *    · สถานะใบไม่ย้อนกลับเอง (กติกาเดียวกับคืนใบของ patchClaim — ไม่เดาแทนคน)
 */
import {
  withRbac,
  sendError,
  handleApiError,
  type ApiRes,
  type AuthedReq,
} from '../_lib/http.js';
import { isOverAge, overAgeReason } from '../../src/lib/applicantAge.js';
import { appBusOf, loadAiAgePolicy } from '../_lib/aiAgePolicyStore.js';
import { readJsonBody } from '../_lib/body.js';
import { dbQuery } from '../_lib/postgres.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { isApplicationInWriteScope } from '../_lib/applicationScope.js';
import { acquireCallHold, releaseApplicationCallHolds } from '../_lib/candidateCallHolds.js';
import { enqueueLumosGreetingForApplications, enqueueLumosInterviewForApplications, REQUEST_CLOSED_REASON } from '../_lib/lumosDispatch.js';
import { isRequestClosedForApply } from '../_lib/requestClosedForApply.js';
import { recordAiBlockReasons } from '../_lib/aiBlockRecord.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { logError } from '../_lib/logger.js';
import { getSiamrajUnitRequestById, loadScopedJobIdSet } from '../_lib/siamrajUnitRequests.js';
import { mergePaceSummaries, type AiCallPaceSummary } from '../../src/lib/aiCallPacing.js';

const tbl = tableInAppSchema('public_job_applications');
const queueTbl = tableInAppSchema('lumos_dispatch_queue');

/** เพดานต่อครั้ง — ปุ่ม "ทั้งหมด" ในแท็บไม่สนใจกดทีเดียวได้หลายสิบคน แต่ไม่ควรเป็นพัน */
const MAX_IDS = 200;

export type CallChoiceRow = Row;
type Row = {
  id: string;
  full_name: string;
  phone: string | null;
  job_id: string | null;
  department_code: string | null;
  job_title: string | null;
  unit_name: string | null;
  position_interest: string | null;
  province?: string | null;
  claimed_by: string | null;
  claimed_by_name: string | null;
  age: number | null;
  created_by_name: string | null;
  /** เจ้าหน้าที่กด "ไม่โทร" (200 · 26 พ.ย. 2569) — ส่ง AI ไม่ได้จนกว่าจะยกเลิก */
  no_call_reason_id?: number | null;
  /** กดโทรจากจอครั้งแรกเมื่อไหร่ (095) — กดแล้วย้ายชื่อออกจากการติดต่อไม่ได้ (เจ้าของ 26 พ.ย. 2569) */
  dialed_first_at?: Date | string | null;
};

export type CallChoiceResult = {
  choice: 'manual' | 'ai' | 'release';
  /** สำเร็จตามที่เลือก */
  done: number;
  /** ทำไม่ได้ + เหตุผลรายคน (ต้องเห็นบนจอ ไม่ใช่หายเงียบ) */
  skipped: Array<{ name: string; reason: string }>;
  /** ส่ง AI: โทรเสร็จกี่โมง · กี่คนเลื่อนไปโทรวันรุ่งขึ้น 09:00 (`aiCallPacing.ts` · เจ้าของ 9 ธ.ค. 2569) */
  pace?: AiCallPaceSummary | null;
};

function isUndefinedColumn(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703';
}

/** ปั๊มว่าเลือกวิธีไหนแล้ว — ออกจากกองรอทันที (worker จะไม่ส่ง AI ทับ) */
async function stampChoice(ids: string[], choice: 'manual' | 'ai', name: string | null): Promise<void> {
  if (ids.length === 0) return;
  try {
    await dbQuery(
      `update ${tbl}
          set call_choice = $2, call_choice_at = now(), call_choice_by_name = $3, updated_at = now()
        where id = any($1::uuid[])`,
      [ids, choice, name],
    );
  } catch (e) {
    // ยังไม่รัน 104 → ปุ่มยังทำงานหลักได้ (claim/hold/ส่ง AI) แค่ไม่มีการจดวิธี
    if (!isUndefinedColumn(e)) throw e;
    logError('callChoice.stamp.skipped', e, { reason: 'migration 104 ยังไม่รัน' });
  }
}

/** โทรเอง = จองใบ (claim) + ล็อกเบอร์กัน AI ทับ (hold) — สองกุญแจต้องได้ทั้งคู่ */
async function chooseManual(req: AuthedReq, rows: Row[]): Promise<CallChoiceResult> {
  const skipped: CallChoiceResult['skipped'] = [];
  const okIds: string[] = [];

  for (const r of rows) {
    if (r.claimed_by && r.claimed_by !== req.user.sub) {
      skipped.push({ name: r.full_name, reason: 'มีเจ้าหน้าที่คนอื่นเก็บไปแล้ว' });
      continue;
    }
    // ① จองใบ — DB ตัดสินการชน (เงื่อนไขใน WHERE) ไม่ใช่ลำดับโค้ด
    const { rows: claimed } = await dbQuery<{ id: string }>(
      `update ${tbl}
          set claimed_by = $2, claimed_by_name = $3, claimed_at = now(),
              status = case when status = 'new' then 'contacted' else status end,
              updated_at = now()
        where id = $1 and (claimed_by is null or claimed_by = $2)
        returning id`,
      [r.id, req.user.sub, req.user.email || null],
    );
    if (claimed.length === 0) {
      skipped.push({ name: r.full_name, reason: 'มีเจ้าหน้าที่คนอื่นเก็บไปก่อน' });
      continue;
    }

    // ② ล็อกเบอร์ — ตัวที่กัน AI โทรทับจริง
    // ไม่มีเบอร์ / ใบไม่ผูกใบขอ = เก็บใบอย่างเดียว ไม่ต้องบอก (เจ้าของ 8 ต.ค. 2569 "เอาออกไม่ต้องบอก")
    // — AI ส่งโทรใบแบบนี้ไม่ได้อยู่แล้ว (คิวต้องมีเบอร์ + ใบขอ · `callChoiceWorker`/`application-dispatch` ข้ามเหมือนกัน)
    // เดิมขึ้นทั้ง "เก็บไปโทรเอง 3 คน" และ "ข้าม 3 คน" กับคนชุดเดียวกัน อ่านแล้วงง
    if (!r.phone?.trim() || !r.job_id?.trim()) {
      okIds.push(r.id);
      continue;
    }
    const hold = await acquireCallHold({
      phone: r.phone,
      source: 'application',
      candidateRef: r.id,
      candidateName: r.full_name,
      jobId: r.job_id,
      userId: req.user.sub,
      userName: req.user.email || null,
    });
    /**
     * 🔴 ล็อกเบอร์ไม่สำเร็จ **ทุกเหตุผล** ต้องรายงาน ไม่ใช่เฉพาะ `taken`
     * เจอจริงตอนตรวจ 23 ส.ค. 2569: เบอร์ 11 หลักแปลง E.164 ไม่ได้ → `no_phone`
     * แล้วโค้ดเงียบ → คนอ่านว่า "เก็บสำเร็จ" ทั้งที่ **AI ยังโทรทับได้**
     * (ใบยังถูกจองสำเร็จแล้ว จึงนับเป็น done ต่อไป — แต่ต้องพูดความจริงเรื่องล็อก)
     */
    if (!hold.ok) {
      skipped.push({
        name: r.full_name,
        reason:
          hold.reason === 'taken'
            ? `เบอร์นี้ ${hold.hold.heldByName || 'คนอื่น'} ถือไปโทรอยู่ — เก็บใบให้แล้วแต่ยังโทรทับกันได้`
            : 'เก็บใบแล้ว แต่เบอร์นี้ใช้กับระบบโทรไม่ได้ ล็อกไม่ได้ — AI อาจโทรทับได้ (แก้เบอร์ก่อน)',
      });
    }
    okIds.push(r.id);
  }

  await stampChoice(okIds, 'manual', req.user.email || null);
  return { choice: 'manual', done: okIds.length, skipped };
}

/**
 * ลบออกจากแท็บการติดตาม = ส่งกลับเป็นใบว่าง (ดูข้อ 3 ที่หัวไฟล์)
 *
 * ⚠️ ใบที่คนอื่นจองไว้ห้ามแตะ — DB ตัดสินอีกชั้นด้วยเงื่อนไขใน WHERE (ไม่ใช่ลำดับโค้ด)
 * ⚠️ Lead เป็นสถานะระดับระบบ (ใครปัดก็หายจากทุกคน · ดู patchLead) จึงถอดได้แม้ไม่ได้จอง
 */
async function chooseRelease(req: AuthedReq, rows: Row[]): Promise<CallChoiceResult> {
  const skipped: CallChoiceResult['skipped'] = [];
  let done = 0;
  for (const r of rows) {
    // คนเก็บ + Supervisor ขึ้นไป ถอยได้ (เจ้าของ 26 พ.ย. 2569 Choice) — ลูกทีมถอยได้เฉพาะใบตัวเอง
    const canOthers = req.user.role === 'admin' || req.user.role === 'supervisor';
    if (r.claimed_by && r.claimed_by !== req.user.sub && !canOthers) {
      skipped.push({ name: r.full_name, reason: 'มีเจ้าหน้าที่คนอื่นเก็บไว้ — ถอยได้เฉพาะคนเก็บหรือ Supervisor' });
      continue;
    }
    // 🔴 เจ้าของ 26 พ.ย. 2569 "การจะย้ายชื่อออกมาต้องเป็นชื่อที่ยังไม่กดปุ่มโทรเลยถึงจะย้ายออกมา"
    if (r.dialed_first_at) {
      skipped.push({ name: r.full_name, reason: 'กดโทรไปแล้ว — ย้ายออกไม่ได้ ลงผลติดต่อแทน' });
      continue;
    }
    const { rows: released } = await dbQuery<{ id: string }>(
      `update ${tbl}
          set claimed_by = null, claimed_by_name = null, claimed_at = null,
              is_lead = false, lead_by = null, lead_by_name = null, lead_at = null,
              updated_at = now()
        where id = $1 and ($3::boolean or claimed_by is null or claimed_by = $2)
        returning id`,
      [r.id, req.user.sub, canOthers],
    );
    if (released.length === 0) {
      skipped.push({ name: r.full_name, reason: 'มีเจ้าหน้าที่คนอื่นเก็บไปก่อน' });
      continue;
    }
    // คืนล็อกเบอร์ของคนเก็บ (Supervisor ถอยใบลูกทีม = คืนล็อกของลูกทีม) — ไม่คืน = คนอื่นเก็บไปโทรแล้วล็อกไม่ได้
    await releaseApplicationCallHolds(r.id, r.claimed_by ?? req.user.sub);
    done += 1;
  }
  return { choice: 'release', done, skipped };
}

/** แถวคิวที่ส่งถึง Lumos แล้วเงียบ → ตั้งโทรซ้ำตอนนี้ (ตัวส่งซ้ำทุกนาทีหยิบไปยิงเป็นรอบใหม่) · คืน id ใบสมัครที่ตั้งได้ */
async function resendSilentAiCalls(appIds: string[]): Promise<Set<string>> {
  if (appIds.length === 0) return new Set();
  const { rows } = await dbQuery<{ app_id: string }>(
    `update ${queueTbl}
        set followup_state = 'retry_scheduled', next_attempt_at = now(), push_error = null, updated_at = now()
      where channel = 'interview'
        and person_ref = any($1::text[])
        and push_state = 'push_gave_up' and followup_state = 'needs_human'
        and status = 'pending' and result is null
      returning substring(person_ref from 5) as app_id`,
    [appIds.map((id) => `app-${id}`)],
  );
  return new Set(rows.map((r) => r.app_id));
}

/**
 * ส่ง AI = ปั๊มก่อนแล้วเข้าคิวผ่านคอขวดเดิม (ด่านกันซ้ำ/กันเบอร์ที่คนถือทำงานครบ)
 * `actorName` = คนสั่ง (อีเมลเจ้าหน้าที่ · "So Scraping" — 22 ต.ค. 2569 ระบบภายนอกใช้ตัวเดียวกัน `so-scraping-integration`)
 */
export async function chooseAi(
  actorName: string | null,
  rows: Row[],
  greeting = false,
  /** ใบขอที่ปิดแล้ว (19 ต.ค. 2569) — ใบสมัครของใบพวกนี้นับเหมือนยังไม่ผูกใบขอ (ทักทาย/เลือกใบใหม่) */
  closedJobIds: ReadonlySet<string> = new Set(),
  /** ใบที่เพิ่งย้ายจากใบขอปิดแล้ว (26 พ.ย. 2569) — สายนี้คือ AI เสนองานใหม่ ติดกติกา "เสนอแล้วภายใน N วัน ส่งซ้ำไม่ได้" */
  offerIds: ReadonlySet<string> = new Set(),
): Promise<CallChoiceResult> {
  // อายุที่ AI ไม่โทร ตาม BU ของใบ (ตั้งค่า · 30 พ.ย. 2569)
  await loadAiAgePolicy();
  const appBu = await appBusOf(rows.map((r) => r.id));
  const skipped: CallChoiceResult['skipped'] = [];
  const byJob = new Map<string, Row[]>();
  const greet: Row[] = [];
  for (const r of rows) {
    if (r.no_call_reason_id != null) {
      skipped.push({ name: r.full_name, reason: 'กดไม่โทรไว้ — ยกเลิกไม่โทรก่อนถึงส่ง AI ได้' });
      continue;
    }
    if (!r.job_id?.trim() || closedJobIds.has(r.job_id.trim())) {
      if (greeting && r.phone?.trim()) greet.push(r);
      else
        skipped.push({
          name: r.full_name,
          reason: !r.phone?.trim()
            ? 'ไม่มีเบอร์โทร'
            : r.job_id?.trim()
              ? REQUEST_CLOSED_REASON
              : 'ใบไม่ผูกใบขอ — ส่งเข้าคิวโทรไม่ได้',
        });
      continue;
    }
    if (!r.phone?.trim()) {
      skipped.push({ name: r.full_name, reason: 'ไม่มีเบอร์โทร' });
      continue;
    }
    // อายุเกิน = AI ไม่โทร (5 ต.ค. 2569) — ไม่ปั๊มเป็น "ส่ง AI" ด้วย ไม่งั้นใบค้างสถานะส่ง AI ทั้งที่ไม่มีสาย
    if (isOverAge(r.age, appBu.get(r.id))) {
      skipped.push({ name: r.full_name, reason: overAgeReason(appBu.get(r.id)) });
      continue;
    }
    const list = byJob.get(r.job_id) ?? [];
    list.push(r);
    byJob.set(r.job_id, list);
  }

  let done = 0;
  /** ช่องเวลาของแต่ละใบขอในก้อนนี้ — รวมเป็นบรรทัดเดียวบนจอ */
  const paces: Array<AiCallPaceSummary | null | undefined> = [];
  /**
   * ส่ง AI ใหม่ (เจ้าของ 19 ต.ค. 2569 · Choice "ปุ่ม ส่ง AI ใหม่ + ส่งหลักฐานให้ Lumos") — สายเดิมส่งถึง Lumos แล้วเงียบเกิน 24 ชม.
   * (`push_gave_up` + `needs_human`) ⇒ ตั้งเป็นโทรซ้ำ "ตอนนี้" ให้ตัวส่งซ้ำยิงเป็นงานรอบใหม่ที่ Lumos (รหัสรอบใหม่ ไม่ชนงานเดิม)
   * 🔴 คนกดเองเท่านั้น — ไม่มีการส่งซ้ำอัตโนมัติ (กติกา 9 ต.ค. "ส่ง AI แล้วต้อง AI · ไม่แก้ชุ่ย")
   */
  const silentIds = await resendSilentAiCalls([...byJob.values()].flat().map((a) => a.id));
  if (silentIds.size > 0) {
    done += silentIds.size;
    for (const [jobId, apps] of byJob) {
      const rest = apps.filter((a) => !silentIds.has(a.id));
      if (rest.length > 0) byJob.set(jobId, rest);
      else byJob.delete(jobId);
    }
  }
  for (const [jobId, apps] of byJob) {
    // ปั๊มก่อนส่ง — ล้มกลางทางแล้วใบยังออกจากกองรอ ดีกว่ารอบถัดไปยิงซ้ำคนเดิม
    await stampChoice(apps.map((a) => a.id), 'ai', actorName);
    // คนกดเอง = แถวเดิมที่จบแล้ว (โทรไม่ติดครบรอบ/คุยจบ) เปิดโทรใหม่ได้ — 2 ธ.ค. 2569 ข้าม 198 คน "อยู่ในคิว AI อยู่แล้ว" ทั้งที่จบแล้ว
    const outcome = await enqueueLumosInterviewForApplications(jobId, apps, { autoPush: true, offerIds, reviveFinished: true, pace: true });
    done += outcome.queued;
    paces.push(outcome.pace);
    for (const s of outcome.skipped) {
      skipped.push({ name: s.name, reason: s.reason });
    }
    // จดเหตุลงใบ — แท็บผู้สมัครย้ายคนไปกล่องของเหตุนั้นทันที (26 พ.ย. 2569 · เดิมจดแค่ตัวส่งซ้ำ)
    await recordAiBlockReasons(outcome.skipped);
    // เข้าคิวไม่ได้เพราะซ้ำแถวเดิมที่ยัง active — บอกตรง ๆ ว่าอยู่ในคิวแล้ว
    for (const ref of outcome.duplicated) {
      const app = apps.find((a) => `app-${a.id}` === ref);
      if (app) skipped.push({ name: app.full_name, reason: 'อยู่ในคิว AI อยู่แล้ว' });
    }
  }
  // บททักทายทั่วไป — ใบที่ไม่ผูกใบขอ (อายุเกิน/เบอร์ใช้ไม่ได้ ตัวส่งข้ามพร้อมเหตุผลเอง)
  if (greet.length > 0) {
    await stampChoice(greet.filter((a) => !isOverAge(a.age, appBu.get(a.id))).map((a) => a.id), 'ai', actorName);
    const outcome = await enqueueLumosGreetingForApplications(greet, { autoPush: true, reviveFinished: true, pace: true });
    done += outcome.queued;
    paces.push(outcome.pace);
    for (const s of outcome.skipped) skipped.push({ name: s.name, reason: s.reason });
    await recordAiBlockReasons(outcome.skipped);
    for (const ref of outcome.duplicated) {
      const app = greet.find((a) => `app-${a.id}` === ref);
      if (app) skipped.push({ name: app.full_name, reason: 'อยู่ในคิว AI อยู่แล้ว' });
    }
  }
  return { choice: 'ai', done, skipped, pace: mergePaceSummaries(paces) };
}

async function handler(req: AuthedReq, res: ApiRes) {
  if ((req.method || '').toUpperCase() !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }
  try {
    const raw = (await readJsonBody(req)) as Record<string, unknown> | null;
    const choice = raw?.choice;
    if (choice !== 'manual' && choice !== 'ai' && choice !== 'release') {
      return sendError(res, 400, 'Bad request', 'choice ต้องเป็น manual ai หรือ release');
    }
    const ids = Array.isArray(raw?.ids)
      ? [...new Set(raw.ids.filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)))]
      : [];
    if (ids.length === 0) return sendError(res, 400, 'Bad request', 'ต้องระบุ ids ของใบสมัคร');
    if (ids.length > MAX_IDS) {
      return sendError(res, 400, 'Bad request', `ทำได้ครั้งละไม่เกิน ${MAX_IDS} คน`);
    }

    const { rows } = await dbQuery<Row>(
      `select a.id, a.full_name, a.phone, a.job_id, a.department_code,
              a.job_title, a.unit_name, a.position_interest, a.province, a.claimed_by, a.claimed_by_name, a.age,
              a.created_by_name, a.no_call_reason_id, a.dialed_first_at
         from ${tbl} a
        where a.id = any($1::uuid[])`,
      [ids],
    );
    if (rows.length === 0) return sendError(res, 404, 'Not found', 'ไม่พบใบสมัคร');

    // BU scope ต่อใบ — กันเดา id แล้วไปแตะใบของแผนกอื่น (ด่านเดียวกับ patchClaim)
    const allowed: Row[] = [];
    const skippedScope: CallChoiceResult['skipped'] = [];
    for (const r of rows) {
      if (await isApplicationInWriteScope(req.user, r)) allowed.push(r);
      else skippedScope.push({ name: r.full_name, reason: 'ใบสมัครนี้อยู่นอกแผนกของคุณ' });
    }
    if (allowed.length === 0) {
      return sendError(res, 403, 'Forbidden', 'ใบสมัครที่เลือกอยู่นอกแผนกของคุณ');
    }

    /**
     * ใบขอปิดแล้ว (19 ต.ค. 2569 · Choice "ปิดลิงก์ + AI โทรบททักทาย" + เสนองานใกล้เคียง) — ใบสมัครของใบที่ปิด
     * นับเหมือนยังไม่ผูก: เลือกใบขอที่ยังเปิด (ย้ายใบให้) หรือให้ AI ทักทายถามก่อน · อ่านไม่ได้ = ถือว่ายังเปิด (ไม่ย้าย)
     */
    const closedJobIds = new Set<string>();
    if (choice === 'ai') {
      for (const jobId of new Set(allowed.map((r) => r.job_id?.trim()).filter((j): j is string => Boolean(j)))) {
        if (await isRequestClosedForApply(jobId)) closedJobIds.add(jobId);
      }
    }
    const needsJob = (r: Row) => !r.job_id?.trim() || closedJobIds.has(r.job_id.trim());

    // ผูกใบขอให้ใบที่ยังไม่ผูก/ใบขอปิดแล้ว (ส่ง AI เท่านั้น) — DB ตัดสินด้วย job_id เดิม (ใบที่ผูกใบเปิดอยู่ไม่ถูกย้าย)
    const bindJobId = choice === 'ai' && typeof raw?.job_id === 'string' ? raw.job_id.trim().slice(0, 120) : '';
    /** ใบที่ย้ายจากใบขอปิดแล้ว (ไม่นับใบที่ยังไม่เคยผูกใบขอ) */
    const movedFromClosed = new Set<string>();
    if (bindJobId && allowed.some(needsJob)) {
      const scopedJobIds = await loadScopedJobIdSet(req.user);
      if (scopedJobIds && !scopedJobIds.has(bindJobId)) {
        return sendError(res, 403, 'Forbidden', 'ใบขอนี้อยู่นอกแผนกของคุณ');
      }
      const job = (await getSiamrajUnitRequestById(bindJobId, { mode: 'all' })) as { unit_name?: string | null } | null;
      if (!job) return sendError(res, 404, 'Not found', 'ไม่เจอใบขอนี้ หรือใบปิดไปแล้ว');
      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
      const jobTitle = str(raw?.job_title);
      const unitName = str(raw?.unit_name) ?? str(job.unit_name);
      const { rows: bound } = await dbQuery<{ id: string }>(
        `update ${tbl}
            set job_id = $2, job_title = $3, unit_name = $4, updated_at = now()
          where id = any($1::uuid[]) and (job_id is null or job_id = any($5::text[]))
          returning id`,
        [allowed.filter(needsJob).map((r) => r.id), bindJobId, jobTitle, unitName, [...closedJobIds]],
      );
      const boundIds = new Set(bound.map((b) => b.id));
      for (const r of allowed) {
        if (!boundIds.has(r.id)) continue;
        if (r.job_id?.trim() && closedJobIds.has(r.job_id.trim())) movedFromClosed.add(r.id);
        r.job_id = bindJobId;
        r.job_title = jobTitle;
        r.unit_name = unitName;
      }
      void auditFromAuthed(req, {
        action: 'application.bind_job',
        entityType: 'job_application',
        entityId: bindJobId,
        after: { bound: boundIds.size },
      });
    }

    const result =
      choice === 'manual'
        ? await chooseManual(req, allowed)
        : choice === 'release'
          ? await chooseRelease(req, allowed)
          : await chooseAi(req.user.email || null, allowed, choice === 'ai' && raw?.greeting === true && !bindJobId, closedJobIds, movedFromClosed);
    result.skipped = [...skippedScope, ...result.skipped];

    void auditFromAuthed(req, {
      action: `application.call_choice.${choice}`,
      entityType: 'job_application',
      entityId: allowed.length === 1 ? allowed[0].id : `bulk:${allowed.length}`,
      after: { choice, done: result.done, skipped: result.skipped.length, ...(result.pace ? { pace: result.pace } : {}) },
    });

    return res.status(200).json(result);
  } catch (e) {
    return handleApiError(res, e, 'application-call-choice', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');

/**
 * POST /api/interview-restart { ids: string[], mode: 'resume' | 'silent', at: ISO, later_at?: ISO }
 *
 * นัด AI โทรสัมภาษณ์รอบใหม่ทั้งชุดตามเวลา (เจ้าของ 2 ธ.ค. 2569) — ตัวทำงานอยู่ `interviewRestart.ts`
 * - `resume` = กลุ่มคุยแล้วแต่สัมภาษณ์ไม่จบ · บทโทรต่อจากข้อที่ค้าง · ตอบเกินครึ่งโทร `at` ที่เหลือ `later_at`
 * - `silent` = สายที่ส่งถึง Lumos แล้วไม่มีผลกลับ · ส่งบทเดิมใหม่ตามเวลา
 * เฉพาะ Admin / Supervisor · เวลาโทรต้องอยู่ 09:00–19:00 (เวลากรุงเทพ) และยังไม่ผ่านไป
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { scheduleInterviewRestart, type RestartMode } from '../_lib/interviewRestart.js';
import { dbQuery } from '../_lib/postgres.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { isApplicationInWriteScope } from '../_lib/applicationScope.js';

const MAX_IDS = 1000;
const BKK_MS = 7 * 3_600_000;

/** เวลากรุงเทพอยู่ในช่วง 09:00–19:00 ไหม (เจ้าของ "โทรเฉพาะ 09:00–19:00") */
export function inCallWindow(d: Date): boolean {
  const local = new Date(d.getTime() + BKK_MS);
  const m = local.getUTCHours() * 60 + local.getUTCMinutes();
  return m >= 9 * 60 && m < 19 * 60;
}

function parseAt(v: unknown): Date | null {
  if (typeof v !== 'string') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function handler(req: AuthedReq, res: ApiRes) {
  if ((req.method || '').toUpperCase() !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }
  if (req.user.role !== 'admin' && req.user.role !== 'supervisor') {
    return sendError(res, 403, 'Forbidden', 'เฉพาะ Admin / Supervisor');
  }
  try {
    const raw = (await readJsonBody(req)) as Record<string, unknown> | null;
    const mode = raw?.mode;
    if (mode !== 'resume' && mode !== 'silent') return sendError(res, 400, 'Bad request', "mode ต้องเป็น 'resume' หรือ 'silent'");
    const ids = Array.isArray(raw?.ids)
      ? [...new Set(raw.ids.filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)))]
      : [];
    if (ids.length === 0) return sendError(res, 400, 'Bad request', 'ต้องระบุ ids ของใบสมัคร');
    if (ids.length > MAX_IDS) return sendError(res, 400, 'Bad request', `ทำได้ครั้งละไม่เกิน ${MAX_IDS} คน`);
    const at = parseAt(raw?.at);
    const laterAt = raw?.later_at == null ? undefined : parseAt(raw.later_at) ?? null;
    if (!at || laterAt === null) return sendError(res, 400, 'Bad request', 'เวลาโทรไม่ถูกต้อง');
    for (const d of [at, ...(laterAt ? [laterAt] : [])]) {
      if (d.getTime() < Date.now() - 60_000) return sendError(res, 400, 'Bad request', 'เวลาโทรผ่านไปแล้ว');
      if (!inCallWindow(d)) return sendError(res, 400, 'Bad request', 'โทรได้เฉพาะ 09:00–19:00');
    }

    // สิทธิ์ BU รายใบ (QA 5 ธ.ค. 2569) — Supervisor ที่ล็อก BU สั่งโทรผู้สมัคร BU อื่นไม่ได้ · ด่านเดียวกับปุ่มไม่โทร/ส่ง AI
    const { rows: scopeRows } = await dbQuery<{ id: string; job_id: string | null; department_code: string | null; created_by_name: string | null }>(
      `select id::text as id, job_id, department_code, created_by_name from ${tableInAppSchema('public_job_applications')} where id = any($1::uuid[])`,
      [ids],
    );
    const allowed: string[] = [];
    for (const r of scopeRows) if (await isApplicationInWriteScope(req.user, r)) allowed.push(r.id);
    if (allowed.length === 0) return sendError(res, 403, 'Forbidden', 'ใบสมัครที่เลือกอยู่นอก BU ของคุณ');

    const outcome = await scheduleInterviewRestart(allowed, { mode: mode as RestartMode, at, laterAt });
    void auditFromAuthed(req, {
      action: `interview.restart.${mode}`,
      entityType: 'job_application',
      entityId: `bulk:${allowed.length}`,
      after: { at: at.toISOString(), later_at: laterAt?.toISOString() ?? null, scheduled: outcome.scheduled, early: outcome.early, late: outcome.late, skipped: outcome.skipped.length },
    });
    return res.status(200).json(outcome);
  } catch (e) {
    return handleApiError(res, e, 'interview-restart', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');

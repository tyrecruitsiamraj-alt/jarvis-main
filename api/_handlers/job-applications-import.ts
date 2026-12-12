/**
 * `GET/POST /api/job-applications-import` — นำเข้าผู้สมัครจาก Excel (เจ้าของสั่ง 1 ต.ค. 2569)
 *
 * GET  → ไฟล์ตัวอย่าง `{ filename, mime, dataBase64 }` (ชีตผู้สมัคร + ชีตค่าที่ใช้ได้)
 * POST `{ file_base64, dry_run, responsible_name?, channel_id?, channel_label?, job_id?, job_title?, unit_name?, send_ai? }`
 *      dry_run = ตัวอย่างก่อนบันทึก (ไม่เขียนอะไร) · ไม่ใช่ dry_run = บันทึกแถวที่ผ่าน
 *
 * ═══ นำเข้าตามกล่อง + ส่ง AI โทรเลย (เจ้าของสั่ง 15 ต.ค. 2569) ═══
 * > *"นำเข้าตามกล่องๆแล้วให้ Ai โทรเลย … พอเอาเข้าแล้วก็ส่งไปให้ Ai โทรเลย"*
 * `job_id` = ทุกแถวผูกใบขอนั้น (เช็ค BU เหมือนเพิ่มข้อมูลผู้สมัคร + ใบต้องยังเปิดอยู่)
 * `send_ai` = บันทึกเสร็จส่งเข้าคิว AI ทันที (เส้นเดียวกับปุ่มส่ง AI · push เลย) — ซ้ำ iRecruit 14 วันไม่ส่ง (ให้คนเลือก)
 * dry run ที่มี `job_id` บอกล่วงหน้าว่า AI โทรใบนี้ได้ไหม (`ai_block` — ใบยังไม่ตั้งรายได้ = AI ไม่โทร)
 *
 * 🔴 กติกาต่อแถว = ปุ่ม "เพิ่มข้อมูลผู้สมัคร" ทุกตัวอักษร (`parseStaffApplication` + insert ชุดเดียวกัน)
 * 🔴 เบอร์ที่สมัครเข้ามาภายใน 14 วันข้าม (กติกาสมัครซ้ำ) — ตรวจก่อนเพื่อโชว์ในตัวอย่าง + **ตัดสินอีกชั้นตอนบันทึก**
 *    ในธุรกรรมเดียว ล็อกเบอร์ทีละแถว (เรียงเบอร์ กัน deadlock) · ติดกติกา = ข้ามแถวนั้น · error อื่น = ไม่บันทึกทั้งไฟล์
 * 🔴 นำเข้าจากแท็บผู้สมัคร (ไม่มี `job_id`) **AI ยังไม่โทร** — ส่งเองจากแท็บผู้สมัคร (ปุ่มที่ยิงสายต้องมีป๊อปยืนยันรายชื่อ)
 *    นำเข้าตามกล่อง: ตารางตัวอย่างคือรายชื่อที่จะโทร + ปุ่มบอกว่า "นำเข้าแล้วส่ง AI โทร N คน"
 * ⚠️ ใบที่นำเข้าไม่ผูกใบขอ ⇒ ผู้ใช้ที่ถูกล็อก BU ประทับแผนกตัวเองลงใบ (`staffEntryDepartment` · 11 ต.ค. 2569)
 *    เดิมกัน 403 ทั้งเส้น = คนล็อก BU (59/61) เลือกไฟล์แล้วขึ้น error ทันที · ล็อกแต่ไม่รู้แผนก ยังกันเหมือนเดิม
 * ⚠️ SheetJS 0.18.5 (ตัวเดียวกับนำเข้า OPL) — เส้นนี้เปิดเฉพาะเจ้าหน้าที่ที่ล็อกอิน · จำกัดขนาด/จำนวนแถว
 */
import * as XLSX from 'xlsx';
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { readJsonBody } from '../_lib/body.js';
import { boxBuFor, boxPostingBus, ensureStandaloneEntryPosting, parseStandaloneKind, pickStandaloneEntryPosting } from '../_lib/standaloneEntryPosting.js';
import { loadUserDepartmentScope } from '../_lib/departmentScope.js';
import { dbQuery, dbTransaction } from '../_lib/postgres.js';
import { readImportRows, type ImportFileKind } from '../_lib/importDocRows.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { staffEntryDepartment } from '../_lib/applicationScope.js';
import { staffEntryDepartmentFor } from '../_lib/applicationDepartment.js';
import { toE164Thai } from '../_lib/thaiPhone.js';
import {
  IMPORT_COLUMNS,
  IMPORT_MAX_ROWS,
  importRowsFromJson,
  IMPORT_SHEET_NAME,
  IMPORT_TEMPLATE_FILENAME,
  mapImportHeader,
  markBlockedPhones,
  planImportRows,
  toPreviewRows,
  type ImportRowPlan,
} from '../../src/lib/applicantImport.js';
import {
  STAFF_INSERT_COLUMNS,
  STAFF_INSERT_VALUES,
  staffInsertParams,
} from '../../src/lib/staffApplicationInput.js';
import { repeatImportReason } from '../../src/lib/applicationRepeat.js';
import { existingApplicationsByPhone, lockAndFindRepeat, recentPhoneApplications } from '../_lib/applicationRepeatGuard.js';
import { duplicateSheetRows, type ImportDuplicate } from '../../src/lib/applicantImportDuplicates.js';
import { buildImportTemplateBase64 } from '../_lib/importTemplate.js';
import { splitIrecruitDuplicates } from '../_lib/irecruitDuplicates.js';
import { listRecruitJobTitles } from '../_lib/recruitJobTitles.js';
import { logError } from '../_lib/logger.js';
import { recordApplicationConsent } from '../_lib/applicationConsent.js';
import { PDPA_CONSENT_REQUIRED_MESSAGE_STAFF } from '../../src/lib/pdpaConsent.js';
import { getSiamrajUnitRequestById, loadScopedJobIdSet } from '../_lib/siamrajUnitRequests.js';
import { enqueueLumosInterviewForApplications, NO_INCOME_REASON } from '../_lib/lumosDispatch.js';
import { loadApplyScriptFacts } from '../_lib/applyScriptFacts.js';
import type { StaffApplicationValue } from '../../src/lib/staffApplicationInput.js';

const tbl = tableInAppSchema('public_job_applications');
/** ~1.5 MB ไฟล์จริง — รายชื่อ 500 แถวใช้ไม่ถึง 100 KB */
const MAX_BASE64_CHARS = 2 * 1024 * 1024;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NO_DEPARTMENT_MESSAGE = 'บัญชีนี้ยังไม่ได้ตั้งแผนก นำเข้าไม่ได้ — ให้แอดมินตั้งแผนกในหน้าผู้ใช้งานก่อน';
export const IRECRUIT_DUP_AI_REASON = 'สมัคร iRecruit ภายใน 14 วัน — เลือกส่ง AI เองที่แท็บผู้สมัคร';
const AI_FAILED_MESSAGE = 'นำเข้าแล้ว แต่ส่ง AI ไม่สำเร็จ — กดส่ง AI จากแท็บผู้สมัครได้';

/** ผลส่ง AI หลังนำเข้าตามกล่อง — ไม่ได้ขอส่ง = ไม่มีคีย์นี้ */
export type ImportAiResult = {
  queued: number;
  skipped: Array<{ name: string; reason: string }>;
  error?: string;
};

const text = (v: unknown, max = 200): string | null => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
};


/** ไฟล์ → แถว (ชีต "ผู้สมัคร" ถ้ามี ไม่งั้นชีตแรก) · เซลล์เป็นข้อความตามที่ตาเห็นบน Excel */
/** ไฟล์รายชื่อซ้ำให้ดาวน์โหลด (.xlsx) — สร้างฝั่ง server ตัวเดียวกับไฟล์ตัวอย่าง */
function buildDuplicatesBase64(list: readonly ImportDuplicate[]): string {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(duplicateSheetRows(list));
  sheet['!cols'] = [{ wch: 10 }, { wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 30 }, { wch: 12 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, sheet, 'รายชื่อซ้ำ');
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
}

/**
 * ตอบล่วงหน้าว่า AI โทรใบนี้ได้ไหม (ตัวอย่างก่อนนำเข้าตามกล่อง) — ใบยังไม่ตั้งรายได้ = AI ไม่โทร (กติกา 6 ต.ค. 2569)
 * อ่านใบไม่ทัน = ไม่ขวาง (ตอนส่งจริงตัดสินอีกรอบ) · การอ่านรอบนี้อุ่นสำเนาใบขอให้ตอนส่งด้วย
 */
async function aiBlockOf(jobId: string): Promise<string | null> {
  try {
    const facts = await loadApplyScriptFacts(jobId);
    if (facts.loaded && !(Number(facts.monthlyIncome) > 0) && !(Number(facts.dailyWage) > 0)) return NO_INCOME_REASON;
  } catch (e) {
    logError('job-applications-import ai block check failed', e, { jobId });
  }
  return null;
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  try {
    if (method === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(200).json({
        filename: IMPORT_TEMPLATE_FILENAME,
        mime: XLSX_MIME,
        // มี Dropdown ในไฟล์ (12 ต.ค. 2569) — ตำแหน่งจากรายชื่อกลาง · อ่านไม่ได้ = ไฟล์ยังมา แค่ไม่มี Dropdown ตำแหน่ง
        dataBase64: buildImportTemplateBase64(
          await listRecruitJobTitles()
            .then((list) => list.map((t) => t.name))
            .catch(() => []),
        ),
      });
    }
    if (method !== 'POST') {
      res.setHeader?.('Allow', 'GET, POST');
      return sendError(res, 405, 'Method not allowed');
    }

    const raw = (await readJsonBody(req)) as Record<string, unknown> | null;
    const fileBase64 = typeof raw?.file_base64 === 'string' ? raw.file_base64.trim() : '';
    /**
     * รายชื่อจากปุ่ม "หาผู้สมัครเพิ่ม" ของกล่องลอย (8 ธ.ค. 2569) — แถวเป็น JSON แทนไฟล์ แล้วเดินกติกาเดียวกับไฟล์ทุกข้อ
     * (สมัครซ้ำ 14 วัน · BU · ประกาศของกล่อง · PDPA · วิธีโทร) · คีย์ของแถว = `IMPORT_COLUMNS[].key`
     */
    const jsonRows = Array.isArray(raw?.rows) ? (raw!.rows as unknown[]) : null;
    if (!fileBase64 && !jsonRows) return sendError(res, 400, 'Bad request', 'ยังไม่ได้เลือกไฟล์');
    if (fileBase64.length > MAX_BASE64_CHARS) return sendError(res, 400, 'Bad request', 'ไฟล์ใหญ่เกินไป');
    const dryRun = raw?.dry_run === true;

    // ใบไม่ผูกใบขอ ⇒ คนล็อก BU ประทับแผนกตัวเอง (เห็นใบที่นำเข้าผ่าน department_code) — กติกาเดียวกับเพิ่มข้อมูลผู้สมัคร
    const entryDept = await staffEntryDepartment(req.user);
    if (!entryDept.ok) return sendError(res, 403, 'Forbidden', NO_DEPARTMENT_MESSAGE);
    // ผูกใบขอ = แผนกของใบขอ (18 พ.ย. 2569) · ทั้งไฟล์มักเป็นใบขอเดียว — ถามครั้งเดียวต่อใบ
    const deptByJob = new Map<string, Promise<string | null>>();
    const deptOf = (jobId: string | null) => {
      const k = jobId?.trim() ?? '';
      if (!deptByJob.has(k)) deptByJob.set(k, staffEntryDepartmentFor(k || null, entryDept.code));
      return deptByJob.get(k) as Promise<string | null>;
    };

    let rows: unknown[][];
    let rawRows: unknown[][];
    let fileKind: ImportFileKind = 'excel';
    if (jsonRows) {
      rows = importRowsFromJson(jsonRows);
      rawRows = rows;
    } else try {
      // Excel · Word · PDF (28 ต.ค. 2569) — ตารางหัวคอลัมน์ตามแบบฟอร์ม · รู้ชนิดจากเนื้อไฟล์
      ({ rows, raw: rawRows, kind: fileKind } = await readImportRows(
        Buffer.from(fileBase64, 'base64'),
        (cells) => mapImportHeader(cells).missing.length === 0,
        IMPORT_SHEET_NAME,
        IMPORT_COLUMNS.map((c) => c.header),
      ));
    } catch {
      return sendError(res, 400, 'Bad request', 'อ่านไฟล์ไม่ได้ — ใช้ไฟล์ Excel · Word · PDF ที่มีตารางหัวคอลัมน์ตามแบบฟอร์ม');
    }
    if (rows.length === 0 && fileKind !== 'excel') {
      return sendError(res, 400, 'Bad request', `ไม่เจอตารางในไฟล์ ${fileKind === 'pdf' ? 'PDF' : 'Word'} — ต้องมีตารางหัวคอลัมน์ตามแบบฟอร์ม (PDF ที่เป็นรูปสแกนอ่านไม่ได้)`);
    }
    const [header = [], ...data] = rows;
    const { index, missing } = mapImportHeader(header);
    if (missing.length > 0) {
      return sendError(res, 400, 'Bad request', `ไฟล์ไม่มีคอลัมน์: ${missing.join(', ')}`);
    }
    if (data.length > IMPORT_MAX_ROWS) {
      return sendError(res, 400, 'Bad request', `นำเข้าได้ครั้งละไม่เกิน ${IMPORT_MAX_ROWS} แถว`);
    }

    // นำเข้าตามกล่อง — ใบต้องอยู่ใน BU ตัวเอง (กติกาเดียวกับเพิ่มข้อมูลผู้สมัคร) และยังเปิดอยู่
    const jobId = text(raw?.job_id, 120);
    /**
     * ติ๊ก "ส่งให้ AI โทร" ไหม (เจ้าของเคาะ 24 พ.ย. 2569 "ไม่ติ๊กส่ง AI = AI ไม่โทร รอคนกด")
     * ไม่ติ๊ก ⇒ จด call_choice = 'manual' ในธุรกรรมเดียวกับการบันทึก — ตัวส่งอัตโนมัติรอบ 5 นาที (`applicationDispatchRetry`) ข้ามใบนี้
     * ติ๊ก + ผูกใบขอ ⇒ ส่งทันที (ข้างล่าง) · ติ๊ก + ไม่ผูกใบขอ ⇒ ปล่อยให้ตัวส่งอัตโนมัติส่งบททักทายตามเดิม
     */
    const wantAi = raw?.send_ai === true;
    const sendAi = Boolean(jobId) && wantAi;
    let job: { unit_name?: string | null } | null = null;
    if (jobId) {
      const scopedJobIds = await loadScopedJobIdSet(req.user);
      if (scopedJobIds && !scopedJobIds.has(jobId)) {
        return sendError(res, 403, 'Forbidden', 'ใบขอนี้อยู่นอกแผนกของคุณ');
      }
      job = (await getSiamrajUnitRequestById(jobId, { mode: 'all' })) as { unit_name?: string | null } | null;
      if (!job) return sendError(res, 404, 'Not found', 'ไม่เจอใบขอนี้ หรือใบปิดไปแล้ว');
    }

    /**
     * นำเข้าเข้ากล่องลอย (เจ้าของ 2 ธ.ค. 2569 Choice "เพิ่ม/นำเข้าผู้สมัครเข้ากล่อง") — กติกาเดียวกับเพิ่มผู้สมัครทีละคน
     * ใบอยู่กล่องไหน = posting_id ของประกาศล่าสุดของกล่อง · BU: ล็อก BU = BU ตัวเอง · ดูทุก BU = ต้องเลือกเอง (ห้ามเดา BU)
     * AI: นำเข้าไม่ผูกใบขอ = ไม่ส่งทันที (กติกาเดิม) · กล่องที่ตั้ง AI ไม่โทร ตัวส่งอัตโนมัติกรองจาก posting_id อยู่แล้ว
     */
    const standaloneKind = jobId ? null : parseStandaloneKind(raw?.standalone_kind);
    // BU = BU ของกล่อง · กล่องมีลิงก์หลาย BU ค่อยให้เลือก (11 ธ.ค. 2569 · `boxBuFor`)
    const { bu: boxBu, choices: boxBuChoices } = standaloneKind
      ? boxBuFor(await loadUserDepartmentScope(req.user), text(raw?.department_code, 20), await boxPostingBus({ query: (sql: string, params?: unknown[]) => dbQuery(sql, params) } as never, standaloneKind))
      : { bu: null, choices: [] as string[] };
    if (standaloneKind && boxBuChoices.length === 0) return sendError(res, 403, 'Forbidden', 'บัญชีนี้ยังไม่มี BU — ให้แอดมินตั้ง BU ก่อน');
    if (standaloneKind && !boxBu) return sendError(res, 400, 'Bad request', 'เลือก BU ของกล่องก่อน');
    // ยังไม่มีลิงก์ของกล่องใน BU นี้ = ตอนกดบันทึกสร้างที่เก็บชื่อให้เลย (11 ธ.ค. 2569) · ขั้นดูตัวอย่างห้ามเขียนฐาน
    const boxDb = { query: (sql: string, params?: unknown[]) => dbQuery(sql, params) } as never;
    const boxPosting = standaloneKind && boxBu
      ? dryRun
        ? await pickStandaloneEntryPosting(boxDb, standaloneKind, boxBu)
        : await ensureStandaloneEntryPosting(boxDb, standaloneKind, boxBu, { userId: req.user.sub ?? null, name: req.user.email || null })
      : null;
    if (standaloneKind && !dryRun && !boxPosting) return sendError(res, 400, 'Bad request', 'กล่องนี้ถูกปิดใช้แล้ว — เลือกกล่องอื่น');

    const shared = {
      responsible_name: text(raw?.responsible_name),
      channel_id: text(raw?.channel_id, 64),
      channel_label: text(raw?.channel_label),
      job_id: jobId,
      job_title: jobId ? text(raw?.job_title) : null,
      unit_name: jobId ? (text(raw?.unit_name) ?? text(job?.unit_name)) : null,
    };
    let plans: ImportRowPlan[] = planImportRows(data, index, shared, rawRows.slice(1));

    // เบอร์ที่สมัครเข้ามาภายใน 14 วัน — โชว์ในตัวอย่างว่าจะข้าม พร้อมวันที่นำเข้าได้
    const phones = [...new Set(plans.flatMap((p) => ('value' in p ? [p.value.phone] : [])))];
    const recent = await recentPhoneApplications((sql, params) => dbQuery(sql, params), phones);
    const blocked = new Map([...recent].map(([key, lastAt]) => [key, repeatImportReason(lastAt)]));

    // รายชื่อซ้ำ (เจ้าของ 4 ต.ค. 2569) — เบอร์ที่มีใบในระบบแล้ว (ทุกช่วงเวลา) + เบอร์ซ้ำในไฟล์ · คิดก่อนติดป้ายข้าม
    const existing = await existingApplicationsByPhone((sql, params) => dbQuery(sql, params), phones);
    const duplicates: ImportDuplicate[] = [];
    for (const p of plans) {
      if ('value' in p) {
        const key = toE164Thai(p.value.phone);
        const hit = key ? existing.get(key) : undefined;
        if (!hit) continue;
        const block = key ? blocked.get(key) : undefined;
        duplicates.push({
          row: p.row,
          name: p.value.full_name,
          phone: p.value.phone,
          lastAppliedAt: hit.lastAt.toISOString(),
          lastStatus: hit.status,
          lastJob: hit.job,
          applications: hit.count,
          skipped: Boolean(block),
          note: block ?? 'เคยสมัครแล้ว เกิน 14 วัน นำเข้าได้',
        });
      } else if (/^เบอร์ซ้ำกับแถว/.test(p.reason)) {
        duplicates.push({
          row: p.row,
          name: p.name,
          phone: p.phone,
          lastAppliedAt: null,
          lastStatus: null,
          lastJob: null,
          applications: 0,
          skipped: true,
          note: p.reason,
        });
      }
    }
    const duplicatesOut =
      duplicates.length > 0 ? { duplicates, duplicatesFileBase64: buildDuplicatesBase64(duplicates) } : { duplicates };
    plans = markBlockedPhones(plans, blocked, toE164Thai);

    if (dryRun) {
      const preview = toPreviewRows(plans);
      return res.status(200).json({
        dryRun: true,
        rows: preview,
        ready: preview.filter((r) => r.ok).length,
        skipped: preview.filter((r) => !r.ok).length,
        ...duplicatesOut,
        ...(sendAi && jobId ? { ai_block: await aiBlockOf(jobId) } : {}),
      });
    }

    // PDPA (148 · 15 ต.ค. 2569) — บันทึกจริงต้องยืนยันว่าผู้สมัครในไฟล์ยินยอมแล้ว (ตัวอย่างก่อนบันทึกไม่ต้อง)
    if (raw?.pdpa_consent !== true) return sendError(res, 400, 'Bad request', PDPA_CONSENT_REQUIRED_MESSAGE_STAFF);
    // ทุกใบต้องมีช่องทาง (เจ้าของ 28 ต.ค. 2569 Choice "บังคับทุกทางเข้า") — หน้าจอบังคับอยู่แล้ว ฝั่งนี้กันยิงตรง
    if (!shared.channel_label) return sendError(res, 400, 'Bad request', 'เลือกช่องทางการรับสมัครก่อน');

    // บันทึก — ทั้งไฟล์ในธุรกรรมเดียว · ล็อกเบอร์ทีละแถว **เรียงตามเบอร์** (คนนำเข้าพร้อมกันสองไฟล์ไม่ deadlock)
    // แล้วเช็คกติกาสมัครซ้ำอีกรอบ (มีคนสมัครเข้ามาระหว่างดูตัวอย่าง = ข้ามแถวนั้น)
    const staffName = req.user.email || null;
    const insertedIds: string[] = [];
    const insertedPhones = new Map<string, string>();
    const insertedValues = new Map<string, StaffApplicationValue>();
    /** แถวในไฟล์ → id ใบที่บันทึก (หน้าจอใช้แนบไฟล์ข้างชื่อ · 12 พ.ย. 2569) */
    const rowIds = new Map<number, string>();
    plans = await dbTransaction(async (client) => {
      const out = [...plans];
      const order = out
        .map((p, i) => ({ p, i }))
        .filter((x) => 'value' in x.p)
        .sort((a, b) => ('value' in a.p && 'value' in b.p ? a.p.value.phone.localeCompare(b.p.value.phone) : 0));
      for (const { p, i } of order) {
        if (!('value' in p)) continue;
        const hit = await lockAndFindRepeat(client, { phone: p.value.phone });
        if (hit) {
          out[i] = { row: p.row, ok: false, reason: repeatImportReason(hit.lastAt), name: p.value.full_name, phone: p.value.phone };
          continue;
        }
        const { rows: ins } = await client.query<{ id: string }>(
          `insert into ${tbl} (${STAFF_INSERT_COLUMNS}) values (${STAFF_INSERT_VALUES}) returning id`,
          staffInsertParams(p.value, staffName, await deptOf(p.value.job_id)),
        );
        if (ins[0]?.id && boxPosting) {
          // ใบอยู่กล่องไหน = posting_id · BU = BU ของประกาศกล่อง (ตัวเดียวกับเพิ่มทีละคน · job-applications.ts)
          await client.query(
            `update ${tbl} as a
                set posting_id = $2, department_code = coalesce(nullif(btrim($3), ''), a.department_code),
                    position_interest = coalesce(nullif(btrim(a.position_interest), ''), $4), updated_at = now()
              where a.id = $1`,
            [ins[0].id, boxPosting.id, boxPosting.department_code, boxPosting.label],
          );
        }
        if (ins[0]?.id && !wantAi) {
          await client.query(
            `update ${tbl} set call_choice = 'manual', call_choice_at = now(), call_choice_by_name = $2 where id = $1`,
            [ins[0].id, staffName],
          );
        }
        if (ins[0]?.id) {
          insertedIds.push(ins[0].id);
          insertedPhones.set(ins[0].id, p.value.phone);
          insertedValues.set(ins[0].id, p.value);
          rowIds.set(p.row, ins[0].id);
        }
      }
      return out;
    });

    await recordApplicationConsent(insertedIds, 'import', staffName);

    // จดใบที่ซ้ำกับ iRecruit ภายใน 14 วัน (143 · 12 ต.ค. 2569) — ป้าย "ซ้ำ iRecruit" บนแท็บผู้สมัคร
    // อ่าน iRecruit ไม่ได้ = ไม่มีป้าย (ไม่ทำให้การนำเข้าล้ม) · นำเข้าตามกล่อง: ใบซ้ำไม่ส่ง AI (ให้คนเลือก เหมือนตัวส่งอัตโนมัติ)
    let irecruitDupIds = new Set<string>();
    try {
      const split = await splitIrecruitDuplicates(
        insertedIds.map((id) => ({ id, phone: insertedPhones.get(id) ?? null, created_at: new Date() })),
      );
      irecruitDupIds = new Set(split.dups.map((d) => d.app.id));
    } catch (e) {
      logError('job-applications-import irecruit dup check failed', e, { count: insertedIds.length });
    }

    // ส่ง AI โทรเลย (นำเข้าตามกล่อง) — เส้นเดียวกับปุ่มส่ง AI (`enqueueLumosInterviewForApplications` · push ทันที)
    // ล้ม = ใบยังอยู่ครบ บอกให้กดส่งเองจากแท็บผู้สมัคร (ห้ามทำให้การนำเข้าที่บันทึกแล้วดูเหมือนล้ม)
    let ai: ImportAiResult | undefined;
    if (sendAi && jobId && insertedIds.length > 0) {
      const dupSkipped = insertedIds
        .filter((id) => irecruitDupIds.has(id))
        .map((id) => ({ name: insertedValues.get(id)?.full_name ?? '', reason: IRECRUIT_DUP_AI_REASON }));
      const toSend = insertedIds
        .filter((id) => !irecruitDupIds.has(id))
        .map((id) => {
          const v = insertedValues.get(id)!;
          return {
            id,
            full_name: v.full_name,
            phone: v.phone,
            job_id: jobId,
            job_title: v.job_title,
            unit_name: v.unit_name,
            position_interest: v.position_interest,
            age: v.age,
            created_by_name: staffName,
          };
        });
      // ส่ง AI เป็นก้อน = เว้นช่องเวลาโทรแบบปุ่มส่ง AI (QA 12 ธ.ค. 2569 ข้อ 15 · เดิมยิงหมดทันที)
      try {
        const outcome =
          toSend.length > 0
            ? await enqueueLumosInterviewForApplications(jobId, toSend, { autoPush: true, pace: true })
            : { queued: 0, duplicated: [], skipped: [] };
        ai = {
          queued: outcome.queued,
          skipped: [...outcome.skipped.map((s) => ({ name: s.name, reason: s.reason })), ...dupSkipped],
        };
      } catch (e) {
        logError('job-applications-import send ai failed', e, { jobId, count: toSend.length });
        ai = { queued: 0, skipped: dupSkipped, error: AI_FAILED_MESSAGE };
      }
    }

    const result = toPreviewRows(plans).map((r) => (r.ok && rowIds.has(r.row) ? { ...r, id: rowIds.get(r.row) } : r));
    await auditFromAuthed(req, {
      action: 'job_application.import',
      entityType: 'job_application',
      entityId: 'bulk',
      after: {
        inserted: insertedIds.length,
        skipped: result.filter((r) => !r.ok).length,
        ...(jobId ? { job_id: jobId } : {}),
        ...(standaloneKind ? { standalone_kind: standaloneKind } : {}),
        ...(jsonRows ? { source: 'box_search' } : {}),
        ...(ai ? { ai_queued: ai.queued, ai_skipped: ai.skipped.length } : {}),
      },
    });
    return res.status(200).json({
      dryRun: false,
      rows: result,
      inserted: insertedIds.length,
      skipped: result.filter((r) => !r.ok).length,
      ...duplicatesOut,
      ...(ai ? { ai } : {}),
    });
  } catch (e) {
    return handleApiError(res, e, 'job-applications-import');
  }
}

export default withRbac(handler, 'job-applications');

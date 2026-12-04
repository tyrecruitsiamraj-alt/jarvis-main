/**
 * ═══ ใบฉุกเฉินขั้น 2: ผูกกับใบขอจริงเมื่อ ERP ออกเลข (เจ้าของ 4 ธ.ค. 2569 Choice "ผูกให้อัตโนมัติ" · migration 208) ═══
 *
 * เกณฑ์ใบจริงที่ตรง (`linkCandidatesOf` · ตรรกะล้วน มีเทสต์):
 *   ใบขอจริงที่ยังเปิด (`siamraj-sql:`) · รหัสไซต์เดียวกัน · ออกไม่ก่อนวันคีย์ 1 วัน · ตำแหน่ง ERP (งาน 1 + งาน 2) อยู่ในตำแหน่งที่คีย์
 *   ใบจริงที่ผูกกับใบฉุกเฉินอื่นไปแล้ว = ไม่นับ
 * - ตรงใบเดียว = ผูกเอง · ตรงหลายใบ = เก็บรายการไว้ (`link_candidates`) ให้คนกดเลือกในหน้าจับคู่ — ไม่เดา
 *
 * ผูกแล้วย้ายของฝั่ง Jarvis ไปใบจริง (`MOVES`) ในธุรกรรมเดียว · จด id ที่ย้ายไว้ใน `link_result` (ถอยได้)
 * 🔴 ไม่ย้าย: คิว/แผนของ Lumos (ระบบนอกถือเลขเดิม · ผลกลับมาที่ใบสมัครด้วย id อยู่แล้ว) · คำขอโพสต์/คอมเมนต์ของ So Scraping
 *    (ตารางที่ระบบอื่นอ่าน) — ใบสมัครที่งอกจากทางพวกนี้ภายหลังตัวไล่รอบถัดไปย้ายตามให้ (`relinkLateRows`)
 * 🔴 เปิดใบฉุกเฉินที่ผูกแล้วด้วย id เดิม = ได้ใบจริง (`getSiamrajUnitRequestById`) — ลิงก์/คิวเก่ายังเปิดได้
 * ทุกธุรกรรมตั้ง lock_timeout สั้น (ตารางพวกนี้หน้าเว็บ/ตัวส่ง AI ใช้ตลอด)
 */
import { dbQuery, dbTransaction } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { logError, logInfo } from './logger.js';
import { isProductionRuntime } from './runtime.js';

const TABLE = tableInAppSchema('emergency_requests');
const PRE = 'siamraj-pre:';
const SQL_PREFIX = 'siamraj-sql:';

export type RealJobLite = {
  id: string;
  request_no?: string | null;
  site_code?: string | null;
  request_date?: string | null;
  job_description_code_1?: string | null;
  job_description_code_2?: string | null;
  unit_name?: string | null;
  status?: string | null;
};

export type LinkCandidate = { id: string; request_no: string; role: string; request_date: string | null };

const squash = (s: string | null | undefined) => String(s ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();

/** ตำแหน่งที่คีย์ตรงกับงานของใบ ERP ไหม — งาน 1 ต้องอยู่ในคำที่คีย์ · งาน 2 ถ้ามีก็ต้องอยู่ด้วย (ERP เก็บ "ขับรถ" + "ส่วนกลาง") */
export function positionMatches(typed: string, job1: string | null | undefined, job2: string | null | undefined): boolean {
  const t = squash(typed);
  const a = squash(job1);
  const b = squash(job2);
  if (!t || !a) return false;
  return t.includes(a) && (!b || t.includes(b));
}

const dayBefore = (ymd: string): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/** ใบจริงที่ตรงกับใบฉุกเฉินนี้ (ตรรกะล้วน) — `createdYmd` = วันคีย์ (ไทย) · `takenIds` = ใบจริงที่ผูกกับใบฉุกเฉินอื่นแล้ว */
export function linkCandidatesOf(
  emg: { site_code: string; position: string; createdYmd: string },
  realJobs: RealJobLite[],
  takenIds: ReadonlySet<string> = new Set(),
): LinkCandidate[] {
  const site = emg.site_code.trim().toUpperCase();
  const from = dayBefore(emg.createdYmd);
  return realJobs
    .filter((j) => j.id.startsWith(SQL_PREFIX) && !takenIds.has(j.id))
    .filter((j) => (j.status ?? 'open') !== 'closed')
    .filter((j) => (j.site_code ?? '').trim().toUpperCase() === site)
    .filter((j) => !j.request_date || j.request_date >= from)
    .filter((j) => positionMatches(emg.position, j.job_description_code_1, j.job_description_code_2))
    .map((j) => ({
      id: j.id,
      request_no: (j.request_no ?? j.id.slice(SQL_PREFIX.length)).trim(),
      role: [j.job_description_code_1, j.job_description_code_2].filter(Boolean).join(' '),
      request_date: j.request_date ?? null,
    }));
}

/**
 * ตารางที่ย้ายตอนผูก — `keep` = คอลัมน์ที่ห้ามซ้ำร่วมกับ job_id (มีแถวของใบจริงอยู่แล้ว = ไม่ย้ายแถวนั้น ใบจริงชนะ)
 * `reqNo` = ตารางที่จดเลขใบเปล่าคู่กับ job_id ด้วย
 */
const MOVES: Array<{ table: string; idCol: string; keep?: string[]; reqNo?: boolean }> = [
  { table: 'public_job_applications', idCol: 'id' },
  { table: 'application_contact_logs', idCol: 'id' },
  { table: 'candidate_call_holds', idCol: 'id', reqNo: true },
  { table: 'candidate_proposals', idCol: 'id', keep: ['source', 'candidate_ref'], reqNo: true },
  { table: 'selection_progress', idCol: 'phone_e164', keep: ['phone_e164'] },
  { table: 'recruit_postings', idCol: 'id' },
  { table: 'job_post_images', idCol: 'id' },
  { table: 'document_invitations', idCol: 'id' },
  { table: 'document_packets', idCol: 'id' },
  { table: 'job_public_releases', idCol: 'job_id', keep: [] },
  { table: 'job_release_skips', idCol: 'job_id', keep: [] },
];

/** ของที่บันทึกฝั่งเรา คีย์ด้วยเลขใบ (ใบพรี = id เต็ม · ใบจริง = เลขเปล่า) — ย้ายเมื่อใบจริงยังไม่มีของตัวเอง */
const NOTE_TABLES = ['siamraj_unit_assignments', 'siamraj_unit_notes', 'siamraj_unit_work_status'];

type Client = { query: <T = unknown>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }> };

async function moveRows(client: Client, fromId: string, toId: string, toNo: string): Promise<Record<string, string[]>> {
  const moved: Record<string, string[]> = {};
  for (const m of MOVES) {
    const t = tableInAppSchema(m.table);
    const guard = m.keep
      ? `and not exists (select 1 from ${t} u where u.job_id = $2${m.keep.map((c) => ` and u.${c} is not distinct from x.${c}`).join('')})`
      : '';
    const setNo = m.reqNo ? `, request_no = case when nullif(btrim(x.request_no), '') is null then x.request_no else $3 end` : '';
    const { rows } = await client.query<{ k: string }>(
      `update ${t} x set job_id = $2${setNo} where x.job_id = $1 ${guard} returning x.${m.idCol}::text as k`,
      m.reqNo ? [fromId, toId, toNo] : [fromId, toId],
    );
    if (rows.length) moved[m.table] = rows.map((r) => r.k);
  }
  for (const nt of NOTE_TABLES) {
    const t = tableInAppSchema(nt);
    const { rows } = await client.query<{ k: string }>(
      `update ${t} set request_no = $2 where request_no = $1 and not exists (select 1 from ${t} u where u.request_no = $2) returning request_no as k`,
      [fromId, toNo],
    );
    if (rows.length) moved[nt] = rows.map((r) => r.k);
  }
  return moved;
}

const mergeMoved = (a: Record<string, string[]>, b: Record<string, string[]>) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = [...(out[k] ?? []), ...v];
  return out;
};

/**
 * ผูกใบฉุกเฉินกับใบจริง + ย้ายของ (ธุรกรรมเดียว) — ใบต้องยังเปิด · ใบจริงต้องยังไม่ถูกผูก
 * คืน null = ผูกไม่ได้ (ใบไม่เปิดแล้ว/ถูกผูกไปแล้ว)
 */
export async function linkEmergencyRequest(
  no: string,
  target: LinkCandidate,
  by: string,
): Promise<{ moved: Record<string, string[]> } | null> {
  return dbTransaction(async (client) => {
    await client.query(`set local lock_timeout = '3s'`);
    await client.query(`set local statement_timeout = '20s'`);
    const { rows } = await client.query<{ request_no: string }>(
      `select request_no from ${TABLE} where request_no = $1 and status = 'open' for update`,
      [no],
    );
    if (!rows[0]) return null;
    const taken = await client.query(`select 1 from ${TABLE} where linked_job_id = $1`, [target.id]);
    if (taken.rows.length) return null;
    const moved = await moveRows(client as Client, `${PRE}${no}`, target.id, target.request_no);
    await client.query(
      `update ${TABLE} set status = 'linked', linked_job_id = $2, linked_at = now(), linked_by = $3, link_candidates = null,
              link_result = $4::jsonb, updated_at = now()
        where request_no = $1`,
      [no, target.id, by, JSON.stringify({ target, moved })],
    );
    return { moved };
  });
}

type EmgRow = { request_no: string; site_code: string; position: string; created_at: Date | string; status: string; linked_job_id: string | null; link_result: { moved?: Record<string, string[]> } | null };

const bkkYmd = (v: Date | string) => new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

/** ของที่งอกใต้เลขใบฉุกเฉินหลังผูกแล้ว (ใบสมัครจากคอมเมนต์ ผลจาก Lumos ฯลฯ) — ย้ายตามรอบละครั้ง · ผูกเกิน 30 วันเลิกไล่ */
async function relinkLateRows(): Promise<number> {
  const { rows } = await dbQuery<EmgRow>(
    `select * from ${TABLE} where status = 'linked' and linked_at > now() - interval '30 days'`,
  );
  let n = 0;
  for (const r of rows) {
    if (!r.linked_job_id) continue;
    const toNo = r.linked_job_id.slice(SQL_PREFIX.length);
    const moved = await dbTransaction(async (client) => {
      await client.query(`set local lock_timeout = '3s'`);
      await client.query(`set local statement_timeout = '20s'`);
      return moveRows(client as Client, `${PRE}${r.request_no}`, r.linked_job_id as string, toNo);
    });
    const count = Object.values(moved).reduce((s, v) => s + v.length, 0);
    if (count) {
      n += count;
      const prev = r.link_result ?? {};
      await dbQuery(`update ${TABLE} set link_result = $2::jsonb where request_no = $1`, [
        r.request_no,
        JSON.stringify({ ...prev, moved: mergeMoved(prev.moved ?? {}, moved) }),
      ]);
    }
  }
  return n;
}

/**
 * หนึ่งรอบ: ใบฉุกเฉินที่ยังเปิด → หาใบจริงที่ตรง → ใบเดียว = ผูก · หลายใบ = จดรายการให้คนเลือก · ไม่มี = ล้างรายการ
 * `loadRealJobs` = ใบขอจริงที่ยังเปิด (feed เดียวกับกล่องงาน) · อ่านไม่ได้ = ไม่ทำอะไรรอบนี้ (ห้ามตีความว่าไม่มีใบ)
 */
export async function runEmergencyLinkOnce(loadRealJobs: () => Promise<RealJobLite[]>): Promise<{ open: number; linked: number; ambiguous: number; late: number }> {
  const out = { open: 0, linked: 0, ambiguous: 0, late: 0 };
  const { rows } = await dbQuery<EmgRow>(`select * from ${TABLE} where status in ('open', 'linked')`);
  const open = rows.filter((r) => r.status === 'open');
  out.open = open.length;
  if (open.length) {
    const real = await loadRealJobs();
    if (real.length === 0) return out;
    const taken = new Set(rows.map((r) => r.linked_job_id).filter((x): x is string => Boolean(x)));
    for (const r of open) {
      const cands = linkCandidatesOf({ site_code: r.site_code, position: r.position, createdYmd: bkkYmd(r.created_at) }, real, taken);
      if (cands.length === 1) {
        const done = await linkEmergencyRequest(r.request_no, cands[0], 'ระบบ').catch((e: unknown) => {
          logError('emergency.link', e);
          return null;
        });
        if (done) {
          out.linked++;
          taken.add(cands[0].id);
          logInfo('emergency.linked', { no: r.request_no, to: cands[0].id, moved: Object.fromEntries(Object.entries(done.moved).map(([k, v]) => [k, v.length])) });
        }
      } else {
        if (cands.length > 1) out.ambiguous++;
        await dbQuery(`update ${TABLE} set link_candidates = $2::jsonb where request_no = $1 and status = 'open'`, [
          r.request_no,
          cands.length > 1 ? JSON.stringify(cands) : null,
        ]);
      }
    }
  }
  out.late = await relinkLateRows();
  return out;
}

const EVERY_MS = 10 * 60_000;
let running = false;
let stopped = false;

export function isEmergencyLinkEnabled(production = isProductionRuntime()): boolean {
  if ((process.env.EMERGENCY_LINK_ENABLED || '').trim().toLowerCase() === 'false') return false;
  return production;
}

/** ทุก 10 นาที บนเซิร์ฟเวอร์จริง · ปิดด้วย EMERGENCY_LINK_ENABLED=false */
export function startEmergencyLinkWorker(loadRealJobs: () => Promise<RealJobLite[]>): boolean {
  if (!isEmergencyLinkEnabled()) return false;
  if (running) return true;
  running = true;
  stopped = false;
  void (async () => {
    while (!stopped) {
      try {
        const r = await runEmergencyLinkOnce(loadRealJobs);
        if (r.linked || r.ambiguous || r.late) logInfo('emergency.link.run', r);
      } catch (e) {
        logError('emergency.link.run', e);
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, EVERY_MS);
        t.unref?.();
      });
    }
    running = false;
  })();
  return true;
}

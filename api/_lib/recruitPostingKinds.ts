/**
 * ═══ ประเภทกล่องลอย — master ที่แก้จากหน้า "ตั้งค่าบอร์ด" (เจ้าของสั่ง 14 ต.ค. 2569) ═══
 * ตาราง `recruit_posting_kinds` (144) · ยังไม่ migrate = ใช้ชุดเดิมในโค้ด (`STANDALONE_POSTING_KINDS`) อ่านอย่างเดียว
 * ปิดใช้งานแทนการลบ (ประกาศเก่าอ้างรหัสอยู่) · รหัสสร้างเองตอนเพิ่ม ห้ามเปลี่ยน · แก้ได้แค่ชื่อ/เปิด-ปิด
 */
import { randomBytes } from 'node:crypto';
import { dbQuery, isPgUndefinedTable } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { STANDALONE_POSTING_KINDS, type RecruitPostingKind } from '../../src/lib/recruitPostings.js';
import { cleanBoxQuestions, type BoxQuestion } from '../../src/lib/boxForm.js';

const kindsTable = tableInAppSchema('recruit_posting_kinds');
/** ยังไม่รัน migration (ไม่มีตาราง/คอลัมน์) */
const isUndefinedTableOrColumn = (e: unknown): boolean => {
  const code = typeof e === 'object' && e !== null && 'code' in e ? (e as { code: string }).code : '';
  return code === '42P01' || code === '42703';
};
const MAX_LABEL = 80;

type KindRow = { code: string; label: string; sort_order: number; is_active: boolean; form_questions?: unknown; no_ai_call?: boolean | null };

const map = (r: KindRow): RecruitPostingKind => ({
  code: r.code,
  label: r.label,
  sortOrder: Number(r.sort_order) || 0,
  isActive: !!r.is_active,
  questions: cleanBoxQuestions(r.form_questions),
  noAiCall: r.no_ai_call === true,
});
/** คอลัมน์ฟอร์มกล่อง (203) — ยังไม่รัน = อ่านแบบเดิม */
const COLS = 'code, label, sort_order, is_active, form_questions, no_ai_call';
const COLS_OLD = 'code, label, sort_order, is_active';

const FALLBACK: RecruitPostingKind[] = STANDALONE_POSTING_KINDS.map((k, i) => ({
  code: k.code,
  label: k.label,
  sortOrder: (i + 1) * 10,
  isActive: true,
}));

function cleanLabel(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s) throw new Error('ต้องระบุชื่อประเภทกล่อง');
  return s.slice(0, MAX_LABEL);
}

export async function listRecruitPostingKinds(opts: { includeInactive?: boolean } = {}): Promise<RecruitPostingKind[]> {
  try {
    const sql = (cols: string) => `select ${cols} from ${kindsTable}
        ${opts.includeInactive ? '' : 'where is_active = true'}
        order by sort_order, created_at`;
    const { rows } = await dbQuery<KindRow>(sql(COLS)).catch((e: unknown) => {
      if (isUndefinedTableOrColumn(e) && !isPgUndefinedTable(e)) return dbQuery<KindRow>(sql(COLS_OLD));
      throw e;
    });
    return rows.map(map);
  } catch (e) {
    if (isPgUndefinedTable(e)) return FALLBACK;
    throw e;
  }
}

/** ฟอร์มของกล่องที่ประกาศนี้อยู่ (ประกาศลอยเท่านั้น) · ไม่มีกล่อง/อ่านไม่ได้ = null (ฟอร์มมาตรฐาน · ส่ง AI ตามเดิม) */
export async function boxFormOfPosting(postingId: string | null | undefined): Promise<{ questions: BoxQuestion[]; noAiCall: boolean } | null> {
  if (!postingId) return null;
  try {
    const { rows } = await dbQuery<{ form_questions: unknown; no_ai_call: boolean | null }>(
      `select k.form_questions, k.no_ai_call from ${tableInAppSchema('recruit_postings')} p
         join ${kindsTable} k on k.code = p.standalone_kind
        where p.id = $1 and p.job_id is null`,
      [postingId],
    );
    if (!rows[0]) return null;
    return { questions: cleanBoxQuestions(rows[0].form_questions), noAiCall: rows[0].no_ai_call === true };
  } catch (e) {
    if (isUndefinedTableOrColumn(e)) return null;
    throw e;
  }
}

/** รหัสนี้เป็นประเภทที่เปิดใช้อยู่ไหม — ใช้ตอนสร้างประกาศลอย */
export async function isActivePostingKind(code: unknown): Promise<boolean> {
  if (typeof code !== 'string' || !code.trim()) return false;
  const kinds = await listRecruitPostingKinds();
  return kinds.some((k) => k.code === code.trim());
}

export async function createRecruitPostingKind(input: { label: unknown }, actor: string | null): Promise<RecruitPostingKind> {
  const label = cleanLabel(input.label);
  const existing = await listRecruitPostingKinds({ includeInactive: true });
  if (existing.some((k) => k.label === label)) throw new Error(`มีประเภทกล่องชื่อ "${label}" อยู่แล้ว`);
  const code = `k_${randomBytes(4).toString('hex')}`;
  const sort = existing.reduce((m, k) => Math.max(m, k.sortOrder), 0) + 10;
  const { rows } = await dbQuery<KindRow>(
    `insert into ${kindsTable} (code, label, sort_order, updated_by_name) values ($1, $2, $3, $4)
     returning ${COLS_OLD}`,
    [code, label, sort, actor],
  );
  return map(rows[0]);
}

export async function updateRecruitPostingKind(
  code: string,
  patch: { label?: unknown; isActive?: unknown; questions?: unknown; noAiCall?: unknown },
  actor: string | null,
): Promise<RecruitPostingKind | null> {
  const sets: string[] = [];
  const params: unknown[] = [code];
  if (patch.label !== undefined) {
    const label = cleanLabel(patch.label);
    const existing = await listRecruitPostingKinds({ includeInactive: true });
    if (existing.some((k) => k.label === label && k.code !== code)) throw new Error(`มีประเภทกล่องชื่อ "${label}" อยู่แล้ว`);
    params.push(label);
    sets.push(`label = $${params.length}`);
  }
  if (typeof patch.isActive === 'boolean') {
    params.push(patch.isActive);
    sets.push(`is_active = $${params.length}`);
  }
  // ฟอร์มของกล่อง (203 · 30 พ.ย. 2569) — ส่งมาทั้งชุด แทนที่ทั้งชุด
  if (patch.questions !== undefined) {
    params.push(JSON.stringify(cleanBoxQuestions(patch.questions)));
    sets.push(`form_questions = $${params.length}::jsonb`);
  }
  if (typeof patch.noAiCall === 'boolean') {
    params.push(patch.noAiCall);
    sets.push(`no_ai_call = $${params.length}`);
  }
  if (sets.length === 0) throw new Error('ไม่มีอะไรให้แก้');
  params.push(actor);
  const { rows } = await dbQuery<KindRow>(
    `update ${kindsTable} set ${sets.join(', ')}, updated_at = now(), updated_by_name = $${params.length}
      where code = $1 returning ${patch.questions !== undefined || patch.noAiCall !== undefined ? COLS : COLS_OLD}`,
    params,
  );
  return rows[0] ? map(rows[0]) : null;
}

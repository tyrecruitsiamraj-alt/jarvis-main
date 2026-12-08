/**
 * ═══ กล่องลอยในฐานะ "ใบงาน" (8 ธ.ค. 2569) ═══
 *
 * การ์ดกล่องลอยใช้คีย์ `standalone:<kind>` แทนเลขใบขอ — Autopost (`matching-job-postings`) และหาผู้สมัครเพิ่ม
 * (`matching-recruit-lane`) อ่านกล่องผ่านไฟล์นี้ที่เดียว
 * - สิทธิ์ = มีประกาศที่เปิดอยู่ของกล่องนั้นใน BU ที่ผู้ใช้เห็น (`viewerBuSet`)
 * - ใบงานแทน = ประกาศล่าสุดที่เปิดอยู่ของกล่อง (ชื่อกล่อง + หัวประกาศ + สถานที่) ในรูปช่องเดียวกับใบขอ ERP
 *   ที่ตัวค้นอ่าน (`staff_title_name` · `job_description_code_1` · `location_address`) · ไม่มีเลขใบขอ
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { viewerBuSet } from './homeBuSql.js';
import { parseStandaloneKind } from './standaloneEntryPosting.js';

const POSTINGS = tableInAppSchema('recruit_postings');
const KINDS = tableInAppSchema('recruit_posting_kinds');

export const BOX_PREFIX = 'standalone:';

/** `standalone:<kind>` → kind · ไม่ใช่คีย์กล่อง = null */
export const boxKindOf = (jobId: string): string | null =>
  jobId.startsWith(BOX_PREFIX) ? parseStandaloneKind(jobId.slice(BOX_PREFIX.length)) : null;

type Viewer = Parameters<typeof viewerBuSet>[0];

/** กล่องนี้มีประกาศเปิดอยู่ใน BU ที่ผู้ใช้เห็นไหม */
export async function boxInScope(user: Viewer, kind: string): Promise<boolean> {
  const buSet = await viewerBuSet(user);
  const { rows } = await dbQuery<{ ok: number }>(
    `select 1 as ok from ${POSTINGS}
      where job_id is null and standalone_kind = $1 and status = 'open'
        and ($2::text[] is null or upper(btrim(department_code)) = any($2::text[])) limit 1`,
    [kind, buSet],
  );
  return rows.length > 0;
}

export type BoxJob = Record<string, unknown> & {
  id: string;
  request_no: null;
  staff_title_name: string;
  job_description_code_1: string | null;
  location_address: string | null;
  department_code: string | null;
  standalone_kind: string;
  box_label: string;
};

/** ใบงานแทนของกล่อง (ประกาศล่าสุดที่เปิดอยู่ใน BU ที่เห็น) · ไม่มีประกาศเปิด = null */
export async function loadBoxJob(user: Viewer, kind: string): Promise<BoxJob | null> {
  const buSet = await viewerBuSet(user);
  const { rows } = await dbQuery<{
    label: string | null;
    title: string | null;
    location_text: string | null;
    province: string | null;
    department_code: string | null;
  }>(
    `select coalesce(k.label, p.standalone_kind) as label, p.title, p.location_text, p.province, p.department_code
       from ${POSTINGS} p left join ${KINDS} k on k.code = p.standalone_kind
      where p.job_id is null and p.standalone_kind = $1 and p.status = 'open'
        and ($2::text[] is null or upper(btrim(p.department_code)) = any($2::text[]))
      order by p.created_at desc limit 1`,
    [kind, buSet],
  );
  const r = rows[0];
  if (!r) return null;
  const label = (r.label ?? kind).trim();
  const title = r.title?.trim() || null;
  const place = [r.location_text?.trim(), r.province?.trim()].filter(Boolean).join(' ') || null;
  return {
    id: `${BOX_PREFIX}${kind}`,
    request_no: null,
    staff_title_name: label,
    job_description_code_1: title && title !== label ? title : null,
    location_address: place,
    department_code: r.department_code?.trim().toUpperCase() || null,
    standalone_kind: kind,
    box_label: label,
  };
}

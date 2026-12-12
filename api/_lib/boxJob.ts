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

/**
 * BU ที่กล่องนี้มีประกาศเปิดอยู่ และผู้ใช้เห็น (เรียงตามตัวอักษร) — ใช้ตัดสินว่าต้องให้คนเลือก BU ก่อนสั่ง Scrap ไหม
 * (QA 12 ธ.ค. 2569 ข้อ 11 · กติกา 24 พ.ย. 2569 "ค่าที่ตัดสินว่าข้อมูลเป็นของ BU ไหน ห้ามเลือกให้เอง")
 */
export async function boxOpenBus(user: Viewer, kind: string): Promise<string[]> {
  const buSet = await viewerBuSet(user);
  const { rows } = await dbQuery<{ bu: string }>(
    `select distinct upper(btrim(department_code)) as bu from ${POSTINGS}
      where job_id is null and standalone_kind = $1 and status = 'open' and coalesce(btrim(department_code), '') <> ''
        and ($2::text[] is null or upper(btrim(department_code)) = any($2::text[]))
      order by 1`,
    [kind, buSet],
  );
  return rows.map((r) => r.bu);
}

/** เลขกล่อง `BOX-<BU>-<ประเภท>` อยู่ใน BU ที่ผู้ใช้เห็นไหม (ใบสั่ง Scrap เก่าของกล่อง ยกเลิก/สั่งเริ่มได้แม้ประกาศปิดไปแล้ว) */
export async function boxRequestNoInScope(user: Viewer, bu: string): Promise<boolean> {
  const buSet = await viewerBuSet(user);
  return buSet === null || buSet.includes(bu.trim().toUpperCase());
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
  /** ประกาศที่ใช้เป็นใบงานแทน · จังหวัด · รายละเอียด — ตัวสั่ง Scrap ใช้ร่างคำค้น (9 ธ.ค. 2569) */
  posting_id: string;
  province: string | null;
  detail: string | null;
};

/** ใบงานแทนของกล่อง (ประกาศล่าสุดที่เปิดอยู่ใน BU ที่เห็น · ระบุ `bu` = เฉพาะ BU นั้น) · ไม่มีประกาศเปิด = null */
export async function loadBoxJob(user: Viewer, kind: string, bu: string | null = null): Promise<BoxJob | null> {
  const buSet = await viewerBuSet(user);
  const { rows } = await dbQuery<{
    id: string;
    label: string | null;
    title: string | null;
    detail: string | null;
    location_text: string | null;
    province: string | null;
    department_code: string | null;
  }>(
    `select p.id::text as id, coalesce(k.label, p.standalone_kind) as label, p.title, p.detail, p.location_text, p.province, p.department_code
       from ${POSTINGS} p left join ${KINDS} k on k.code = p.standalone_kind
      where p.job_id is null and p.standalone_kind = $1 and p.status = 'open'
        and ($2::text[] is null or upper(btrim(p.department_code)) = any($2::text[]))
        and ($3::text is null or upper(btrim(p.department_code)) = $3)
      -- ประกาศเปิดล่าสุดที่มีจังหวัดหรือที่ทำงานก่อน (9 ธ.ค. 2569 · 37/50 ประกาศกล่องมีแค่ที่ทำงาน ไม่มีจังหวัด) — กติกาเดียวกับจอ boxScrapPlaceOf
      order by (coalesce(btrim(p.province), '') <> '' or coalesce(btrim(p.location_text), '') <> '') desc, p.created_at desc limit 1`,
    [kind, buSet, bu ? bu.trim().toUpperCase() : null],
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
    posting_id: r.id,
    province: r.province?.trim() || null,
    detail: r.detail?.trim() || null,
  };
}

/**
 * ใบสั่ง Scrap ของกล่อง (เจ้าของ 8 ธ.ค. 2569 "ใช้เลขกล่องแทนเลขใบขอ") — ตำแหน่ง/จังหวัด/รายละเอียดมาจากประกาศของกล่องเสมอ
 * (ไม่เชื่อค่าที่จอส่งมา) · จากจอรับแค่บัญชีที่ค้น จำนวนคน และเครื่อง · จำนวนคน = จำนวนที่สั่ง (กล่องไม่มีจำนวนในใบขอ)
 * ช่องเดียวกับ `soScrapSnapshot` ของใบขอ So Scraping อ่านได้เหมือนกัน (ไม่ต้องแก้ฝั่งนั้น)
 */
export function boxScrapSnapshot(box: BoxJob, fromScreen: Record<string, unknown> | null): Record<string, unknown> {
  const target = typeof fromScreen?.scrape_target === 'number' && fromScreen.scrape_target > 0 ? Math.floor(fromScreen.scrape_target) : null;
  const out: Record<string, unknown> = {
    position: box.box_label,
    location: box.province ?? box.location_address ?? '',
    ...(target ? { qty: target, scrape_target: target } : {}),
  };
  const description = [box.job_description_code_1, box.detail].filter(Boolean).join('\n');
  if (description) out.job_description = description;
  if (Array.isArray(fromScreen?.scrape_connector_ids)) {
    const ids = fromScreen.scrape_connector_ids.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
    if (ids.length) out.scrape_connector_ids = ids;
  }
  if (typeof fromScreen?.scrape_worker === 'string' && fromScreen.scrape_worker.trim()) out.scrape_worker = fromScreen.scrape_worker.trim();
  return out;
}

/**
 * ═══ เพิ่มผู้สมัครเข้ากล่องลอย (เจ้าของ 3 ธ.ค. 2569 "ตรงหน้าเพิ่มชื่อสมัคร เพิ่มตำแหน่งเป็น ขับรถนายไทย / ขับรถนายต่างชาติ / ขับรถส่วนกลาง / Valet-Parking ฯลฯ กล่องลอย") ═══
 * ใบสมัครอยู่กล่องลอยไหนตัดสินจาก `posting_id` → ประกาศที่ไม่ผูกใบขอ (`standalone_kind`) — ชุดเดียวกับใบจากลิงก์
 * ⇒ คีย์เองแล้วเลือกกล่อง = ผูกประกาศล่าสุดของกล่องนั้น · BU ของใบ = BU ของประกาศ (คนเลือกกล่องเอง ไม่เดาให้)
 * คนที่ล็อก BU = ใช้ได้แค่ประกาศของ BU ตัวเอง (ไม่งั้นบันทึกแล้วมองไม่เห็นใบตัวเอง)
 * กล่องที่ AI ไม่โทร (`no_ai_call`) ตัวส่ง AI กรองจาก posting_id อยู่แล้ว (`applyForms.ts`)
 */
import type { PoolClient } from 'pg';
import { tableInAppSchema } from './schema.js';

const KIND_CODE = /^[a-z0-9_]{1,40}$/;

/** รหัสกล่องที่ส่งมา · ไม่ใช่รูปรหัส = null */
export function parseStandaloneKind(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return KIND_CODE.test(s) ? s : null;
}

export type StandaloneEntryPosting = { id: string; department_code: string | null; label: string; no_ai_call: boolean };

/** ประกาศล่าสุดของกล่อง (BU ตรงกับคนคีย์ถ้าล็อก BU) · ไม่มี = null */
export async function pickStandaloneEntryPosting(
  client: Pick<PoolClient, 'query'>,
  kind: string,
  entryDept: string | null,
): Promise<StandaloneEntryPosting | null> {
  const { rows } = await client.query<StandaloneEntryPosting>(
    `select p.id::text as id, p.department_code, coalesce(k.label, p.standalone_kind) as label, coalesce(k.no_ai_call, false) as no_ai_call
       from ${tableInAppSchema('recruit_postings')} p
       left join ${tableInAppSchema('recruit_posting_kinds')} k on k.code = p.standalone_kind
      where p.job_id is null and p.standalone_kind = $1
        and ($2::text is null or upper(btrim(p.department_code)) = upper($2))
      order by p.created_at desc
      limit 1`,
    [kind, entryDept],
  );
  return rows[0] ?? null;
}

export const NO_STANDALONE_POSTING_MESSAGE = 'กล่องนี้ยังไม่มีประกาศ — กด Gen link ของกล่องนี้ก่อน แล้วค่อยเพิ่มชื่อ';

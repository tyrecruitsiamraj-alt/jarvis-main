/**
 * แอดไลน์ประจำ BU (13 พ.ย. 2569) — ตาราง `bu_line_ids` (migration 178) · ความหมาย/ตัวกรองค่าอยู่ `src/lib/buLineIds.ts`
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import type { BuLineIds } from '../../src/lib/buLineIds.js';

const TABLE = tableInAppSchema('bu_line_ids');

export async function getBuLineIds(): Promise<BuLineIds> {
  const { rows } = await dbQuery<{ bu: string; line_id: string }>(`select bu, line_id from ${TABLE} order by bu`);
  return Object.fromEntries(rows.map((r) => [r.bu, r.line_id]));
}

/**
 * BU ที่เปิด "ลิงก์สมัครพาไปแชต LINE" (207 · เจ้าของ 4 ธ.ค. 2569) → ID LINE ของ BU นั้น
 * ต้องมีทั้ง ID และสวิตช์เปิด · คอลัมน์ยังไม่มี (ยังไม่ migrate) = ไม่มี BU ไหนเปิด
 */
export async function getApplyLineTargets(): Promise<Record<string, string>> {
  try {
    const { rows } = await dbQuery<{ bu: string; line_id: string }>(`select bu, line_id from ${TABLE} where apply_via_line = true`);
    return Object.fromEntries(rows.map((r) => [r.bu, r.line_id]));
  } catch {
    return {};
  }
}

/** LIFF ID ของแต่ละ BU (209 · 8 ธ.ค. 2569) · คอลัมน์ยังไม่มี (ยังไม่ migrate) = ไม่มี BU ไหนตั้ง */
export async function getBuLiffIds(): Promise<Record<string, string>> {
  try {
    const { rows } = await dbQuery<{ bu: string; liff_id: string }>(`select bu, liff_id from ${TABLE} where liff_id is not null and liff_id <> ''`);
    return Object.fromEntries(rows.map((r) => [r.bu, r.liff_id]));
  } catch {
    return {};
  }
}

/** ตั้ง/ลบ LIFF ID ของ BU เดียว (null = ลบ) — BU ที่ยังไม่มี ID LINE ตั้งไม่ได้ (คืน false) */
export async function setBuLiffId(bu: string, liffId: string | null): Promise<boolean> {
  const { rows } = await dbQuery<{ bu: string }>(`update ${TABLE} set liff_id = $2, updated_at = now() where bu = $1 returning bu`, [bu, liffId]);
  return rows.length > 0;
}

/** สวิตช์ของ BU เดียว — BU ที่ยังไม่มี ID LINE เปิดไม่ได้ (คืน false) */
export async function setApplyViaLine(bu: string, on: boolean): Promise<boolean> {
  const { rows } = await dbQuery<{ bu: string }>(`update ${TABLE} set apply_via_line = $2, updated_at = now() where bu = $1 returning bu`, [bu, on]);
  return rows.length > 0;
}

/** ตั้ง/ลบของ BU เดียว — null = ลบ */
export async function setBuLineId(bu: string, lineId: string | null, by: string | null): Promise<void> {
  if (lineId === null) {
    await dbQuery(`delete from ${TABLE} where bu = $1`, [bu]);
    return;
  }
  await dbQuery(
    `insert into ${TABLE} (bu, line_id, updated_by, updated_at) values ($1, $2, $3, now())
     on conflict (bu) do update set line_id = excluded.line_id, updated_by = excluded.updated_by, updated_at = now()`,
    [bu, lineId, by],
  );
}

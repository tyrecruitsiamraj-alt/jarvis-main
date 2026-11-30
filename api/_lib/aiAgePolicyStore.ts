/**
 * อายุที่ AI ไม่โทร ฝั่ง server — อ่าน/เขียน `app_ai_age_policy` (migration 204 · เจ้าของ 30 พ.ย. 2569)
 * ความหมาย + normalize อยู่ที่ `src/lib/aiAgePolicy.ts` ที่เดียว · แพตเทิร์นเดียวกับ `callFollowupPolicyStore.ts`
 *
 * `loadAiAgePolicy()` = อ่านแล้วตั้งค่าปัจจุบันของโมดูล (ให้ `isOverAge` ในทุกตัวส่ง AI ใช้ค่าเดียวกัน) — เรียกก่อนตัดสินทุกครั้ง
 * ตารางยังไม่ migrate = ค่าเริ่ม (58 ทุก BU) · DB ล้มด้วยเหตุอื่น = โยนต่อ ไม่กลืน (ห้ามเงียบ ๆ โทรคนที่ตั้งไว้ว่าไม่โทร)
 */
import { dbQuery, isPgUndefinedTable } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { appBuJoin, appBuSql } from './homeBuSql.js';
import {
  ageOkSql,
  currentAiAgePolicy,
  DEFAULT_AI_AGE_POLICY,
  normalizeAiAgePolicy,
  setCurrentAiAgePolicy,
  type AiAgePolicy,
} from '../../src/lib/aiAgePolicy.js';

const table = tableInAppSchema('app_ai_age_policy');
let cached: { value: AiAgePolicy; expiresAt: number } | null = null;
const TTL_MS = 60 * 1000;

export function clearAiAgePolicyCache(): void {
  cached = null;
}

export async function loadAiAgePolicy(): Promise<AiAgePolicy> {
  if (cached && cached.expiresAt > Date.now()) {
    setCurrentAiAgePolicy(cached.value);
    return cached.value;
  }
  let value = DEFAULT_AI_AGE_POLICY;
  try {
    const { rows } = await dbQuery<{ payload: unknown }>(`select payload from ${table} where id = 'default' limit 1`);
    value = normalizeAiAgePolicy(rows[0]?.payload ?? null);
  } catch (e) {
    if (!isPgUndefinedTable(e)) throw e;
  }
  cached = { value, expiresAt: Date.now() + TTL_MS };
  setCurrentAiAgePolicy(value);
  return value;
}

export async function saveAiAgePolicy(next: unknown, updatedByName: string | null): Promise<AiAgePolicy> {
  const clean = normalizeAiAgePolicy(next);
  const { rows } = await dbQuery<{ payload: unknown }>(
    `insert into ${table} (id, payload, updated_at, updated_by_name)
     values ('default', $1::jsonb, now(), $2)
     on conflict (id) do update set payload = $1::jsonb, updated_at = now(), updated_by_name = $2
     returning payload`,
    [JSON.stringify(clean), updatedByName],
  );
  clearAiAgePolicyCache();
  const saved = normalizeAiAgePolicy(rows[0]?.payload ?? null);
  setCurrentAiAgePolicy(saved);
  return saved;
}

/**
 * BU ของใบสมัครหลายใบในครั้งเดียว (นิยามเดียวกับตัวกรอง BU ของหน้าภาพรวม `appBuSql`) — ให้ตัวส่ง AI ตัดอายุตาม BU ของใบ
 * อ่านไม่ได้ = Map ว่าง ⇒ ใช้ค่ากลาง (ค่าเริ่ม 58) ไม่ทำให้ส่งล้ม
 */
export async function appBusOf(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const list = [...new Set(ids.filter(Boolean))];
  if (list.length === 0) return out;
  try {
    const { rows } = await dbQuery<{ id: string; bu: string | null }>(
      `select a.id::text as id, ${appBuSql('a')} as bu from ${tableInAppSchema('public_job_applications')} a ${appBuJoin('a')}
        where a.id::text = any($1::text[])`,
      [list],
    );
    for (const r of rows) if (r.bu) out.set(r.id, r.bu);
  } catch {
    /* ใช้ค่ากลาง */
  }
  return out;
}

/**
 * SQL: ใบ `alias` ไม่เกินอายุตามค่าที่ตั้งของ BU ของใบ (ตัวส่ง AI ที่เลือกใบด้วย SQL) — ใช้ค่าปัจจุบันของโมดูล
 * ⇒ ผู้เรียกต้อง `await loadAiAgePolicy()` ก่อนประกอบ SQL · ไม่ได้โหลด = ค่าเริ่ม 58 ทุก BU (เหมือนเดิม)
 * BU = ตัวเดียวกับ `appBusOf` (ดูใบเดียวกันซ้ำในคิวรีย่อย ไม่ต้องแก้ join ของคิวรีหลัก)
 */
export function ageOkForAppSql(alias = 'a'): string {
  const buExpr = `(select ${appBuSql('zb')} from ${tableInAppSchema('public_job_applications')} zb ${appBuJoin('zb')} where zb.id = ${alias}.id)`;
  return ageOkSql(`${alias}.age`, buExpr, currentAiAgePolicy());
}

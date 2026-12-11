/**
 * ═══ เพิ่มผู้สมัครเข้ากล่องลอย (เจ้าของ 3 ธ.ค. 2569 "ตรงหน้าเพิ่มชื่อสมัคร เพิ่มตำแหน่งเป็น ขับรถนายไทย / ขับรถนายต่างชาติ / ขับรถส่วนกลาง / Valet-Parking ฯลฯ กล่องลอย") ═══
 * ใบสมัครอยู่กล่องลอยไหนตัดสินจาก `posting_id` → ประกาศที่ไม่ผูกใบขอ (`standalone_kind`) — ชุดเดียวกับใบจากลิงก์
 * ⇒ คีย์เองแล้วเลือกกล่อง = ผูกประกาศล่าสุดของกล่องนั้น · BU ของใบ = BU ของประกาศ (คนเลือกกล่องเอง ไม่เดาให้)
 * คนที่ล็อก BU = ใช้ได้แค่ประกาศของ BU ตัวเอง (ไม่งั้นบันทึกแล้วมองไม่เห็นใบตัวเอง)
 * กล่องที่ AI ไม่โทร (`no_ai_call`) ตัวส่ง AI กรองจาก posting_id อยู่แล้ว (`applyForms.ts`)
 */
import type { PoolClient } from 'pg';
import { tableInAppSchema } from './schema.js';
import { APP_DEPARTMENT_CODES, type DepartmentScope } from './departmentScope.js';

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

/** BU ที่กล่องมีลิงก์ (ประกาศไม่ผูกใบขอของกล่องนี้) */
export async function boxPostingBus(client: Pick<PoolClient, 'query'>, kind: string): Promise<string[]> {
  const { rows } = await client.query<{ bu: string }>(
    `select distinct upper(btrim(department_code)) as bu
       from ${tableInAppSchema('recruit_postings')}
      where job_id is null and standalone_kind = $1 and coalesce(btrim(department_code), '') <> ''`,
    [kind],
  );
  return rows.map((r) => r.bu);
}

/**
 * BU ของใบที่เพิ่ม/นำเข้าเข้ากล่องลอย = BU ของกล่อง (เจ้าของ 11 ธ.ค. 2569 "ก็มันมาจากกล่องลอยหนิ")
 * ตัวเลือก = BU ที่กล่องมีลิงก์ ∩ BU ของบัญชี · กล่องยังไม่มีใน BU ของบัญชีเลย = BU ของบัญชี
 * - ตัวเดียว = ใช้ตัวนั้นเลย ไม่ต้องเลือก
 * - หลายตัว = ให้คนเลือก (กติกา 24 พ.ย. ห้ามเดา BU — เคยเข้าผิด BU 37 คน)
 * 🔴 ต้องตรงกับจอ `boxBuChoicesFor` (src/lib/userBuPick.ts)
 */
export function boxBuFor(
  scope: DepartmentScope,
  pickedRaw: unknown,
  boxBus: readonly string[],
): { bu: string | null; choices: string[] } {
  const allowed: readonly string[] = scope.mode === 'code' ? scope.codes : scope.mode === 'all' ? APP_DEPARTMENT_CODES : [];
  const inBox = [...new Set(boxBus.map((b) => b.trim().toUpperCase()))].filter((b) => allowed.includes(b));
  const choices = inBox.length > 0 ? inBox : [...allowed];
  if (choices.length === 1) return { bu: choices[0], choices };
  const picked = typeof pickedRaw === 'string' ? pickedRaw.trim().toUpperCase() : '';
  return { bu: choices.includes(picked) ? picked : null, choices };
}

/**
 * ที่เก็บชื่อของกล่องใน BU นี้ — ยังไม่มีประกาศ = สร้างประกาศเปล่าของกล่อง (ไม่มีลิงก์) ให้เลย
 * (เจ้าของ 11 ธ.ค. 2569 "ทำไมต้อง gen ก่อน ในเมื่อมีชื่อแล้วอยากเอามาเพิ่ม") — ใบอยู่กล่องไหนตัดสินจาก posting_id ตัวเดียวกับใบจากลิงก์
 * กล่องที่ไม่มีจริง/ปิดใช้ = null
 */
export async function ensureStandaloneEntryPosting(
  client: Pick<PoolClient, 'query'>,
  kind: string,
  bu: string,
  actor: { userId: string | null; name: string | null },
): Promise<StandaloneEntryPosting | null> {
  const found = await pickStandaloneEntryPosting(client, kind, bu);
  if (found) return found;
  const { rows } = await client.query<StandaloneEntryPosting>(
    `with k as (select code, label, coalesce(no_ai_call, false) as no_ai_call
                  from ${tableInAppSchema('recruit_posting_kinds')} where code = $1 and is_active)
     insert into ${tableInAppSchema('recruit_postings')} (job_id, standalone_kind, department_code, title, form_type, created_by_user_id, created_by_name)
     select null, k.code, $2, k.label, 'rm', $3, $4 from k
     returning id::text as id, department_code, title as label,
               (select no_ai_call from k) as no_ai_call`,
    [kind, bu, actor.userId, actor.name],
  );
  return rows[0] ?? null;
}


import { randomBytes } from 'node:crypto';
import { recordDailyLinkHit } from './postingLinkHits.js';

import { dbQuery, dbTransaction, isPgUniqueViolation } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { isActivePostingKind } from './recruitPostingKinds.js';
import {
  isStandalonePostingKind,
  validatePostingInput,
  LINK_RESPONSIBLE_INVALID,
  LINK_RESPONSIBLE_LANES,
  type RecruitChannel,
  type RecruitChannelMatch,
  type RecruitPosting,
  type RecruitPostingLink,
} from '../../src/lib/recruitPostings.js';
import { isRmFormType, isRmSpecificType } from '../../src/lib/recruitRmMasters.js';

const channelsTable = tableInAppSchema('recruit_channels');
const postingsTable = tableInAppSchema('recruit_postings');
const linksTable = tableInAppSchema('recruit_posting_links');
const usersTable = tableInAppSchema('users');
const applicationsTable = tableInAppSchema('public_job_applications');

const MAX_TEXT = 200;
const MAX_LONG_TEXT = 4000;
const UUID_RE = /^[0-9a-f-]{36}$/i;

function trimTo(value: unknown, max: number): string | null {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return null;
  return s.slice(0, max);
}

/**
 * ทำคำค้นให้ปลอดภัยสำหรับ ILIKE
 * ⚠️ `_` และ `%` เป็นไวลด์การ์ดของ SQL — ปล่อยดิบ ๆ แล้วคนพิมพ์ `__test__`
 * จะได้แถวที่มีแค่คำว่า "test" ติดมาด้วย (เจอจริงตอนตรวจหน้าจัดช่องทาง 19 ส.ค. 2569)
 * ใส่ `\` นำหน้าแล้วประกาศ ESCAPE ที่คิวรีทุกจุดที่ใช้
 */
function likeContains(term: string): string {
  return `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

/** โค้ดลิงก์ — ตัวอักษรที่อ่าน/พิมพ์ตามไม่สับสน (ตัด 0/O/1/I/l ออก) */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function makeLinkCode(length = 7): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

// ── ช่องทาง ───────────────────────────────────────────────────────────

type ChannelRow = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  is_active: boolean;
  /** คนนำเข้าของผู้สมัครที่มาเองทางช่องทางนี้ (205 · เจ้าของ 2 ธ.ค. 2569) — เฉพาะคิวรีหน้าจัดช่องทาง */
  default_importer_user_id?: string | null;
  default_importer_name?: string | null;
};

function mapChannel(r: ChannelRow): RecruitChannel {
  return {
    id: r.id,
    parentId: r.parent_id,
    name: r.name,
    sortOrder: Number(r.sort_order) || 0,
    isActive: !!r.is_active,
    ...(r.default_importer_user_id !== undefined
      ? { defaultImporterUserId: r.default_importer_user_id ?? null, defaultImporterName: r.default_importer_name ?? null }
      : {}),
  };
}

/** คืนช่องทางเป็นทรี 2 ระดับ (หลัก → รอง) */
export async function listRecruitChannels(includeInactive = false): Promise<RecruitChannel[]> {
  const { rows } = await dbQuery<ChannelRow>(
    `SELECT id, parent_id, name, sort_order, is_active
       FROM ${channelsTable}
      ${includeInactive ? '' : 'WHERE is_active = true'}
      ORDER BY sort_order, lower(name)`,
  );
  const all = rows.map(mapChannel);
  const parents = all.filter((c) => !c.parentId);
  const byParent = new Map<string, RecruitChannel[]>();
  for (const c of all) {
    if (!c.parentId) continue;
    const list = byParent.get(c.parentId) ?? [];
    list.push(c);
    byParent.set(c.parentId, list);
  }
  return parents.map((p) => ({ ...p, children: byParent.get(p.id) ?? [] }));
}

/**
 * ช่องทางหลักอย่างเดียว + จำนวนลูก — ใช้ตอนกางตัวจัดการช่องทาง
 * ⚠️ ทรีเต็มมี 4,390 แถวหลังยกของจากระบบเดิม ส่งทั้งก้อนทุกครั้งที่เปิด dialog ไม่ไหว
 */
export async function listRecruitChannelRoots(includeInactive = false): Promise<RecruitChannel[]> {
  const { rows } = await dbQuery<ChannelRow & { child_count: string }>(
    `SELECT c.id, c.parent_id, c.name, c.sort_order, c.is_active,
            (SELECT count(*) FROM ${channelsTable} k
              WHERE k.parent_id = c.id ${includeInactive ? '' : 'AND k.is_active = true'}) AS child_count
       FROM ${channelsTable} c
      WHERE c.parent_id IS NULL ${includeInactive ? '' : 'AND c.is_active = true'}
      ORDER BY c.sort_order, lower(c.name)`,
  );
  return rows.map((r) => ({ ...mapChannel(r), childCount: Number(r.child_count) || 0 }));
}

/**
 * ช่องทางหลักแบบแบ่งหน้า + ค้นหา — ใช้ในหน้าจัดช่องทาง (มุมมอง "ช่องทางหลัก")
 * แยกจาก `listRecruitChannelRoots` ที่คืนทั้งชุดโดยตั้งใจ — ตัวนั้น ChannelPicker ใช้อยู่
 * และหน้าจัดการต้องเห็นของที่ปิดใช้งานด้วย
 */
export async function listRecruitChannelRootsPage(
  options: { includeInactive?: boolean; limit?: number; offset?: number; q?: string } = {},
): Promise<{ items: RecruitChannel[]; total: number }> {
  const includeInactive = !!options.includeInactive;
  const limit = clampLimit(options.limit, 50);
  const offset = Math.max(0, Math.trunc(Number(options.offset) || 0));
  const q = trimTo(options.q, MAX_TEXT);
  const params: unknown[] = [];
  let where = 'c.parent_id IS NULL';
  if (!includeInactive) where += ' AND c.is_active = true';
  if (q) {
    params.push(likeContains(q));
    where += ` AND c.name ILIKE $${params.length} ESCAPE '\\'`;
  }
  const totalRes = await dbQuery<{ n: string }>(
    `SELECT count(*) AS n FROM ${channelsTable} c WHERE ${where}`,
    params,
  );
  // ⚠️ อย่า push ทับ params ตัวเดิม — คิวรีนับใช้อยู่ (บทเรียนเดียวกับ listRecruitChannelChildren)
  const pageParams = [...params, limit, offset];
  const { rows } = await dbQuery<ChannelRow & { child_count: string }>(
    `SELECT c.id, c.parent_id, c.name, c.sort_order, c.is_active, c.default_importer_user_id::text AS default_importer_user_id,
            (SELECT coalesce(nullif(btrim(iu.nickname), ''), nullif(btrim(iu.full_name), '')) FROM ${usersTable} iu WHERE iu.id = c.default_importer_user_id) AS default_importer_name,
            (SELECT count(*) FROM ${channelsTable} k
              WHERE k.parent_id = c.id ${includeInactive ? '' : 'AND k.is_active = true'}) AS child_count
       FROM ${channelsTable} c
      WHERE ${where}
      ORDER BY c.sort_order, lower(c.name)
      LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams,
  );
  return {
    items: rows.map((r) => ({ ...mapChannel(r), childCount: Number(r.child_count) || 0 })),
    total: Number(totalRes.rows[0]?.n) || 0,
  };
}

/** เพดานผลลัพธ์ต่อครั้ง — พ่อบางตัวมีลูก 4,187 ตัว ส่งหมดไม่ไหว */
export const RECRUIT_CHANNEL_PAGE_MAX = 200;

function clampLimit(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.trunc(n), RECRUIT_CHANNEL_PAGE_MAX);
}

type MatchRow = ChannelRow & { parent_name: string | null };

/**
 * ช่องทางรอง แบ่งหน้า — คืน total ด้วยเพื่อให้หน้าเว็บบอกได้ว่าเหลืออีกกี่ตัว
 *
 * `parentId` = ไอดีพ่อ → เฉพาะลูกของพ่อตัวนั้น (ท่าเดิมที่ ChannelPicker/ป๊อปอัปเก่าใช้)
 * `parentId` = null   → **ช่องทางรองทุกพ่อ** (มุมมอง "ช่องทางรอง" ของหน้าจัดช่องทาง)
 *
 * ⚠️ ตอนดูข้ามพ่อ คำค้นต้องแมตช์ชื่อพ่อด้วย — คนพิมพ์ "Facebook" แล้วคาดว่าจะเห็นกลุ่มทั้งหมด
 * แต่ตอนเจาะพ่อตัวเดียวห้ามแมตช์ชื่อพ่อ ไม่งั้นพิมพ์อะไรก็ได้ทั้งกอง
 */
export async function listRecruitChannelChildren(
  parentId: string | null,
  options: { includeInactive?: boolean; limit?: number; offset?: number; q?: string } = {},
): Promise<{ items: RecruitChannel[]; total: number }> {
  const includeInactive = !!options.includeInactive;
  const limit = clampLimit(options.limit, 50);
  const offset = Math.max(0, Math.trunc(Number(options.offset) || 0));
  const q = trimTo(options.q, MAX_TEXT);
  const scopedParent = trimTo(parentId, 64);
  const params: unknown[] = [];
  let where = 'c.parent_id IS NOT NULL';
  if (scopedParent) {
    params.push(scopedParent);
    where += ` AND c.parent_id = $${params.length}`;
  }
  if (!includeInactive) where += ' AND c.is_active = true';
  if (q) {
    params.push(likeContains(q));
    where += scopedParent
      ? ` AND c.name ILIKE $${params.length} ESCAPE '\\'`
      : ` AND (c.name ILIKE $${params.length} ESCAPE '\\' OR p.name ILIKE $${params.length} ESCAPE '\\')`;
  }
  const totalRes = await dbQuery<{ n: string }>(
    `SELECT count(*) AS n
       FROM ${channelsTable} c
       LEFT JOIN ${channelsTable} p ON p.id = c.parent_id
      WHERE ${where}`,
    params,
  );
  // ⚠️ อย่า push ทับ params ตัวเดิม — คิวรีนับใช้อยู่ ต่อท้ายแล้วจะอ่านย้อนหลังไม่ตรง
  const pageParams = [...params, limit, offset];
  const { rows } = await dbQuery<MatchRow>(
    `SELECT c.id, c.parent_id, c.name, c.sort_order, c.is_active, p.name AS parent_name,
            c.default_importer_user_id::text AS default_importer_user_id,
            (SELECT coalesce(nullif(btrim(iu.nickname), ''), nullif(btrim(iu.full_name), '')) FROM ${usersTable} iu WHERE iu.id = c.default_importer_user_id) AS default_importer_name
       FROM ${channelsTable} c
       LEFT JOIN ${channelsTable} p ON p.id = c.parent_id
      WHERE ${where}
      ORDER BY lower(coalesce(p.name, '')), c.sort_order, lower(c.name)
      LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams,
  );
  return {
    items: rows.map((r) => ({ ...mapChannel(r), parentName: r.parent_name })),
    total: Number(totalRes.rows[0]?.n) || 0,
  };
}

/**
 * ค้นหาช่องทางด้วยข้อความ — ค้นทั้งชื่อลูกและชื่อพ่อ
 * ค้นชื่อพ่อด้วยเพราะคนพิมพ์ "Facebook" แล้วคาดว่าจะเจอกลุ่มทั้งหมดใต้ Facebook Group
 */
export async function searchRecruitChannels(
  q: string,
  options: { includeInactive?: boolean; limit?: number } = {},
): Promise<RecruitChannelMatch[]> {
  const term = trimTo(q, MAX_TEXT);
  if (!term) return [];
  const includeInactive = !!options.includeInactive;
  const limit = clampLimit(options.limit, 50);
  const activeFilter = includeInactive ? '' : 'AND c.is_active = true';
  const { rows } = await dbQuery<MatchRow>(
    `SELECT c.id, c.parent_id, c.name, c.sort_order, c.is_active, p.name AS parent_name
       FROM ${channelsTable} c
       LEFT JOIN ${channelsTable} p ON p.id = c.parent_id
      WHERE (c.name ILIKE $1 ESCAPE '\\' OR p.name ILIKE $1 ESCAPE '\\') ${activeFilter}
      ORDER BY (c.name ILIKE $1 ESCAPE '\\') DESC, lower(coalesce(p.name, '')), c.sort_order, lower(c.name)
      LIMIT $2`,
    [likeContains(term), limit],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    parentId: r.parent_id,
    parentName: r.parent_name,
    isActive: !!r.is_active,
  }));
}

export async function createRecruitChannel(input: {
  parentId?: string | null;
  name: string;
  sortOrder?: number;
}): Promise<RecruitChannel> {
  const name = trimTo(input.name, MAX_TEXT);
  if (!name) throw new Error('ต้องระบุชื่อช่องทาง');
  const parentId = trimTo(input.parentId, 64);
  if (parentId) {
    // กันทำช่องทางรองซ้อนรอง — รองรับแค่ 2 ระดับตามที่ตกลงไว้
    const { rows } = await dbQuery<{ parent_id: string | null }>(
      `SELECT parent_id FROM ${channelsTable} WHERE id = $1`,
      [parentId],
    );
    if (rows.length === 0) throw new Error('ไม่พบช่องทางหลักที่อ้างถึง');
    if (rows[0].parent_id) throw new Error('ช่องทางรองซ้อนช่องทางรองไม่ได้');
  }
  try {
    const { rows } = await dbQuery<ChannelRow>(
      `INSERT INTO ${channelsTable} (parent_id, name, sort_order)
       VALUES ($1, $2, $3)
       RETURNING id, parent_id, name, sort_order, is_active`,
      [parentId, name, Number.isFinite(input.sortOrder) ? Number(input.sortOrder) : 100],
    );
    return mapChannel(rows[0]);
  } catch (e) {
    if (isPgUniqueViolation(e)) throw new Error('มีช่องทางชื่อนี้อยู่แล้ว');
    throw e;
  }
}

export async function updateRecruitChannel(
  id: string,
  /** `parentId` (28 ต.ค. 2569 ย้ายไปอยู่ใต้ช่องทางหลัก) — null = เป็นช่องทางหลัก · ไม่ส่ง = ไม่แตะ */
  patch: { name?: string; sortOrder?: number; isActive?: boolean; parentId?: string | null; defaultImporterUserId?: string | null },
): Promise<RecruitChannel | null> {
  const sets: string[] = [];
  const params: unknown[] = [];
  // คนนำเข้าของช่องทาง (205) — ต้องเป็นบัญชีที่ยังใช้งาน · null = ไม่ตั้ง (ถอยไปเจ้าหน้าที่สรรหาของใบขอ)
  if (patch.defaultImporterUserId !== undefined) {
    const uid = patch.defaultImporterUserId ? trimTo(patch.defaultImporterUserId, 64) : null;
    if (uid) {
      const { rows } = await dbQuery<{ id: string }>(
        `SELECT id::text AS id FROM ${usersTable} WHERE id::text = $1 AND coalesce(is_active, true) = true`,
        [uid],
      );
      if (!rows[0]) throw new Error('ไม่พบผู้ใช้ที่เลือก หรือบัญชีถูกปิดแล้ว');
    }
    params.push(uid);
    sets.push(`default_importer_user_id = $${params.length}::uuid`);
  }
  if (patch.parentId !== undefined) {
    const parentId = patch.parentId ? trimTo(patch.parentId, 64) : null;
    if (parentId) {
      if (parentId === id) throw new Error('ช่องทางอยู่ใต้ตัวเองไม่ได้');
      const { rows } = await dbQuery<{ parent_id: string | null }>(`SELECT parent_id FROM ${channelsTable} WHERE id = $1`, [parentId]);
      if (!rows[0]) throw new Error('ไม่พบช่องทางหลักที่เลือก');
      if (rows[0].parent_id) throw new Error('ช่องทางรองซ้อนช่องทางรองไม่ได้');
      // สองชั้นเท่านั้น — ช่องทางที่มีช่องทางรองอยู่ ย้ายไปเป็นช่องทางรองไม่ได้
      const { rows: kids } = await dbQuery<{ n: string }>(`SELECT count(*) AS n FROM ${channelsTable} WHERE parent_id = $1`, [id]);
      if (Number(kids[0]?.n) > 0) throw new Error('ช่องทางนี้มีช่องทางรองอยู่ ย้ายไปเป็นช่องทางรองไม่ได้');
    }
    params.push(parentId);
    sets.push(`parent_id = $${params.length}`);
  }
  const name = patch.name === undefined ? null : trimTo(patch.name, MAX_TEXT);
  if (patch.name !== undefined) {
    if (!name) throw new Error('ชื่อช่องทางว่างไม่ได้');
    params.push(name);
    sets.push(`name = $${params.length}`);
  }
  if (patch.sortOrder !== undefined) {
    params.push(Number(patch.sortOrder) || 0);
    sets.push(`sort_order = $${params.length}`);
  }
  if (patch.isActive !== undefined) {
    params.push(!!patch.isActive);
    sets.push(`is_active = $${params.length}`);
  }
  if (sets.length === 0) return null;
  params.push(id);
  try {
    const { rows } = await dbQuery<ChannelRow>(
      `UPDATE ${channelsTable} SET ${sets.join(', ')}, updated_at = now()
        WHERE id = $${params.length}
        RETURNING id, parent_id, name, sort_order, is_active`,
      params,
    );
    return rows[0] ? mapChannel(rows[0]) : null;
  } catch (e) {
    if (isPgUniqueViolation(e)) throw new Error('มีช่องทางชื่อนี้อยู่แล้ว');
    throw e;
  }
}

/**
 * ═══ คนนำเข้าตามช่องทาง (205 · เจ้าของ 2 ธ.ค. 2569) — ตัวตัดสินที่เดียว ═══
 * ใช้กับใบที่ **ไม่มีคนกด** เท่านั้น (ไม่มีลิงก์ + ไม่มี created_by_name = TikTok Live / LINE Broadcast ผ่านบอท · สมัครเองหน้าเว็บ)
 * เจ้าของ: "ให้เป็นว่านไปถ้ามาจาก Tiktok live แต่ถ้ามาจาก line broadcast ให้เป็นเจมส์" — ตั้งที่หน้าจัดช่องทาง
 * ช่องทางของใบ (channel_id › ชื่อ "หลัก · รอง" เมื่อไม่มี id) → คนนำเข้าของช่องทางนั้น › ของช่องทางหลัก · ไม่ได้ตั้ง = null
 * ผู้ใช้ 2 ที่: ใบประวัติ (`job-applications` IMPORTER_SQL) และหน้าภาพรวมสรรหา (`recruit-overview` bringer) — ห้ามเขียนซ้ำที่อื่น
 */
export function channelImporterSql(appAlias: string): string {
  const a = appAlias;
  const nick = (u: string) => `coalesce(nullif(btrim(${u}.nickname), ''), nullif(btrim(${u}.full_name), ''))`;
  return `(select coalesce(
              (select ${nick('ciu')} from ${usersTable} ciu where ciu.id = cc.default_importer_user_id),
              (select ${nick('cpu')} from ${usersTable} cpu where cpu.id = cp.default_importer_user_id))
         from ${channelsTable} cc
         left join ${channelsTable} cp on cp.id = cc.parent_id
        where ${a}.link_id is null and nullif(btrim(${a}.created_by_name), '') is null
          and (cc.default_importer_user_id is not null or cp.default_importer_user_id is not null)
          and (cc.id = ${a}.channel_id
               or (${a}.channel_id is null
                   and lower(btrim(case when cp.id is null then cc.name else cp.name || ' · ' || cc.name end)) = lower(btrim(${a}.channel_label))))
        limit 1)`;
}

/** ลบช่องทาง — ลิงก์ที่เคยสร้างไว้ยังใช้ได้ (channel_id เป็น null แต่ channel_label ยังอยู่) */
export async function deleteRecruitChannel(id: string): Promise<boolean> {
  const { rows } = await dbQuery<{ id: string }>(
    `DELETE FROM ${channelsTable} WHERE id = $1 RETURNING id`,
    [id],
  );
  return rows.length > 0;
}

// ── ประกาศ ────────────────────────────────────────────────────────────

type PostingRow = {
  id: string;
  job_id: string | null;
  standalone_kind: string | null;
  department_code: string | null;
  title: string;
  detail: string | null;
  location_text: string | null;
  salary_text: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  position_name: string | null;
  province: string | null;
  responsible_name: string | null;
  specific_type: string | null;
  form_type: string | null;
  status: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  application_count?: string | number | null;
};

/**
 * ═══ ผู้รับผิดชอบของลิงก์ — ตัวตัดสินเดียว (เจ้าของ 28 ต.ค. 2569 "ลิงก์นี้ใครรับผิดชอบ" · "ช่องผู้รับผิดชอบในใบประวัติให้ตรงกับลิงก์") ═══
 * 🔴 1 ธ.ค. 2569 เจ้าของ "คนนำเข้าคือคนที่ไปทำพวก Gen link โพสต์ Autopost Scrap ใครสั่งทำเรื่องนั้นๆ ชื่อเข้ามาก็เป็นชื่อคนนั้นๆ"
 *    ⇒ **คนกดสร้างลิงก์ก่อน** (170) → ผู้รับผิดชอบที่เลือกตอน Gen link (190 · ใช้เมื่อหาคนกดไม่เจอเท่านั้น) → คนสร้างประกาศ → ผู้รับผิดชอบของประกาศ
 *    เดิมชื่อที่เลือกตอน Gen link มาก่อน ⇒ ลิงก์ Facebook Ads ของเจมส์ที่เลือกเล็ก/ครีมไว้ 203 คน (พ.ย.) ขึ้นคนนำเข้าเป็นเล็ก/ครีม
 *    ชื่อที่เลือกตอน Gen link ยังเป็น "ข้อมูลผู้สรรหา" ของกล่องลอยผ่าน `linkRecruiterSql` เหมือนเดิม
 * ชื่อ = ชื่อเล่น → ชื่อเต็ม → ส่วนหน้าอีเมล
 * ใช้ทั้งรายการลิงก์ (`attachLinks`) และใบประวัติผู้สมัคร (`POSTING_OWNER_SQL` ใน job-applications) ⇒ สองที่บอกชื่อเดียวกันเสมอ
 */
/**
 * เจ้าหน้าที่สรรหาที่ **เลือกไว้** ตอน Gen link (190) — ชื่อเล่น › ชื่อเต็ม › ชื่อที่บันทึกไว้ · ลิงก์ที่ไม่ได้เลือก = null
 * 🔴 ไม่ถอยไปคนกดสร้างลิงก์ (ต่างจาก `linkOwnerSql`) — ใช้เป็น "ข้อมูลผู้สรรหา" ของผู้สมัครกล่องลอย (23 พ.ย. 2569):
 * ลิงก์เก่าคนกดคือทีม Online ถ้าถอยไปคนกด ผู้สมัคร 373 คนจะได้ชื่อทีม Online เป็นผู้สรรหา (ทานกับข้อมูลจริง 23 พ.ย. 2569)
 */
export function linkRecruiterSql(linkIdExpr: string): string {
  return `(select coalesce(nullif(btrim(ru.nickname), ''), nullif(btrim(ru.full_name), ''), nullif(btrim(lk.responsible_name), ''))
       from ${linksTable} lk
       left join ${usersTable} ru on ru.id = lk.responsible_user_id
      where lk.id = ${linkIdExpr})`;
}

export function linkOwnerSql(linkIdExpr: string, postingIdExpr: string): string {
  return `coalesce(
    (select coalesce(nullif(btrim(lu.nickname), ''), nullif(btrim(lu.full_name), ''), nullif(split_part(btrim(lk.created_by_name), '@', 1), ''),
                     nullif(btrim(ru.nickname), ''), nullif(btrim(ru.full_name), ''), nullif(btrim(lk.responsible_name), ''))
       from ${linksTable} lk
       left join ${usersTable} ru on ru.id = lk.responsible_user_id
       left join ${usersTable} lu on lu.id = lk.created_by_user_id
      where lk.id = ${linkIdExpr}),
    (select coalesce(nullif(btrim(pu.nickname), ''), nullif(btrim(pu.full_name), ''), nullif(split_part(btrim(pp.created_by_name), '@', 1), ''),
                     nullif(btrim(pp.responsible_name), ''))
       from ${postingsTable} pp
       left join ${usersTable} pu on pu.id::text = pp.created_by_user_id::text
      where pp.id = ${postingIdExpr})
  )`;
}

/** ผู้รับผิดชอบของลิงก์ที่ตรวจแล้ว (190) — id ผู้ใช้จริง + ชื่อที่คนเรียก (ชื่อเล่น › ชื่อเต็ม) */
export type LinkResponsible = { userId: string; name: string };

/**
 * ═══ ตรวจผู้รับผิดชอบที่เลือกตอน Gen link (เจ้าของ 19 พ.ย. 2569) ═══
 * รับได้แค่ผู้ใช้ที่ยังใช้งาน และเป็น (ก) คนกดเอง หรือ (ข) สายสรรหา/ทีม Online (`LINK_RESPONSIBLE_LANES`)
 * ที่ตั้งชื่อเล่นแล้ว อยู่ BU ที่คนกดเห็น — ชุดเดียวกับรายชื่อในฟอร์ม (`/api/app-user-names?lane=` ทีละสาย) · id อื่นตอบ 400 ไม่เก็บ
 * ไม่ได้เลือก (null/ว่าง) = null → ลิงก์เป็นของคนกดตามเดิม
 * `scopeCodes` = BU ที่คนกดเห็น (null = ทุก BU) · คนที่ไม่ผูก BU (แอดมิน) เลือกได้เสมอ เหมือนรายชื่อในฟอร์ม
 */
export async function resolveLinkResponsible(input: {
  pickedUserId: unknown;
  actorUserId: string | null | undefined;
  scopeCodes: readonly string[] | null;
}): Promise<LinkResponsible | null> {
  if (input.pickedUserId == null || input.pickedUserId === '') return null;
  const picked = typeof input.pickedUserId === 'string' ? input.pickedUserId.trim() : '';
  if (!UUID_RE.test(picked)) throw new Error(LINK_RESPONSIBLE_INVALID);
  const actor = input.actorUserId && UUID_RE.test(input.actorUserId) ? input.actorUserId : null;
  const { rows } = await dbQuery<{ id: string; name: string | null }>(
    `select u.id::text as id,
            coalesce(nullif(btrim(u.nickname), ''), nullif(btrim(u.full_name), ''), nullif(split_part(btrim(u.email), '@', 1), '')) as name
       from ${usersTable} u
      where u.id = $1::uuid and u.is_active
        and (u.id = $2::uuid
             or ($3::text[] && coalesce(u.job_lanes, '{}'::text[])
                 and coalesce(btrim(u.full_name), '') <> '' and coalesce(btrim(u.nickname), '') <> ''
                 and ($4::text[] is null or u.department_code is null or upper(btrim(u.department_code)) = any($4::text[]))))
      limit 1`,
    [picked, actor, [...LINK_RESPONSIBLE_LANES], input.scopeCodes ? [...input.scopeCodes] : null],
  );
  const row = rows[0];
  if (!row?.name) throw new Error(LINK_RESPONSIBLE_INVALID);
  return { userId: row.id, name: row.name };
}

type LinkRow = {
  id: string;
  posting_id: string;
  channel_id: string | null;
  channel_label: string | null;
  code: string;
  note: string | null;
  hit_count: number;
  created_at: string;
  application_count?: string | number | null;
  /** ชื่อคนสร้างลิงก์ (ชื่อเล่น → ชื่อเต็ม → อีเมล · 170) · null = ลิงก์เก่าก่อน 28 ต.ค. 2569 */
  creator_name?: string | null;
  /** รหัสกลุ่ม Facebook ของลิงก์ (173 · 4 พ.ย. 2569) · null = ไม่ใช่ลิงก์กลุ่ม หรือลิงก์เก่า */
  fb_group_id?: string | null;
};

function mapLink(r: LinkRow): RecruitPostingLink {
  return {
    id: r.id,
    channelId: r.channel_id,
    channelLabel: r.channel_label,
    code: r.code,
    note: r.note,
    hitCount: Number(r.hit_count) || 0,
    createdAt: r.created_at,
    applicationCount: r.application_count == null ? undefined : Number(r.application_count) || 0,
    createdByName: r.creator_name?.trim() || null,
    fbGroupId: r.fb_group_id?.trim() || null,
  };
}

function mapPosting(r: PostingRow, links: RecruitPostingLink[]): RecruitPosting {
  return {
    id: r.id,
    jobId: r.job_id,
    standaloneKind: isStandalonePostingKind(r.standalone_kind) ? r.standalone_kind : null,
    departmentCode: r.department_code,
    title: r.title,
    detail: r.detail,
    locationText: r.location_text,
    salaryText: r.salary_text,
    contactName: r.contact_name,
    contactPhone: r.contact_phone,
    positionName: r.position_name ?? null,
    province: r.province ?? null,
    responsibleName: r.responsible_name ?? null,
    specificType: r.specific_type ?? null,
    // ประกาศเก่าที่สร้างก่อน migration 074 อ่านเป็น "ทั่วไป" ตามพฤติกรรมเดิม
    formType: isRmFormType(r.form_type) ? r.form_type : 'rm',
    status: r.status === 'closed' ? 'closed' : 'open',
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    links,
    applicationCount: r.application_count == null ? undefined : Number(r.application_count) || 0,
  };
}

/**
 * คนสร้างประกาศที่โชว์บนจอ = ชื่อเล่น (เจ้าของ 24 พ.ย. 2569 "ชื่อเล่นแทนอีเมล") — กติกาเดียวกับ `STAFF_NAME_SQL`
 * บัญชีถูกลบ = ส่วนหน้า @ ของค่าที่จดไว้ · ค่าดิบยังอยู่ในฐาน (ไม่แตะ)
 */
const POSTING_CREATOR_SQL = `coalesce(
    (select coalesce(nullif(btrim(cu.nickname), ''), nullif(btrim(cu.full_name), ''))
       from ${usersTable} cu where cu.id::text = p.created_by_user_id::text),
    nullif(split_part(btrim(p.created_by_name), '@', 1), ''))`;

const POSTING_COLUMNS = `p.id, p.job_id, p.standalone_kind, p.department_code, p.title, p.detail,
  p.location_text, p.salary_text, p.contact_name, p.contact_phone,
  p.position_name, p.province, p.responsible_name, p.specific_type, p.form_type, p.status,
  ${POSTING_CREATOR_SQL} AS created_by_name, p.created_at, p.updated_at,
  (SELECT count(*) FROM ${applicationsTable} a WHERE a.posting_id = p.id) AS application_count`;

/**
 * ชุดคอลัมน์แบบยังไม่ได้รัน migration 074
 * ⚠️ **ห้ามลบจนกว่าทุก environment รัน 074 แล้ว** — ฐาน local ของเจ้าของชี้ production
 * ตัวเดียวกัน โค้ดขึ้นก่อน migration แล้ว select คอลัมน์ที่ยังไม่มี = บอร์ดรับสมัครพังทั้งหน้า
 */
const POSTING_COLUMNS_LEGACY = `p.id, p.job_id, p.standalone_kind, p.department_code, p.title, p.detail,
  p.location_text, p.salary_text, p.contact_name, p.contact_phone,
  null::text AS position_name, null::text AS province, null::text AS responsible_name,
  null::text AS specific_type, null::text AS form_type, p.status,
  ${POSTING_CREATOR_SQL} AS created_by_name, p.created_at, p.updated_at,
  (SELECT count(*) FROM ${applicationsTable} a WHERE a.posting_id = p.id) AS application_count`;

/** 42703 undefined_column — โค้ดใหม่ขึ้นก่อน migration 074 */
function isUndefinedColumn(e: unknown): boolean {
  return (
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703'
  );
}

/** ยิงชุดใหม่ก่อน · ยังไม่ migrate ถอยไปชุดเก่า (ฟิลด์ใหม่อ่านเป็น null) */
async function postingQuery(sql: string, params: unknown[] = []): Promise<PostingRow[]> {
  try {
    const { rows } = await dbQuery<PostingRow>(sql.replace(/\{\{cols\}\}/g, POSTING_COLUMNS), params);
    return rows;
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
    const { rows } = await dbQuery<PostingRow>(
      sql.replace(/\{\{cols\}\}/g, POSTING_COLUMNS_LEGACY),
      params,
    );
    return rows;
  }
}

async function attachLinks(postings: PostingRow[]): Promise<RecruitPosting[]> {
  if (postings.length === 0) return [];
  const ids = postings.map((p) => p.id);
  const linkSql = (withCreator: boolean, withFbGroup: boolean) =>
    `SELECT l.id, l.posting_id, l.channel_id, l.channel_label, l.code, l.note, l.hit_count, l.created_at,${withFbGroup ? ' l.fb_group_id,' : ''}
            (SELECT count(*) FROM ${applicationsTable} a WHERE a.link_id = l.id) AS application_count${
              withCreator
                ? `,
            ${linkOwnerSql('l.id', 'l.posting_id')} AS creator_name`
                : ''
            }
       FROM ${linksTable} l
      WHERE l.posting_id = ANY($1::uuid[])
      ORDER BY l.created_at`;
  let rows: LinkRow[] | null = null;
  // ยังไม่รัน 173 → ไม่รู้รหัสกลุ่ม · ยังไม่รัน 170 → ไม่รู้คนสร้าง — ลิงก์ยังโหลดได้ทุกกรณี
  // ⚠️ ยังไม่รัน 190 → linkOwnerSql อ้าง responsible_user_id ไม่ได้ ตกไปชุดไม่มีชื่อคน (ลิงก์ยังโหลดได้)
  for (const [withCreator, withFbGroup] of [[true, true], [true, false], [false, false]] as const) {
    try {
      ({ rows } = await dbQuery<LinkRow>(linkSql(withCreator, withFbGroup), [ids]));
      break;
    } catch (e) {
      if (!isUndefinedColumn(e) || !withCreator) throw e;
    }
  }
  if (!rows) rows = [];
  const byPosting = new Map<string, RecruitPostingLink[]>();
  for (const r of rows) {
    const list = byPosting.get(r.posting_id) ?? [];
    list.push(mapLink(r));
    byPosting.set(r.posting_id, list);
  }
  return postings.map((p) => mapPosting(p, byPosting.get(p.id) ?? []));
}

export async function listRecruitPostings(options: {
  jobId?: string | null;
  standaloneOnly?: boolean;
  departmentCodes?: string[] | null;
}): Promise<RecruitPosting[]> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (options.jobId) {
    params.push(options.jobId);
    where.push(`p.job_id = $${params.length}`);
  }
  if (options.standaloneOnly) where.push('p.job_id IS NULL');

  // scope ตาม BU: ประกาศลอยกรองด้วย department_code ตรง ๆ
  // ส่วนประกาศที่ผูกใบขอ ตัวกรอง BU ทำที่ชั้นใบขอ (handler ส่ง jobId ที่ scope แล้วมา)
  const depts = (options.departmentCodes ?? []).filter(Boolean);
  if (depts.length > 0) {
    params.push(depts);
    where.push(`(p.job_id IS NOT NULL OR p.department_code = ANY($${params.length}::text[]))`);
  }

  const rows = await postingQuery(
    `SELECT {{cols}}
       FROM ${postingsTable} p
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY p.created_at DESC
      LIMIT 500`,
    params,
  );
  return attachLinks(rows);
}

export async function getRecruitPosting(id: string): Promise<RecruitPosting | null> {
  const rows = await postingQuery(`SELECT {{cols}} FROM ${postingsTable} p WHERE p.id = $1`, [id]);
  if (rows.length === 0) return null;
  return (await attachLinks(rows))[0] ?? null;
}

/** resolve ลิงก์สาธารณะ — คืนประกาศ + ลิงก์ที่ใช้เข้ามา */
export async function getPostingByLinkCode(
  code: string,
  opts: { countHit?: boolean } = {},
): Promise<{ posting: RecruitPosting; link: RecruitPostingLink } | null> {
  const clean = (code || '').trim().toLowerCase();
  if (!clean) return null;
  const { rows } = await dbQuery<LinkRow>(
    `SELECT id, posting_id, channel_id, channel_label, code, note, hit_count, created_at
       FROM ${linksTable} WHERE lower(code) = $1`,
    [clean],
  );
  if (rows.length === 0) return null;
  const link = rows[0];
  const posting = await getRecruitPosting(link.posting_id);
  if (!posting) return null;
  // นับคลิก — พลาดไม่เป็นไร ไม่ให้ล้มการเปิดหน้า · เจ้าหน้าที่เปิดดูไม่นับ (`countHit: false`)
  if (opts.countHit !== false) void dbQuery(`UPDATE ${linksTable} SET hit_count = hit_count + 1 WHERE id = $1`, [link.id]).catch(
    () => undefined,
  );
  // รายวันด้วย — ตาราง "กลุ่มไหนคนคลิกเยอะ" เลือกช่วงวันที่ได้ (เจ้าของ 10 พ.ย. 2569 · 175)
  if (opts.countHit !== false) void recordDailyLinkHit(link.id);
  return { posting, link: mapLink(link) };
}

export type CreatePostingInput = {
  jobId?: string | null;
  standaloneKind?: string | null;
  departmentCode?: string | null;
  title: string;
  detail?: string | null;
  locationText?: string | null;
  salaryText?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  positionName?: string | null;
  province?: string | null;
  responsibleName?: string | null;
  responsibleUserId?: string | null;
  specificType?: string | null;
  formType?: string | null;
  /** ช่องทางที่จะสร้างลิงก์ให้ — 1 ช่องทาง = 1 ลิงก์ */
  channels?: Array<{ channelId?: string | null; label?: string | null; note?: string | null; fbGroupId?: string | null }>;
  createdByUserId?: string | null;
  createdByName?: string | null;
  /** ผู้รับผิดชอบที่เลือกตอน Gen link (190) — ผ่าน `resolveLinkResponsible` แล้วเท่านั้น · null = คนกด */
  linkResponsible?: LinkResponsible | null;
};

export async function createRecruitPosting(input: CreatePostingInput): Promise<RecruitPosting> {
  const invalid = validatePostingInput(input);
  if (invalid) throw new Error(invalid);
  // ประเภทกล่องต้องมีจริงและเปิดใช้อยู่ (14 ต.ค. 2569 · แก้จากตั้งค่าบอร์ดได้แล้ว)
  if (!(input.jobId || '').trim() && !(await isActivePostingKind(input.standaloneKind))) {
    throw new Error('ประกาศที่ไม่ผูกใบขอ ต้องเลือกประเภทกล่อง');
  }

  const jobId = trimTo(input.jobId, 128);
  let rows: PostingRow[];
  try {
    ({ rows } = await dbQuery<PostingRow>(
      `INSERT INTO ${postingsTable}
       (job_id, standalone_kind, department_code, title, detail, location_text, salary_text,
        contact_name, contact_phone, position_name, province, responsible_name,
        responsible_user_id, specific_type, form_type, created_by_user_id, created_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     RETURNING id, job_id, standalone_kind, department_code, title, detail, location_text,
               salary_text, contact_name, contact_phone, position_name, province,
               responsible_name, specific_type, form_type, status, created_by_name,
               created_at, updated_at`,
      [
      jobId,
      jobId ? null : trimTo(input.standaloneKind, 64),
      trimTo(input.departmentCode, 32),
      trimTo(input.title, MAX_TEXT),
      trimTo(input.detail, MAX_LONG_TEXT),
      trimTo(input.locationText, MAX_TEXT),
      trimTo(input.salaryText, MAX_TEXT),
      trimTo(input.contactName, MAX_TEXT),
      trimTo(input.contactPhone, 64),
      trimTo(input.positionName, MAX_TEXT),
      trimTo(input.province, 128),
      // เลือกผู้รับผิดชอบตอน Gen link = ผู้รับผิดชอบของประกาศด้วย (ลิงก์เก่าที่ไม่มีของตัวเองถอยมาอ่านที่นี่)
      trimTo(input.linkResponsible?.name ?? input.responsibleName, MAX_TEXT),
      trimTo(input.linkResponsible?.userId ?? input.responsibleUserId, 64),
      // ⚠️ ข้อมูลเจาะจงรับได้แค่ค่าใน master — ค่าอื่นทิ้งเป็น null ไม่เก็บขยะที่เทียบข้ามระบบไม่ได้
      isRmSpecificType(input.specificType) ? input.specificType : null,
        isRmFormType(input.formType) ? input.formType : 'rm',
        trimTo(input.createdByUserId, 64),
        trimTo(input.createdByName, MAX_TEXT),
      ],
    ));
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
    // ⚠️ ยังไม่รัน migration 074 — ยังสร้างประกาศ+ลิงก์ได้ตามเดิม แต่ตำแหน่ง/จังหวัด/
    // ผู้รับผิดชอบ/ข้อมูลเจาะจง/ประเภทฟอร์มยังไม่ถูกเก็บ (อ่านกลับมาเป็น null)
    // เลือกทางนี้เพราะ "ส่งลิงก์ออกไม่ได้เลย" เจ็บกว่า "ลิงก์ออกได้แต่ยังไม่มีข้อมูลเสริม"
    ({ rows } = await dbQuery<PostingRow>(
      `INSERT INTO ${postingsTable}
         (job_id, standalone_kind, department_code, title, detail, location_text, salary_text,
          contact_name, contact_phone, created_by_user_id, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, job_id, standalone_kind, department_code, title, detail, location_text,
                 salary_text, contact_name, contact_phone,
                 null::text AS position_name, null::text AS province,
                 null::text AS responsible_name, null::text AS specific_type,
                 null::text AS form_type, status, created_by_name, created_at, updated_at`,
      [
        jobId,
        jobId ? null : trimTo(input.standaloneKind, 64),
        trimTo(input.departmentCode, 32),
        trimTo(input.title, MAX_TEXT),
        trimTo(input.detail, MAX_LONG_TEXT),
        trimTo(input.locationText, MAX_TEXT),
        trimTo(input.salaryText, MAX_TEXT),
        trimTo(input.contactName, MAX_TEXT),
        trimTo(input.contactPhone, 64),
        trimTo(input.createdByUserId, 64),
        trimTo(input.createdByName, MAX_TEXT),
      ],
    ));
  }
  const posting = rows[0];

  // ต่อการสร้างหนึ่งครั้ง (เจ้าของ 4 ต.ค. 2569: งานหนึ่งกี่ลิงก์ก็ได้) — ตรงกับ MAX_CHANNELS ฝั่งจอ
  const channels = (input.channels ?? []).slice(0, 200);
  // ไม่เลือกช่องทางเลย = ยังได้ 1 ลิงก์กลาง (ไม่ระบุช่องทาง) จะได้ส่งออกได้ทันที
  const wanted = channels.length > 0 ? channels : [{ channelId: null, label: null, note: null, fbGroupId: null }];
  const links: RecruitPostingLink[] = [];
  for (const ch of wanted) {
    links.push(
      await createPostingLink(posting.id, {
        channelId: ch.channelId ?? null,
        label: ch.label ?? null,
        note: ch.note ?? null,
        fbGroupId: ch.fbGroupId ?? null,
        createdByUserId: input.createdByUserId ?? null,
        createdByName: input.createdByName ?? null,
        responsible: input.linkResponsible ?? null,
      }),
    );
  }
  return mapPosting(posting, links);
}

export async function createPostingLink(
  postingId: string,
  input: {
    channelId?: string | null;
    label?: string | null;
    note?: string | null;
    /** คนที่กดสร้างลิงก์จริง (170 · 28 ต.ค. 2569) — เก็บไว้ตรวจย้อน · เป็นผู้รับผิดชอบเมื่อไม่ได้เลือกคนอื่น */
    createdByUserId?: string | null;
    createdByName?: string | null;
    /** รหัสกลุ่ม Facebook (173 · 4 พ.ย. 2569) — ลิงก์ของกลุ่มแยกด้วยรหัสนี้ ไม่ใช่ชื่อกลุ่ม */
    fbGroupId?: string | null;
    /** ผู้รับผิดชอบที่เลือกตอน Gen link (190 · 19 พ.ย. 2569) — ผ่าน `resolveLinkResponsible` แล้วเท่านั้น */
    responsible?: LinkResponsible | null;
  },
): Promise<RecruitPostingLink> {
  const userId = trimTo(input.createdByUserId, 64);
  const validUser = userId && UUID_RE.test(userId) ? userId : null;
  const fbGroupId = trimTo(input.fbGroupId, 128);
  const respId = input.responsible && UUID_RE.test(input.responsible.userId) ? input.responsible.userId : null;
  const respName = respId ? trimTo(input.responsible?.name, MAX_TEXT) : null;
  let withCreator = true;
  let withFbGroup = true;
  // ไม่ได้เลือก = ไม่อ้างคอลัมน์ของ 190 เลย (ทางเดิม)
  let withResponsible = respId !== null;
  // โค้ดสุ่มอาจชนกันได้ — ลองใหม่ไม่กี่ครั้งแทนที่จะปล่อยพัง
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const base = [postingId, trimTo(input.channelId, 64), trimTo(input.label, MAX_TEXT), makeLinkCode(), trimTo(input.note, MAX_TEXT)];
    try {
      let rows: LinkRow[];
      if (withCreator) {
        const vals: unknown[] = [...base, validUser, trimTo(input.createdByName, MAX_TEXT)];
        let cols = 'posting_id, channel_id, channel_label, code, note, created_by_user_id, created_by_name';
        if (withFbGroup) {
          cols += ', fb_group_id';
          vals.push(fbGroupId);
        }
        // ชื่อบนลิงก์ = ผู้รับผิดชอบที่เลือก › คนกด (ตัวตัดสินเดียวกับ linkOwnerSql)
        let ownerId = '$6::uuid';
        let ownerName = `nullif(btrim($7::text), '')`;
        if (withResponsible) {
          cols += ', responsible_user_id, responsible_name';
          vals.push(respId, respName);
          ownerId = `coalesce($${vals.length - 1}::uuid, $6::uuid)`;
          ownerName = `coalesce(nullif(btrim($${vals.length}::text), ''), nullif(btrim($7::text), ''))`;
        }
        ({ rows } = await dbQuery<LinkRow>(
          `INSERT INTO ${linksTable} (${cols})
           VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')})
           RETURNING id, posting_id, channel_id, channel_label, code, note, hit_count, created_at,${withFbGroup ? ' fb_group_id,' : ''}
                     coalesce((SELECT coalesce(nullif(btrim(u.nickname), ''), nullif(btrim(u.full_name), '')) FROM ${usersTable} u WHERE u.id = ${ownerId}),
                              ${ownerName}) AS creator_name`,
          vals,
        ));
      } else {
        ({ rows } = await dbQuery<LinkRow>(
          `INSERT INTO ${linksTable} (posting_id, channel_id, channel_label, code, note)
           VALUES ($1,$2,$3,$4,$5)
           RETURNING id, posting_id, channel_id, channel_label, code, note, hit_count, created_at`,
          base,
        ));
      }
      return mapLink(rows[0]);
    } catch (e) {
      // ยังไม่รัน 190 — ไม่จำผู้รับผิดชอบที่เลือก · 173 — ไม่จำรหัสกลุ่ม · 170 — ไม่จำคนสร้าง (สร้างลิงก์ได้ทุกกรณี)
      if (withResponsible && isUndefinedColumn(e)) {
        withResponsible = false;
        attempt -= 1;
        continue;
      }
      if (withFbGroup && isUndefinedColumn(e)) {
        withFbGroup = false;
        attempt -= 1;
        continue;
      }
      if (withCreator && isUndefinedColumn(e)) {
        withCreator = false;
        attempt -= 1;
        continue;
      }
      if (isPgUniqueViolation(e) && attempt < 4) continue;
      throw e;
    }
  }
  throw new Error('Gen link ไม่สำเร็จ');
}

/** ฟิลด์เนื้อหาที่แก้ไขได้ — ดู updateRecruitPosting ว่าทำไมไม่มี jobId/standaloneKind/departmentCode */
export type UpdatePostingPatch = {
  title?: string;
  detail?: string | null;
  locationText?: string | null;
  salaryText?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
};

/** ฟิลด์เนื้อหาที่แก้ไขได้ → คอลัมน์ · ที่เดียวที่ตัดสินว่าอะไรแก้ได้ */
const EDITABLE_POSTING_COLUMNS = {
  title: 'title',
  detail: 'detail',
  locationText: 'location_text',
  salaryText: 'salary_text',
  contactName: 'contact_name',
  contactPhone: 'contact_phone',
} as const satisfies Record<keyof UpdatePostingPatch, string>;

/** ความยาวสูงสุดของแต่ละฟิลด์ — ต้องตรงกับตอน createRecruitPosting */
const POSTING_FIELD_MAX: Record<keyof UpdatePostingPatch, number> = {
  title: MAX_TEXT,
  detail: MAX_LONG_TEXT,
  locationText: MAX_TEXT,
  salaryText: MAX_TEXT,
  contactName: MAX_TEXT,
  contactPhone: 64,
};

/**
 * แก้เนื้อหาประกาศ (mockup rev.3 ข้อ 04 — ปุ่ม "แก้ไข" บนการ์ด)
 *
 * แก้ได้เฉพาะ "เนื้อหาที่ผู้สมัครเห็น" — **jobId / standaloneKind / departmentCode แก้ไม่ได้**
 * เพราะสามตัวนั้นเป็นตัวกำหนดสิทธิ์การมองเห็น (BU scope) ถ้าเปิดให้แก้ จะย้ายประกาศ
 * ข้าม BU ได้ผ่านการ PATCH ทั้งที่ตอนสร้างมีการกันไว้แล้วที่ handler
 * ย้าย BU ของประกาศลอยใช้ `moveStandalonePostingBu` (เส้นแยก เช็กสิทธิ์ BU ปลายทาง + จด audit · 24 พ.ย. 2569)
 *
 * ส่งฟิลด์ไหนมาแก้เฉพาะฟิลด์นั้น (undefined = ไม่แตะ) · title ว่างไม่ได้
 * คืน null เมื่อไม่มีฟิลด์ให้แก้ หรือหา id ไม่เจอ
 */
export async function updateRecruitPosting(
  id: string,
  patch: UpdatePostingPatch,
): Promise<RecruitPosting | null> {
  const sets: string[] = [];
  const params: unknown[] = [];

  for (const [key, column] of Object.entries(EDITABLE_POSTING_COLUMNS) as Array<
    [keyof UpdatePostingPatch, string]
  >) {
    const value = patch[key];
    if (value === undefined) continue;
    const cleaned = trimTo(value, POSTING_FIELD_MAX[key]);
    // หัวข้อเป็นชื่อประกาศที่ผู้สมัครเห็น ปล่อยว่างแล้วการ์ดจะไม่มีชื่อ
    if (key === 'title' && !cleaned) throw new Error('ต้องระบุหัวข้อประกาศ');
    params.push(cleaned);
    sets.push(`${column} = $${params.length}`);
  }

  if (sets.length === 0) return null;
  params.push(id);
  const { rows } = await dbQuery<{ id: string }>(
    `UPDATE ${postingsTable} SET ${sets.join(', ')}, updated_at = now()
      WHERE id = $${params.length}
      RETURNING id`,
    params,
  );
  if (rows.length === 0) return null;
  // อ่านกลับผ่าน getRecruitPosting เพื่อให้ได้ links + applicationCount ครบเหมือนเส้นอื่น
  return getRecruitPosting(id);
}

/**
 * ย้าย BU ของประกาศลอย (ไม่ผูกใบขอ) พร้อมผู้สมัครที่มาจากประกาศนี้ — เจ้าของ 24 พ.ย. 2569
 * (กล่องใหม่เคยถูกตั้ง LBD ให้เอง ⇒ ผู้สมัครพนักงานสวนไปอยู่ LBD ทีม LM มองไม่เห็น · แก้ได้จากหน้าจอแทนการแก้ฐานมือ)
 * ประกาศผูกใบขอย้ายไม่ได้ (BU ตามใบขอ) · ธุรกรรมเดียว · ผู้สมัครที่ถูกย้ายไป BU อื่นแล้ว (ไม่ใช่ BU เดิมของประกาศ) ไม่แตะ
 * คนเรียกเช็กสิทธิ์ BU ต้นทาง/ปลายทาง + จด audit
 */
export async function moveStandalonePostingBu(
  id: string,
  toBu: string,
): Promise<{ from: string | null; to: string; applications: number } | null> {
  return dbTransaction(async (client) => {
    const cur = await client.query<{ job_id: string | null; department_code: string | null }>(
      `SELECT job_id, department_code FROM ${postingsTable} WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const p = cur.rows[0];
    if (!p) return null;
    if (p.job_id) throw new Error('ประกาศที่ผูกใบขอ ใช้ BU ตามใบขอ ย้ายไม่ได้');
    const from = p.department_code;
    if ((from || '').toUpperCase() === toBu) return { from, to: toBu, applications: 0 };
    await client.query(`UPDATE ${postingsTable} SET department_code = $2, updated_at = now() WHERE id = $1`, [id, toBu]);
    const apps = await client.query(
      `UPDATE ${applicationsTable} a SET department_code = $2
        WHERE (a.posting_id = $1 OR a.link_id IN (SELECT l.id FROM ${linksTable} l WHERE l.posting_id = $1))
          AND a.department_code IS NOT DISTINCT FROM $3`,
      [id, toBu, from],
    );
    return { from, to: toBu, applications: apps.rowCount ?? 0 };
  });
}

export async function setPostingStatus(id: string, status: 'open' | 'closed'): Promise<boolean> {
  const { rows } = await dbQuery<{ id: string }>(
    `UPDATE ${postingsTable} SET status = $2, updated_at = now() WHERE id = $1 RETURNING id`,
    [id, status],
  );
  return rows.length > 0;
}

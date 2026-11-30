/**
 * ═══ อายุที่ AI ไม่โทร — ตั้งได้แยกตาม BU (เจ้าของ 30 พ.ย. 2569 "ปรับเรื่องอายุที่จะไม่ส่งโทรหน่อย ขอหน้าตั้งค่าหน่อย" · Choice "แยกตาม BU") ═══
 *
 * เดิมตายตัว 58 ปีขึ้นไป (5 ต.ค. 2569) · ตั้งที่ ตั้งค่า › อายุที่ AI ไม่โทร · เก็บใน `app_ai_age_policy` (migration 204)
 * ค่าเริ่ม = ทุก BU 58 (พฤติกรรมเดิมเป๊ะ) · ช่องว่าง = ไม่กันตามอายุ · ใบที่ไม่รู้ BU ใช้ "ค่ากลาง"
 * ไม่รู้อายุ = ไม่ถือว่าเกิน (ส่ง AI ได้ตามเดิม)
 *
 * 🔴 ตัวตัดสินที่เดียว: `overAgeMinFor` / `isOverAgeFor` — ฝั่ง server โหลดค่าก่อนตัดสิน (`aiAgePolicyStore.ts`)
 *    หน้าเว็บโหลดตอนเปิด (`useAiAgePolicy`) แล้วตั้งค่ากลางของโมดูลนี้ ให้ฟังก์ชันเดิม `isOverAge` ใช้ค่าเดียวกัน
 */

export const AI_AGE_BUS = ['LBD', 'LBA', 'LM', 'DS', 'SN'] as const;
export type AiAgeBu = (typeof AI_AGE_BUS)[number];

export type AiAgePolicy = {
  /** ค่ากลาง — ใบที่ไม่รู้ BU · null = ไม่กัน */
  fallback: number | null;
  /** อายุตั้งแต่เท่านี้ขึ้นไป AI ไม่โทร ต่อ BU · null = ไม่กัน */
  byBu: Record<AiAgeBu, number | null>;
};

export const DEFAULT_OVER_AGE = 58;
export const DEFAULT_AI_AGE_POLICY: AiAgePolicy = {
  fallback: DEFAULT_OVER_AGE,
  byBu: { LBD: DEFAULT_OVER_AGE, LBA: DEFAULT_OVER_AGE, LM: DEFAULT_OVER_AGE, DS: DEFAULT_OVER_AGE, SN: DEFAULT_OVER_AGE },
};

const MIN_AGE = 15;
const MAX_AGE = 99;

/**
 * เลขอายุจากหน้าตั้งค่า → จำนวนเต็ม 15–99 · เว้นว่าง = null (ไม่กัน)
 * 🔴 อ่านไม่ออก/นอกช่วง = ค่าเริ่ม 58 ไม่ใช่ "ไม่กัน" — ข้อมูลเสียต้องไม่ทำให้ AI โทรหาคนที่ตั้งไว้ว่าไม่โทร
 */
function cleanAge(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isInteger(n) || n < MIN_AGE || n > MAX_AGE) return DEFAULT_OVER_AGE;
  return n;
}

/** payload ในฐาน → ค่าที่ใช้ได้ · ไม่มี payload = ค่าเริ่ม (58 ทุก BU) · ช่องที่ไม่ส่งมา = ใช้ค่าเริ่มของช่องนั้น */
export function normalizeAiAgePolicy(raw: unknown): AiAgePolicy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_AI_AGE_POLICY;
  const r = raw as Record<string, unknown>;
  const by = r.byBu && typeof r.byBu === 'object' && !Array.isArray(r.byBu) ? (r.byBu as Record<string, unknown>) : {};
  const byBu = Object.fromEntries(
    AI_AGE_BUS.map((b) => [b, b in by ? cleanAge(by[b]) : DEFAULT_AI_AGE_POLICY.byBu[b]]),
  ) as Record<AiAgeBu, number | null>;
  return { fallback: 'fallback' in r ? cleanAge(r.fallback) : DEFAULT_OVER_AGE, byBu };
}

/** รหัส BU ของใบ (LBD · LBA · LM/LML · DS/DSL · SN/SNJ) → BU ในหน้าตั้งค่า · ไม่รู้ = null */
export function aiAgeBuOf(bu: string | null | undefined): AiAgeBu | null {
  const c = (bu ?? '').trim().toUpperCase();
  if (c === 'LML') return 'LM';
  if (c === 'DSL') return 'DS';
  if (c === 'SNJ') return 'SN';
  return (AI_AGE_BUS as readonly string[]).includes(c) ? (c as AiAgeBu) : null;
}

/** อายุขั้นต่ำที่ AI ไม่โทรของ BU นี้ · null = BU นี้ไม่กันตามอายุ */
export function overAgeMinFor(bu: string | null | undefined, policy: AiAgePolicy): number | null {
  const b = aiAgeBuOf(bu);
  return b ? policy.byBu[b] : policy.fallback;
}

export function isOverAgeFor(age: number | string | null | undefined, bu: string | null | undefined, policy: AiAgePolicy): boolean {
  const min = overAgeMinFor(bu, policy);
  if (min == null) return false;
  const n = typeof age === 'string' ? Number(age.trim()) : age;
  return typeof n === 'number' && Number.isFinite(n) && n >= min;
}

/** เหตุผลบนจอ/ในผลส่ง — บอกเลขตามที่ตั้งจริงของ BU นั้น */
export function overAgeReasonFor(bu: string | null | undefined, policy: AiAgePolicy): string {
  const min = overAgeMinFor(bu, policy);
  return min == null ? 'อายุเกิน AI ไม่โทร' : `อายุ ${min} ปีขึ้นไป AI ไม่โทร`;
}

/**
 * SQL: ใบนี้ "ไม่เกินอายุ" ตามค่าที่ตั้ง · `buExpr` = นิพจน์ BU ของใบ (เช่น `appBuSql('a')` คืน LBD/LBA/LM/DS/SN)
 * ไม่รู้อายุ = ผ่าน · ค่าเป็นตัวเลขที่ normalize แล้ว (ไม่ใช่ข้อความจากผู้ใช้) จึงฝังลง SQL ได้
 */
export function ageOkSql(ageExpr: string, buExpr: string, policy: AiAgePolicy): string {
  const lit = (n: number | null) => (n == null ? 'null' : String(Math.round(n)));
  const cases = AI_AGE_BUS.map((b) => `when '${b}' then ${lit(policy.byBu[b])}`).join(' ');
  return `(${ageExpr} is null or coalesce(${ageExpr} < (case ${buExpr} ${cases} else ${lit(policy.fallback)} end), true))`;
}

// ── ค่าปัจจุบันของโมดูล (หน้าเว็บโหลดครั้งเดียวตอนเปิด · server โหลดก่อนตัดสิน) ──
let current: AiAgePolicy = DEFAULT_AI_AGE_POLICY;
export function setCurrentAiAgePolicy(p: AiAgePolicy): void {
  current = p;
}
export function currentAiAgePolicy(): AiAgePolicy {
  return current;
}

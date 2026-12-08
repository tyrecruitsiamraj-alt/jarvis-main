import { BENEFIT_LABEL_MAX, BENEFIT_LINE_MAX, INCOME_LABEL_MAX } from '../../src/lib/incomeBreakdown.js';
import { cleanPayCycles, type PayCycle } from '../../src/lib/payCycle.js';
import { cleanRequirementLines, POST_SCHEDULE_MAX, PUBLIC_POST_TEXT_MAX } from '../../src/lib/postText.js';
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import {
  cleanRequestLeadRulesOverride,
  type RequestLeadRulesOverride,
} from '../../src/lib/requestLeadKind.js';

const table = tableInAppSchema('siamraj_unit_notes');
const MAX_NOTE_LENGTH = 2000;

/** override ฟิลด์ใบขอที่ผู้ใช้แก้เอง (persist) — null/undefined = ใช้ค่าจาก ERP ตามเดิม */
export type UnitBranchOverride = {
  branch_id?: string;
  branch_name_clean: string;
  address_raw?: string | null;
  road?: string | null;
  subdistrict?: string | null;
  requested_qty: number;
  district_hint: string | null;
  province_hint: string | null;
  postal_code?: string | null;
  lat?: number | null;
  lng?: number | null;
  geocode_status?: 'unverified' | 'estimated' | 'confirmed' | 'not_found';
};
export type UnitFieldOverrides = {
  age_min?: number | null;
  age_max?: number | null;
  gender?: string | null;
  branches?: UnitBranchOverride[] | null;
  /**
   * ที่อยู่ที่เจ้าหน้าที่แก้เอง (17 ส.ค. 2569) — ที่อยู่จาก ERP เป็นข้อความก้อนเดียว
   * ตัวถอดจังหวัด/อำเภอเดาผิดได้ ประกาศจึงขึ้นพื้นที่ผิดแล้วคนในพื้นที่หาไม่เจอ
   */
  province?: string | null;
  district?: string | null;
  subdistrict?: string | null;
  /**
   * รายได้รวมที่เจ้าหน้าที่แก้เอง — ทับเลขที่โชว์บนประกาศเท่านั้น
   * ⚠️ **ไม่แตะอัตราจ่ายใน ERP** และไม่ใช่ตัวที่ AI ใช้คิดค่าแรง
   */
  total_income?: number | null;
  /**
   * สวัสดิการเพิ่มเติม — ตั้งแต่ 20 ส.ค. 2569 เก็บเป็น**ข้อความอิสระ** (เจ้าของเคาะ
   * "Freetext ล้วน จำกัดจำนวน") · ค่าเก่าที่เป็นคีย์จาก `extraBenefits.ts` ยังอ่านได้
   * (ฝั่งแสดงแปลงคีย์เก่า → คำอ่านให้เอง)
   */
  benefits?: string[] | null;
  /** รอบรับเงิน (4 ต.ค. 2569 — ย้ายออกจากสวัสดิการ) · กติกาอยู่ `src/lib/payCycle.ts` */
  pay_cycles?: PayCycle[] | null;
  /**
   * วันเวลาทำงานที่เจ้าหน้าที่แก้เอง (6 ต.ค. 2569 · วางข้อความโพสต์แล้วเติมช่อง) — ทับ `work_schedule` จาก ERP
   * เฉพาะที่โชว์บนประกาศ · null = ใช้ค่า ERP · เพดาน `POST_SCHEDULE_MAX` (`src/lib/postText.ts`)
   */
  work_schedule?: string | null;
  /** คุณสมบัติผู้สมัคร (6 ต.ค. 2569) — เช่น "มีประสบการณ์ขับรถนาย 1 ปีขึ้นไป" · เพดาน `POST_REQUIREMENT_*` */
  requirements?: string[] | null;
  /** รายละเอียดงาน (6 ต.ค. 2569) — จุดรับนาย · จุดส่งนาย · รถที่ใช้ · เพดานเดียวกับคุณสมบัติ */
  job_details?: string[] | null;
  /** ข้อความประกาศที่แก้ใน Autopost (28 ต.ค. 2569) — ขึ้นหน้าสมัครด้วย · null = ไม่ได้แก้ */
  post_caption?: string | null;
  /**
   * ข้อความโพสต์ที่แก้ในป๊อปสั่งโพสต์ (เจ้าของ 8 ธ.ค. 2569 "ถ้าแก้เม้นก็ไม่แก้ที่ผู้สมัครจะเห็นด้วยได้ไหม" → Choice แยกกัน
   * + ปุ่ม "แก้ในการ์ดผู้สมัครด้วย") — ใช้โพสต์อย่างเดียว ไม่ขึ้นหน้าสมัคร · null = ใช้ข้อความที่ระบบร่าง · ไม่มีคีย์ = ใบเก่า ใช้ post_caption
   */
  post_text?: string | null;
  /**
   * รายได้แบบแยกส่วนที่เจ้าหน้าที่ตั้งเอง (20 ส.ค. 2569) — ทับ breakdown อัตโนมัติ
   * จาก ERP เฉพาะที่โชว์บนประกาศ · กติกา/เพดานอยู่ที่ `src/lib/incomeBreakdown.ts`
   */
  income?: {
    period: 'daily' | 'monthly';
    lines: { label: string; amount: number }[];
    total: number | null;
  } | null;
  /**
   * เกณฑ์ความเร่งเฉพาะใบ (10 ก.ย. 2569) — เส้นแบ่งฉุกเฉิน/ล่วงหน้า + วันที่ให้หาคนแยกประเภท
   * มีคีย์นี้ = ใบนี้ไม่ใช้ค่ากลาง (แดชบอร์ดดึงเฉพาะใบที่มีคีย์นี้มาคำนวณทับ)
   */
  lead_rules?: RequestLeadRulesOverride | null;
  /**
   * 🔴 หน้าสาธารณะเห็นช่องไหนบ้าง (เจ้าของเคาะ 22 ก.ย. 2569 นิยามกล่องงานข้อ 3:
   * *"อยากให้ที่ไปหน้าสาธารณะเห็นอะไรบ้าง มีช่องให้ติ๊ก ๆ"*)
   *
   * `false` = ซ่อนช่องนั้นทั้งช่องบนหน้าสมัคร (ไม่ใช่ล้างค่า — ค่ายังอยู่ในฐาน)
   * **ไม่มีคีย์ / ไม่มี object = โชว์ทุกช่อง** (ของเดิมทุกใบไม่เปลี่ยนพฤติกรรม)
   * ⚠️ คุมเฉพาะการแสดงผลหน้าสาธารณะ — ไม่แตะข้อมูลที่ส่งให้ AI โทร
   */
  public_visibility?: {
    income?: boolean;
    benefits?: boolean;
    ot?: boolean;
    boss_nationality?: boolean;
    required_date?: boolean;
    /** รายได้เฉลี่ย (ยอดสุทธิของคนเก่าในไซต์นี้ · 5 ต.ค. 2569) */
    average_income?: boolean;
  } | null;
  /**
   * รายได้ที่ผู้สมัครเห็น + AI พูด (เจ้าของ Choice 14 ต.ค. 2569 "เลือกทีละใบขอ" · "AI ต้องตาม")
   * 'total' = รายได้รวม · 'average' = รายได้เฉลี่ย · null/ไม่มี = ทั้งสอง (ค่าเริ่ม) · ฐานเงินเดือนขึ้นเสมอ
   */
  income_shown?: 'total' | 'average' | null;
};

export type UnitNote = {
  request_no: string;
  note: string | null;
  send_replacement: boolean | null;
  /** ส่งคนแทนแบบ Spare (27 ต.ค. 2569) — true เมื่อ send_replacement true เท่านั้น */
  replacement_spare: boolean;
  parser_override_text: string | null;
  field_overrides: UnitFieldOverrides | null;
  updated_at: string | null;
};

type Row = {
  request_no: string;
  note: string | null;
  send_replacement?: boolean | null;
  replacement_spare?: boolean | null;
  parser_override_text?: string | null;
  field_overrides?: UnitFieldOverrides | string | null;
  updated_at: string | Date | null;
};

const optionalColumns = ['send_replacement', 'replacement_spare', 'parser_override_text', 'field_overrides'] as const;
type OptionalColumn = (typeof optionalColumns)[number];
const columnExists: Partial<Record<OptionalColumn, boolean>> = {};

function isMissingNotesTable(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /siamraj_unit_notes/i.test(msg) && /(does not exist|relation)/i.test(msg);
}

async function hasColumn(col: OptionalColumn): Promise<boolean> {
  if (columnExists[col] !== undefined) return columnExists[col] as boolean;
  try {
    await dbQuery(`select ${col} from ${table} limit 0`);
    columnExists[col] = true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if ((new RegExp(col, 'i').test(msg) && /(does not exist|column)/i.test(msg)) || isMissingNotesTable(e)) {
      columnExists[col] = false;
    } else {
      throw e;
    }
  }
  return columnExists[col] as boolean;
}

function toIso(v: string | Date | null): string | null {
  if (v == null) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function cleanNote(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  if (t.length > MAX_NOTE_LENGTH) throw new Error(`note must be at most ${MAX_NOTE_LENGTH} characters`);
  return t;
}

function cleanParserOverrideText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  if (t.length > MAX_NOTE_LENGTH) throw new Error(`parser_override_text must be at most ${MAX_NOTE_LENGTH} characters`);
  return t;
}

/** sanitize field_overrides ที่รับจาก client ให้เก็บเฉพาะ shape ที่รู้จัก */
export function cleanFieldOverrides(v: unknown): UnitFieldOverrides | null {
  if (v == null) return null;
  const src = typeof v === 'string' ? safeParse(v) : v;
  if (!src || typeof src !== 'object') return null;
  const o = src as Record<string, unknown>;
  const out: UnitFieldOverrides = {};

  const numOrNull = (x: unknown) => {
    if (x == null || x === '') return null;
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  };
  if ('age_min' in o) out.age_min = numOrNull(o.age_min);
  if ('age_max' in o) out.age_max = numOrNull(o.age_max);
  if ('gender' in o) out.gender = typeof o.gender === 'string' && o.gender.trim() ? o.gender.trim() : null;

  // ที่อยู่ที่แก้เอง — ตัดความยาวกันคนวางข้อความทั้งย่อหน้ามา
  const textOrNull = (x: unknown, max = 120) =>
    typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null;
  if ('province' in o) out.province = textOrNull(o.province);
  if ('district' in o) out.district = textOrNull(o.district);
  if ('subdistrict' in o) out.subdistrict = textOrNull(o.subdistrict);

  // รายได้รวม — ติดลบไม่ได้ · 0 แปลว่า "ตั้งใจให้เป็นศูนย์" ต่างจาก null ที่แปลว่าใช้ค่า ERP
  if ('total_income' in o) {
    const n = numOrNull(o.total_income);
    out.total_income = n === null ? null : Math.max(0, Math.trunc(n));
  }

  // สวัสดิการ — freetext จำกัดจำนวน · เพดานเดียวกับหน้าเว็บ (`BENEFIT_LINE_MAX` × `BENEFIT_LABEL_MAX`)
  // 4 ต.ค. 2569 เจ้าของสั่งเลิกล็อก 5 รายการ (เดิม 5 × 30)
  if ('benefits' in o) {
    if (!Array.isArray(o.benefits)) {
      out.benefits = null;
    } else {
      const seen = new Set<string>();
      const lines: string[] = [];
      for (const b of o.benefits) {
        if (typeof b !== 'string') continue;
        const t = b.trim().slice(0, BENEFIT_LABEL_MAX);
        if (!t || seen.has(t)) continue;
        seen.add(t);
        lines.push(t);
        if (lines.length >= BENEFIT_LINE_MAX) break;
      }
      out.benefits = lines;
    }
  }

  if ('pay_cycles' in o) {
    const cycles = cleanPayCycles(o.pay_cycles);
    out.pay_cycles = cycles.length > 0 ? cycles : null;
  }

  // วันเวลาทำงาน + คุณสมบัติ (6 ต.ค. 2569) — เพดานเดียวกับหน้าเว็บ (`src/lib/postText.ts`)
  if ('work_schedule' in o) out.work_schedule = textOrNull(o.work_schedule, POST_SCHEDULE_MAX);
  if ('requirements' in o) {
    const req = cleanRequirementLines(o.requirements);
    out.requirements = req.length > 0 ? req : null;
  }
  if ('job_details' in o) {
    const det = cleanRequirementLines(o.job_details);
    out.job_details = det.length > 0 ? det : null;
  }
  if ('post_caption' in o) out.post_caption = textOrNull(o.post_caption, PUBLIC_POST_TEXT_MAX);
  if ('post_text' in o) out.post_text = textOrNull(o.post_text, PUBLIC_POST_TEXT_MAX);

  // เกณฑ์ความเร่งเฉพาะใบ — กติกา/เพดานอยู่ที่ src/lib/requestLeadKind.ts ที่เดียว
  // (หน้าเว็บกับฝั่ง API ต้อง sanitize ด้วยตัวเดียวกัน ไม่งั้นค่าที่บันทึกได้อาจคำนวณไม่ได้)
  if ('lead_rules' in o) out.lead_rules = cleanRequestLeadRulesOverride(o.lead_rules);

  // รายได้แบบแยกส่วน — เพดานเดียวกับ src/lib/incomeBreakdown.ts (10 รายการ × 30 ตัวอักษร)
  if ('income' in o) {
    const inc = o.income;
    if (!inc || typeof inc !== 'object') {
      out.income = null;
    } else {
      const io = inc as Record<string, unknown>;
      const lines: { label: string; amount: number }[] = [];
      if (Array.isArray(io.lines)) {
        for (const item of io.lines) {
          if (!item || typeof item !== 'object') continue;
          const r = item as Record<string, unknown>;
          const label = typeof r.label === 'string' ? r.label.trim().slice(0, INCOME_LABEL_MAX) : '';
          const amount = Number(r.amount);
          if (!label || !Number.isFinite(amount) || amount <= 0) continue;
          lines.push({ label, amount: Math.trunc(amount) });
          if (lines.length >= 10) break;
        }
      }
      if (lines.length === 0) {
        out.income = null;
      } else {
        const totalRaw = Number(io.total);
        out.income = {
          period: io.period === 'daily' ? 'daily' : 'monthly',
          lines,
          total: Number.isFinite(totalRaw) && totalRaw > 0 ? Math.trunc(totalRaw) : null,
        };
      }
    }
  }

  if ('branches' in o) {
    if (!Array.isArray(o.branches)) {
      out.branches = null;
    } else {
      out.branches = o.branches
        .map((b): UnitBranchOverride | null => {
          if (!b || typeof b !== 'object') return null;
          const row = b as Record<string, unknown>;
          const name = typeof row.branch_name_clean === 'string' ? row.branch_name_clean.trim() : '';
          if (!name) return null;
          return {
            branch_id:
              typeof row.branch_id === 'string' && row.branch_id.trim()
                ? row.branch_id.trim().slice(0, 120)
                : undefined,
            branch_name_clean: name.slice(0, 200),
            address_raw:
              typeof row.address_raw === 'string' && row.address_raw.trim()
                ? row.address_raw.trim().slice(0, 500)
                : null,
            road:
              typeof row.road === 'string' && row.road.trim() ? row.road.trim().slice(0, 200) : null,
            subdistrict:
              typeof row.subdistrict === 'string' && row.subdistrict.trim()
                ? row.subdistrict.trim().slice(0, 120)
                : null,
            requested_qty: Math.max(0, Math.floor(numOrNull(row.requested_qty) ?? 0)),
            district_hint:
              typeof row.district_hint === 'string' && row.district_hint.trim()
                ? row.district_hint.trim().slice(0, 120)
                : null,
            province_hint:
              typeof row.province_hint === 'string' && row.province_hint.trim()
                ? row.province_hint.trim().slice(0, 120)
                : null,
            postal_code:
              typeof row.postal_code === 'string' && row.postal_code.trim()
                ? row.postal_code.trim().slice(0, 10)
                : null,
            lat: numOrNull(row.lat),
            lng: numOrNull(row.lng),
            geocode_status:
              typeof row.geocode_status === 'string' &&
              ['unverified', 'estimated', 'confirmed', 'not_found'].includes(row.geocode_status)
                ? (row.geocode_status as UnitBranchOverride['geocode_status'])
                : 'unverified',
          };
        })
        .filter((x): x is UnitBranchOverride => Boolean(x))
        .slice(0, 50);
    }
  }

  if ('public_visibility' in o) {
    const pv = o.public_visibility;
    if (!pv || typeof pv !== 'object') {
      out.public_visibility = null;
    } else {
      const src = pv as Record<string, unknown>;
      const vis: NonNullable<UnitFieldOverrides['public_visibility']> = {};
      // เก็บเฉพาะคีย์ที่รู้จัก และเฉพาะที่เป็น false (true = ค่าเริ่ม ไม่ต้องเก็บ กันบวม)
      for (const key of ['income', 'benefits', 'ot', 'boss_nationality', 'average_income'] as const) {
        if (key in src && src[key] === false) vis[key] = false;
      }
      out.public_visibility = Object.keys(vis).length > 0 ? vis : null;
    }
  }

  if ('income_shown' in o) {
    out.income_shown = o.income_shown === 'total' || o.income_shown === 'average' ? o.income_shown : null;
  }

  return Object.keys(out).length > 0 ? out : null;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function readFieldOverrides(v: UnitFieldOverrides | string | null | undefined): UnitFieldOverrides | null {
  if (v == null) return null;
  if (typeof v === 'string') return (safeParse(v) as UnitFieldOverrides) ?? null;
  return v;
}

function mapRow(r: Row, cols: Record<OptionalColumn, boolean>): UnitNote {
  return {
    request_no: r.request_no,
    note: r.note,
    send_replacement: cols.send_replacement ? (r.send_replacement ?? null) : null,
    replacement_spare: cols.replacement_spare ? r.replacement_spare === true : false,
    parser_override_text: cols.parser_override_text ? (r.parser_override_text ?? null) : null,
    field_overrides: cols.field_overrides ? readFieldOverrides(r.field_overrides) : null,
    updated_at: toIso(r.updated_at),
  };
}

async function resolveCols(): Promise<Record<OptionalColumn, boolean>> {
  const [send_replacement, replacement_spare, parser_override_text, field_overrides] = await Promise.all([
    hasColumn('send_replacement'),
    hasColumn('replacement_spare'),
    hasColumn('parser_override_text'),
    hasColumn('field_overrides'),
  ]);
  return { send_replacement, replacement_spare, parser_override_text, field_overrides };
}

function selectColumns(cols: Record<OptionalColumn, boolean>): string {
  return ['request_no', 'note', ...optionalColumns.filter((c) => cols[c]), 'updated_at'].join(', ');
}

export async function getUnitNote(requestNo: string): Promise<UnitNote | null> {
  const key = requestNo.trim();
  if (!key) return null;
  const cols = await resolveCols();
  const { rows } = await dbQuery<Row>(
    `select ${selectColumns(cols)} from ${table} where request_no = $1`,
    [key],
  );
  return rows[0] ? mapRow(rows[0], cols) : null;
}

export async function getUnitNotesMap(requestNos: string[]): Promise<Map<string, UnitNote>> {
  const keys = [...new Set(requestNos.map((r) => (r || '').trim()).filter(Boolean))];
  const map = new Map<string, UnitNote>();
  if (keys.length === 0) return map;
  const cols = await resolveCols();
  const { rows } = await dbQuery<Row>(
    `select ${selectColumns(cols)} from ${table} where request_no = ANY($1::text[])`,
    [keys],
  );
  for (const r of rows) map.set(r.request_no, mapRow(r, cols));
  return map;
}

/**
 * ใบที่**ตั้งเกณฑ์ความเร่งเอง** ทั้งหมด — คีย์คือเลขที่ใบขอดิบจาก ERP
 *
 * ทำไมไม่ดึงตามรายการใบที่ถาม: แดชบอร์ดถามทีละงวดครั้งละหลายพันใบ ส่งเลขทั้งกอง
 * เข้า `ANY($1)` เปลืองเปล่า ๆ ในเมื่อใบที่ตั้งเกณฑ์เองมีไม่กี่ใบ — ดึงทั้งชุดทีเดียวถูกกว่า
 *
 * ⚠️ ฐานที่ยังไม่มีคอลัมน์ `field_overrides` (migration < 102) ต้องได้ Map ว่าง
 * ไม่ใช่ error — แดชบอร์ดต้องขึ้นได้เสมอด้วยค่ากลาง
 */
export async function getLeadRulesOverrideMap(): Promise<Map<string, RequestLeadRulesOverride>> {
  const map = new Map<string, RequestLeadRulesOverride>();
  try {
    if (!(await hasColumn('field_overrides'))) return map;
    const { rows } = await dbQuery<{ request_no: string; field_overrides: unknown }>(
      `select request_no, field_overrides from ${table}
        where field_overrides ? 'lead_rules'`,
    );
    for (const r of rows) {
      const fo = readFieldOverrides(r.field_overrides as UnitFieldOverrides | string | null);
      const rules = cleanRequestLeadRulesOverride(fo?.lead_rules);
      if (rules) map.set(String(r.request_no).trim(), rules);
    }
  } catch (e) {
    // เกณฑ์เฉพาะใบเป็นของเสริม — อ่านไม่ได้ก็ต้องได้ค่ากลาง ไม่ใช่แดชบอร์ดล่ม
    if (!isMissingNotesTable(e)) throw e;
  }
  return map;
}

/**
 * แนบเกณฑ์ความเร่งเฉพาะใบลงบนรายการใบขอ — เรียกที่ `listSiamrajUnitRequests` จุดเดียว
 * เพื่อให้**ทุกเส้นที่ดึงใบขอ**ใช้เกณฑ์เดียวกัน (หน้าแรก · Matching · office-team · worker)
 *
 * 🔴 **ต้องแนบหลังชั้น cache เสมอ** — ถ้าแนบก่อน ค่าที่เจ้าของเพิ่งแก้ที่หน้าใบขอจะไม่มีผล
 * จนกว่า cache จะหมดอายุ (คนแก้แล้วเห็นเลขเดิมคือคนเลิกเชื่อหน้าจอ)
 *
 * ⚠️ **ล้างค่าเมื่อไม่มี override ด้วย** ไม่ใช่แค่เซ็ตตอนมี — object ที่ค้างใน cache
 * เคยถูกแนบไว้รอบก่อน ถ้าไม่ล้าง เกณฑ์ที่ถูกลบไปแล้วจะยังมีผลอยู่
 */
export async function attachLeadRules(items: unknown[]): Promise<void> {
  const list = items as Array<Record<string, unknown>>;
  if (list.length === 0) return;
  try {
    const map = await getLeadRulesOverrideMap();
    for (const it of list) {
      const key = String(it.request_no || it.externalId || it.id || '').trim();
      const rules = key ? map.get(key) : undefined;
      if (rules) it.lead_rules = rules;
      else if ('lead_rules' in it) delete it.lead_rules;
    }
  } catch {
    /* เกณฑ์เฉพาะใบเป็นของเสริม — อ่านไม่ได้ก็ใช้ค่ากลาง ไม่ทำให้ฟีดใบขอล่ม */
  }
}

export async function upsertUnitNote(input: {
  requestNo: string;
  note?: unknown;
  send_replacement?: boolean | null;
  replacement_spare?: boolean;
  parser_override_text?: unknown;
  field_overrides?: unknown;
  userId?: string | null;
}): Promise<UnitNote> {
  const key = input.requestNo.trim();
  if (!key) throw new Error('request_no is required');

  const cols = await resolveCols();
  const existing = await getUnitNote(key);

  const note = input.note !== undefined ? cleanNote(input.note) : (existing?.note ?? null);

  // ค่าที่จะเขียน — ถ้าไม่ได้ส่งมาให้คงค่าเดิม
  const values: Record<string, unknown> = { note };
  if (cols.send_replacement) {
    values.send_replacement =
      input.send_replacement !== undefined ? input.send_replacement : (existing?.send_replacement ?? null);
  }
  if (cols.replacement_spare) {
    // Spare ได้เฉพาะใบที่ต้องส่งคนแทน — เปลี่ยนเป็นไม่ส่ง/ยังไม่ระบุ = ล้าง Spare ทิ้ง
    const spare = input.replacement_spare !== undefined ? input.replacement_spare : (existing?.replacement_spare ?? false);
    values.replacement_spare = values.send_replacement === true && spare === true;
  }
  if (cols.parser_override_text) {
    values.parser_override_text =
      input.parser_override_text !== undefined
        ? cleanParserOverrideText(input.parser_override_text)
        : (existing?.parser_override_text ?? null);
  }
  if (cols.field_overrides) {
    const next =
      input.field_overrides !== undefined
        ? cleanFieldOverrides(input.field_overrides)
        : (existing?.field_overrides ?? null);
    // jsonb ต้อง stringify ก่อนส่งเป็น param
    values.field_overrides = next == null ? null : JSON.stringify(next);
  }

  const insertCols = ['request_no', ...Object.keys(values), 'updated_by_user_id', 'updated_at'];
  const params: unknown[] = [key, ...Object.values(values), input.userId ?? null];
  // updated_by_user_id param index = params.length (1-based)
  const updatedByIdx = params.length;
  const finalPlaceholders = insertCols.map((c) => {
    if (c === 'updated_at') return 'now()';
    if (c === 'request_no') return '$1';
    if (c === 'updated_by_user_id') return `$${updatedByIdx}`;
    const idx = Object.keys(values).indexOf(c) + 2;
    return c === 'field_overrides' ? `$${idx}::jsonb` : `$${idx}`;
  });

  const updateSet = [...Object.keys(values), 'updated_by_user_id']
    .map((c) => `${c} = excluded.${c}`)
    .concat('updated_at = now()')
    .join(', ');

  const { rows } = await dbQuery<Row>(
    `
    insert into ${table} (${insertCols.join(', ')})
    values (${finalPlaceholders.join(', ')})
    on conflict (request_no) do update set ${updateSet}
    returning ${selectColumns(cols)}
    `,
    params,
  );
  return mapRow(rows[0], cols);
}

/**
 * ═══ นำเข้าผู้สมัครจาก Excel (เจ้าของสั่ง 1 ต.ค. 2569) ═══
 *
 * เจ้าของ (Choice): *"ทำ Excel ตัวอย่าง + อัปโหลด"* — ดาวน์โหลดไฟล์ตัวอย่าง (ช่องเดียวกับ "เพิ่มข้อมูลผู้สมัคร")
 * → กรอก → อัปโหลด → ดูตัวอย่างก่อนบันทึก · เบอร์ที่สมัครเข้ามาภายใน 14 วันข้าม (กติกาสมัครซ้ำ) ·
 * นำเข้าแล้ว **AI ยังไม่โทร** (เลือกส่งเองจากแท็บผู้สมัคร — fail-safe ไปทางไม่ส่ง)
 *
 * ตรรกะล้วน (ไม่อ่านไฟล์/DB เอง) — API แปลงไฟล์เป็นแถวด้วย SheetJS แล้วส่งเข้ามาที่นี่
 * กติกาต่อแถว = `parseStaffApplication` ตัวเดียวกับปุ่มเพิ่มผู้สมัคร (ข้อความ error เดิม)
 */
import {
  RM_EDUCATION_LEVELS,
  RM_LICENSE_TYPES,
  isRmLicenseType,
} from './recruitRmMasters';
import { parseStaffApplication, type StaffApplicationValue } from './staffApplicationInput';

export type ImportColumnKey =
  | 'first_name'
  | 'last_name'
  | 'phone'
  | 'age'
  | 'gender'
  | 'line_id'
  | 'province'
  | 'district'
  | 'position_interest'
  | 'education'
  | 'license_types';

/** คอลัมน์ของไฟล์ตัวอย่าง — ลำดับเดียวกับฟอร์ม "เพิ่มข้อมูลผู้สมัคร" · `*` = ต้องกรอก */
export const IMPORT_COLUMNS: ReadonlyArray<{ key: ImportColumnKey; header: string; required: boolean }> = [
  { key: 'first_name', header: 'ชื่อ', required: true },
  { key: 'last_name', header: 'นามสกุล', required: true },
  { key: 'phone', header: 'เบอร์โทร', required: true },
  // ไม่บังคับ (เจ้าของ 27 ต.ค. 2569 "ไฟล์นำเข้าไม่มีเอง … ให้ Ai ถามมา") — AI ถามอายุทุกบท แล้วเติมลงใบที่ว่าง (`introCallFill.ts`)
  { key: 'age', header: 'อายุ', required: false },
  { key: 'gender', header: 'เพศ', required: true },
  { key: 'line_id', header: 'LINE ID', required: false },
  { key: 'province', header: 'จังหวัด', required: false },
  { key: 'district', header: 'อำเภอ/เขต', required: false },
  { key: 'position_interest', header: 'ตำแหน่งงานที่สนใจ', required: false },
  { key: 'education', header: 'วุฒิการศึกษา', required: false },
  { key: 'license_types', header: 'ประเภทใบขับขี่', required: false },
];

export const IMPORT_MAX_ROWS = 500;
export const IMPORT_SHEET_NAME = 'ผู้สมัคร';
export const IMPORT_VALUES_SHEET_NAME = 'ค่าที่ใช้ได้';
export const IMPORT_TEMPLATE_FILENAME = 'นำเข้าผู้สมัคร.xlsx';

/** หัวคอลัมน์บนไฟล์ตัวอย่าง — ช่องที่ต้องกรอกต่อท้ายด้วย " *" */
export function importTemplateHeaders(): string[] {
  return IMPORT_COLUMNS.map((c) => (c.required ? `${c.header} *` : c.header));
}

/** ชีต "ค่าที่ใช้ได้" — ตารางค่า ไม่ใช่ประโยคอธิบาย */
export function importValuesSheet(): string[][] {
  // ประเภทเจาะจงถอดแล้ว (เจ้าของ 27 ต.ค. 2569)
  const lists = [['ชาย', 'หญิง'], [...RM_EDUCATION_LEVELS], [...RM_LICENSE_TYPES]];
  const height = Math.max(...lists.map((l) => l.length));
  const rows: string[][] = [['เพศ', 'วุฒิการศึกษา', 'ประเภทใบขับขี่ (หลายใบคั่นด้วย ,)']];
  for (let i = 0; i < height; i += 1) rows.push(lists.map((l) => l[i] ?? ''));
  return rows;
}

const normalizeHeader = (v: unknown): string =>
  String(v ?? '')
    .replace(/\*/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();

/** หาว่าคอลัมน์ไหนอยู่ช่องที่เท่าไหร่ (ทนช่องว่าง/ดอกจัน/ตัวพิมพ์) · ขาดคอลัมน์ที่ต้องมี = บอกชื่อ */
export function mapImportHeader(row: readonly unknown[]): {
  index: Partial<Record<ImportColumnKey, number>>;
  missing: string[];
} {
  const index: Partial<Record<ImportColumnKey, number>> = {};
  const normalized = row.map(normalizeHeader);
  for (const c of IMPORT_COLUMNS) {
    const at = normalized.indexOf(normalizeHeader(c.header));
    if (at >= 0) index[c.key] = at;
  }
  const missing = IMPORT_COLUMNS.filter((c) => c.required && index[c.key] === undefined).map((c) => c.header);
  return { index, missing };
}

/**
 * แถว JSON (คีย์ = `IMPORT_COLUMNS[].key`) → ตารางแบบไฟล์ (หัวคอลัมน์ + แถวข้อมูล) — ปุ่ม "หาผู้สมัครเพิ่ม" ของกล่องลอย (8 ธ.ค. 2569)
 * ส่งต่อให้ `mapImportHeader` + `planImportRows` ตัวเดียวกับไฟล์ ⇒ กติกาต่อแถวชุดเดียว · แถวที่ไม่ใช่ object = แถวว่าง (ไม่ผ่านเอง)
 */
export function importRowsFromJson(list: readonly unknown[]): unknown[][] {
  const header = IMPORT_COLUMNS.map((c) => c.header);
  const data = list.map((r) =>
    IMPORT_COLUMNS.map((c) => {
      const v = r && typeof r === 'object' ? (r as Record<string, unknown>)[c.key] : null;
      return typeof v === 'string' || typeof v === 'number' ? v : '';
    }),
  );
  return [header, ...data];
}

/**
 * เบอร์จากเซลล์ Excel — 🔴 Excel ตัดเลข 0 หน้าเบอร์ทิ้งเมื่อเซลล์เป็นตัวเลข (812345678)
 * ⇒ 9 หลักขึ้นต้น 6/8/9 เติม 0 · ขึ้นต้น 66 (11 หลัก) แปลงเป็น 0 · ที่เหลือส่งตามที่เห็น (ตัวตรวจกลางตัดสิน)
 */
export function normalizeImportPhone(v: unknown): string {
  const digits = String(v ?? '').replace(/\D/g, '');
  if (digits.length === 9 && /^[689]/.test(digits)) return `0${digits}`;
  if (digits.length === 11 && digits.startsWith('66')) return `0${digits.slice(2)}`;
  return digits;
}

export function normalizeImportGender(v: unknown): '' | 'male' | 'female' {
  const t = String(v ?? '').trim().toLowerCase();
  if (t === 'ชาย' || t === 'male' || t === 'm' || t === 'ช') return 'male';
  if (t === 'หญิง' || t === 'female' || t === 'f' || t === 'ญ') return 'female';
  return '';
}

/**
 * อายุจากเซลล์ Excel (เจ้าของ 27 ต.ค. 2569 "เอาเข้า excel มันไม่อ่านอายุ") — 3 แบบที่เคยตกทั้งแถว:
 * "30 ปี" / "อายุ 30" · เลขไทย "๓๐" · เซลล์จัดรูปแบบเป็นวันที่ (พิมพ์ 30 แล้วโชว์ 30/1/1900 → ใช้ค่าดิบ 30)
 * ไม่ใช่ตัวเลขเดียว (เช่นวันเกิด 1/5/1990) = ส่งตามเดิม ให้ตัวตรวจกลางเตือน
 */
export function normalizeImportAge(v: unknown, raw?: unknown): unknown {
  const t = String(v ?? '')
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    .trim();
  if (/^\d+(\.\d+)?$/.test(t)) return t;
  const m = /^(?:อายุ)?\s*(\d+(?:\.\d+)?)\s*(?:ปี)?$/.exec(t);
  if (m) return m[1];
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  return v;
}

export function splitImportLicenses(v: unknown): string[] {
  return String(v ?? '')
    .split(/[,\n;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const cell = (cells: readonly unknown[], at: number | undefined): unknown => (at === undefined ? '' : cells[at]);
const isBlankRow = (cells: readonly unknown[]): boolean => cells.every((c) => String(c ?? '').trim() === '');

export type ImportRowPlan =
  | { row: number; ok: true; value: StaffApplicationValue }
  | { row: number; ok: false; reason: string; name: string; phone: string };

/** ค่าที่ใส่ให้ทุกแถวของไฟล์ (เลือกบนป๊อป ไม่ใช่ในไฟล์ — ตรงกับรายการจริงในระบบ) */
export type ImportShared = {
  responsible_name?: string | null;
  channel_id?: string | null;
  channel_label?: string | null;
  /** นำเข้าตามกล่อง (15 ต.ค. 2569) — ทุกแถวผูกใบขอนี้ · ไม่ส่ง = ใบไม่ผูกงานแบบเดิม */
  job_id?: string | null;
  job_title?: string | null;
  unit_name?: string | null;
};

/**
 * แถวข้อมูล (ไม่รวมหัว) → แผนต่อแถว · `row` = เลขแถวบน Excel (หัว = แถว 1)
 * แถวว่างทั้งแถวข้ามเงียบ ๆ (คนชอบเว้นบรรทัด) · เบอร์ซ้ำในไฟล์ = ใช้แถวแรก แถวหลังข้าม
 * ⚠️ ยังไม่รู้ว่าเบอร์สมัครเข้ามาภายใน 14 วันไหม — API เช็คกับ DB ต่อเอง (`markBlockedPhones`)
 */
export function planImportRows(
  rows: ReadonlyArray<readonly unknown[]>,
  index: Partial<Record<ImportColumnKey, number>>,
  shared: ImportShared = {},
  /** ค่าดิบของเซลล์ (ไม่จัดรูปแบบ) แถวเดียวกับ `rows` — ใช้กับอายุที่อยู่ในเซลล์รูปแบบวันที่ */
  rawRows: ReadonlyArray<readonly unknown[]> = [],
): ImportRowPlan[] {
  const out: ImportRowPlan[] = [];
  const seen = new Map<string, number>();
  rows.forEach((cells, i) => {
    if (isBlankRow(cells)) return;
    const row = i + 2;
    const name = [cell(cells, index.first_name), cell(cells, index.last_name)]
      .map((x) => String(x ?? '').trim())
      .filter(Boolean)
      .join(' ');
    const phone = normalizeImportPhone(cell(cells, index.phone));
    const fail = (reason: string) => out.push({ row, ok: false, reason, name, phone });

    const licenses = splitImportLicenses(cell(cells, index.license_types));
    const badLicense = licenses.find((x) => !isRmLicenseType(x));
    if (badLicense) return fail(`ไม่รู้จักใบขับขี่ "${badLicense}"`);

    const parsed = parseStaffApplication({
      first_name: cell(cells, index.first_name),
      last_name: cell(cells, index.last_name),
      phone,
      age: normalizeImportAge(cell(cells, index.age), cell(rawRows[i] ?? [], index.age)),
      gender: normalizeImportGender(cell(cells, index.gender)),
      line_id: cell(cells, index.line_id),
      province: cell(cells, index.province),
      district: cell(cells, index.district),
      position_interest: cell(cells, index.position_interest),
      education: cell(cells, index.education),
      license_types: licenses,
      responsible_name: shared.responsible_name ?? null,
      channel_id: shared.channel_id ?? null,
      channel_label: shared.channel_label ?? null,
      job_id: shared.job_id ?? null,
      job_title: shared.job_title ?? null,
      unit_name: shared.unit_name ?? null,
    }, { ageOptional: true });
    if ('message' in parsed) return fail(parsed.message);

    const firstRow = seen.get(parsed.value.phone);
    if (firstRow !== undefined) return fail(`เบอร์ซ้ำกับแถว ${firstRow} ในไฟล์`);
    seen.set(parsed.value.phone, row);
    out.push({ row, ok: true, value: parsed.value });
  });
  return out;
}

/**
 * แถวที่เบอร์ติดกติกาสมัครซ้ำ (สมัครเข้ามาภายใน 14 วัน) → ข้าม พร้อมเหตุผลของเบอร์นั้น
 * `blocked` = คีย์เบอร์แบบเดียวกับ DB (E.164) → เหตุผล · `toKey` = ตัวแปลงเบอร์เป็นคีย์นั้น
 */
export function markBlockedPhones(
  plans: ImportRowPlan[],
  blocked: ReadonlyMap<string, string>,
  toKey: (phone: string) => string | null,
): ImportRowPlan[] {
  return plans.map((p) => {
    if (!('value' in p)) return p;
    const key = toKey(p.value.phone);
    const reason = key ? blocked.get(key) : undefined;
    if (reason) return { row: p.row, ok: false, reason, name: p.value.full_name, phone: p.value.phone };
    return p;
  });
}

/** ผลที่ส่งกลับหน้าเว็บ (ตัวอย่างก่อนบันทึก / ผลหลังบันทึก) */
/**
 * แถวในตารางป๊อปนำเข้า · `id` = ใบที่บันทึกแล้ว (บันทึกจริงเท่านั้น) ใช้แนบไฟล์ข้างชื่อ
 * ชื่อ/นามสกุล/เพศ/อายุ/ที่อยู่ แยกช่อง (เจ้าของ 12 พ.ย. 2569 จัดตาราง) · แถวที่ข้าม = มีแค่ชื่อเต็ม + เบอร์ + เหตุ
 */
export type ImportPreviewRow = {
  row: number;
  name: string;
  phone: string;
  ok: boolean;
  reason: string | null;
  id?: string;
  firstName?: string;
  lastName?: string;
  gender?: 'male' | 'female' | null;
  age?: number | null;
  address?: string | null;
};

export function toPreviewRows(plans: readonly ImportRowPlan[]): ImportPreviewRow[] {
  // narrow ด้วย `in` — tsconfig ฝั่งหน้าเว็บไม่ strict (narrow ด้วย ok: true/false ไม่ได้)
  return plans.map((p) =>
    'value' in p
      ? {
          row: p.row,
          name: p.value.full_name,
          phone: p.value.phone,
          ok: true,
          reason: null,
          firstName: p.value.first_name,
          lastName: p.value.last_name,
          gender: p.value.gender,
          age: p.value.age,
          address: [p.value.district, p.value.province].filter(Boolean).join(' ') || null,
        }
      : { row: p.row, name: p.name, phone: p.phone, ok: false, reason: p.reason },
  );
}

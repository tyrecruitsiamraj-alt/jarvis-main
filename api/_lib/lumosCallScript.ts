/**
 * ตัวประกอบบทพูดของ AI — **ข้อความทั้งหมดอยู่ที่ `lumosCallScript.templates.ts`**
 * (เจ้าของเคาะ 16 ส.ค. 2569: *"ขอเป็นไฟล์ที่แก้ไขได้ที"* — แก้คำที่ไฟล์นั้นไฟล์เดียว
 * ไม่ต้องแตะไฟล์นี้)
 *
 * ไฟล์นี้มีแต่ "กฎการประกอบ":
 *   1. เติมค่าลงตัวแปร `{แบบนี้}`
 *   2. **ตัวแปรไหนไม่มีค่า = ทิ้งทั้งบรรทัด** — ใบขอที่ไม่ได้กรอกเวลาทำงานจะไม่ถูกถาม
 *      ว่า "เวลาทำงาน สะดวกไหม" (คำถามลอย ๆ ทำให้คนรับสายงงว่าเวลาไหน)
 *   3. คุมเพดานจำนวนคำถามตาม schema ของ Lumos
 *
 * บททั้ง 3 ชุด:
 *   1. **สัมภาษณ์เบื้องต้น** — เลนสรรหา · เราโทรไปหาเขา เขายังไม่ได้สมัครงานใบนี้
 *   2. **เสนองาน** — คนที่ติดต่อเรามาแล้ว (ฝากใบสมัคร/อยู่บนบอร์ด)
 *   3. **Follow** — ข้อความติดตามที่เจ้าหน้าที่ตั้งเอง
 *
 * ⚠️ **ช่อง interview ไม่มีที่ใส่ข้อความอิสระ** — ทุกอย่างที่ AI พูดต้องอยู่ใน `questions[]`
 * (schema รับ 1–15 ข้อ) ส่วนช่อง reminder พูดยาวได้ใน `steps[].message`
 *
 * 🔴 **ห้ามมีตัวเลขรายได้ในบท** — ตอนประกอบ payload ยังไม่รู้ "หน่วย" ของค่าแรง
 * (`total_income` = `payment_rate` ดิบ) วัดจากฐาน 16 ส.ค. 2569: แถวค่าแรงหลัก 16,264 แถว
 * เป็นรายเดือน 13,646 · **รายวัน 2,608** · รายชั่วโมง 5 → พูด "รายได้ 500 บาท" ให้คนที่
 * งานจ่าย 500 **ต่อวัน** = บอกเลขผิด 30 เท่า (บั๊กเดียวกับที่แก้ไปแล้วบนหน้าสาธารณะ)
 * ตัวเลขจึงถูกเติม **ตอนเสิร์ฟคิว** จาก ERP ด้วยสูตรเดียวกับหน้าสาธารณะ
 * (`monthlyGuaranteedIncome` — เงินเดือน + รายได้มั่นคง) ดู `takePendingLumosItems`
 *
 * ไฟล์นี้ pure ทั้งไฟล์ — ไม่แตะ DB/เวลาจริง · เทสต์ที่ `tests/api/lumosCallScript.test.ts`
 */
import { CALL_SCRIPT_TEMPLATES as T } from './lumosCallScript.templates.js';

/** ชื่อที่ AI ใช้แนะนำตัว — ค่าจริงอยู่ในไฟล์ template */
export const CALLER_ORG: string = T.ผู้โทร;

/**
 * ช้อยส์เหตุผล "ไม่สนใจ" (ML ขั้น 1 · เจ้าของสั่ง 16 ส.ค. 2569)
 * ⚠️ ต้องเป็นชุดเดียวกับฝั่ง**คนโทรเอง** (ข้อ 4) ไม่งั้นสองทางเก็บคนละหมวด รวมกันไม่ได้
 */
export const DECLINE_REASON_CHOICES: readonly string[] = T.เหตุผลที่ไม่สนใจ;

/** ขึ้นต้นด้วยคำนี้เสมอ = marker กันเติมซ้ำตอน Lumos ดึงคิวรอบที่สอง */
export const EXTRA_INFO_PREFIX: string = T.ของแถม.ขึ้นต้น;

/** marker เดิม (ผม/ครับ) — payload ที่อยู่ในคิวก่อน 17 ต.ค. 2569 ยังใช้คำนี้ */
export const LEGACY_EXTRA_INFO_PREFIX = 'แจ้งเพิ่มเติมครับ';

/**
 * เพดานคำถามต่อบท — schema ของ Lumos รับ 1–15 ข้อ กันไว้ 1 ข้อให้ประโยครายได้
 * ที่เติมตอนเสิร์ฟ · เกินแล้วตัดท้ายทิ้ง (payload ที่ schema ไม่ผ่าน = Lumos ปัดทิ้ง
 * **ทั้งรายการ** เงียบ ๆ ซึ่งแย่กว่าคำถามหายไปข้อสองข้อ)
 */
export const MAX_QUESTIONS = 14;
/**
 * เพดานบรรทัดของบทตอนแก้จากหน้าตั้งค่า — นับบรรทัดแม่แบบ ไม่ใช่ข้อที่พูดจริง
 * บรรทัดที่มีตัวแปรถูกข้ามเมื่อใบไม่มีข้อมูล (เช่น {ช่วงอายุ}/{ไม่มีช่วงอายุ} พูดแค่อันเดียว) ⇒ แม่แบบยาวกว่า 14 ได้
 * ส่วนที่ส่งจริงยังคุมที่ `MAX_QUESTIONS` ตอนประกอบ (`renderLines`)
 * 🔴 20 พ.ย. 2569 เจ้าของ "ฉันแก้แล้วมันไม่บันทึกให้" — เดิมเช็กแม่แบบไม่เกิน 14 แต่บทมาตรฐานผู้สมัครผ่านลิงก์มี 15 บรรทัด ⇒ แก้แล้วบันทึกไม่ได้ทุกครั้ง
 */
export const MAX_SCRIPT_LINES = 20;

// ─── บทฉบับแก้จากหน้าตั้งค่า (เจ้าของสั่ง 27 ส.ค. 2569) ─────────────────────
//
// เจ้าหน้าที่แก้บทได้จากหน้าตั้งค่า → เก็บใน pg (call_script_overrides) →
// `callScriptStore` โหลดมาวางไว้ที่นี่ก่อนประกอบ payload ทุกครั้ง
// ไฟล์นี้ยัง pure: ไม่แตะ DB เอง แค่อ่านค่าที่ถูก "วาง" ไว้ · ไม่มีฉบับแก้ = ใช้ T เดิม
// ⇒ เทสต์เดิมทั้งชุดผ่านโดยไม่ต้องรู้จักฟีเจอร์นี้ และลบแถวใน DB = กลับบทมาตรฐานทันที

/** คีย์บทที่แก้ได้จากหน้าตั้งค่า → array บทในไฟล์ template */
export type EditableScriptKey =
  | 'interview'
  | 'offer'
  | 'apply'
  | 'applied'
  | 'scrap'
  | 'greet'
  | 'intro'
  | 'follow'
  | 'follow_repeat'
  | 'replace_confirm'
  | 'replace_call2'
  | 'replace_call3';

export const EDITABLE_SCRIPT_DEFAULTS: Record<EditableScriptKey, readonly string[]> = {
  interview: T.สัมภาษณ์เบื้องต้น,
  offer: T.เสนองาน,
  apply: T.สมัครผ่านลิงก์,
  applied: T.ผู้สมัครคีย์เอง,
  scrap: T.เรซูเม่เว็บหางาน,
  greet: T.ทักทายทั่วไป,
  intro: T.โทรเบื้องต้น,
  follow: T.ติดตาม,
  follow_repeat: T.ติดตามรอบถัดไป,
  replace_confirm: T.ส่งคนแทนคอนเฟิร์ม,
  replace_call2: T.ส่งคนแทนสาย2,
  replace_call3: T.ส่งคนแทนสาย3,
};

let scriptOverrides: Partial<Record<EditableScriptKey, readonly string[]>> = {};

/** วางฉบับแก้ (callScriptStore เรียก) — ส่ง `{}` = ล้างทั้งหมดกลับบทมาตรฐาน */
export function setCallScriptOverrides(
  next: Partial<Record<EditableScriptKey, readonly string[]>>,
): void {
  scriptOverrides = next;
}

/** บทที่ใช้จริงตอนนี้ — ฉบับแก้ก่อน ไม่มีค่อยถอยไปบทในไฟล์ */
export function activeScriptLines(key: EditableScriptKey): readonly string[] {
  const o = scriptOverrides[key];
  return o && o.length > 0 ? o : EDITABLE_SCRIPT_DEFAULTS[key];
}

/** ใช้บทมาตรฐานอยู่ หรือฉบับที่แอดมินแก้ */
export function activeScriptSource(key: EditableScriptKey): 'default' | 'custom' {
  const o = scriptOverrides[key];
  return o && o.length > 0 ? 'custom' : 'default';
}

/**
 * ลายนิ้วมือสั้นของบทที่ใช้อยู่ตอนนี้ — บทถูกแก้เมื่อไหร่ค่านี้เปลี่ยน
 *
 * ใช้จดลงคิวว่า "สายนี้ AI พูดบทเวอร์ชันไหน" เพื่อย้อนตรวจได้ว่าผลสายช่วงหนึ่งแย่ลง
 * เพราะบทเปลี่ยนหรือเปล่า · **ไม่ได้ใช้เรื่องความปลอดภัย** จึงไม่ต้องเป็น hash เข้ารหัส
 * (djb2 พอ — สั้น อ่านง่ายในล็อก และไม่ต้องพึ่ง crypto ให้ไฟล์นี้เลิก pure)
 */
export function activeScriptFingerprint(key: EditableScriptKey): string {
  const text = activeScriptLines(key).join('\n');
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) {
    h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  }
  return `${key}-${h.toString(36)}`;
}

// ─── ตัวเติมค่าลงบท ───────────────────────────────────────────────────────────

/**
 * `undefined`/`null` = **ไม่มีข้อมูล → ทิ้งทั้งบรรทัด**
 * `''` = มีแต่ไม่ต้องพิมพ์อะไร → **เก็บบรรทัดไว้** (ใช้กับตัวแปรธงอย่าง `{ต้องมีรถ}`
 * และกับ `{ชื่อผู้รับ}` ตอนไม่รู้ชื่อ)
 */
export type ScriptValues = Record<string, string | null | undefined>;

/**
 * ตัวแปรทั้งหมดที่ไฟล์ template ใช้ได้
 *
 * 🔴 **มีไว้กันพิมพ์ผิด** — ถ้าใครพิมพ์ `{ตำแน่ง}` ตกตัวอักษร ระบบจะถือว่า "ไม่มีค่า"
 * แล้ว**ทิ้งคำถามข้อนั้นทั้งข้อเงียบ ๆ** ไม่มี error ไม่มี log · เทสต์
 * `tests/api/lumosCallScript.test.ts` สแกนไฟล์ template เทียบกับลิสต์นี้ทุกครั้ง
 * เพิ่มตัวแปรใหม่ต้องมาเพิ่มที่นี่ด้วย
 */
export const KNOWN_PLACEHOLDERS: readonly string[] = [
  'ผู้โทร',
  'ชื่อผู้รับ',
  'ตำแหน่ง',
  'หน่วยงาน',
  'สถานที่ทำงาน',
  'เวลาทำงาน',
  'วันเริ่มงาน',
  'ช้อยส์เหตุผล',
  'เลขที่ใบขอ',
  'รายละเอียดงาน',
  'รายได้ต่อเดือน',
  /** ฐานเงินเดือนต่อเดือน (14 ต.ค. 2569) — เท่ารายได้ต่อเดือน = ไม่พูด (บรรทัดหาย) */
  'ฐานเงินเดือน',
  /** ค่าแรงต่อวัน — ใบที่ทีมตั้งรายได้แบบรายวัน (เจ้าของ 28 ต.ค. 2569 "ถ้ามีรายวันแบบวันละเท่าไหร่ก็พูดอันนั้นไป") */
  'ค่าแรงรายวัน',
  'สวัสดิการ',
  'เรื่อง',
  'เบอร์เจ้าหน้าที่',
  /** ชื่อเจ้าหน้าที่ผู้ติดตาม — ใช้แนะนำตัวต้นสาย (เจ้าของสั่ง 1 ก.ย. 2569) */
  'ชื่อเจ้าหน้าที่',
  /** บทผู้สมัครผ่านลิงก์ (5 ต.ค. 2569) — "ตำบล … อำเภอ … จังหวัด …" · "20 ถึง 55 ปี" */
  'พื้นที่ทำงาน',
  'ช่วงอายุ',
  // ตัวแปรธง — ไม่พิมพ์อะไรออกมา แค่บอกว่าบรรทัดนี้ใช้กับใบแบบไหน
  'ต้องมีรถ',
  'ไม่มีวันเริ่มงาน',
  'เคยปฏิเสธงานอื่น',
  /** ใบไม่ระบุช่วงอายุ — ถามอายุตรง ๆ แทนการตัดบรรทัดทิ้ง (6 ต.ค. 2569) */
  'ไม่มีช่วงอายุ',
  /** มีเลขรายได้หรือฐานเงินเดือนให้พูด — บรรทัดเกริ่น "ขอแจ้งรายละเอียดรายได้" (17 ต.ค. 2569) */
  'มีรายได้',
  /** อ่านเวลาทำงานไม่ได้ — ถามแค่เรื่องเดินทาง ไม่พูดถึงเวลาที่ไม่ได้บอก (17 ต.ค. 2569) */
  'ไม่มีเวลาทำงาน',
  /** ติดตามส่งคนแทน (8 ต.ค. 2569) — "พรุ่งนี้" / "วันนี้" / "วันที่ 9 ตุลาคม" · "8:00 น." */
  'วัน',
  'เวลาเข้างาน',
  /** บททักทายทั่วไป (15 ต.ค. 2569) — งานที่เคยสนใจ (ตัดสั้นพูดได้) · "จังหวัดชลบุรี" / "กรุงเทพ" */
  'ตำแหน่งที่สนใจ',
  'ไม่มีตำแหน่งที่สนใจ',
  'จังหวัด',
  'ไม่มีจังหวัด',
  /** บทคนจาก Scrap (25 พ.ย. 2569) — "JobBKK" / "JobThai" */
  'เว็บหางาน',
];

const PLACEHOLDER = /\{([^{}]+)\}/g;

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** ค่าที่ว่างจริง ๆ ให้กลายเป็น undefined (= ทิ้งบรรทัด) ไม่ใช่ช่องว่างค้างในประโยค */
const orDrop = (v: unknown): string | undefined => clean(v) || undefined;

/** ธง: true = เก็บบรรทัด · false = ทิ้งบรรทัด */
const flag = (on: boolean | undefined): string | undefined => (on ? '' : undefined);

/** คืน null เมื่อบรรทัดนี้ใช้ไม่ได้กับใบขอนี้ (มีตัวแปรที่ไม่มีค่า) */
export function renderLine(template: string, values: ScriptValues): string | null {
  let dropped = false;
  const out = template.replace(PLACEHOLDER, (_m, name: string) => {
    const v = values[name];
    if (v === undefined || v === null) {
      dropped = true;
      return '';
    }
    return v;
  });
  if (dropped) return null;
  // ตัวแปรที่แทนด้วยค่าว่างทิ้งช่องว่างซ้อนไว้ — เก็บกวาดก่อนส่งให้ AI อ่าน
  const tidy = out.replace(/\s{2,}/g, ' ').trim();
  return tidy || null;
}

/** ประกอบทั้งบท · ตัดบรรทัดที่ใช้ไม่ได้ทิ้ง แล้วคุมเพดานจำนวนข้อ */
export function renderLines(
  templates: readonly string[],
  values: ScriptValues,
  max = MAX_QUESTIONS,
): string[] {
  const lines: string[] = [];
  for (const t of templates) {
    const line = renderLine(t, values);
    if (line) lines.push(line);
  }
  // ลบคำถามหมดทุกข้อในไฟล์ template = สายเงียบ · ถอยไปใช้คำถามสำรอง
  if (lines.length === 0) {
    const fallback = renderLine(T.คำถามสำรอง, values);
    return fallback ? [fallback] : [];
  }
  return lines.slice(0, max);
}

// ─── ค่าที่ใช้ร่วมกันทุกบท ────────────────────────────────────────────────────

export type CallScriptFacts = {
  /** ชื่อผู้รับสาย — ว่างได้ (บทจะข้ามการเรียกชื่อ ไม่ใช่พูดคำว่า "คุณ" ลอย ๆ) */
  candidateName?: string | null;
  position: string;
  unit: string;
  /** สถานที่ทำงานจริง (ถ้าต่างจากชื่อหน่วยงาน) — ตัดความยาวมาแล้วจาก buildJobBrief */
  placeForTravel?: string | null;
  /** เวลาทำงาน — ว่าง = บรรทัดที่ถามเรื่องเวลาหายไปเอง */
  workSchedule?: string | null;
  needsOwnVehicle?: boolean;
  /** วันเริ่มงานที่พูดออกเสียงได้แล้ว (`speakableDate`) — ว่าง = ใช้บรรทัดถามปลายเปิดแทน */
  startDate?: string | null;
};

/**
 * คำนำหน้าไทยที่ต้องตัดก่อนเติม "คุณ" — เรียงยาว→สั้น ("นางสาว" ต้องชนะ "นาง")
 *
 * 🔴 เจ้าของสั่ง 1 ก.ย. 2569: *"คุณ...(ชื่อพนักงาน)... **ตัดนาย/นางสาวออก**"*
 * ของเดิมเติม "คุณ" หน้าชื่อดิบ ⇒ AI พูดว่า **"คุณนายสุรเดช"** (ซ้อนคำนำหน้า)
 * ⚠️ ชื่อในฐานมาจากหลายทาง (ERP · บอร์ด · คนพิมพ์เอง) จึงตัดที่นี่ที่เดียวตอนประกอบบท
 * ไม่ไปไล่แก้ข้อมูลต้นทาง
 */
const THAI_NAME_PREFIXES = [
  'นางสาว',
  'น.ส.',
  'นาง',
  'นาย',
  'ด.ช.',
  'ด.ญ.',
  'เด็กชาย',
  'เด็กหญิง',
] as const;

/** ตัดคำนำหน้าไทยออกจากชื่อ — ไม่มีคำนำหน้าก็คืนชื่อเดิม */
export function stripThaiNamePrefix(name?: string | null): string {
  let n = clean(name);
  for (const pre of THAI_NAME_PREFIXES) {
    if (n.startsWith(pre)) {
      n = n.slice(pre.length).trim();
      break;
    }
  }
  return n;
}

/** "คุณสมชาย " เมื่อมีชื่อ · "" เมื่อไม่มี — กันประโยคขึ้นต้นว่า "สวัสดีครับ คุณ ผมโทรจาก…" */
function polite(name?: string | null): string {
  const n = stripThaiNamePrefix(name);
  return n ? `คุณ${n} ` : '';
}

/**
 * `{ตำแหน่ง}` = คำว่า "ตำแหน่ง" + ชื่อตำแหน่ง — เว้นวรรคให้เมื่อขึ้นต้นด้วยอักษรอังกฤษ
 * ("ตำแหน่งCall Center" ติดกันคืออ่านยากทั้งกับคนและกับ TTS · ชื่อตำแหน่งจริงในฐาน
 * เป็นอังกฤษเยอะ: Call Center · Programmer · IT Support)
 */
function positionPhrase(position: string): string {
  return /^[A-Za-z0-9]/.test(position) ? `ตำแหน่ง ${position}` : `ตำแหน่ง${position}`;
}

function jobValues(f: CallScriptFacts): ScriptValues {
  const position = clean(f.position) || 'ที่เปิดรับ';
  const unit = clean(f.unit) || 'หน่วยงานของเรา';
  const startDate = orDrop(f.startDate);
  return {
    ผู้โทร: CALLER_ORG,
    ชื่อผู้รับ: polite(f.candidateName),
    ตำแหน่ง: positionPhrase(position),
    หน่วยงาน: unit,
    สถานที่ทำงาน: clean(f.placeForTravel) || unit,
    เวลาทำงาน: orDrop(f.workSchedule),
    วันเริ่มงาน: startDate,
    ไม่มีวันเริ่มงาน: flag(!startDate),
    ต้องมีรถ: flag(f.needsOwnVehicle),
    ช้อยส์เหตุผล: DECLINE_REASON_CHOICES.join(' หรือ '),
  };
}

// ─── บทที่ 1 · สัมภาษณ์เบื้องต้น (เลนสรรหา) ──────────────────────────────────

/**
 * คนกลุ่มนี้**ยังไม่ได้สมัครงานใบนี้** — เราไปหาเขาเอง บทจึงต้องแนะนำตัว ขอเวลา
 * คัดกรองพอรู้ว่าไปต่อได้ไหม **ถามเหตุผลเมื่อไม่สนใจ** (ML ขั้น 1) แล้วบอกขั้นถัดไป
 */
export function buildScreeningQuestions(f: CallScriptFacts): string[] {
  return renderLines(activeScriptLines('interview'), jobValues(f));
}

// ─── บทที่ 2 · เสนองานให้คนที่สมัครไว้แล้ว ───────────────────────────────────

export type OfferOptions = {
  /**
   * เคยปฏิเสธงานอื่นไปแล้ว (เส้นชวนกลับ) — เปิดบรรทัด "ตอนนี้ยังหางานอยู่ไหม"
   * ไม่งั้นเสนอทับคนที่ได้งานไปแล้วซ้ำ ๆ
   */
  askStillLooking?: boolean;
};

/**
 * คนกลุ่มนี้**ติดต่อเรามาก่อนแล้ว** (ฝากใบสมัคร / อยู่บนบอร์ด) — ห้ามพูดเหมือนโทรหาคนแปลกหน้า
 * ต่างจากบทที่ 1 สองเรื่อง: **ไม่ถามค่าแรงที่คาดหวัง/ประสบการณ์ซ้ำ** (เขาเห็นเงื่อนไข
 * ตอนสมัครแล้วและเรามีโปรไฟล์อยู่) · **ปิดด้วยการนัด** ไม่ใช่ "เดี๋ยวเจ้าหน้าที่ติดต่อกลับ"
 */
export function buildOfferQuestions(f: CallScriptFacts, opts: OfferOptions = {}): string[] {
  return renderLines(activeScriptLines('offer'), {
    ...jobValues(f),
    เคยปฏิเสธงานอื่น: flag(opts.askStillLooking),
  });
}

// ─── บทที่ 2.1 · ผู้สมัครผ่านลิงก์ ─────────────────────────────────────────────

export type ApplyScriptFacts = CallScriptFacts & {
  /** พื้นที่ทำงานแบบพูดได้ ("ตำบลบางพลีใหญ่ อำเภอบางพลี จังหวัดสมุทรปราการ") — ว่าง = ข้ามบรรทัดพื้นที่ */
  workArea?: string | null;
  /** ช่วงอายุของใบขอแบบพูดได้ ("20 ถึง 55 ปี") — ว่าง = ข้ามบรรทัดอายุ */
  ageRange?: string | null;
  /** รายได้ต่อเดือน (สูตรเดียวกับหน้าประกาศ) — ไม่รู้ = ไม่พูดเรื่องเงินเลย ห้ามเดา */
  monthlyIncome?: number | null;
  /** ฐานเงินเดือนต่อเดือน (14 ต.ค. 2569 · ตัวเดียวกับบรรทัด "ฐานเงินเดือน" บนการ์ด) — ไม่รู้ = บรรทัดหาย */
  baseSalary?: number | null;
  /** ค่าแรงต่อวันที่ทีมตั้งในกล่องรายได้แบบรายวัน (28 ต.ค. 2569) — มี = พูด "ค่าแรงวันละ" แทนรายเดือน */
  dailyWage?: number | null;
  /** สวัสดิการแบบพูดได้ (`speakableBenefitLine`) */
  benefitLine?: string | null;
  /**
   * รายได้มาจาก ERP ล้วน (ทีมไม่ได้ตั้งเอง) = พูดแค่ "ฐานเงินเดือน" ไม่พูด "รายได้ประมาณ…"
   * (เจ้าของ Choice 15 ต.ค. 2569 "ใบที่ทีมไม่ได้ตั้ง: การ์ด+AI บอกแค่ฐาน" — รายได้รวมของ ERP บวกค่าเดินทาง/โทรศัพท์ต่อวัน×30 ซึ่งไม่ตรงของจริง)
   */
  baseOnly?: boolean;
};

/** เลขฐานเงินเดือนที่พูดได้ — ไม่รู้ หรือเท่ารายได้ที่พูด (ไม่มีเงินอื่น) = ไม่พูด ไม่ให้ AI พูดเลขเดิมสองรอบ */
export function speakableBaseSalary(base: number | null | undefined, income: number | null | undefined): string | undefined {
  const b = Number(base);
  if (!Number.isFinite(b) || b <= 0) return undefined;
  const i = Number(income);
  if (Number.isFinite(i) && Math.round(i) === Math.round(b)) return undefined;
  return Math.round(b).toLocaleString('th-TH');
}

/**
 * บทของคน **กรอกใบสมัครเองผ่านลิงก์** (เจ้าของ 5 ต.ค. 2569) — แยกจากบทเสนองาน (คนที่ฝากใบไว้/อยู่บนบอร์ด)
 * ข้อมูลไหนไม่มี บรรทัดนั้นหายเอง (กติกาเดียวกับทุกบท)
 */
export function buildApplyQuestions(f: ApplyScriptFacts): string[] {
  return renderLines(activeScriptLines('apply'), applyValues(f));
}

/**
 * บทของ **ใบสมัครที่เจ้าหน้าที่คีย์/นำเข้า** (เจ้าของ 6 ต.ค. 2569 · Choice "ใช้ลำดับ Journey เมื่อวาน") —
 * ลำดับเดียวกับบทสมัครผ่านลิงก์ ต่างแค่ประโยคแรก ("เคยฝากใบสมัครไว้กับเรา") · ค่าชุดเดียวกัน (`applyValues`)
 */
export function buildAppliedQuestions(f: ApplyScriptFacts): string[] {
  return renderLines(activeScriptLines('applied'), applyValues(f));
}

/**
 * บทของ **คนจาก Scrap** (เจ้าของ 25 พ.ย. 2569) — เขาไม่ได้สมัครกับเรา (So Scraping เจอเรซูเม่บน JobBKK/JobThai)
 * ลำดับและค่าชุดเดียวกับบทผู้สมัครคีย์เอง ต่างแค่ประโยคแรก "เห็นประวัติ…บนเว็บ …"
 */
export function buildScrapQuestions(f: ApplyScriptFacts & { web: string }): string[] {
  // ไม่รู้ว่ามาจากเว็บไหน = "บนเว็บหางาน" (เจ้าของ 8 ธ.ค. 2569 Choice) — เดิมพูด "บนเว็บ เว็บหางาน" 5 สาย
  // ไม่พูด "เคยสมัครไว้กับเรา" เพราะคนจาก Scrap ไม่ได้สมัครกับเรา (กติกา 25 พ.ย.)
  return renderLines(activeScriptLines('scrap'), { ...applyValues(f), เว็บหางาน: f.web.trim() || 'เว็บหางาน' }).map((l) =>
    l.replace(/บนเว็บ\s+เว็บหางาน/gu, 'บนเว็บหางาน'),
  );
}

// ─── บทที่ 2.3 · ทักทายทั่วไป (ไม่มีใบขอ) ────────────────────────────────────

export type GreetingScriptFacts = {
  candidateName: string;
  /** ตำแหน่งที่เคยสนใจ (iRecruit `job_name` / ใบสมัคร) — ว่าง = ถามเปล่า */
  positionInterest?: string | null;
  /** จังหวัดที่มีในใบ — ว่าง/ไม่ใช่ชื่อจังหวัด = ถามเปล่า */
  province?: string | null;
};

/**
 * งานที่เคยสนใจแบบพูดได้ — ชื่องานใน iRecruit มักพ่วงลูกค้า+ที่อยู่
 * ("ขับรถส่วนกลาง เอ็มจี เซลส์ (ประเทศไทย) บ้านบึง …") ⇒ ยาวเกิน 20 ตัวอักษรเอาแค่คำแรก ("ขับรถส่วนกลาง")
 */
export function speakablePositionInterest(raw?: string | null): string | undefined {
  const s = clean(raw).replace(/\s+/gu, ' ');
  if (!s) return undefined;
  return s.length > 20 ? s.split(' ')[0] : s;
}

/** "จังหวัดชลบุรี" · กรุงเทพ = "กรุงเทพ" (ไม่พูด "จังหวัดกรุงเทพมหานคร") */
export function speakableProvince(raw?: string | null): string | undefined {
  const p = clean(raw).replace(/^จังหวัด/u, '').trim();
  if (!p) return undefined;
  return /^(กรุงเทพ|กทม)/u.test(p) ? 'กรุงเทพ' : `จังหวัด${p}`;
}

/** บทโทรเบื้องต้น — ใบที่เจ้าหน้าที่เพิ่มเองไม่ผูกหน่วยงาน (21 ต.ค. 2569) · ยืนยันตัวตน + ยังหางาน + จังหวัด + อายุ */
export function buildIntroQuestions(f: Pick<GreetingScriptFacts, 'candidateName'>): string[] {
  return renderLines(activeScriptLines('intro'), {
    ผู้โทร: CALLER_ORG,
    ชื่อผู้รับ: polite(f.candidateName),
  });
}

/** บททักทายทั่วไป — คนที่ยังไม่รู้ใบขอ (ข้อมูลไหนไม่มี ถามเปล่าแทน) */
export function buildGreetingQuestions(f: GreetingScriptFacts): string[] {
  const interest = speakablePositionInterest(f.positionInterest);
  const province = speakableProvince(f.province);
  return renderLines(activeScriptLines('greet'), {
    ผู้โทร: CALLER_ORG,
    ชื่อผู้รับ: polite(f.candidateName),
    ตำแหน่งที่สนใจ: interest,
    ไม่มีตำแหน่งที่สนใจ: flag(!interest),
    จังหวัด: province,
    ไม่มีจังหวัด: flag(!province),
  });
}

/**
 * ค่าของบทที่บอกพื้นที่/อายุ/รายได้ (บทสมัครผ่านลิงก์ + บทเสนองาน · 6 ต.ค. 2569 ใช้ชุดเดียวกัน)
 * 🔴 ไม่ตัดบรรทัดทิ้งเมื่อทำได้ (เจ้าของ Choice "ใบที่ข้อมูลไม่ครบ ไม่ให้ตัดบรรทัดทิ้ง"):
 *    พื้นที่ไม่มี = ใช้ชื่อหน่วยงาน (ตัวโหลดเติมจังหวัดให้ก่อนแล้ว) · ช่วงอายุไม่มี = ถามอายุตรง ๆ (`{ไม่มีช่วงอายุ}`)
 *    รายได้ไม่มี = ตัวส่งไม่ส่งให้ AI เลย (`enqueueLumosInterviewForApplications`) — บรรทัดรายได้ไม่หายเงียบ
 */
function applyValues(f: ApplyScriptFacts): ScriptValues {
  const income = Number(f.monthlyIncome);
  const base = jobValues(f);
  const ageRange = orDrop(f.ageRange);
  const out: ScriptValues = {
    ...base,
    // ชื่อหน่วยงานจริงเท่านั้น — ห้ามถอยไปพูด "หน่วยงานของเรา" เป็นสถานที่
    พื้นที่ทำงาน: orDrop(f.workArea) ?? orDrop(f.placeForTravel) ?? orDrop(f.unit),
    ช่วงอายุ: ageRange,
    ไม่มีช่วงอายุ: flag(!ageRange),
    // baseOnly = ไม่พูดบรรทัด "รายได้ประมาณ" · พูดบรรทัด "ฐานเงินเดือน" แทน (ไม่ตัดทิ้งแม้เลขเท่ากัน)
    รายได้ต่อเดือน:
      !f.baseOnly && Number.isFinite(income) && income > 0 ? Math.round(income).toLocaleString('th-TH') : undefined,
    ฐานเงินเดือน: f.baseOnly
      ? Number(f.baseSalary) > 0
        ? Math.round(Number(f.baseSalary)).toLocaleString('th-TH')
        : undefined
      : speakableBaseSalary(f.baseSalary, f.monthlyIncome),
    สวัสดิการ: orDrop(f.benefitLine),
  };
  // ค่าแรงรายวันที่ทีมตั้ง (28 ต.ค. 2569) — พูด "วันละ" · ตัวโหลดล้างรายเดือนให้แล้วเมื่อทีมตั้งแบบรายวัน
  const daily = Number(f.dailyWage);
  out.ค่าแรงรายวัน = Number.isFinite(daily) && daily > 0 ? Math.round(daily).toLocaleString('th-TH') : undefined;
  out.มีรายได้ = flag(out.รายได้ต่อเดือน != null || out.ฐานเงินเดือน != null || out.ค่าแรงรายวัน != null);
  out.ไม่มีเวลาทำงาน = flag(out.เวลาทำงาน == null);
  return out;
}

const DAY_NAME = '(จันทร์|จันทร|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)';
const DAY_RANGE_RE = new RegExp(`(?:วัน)?${DAY_NAME}\\s*(?:-|–|ถึง)\\s*(?:วัน)?${DAY_NAME}`, 'u');
const TIME_RANGE_RE = /(\d{1,2})[.:](\d{2})\s*(?:น\.?)?\s*(?:-|–|ถึง)\s*(\d{1,2})[.:](\d{2})/gu;
/** เวลาที่ติดกับคำว่า "กะที่ N" เท่านั้น — กรอบรวม ("ในช่วง 08.30 - 20.00") ไม่นับ */
const SHIFT_RANGE_RE = /กะ(?:ที่)?\s*\d+\s*(?:เวลา\s*)?(\d{1,2})[.:](\d{2})\s*(?:น\.?)?\s*(?:-|–|ถึง)\s*(\d{1,2})[.:](\d{2})/gu;
const fullDay = (d: string) => (d === 'จันทร' ? 'จันทร์' : d === 'พฤหัส' ? 'พฤหัสบดี' : d);
const hhmm = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;

/**
 * เวลาทำงานแบบพูดได้ (เจ้าของ 6 ต.ค. 2569 · Choice "เพิ่มแค่เวลาทำงาน") — ช่อง work_schedule จริงยาวและปนหมายเหตุ
 * ("วันจันทร์ - วันศุกร์ หรือ 5 วัน/สัปดาห์ ตามธนาคารฯกำหนด • เวลา 8.30 - 17.30 หรือ 9 ชม./วัน …") ตัดสั้นแบบเดิมแล้วขาดกลางคำ
 * ⇒ หยิบแค่ **ช่วงวัน** + **ช่วงเวลา** → "วันจันทร์ถึงวันศุกร์ 08:30 ถึง 17:30 น."
 * - พูดถึงกะ = "ทำงานเป็นกะ" (ไม่อ่านกรอบเวลารวม) · หลายช่วงเวลาไม่ใช่กะ (คนละวัน/คนละลูกค้า) = ไม่พูดเวลา ดีกว่าพูดครึ่งเดียว
 * - จันทร์ถึงอาทิตย์ แต่บอกจำนวนวัน ("ทำ 6 วัน หยุด 1 วัน") = "สัปดาห์ละ 6 วัน"
 * - หาอะไรไม่เจอเลย = '' (บรรทัดหายเอง — ไม่อ่านข้อความดิบให้ผู้สมัครฟัง)
 */
export function speakableWorkTime(raw?: string | null): string {
  const s = clean(raw).replace(/\s+/gu, ' ');
  if (!s) return '';
  const count = s.match(/(\d)\s*วัน\s*(?:\/|ต่อ)\s*สัปดาห์|ทำ(?:งาน)?\s*(\d)\s*วัน/u);
  const n = count?.[1] ?? count?.[2] ?? null;
  const range = s.match(DAY_RANGE_RE);
  let days = '';
  if (range) {
    const [a, b] = [fullDay(range[1]), fullDay(range[2])];
    days = a === 'จันทร์' && b === 'อาทิตย์' && n ? `สัปดาห์ละ ${n} วัน` : `วัน${a}ถึงวัน${b}`;
  } else if (n) {
    days = `สัปดาห์ละ ${n} วัน`;
  } else if (/ทุกวัน/u.test(s)) {
    days = 'ทุกวัน';
  }
  const times = [...new Set([...s.matchAll(TIME_RANGE_RE)].map((m) => `${hhmm(m[1], m[2])} ถึง ${hhmm(m[3], m[4])} น.`))];
  // พูดถึงกะ = ช่วงเวลาบนใบคือกรอบรวมทุกกะ ("9 ชม. ตามตารางกะ ในช่วง 08.30 - 20.00") อ่านแล้วเข้าใจผิด
  // 🔴 17 ต.ค. 2569 เจ้าของ "แจ้ง วันเวลา ทำงานเลยไม่ต้องรอเขาถาม" (สายจริงผู้สมัครต้องถามเองว่าเข้ากี่โมง)
  //    ⇒ ใบที่เขียนเวลาแยกรายกะ ("กะที่ 1 11.00 - 20.00 น.") หรือมีหลายช่วงเวลา ("3 กะ เวลา 09.30-18.30 , 11.00-19.00") อ่านทุกกะ
  //    · มีช่วงเดียวไม่ติดคำว่ากะที่ = กรอบรวม → "ทำงานเป็นกะ" เหมือนเดิม
  let hours = '';
  if (/กะ/u.test(s)) {
    const labeled = [...new Set([...s.matchAll(SHIFT_RANGE_RE)].map((m) => `${hhmm(m[1], m[2])} ถึง ${hhmm(m[3], m[4])} น.`))];
    const shifts = labeled.length ? labeled : times.length >= 2 ? times : [];
    hours = shifts.length ? `ทำงานเป็นกะ ${shifts.join(' หรือ ')}` : 'ทำงานเป็นกะ';
  }
  else if (times.length === 1) hours = times[0];
  return [days, hours].filter(Boolean).join(' ');
}

/** ช่วงอายุแบบพูดได้ — ไม่รู้ทั้งคู่ = '' */
export function speakableAgeRange(min?: number | null, max?: number | null): string {
  const lo = typeof min === 'number' && min > 0 ? min : null;
  const hi = typeof max === 'number' && max > 0 ? max : null;
  if (lo !== null && hi !== null) return lo === hi ? `${lo} ปี` : `${lo} ถึง ${hi} ปี`;
  if (hi !== null) return `ไม่เกิน ${hi} ปี`;
  if (lo !== null) return `ตั้งแต่ ${lo} ปีขึ้นไป`;
  return '';
}

/**
 * พื้นที่ทำงานแบบพูดได้ — คำเต็ม (TTS อ่าน "ต." "อ." เป็นตัวอักษร) · กรุงเทพฯ ใช้ แขวง/เขต
 * ไม่รู้สักช่อง = ''
 */
export function speakableWorkArea(p: {
  province?: string | null;
  district?: string | null;
  subdistrict?: string | null;
}): string {
  const province = clean(p.province);
  const bkk = province === 'กรุงเทพมหานคร';
  // ช่องตำบลบางใบกลืนชื่อเขตต่อท้ายมาด้วย (OPL6906115 "แขวงจตุจักร แขตจตุจักร") — ตัดตั้งแต่คำนำหน้าเขต/อำเภอทิ้ง
  const sub = clean(p.subdistrict)
    .replace(/\s+(?:แขต|เขต|อำเภอ|อ\.)\S*.*$/u, '')
    .replace(/^(?:ตำบล|ต\.|แขวง)\s*/u, '');
  // "แขต" = สะกดผิดที่เจอในใบขอจริง (OPL6906115 "แขตจตุจักร") — ไม่ตัดแล้ว AI พูด "เขตแขตจตุจักร"
  const dist = clean(p.district).replace(/^(?:อำเภอ|อ\.|เขต|แขต)\s*/u, '');
  const bits: string[] = [];
  if (sub) bits.push(`${bkk ? 'แขวง' : 'ตำบล'}${sub}`);
  if (dist) bits.push(`${bkk ? 'เขต' : 'อำเภอ'}${dist}`);
  if (province) bits.push(bkk ? province : `จังหวัด${province.replace(/^จังหวัด\s*/u, '')}`);
  return bits.join(' ');
}

/**
 * เวอร์ชันข้อความของบทที่ 2 สำหรับช่อง **reminder** (คนของเราบนบอร์ด)
 * ข้อเท็จจริงชุดเดียวกับ `buildOfferQuestions` — ต่างแค่รูปประโยค เพราะช่องนี้พูดยาวได้
 * (เจ้าของ: *"Format ก็ทำให้มันเท่ากัน"*)
 */
export function buildOfferMessage(
  f: CallScriptFacts & { requestNo?: string | null; detail?: string | null },
): string {
  return renderLines(
    T.แจ้งงาน,
    {
      ...jobValues(f),
      เลขที่ใบขอ: orDrop(f.requestNo),
      รายละเอียดงาน: orDrop(f.detail),
    },
    T.แจ้งงาน.length,
  ).join(' ');
}

// ─── ท่อนที่เติมตอนเสิร์ฟคิว (รายได้ + สวัสดิการ — ต้องยิง ERP) ──────────────

/**
 * ประโยค "ของแถม" ที่เติมตอนเสิร์ฟ — รวมรายได้กับสวัสดิการไว้ **ข้อเดียว**
 * (ช่อง interview นับเป็น 1 คำถาม · แยกสองข้อกินโควตาโดยไม่จำเป็น)
 *
 * 🔴 `monthlyIncome` ต้องมาจาก `monthlyGuaranteedIncome()` เท่านั้น = สูตรเดียวกับ
 * หน้าประกาศงานสาธารณะ (เงินเดือน + รายได้มั่นคง · ไม่รวมโอที/เบี้ยขยัน)
 * สองจอพูดคนละเลขคือเรื่องใหญ่กว่าจอไหนสวยกว่า
 * คิดไม่ได้ (ERP ล่ม / ไม่มีแถวค่าแรงหลัก) = **ไม่พูดเรื่องเงินเลย** ห้ามเดา
 */
export function buildExtraInfoSentence(input: {
  monthlyIncome?: number | null;
  /** ฐานเงินเดือนต่อเดือน (14 ต.ค. 2569) — พูดต่อจากรายได้ · เท่ารายได้ = ไม่พูด */
  baseSalary?: number | null;
  benefitLine?: string | null;
  /** อัตรา ERP ล้วน = พูดแค่ฐาน ไม่พูด "รายได้ประมาณ" (15 ต.ค. 2569) */
  baseOnly?: boolean;
}): string {
  const parts: string[] = [];
  const income = Number(input.monthlyIncome);
  if (input.baseOnly && Number(input.baseSalary) > 0) {
    const base = renderLine(T.ของแถม.ฐาน, { ฐานเงินเดือน: Math.round(Number(input.baseSalary)).toLocaleString('th-TH') });
    if (base) parts.push(base);
  } else if (Number.isFinite(income) && income > 0) {
    const line = renderLine(T.ของแถม.รายได้, {
      รายได้ต่อเดือน: Math.round(income).toLocaleString('th-TH'),
    });
    if (line) parts.push(line);
    // ฐานเงินเดือนต่อจากรายได้ (14 ต.ค. 2569) — ไม่รู้ฐาน/เท่ารายได้ = ไม่พูด
    const baseText = speakableBaseSalary(input.baseSalary, input.monthlyIncome);
    const base = baseText ? renderLine(T.ของแถม.ฐาน, { ฐานเงินเดือน: baseText }) : '';
    if (base) parts.push(base);
  }
  const benefits = renderLine(T.ของแถม.สวัสดิการ, { สวัสดิการ: orDrop(input.benefitLine) });
  if (benefits) parts.push(benefits);
  return parts.length > 0 ? `${T.ของแถม.ขึ้นต้น}${parts.join(T.ของแถม.ตัวเชื่อม)}` : '';
}

/**
 * ยัดประโยคของแถมเข้า payload ตามรูปของแต่ละช่อง (interview = คำถามเพิ่ม 1 ข้อ ·
 * reminder = ต่อท้ายข้อความทุก step)
 *
 * ⚠️ **idempotent** — Lumos เสิร์ฟซ้ำได้ถึง 5 รอบ (at-least-once) เติมซ้ำทุกรอบ
 * = AI พูดรายได้ห้ารอบในสายเดียว · กันด้วย marker `EXTRA_INFO_PREFIX`
 * ⚠️ interview เพดาน 15 ข้อตาม schema — เต็มแล้วไม่เติม (ส่ง payload ที่ schema
 * ไม่ผ่าน = Lumos ปัดทิ้งเงียบทั้งรายการ แย่กว่าขาดประโยคเสริม)
 */
export function appendExtraInfoToPayload(payload: unknown, sentence: string): void {
  if (!sentence || typeof payload !== 'object' || payload === null) return;
  const p = payload as { questions?: unknown; steps?: unknown };
  // "แจ้งเพิ่มเติมครับ" = marker เดิมก่อน 17 ต.ค. 2569 — คิวที่ประกอบไว้ก่อนเปลี่ยนเป็น ค่ะ ต้องไม่ถูกเติมซ้ำ
  const hasMarker = (s: unknown) =>
    typeof s === 'string' && (s.includes(EXTRA_INFO_PREFIX) || s.includes(LEGACY_EXTRA_INFO_PREFIX));

  if (Array.isArray(p.questions)) {
    if (p.questions.length >= 15 || p.questions.some(hasMarker)) return;
    (p.questions as string[]).push(sentence);
    return;
  }
  if (Array.isArray(p.steps)) {
    for (const step of p.steps) {
      if (typeof step !== 'object' || step === null) continue;
      const s = step as { message?: unknown };
      if (typeof s.message !== 'string' || hasMarker(s.message)) continue;
      s.message = `${s.message} ${sentence}`;
    }
  }
}

// ─── บทที่ 3 · Follow (ข้อความติดตามที่เจ้าหน้าที่ตั้งเอง) ───────────────────

export type FollowMessageInput = {
  recipientName?: string | null;
  /** หัวเรื่องที่เจ้าหน้าที่พิมพ์ (เช่น "นัดสัมภาษณ์วันจันทร์") */
  topic: string;
  /** โน้ตเพิ่มเติม — ซ้ำกับหัวเรื่องได้ ต้องกันพูดสองรอบ */
  note?: string | null;
  /** เบอร์เจ้าหน้าที่ให้โทรกลับ */
  staffPhone?: string | null;
  /**
   * ชื่อเจ้าหน้าที่ผู้ติดตาม — ใช้แนะนำตัวต้นสาย (เจ้าของสั่ง 1 ก.ย. 2569:
   * *"สวัสดีค่ะ ...(ชื่อเจ้าของงาน)... จากสยามราชธานีนะคะ"*)
   * ⚠️ ไม่มีชื่อ = ส่งค่าว่าง **ไม่ใช่ undefined** — บรรทัดทักทายต้องยังอยู่ (แค่ไม่มีชื่อ)
   */
  staffName?: string | null;
  /** หน่วยงานที่ไปทำงาน — บทถามว่า "ไปหน่วยงาน...แล้วใช่ไหม" */
  unitName?: string | null;
};

/**
 * เบอร์โทรที่ "พูดออกเสียงแล้วเข้าใจ" — บทเรียนเดียวกับ `speakableDate`
 * (`2026-08-01` เคยถูกอ่านว่า "สองพันยี่สิบหกขีดศูนย์แปด…")
 * `0812345678` ติดกัน 10 หลักเสี่ยงถูกอ่านเป็นจำนวนเต็มก้อนเดียว → คั่นเป็นกลุ่ม
 * ⚠️ ใช้ **เว้นวรรค ไม่ใช่ขีด** — ขีดมีโอกาสถูกอ่านออกเสียงว่า "ลบ"
 */
export function speakablePhoneTh(phone: string): string {
  const s = clean(phone);
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  const local = digits.startsWith('66') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  if (local.length === 10) return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  if (local.length === 9) return `${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}`;
  return s;
}

/**
 * ของเดิมต่อสามท่อนด้วย `—` เฉย ๆ: `"นัดสัมภาษณ์ — พรุ่งนี้ 9 โมง — ติดต่อกลับได้ที่ 0812345678"`
 * ฟังทางโทรศัพท์แล้วเป็นคำพูดห้วน ๆ ไม่มีหัวไม่มีท้าย · บทใหม่แนะนำตัว เรียกชื่อ
 * บอกให้ยืนยันกลับ และอ่านเบอร์เป็นกลุ่มตัวเลข
 */
export function buildFollowMessage(
  input: FollowMessageInput,
  /**
   * `'first'` = สายแรกของงานติดตามนี้ · `'repeat'` = รอบที่สองเป็นต้นไป
   * (เจ้าของสั่ง 31 ส.ค. 2569: *"โทรรอบแรกกับรอบที่ 2 มันไม่เหมือนกัน"*)
   * ไม่ส่ง = รอบแรก — ของเดิมที่เรียกอยู่จึงไม่ต้องแก้
   */
  round: 'first' | 'repeat' = 'first',
): string {
  const topic = clean(input.topic);
  const note = clean(input.note);
  // โน้ตที่พิมพ์ซ้ำหัวเรื่อง (หรือคลุมหัวเรื่องอยู่แล้ว) — พูดรอบเดียวพอ
  const sameAsTopic = Boolean(note) && (note === topic || note.includes(topic) || topic.includes(note));
  const lines = activeScriptLines(round === 'repeat' ? 'follow_repeat' : 'follow');
  return renderLines(
    lines,
    {
      ผู้โทร: CALLER_ORG,
      ชื่อผู้รับ: polite(input.recipientName),
      เรื่อง: orDrop([topic, sameAsTopic ? '' : note].filter(Boolean).join(' ')),
      เบอร์เจ้าหน้าที่: orDrop(speakablePhoneTh(clean(input.staffPhone))),
      /* 🔴 สองตัวนี้ส่งค่าว่างเมื่อไม่มีข้อมูล **ห้ามใช้ orDrop** — ไม่งั้นบรรทัดทักทาย
         กับบรรทัดคำถามหลักจะหายไปทั้งบรรทัด เหลือสายที่ไม่ได้ถามอะไรเลย */
      ชื่อเจ้าหน้าที่: stripThaiNamePrefix(input.staffName),
      /**
       * 🔴 **ไม่มีหน่วยงาน ต้องมีคำแทน ห้ามปล่อยว่าง** (13 ก.ย. 2569)
       *
       * ขั้น "หน่วยงาน" ในฟอร์มเป็นช่อง **ข้ามได้** ⇒ เคสนี้เกิดจริงแน่นอน
       * ปล่อยว่างแล้วบทที่คนจริงได้ยินคือ *"เตรียมตัวไปทำงาน หน่วยงาน แล้วใช่ไหมคะ"*
       * กับ *"ถึงหน่วยงาน เรียบร้อยแล้วใช่ไหมคะ"* — คำว่า "หน่วยงาน" ค้างเติ่งไม่มีชื่อต่อท้าย
       * (ผู้ทดสอบตาใหม่ทักไว้ 13 ก.ย. · ยืนยันด้วยการรันบทจริงแล้ว)
       *
       * ⚠️ **แก้ที่ค่า ไม่ใช่ที่ template** โดยตั้งใจ — บทถูกแอดมินแก้เองได้จากหน้าตั้งค่า
       * และในฐานมี override ของ `follow_repeat` อยู่จริง · แก้ template อย่างเดียว
       * บทที่ถูก override จะยังพังอยู่ · "ที่นัดไว้" ต่อท้ายคำว่า "หน่วยงาน" ได้พอดี
       * ทั้งบทเดิมและบทใหม่ ⇒ "หน่วยงานที่นัดไว้" อ่านลื่นทั้งสองแบบ
       */
      หน่วยงาน: clean(input.unitName) || 'ที่นัดไว้',
    },
    lines.length,
  ).join(' ');
}

/** สายของส่งคนแทน → คีย์บท (แก้ได้ในตั้งค่า แท็บติดตามส่งคนแทน) */
export type ReplaceScriptKind = 'confirm' | 'call2' | 'call3';
const REPLACE_SCRIPT_KEY: Record<ReplaceScriptKind, EditableScriptKey> = {
  confirm: 'replace_confirm',
  call2: 'replace_call2',
  call3: 'replace_call3',
};

const TH_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

/**
 * คำบอกวันของบทส่งคนแทน — เทียบวันที่โทรกับวันเข้างาน (YYYY-MM-DD ไทยทั้งคู่)
 * วันเดียวกัน = "วันนี้" · ถัดไปวันเดียว = "พรุ่งนี้" · อื่น ๆ = "วันที่ 9 ตุลาคม"
 */
export function replaceDayWord(callYmd: string, workYmd: string): string {
  const call = Date.parse(`${callYmd}T00:00:00Z`);
  const work = Date.parse(`${workYmd}T00:00:00Z`);
  if (!Number.isFinite(call) || !Number.isFinite(work)) return '';
  const diff = Math.round((work - call) / 86_400_000);
  if (diff === 0) return 'วันนี้';
  if (diff === 1) return 'พรุ่งนี้';
  const [, m, d] = workYmd.split('-').map(Number);
  return `วันที่ ${d} ${TH_MONTHS[m - 1] ?? ''}`.trim();
}

/**
 * บทติดตามส่งคนแทน (เจ้าของสั่ง 8 ต.ค. 2569) — สาย 1 คอนเฟิร์ม · สาย 2 ก่อน 1 ชม. · สาย 3 ก่อน 15 นาที (คนละบท)
 * `dayWord`/`startTime` ไม่มี = ค่าแทนที่ยังพูดได้ ห้ามทิ้งบรรทัดคำถามหลัก (กติกาเดียวกับ `หน่วยงาน` ข้างบน)
 */
export function buildReplaceFollowMessage(
  input: Pick<FollowMessageInput, 'recipientName' | 'staffName' | 'unitName'>,
  kind: ReplaceScriptKind,
  when: { dayWord?: string | null; startTime?: string | null },
): string {
  const lines = activeScriptLines(REPLACE_SCRIPT_KEY[kind]);
  const day = clean(when.dayWord);
  return renderLines(
    lines,
    {
      ผู้โทร: CALLER_ORG,
      ชื่อผู้รับ: polite(input.recipientName),
      ชื่อเจ้าหน้าที่: stripThaiNamePrefix(input.staffName),
      หน่วยงาน: clean(input.unitName) || 'ที่นัดไว้',
      // "พรุ่งนี้มีไป" ติดกันตามภาษาพูด · รูปวันที่เว้นวรรคก่อนคำถัดไป ("วันที่ 9 ตุลาคม มีไป")
      วัน: day.startsWith('วันที่') ? `${day} ` : day,
      เวลาเข้างาน: clean(when.startTime) || 'ที่นัดไว้',
    },
    lines.length,
  ).join(' ');
}

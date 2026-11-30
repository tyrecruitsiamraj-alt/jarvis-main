/**
 * ═══ ฟอร์มของกล่องลอย แบบ Google Form (เจ้าของ 30 พ.ย. 2569) ═══
 * "ต้องเลือกจากกล่องเลยตอนสร้างว่ากล่องนี้ใช้ฟอร์มอะไร แล้วให้ส่ง AI ไหม ฟอร์มไหนมีช่องกรอกแค่ไหน"
 * + "ตั้งได้แบบ Google form บังคับกรอกไหม" · ตั้งที่ ตั้งค่าบอร์ด › ประเภทกล่อง › ฟอร์ม
 *
 * ช่องหลัก (ชื่อ เบอร์ อายุ เพศ ที่อยู่ ช่องทาง) ยังอยู่ทุกฟอร์ม — AI และการจับคู่ใช้ · คำถามของกล่องต่อท้าย
 * คำตอบเก็บใน `public_job_applications.extra_answers.box` พร้อมป้ายคำถามตอนกรอก (แก้คำถามทีหลัง คำตอบเก่ายังอ่านออก)
 */

export type BoxQuestionType = 'short' | 'paragraph' | 'number' | 'date' | 'choice' | 'checkbox' | 'file';

export type BoxQuestion = {
  id: string;
  label: string;
  type: BoxQuestionType;
  required: boolean;
  /** ตัวเลือก — ใช้กับเลือกข้อเดียว/เลือกหลายข้อ */
  options?: string[];
};

export type BoxAnswer = { id: string; label: string; type: BoxQuestionType; value: string | string[] };

export const BOX_QUESTION_TYPES: ReadonlyArray<{ type: BoxQuestionType; label: string }> = [
  { type: 'short', label: 'ข้อความสั้น' },
  { type: 'paragraph', label: 'ย่อหน้า' },
  { type: 'number', label: 'ตัวเลข' },
  { type: 'date', label: 'วันที่' },
  { type: 'choice', label: 'เลือกข้อเดียว' },
  { type: 'checkbox', label: 'เลือกหลายข้อ' },
  { type: 'file', label: 'แนบไฟล์' },
];

const TYPES = new Set<string>(BOX_QUESTION_TYPES.map((t) => t.type));
export const BOX_MAX_QUESTIONS = 30;
const MAX_LABEL = 200;
const MAX_OPTIONS = 30;
const MAX_OPTION = 100;
const MAX_SHORT = 200;
const MAX_PARAGRAPH = 2000;

export const hasOptions = (t: BoxQuestionType): boolean => t === 'choice' || t === 'checkbox';

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function newBoxQuestionId(): string {
  return `q_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * คำถามจากหน้าตั้งค่า → เก็บเฉพาะที่ถูกรูป · ไม่มีชื่อคำถามทิ้ง · เลือกข้อเดียว/หลายข้อที่ไม่มีตัวเลือกทิ้ง
 * แนบไฟล์ได้ข้อเดียว (ใบสมัครเก็บไฟล์ได้ไฟล์เดียว) · รหัสซ้ำ/ผิดรูปสร้างใหม่
 */
export function cleanBoxQuestions(raw: unknown): BoxQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: BoxQuestion[] = [];
  const ids = new Set<string>();
  let file = false;
  for (const r of raw) {
    if (out.length >= BOX_MAX_QUESTIONS) break;
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const type = typeof o.type === 'string' && TYPES.has(o.type) ? (o.type as BoxQuestionType) : null;
    const label = clean(o.label, MAX_LABEL);
    if (!type || !label) continue;
    if (type === 'file') {
      if (file) continue;
      file = true;
    }
    let id = typeof o.id === 'string' && /^q_[a-z0-9]{2,16}$/.test(o.id) ? o.id : newBoxQuestionId();
    while (ids.has(id)) id = newBoxQuestionId();
    ids.add(id);
    const q: BoxQuestion = { id, label, type, required: o.required === true };
    if (hasOptions(type)) {
      const opts = Array.isArray(o.options) ? [...new Set(o.options.map((x) => clean(x, MAX_OPTION)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];
      if (opts.length === 0) continue;
      q.options = opts;
    }
    out.push(q);
  }
  return out;
}

/** กล่องนี้มีคำถามแนบไฟล์ไหม (หน้าสมัครโชว์ช่องแนบไฟล์ · ป้ายใช้ชื่อคำถาม) */
export const boxFileQuestion = (qs: readonly BoxQuestion[]): BoxQuestion | null => qs.find((q) => q.type === 'file') ?? null;

/**
 * คำตอบจากหน้าสมัคร (หน้าสาธารณะ ใครยิงตรงก็ได้) → เก็บเฉพาะคำถามที่กล่องมีจริง ตัวเลือกต้องอยู่ในรายการ
 * `hasFile` = ใบนี้แนบไฟล์มาจริง · `missing` = ข้อบังคับที่ยังไม่ตอบ (ป้ายคำถาม) — มี = ไม่รับใบ
 */
export function sanitizeBoxAnswers(
  raw: unknown,
  questions: readonly BoxQuestion[],
  hasFile: boolean,
  fileName?: string | null,
): { answers: BoxAnswer[]; missing: string[] } {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const answers: BoxAnswer[] = [];
  const missing: string[] = [];
  for (const q of questions) {
    const v = r[q.id];
    let value: string | string[] | null = null;
    if (q.type === 'file') value = hasFile ? clean(fileName, MAX_SHORT) || 'แนบแล้ว' : null;
    else if (q.type === 'checkbox') {
      const pick = Array.isArray(v) ? v.map((x) => clean(x, MAX_OPTION)).filter((x) => q.options?.includes(x)) : [];
      value = pick.length ? [...new Set(pick)] : null;
    } else if (q.type === 'choice') {
      const s = clean(v, MAX_OPTION);
      value = s && q.options?.includes(s) ? s : null;
    } else if (q.type === 'number') {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : NaN;
      value = Number.isFinite(n) ? String(n) : null;
    } else if (q.type === 'date') {
      const s = typeof v === 'string' ? v.trim() : '';
      value = /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
    } else {
      const s = typeof v === 'string' ? (q.type === 'paragraph' ? v.trim().slice(0, MAX_PARAGRAPH) : clean(v, MAX_SHORT)) : '';
      value = s || null;
    }
    if (value == null) {
      if (q.required) missing.push(q.label);
      continue;
    }
    answers.push({ id: q.id, label: q.label, type: q.type, value });
  }
  return { answers, missing };
}

/** บรรทัดในป๊อปผู้สมัคร — ป้าย = คำถามตอนกรอก */
export function boxAnswerLines(box: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(box)) return [];
  return box
    .filter((a): a is BoxAnswer => !!a && typeof a === 'object' && typeof (a as BoxAnswer).label === 'string')
    .filter((a) => a.type !== 'file')
    .map((a) => ({ label: a.label, value: Array.isArray(a.value) ? a.value.join(', ') : String(a.value ?? '') }))
    .filter((l) => l.value);
}

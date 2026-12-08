/**
 * ═══ ตรวจคำที่ AI จะพูดก่อนเข้าคิวทุกสาย (8 ธ.ค. 2569 · ไฟล์ Script_mismatch_Nov69 จาก AI Recruit) ═══
 * พ.ย. 2569 บทที่แก้เองมี "คุณชื่อผู้รับ}" (วงเล็บไม่ครบคู่) และ "คุณ{ชื่อผู้รับ}" → AI พูด "คุณชื่อผู้รับ}" / "คุณคุณสมชาย" กับคนจริงหลายพันสาย
 * ตัวกันตอนบันทึกบท (`validateScriptLines`) มีแล้วตั้งแต่ 30 พ.ย. — ตรงนี้กันอีกชั้นที่ข้อความจริงหลังแทนค่า
 * ครอบทุกทางที่ไม่ผ่านหน้าแก้บท (บทมาตรฐานในโค้ด · ค่าที่แทนเข้าไปเอง เช่น ชื่อ/ตำแหน่งที่มีวงเล็บปีกกา)
 * เจอ = สายนั้นไม่เข้าคิว + แจ้งทีม (เรียกจาก `insertQueueItems` ที่เดียว)
 */
import { stripThaiNamePrefix } from './lumosCallScript.js';

/** ข้อความที่ AI จะพูดใน payload — interview = `questions` · reminder = `steps[].message` */
export function spokenLines(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const p = payload as Record<string, unknown>;
  const out: string[] = [];
  if (Array.isArray(p.questions)) for (const q of p.questions) if (typeof q === 'string') out.push(q);
  if (Array.isArray(p.steps)) {
    for (const s of p.steps) {
      const m = s && typeof s === 'object' ? (s as Record<string, unknown>).message : null;
      if (typeof m === 'string') out.push(m);
    }
  }
  return out;
}

function payloadName(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) return '';
  const p = payload as Record<string, unknown>;
  const n = p.candidate_name ?? p.recipient_name;
  return typeof n === 'string' ? n : '';
}

/**
 * คืนเหตุ (ภาษาคน + ข้อความช่วงที่ผิด) หรือ null เมื่อพูดได้
 * - มี { หรือ } เหลือ = ตัวแปรไม่ถูกแทนค่า หรือวงเล็บไม่ครบคู่
 * - "คุณคุณ" = คำว่าคุณซ้อน · ยกเว้นชื่อจริงที่ขึ้นต้นด้วย "คุณ" (เช่น คุณากร → "คุณคุณากร" ถูกแล้ว) และ "ขอบคุณคุณ…"
 */
export function spokenScriptProblem(payload: unknown): string | null {
  const lines = spokenLines(payload);
  const name = stripThaiNamePrefix(payloadName(payload));
  const okName = name.startsWith('คุณ') ? `คุณ${name}` : null;
  for (const raw of lines) {
    const brace = raw.search(/[{}]/);
    if (brace >= 0) return `มีวงเล็บ { } เหลือในบท: "${snippet(raw, brace)}"`;
    const line = okName ? raw.split(okName).join('') : raw;
    const dup = line.search(/(?<!ขอบ)คุณคุณ/);
    if (dup >= 0) return `มีคำว่า "คุณคุณ" ในบท: "${snippet(line, dup)}"`;
  }
  return null;
}

function snippet(line: string, at: number): string {
  const from = Math.max(0, at - 15);
  return `${from > 0 ? '…' : ''}${line.slice(from, at + 25).trim()}${at + 25 < line.length ? '…' : ''}`;
}

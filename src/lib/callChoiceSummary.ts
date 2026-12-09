/**
 * สรุปผลการกด "เก็บไปโทรเอง" / "ส่ง AI โทร" เป็นข้อความเดียวบนจอ
 *
 * 🔴 กติกา: **ทำไม่ได้ต้องเห็น** — บางใบเก็บสำเร็จแต่ล็อกเบอร์ไม่ได้ (ไม่มีเบอร์ /
 * ใบไม่ผูกใบขอ) ซึ่งแปลว่า AI ยังโทรทับได้ · กลืนทิ้งแล้วขึ้นแค่ "สำเร็จ 5 คน"
 * = คนเข้าใจผิดว่าปลอดภัยแล้ว (บทเรียนเดิม: ปุ่มที่กดแล้วเงียบ)
 */
import { CALL_CHOICE_LABEL, type CallChoice } from '@/lib/callChoiceGuard';
import { paceLine, type AiCallPaceSummary } from '@/lib/aiCallPacing';

export type CallChoiceLike = {
  /** `release` = ปุ่ม "ลบออก" ในแท็บการติดตาม (1 ต.ค. 2569) — เป็นการกระทำ ไม่ใช่ค่าที่เก็บใน `call_choice` */
  choice: Extract<CallChoice, 'manual' | 'ai'> | 'release';
  done: number;
  skipped: Array<{ name: string; reason: string }>;
  /** ส่ง AI เป็นก้อน — โทรเสร็จกี่โมง · กี่คนเลื่อนไปโทรวันรุ่งขึ้น (`aiCallPacing.ts` · 9 ธ.ค. 2569) */
  pace?: AiCallPaceSummary | null;
};

/** จำนวนชื่อที่พิมพ์ในเหตุผลก่อนยุบเป็น "และอีก N คน" */
const NAMES_SHOWN = 3;

/**
 * 🔴 ส่งกลับแท็บผู้สมัคร (ลบออก / ถอย Lead) ทำสำเร็จ = ไม่ขึ้นแถบเลย (เจ้าของ 14 ต.ค. 2569 *"เอาออกไปเลยจากทุกหน้า"*)
 * คืน '' ⇒ ผู้เรียกส่งเข้า `say()` แล้วแถบไม่ขึ้น · ข้ามบางคนยังบอกเฉพาะคนที่ข้าม (ทำไม่ได้ต้องเห็น)
 */
export function summarizeCallChoice(outcome: CallChoiceLike, now: Date = new Date()): string {
  const verb =
    outcome.choice === 'release'
      ? 'ส่งกลับแท็บผู้สมัคร'
      : outcome.choice === 'manual'
        ? CALL_CHOICE_LABEL.manual
        : CALL_CHOICE_LABEL.ai;
  let head =
    outcome.done > 0
      ? outcome.choice === 'manual'
        ? `${verb} ${outcome.done} คน — จองใบ + ล็อกเบอร์กัน AI โทรทับแล้ว`
        : outcome.choice === 'release'
          ? `${verb} ${outcome.done} คนแล้ว`
          : `${verb} ${outcome.done} คน — เข้าคิวแล้ว`
      : `ยัง${verb}ไม่ได้เลย`;
  const quietRelease = outcome.choice === 'release' && outcome.done > 0;
  // ส่ง AI เป็นก้อน: บรรทัดเวลาโทรเสร็จต่อท้ายหัว (เจ้าของ 9 ธ.ค. 2569 "บนจอบอกเวลาโทรเสร็จ และบอกว่ามีกี่คนเลื่อนไปโทรพรุ่งนี้")
  const pace = outcome.choice === 'ai' && outcome.done > 0 ? paceLine(outcome.pace, now) : '';
  if (pace) head = `${head}\n${pace}`;
  if (outcome.skipped.length === 0) return quietRelease ? '' : head;

  // จัดกลุ่มตามเหตุผล — เหตุผลเดียวกันหลายคนอ่านง่ายกว่ารายคนยาวเป็นพืด
  const byReason = new Map<string, string[]>();
  for (const s of outcome.skipped) {
    const list = byReason.get(s.reason) ?? [];
    list.push(s.name);
    byReason.set(s.reason, list);
  }
  // 🔴 26 พ.ย. 2569 เจ้าของ "แยกกล่องเรื่องให้ชัดเจนดีไหม" — เหตุละบรรทัด ขึ้นต้นด้วยเหตุ + จำนวนคน แล้วค่อยชื่อ
  //    (เดิมต่อกันด้วย " · " ยาวเป็นพืด อ่านไม่ออกว่าใครติดเรื่องไหน) · ผู้แสดงต้องใช้ whitespace-pre-line
  const detail = [...byReason.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([reason, names]) => {
      const shown = names.slice(0, NAMES_SHOWN).join(', ');
      const more = names.length > NAMES_SHOWN ? ` และอีก ${names.length - NAMES_SHOWN} คน` : '';
      return `• ${reason} (${names.length} คน): ${shown}${more}`;
    })
    .join('\n');
  const skippedText = `ข้าม ${outcome.skipped.length} คน\n${detail}`;
  return quietRelease ? skippedText : `${head}\n${skippedText}`;
}

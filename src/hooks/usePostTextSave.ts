import * as React from 'react';
import { toast } from 'sonner';
import { saveUnitFieldOverridesPatch } from '@/lib/siamrajUnitRequestsApi';

/**
 * บันทึกข้อความโพสต์ (`post_text` ของใบขอ) — ตัวเดียวของป๊อป Autopost กับโพสต์เอง (9 ธ.ค. 2569)
 *
 * เจ้าของ "แก้แคปชั่นแล้ว พอกดเข้ามาใหม่ข้อมูลแคปชั่นมันกลับเป็นเหมือนเดิม" — ต้นเหตุสองข้อ:
 * 1. บันทึกลงฐานแล้ว แต่ใบขอที่หน้าแม่ถืออยู่ยังเป็นข้อความเก่า ⇒ สลับ Autopost/โพสต์เอง หรือสลับแท็บ ฟอร์มเกิดใหม่จากของเก่า
 *    ⇒ บันทึกสำเร็จแล้วเรียก `onSaved` ให้หน้าแม่แปะทับ
 * 2. พิมพ์แล้วปิด/สลับภายใน 0.9 วิ ตัวจับเวลาถูกล้าง ข้อความไม่ถูกบันทึก ⇒ ฟอร์มหายไปตอนยังมีที่ค้างบันทึก = บันทึกทันที
 *
 * เปิดดูเฉย ๆ ไม่เขียนฐาน — บันทึกเฉพาะเมื่อมี `dirty` (บทเรียน 27 ก.ย. 2569 ฟอร์มเซฟเองตอนเปิดดู)
 * คืน `flush(pending)` ไว้ให้ตัวจับเวลาของฟอร์มเรียก
 */
export function usePostTextSaveOnLeave(
  noteKey: string | null,
  dirty: { text: string | null } | null,
  onSaved?: (text: string | null) => void,
): (pending: { text: string | null }) => Promise<void> {
  const keyRef = React.useRef(noteKey);
  keyRef.current = noteKey;
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  const onSavedRef = React.useRef(onSaved);
  onSavedRef.current = onSaved;
  /** ข้อความล่าสุดที่ลงฐานแล้ว — กันบันทึกซ้ำตอนฟอร์มหายไป */
  const savedRef = React.useRef<{ text: string | null } | null>(null);

  const flush = React.useCallback(async (pending: { text: string | null }) => {
    const key = keyRef.current;
    if (!key) return;
    await saveUnitFieldOverridesPatch(key, { post_text: pending.text });
    savedRef.current = pending;
    onSavedRef.current?.(pending.text);
  }, []);

  React.useEffect(
    () => () => {
      const pending = dirtyRef.current;
      if (!pending || savedRef.current === pending) return;
      // ฟอร์มปิดไปแล้ว ไม่มีที่ขึ้นข้อความล้ม — แจ้งด้วย toast ให้รู้ว่าข้อความที่แก้ไม่ได้บันทึก (QA 12 ธ.ค. 2569 ข้อ 14 · เดิมกลืนเงียบ)
      void flush(pending).catch(() => toast.error('บันทึกข้อความโพสต์ไม่สำเร็จ — เปิดใหม่แล้วแก้อีกครั้ง'));
    },
    [flush],
  );
  return flush;
}

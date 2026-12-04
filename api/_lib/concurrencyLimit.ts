/**
 * จำกัดงานที่วิ่งพร้อมกัน (4 ธ.ค. 2569) — ใช้กับคิวรีแนบข้อมูลของรายชื่อผู้สมัคร
 * ช่องต่อฐานมี 10 (PG_MAX) ⇒ คำขอเดียวห้ามกินหมด ไม่งั้นคนอื่นต้องรอ (ล็อกอินไม่ได้ 24 พ.ย. 2569)
 * งานเริ่มตามลำดับที่เรียก · งานล้มไม่หยุดคิว (ผู้เรียกได้ error ที่ promise ของตัวเอง)
 */
export function concurrencyLimit(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: Array<() => void> = [];
  const next = () => {
    running -= 1;
    waiting.shift()?.();
  };
  return <T>(task: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        running += 1;
        let p: Promise<T>;
        try {
          p = task();
        } catch (e) {
          p = Promise.reject(e);
        }
        p.then(resolve, reject).finally(next);
      };
      if (running < max) start();
      else waiting.push(start);
    });
}

/**
 * รันงานพร้อมกันไม่เกิน `max` ก้อน — คืน Promise ที่ติด catch เงียบไว้แล้ว (กัน unhandled rejection ระหว่างรอ await ทีหลัง)
 * ผู้เรียก `await` แล้วยังได้ error เดิม
 */
export function makeLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= max) return;
    const go = queue.shift();
    if (go) go();
  };
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const p = new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active += 1;
        fn().then(resolve, reject).finally(() => {
          active -= 1;
          next();
        });
      });
      next();
    });
    p.catch(() => undefined);
    return p;
  };
}

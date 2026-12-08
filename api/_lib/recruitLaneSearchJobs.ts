/**
 * ═══ ค้นหาผู้สมัครเพิ่มแบบทำต่อเบื้องหลัง (8 ธ.ค. 2569) ═══
 *
 * เจอบนเว็บจริง: AI จัดอันดับใช้เวลาเกิน 60 วิ แต่ nginx/Cloudflare ตัดคำขอ `/api` ที่ 60 วิ (504)
 * ⇒ ป๊อปหาผู้สมัครเพิ่มทั้งการ์ดใบขอและกล่องลอยไม่เคยได้ผล · ส่ง AI โทรของการ์ดใบขอได้ 504 ทั้งที่ server ยังทำต่อ
 *
 * วิธีนี้: งานค้นหนึ่งงานต่อ (ใบ · owner) เก็บในหน่วยความจำ · คำขอรอได้ไม่เกิน `waitMs` แล้วตอบ 202 ให้หน้าเว็บถามซ้ำ
 * ผลที่เสร็จแล้วเก็บไว้ 10 นาที (ถามซ้ำ/กดส่งหลังค้นไม่ต้องให้ AI จัดอันดับใหม่) · ล้มแล้วลบทิ้ง ครั้งหน้าเริ่มใหม่
 * pure เรื่องเวลา (ส่ง `now` เข้ามาได้) — เทสต์ `tests/api/recruitLaneSearchJobs2569-12-08.test.ts`
 */
export const LANE_RESULT_TTL_MS = 10 * 60_000;
export const LANE_WAIT_MS = 25_000;

type Entry<T> = { promise: Promise<T>; done: boolean; at: number };

const jobs = new Map<string, Entry<unknown>>();

function sweep(now: number): void {
  for (const [k, e] of jobs) if (e.done && now - e.at > LANE_RESULT_TTL_MS) jobs.delete(k);
}

/** งานค้นของ key นี้ (ยังทำอยู่ = ใช้ตัวเดิม · เสร็จแล้วและ `refresh` = เริ่มใหม่) */
export function laneSearch<T>(key: string, start: () => Promise<T>, opts?: { refresh?: boolean; now?: number }): Promise<T> {
  const now = opts?.now ?? Date.now();
  sweep(now);
  const cur = jobs.get(key) as Entry<T> | undefined;
  if (cur && !(opts?.refresh && cur.done)) return cur.promise;
  const entry: Entry<T> = { promise: Promise.resolve(), done: false, at: now } as Entry<T>;
  entry.promise = start().then(
    (v) => {
      entry.done = true;
      entry.at = Date.now();
      return v;
    },
    (e: unknown) => {
      if (jobs.get(key) === entry) jobs.delete(key);
      throw e;
    },
  );
  // ไม่มีใครรอ (หน้าเว็บปิดไปแล้ว) ก็ห้ามเป็น unhandled rejection
  entry.promise.catch(() => undefined);
  jobs.set(key, entry as Entry<unknown>);
  return entry.promise;
}

/** รอผลไม่เกิน `ms` · ยังไม่เสร็จ = `{ pending: true }` (ผิดพลาด = โยนต่อ) */
export async function settleWithin<T>(p: Promise<T>, ms: number): Promise<{ pending: true } | { pending: false; value: T }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<{ pending: true }>((r) => {
    timer = setTimeout(() => r({ pending: true }), ms);
  });
  try {
    return await Promise.race([p.then((value) => ({ pending: false as const, value })), wait]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** ใช้ในเทสต์เท่านั้น */
export function __resetLaneSearchJobs(): void {
  jobs.clear();
}

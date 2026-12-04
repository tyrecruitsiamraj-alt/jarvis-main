/**
 * ═══ ที่เก็บสายติดตามในเครื่อง (3 ธ.ค. 2569 เจ้าของ "แก้หน้าติดตามต่อ" · ทาง ก "จำสายไว้ในเครื่อง") ═══
 * หน้าติดตามคิดทุกตัวเลขจากสายครบชุด (26,000+ สาย · เปิดทีไรโหลดใหม่ 20 วิ) ⇒ จำไว้ในเครื่อง แยกตามวันนัด
 * เปิดครั้งต่อไปถาม server เฉพาะลายนิ้วมือต่อวันนัด แล้วโหลดเฉพาะวันที่เปลี่ยน (`/api/follow?sync=`)
 *
 * กติกาที่สัญญากับเจ้าของ (ผลเสียที่ยอมรับ)
 * - เก็บไม่เกินวันเดียว (วันที่ไทย) — ข้ามวัน = ล้างแล้วโหลดใหม่ทั้งชุด
 * - กดออกจากระบบ = ล้างทิ้งทันที (`clearFollowSyncCache`) — ชื่อ/เบอร์ไม่ค้างในเครื่องที่ใช้ร่วมกัน
 * - แยกตามผู้ดู + สิทธิ์ BU (`viewer` จาก server) — สลับบัญชีแล้วไม่เห็นชุดของคนอื่น
 * - เครื่องเปิดที่เก็บไม่ได้ (โหมดส่วนตัว ฯลฯ) = โหลดเต็มแบบเดิม
 */
import type { FollowEntry } from './followApi';

const DB_NAME = 'jarvis-follow-sync';
const STORE = 'days';
const META = 'meta';

export type FollowDayDigest = Record<string, { n: number; h: string }>;
type DayRecord = { key: string; viewer: string; day: string; h: string; rows: FollowEntry[] };
type MetaRecord = { viewer: string; savedOn: string };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' }).createIndex('viewer', 'viewer');
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'viewer' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('open failed'));
  });
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('tx failed'));
    tx.onabort = () => reject(tx.error ?? new Error('tx aborted'));
  });

const reqP = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('request failed'));
  });

/** สายที่เก็บไว้ของผู้ดูนี้ (วันนัด → ลายนิ้วมือ + สาย) · เก็บข้ามวัน = ไม่มี (ล้างให้) */
export async function readFollowDays(viewer: string, today: string): Promise<Map<string, { h: string; rows: FollowEntry[] }>> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE, META], 'readonly');
    const meta = (await reqP(tx.objectStore(META).get(viewer))) as MetaRecord | undefined;
    if (!meta || meta.savedOn !== today) {
      await done(tx).catch(() => undefined);
      await clearViewer(db, viewer);
      return new Map();
    }
    const recs = (await reqP(tx.objectStore(STORE).index('viewer').getAll(viewer))) as DayRecord[];
    await done(tx).catch(() => undefined);
    return new Map(recs.map((r) => [r.day, { h: r.h, rows: r.rows }]));
  } finally {
    db.close();
  }
}

/** เขียนวันที่เปลี่ยน + ลบวันที่หายไป (ทำทีละวัน · ของที่ไม่เปลี่ยนไม่เขียนซ้ำ) */
export async function writeFollowDays(
  viewer: string,
  today: string,
  put: ReadonlyArray<{ day: string; h: string; rows: FollowEntry[] }>,
  remove: readonly string[],
): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE, META], 'readwrite');
    const store = tx.objectStore(STORE);
    for (const d of put) store.put({ key: `${viewer}|${d.day}`, viewer, day: d.day, h: d.h, rows: d.rows } satisfies DayRecord);
    for (const day of remove) store.delete(`${viewer}|${day}`);
    tx.objectStore(META).put({ viewer, savedOn: today } satisfies MetaRecord);
    await done(tx);
  } finally {
    db.close();
  }
}

async function clearViewer(db: IDBDatabase, viewer: string): Promise<void> {
  const tx = db.transaction([STORE, META], 'readwrite');
  const keys = (await reqP(tx.objectStore(STORE).index('viewer').getAllKeys(viewer))) as IDBValidKey[];
  for (const k of keys) tx.objectStore(STORE).delete(k);
  tx.objectStore(META).delete(viewer);
  await done(tx);
}

/** ออกจากระบบ = ล้างทั้งที่เก็บ (ทุกผู้ดูในเครื่องนี้) · ล้มเงียบ (ห้ามทำให้ออกจากระบบไม่ได้) */
export async function clearFollowSyncCache(): Promise<void> {
  try {
    if (typeof indexedDB === 'undefined') return;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(DB_NAME);
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
  } catch {
    /* ไม่มีที่เก็บ = ไม่มีอะไรให้ล้าง */
  }
}

/** วันที่ต้องโหลดใหม่ (ลายนิ้วมือไม่ตรง/ยังไม่มี) + วันที่หายไปจาก server */
export function diffFollowDays(
  server: FollowDayDigest,
  cached: ReadonlyMap<string, { h: string }>,
): { fetch: string[]; remove: string[] } {
  const fetch = Object.keys(server).filter((d) => cached.get(d)?.h !== server[d].h);
  const remove = [...cached.keys()].filter((d) => !(d in server));
  return { fetch, remove };
}

/** แบ่งวันที่ต้องโหลดเป็นก้อน ก้อนละไม่เกิน ~`maxRows` สาย (ตามจำนวนใน digest) — ยิงพร้อมกันได้ */
export function chunkFollowDays(days: readonly string[], digest: FollowDayDigest, maxRows = 2500): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let n = 0;
  for (const d of days) {
    const c = digest[d]?.n ?? 0;
    if (cur.length > 0 && (n + c > maxRows || cur.length >= 120)) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(d);
    n += c;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** ลำดับเดียวกับเส้นเดิม (created_at ใหม่ก่อน · id มากก่อน) — บางจออ่านลำดับของรายการ */
export function sortFollowLikeServer(rows: FollowEntry[]): FollowEntry[] {
  return rows.sort((a, b) => {
    const ca = String((a as { created_at?: string }).created_at ?? '');
    const cb = String((b as { created_at?: string }).created_at ?? '');
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

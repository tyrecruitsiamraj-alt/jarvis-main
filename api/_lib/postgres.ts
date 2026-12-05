import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { getDatabaseUrl, getPgSchema, isPgSslEnabled } from './env.js';
import { logError } from './logger.js';

type PoolState = {
  pool: Pool | null;
};

const globalForPg = globalThis as unknown as { __jarvisPgPool?: PoolState };

function getOrCreatePool(): Pool {
  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    throw new Error('Missing DATABASE_URL/POSTGRES_URL');
  }

  if (!globalForPg.__jarvisPgPool) {
    globalForPg.__jarvisPgPool = { pool: null };
  }

  if (globalForPg.__jarvisPgPool.pool) return globalForPg.__jarvisPgPool.pool;

  const pool = new Pool({
    connectionString: databaseUrl,
    // Vercel Postgres usually requires SSL. If your URL already includes SSL, this can be ignored.
    ssl: isPgSslEnabled()
      ? {
          rejectUnauthorized: false,
        }
      : undefined,
    max: process.env.PG_MAX ? Number(process.env.PG_MAX) : 10,
  });

  // ⚠ ต้องมี listener 'error' เสมอ — idle client ใน pool ที่โดน backend ตัด/ECONNRESET จะ emit
  // 'error' ที่ระดับ pool; ถ้าไม่มี listener Node จะถือเป็น unhandled แล้ว crash ทั้ง process
  // (เจอบ่อยขึ้นเมื่อมี worker ที่ idle ยาวระหว่างรอบ) — log แล้วกลืน; pool จะทิ้ง client เสีย
  // แล้วสร้างใหม่ให้เองในรอบ query ถัดไป
  pool.on('error', (err) => {
    logError('pg.pool.idle_error', { message: err instanceof Error ? err.message : String(err) });
  });

  // ตั้ง search_path แบบ synchronous ก่อนปล่อย connection ให้ query — กัน race กับ query แรก
  pool.on('connect', (client) => {
    const schema = getPgSchema();
    if (!schema) return;
    client.query(`SET search_path TO "${schema}"`).catch(() => {
      /* ignore — queries use qualified table names where critical */
    });
  });

  globalForPg.__jarvisPgPool.pool = pool;
  return pool;
}

export async function dbPing(): Promise<boolean> {
  const pool = getOrCreatePool();
  const result = await pool.query<{ ok: number }>('select 1 as ok');
  return result.rows[0]?.ok === 1;
}

/**
 * ═══ ช่วงอ่านอย่างเดียว (5 ธ.ค. 2569 · เจ้าของ "ระวังเรื่องการไปลบข้อมูล ห้ามเกิดอีก") ═══
 * ตัวเตรียมล่วงหน้าเบื้องหลังเรียกตัวอ่านของหน้า (เช่น ภาพรวม) ใน `runReadOnly` — ทุกคำสั่งในช่วงนี้วิ่งในธุรกรรม
 * `read only` ที่ตัวฐาน ⇒ ถ้ามีโค้ดไหนเผลอเขียน ฐานปัดตก (ไม่ใช่แค่สัญญาในโค้ด) · ตัดที่ 20 วิ
 * `outsideReadOnly` = งานดูแลระบบที่ทำอยู่แล้วตามรอบ (เช่น รีเฟรชสำเนาใบขอทุก 5 นาที) ไม่ให้ติดช่วงนี้ไปด้วย
 */
const readOnlyScope = new AsyncLocalStorage<boolean>();
export function runReadOnly<T>(fn: () => Promise<T>): Promise<T> {
  return readOnlyScope.run(true, fn);
}
export function outsideReadOnly<T>(fn: () => Promise<T>): Promise<T> {
  return readOnlyScope.exit(fn);
}
export function isReadOnlyScope(): boolean {
  return readOnlyScope.getStore() === true;
}

export async function dbQuery<T>(
  text: string,
  params?: unknown[]
): Promise<{ rows: T[] }> {
  const pool = getOrCreatePool();
  if (isReadOnlyScope()) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await setSearchPath(client);
      await client.query(`SET LOCAL statement_timeout = '20s'`);
      const result = await client.query<T & QueryResultRow>(text, params);
      await client.query('COMMIT');
      return { rows: result.rows };
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* connection may already be broken */
      }
      throw e;
    } finally {
      client.release();
    }
  }
  const result = await pool.query<T>(text, params);
  return { rows: result.rows };
}

/** Run queries on an existing transaction client. */
export async function dbQueryInTx<T extends QueryResultRow>(
  client: PoolClient,
  text: string,
  params?: unknown[],
): Promise<{ rows: T[] }> {
  const result = await client.query<T>(text, params);
  return { rows: result.rows };
}

async function setSearchPath(client: PoolClient): Promise<void> {
  const schema = getPgSchema();
  if (schema) {
    await client.query(`SET search_path TO "${schema}"`);
  }
}

/**
 * Atomic transaction wrapper. Rolls back on any thrown error.
 * Use dbQueryInTx inside the callback — do not mix with dbQuery in the same unit of work.
 */
export async function dbTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getOrCreatePool();
  const client = await pool.connect();
  try {
    await client.query(isReadOnlyScope() ? 'BEGIN READ ONLY' : 'BEGIN');
    await setSearchPath(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection may already be broken */
    }
    throw e;
  } finally {
    client.release();
  }
}

/**
 * งานยาวที่ห้ามวิ่งทับกันข้ามคำขอ/เครื่อง — ล็อก advisory ระดับ session บน connection เฉพาะตัว
 * (12 ต.ค. 2569 · รอบดึง iRecruit ส่งคนแทน กับปุ่มพัก AI เคยวิ่งทับกัน แล้วส่งแผนของสายที่เพิ่งเปลี่ยนเป็นคนโทรให้ Lumos)
 * งานข้างในใช้ `dbQuery` ตามปกติได้ (ล็อกถือไว้ที่ connection แยก) · ปลดล็อกเสมอแม้งานล้ม
 */
export async function withSessionLock<T>(key: number, fn: () => Promise<T>): Promise<T> {
  const pool = getOrCreatePool();
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [key]);
    try {
      return await fn();
    } finally {
      await client.query('select pg_advisory_unlock($1)', [key]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

export function isPgUniqueViolation(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    (e as { code: string }).code === '23505'
  );
}

export function isPgForeignKeyViolation(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    (e as { code: string }).code === '23503'
  );
}

/**
 * ตารางยังไม่มี (42P01 undefined_table) — เกิดตอนโค้ดใหม่ขึ้นก่อน migration รัน
 * ใช้ตอบข้อความที่คนอ่านรู้เรื่องแทนจะปล่อย error ดิบของ Postgres ออกไปหน้าเว็บ
 */
export function isPgUndefinedTable(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    (e as { code: string }).code === '42P01'
  );
}


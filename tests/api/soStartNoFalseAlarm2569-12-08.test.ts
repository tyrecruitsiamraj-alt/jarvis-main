/**
 * ป๊อปโพสต์เตือน "ติดต่อระบบ So Scraping ไม่ได้" ทั้งที่ So Scraping เริ่มงานแล้ว (8 ธ.ค. 2569 · 5/5 ครั้งใน 30 วัน)
 * ต้นเหตุ: start ตอบช้า ~14–18 วิ แต่ Jarvis รอแค่ 10 วิ · แก้: รอ start 30 วิ + ถามสถานะก่อนบอกว่าติดต่อไม่ได้
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SO_START_UNREACHABLE, soRequestTaken, startSoRequest } from '../../api/_lib/soScrapingOptions';

const KEY = { baseUrl: 'https://so.example', key: 'k' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noSleep = async () => {};

/** start ล้ม (เหมือนหมดเวลา) · status ตอบตามที่ให้ */
function fakeSo(statusBodies: unknown[]) {
  const calls: string[] = [];
  let i = 0;
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    if (String(url).includes('/start')) throw new Error('aborted');
    const b = statusBodies[Math.min(i, statusBodies.length - 1)];
    i += 1;
    if (b instanceof Error) throw b;
    return json(200, b);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

describe('start ไม่ตอบ ≠ ไม่ได้เริ่ม', () => {
  it('So Scraping รับใบไปแล้ว (in_progress) = เริ่มแล้ว ไม่ขึ้นเตือน', async () => {
    const so = fakeSo([{ requests: [{ request_no: 'OPL6900001', type: 'content', jarvis_status: 'in_progress', run_status: 'running' }] }]);
    const r = await startSoRequest('OPL6900001', { key: KEY, fetchImpl: so.fetchImpl, sleep: noSleep });
    expect(r.state).toBe('started');
  });

  it('ยัง pending แต่มีรอบเครื่องแล้ว = เริ่มแล้ว', async () => {
    expect(await soRequestTaken(KEY.baseUrl, KEY.key, 'OPL6900001', fakeSo([{ requests: [{ request_no: 'OPL6900001', type: 'content', jarvis_status: 'pending', run_status: 'queued' }] }]).fetchImpl)).toBe(true);
  });

  it('รอบแรกยัง pending รอบสองรับแล้ว = เริ่มแล้ว', async () => {
    const so = fakeSo([
      { requests: [{ request_no: 'OPL6900001', type: 'content', jarvis_status: 'pending', run_status: null }] },
      { requests: [{ request_no: 'OPL6900001', type: 'content', jarvis_status: 'in_progress', run_status: 'queued' }] },
    ]);
    expect((await startSoRequest('OPL6900001', { key: KEY, fetchImpl: so.fetchImpl, sleep: noSleep })).state).toBe('started');
  });

  it('ยังไม่รับจริง = บอกติดต่อไม่ได้เหมือนเดิม (กดเริ่มงานอีกครั้งได้)', async () => {
    const so = fakeSo([{ requests: [{ request_no: 'OPL6900001', type: 'content', jarvis_status: 'pending', run_status: null }] }]);
    expect(await startSoRequest('OPL6900001', { key: KEY, fetchImpl: so.fetchImpl, sleep: noSleep })).toEqual({ state: 'error', message: SO_START_UNREACHABLE });
    expect(so.calls.filter((u) => u.includes('/status')).length).toBe(2);
  });

  it('ถามสถานะไม่ได้ด้วย = ติดต่อไม่ได้ (ไม่เดาว่าเริ่มแล้ว)', async () => {
    const so = fakeSo([new Error('down')]);
    expect((await startSoRequest('OPL6900001', { key: KEY, fetchImpl: so.fetchImpl, sleep: noSleep })).state).toBe('error');
  });

  it('start ตอบปกติ = ไม่ถามสถานะซ้ำ', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(String(url));
      return json(200, { ok: true, worker: 'SONB-RM009' });
    }) as unknown as typeof fetch;
    expect((await startSoRequest('OPL6900001', { key: KEY, fetchImpl, sleep: noSleep })).state).toBe('started');
    expect(calls).toHaveLength(1);
  });

  it('เวลารวมไม่เกิน proxy 60 วิของ nginx', () => {
    const src = readFileSync('api/_lib/soScrapingOptions.ts', 'utf8');
    const n = (name: string) => Number(src.match(new RegExp(`const ${name} = ([\\d_]+);`))?.[1].replace(/_/g, ''));
    expect(n('START_TIMEOUT_MS') + 2 * n('TAKEN_TIMEOUT_MS') + 3_000).toBeLessThan(60_000);
  });
});

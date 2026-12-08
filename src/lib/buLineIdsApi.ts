import React from 'react';
import { apiFetch } from './apiFetch';
import type { BuLineIds } from './buLineIds';

/** แอดไลน์ประจำ BU (13 พ.ย. 2569) — อ่านครั้งเดียวต่อการเปิดหน้า (ค่าไม่ค่อยเปลี่ยน) · บันทึกแล้วล้างสำเนา */
let cached: Promise<BuLineIds> | null = null;

async function readError(r: Response): Promise<never> {
  const data = (await r.json().catch(() => ({}))) as { message?: string };
  throw new Error(data.message || `ระบบตอบ ${r.status}`);
}

export function fetchBuLineIds(fresh = false): Promise<BuLineIds> {
  if (!cached || fresh) {
    cached = apiFetch('/api/bu-line-ids')
      .then(async (r) => (r.ok ? ((await r.json()) as { ids: BuLineIds }).ids : readError(r)))
      .catch((e: unknown) => {
        cached = null;
        throw e;
      });
  }
  return cached;
}

export async function saveBuLineId(bu: string, lineId: string): Promise<BuLineIds> {
  const r = await apiFetch('/api/bu-line-ids', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bu, lineId }) });
  if (!r.ok) return readError(r);
  const ids = ((await r.json()) as { ids: BuLineIds }).ids;
  cached = Promise.resolve(ids);
  return ids;
}

/** BU ที่ลิงก์สมัครพาไปแชต LINE (207 · 4 ธ.ค. 2569) — หน้าตั้งค่าเท่านั้น */
export async function fetchApplyViaLine(): Promise<Record<string, boolean>> {
  const r = await apiFetch('/api/bu-line-ids');
  if (!r.ok) return readError(r);
  return ((await r.json()) as { applyViaLine?: Record<string, boolean> }).applyViaLine ?? {};
}

export async function saveApplyViaLine(bu: string, on: boolean): Promise<Record<string, boolean>> {
  const r = await apiFetch('/api/bu-line-ids', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bu, applyViaLine: on }) });
  if (!r.ok) return readError(r);
  return ((await r.json()) as { applyViaLine?: Record<string, boolean> }).applyViaLine ?? {};
}

/** LIFF ID ต่อ BU (209 · 8 ธ.ค. 2569) — หน้าตั้งค่าเท่านั้น */
export async function fetchLiffIds(): Promise<Record<string, string>> {
  const r = await apiFetch('/api/bu-line-ids');
  if (!r.ok) return readError(r);
  return ((await r.json()) as { liffIds?: Record<string, string> }).liffIds ?? {};
}

/** ตั้ง LIFF ID ของ BU · ว่าง = ลบ (ลิงก์สมัครกลับไปแชต "สมัครงาน #รหัส") */
export async function saveLiffId(bu: string, liffId: string): Promise<Record<string, string>> {
  const r = await apiFetch('/api/bu-line-ids', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bu, liffId }) });
  if (!r.ok) return readError(r);
  return ((await r.json()) as { liffIds?: Record<string, string> }).liffIds ?? {};
}

/** ID LINE ของ BU นี้ · ยังโหลดไม่มา/ไม่ได้ตั้ง/อ่านไม่ได้ = null (ไม่มีบรรทัดแอดไลน์) */
export function useBuLineId(bu: string | null): string | null {
  const [ids, setIds] = React.useState<BuLineIds | null>(null);
  React.useEffect(() => {
    let alive = true;
    fetchBuLineIds()
      .then((v) => alive && setIds(v))
      .catch(() => alive && setIds(null));
    return () => {
      alive = false;
    };
  }, []);
  return bu && ids ? (ids[bu] ?? null) : null;
}

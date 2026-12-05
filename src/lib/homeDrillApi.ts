import { apiFetch } from './apiFetch';
import type { DrillPayload, DrillSet } from './homeDrill';

/**
 * แผงไล่เดือนของกล่องหน้าหลัก (22 พ.ย. 2569) — ชุดเดียวใช้ทุกกล่อง จำไว้ 20 วิต่อ BU (กดกล่องอื่นต่อไม่ต้องโหลดใหม่)
 * เดิม 2 นาที ซ้อนกับแคชของ server ⇒ ใบขอที่ ERP ปิดยังโผล่ในป๊อปเกิน 5 นาที (QA 5 ธ.ค. 2569 ข้อ 42)
 * พังแล้วไม่จำ — กดใหม่ได้ลองอีกครั้ง
 */
const KEEP_MS = 20_000;
const kept = new Map<string, { at: number; p: Promise<DrillPayload> }>();

/** `set` = ชุดใบสมัคร (ค่าเริ่ม) หรือชุดใบขอ (กล่องใบขอ · 23 พ.ย. 2569) */
export function fetchHomeDrill(bu: string | null, set: DrillSet = 'applicants'): Promise<DrillPayload> {
  const key = `${set}|${bu ?? ''}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.p;
  const q = new URLSearchParams();
  if (bu) q.set('bu', bu);
  if (set === 'requests') q.set('set', 'requests');
  const p = apiFetch(`/api/home-drill${q.toString() ? `?${q}` : ''}`).then(async (r) => {
    const data = (await r.json().catch(() => null)) as (DrillPayload & { message?: string }) | null;
    if (!r.ok || !data) throw new Error(data?.message || `โหลดข้อมูล 12 เดือนไม่ขึ้น (HTTP ${r.status})`);
    return data;
  });
  kept.set(key, { at: Date.now(), p });
  p.catch(() => kept.delete(key));
  return p;
}

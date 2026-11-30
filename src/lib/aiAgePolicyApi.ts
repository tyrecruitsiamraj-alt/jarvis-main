import { apiFetch } from '@/lib/apiFetch';
import { readErrorMessage, readJsonSafe } from '@/lib/api';
import { normalizeAiAgePolicy, type AiAgePolicy } from '@/lib/aiAgePolicy';

/** อายุที่ AI ไม่โทร แยกตาม BU (`/api/ai-age-policy` · 30 พ.ย. 2569) */
export async function fetchAiAgePolicy(): Promise<AiAgePolicy> {
  const r = await apiFetch('/api/ai-age-policy');
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดค่าอายุไม่สำเร็จ'));
  const j = await readJsonSafe<{ policy?: unknown }>(r);
  return normalizeAiAgePolicy(j?.policy ?? null);
}

export async function saveAiAgePolicy(next: AiAgePolicy): Promise<AiAgePolicy> {
  const r = await apiFetch('/api/ai-age-policy', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(next),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'บันทึกค่าอายุไม่สำเร็จ'));
  const j = await readJsonSafe<{ policy?: unknown }>(r);
  return normalizeAiAgePolicy(j?.policy ?? null);
}

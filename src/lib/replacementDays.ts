/**
 * ═══ วันที่ส่งคนแทนจาก ERP (เมนู XP-1050 "Export ข้อมูลการขาดงาน/ลางาน และการส่งคนแทนงาน") ═══
 *
 * เจ้าของ 9 ธ.ค. 2569 Choice "หักวันที่ส่งคนแทนออก (แนะนำ)":
 * > *"อยากรู้ด้วยว่าใบขอนั้นส่งคนแทนไปกี่วัน เพราะบางใบค้างมา 100 วัน แต่อาจจะส่งคนแทนได้"*
 * ⇒ วันโดนปรับ/ลดมูลค่าของใบขอ = วันที่ขาดคน − วันที่ส่งคนแทนไปจริง (ไม่ใช้ติ๊ก "ต้องส่งคนแทน" ยกเว้นทั้งใบแล้ว)
 *
 * ที่มาใน ERP: ใบขอคนแทน `st_replace_head` (เลข SQ…) + ช่วงวัน `st_replace_type` + ใบส่งคนแทน `st_sent_replace_head`
 * - นับเฉพาะใบที่ส่งคนไปแล้ว (มีใบส่งที่ไม่ถูกยกเลิก) · ใบ/บรรทัดที่ยกเลิกไม่นับ
 * - นับเฉพาะเหตุที่เป็น "ตำแหน่งว่าง" (`REPLACEMENT_VACANCY_ABSENCE_CODES`) — ลาป่วย/ลากิจ/พักร้อน ของคนที่ยังทำงานอยู่
 *   ไม่เกี่ยวกับใบขอ (ตำแหน่งไม่ได้ว่าง) จึงไม่หักให้ใบขอ
 * - ใบส่งคนแทนมีเลขใบขอแค่ราว 4% (พ.ย. 2569: 61/1,525) ⇒ จับด้วยไซต์ + วัน แล้วแบ่งให้ใบที่ต้องการก่อนก่อน
 *   (ตัวแบ่งเดิมใน `requestPenaltyLedger` / `allocateReplacements`)
 * - รวมกับคนแทนที่ดึงจาก iRecruit ด้วยค่าที่มากกว่าต่อไซต์ต่อวัน — คนเดียวกันอาจอยู่ทั้งสองที่ ห้ามบวกกัน
 * ไฟล์นี้ pure — เทสต์ `tests/api/replacementDaysErp2569-12-09.test.ts`
 */

/**
 * รหัสเหตุใน `st_ms_absence_type` ที่เป็นตำแหน่งว่าง (ส่งคนแทนระหว่างหาคนใหม่):
 * 007/012 ลาออก · 008 เปิดไซด์ · 009 เพิ่มอัตรา(คน) · 010 เพิ่มตำแหน่ง · 011 เปลี่ยนคน · 013 พ้นสภาพ · 014 ย้ายหน่วยงาน · 015 ย้ายตำแหน่ง
 */
export const REPLACEMENT_VACANCY_ABSENCE_CODES = ['007', '008', '009', '010', '011', '012', '013', '014', '015'] as const;

export type ReplacementRange = { site: string; beginYmd: string; endYmd: string; qty: number };
export type ReplacementDaysBySite = Record<string, Array<[string, number]>>;

const DAY_MS = 86_400_000;
const t = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** ช่วงยาวผิดปกติ (คีย์ปีผิด) ไม่ขยายเกินนี้ — ERP ยาวสุดจริง 155 วัน (วัด 9 ธ.ค. 2569) */
const MAX_SPAN_DAYS = 400;

/** ช่วงวันส่งคนแทน → ไซต์ → [วัน, คน] (รวมคนในวันเดียวกัน) · ตัดให้อยู่ใน `since`..`today` */
export function expandReplacementRanges(rows: readonly ReplacementRange[], since: string, today: string): ReplacementDaysBySite {
  const acc = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const site = r.site.trim();
    if (!site || !r.beginYmd || !r.endYmd) continue;
    const qty = Math.max(1, Math.round(r.qty) || 1);
    const from = r.beginYmd > since ? r.beginYmd : since;
    const to = r.endYmd < today ? r.endYmd : today;
    if (to < from || (t(to) - t(from)) / DAY_MS > MAX_SPAN_DAYS) continue;
    const days = acc.get(site) ?? new Map<string, number>();
    for (let ms = t(from); ms <= t(to); ms += DAY_MS) {
      const d = ymdOf(ms);
      days.set(d, (days.get(d) ?? 0) + qty);
    }
    acc.set(site, days);
  }
  const out: ReplacementDaysBySite = {};
  for (const [site, days] of acc) out[site] = [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

/** รวมสองแหล่ง (iRecruit · ERP) — ต่อไซต์ต่อวันเอาค่าที่มากกว่า (คนเดียวกันอยู่ได้ทั้งสองแหล่ง) */
export function mergeReplacementDays(...sources: ReadonlyArray<ReplacementDaysBySite | null | undefined>): ReplacementDaysBySite {
  const acc = new Map<string, Map<string, number>>();
  for (const src of sources) {
    if (!src) continue;
    for (const [site, days] of Object.entries(src)) {
      const m = acc.get(site) ?? new Map<string, number>();
      for (const [d, n] of days) if (n > (m.get(d) ?? 0)) m.set(d, n);
      acc.set(site, m);
    }
  }
  const out: ReplacementDaysBySite = {};
  for (const [site, m] of acc) out[site] = [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

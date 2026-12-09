/**
 * ═══ เลขกล่องลอย — ใช้แทนเลขใบขอตอนสั่ง Scrap (เจ้าของ 8 ธ.ค. 2569 Choice "ใช้เลขกล่องแทนเลขใบขอ") ═══
 *
 * So Scraping ผูกทุกอย่างกับ `request_no` (รับคำสั่ง · ปิดงาน · ส่งรายชื่อกลับ `scrape_tasks.source_request_no`)
 * กล่องลอยไม่มีใบขอ ⇒ ได้เลขของตัวเอง `BOX-<BU>-<ประเภทกล่อง>` เช่น `BOX-LBD-DRIVER`
 * - กล่องหนึ่งประเภทใน BU หนึ่ง = เลขเดียว (So Scraping มีงานเดียวต่อเลข · สั่งใหม่ = รอบใหม่ของงานเดิม)
 * - ตัวพิมพ์ใหญ่เสมอ (ฝั่งอ่านรายชื่อ `upper(source_request_no)`) · ประเภทกล่องในระบบเป็นตัวเล็ก (`KIND_CODE`)
 * - ไม่ชนเลขใบขอจริง (`^[A-Z]{2,4}\d{7}$`) เพราะมีขีด
 */
export const BOX_REQUEST_PREFIX = 'BOX-';
const BOX_REQUEST_RE = /^BOX-([A-Z]{2,4})-([A-Z0-9_]{1,40})$/i;

/** เลขกล่องของประเภท + BU · ค่าผิดรูป = null */
export function boxRequestNo(bu: string | null | undefined, kind: string | null | undefined): string | null {
  const b = (bu ?? '').trim().toUpperCase();
  const k = (kind ?? '').trim().toUpperCase();
  const no = `${BOX_REQUEST_PREFIX}${b}-${k}`;
  return BOX_REQUEST_RE.test(no) ? no : null;
}

/** เลขกล่อง → BU + ประเภทกล่อง (ตัวเล็กแบบในระบบ) · ไม่ใช่เลขกล่อง = null */
export function parseBoxRequestNo(raw: string | null | undefined): { bu: string; kind: string } | null {
  const m = BOX_REQUEST_RE.exec((raw ?? '').trim());
  return m ? { bu: m[1].toUpperCase(), kind: m[2].toLowerCase() } : null;
}

/** คีย์การ์ดของกล่อง (`standalone:<ประเภท>`) ที่เลขกล่องนี้เป็นของ */
export const boxJobIdOfRequestNo = (raw: string): string | null => {
  const box = parseBoxRequestNo(raw);
  return box ? `standalone:${box.kind}` : null;
};

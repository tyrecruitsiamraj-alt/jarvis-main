/**
 * ตาราง SLA **แยกตามชนิดใบขอ** (ฉุกเฉิน/ย้อนหลัง · ฉุกเฉิน · ล่วงหน้า)
 *
 * เจ้าของสั่ง: *"หน้า Dashboard ข้อมูลต้องเปลี่ยนตาม Filter เพิ่มนี่ด้วยพวกฉุกเฉิน ล่วงหน้า ฯลฯ
 * พวกนั้นอะอยากให้มีบอกด้วยว่าปิดทัน / ไม่ทัน อย่างละกี่ใบ"*
 *
 * ทำไมต้องมีไฟล์นี้ ทั้งที่ระบบมี `buildSlaSummary` อยู่แล้ว:
 * ของเดิมเป็นยอดรวม 5 ถังแบนราบ ตอบได้แค่ "ทั้งระบบเกิน SLA กี่ใบ" — ไม่ได้ตอบว่า
 * **ใบชนิดไหน** ที่ปิดไม่ทัน ซึ่งเป็นคำถามที่เจ้าของถาม (ใบฉุกเฉิน 7 วัน กับใบล่วงหน้า 15 วัน
 * คนละเกณฑ์กัน รวมกันแล้วอ่านไม่ได้ความ)
 *
 * 🔴 กติกาที่ล็อกไว้ด้วยเทสต์:
 * 1. **แถวต้องบวกได้เท่ายอดของแถวนั้นเสมอ** (5 ถัง + ไม่ระบุ = total) — โปรเจกต์นี้เจ็บมาแล้ว
 *    กับเลขที่ "ถูกแต่ตอบผิดคำถาม" จึงต้องมี sum-check
 * 2. **ชนิดใบขอมาจาก `computeJobUrgency()` ที่เดียว** — ห้ามคิดเส้นแบ่ง 7 วันเองซ้ำ
 *    (กติกาเดิมของ `requestLeadKind.ts`)
 * 3. **นับเป็น "ใบ" ไม่ใช่อัตรา** — คำถามคือ "อย่างละกี่ใบ" · 1 record = 1 ใบขอ
 * 4. **ใบที่ยังคิด SLA ไม่ได้ต้องไม่หายเงียบ** → ถัง `unknown` (โชว์เฉพาะเมื่อมีจริง)
 */

import { computeJobUrgency } from '@/lib/jobUrgency';
import { jobToRequestControlRecord, type RequestControlRecord } from '@/lib/requestControl';
import type { JobRequest } from '@/types';
import {
  REQUEST_LEAD_KIND_LABEL,
  REQUEST_LEAD_KIND_TONE,
  type RequestLeadKind,
} from '@/lib/requestLeadKind';
import type { ToneKey } from '@/lib/designTokens';
import { computeJobSla, type SlaStatus } from '@/lib/jobSla';

/**
 * ช่องในตาราง — คีย์ตรงกับ `slaStatus` ของ record บวกสองถังพิเศษ
 *
 * 🔴 `cancelled` **ต้องแยกออกมาเอง** ไม่ใช้ `slaStatus` ตรง ๆ:
 * `computeJobSla()` ตอบ `closed_*` เฉพาะเมื่อ `controlStatus === 'fully_closed'`
 * ใบที่ **ยกเลิก** จึงตกไปกิ่งเดียวกับใบที่ยังเปิด แล้วกลายเป็น `breached` ถ้าเลยกำหนด
 * → บนจอจะอ่านว่า "ยังไม่ปิด · เกินแล้ว" ทั้งที่ใบถูกยกเลิกไปแล้ว (เจอจริงตอนตรวจงาน
 * 22 ส.ค. 2569: ดึงชุดใบปิดเข้ามาแล้วช่อง "เกินแล้ว" กระโดดจาก 200 → 1,582)
 * และมันชนกติกาแม่ของโปรเจกต์: **ห้ามปนยกเลิกกับหาได้/ค้าง**
 */
export type SlaCellKey = SlaStatus | 'cancelled' | 'unknown';

export const SLA_CELL_ORDER: readonly SlaCellKey[] = [
  'closed_on_time',
  'closed_late',
  'cancelled',
  'breached',
  'at_risk',
  'on_track',
  'unknown',
];

/** คำบนหัวตาราง — ต้องบอก "ปิดแล้ว" กับ "ยังไม่ปิด" ให้ชัด ไม่งั้นอ่านรวมกันเป็นกองเดียว */
export const SLA_CELL_LABEL: Record<SlaCellKey, string> = {
  closed_on_time: 'ปิดทัน',
  closed_late: 'ปิดไม่ทัน',
  cancelled: 'ยกเลิก',
  breached: 'ยังไม่ปิด · เกินแล้ว',
  at_risk: 'ยังไม่ปิด · เสี่ยง',
  on_track: 'ยังไม่ปิด · ยังทัน',
  unknown: 'คิด SLA ไม่ได้',
};

/**
 * สีไฟจราจร เขียว/เหลือง/แดง (เจ้าของ 1 พ.ย. 2569 *"อันไหนแนวโน้มบวกเป็นเขียว แดง เหลือง ให้ดูง่ายๆ"*)
 * ดี = เขียว (ปิดทัน · ยังทัน) · ใกล้หลุด = เหลือง · หลุดแล้ว = แดง (ปิดไม่ทัน · เกินแล้ว)
 * ใช้ทั้งตาราง SLA ใน Dashboard และช่อง SLA ในหน้ารายการใบขอ
 */
export const SLA_CELL_TONE: Record<SlaCellKey, ToneKey> = {
  closed_on_time: 'success',
  closed_late: 'danger',
  cancelled: 'neutral',
  breached: 'danger',
  at_risk: 'warn',
  on_track: 'success',
  unknown: 'neutral',
};

/** คำสั้นบนป้ายรายใบ (หน้ารายการใบขอ) — ความหมายเดียวกับหัวตาราง */
export const SLA_CELL_SHORT: Record<SlaCellKey, string> = {
  closed_on_time: 'ปิดทัน',
  closed_late: 'ปิดไม่ทัน',
  cancelled: 'ยกเลิก',
  breached: 'เกินแล้ว',
  at_risk: 'เสี่ยง',
  on_track: 'ยังทัน',
  unknown: 'คิด SLA ไม่ได้',
};


/** ช่อง SLA ของใบเดียว — ตัวตัดสินเดียวกับตาราง SLA (`slaCellOf`) */
export function jobSlaCell(job: JobRequest, today = new Date()): SlaCellKey {
  return slaCellOf(jobToRequestControlRecord(job, today));
}

export type SlaLeadKindRow = {
  kind: RequestLeadKind;
  label: string;
  tone: ToneKey;
  /** จำนวนใบต่อช่อง — คีย์ครบทุกช่องเสมอ (0 ได้) */
  cells: Record<SlaCellKey, number>;
  /** รวมทั้งแถว = ผลบวกของ cells */
  total: number;
  /** ปิดไปแล้วทั้งหมดในแถวนี้ (ทัน + ไม่ทัน) — ตัวหารของ onTimeRate */
  closed: number;
  /** ปิดทันคิดเป็น % ของที่ปิดแล้ว (ไม่มีใบปิด = null ไม่ใช่ 0) */
  onTimeRatePercent: number | null;
};

export type SlaByLeadKind = {
  rows: SlaLeadKindRow[];
  /** แถวรวมทุกชนิด */
  totalRow: SlaLeadKindRow;
  /**
   * คอลัมน์ที่โชว์ = ทุกช่องเสมอ (QA 15 พ.ย. 2569 · กติกา "ว่างแล้วห้ามหาย" 1 ต.ค. 2569)
   * เดิมตัดช่องที่เป็น 0 ทั้งตาราง ⇒ ปี 2569 ไม่มี "ปิดไม่ทัน" แต่สูตรใต้ตารางอ้างถึง · เปลี่ยนปีแล้วชุดคอลัมน์เปลี่ยน
   */
  visibleCells: SlaCellKey[];
};

const LEAD_KIND_ORDER: readonly RequestLeadKind[] = ['retroactive', 'urgent', 'advance'];

/**
 * ใบนี้อยู่ช่องไหน — **ที่เดียว** ใช้ทั้งตัวนับและ drill-down
 * (กติกา bucket-parity ของโปรเจกต์: กล่องกับรายการต้องใช้เงื่อนไขตัวเดียวกัน)
 *
 * ลำดับตัดสิน: ยกเลิก → สถานะ SLA → ไม่รู้
 */
export function slaCellOf(record: RequestControlRecord): SlaCellKey {
  if (record.controlStatus === 'cancelled_full') return 'cancelled';
  // หาครบแต่ไม่รู้วันปิด = คิด SLA ไม่ได้ ห้ามเดาว่าทัน (27 ต.ค. 2569 — เดิมขึ้น "ปิดทัน" 100%)
  if (record.controlStatus === 'fully_closed' && !record.closureDate) return 'unknown';
  return record.slaStatus ?? 'unknown';
}

/** สถานะใบแบบเดียวกับกล่องบนหน้า Dashboard (ยังไม่ปิด / ปิดแล้ว / ยกเลิก) */
export type SlaRequestState = 'open' | 'filled' | 'cancelled';

/**
 * ช่อง SLA จากสถานะใบของกล่องบน (เจ้าของ 12 ธ.ค. 2569 QA ข้อ 22 "ให้ตรงกล่องบน")
 * เดิมตารางตัดสินจากสถานะ ERP ของตัวเอง ⇒ ใบที่จบแบบได้คนบางส่วนแล้วยกเลิกที่เหลือ ไปอยู่ช่องยังเปิด
 * ปิด/ยกเลิก/ยังเปิด เลยไม่เท่ากล่องบน (3,509/1,743/349 เทียบ 3,554/1,800/327)
 * - ยกเลิก = ช่องยกเลิก
 * - ปิดแล้ว = ปิดทัน/ไม่ทันจากวันปิดใบ · ไม่รู้วันปิด = คิด SLA ไม่ได้ (ห้ามเดาว่าทัน)
 * - ยังไม่ปิด = เกิน/ใกล้/ยังทันจากวันนี้
 * - ไม่รู้สถานะ = ตัวตัดสินเดิม
 */
export function slaCellOfRequestState(record: RequestControlRecord, state: SlaRequestState | null, today = new Date()): SlaCellKey {
  if (state === 'cancelled') return 'cancelled';
  if (state === 'filled') {
    if (!record.closureDate) return 'unknown';
    return computeJobSla({ ...record.job, closed_date: record.closureDate }, 'fully_closed', today).slaStatus;
  }
  if (state === 'open') return computeJobSla(record.job, 'open', today).slaStatus;
  return slaCellOf(record);
}

const emptyCells = (): Record<SlaCellKey, number> => ({
  closed_on_time: 0,
  closed_late: 0,
  cancelled: 0,
  breached: 0,
  at_risk: 0,
  on_track: 0,
  unknown: 0,
});

function makeRow(kind: RequestLeadKind, cells: Record<SlaCellKey, number>): SlaLeadKindRow {
  const total = SLA_CELL_ORDER.reduce((sum, k) => sum + cells[k], 0);
  const closed = cells.closed_on_time + cells.closed_late;
  /**
   * ตัวหาร = ใบที่ถึงกำหนดแล้ว: ปิดทัน + ปิดไม่ทัน + ยังไม่ปิดแต่เกินแล้ว
   * (เจ้าของ 2 พ.ย. 2569 Choice "นับใบที่เกินแล้วเป็นไม่ทันด้วย" — เดิมหารเฉพาะใบที่ปิด ต.ค. ขึ้น 98% เพราะใบที่ช้ายังไม่ปิด)
   */
  const due = closed + cells.breached;
  return {
    kind,
    label: REQUEST_LEAD_KIND_LABEL[kind],
    tone: REQUEST_LEAD_KIND_TONE[kind],
    cells,
    total,
    closed,
    onTimeRatePercent: due > 0 ? Math.round((cells.closed_on_time / due) * 1000) / 10 : null,
  };
}

/**
 * @param records ใบขอที่ผ่านตัวกรองของหน้ามาแล้ว — **ผู้เรียกต้องส่งชุดเดียวกับที่การ์ดอื่นใช้**
 *                ไม่งั้นตารางนี้จะไม่ขยับตามตัวกรอง หรือขยับแต่ได้เลขคนละชุด
 * @param today   วันอ้างอิง (ทดสอบส่งเข้ามาได้)
 */
export function buildSlaByLeadKind(
  records: RequestControlRecord[],
  today = new Date(),
  /**
   * ใบที่อยู่ในชุดของการ์ด "ใบขอเร่งด่วนแค่ไหน" แต่หาใบไม่เจอทั้งในใบเปิดและใบปิด (29 ต.ค. 2569)
   * ⇒ นับเป็น "คิด SLA ไม่ได้" ของชนิดนั้น — ยอดรวมตารางต้องเท่าการ์ดเสมอ ห้ามหายเงียบ
   */
  extraUnknown: Partial<Record<RequestLeadKind, number>> = {},
  /** ชนิดใบขอจากชุดของการ์ด (ถ้ามี) — แถวตารางต้องเท่าแถวการ์ดรายชนิดด้วย ไม่ใช่แค่ยอดรวม (29 ต.ค. 2569) */
  kindOf?: (r: RequestControlRecord) => RequestLeadKind | undefined,
  /** ตัวตัดสินช่อง (ไม่ส่ง = slaCellOf) — หน้า Dashboard ส่งตัวที่อิงสถานะใบของกล่องบน */
  cellOf: (r: RequestControlRecord) => SlaCellKey = slaCellOf,
): SlaByLeadKind {
  const byKind = new Map<RequestLeadKind, Record<SlaCellKey, number>>();
  for (const k of LEAD_KIND_ORDER) byKind.set(k, emptyCells());
  for (const k of LEAD_KIND_ORDER) byKind.get(k)!.unknown += extraUnknown[k] ?? 0;

  for (const r of records) {
    // ชนิดใบขอ: เส้นแบ่งเดียวของระบบ (ห้ามคิด 7 วันเองซ้ำที่นี่)
    const kind = kindOf?.(r) ?? computeJobUrgency(r.job, today).kind;
    const cells = byKind.get(kind);
    if (!cells) continue;
    const cell = cellOf(r);
    cells[cell] += 1;
  }

  const rows = LEAD_KIND_ORDER.map((k) => makeRow(k, byKind.get(k) ?? emptyCells()));

  const totalCells = emptyCells();
  for (const row of rows) {
    for (const k of SLA_CELL_ORDER) totalCells[k] += row.cells[k];
  }
  // แถวรวมยืม kind ของแถวแรกเพื่อไม่ต้องแตก type — ผู้เรียกใช้ label ของตัวเองอยู่แล้ว
  const totalRow = { ...makeRow('advance', totalCells), label: 'รวมทุกชนิด', tone: 'neutral' as ToneKey };

  return {
    rows,
    totalRow,
    visibleCells: [...SLA_CELL_ORDER],
  };
}

/** กรองรายการสำหรับ drill-down ของ 1 ช่อง (ชนิดใบขอ × ถัง SLA) */
/** ชนิดใบขอตรงไหม — `kind` null = แถวรวมทุกชนิด (นับเฉพาะ 3 ชนิดที่ตารางมี ให้เท่าเลขแถวรวม) */
function kindMatches(
  r: RequestControlRecord,
  kind: RequestLeadKind | null,
  today: Date,
  kindOf?: (r: RequestControlRecord) => RequestLeadKind | undefined,
): boolean {
  const k = kindOf?.(r) ?? computeJobUrgency(r.job, today).kind;
  return kind === null ? (LEAD_KIND_ORDER as readonly string[]).includes(k) : k === kind;
}

/** กรองรายการสำหรับ drill-down ของ 1 ช่อง (ชนิดใบขอ × ถัง SLA) · kind null = แถวรวมทุกชนิด */
export function filterRecordsForSlaCell(
  records: RequestControlRecord[],
  kind: RequestLeadKind | null,
  cell: SlaCellKey,
  today = new Date(),
  kindOf?: (r: RequestControlRecord) => RequestLeadKind | undefined,
  cellOf: (r: RequestControlRecord) => SlaCellKey = slaCellOf,
): RequestControlRecord[] {
  return records.filter((r) => kindMatches(r, kind, today, kindOf) && cellOf(r) === cell);
}

/** กรองทั้งแถว (ชนิดใบขอเดียว ทุกถัง) — กดชื่อแถว/ช่องรวม · kind null = ทุกชนิด */
export function filterRecordsForLeadKind(
  records: RequestControlRecord[],
  kind: RequestLeadKind | null,
  today = new Date(),
  kindOf?: (r: RequestControlRecord) => RequestLeadKind | undefined,
): RequestControlRecord[] {
  return records.filter((r) => kindMatches(r, kind, today, kindOf));
}

/**
 * ═══ สมุดค่าปรับ/ลดมูลค่าของใบขอ — หน้าหลักผู้บริหาร (เจ้าของ 24 ต.ค. 2569) ═══
 *
 * > *"โดนค่าปรับ ลดมูลค่าเท่าไหร่ · โดนใบไหนบ้าง · ใบละกี่วัน วันละกี่คน"* ·
 * > *"นับทั้งหมด แยกเป็นเดือนๆ ดูรายวันได้ด้วย รายสัปดาห์"* · *"ไม่เอาวันหยุดมาคำนวณ"*
 *
 * สูตร (เจ้าของ + หัวหน้าเคาะ 24 ต.ค. 2569 — ต่อคนต่อวันทำงาน):
 *   วันละ = คนที่ขาดในวันนั้น × อัตรา (ค่าปรับ `abs_customer_fine` / ลดมูลค่า `abs_customer_deduct` ของใบขอ)
 *   - นับเฉพาะวันทำงานของใบขอ (`parseWorkWeekdays` ตัวเดียวกับ "ผ่านมา" ของเมนูใบขอ) · อ่านไม่ออก = ทุกวัน
 *   - ไม่หักวันหยุดนักขัตฤกษ์ (ERP ไม่มีตารางวันหยุดที่ใช้ได้ — กติกาเดียวกับ siteWorkdays.ts)
 *   - คนที่ขาด = จำนวนที่ขอ − คนที่เริ่มงานแล้วถึงวันนั้น (วันเริ่มงานในใบแจ้งเข้าที่ไม่ถูกยกเลิก)
 *   - หยุดนับเมื่อใบถูก Stop/ยกเลิก/ปิด (วันนั้นไม่นับ) · ใบที่ยังเปิด นับถึงวันนี้
 * สองจุดเริ่มนับ (เจ้าของ Choice "ทั้งสองแบบเทียบกัน"):
 *   - `need` = วันที่ลูกค้าต้องการ (มุมลูกค้า · ใบย้อนหลังเริ่มนับก่อนวันคีย์)
 *   - `key`  = วันคีย์ใบขอ แต่ไม่ก่อนวันที่ต้องการ (มุมทีม · ช่วงก่อนเรารู้เรื่องไม่นับ)
 * สองนาฬิกา (เจ้าของ 24 ต.ค. 2569):
 *   - ความเร็วทีม = วันหาคนครบ − วันคีย์ (หาได้ = วันคีย์แจ้งเข้า หรือวันเริ่มงาน แล้วแต่อันไหนก่อน)
 *   - ช้ากว่าที่ลูกค้าต้องการ = วันที่คนเริ่มงานครบ − วันที่ต้องการ (ติดลบ = 0)
 *
 * ส่งคนแทน (`replacements` ไซต์ → [วัน, คน] ชุดเดียวกับแท็บใบขอ): คนแทนในวันนั้นที่ไซต์เดียวกันหักคนที่ขาด
 *   แบ่งให้ใบที่ต้องการก่อนก่อน (แบบเดียวกับ `allocateReplacements`) · แยกนับต่อจุดเริ่มนับ
 *   🔴 เฉพาะใบที่สัญญาให้ส่งคนแทนได้ (`st_request_p2.is_replace` = Y · เจ้าของ 27 ต.ค. 2569 "ส่งคนแทน = ไม่โดนปรับ")
 *      ใบที่ลูกค้าไม่รับคนแทน (N) = คนแทนไม่ช่วย ยังคิดเต็ม · ไม่รู้ (ว่าง) = หักแบบเดิม
 * ติ๊ก "ต้องส่งคนแทน" ที่หน้าใบขอ (`sendReplacement`) = ไม่คิดค่าปรับทั้งใบ (`penaltyWaiver.ts` · เจ้าของ 28 ต.ค. 2569) · ใบยังอยู่ในรายการเพื่อนาฬิกา
 * ไฟล์นี้ pure — เทสต์ `src/lib/requestPenaltyLedger.test.ts`
 */
import { parseWorkWeekdays } from './siteWorkdays';
import { penaltyWaivedByReplacement } from './penaltyWaiver';

export type PenaltyRequestRow = {
  requestNo: string;
  site: string;
  bu: string | null;
  unit: string;
  position: string;
  /** สถานที่ทำงาน (ERP work_place1) · null = ไม่ได้กรอก */
  place?: string | null;
  qty: number;
  /** วันคีย์ใบขอ YYYY-MM-DD */
  keyYmd: string;
  /** วันที่ลูกค้าต้องการ YYYY-MM-DD */
  needYmd: string | null;
  /** วันที่ใบจบ (Stop/ยกเลิก/ปิด) · null = ยังเปิด */
  endYmd: string | null;
  /** เหตุผลที่หยุดใบจาก ERP (`st_ms_stop_by`) · null = ไม่ได้กรอก/ยังเปิด */
  stopReason?: string | null;
  /** รหัสเหตุผลใน ERP · ว่าง/16 = ทีมใส่เหตุผลทับได้ (`requestCancelReason.ts`) — `stopReason` เป็นของทีมแล้วถ้าทีมใส่ */
  stopCode?: string | null;
  workDays: string | null;
  finePerDay: number;
  deductPerDay: number;
  /**
   * จำนวนที่หาได้ตามนิยามกล่องงาน (`effectiveInformQtySql` — inform_qty หรือใบแจ้งเข้าที่ไม่ถูกยกเลิก) · ไม่ส่ง = นับจากใบแจ้งเข้าที่มีวันที่
   * ใบแจ้งเข้าที่มีวันเริ่มงานเกินเลขนี้ = ตัดทิ้ง · ขาดวันที่ = ถือว่าเริ่มวันคีย์ใบขอ (เลขเหลือหาต้องตรงกล่องงาน — 24 ต.ค. 2569)
   */
  informedCap?: number | null;
  /** สัญญาให้ส่งคนแทนได้ไหม (`is_replace`) — false = คนแทนไม่หักค่าปรับ · null/ไม่ส่ง = ไม่รู้ (หักแบบเดิม) */
  replaceAccepted?: boolean | null;
  /** เงื่อนไขส่งคนแทนในสัญญา (`replace_detail1`) เช่น "ภายใน 3 ชั่วโมงนับจากที่ได้รับแจ้ง" */
  replaceWindow?: string | null;
  /** ติ๊ก "ต้องส่งคนแทน" ที่หน้าใบขอ — true = ไม่คิดค่าปรับ/ลดมูลค่าทั้งใบ (`penaltyWaivedByReplacement` · 28 ต.ค. 2569) */
  sendReplacement?: boolean | null;
  /**
   * ERP ติ๊ก "แจ้งเข้าครบ" (`is_inform_all`) แล้วใบจบด้วยเหตุนั้น — นับเป็นปิดครบ ทุกอัตราที่หายไปเป็นหาได้
   * แม้คนสุดท้ายเริ่มงานหลังวันปิดใบ (ตรวจ 10 พ.ย. 2569: 63/185 ใบตั้งแต่ 1 ก.ย. เคยถูกนับเป็นยกเลิก)
   */
  endedFull?: boolean;
  /**
   * ใบที่ ERP หยุด (Stop) ด้วยเหตุผลกลุ่ม "ได้คนแล้ว" (`effectiveCancelReason` · รายการกลาง `request_cancel_reasons.got_person`
   * หรือเหตุผลที่ทีมใส่ทับ) — เจ้าของ 29–30 พ.ย. 2569: เลือกจาก WL · เลือกจาก พนง.Site · งานรายวัน · เวียนกำลังคนในไซต์ ·
   * Head hunter ส่งได้แล้ว = **ปิดแล้ว** + อัตราที่หายไป = **หาได้แล้ว** (ทำเหมือน `endedFull`) · ตั้งที่ `withCancelReasonTags`
   */
  stopGotPerson?: boolean;
  /**
   * ใบขอชั่วคราว (ใบขอล่วงหน้า `st_prequest_*`) — เจ้าของ 9 พ.ย. 2569 "ทุกหน้านับใบขอชั่วคราวหมด" · "ปิดแล้วก็นับไปที่ปิดแล้ว"
   * จบ (ERP ปิดใบ) = **ปิดแล้ว** ในหน่วยใบ · ไม่มีประวัติแจ้งเข้า ⇒ หน่วยคนเป็นยกเลิก (ห้ามนับเป็นหาได้)
   * `requestNo` = `PREQUEST_LEDGER_PREFIX` + เลขที่ใบ (เลขซ้ำใบจริงได้ — ห้ามใช้เลขเปล่า)
   */
  prequest?: boolean;
};
/** ขึ้นต้นเลขใบขอชั่วคราวในสมุด — กันชนเลขใบจริง (ใบขอล่วงหน้าเลขซ้ำใบจริง 64%) */
export const PREQUEST_LEDGER_PREFIX = 'ชั่วคราว ';
/**
 * วันแรกของสมุดใบขอ (ค่าเริ่ม · server ทับด้วย SIAMRAJ_OPEN_REQUEST_MIN_DATE ได้) — ปฏิทินหน้าหลักเลือกย้อนได้ถึงวันนี้
 * เจ้าของ 15 พ.ย. 2569 Choice "ปฏิทินเลือกได้ตั้งแต่ ม.ค. 2567": ปี 2564 ใบขอเข้า-ปิดขึ้น 0 แต่การ์ดอื่นยังมีเลข
 */
export const REQUEST_LEDGER_SINCE = '2024-01-01';
/** เลขใบในสมุด → id ของใบ (ตัวเดียวกับเมนูใบขอ) */
export const ledgerJobIdOf = (r: Pick<PenaltyRequestRow, 'requestNo' | 'prequest'>): string =>
  r.prequest ? `siamraj-pre:${r.requestNo.slice(PREQUEST_LEDGER_PREFIX.length)}` : `siamraj-sql:${r.requestNo}`;

export type PenaltyInform = {
  requestNo: string;
  /** วันเริ่มงาน */
  startYmd: string;
  /** วันคีย์แจ้งเข้า */
  recordYmd: string;
  /** วันแจ้งเข้า (`st_inform_head.inform_date`) — Dashboard นับหาได้ตามวันนี้ (เจ้าของ 30 พ.ย. 2569) · ไม่ส่ง = ใช้วันเริ่มงาน */
  informYmd?: string;
  qty: number;
};

export type LedgerMode = 'need' | 'key';
export const LEDGER_MODES: readonly LedgerMode[] = ['need', 'key'];

export type LedgerAmount = { days: number; personDays: number; fine: number; deduct: number; coveredPersonDays: number };
export type LedgerRequest = PenaltyRequestRow & {
  filled: number;
  /** วันที่หาคนได้ครบ (หรือคนสุดท้ายที่หาได้ถ้ายังไม่ครบ) */
  foundYmd: string | null;
  /** ความเร็วทีม (วันปฏิทิน) — null = ยังหาไม่ได้สักคน */
  speedDays: number | null;
  /** ช้ากว่าที่ลูกค้าต้องการ (วันปฏิทิน · ติดลบ = 0) — null = ยังไม่ครบ */
  lateDays: number | null;
  advance: boolean;
  open: boolean;
  amount: Record<LedgerMode, LedgerAmount>;
  /** คนที่เริ่มงานสะสมตามวัน [วันเริ่มงาน, รวมถึงวันนั้น] (ไม่เกินจำนวนที่ขอ) — ไว้คิดยกมา/เหลือ */
  starts: Array<[string, number]>;
};
export type LedgerDaily = Record<LedgerMode, Record<string, { fine: number; deduct: number; personDays: number }>>;

const DAY_MS = 86_400_000;
const t = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((t(b) - t(a)) / DAY_MS);
const zero = (): LedgerAmount => ({ days: 0, personDays: 0, fine: 0, deduct: 0, coveredPersonDays: 0 });
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * คิดสมุดของทุกใบ · `from`/`to` (รวมปลาย) = ช่วงที่จะรวมยอด · วันนอกช่วงไม่นับ
 * ใบที่ไม่มีอัตราเลย หรือไม่มีวันที่ต้องการ = ไม่มีค่าปรับ (ยังอยู่ในรายการเพื่อนาฬิกา)
 */
export function buildPenaltyLedger(
  rows: readonly PenaltyRequestRow[],
  informs: readonly PenaltyInform[],
  todayYmd: string,
  window: { from: string; to: string },
  replacements: Record<string, ReadonlyArray<readonly [string, number]>> = {},
): { requests: LedgerRequest[]; daily: LedgerDaily } {
  const repOf = new Map<string, number>();
  for (const [site, days] of Object.entries(replacements)) for (const [d, n] of days) repOf.set(`${site}|${d}`, n);
  const used: Record<LedgerMode, Map<string, number>> = { need: new Map(), key: new Map() };
  const byReq = new Map<string, PenaltyInform[]>();
  for (const i of informs) {
    const list = byReq.get(i.requestNo) ?? [];
    list.push(i);
    byReq.set(i.requestNo, list);
  }
  const daily: LedgerDaily = { need: {}, key: {} };
  const requests: LedgerRequest[] = [];

  // ใบที่ต้องการก่อนได้คนแทนก่อน (ลำดับต้องคงที่ ผลจึงไม่ขึ้นกับลำดับที่ ERP ส่งมา)
  const ordered = [...rows].sort((a, b) =>
    (a.needYmd ?? '9') < (b.needYmd ?? '9') ? -1 : (a.needYmd ?? '9') > (b.needYmd ?? '9') ? 1 : a.requestNo.localeCompare(b.requestNo),
  );
  for (const r of ordered) {
    const qty = Math.max(1, Math.round(r.qty) || 1);
    const list = (byReq.get(r.requestNo) ?? []).slice().sort((a, b) => (a.startYmd < b.startYmd ? -1 : 1));
    // คนที่เริ่มงานสะสมตามวัน (เกินจำนวนที่ขอไม่นับ)
    const cap = r.informedCap == null ? qty : Math.max(0, Math.min(qty, Math.round(r.informedCap)));
    const starts: Array<[string, number]> = [];
    let filled = 0;
    for (const i of list) {
      if (filled >= cap) break;
      const add = Math.min(Math.max(1, Math.round(i.qty) || 1), cap - filled);
      filled += add;
      starts.push([i.startYmd, filled]);
    }
    if (r.informedCap != null && filled < cap) {
      // กล่องงานนับว่าได้คนแล้ว แต่ไม่มีใบแจ้งเข้าที่มีวันที่ ⇒ ถือว่าได้ตั้งแต่วันคีย์ (ไม่คิดค่าปรับให้คนที่ไม่รู้วัน)
      const extra = cap - filled;
      for (const st of starts) st[1] += extra;
      starts.unshift([r.keyYmd, extra]);
      starts.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]));
      filled = cap;
    }
    const found = list
      .map((i) => (i.recordYmd < i.startYmd ? i.recordYmd : i.startYmd))
      .sort()
      .slice(0, Math.max(1, Math.min(list.length, qty)));
    const foundYmd = found.length > 0 && list.length > 0 ? found[found.length - 1] : null;
    const fullStart = filled >= qty && starts.length > 0 ? starts[starts.length - 1][0] : null;
    const advance = r.needYmd != null && r.needYmd > r.keyYmd;
    const amount: Record<LedgerMode, LedgerAmount> = { need: zero(), key: zero() };

    if (!penaltyWaivedByReplacement(r.sendReplacement) && r.needYmd && (r.finePerDay > 0 || r.deductPerDay > 0)) {
      const weekdays = parseWorkWeekdays(r.workDays);
      // ปลาย (ไม่รวม): วันจบของใบ · ใบเปิด = พรุ่งนี้ (รวมวันนี้)
      const endEx = r.endYmd ?? ymdOf(t(todayYmd) + DAY_MS);
      for (const mode of LEDGER_MODES) {
        const start = mode === 'need' ? r.needYmd : r.keyYmd > r.needYmd ? r.keyYmd : r.needYmd;
        const from = start > window.from ? start : window.from;
        const lastIn = endEx <= window.to ? ymdOf(t(endEx) - DAY_MS) : window.to;
        if (lastIn < from) continue;
        let k = 0;
        let have = 0;
        for (let ms = t(from); ms <= t(lastIn); ms += DAY_MS) {
          const d = ymdOf(ms);
          if (weekdays && !weekdays.has(new Date(ms).getUTCDay())) continue;
          while (k < starts.length && starts[k][0] <= d) have = starts[k++][1];
          let missing = qty - have;
          if (missing <= 0) continue;
          const a = amount[mode];
          const rk = `${r.site}|${d}`;
          const rep = r.replaceAccepted === false ? undefined : repOf.get(rk);
          if (rep) {
            const cover = Math.min(missing, rep - (used[mode].get(rk) ?? 0));
            if (cover > 0) {
              used[mode].set(rk, (used[mode].get(rk) ?? 0) + cover);
              a.coveredPersonDays += cover;
              missing -= cover;
              if (missing <= 0) continue;
            }
          }
          a.days += 1;
          a.personDays += missing;
          a.fine += missing * r.finePerDay;
          a.deduct += missing * r.deductPerDay;
          const day = (daily[mode][d] ??= { fine: 0, deduct: 0, personDays: 0 });
          day.fine += missing * r.finePerDay;
          day.deduct += missing * r.deductPerDay;
          day.personDays += missing;
        }
        amount[mode].fine = round2(amount[mode].fine);
        amount[mode].deduct = round2(amount[mode].deduct);
      }
    }

    requests.push({
      ...r,
      qty,
      filled,
      foundYmd,
      speedDays: foundYmd ? Math.max(0, diffDays(r.keyYmd, foundYmd)) : null,
      lateDays: fullStart && r.needYmd ? Math.max(0, diffDays(r.needYmd, fullStart)) : null,
      advance,
      open: r.endYmd == null && filled < qty,
      amount,
      starts,
    });
  }
  for (const mode of LEDGER_MODES) {
    for (const v of Object.values(daily[mode])) {
      v.fine = round2(v.fine);
      v.deduct = round2(v.deduct);
    }
  }
  return { requests, daily };
}

/** รวมยอดรายวันเป็นรายสัปดาห์ (เริ่มจันทร์) / รายเดือน — คีย์ = วันแรกของสัปดาห์ / YYYY-MM */
export function groupDaily(
  daily: Record<string, { fine: number; deduct: number; personDays: number }>,
  unit: 'day' | 'week' | 'month',
): Array<{ key: string; fine: number; deduct: number; personDays: number }> {
  const out = new Map<string, { key: string; fine: number; deduct: number; personDays: number }>();
  for (const [d, v] of Object.entries(daily)) {
    let key = d;
    if (unit === 'month') key = d.slice(0, 7);
    if (unit === 'week') {
      const ms = t(d);
      const dow = (new Date(ms).getUTCDay() + 6) % 7;
      key = ymdOf(ms - dow * DAY_MS);
    }
    const cur = out.get(key) ?? { key, fine: 0, deduct: 0, personDays: 0 };
    cur.fine = round2(cur.fine + v.fine);
    cur.deduct = round2(cur.deduct + v.deduct);
    cur.personDays += v.personDays;
    out.set(key, cur);
  }
  return [...out.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** คนที่เริ่มงานแล้วถึงวัน `d` (รวมวันนั้น) */
export function filledBy(starts: ReadonlyArray<readonly [string, number]>, d: string): number {
  let n = 0;
  for (const [ymd, cum] of starts) {
    if (ymd > d) break;
    n = cum;
  }
  return n;
}

/** ตำแหน่งที่ยังต้องหา ณ สิ้นวัน `d` — ใบคีย์แล้ว ยังไม่จบ (วันจบไม่นับว่าเปิด) */
export function openPositionsAt(r: Pick<LedgerRequest, 'qty' | 'keyYmd' | 'endYmd' | 'starts'>, d: string): number {
  if (r.keyYmd > d) return 0;
  if (r.endYmd != null && r.endYmd <= d) return 0;
  return Math.max(0, r.qty - filledBy(r.starts, d));
}

export type RequestFlow = {
  /** หน่วย: คน */
  carryIn: number;
  newPositions: number;
  filled: number;
  cancelled: number;
  remaining: number;
  /** หน่วย: ใบ — ยกมา + ขอใหม่ − ปิดครบ − ยกเลิก = เหลือ (ใบที่ยังต้องหา) */
  carryInRequests: number;
  newRequests: number;
  closedRequests: number;
  cancelledRequests: number;
  remainingRequests: number;
};

/** บทบาทของใบเดียวในสมการช่วง [from, to] — ตัวเดียวกับ `requestFlow` (กดกล่องแล้วได้รายใบที่บวกกันเท่ากล่อง) */
export type RequestFlowRole = {
  relevant: boolean;
  /** หน่วยคน */
  carryIn: number;
  newPositions: number;
  filled: number;
  cancelled: number;
  remaining: number;
  /** หน่วยใบ */
  carry: boolean;
  isNew: boolean;
  closed: boolean;
  cancelledReq: boolean;
  open: boolean;
};

export function requestFlowRole(r: LedgerRequest, from: string, to: string): RequestFlowRole {
  const none: RequestFlowRole = {
    relevant: false, carryIn: 0, newPositions: 0, filled: 0, cancelled: 0, remaining: 0,
    carry: false, isNew: false, closed: false, cancelledReq: false, open: false,
  };
  if (r.keyYmd > to) return none;
  const before = ymdOf(t(from) - DAY_MS);
  const b = openPositionsAt(r, before);
  const a = openPositionsAt(r, to);
  const keyedIn = r.keyYmd >= from;
  const endedIn = r.endYmd != null && r.endYmd >= from && r.endYmd <= to;
  // จบไปก่อนช่วง หรือครบก่อนช่วง — ไม่เกี่ยว
  if (!keyedIn && b === 0 && !endedIn) return none;
  const newQ = keyedIn ? r.qty : 0;
  const startFill = keyedIn ? 0 : filledBy(r.starts, before);
  // ใบที่ ERP ปิดเพราะแจ้งเข้าครบ = ได้ครบทุกอัตรา ณ วันปิด แม้วันเริ่มงานยังไม่ถึง (ไม่ใช่ยกเลิก)
  const endsFull = r.endedFull === true || r.stopGotPerson === true;
  const endFill = endedIn ? (endsFull ? r.qty : filledBy(r.starts, r.endYmd as string)) : filledBy(r.starts, to);
  // ส่วนที่หายไปจากใบนี้ในช่วง = หาได้ + ยกเลิก — แบ่งด้วยคนที่เริ่มงานจริง ที่เหลือคือยกเลิก (ข้อมูลเพี้ยนก็ยังลงตัว)
  const gone = Math.max(0, b + newQ - a);
  const fill = Math.min(gone, Math.max(0, Math.min(r.qty, endFill) - startFill));
  let closed = false;
  let cancelledReq = false;
  // หน่วยใบ: เปิดต้นช่วง (หรือคีย์ในช่วง) แล้วไม่เปิดปลายช่วง = ปิดครบ (คนครบ) หรือยกเลิก
  if ((b > 0 || keyedIn) && a === 0) {
    const full = r.starts.find(([, cum]) => cum >= r.qty);
    // ใบขอชั่วคราวที่ ERP ปิด = ปิดแล้ว (เจ้าของ 9 พ.ย. 2569) · ใบจริง = ครบคนถึงเป็นปิดแล้ว ไม่ครบ = ยกเลิก
    if (r.prequest || (endsFull && endedIn) || (full && full[0] <= to && (r.endYmd == null || full[0] <= r.endYmd))) closed = true;
    else cancelledReq = true;
  }
  return {
    relevant: true,
    carryIn: b,
    newPositions: newQ,
    filled: fill,
    cancelled: gone - fill,
    remaining: a,
    carry: b > 0,
    isNew: keyedIn,
    closed,
    cancelledReq,
    open: a > 0,
  };
}

/**
 * หาได้ / ยกเลิก รายวันของใบเดียวในช่วง [from, to] — แตกยอดของ `requestFlowRole` ลงวัน (เจ้าของ 20 พ.ย. 2569 เทียบเดือน
 * "กดที่แท่งของเดือนไหนก็แยกวันให้ดู" · Choice "กดได้ทุกเรื่องใบขอ")
 * ตำแหน่งที่เปิดเปลี่ยนแค่ 3 จังหวะ: วันคีย์ (+ขอใหม่) · วันที่คนเริ่มงาน (−หาได้) · วันจบใบ (ที่เหลือหายหมด)
 * วันนั้นหายไปกี่ตำแหน่ง = หาได้ (ไม่เกินคนที่เริ่มงานวันนั้น · ใบปิดเพราะแจ้งเข้าครบ = หาได้ทั้งหมด) ที่เหลือ = ยกเลิก
 * 🔴 ผลรวมรายวันเท่า `role.filled` / `role.cancelled` เสมอ (ส่วนต่างจากเศษย้ายไปวันสุดท้ายที่มีของหาย) ⇒ แท่งเดือนกับเส้นรายวันลงตัว
 */
export function requestFlowDays(
  r: LedgerRequest,
  from: string,
  to: string,
  role: Pick<RequestFlowRole, 'filled' | 'cancelled'>,
): { fill: Array<[string, number]>; cancel: Array<[string, number]> } {
  const days = new Set<string>();
  if (r.keyYmd >= from && r.keyYmd <= to) days.add(r.keyYmd);
  for (const [d] of r.starts) if (d >= from && d <= to) days.add(d);
  if (r.endYmd != null && r.endYmd >= from && r.endYmd <= to) days.add(r.endYmd);
  const fill: Array<[string, number]> = [];
  const cancel: Array<[string, number]> = [];
  let prevOpen = openPositionsAt(r, ymdOf(t(from) - DAY_MS));
  let lastGone: string | null = null;
  for (const d of [...days].sort()) {
    const newQ = r.keyYmd === d ? r.qty : 0;
    const open = openPositionsAt(r, d);
    const gone = Math.max(0, prevOpen + newQ - open);
    prevOpen = open;
    if (!gone) continue;
    lastGone = d;
    const startsToday = Math.max(0, filledBy(r.starts, d) - filledBy(r.starts, ymdOf(t(d) - DAY_MS)));
    const f = r.endYmd === d && (r.endedFull || r.stopGotPerson) ? gone : Math.min(gone, startsToday);
    if (f) fill.push([d, f]);
    if (gone - f) cancel.push([d, gone - f]);
  }
  // ให้รวมเท่ายอดของช่วงเป๊ะ — ส่วนต่าง (ถ้ามี) ย้ายระหว่างหาได้/ยกเลิกในวันสุดท้ายที่มีของหาย
  const sum = (xs: Array<[string, number]>) => xs.reduce((n, [, v]) => n + v, 0);
  const diff = role.filled - sum(fill);
  if (diff && lastGone) {
    const bump = (xs: Array<[string, number]>, v: number) => {
      const i = xs.findIndex(([d]) => d === lastGone);
      if (i >= 0) xs[i] = [lastGone as string, xs[i][1] + v];
      else xs.push([lastGone as string, v]);
    };
    bump(fill, diff);
    bump(cancel, -diff);
  }
  return { fill: fill.filter(([, v]) => v > 0), cancel: cancel.filter(([, v]) => v > 0) };
}

/**
 * ═══ ยกมา + ขอใหม่ − หาได้ − ยกเลิก = เหลือ (หน่วย: คน) ในช่วง [from, to] (เจ้าของ 24 ต.ค. 2569 ข้อ 1) ═══
 * ผลรวมของ `requestFlowRole` รายใบ ⇒ สมการลงตัวเสมอ (เทสต์คุม) · หน่วยใบ: ยกมา + ขอใหม่ − ปิดครบ − ยกเลิก = เหลือ
 */
export function requestFlow(requests: readonly LedgerRequest[], from: string, to: string): RequestFlow {
  const f: RequestFlow = {
    carryIn: 0,
    newPositions: 0,
    filled: 0,
    cancelled: 0,
    remaining: 0,
    carryInRequests: 0,
    newRequests: 0,
    closedRequests: 0,
    cancelledRequests: 0,
    remainingRequests: 0,
  };
  for (const r of requests) {
    const x = requestFlowRole(r, from, to);
    if (!x.relevant) continue;
    f.carryIn += x.carryIn;
    f.newPositions += x.newPositions;
    f.filled += x.filled;
    f.cancelled += x.cancelled;
    f.remaining += x.remaining;
    if (x.carry) f.carryInRequests += 1;
    if (x.isNew) f.newRequests += 1;
    if (x.closed) f.closedRequests += 1;
    if (x.cancelledReq) f.cancelledRequests += 1;
    if (x.open) f.remainingRequests += 1;
  }
  return f;
}

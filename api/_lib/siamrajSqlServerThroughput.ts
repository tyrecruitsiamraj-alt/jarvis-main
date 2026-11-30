import { siamrajSqlQuery } from './siamrajSqlServer.js';
import { normalizeSiamrajRequestNoForDisplay } from './siamrajRequestNo.js';
import {
  DEFAULT_REQUEST_LEAD_RULES,
  requestLeadKindFromYmd,
  resolveRequestLeadRules,
  type RequestLeadKind,
  type RequestLeadRules,
} from '../../src/lib/requestLeadKind.js';
import { getLeadRulesOverrideMap } from './siamrajUnitNotes.js';
import { toBangkokYmd } from './businessDate.js';
// 🔴 `activeInformWhereSql` ต้อง import เข้ามาใช้เองด้วย — บรรทัด `export { … } from` ข้างล่าง
//    แค่ส่งต่อให้คนอื่น **ไม่ได้สร้างชื่อไว้ใช้ในไฟล์นี้** (24–27 ก.ย. 2569 เส้น throughput ของ
//    Dashboard/พยากรณ์ตอบ 500 "activeInformWhereSql is not defined" เพราะลืมบรรทัดนี้)
import { activeInformWhereSql, staffingPositionBreakdown } from './siamrajStaffingOpen.js';
import {
  sqlServerDepartmentScopeClause,
  type DepartmentScope,
} from './departmentScope.js';

export {
  effectiveInformedCount,
  activeInformWhereSql,
  effectiveInformQtySql,
  informedPositionCount,
  isOpenStaffingRow,
  isOpenStaffingRowForRemaining,
  openStaffingRequestWhereSql,
  remainingOpenPositions,
  remainingOpenPositionsFromRow,
  requestPositionTotal,
  staffingPositionBreakdown,
} from './siamrajStaffingOpen.js';

export type SiamrajThroughputRecord = {
  /** เลขที่ใบขอ**ดิบ**จาก ERP — ใช้เป็นคีย์จัดกลุ่ม ห้ามตัดนำหน้าทิ้ง (เลขท้ายซ้ำข้าม BU) */
  requestNo?: string;
  /** id เต็มของใบขอ (`siamraj-sql:<เลขดิบ>`) — ใช้เปิดใบจาก drill-down */
  jobId?: string;
  /** เลขที่ใบขอแบบที่โชว์บนจอ (เติมนำหน้าจาก site_code ให้แถวที่ ERP เก็บเป็นเลขล้วน) */
  requestNoDisplay?: string;
  /** ชื่อหน่วยงาน/ลูกค้า — มีไว้ให้ drill-down อ่านออกโดยไม่ต้องยิงเส้นอื่น */
  unitName?: string;
  siteCode?: string;
  /** วันที่ต้องการคน (want_date_from) — ใช้คิดว่าเป็นล่วงหน้าหรือฉุกเฉิน */
  requiredDate?: string | null;
  /**
   * วันที่กรอกใบจริง (request_date) — เพิ่ม 28 ก.ย. 2569 ให้ Dashboard แนวโน้มคิด "ขอ → ปล่อยประกาศใช้กี่วัน"
   * ⚠️ คนละตัวกับ `requestDate` (ตัวนั้นเป็นวันอ้างอิงงวด = วันที่ต้องการคน)
   */
  submittedDate?: string | null;
  /** คนกรอกใบ (hr_staff ของ do_id) — ตาราง "ใครคีย์" บนการ์ดเร่งด่วนของ Dashboard (29 ต.ค. 2569) */
  requesterName?: string;
  /** ล่วงหน้า / ฉุกเฉิน / ฉุกเฉิน-ย้อนหลัง — กฎเดียวกับหน้าเว็บ (`requestLeadKind.ts`) */
  leadKind?: RequestLeadKind;
  /** รหัส BU ของไซต์ (ms_site.department_code) — ให้ dashboard กรองตาม BU ที่เลือกได้ */
  departmentCode?: string;
  requestDate: string;
  closureDate: string | null;
  positionUnits: number;
  isOpen: boolean;
  kind?: 'filled' | 'cancelled' | 'remaining';
  requestActionName?: string;
  requestActionCode?: string;
  lifecycleKind?: 'resignation' | 'replacement' | 'increase_headcount' | 'new_site' | 'other';
  /** รหัส/ชื่อเหตุผลที่หยุดใบใน ERP (`st_ms_stop_by`) — กดเลขยกเลิกบน Dashboard แล้วแยกเหตุผล (24 พ.ย. 2569) */
  stopCode?: string | null;
  stopReason?: string | null;
};

type SqlThroughputRow = {
  request_no: string | null;
  department_code: string | null;
  site_code: string | null;
  site_name: string | null;
  customer_name: string | null;
  request_date: Date | string | null;
  want_date_from: Date | string | null;
  request_qty: number | null;
  inform_qty: number | null;
  is_inform_all: string | null;
  effective_inform_qty: number | null;
  status: string | null;
  is_stop: string | null;
  stop_no: string | null;
  cancel_date: Date | string | null;
  stop_date: Date | string | null;
  has_inform: number | boolean | null;
  request_action_code: string | null;
  request_action_name: string | null;
  requester_name: string | null;
  stop_code: string | null;
  stop_reason: string | null;
};

/** ขอบเขต BU/ไซต์จาก env — ส่งออกให้คิวรีใบแจ้งเข้าของ Dashboard แนวโน้มใช้ชุดเดียวกัน (ยอดต้องตรงกัน) */
export function getSqlFilters() {
  return {
    deptFrom: (process.env.SIAMRAJ_SQL_DEPT_FROM || '_').trim(),
    deptTo: (process.env.SIAMRAJ_SQL_DEPT_TO || 'Z').trim(),
    siteFrom: (process.env.SIAMRAJ_SQL_SITE_FROM || '_').trim(),
    siteTo: (process.env.SIAMRAJ_SQL_SITE_TO || 'Z').trim(),
  };
}

export function excludeClsContractTypeWhere(alias = 'SS'): string {
  const raw = (process.env.SIAMRAJ_SQL_EXCLUDE_CONTRACT_TYPE_C ?? 'true').trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return '';
  return `AND RTRIM(${alias}.contract_type_code) <> 'C'`;
}

function toYmd(v: Date | string | null | undefined): string | null {
  if (v == null) return null;
  const ymd = toBangkokYmd(v);
  return ymd || null;
}

/**
 * วันอ้างอิงงวดของ cohort (เข้ามา/ปิด/ยกเลิก/คงเหลือ) = **วันที่ต้องการคน** (`want_date_from`)
 *
 * 🔴 เจ้าของเคาะ 20 ส.ค. 2569 (ถามยืนยันแล้วว่าเดิมนับจากวันที่กรอก):
 * *"เปลี่ยนเป็นวันที่ต้องการ ทั้งชุด"* — เดือนของใบขอจึงหมายถึง "เดือนที่ลูกค้าต้องการคน"
 * ไม่ใช่เดือนที่เปิดใบ · ใบที่กรอกเดือนนี้แต่ต้องการเดือนหน้าจะไปนับเดือนหน้า
 *
 * ⚠️ `COALESCE` กลับไปใช้ `request_date` เมื่อไม่มีวันที่ต้องการ — **ห้ามให้ใบหลุดจากทุกงวด**
 * (ใบที่ไม่มี want_date_from จะหายจากทุกกล่องเงียบ ๆ ถ้าไม่มี fallback)
 */
function effectiveRequestDateSql(alias = 'A'): string {
  return `CONVERT(date, COALESCE(${alias}.want_date_from, ${alias}.request_date))`;
}

/** ต้องตรงกับ `effectiveRequestDateSql` เป๊ะ — วันที่ต้องการก่อน แล้วค่อย fallback วันที่กรอก */
function requestOpenDateYmdFromRow(row: SqlThroughputRow): string | null {
  return toYmd(row.want_date_from) || toYmd(row.request_date);
}

function mapThroughputRow(
  row: SqlThroughputRow,
  /**
   * เกณฑ์ความเร่งของใบนี้ — ใบที่เจ้าของตั้งเองต้องถูกจัดกลุ่มด้วยเลขของใบ
   * ไม่ใช่ค่ากลาง (เจ้าของเคาะ 10 ก.ย. 2569: *"มีผลทุกที่ทั้งระบบ"*)
   */
  rules: RequestLeadRules = DEFAULT_REQUEST_LEAD_RULES,
): SiamrajThroughputRecord[] {
  /** เดือนที่「เข้ามา」= **วันที่ต้องการคน** (fallback วันที่กรอก) — เจ้าของเคาะ 20 ส.ค. 2569 */
  const requestDate = requestOpenDateYmdFromRow(row);
  if (!requestDate) return [];

  const rawRequestNo = (row.request_no || '').trim();
  const requestNo = rawRequestNo || undefined;
  const departmentCode = (row.department_code || '').trim().toUpperCase() || undefined;
  const siteCode = (row.site_code || '').trim() || undefined;
  const jobId = rawRequestNo ? `siamraj-sql:${rawRequestNo}` : undefined;
  const requestNoDisplay = rawRequestNo
    ? normalizeSiamrajRequestNoForDisplay(rawRequestNo, { siteCode, departmentCode })
    : undefined;
  const unitName =
    (row.customer_name || '').trim() || (row.site_name || '').trim() || siteCode || undefined;
  /**
   * ล่วงหน้า/ฉุกเฉิน คิดจาก **วันที่กรอกใบ → วันที่ต้องการคน** ตัวเดียวกับหน้ารายการใบขอ
   * ⚠️ ต้องอ่าน `row.request_date` ตรง ๆ **ห้ามใช้ `requestDate`** — ตัวนั้นเป็นวันอ้างอิงงวด
   * (= วันที่ต้องการ) ถ้าเอามาคิด lead จะได้ 0 วันทุกใบแล้วกลายเป็น "ฉุกเฉิน" ทั้งระบบ
   */
  const requiredDate = toYmd(row.want_date_from);
  const leadKind = requestLeadKindFromYmd(toYmd(row.request_date), requiredDate, rules);
  const breakdown = staffingPositionBreakdown(row);
  const closureDate = toYmd(row.stop_date) || toYmd(row.cancel_date) || requestDate;
  const requestActionCode = (row.request_action_code || '').trim() || undefined;
  const requestActionName = (row.request_action_name || '').trim() || undefined;
  const lifecycleKind = classifyActionToLifecycle(requestActionName, requestActionCode);
  const meta = {
    jobId,
    requestNoDisplay,
    unitName,
    siteCode,
    requiredDate,
    submittedDate: toYmd(row.request_date),
    requesterName: (row.requester_name || '').trim() || undefined,
    leadKind,
    departmentCode,
    requestActionName,
    requestActionCode,
    lifecycleKind,
    stopCode: (row.stop_code || '').trim() || null,
    stopReason: (row.stop_reason || '').trim() || null,
  };
  const out: SiamrajThroughputRecord[] = [];

  if (breakdown.filledPositions > 0) {
    out.push({
      requestNo,
      requestDate,
      closureDate,
      positionUnits: breakdown.filledPositions,
      isOpen: false,
      kind: 'filled',
      ...meta,
    });
  }
  if (breakdown.cancelledPositions > 0) {
    out.push({
      requestNo,
      requestDate,
      closureDate,
      positionUnits: breakdown.cancelledPositions,
      isOpen: false,
      kind: 'cancelled',
      ...meta,
    });
  }
  if (breakdown.remainingPositions > 0) {
    out.push({
      requestNo,
      requestDate,
      closureDate: null,
      positionUnits: breakdown.remainingPositions,
      isOpen: true,
      kind: 'remaining',
      ...meta,
    });
  }

  return out;
}

function classifyActionToLifecycle(
  actionName?: string,
  actionCode?: string,
): SiamrajThroughputRecord['lifecycleKind'] {
  const action = (actionName || '').trim();
  const codeRaw = (actionCode || '').trim();
  const code = codeRaw.toUpperCase();
  switch (codeRaw) {
    case '001':
      return 'new_site';
    case '002':
    case '003':
      return 'increase_headcount';
    case '004':
      return 'replacement';
    case '005':
    case '006':
    case '013':
    case '014':
      return 'resignation';
    default:
      break;
  }
  if (/ลาออก|พ้นสภาพ|ลาคลอด|ลาบวช|resign/i.test(action) || code === 'RESIGN') return 'resignation';
  if (/เปลี่ยนคน|เปลี่ยนตัว|ส่งคนแทน|replacement|ทดแทน/i.test(action) || code === 'REPLACE') {
    return 'replacement';
  }
  if (/เพิ่มอัตรา|เพิ่มคน|เพิ่มตำแหน่ง/i.test(action) || code === 'ADD' || code === 'INCREASE') {
    return 'increase_headcount';
  }
  if (/เปิดไซต์|เปิดไซท์|เปิดไซด์/i.test(action) || code === 'SITE' || code === 'NEWSITE') {
    return 'new_site';
  }
  return 'other';
}

function isDateYmd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/** ดึงใบขอตามวันที่เปิดใบในงวด — สำหรับ cohort เข้ามา/ปิด/ยกเลิก/คงเหลือ */
export async function listSiamrajSqlServerThroughput(options: {
  from: string;
  to: string;
  departmentScope?: DepartmentScope;
  /**
   * วันที่ใช้กรองช่วง — ไม่ส่ง/`cohort` = วันที่ต้องการคน (fallback วันกรอก · หน้า Dashboard · ห้ามเปลี่ยนค่าเริ่ม)
   * `submitted` = วันที่ใบส่งเข้ามา (`request_date`) — แท็บทีม Online (เจ้าของ 8 ต.ค. 2569 Choice "วันที่ใบส่งเข้ามา")
   */
  dateBasis?: 'cohort' | 'submitted';
}): Promise<SiamrajThroughputRecord[]> {
  const { from, to } = options;
  if (!isDateYmd(from) || !isDateYmd(to)) {
    throw new Error('from/to must be YYYY-MM-DD');
  }

  const filters = getSqlFilters();
  const clsExclude = excludeClsContractTypeWhere('SS');
  const deptScope = sqlServerDepartmentScopeClause(options.departmentScope ?? { mode: 'all' });

  const openDate = options.dateBasis === 'submitted' ? `CONVERT(date, A.request_date)` : effectiveRequestDateSql('A');
  // สรุป inform เฉพาะใบในช่วง — เลี่ยง correlated COUNT ต่อแถว และเลี่ยงสแกน inform ทั้งตาราง
  const rows = await siamrajSqlQuery<SqlThroughputRow>(
    `
    SELECT
      A.request_no,
      RTRIM(SS.department_code) AS department_code,
      A.site_code,
      SS.site_name,
      (SELECT TOP 1 z.customer_name FROM st_site_contract_p1 z WHERE z.contract_no = A.contract_no) AS customer_name,
      A.request_date,
      A.want_date_from,
      A.request_qty,
      A.inform_qty,
      A.is_inform_all,
      CASE
        WHEN ISNULL(A.inform_qty, 0) > 0 THEN A.inform_qty
        ELSE ISNULL(IH.inform_cnt, 0)
      END AS effective_inform_qty,
      A.status,
      A.is_stop,
      A.stop_no,
      A.cancel_date,
      A.stop_date,
      CASE
        WHEN ISNULL(A.inform_qty, 0) > 0 OR ISNULL(IH.inform_cnt, 0) > 0 THEN 1
        ELSE 0
      END AS has_inform,
      A.request_code AS request_action_code,
      (SELECT TOP 1 z.request_name FROM st_ms_request z WHERE z.request_code = A.request_code) AS request_action_name,
      (SELECT TOP 1 z.fname + ' ' + z.lname FROM hr_staff z WHERE z.staff_id = A.do_id) AS requester_name,
      RTRIM(A.stop_code) AS stop_code,
      (SELECT TOP 1 RTRIM(z.stop_by_name) FROM st_ms_stop_by z WHERE z.stop_by_code = A.stop_code) AS stop_reason
    FROM st_request_head A
    INNER JOIN ms_site SS ON A.site_code = SS.site_code
    LEFT JOIN (
      SELECT IH.request_no, COUNT_BIG(*) AS inform_cnt
      FROM st_inform_head IH
      INNER JOIN st_request_head A2 ON A2.request_no = IH.request_no
      /* 🔴 ใบแจ้งเข้าที่ถูกยกเลิกไม่นับ — ดู activeInformWhereSql */
      WHERE ${activeInformWhereSql('IH')}
        AND CONVERT(date, A2.request_date) >= @fromDate
        AND CONVERT(date, A2.request_date) <= @toDate
      GROUP BY IH.request_no
    ) IH ON IH.request_no = A.request_no
    WHERE SS.department_code BETWEEN @deptFrom AND @deptTo
      AND A.site_code BETWEEN @siteFrom AND @siteTo
      ${clsExclude}
      ${deptScope.sql}
      AND ${openDate} >= @fromDate
      AND ${openDate} <= @toDate
  `,
    { ...filters, fromDate: from, toDate: to, ...deptScope.params },
  );

  /**
   * ใบที่ตั้งเกณฑ์เองมีไม่กี่ใบ — ดึงทั้งชุดครั้งเดียวแล้ว lookup ด้วยเลขที่ใบขอ**ดิบ**
   * ⚠️ ต้องเป็นเลขดิบ (`row.request_no`) ตัวเดียวกับที่ `siamraj_unit_notes` ใช้เป็นคีย์
   * ห้ามใช้เลขแบบที่โชว์บนจอ (`requestNoDisplay` เติมนำหน้าจาก site_code แล้ว) — ผิดคีย์
   * เมื่อไหร่ ค่าที่ตั้งไว้จะเงียบหายจากแดชบอร์ดโดยไม่มี error
   */
  const overrides = await getLeadRulesOverrideMap();
  if (overrides.size === 0) return rows.flatMap((r) => mapThroughputRow(r));
  return rows.flatMap((r) =>
    mapThroughputRow(r, resolveRequestLeadRules(overrides.get((r.request_no || '').trim()))),
  );
}

export type ResignationUnitRank = {
  unitName: string;
  requests: number;
  positions: number;
  monthsActive: number;
};

type SqlUnitRankRow = {
  unit_name: string | null;
  request_cnt: number | string | null;
  position_qty: number | string | null;
  months_active: number | string | null;
};

/** หน่วยงานที่มีใบขอ "ลาออก" บ่อยสุดในช่วง — สำหรับหมายเหตุเตรียมแผนล่วงหน้า */
export async function listResignationUnitRanking(options: {
  from: string;
  to: string;
  departmentScope?: DepartmentScope;
  limit?: number;
}): Promise<ResignationUnitRank[]> {
  const { from, to } = options;
  if (!isDateYmd(from) || !isDateYmd(to)) {
    throw new Error('from/to must be YYYY-MM-DD');
  }
  const limit = Math.min(Math.max(options.limit ?? 8, 1), 30);

  const filters = getSqlFilters();
  const clsExclude = excludeClsContractTypeWhere('SS');
  const deptScope = sqlServerDepartmentScopeClause(options.departmentScope ?? { mode: 'all' });

  // เงื่อนไขลาออกชุดเดียวกับ classifyActionToLifecycle (รหัส 005/006/013/014 + ชื่อมีคำว่าลาออก)
  const rows = await siamrajSqlQuery<SqlUnitRankRow>(
    `
    SELECT TOP ${limit}
      RTRIM(ISNULL(SS.site_name, SS.site_code)) AS unit_name,
      COUNT_BIG(*) AS request_cnt,
      SUM(CASE WHEN ISNULL(A.request_qty, 0) > 0 THEN A.request_qty ELSE 1 END) AS position_qty,
      COUNT(DISTINCT CONVERT(varchar(7), A.request_date, 126)) AS months_active
    FROM st_request_head A
    INNER JOIN ms_site SS ON A.site_code = SS.site_code
    LEFT JOIN st_ms_request RQ ON RQ.request_code = A.request_code
    WHERE SS.department_code BETWEEN @deptFrom AND @deptTo
      AND A.site_code BETWEEN @siteFrom AND @siteTo
      ${clsExclude}
      ${deptScope.sql}
      AND CONVERT(date, A.request_date) >= @fromDate
      AND CONVERT(date, A.request_date) <= @toDate
      AND (
        RTRIM(A.request_code) IN ('005', '006', '013', '014')
        OR RQ.request_name LIKE N'%ลาออก%'
      )
    GROUP BY RTRIM(ISNULL(SS.site_name, SS.site_code))
    ORDER BY position_qty DESC, request_cnt DESC
  `,
    { ...filters, fromDate: from, toDate: to, ...deptScope.params },
  );

  return rows
    .map((r) => ({
      unitName: (r.unit_name || '').trim() || '—',
      requests: Number(r.request_cnt) || 0,
      positions: Number(r.position_qty) || 0,
      monthsActive: Number(r.months_active) || 0,
    }))
    .filter((r) => r.positions > 0);
}

/**
 * ═══ ปิดแล้ว / ยกเลิก ตามวันที่เกิดเหตุ (เจ้าของ 30 พ.ย. 2569) — ชั้นคู่ขนาน ไม่แตะตัวนับ cohort เดิม ═══
 * "ปิดแล้วต้องนับว่าใบที่ปิดแล้วใน erp … ปิดแล้วต้องนับวันที่แจ้งเข้าสิ่ว่าแจ้งเข้าวันไหน" · "กล่องยกเลิกก็นับวันที่ยกเลิกเหมือนกัน"
 * + "แล้วจะรู้ได้ไงว่าแจ้งเข้าไปกี่คน"
 *
 * - ปิดแล้ว (`kind: 'filled'`) = ใบที่ ERP ปิดแล้ว (ไม่เหลืออัตราต้องหา · มีคนแจ้งเข้า) นับเข้าวันแจ้งเข้าคนสุดท้ายของใบ
 *   ใบที่ไม่มีแถวแจ้งเข้า (ERP ใส่แค่ inform_qty) ใช้วันหยุดใบแทน
 * - ยกเลิก (`kind: 'cancelled'`) = อัตราที่ไม่ได้คนของใบที่ปิด นับเข้าวันหยุดใบ/วันยกเลิก (`stop_date` › `cancel_date`)
 * - แจ้งเข้า = ใบแจ้งเข้าที่ยังไม่ถูกยกเลิก (`activeInformWhereSql`) ที่วันแจ้งเข้าอยู่ในช่วง ทุกใบ (รวมใบที่ยังหาไม่ครบ)
 * วันอ้างอิงของแถว (`closureDate`) = วันของเหตุการณ์ · `requestDate` ยังเป็นวันที่ต้องการคน (ล่วงหน้า/กดเปิดใบใช้ต่อ)
 * ใบขอชั่วคราวไม่อยู่ในชุดนี้ (ยังไม่มีแจ้งเข้าใน ERP)
 */
export type SiamrajDoneEventInform = { requestNo: string; departmentCode?: string; count: number };
export type SiamrajDoneEvents = { records: SiamrajThroughputRecord[]; informs: SiamrajDoneEventInform[] };

type SqlDoneEventRow = SqlThroughputRow & { last_inform_date: Date | string | null; informs_in_range: number | string | null };

export async function listSiamrajSqlServerDoneEvents(options: {
  from: string;
  to: string;
  departmentScope?: DepartmentScope;
}): Promise<SiamrajDoneEvents> {
  const { from, to } = options;
  if (!isDateYmd(from) || !isDateYmd(to)) throw new Error('from/to must be YYYY-MM-DD');
  const filters = getSqlFilters();
  const clsExclude = excludeClsContractTypeWhere('SS');
  const deptScope = sqlServerDepartmentScopeClause(options.departmentScope ?? { mode: 'all' });
  const rows = await siamrajSqlQuery<SqlDoneEventRow>(
    `
    WITH IR AS (
      SELECT IH.request_no, COUNT_BIG(*) AS informs_in_range
      FROM st_inform_head IH
      WHERE ${activeInformWhereSql('IH')}
        AND IH.inform_date >= @fromDate
        AND IH.inform_date < DATEADD(day, 1, CONVERT(date, @toDate))
      GROUP BY IH.request_no
    ),
    CAND AS (
      SELECT request_no FROM IR
      UNION
      SELECT A0.request_no FROM st_request_head A0
       WHERE (A0.stop_date >= @fromDate AND A0.stop_date < DATEADD(day, 1, CONVERT(date, @toDate)))
          OR (A0.cancel_date >= @fromDate AND A0.cancel_date < DATEADD(day, 1, CONVERT(date, @toDate)))
    ),
    LI AS (
      SELECT IH.request_no, MAX(IH.inform_date) AS last_inform_date, COUNT_BIG(*) AS inform_cnt
      FROM st_inform_head IH
      INNER JOIN CAND C ON C.request_no = IH.request_no
      WHERE ${activeInformWhereSql('IH')}
      GROUP BY IH.request_no
    )
    SELECT
      A.request_no,
      RTRIM(SS.department_code) AS department_code,
      A.site_code,
      SS.site_name,
      (SELECT TOP 1 z.customer_name FROM st_site_contract_p1 z WHERE z.contract_no = A.contract_no) AS customer_name,
      A.request_date,
      A.want_date_from,
      A.request_qty,
      A.inform_qty,
      A.is_inform_all,
      CASE WHEN ISNULL(A.inform_qty, 0) > 0 THEN A.inform_qty ELSE ISNULL(LI.inform_cnt, 0) END AS effective_inform_qty,
      A.status,
      A.is_stop,
      A.stop_no,
      A.cancel_date,
      A.stop_date,
      CASE WHEN ISNULL(A.inform_qty, 0) > 0 OR ISNULL(LI.inform_cnt, 0) > 0 THEN 1 ELSE 0 END AS has_inform,
      A.request_code AS request_action_code,
      (SELECT TOP 1 z.request_name FROM st_ms_request z WHERE z.request_code = A.request_code) AS request_action_name,
      (SELECT TOP 1 z.fname + ' ' + z.lname FROM hr_staff z WHERE z.staff_id = A.do_id) AS requester_name,
      RTRIM(A.stop_code) AS stop_code,
      (SELECT TOP 1 RTRIM(z.stop_by_name) FROM st_ms_stop_by z WHERE z.stop_by_code = A.stop_code) AS stop_reason,
      LI.last_inform_date,
      ISNULL(IR.informs_in_range, 0) AS informs_in_range
    FROM CAND C
    INNER JOIN st_request_head A ON A.request_no = C.request_no
    INNER JOIN ms_site SS ON A.site_code = SS.site_code
    LEFT JOIN LI ON LI.request_no = A.request_no
    LEFT JOIN IR ON IR.request_no = A.request_no
    WHERE SS.department_code BETWEEN @deptFrom AND @deptTo
      AND A.site_code BETWEEN @siteFrom AND @siteTo
      ${clsExclude}
      ${deptScope.sql}
  `,
    { ...filters, fromDate: from, toDate: to, ...deptScope.params },
  );
  const overrides = await getLeadRulesOverrideMap();
  return mapDoneEventRows(rows, from, to, (no) => resolveRequestLeadRules(overrides.get(no)));
}

/** แปลงแถว → ชุดปิดแล้ว/ยกเลิกตามวันเหตุการณ์ + ยอดแจ้งเข้า (แยกออกมาให้เทสต์ได้โดยไม่ต่อ ERP) */
export function mapDoneEventRows(
  rows: ReadonlyArray<SqlDoneEventRow>,
  from: string,
  to: string,
  rulesOf: (requestNo: string) => RequestLeadRules = () => DEFAULT_REQUEST_LEAD_RULES,
): SiamrajDoneEvents {
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  const records: SiamrajThroughputRecord[] = [];
  const informs: SiamrajDoneEventInform[] = [];
  for (const row of rows) {
    const no = (row.request_no || '').trim();
    const count = Number(row.informs_in_range) || 0;
    const departmentCode = (row.department_code || '').trim().toUpperCase() || undefined;
    if (no && count > 0) informs.push({ requestNo: no, departmentCode, count });
    const base = mapThroughputRow(row, rulesOf(no));
    if (base.some((r) => r.kind === 'remaining')) continue; // ใบยังไม่ปิด — นับแค่แจ้งเข้า
    const stopDay = toYmd(row.stop_date) || toYmd(row.cancel_date);
    const lastInform = toYmd(row.last_inform_date);
    for (const r of base) {
      const day = r.kind === 'filled' ? lastInform || stopDay : stopDay;
      if (!inRange(day)) continue;
      records.push({ ...r, closureDate: day });
    }
  }
  return { records, informs };
}

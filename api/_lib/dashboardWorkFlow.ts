/**
 * Dashboard › สถานะทำงาน — แถวสมการรายใบของช่วง (เจ้าของ 30 พ.ย. 2569 "ทำเป็นสมการเดียว แต่ไม่เปลี่ยนชื่อ")
 * สมุดใบขอชุดเดียวกับหน้าหลัก (`loadPenaltyLedgerRaw` + เหตุผลยกเลิกที่ทีมใส่ `withCancelReasonTags`) · อ่านอย่างเดียว
 * หาได้นับตามวันแจ้งเข้า (`informsByInformDate`) · ตัวคิดอยู่ `src/lib/dashboard/workFlow.ts`
 */
import { loadPenaltyLedgerRaw } from './siamrajPenaltyLedgerSql.js';
import { withCancelReasonTags } from './requestCancelReasons.js';
import { getLeadRulesOverrideMap } from './siamrajUnitNotes.js';
import { normalizeSiamrajRequestNoForDisplay } from './siamrajRequestNo.js';
import { toBangkokYmd } from './businessDate.js';
import type { DepartmentScope } from './departmentScope.js';
import { buildPenaltyLedger } from '../../src/lib/requestPenaltyLedger.js';
import { requestLeadKindFromYmd, resolveRequestLeadRules } from '../../src/lib/requestLeadKind.js';
import { normalizeTrendBu } from '../../src/lib/trends/bu.js';
import {
  informsByInformDate,
  toWorkFlowMonthRow,
  workFlowReplacementByMonth,
  workFlowMonthWindows,
  workFlowRowsOf,
  type WorkFlowMonth,
  type WorkFlowRow,
} from '../../src/lib/dashboard/workFlow.js';

export async function listDashboardWorkFlow(options: { from: string; to: string; departmentScope: DepartmentScope }): Promise<{ rows: WorkFlowRow[]; months: WorkFlowMonth[] }> {
  const today = toBangkokYmd(new Date());
  const raw = await loadPenaltyLedgerRaw(options.departmentScope);
  const [tagged, overrides] = await Promise.all([withCancelReasonTags(raw.rows), getLeadRulesOverrideMap()]);
  const to = options.to > today ? today : options.to;
  const informs = informsByInformDate(raw.informs);
  const { requests } = buildPenaltyLedger(tagged, informs, today, { from: options.from, to });
  const meta = {
    departmentOf: (r: (typeof requests)[number]) => normalizeTrendBu(r.bu),
    leadKindOf: (r: (typeof requests)[number]) =>
      r.needYmd ? requestLeadKindFromYmd(r.keyYmd, r.needYmd, resolveRequestLeadRules(overrides.get(r.requestNo.trim()))) : null,
    displayOf: (r: (typeof requests)[number]) =>
      r.prequest ? r.requestNo.trim() : normalizeSiamrajRequestNoForDisplay(r.requestNo.trim(), { siteCode: r.site, departmentCode: normalizeTrendBu(r.bu) }),
  };
  // เทียบรายเดือนของกล่อง "ใบขอทั้งหมด" (9 ธ.ค. 2569) — สมการเดียวกันทีละเดือน · ช่วงเดือนเดียว = ชุดเดียวกับกล่อง
  // ช่วงหลายเดือน: คนแทนของกล่อง = ผลรวมรายเดือน ⇒ กล่องเท่าแถวรวมของตาราง
  const windows = workFlowMonthWindows(options.from, options.to);
  if (windows.length <= 1) {
    const rows = workFlowRowsOf(requests, options.from, options.to, meta, informs);
    return { rows, months: windows.map((w) => ({ month: w.month, rows: rows.map(toWorkFlowMonthRow) })) };
  }
  const months: WorkFlowMonth[] = windows.map((w) => ({ month: w.month, rows: workFlowRowsOf(requests, w.from, w.to, meta, informs).map(toWorkFlowMonthRow) }));
  const rep = workFlowReplacementByMonth(months);
  const rows = workFlowRowsOf(requests, options.from, options.to, meta, informs, (no) => rep.get(no) ?? 0);
  return { rows, months };
}

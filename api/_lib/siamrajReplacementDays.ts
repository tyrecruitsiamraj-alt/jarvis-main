/**
 * วันที่ส่งคนแทนจริงจาก ERP (เมนู XP-1050 · อ่านอย่างเดียว · เจ้าของ 9 ธ.ค. 2569 "หักวันที่ส่งคนแทนออก")
 * กติกาอยู่ที่ `src/lib/replacementDays.ts` ที่เดียว — ไฟล์นี้แค่ดึงช่วงวันจาก ERP
 * แคช 5 นาที (เท่าสมุดค่าปรับ) · ทั้งบริษัทชุดเดียว แล้วสมุดเลือกเฉพาะไซต์ของใบที่เห็น · วัด 9 ธ.ค. 2569: ~94,000 แถว 3 วินาที
 */
import { siamrajSqlQuery } from './siamrajSqlServer.js';
import { LEDGER_SINCE } from './siamrajPenaltyLedgerSql.js';
import { toBangkokYmd } from './businessDate.js';
import {
  expandReplacementRanges,
  REPLACEMENT_VACANCY_ABSENCE_CODES,
  type ReplacementDaysBySite,
} from '../../src/lib/replacementDays.js';

const CACHE_MS = 5 * 60_000;
let cache: { at: number; today: string; bySite: ReplacementDaysBySite } | null = null;

type Row = { site_code: string | null; begin_ymd: string | null; end_ymd: string | null; qty: number | null };

export async function loadErpReplacementDays(): Promise<ReplacementDaysBySite> {
  const today = toBangkokYmd(new Date());
  if (cache && cache.today === today && Date.now() - cache.at < CACHE_MS) return cache.bySite;
  const codes = REPLACEMENT_VACANCY_ABSENCE_CODES.map((c) => `'${c}'`).join(',');
  const rows = await siamrajSqlQuery<Row>(
    `SELECT RTRIM(H.site_code) AS site_code,
            CONVERT(varchar(10), T.begin_date, 120) AS begin_ymd,
            CONVERT(varchar(10), T.end_date, 120) AS end_ymd,
            SUM(ISNULL(NULLIF(H.request_qty, 0), 1)) AS qty
       FROM st_replace_head H
       INNER JOIN st_replace_type T ON T.replace_no = H.replace_no
      WHERE T.begin_date >= CONVERT(datetime, @since, 120)
        AND ISNULL(H.status, '') <> 'C'
        AND ISNULL(T.is_cancel, 'N') <> 'Y'
        AND T.absence_type_code IN (${codes})
        AND EXISTS (SELECT 1 FROM st_sent_replace_head S WHERE S.replace_no = H.replace_no AND ISNULL(S.status, '') <> 'C')
      GROUP BY RTRIM(H.site_code), CONVERT(varchar(10), T.begin_date, 120), CONVERT(varchar(10), T.end_date, 120)`,
    { since: LEDGER_SINCE },
  );
  const bySite = expandReplacementRanges(
    rows.map((r) => ({ site: r.site_code ?? '', beginYmd: r.begin_ymd ?? '', endYmd: r.end_ymd ?? '', qty: Number(r.qty) || 1 })),
    LEDGER_SINCE,
    today,
  );
  cache = { at: Date.now(), today, bySite };
  return bySite;
}

/** เฉพาะไซต์ที่ต้องใช้ (ลดขนาดที่ส่งเข้าสมุด) */
export function pickSites(bySite: ReplacementDaysBySite, sites: readonly string[]): ReplacementDaysBySite {
  const out: ReplacementDaysBySite = {};
  for (const s of sites) {
    const k = s.trim();
    if (bySite[k]) out[k] = bySite[k];
  }
  return out;
}

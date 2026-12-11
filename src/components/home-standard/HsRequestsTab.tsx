/**
 * แท็บ ใบขอ + พื้นที่ที่ขาดคน (หน้าหลักโฉมเดโม · เจ้าของ 8 ธ.ค. 2569)
 * - ใบขอที่ยังขาดคน รายเดือน → รายวัน = ยอดที่ระบบจดทุกคืน (`/api/recruit-stuck?part=daily` · 181) — เดโมเขียน "ยืนยันไม่ได้" เพราะไม่มีประวัติ
 *   เดือน = ยอด ณ วันสุดท้ายที่จดในเดือนนั้น · ก่อนเริ่มจด = ขีด (ไม่ใช่ 0)
 * - รายการ/พื้นที่/แยก BU = แถวใบของช่วง (`/api/recruit-stuck` ตัวเดียวกับภาพรวม "ติดตรงไหน") · ใบที่ยังขาด = ยังไม่จบและยังเหลือหา
 * - สถานะของใบ = ขั้นที่ใบค้างตอนนี้ (`STUCK_REASON_LABEL`) — เดโมเขียน "รอเชื่อมประวัติสถานะ"
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { STUCK_REASON_LABEL, type StuckReasonKey, type StuckRequest } from '@/lib/recruitStuck';
import { fetchRecruitStuck } from '@/lib/recruitStuckApi';
import { formatYmdTh } from '@/lib/dateTh';
import {
  areaRows,
  dailyStock,
  dayBars,
  isShortRequest,
  matchText,
  monthBars,
  monthsBack,
  NO_BU,
  requestBuOf,
  sharesOf,
  shortByBu,
  type AreaDistrict,
  type AreaRow,
} from '@/lib/homeStandard';
import { normalizeTrendBu } from '@/lib/trends/bu';
import type { StuckDailyRow } from '@/lib/recruitStuck';
import { HsCard, HsNum, HsStat, hsNum, MonthDayBars, PagedTable, ShareBars, type HsColumn } from './HsParts';
import type { HomeStandardProps } from './HomeStandardView';

export const REQ_COLUMNS = (onOpen: (jobId: string) => void): ReadonlyArray<HsColumn<StuckRequest>> => [
  {
    key: 'no',
    head: 'ใบขอ',
    cell: (r) =>
      r.jobId ? (
        <Button type="button" variant="link" className="h-auto p-0 font-medium" onClick={() => onOpen(r.jobId!)}>
          {r.requestNo}
        </Button>
      ) : (
        r.requestNo
      ),
  },
  { key: 'bu', head: 'BU', cell: (r) => requestBuOf(r) },
  // ชื่อเต็ม ยาวก็ขึ้นบรรทัดใหม่ (เจ้าของ 11 ธ.ค. 2569 "ชื่อมันไม่เต็ม" — เดิมตัดเหลือบรรทัดเดียว "ONE…")
  { key: 'unit', head: 'หน่วยงาน', cell: (r) => <span className="block min-w-56 whitespace-normal" data-testid="hs-req-unit">{r.siteName ?? r.unitName ?? '—'}</span> },
  { key: 'prov', head: 'จังหวัด', cell: (r) => r.province ?? '—' },
  // เอาขั้นตอนออก ใส่อำเภอแทน (เจ้าของ 11 ธ.ค. 2569) · ขั้นตอนยังเลือกกรองได้ที่ช่องเลือกเหนือตาราง
  { key: 'dist', head: 'อำเภอ', cell: (r) => r.district?.trim() || '—' },
  { key: 'apps', head: 'รายชื่อในช่วง', num: true, cell: (r) => hsNum(r.applications) },
  { key: 'rem', head: 'เหลือหา (อัตรา)', num: true, cell: (r) => hsNum(r.remaining) },
];

type StuckProps = HomeStandardProps & {
  stuck: StuckRequest[] | null;
  stuckError: string | null;
  openRequests: (title: string, rows: StuckRequest[]) => void;
};

/** ใบขอที่ยังขาดคน รายเดือน → รายวัน (ยอดที่จดทุกคืน) + แยก BU ของวันที่กด */
function ShortTrendCard({ range, bu, dataKey }: Pick<HomeStandardProps, 'range' | 'bu' | 'dataKey'>) {
  const months = useMemo(() => monthsBack(range.to, 12), [range.to]);
  const [daily, setDaily] = useState<{ key: string; rows: StuckDailyRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickDay, setPickDay] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setError(null);
    setPickDay(null);
    fetchRecruitStuck(bu, { from: `${months[0]}-01`, to: range.to }, 'daily')
      .then((d) => alive && setDaily({ key: dataKey, rows: d.daily ?? [] }))
      .catch(() => alive && setError('อ่านยอดรายวันไม่ได้'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataKey มาจาก range/bu ชุดเดียวกัน
  }, [dataKey]);
  const rows = daily?.key === dataKey ? daily.rows : null;
  const stock = useMemo(() => (rows ? dailyStock(rows) : null), [rows]);
  const values = useMemo(() => new Map((stock ?? []).map((d) => [d.day, d.positions])), [stock]);
  const firstDay = stock?.[0]?.day ?? null;
  const dayBu = useMemo(() => {
    if (!rows || !pickDay) return null;
    const m = new Map<string, number>();
    for (const r of rows) if (r.day === pickDay) m.set(normalizeTrendBu(r.bu) ?? NO_BU, (m.get(normalizeTrendBu(r.bu) ?? NO_BU) ?? 0) + r.positions);
    return sharesOf([...m.entries()].map(([key, value]) => ({ key, value })));
  }, [rows, pickDay]);
  return (
    <HsCard title="ใบขอที่ยังขาดคน รายเดือน" sub="ยอด ณ สิ้นวัน · อัตรา" testId="hs-short-trend">
      {error ? <p className="text-sm text-muted-foreground">{error}</p> : null}
      <MonthDayBars
        months={stock ? monthBars(values, months, 'last', firstDay, range.to) : null}
        daysOf={(m) => dayBars(values, m, 'last', firstDay, range.to)}
        unit="อัตรา"
        onDay={setPickDay}
        resetKey={dataKey}
        note={firstDay ? `เริ่มจดยอดรายวัน ${formatYmdTh(firstDay)}` : null}
        testId="hs-short-bars"
      />
      {pickDay && dayBu ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-sm font-medium">
            {formatYmdTh(pickDay)} · เหลือหา {hsNum(dayBu.total)} อัตรา
          </p>
          <ShareBars rows={dayBu.rows} unit="อัตรา" />
        </div>
      ) : null}
    </HsCard>
  );
}

function ShortByBuCard({ stuck, openRequests }: Pick<StuckProps, 'stuck' | 'openRequests'>) {
  const split = useMemo(() => (stuck ? shortByBu(stuck) : null), [stuck]);
  return (
    <HsCard title="ใบขอที่ยังขาดคน แยก BU" sub={split ? `${hsNum(split.total)} อัตรา` : undefined} testId="hs-short-bu">
      <ShareBars
        rows={split?.rows ?? null}
        unit="อัตรา"
        onOpen={(bu) => stuck && openRequests(`ใบขอที่ยังขาดคน ${bu}`, stuck.filter((r) => isShortRequest(r) && requestBuOf(r) === bu))}
        testId="hs-short-bu-bars"
      />
    </HsCard>
  );
}

export function HsRequestsTab(p: StuckProps & { shortCount: number | null; openRequest: (jobId: string) => void }) {
  const { stuck, stuckError, openRequests, openRequest, dataKey } = p;
  const short = useMemo(() => (stuck ? stuck.filter(isShortRequest).sort((a, b) => (Number(b.remaining) || 0) - (Number(a.remaining) || 0)) : null), [stuck]);
  const [stage, setStage] = useState<StuckReasonKey | 'all'>('all');
  const [q, setQ] = useState('');
  useEffect(() => {
    setStage('all');
    setQ('');
  }, [dataKey]);
  const stages = useMemo(() => {
    const m = new Map<StuckReasonKey, number>();
    for (const r of short ?? []) m.set(r.reason, (m.get(r.reason) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [short]);
  const listed = useMemo(() => (short ? short.filter((r) => (stage === 'all' || r.reason === stage) && matchText(q, r.requestNo, r.province, r.siteName, r.unitName)) : null), [short, stage, q]);

  /** ผู้สมัครรายใบขอ — รายชื่อของช่วงจัดตามใบขอ (ชุดเดียวกับการ์ดไล่สี) */
  const perRequest = useMemo(() => {
    if (!p.apps) return null;
    const label = new Map((stuck ?? []).filter((r) => r.jobId).map((r) => [r.jobId!, r]));
    const m = new Map<string, string[]>();
    for (const a of p.apps) {
      const k = a.jobId ?? '';
      m.set(k, [...(m.get(k) ?? []), a.id ?? '']);
    }
    return [...m.entries()]
      .map(([jobId, ids]) => ({ jobId, ids: ids.filter(Boolean), count: ids.length, req: label.get(jobId) ?? null }))
      .sort((a, b) => b.count - a.count);
  }, [p.apps, stuck]);

  return (
    <div className="space-y-4" data-testid="hs-pane-req">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {p.kpis.remain}
        {p.kpis.money}
        <HsStat
          label="ค่าปรับที่ลูกค้าหัก"
          value={p.fines?.total ?? null}
          unit="บาท"
          sub={p.fines ? `${hsNum(p.fines.receipts)} ใบรับเงิน` : undefined}
          onOpen={p.fines ? p.onOpenMoney : undefined}
          testId="hs-fines"
        />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {p.blocks.ledger}
        {p.blocks.release}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid lg:col-span-2">
          <ShortTrendCard range={p.range} bu={p.bu} dataKey={dataKey} />
        </div>
        <div className="grid">
          <ShortByBuCard stuck={stuck} openRequests={openRequests} />
        </div>
      </div>
      <HsCard
        title="รายการใบขอที่ยังขาดคน"
        sub={listed ? `${hsNum(listed.length)} ใบ · เหลือหา ${hsNum(listed.reduce((n, r) => n + (Number(r.remaining) || 0), 0))} อัตรา` : undefined}
        right={
          <>
            <Select value={stage} onValueChange={(v) => setStage(v as StuckReasonKey | 'all')}>
              <SelectTrigger className="h-9 w-56" aria-label="ขั้นตอนตอนนี้" data-testid="hs-req-stage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">ทุกขั้นตอน</SelectItem>
                {stages.map(([k, n]) => (
                  <SelectItem key={k} value={k}>
                    {STUCK_REASON_LABEL[k]} · {hsNum(n)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาใบขอหรือจังหวัด" className="h-9 w-56" data-testid="hs-req-search" />
          </>
        }
        testId="hs-req-list"
      >
        {stuckError ? <p className="text-sm text-muted-foreground">{stuckError}</p> : null}
        <PagedTable rows={listed} columns={REQ_COLUMNS(openRequest)} rowKey={(r, i) => r.jobId ?? `${r.requestNo}-${i}`} resetKey={`${dataKey}|${stage}|${q}`} testId="hs-req-table" />
      </HsCard>
      <HsCard title="ผู้สมัครรายใบขอ" sub={perRequest ? `${hsNum(p.apps?.length)} รายชื่อ จาก ${hsNum(perRequest.length)} ใบขอ` : undefined} testId="hs-req-apps">
        <PagedTable
          rows={perRequest}
          rowKey={(r) => r.jobId || 'none'}
          resetKey={dataKey}
          columns={[
            {
              key: 'no',
              head: 'ใบขอ',
              cell: (r) =>
                r.jobId ? (
                  <Button type="button" variant="link" className="h-auto p-0 font-medium" onClick={() => openRequest(r.jobId)}>
                    {r.req?.requestNo ?? r.jobId.replace(/^siamraj-(sql|pre):/, '')}
                  </Button>
                ) : (
                  'ไม่ผูกใบขอ'
                ),
            },
            { key: 'unit', head: 'หน่วยงาน', cell: (r) => <span className="block min-w-56 whitespace-normal">{r.req?.siteName ?? r.req?.unitName ?? '—'}</span> },
            { key: 'n', head: 'รายชื่อในช่วง', num: true, cell: (r) => <HsNum value={r.count} onOpen={() => p.openNames(`รายชื่อ ${r.req?.requestNo ?? ''}`.trim(), r.ids)} /> },
          ]}
        />
      </HsCard>
    </div>
  );
}

/** แถวในตารางพื้นที่ — จังหวัด หรืออำเภอใต้จังหวัดที่กางอยู่ */
type AreaLine = { prov: AreaRow; dist?: AreaDistrict };

export function HsAreaTab(p: StuckProps) {
  const { stuck, stuckError, openRequests, dataKey } = p;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    setQ('');
    setOpen(new Set());
  }, [dataKey]);
  const rows = useMemo(() => (stuck ? areaRows(stuck) : null), [stuck]);
  const listed = useMemo(
    () =>
      rows
        ? rows.filter(
            (r) =>
              matchText(q, r.province) ||
              r.districts.some((d) => matchText(q, d.district)) ||
              (stuck ?? []).some((s) => r.jobIds.includes(s.jobId ?? '') && matchText(q, s.requestNo)),
          )
        : null,
    [rows, q, stuck],
  );
  // จังหวัดที่กดไว้ = อำเภอที่ยังขาดกางลงมาใต้จังหวัดนั้น
  const lines = useMemo<AreaLine[] | null>(
    () => (listed ? listed.flatMap((r) => [{ prov: r } as AreaLine, ...(open.has(r.province) ? r.districts.map((d) => ({ prov: r, dist: d })) : [])]) : null),
    [listed, open],
  );
  const toggle = (province: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(province)) next.delete(province);
      else next.add(province);
      return next;
    });
  const openArea = (l: AreaLine) => {
    const ids = (l.dist ?? l.prov).jobIds;
    openRequests(
      `ใบขอที่ยังขาดคน ${l.prov.province}${l.dist ? ` · ${l.dist.district}` : ''}`,
      (stuck ?? []).filter((s) => isShortRequest(s) && s.jobId && ids.includes(s.jobId)),
    );
  };
  return (
    <div className="space-y-4" data-testid="hs-pane-area">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid lg:col-span-2">
          <ShortTrendCard range={p.range} bu={p.bu} dataKey={dataKey} />
        </div>
        <div className="grid">
          <ShortByBuCard stuck={stuck} openRequests={openRequests} />
        </div>
      </div>
      <HsCard
        title="พื้นที่ที่ยังขาดคน"
        sub={rows ? `${hsNum(rows.length)} จังหวัด · ${hsNum(rows.reduce((n, r) => n + r.requests, 0))} ใบ · เหลือหา ${hsNum(rows.reduce((n, r) => n + r.remaining, 0))} อัตรา` : undefined}
        right={<Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาใบขอหรือจังหวัด" className="h-9 w-56" data-testid="hs-area-search" />}
        testId="hs-area"
      >
        {stuckError ? <p className="text-sm text-muted-foreground">{stuckError}</p> : null}
        <PagedTable
          rows={lines}
          rowKey={(l) => (l.dist ? `${l.prov.province}|${l.dist.district}` : l.prov.province)}
          resetKey={`${dataKey}|${q}`}
          testId="hs-area-table"
          columns={[
            {
              key: 'prov',
              head: 'จังหวัด / อำเภอ',
              cell: (l) =>
                l.dist ? (
                  <span className="block pl-8 text-muted-foreground" data-testid="hs-area-district">
                    {l.dist.district}
                  </span>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="-ml-2 h-7 gap-1 px-2 font-medium"
                    aria-expanded={open.has(l.prov.province)}
                    onClick={() => toggle(l.prov.province)}
                    data-testid="hs-area-province"
                  >
                    <ChevronDown className={cn('size-4 transition-transform', !open.has(l.prov.province) && '-rotate-90')} aria-hidden />
                    {l.prov.province}
                  </Button>
                ),
            },
            { key: 'req', head: 'ใบขอ', num: true, cell: (l) => <HsNum value={(l.dist ?? l.prov).requests} onOpen={() => openArea(l)} /> },
            { key: 'rem', head: 'เหลือหา (อัตรา)', num: true, cell: (l) => <HsNum value={(l.dist ?? l.prov).remaining} onOpen={() => openArea(l)} /> },
          ]}
        />
      </HsCard>
    </div>
  );
}

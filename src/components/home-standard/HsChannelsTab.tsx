/**
 * แท็บ ช่องทางผู้สมัคร (หน้าหลักโฉมเดโม · เจ้าของ 8 ธ.ค. 2569)
 * - กราฟรายเดือน → รายวัน = แผงไล่ 12 เดือนเดิม (`/api/home-drill` กล่อง "กรอกมา") — เดือนนี้ = เลขบนการ์ดตอนเลือก "เดือนนี้"
 * - เทียบ BU / ผลตามช่องทาง = ใบสมัครของช่วงชุดเดียวกับการ์ด (`buildApplicantFunnel` แยกตามกลุ่ม) — ช่องทางรวมกัน = ใบสมัครทั้งหมด
 * - ข้อมูลผู้สมัครไม่มีจังหวัดที่อยู่ ⇒ แตกช่องทางเป็นช่องทางย่อย (กลุ่ม/เพจ) แทน ไม่เดาจังหวัด
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchHomeDrill } from '@/lib/homeDrillApi';
import { drillDayBars, drillIds, drillMonthBars, type DrillPayload } from '@/lib/homeDrill';
import { formatYmdTh } from '@/lib/dateTh';
import { buStageRows, channelStageRows, sharesOf, shortMonthLabel, subChannelRows, type GroupStageRow } from '@/lib/homeStandard';
import type { FunnelChannel } from '@/lib/homeOverviewFunnel';
import { HsCard, HsNum, MonthDayBars, PagedTable, ShareBars, type HsColumn } from './HsParts';
import type { HomeStandardProps } from './HomeStandardView';

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : '—');

export function stageColumns(first: string, onName: ((r: GroupStageRow) => React.ReactNode) | null, openNames: HomeStandardProps['openNames']): ReadonlyArray<HsColumn<GroupStageRow>> {
  return [
    { key: 'label', head: first, cell: (r) => (onName ? onName(r) : r.label) },
    { key: 'applied', head: 'สมัคร', num: true, cell: (r) => <HsNum value={r.applied} onOpen={() => openNames(`${r.label} สมัคร`, r.ids)} /> },
    { key: 'ai', head: 'AI โทรแล้ว', num: true, cell: (r) => <HsNum value={r.ai} /> },
    { key: 'interested', head: 'สนใจ', num: true, cell: (r) => <HsNum value={r.interested} /> },
    { key: 'staff', head: 'คนโทรต่อ', num: true, cell: (r) => <HsNum value={r.staff} /> },
    { key: 'booked', head: 'นัดได้', num: true, cell: (r) => <HsNum value={r.booked} /> },
    { key: 'showed', head: 'มา', num: true, cell: (r) => <HsNum value={r.showed} /> },
    { key: 'bookedPct', head: 'นัดได้ / สมัคร', num: true, cell: (r) => pct(r.booked, r.applied) },
    { key: 'showedPct', head: 'มา / สมัคร', num: true, cell: (r) => pct(r.showed, r.applied) },
  ];
}

export default function HsChannelsTab(p: HomeStandardProps) {
  const { bu, dataKey, apps, openNames } = p;
  const [drill, setDrill] = useState<{ bu: string | null; d: DrillPayload } | null>(null);
  const [drillError, setDrillError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setDrillError(null);
    fetchHomeDrill(bu, 'applicants')
      .then((d) => alive && setDrill({ bu, d }))
      .catch(() => alive && setDrillError('อ่านยอดรายเดือนไม่ได้'));
    return () => {
      alive = false;
    };
  }, [bu]);
  const payload = drill && drill.bu === bu ? drill.d : null;
  const months = useMemo(() => (payload ? drillMonthBars(payload, 'applied').map((b) => ({ key: b.key, label: shortMonthLabel(b.key), value: b.total })) : null), [payload]);

  const buRows = useMemo(() => (apps ? buStageRows(apps) : null), [apps]);
  const buShare = useMemo(() => (buRows ? sharesOf(buRows.map((r) => ({ key: r.key, value: r.applied }))) : null), [buRows]);
  const channels = useMemo(() => {
    if (!apps) return null;
    const rows = channelStageRows(apps);
    const total = buStageRows(apps).reduce(
      (t, r) => ({ ...t, applied: t.applied + r.applied, ai: t.ai + r.ai, interested: t.interested + r.interested, staff: t.staff + r.staff, booked: t.booked + r.booked, showed: t.showed + r.showed, ids: [...t.ids, ...r.ids] }),
      { key: 'all', label: 'ทุกช่องทาง', applied: 0, ai: 0, interested: 0, staff: 0, booked: 0, showed: 0, ids: [] as string[] },
    );
    return [total, ...rows];
  }, [apps]);
  const [picked, setPicked] = useState<FunnelChannel | null>(null);
  useEffect(() => setPicked(null), [dataKey]);
  const subRows = useMemo(() => (apps && picked ? subChannelRows(apps, picked) : null), [apps, picked]);

  return (
    <div className="space-y-4" data-testid="hs-pane-channel">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">{p.kpis.apps}</div>
        <HsCard className="lg:col-span-3" title="ใบสมัครเทียบแต่ละ BU" sub={buShare ? `${buShare.total.toLocaleString('th-TH')} ใบสมัคร` : undefined} testId="hs-channel-bu">
          <ShareBars
            rows={buShare?.rows ?? null}
            unit="ใบสมัคร"
            onOpen={(key) => {
              const r = buRows?.find((x) => x.key === key);
              if (r) openNames(`ใบสมัคร ${r.label}`, r.ids);
            }}
          />
        </HsCard>
      </div>
      <HsCard title="ใบสมัคร รายเดือน" sub="12 เดือนล่าสุด · วันที่กรอก" testId="hs-channel-trend">
        {drillError ? <p className="text-sm text-muted-foreground">{drillError}</p> : null}
        <MonthDayBars
          months={months}
          daysOf={(m) => (payload ? drillDayBars(payload, 'applied', m).map((b) => ({ key: b.key, label: b.label, value: b.total })) : [])}
          unit="ใบสมัคร"
          onDay={(day) => payload && openNames(`ใบสมัคร ${formatYmdTh(day)}`, drillIds(payload, 'applied', { day }))}
          resetKey={bu ?? 'all'}
          testId="hs-channel-bars"
        />
      </HsCard>
      <HsCard title="ผลตามช่องทางสมัคร" testId="hs-channel-results">
        <PagedTable
          rows={channels}
          rowKey={(r) => r.key}
          resetKey={dataKey}
          columns={stageColumns(
            'ช่องทาง',
            (r) =>
              r.key === 'all' ? (
                <span className="font-medium">{r.label}</span>
              ) : (
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => setPicked(r.key as FunnelChannel)} data-testid={`hs-channel-${r.key}`}>
                  {r.label}
                </Button>
              ),
            openNames,
          )}
        />
      </HsCard>
      {picked ? (
        <HsCard
          title={`${picked} · ช่องทางย่อย`}
          right={
            <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)}>
              ปิด
            </Button>
          }
          testId="hs-channel-sub"
        >
          <PagedTable rows={subRows} rowKey={(r) => r.key} resetKey={`${dataKey}|${picked}`} columns={stageColumns('ช่องทางย่อย', null, openNames)} />
        </HsCard>
      ) : null}
    </div>
  );
}

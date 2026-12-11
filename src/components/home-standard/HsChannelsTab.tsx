/**
 * แท็บ ช่องทางผู้สมัคร (หน้าหลักโฉมเดโม · เจ้าของ 8 ธ.ค. 2569)
 * - กราฟรายเดือน → รายวัน = แผงไล่ 12 เดือนเดิม (`/api/home-drill` กล่อง "กรอกมา") — เดือนนี้ = เลขบนการ์ดตอนเลือก "เดือนนี้"
 * - เทียบ BU / ผลตามช่องทาง = รายชื่อของช่วงชุดเดียวกับการ์ด (`buildApplicantFunnel` แยกตามกลุ่ม) — ช่องทางรวมกัน = รายชื่อทั้งหมด
 * - ข้อมูลผู้สมัครไม่มีจังหวัดที่อยู่ ⇒ แตกช่องทางเป็นช่องทางย่อย (กลุ่ม/เพจ) แทน ไม่เดาจังหวัด
 * - 🔴 11 ธ.ค. 2569 เจ้าของ "ช่องทางหลักพอกดแล้วกางช่องย่อยลงมา" — กดแถวไหนกางใต้แถวนั้นในตารางเดียว (เดิมเปิดตารางใหม่ด้านล่าง หน้ากระโดด)
 *   ชั้น 2 = ประเภทย่อย (Facebook Ads/Page/Group · JobThai …) · ชั้น 3 = ชื่อกลุ่ม/เพจ (`subChannelTree`)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { fetchHomeDrill } from '@/lib/homeDrillApi';
import { drillDayBars, drillIds, drillMonthBars, type DrillPayload } from '@/lib/homeDrill';
import { formatYmdTh } from '@/lib/dateTh';
import { buStageRows, channelStageRows, sharesOf, shortMonthLabel, subChannelTree, type GroupStageRow } from '@/lib/homeStandard';
import type { FunnelChannel } from '@/lib/homeOverviewFunnel';
import { cn } from '@/lib/utils';
import { HsCard, HsNum, MonthDayBars, ShareBars, type HsColumn } from './HsParts';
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
  /** แถวที่กางอยู่ (ช่องทางหลัก + ช่องทางย่อย) — เปลี่ยนช่วง/BU = พับหมด */
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => setOpen(new Set()), [dataKey]);
  const toggle = (key: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const trees = useMemo(() => {
    if (!apps || !channels) return null;
    return new Map(channels.filter((r) => r.key !== 'all').map((r) => [r.key, subChannelTree(apps, r.key as FunnelChannel)]));
  }, [apps, channels]);
  const columns = stageColumns('ช่องทาง', null, openNames);

  /** แถวเดียวของตาราง — ชั้น 0 ช่องทางหลัก · 1 ช่องทางย่อย · 2 ชื่อกลุ่ม/เพจ · กดชื่อ = กาง/พับ */
  const row = (uid: string, r: GroupStageRow, depth: 0 | 1 | 2, openKey: string | null, isAll = false) => (
    <TableRow key={uid} className={cn(depth > 0 && 'bg-muted/40')} data-testid={`hs-channel-row-${uid}`}>
      {columns.map((c) => (
        <TableCell key={c.key} className={cn(c.num && 'text-right tabular-nums')}>
          {c.key !== 'label' ? (
            c.cell(r)
          ) : isAll ? (
            <span className="font-medium">{r.label}</span>
          ) : openKey ? (
            <Button
              type="button"
              variant="link"
              className={cn('h-auto p-0 text-left', depth === 1 && 'pl-6')}
              aria-expanded={open.has(openKey)}
              onClick={() => toggle(openKey)}
              data-testid={`hs-channel-${uid}`}
            >
              {open.has(openKey) ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
              {r.label}
            </Button>
          ) : (
            <span className={cn('block', depth === 1 && 'pl-12', depth === 2 && 'pl-20 text-muted-foreground')}>{r.label}</span>
          )}
        </TableCell>
      ))}
    </TableRow>
  );

  return (
    <div className="space-y-4" data-testid="hs-pane-channel">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid">{p.kpis.apps}</div>
        <HsCard className="lg:col-span-2" title="รายชื่อเทียบแต่ละ BU" sub={buShare ? `${buShare.total.toLocaleString('th-TH')} รายชื่อ` : undefined} testId="hs-channel-bu">
          <ShareBars
            rows={buShare?.rows ?? null}
            unit="รายชื่อ"
            onOpen={(key) => {
              const r = buRows?.find((x) => x.key === key);
              if (r) openNames(`รายชื่อ ${r.label}`, r.ids);
            }}
          />
        </HsCard>
      </div>
      <HsCard title="รายชื่อ รายเดือน" sub="12 เดือนล่าสุด · วันที่กรอก" testId="hs-channel-trend">
        {drillError ? <p className="text-sm text-muted-foreground">{drillError}</p> : null}
        <MonthDayBars
          months={months}
          daysOf={(m) => (payload ? drillDayBars(payload, 'applied', m).map((b) => ({ key: b.key, label: b.label, value: b.total })) : [])}
          unit="รายชื่อ"
          onDay={(day) => payload && openNames(`รายชื่อ ${formatYmdTh(day)}`, drillIds(payload, 'applied', { day }))}
          resetKey={bu ?? 'all'}
          testId="hs-channel-bars"
        />
      </HsCard>
      <HsCard title="ผลตามช่องทางสมัคร" testId="hs-channel-results">
        {channels === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">กำลังโหลด</p>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((c) => (
                    <TableHead key={c.key} className={cn('whitespace-nowrap', c.num && 'text-right')}>
                      {c.head}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {channels.flatMap((ch) => {
                  if (ch.key === 'all') return [row('all', ch, 0, null, true)];
                  const subs = trees?.get(ch.key) ?? [];
                  const out = [row(ch.key, ch, 0, subs.length ? ch.key : null)];
                  if (!open.has(ch.key)) return out;
                  for (const sub of subs) {
                    const subKey = `${ch.key}|${sub.key}`;
                    out.push(row(subKey, sub, 1, sub.children.length ? subKey : null));
                    if (open.has(subKey)) for (const k of sub.children) out.push(row(`${ch.key}|${k.key}`, k, 2, null));
                  }
                  return out;
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </HsCard>
    </div>
  );
}

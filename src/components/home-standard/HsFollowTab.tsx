/**
 * แท็บ ติดตามผู้สมัคร (หน้าหลักโฉมเดโม · เจ้าของ 8 ธ.ค. 2569) — ช่องที่เดโมเขียน "รอเชื่อมประวัติ" ต่อข้อมูลจริงทั้งหมด:
 * - ใครโทรคัดกรอง = แถวขั้น "กรอกมา" ของเส้นผู้สมัครเดิม + ตารางรายเจ้าหน้าที่ (`/api/recruit-overview` staff)
 * - การส่ง AI คัดกรอง · หลัง AI แจ้งสนใจ · ผลนัดหมาย = ตัวตัดสินแผงสรรหา (`prescreenItemOf` · `afterPrescreenItemOf` · `appointmentItemOf`)
 *   + เหตุไม่โทร/คนเก็บจากฐาน (`/api/home-ai-share?proportion=1` apps) — ตัวเดียวกับแท็บแนวโน้มการโทร
 * - รับชื่อแล้วโทรทันไหม = เวลาที่ AI ได้คำตอบว่าสนใจ → เวลาที่เจ้าหน้าที่ลงมือครั้งแรก (`callWithin24h`)
 * ก้อนเดิมของ v5 (ผู้สมัครถึงวันนัด · ติดตามก่อนเริ่มงาน/ส่งคนแทน · AI และคนโทร · แนวโน้มการโทร) อยู่ในแท็บนี้ครบ
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { fetchHomeProportion } from '@/lib/homeAiShareApi';
import { afterPrescreenItemOf, appointmentItemOf, prescreenItemOf, type ProportionAppFlag } from '@/lib/homeProportion';
import { buStageRows, callWithin24h, ladderOf, type GroupStageRow, type IdRow, type LadderStep } from '@/lib/homeStandard';
import { friendlyErrorText } from '@/lib/friendlyError';
import { HsCard, HsNum, hsNum, PagedTable } from './HsParts';
import { stageColumns } from './HsChannelsTab';
import type { HomeStandardProps } from './HomeStandardView';

function Ladder({ steps, total, unit, title, openNames, testId }: { steps: LadderStep[] | null; total: number | null; unit: string; title: string; openNames: HomeStandardProps['openNames']; testId: string }) {
  return (
    <div className="space-y-3" data-testid={testId}>
      {steps === null ? (
        <p className="text-sm text-muted-foreground">กำลังโหลด</p>
      ) : steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">0 {unit}</p>
      ) : (
        steps.map((s) => (
          <div key={s.step} className="space-y-1">
            <p className="flex justify-between text-sm font-medium">
              <span>{s.title}</span>
              <span className="tabular-nums">
                {hsNum(s.value)} <span className="text-xs font-normal text-muted-foreground">{total ? `${Math.round((s.value / total) * 100)}%` : ''}</span>
              </span>
            </p>
            <ul className="space-y-0.5 border-l border-border pl-3 text-sm">
              {s.parts.map((x) => (
                <li key={x.key} className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">{x.label}</span>
                  <HsNum value={x.value} onOpen={() => openNames(`${title} · ${x.label}`, x.ids)} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

function IdRows({ rows, title, openNames, testId }: { rows: IdRow[] | null; title: string; openNames: HomeStandardProps['openNames']; testId: string }) {
  if (rows === null) return <p className="text-sm text-muted-foreground">กำลังโหลด</p>;
  return (
    <ul className="divide-y divide-border text-sm" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.key} className="flex items-center justify-between gap-2 py-2">
          <span>{r.label}</span>
          <HsNum value={r.value} onOpen={() => openNames(`${title} · ${r.label}`, r.ids)} testId={`${testId}-${r.key}`} />
        </li>
      ))}
    </ul>
  );
}

export default function HsFollowTab(p: HomeStandardProps) {
  const { apps, funnel, staff, win, bu, dataKey, openJobIds, openNames } = p;
  const [view, setView] = useState<'summary' | 'trend'>('summary');

  // เหตุไม่โทร + คนเก็บชื่อ (ฐาน) — ไม่มี = ตัวตัดสินขึ้น "ยังไม่รู้เหตุ" ไม่เดา
  const [flags, setFlags] = useState<{ key: string; list: ProportionAppFlag[] } | null>(null);
  const [flagError, setFlagError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setFlagError(null);
    fetchHomeProportion({ ...win, bu })
      .then((d) => alive && setFlags({ key: dataKey, list: d.apps ?? [] }))
      .catch((e: unknown) => alive && setFlagError(friendlyErrorText(e, 'โหลดเหตุไม่โทรไม่ขึ้น')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataKey มาจาก range/bu ชุดเดียวกัน
  }, [dataKey]);
  const flagOf = useMemo(() => (flags?.key === dataKey ? new Map(flags.list.map((f) => [f.id, f])) : null), [flags, dataKey]);

  const buRows = useMemo(() => (apps ? buStageRows(apps) : null), [apps]);
  const totalRow = useMemo<GroupStageRow | null>(
    () =>
      buRows
        ? buRows.reduce(
            (t, r) => ({ ...t, applied: t.applied + r.applied, ai: t.ai + r.ai, interested: t.interested + r.interested, staff: t.staff + r.staff, booked: t.booked + r.booked, showed: t.showed + r.showed, ids: [...t.ids, ...r.ids] }),
            { key: 'all', label: bu ?? 'ทุก BU', applied: 0, ai: 0, interested: 0, staff: 0, booked: 0, showed: 0, ids: [] as string[] },
          )
        : null,
    [buRows, bu],
  );
  const ready = apps && flagOf;
  const prescreen = useMemo(() => (ready ? ladderOf(apps, (a) => prescreenItemOf(a, a.id ? flagOf.get(a.id) : undefined, openJobIds)) : null), [ready, apps, flagOf, openJobIds]);
  const after = useMemo(() => (ready ? ladderOf(apps, (a) => afterPrescreenItemOf(a, a.id ? flagOf.get(a.id) : undefined)) : null), [ready, apps, flagOf]);
  const appts = useMemo(() => (apps ? ladderOf(apps, (a) => appointmentItemOf(a, Date.now())) : null), [apps]);
  const within = useMemo(() => (apps ? callWithin24h(apps, Date.now()) : null), [apps]);
  const callers = funnel?.[0]?.rows ?? null;
  const staffRows = useMemo(() => (staff ?? []).filter((x) => x.claimed + x.called > 0).sort((a, b) => b.called - a.called), [staff]);

  return (
    <div className="space-y-4" data-testid="hs-pane-follow">
      <ToggleGroup type="single" value={view} onValueChange={(v) => v && setView(v as 'summary' | 'trend')} variant="outline" className="justify-start">
        <ToggleGroupItem value="summary" data-testid="hs-follow-summary">
          สรุป
        </ToggleGroupItem>
        <ToggleGroupItem value="trend" data-testid="hs-follow-trend">
          แนวโน้มการโทร
        </ToggleGroupItem>
      </ToggleGroup>

      {view === 'trend' ? (
        p.proportion()
      ) : (
        <>
          {/* grid 3 คอลัมน์เดียวกับทั้งหน้า — การ์ดสรุป 2 ใบซ้อนกันใน 1 คอลัมน์ · ผลโทรติดตามกว้าง 2 คอลัมน์ */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="grid gap-4">
              {p.kpis.follow}
              {p.kpis.replace}
            </div>
            {p.blocks.follow}
          </div>

          <HsCard title="ผลแยก BU" sub={totalRow ? `${hsNum(totalRow.applied)} รายชื่อ` : undefined} testId="hs-follow-bu">
            <PagedTable rows={totalRow && buRows ? [totalRow, ...buRows] : null} rowKey={(r) => r.key} resetKey={dataKey} columns={stageColumns('BU', null, openNames)} />
          </HsCard>

          {p.blocks.funnel}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <HsCard title="ใครโทรคัดกรอง" sub={funnel ? `${hsNum(funnel[0].value)} รายชื่อ` : undefined} testId="hs-follow-callers">
              <IdRows rows={callers} title="ใครโทรคัดกรอง" openNames={openNames} testId="hs-follow-callers-rows" />
            </HsCard>
            <HsCard title="การส่ง AI คัดกรอง" sub={prescreen ? `${hsNum(prescreen.total)} รายชื่อ` : undefined} testId="hs-follow-prescreen">
              {flagError ? <p className="text-sm text-muted-foreground">{flagError}</p> : null}
              <Ladder steps={prescreen?.steps ?? null} total={prescreen?.total ?? null} unit="รายชื่อ" title="การส่ง AI คัดกรอง" openNames={openNames} testId="hs-follow-prescreen-ladder" />
            </HsCard>
            <HsCard title="หลัง AI แจ้งสนใจ" sub={after ? `${hsNum(after.total)} คน` : undefined} testId="hs-follow-after">
              <Ladder steps={after?.steps ?? null} total={after?.total ?? null} unit="คน" title="หลัง AI แจ้งสนใจ" openNames={openNames} testId="hs-follow-after-ladder" />
            </HsCard>
            <HsCard title="AI ว่าสนใจ แล้วคนโทรต่อทันไหม" sub={within ? `${hsNum(within.total)} คน` : undefined} testId="hs-follow-24h">
              <IdRows rows={within?.rows ?? null} title="โทรต่อทันไหม" openNames={openNames} testId="hs-follow-24h-rows" />
            </HsCard>
            <HsCard title="ผลนัดหมาย" sub={appts ? `${hsNum(appts.total)} คน · AI ว่าสนใจ แล้วคนโทรติดต่อได้` : undefined} testId="hs-follow-appt">
              <Ladder steps={appts?.steps ?? null} total={appts?.total ?? null} unit="คน" title="ผลนัดหมาย" openNames={openNames} testId="hs-follow-appt-ladder" />
            </HsCard>
            {p.blocks.callers}
          </div>

          {staffRows.length ? (
            <HsCard title="เจ้าหน้าที่โทรคัดกรอง" sub={`${hsNum(staffRows.length)} คน`} testId="hs-follow-staff">
              <PagedTable
                rows={staffRows}
                rowKey={(r) => r.name}
                resetKey={dataKey}
                columns={[
                  { key: 'name', head: 'เจ้าหน้าที่', cell: (r) => r.name },
                  { key: 'claimed', head: 'เก็บ', num: true, cell: (r) => hsNum(r.claimed) },
                  { key: 'called', head: 'โทร', num: true, cell: (r) => hsNum(r.called) },
                  { key: 'reached', head: 'ติดต่อได้', num: true, cell: (r) => hsNum(r.reached) },
                  { key: 'appointed', head: 'นัดได้', num: true, cell: (r) => hsNum(r.appointed) },
                ]}
              />
            </HsCard>
          ) : null}
        </>
      )}
    </div>
  );
}

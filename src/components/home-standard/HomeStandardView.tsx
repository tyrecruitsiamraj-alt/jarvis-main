/**
 * ═══ หน้าหลักโฉมเดโม (เจ้าของ 8 ธ.ค. 2569 · ค่าเริ่มของหน้าหลัก · ทางถอย `?home=v5`) ═══
 * > "ช่วยแก้เฉพาะหน้าหลักใน Jarvis ตามเดโมที่แนบ … ข้อมูล กราฟ และฟังก์ชันเดิมต้องอยู่ครบ ห้ามหาย ให้ครบทั้ง 5 ส่วน:
 * >  ใบขอ การสั่งงาน ช่องทางผู้สมัคร ติดตามผู้สมัคร และพื้นที่ที่ขาดคน" · "ไล่สีแบบ Gradient สี Burgundy–Mauve Gradient"
 * โครง: หัว (ปฏิทิน · BU) → การ์ดไล่สี (รายชื่อ · AI โทรแล้ว) + งานที่ต้องตาม + ช่องทาง + ทางลัด → 5 แท็บ
 * ข้อมูล/แผง/ป๊อปทั้งหมดมาจาก `HomeOverviewPage` (state ชุดเดียวกับโฉม v5) — ไฟล์นี้วางหน้าตา + โหลดก้อนเฉพาะแท็บ
 * แท็บอยู่ในลิงก์ (`?tab=`) · เปลี่ยนช่วง/BU = ทุกแท็บโหลดใหม่ · ตารางกลับหน้า 1
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HOME_MAUVE } from '@/lib/designTokens';
import { METRICS } from '@/lib/metricDictionary';
import { requestPathOfJobId } from '@/lib/jobNavigation';
import type { FunnelStep } from '@/lib/homeOverviewFunnel';
import { channelStageRows, followUpTodoRows, isShortRequest, sharesOf, type TodoRow } from '@/lib/homeStandard';
import type { RecruitAppFact, RecruitBacklog, RecruitStaffRow } from '@/lib/recruitOverviewTypes';
import { fetchTodoPeople, type TodoBucket } from '@/lib/recruitOverviewApi';
import { fetchAftercarePeople } from '@/lib/aftercareApi';
import { AFTERCARE_TOPIC } from '@/lib/aftercareRounds';
import { listFollowEntries } from '@/lib/followApi';
import { aftercareOverduePeople, buildAftercareRealPlans } from '@/lib/aftercarePlanning';
import { normalizeTrendBu, trendBuFromSiteCode } from '@/lib/trends/bu';
import type { AiShareWindow } from '@/lib/homeAiShare';
import type { StuckRequest } from '@/lib/recruitStuck';
import { fetchRecruitStuck } from '@/lib/recruitStuckApi';
import { friendlyErrorText } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import { HsNum, hsNum, PagedTable } from './HsParts';
import { HsAreaTab, HsRequestsTab, REQ_COLUMNS } from './HsRequestsTab';
import HsOrdersTab from './HsOrdersTab';
import HsChannelsTab from './HsChannelsTab';
import HsFollowTab from './HsFollowTab';


export const HS_TABS = [
  { key: 'req', label: 'ใบขอ' },
  { key: 'order', label: 'การสั่งงาน' },
  { key: 'channel', label: 'ช่องทางผู้สมัคร' },
  { key: 'follow', label: 'ติดตามผู้สมัคร' },
  { key: 'area', label: 'พื้นที่ที่ขาดคน' },
] as const;
export type HsTabKey = (typeof HS_TABS)[number]['key'];
const isTab = (v: string | null): v is HsTabKey => HS_TABS.some((t) => t.key === v);

/** ส่วนที่หน้าหลักส่งมา — การ์ด/ก้อนเดิมของ v5 (ตัวเปิดแผงเดิม) + ข้อมูลชุดเดียวกับเลขบนการ์ด */
export type HomeStandardProps = {
  header: React.ReactNode;
  status: React.ReactNode;
  overlays: React.ReactNode;
  style?: React.CSSProperties;
  win: AiShareWindow;
  range: { from: string; to: string };
  bu: string | null;
  today: string;
  dataKey: string;
  apps: RecruitAppFact[] | null;
  funnel: FunnelStep[] | null;
  staff: RecruitStaffRow[] | null;
  openJobIds: ReadonlySet<string> | null;
  openNames: (title: string, ids: readonly string[]) => void;
  /** งานค้างทั้งหมดถึงวันนี้ (ภาพรวม `toBacklog`) — "งานที่ต้องตาม" · null = ยังโหลด */
  backlog: RecruitBacklog | null;
  openStep: (s: FunnelStep) => void;
  kpis: { money: React.ReactNode; remain: React.ReactNode; apps: React.ReactNode; follow: React.ReactNode; replace: React.ReactNode };
  blocks: { ledger: React.ReactNode; release: React.ReactNode; funnel: React.ReactNode; follow: React.ReactNode; callers: React.ReactNode };
  /** ค่าปรับที่ลูกค้าหักจริง (ใบรับเงินในช่วง) · null = ยังโหลด */
  fines: { total: number; receipts: number } | null;
  onOpenMoney?: () => void;
  proportion: () => React.ReactNode;
};

export default function HomeStandardView(p: HomeStandardProps) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const [tab, setTabState] = useState<HsTabKey>(isTab(tabParam) ? tabParam : 'req');
  const setTab = (t: HsTabKey) => {
    setTabState(t);
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (t === 'req') n.delete('tab');
        else n.set('tab', t);
        return n;
      },
      { replace: true },
    );
  };

  // ── ใบขอรายใบ (แท็บใบขอ + พื้นที่) — ตัวเดียวกับภาพรวม "ติดตรงไหน" ──
  const needStuck = tab === 'req' || tab === 'area' || tab === 'order';
  const [stuck, setStuck] = useState<{ key: string; rows: StuckRequest[] } | null>(null);
  const [stuckError, setStuckError] = useState<string | null>(null);
  useEffect(() => {
    if (!needStuck || stuck?.key === p.dataKey) return;
    let alive = true;
    setStuckError(null);
    fetchRecruitStuck(p.bu, p.range)
      .then((d) => alive && setStuck({ key: p.dataKey, rows: d.requests ?? [] }))
      .catch((e: unknown) => alive && setStuckError(friendlyErrorText(e, 'โหลดรายการใบขอไม่ขึ้น')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataKey มาจาก range/bu ชุดเดียวกัน
  }, [needStuck, p.dataKey]);
  const stuckRows = stuck?.key === p.dataKey ? stuck.rows : null;

  // ── ป๊อปรายการใบขอ (กดเลขในแท็บใบขอ/พื้นที่) ──
  const [reqSheet, setReqSheet] = useState<{ title: string; rows: StuckRequest[] } | null>(null);
  useEffect(() => setReqSheet(null), [p.dataKey]);
  const openRequests = (title: string, rows: StuckRequest[]) => setReqSheet({ title, rows });
  const openRequest = (jobId: string) => navigate(requestPathOfJobId(jobId));

  // ── บนสุด ──
  const applied = p.funnel?.[0] ?? null;
  const ai = p.funnel?.[1] ?? null;
  const aiPct = applied && ai && applied.value > 0 ? Math.round((ai.value / applied.value) * 100) : null;
  // ── งานที่ต้องตาม = ค้างทั้งหมดถึงวันนี้ (QA 12 ธ.ค. 2569 ข้อ 19–20, 23) ──
  const [aftercare, setAftercare] = useState<{ key: string; n: number | null } | null>(null);
  useEffect(() => {
    let alive = true;
    const want = normalizeTrendBu(p.bu);
    Promise.all([fetchAftercarePeople(false), listFollowEntries({ topic: AFTERCARE_TOPIC })])
      .then(([people, calls]) => {
        const now = new Date();
        const inBu = want ? people.items.filter((x) => trendBuFromSiteCode(x.site_code) === want) : people.items;
        const plans = buildAftercareRealPlans(calls.filter((c) => c.topic === AFTERCARE_TOPIC), now);
        if (alive) setAftercare({ key: p.dataKey, n: aftercareOverduePeople(inBu, plans, now).length });
      })
      .catch(() => alive && setAftercare({ key: p.dataKey, n: null }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataKey มาจาก range/bu ชุดเดียวกัน
  }, [p.dataKey]);
  const todo = useMemo(
    () => followUpTodoRows(p.backlog, aftercare?.key === p.dataKey ? aftercare.n : null),
    [p.backlog, aftercare, p.dataKey],
  );
  const TODO_BUCKET: Record<Exclude<TodoRow['key'], 'aftercareOverdue'>, TodoBucket> = {
    heldNoCall: 'waiting_held',
    noHolder: 'waiting_free',
    apptNoResult: 'overdue_now',
  };
  const openTodo = (r: TodoRow) => {
    if (r.key === 'aftercareOverdue') return navigate('/aftercare');
    void fetchTodoPeople(TODO_BUCKET[r.key], p.bu)
      .then((items) => p.openNames(r.label, items.map((x) => x.id)))
      .catch(() => p.openNames(r.label, []));
  };
  const topChannels = useMemo(() => {
    if (!p.apps) return null;
    const rows = channelStageRows(p.apps);
    return { ...sharesOf(rows.map((r) => ({ key: r.key, value: r.applied }))), ids: new Map(rows.map((r) => [r.key, r.ids])) };
  }, [p.apps]);
  const shortCount = stuckRows ? stuckRows.filter(isShortRequest).length : null;

  return (
    <div className="-mx-4 -my-4 min-h-screen bg-background px-4 py-6 text-foreground sm:-mx-6 sm:px-6 sm:py-8" style={p.style} data-testid="home-v6">
      <div className="mx-auto max-w-7xl space-y-6">
        {p.header}
        {p.status}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* การ์ดไล่สี — รายชื่อในช่วง + AI โทรแล้ว (ขั้น 1–2 ของเส้นผู้สมัครเดิม) */}
          <Button
            type="button"
            variant="ghost"
            disabled={!applied}
            onClick={() => applied && p.openStep(applied)}
            className={cn('h-auto min-w-0 flex-col items-stretch justify-between gap-5 whitespace-normal rounded-2xl p-6 text-left font-normal hover:opacity-95 disabled:opacity-100 lg:col-span-2', HOME_MAUVE.hero)}
            data-testid="hs-hero"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-lg font-medium">รายชื่อในช่วงนี้</span>
              <span className={cn('rounded-full border px-3 py-1 text-xs', HOME_MAUVE.heroBorder, HOME_MAUVE.heroSub)}>{p.bu ?? 'ทุก BU'}</span>
            </span>
            <span className="text-6xl font-medium leading-none tabular-nums">
              {hsNum(applied?.value)} <span className={cn('text-base font-normal', HOME_MAUVE.heroSub)}>รายชื่อ</span>
            </span>
            <span className="space-y-2">
              <span className="flex items-center justify-between gap-2 text-sm">
                <span title={METRICS['home.hero_ai_called'].what}>
                  {METRICS['home.hero_ai_called'].label} {hsNum(ai?.value)} {METRICS['home.hero_ai_called'].unit}
                </span>
                <span className="tabular-nums">{aiPct == null ? '—' : `${aiPct}%`}</span>
              </span>
              <span className={cn('block h-1.5 overflow-hidden rounded-full', HOME_MAUVE.heroTrack)}>
                <span className={cn('block h-full rounded-full', HOME_MAUVE.heroFill)} style={{ width: `${aiPct ?? 0}%` }} />
              </span>
            </span>
          </Button>

          <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-5" data-testid="hs-todo">
            <h2 className="text-base font-medium">งานที่ต้องตาม</h2>
            <ul className="divide-y divide-border text-sm">
              {todo.map((r) => (
                <li key={r.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span>{r.label}</span>
                  <HsNum value={r.value} onOpen={() => openTodo(r)} className="text-lg" testId={`hs-todo-${r.key}`} />
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-5 lg:col-span-2" data-testid="hs-channels">
            <h2 className="text-base font-medium">ช่องทางที่ได้รายชื่อ</h2>
            {topChannels === null ? (
              <p className="text-sm text-muted-foreground">กำลังโหลด</p>
            ) : (
              <ul className="space-y-2">
                {topChannels.rows.map((r) => (
                  <li key={r.key} className="grid grid-cols-[6rem_1fr_auto] items-center gap-3 text-sm">
                    <span>{r.label}</span>
                    <span className={cn('block h-2 overflow-hidden rounded-full', HOME_MAUVE.track)}>
                      <span className={cn('block h-full rounded-full', HOME_MAUVE.bar)} style={{ width: `${r.pct}%` }} />
                    </span>
                    <span className="w-24 text-right">
                      <HsNum value={r.value} onOpen={() => p.openNames(`รายชื่อช่องทาง ${r.label}`, topChannels.ids.get(r.key) ?? [])} />{' '}
                      <span className="text-xs text-muted-foreground">{r.pct}%</span>
                    </span>
                  </li>
                ))}
                {topChannels.rows.length === 0 ? <li className="text-sm text-muted-foreground">0 รายชื่อ</li> : null}
              </ul>
            )}
          </section>
          <section className="min-w-0 space-y-2 rounded-2xl border border-border bg-muted/50 p-5" data-testid="hs-shortcuts">
            <h2 className="text-base font-medium">ดูงานรายใบขอ</h2>
            {(
              [
                ['area', 'พื้นที่ที่ยังขาดคน'],
                ['order', 'การสั่งงาน Autopost'],
                ['req', 'รายการใบขอที่ยังขาดคน'],
              ] as const
            ).map(([key, label]) => (
              <Button key={key} type="button" variant="ghost" className="w-full justify-between" onClick={() => setTab(key)} data-testid={`hs-go-${key}`}>
                {label}
                <ArrowUpRight aria-hidden />
              </Button>
            ))}
          </section>
        </div>

        <Tabs value={tab} onValueChange={(v) => isTab(v) && setTab(v)}>
          <TabsList variant="line" aria-label="เลือกเรื่อง" className="w-full justify-start overflow-x-auto overflow-y-hidden">
            {HS_TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} data-testid={`hs-tab-${t.key}`}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="req" className="mt-6">
            <HsRequestsTab {...p} stuck={stuckRows} stuckError={stuckError} shortCount={shortCount} openRequests={openRequests} openRequest={openRequest} />
          </TabsContent>
          <TabsContent value="order" className="mt-6">
            {tab === 'order' ? <HsOrdersTab range={p.range} bu={p.bu} dataKey={p.dataKey} stuck={stuckRows} /> : null}
          </TabsContent>
          <TabsContent value="channel" className="mt-6">
            {tab === 'channel' ? <HsChannelsTab {...p} /> : null}
          </TabsContent>
          <TabsContent value="follow" className="mt-6">
            {tab === 'follow' ? <HsFollowTab {...p} /> : null}
          </TabsContent>
          <TabsContent value="area" className="mt-6">
            <HsAreaTab {...p} stuck={stuckRows} stuckError={stuckError} openRequests={openRequests} />
          </TabsContent>
        </Tabs>
      </div>

      <Sheet open={reqSheet !== null} onOpenChange={(o) => !o && setReqSheet(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl" style={p.style}>
          <SheetHeader>
            <SheetTitle>{reqSheet?.title}</SheetTitle>
            <SheetDescription>
              {hsNum(reqSheet?.rows.length)} ใบ · เหลือหา {hsNum(reqSheet ? reqSheet.rows.reduce((n, r) => n + (Number(r.remaining) || 0), 0) : null)} อัตรา
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4">
            <PagedTable rows={reqSheet?.rows ?? []} columns={REQ_COLUMNS(openRequest)} rowKey={(r, i) => r.jobId ?? `${r.requestNo}-${i}`} resetKey={reqSheet?.title} testId="hs-req-sheet" />
          </div>
        </SheetContent>
      </Sheet>
      {p.overlays}
    </div>
  );
}


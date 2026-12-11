/**
 * ═══ หน้าทีม Online (29 ก.ย. 2569) — ตามภาพต้นแบบของเจ้าของ · แผน `docs/plan-team-online-2569-09-29.md` ═══
 *
 * รอบ 1: *"หน้าหลัก ฉันจะเริ่มแก้ใหม่ … อันนี้ฉันจะเริ่มจากทีม Online"* → ทำตามภาพด้วยข้อมูลจริง หลังสวิตช์
 * รอบ 2 (เจ้าของเปิดดูแล้วสั่งต่อ): ช่วงเวลาเป็นปฏิทิน · เทียบ BU เป็นแท่งตามช่วงย่อย + เส้นแนวโน้ม ·
 * ติดตรงไหนต่อ BU · งานที่ต้องทำต่อของคนเปิด — *"user ต้องรู้ว่าต้องทำอะไรต่อ ผู้บริหารรู้เลยว่าอ้อทีมนี้ยังไม่ใช้
 * อ้อใช้แล้วติดตรงนี้ อ้อคนใช้ลดลง"*
 *
 * - ช่วงเวลา = แถบเดียวกับแท็บ Dashboard (`useTrendWindow` + `TrendToolbar` · เก็บในหน้า ไม่ผูก URL แบบเดียวกัน)
 * - ตัวกรอง BU ชุดเดียวของทั้งหน้า (`?bu=`) — ยกเว้นการ์ดคนใช้งาน (ทุก BU) กับกราฟ/แผงเทียบ BU (แสดงทุก BU เสมอ)
 * - ตัวเลขทั้งหมดมาจาก `/api/team-online` · งานที่ต้องทำต่อ = ถังเดียวกับหน้าหลัก (`buildNextTasks`) + งานของทีม Online
 * - 🔴 11 ธ.ค. 2569 ย้ายเป็นแท็บ "ทีม Online" ในหน้าหลัก (เจ้าของ "เอาไว้หน้าหลักเป็นอีกแท็บจ่อจากพื้นที่ขาดคน")
 *   ช่วงวันที่ + BU มาจากหัวหน้าหลักชุดเดียว ⇒ ถอดตัวกรองช่วง/BU ของหน้านี้ออก · `?home=online` เลิกใช้
 * รอบ 4 (*"กดไปไม่มีไรเลย"* · *"มีรายชื่อมา มาจากไหน มาแล้วยังไง แล้วใบที่ยังไม่มาเยอะแค่ไหน นานแค่ไหน"*):
 * การ์ดที่ 6 ผู้สมัครใหม่ · งานที่ต้องทำนับจากเลนกล่องงาน/ถังรายชื่อ (`teamOnlineTasks.ts`) · เจ้าหน้าที่เห็นงานของตัวเองก่อน
 * รอบ 5 (29 ก.ย. 2569 ค่ำ): ตัวกรองช่วงเวลาก้อนเดียว (`TeamTimeFilter` · ค่าตั้งต้น 7 วัน) · **การ์ดทำตัวเป็นแท็บ**
 * (เจ้าของ Choice "ส่วนล่างของหน้าเปลี่ยนตามการ์ด" — แผงด้านขวาของรอบ 4 ถอดแล้ว) → `TeamCardView`:
 * กราฟแท่งทุก BU + โดนัท (จี้แล้วบอกรายละเอียด) + รายละเอียดของเรื่องนั้น · เจ้าหน้าที่: ยังไม่เลือกการ์ด = ไม่มีส่วนวิเคราะห์ (กดเอง)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Link2, PhoneCall, Target, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import HomeStuckList from '@/components/home-v3/HomeStuckList';
import TeamKpiCard from '@/components/team-online/TeamKpiCard';
import { TeamCardView, type TeamViewKey } from '@/components/team-online/TeamViews';
import { useHomeCallDialogs } from '@/components/home/useHomeCallDialogs';
import { useAuth } from '@/contexts/AuthContext';
import { callBoxCount, fetchFlowSummary, type FlowSummary } from '@/lib/flowSummaryApi';
import { fetchOfficeFloor, type OfficeFloorResponse } from '@/lib/officeFloorApi';
import { buildNextTasks, type NextTask } from '@/lib/nextTask';
import { fetchTeamOnline } from '@/lib/teamOnlineApi';
import { onlineTasks } from '@/lib/teamOnlineTasks';
import {
  countPill,
  fmtPct,
  ratePill,
  ratio,
  successRate,
  teamWatchItems,
  teamWindowText,
  type DeltaPill,
  type TeamCount,
  type TeamCoverage,
  type TeamOnlineResponse,
} from '@/lib/teamOnline';
import { trendBuLabel } from '@/lib/trends/bu';
import type { TrendGrain } from '@/lib/trends/timeBuckets';
import { DASH, TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const NUM = new Intl.NumberFormat('th-TH');
const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
const DATE = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });
/** ช่วงตั้งต้นของหน้านี้ — เจ้าของสั่ง 29 ก.ย. 2569 *"ค่า Default ย้อนหลัง 7 วัน"* (งวดอื่นใช้ของแท็บ Dashboard) */
/** งวดของกราฟตามความยาวช่วงที่หน้าหลักเลือก — ≤ 31 วัน รายวัน · ≤ 26 สัปดาห์ รายสัปดาห์ · ยาวกว่านั้นรายเดือน */
export function teamGrainOf(from: string, to: string): TrendGrain {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  return days <= 31 ? 'day' : days <= 182 ? 'week' : 'month';
}

const n = (v: number | null | undefined) => (v === null || v === undefined ? '—' : NUM.format(v));
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const ymdText = (ymd: string) => DATE.format(new Date(`${ymd}T12:00:00+07:00`));

/** อายุของสำเนา ERP — ภาษาเดียวกับก้อนผลงานหน้าหลักโฉม 3 ก้อน */
function ageText(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return 'เมื่อสักครู่';
  if (m < 60) return `${NUM.format(m)} นาทีก่อน`;
  return `${NUM.format(Math.round(m / 60))} ชั่วโมงก่อน`;
}

type CardBits = {
  value: string;
  sub: string;
  pill: DeltaPill | null;
  foot: string | null;
  flags: string[];
};

const NO_PREV = 'ช่วงก่อนยังไม่มีข้อมูล';

/** ธงความครอบคลุม — ข้อมูลเริ่มกลางช่วง ต้องบอก (ห้ามให้อ่านเป็น "เพิ่มขึ้น") */
function coverageFlags(cov: TeamCoverage): string[] {
  if (!cov.since) return [];
  if (cov.cur === 'partial') return [`ข้อมูลเริ่ม ${ymdText(cov.since)}`];
  if (cov.prev === 'partial') return [`ช่วงก่อนมีข้อมูลตั้งแต่ ${ymdText(cov.since)}`];
  return [];
}

/**
 * ช่วงก่อน/ช่วงนี้มีข้อมูลไม่ครบ (ระบบเพิ่งเริ่มเก็บกลางช่วง) = บอกตัวเลขได้ แต่ห้ามลงสีดี/เสีย
 * (วัดจริง 29 ก.ย.: การ์ด Lumos ขึ้น "เพิ่ม 1,400%" สีเขียว ทั้งที่ช่วงก่อนเก็บได้แค่ครึ่งเดียว)
 */
const partial = (cov: TeamCoverage) => cov.prev === 'partial' || cov.cur === 'partial';

function countBits(
  c: TeamCount | null | undefined,
  cov: TeamCoverage | undefined,
  unit: string,
  compareText: string,
  upIsGood: boolean | null,
  foot?: string,
): CardBits {
  if (!c || !cov) return { value: '—', sub: compareText, pill: null, foot: null, flags: [] };
  const noPrev = cov.prev === 'none';
  return {
    value: n(c.cur),
    sub: noPrev ? NO_PREV : compareText,
    pill: noPrev ? null : countPill(c.cur, c.prev, upIsGood, partial(cov)),
    foot: [foot, noPrev ? null : `ช่วงก่อน ${n(c.prev)} ${unit}`].filter(Boolean).join(' · ') || null,
    flags: coverageFlags(cov),
  };
}

function rateBits(cur: number | null, prev: number | null, cov: TeamCoverage | undefined, compareText: string, foot: string): CardBits {
  if (!cov) return { value: '—', sub: compareText, pill: null, foot: null, flags: [] };
  const noPrev = cov.prev === 'none';
  return {
    value: fmtPct(cur),
    sub: noPrev ? NO_PREV : compareText,
    // ช่วงนี้ยังไม่มีฐาน = ไม่มีอะไรให้เทียบ — ท้ายการ์ดบอก "0 / 0" อยู่แล้ว
    pill: noPrev || cur === null ? null : ratePill(cur, prev, true, partial(cov)),
    foot: [foot, noPrev || prev === null ? null : `ช่วงก่อน ${fmtPct(prev)}`].filter(Boolean).join(' · '),
    flags: coverageFlags(cov),
  };
}

const TONE_RANK: Record<NextTask['tone'], number> = { danger: 0, warn: 1, info: 2 };

/** แท็บ "ทีม Online" ของหน้าหลัก — ช่วงวันที่ + BU มาจากหัวหน้าหลัก (null = ทุก BU ในสิทธิ์) */
const TeamOnlinePage: React.FC<{ from: string; to: string; bu: string | null }> = ({ from, to, bu: wanted }) => {
  const { user } = useAuth();
  const win = useMemo(() => ({ range: { from, to }, grain: teamGrainOf(from, to), compare: 'previous' as const }), [from, to]);
  const [rev, setRev] = useState(0);

  const [data, setData] = useState<TeamOnlineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchTeamOnline({ from: win.range.from, to: win.range.to, grain: win.grain, compare: win.compare, bu: wanted })
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => alive && setError(errText(e, 'โหลดหน้าทีม Online ไม่สำเร็จ')))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [win.range.from, win.range.to, win.grain, win.compare, wanted, rev]);

  /** BU ที่ใช้จริง — ผู้ใช้ที่ถูกล็อกแผนก เซิร์ฟเวอร์บังคับให้ ⇒ เส้นอื่นรอให้รู้ก่อนค่อยโหลด */
  const effectiveBu: string | null | undefined = data ? data.bu : error ? wanted : undefined;

  /** คิวโทรที่รอผล + ถังงานค้างของหน้าหลัก — เส้นเดิม + bu (นิยามเดิมทุกตัว) */
  const [flow, setFlow] = useState<FlowSummary | null>(null);
  const [office, setOffice] = useState<OfficeFloorResponse | null>(null);
  const [flowRev, setFlowRev] = useState(0);
  useEffect(() => {
    if (effectiveBu === undefined) return;
    let alive = true;
    fetchFlowSummary(effectiveBu)
      .then((d) => alive && setFlow(d))
      .catch(() => alive && setFlow(null));
    return () => {
      alive = false;
    };
  }, [effectiveBu, rev, flowRev]);
  useEffect(() => {
    if (effectiveBu === undefined) return;
    let alive = true;
    fetchOfficeFloor(effectiveBu)
      .then((d) => alive && setOffice(d))
      .catch(() => alive && setOffice(null));
    return () => {
      alive = false;
    };
  }, [effectiveBu, rev]);
  const dialogs = useHomeCallDialogs({ flow, reloadFlow: () => setFlowRev((x) => x + 1) });
  const queueWaiting = flow ? flow.lumos.waiting_call + flow.lumos.delivered_waiting : null;

  const tasks = useMemo(() => {
    const home = buildNextTasks({
      followPastDue: office ? office.counts.follow.pastDue : null,
      applicantsUntouched: office ? office.counts.intake.untouched : null,
      claimedIdle: office ? office.counts.intake.claimedIdle : null,
      callsStale: flow ? flow.lumos.stale_delivered : null,
      needsHuman: flow ? callBoxCount(flow, 'needs_human') : null,
    });
    return [...home, ...onlineTasks(data)].sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]);
  }, [office, flow, data]);

  const w = data?.window ?? null;
  const buText = effectiveBu ? trendBuLabel(effectiveBu) : 'ทุก BU';
  const watch = useMemo(() => (data ? teamWatchItems(data) : []), [data]);

  const compareText = w?.compare === 'lastYear' ? 'เทียบปีก่อน' : 'เทียบช่วงก่อน';
  const accounts = data?.users?.accounts.cur ?? 0;
  const users = countBits(
    data?.users?.total,
    data?.users?.coverage,
    'คน',
    compareText,
    true,
    data?.users ? `${fmtPct(ratio(data.users.total.cur, accounts))} ของ ${n(accounts)} บัญชี` : undefined,
  );
  const positions = countBits(
    data?.requests?.positions,
    data?.requests?.coverage,
    'อัตรา',
    compareText,
    null,
    data?.requests ? `${n(data.requests.requests.cur)} ใบ` : undefined,
  );
  if (data?.requests?.stale) positions.flags.push(`ข้อมูลใบขอจาก ERP เมื่อ ${ageText(data.requests.ageSeconds)}`);
  const lumos = data?.lumos ?? null;
  const called = countBits(
    lumos?.called,
    lumos?.coverage,
    'สาย',
    compareText,
    true,
    lumos ? `ส่งไป ${n(lumos.total.sent)} · รอโทร ${n(lumos.total.waiting)}` : undefined,
  );
  const postRate = rateBits(
    data?.postings ? ratio(data.postings.withApplicants.cur, data.postings.published.cur) : null,
    data?.postings ? ratio(data.postings.withApplicants.prev, data.postings.published.prev) : null,
    data?.postings?.coverage,
    compareText,
    data?.postings ? `${n(data.postings.withApplicants.cur)} / ${n(data.postings.published.cur)} ใบที่ Gen link` : '',
  );
  const callRate = rateBits(
    lumos ? successRate(lumos.total) : null,
    lumos ? successRate(lumos.prev) : null,
    lumos?.coverage,
    compareText,
    lumos ? `${n(lumos.total.success)} / ${n(lumos.total.talked)} สายที่ได้คุยจริง` : '',
  );

  const apps = data?.applicants ?? null;
  const applicants = countBits(
    apps?.total,
    apps?.coverage,
    'ใบ',
    compareText,
    true,
    apps ? `ติดต่อได้ ${n(apps.stages.success_unscheduled + apps.stages.scheduled)} · นัดแล้ว ${n(apps.stages.scheduled)}` : undefined,
  );

  /**
   * การ์ดที่เลือก = ข้อมูลใต้การ์ด (รอบ 5 · การ์ดทำตัวเป็นแท็บ)
   * เจ้าหน้าที่เริ่มที่ "ยังไม่เลือก" — งานของตัวเองเป็นหลัก ส่วนวิเคราะห์ขึ้นเมื่อกดเอง (Choice รอบ 4) · กดซ้ำ = พับ
   */
  const staffView = user?.role === 'staff';
  const [view, setView] = useState<TeamViewKey | null>(() => (staffView ? null : 'users'));
  const pick = (key: TeamViewKey) => () => setView((cur) => (cur === key && staffView ? null : key));

  const generated = data ? new Date(data.generated_at) : null;
  const isStaff = user?.role === 'staff';
  const firstLoad = loading && !data;

  const tasksBlock = (
    <HomeStuckList tasks={tasks} loading={!office || !flow} buLabel={effectiveBu ? trendBuLabel(effectiveBu) : null} title="งานที่ต้องทำต่อ" />
  );

  return (
    <div className="relative space-y-5" data-testid="team-online-tab">
      {/* ช่วง/BU อยู่หัวหน้าหลัก — แท็บนี้บอกแค่ช่วงที่เทียบ + เวลาอ่านข้อมูล */}
      {w ? (
        <p className={cn('text-xs tabular-nums', DASH.muted)}>
          {teamWindowText(w)} · {buText}
          {w.lastBucketOpen ? ' · วันนี้ยังไม่จบวัน' : ''}
          {generated ? ` · อ่านเมื่อ ${TIME.format(generated)} น.` : ''}
        </p>
      ) : (
        <p className={cn('text-xs', DASH.muted)}>{loading ? 'กำลังโหลด…' : 'โหลดไม่สำเร็จ'}</p>
      )}
      {error ? <p className={cn('text-sm', TONE.danger.value)}>{error}</p> : null}

      {/* เจ้าหน้าที่: งานของตัวเองก่อน (ต้องรู้ว่าต้องทำอะไรต่อ) */}
      {isStaff ? tasksBlock : null}

      {/* สิ่งที่ต้องจับตา — สรุปจากตัวเลขบนหน้า + ปุ่มตรวจคิวโทร (ป๊อปเดิมของหน้าหลัก) */}
      <Card className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-sm font-medium text-foreground">สิ่งที่ต้องจับตา</span>
          {watch.length === 0 ? (
            <span className={cn('text-xs', DASH.muted)}>{data ? 'ยังไม่มีอะไรขยับจากช่วงก่อน' : '—'}</span>
          ) : (
            watch.map((it) => (
              <span key={it.key} className="inline-flex items-center gap-1.5 text-xs text-foreground">
                <span className={cn('inline-block h-2 w-2 rounded-full', TONE[it.tone].dot)} aria-hidden />
                {it.text}
              </span>
            ))
          )}
        </div>
        <Button type="button" size="xs" variant="outline" onClick={dialogs.openActiveCalls} disabled={queueWaiting === null}>
          ตรวจคิวโทร {n(queueWaiting)} สาย
        </Button>
      </Card>

      {/* การ์ดตัวเลข — การ์ดทำตัวเป็นแท็บ: กดแล้วข้อมูลใต้การ์ดเปลี่ยนเป็นของใบนั้น */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <TeamKpiCard
          metric="teamOnline.users"
          labelSuffix=" · ทุก BU"
          icon={Users}
          unit="คน"
          {...users}
          loading={firstLoad}
          error={data?.errors.users}
          onOpen={pick('users')}
          selected={view === 'users'}
        />
        <TeamKpiCard
          metric="teamOnline.positionsIn"
          icon={ClipboardList}
          tone="info"
          unit="อัตรา"
          {...positions}
          loading={firstLoad}
          error={data?.errors.requests}
          onOpen={pick('positions')}
          selected={view === 'positions'}
        />
        <TeamKpiCard
          metric="teamOnline.applicantsIn"
          icon={UserPlus}
          tone="info"
          unit="ใบ"
          {...applicants}
          loading={firstLoad}
          error={data?.errors.applicants}
          onOpen={pick('applicants')}
          selected={view === 'applicants'}
        />
        <TeamKpiCard
          metric="teamOnline.lumosCalled"
          labelSuffix=" · Lumos"
          icon={PhoneCall}
          tone="violet"
          unit="สาย"
          {...called}
          loading={firstLoad}
          error={data?.errors.lumos}
          onOpen={pick('called')}
          selected={view === 'called'}
        />
        <TeamKpiCard
          metric="teamOnline.postingSuccess"
          icon={Link2}
          tone="success"
          {...postRate}
          loading={firstLoad}
          error={data?.errors.postings}
          onOpen={pick('postings')}
          selected={view === 'postings'}
        />
        <TeamKpiCard
          metric="teamOnline.successRate"
          labelSuffix=" · Lumos"
          icon={Target}
          tone="success"
          {...callRate}
          loading={firstLoad}
          error={data?.errors.lumos}
          onOpen={pick('successRate')}
          selected={view === 'successRate'}
        />
      </div>

      {/* ข้อมูลใต้การ์ดที่เลือก (กราฟแท่งทุก BU + โดนัท + รายละเอียด) */}
      {view ? (
        <div className="space-y-5">
          <TeamCardView view={view} data={data} loading={loading} />
        </div>
      ) : (
        <p className={cn('text-xs', DASH.muted)}>กดการ์ดเพื่อดูกราฟและรายละเอียดของเรื่องนั้น</p>
      )}

      {/* หัวหน้า/ผู้บริหาร: งานที่ต้องทำต่อหลังภาพรวม */}
      {isStaff ? null : tasksBlock}

      <p className={cn('text-xs', DASH.muted)}>ตัวเลขคนกับใบแยกหน่วย · ค่าไม่มีข้อมูลแสดง “—”</p>

      {dialogs.dialogs}
    </div>
  );
};

export default TeamOnlinePage;

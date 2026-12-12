/**
 * แท็บ การสั่งงาน (หน้าหลักโฉมเดโม · เจ้าของ 8 ธ.ค. 2569)
 * - ยอดต่อประเภท/ต่อคน/ต่อวัน = งานรายคน (`/api/staff-activity` · นิยามเดียวกับแท็บงานรายคนของภาพรวม) · BU = BU ของคนทำ
 * - กราฟรายเดือน → รายวัน = 6 เดือนถึงวันสุดท้ายของช่วง (เดือนของช่วง = ยอดบนการ์ดเมื่อเลือกทั้งเดือน)
 * - สถานะ Autopost = สถานะจริงจาก So Scraping (`/api/so-post-groups` แบ่งหน้าที่เซิร์ฟเวอร์) — เดโมขึ้น "—" เพราะไม่มีประวัติ
 * - รายใบขอ = ยอดสะสมของใบ (`/api/job-post-actions?doer=1`) นับตาม BU ของคนสั่งเหมือนทั้งแท็บ (QA 12 ธ.ค. 2569 ข้อ 10)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PagePager } from '@/components/shared/PagePager';
import { fetchStaffActivity, fetchStaffActivityItems } from '@/lib/staffActivityApi';
import type { StaffActivityItem, StaffActivityRow } from '@/lib/staffActivity';
import { fetchSoPostGroups } from '@/lib/soPostGroupsApi';
import type { SoPostGroups, SoPostGroupsFiltered } from '@/lib/soPostGroups';
import { fetchJobPostActions } from '@/lib/jobPostActionsApi';
import type { JobPostActionsSummary } from '@/lib/jobPostActions';
import type { StuckRequest } from '@/lib/recruitStuck';
import { requestPathOfJobId } from '@/lib/jobNavigation';
import { requestNoOf } from '@/lib/jobKeyIndex';
import { formatYmdTh } from '@/lib/dateTh';
import { friendlyErrorText } from '@/lib/friendlyError';
import { dayBars, matchText, monthBars, monthsBack, ORDER_KINDS, orderByBu, orderDayValues, orderPeople, orderTotals, type OrderKind, type OrderPerson } from '@/lib/homeStandard';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { TONE } from '@/lib/designTokens';
import { HsCard, HsNum, HsStat, hsNum, MonthDayBars, PagedTable, ShareBars } from './HsParts';

const TIME_TH = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
const timeOf = (iso: string | null) => (iso ? TIME_TH.format(new Date(iso)) : '—');
const ALL = 'all';

type SoData = SoPostGroups & Partial<Pick<SoPostGroupsFiltered, 'status' | 'filteredTotal' | 'by' | 'people' | 'jobs' | 'postedJobs'>>;

export default function HsOrdersTab({ range, bu, dataKey, stuck }: { range: { from: string; to: string }; bu: string | null; dataKey: string; stuck: StuckRequest[] | null }) {
  const navigate = useNavigate();
  const months = useMemo(() => monthsBack(range.to, 6), [range.to]);
  const chartFrom = `${months[0]}-01` < range.from ? `${months[0]}-01` : range.from;

  // ── งานรายคน (6 เดือน · ยอดของช่วง = กรองวัน) ──
  const [act, setAct] = useState<{ key: string; rows: StaffActivityRow[] } | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setActError(null);
    fetchStaffActivity({ from: chartFrom, to: range.to, bu })
      .then((rows) => alive && setAct({ key: dataKey, rows }))
      .catch((e: unknown) => alive && setActError(friendlyErrorText(e, 'โหลดการสั่งงานไม่ขึ้น')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataKey มาจาก range/bu ชุดเดียวกัน
  }, [dataKey]);
  const all = act?.key === dataKey ? act.rows : null;
  const inRange = useMemo(() => (all ? all.filter((r) => r.day >= range.from && r.day <= range.to) : null), [all, range]);

  const [user, setUser] = useState<string>(ALL);
  const [kind, setKind] = useState<OrderKind | typeof ALL>(ALL);
  useEffect(() => {
    setUser(ALL);
    setKind(ALL);
  }, [dataKey]);
  const people = useMemo(() => (inRange ? orderPeople(inRange) : null), [inRange]);
  const uid = user === ALL ? null : user;
  const k = kind === ALL ? null : kind;
  const totals = useMemo(() => (inRange ? orderTotals(inRange, uid) : null), [inRange, uid]);
  const dayValues = useMemo(() => (all ? orderDayValues(all, k, uid) : new Map<string, number>()), [all, k, uid]);
  const byBu = useMemo(() => (inRange ? orderByBu(inRange, k, uid) : null), [inRange, k, uid]);
  const kindLabel = k ? ORDER_KINDS.find((x) => x.key === k)!.label : 'ทุกประเภท';

  // ── รายการตามตัวกรอง (ต้องเลือกผู้ทำ — เส้นรายการแยกตามคน) ──
  const [items, setItems] = useState<{ key: string; rows: StaffActivityItem[] } | null>(null);
  const itemKey = `${dataKey}|${uid}|${k ?? 'autopost'}`;
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    fetchStaffActivityItems({ from: range.from, to: range.to, bu, user: uid, kind: k ?? 'autopost', day: null })
      .then((rows) => alive && setItems({ key: itemKey, rows }))
      .catch(() => alive && setItems({ key: itemKey, rows: [] }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemKey รวมทุกค่าที่ใช้
  }, [itemKey]);

  // ── สถานะ Autopost (So Scraping) ──
  const [soStatus, setSoStatus] = useState<string>(ALL);
  const [soBy, setSoBy] = useState<string>(ALL);
  const [soPage, setSoPage] = useState(1);
  const [so, setSo] = useState<{ key: string; d: SoData } | null>(null);
  const [soError, setSoError] = useState<string | null>(null);
  useEffect(() => {
    setSoStatus(ALL);
    setSoBy(ALL);
    setSoPage(1);
  }, [dataKey]);
  const soKey = `${dataKey}|${soStatus}|${soBy}|${soPage}`;
  useEffect(() => {
    let alive = true;
    setSoError(null);
    fetchSoPostGroups({ from: range.from, to: range.to, bu, page: soPage, status: soStatus === ALL ? null : soStatus, by: soBy === ALL ? null : soBy })
      .then((d) => alive && setSo({ key: soKey, d }))
      .catch((e: unknown) => alive && setSoError(friendlyErrorText(e, 'โหลดสถานะ Autopost ไม่ขึ้น')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- soKey รวมทุกค่าที่ใช้
  }, [soKey]);
  const soNow = so?.key === soKey ? so.d : null;
  // ตัวเลือกสถานะ/คนสั่งจำจากรอบที่ไม่กรอง — เปลี่ยนตัวกรองแล้วตัวเลือกไม่หาย
  const [soBase, setSoBase] = useState<{ key: string; d: SoData } | null>(null);
  useEffect(() => {
    if (soNow && soStatus === ALL && soBy === ALL) setSoBase({ key: dataKey, d: soNow });
  }, [soNow, soStatus, soBy, dataKey]);
  const base = soBase?.key === dataKey ? soBase.d : null;

  // ── รายใบขอ (ยอดสะสมของใบ) ──
  // นับตาม BU ของคนสั่ง เหมือนทั้งแท็บ (เจ้าของเลือก 12 ธ.ค. 2569 QA ข้อ 10) — เดิมเอาเฉพาะใบใน BU ของใบขอ
  // เลือก SN แล้วการ์ด Autopost ขึ้นใบ OPL ที่คน SN สั่ง แต่การ์ดนี้ว่าง · ชื่อไซต์/หน่วยงานเติมจากใบที่หน้านี้โหลดไว้ (ค้นหาได้)
  const [byJob, setByJob] = useState<{ bu: string | null; d: Record<string, JobPostActionsSummary> } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchJobPostActions({ bu })
      .then((d) => alive && setByJob({ bu, d: d.byJob }))
      .catch(() => alive && setByJob({ bu, d: {} }));
    return () => {
      alive = false;
    };
  }, [bu]);
  const [jobQ, setJobQ] = useState('');
  useEffect(() => setJobQ(''), [dataKey]);
  const jobRows = useMemo(() => {
    if (!byJob || byJob.bu !== bu) return null;
    const known = new Map((stuck ?? []).filter((r) => r.jobId).map((r) => [r.jobId!, r]));
    return Object.entries(byJob.d)
      .map(([jobId, s]) => {
        const r = known.get(jobId);
        return { jobId, requestNo: r?.requestNo ?? requestNoOf(jobId), siteName: r?.siteName ?? null, unitName: r?.unitName ?? null, s };
      })
      .filter((x) => matchText(jobQ, x.requestNo, x.siteName, x.unitName))
      .sort((a, b) => b.s.autopost.orders - a.s.autopost.orders || b.s.manual.links - a.s.manual.links);
  }, [byJob, bu, stuck, jobQ]);

  return (
    <div className="space-y-4" data-testid="hs-pane-order">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={user} onValueChange={setUser}>
          <SelectTrigger className="h-9 w-48" aria-label="ผู้ทำ" data-testid="hs-order-user">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>ทุกคน</SelectItem>
            {(people ?? []).map((p) => (
              <SelectItem key={p.userId} value={p.userId}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={kind} onValueChange={(v) => setKind(v as OrderKind | typeof ALL)}>
          <SelectTrigger className="h-9 w-40" aria-label="ประเภท" data-testid="hs-order-kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>ทุกประเภท</SelectItem>
            {ORDER_KINDS.map((x) => (
              <SelectItem key={x.key} value={x.key}>
                {x.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {actError ? <span className="text-sm text-muted-foreground">{actError}</span> : null}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {ORDER_KINDS.map((x) => (
          <HsStat
            key={x.key}
            label={x.label}
            value={totals ? totals[x.key] : null}
            unit={x.unit}
            onOpen={() => setKind(x.key)}
            testId={`hs-order-${x.key}`}
            /* Autopost สั่งแล้วไม่ได้แปลว่าขึ้น — 1–12 ธ.ค. สั่ง 2,679 กลุ่ม ขึ้นจริง 35 ไม่มีใครเห็น (QA 12 ธ.ค. 2569 ข้อ 1) */
            sub={x.key === 'autopost' ? <AutopostPostedLine base={base} /> : undefined}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <HsCard className="lg:col-span-2" title={`การสั่งงาน รายเดือน · ${kindLabel}`} testId="hs-order-trend">
          <MonthDayBars
            months={all ? monthBars(dayValues, months, 'sum', chartFrom, range.to) : null}
            daysOf={(m) => dayBars(dayValues, m, 'sum', chartFrom, range.to)}
            unit="รายการ"
            resetKey={`${dataKey}|${uid}|${k}`}
            testId="hs-order-bars"
          />
        </HsCard>
        <HsCard title="แยก BU ของผู้ทำ" sub={byBu ? `${hsNum(byBu.total)} รายการ · ${kindLabel}` : undefined} testId="hs-order-bu">
          <ShareBars rows={byBu?.rows ?? null} unit="รายการ" />
        </HsCard>
      </div>

      <HsCard title="การสั่งงานแยกผู้ทำ" sub={people ? `${hsNum(people.length)} คน` : undefined} testId="hs-order-people">
        <PagedTable
          rows={people}
          rowKey={(r) => r.userId}
          resetKey={dataKey}
          columns={[
            {
              key: 'name',
              head: 'ผู้ทำ',
              cell: (r) => (
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => setUser(r.userId)}>
                  {r.name}
                </Button>
              ),
            },
            ...ORDER_KINDS.map((x) => ({ key: x.key, head: x.label, num: true, cell: (r: OrderPerson) => hsNum(r[x.key]) })),
          ]}
        />
      </HsCard>

      <HsCard
        title="รายการตามตัวกรอง"
        sub={uid ? `${people?.find((p) => p.userId === uid)?.name ?? ''} · ${k ? kindLabel : 'Autopost'}` : 'ยังไม่ได้เลือกผู้ทำ'}
        testId="hs-order-items"
      >
        {uid ? (
          <PagedTable
            rows={items?.key === itemKey ? items.rows : null}
            rowKey={(r, i) => `${r.day}-${r.title}-${i}`}
            resetKey={itemKey}
            columns={[
              { key: 'day', head: 'วันที่', cell: (r) => formatYmdTh(r.day) },
              { key: 'title', head: 'รายการ', cell: (r) => r.title },
              { key: 'sub', head: 'รายละเอียด', cell: (r) => <span className="line-clamp-1">{r.sub ?? '—'}</span> },
              {
                key: 'req',
                head: 'ใบขอ',
                cell: (r) =>
                  r.jobId && r.requestNo ? (
                    <Button type="button" variant="link" className="h-auto p-0" onClick={() => navigate(requestPathOfJobId(r.jobId!))}>
                      {r.requestNo}
                    </Button>
                  ) : (
                    (r.requestNo ?? '—')
                  ),
              },
            ]}
          />
        ) : null}
      </HsCard>

      <HsCard
        title="สถานะ Autopost"
        sub={soNow ? `${hsNum(soNow.filteredTotal ?? soNow.total)} กลุ่ม${base ? ` · เผยแพร่แล้ว ${hsNum(base.counts.posted ?? 0)} จาก ${hsNum(base.total)} กลุ่ม` : ''}` : undefined}
        right={
          <>
            <Select
              value={soStatus}
              onValueChange={(v) => {
                setSoStatus(v);
                setSoPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-52" aria-label="สถานะ Autopost" data-testid="hs-so-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>ทุกสถานะ · {hsNum(base?.total)}</SelectItem>
                {(base?.statuses ?? []).map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label} · {hsNum(base?.counts[s.key] ?? 0)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={soBy}
              onValueChange={(v) => {
                setSoBy(v);
                setSoPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-44" aria-label="ผู้สั่ง" data-testid="hs-so-by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>ทุกคนสั่ง</SelectItem>
                {(base?.people ?? []).map((p) => (
                  <SelectItem key={p.name} value={p.name}>
                    {p.name} · {hsNum(p.groups)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        testId="hs-so"
      >
        {soError ? <p className="text-sm text-muted-foreground">{soError}</p> : null}
        <PagedTable
          rows={soNow ? soNow.rows : null}
          rowKey={(r, i) => `${r.requestNo}-${r.fbGroupId}-${r.orderedAt}-${i}`}
          resetKey={soKey}
          empty="ไม่มีกลุ่มในสถานะนี้"
          columns={[
            { key: 'req', head: 'ใบขอ', cell: (r) => r.requestNo ?? '—' },
            { key: 'group', head: 'กลุ่ม', cell: (r) => <span className="line-clamp-1">{r.groupName ?? '—'}</span> },
            { key: 'status', head: 'สถานะ', cell: (r) => r.statusLabel },
            { key: 'by', head: 'ผู้สั่ง', cell: (r) => r.orderedByName ?? '—' },
            { key: 'at', head: 'เวลาสั่ง', cell: (r) => timeOf(r.orderedAt) },
          ]}
        />
        {soNow && soNow.pages > 1 ? (
          <PagePager page={soNow.page} pageCount={soNow.pages} onPageChange={setSoPage} summary={`หน้า ${hsNum(soNow.page)} / ${hsNum(soNow.pages)}`} testId="hs-so-pager" />
        ) : null}
      </HsCard>

      <HsCard
        title="การสั่งงานรายใบขอ"
        sub={bu ? `ยอดสะสมของใบ · ที่คน ${bu} สั่ง` : 'ยอดสะสมของใบ'}
        right={<Input value={jobQ} onChange={(e) => setJobQ(e.target.value)} placeholder="ค้นหาใบขอ" className="h-9 w-52" data-testid="hs-order-job-search" />}
        testId="hs-order-jobs"
      >
        <PagedTable
          rows={jobRows}
          rowKey={(x) => x.jobId}
          resetKey={`${dataKey}|${jobQ}`}
          columns={[
            {
              key: 'no',
              head: 'ใบขอ',
              cell: (x) => (
                <Button type="button" variant="link" className="h-auto p-0 font-medium" onClick={() => navigate(requestPathOfJobId(x.jobId))}>
                  {x.requestNo}
                </Button>
              ),
            },
            { key: 'ap', head: 'สั่ง Autopost', num: true, cell: ({ s }) => hsNum(s.autopost.orders) },
            { key: 'gl', head: 'Gen link', num: true, cell: ({ s }) => hsNum(s.manual.links) },
            { key: 'mp', head: 'โพสต์เอง', num: true, cell: ({ s }) => hsNum(s.manual.posted) },
            { key: 'sc', head: 'Scrap', num: true, cell: ({ s }) => hsNum(s.scrap.orders) },
            { key: 'apps', head: 'รายชื่อจากลิงก์', num: true, cell: ({ s }) => <HsNum value={s.autopost.applicants + s.manual.applicants} /> },
          ]}
        />
      </HsCard>
    </div>
  );
}

/** "ขึ้นจริง 35 จาก 2,679 กลุ่ม · ไม่สำเร็จ 1,390" — ขึ้นไม่ถึงครึ่งเป็นสีเตือน · ยังไม่โหลดจองบรรทัดไว้ (ของบนจอไม่ขยับ) */
function AutopostPostedLine({ base }: { base: SoData | null }) {
  if (!base) return <span data-testid="hs-order-autopost-posted">ขึ้นจริง — กลุ่ม</span>;
  const posted = base.counts.posted ?? 0;
  const failed = base.counts.failed ?? 0;
  const low = base.total > 0 && posted * 2 < base.total;
  return (
    <span className={cn(low && TONE.warn.value)} data-testid="hs-order-autopost-posted">
      ขึ้นจริง {hsNum(posted)} จาก {hsNum(base.total)} กลุ่ม{failed > 0 ? ` · ไม่สำเร็จ ${hsNum(failed)}` : ''}
    </span>
  );
}

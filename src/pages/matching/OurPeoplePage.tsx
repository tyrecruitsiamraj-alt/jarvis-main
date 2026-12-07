import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import SearchField from '@/components/shared/SearchField';
import { useHeaderSearch } from '@/hooks/useHeaderSearch';
import { Phone, LoaderCircle, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/apiFetch';
import { friendlyErrorText } from '@/lib/friendlyError';
import LoadErrorNotice from '@/components/shared/LoadErrorNotice';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ListPaginationBar from '@/components/shared/ListPaginationBar';
import NameAvatar from '@/components/shared/NameAvatar';
import { DASH, TONE } from '@/lib/designTokens';
import { getTotalPages, type PageSizeOption } from '@/lib/pagination';
import DateRangeCalendarPicker, {
  isYmdInRange,
  type DateRangeYmd,
} from '@/components/shared/DateRangeCalendarPicker';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * คนของเรา · ตามถังบนบอร์ด — รายชื่อทั้ง 3 ถัง (To do / ไม่มีงาน / Re Use) กดดูทีละถัง
 * เข้าจาก tile บน Matching Dashboard (?bucket=todo|no_job|reuse)
 * รายชื่อเรียงลงมาเป็นแถว (ไม่ใช่การ์ดข้าง ๆ กัน) และกดแถวเพื่อดูรายละเอียดคนได้
 */
type BoardPerson = {
  card_id: number;
  full_name: string;
  nick_name: string | null;
  skills: string | null;
  area: string | null;
  mobile: string | null;
  age: number | null;
  required_salary: number | null;
  last_activity_at: string | null;
  column_label: string | null;
  job1_name: string | null;
  job2_name: string | null;
  application_no: string | null;
  application_date: string | null;
  sex_code: string | null;
  province_name: string | null;
  amphur_name: string | null;
  full_address: string | null;
  site_name: string | null;
  work_place: string | null;
  remarks: string | null;
};

/**
 * ถังบนบอร์ด — สีมาจาก token กลางตามความหมายที่ล็อกไว้ใน designTokens.ts
 * (เดิมเป็นจานสีของหน้านี้เอง ไม่มีคู่ `dark:` เลย ถังทั้ง 4 จึงเป็นพาสเทลสว่างในโหมดมืด)
 *   todo (พร้อมลงงาน) → success · no_job (รอตำแหน่ง) → warn
 *   reuse (คนเก่า) → violet   · in_process (เสนอใบอื่นอยู่) → info
 */
const BUCKETS = [
  {
    key: 'todo',
    match: 'to do',
    title: 'รอลงงาน (To do)',
    desc: 'ผ่านสัมภาษณ์ พร้อมลงงาน — ไม่เอาไปจับคู่งาน',
    headCls: TONE.success.value,
    boxCls: TONE.success.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.success.dot,
  },
  {
    key: 'no_job',
    match: 'ไม่มีงาน',
    title: 'รองาน (ไม่มีงาน)',
    desc: 'ผ่านคัดเลือก ยังไม่มีตำแหน่งให้ลง — จับคู่งานถังนี้ก่อน',
    headCls: TONE.warn.value,
    boxCls: TONE.warn.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.warn.dot,
  },
  {
    key: 'reuse',
    match: 're use',
    title: 'คนเก่า (Re Use)',
    desc: 'เคยผ่านงานมาแล้ว — จับคู่งานต่อจากถังไม่มีงาน',
    headCls: TONE.violet.value,
    boxCls: TONE.violet.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.violet.dot,
  },
  {
    key: 'in_process',
    match: 'in process',
    title: 'กำลังเสนอใบอื่น (In process)',
    desc: 'กำลังเสนอกับใบขออื่น — ไม่เอาไปจับคู่งาน',
    headCls: TONE.info.value,
    boxCls: TONE.info.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.info.dot,
  },
  // สองถังปลายทาง — เจ้าของสั่งเอามาโชว์ด้วย 10 ส.ค. 2569
  // 🔴 17 ต.ค. 2569 เจ้าของ "เอาแค่ ไม่มีงาน reuse Drop ก็พอสำหรับการ match" ⇒ Drop เข้าการจับคู่งานแล้ว · Done ยังไม่เข้า
  //    (ถังที่จับคู่ได้มาจาก boardMatchColumnIds ที่เดียว · desc ของแต่ละถังต้องพูดตรงกับตัวนั้น)
  {
    key: 'done',
    match: 'done',
    title: 'ได้งานแล้ว (Done)',
    desc: 'ลงงานเรียบร้อยแล้ว — ไม่เข้าการแมทและไม่ถูกส่งโทร',
    headCls: TONE.primary.value,
    boxCls: TONE.primary.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.primary.dot,
  },
  {
    key: 'drop',
    match: 'drop',
    title: 'ตกไป (Drop)',
    desc: 'ไม่ไปต่อกับใบเดิม — จับคู่งานเป็นถังสุดท้าย',
    headCls: TONE.danger.value,
    boxCls: TONE.danger.soft,
    /** สีแถบสัดส่วน — ใช้ token `dot` เพราะเป็นคลาส bg จริง ประกอบชื่อคลาสเองไม่ได้ (Tailwind purge ไม่เห็น) */
    barCls: TONE.danger.dot,
  },
] as const;

function personBlob(p: BoardPerson): string {
  return [p.full_name, p.nick_name, p.skills, p.area, p.mobile].filter(Boolean).join(' ').toLowerCase();
}

function sexLabel(code: string | null): string | null {
  const c = (code || '').trim().toUpperCase();
  if (!c) return null;
  if (c === 'M' || c === '1' || c === 'ชาย') return 'ชาย';
  if (c === 'F' || c === '2' || c === 'หญิง') return 'หญิง';
  return c;
}

/**
 * สมัครมากี่วันแล้ว (เจ้าของสั่ง 10 ส.ค. 2569) — นับจาก `application_date` ของ iRecruit
 * ⚠️ ตัดเวลาออกทั้งสองฝั่งก่อนลบ ไม่งั้น "สมัครเมื่อเช้า" กับ "เมื่อวานดึก" จะได้ 0 วันเท่ากัน
 * คืน null เมื่อไม่มีวันที่/อ่านไม่ออก — หน้าเว็บจะไม่โชว์ป้าย ดีกว่าโชว์ "NaN วัน"
 */
function daysSinceApplied(iso: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.floor((startOf(new Date()) - startOf(d)) / 86_400_000);
  return diff >= 0 ? diff : null;
}

/** ป้ายอายุใบสมัคร — ยิ่งนานยิ่งร้อน (เกณฑ์เดียวกับความรู้สึกของทีม: 7/30/90 วัน) */
function appliedAgeTone(days: number): 'success' | 'info' | 'warn' | 'danger' {
  if (days <= 7) return 'success';
  if (days <= 30) return 'info';
  if (days <= 90) return 'warn';
  return 'danger';
}

function thaiDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** แถวข้อมูลใน dialog — ซ่อนแถวที่ไม่มีค่า ไม่ให้เห็นช่องว่างเปล่า */
const DetailRow: React.FC<{ label: string; value: React.ReactNode | null }> = ({ label, value }) =>
  value ? (
    <div className={cn('flex gap-2 border-b py-1.5 last:border-0', DASH.divider)}>
      <span className="w-28 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <span className={cn('min-w-0 flex-1 text-xs', DASH.cell)}>{value}</span>
    </div>
  ) : null;

const OurPeoplePage: React.FC = () => {
  // ชื่อแท็บเบราว์เซอร์ (QA 5 ธ.ค. 2569 ข้อ 33 — เดิมขึ้นแค่ชื่อระบบ)
  usePageTitle('รายชื่อรอลงงาน');
  const [searchParams] = useSearchParams();
  const [people, setPeople] = useState<BoardPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [query, setQuery] = useState('');
  /** หน้าปัจจุบันของแต่ละถัง (คีย์ = bucket key) — ค้นหาเมื่อไหร่รีเซ็ตทุกถัง */
  const [pageByBucket, setPageByBucket] = useState<Record<string, number>>({});
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  /**
   * ช่วงวันที่สมัครที่กรองอยู่ (เจ้าของสั่ง 22 ส.ค. 2569: *"หน้าผู้สมัครขอเป็นแบบ filter
   * แบบ calendar ที่กดแล้วข้อมูลเปลี่ยนตามวันที่เลือก"*)
   *
   * 🔴 **นี่คือตัวกรองวันตัวเดียวของหน้านี้แล้ว** — เดิมมีแท่งเดือน 12 เดือนคู่กันด้วย
   * เจ้าของสั่งถอดทิ้ง 28 ส.ค. 2569 (*"เอากล่องนี้ออก แล้วเอาไว้แค่ calendar ไง"*)
   * ⇒ ห้ามเอาแท่งเดือนกลับมาโดยไม่ถาม
   */
  const [dateRange, setDateRange] = useState<DateRangeYmd | null>(null);
  /** คนที่กดดูรายละเอียดอยู่ */
  const [detail, setDetail] = useState<BoardPerson | null>(null);
  /** ถังที่กดดูอยู่ — โชว์ทีละถัง (ค่าเริ่มจาก ?bucket= เช่น tile บน dashboard) */
  const [activeBucket, setActiveBucket] = useState<string>(() => {
    const b = searchParams.get('bucket');
    return BUCKETS.some((x) => x.key === b) ? (b as string) : 'todo';
  });

  useEffect(() => {
    let cancelled = false;
    setError(null);
    apiFetch('/api/matching/board-candidates?people=1')
      .then(async (r) => {
        // QA 17 ต.ค. 2569: เดิมขึ้น "(HTTP 500)" ไม่มีปุ่มลองใหม่ · ข้อความคนอ่านผ่าน friendlyErrorText
        if (!r.ok) throw new Error('โหลดรายชื่อไม่สำเร็จ');
        const d = (await r.json()) as { people?: BoardPerson[] };
        if (!cancelled) setPeople(d.people ?? []);
      })
      .catch((e) => {
        if (!cancelled) setError(friendlyErrorText(e, 'โหลดรายชื่อไม่สำเร็จ'));
      });
    return () => {
      cancelled = true;
    };
  }, [rev]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const terms = q.split(/\s+/).filter(Boolean);
    const filtered = (people ?? []).filter((p) => {
      if (terms.length > 0 && !terms.every((t) => personBlob(p).includes(t))) return false;
      if (dateRange) {
        // ไม่รู้วันสมัคร = ตกออกเมื่อกรองวัน (เหมือนหน้ารายชื่อผู้สมัคร)
        const ymd = (p.application_date || '').slice(0, 10);
        if (!isYmdInRange(/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null, dateRange)) return false;
      }
      return true;
    });
    return BUCKETS.map((b) => ({
      ...b,
      items: filtered.filter((p) => (p.column_label || '').trim().toLowerCase() === b.match),
    }));
  }, [people, query, dateRange]);

  const setQueryAndResetPages = (q: string) => {
    setQuery(q);
    setPageByBucket({});
  };
  /** ช่องค้นหาอยู่บนแถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 "ทั้งระบบ") — ค้นเรื่องเดิมของหน้านี้ */
  const searchInHeader = useHeaderSearch({
    value: query,
    onChange: setQueryAndResetPages,
    placeholder: 'ค้นชื่อ / สกิล / พื้นที่ / เบอร์',
  });

  return (
    <div className="relative">
      {/* ช่องค้นหาอยู่แถวเดียวกับหัวเรื่องแบบหน้า Dashboard (เจ้าของสั่ง 10 ส.ค. 2569) */}
      <PageHeader
        title="ผู้สมัคร"
        subtitle="คนของเราแยกตามถังบนบอร์ด"
        actions={
          searchInHeader ? undefined : (
            <SearchField
              value={query}
              onChange={(e) => setQueryAndResetPages(e.target.value)}
              placeholder="ค้นชื่อ / สกิล / พื้นที่ / เบอร์"
              wrapperClassName="w-full sm:w-[22rem]"
            />
          )
        }
      />
      <div className="px-4 md:px-6 space-y-4 pb-8">

        {error ? <LoadErrorNotice message={error} onRetry={() => setRev((n) => n + 1)} /> : null}
        {!people && !error ? (
          <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin text-blue-500" aria-hidden /> กำลังโหลดรายชื่อ…
          </p>
        ) : null}

        {/* ตัวกรองวันที่สมัคร — เหลือแค่ปฏิทิน (เจ้าของสั่ง 28 ส.ค. 2569: *"เอากล่องนี้ออก
            แล้วเอาไว้แค่ calendar ไง"*) ⇒ กราฟแท่ง 12 เดือนกับกล่องครอบถูกถอดทิ้งทั้งดวง
            ปุ่มปฏิทินบอกช่วงที่เลือกอยู่ในตัวเอง ("ทั้งหมด" = ไม่กรอง) และมีกากบาทล้างค่า */}
        {people ? (
          <DateRangeCalendarPicker
            value={dateRange}
            onChange={(next) => {
              setDateRange(next);
              setPageByBucket({});
            }}
            className="w-full sm:w-64"
          />
        ) : null}

        {/* แท็บถัง — กดดูทีละถัง */}
        {people ? (
          /* visual control ของถัง (เจ้าของสั่ง 10 ส.ค. 2569) — ไม่ใช่ชิปตัวเลขเปล่า:
             แต่ละถังมีเลขใหญ่ + % ของทั้งหมด + แถบสัดส่วน กวาดตาแล้วรู้ทันทีว่าถังไหนหนา
             ถังที่กดอยู่เข้มและมีวงแหวน ถังอื่นเรียบ (แพตเทิร์นเดียวกับแท่งเดือนบน Dashboard) */
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {grouped.map((b) => {
              const total = grouped.reduce((sum, x) => sum + x.items.length, 0);
              const pct = total > 0 ? Math.round((b.items.length / total) * 100) : 0;
              const active = activeBucket === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setActiveBucket(b.key)}
                  title={`${b.title} — ${b.desc}`}
                  aria-pressed={active}
                  className={cn(
                    'rounded-2xl border px-3 py-2.5 text-left transition-all',
                    active
                      ? cn(b.boxCls, 'ring-2 ring-offset-1 ring-offset-transparent')
                      : cn(TONE.neutral.soft, TONE.neutral.softHover, 'opacity-70 hover:opacity-100'),
                  )}
                >
                  <div className={cn('truncate text-[11px] font-medium', active ? b.headCls : TONE.neutral.value)}>
                    {b.title}
                  </div>
                  <div className={cn('mt-0.5 text-2xl font-medium leading-none tabular-nums', active ? b.headCls : TONE.neutral.value)}>
                    {b.items.length.toLocaleString('th-TH')}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className={cn('h-full rounded-full', active ? b.barCls : 'bg-slate-400')}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1 text-[10px] text-muted-foreground">{pct}% ของทั้งหมด</div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* ยังไม่ได้รายชื่อ (โหลด/ล้ม) = ไม่วาดการ์ดถัง — เดิมขึ้น "0 คน · ไม่มีคนในถังนี้" ระหว่างโหลด (QA 17 ต.ค. 2569) */}
        {(people ? grouped : [])
          .filter((bucket) => bucket.key === activeBucket)
          .map((bucket) => {
            const totalPages = getTotalPages(bucket.items.length, pageSize);
            const page = Math.min(pageByBucket[bucket.key] ?? 1, totalPages);
            const start = (page - 1) * pageSize;
            const pageItems = bucket.items.slice(start, start + pageSize);
            const goTo = (next: number) => {
              setPageByBucket((prev) => ({
                ...prev,
                [bucket.key]: Math.min(Math.max(next, 1), totalPages),
              }));
              window.scrollTo({ top: 0 });
            };
            return (
              <div
                key={bucket.key}
                className={cn('glass-card rounded-3xl border p-3 md:p-4 space-y-2.5', bucket.boxCls)}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className={cn('text-sm font-medium', bucket.headCls)}>
                    {bucket.title} · {bucket.items.length} คน
                  </h3>
                  <p className="text-[11px] text-muted-foreground">{bucket.desc}</p>
                </div>
                {bucket.items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {query.trim() ? 'ไม่พบตามคำค้นในถังนี้' : 'ไม่มีคนในถังนี้'}
                  </p>
                ) : (
                  <>
                    {/* รายชื่อเรียงลงมาเป็นแถว — กดแถวเพื่อดูรายละเอียด */}
                    <div className="space-y-1.5">
                      {pageItems.map((p) => (
                        // แถวเป็น div (ไม่ใช่ button) เพราะมีลิงก์โทรซ้อนอยู่ข้างใน — ลิงก์ในปุ่มกดไม่ติด
                        <div
                          key={p.card_id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setDetail(p)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDetail(p);
                            }
                          }}
                          className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-white/80 bg-white/75 px-3 py-2.5 text-left transition-colors hover:border-blue-300/70 hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/60 dark:hover:border-blue-500/50 dark:hover:bg-slate-900"
                        >
                          <NameAvatar name={p.full_name} size="md" />
                          <div className="min-w-0 flex-1">
                            <p className={cn('truncate text-sm', DASH.cellStrong, 'font-medium')}>
                              {p.full_name}
                              {p.nick_name ? (
                                <span className="font-normal text-muted-foreground"> ({p.nick_name})</span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {p.skills || 'ไม่ระบุสกิล'}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
                              {/* สมัครมากี่วันแล้ว — ยิ่งนานยิ่งร้อน (เจ้าของสั่ง 10 ส.ค. 2569) */}
                              {(() => {
                                const d = daysSinceApplied(p.application_date);
                                if (d == null) return null;
                                return (
                                  <span
                                    className={cn('font-medium', TONE[appliedAgeTone(d)].value)}
                                    title={`วันที่สมัคร ${thaiDate(p.application_date) ?? '—'}`}
                                  >
                                    สมัครมา {d.toLocaleString('th-TH')} วัน
                                  </span>
                                );
                              })()}
                              {p.area ? <span>{p.area}</span> : null}
                              {p.age ? <span>อายุ {p.age}</span> : null}
                              {p.required_salary ? (
                                <span>ขอ {p.required_salary.toLocaleString()} บ.</span>
                              ) : null}
                              {p.mobile ? (
                                <a
                                  href={`tel:${p.mobile}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className={cn('font-medium tabular-nums hover:underline sm:hidden', TONE.info.value)}
                                >
                                  {p.mobile}
                                </a>
                              ) : null}
                            </div>
                          </div>
                          {p.mobile ? (
                            // จอแคบซ่อนชิปนี้ — เคยกินที่จนชื่อเหลือ 2 ตัวอักษร แยกคนไม่ออก (QA 17 ต.ค. 2569) · เบอร์ย้ายไปบรรทัดข้อมูลแทน
                            // ⚠️ ซ่อนที่ตัวครอบ: คลาส jarvis-chip กำหนด display เอง ใส่ hidden ที่ตัวชิปแล้วไม่มีผล
                            <span className="hidden shrink-0 sm:inline-flex">
                              <a
                                href={`tel:${p.mobile}`}
                                onClick={(e) => e.stopPropagation()}
                                className={cn(TONE.info.chip, 'hover:underline')}
                              >
                                <Phone className="h-2.5 w-2.5" /> {p.mobile}
                              </a>
                            </span>
                          ) : null}
                          <ChevronRight className="h-4 w-4 shrink-0 text-blue-500" aria-hidden />
                        </div>
                      ))}
                    </div>
                    <ListPaginationBar
                      page={page}
                      pageSize={pageSize}
                      totalItems={bucket.items.length}
                      totalPages={totalPages}
                      pageFrom={start + 1}
                      pageTo={start + pageItems.length}
                      onPageChange={goTo}
                      onPageSizeChange={(size) => {
                        setPageSize(size);
                        setPageByBucket({});
                      }}
                    />
                  </>
                )}
              </div>
            );
          })}
      </div>

      {/* รายละเอียดคน — ข้อมูลจากบอร์ด iRecruit ที่ API ส่งมาพร้อมรายชื่อแล้ว */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-foreground">
              {detail?.full_name}
              {detail?.nick_name ? (
                <span className="font-normal text-muted-foreground"> ({detail.nick_name})</span>
              ) : null}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {detail?.column_label ? `อยู่ถัง ${detail.column_label}` : 'รายละเอียดผู้สมัคร'}
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="space-y-3">
              <div className={cn(DASH.card, 'px-3 py-2')}>
                <DetailRow label="ตำแหน่งที่คัดไว้" value={detail.job1_name} />
                <DetailRow label="ตำแหน่งสำรอง" value={detail.job2_name} />
                <DetailRow label="เงินเดือนที่ขอ" value={detail.required_salary ? `${detail.required_salary.toLocaleString()} บาท` : null} />
                <DetailRow label="อายุ" value={detail.age ? `${detail.age} ปี` : null} />
                <DetailRow label="เพศ" value={sexLabel(detail.sex_code)} />
                <DetailRow
                  label="เบอร์โทร"
                  value={
                    detail.mobile ? (
                      <a href={`tel:${detail.mobile}`} className={cn('font-medium hover:underline', TONE.info.value)}>
                        {detail.mobile}
                      </a>
                    ) : null
                  }
                />
                <DetailRow label="พื้นที่" value={detail.area} />
                <DetailRow label="ที่อยู่" value={detail.full_address} />
                <DetailRow label="ไซต์งานเดิม" value={detail.site_name} />
                <DetailRow label="สถานที่ทำงาน" value={detail.work_place} />
                <DetailRow label="เลขใบสมัคร" value={detail.application_no} />
                <DetailRow label="วันที่สมัคร" value={thaiDate(detail.application_date)} />
                <DetailRow label="อัปเดตล่าสุด" value={thaiDate(detail.last_activity_at)} />
                <DetailRow label="หมายเหตุ" value={detail.remarks} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                ข้อมูลอ่านจากบอร์ด iRecruit — แก้ไขที่ระบบ iRecruit เท่านั้น
              </p>
              <div className="flex justify-end gap-2">
                {/* ลิงก์โทร — ห่อด้วย Button asChild ให้หน้าตาเป็นปุ่มชุดเดียวกับทั้งระบบ */}
                {detail.mobile ? (
                  <Button asChild size="sm">
                    <a href={`tel:${detail.mobile}`}>
                      <Phone aria-hidden /> โทร
                    </a>
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" type="button" onClick={() => setDetail(null)} className="px-4 py-2">
                  ปิด
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default OurPeoplePage;

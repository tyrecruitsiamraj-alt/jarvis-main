/**
 * ═══ ชิ้นส่วนหน้าหลักโฉมเดโม (เจ้าของ 8 ธ.ค. 2569) ═══
 * การ์ดของส่วน · เลขกดได้ · กราฟรายเดือน → รายวัน · แถบสัดส่วน BU · ตารางแบ่งหน้า 10 แถว
 * เลขที่ยังโหลดไม่เสร็จ/อ่านไม่ได้ = "—" (ไม่ใช่ 0) · สีแท่งจาก `HOME_MAUVE` (ตัวแปรธีม `--mauve`)
 */
import React, { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PagePager } from '@/components/shared/PagePager';
import { HOME_MAUVE } from '@/lib/designTokens';
import { pageOf, type ShareRow, type TimeBar } from '@/lib/homeStandard';
import { cn } from '@/lib/utils';

const NUMBER = new Intl.NumberFormat('th-TH');
export const hsNum = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : NUMBER.format(n));
export const HS_PAGE_SIZE = 10;

/** การ์ดของส่วน — หัว + บรรทัดรอง + มุมขวา (ตัวกรอง) */
export function HsCard({
  title,
  sub,
  right,
  children,
  className,
  testId,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section className={cn('min-w-0 space-y-4 rounded-2xl border border-border bg-card p-5', className)} data-testid={testId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-base font-medium text-foreground">{title}</h3>
          {sub ? <p className="text-sm text-muted-foreground">{sub}</p> : null}
        </div>
        {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** เลขกดได้ — ไม่มีตัวเปิด/เลขเป็น 0 = กดไม่ได้ (ไม่มีรายการให้ดู) */
export function HsNum({ value, onOpen, className, testId }: { value: number | null | undefined; onOpen?: () => void; className?: string; testId?: string }) {
  if (!onOpen || !value) return <span className={cn('tabular-nums', className)} data-testid={testId}>{hsNum(value)}</span>;
  return (
    <Button type="button" variant="link" onClick={onOpen} className={cn('h-auto p-0 font-medium tabular-nums text-primary', className)} data-testid={testId}>
      {hsNum(value)}
    </Button>
  );
}

/** การ์ดเลขสรุปของแท็บ — ป้าย · เลขใหญ่ + หน่วย · บรรทัดรอง */
export function HsStat({
  label,
  value,
  unit,
  sub,
  onOpen,
  testId,
}: {
  label: string;
  value: number | null | undefined;
  unit: string;
  sub?: React.ReactNode;
  onOpen?: () => void;
  testId?: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onOpen}
      disabled={!onOpen}
      className="h-auto min-w-0 flex-col items-stretch justify-start gap-2 whitespace-normal rounded-2xl border border-border bg-card p-5 text-left font-normal hover:bg-muted/60 disabled:opacity-100"
      data-testid={testId}
    >
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-3xl font-medium leading-none tabular-nums text-primary">
        {hsNum(value)}
        <span className="ml-1.5 text-sm font-normal text-muted-foreground">{unit}</span>
      </span>
      {sub ? <span className="text-xs tabular-nums text-muted-foreground">{sub}</span> : null}
    </Button>
  );
}

/**
 * กราฟรายเดือน → รายวัน — กดเดือน = แท่งรายวันของเดือนนั้น + ปุ่มกลับรายเดือน · กดวัน = `onDay` (เปิดรายการของวันนั้น)
 * `null` = ยังไม่มีข้อมูลของช่วงนั้น (ขีด ไม่ใช่ 0)
 */
export function MonthDayBars({
  months,
  daysOf,
  unit,
  onDay,
  note,
  resetKey,
  testId,
}: {
  months: readonly TimeBar[] | null;
  daysOf: (month: string) => readonly TimeBar[];
  unit: string;
  onDay?: (day: string) => void;
  note?: React.ReactNode;
  /** เปลี่ยนค่า = กลับรายเดือน (เปลี่ยนช่วง/BU/ตัวกรอง) */
  resetKey?: string;
  testId?: string;
}) {
  const [month, setMonth] = useState<string | null>(null);
  useEffect(() => setMonth(null), [resetKey]);
  const bars = month ? daysOf(month) : (months ?? []);
  const max = Math.max(1, ...bars.map((b) => b.value ?? 0));
  const monthLabel = month ? months?.find((m) => m.key === month)?.label ?? month : null;
  return (
    <div className="min-w-0 space-y-3" data-testid={testId}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        {month ? (
          <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2" onClick={() => setMonth(null)} data-testid={testId ? `${testId}-back` : undefined}>
            <ChevronLeft aria-hidden />
            กลับรายเดือน
          </Button>
        ) : (
          <span />
        )}
        <span>{month ? `รายวัน ${monthLabel}` : 'รายเดือน'} · {unit}</span>
      </div>
      {months === null ? (
        <p className="py-10 text-center text-sm text-muted-foreground">กำลังโหลด</p>
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto">
          <div className="grid h-40 min-w-full items-end gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(1, bars.length)}, minmax(${month ? '1.5rem' : '2.5rem'}, 1fr))` }}>
            {bars.map((b) => {
              const clickable = b.value != null && (month ? Boolean(onDay) && b.value > 0 : true);
              return (
                <Button
                  key={b.key}
                  type="button"
                  variant="ghost"
                  disabled={!clickable}
                  onClick={() => (month ? onDay?.(b.key) : setMonth(b.key))}
                  className="flex h-full min-w-0 flex-col items-center justify-end gap-1 rounded-lg px-0 py-1 font-normal disabled:opacity-100"
                  title={`${b.label} ${hsNum(b.value)} ${unit}`}
                  data-testid={testId ? `${testId}-${b.key}` : undefined}
                >
                  <span className="text-[11px] tabular-nums text-foreground">{hsNum(b.value)}</span>
                  <span className={cn('block w-3/5 shrink-0 rounded-t-md', HOME_MAUVE.bar)} style={{ height: `${b.value ? Math.max(2, (b.value / max) * 100) : 0}px` }} />
                  <span className="text-[11px] text-muted-foreground">{b.label}</span>
                </Button>
              );
            })}
          </div>
        </div>
      )}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** แถบสัดส่วน (BU · ช่องทาง) — ป้าย · แถบ · เลข · % · กดแถว = `onOpen` */
export function ShareBars({ rows, unit, onOpen, testId }: { rows: readonly ShareRow[] | null; unit: string; onOpen?: (key: string) => void; testId?: string }) {
  if (rows === null) return <p className="py-6 text-center text-sm text-muted-foreground">กำลังโหลด</p>;
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">0 {unit}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.key}>
          <Button
            type="button"
            variant="ghost"
            disabled={!onOpen}
            onClick={() => onOpen?.(r.key)}
            className="grid h-auto w-full grid-cols-[6rem_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm font-normal disabled:opacity-100"
          >
            <span className="truncate">{r.label}</span>
            <span className={cn('block h-2 w-full overflow-hidden rounded-full', HOME_MAUVE.track)}>
              <span className={cn('block h-full rounded-full', HOME_MAUVE.bar)} style={{ width: `${(r.value / max) * 100}%` }} />
            </span>
            <span className="w-24 text-right tabular-nums">
              {hsNum(r.value)} <span className="text-xs text-muted-foreground">{r.pct}%</span>
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

export type HsColumn<T> = { key: string; head: React.ReactNode; cell: (row: T) => React.ReactNode; num?: boolean };

/** ตารางแบ่งหน้า 10 แถว — เปลี่ยน `resetKey` (ช่วง/BU/ตัวกรอง/คำค้น) = กลับหน้า 1 */
export function PagedTable<T>({
  rows,
  columns,
  rowKey,
  resetKey,
  empty = 'ไม่มีรายการ',
  testId,
}: {
  rows: readonly T[] | null;
  columns: ReadonlyArray<HsColumn<T>>;
  rowKey: (row: T, i: number) => string;
  resetKey?: string;
  empty?: string;
  testId?: string;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [resetKey]);
  if (rows === null) return <p className="py-6 text-center text-sm text-muted-foreground">กำลังโหลด</p>;
  const cur = pageOf(rows, page, HS_PAGE_SIZE);
  const first = (cur.page - 1) * HS_PAGE_SIZE + 1;
  return (
    <div className="min-w-0 space-y-3" data-testid={testId}>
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
            {cur.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-6 text-center text-muted-foreground">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              cur.rows.map((r, i) => (
                <TableRow key={rowKey(r, i)}>
                  {columns.map((c) => (
                    <TableCell key={c.key} className={cn(c.num && 'text-right tabular-nums')}>
                      {c.cell(r)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {rows.length > HS_PAGE_SIZE ? (
        <PagePager
          page={cur.page}
          pageCount={cur.pages}
          onPageChange={setPage}
          summary={`แสดง ${hsNum(first)}–${hsNum(first + cur.rows.length - 1)} จาก ${hsNum(rows.length)}`}
          testId={testId ? `${testId}-pager` : undefined}
        />
      ) : null}
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { DASH, TONE } from '@/lib/designTokens';
import { formatYmdDmyBe } from '@/lib/dateTh';
import { REQUEST_LEAD_KIND_HINT, REQUEST_LEAD_KIND_LABEL, REQUEST_LEAD_KIND_TONE, type RequestLeadKind } from '@/lib/requestLeadKind';
import { LEAD_AMOUNT_LABEL, NO_KEYER, STATUS_LEAD_ORDER, buildKeyerRows, type StatusLeadPanel, type StatusLeadRow } from '@/lib/dashboard/statusLeadPanel';
import { CANCEL_GROUP_LABEL, cancelReasonBreakdown, cancelTagKey, effectiveCancelReason, type CancelReasonGroup, type EffectiveCancelReason } from '@/lib/requestCancelReason';
import { useCancelReasons } from '@/lib/requestCancelReasonsApi';
import { CancelReasonCell, CancelReasonSummary } from '@/components/dashboard/analytics/DashboardCancelReasons';
import type { JobRequest } from '@/types';
import { fetchRequestStartDates, type RequestStartDates } from '@/lib/erpInformDatesApi';

/**
 * การ์ด "ใบขอเร่งด่วนแค่ไหน" ตอนกดกล่องบน Dashboard (เจ้าของ 29 ต.ค. 2569 แบบร่างที่เคาะ "ทำเลย" · ร่าง 2 "อันนั้นแก้เลย")
 * แถบ 3 ชนิด (กดกรองรายการได้ · ไม่มี % ตามเจ้าของ "เอา % ออก") + ตาราง "ใครคีย์" (กดชื่อกรองรายการ)
 * + รายการทีละใบ เลื่อนดูในกล่อง · ตัวคิด `statusLeadPanel.ts`
 */
const NUM = new Intl.NumberFormat('th-TH');
/** วาดรายการทีละก้อน — กล่อง "เข้ามา" ทั้งหมดมีหลายพันใบ วาดทีเดียวแล้วจอหน่วง */
const PAGE = 200;

/** เลขที่ใบขอที่ใช้ถาม ERP (ใบจาก throughput มีเลขดิบ · ใบจาก feed ใช้เลขบนใบ) */
const startKeyOf = (r: StatusLeadRow): string => (r.rawRequestNo ?? r.job?.request_no ?? r.requestNo ?? '').trim();

/**
 * ช่อง "วันที่เริ่มงาน" = วันที่คนที่หาได้เริ่มงานจริง (วันแจ้งเข้า ERP · เจ้าของ 2 ธ.ค. 2569 Choice "วันที่คนเริ่มงานจริง")
 * คนเดียว/วันเดียว = วันเดียว · หลายวัน = คนแรก – คนล่าสุด · ยังไม่มีคนเข้า = "—" · ยังโหลด = "…"
 */
function startDatesText(s: RequestStartDates | undefined, loaded: boolean, failed: boolean): string {
  if (!loaded) return failed ? 'โหลดไม่ได้' : '…';
  if (!s) return '—';
  return s.first === s.last ? formatYmdDmyBe(s.first) : `${formatYmdDmyBe(s.first)} – ${formatYmdDmyBe(s.last)}`;
}

export default function DashboardStatusLeadPanel({
  label,
  panel,
  amountLabel = 'เหลือหา',
  note,
  onClear,
  onOpenJob,
}: {
  /** ชื่อกล่องที่กด */
  label: string;
  panel: StatusLeadPanel;
  /** หัวคอลัมน์จำนวน (ขอ / หาได้ / ยกเลิก / ต้องหา) */
  amountLabel?: string;
  /** อัตราที่นับในกล่องแต่ลิสต์เป็นรายใบไม่ได้ */
  note?: string | null;
  onClear: () => void;
  onOpenJob?: (job: JobRequest) => void;
}) {
  const [kind, setKind] = useState<RequestLeadKind | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  /**
   * กล่องยกเลิก (หัวคอลัมน์ = "ยกเลิก") → แยกเหตุผล + ใส่เหตุผลบนใบ (เจ้าของ 24 พ.ย. 2569 · `requestCancelReason.ts`)
   * ดูจากหัวคอลัมน์ เพราะตัวเลือกกล่องอยู่ที่หน้า Dashboard (ไม่ต้องแตะหน้านั้น)
   */
  const cancelMode = amountLabel === LEAD_AMOUNT_LABEL.cancelled;
  const cancelData = useCancelReasons(cancelMode);
  const [reasonGroup, setReasonGroup] = useState<CancelReasonGroup | null>(null);
  const [reasonLabel, setReasonLabel] = useState<string | null>(null);
  const reasonOf = useMemo(() => {
    const out = new Map<string, EffectiveCancelReason>();
    if (!cancelMode) return out;
    const masters = cancelData.data?.reasons ?? [];
    const tags = new Map((cancelData.data?.tags ?? []).map((t) => [cancelTagKey(t.requestNo), t]));
    for (const r of panel.rows) {
      out.set(r.key, effectiveCancelReason({ code: r.stopCode, name: r.stopReason }, r.rawRequestNo ? tags.get(cancelTagKey(r.rawRequestNo)) : null, masters));
    }
    return out;
  }, [cancelMode, cancelData.data, panel.rows]);
  const reasonOfRow = (r: StatusLeadRow) => reasonOf.get(r.key) as EffectiveCancelReason;
  const breakdown = useMemo(
    () => (cancelMode ? cancelReasonBreakdown(panel.rows.map((r) => ({ reason: reasonOf.get(r.key) as EffectiveCancelReason, positions: r.amount }))) : null),
    [cancelMode, panel.rows, reasonOf],
  );
  /** กดกล่องแล้วแผงอยู่ไกลลงไป — เลื่อนจอมาให้เห็น (QA 30 ต.ค. 2569 · แผง remount ทุกครั้งที่เปลี่ยนกล่อง) */
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const keyers = useMemo(() => buildKeyerRows(panel.rows), [panel.rows]);
  const rows = panel.rows.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!person || (r.submittedBy || NO_KEYER) === person) &&
      (!cancelMode || ((!reasonGroup || reasonOfRow(r).group === reasonGroup) && (!reasonLabel || reasonOfRow(r).label === reasonLabel))),
  );
  const visible = rows.slice(0, shown);

  // วันที่เริ่มงานของใบที่อยู่บนจอ — ขอเฉพาะใบที่ยังไม่เคยขอ (กด "แสดงเพิ่ม" = ขอเพิ่มเฉพาะชุดใหม่)
  const [starts, setStarts] = useState<Map<string, RequestStartDates>>(() => new Map());
  const [startsAsked, setStartsAsked] = useState<Set<string>>(() => new Set());
  const [startsDone, setStartsDone] = useState<Set<string>>(() => new Set());
  const [startsFailed, setStartsFailed] = useState(false);
  const visibleKeys = visible.map(startKeyOf).filter(Boolean).join(',');
  useEffect(() => {
    const need = [...new Set(visibleKeys.split(',').filter((k) => k && !startsAsked.has(k)))];
    if (need.length === 0) return;
    setStartsAsked((prev) => new Set([...prev, ...need]));
    void fetchRequestStartDates(need).then((got) => {
      if (got === null) {
        setStartsFailed(true);
        return;
      }
      setStarts((prev) => new Map([...prev, ...got]));
      setStartsDone((prev) => new Set([...prev, ...need]));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ขอใหม่เมื่อใบบนจอเปลี่ยนเท่านั้น
  }, [visibleKeys]);
  const max = Math.max(1, ...STATUS_LEAD_ORDER.map((k) => panel.kinds[k].positions));

  return (
    <div ref={rootRef} className={cn('scroll-mt-20 space-y-3 p-4 sm:p-6', DASH.panel)} data-testid="dashboard-status-lead">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div>
          <p className={cn('text-lg font-medium', DASH.cellStrong)}>ชนิดใบขอ</p>
          <p className={cn('text-[11px]', DASH.muted)}>{label}</p>
          {note ? <p className={cn('text-[11px]', DASH.muted)}>{note}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <p className={cn('text-[11px]', DASH.muted)}>
            ทั้งหมด <span className={cn('text-base font-medium tabular-nums', DASH.cellStrong)}>{NUM.format(panel.total.positions)}</span> อัตรา ·{' '}
            <span className="font-medium tabular-nums">{NUM.format(panel.total.requests)}</span> ใบขอ
          </p>
          <Button type="button" variant="outline" size="xs" onClick={onClear} data-testid="dashboard-status-lead-clear">
            <X aria-hidden />
            ปิด
          </Button>
        </div>
      </div>

      <ul className="space-y-2">
        {STATUS_LEAD_ORDER.map((k) => {
          const tone = TONE[REQUEST_LEAD_KIND_TONE[k]];
          const v = panel.kinds[k];
          return (
            <li key={k}>
              <Button
                type="button"
                variant="ghost"
                title={REQUEST_LEAD_KIND_HINT[k]}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(kind === k ? null : k);
                  setShown(PAGE);
                }}
                className={cn('h-auto w-full flex-col items-stretch gap-1.5 whitespace-normal rounded-xl border px-3 py-2 text-left font-normal', tone.soft, tone.softHover, kind === k && 'ring-2 ring-ring')}
                data-testid={`dashboard-status-lead-${k}`}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="flex items-center gap-1.5">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', tone.dot)} aria-hidden />
                    <span className={cn('text-xs font-medium', tone.value)}>{REQUEST_LEAD_KIND_LABEL[k]}</span>
                  </span>
                  <span className={cn('text-[11px]', DASH.muted)}>
                    <span className={cn('text-base font-medium tabular-nums', tone.num)}>{NUM.format(v.positions)}</span> อัตรา · {NUM.format(v.requests)} ใบ
                  </span>
                </span>
                <span className="block h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className={cn('block h-full rounded-full', tone.dot)} style={{ width: `${(v.positions / max) * 100}%` }} />
                </span>
              </Button>
            </li>
          );
        })}
      </ul>

      {breakdown ? (
        <CancelReasonSummary
          breakdown={breakdown}
          group={reasonGroup}
          reason={reasonLabel}
          error={cancelData.error}
          onGroup={(g) => {
            setReasonGroup(g);
            setShown(PAGE);
          }}
          onReason={setReasonLabel}
        />
      ) : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">ใครคีย์ใบขอพวกนี้</p>
        <div className="max-h-72 overflow-auto rounded-xl border border-border" data-testid="dashboard-status-lead-keyers">
          <Table className="min-w-[36rem]">
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow className={DASH.tableHead}>
                <TableHead className="text-xs">คนกรอก</TableHead>
                <TableHead className="text-right text-xs">รวม (ใบ)</TableHead>
                {STATUS_LEAD_ORDER.map((k) => (
                  <TableHead key={k} className={cn('text-right text-xs', TONE[REQUEST_LEAD_KIND_TONE[k]].value)}>
                    {REQUEST_LEAD_KIND_LABEL[k]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {keyers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className={cn('py-4 text-center text-sm', DASH.muted)}>
                    ไม่มีใบขอ
                  </TableCell>
                </TableRow>
              ) : null}
              {keyers.map((k) => (
                <TableRow key={k.name} className={cn(person === k.name && 'bg-muted')} data-testid="dashboard-status-lead-keyer">
                  <TableCell className="text-sm">
                    <Button type="button" variant="link" size="xs" aria-pressed={person === k.name} className="h-auto p-0 text-left" onClick={() => {
                        setPerson(person === k.name ? null : k.name);
                        setShown(PAGE);
                      }}>
                      {k.name}
                    </Button>
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium tabular-nums">{NUM.format(k.total)}</TableCell>
                  {STATUS_LEAD_ORDER.map((kk) => (
                    <TableCell key={kk} className="text-right text-sm tabular-nums">
                      {NUM.format(k[kk])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {[kind ? REQUEST_LEAD_KIND_LABEL[kind] : 'ทุกชนิด', person, reasonLabel ?? (reasonGroup ? CANCEL_GROUP_LABEL[reasonGroup] : null)].filter(Boolean).join(' · ')} ·{' '}
          {NUM.format(rows.length)} ใบ
        </p>
        {kind || person || reasonGroup || reasonLabel ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setKind(null);
              setPerson(null);
              setReasonGroup(null);
              setReasonLabel(null);
              setShown(PAGE);
            }}
          >
            ล้างตัวกรอง
          </Button>
        ) : null}
      </div>
      {/* เลื่อนดูในกล่อง (เจ้าของ "ทำเป็น pagination ไม่ก็ให้เลื่อนลงได้ แบบนี้ยาวไป") */}
      <div className="max-h-96 overflow-auto rounded-xl border border-border" data-testid="dashboard-status-lead-list">
        <Table className={cancelMode ? 'min-w-[68rem]' : 'min-w-[56rem]'}>
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow className={DASH.tableHead}>
              <TableHead className="text-xs">ใบขอ</TableHead>
              <TableHead className="text-xs">วันที่กรอก</TableHead>
              <TableHead className="text-xs">คนกรอก</TableHead>
              <TableHead className="text-xs">หน่วยงาน</TableHead>
              <TableHead className="text-xs">สถานะ</TableHead>
              <TableHead className="text-xs">เร่งด่วน</TableHead>
              <TableHead className="text-xs">ต้องการคน</TableHead>
              <TableHead className="text-xs">วันที่เริ่มงาน</TableHead>
              <TableHead className="text-right text-xs">{amountLabel}</TableHead>
              {cancelMode ? <TableHead className="text-xs">เหตุผล</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cancelMode ? 10 : 9} className={cn('py-4 text-center text-sm', DASH.muted)}>
                  ไม่มีใบขอ
                </TableCell>
              </TableRow>
            ) : null}
            {visible.map((r) => {
              const tone = TONE[REQUEST_LEAD_KIND_TONE[r.kind]];
              return (
                // คีย์ = id ของใบ (ใบขอล่วงหน้าเลขซ้ำใบจริงได้ — คีย์ซ้ำแล้วแถวค้างตอนสลับกล่อง)
                <TableRow key={r.key} data-testid="dashboard-status-lead-row">
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {onOpenJob && r.job ? (
                      <Button type="button" variant="link" size="xs" className="h-auto p-0 tabular-nums" onClick={() => r.job && onOpenJob(r.job)}>
                        {r.requestNo}
                      </Button>
                    ) : (
                      r.requestNo
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">{formatYmdDmyBe(r.submitted)}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{r.submittedBy ?? '—'}</TableCell>
                  <TableCell className="min-w-48 text-sm">{r.unit}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{r.status}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    <span className={cn('inline-flex items-center gap-1.5', tone.value)}>
                      <span className={cn('h-2 w-2 rounded-full', tone.dot)} aria-hidden />
                      {REQUEST_LEAD_KIND_LABEL[r.kind]}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">{formatYmdDmyBe(r.required)}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums" data-testid="dashboard-status-lead-start">
                    {startDatesText(starts.get(startKeyOf(r)), startsDone.has(startKeyOf(r)), startsFailed)}
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium tabular-nums">{NUM.format(r.amount)}</TableCell>
                  {cancelMode ? (
                    <TableCell className="text-sm">
                      <CancelReasonCell
                        requestNo={r.rawRequestNo ?? null}
                        displayNo={r.requestNo}
                        reason={reasonOfRow(r)}
                        masters={cancelData.data?.reasons ?? []}
                        onSaved={cancelData.reload}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {rows.length > visible.length ? (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)} data-testid="dashboard-status-lead-more">
            แสดงเพิ่ม · เหลืออีก {NUM.format(rows.length - visible.length)} ใบ
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * ═══ กดกล่องแล้วดูลึกลงไปเรื่อย ๆ (เจ้าของ 24 ต.ค. 2569 *"visual control กดเพื่อดูรายละเอียด หรือ scale ไปเรื่อยๆ"*) ═══
 * แผงเดียว (ไม่ซ้อน Dialog) ซ้อนชั้นได้: กล่อง → รายใบ → กางดูใบ → ใบอื่นของเจ้าหน้าที่/หน่วยงานเดียวกัน → … · ย้อนกลับทีละชั้น
 * รายใบในแต่ละชั้นบวกกันเท่าเลขในกล่องที่กดมา (ชุดเดียวกับตัวนับ `requestFlowRole` / `byOwner` / `costliest`)
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DRILL_SORTS, NO_REASON, chargesToday, drillRowsOf, perDayOf, type DrillSort } from '@/lib/homeExec';
import type { MoneyRequest } from '@/lib/homeMoney';
import { PREQUEST_LEDGER_PREFIX, ledgerJobIdOf } from '@/lib/requestPenaltyLedger';
import { requestPathOfJobId } from '@/lib/jobNavigation';
import { thaiDate } from '@/lib/periodPick';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const NUM = new Intl.NumberFormat('th-TH');
const BAHT = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
/** ยอดในช่วงเป็นสตางค์ ตรงกับการ์ดหน้าหลัก (470,782.19) — แถวไล่บวกกลับได้ลงตัว */
const BAHT2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MONTH = new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export type DrillLevel = {
  title: string;
  sub?: string;
  rows?: MoneyRequest[];
  /** ลูกค้าหักเงินรายเดือน (กล่องลูกค้าหักจริง) */
  months?: Array<{ ym: string; amount: number; receipts: number }>;
  /** ใบที่กางไว้ตอนเปิดชั้นนี้ */
  expand?: string | null;
  /** แยกเหตุผล (กล่องยกเลิก) — กดเหตุผลแล้วลงไปดูเฉพาะใบของเหตุผลนั้น · `unit` = ใบ/คน */
  reasons?: { unit: string; items: Array<{ label: string; n: number }> };
};

export function useDrill() {
  const [stack, setStack] = useState<DrillLevel[]>([]);
  return {
    stack,
    open: (lv: DrillLevel) => setStack([lv]),
    push: (lv: DrillLevel) => setStack((s) => [...s, lv]),
    back: () => setStack((s) => s.slice(0, -1)),
    close: () => setStack([]),
  };
}

export default function ExecDrill({
  drill,
  all,
  today,
  contentStyle,
  stageOf,
}: {
  drill: ReturnType<typeof useDrill>;
  /** ทุกใบของช่วง — ไว้กดลึกไปใบอื่นของเจ้าหน้าที่/หน่วยงานเดียวกัน */
  all: readonly MoneyRequest[];
  today: string;
  /** ธีมของหน้าที่เปิด (แผงอยู่นอกกล่องของหน้า · โฉมต้นแบบ ?home=v5 ส่งตัวแปรธีมมาให้) */
  contentStyle?: React.CSSProperties;
  /** ใบถึงขั้นไหน (หน้าหลัก 10 พ.ย. 2569) — undefined = กำลังอ่าน · null = ไม่มีขั้น (จบแล้ว/ไม่อยู่ในชุด) · ไม่ส่ง = ไม่มีบรรทัดนี้ */
  stageOf?: (r: MoneyRequest) => string | null | undefined;
}) {
  const lv = drill.stack[drill.stack.length - 1] ?? null;
  const navigate = useNavigate();
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  // ค้นหา + เรียง (ชุดส่งต่อ G04) — เปลี่ยนชั้น = ล้างทั้งคู่ (ไม่ค้างคำค้นของรายการก่อน)
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<DrillSort>('default');
  const levelKey = `${drill.stack.length}|${lv?.title ?? ''}`;
  const [seenKey, setSeenKey] = useState(levelKey);
  if (seenKey !== levelKey) {
    setSeenKey(levelKey);
    setOpenRow(lv?.expand ?? null);
    setLimit(50);
    setQ('');
    setSort('default');
  }
  const rows = lv?.rows ?? [];
  const shown = drillRowsOf(rows, q, sort, today);
  // รวมจากเลขที่แถวโชว์ (ปัดทีละใบ) — เดิมรวมก่อนปัด หัวกับผลบวกแถวต่างกัน 2 บาท (QA 15 พ.ย. 2569)
  const sumPerDay = rows.reduce((a, r) => a + (chargesToday(r, today) ? Math.round(perDayOf(r)) : 0), 0);
  const sameUnit = rows.length > 1 && rows.every((r) => r.unit === rows[0].unit);
  /** ยอดในช่วงของใบ — แถวโชว์เลขนี้ด้วย ไล่บวกกลับเป็นยอดบนหัวได้ (QA 15 พ.ย. 2569: เดิมแถวมีแค่เสียวันละ) */
  const moneyOf = (r: (typeof rows)[number]) => Math.round((r.amount.need.fine + r.amount.need.deduct) * 100) / 100;
  const sumMoney = rows.reduce((a, r) => a + moneyOf(r), 0);

  return (
    <Sheet open={drill.stack.length > 0} onOpenChange={(o) => !o && drill.close()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl" style={contentStyle} data-testid="exec-drill">
        <SheetHeader className="space-y-1 text-left">
          {drill.stack.length > 1 ? (
            <Button type="button" variant="ghost" size="sm" className="w-fit gap-1 px-0" onClick={drill.back} data-testid="exec-drill-back">
              <ArrowLeft aria-hidden /> ย้อนกลับ
            </Button>
          ) : null}
          <SheetTitle>{lv?.title}</SheetTitle>
          <SheetDescription className="tabular-nums">
            {lv?.months
              ? `${NUM.format(lv.months.length)} เดือน`
              : `${NUM.format(rows.length)} ใบ · เสียวันละ ${BAHT.format(sumPerDay)} บาท · ยอดในช่วง ${BAHT2.format(sumMoney)} บาท`}
            {lv?.sub ? ` · ${lv.sub}` : ''}
          </SheetDescription>
        </SheetHeader>

        {lv?.reasons ? (
          <Table className="mt-4" data-testid="exec-drill-reasons">
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">เหตุผล</TableHead>
                <TableHead className="whitespace-nowrap text-right text-xs">{lv.reasons.unit}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lv.reasons.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={2} className="text-center text-sm text-muted-foreground">
                    0
                  </TableCell>
                </TableRow>
              ) : (
                lv.reasons.items.map((it) => (
                  <TableRow
                    key={it.label}
                    className="cursor-pointer"
                    onClick={() =>
                      drill.push({
                        title: `${lv.title} · ${it.label}`,
                        rows: rows.filter((r) => (r.stopReason?.trim() || NO_REASON) === it.label),
                        expand: null,
                      })
                    }
                    data-testid="exec-drill-reason"
                  >
                    <TableCell className="text-sm text-foreground">{it.label}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{NUM.format(it.n)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : null}

        {lv?.months ? (
          <Table className="mt-4">
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">เดือน</TableHead>
                <TableHead className="text-right text-xs">ใบรับเงิน</TableHead>
                <TableHead className="text-right text-xs">ลูกค้าหัก (บาท)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lv.months.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-sm text-muted-foreground">
                    0 บาท
                  </TableCell>
                </TableRow>
              ) : (
                lv.months.map((m) => (
                  <TableRow key={m.ym}>
                    <TableCell>{MONTH.format(new Date(`${m.ym}-01T00:00:00Z`))}</TableCell>
                    <TableCell className="text-right tabular-nums">{NUM.format(m.receipts)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{BAHT.format(m.amount)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : (
          <div className="mt-4 overflow-x-auto">
            {rows.length > 1 ? (
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setLimit(50);
                  }}
                  placeholder="ค้นหา หน่วยงาน ตำแหน่ง เลขใบ เจ้าหน้าที่"
                  aria-label="ค้นหาใบในรายการ"
                  className="h-9 min-w-0 flex-1"
                  data-testid="exec-drill-search"
                />
                <Select value={sort} onValueChange={(v) => setSort(v as DrillSort)}>
                  <SelectTrigger className="h-9 w-full sm:w-56 sm:shrink-0" aria-label="เรียงใบ" data-testid="exec-drill-sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRILL_SORTS.map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {q.trim() ? <span className="text-xs tabular-nums text-muted-foreground">เจอ {NUM.format(shown.length)} ใบ</span> : null}
              </div>
            ) : null}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">ใบขอ</TableHead>
                  <TableHead className="hidden whitespace-nowrap text-xs sm:table-cell">เจ้าหน้าที่</TableHead>
                  <TableHead className="hidden whitespace-nowrap text-right text-xs sm:table-cell">ขาด (คน)</TableHead>
                  <TableHead className="hidden whitespace-nowrap text-right text-xs sm:table-cell">เสียวันละ (บาท)</TableHead>
                  <TableHead className="hidden whitespace-nowrap text-right text-xs sm:table-cell">ยอดในช่วง (บาท)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">
                      {rows.length === 0 ? 'ไม่มีใบ' : 'ไม่เจอใบที่ค้นหา'}
                    </TableCell>
                  </TableRow>
                ) : (
                  shown.slice(0, limit).flatMap((r) => {
                    const isOpen = openRow === r.requestNo;
                    const missing = Math.max(0, r.qty - r.filled);
                    const late = chargesToday(r, today);
                    const out = [
                      <TableRow
                        key={r.requestNo}
                        className="cursor-pointer"
                        onClick={() => setOpenRow(isOpen ? null : r.requestNo)}
                        data-testid="exec-drill-row"
                      >
                        <TableCell className="min-w-0">
                          <span className="flex items-start gap-2">
                            <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 transition-transform', !isOpen && '-rotate-90')} aria-hidden />
                            <span>
                              <span className="block text-sm text-foreground">{(sameUnit ? [r.position] : [r.unit, r.position]).filter(Boolean).join(' · ')}</span>
                              {r.place ? <span className="block text-xs text-muted-foreground">{r.place}</span> : null}
                              <span className="block text-xs tabular-nums text-muted-foreground">{r.requestNo}</span>
                              {stageOf ? (
                                <span className="block text-xs text-foreground" data-testid="exec-drill-stage">
                                  {(() => {
                                    const st = stageOf(r);
                                    return st === undefined ? 'กำลังดูว่าถึงขั้นไหน…' : st === null ? null : `ขั้น: ${st}`;
                                  })()}
                                </span>
                              ) : null}
                              {/* มือถือ: 3 ช่องขวาซ่อน ⇒ บอกในบรรทัดนี้แทน (ตรวจจอ 375 · 25 ต.ค. 2569) */}
                              <span className="block text-xs tabular-nums text-muted-foreground sm:hidden">
                                {r.owner ?? '—'} · ขาด {r.open ? NUM.format(missing) : '0'} คน ·{' '}
                                <span className={late ? TONE.danger.value : undefined}>เสียวันละ {late ? BAHT.format(perDayOf(r)) : '0'}</span>
                                {' · '}ในช่วง {BAHT2.format(moneyOf(r))}
                              </span>
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{r.owner ?? <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell className="hidden text-right tabular-nums sm:table-cell">{r.open ? NUM.format(missing) : '0'}</TableCell>
                        <TableCell className={cn('hidden text-right tabular-nums sm:table-cell', late ? TONE.danger.value : 'text-muted-foreground')}>
                          {late ? BAHT.format(perDayOf(r)) : '0'}
                        </TableCell>
                        <TableCell className="hidden text-right tabular-nums sm:table-cell" data-testid="exec-drill-money">
                          {BAHT2.format(moneyOf(r))}
                        </TableCell>
                      </TableRow>,
                    ];
                    if (isOpen) {
                      const a = r.amount.need;
                      out.push(
                        <TableRow key={`${r.requestNo}-d`} data-testid="exec-drill-detail">
                          <TableCell colSpan={5} className="bg-muted/40">
                            <div className="space-y-3 p-1 text-xs text-muted-foreground">
                              <div className="grid grid-cols-1 gap-x-6 gap-y-1 tabular-nums sm:grid-cols-3">
                                <span>วันคีย์ {thaiDate(r.keyYmd)}</span>
                                <span>วันที่ต้องการ {r.needYmd ? thaiDate(r.needYmd) : '—'}</span>
                                <span>{r.endYmd ? `จบ ${thaiDate(r.endYmd)}` : r.open ? 'ยังเปิด' : 'ได้คนครบ'}</span>
                                {r.stopReason ? <span>เหตุผล {r.stopReason}</span> : null}
                                <span>
                                  ได้คน {NUM.format(r.filled)}/{NUM.format(r.qty)}
                                </span>
                                <span>หาได้ใน {r.speedDays == null ? '—' : `${NUM.format(r.speedDays)} วัน`}</span>
                                <span>ช้ากว่าที่ต้องการ {r.lateDays == null ? '—' : `${NUM.format(r.lateDays)} วัน`}</span>
                                <span>
                                  อัตราต่อคน {BAHT.format(r.finePerDay)} / {BAHT.format(r.deductPerDay)} บาท
                                </span>
                                <span>โดนในช่วง {NUM.format(a.days)} วัน · {NUM.format(a.personDays)} คน-วัน</span>
                                {/* คนแทน + เงื่อนไขสัญญา (ชุดส่งต่อ 10 พ.ย. 2569 H03) — ไม่รู้ = บอกว่าไม่รู้ ไม่เดา */}
                                <span>
                                  ส่งคนแทน {NUM.format(a.coveredDays ?? 0)} วัน · หักแล้ว {NUM.format(a.coveredPersonDays)} คน-วัน
                                </span>
                                <span>
                                  สัญญาส่งคนแทน{' '}
                                  {r.replaceAccepted == null ? 'ไม่รู้' : r.replaceAccepted ? `ได้${r.replaceWindow ? ` · ${r.replaceWindow}` : ''}` : 'ไม่ได้'}
                                </span>
                                <span>
                                  ค่าปรับ {BAHT.format(a.fine)} · ลดมูลค่า {BAHT.format(a.deduct)} บาท
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {/* ไปทำงานกับใบนี้ต่อ (เจ้าของ 9 พ.ย. 2569 "ถ้าใบก็ต้องใบ") — หน้าใบขอ ใบจริง/ใบขอชั่วคราว */}
                                <Button
                                  type="button"
                                  size="xs"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate(requestPathOfJobId(ledgerJobIdOf({ requestNo: r.requestNo, prequest: r.requestNo.startsWith(PREQUEST_LEDGER_PREFIX) })));
                                  }}
                                  data-testid="exec-drill-open-request"
                                >
                                  เปิดใบขอ
                                </Button>
                                {r.owner ? (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      drill.push({ title: `ใบของ ${r.owner}`, rows: all.filter((x) => x.owner === r.owner), expand: null });
                                    }}
                                  >
                                    ใบอื่นของ {r.owner}
                                  </Button>
                                ) : null}
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    drill.push({ title: `ใบของ ${r.unit}`, rows: all.filter((x) => x.unit === r.unit), expand: null });
                                  }}
                                >
                                  ใบอื่นของหน่วยงานนี้
                                </Button>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>,
                      );
                    }
                    return out;
                  })
                )}
              </TableBody>
            </Table>
            {shown.length > limit ? (
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setLimit((n) => n + 50)}>
                ดูเพิ่ม ({NUM.format(shown.length - limit)} ใบ)
              </Button>
            ) : null}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

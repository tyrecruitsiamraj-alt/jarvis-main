import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { CHART, DASH, TONE } from '@/lib/designTokens';
import { TH_MONTH_SHORT } from '@/lib/periodPick';
import type { FlowMonthRow } from '@/lib/dashboard/workFlow';

/**
 * กด "ใบขอทั้งหมด" ของสถานะทำงาน = เทียบรายเดือนด้วยสมการเดียวกับกล่อง (เจ้าของ Choice 9 ธ.ค. 2569)
 * ต่อเดือน ยกมา + ขอใหม่ + ขอคนแทน − ปิดแล้ว − ยกเลิก = เหลือหา · เหลือหาปลายเดือน = ยกมาของเดือนถัดไป
 * แถวรวม: ยกมา = เดือนแรก · เหลือหา = เดือนสุดท้าย ⇒ เท่ากล่องบนจอ · ตัวคิด `buildFlowMonths` · ทางถอยแบบเดิม `DashboardWorkMonths`
 * กดแท่งหรือแถวเดือน = ทั้งหน้าเป็นเดือนนั้น
 */
const NUM = new Intl.NumberFormat('th-TH');
const monthText = (ym: string) => `${TH_MONTH_SHORT[Number(ym.slice(5, 7)) - 1]} ${Number(ym.slice(0, 4)) + 543}`;

export default function DashboardWorkFlowMonths({
  label,
  rows,
  onMonthClick,
  onClear,
}: {
  label: string;
  rows: readonly FlowMonthRow[];
  onMonthClick?: (monthStartYmd: string, label: string) => void;
  onClear: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const total = {
    carryIn: rows[0]?.carryIn ?? 0,
    newPositions: rows.reduce((n, r) => n + r.newPositions, 0),
    replacement: rows.reduce((n, r) => n + r.replacement, 0),
    found: rows.reduce((n, r) => n + r.found, 0),
    cancelled: rows.reduce((n, r) => n + r.cancelled, 0),
    remaining: rows[rows.length - 1]?.remaining ?? 0,
  };
  const chart = rows.map((r) => ({ month: r.month, เดือน: monthText(r.month), ขอใหม่: r.newPositions, ปิดแล้ว: r.found, ยกเลิก: r.cancelled }));
  const pick = (ym: string) => onMonthClick?.(`${ym}-01`, monthText(ym));
  const cells = (r: Omit<FlowMonthRow, 'month'>, strong = false) =>
    (
      [
        [r.carryIn, ''],
        [r.newPositions, TONE.info.value],
        [r.replacement, TONE.info.value],
        [r.found, TONE.success.value],
        [r.cancelled, TONE.danger.value],
        [r.remaining, ''],
      ] as const
    ).map(([v, tone], i) => (
      <TableCell key={i} className={cn('text-right text-sm tabular-nums', strong ? 'font-medium' : tone)}>
        {NUM.format(v)}
      </TableCell>
    ));

  return (
    <div ref={rootRef} className={cn('scroll-mt-20 space-y-4 p-4 sm:p-6', DASH.panel)} data-testid="dashboard-work-months">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div>
          <p className={cn('text-lg font-medium', DASH.cellStrong)}>เทียบรายเดือน</p>
          <p className={cn('text-[11px]', DASH.muted)}>{label} · ยกมา + ขอใหม่ + ขอคนแทน − ปิดแล้ว − ยกเลิก = เหลือหา (อัตรา)</p>
        </div>
        <Button type="button" variant="outline" size="xs" onClick={onClear} data-testid="dashboard-work-months-clear">
          <X aria-hidden />
          ปิด
        </Button>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART.gridStroke} strokeOpacity={CHART.gridOpacity} vertical={false} />
            <XAxis dataKey="เดือน" tick={{ fontSize: 11, fill: CHART.axisFill }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fontSize: 11, fill: CHART.axisFill }} tickLine={false} axisLine={false} width={48} />
            <Tooltip {...CHART.tooltip} cursor={CHART.cursorBar} formatter={(v: number, name: string) => [`${NUM.format(v)} อัตรา`, name]} />
            <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" />
            {(
              [
                ['ขอใหม่', TONE.info.hex],
                ['ปิดแล้ว', TONE.success.hex],
                ['ยกเลิก', TONE.danger.hex],
              ] as const
            ).map(([key, fill]) => (
              <Bar
                key={key}
                dataKey={key}
                fill={fill}
                radius={[4, 4, 0, 0]}
                fillOpacity={0.5}
                animationDuration={CHART.animationDuration}
                className={onMonthClick ? 'cursor-pointer' : undefined}
                onClick={(d: { payload?: { month?: string } }) => (d?.payload?.month ? pick(d.payload.month) : undefined)}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">เดือน</TableHead>
              <TableHead className="text-right text-xs">ยกมา</TableHead>
              <TableHead className="text-right text-xs">+ ขอใหม่</TableHead>
              <TableHead className="text-right text-xs">+ ขอคนแทน</TableHead>
              <TableHead className="text-right text-xs">− ปิดแล้ว</TableHead>
              <TableHead className="text-right text-xs">− ยกเลิก</TableHead>
              <TableHead className="text-right text-xs">= เหลือหา</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.month}
                className={onMonthClick ? 'cursor-pointer' : undefined}
                onClick={() => pick(r.month)}
                data-testid={`dashboard-work-month-${r.month}`}
              >
                <TableCell className={cn('text-sm', DASH.cellStrong)}>{monthText(r.month)}</TableCell>
                {cells(r)}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="text-sm font-medium">รวม</TableCell>
              {cells(total, true)}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}

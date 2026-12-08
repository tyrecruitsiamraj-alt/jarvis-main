/**
 * ═══ ใบขอบนหน้าโพสต์ประกาศแบบอ่านง่าย — ตาราง / การ์ดสั้น (เจ้าของ 8 ธ.ค. 2569) ═══
 * > *"ออกแบบให้ดูง่ายกว่านี้ได้ไหม ฉันว่ามันดูยากๆ ดูงงๆ"* · *"มันไม่ Friendly กับ user"*
 * > *"ขอแบบกดเล่นดูได้ ที่ถ้าเลือกแล้วระบบจะได้แบบนั้นเลย"*
 * การ์ดเดิม 1 ใบสูงเกือบ 2 จอ (รายละเอียดงานเต็ม + ตัวเลข 9 ช่อง + ปุ่ม 3 ปุ่ม) ⇒ สองแบบนี้ตัดรายละเอียดงานออก
 * (ดูได้ในป๊อปประกาศ) แล้วบอก "ต้องทำต่อ" แทน · ตัวเลขชุดเดียวกับการ์ดเดิม (props เดียวกับ `BoardJobCard`)
 * กดตัวเลข = เปิดป๊อปของใบนี้ที่แท็บนั้น · กดป้ายต้องทำต่อ = ไปทำเรื่องนั้น · กดชื่อใบ = ป๊อปประกาศ
 */
import React from 'react';
import { FileSpreadsheet, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';
import PrequestBadge from '@/components/jobs/PrequestBadge';
import NewBadge from '@/components/common/NewBadge';
import type { BoardActionTab } from '@/components/jobs/BoardCardActions';
import type { BoardJobCardProps } from '@/components/jobs/BoardJobCard';
import { useRecruiterContact } from '@/hooks/useRecruiterContact';
import { boardTodoOf, type BoardTodo } from '@/lib/boardTodo';
import { postGroupBuckets } from '@/lib/jobPostActions';
import { readinessActionText } from '@/lib/publishReadiness';
import { getJobAgeChipInfo, JOB_AGE_CHIP_META } from '@/lib/jobUrgency';
import { jobBoardCardTitle } from '@/lib/unitRequestDisplay';
import { publicJobTitle } from '@/lib/publicJobTitle';
import { isNewRequestDate } from '@/lib/newBadge';
import { DASH, TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const th = (n: number) => n.toLocaleString('th-TH');

/** ตัวเลขชุดเดียวของทั้งสองแบบ · null = ยังโหลดไม่มา (ขีด) */
function numbersOf(p: BoardJobCardProps) {
  const a = p.actions ?? null;
  const g = p.postGroups?.mine ? postGroupBuckets(p.postGroups.mine.total, p.postGroups.mine.counts) : null;
  return {
    autopostOrdered: a ? a.autopost.orders > 0 : null,
    posted: g ? g.posted : a ? 0 : null,
    waiting: g ? g.waiting : a ? 0 : null,
    failed: g ? g.failed : a ? 0 : null,
    manualPosted: a ? a.manual.posted : null,
    manualLinks: a ? a.manual.links : null,
    manualApplied: a ? a.manual.applicants : null,
    scrapOrdered: a ? a.scrap.orders > 0 : null,
    scrapDone: a ? a.scrap.done ?? 0 : null,
  };
}

function useTodo(p: BoardJobCardProps): BoardTodo[] {
  const contact = useRecruiterContact(p.job.recruiter_contact ? null : p.job.recruiter_name);
  return boardTodoOf({
    job: p.job,
    readiness: p.readiness,
    actions: p.actions,
    postGroups: p.postGroups?.mine ?? null,
    applicants: p.applicants,
    ai: p.ai,
    hasContact: Boolean(p.job.recruiter_contact ?? contact),
    closed: p.closed,
  });
}

function go(p: BoardJobCardProps, target: BoardTodo['target'] | BoardActionTab) {
  if (target === 'posting') return p.onOpen(p.job);
  if (target === 'applicants') return p.onApplicants(p.job);
  return p.onActions?.(p.job, target);
}

const stop = (fn: () => void) => (e: React.MouseEvent) => {
  e.stopPropagation();
  fn();
};

function TodoChips({ p, todo }: { p: BoardJobCardProps; todo: BoardTodo[] }) {
  if (p.closed) return null;
  if (todo.length === 0) return <span className={cn('text-sm', DASH.muted)}>ไม่มี</span>;
  return (
    <div className="flex flex-wrap gap-1" data-testid="board-todo">
      {todo.map((t) => (
        <button key={t.key} type="button" onClick={stop(() => go(p, t.target))} className={cn(TONE[t.tone].chip, 'hover:underline')}>
          {t.text}
        </button>
      ))}
    </div>
  );
}

function Head({ p }: { p: BoardJobCardProps }) {
  const age = getJobAgeChipInfo(p.job);
  return (
    <div className="min-w-0 space-y-0.5">
      <PrequestBadge job={p.job} />
      <p className="line-clamp-1 font-medium text-foreground">
        {jobBoardCardTitle(p.job)}
        {isNewRequestDate(p.job.request_date) ? <NewBadge /> : null}
      </p>
      <p className="line-clamp-1 text-sm font-medium text-primary">{publicJobTitle(p.job)}</p>
      <div className="flex flex-wrap items-center gap-1">
        {p.job.urgency === 'urgent' ? <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">ฉุกเฉิน</span> : null}
        <span className={cn('rounded-md border px-1.5 py-0.5 text-xs font-medium', JOB_AGE_CHIP_META[age.level].chipCls)} title={age.title}>
          {age.cardText}
        </span>
      </div>
    </div>
  );
}

/** ช่องตัวเลข เลขบน คำล่าง · กดได้เมื่อมี `onClick` */
function Num({ value, label, tone, onClick }: { value: number | null; label: string; tone?: 'success' | 'warn' | 'danger'; onClick?: () => void }) {
  const cls = cn('text-base font-medium tabular-nums', value && tone ? TONE[tone].value : value ? 'text-foreground' : 'text-muted-foreground');
  const body = (
    <>
      <span className={cls}>{value === null ? '—' : th(value)}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={stop(onClick)} className="flex min-w-12 flex-col items-center rounded-lg px-1 py-0.5 hover:bg-muted/60">
      {body}
    </button>
  ) : (
    <span className="flex min-w-12 flex-col items-center px-1 py-0.5">{body}</span>
  );
}

function Applicants({ p }: { p: BoardJobCardProps }) {
  if (p.applicants === null) return <Skeleton className="h-5 w-16" aria-label="กำลังโหลดผู้สมัคร" />;
  if (p.applicants === 'error') return <span className={cn('text-sm', TONE.warn.value)}>โหลดไม่ได้</span>;
  return (
    <div className="space-y-0.5">
      {p.applicants > 0 ? (
        <button type="button" onClick={stop(() => p.onApplicants(p.job))} className="whitespace-nowrap text-sm font-medium text-foreground hover:text-primary hover:underline">
          {th(p.applicants)} คน
        </button>
      ) : (
        <span className={cn('whitespace-nowrap text-sm', DASH.muted)}>0 คน</span>
      )}
      {p.applicants > 0 && p.ai && p.ai.total > 0 ? (
        <p className={cn('whitespace-nowrap text-xs', p.ai.sent >= p.ai.total ? TONE.success.value : TONE.warn.value)}>
          ส่ง AI แล้ว {th(p.ai.sent)}/{th(p.ai.total)}
        </p>
      ) : null}
    </div>
  );
}

function Buttons({ p }: { p: BoardJobCardProps }) {
  if (p.closed) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {p.onAutopost ? (
        <Button type="button" size="xs" data-testid="board-lite-post" onClick={stop(() => p.onAutopost?.(p.job))} className="rounded-lg">
          <Megaphone aria-hidden />
          โพสต์
        </Button>
      ) : null}
      {p.onImport ? (
        <Button type="button" size="xs" variant="outline" onClick={stop(() => p.onImport?.(p.job))} className="rounded-lg">
          <FileSpreadsheet aria-hidden />
          Excel
        </Button>
      ) : null}
      <Button type="button" size="xs" variant="outline" onClick={stop(() => p.onOpen(p.job))} className="rounded-lg">
        {readinessActionText(p.readiness)}
      </Button>
    </div>
  );
}

/** หัวตารางของแบบตาราง — คอลัมน์ตรงกับ `BoardJobRow` */
export const BOARD_TABLE_HEADS = ['ใบขอ', 'ต้องทำต่อ', 'Autopost (กลุ่ม)', 'โพสต์เอง', 'Scrap', 'ผู้สมัคร', ''] as const;

/** แบบตาราง: 1 ใบขอ = 1 แถว */
export function BoardJobRow(p: BoardJobCardProps) {
  const todo = useTodo(p);
  const n = numbersOf(p);
  return (
    <TableRow className="cursor-pointer align-top" onClick={() => p.onOpen(p.job)} data-testid="board-lite-row">
      <TableCell className="w-64 max-w-64 p-3">
        <Head p={p} />
      </TableCell>
      <TableCell className="w-56 p-3">
        <TodoChips p={p} todo={todo} />
      </TableCell>
      <TableCell className="p-3">
        {n.autopostOrdered === false ? (
          <button type="button" onClick={stop(() => go(p, 'autopost'))} className={cn('text-sm hover:underline', DASH.muted)}>
            ยังไม่สั่ง
          </button>
        ) : (
          <div className="flex">
            <Num value={n.posted} label="ขึ้นแล้ว" tone="success" onClick={() => go(p, 'autopost')} />
            <Num value={n.waiting} label="รอ" tone="warn" onClick={() => go(p, 'autopost')} />
            <Num value={n.failed} label="ไม่สำเร็จ" tone="danger" onClick={() => go(p, 'autopost')} />
          </div>
        )}
      </TableCell>
      <TableCell className="p-3">
        {n.manualLinks === 0 ? (
          <button type="button" onClick={stop(() => go(p, 'manual'))} className={cn('text-sm hover:underline', DASH.muted)}>
            ยังไม่โพสต์
          </button>
        ) : (
          <div className="flex">
            <Num value={n.manualPosted} label="โพสต์" tone="success" onClick={() => go(p, 'manual')} />
            <Num value={n.manualApplied} label="กรอก" tone="success" onClick={() => go(p, 'manual')} />
          </div>
        )}
      </TableCell>
      <TableCell className="p-3">
        {n.scrapOrdered === false ? (
          <button type="button" onClick={stop(() => go(p, 'scrap'))} className={cn('text-sm hover:underline', DASH.muted)}>
            ยังไม่สั่ง
          </button>
        ) : (
          <Num value={n.scrapDone} label="สำเร็จ" tone="success" onClick={() => go(p, 'scrap')} />
        )}
      </TableCell>
      <TableCell className="p-3">
        <Applicants p={p} />
      </TableCell>
      <TableCell className="p-3">
        <Buttons p={p} />
      </TableCell>
    </TableRow>
  );
}

/** แบบการ์ดสั้น: หัว · ต้องทำต่อ · ตัวเลข 4 ช่อง · ปุ่ม */
export function BoardJobCompactCard(p: BoardJobCardProps) {
  const todo = useTodo(p);
  const n = numbersOf(p);
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={() => p.onOpen(p.job)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          p.onOpen(p.job);
        }
      }}
      data-testid="board-lite-card"
      className="flex h-full cursor-pointer flex-col gap-2 rounded-2xl p-3 shadow-sm transition-colors hover:border-primary/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <Head p={p} />
      <TodoChips p={p} todo={todo} />
      <div className="mt-auto grid grid-cols-4 divide-x divide-border rounded-xl bg-muted/40 py-1">
        <Num value={n.posted} label="Autopost" tone="success" onClick={() => go(p, 'autopost')} />
        <Num value={n.manualPosted} label="โพสต์เอง" tone="success" onClick={() => go(p, 'manual')} />
        <Num value={n.scrapDone} label="Scrap" tone="success" onClick={() => go(p, 'scrap')} />
        <Num
          value={typeof p.applicants === 'number' ? p.applicants : null}
          label="ผู้สมัคร"
          onClick={typeof p.applicants === 'number' && p.applicants > 0 ? () => p.onApplicants(p.job) : undefined}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('text-xs', p.ai && p.ai.total > 0 ? (p.ai.sent >= p.ai.total ? TONE.success.value : TONE.warn.value) : DASH.muted)}>
          {p.ai && p.ai.total > 0 ? `ส่ง AI แล้ว ${th(p.ai.sent)}/${th(p.ai.total)}` : ' '}
        </span>
        <Buttons p={p} />
      </div>
    </Card>
  );
}

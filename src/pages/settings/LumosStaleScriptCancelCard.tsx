/**
 * ═══ ตั้งค่า › เชื่อมระบบภายนอก — สายบทเก่าที่ค้างที่ Lumos 19 สาย (เจ้าของ 11 ธ.ค. 2569 Choice "ทำปุ่ม 19 สาย") ═══
 * เห็นรายการก่อนกด · กดแล้วยกเลิกทีละสายจนครบ หรือหยุดเมื่อ Lumos ยกเลิกไม่ตรงสาย · แอดมินเท่านั้น
 * ไม่แตะคิว ใบสมัคร หรือการพักเบอร์ · ที่มา/กติกาดู `api/_lib/lumosStaleScriptCancel.ts`
 */
import React, { useCallback, useEffect, useState } from 'react';
import { PhoneOff } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/apiFetch';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const NUM = new Intl.NumberFormat('th-TH');
const WHEN = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });

type Outcome = 'verified' | 'not_found' | 'refused' | 'sending' | 'checking' | 'mismatch' | 'no_id' | 'error';
type Row = {
  queueId: number;
  name: string | null;
  jobRef: string;
  callbackAt: string | null;
  blocked: string | null;
  last: { outcome: Outcome; at: string; error: string | null } | null;
};
type Step = { kind: 'done' } | { kind: 'stopped'; reason: string } | { kind: 'step' };

const OUTCOME_TEXT: Record<Outcome, string> = {
  verified: 'ยกเลิกแล้ว',
  not_found: 'Lumos ไม่มีสายนี้แล้ว',
  refused: 'Lumos ไม่รับคำสั่ง',
  sending: 'หยุด · ยิงแล้วจดผลไม่ได้',
  checking: 'รอ Lumos ตอบ',
  mismatch: 'หยุด · Lumos ยกเลิกไม่ตรงสาย',
  no_id: 'หยุด · Lumos ไม่บอกว่ายกเลิกสายไหน',
  error: 'หยุด · ยิงไม่สำเร็จ',
};
const DONE: ReadonlySet<Outcome> = new Set(['verified', 'not_found', 'refused']);
const STOP: ReadonlySet<Outcome> = new Set(['sending', 'mismatch', 'no_id', 'error']);

const outcomeTone = (o: Outcome) => (o === 'verified' ? TONE.success.value : STOP.has(o) ? TONE.danger.value : 'text-muted-foreground');
const jobNo = (ref: string) => ref.replace(/^siamraj-(sql|pre):/, '');

const LumosStaleScriptCancelCard: React.FC = () => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch('/api/lumos-stale-script-cancel');
      if (!r.ok) throw new Error('โหลดรายการไม่สำเร็จ');
      setRows(((await r.json()) as { rows: Row[] }).rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'โหลดรายการไม่สำเร็จ');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const list = rows ?? [];
  const stoppedRow = list.find((r) => r.last && STOP.has(r.last.outcome));
  const waiting = list.filter((r) => !(r.last && DONE.has(r.last.outcome)) && !r.blocked);
  const done = list.filter((r) => r.last?.outcome === 'verified').length;

  /** ยิงทีละสาย — หนึ่งครั้งต่อหนึ่งสาย จนครบหรือหยุด */
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setConfirmOpen(false);
    try {
      for (let i = 0; i < 40; i += 1) {
        const r = await apiFetch('/api/lumos-stale-script-cancel', { method: 'POST' });
        if (!r.ok) throw new Error('ยกเลิกไม่สำเร็จ');
        const step = (await r.json()) as Step;
        await load();
        if (step.kind === 'done') {
          setNotice('ครบแล้ว');
          break;
        }
        if (step.kind === 'stopped') {
          setError(`หยุดแล้ว · ${step.reason}`);
          break;
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ยกเลิกไม่สำเร็จ');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="solid" className="space-y-4 p-5" data-testid="lumos-stale-cancel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-medium text-foreground">
          <PhoneOff className="h-5 w-5 text-muted-foreground" aria-hidden />
          Lumos · สายบทเก่าที่ค้าง
          <Badge variant={waiting.length > 0 ? 'default' : 'secondary'} data-testid="stale-cancel-waiting">
            เหลือ {NUM.format(waiting.length)} สาย
          </Badge>
        </h3>
        <Button
          type="button"
          size="sm"
          disabled={busy || waiting.length === 0 || stoppedRow != null}
          onClick={() => setConfirmOpen(true)}
          data-testid="stale-cancel-run"
        >
          {busy ? 'กำลังยกเลิก…' : 'ยกเลิกที่ Lumos'}
        </Button>
      </div>
      <p className="text-sm tabular-nums text-foreground">
        ทั้งหมด {NUM.format(list.length)} สาย · ยกเลิกแล้ว {NUM.format(done)} · เหลือ {NUM.format(waiting.length)}
      </p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">ผู้รับสาย</TableHead>
              <TableHead className="whitespace-nowrap text-xs">ใบขอ</TableHead>
              <TableHead className="whitespace-nowrap text-xs">ขอให้โทรกลับ</TableHead>
              <TableHead className="whitespace-nowrap text-xs">สถานะ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((r) => (
              <TableRow key={r.queueId} data-testid="stale-cancel-row">
                <TableCell className="text-sm text-foreground">{r.name ?? `สาย ${r.queueId}`}</TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">{jobNo(r.jobRef)}</TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">{r.callbackAt ? WHEN.format(new Date(r.callbackAt)) : '—'}</TableCell>
                <TableCell className="text-sm">
                  {r.last ? (
                    <span className={outcomeTone(r.last.outcome)}>
                      {OUTCOME_TEXT[r.last.outcome]}
                      <span className="block text-xs text-muted-foreground tabular-nums">{WHEN.format(new Date(r.last.at))}</span>
                    </span>
                  ) : r.blocked ? (
                    <span className="text-muted-foreground">ข้าม · {r.blocked}</span>
                  ) : (
                    <span className="text-foreground">ยังไม่ยกเลิก</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {error ? <p className={cn('text-sm', TONE.danger.value)}>{error}</p> : null}
      {notice ? <p className="text-sm text-muted-foreground" data-testid="stale-cancel-notice">{notice}</p> : null}

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !busy && setConfirmOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ยกเลิก {NUM.format(waiting.length)} สายที่ Lumos?</AlertDialogTitle>
            <AlertDialogDescription>ยกเลิกทีละสาย ถ้า Lumos ยกเลิกไม่ตรงสายจะหยุดทันที</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>ยังก่อน</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void run();
              }}
              data-testid="stale-cancel-confirm"
            >
              ยกเลิกเลย
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};

export default LumosStaleScriptCancelCard;

/**
 * ═══ ผลโพสต์รายกลุ่มของใบ Autopost ที่ส่งผ่าน phone-box (เจ้าของ 18 พ.ย. 2569 · สเปกติดตามผล 2 ธ.ค. 2569) ═══
 * เปิดป๊อปแล้วขึ้นเอง + อ่านใหม่ทุก 60 วิ ระหว่างเปิดอยู่ (ตัวเฝ้าฝั่ง server อ่าน phone-box ทุก 60 วิอยู่แล้ว)
 * คำบนจอจาก `phoneBoxStatusText` · "เปิดโพสต์ Facebook" ขึ้นเฉพาะกลุ่มที่มีลิงก์ · ล้มเหลวบอกเหตุ
 */
import React from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { fetchPhoneBoxStatus } from '@/lib/jobPostingRequestsApi';
import { phoneBoxStatusText, type PhoneBoxTrackedPost } from '@/lib/phoneBoxPosts';
import { DASH, TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const REFRESH_MS = 60_000;
const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
/**
 * ขึ้นเหตุผลเฉพาะแถวที่ล้มเหลว (สเปกข้อ 4) — เจ้าของ 2 ธ.ค. 2569 "ทำไมเอาเหตุผลมาไว้ในนี้ มันก็เละ"
 * (รอบแรกขึ้นเหตุผลทุกสถานะ "ต้องตรวจผลบน Facebook" 17 แถวซ้ำประโยคเดียวกัน)
 */
const WITH_REASON = new Set(['failed', 'send_failed']);

export default function PhoneBoxStatusLine({ orderId }: { orderId: string }) {
  const [items, setItems] = React.useState<PhoneBoxTrackedPost[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const got = await fetchPhoneBoxStatus(orderId);
        if (cancelled) return;
        setItems(got);
        setError(null);
      } catch (e) {
        // อ่านไม่ได้ = คงรายการเดิมไว้ บอกเหตุ
        if (!cancelled) setError(e instanceof Error ? e.message : 'อ่านสถานะ phone-box ไม่ได้');
      }
    };
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [orderId]);

  const summary = React.useMemo(() => {
    const m = new Map<string, { n: number; tone: ReturnType<typeof phoneBoxStatusText>['tone'] }>();
    for (const it of items ?? []) {
      const v = phoneBoxStatusText(it);
      m.set(v.text, { n: (m.get(v.text)?.n ?? 0) + 1, tone: v.tone });
    }
    return [...m].sort((a, b) => b[1].n - a[1].n);
  }, [items]);
  const lastChecked = React.useMemo(() => {
    const ts = (items ?? []).map((it) => (it.checked_at ? new Date(it.checked_at).getTime() : 0)).filter((n) => n > 0);
    return ts.length ? TIME.format(new Date(Math.max(...ts))) : null;
  }, [items]);

  return (
    <div className="space-y-2" data-testid="phone-box-status-line">
      {error ? <p className={cn('text-xs', TONE.danger.value)}>{error}</p> : null}
      {items === null ? (
        error ? null : <p className={cn('text-xs', DASH.muted)}>กำลังอ่านผลจาก phone-box…</p>
      ) : items.length === 0 ? (
        <p className={cn('text-xs', DASH.muted)}>ไม่มีเลขคำขอของ phone-box</p>
      ) : (
        <>
          <p className="text-xs text-foreground">
            {summary.map(([text, v], i) => (
              <React.Fragment key={text}>
                {i > 0 ? ' · ' : ''}
                <span className={cn('font-medium', TONE[v.tone].value)}>{text}</span> <span className="tabular-nums">{v.n}</span>
              </React.Fragment>
            ))}
            {lastChecked ? <span className={DASH.muted}> · อ่านล่าสุด {lastChecked}</span> : null}
          </p>
          <div className="max-h-72 overflow-y-auto rounded-lg border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="text-xs">กลุ่ม</TableHead>
                  <TableHead className="text-xs">สถานะ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it, i) => {
                  const v = phoneBoxStatusText(it);
                  return (
                    <TableRow key={it.post_id ?? it.request_id ?? i} data-testid="phone-box-post">
                      <TableCell className="py-1.5 text-xs text-foreground">{it.group_name ?? it.post_id ?? '—'}</TableCell>
                      <TableCell className="py-1.5 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className={cn('whitespace-nowrap font-medium', TONE[v.tone].value)}>{v.text}</span>
                          {it.post_url ? (
                            <Button asChild size="xs" variant="link" className="h-auto p-0 text-xs">
                              <a href={it.post_url} target="_blank" rel="noopener noreferrer">
                                <ExternalLink aria-hidden />
                                เปิดโพสต์ Facebook
                              </a>
                            </Button>
                          ) : null}
                        </div>
                        {it.reason && WITH_REASON.has(it.status ?? '') ? <p className={cn('mt-0.5', DASH.muted)}>{it.reason}</p> : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}

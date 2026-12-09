/**
 * ═══ ผลโพสต์ของใบ Autopost ที่ส่งผ่าน phone-box (เจ้าของ 18 พ.ย. 2569 · ติดตามผล 2 ธ.ค. 2569) ═══
 * ทรงเดียวกับกล่อง Autopost บนการ์ด (`BoardCardActions`): "สั่ง N กลุ่ม" + เผยแพร่แล้ว · รอ · ไม่สำเร็จ
 * — เจ้าของ 2 ธ.ค. 2569 "ทำไมเอาเหตุผลมาไว้ตรงนี้ ทำไมไม่ทำแบบ Autopost ที่บอกสั่งทั้งหมดเท่าไหร่ โพสต์แล้ว รอดำเนินการ"
 * (รอบแรกเป็นตารางรายกลุ่มพร้อมเหตุผลในป๊อปสั่งงาน) · รายกลุ่ม + เหตุผล + ลิงก์อยู่ในรายการ Autopost ของการ์ดที่เดียว
 * กองสถานะใช้ตัวเดียวกับยอดต่อใบ (`soStatusOfPhoneBox`) · เปิดป๊อปแล้วขึ้นเอง + อ่านใหม่ทุก 60 วิ
 */
import React from 'react';
import { fetchPhoneBoxStatus } from '@/lib/jobPostingRequestsApi';
import { soStatusOfPhoneBox, type PhoneBoxTrackedPost } from '@/lib/phoneBoxPosts';
import { DASH, TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const REFRESH_MS = 60_000;
const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
const NUM = new Intl.NumberFormat('th-TH');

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

  const counts = React.useMemo(() => {
    const out = { posted: 0, waiting: 0, failed: 0 };
    for (const it of items ?? []) out[soStatusOfPhoneBox(it.status, it.post_url)] += 1;
    return out;
  }, [items]);
  const lastChecked = React.useMemo(() => {
    const ts = (items ?? []).map((it) => (it.checked_at ? new Date(it.checked_at).getTime() : 0)).filter((n) => n > 0);
    return ts.length ? TIME.format(new Date(Math.max(...ts))) : null;
  }, [items]);

  const cells: Array<{ label: string; value: number | null; tone: 'success' | 'warn' | 'danger' }> = [
    { label: 'เผยแพร่แล้ว', value: items ? counts.posted : null, tone: 'success' },
    { label: 'รอ', value: items ? counts.waiting : null, tone: 'warn' },
    { label: 'ไม่สำเร็จ', value: items ? counts.failed : null, tone: 'danger' },
  ];

  return (
    <div className="space-y-1.5" data-testid="phone-box-status-line">
      <p className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span>{items ? `สั่ง ${NUM.format(items.length)} กลุ่ม` : 'กำลังอ่านผลจาก phone-box…'}</span>
        <span>{lastChecked ? `อ่านล่าสุด ${lastChecked}` : ' '}</span>
      </p>
      <span className="grid w-full grid-cols-3 divide-x divide-border rounded-lg bg-muted/40 py-1" data-testid="phone-box-cells">
        {cells.map((c) => (
          <span key={c.label} className="flex min-w-0 flex-col items-center px-1">
            <span className={cn('text-base font-medium tabular-nums', c.value && c.tone ? TONE[c.tone].value : c.value ? 'text-foreground' : 'text-muted-foreground')}>
              {c.value === null ? '—' : NUM.format(c.value)}
            </span>
            <span className="truncate text-xs text-muted-foreground">{c.label}</span>
          </span>
        ))}
      </span>
      {error ? <p className={cn('text-xs', TONE.danger.value)}>{error}</p> : null}
      {items && items.length === 0 ? <p className={cn('text-xs', DASH.muted)}>ไม่มีเลขคำขอของ phone-box</p> : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { APP_DEPARTMENT_CODES } from '@/lib/departmentCodes';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';
import { moveApplicationBu, type PublicApplication } from '@/lib/publicApplicationsApi';

/**
 * ═══ ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (เจ้าของ Choice 8 ธ.ค. 2569 "คงทุก BU เห็น + คนกดย้าย BU เอง") ═══
 * ไม่มี BU = ทุก BU เห็น · คนที่เห็นว่าเป็นของ BU ตัวเองเลือก BU → "ย้าย BU" → "ย้ายเลย"
 * ผูกใบขอ = BU ตามใบขอ ไม่มีส่วนนี้ · แบบเดียวกับ `PostingBuMover` · บรรทัดผลจองที่ไว้ กดแล้วของบนจอไม่ขยับ
 */
export default function ApplicantBuMover({
  application,
  onMoved,
}: {
  application: PublicApplication;
  onMoved?: (patch: Partial<PublicApplication>) => void;
}) {
  const current = (application.department_code ?? '').trim().toUpperCase();
  const [bu, setBu] = useState(current);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setBu(current);
    setConfirm(false);
    setMsg(null);
  }, [application.id, current]);
  if (application.job_id) return null;
  const changed = Boolean(bu) && bu !== current;

  const move = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const item = await moveApplicationBu(application.id, bu);
      setMsg({ ok: true, text: `ย้ายไป ${bu} แล้ว` });
      setConfirm(false);
      onMoved?.({ department_code: item.department_code ?? bu });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'ย้าย BU ไม่สำเร็จ' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1 rounded-xl border border-border/70 p-3" data-testid="applicant-bu">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-24 shrink-0 text-sm font-medium text-foreground">BU</span>
        <span className="inline-flex w-32 shrink-0">
          <Select
            value={bu || undefined}
            onValueChange={(v) => {
              setBu(v);
              setConfirm(false);
              setMsg(null);
            }}
            disabled={busy}
          >
            <SelectTrigger className="h-8 w-full" aria-label="BU ของผู้สมัคร">
              <SelectValue placeholder="ไม่มี BU" />
            </SelectTrigger>
            <SelectContent>
              {APP_DEPARTMENT_CODES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>
        <div className="flex w-40 shrink-0 items-center gap-1">
          {confirm ? (
            <>
              <Button type="button" size="xs" disabled={busy} onClick={() => void move()} data-testid="applicant-bu-confirm">
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                ย้ายเลย
              </Button>
              <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => setConfirm(false)}>
                ยกเลิก
              </Button>
            </>
          ) : (
            <Button type="button" size="xs" variant="outline" disabled={!changed} onClick={() => setConfirm(true)} data-testid="applicant-bu-move">
              ย้าย BU
            </Button>
          )}
        </div>
      </div>
      <p className={cn('min-h-4 text-xs', msg ? (msg.ok ? TONE.success.value : TONE.danger.value) : 'text-muted-foreground')} role="status">
        {msg
          ? msg.text
          : confirm
            ? `ย้ายจาก ${current || 'ไม่มี BU'} ไป ${bu} · คนที่ไม่ได้ดู ${bu} จะไม่เห็นผู้สมัครคนนี้แล้ว`
            : current
              ? ''
              : 'ยังไม่มี BU ทุก BU เห็นคนนี้'}
      </p>
    </div>
  );
}

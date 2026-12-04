/**
 * ═══ จัดการกล่อง "ไม่โทร" — Admin เท่านั้น (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "พวกไม่พร้อมย้ายไปกล่องใครกล่องมัน ถ้าไม่มีก็เพิ่มกล่องมา เพิ่มผ่าน Ui นะแต่คนที่เพิ่มได้มีแค่ Admin"
 * เพิ่มเหตุผลใหม่ = มีกล่องใหม่ในแท็บผู้สมัคร/Scrap (`nocall:<id>`) · แก้ชื่อ · เลิกใช้/ใช้อีกครั้ง (ไม่ลบ ใบที่อยู่ในกล่องไม่หาย)
 * server กันซ้ำ: แก้รายการได้เฉพาะ Admin (`api/_handlers/applicant-no-call.ts`)
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { createNoCallReason, updateNoCallReason } from '@/lib/applicantNoCallApi';
import { NO_CALL_BOX_LABEL, type NoCallReason } from '@/lib/applicantNoCall';
import { friendlyErrorText } from '@/lib/friendlyError';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const NoCallBoxManagerDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  reasons: NoCallReason[];
  onChanged: () => void;
}> = ({ open, onClose, reasons, onChanged }) => {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
      return true;
    } catch (e) {
      setError(friendlyErrorText(e, 'บันทึกไม่สำเร็จ'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const name = label.trim();
    if (!name || busy) return;
    if (await run(() => createNoCallReason(name, 'own'))) setLabel('');
  };

  const rename = (r: NoCallReason, next: string) => {
    const name = next.trim();
    if (!name || name === r.label) return;
    void run(() => updateNoCallReason(r.id, { label: name }));
  };

  const sorted = [...reasons].sort((a, b) => Number(b.active) - Number(a.active) || a.sort - b.sort || a.id - b.id);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="nocall-box-manager">
        <DialogHeader>
          <DialogTitle>กล่องไม่โทร</DialogTitle>
          <DialogDescription className="sr-only">เพิ่ม แก้ชื่อ หรือเลิกใช้กล่องไม่โทร</DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="ชื่อกล่องใหม่ เช่น สมัครงานอื่นอยู่"
            aria-label="ชื่อกล่องใหม่"
            data-testid="nocall-box-new"
          />
          <Button type="submit" disabled={busy || !label.trim()}>
            เพิ่มกล่อง
          </Button>
        </form>
        {error ? <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.danger.soft, TONE.danger.value)}>{error}</p> : null}
        <ul className="max-h-[50dvh] space-y-2 overflow-y-auto">
          {sorted.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2" data-testid={`nocall-box-${r.id}`}>
              <div className="min-w-0 flex-1">
                <Input
                  defaultValue={r.label}
                  aria-label={`ชื่อกล่อง ${r.label}`}
                  disabled={busy}
                  className="h-8"
                  onBlur={(e) => rename(r, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
                {r.box !== 'own' ? <p className="mt-1 text-xs text-muted-foreground">ย้ายไปกล่อง {NO_CALL_BOX_LABEL[r.box]}</p> : null}
              </div>
              <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                {r.active ? 'ใช้อยู่' : 'เลิกใช้'}
                <Switch
                  checked={r.active}
                  disabled={busy}
                  onCheckedChange={(v) => void run(() => updateNoCallReason(r.id, { active: v }))}
                  aria-label={r.active ? `เลิกใช้ ${r.label}` : `ใช้ ${r.label} อีกครั้ง`}
                />
              </label>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
};

export default NoCallBoxManagerDialog;

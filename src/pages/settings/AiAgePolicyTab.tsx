/**
 * ═══ ตั้งค่า › อายุที่ AI ไม่โทร (แยกตาม BU) ═══
 * เจ้าของ 30 พ.ย. 2569: *"ปรับเรื่องอายุที่จะไม่ส่งโทรหน่อย ขอหน้าตั้งค่าหน่อย"* · Choice "แยกตาม BU"
 * เดิมตายตัว 58 ปีขึ้นไปในโค้ด · ค่าเริ่ม = 58 ทุก BU (พฤติกรรมเดิม) · เว้นว่าง = BU นั้นไม่กันตามอายุ
 * ความหมายอยู่ `src/lib/aiAgePolicy.ts` ที่เดียว · API `/api/ai-age-policy` · staff ดู · admin แก้
 * บันทึกแล้วตั้งค่าปัจจุบันของหน้าเว็บทันที (กล่อง "อายุเกิน" ใช้เลขเดียวกับตัวส่ง AI)
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';
import { AI_AGE_BUS, DEFAULT_AI_AGE_POLICY, setCurrentAiAgePolicy, type AiAgeBu, type AiAgePolicy } from '@/lib/aiAgePolicy';
import { fetchAiAgePolicy, saveAiAgePolicy } from '@/lib/aiAgePolicyApi';
import { buLabel } from '@/lib/homeBu';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

type RowKey = AiAgeBu | 'fallback';
type Form = Record<RowKey, string>;

/** รหัส BU ใน ERP ของแต่ละแถว — เอาชื่อเรียกจาก `buLabel` ที่เดียว ไม่ตั้งชื่อเอง */
const ERP_CODE: Record<AiAgeBu, string> = { LBD: 'LBD', LBA: 'LBA', LM: 'LML', DS: 'DSL', SN: 'SNJ' };
const nameOf = (b: AiAgeBu) => buLabel(ERP_CODE[b]).split(' · ')[1] ?? '';

const ROWS: Array<{ key: RowKey; code: string; name: string }> = [
  ...AI_AGE_BUS.map((b) => ({ key: b as RowKey, code: b, name: nameOf(b) })),
  { key: 'fallback', code: 'ไม่รู้ BU', name: 'ใบที่ระบบหา BU ไม่เจอ' },
];

const toForm = (p: AiAgePolicy): Form => {
  const f = { fallback: p.fallback == null ? '' : String(p.fallback) } as Form;
  for (const b of AI_AGE_BUS) f[b] = p.byBu[b] == null ? '' : String(p.byBu[b]);
  return f;
};
const toNum = (v: string): number | null => (v.trim() === '' ? null : Number(v));
const okAge = (v: string) => {
  if (v.trim() === '') return true;
  const n = Number(v);
  return Number.isInteger(n) && n >= 15 && n <= 99;
};

const AiAgePolicyTab: React.FC = () => {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('admin');
  const [form, setForm] = useState<Form>(() => toForm(DEFAULT_AI_AGE_POLICY));
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAiAgePolicy()
      .then((p) => {
        if (!alive) return;
        setForm(toForm(p));
        setLoaded(true);
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'โหลดไม่สำเร็จ'));
    return () => {
      alive = false;
    };
  }, []);

  const set = (key: RowKey, v: string) => {
    setForm((cur) => ({ ...cur, [key]: v }));
    setNotice(null);
    setError(null);
  };
  const allOk = ROWS.every((r) => okAge(form[r.key]));

  const save = async () => {
    if (saving || !allOk) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const byBu = {} as AiAgePolicy['byBu'];
      for (const b of AI_AGE_BUS) byBu[b] = toNum(form[b]);
      const saved = await saveAiAgePolicy({ fallback: toNum(form.fallback), byBu });
      setForm(toForm(saved));
      setCurrentAiAgePolicy(saved);
      setNotice('บันทึกแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card variant="solid" className="max-w-xl space-y-5 p-5" data-testid="ai-age-settings">
      <div className="space-y-1">
        <h3 className="text-lg font-medium text-foreground">อายุที่ AI ไม่โทร</h3>
        <p className="text-sm text-muted-foreground">เว้นว่าง = ไม่กันตามอายุ</p>
      </div>

      <div className="divide-y divide-border">
        {ROWS.map((r) => (
          <div key={r.key} className="flex flex-wrap items-center gap-3 py-3">
            <Label htmlFor={`ai-age-${r.key}`} className="min-w-0 flex-1">
              <span className="font-medium text-foreground">{r.code}</span>
              {r.name ? <span className="ml-2 text-muted-foreground">{r.name}</span> : null}
            </Label>
            <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-foreground">
              <span>ตั้งแต่</span>
              <Input
                id={`ai-age-${r.key}`}
                type="number"
                inputMode="numeric"
                min={15}
                max={99}
                placeholder="ไม่กัน"
                className="w-20 tabular-nums"
                value={form[r.key]}
                disabled={!canEdit || !loaded}
                onChange={(e) => set(r.key, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void save();
                }}
                data-testid={`ai-age-${r.key}`}
              />
              <span>ปีขึ้นไป</span>
            </div>
            {!okAge(form[r.key]) ? <p className={cn('w-full text-xs', TONE.danger.value)}>ใส่ 15–99 หรือเว้นว่าง</p> : null}
          </div>
        ))}
      </div>

      {error ? <p className={cn('text-sm', TONE.danger.value)}>{error}</p> : null}
      {notice ? (
        <p className={cn('text-sm', TONE.success.value)} data-testid="ai-age-notice">
          {notice}
        </p>
      ) : null}

      {canEdit ? (
        <Button type="button" disabled={!loaded || saving || !allOk} onClick={() => void save()} data-testid="ai-age-save">
          {saving ? 'กำลังบันทึก…' : 'บันทึก'}
        </Button>
      ) : null}
    </Card>
  );
};

export default AiAgePolicyTab;

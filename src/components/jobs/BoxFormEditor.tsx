import React, { useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Circle, Plus, Square, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { TONE } from '@/lib/designTokens';
import type { RecruitPostingKind } from '@/lib/recruitPostings';
import { BOX_MAX_QUESTIONS, BOX_QUESTION_TYPES, hasOptions, newBoxQuestionId, type BoxQuestion, type BoxQuestionType } from '@/lib/boxForm';
import { refreshRecruitPostingKinds, updateRecruitPostingKind } from '@/lib/recruitPostingKindsApi';

/** ช่องที่ทุกฟอร์มมี — AI และการจับคู่งานใช้ */
const BASE_FIELDS = ['ชื่อ', 'นามสกุล', 'เบอร์โทร', 'อายุ', 'เพศ', 'ที่อยู่', 'ช่องทาง'];

/**
 * ═══ ฟอร์มของกล่อง แบบ Google Form (เจ้าของ 30 พ.ย. 2569) ═══
 * "ต้องเลือกจากกล่องเลยตอนสร้างว่ากล่องนี้ใช้ฟอร์มอะไร แล้วให้ส่ง AI ไหม ฟอร์มไหนมีช่องกรอกแค่ไหน" + "บังคับกรอกไหม"
 * ฝังในป๊อป "ประเภทกล่อง" (ห้ามซ้อน Dialog) · บันทึกทั้งชุด · server กรองซ้ำ (`cleanBoxQuestions`)
 */
const BoxFormEditor: React.FC<{ kind: RecruitPostingKind; onBack: () => void }> = ({ kind, onBack }) => {
  const [qs, setQs] = useState<BoxQuestion[]>(() => (kind.questions ?? []).map((q) => ({ ...q, options: q.options ? [...q.options] : undefined })));
  const [aiCall, setAiCall] = useState(!kind.noAiCall);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const patch = (i: number, p: Partial<BoxQuestion>) => {
    setSavedAt(null);
    setQs((cur) => cur.map((q, j) => (j === i ? { ...q, ...p } : q)));
  };
  const move = (i: number, d: -1 | 1) => {
    setSavedAt(null);
    setQs((cur) => {
      const n = [...cur];
      const j = i + d;
      if (j < 0 || j >= n.length) return cur;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  };
  const add = () => {
    setSavedAt(null);
    setQs((cur) => [...cur, { id: newBoxQuestionId(), label: '', type: 'short', required: false }]);
  };
  const hasFile = (except: number) => qs.some((q, j) => j !== except && q.type === 'file');

  const save = async () => {
    if (saving) return;
    const bad = qs.findIndex((q) => !q.label.trim() || (hasOptions(q.type) && !(q.options ?? []).some((o) => o.trim())));
    if (bad >= 0) return setError(`ข้อ ${bad + 1} ยังไม่ครบ (คำถาม${hasOptions(qs[bad].type) ? ' หรือตัวเลือก' : ''})`);
    setSaving(true);
    setError(null);
    try {
      await updateRecruitPostingKind(kind.code, {
        questions: qs.map((q) => ({ ...q, label: q.label.trim(), options: hasOptions(q.type) ? (q.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined })),
        noAiCall: !aiCall,
      });
      await refreshRecruitPostingKinds();
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="box-form-editor">
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden /> กลับ
        </Button>
        <h3 className="text-sm font-medium">ฟอร์มของ {kind.label}</h3>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-border/60 px-3 py-2">
        <Label htmlFor="box-ai-call" className="text-sm">
          ให้ AI โทร
        </Label>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{aiCall ? 'โทร' : 'ไม่โทร'}</span>
          <Switch id="box-ai-call" checked={aiCall} onCheckedChange={(v) => { setAiCall(v); setSavedAt(null); }} data-testid="box-ai-call" />
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">ทุกฟอร์มมี</p>
        <div className="flex flex-wrap gap-1.5">
          {BASE_FIELDS.map((f) => (
            <Badge key={f} variant="secondary">
              {f}
            </Badge>
          ))}
        </div>
      </div>

      <ol className="space-y-3" data-testid="box-question-list">
        {qs.map((q, i) => (
          <li key={q.id} className="space-y-2 rounded-xl border border-border/60 p-3" data-testid="box-question">
            <div className="flex items-center gap-2">
              <span className="w-10 shrink-0 text-xs text-muted-foreground">ข้อ {i + 1}</span>
              <Input aria-label={`คำถามข้อ ${i + 1}`} placeholder="คำถาม" value={q.label} maxLength={200} className="h-9" onChange={(e) => patch(i, { label: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-12">
              <Select
                value={q.type}
                onValueChange={(t) => patch(i, { type: t as BoxQuestionType, options: hasOptions(t as BoxQuestionType) ? (q.options?.length ? q.options : ['']) : undefined })}
              >
                <SelectTrigger className="h-9 w-40" aria-label={`แบบคำตอบข้อ ${i + 1}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BOX_QUESTION_TYPES.map((t) => (
                    <SelectItem key={t.type} value={t.type} disabled={t.type === 'file' && hasFile(i)}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2">
                <Switch id={`req-${q.id}`} checked={q.required} onCheckedChange={(v) => patch(i, { required: v })} />
                <Label htmlFor={`req-${q.id}`} className="text-xs">
                  บังคับกรอก
                </Label>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <Button type="button" size="icon" variant="ghost" aria-label="เลื่อนขึ้น" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp aria-hidden />
                </Button>
                <Button type="button" size="icon" variant="ghost" aria-label="เลื่อนลง" disabled={i === qs.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown aria-hidden />
                </Button>
                <Button type="button" size="icon" variant="ghost" aria-label={`ลบข้อ ${i + 1}`} onClick={() => { setSavedAt(null); setQs((cur) => cur.filter((_, j) => j !== i)); }}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </div>
            {hasOptions(q.type) ? (
              <div className="space-y-1.5 pl-12">
                {(q.options ?? []).map((o, k) => (
                  <div key={k} className="flex items-center gap-2">
                    {q.type === 'choice' ? <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden /> : <Square className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                    <Input
                      aria-label={`ตัวเลือก ${k + 1} ข้อ ${i + 1}`}
                      placeholder={`ตัวเลือก ${k + 1}`}
                      value={o}
                      maxLength={100}
                      className="h-8"
                      onChange={(e) => patch(i, { options: (q.options ?? []).map((x, m) => (m === k ? e.target.value : x)) })}
                    />
                    <Button type="button" size="icon" variant="ghost" aria-label={`ลบตัวเลือก ${k + 1}`} onClick={() => patch(i, { options: (q.options ?? []).filter((_, m) => m !== k) })}>
                      <X aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button type="button" size="sm" variant="ghost" onClick={() => patch(i, { options: [...(q.options ?? []), ''] })}>
                  <Plus aria-hidden /> เพิ่มตัวเลือก
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      <Button type="button" variant="outline" size="sm" disabled={qs.length >= BOX_MAX_QUESTIONS} onClick={add} data-testid="box-add-question">
        <Plus aria-hidden /> เพิ่มคำถาม
      </Button>

      <div className="flex items-center justify-end gap-3 border-t border-border/50 pt-3">
        {error ? (
          <p role="alert" className={cn('mr-auto text-xs', TONE.danger.value)}>
            {error}
          </p>
        ) : savedAt ? (
          <p className={cn('mr-auto text-xs', TONE.success.value)}>บันทึกแล้ว</p>
        ) : null}
        <Button type="button" onClick={() => void save()} disabled={saving} data-testid="box-form-save">
          บันทึก
        </Button>
      </div>
    </div>
  );
};

export default BoxFormEditor;

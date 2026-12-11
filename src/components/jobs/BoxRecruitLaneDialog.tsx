import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldSelect } from '@/components/shared/FieldSelect';
import PdpaConsentCheck from '@/components/shared/PdpaConsentCheck';
import { useAuth } from '@/contexts/AuthContext';
import { boxBuOptionsFor } from '@/lib/userBuPick';
import { PDPA_CONSENT_REQUIRED_MESSAGE_STAFF, PDPA_CONSENT_TEXT_STAFF } from '@/lib/pdpaConsent';
import { fetchRecruitLaneCandidates, recruitLanePoolSummary, tierChipClass, type RecruitLaneResult } from '@/lib/recruitLaneApi';
import { importRowsToBox, type ApplicationImportResult } from '@/lib/applicationImportApi';
import { BOX_LANE_CHANNEL, laneMatchToImportRow } from '@/lib/boxLaneRows';
import { EM_DASH } from '@/lib/displayFallback';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

/**
 * ═══ หาผู้สมัครเพิ่มของกล่องลอย (เจ้าของ 8 ธ.ค. 2569 Choice "ทำ" + "ก็ส่งให้โทรแบบ ทักทายไง") ═══
 * เปิดป๊อป = ค้นทันที (ค้นอย่างเดียว ไม่โทรใคร) จากกองเดียวกับการ์ดใบขอ ตามชื่อกล่อง + จังหวัดของประกาศกล่อง
 * ติ๊กคน (เข้าข่าย/พอได้ ติ๊กไว้ให้) → "เข้ากล่อง N คน" = นำเข้าเป็นใบของกล่อง (กติกาเดียวกับนำเข้า Excel)
 * ติ๊กส่ง AI = ตัวส่งอัตโนมัติโทรบททักทายภายในไม่กี่นาที · กล่องที่ตั้ง AI ไม่โทร = ไม่มีช่องนี้
 */
export type BoxRecruitLaneTarget = { kind: string; label: string; bus: string[]; noAiCall: boolean };

const TIER_LABEL = { green: 'เข้าข่ายมาก', yellow: 'พอได้', red: 'ห่างไกล' } as const;

const BoxRecruitLaneDialog: React.FC<{ box: BoxRecruitLaneTarget | null; onClose: () => void; onSaved?: () => void }> = ({ box, onClose, onSaved }) => {
  const { user } = useAuth();
  // BU ที่เลือกได้ = BU ที่กล่องมีลิงก์ ∩ BU ของบัญชี (หลาย BU เลือกได้ทุก BU ของตัวเอง · 10 ธ.ค. 2569 · `boxBuOptionsFor`)
  const myBus = boxBuOptionsFor(user);
  const buChoices = (box?.bus ?? []).filter((b) => myBus.includes(b));
  const seesAllBu = buChoices.length > 1;
  const [result, setResult] = useState<RecruitLaneResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bu, setBu] = useState('');
  const [consent, setConsent] = useState(false);
  const [sendAi, setSendAi] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ApplicationImportResult | null>(null);

  useEffect(() => {
    if (!box) return;
    let cancelled = false;
    setResult(null);
    setError(null);
    setSaved(null);
    setConsent(false);
    setBu('');
    setSendAi(!box.noAiCall);
    setLoading(true);
    fetchRecruitLaneCandidates(`standalone:${box.kind}`)
      .then((r) => {
        if (cancelled) return;
        setResult(r);
        setPicked(new Set(r.matches.filter((m) => m.tier !== 'red' && m.phone_number).map((m) => m.ref)));
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'ค้นหาไม่สำเร็จ');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [box]);

  const matches = useMemo(() => result?.matches ?? [], [result]);
  const chosen = matches.filter((m) => picked.has(m.ref));
  const toggle = (ref: string, on: boolean) =>
    setPicked((s) => {
      const n = new Set(s);
      if (on) n.add(ref);
      else n.delete(ref);
      return n;
    });

  const save = async () => {
    if (!box || saving || chosen.length === 0) return;
    if (buChoices.length === 0) return setError('กล่องนี้ยังไม่มีลิงก์สมัครใน BU ของคุณ — กด Gen link ของกล่องนี้ก่อน');
    if (seesAllBu && !bu) return setError('เลือก BU ของกล่องก่อน');
    if (!consent) return setError(PDPA_CONSENT_REQUIRED_MESSAGE_STAFF);
    setSaving(true);
    setError(null);
    try {
      // ช่องทางของใบตามกองที่เจอ (iRecruit / So Recruit) — แยกส่งทีละกอง
      const byChannel = new Map<string, typeof chosen>();
      for (const m of chosen) {
        const ch = BOX_LANE_CHANNEL[m.source];
        byChannel.set(ch, [...(byChannel.get(ch) ?? []), m]);
      }
      let merged: ApplicationImportResult | null = null;
      for (const [channelLabel, list] of byChannel) {
        const r = await importRowsToBox({
          rows: list.map((m) => laneMatchToImportRow(m, box.label)),
          standaloneKind: box.kind,
          departmentCode: seesAllBu ? bu : buChoices[0],
          channelLabel,
          pdpaConsent: consent,
          sendAi,
        });
        merged = merged
          ? { ...merged, rows: [...merged.rows, ...r.rows], inserted: (merged.inserted ?? 0) + (r.inserted ?? 0), skipped: merged.skipped + r.skipped }
          : r;
      }
      setSaved(merged);
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เข้ากล่องไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const skippedRows = saved?.rows.filter((r) => !r.ok) ?? [];

  return (
    <Dialog open={!!box} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto" data-testid="box-lane-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Search className="h-4 w-4" /> หาผู้สมัครเพิ่ม · {box?.label ?? EM_DASH}
          </DialogTitle>
          <DialogDescription>ค้นจากคนฝากประวัติเดิมและผู้สมัครเก่า ตามตำแหน่งและจังหวัดของกล่อง</DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="flex items-center gap-2 rounded-xl border border-border/70 bg-secondary/40 px-3 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> กำลังค้นและให้ AI จัดอันดับ (ประมาณ 1–3 นาที)…
          </p>
        ) : null}

        {error ? <p className={cn('rounded-xl px-3 py-2 text-sm', TONE.danger.soft)}>{error}</p> : null}

        {saved ? (
          <div className="space-y-2" data-testid="box-lane-saved">
            <p className={cn('rounded-xl px-3 py-2 text-sm font-medium', TONE.success.soft)}>
              เข้ากล่องแล้ว {(saved.inserted ?? 0).toLocaleString('th-TH')} คน
              {sendAi ? ' · AI จะโทรทักทายภายในไม่กี่นาที' : ''}
              {skippedRows.length > 0 ? ` · ข้าม ${skippedRows.length.toLocaleString('th-TH')} คน` : ''}
            </p>
            {skippedRows.length > 0 ? (
              <ul className={cn('space-y-0.5 rounded-xl px-3 py-2 text-xs', TONE.warn.soft)}>
                {skippedRows.map((r) => (
                  <li key={`${r.row}-${r.phone}`}>
                    {r.name} — {r.reason ?? EM_DASH}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex justify-end">
              <Button type="button" size="sm" onClick={onClose}>
                ปิด
              </Button>
            </div>
          </div>
        ) : result ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{recruitLanePoolSummary(result)}</p>
            {matches.length === 0 ? (
              <p className="rounded-xl border border-border/70 bg-secondary/40 px-3 py-4 text-sm text-muted-foreground">ไม่เจอคนที่เข้าข่าย</p>
            ) : (
              <ul className="space-y-1.5" data-testid="box-lane-list">
                {matches.map((m) => (
                  <li key={m.ref} className="flex items-start gap-2 rounded-xl border border-border/70 bg-card px-3 py-2 text-xs">
                    <Checkbox
                      checked={picked.has(m.ref)}
                      disabled={!m.phone_number || saving}
                      onCheckedChange={(v) => toggle(m.ref, v === true)}
                      aria-label={`เลือก ${m.full_name}`}
                      className="mt-0.5"
                    />
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={tierChipClass(m.tier)}>{TIER_LABEL[m.tier]}</span>
                      <span className={TONE.violet.chip}>{m.source_label}</span>
                      <span className="font-medium text-foreground">{m.full_name}</span>
                      <span className="text-muted-foreground">{m.position_text || EM_DASH}</span>
                      {m.location_label ? <span className="text-muted-foreground">· {m.location_label}</span> : null}
                      {!m.phone_number ? <span className="text-muted-foreground">· ไม่มีเบอร์</span> : null}
                      {m.reason ? <span className="w-full text-muted-foreground">{m.reason}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {matches.length > 0 ? (
              <div className="space-y-3 border-t border-border/60 pt-3">
                {seesAllBu ? (
                  <div className="max-w-xs space-y-1.5">
                    <Label className="text-xs text-muted-foreground">BU ของกล่อง</Label>
                    <FieldSelect
                      ariaLabel="BU ของกล่อง"
                      value={bu}
                      onChange={setBu}
                      disabled={saving}
                      options={[{ value: '', label: 'เลือก BU' }, ...buChoices.map((b) => ({ value: b, label: b }))]}
                    />
                  </div>
                ) : null}
                {box && !box.noAiCall ? (
                  <div className="flex items-center gap-2">
                    <Checkbox id="box-lane-send-ai" checked={sendAi} disabled={saving} onCheckedChange={(v) => setSendAi(v === true)} />
                    <Label htmlFor="box-lane-send-ai" className="text-sm font-normal">
                      ส่งให้ AI โทรทักทาย
                    </Label>
                  </div>
                ) : null}
                <PdpaConsentCheck checked={consent} onChange={setConsent} text={PDPA_CONSENT_TEXT_STAFF} disabled={saving} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
                    ยกเลิก
                  </Button>
                  <Button type="button" size="sm" onClick={() => void save()} disabled={saving || chosen.length === 0} data-testid="box-lane-save">
                    {saving ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
                    เข้ากล่อง {chosen.length.toLocaleString('th-TH')} คน
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default BoxRecruitLaneDialog;

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, FileDown, LoaderCircle, Paperclip, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ChannelPicker from '@/components/shared/ChannelPicker';
import { FieldSelect } from '@/components/shared/FieldSelect';
import { useRecruitPostingKinds } from '@/lib/recruitPostingKindsApi';
import { useAuth } from '@/contexts/AuthContext';
import { boxBuChoicesFor } from '@/lib/userBuPick';
import { useStandaloneBoxBus } from '@/lib/useStandaloneBoxBus';
import PdpaConsentCheck from '@/components/shared/PdpaConsentCheck';
import { PDPA_CONSENT_REQUIRED_MESSAGE_STAFF, PDPA_CONSENT_TEXT_STAFF } from '@/lib/pdpaConsent';
import { cn } from '@/lib/utils';
import { DASH, TONE } from '@/lib/designTokens';
import { recruitChannelLabel, type RecruitChannelMatch } from '@/lib/recruitPostings';
import { importDateTh, importStatusLabel } from '@/lib/applicantImportDuplicates';
import {
  applicationDocumentProblem,
  attachApplicationDocument,
  downloadApplicationImportTemplate,
  downloadImportDuplicates,
  readFileAsBase64,
  runApplicationImport,
  type ApplicationImportResult,
} from '@/lib/applicationImportApi';

/**
 * ป๊อป **นำเข้าผู้สมัครจาก Excel** (เจ้าของสั่ง 1 ต.ค. 2569 · Choice "ทำ Excel ตัวอย่าง + อัปโหลด")
 *
 * ═══ ลำดับใหม่ (เจ้าของ 4 ต.ค. 2569) ═══
 * 1. ดาวน์โหลดแบบฟอร์ม → 2. เลือกไฟล์ (อ่านตัวอย่างทันที ไม่เขียนอะไร) → 3. **เลือกผู้รับผิดชอบ + ช่องทาง** (โผล่หลังเลือกไฟล์
 *    ต้องเลือกทั้งคู่ถึงนำเข้าได้ — รายชื่อชุดนี้มาจากไหน ใครดูแล) → 4. มีรายชื่อซ้ำ = เด้งหน้ารายชื่อซ้ำ (สมัครล่าสุด · สถานะล่าสุด ·
 *    ดาวน์โหลดเป็นไฟล์ได้) · กลับมาทำต่อได้ · ห้ามซ้อน Dialog ⇒ สลับเนื้อในป๊อปเดิม
 * 🔴 เบอร์ที่สมัครเข้ามาภายใน 14 วัน/ซ้ำในไฟล์ = ข้าม (กติกาสมัครซ้ำ · เหตุผลมาจาก API) · นำเข้าแล้ว AI ยังไม่โทร
 * 🔴 ตารางตัวอย่างอยู่เสมอ ว่าง = แถว "ยังไม่ได้เลือกไฟล์" (กติกาว่างแล้วห้ามหาย)
 *
 * ═══ นำเข้าตามกล่อง (เจ้าของสั่ง 15 ต.ค. 2569) ═══ — เปิดจากปุ่ม "Excel" บนการ์ดใบขอ (แท็บโพสต์ประกาศ)
 * ส่ง `job` มา = ทุกแถวผูกใบนั้น + บันทึกแล้วส่ง AI โทรเลย · ตารางตัวอย่างคือรายชื่อที่จะโทร (กติกาปุ่มยิงสายต้องเห็นรายชื่อ)
 * ใบยังไม่ตั้งรายได้ = บอกก่อนกดว่า AI ยังไม่โทร (นำเข้าได้ ส่งทีหลังได้)
 */
const IMPORT_TABLE_HEADS = ['แถว', 'ชื่อ', 'นามสกุล', 'เบอร์โทร', 'ที่อยู่', 'หน่วยงาน', 'เจ้าหน้าที่สรรหา', 'เพศ', 'อายุ', 'วันที่สมัคร', 'ผล', 'ไฟล์แนบ'];
const GENDER_TH = { male: 'ชาย', female: 'หญิง' } as const;

const ImportApplicantsDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  /** บันทึกแล้ว — หน้าแม่โหลดรายชื่อใหม่ + ขึ้นข้อความ */
  onSaved: (inserted: number) => void;
  /** นำเข้าตามกล่อง — ผูกใบขอนี้ + ส่ง AI โทรเลย · ไม่ส่ง = นำเข้าแบบเดิม (AI ยังไม่โทร) */
  job?: { id: string; title?: string | null; unitName?: string | null; recruiterName?: string | null; label?: string | null } | null;
  /** กล่องลอยที่เลือกไว้ให้ (เปิดจากรายชื่อของกล่อง · 8 ธ.ค. 2569) — ยังเปลี่ยนในป๊อปได้ */
  kindCode?: string | null;
}> = ({ open, onClose, onSaved, job = null, kindCode = null }) => {
  /**
   * นำเข้าเข้ากล่องลอย (เจ้าของ 2 ธ.ค. 2569 Choice "เพิ่ม/นำเข้าผู้สมัครเข้ากล่อง") — เลือกกล่องได้เมื่อไม่ได้นำเข้าตามใบขอ
   * BU = BU ของกล่อง · กล่องมีลิงก์หลาย BU ถึงให้เลือก (11 ธ.ค. 2569 · ตัวเดียวกับเพิ่มผู้สมัครทีละคน)
   */
  const kinds = useRecruitPostingKinds().filter((k) => k.isActive);
  const { user } = useAuth();
  const [boxKind, setBoxKind] = useState('');
  const boxBus = useStandaloneBoxBus(open);
  const buChoices = !job && boxKind ? boxBuChoicesFor(user, boxBus.byKind[boxKind] ?? []) : [];
  const seesAllBu = buChoices.length > 1;
  const [boxBu, setBoxBu] = useState('');
  const [channel, setChannel] = useState<RecruitChannelMatch | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [preview, setPreview] = useState<ApplicationImportResult | null>(null);
  const [busy, setBusy] = useState<'template' | 'reading' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** หน้ารายชื่อซ้ำ — เด้งเองเมื่ออ่านไฟล์แล้วมีคนซ้ำ · กด "ทำต่อ" กลับหน้านำเข้า */
  const [showDupes, setShowDupes] = useState(false);
  /** PDPA (15 ต.ค. 2569) — ยืนยันว่าผู้สมัครในไฟล์ยินยอมแล้วก่อนนำเข้า */
  const [consent, setConsent] = useState(false);
  /**
   * ส่งให้ AI โทรไหม (เจ้าของเคาะ 24 พ.ย. 2569 "ไม่ติ๊กส่ง AI = AI ไม่โทร รอคนกด") — เริ่มที่ไม่ติ๊ก
   * เดิมนำเข้าจากการ์ดส่ง AI เสมอ และนำเข้าจากแท็บผู้สมัครถูกตัวส่งอัตโนมัติรอบ 5 นาทีโทรทักทายเอง
   */
  const [sendAi, setSendAi] = useState(false);
  /** ไฟล์แนบข้างชื่อหลังนำเข้า (เจ้าของ 12 พ.ย. 2569) — คีย์ = id ใบสมัคร */
  /**
   * ไฟล์แนบรายคน — คีย์ = เลขแถวใน Excel (เจ้าของ 12 พ.ย. 2569 "พอนำเข้าปุ้บ ขึ้นตรวจสอบแล้วแนบทีละคน")
   * เลือกได้ตั้งแต่ตารางตรวจสอบ (ยังไม่มีใบ = ถือไฟล์ไว้ในเครื่อง) · กดนำเข้าแล้วแนบให้ทีละคนเอง · หลังนำเข้าเปลี่ยน/เติมได้
   */
  const [attached, setAttached] = useState<Record<number, AttachState>>({});
  const pendingFiles = useRef<Record<number, File>>({});

  useEffect(() => {
    if (!open) return;
    setShowDupes(false);
    setAttached({});
    pendingFiles.current = {};
    setConsent(false);
    setChannel(null);
    setFileName(null);
    setFileBase64(null);
    setPreview(null);
    setBusy(null);
    setError(null);
    setBoxKind(kindCode ?? '');
    setBoxBu('');
  }, [open, kindCode]);

  const shared = () => ({
    // 2 ธ.ค. 2569 เจ้าของ "ทำไมต้องเลือก ทำไมไม่ Lock ตามคนกด" — คนนำเข้า = บัญชีที่กดนำเข้า (server จด created_by_name) ไม่มีช่องให้เลือก
    responsibleName: null,
    channelId: channel?.id ?? null,
    channelLabel: channel ? recruitChannelLabel(channel) : null,
    job,
  });

  const pickFile = async (f: File | null) => {
    setError(null);
    setPreview(null);
    setAttached({});
    pendingFiles.current = {};
    setFileName(f?.name ?? null);
    setFileBase64(null);
    if (!f) return;
    setBusy('reading');
    try {
      const b64 = await readFileAsBase64(f);
      setFileBase64(b64);
      const result = await runApplicationImport({
        fileBase64: b64,
        dryRun: true,
        ...shared(),
      });
      setPreview(result);
      setShowDupes((result.duplicates?.length ?? 0) > 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'อ่านไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const upload = async (row: number, id: string, f: File) => {
    setAttached((a) => ({ ...a, [row]: { state: 'busy' } }));
    try {
      const name = await attachApplicationDocument(id, f);
      delete pendingFiles.current[row];
      setAttached((a) => ({ ...a, [row]: { state: 'done', name } }));
    } catch (e) {
      setAttached((a) => ({ ...a, [row]: { state: 'error', message: e instanceof Error ? e.message : 'แนบไฟล์ไม่สำเร็จ' } }));
    }
  };

  /** ก่อนนำเข้า = ถือไฟล์ไว้ · นำเข้าแล้ว = อัปโหลดเลย */
  const attach = (row: number, f: File | null) => {
    if (!f) return;
    const bad = applicationDocumentProblem(f);
    if (bad) return setAttached((a) => ({ ...a, [row]: { state: 'error', message: bad } }));
    const id = saved ? preview?.rows.find((r) => r.row === row)?.id : undefined;
    if (id) return void upload(row, id, f);
    pendingFiles.current[row] = f;
    setAttached((a) => ({ ...a, [row]: { state: 'picked', name: f.name } }));
  };

  const save = async () => {
    if (!fileBase64 || busy) return;
    if (!job && boxKind && seesAllBu && !boxBu) return setError('เลือก BU ของกล่องก่อน');
    setBusy('saving');
    setError(null);
    try {
      const result = await runApplicationImport({
        fileBase64,
        dryRun: false,
        ...shared(),
        pdpaConsent: consent,
        sendAi,
        standaloneKind: job ? null : boxKind || null,
        departmentCode: boxKind ? (seesAllBu ? boxBu : (buChoices[0] ?? null)) : null,
      });
      setPreview(result);
      onSaved(result.inserted ?? 0);
      // แนบไฟล์ที่เลือกไว้ทีละคน (แถวที่ถูกข้ามตอนบันทึก = ไม่มีใบ ไฟล์ไม่ถูกส่ง)
      for (const r of result.rows) {
        const f = pendingFiles.current[r.row];
        if (!f) continue;
        if (r.id) await upload(r.row, r.id, f);
        else setAttached((a) => ({ ...a, [r.row]: { state: 'error', message: 'ไม่ได้นำเข้า ไฟล์ไม่ถูกแนบ' } }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'นำเข้าไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const saved = preview !== null && !preview.dryRun;
  /** วันที่สมัคร = วันที่นำเข้า (ใบบันทึกวันนี้) */
  const today = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
  const ready = preview?.dryRun ? (preview.ready ?? 0) : 0;
  const rows = preview?.rows ?? [];
  const dupes = preview?.duplicates ?? [];
  /** ต้องเลือกช่องทางก่อนนำเข้า (เจ้าของ 4 ต.ค. 2569) · คนนำเข้า = คนที่กด ไม่ต้องเลือก (2 ธ.ค. 2569) */
  const sharedPicked = channel !== null;
  const aiBlock = job && sendAi && preview?.dryRun ? (preview.ai_block ?? null) : null;
  const ai = saved ? preview?.ai : undefined;

  return (
    <Dialog open={open} onOpenChange={(o) => (!o && busy !== 'saving' ? onClose() : undefined)}>
      <DialogContent className="max-h-[88vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{job ? 'นำเข้า Excel' : 'นำเข้าผู้สมัครจาก Excel'}</DialogTitle>
          {job ? (
            <DialogDescription data-testid="import-job">
              {job.label || [job.unitName, job.title].filter(Boolean).join(' · ')}
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">
              ดาวน์โหลดไฟล์ตัวอย่าง กรอก แล้วเลือกไฟล์เพื่อดูตัวอย่างก่อนนำเข้า
            </DialogDescription>
          )}
        </DialogHeader>
        {showDupes ? (
          /* ═══ รายชื่อซ้ำ (เจ้าของ 4 ต.ค. 2569) — สมัครล่าสุด · สถานะล่าสุด · โหลดเป็นไฟล์ได้ · กลับไปทำต่อ ═══ */
          <div className="space-y-4" data-testid="import-duplicates">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">รายชื่อซ้ำ {dupes.length} คน</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!preview?.duplicatesFileBase64}
                onClick={() => preview?.duplicatesFileBase64 && downloadImportDuplicates(preview.duplicatesFileBase64)}
              >
                <FileDown aria-hidden />
                ดาวน์โหลดรายชื่อซ้ำ
              </Button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="min-w-full border-collapse text-left" aria-label="รายชื่อซ้ำ">
                <thead>
                  <tr className={cn('border-b border-border', DASH.tableHead)}>
                    <th className="px-3 py-2 text-[11px] font-medium">แถว</th>
                    <th className="px-3 py-2 text-[11px] font-medium">ชื่อ</th>
                    <th className="px-3 py-2 text-[11px] font-medium">เบอร์โทร</th>
                    <th className="px-3 py-2 text-[11px] font-medium">สมัครล่าสุด</th>
                    <th className="px-3 py-2 text-[11px] font-medium">สถานะล่าสุด</th>
                    <th className="px-3 py-2 text-[11px] font-medium">ผลนำเข้า</th>
                  </tr>
                </thead>
                <tbody>
                  {dupes.map((d) => (
                    <tr key={d.row} className="border-b border-border/50 last:border-0">
                      <td className="px-3 py-2 text-xs tabular-nums text-muted-foreground">{d.row}</td>
                      <td className="px-3 py-2 text-xs text-foreground">
                        {d.name || '—'}
                        {d.lastJob ? (
                          <span className="block text-[11px] text-muted-foreground">{d.lastJob}</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums text-foreground">{d.phone || '—'}</td>
                      <td className="px-3 py-2 text-xs tabular-nums text-foreground">
                        {importDateTh(d.lastAppliedAt)}
                        {d.applications > 1 ? (
                          <span className="block text-[11px] text-muted-foreground">เคยสมัคร {d.applications} ใบ</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-xs text-foreground">{importStatusLabel(d.lastStatus)}</td>
                      <td
                        className={cn('px-3 py-2 text-xs font-medium', d.skipped ? TONE.danger.value : TONE.warn.value)}
                      >
                        {d.skipped ? 'ข้าม' : 'นำเข้าได้'}
                        <span className="block text-[11px] font-normal text-muted-foreground">{d.note}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DialogFooter>
              <Button type="button" size="sm" onClick={() => setShowDupes(false)}>
                <ArrowLeft aria-hidden />
                {saved ? 'กลับ' : 'ทำต่อ'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => {
                  setBusy('template');
                  setError(null);
                  downloadApplicationImportTemplate()
                    .catch((e) => setError(e instanceof Error ? e.message : 'ดาวน์โหลดไฟล์ตัวอย่างไม่สำเร็จ'))
                    .finally(() => setBusy(null));
                }}
              >
                {busy === 'template' ? <LoaderCircle className="animate-spin" aria-hidden /> : <FileDown aria-hidden />}
                ดาวน์โหลดแบบฟอร์มนำเข้า
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="import-applicants-file" className="text-xs text-muted-foreground">
                ไฟล์ Excel · Word · PDF (ตารางหัวคอลัมน์ตามแบบฟอร์ม)
              </Label>
              <Input
                id="import-applicants-file"
                type="file"
                accept=".xlsx,.xls,.docx,.pdf"
                disabled={saved || busy !== null}
                onChange={(e) => void pickFile(e.target.files?.[0] ?? null)}
                className="h-auto py-2 text-sm"
              />
            </div>

            {/* 3. หลังเลือกไฟล์ถึงโผล่ (ลำดับเจ้าของ 4 ต.ค. 2569) — รายชื่อชุดนี้มาจากช่องทางไหน · คนนำเข้า = คนที่กด (2 ธ.ค. 2569) */}
            {fileBase64 ? (
              <div className="grid gap-3 sm:grid-cols-2" data-testid="import-shared">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">รายชื่อชุดนี้มาจากช่องทาง</Label>
                  <ChannelPicker value={channel} onChange={setChannel} reloadKey={open} />
                </div>
                {!job ? (
                  <div className="space-y-1.5" data-testid="import-box">
                    <Label className="text-xs text-muted-foreground">เข้ากล่องลอย</Label>
                    <FieldSelect
                      ariaLabel="เข้ากล่องลอย"
                      value={boxKind}
                      onChange={setBoxKind}
                      disabled={saved || busy === 'saving'}
                      options={[{ value: '', label: 'ไม่เข้ากล่อง' }, ...kinds.map((k) => ({ value: k.code, label: k.label }))]}
                    />
                  </div>
                ) : null}
                {!job && boxKind && seesAllBu ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">BU ของกล่อง</Label>
                    <FieldSelect
                      ariaLabel="BU ของกล่อง"
                      value={boxBu}
                      onChange={setBoxBu}
                      disabled={saved || busy === 'saving'}
                      options={[{ value: '', label: 'เลือก BU' }, ...buChoices.map((bu) => ({ value: bu, label: bu }))]}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {fileBase64 ? (
              <div className="flex items-center gap-2" data-testid="import-send-ai">
                <Checkbox
                  id="import-send-ai"
                  checked={sendAi}
                  disabled={saved || busy === 'saving'}
                  onCheckedChange={(v) => setSendAi(v === true)}
                />
                <Label htmlFor="import-send-ai" className="text-sm font-normal">
                  {job ? 'ส่งให้ AI โทรเลย' : 'ส่งให้ AI โทรทักทาย'}
                </Label>
              </div>
            ) : null}

            {fileBase64 ? (
              <PdpaConsentCheck
                checked={consent}
                onChange={setConsent}
                text={PDPA_CONSENT_TEXT_STAFF}
                disabled={saved || busy === 'saving'}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2" data-testid="import-summary">
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', TONE.success.chip)}>
                {saved ? `นำเข้าแล้ว ${preview?.inserted ?? 0}` : `พร้อมนำเข้า ${ready}`}
              </span>
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', TONE.neutral.chip)}>
                ข้าม {preview?.skipped ?? 0}
              </span>
              {dupes.length > 0 ? (
                <Button type="button" size="xs" variant="outline" onClick={() => setShowDupes(true)}>
                  <Users aria-hidden />
                  ซ้ำ {dupes.length} คน
                </Button>
              ) : null}
              {ai ? (
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', TONE.info.chip)}>
                  ส่ง AI โทร {ai.queued}
                </span>
              ) : null}
              {ai && ai.skipped.length > 0 ? (
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', TONE.warn.chip)}>
                  AI ไม่โทร {ai.skipped.length}
                </span>
              ) : null}
              {busy === 'reading' ? (
                <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" aria-label="กำลังอ่านไฟล์" />
              ) : null}
            </div>

            {aiBlock ? (
              <p role="status" className={cn('text-xs font-medium', TONE.warn.value)} data-testid="import-ai-block">
                AI ยังโทรใบนี้ไม่ได้: {aiBlock}
              </p>
            ) : null}
            {ai?.error ? (
              <p role="alert" className={cn('text-xs font-medium', TONE.danger.value)}>
                {ai.error}
              </p>
            ) : null}
            {ai && ai.skipped.length > 0 ? (
              <ul className="space-y-0.5 text-xs" data-testid="import-ai-skipped">
                {ai.skipped.map((x, i) => (
                  <li key={`${x.name}-${i}`} className="text-foreground">
                    {x.name || '—'} <span className="text-muted-foreground">· {x.reason}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {/* ตารางเรียงตามที่เจ้าของสั่ง 12 พ.ย. 2569: ชื่อ นามสกุล เบอร์ ที่อยู่ หน่วยงาน เจ้าหน้าที่สรรหา เพศ อายุ วันที่สมัคร ไฟล์ */}
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <Table aria-label="ตัวอย่างก่อนนำเข้า" className="text-xs">
                <TableHeader>
                  <TableRow className={DASH.tableHead}>
                    {IMPORT_TABLE_HEADS.map((h) => (
                      <TableHead key={h} className="h-9 whitespace-nowrap px-3 text-xs font-medium">
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody data-testid="import-rows">
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={IMPORT_TABLE_HEADS.length} className="px-3 py-6 text-center text-muted-foreground">
                        {fileName
                          ? busy === 'reading'
                            ? 'กำลังอ่านไฟล์'
                            : 'ไม่มีแถวข้อมูลในไฟล์'
                          : 'ยังไม่ได้เลือกไฟล์'}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {rows.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell className="px-3 py-2 tabular-nums text-muted-foreground">{r.row}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2">{r.firstName ?? (r.name || '—')}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2">{r.lastName || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2 tabular-nums">{r.phone || '—'}</TableCell>
                      <TableCell className="min-w-32 px-3 py-2">{r.address || '—'}</TableCell>
                      <TableCell className="min-w-32 px-3 py-2">{(r.ok && job?.unitName) || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2">{(r.ok && job?.recruiterName) || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2">{r.gender ? GENDER_TH[r.gender] : '—'}</TableCell>
                      <TableCell className="px-3 py-2 tabular-nums">{r.age ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-2 tabular-nums">{r.ok ? today : '—'}</TableCell>
                      <TableCell className={cn('min-w-28 px-3 py-2 font-medium', r.ok ? TONE.success.value : TONE.danger.value)}>
                        {r.ok ? (saved ? 'นำเข้าแล้ว' : 'พร้อมนำเข้า') : r.reason}
                      </TableCell>
                      <TableCell className="px-3 py-2">
                        {r.ok && (!saved || r.id) ? (
                          <AttachCell state={attached[r.row]} disabled={busy === 'saving'} onPick={(f) => attach(r.row, f)} />
                        ) : attached[r.row]?.state === 'error' ? (
                          <span className={TONE.danger.value}>{(attached[r.row] as { message: string }).message}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {error ? (
              <p role="alert" className={cn('text-xs font-medium', TONE.danger.value)}>
                {error}
              </p>
            ) : null}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy === 'saving'} onClick={onClose}>
                {saved ? 'ปิด' : 'ยกเลิก'}
              </Button>
              {saved ? null : (
                <Button
                  type="button"
                  size="sm"
                  disabled={ready === 0 || busy !== null || !sharedPicked || !consent}
                  title={
                    !sharedPicked && fileBase64
                      ? 'เลือกช่องทางก่อน'
                      : !consent && fileBase64
                        ? PDPA_CONSENT_REQUIRED_MESSAGE_STAFF
                        : undefined
                  }
                  onClick={() => void save()}
                >
                  {busy === 'saving' ? (
                    <LoaderCircle className="animate-spin" aria-hidden />
                  ) : job && sendAi && !aiBlock ? (
                    <Bot aria-hidden />
                  ) : (
                    <Upload aria-hidden />
                  )}
                  {busy === 'saving'
                    ? 'กำลังนำเข้า…'
                    : job && sendAi && !aiBlock
                      ? `นำเข้าแล้วส่ง AI โทร ${ready} คน`
                      : `นำเข้า ${ready} คน`}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

type AttachState =
  | { state: 'picked'; name: string }
  | { state: 'busy' }
  | { state: 'done'; name: string }
  | { state: 'error'; message: string };

/** ช่องแนบไฟล์ของหนึ่งแถว — PDF/JPG/PNG · เลือกแล้ว/แนบแล้วขึ้นชื่อไฟล์ กดเปลี่ยนได้ */
function AttachCell({ state, onPick, disabled }: { state: AttachState | undefined; onPick: (f: File | null) => void; disabled?: boolean }) {
  const name = state?.state === 'picked' || state?.state === 'done' ? state.name : null;
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-40 flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      {name ? (
        <span className={cn('max-w-40 truncate', state?.state === 'done' ? TONE.success.value : 'text-foreground')} title={name}>
          {name}
        </span>
      ) : null}
      <Button type="button" size="xs" variant="outline" disabled={disabled || state?.state === 'busy'} onClick={() => input.current?.click()}>
        {state?.state === 'busy' ? <LoaderCircle className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />}
        {name ? 'เปลี่ยน' : 'เลือกไฟล์'}
      </Button>
      {state?.state === 'error' ? <span className={TONE.danger.value}>{state.message}</span> : null}
    </div>
  );
}

export default ImportApplicantsDialog;

/**
 * ═══ คีย์ใบลาออกฉุกเฉิน (เจ้าของ 4 ธ.ค. 2569) ═══
 * > "เรื่องคีย์ฉุกเฉินเพื่อ match คน" · ปุ่มอยู่หน้าจับคู่งาน "ให้คีย์มาตรงๆไปเลย"
 * ช่องเรียงตามข้อความ "แจ้งลาออกกรณีฉุกเฉิน" ที่ทีมได้รับ + ช่องที่ตัวจับคู่/AI ต้องใช้ (บังคับกรอก):
 * จำนวนคน · เพศ · อายุ · รายได้ · ใบขับขี่ · ใส่รหัสไซต์แล้วระบบเติมชื่อหน่วยงาน/BU/สถานที่จาก ERP
 * Enter = บันทึก · ส่ง `job` มา = แก้ใบเดิม
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import DateSelectDmyBe from '@/components/shared/DateSelectDmyBe';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  EMERGENCY_GENDERS,
  EMERGENCY_LICENSES,
  emergencyFormOf,
  lookupEmergencySite,
  saveEmergencyRequest,
  type EmergencyForm,
  type EmergencySite,
} from '@/lib/emergencyRequestsApi';
import { friendlyErrorText } from '@/lib/friendlyError';
import { TONE } from '@/lib/designTokens';
import { cn } from '@/lib/utils';
import type { JobRequest } from '@/types';

const EMPTY: EmergencyForm = {
  site_code: '',
  position: '',
  headcount: '1',
  required_date: '',
  work_time: '',
  work_place: '',
  gender: '',
  age_min: '',
  age_max: '',
  income: '',
  license: '',
  vehicle: '',
  resigned_name: '',
  resigned_reason: '',
  contact_name: '',
  contact_phone: '',
};

/** ช่องที่ยังขาด (คำเดียวกับ server) — ว่าง = บันทึกได้ */
export function emergencyMissing(f: EmergencyForm, site: EmergencySite | null): string[] {
  const n = (v: string) => (v.trim() ? Number(v.replace(/[,\s]/g, '')) : NaN);
  const ageMin = n(f.age_min);
  const ageMax = n(f.age_max);
  return [
    !site ? 'รหัสไซต์' : null,
    !f.position.trim() ? 'ตำแหน่ง' : null,
    !(n(f.headcount) >= 1) ? 'จำนวนคน' : null,
    !f.required_date ? 'วันที่ต้องการ' : null,
    !f.work_place.trim() ? 'สถานที่ทำงาน' : null,
    !(EMERGENCY_GENDERS as readonly string[]).includes(f.gender) ? 'เพศ' : null,
    Number.isNaN(ageMin) && Number.isNaN(ageMax) ? 'อายุ' : null,
    !(n(f.income) > 0) ? 'รายได้' : null,
    !(EMERGENCY_LICENSES as readonly string[]).includes(f.license) ? 'ใบขับขี่' : null,
  ].filter((x): x is string => Boolean(x));
}

const Field: React.FC<{ label: string; htmlFor?: string; className?: string; children: React.ReactNode }> = ({ label, htmlFor, className, children }) => (
  <div className={cn('space-y-1.5', className)}>
    <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
      {label}
    </Label>
    {children}
  </div>
);

const EmergencyRequestDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  /** ใบเดิม = โหมดแก้ */
  job?: JobRequest | null;
  onSaved: (job: JobRequest) => void;
}> = ({ open, onClose, job, onSaved }) => {
  const editing = Boolean(job);
  const [form, setForm] = useState<EmergencyForm>(EMPTY);
  const [site, setSite] = useState<EmergencySite | null>(null);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(job ? emergencyFormOf(job) : EMPTY);
    setSite(
      job?.site_code
        ? { siteCode: job.site_code, unitName: job.unit_name, departmentCode: job.department_code ?? null, workPlace: job.location_address ?? null }
        : null,
    );
    setSiteError(null);
    setError(null);
    setTried(false);
  }, [open, job]);

  // ใส่รหัสไซต์ครบ → ดึงชื่อหน่วยงาน/BU/สถานที่จาก ERP (รอพิมพ์เสร็จ 0.4 วิ)
  const code = form.site_code.trim().toUpperCase();
  useEffect(() => {
    if (!open || code.length < 6 || (site && site.siteCode === code)) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      setLooking(true);
      setSiteError(null);
      try {
        const found = await lookupEmergencySite(code);
        if (!alive) return;
        setSite(found);
        setForm((f) => (f.work_place.trim() || !found.workPlace ? f : { ...f, work_place: found.workPlace }));
      } catch (e) {
        if (!alive) return;
        setSite(null);
        setSiteError(friendlyErrorText(e, 'หาไซต์ไม่เจอ'));
      } finally {
        if (alive) setLooking(false);
      }
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [open, code, site]);

  const set = (k: keyof EmergencyForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const missing = emergencyMissing(form, site && site.siteCode === code ? site : null);

  const save = async () => {
    setTried(true);
    if (missing.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveEmergencyRequest({ ...form, site_code: code }, job?.request_no);
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(friendlyErrorText(e, 'บันทึกไม่สำเร็จ'));
    } finally {
      setBusy(false);
    }
  };

  const bad = (label: string) => tried && missing.includes(label);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" data-testid="emergency-request-dialog">
        <DialogHeader>
          <DialogTitle>{editing ? `แก้ใบฉุกเฉิน ${job?.request_no ?? ''}` : 'ใบลาออกฉุกเฉิน'}</DialogTitle>
          <DialogDescription className="sr-only">คีย์ใบลาออกฉุกเฉินที่ยังไม่มีเลขใบขอ เพื่อจับคู่คน</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="รหัสไซต์" htmlFor="emg-site" className="sm:col-span-2">
            <Input
              id="emg-site"
              autoFocus={!editing}
              value={form.site_code}
              onChange={(e) => setForm((f) => ({ ...f, site_code: e.target.value.toUpperCase() }))}
              placeholder="เช่น 69LBDL0001"
              aria-invalid={bad('รหัสไซต์')}
              data-testid="emg-site"
            />
            <p className={cn('min-h-5 text-xs', siteError ? TONE.danger.value : 'text-muted-foreground')} data-testid="emg-site-name">
              {looking ? 'กำลังหาไซต์…' : siteError ? siteError : site && site.siteCode === code ? `${site.unitName}${site.departmentCode ? ` · ${site.departmentCode}` : ''}` : ''}
            </p>
          </Field>
          <Field label="ตำแหน่ง" htmlFor="emg-position">
            <Input id="emg-position" value={form.position} onChange={set('position')} placeholder="เช่น พนักงานขับรถส่วนกลาง" aria-invalid={bad('ตำแหน่ง')} />
          </Field>
          <Field label="จำนวนคน" htmlFor="emg-headcount">
            <Input id="emg-headcount" type="number" min={1} inputMode="numeric" value={form.headcount} onChange={set('headcount')} aria-invalid={bad('จำนวนคน')} />
          </Field>
          <Field label="วันที่ต้องการ">
            <DateSelectDmyBe
              allowEmpty
              value={form.required_date}
              onChange={(v) => setForm((f) => ({ ...f, required_date: v }))}
              ariaLabel="วันที่ต้องการ"
              className={cn(bad('วันที่ต้องการ') && 'rounded-lg ring-1 ring-destructive')}
            />
          </Field>
          <Field label="เวลาทำงาน" htmlFor="emg-time">
            <Input id="emg-time" value={form.work_time} onChange={set('work_time')} placeholder="เช่น 06.00-15.00 น." />
          </Field>
          <Field label="สถานที่ทำงาน" htmlFor="emg-place" className="sm:col-span-2">
            <Input id="emg-place" value={form.work_place} onChange={set('work_place')} placeholder="ที่อยู่ มีอำเภอและจังหวัด" aria-invalid={bad('สถานที่ทำงาน')} />
          </Field>
          <Field label="เพศ">
            <ToggleGroup
              type="single"
              variant="outline"
              value={form.gender}
              onValueChange={(v) => v && setForm((f) => ({ ...f, gender: v }))}
              className={cn('justify-start', bad('เพศ') && 'rounded-lg ring-1 ring-destructive')}
              aria-label="เพศ"
            >
              {EMERGENCY_GENDERS.map((g) => (
                <ToggleGroupItem key={g} value={g} size="sm" className="px-3">
                  {g}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          <Field label="อายุ">
            <div className="flex items-center gap-2">
              <Input type="number" inputMode="numeric" min={15} max={80} value={form.age_min} onChange={set('age_min')} placeholder="ตั้งแต่" aria-label="อายุตั้งแต่" aria-invalid={bad('อายุ')} />
              <span className="text-xs text-muted-foreground">ถึง</span>
              <Input type="number" inputMode="numeric" min={15} max={80} value={form.age_max} onChange={set('age_max')} placeholder="ไม่เกิน" aria-label="อายุไม่เกิน" aria-invalid={bad('อายุ')} />
            </div>
          </Field>
          <Field label="รายได้ต่อเดือน (บาท)" htmlFor="emg-income">
            <Input id="emg-income" inputMode="numeric" value={form.income} onChange={set('income')} placeholder="เช่น 15000" aria-invalid={bad('รายได้')} />
          </Field>
          <Field label="ใบขับขี่">
            <Select value={form.license} onValueChange={(v) => setForm((f) => ({ ...f, license: v }))}>
              <SelectTrigger aria-label="ใบขับขี่" aria-invalid={bad('ใบขับขี่')}>
                <SelectValue placeholder="เลือก" />
              </SelectTrigger>
              <SelectContent>
                {EMERGENCY_LICENSES.map((l) => (
                  <SelectItem key={l} value={l}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="รถรุ่น" htmlFor="emg-vehicle">
            <Input id="emg-vehicle" value={form.vehicle} onChange={set('vehicle')} placeholder="เช่น ทุกประเภท" />
          </Field>
          <Field label="ชื่อคนลาออก" htmlFor="emg-resigned">
            <Input id="emg-resigned" value={form.resigned_name} onChange={set('resigned_name')} />
          </Field>
          <Field label="ประเภทการลาออก" htmlFor="emg-reason">
            <Input id="emg-reason" value={form.resigned_reason} onChange={set('resigned_reason')} placeholder="เช่น ได้งานใหม่" />
          </Field>
          <Field label="ผู้ติดต่อหน้างาน" htmlFor="emg-contact">
            <Input id="emg-contact" value={form.contact_name} onChange={set('contact_name')} placeholder="เช่น คุณสมศรี (ลูกค้า)" />
          </Field>
          <Field label="เบอร์ผู้ติดต่อ" htmlFor="emg-phone">
            <Input id="emg-phone" inputMode="tel" value={form.contact_phone} onChange={set('contact_phone')} />
          </Field>

          <div className="space-y-2 sm:col-span-2">
            {tried && missing.length ? (
              <p className={cn('text-xs', TONE.danger.value)} data-testid="emg-missing">
                ยังขาด: {missing.join(' · ')}
              </p>
            ) : null}
            {error ? <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.danger.soft, TONE.danger.value)}>{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                ยกเลิก
              </Button>
              <Button type="submit" disabled={busy} data-testid="emg-save">
                {busy ? 'กำลังบันทึก…' : editing ? 'บันทึก' : 'บันทึกแล้วหาคน'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default EmergencyRequestDialog;

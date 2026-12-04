import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { applyLinkShowsDocument } from '@/lib/applyBuLink';
import { Button } from '@/components/ui/button';
import { trackPublicClick } from '@/lib/publicClickApi';
import { cn } from '@/lib/utils';
import { TONE } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { jobBoardCardTitle, publicJobPositionLabel } from '@/lib/unitRequestDisplay';
import { publicJobTitle } from '@/lib/publicJobTitle';
import { apiFetch } from '@/lib/apiFetch';
import { TITLE_PREFIX_OPTIONS } from '@/lib/titlePrefixOptions';
import {
  getDistrictOptions,
  getProvinceOptions,
  getSubdistrictOptions,
  getZipCodeForSubdistrict,
} from '@/lib/thaiAddressCascade';
import { EDUCATION_LEVELS, fetchPublicChannels, type PublicChannel } from '@/lib/publicApplicationsApi';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CheckCircle2, ClipboardList, Loader2, Lock, MapPin, Paperclip, PhoneCall, Send, UserRound, X } from 'lucide-react';
import { BrandMark } from '@/components/shared/BrandMark';
import { COMPANY_NAME_TH, COMPANY_WEBSITE_LABEL, COMPANY_WEBSITE_URL } from '@/lib/companyInfo';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CALL_TIME_OPTIONS } from '@/lib/callTimePreference';
import { lineBotChannelOf, referralSourceOfChannel } from '@/lib/referralChannel';
import PdpaConsentCheck from '@/components/shared/PdpaConsentCheck';
import { PDPA_CONSENT_REQUIRED_MESSAGE, PDPA_CONSENT_TEXT_APPLICANT } from '@/lib/pdpaConsent';
import { APPLY_FORM_FIELDS, isTextApplyField, type ApplyFormField } from '@/lib/applyForms';
import { boxFileQuestion, type BoxQuestion } from '@/lib/boxForm';

const MAX_DOC_MB = 3;
const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png';
const DOC_ACCEPT_MIME = ['application/pdf', 'image/jpeg', 'image/png'];

/** อ่านไฟล์เป็น base64 (ไม่รวม data: prefix) */
function readFileAsBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(f);
  });
}

export type PublicApplyDialogProps = {
  open: boolean;
  /** งานที่กดสมัคร — null เมื่อสมัครแบบไม่ระบุงาน (ปุ่มท้ายหน้า) */
  job: JobRequest | null;
  onClose: () => void;
  /** เปิดจากลิงก์ประกาศ — ไม่มี job object แต่มีบริบทประกาศ/ช่องทาง */
  posting?: {
    postingId: string;
    linkId: string;
    jobId: string | null;
    title: string;
    /** ช่องทางของลิงก์ที่ Gen (6 ต.ค. 2569) — มีค่า = ช่อง "เห็นประกาศจากช่องทางไหน" ล็อกตามลิงก์ เลือกเองไม่ได้ */
    channelLabel?: string | null;
    /** ฟอร์มมีช่องแนบเอกสาร — เลือกตอน Gen link (เจ้าของ 23 พ.ย. 2569) */
    attachDocuments?: boolean;
    /** ช่องเสริมของฟอร์มที่เลือกตอน Gen link (27 พ.ย. 2569 · `applyForms.ts`) · ว่าง = ฟอร์มมาตรฐาน */
    applyFields?: ApplyFormField[];
    /** คำถามของกล่อง แบบ Google Form (203 · 30 พ.ย. 2569) */
    boxQuestions?: BoxQuestion[];
  } | null;
};

type Gender = 'male' | 'female' | 'other';

const Field: React.FC<{
  label: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ label, required, className, children }) => (
  <div className={`space-y-1.5 ${className ?? ''}`}>
    <label className="block text-xs font-medium text-muted-foreground">
      {label}
      {required ? <span className="text-red-500"> *</span> : null}
    </label>
    {children}
  </div>
);

const SectionLabel: React.FC<{ icon: React.ReactNode; children: React.ReactNode }> = ({
  icon,
  children,
}) => (
  <div className="flex items-center gap-2 text-[11px] font-medium uppercase text-primary/80">
    {icon}
    <span>{children}</span>
  </div>
);

const PublicApplyDialog: React.FC<PublicApplyDialogProps> = ({ open, job, onClose, posting = null }) => {
  /**
   * 🔴 กดย้อนกลับตอนฟอร์มเปิดอยู่ = **ปิดฟอร์ม** ไม่ใช่หลุดออกจากหน้าไปทั้งหน้า
   * (เจ้าของสั่งทดสอบเอง 5 ก.ย. 2569 · วัดจริงก่อนแก้: ย้อนกลับแล้วเด้งไปหน้าอื่น
   * และของที่ผู้สมัครกรอกค้างไว้หายหมด — บนมือถือคนใช้ปัดย้อนกลับแทนปุ่มปิดตลอด)
   *
   * ⚠️ ไม่ต้องเรียก `useCloseOnBack` ตรงนี้แล้ว — ย้ายไปผูกที่ `<Dialog>` ของ shadcn
   * **ที่เดียวทั้งระบบ** แล้ว (Wave 3.2 · 5 ก.ย. 2569) เรียกซ้ำ = ซ้อนกันเปล่า ๆ
   */
  const [titlePrefix, setTitlePrefix] = useState('นาย');
  const [firstName, setFirstName] = useState('');
  /** PDPA (15 ต.ค. 2569) — ต้องติ๊กก่อนส่งใบสมัคร · ข้อความ `src/lib/pdpaConsent.ts` */
  const [consent, setConsent] = useState(false);
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  // ไม่เลือกไว้ล่วงหน้า (QA 17 ต.ค. 2569: เดิมตั้ง "ชาย" ไว้ คนรีบกรอกส่งเพศผิดได้)
  const [gender, setGender] = useState<Gender | ''>('');
  const [province, setProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [subdistrict, setSubdistrict] = useState('');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [education, setEducation] = useState('');
  /** id ช่องทางหลักที่ผู้สมัครเลือก — รายการจากหน้าจัดช่องทาง (28 ต.ค. 2569 เดิมล็อก 5 ค่า) */
  const [referralSource, setReferralSource] = useState('');
  const [channels, setChannels] = useState<PublicChannel[]>([]);
  const [searchParams] = useSearchParams();
  /**
   * ลิงก์มีช่องทาง = ล็อก (เจ้าของ 6 ต.ค. 2569 "Link ที่ Gen ต้อง Lock ช่องทางด้วยสิ่") · ลิงก์กลาง = เลือกเองได้
   * ลิงก์จากบอท LINE (มี lid + lsig) = ล็อก TikTok Live (เจ้าของ 9 พ.ย. 2569) · ลิงก์ที่ Gen ยังชนะ · ฝั่ง API ตัดสินจริงจากลายเซ็น
   */
  const fromLineBot = Boolean(searchParams.get('lid') && searchParams.get('lsig'));
  // Broadcast ของ LINE OA (`src=broadcast` · 30 พ.ย. 2569) = Tiktok · LINE Broadcast · แชตปกติ = Tiktok Live
  const lineCh = lineBotChannelOf(searchParams.get('src'));
  const lockedChannel = posting?.channelLabel?.trim() || (fromLineBot ? `${lineCh.parent} · ${lineCh.name}` : null);
  const lockedSource = referralSourceOfChannel(lockedChannel);
  const channelRequired = !lockedChannel && channels.length > 0;
  const [file, setFile] = useState<File | null>(null);
  // ช่องแนบเอกสาร: ลิงก์ ตั้งค่า › ลิงก์หน้าสมัคร ที่ใส่ `doc=1` (27 ต.ค. 2569) หรือลิงก์ Gen ที่เลือก "มีช่องแนบเอกสาร" (23 พ.ย. 2569)
  const showDocument = applyLinkShowsDocument(searchParams) || posting?.attachDocuments === true;
  const [note, setNote] = useState('');
  /** ช่วงที่สะดวกให้โทร (ไม่บังคับ · เจ้าของ 4 ธ.ค. 2569) — AI โทรในช่วงที่เลือก · ไม่เลือก = โทรตามปกติ */
  const [callTime, setCallTime] = useState<string>('');
  /** ช่องเสริมของฟอร์ม (27 พ.ย. 2569) — ไม่บังคับกรอก · ส่งไปเฉพาะช่องที่ฟอร์มมี (server กรองซ้ำ) */
  const extraFields = new Set(posting?.applyFields ?? []);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const setExtraField = (key: string, value: string) => setExtra((prev) => ({ ...prev, [key]: value }));
  /** คำถามของกล่อง (203 · เจ้าของ 30 พ.ย. 2569 "ตั้งได้แบบ Google form บังคับกรอกไหม") · แนบไฟล์ใช้ช่องไฟล์เดิม */
  const boxQs = posting?.boxQuestions ?? [];
  const boxFileQ = boxFileQuestion(boxQs);
  const [boxAns, setBoxAns] = useState<Record<string, string | string[]>>({});
  const setBox = (id: string, v: string | string[]) => setBoxAns((prev) => ({ ...prev, [id]: v }));
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const provinceOptions = useMemo(() => getProvinceOptions(), []);
  const districtOptions = useMemo(() => getDistrictOptions(province), [province]);
  const subdistrictOptions = useMemo(
    () => getSubdistrictOptions(province, district),
    [province, district],
  );
  const postalCode = useMemo(
    () => (province && district && subdistrict ? getZipCodeForSubdistrict(province, district, subdistrict) : null),
    [province, district, subdistrict],
  );

  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    setError(null);
  }, [open]);

  // ช่องทางหลักจากหน้าจัดช่องทาง · โหลดไม่ได้ = ไม่มีตัวเลือก (ไม่บังคับ ส่งใบได้ตามปกติ) · โหลดได้ = บังคับเลือก (28 ต.ค. 2569)
  useEffect(() => {
    if (!open || channels.length > 0) return;
    let alive = true;
    void fetchPublicChannels().then((list) => alive && setChannels(list));
    return () => {
      alive = false;
    };
  }, [open, channels.length]);

  const resetForm = () => {
    setConsent(false);
    setExtra({});
    setTitlePrefix('นาย');
    setFirstName('');
    setLastName('');
    setPhone('');
    setAge('');
    setGender('');
    setProvince('');
    setDistrict('');
    setSubdistrict('');
    setWeight('');
    setHeight('');
    setEducation('');
    setReferralSource('');
    setFile(null);
    setNote('');
    setCallTime('');
  };

  const onPickFile = (f: File | null) => {
    if (!f) {
      setFile(null);
      return;
    }
    if (!DOC_ACCEPT_MIME.includes(f.type)) {
      setError('รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG');
      return;
    }
    if (f.size > MAX_DOC_MB * 1024 * 1024) {
      setError(`ไฟล์ใหญ่เกินไป (สูงสุด ${MAX_DOC_MB}MB)`);
      return;
    }
    setError(null);
    setFile(f);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (firstName.trim().length < 1) return setError('กรุณากรอกชื่อ');
    if (lastName.trim().length < 1) return setError('กรุณากรอกนามสกุล');
    const phoneDigits = phone.replace(/\D/g, '');
    // เบอร์ไทย: ขึ้นต้น 0 · 9–10 หลัก (บ้าน/มือถือ)
    if (!/^0\d{8,9}$/.test(phoneDigits)) {
      return setError('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (เช่น 0812345678)');
    }
    const ageNum = Number(age.trim());
    if (!Number.isFinite(ageNum) || ageNum < 15 || ageNum > 80) {
      return setError('กรุณากรอกอายุให้ถูกต้อง (15–80 ปี)');
    }
    if (!gender) return setError('กรุณาเลือกเพศ');
    if (!province) return setError('กรุณาเลือกจังหวัด');
    if (!district) return setError('กรุณาเลือกอำเภอ/เขต');
    if (!subdistrict) return setError('กรุณาเลือกตำบล/แขวง');
    // 28 ต.ค. 2569 เจ้าของ Choice "บังคับเลือกช่องทาง" — ใบที่ไม่มีช่องทางเคยกองเป็น "ไม่รู้ช่องทาง" 25 ใบ
    // ลิงก์ที่ล็อกช่องทางแล้วไม่ต้องเลือก · โหลดรายการช่องทางไม่ได้ = ไม่บังคับ (ห้ามทำให้ส่งใบไม่ได้)
    if (channelRequired && !referralSource) return setError('กรุณาเลือกช่องทางที่เห็นประกาศ');
    // ข้อบังคับของฟอร์มกล่อง — server ตรวจซ้ำ
    for (const q of boxQs) {
      if (!q.required) continue;
      const v = boxAns[q.id];
      const empty = q.type === 'file' ? !file : Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim();
      if (empty) return setError(`กรุณาตอบ: ${q.label}`);
    }
    if (!consent) return setError(PDPA_CONSENT_REQUIRED_MESSAGE);

    setSubmitting(true);
    try {
      const document = file
        ? { filename: file.name, mime: file.type, base64: await readFileAsBase64(file) }
        : null;
      const res = await apiFetch('/api/public/apply', {
        method: 'POST',
        body: JSON.stringify({
          title_prefix: titlePrefix || null,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: phone.trim(),
          age: ageNum,
          gender,
          province,
          district,
          subdistrict,
          postal_code: postalCode,
          weight_kg: weight.trim() ? Number(weight) : null,
          height_cm: height.trim() ? Number(height) : null,
          education: education || null,
          // ช่องทางที่เลือก = id ช่องทางหลัก · ฝั่ง API อ่านชื่อจากฐานแล้วคิด referral_source เอง (ลิงก์ที่ล็อกช่องทางชนะ)
          referral_source: lockedSource,
          // ลิงก์บอท LINE = id ของ Tiktok Live (ลายเซ็นไม่ผ่านก็ยังได้ช่องทางนี้) · ลิงก์ที่ Gen = ฝั่ง API ใช้ช่องทางของลิงก์
          channel_id: posting?.channelLabel?.trim()
            ? null
            : fromLineBot
              ? (channels.find((c) => c.name === lineCh.parent)?.children.find((k) => k.name === lineCh.name)?.id ?? null)
              : referralSource || null,
          // ลิงก์จาก LINE Bot So Work (28 ต.ค. 2569) — ส่งต่อให้ API ตรวจลายเซ็นเอง (หน้าเว็บไม่รู้ secret)
          lid: searchParams.get('lid'),
          lsig: searchParams.get('lsig'),
          src: searchParams.get('src'),
          document,
          job_id: job?.id ?? posting?.jobId ?? null,
          /**
           * 🔴 `job_title` ต้องเป็น **ตำแหน่งงาน** ไม่ใช่ชื่อหน่วยงาน
           * เดิมใส่ `jobBoardCardTitle(job)` ซึ่งคืน **ชื่อหน่วยงาน** → ใบสมัครทุกใบ
           * เก็บชื่อบริษัทไว้ในช่องตำแหน่ง ผลคือ:
           *   · คอลัมน์ "ตำแหน่ง — หน่วยงาน" โชว์ชื่อบริษัทซ้ำสองรอบ
           *   · ตัวย้ายอัตโนมัติ (098) เทียบ "ตำแหน่งเดียวกัน" ไม่เจอสักใบ
           * ชื่อหน่วยงานมีช่องของตัวเองอยู่แล้วที่ `unit_name` บรรทัดถัดไป
           */
          job_title: job ? publicJobPositionLabel(job) : posting?.title ?? null,
          unit_name: job?.unit_name ?? null,
          posting_id: posting?.postingId ?? null,
          link_id: posting?.linkId ?? null,
          /**
           * 🔴 ช่อง "ตำแหน่งที่สนใจ" ถูกถอดจากฟอร์มแล้ว (เจ้าของสั่ง 30 ก.ย. 2569: *"ไม่ต้องเลือกตำแหน่งแล้ว"*)
           * ผู้สมัครเลือกใบขอมาแล้วตั้งแต่ก่อนเปิดฟอร์ม ⇒ ส่งตำแหน่งของใบนั้นให้เอง (ค่าเดียวกับที่ช่องเดิมเติมให้)
           * คอลัมน์/ตัวกรอง "ตำแหน่งที่สนใจ" ในรายชื่อผู้สมัครจึงยังมีค่าเหมือนเดิม
           */
          position_interest: (job ? publicJobPositionLabel(job) : posting?.title) || null,
          note: note.trim() || null,
          call_time: callTime || null,
          pdpa_consent: true,
          ...(extraFields.size > 0 ? { extra } : {}),
          ...(boxQs.length > 0 ? { box: boxAns } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message || 'ส่งใบสมัครไม่สำเร็จ กรุณาลองใหม่');
      }
      setSubmitted(true);
      // แท็กว่าใบนี้มีคนส่งใบสมัครจริง — คู่กับยอด "กดสมัคร" จะได้รู้ว่ากดแล้วส่งจริงกี่ %
      trackPublicClick('submit', {
        jobRef: job?.id ?? null,
        postingId: posting?.postingId ?? null,
      });
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งใบสมัครไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {/*
        โครงตามไฟล์ตัวอย่างของเจ้าของ (so-apply-redesign.html · 4 ธ.ค. 2569 "ฉันไม่เห็นว่ามันจะเหมือนหน้า Html เลยนะ")
        หัวบริษัท → การ์ดตำแหน่งงาน → ฟอร์มในการ์ด → ป้ายความมั่นใจ → คำเตือนไม่เก็บเงิน → ชื่อบริษัท+เว็บ
        Choice: ช่องครบเท่าเดิม · ฟอนต์ Kanit + สีของระบบ (ไม่ใช้ฟอนต์/สีของไฟล์ตัวอย่าง)
      */}
      <DialogContent className="flex max-h-[96dvh] w-[calc(100%-1rem)] max-w-[40rem] flex-col gap-0 overflow-hidden rounded-3xl border-border/70 bg-muted p-0">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border bg-background px-5 py-3 text-left">
          <div className="flex items-center gap-3 pr-8">
            <BrandMark size="md" className="h-11 w-11 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="text-base font-medium leading-tight text-foreground">{COMPANY_NAME_TH}</p>
              <DialogTitle className="text-xs font-normal text-muted-foreground">{submitted ? 'ส่งใบสมัครแล้ว' : 'ฟอร์มสมัครงาน'}</DialogTitle>
              <DialogDescription className="sr-only">
                {submitted ? 'ทีมสรรหาจะติดต่อกลับตามเบอร์ที่ให้ไว้' : 'กรอกข้อมูลติดต่อ แล้วทีมสรรหาจะติดต่อกลับ'}
              </DialogDescription>
            </div>
          </div>
          {/* การ์ดตำแหน่งงานอยู่กับหัว ไม่เลื่อนตามฟอร์ม (เจ้าของ 4 ธ.ค. 2569 "ห้ามเลื่อนตามให้คงไว้")
              ตำแหน่งเด่นสุด (ตัวเดียวกับบรรทัดตำแหน่งบนการ์ดประกาศ) · จุดทำงานใต้ลงมา */}
          {job ? (
            <div className="mt-3 rounded-2xl bg-primary px-5 py-3 text-primary-foreground">
              <p className="text-lg font-medium leading-tight sm:text-xl">{publicJobTitle(job)}</p>
              <p className="mt-0.5 line-clamp-1 text-sm opacity-90">{jobBoardCardTitle(job)}</p>
            </div>
          ) : null}
        </DialogHeader>

        {submitted ? (
          <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/12">
              <CheckCircle2 className="h-9 w-9 text-emerald-500" />
            </span>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              ขอบคุณที่สนใจร่วมงานกับเรา เราได้รับข้อมูลของคุณเรียบร้อยแล้ว
            </p>
            {/**
              * บอกล่วงหน้าว่าจะมี AI โทรหา (เจ้าของสั่ง 17 ส.ค. 2569) — คนไม่รู้ตัวว่า
              * เป็นระบบอัตโนมัติมักไม่รับสายเบอร์แปลก หรือรับแล้ววางเพราะนึกว่ามิจฉาชีพ
              * ⚠️ พูดให้ตรงกับที่ระบบทำจริง: AI โทรก่อน แล้วเจ้าหน้าที่ตามทีหลัง
              */}
            <div className="w-full max-w-xs rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-left dark:border-sky-800 dark:bg-sky-950/40">
              <p className="flex items-center gap-1.5 text-sm font-medium text-sky-800 dark:text-sky-200">
                <PhoneCall className="h-4 w-4 shrink-0" aria-hidden />
                เตรียมรับสายจากเรานะครับ
              </p>
              <p className="mt-1 text-xs leading-relaxed text-sky-900/80 dark:text-sky-100/80">
                สยามราชธานีใช้ระบบ AI โทรสอบถามความสนใจก่อนเป็นด่านแรก
                หากสนใจงาน เจ้าหน้าที่จะโทรกลับไปนัดหมายอีกครั้ง
              </p>
            </div>
            <Button size="sm"
              type="button"
              onClick={onClose}
              className="w-full py-3 text-sm font-medium"
            >
              ปิดหน้าต่าง
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3 sm:px-4 sm:py-4">
              <div className="flex flex-col gap-5 rounded-2xl border border-border bg-background px-4 py-4 sm:px-5 sm:py-5">
              <div>
                <p className="text-lg font-medium text-foreground">ฟอร์มสมัครงาน</p>
                <p className="text-xs text-muted-foreground">
                  ช่องที่มี <span className={TONE.danger.value}>*</span> ต้องกรอก ใช้เวลาประมาณ 1 นาที
                </p>
              </div>
              {/* ── ข้อมูลผู้สมัคร ── */}
              <section className="space-y-3">
                <SectionLabel icon={<UserRound className="h-3.5 w-3.5" />}>ข้อมูลผู้สมัคร</SectionLabel>

                <div className="grid grid-cols-[5rem_1fr] gap-2.5 sm:grid-cols-[6rem_1fr_1fr]">
                  <Field label="คำนำหน้า">
                    <select
                      value={titlePrefix}
                      onChange={(e) => setTitlePrefix(e.target.value)}
                      className="jarvis-soft-field"
                    >
                      {/* ผู้สมัครงานอายุ 15 ขึ้นไป — ไม่มีเด็กชาย/เด็กหญิง */}
                      {TITLE_PREFIX_OPTIONS.filter((o) => o.value && !o.value.startsWith('เด็ก')).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="ชื่อ" required>
                    <input
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="เช่น สมชาย"
                      autoComplete="given-name"
                      required
                      className="jarvis-soft-field"
                    />
                  </Field>
                  <Field label="นามสกุล" required className="col-span-2 sm:col-span-1">
                    <input
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="เช่น ใจดี"
                      autoComplete="family-name"
                      required
                      className="jarvis-soft-field"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[1fr_5.5rem_7rem]">
                  <Field label="เบอร์โทรศัพท์" required className="col-span-2 sm:col-span-1">
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="เช่น 0812345678"
                      autoComplete="tel"
                      inputMode="tel"
                      maxLength={12}
                      required
                      className="jarvis-soft-field"
                    />
                  </Field>
                  <Field label="อายุ" required>
                    <input
                      type="number"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="ปี"
                      inputMode="numeric"
                      min={15}
                      max={80}
                      required
                      className="jarvis-soft-field"
                    />
                  </Field>
                  <Field label="เพศ" required>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as Gender | '')}
                      required
                      className="jarvis-soft-field"
                    >
                      <option value="" disabled>
                        เลือก
                      </option>
                      <option value="male">ชาย</option>
                      <option value="female">หญิง</option>
                      <option value="other">อื่นๆ</option>
                    </select>
                  </Field>
                </div>
              </section>

              {/* ── ที่อยู่ ── */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <SectionLabel icon={<MapPin className="h-3.5 w-3.5" />}>ที่อยู่</SectionLabel>
                  {postalCode ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                      รหัสไปรษณีย์ {postalCode}
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <Field label="จังหวัด" required>
                    <select
                      value={province}
                      onChange={(e) => {
                        setProvince(e.target.value);
                        setDistrict('');
                        setSubdistrict('');
                      }}
                      required
                      className="jarvis-soft-field"
                    >
                      <option value="">— เลือกจังหวัด —</option>
                      {provinceOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="อำเภอ / เขต" required>
                    <select
                      value={district}
                      onChange={(e) => {
                        setDistrict(e.target.value);
                        setSubdistrict('');
                      }}
                      disabled={!province}
                      required
                      className="jarvis-soft-field disabled:opacity-50"
                    >
                      <option value="">{!province ? 'เลือกจังหวัดก่อน' : '— เลือกอำเภอ/เขต —'}</option>
                      {districtOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="ตำบล / แขวง" required>
                    <select
                      value={subdistrict}
                      onChange={(e) => setSubdistrict(e.target.value)}
                      disabled={!province || !district}
                      required
                      className="jarvis-soft-field disabled:opacity-50"
                    >
                      <option value="">
                        {!province || !district ? 'เลือกอำเภอ/เขตก่อน' : '— เลือกตำบล/แขวง —'}
                      </option>
                      {subdistrictOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </section>

              {/* ── ข้อมูลเพิ่มเติม ── */}
              <section className="space-y-3">
                <SectionLabel icon={<ClipboardList className="h-3.5 w-3.5" />}>ข้อมูลเพิ่มเติม</SectionLabel>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <Field label="น้ำหนัก (กก.)">
                    <input
                      type="number"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      placeholder="กก."
                      inputMode="decimal"
                      min={20}
                      max={400}
                      className="jarvis-soft-field"
                    />
                  </Field>
                  <Field label="ส่วนสูง (ซม.)">
                    <input
                      type="number"
                      value={height}
                      onChange={(e) => setHeight(e.target.value)}
                      placeholder="ซม."
                      inputMode="decimal"
                      min={80}
                      max={260}
                      className="jarvis-soft-field"
                    />
                  </Field>
                  <Field label="วุฒิการศึกษา" className="col-span-2">
                    <select
                      value={education}
                      onChange={(e) => setEducation(e.target.value)}
                      className="jarvis-soft-field"
                    >
                      <option value="">— เลือกวุฒิ —</option>
                      {EDUCATION_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                {/* มาจากลิงก์ (รู้ช่องทางแล้ว) = ไม่ถาม · เข้าหน้าตรง = ถามและบังคับ (เจ้าของ 4 ธ.ค. 2569 Choice) — ค่าที่ส่งยังเป็นช่องทางของลิงก์เหมือนเดิม */}
                {lockedChannel ? (
                  <input type="hidden" value={lockedChannel} data-testid="apply-channel-locked" readOnly />
                ) : (
                <Field label="เห็นประกาศจากช่องทางไหน" required={channelRequired}>
                  {(
                    <select
                      value={referralSource}
                      onChange={(e) => setReferralSource(e.target.value)}
                      className="jarvis-soft-field"
                      required={channelRequired}
                      aria-label="เห็นประกาศจากช่องทางไหน"
                    >
                      <option value="">— เลือกช่องทาง —</option>
                      {/* ช่องทางรองอย่างเดียว ไม่มีหัวช่องทางหลัก (เจ้าของ 28 ต.ค. 2569 "จัดกลุ่มตามช่องทางรอง") · หลักที่ไม่มีรอง = ตัวหลัก */}
                      {channels
                        .flatMap((c) => (c.children.length > 0 ? c.children : [{ id: c.id, name: c.name }]))
                        .map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name}
                          </option>
                        ))}
                    </select>
                  )}
                </Field>
                )}

                {/* ช่องเสริมของฟอร์ม (27 พ.ย. 2569 · ตั้งค่า › แบบฟอร์มใบสมัคร) — ไม่บังคับกรอก · ลิงก์ฟอร์มมาตรฐานไม่มีส่วนนี้ */}
                {APPLY_FORM_FIELDS.filter((f) => extraFields.has(f.key) && isTextApplyField(f.key)).map((f) =>
                  f.key === 'salary' ? (
                    <Field key={f.key} label={`${f.label} (บาท)`}>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={extra.salaryMin ?? ''}
                          onChange={(e) => setExtraField('salaryMin', e.target.value.replace(/[^\d,]/g, ''))}
                          placeholder="ต่ำสุด เช่น 15,000"
                          aria-label="เงินเดือนที่ต้องการ ต่ำสุด"
                          className="jarvis-soft-field"
                          data-testid="apply-extra-salaryMin"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={extra.salaryMax ?? ''}
                          onChange={(e) => setExtraField('salaryMax', e.target.value.replace(/[^\d,]/g, ''))}
                          placeholder="สูงสุด เช่น 20,000"
                          aria-label="เงินเดือนที่ต้องการ สูงสุด"
                          className="jarvis-soft-field"
                          data-testid="apply-extra-salaryMax"
                        />
                      </div>
                    </Field>
                  ) : (
                    <Field key={f.key} label={f.label}>
                      <input
                        type="text"
                        value={extra[f.key] ?? ''}
                        onChange={(e) => setExtraField(f.key, e.target.value)}
                        placeholder={f.placeholder}
                        maxLength={120}
                        className="jarvis-soft-field"
                        data-testid={`apply-extra-${f.key}`}
                      />
                    </Field>
                  ),
                )}

                {/* คำถามของกล่อง (203 · 30 พ.ย. 2569) — ตั้งที่ ตั้งค่าบอร์ด › ประเภทกล่อง › ฟอร์ม */}
                {boxQs
                  .filter((q) => q.type !== 'file')
                  .map((q) => (
                    <Field key={q.id} label={q.label} required={q.required}>
                      {q.type === 'paragraph' ? (
                        <textarea
                          value={String(boxAns[q.id] ?? '')}
                          onChange={(e) => setBox(q.id, e.target.value)}
                          rows={3}
                          maxLength={2000}
                          className="jarvis-soft-field"
                          data-testid={`apply-box-${q.id}`}
                        />
                      ) : q.type === 'choice' ? (
                        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={q.label}>
                          {(q.options ?? []).map((o) => (
                            <label key={o} className="flex cursor-pointer items-center gap-2 rounded-full border border-border/70 px-3 py-1.5 text-sm">
                              <input type="radio" name={q.id} checked={boxAns[q.id] === o} onChange={() => setBox(q.id, o)} />
                              {o}
                            </label>
                          ))}
                        </div>
                      ) : q.type === 'checkbox' ? (
                        <div className="flex flex-wrap gap-2" aria-label={q.label}>
                          {(q.options ?? []).map((o) => {
                            const cur = Array.isArray(boxAns[q.id]) ? (boxAns[q.id] as string[]) : [];
                            return (
                              <label key={o} className="flex cursor-pointer items-center gap-2 rounded-full border border-border/70 px-3 py-1.5 text-sm">
                                <input
                                  type="checkbox"
                                  checked={cur.includes(o)}
                                  onChange={(e) => setBox(q.id, e.target.checked ? [...cur, o] : cur.filter((x) => x !== o))}
                                />
                                {o}
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type={q.type === 'number' ? 'number' : q.type === 'date' ? 'date' : 'text'}
                          inputMode={q.type === 'number' ? 'numeric' : undefined}
                          value={String(boxAns[q.id] ?? '')}
                          onChange={(e) => setBox(q.id, e.target.value)}
                          maxLength={200}
                          className="jarvis-soft-field"
                          data-testid={`apply-box-${q.id}`}
                        />
                      )}
                    </Field>
                  ))}

                {showDocument ? (
                <Field label={boxFileQ ? `${boxFileQ.label} (PDF/รูป ≤ ${MAX_DOC_MB}MB)` : `แนบเอกสาร (PDF/รูป ≤ ${MAX_DOC_MB}MB)`} required={boxFileQ?.required}>
                  {file ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-secondary/40 px-3 py-2">
                      <Paperclip className="h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => setFile(null)}
                        aria-label="ลบไฟล์"
                        className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border bg-background/60 px-3 py-2.5 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground">
                      <Paperclip className="h-4 w-4" />
                      เลือกไฟล์เอกสาร (เช่น เรซูเม่ วุฒิ บัตรประชาชน)
                      <input
                        type="file"
                        accept={DOC_ACCEPT}
                        onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
                        className="hidden"
                      />
                    </label>
                  )}
                </Field>
                ) : null}
                {/* ช่วงที่สะดวกให้โทร — เลือกแทนพิมพ์ในหมายเหตุ (เจ้าของ 4 ธ.ค. 2569) · กดซ้ำ = ยกเลิกที่เลือก */}
                <Field label="สะดวกให้โทรช่วงไหน">
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={callTime}
                    onValueChange={(v) => setCallTime(v)}
                    aria-label="สะดวกให้โทรช่วงไหน"
                    // ปุ่มกว้างเท่ากัน ชื่อช่วงบน เวลาล่าง (เจ้าของ 4 ธ.ค. 2569 "มันดูไม่สวยเลย") · มือถือ 2 คอลัมน์
                    className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {CALL_TIME_OPTIONS.map((o) => (
                      <ToggleGroupItem
                        key={o.id}
                        value={o.id}
                        className="flex h-14 w-full flex-col items-center justify-center gap-0 rounded-xl px-2"
                      >
                        <span className="text-sm">{o.label}</span>
                        <span className="text-xs font-normal opacity-70">{o.hint}</span>
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>
                {/* ช่อง "ตำแหน่งที่สนใจ" ถอดแล้ว (30 ก.ย. 2569) — ตำแหน่งมาจากใบขอที่เลือก · หมายเหตุย้ายมาอยู่ท้ายก้อนนี้ */}
                <Field label="ข้อมูลเพิ่มเติม (ถ้ามี)">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="เช่น ประสบการณ์ทำงาน"
                    rows={2}
                    className="jarvis-soft-area resize-none"
                  />
                </Field>
              </section>

              <PdpaConsentCheck checked={consent} onChange={setConsent} text={PDPA_CONSENT_TEXT_APPLICANT} />

              {error ? (
                <p className={cn('rounded-xl border px-3.5 py-2.5 text-xs font-medium', TONE.danger.soft, TONE.danger.value)}>
                  {error}
                </p>
              ) : null}
              </div>

              {/* ป้ายความมั่นใจ (แบบไฟล์ตัวอย่าง) — พูดเท่าที่ระบบทำจริง */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { icon: <CheckCircle2 className={cn('h-5 w-5', TONE.success.value)} aria-hidden />, title: 'สมัครฟรี', sub: 'ไม่มีค่าใช้จ่าย' },
                  { icon: <PhoneCall className={cn('h-5 w-5', TONE.success.value)} aria-hidden />, title: 'โทรกลับ', sub: 'ตามช่วงที่สะดวก' },
                  { icon: <Lock className={cn('h-5 w-5', TONE.success.value)} aria-hidden />, title: 'ข้อมูลปลอดภัย', sub: 'คุ้มครองตาม PDPA' },
                ].map((b) => (
                  <div key={b.title} className="flex flex-col items-center gap-1 rounded-2xl border border-border bg-background px-2 py-3 text-center">
                    {b.icon}
                    <p className="text-sm font-medium text-foreground">{b.title}</p>
                    <p className="text-xs text-muted-foreground">{b.sub}</p>
                  </div>
                ))}
              </div>
              <p className="rounded-xl border border-dashed border-border bg-background px-3 py-2 text-center text-xs text-muted-foreground">
                สยามราชธานี<span className="font-medium text-foreground">ไม่เรียกเก็บเงิน</span>จากผู้สมัครทุกกรณี
              </p>
              <p className="pb-1 text-center text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{COMPANY_NAME_TH}</span>
                <br />
                <a href={COMPANY_WEBSITE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                  {COMPANY_WEBSITE_LABEL}
                </a>
              </p>
            </div>

            {/* Footer */}
            <div className="shrink-0 border-t border-border bg-background px-4 py-3 sm:px-5">
              <Button
                type="submit"
                disabled={submitting}
                className="h-12 w-full text-base font-medium"
              >
                {submitting ? <Loader2 className="animate-spin" /> : <Send aria-hidden />}
                ส่งใบสมัคร
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default PublicApplyDialog;

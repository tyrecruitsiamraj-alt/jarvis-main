import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarX, Check, ChevronDown, Loader2, Pencil, PhoneOff, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { fetchNoCallReasons, setApplicationNoCall } from '@/lib/applicantNoCallApi';
import type { NoCallReason } from '@/lib/applicantNoCall';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { APPOINTMENT_TIMES, appointmentAtWithTime, appointmentWhenText } from '@/lib/appointmentTime';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import DateSelectDmyBe from '@/components/shared/DateSelectDmyBe';
import ApplicantBuMover from '@/components/recruit-rm/ApplicantBuMover';
import ApplicantInfoPanel from '@/components/recruit-rm/ApplicantInfoPanel';
import ApplicantPhoneFix from '@/components/recruit-rm/ApplicantPhoneFix';
import {
  AttendanceTable,
  CallsTable,
  ContactsTable,
  HistoryTable,
  AppointmentHistoryTable,
  RecordLoadProvider,
  type RecordLoadState,
} from '@/components/recruit-rm/ApplicantRecordTables';
import { cn } from '@/lib/utils';
import { ATTENDANCE_LABEL } from '@/lib/appointmentAttendance';
import { SCREENING_LABEL, SCREENING_RESULTS, type ScreeningResult } from '@/lib/appointmentScreening';
import { TONE } from '@/lib/designTokens';
import { EM_DASH } from '@/lib/displayFallback';
import {
  fetchApplicantDetailExtras,
  fetchAttendanceLogs,
  recordAppointmentAttendance,
  setApplicationCancelled,
  updateApplicationProfile,
  type ApplicantDetailExtras,
  type AttendanceLogItem,
  type PublicApplication,
} from '@/lib/publicApplicationsApi';
import { fetchRecruitReasons } from '@/lib/recruitReasonsApi';
import type { RecruitReason } from '@/lib/recruitReasons';
import { fetchContactLogs, saveContactLog, type ContactLog } from '@/lib/applicationContactsApi';
import { fetchSiamrajUnitRequests } from '@/lib/siamrajUnitRequestsApi';
import { jobBoardCardTitle, publicJobPositionLabel } from '@/lib/unitRequestDisplay';
import { publicJobTitle } from '@/lib/publicJobTitle';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { jobPickLabel } from '@/lib/jobPickLabel';

/** ป้ายหน่วยงานของนัด — ตัวเดียวกับฟอร์มเพิ่มผู้สมัคร (`jobPickLabel` · 21 ต.ค. 2569) */
const appointmentUnitLabel = jobPickLabel;
import { canRecordAttendance } from '@/lib/appointmentAttendance';
import { buildAppointmentHistory } from '@/lib/appointmentHistory';
import { profileDraftOf, profilePatchFromDraft, type ProfileDraft } from '@/lib/applicantProfileEdit';
import {
  APPOINTMENT_PLACES,
  APPOINTMENT_PLACE_OTHER,
  DETAIL_TABS,
  PROCESS_STEPS,
  appointmentPlaceValue,
  contactChoiceOf,
  detailCallRows,
  followUpChoiceOf,
  type ContactChoice,
  type DetailTab,
  type FollowUpChoice,
} from '@/lib/applicantDetail';
import type { JobRequest } from '@/types';

/**
 * ═══ ป๊อป "รายละเอียดผู้สมัคร" แบบรูป iRecruit (เจ้าของสั่ง 1 ต.ค. 2569) ═══
 *
 * เจ้าของ: *"ปุ่มดูรายละเอียด ต้องได้รายละเอียดแบบรูปที่ส่งให้"*
 * - **ขั้นตอนการดำเนินการ 3 ขั้น** — การติดต่อ (สำเร็จ/ไม่สำเร็จ) · การนัดหมาย (นัดหมายใหม่ + วันที่/สถานที่/หน่วยงาน)
 *   · การติดตามนัด (สำเร็จ = มาตามนัด · ไม่สำเร็จ = ไม่มา/เลื่อนนัด)
 * - **แท็บ** ข้อมูลผู้สมัคร (แก้ไขได้ · เก็บ log ว่าใครแก้ ไม่โชว์ log) / ประวัติการสมัคร / การโทร /
 *   การติดต่อ / การนัดหมาย / ติดตามนัดหมาย
 * - กดเลือกในขั้นตอน/แก้ข้อมูลแล้ว **ยังไม่เขียน** จนกด "บันทึก" (เขียนทีละอย่างตามลำดับ · ล้มกลางทางบอกว่าอะไรบันทึกแล้ว)
 * - ก้อน "ยกเลิกข้อมูลผู้สมัคร" อยู่ในโหมด profile (135 · 4 ต.ค. 2569)
 *
 *
 * 🔴 Journey ของเจ้าของ (4 ต.ค. 2569 · ตรงกับ iRecruit): ติดต่อสำเร็จ → ปุ่ม "นัดหมาย / นัดหมายไม่สำเร็จ" ถึงขึ้น ·
 * นัดหมาย = วันที่ + สถานที่นัดหมาย (รายการเดียวกับ iRecruit · อื่นๆ พิมพ์เอง) + ลงหน่วยงาน ·
 * นัดหมายไม่สำเร็จ = เหตุผล (master ขั้นนัดหมาย × ไม่สำเร็จ) · ติดต่อไม่สำเร็จ = เหตุผลอย่างเดียว
 *
 * ของเดิมที่ยังอยู่: เหตุผลไม่สำเร็จจาก master (process การติดต่อ × ไม่สำเร็จ) · หน่วยงานจากใบขอที่ยังเปิด
 * + "หาล่วงหน้า" · แก้เบอร์ใบที่ติดธง (087) · ไฟล์แนบ · สถานะใบขยับที่ server (นัดได้ → converted)
 * 🔴 `embedded` = คืนเนื้อเปล่า ๆ ไม่ห่อ Dialog (ฝังใน "ป๊อปดูรายชื่อ" ของกล่องงาน) — ห้ามซ้อน Dialog ใน Dialog
 */
const ADVANCE = '__advance__';
const EMPTY_EXTRAS: ApplicantDetailExtras = { history: [], aiCalls: [], staffCalls: [], dialCalls: [], appointmentHistory: [] };

const StepNo: React.FC<{ n: number; done: boolean }> = ({ n, done }) => (
  <span
    className={cn(
      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
      done ? cn(TONE.success.wash, TONE.success.value) : cn(TONE.neutral.wash, TONE.neutral.value),
    )}
    aria-hidden
  >
    {n}
  </span>
);

/**
 * หน้าติดตามนัดหมายใช้คำของปุ่มการติดต่อ "ติดต่อสำเร็จ / ติดต่อไม่สำเร็จ" ในตารางการติดต่อ/การโทร
 * (เจ้าของ 18 พ.ย. 2569 "คำว่าติดต่อไม่ได้แก้เป็นติดต่อไม่สำเร็จ ตามปุ่มการติดต่อเลย" · Choice "เฉพาะหน้าติดตามนัดหมาย") — หน้าอื่นคงคำกลาง
 */
const APPOINTMENT_CONTACT_WORDS = { ok: 'ติดต่อสำเร็จ', fail: 'ติดต่อไม่สำเร็จ' } as const;
const appointmentContactText = (t: string) =>
  t.replace(/^ติดต่อไม่ได้/, APPOINTMENT_CONTACT_WORDS.fail).replace(/^ติดต่อได้/, APPOINTMENT_CONTACT_WORDS.ok);

const StepHead: React.FC<{ index: 0 | 1 | 2; done: boolean; children?: React.ReactNode }> = ({ index, done, children }) => {
  const s = PROCESS_STEPS[index];
  return (
    <div className="flex flex-wrap items-center gap-3 p-3">
      <StepNo n={s.no} done={done} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{s.title}</p>
        <p className="text-xs text-muted-foreground">{s.hint}</p>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-1.5">{children}</div> : null}
    </div>
  );
};

export default function ApplicantContactDialog({
  application,
  onClose,
  onSaved,
  embedded = false,
  mode = 'contact',
  onCancelled,
  recruiterName = null,
  jobRecruiterName,
}: {
  application: PublicApplication | null;
  onClose: () => void;
  /**
   * บันทึกสำเร็จ — ให้หน้าแม่ reload ลิสต์ (สถานะใบเปลี่ยน แถวอาจย้ายแท็บ)
   * `patch` = ค่าผลติดต่อที่เพิ่งบันทึก ให้หน้าแม่แก้แถวบนจอทันที ไม่ต้องรอโหลดใหม่ทั้งชุด
   * (เจ้าของ 4 ธ.ค. 2569 "กดลงผลก็ชอบค้าง" · วัดกับผู้สมัครทดสอบ: บันทึก 0.09 วิ แต่แถวเปลี่ยนหลังโหลดรายชื่อใหม่ 6 วิ)
   */
  onSaved: (patch?: Partial<PublicApplication>) => void;
  /** true = คืนเนื้อเปล่า ๆ ไม่ห่อ Dialog (ฝังในป๊อปดูรายชื่อของกล่องงาน) · 🔴 ห้ามซ้อน Dialog ใน Dialog */
  embedded?: boolean;
  /**
   * `profile` = ปุ่มดูข้อมูลของแท็บผู้สมัคร (เจ้าของส่งรูป iRecruit 4 ต.ค. 2569): **ไม่มีขั้นตอน 3 ขั้น** ·
   * แท็บ 6 อันเหมือนเดิม · มีก้อน "ยกเลิกข้อมูลผู้สมัคร" · ปุ่มล่างเหลือ ปิด (บันทึกโผล่ตอนแก้ข้อมูล)
   * `contact` (ค่าเดิม) = แท็บการติดต่อ: ขั้น 1 การติดต่อ → กดติดต่อสำเร็จแล้วขั้น 2 การนัดหมายถึงโผล่ (เจ้าของสั่ง 4 ต.ค. 2569)
   * `appointment` = แท็บติดตามนัดหมาย: นัดปัจจุบัน + ขั้น 3 การติดตามนัด (*"การติดตามนัดต้องไปอยู่ที่หน้าติดตามนัดหมาย"*)
   */
  mode?: 'contact' | 'appointment' | 'profile';
  /** ยกเลิกข้อมูลผู้สมัครสำเร็จ (โหมด profile) — หน้าแม่ปิดป๊อป + โหลดใหม่ (ใบหายจากรายชื่อหลัก) */
  onCancelled?: () => void;
  /** ข้อมูลผู้สรรหา = เจ้าหน้าที่สรรหาของใบขอ (ชื่อเดียวกับคอลัมน์ "เจ้าของงาน") — หน้าแม่หาให้ · 16 ต.ค. 2569 */
  recruiterName?: string | null;
  /** ผู้สรรหาของใบขอ (ไม่นับที่แก้รายคน) — ตัวเลือก "ตามใบขอ" ตอนแก้ข้อมูล · ไม่ส่ง = ใช้ recruiterName */
  jobRecruiterName?: string | null;
}) {
  const a = application;
  const [tab, setTab] = useState<DetailTab>('info');

  // ── ขั้น 1 การติดต่อ — กดเลือก = จะบันทึกผลติดต่อครั้งใหม่ (log รายครั้ง กดผลเดิมซ้ำก็นับเป็นครั้งใหม่)
  const [contactPicked, setContactPicked] = useState<ContactChoice | null>(null);
  const [reasonId, setReasonId] = useState('');
  // ── ขั้น 2 การนัดหมาย — 'ok' = นัดได้ (กรอกวัน/ที่/หน่วยงาน) · 'fail' = นัดหมายไม่สำเร็จ (เลือกเหตุผล)
  const [apptPick, setApptPick] = useState<'ok' | 'fail' | null>(null);
  const [apptDate, setApptDate] = useState('');
  /** เวลานัด HH:MM (21 ต.ค. 2569 · ต้องกรอก) — ดู src/lib/appointmentTime.ts */
  const [apptTime, setApptTime] = useState('');
  const [apptPlace, setApptPlace] = useState('');
  const [apptPlaceOther, setApptPlaceOther] = useState('');
  const [apptJob, setApptJob] = useState(ADVANCE);
  const [apptReasonId, setApptReasonId] = useState('');
  // ── ขั้น 3 การติดตามนัด — 'fail' ที่ยังไม่เลือกไม่มา/เลื่อนนัด = ค้างให้เลือก
  const [followPicked, setFollowPicked] = useState<FollowUpChoice | 'fail' | null>(null);
  /** ผ่าน/ไม่ผ่าน หลังมา (151 · QA 18 ต.ค. 2569 — เดิมลงได้แค่บนแถว) */
  const [screenPicked, setScreenPicked] = useState<ScreeningResult | null>(null);
  /** มา/ไม่มา · ผ่าน/ไม่ผ่าน ที่กดแล้วบันทึกทันที (เจ้าของ 18 พ.ย. 2569 "กดแล้ว…มันบันทึกไปเลยสิ") — โชว์ค่าใหม่ระหว่างรอรายการโหลดใหม่ */
  const [followSaved, setFollowSaved] = useState<FollowUpChoice | null>(null);
  const [screenSaved, setScreenSaved] = useState<ScreeningResult | null>(null);
  // ── แท็บข้อมูลผู้สมัคร
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ── ยกเลิกข้อมูลผู้สมัคร (โหมด profile · 135) — กางยืนยันในป๊อปเดิม ไม่ซ้อน Dialog
  const [cancelAsk, setCancelAsk] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [reasons, setReasons] = useState<RecruitReason[]>([]);
  /** เหตุผลปุ่ม "ไม่โทร" (ตัวเดียวกับแท็บผู้สมัคร) — แท็บการติดต่อมีปุ่มข้างติดต่อสำเร็จ/ไม่สำเร็จ (เจ้าของ 27 พ.ย. 2569) */
  const [noCallReasons, setNoCallReasons] = useState<NoCallReason[]>([]);
  const [apptReasons, setApptReasons] = useState<RecruitReason[]>([]);
  const [openJobs, setOpenJobs] = useState<JobRequest[]>([]);
  const [logs, setLogs] = useState<ContactLog[]>([]);
  const [extras, setExtras] = useState<ApplicantDetailExtras>(EMPTY_EXTRAS);
  const [attendance, setAttendance] = useState<AttendanceLogItem[]>([]);
  /**
   * สภาพการโหลดของแท็บประวัติ/การโทร/การติดต่อ/ติดตามนัด — แยก "กำลังโหลด / โหลดไม่ได้" ออกจาก "ยังไม่มี"
   * (QA 5 ต.ค. 2569: เส้นล้มแล้วแท็บขึ้น "ยังไม่มีการโทร" ทั้งที่ของจริงมีสาย AI)
   */
  const [recState, setRecState] = useState<Record<'logs' | 'extras' | 'attendance', RecordLoadState>>({
    logs: 'loading',
    extras: 'loading',
    attendance: 'loading',
  });
  const loadRecords = useCallback((id: string, isCancelled: () => boolean = () => false) => {
    setRecState({ logs: 'loading', extras: 'loading', attendance: 'loading' });
    const settle = (key: 'logs' | 'extras' | 'attendance', ok: boolean) =>
      !isCancelled() && setRecState((prev) => ({ ...prev, [key]: ok ? 'ready' : 'failed' }));
    void fetchContactLogs(id)
      .then((v) => {
        if (!isCancelled()) setLogs(v);
        settle('logs', true);
      })
      .catch(() => settle('logs', false));
    void fetchApplicantDetailExtras(id)
      .then((v) => {
        if (!isCancelled()) setExtras(v);
        settle('extras', true);
      })
      .catch(() => settle('extras', false));
    void fetchAttendanceLogs(id)
      .then((v) => {
        if (!isCancelled()) setAttendance(v);
        settle('attendance', true);
      })
      .catch(() => settle('attendance', false));
  }, []);

  // เปิดคนใหม่ = เริ่มใหม่ทั้งหมด + โหลดของประกอบ · กัน race (`cancelled`) — กดไล่แถวเร็ว ๆ
  // แล้ว response ที่มาช้าต้องไม่ทับของคนที่เปิดอยู่ (ทุกตัวกลืน error เป็นรายการว่าง)
  useEffect(() => {
    if (!application) return;
    let cancelled = false;
    setTab('info');
    setContactPicked(null);
    setReasonId('');
    setApptPick(null);
    setApptDate('');
    setApptTime('');
    setApptPlace('');
    setApptPlaceOther('');
    setApptJob(ADVANCE);
    setApptReasonId('');
    setFollowPicked(null);
    setScreenPicked(null);
    setFollowSaved(null);
    setScreenSaved(null);
    setEditing(false);
    setDraft(null);
    setBusy(false);
    setError(null);
    setLogs([]);
    setExtras(EMPTY_EXTRAS);
    setAttendance([]);
    loadRecords(application.id, () => cancelled);
    void fetchRecruitReasons({ processCode: '1', outcomeCode: 'C' })
      .then((v) => !cancelled && setReasons(v))
      .catch(() => !cancelled && setReasons([]));
    void fetchRecruitReasons({ processCode: '2', outcomeCode: 'C' })
      .then((v) => !cancelled && setApptReasons(v))
      .catch(() => !cancelled && setApptReasons([]));
    if (mode === 'contact')
      void fetchNoCallReasons()
        .then((v) => !cancelled && setNoCallReasons(v.filter((x) => x.active).sort((x, y) => x.sort - y.sort || x.id - y.id)))
        .catch(() => !cancelled && setNoCallReasons([]));
    void fetchSiamrajUnitRequests(500)
      .then((v) => !cancelled && setOpenJobs(v))
      .catch(() => !cancelled && setOpenJobs([]));
    return () => {
      cancelled = true;
    };
  }, [application, loadRecords]);

  const baseDraft = useMemo(() => (a ? profileDraftOf(a) : null), [a]);
  const callRows = useMemo(() => detailCallRows(extras.aiCalls, extras.staffCalls, extras.dialCalls, logs), [extras, logs]);

  if (!a || !baseDraft) return null;

  const now = new Date();
  const contactShown = contactPicked ?? contactChoiceOf(a);
  const followInitial = followSaved ?? followUpChoiceOf(a);
  const followShownValue = followPicked && followPicked !== 'fail' ? followPicked : followPicked ? null : followInitial;
  const contactFailPicked = contactPicked === 'fail';
  const followBlocked = !a.appointment_at
    ? 'ยังไม่มีนัดหมาย'
    : apptPick === 'ok'
      ? 'บันทึกนัดหมายใหม่ก่อน'
      : !canRecordAttendance(a.appointment_at, now)
        ? 'บันทึกได้ตั้งแต่วันนัด'
        : null;
  const selectedReason = reasons.find((r) => r.id === reasonId) ?? null;
  const selectedJob = openJobs.find((j) => j.id === apptJob) ?? null;
  const selectedApptReason = apptReasons.find((r) => r.id === apptReasonId) ?? null;
  const placeValue = appointmentPlaceValue(apptPlace, apptPlaceOther);
  /**
   * ช่องนัดหมาย (วัน · สถานที่ · ลงหน่วยงาน) — ใช้ทั้งขั้น 2 "นัดหมาย" และขั้น 3 "เลื่อนนัด"
   * (เจ้าของ Choice 7 ต.ค. 2569 "ถามวันนัดใหม่ + สถานที่" — เดิมเลื่อนนัดบันทึกได้โดยไม่รู้ว่าเลื่อนไปวันไหน)
   */
  const apptFields = (testId: string) => (
            <div className="grid grid-cols-1 gap-3 border-t border-border/70 p-3 sm:grid-cols-2" data-testid={testId}>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">นัดหมายวันที่ *</p>
                <DateSelectDmyBe value={apptDate} onChange={setApptDate} allowEmpty disabled={busy} />
              </div>
              {/* เวลานัด (เจ้าของ 21 ต.ค. 2569 "บูธเดียวกัน 11.00 กับ 15.00 น. จะแยกยังไงได้" · Choice ต้องกรอก) */}
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">เวลา *</p>
                <Select value={apptTime || undefined} onValueChange={setApptTime} disabled={busy}>
                  <SelectTrigger className="h-9 text-sm tabular-nums" aria-label="เวลานัดหมาย" data-testid="appointment-time">
                    <SelectValue placeholder="เลือกเวลา" />
                  </SelectTrigger>
                  <SelectContent>
                    {APPOINTMENT_TIMES.map((t) => (
                      <SelectItem key={t} value={t} className="tabular-nums">
                        {t} น.
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">สถานที่นัดหมาย *</p>
                <Select value={apptPlace || undefined} onValueChange={setApptPlace} disabled={busy}>
                  <SelectTrigger className="h-9 text-sm" aria-label="สถานที่นัดหมาย">
                    <SelectValue placeholder="เลือกสถานที่นัดหมาย" />
                  </SelectTrigger>
                  <SelectContent>
                    {APPOINTMENT_PLACES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {apptPlace === APPOINTMENT_PLACE_OTHER ? (
                  <Input
                    value={apptPlaceOther}
                    onChange={(e) => setApptPlaceOther(e.target.value)}
                    disabled={busy}
                    maxLength={300}
                    aria-label="ชื่อสถานที่นัดหมาย"
                    placeholder="ชื่อสถานที่"
                    className="h-9 text-sm"
                  />
                ) : null}
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">ลงหน่วยงาน</p>
                {/* 🔴 ชื่อหน่วยงาน + พิมพ์ค้นได้ (เจ้าของสั่ง 5 ต.ค. 2569: *"ลงหน่วยงาน ขอเป็นชื่อได้ไหม ค้นหาจากชื่อมันง่ายกว่า
                    และพิมพ์ค้นหาได้ด้วย"*) — เดิมเป็นเลขที่ใบขอล้วน · ค้นได้ทั้งชื่อ/ตำแหน่ง/เลขที่ใบขอ/รหัสไซต์
                    "ยังไม่ระบุ — หาล่วงหน้า" อยู่บนสุด (เจ้าของเคาะเดิม: นัดไว้แต่ยังไม่รู้ลงใบไหน) */}
                <div aria-label="ลงหน่วยงาน" data-testid="appointment-unit">
                  <SearchableSelect
                    value={apptJob}
                    onChange={setApptJob}
                    disabled={busy}
                    placeholder="เลือกหน่วยงาน"
                    searchPlaceholder="พิมพ์ชื่อหน่วยงาน ตำแหน่ง หรือเลขที่ใบขอ"
                    emptyText="ไม่พบหน่วยงาน"
                    options={[
                      { value: ADVANCE, label: 'ยังไม่ระบุ — หาล่วงหน้า' },
                      ...openJobs.map((j) => ({
                        value: j.id,
                        label: appointmentUnitLabel(j),
                        keywords: [j.request_no, j.site_code, j.unit_name, j.work_site_name, publicJobPositionLabel(j)]
                          .filter(Boolean)
                          .join(' '),
                      })),
                    ]}
                  />
                </div>
              </div>
            </div>
  );
  // ปุ่มขั้น 2 ขึ้นเมื่อติดต่อสำเร็จ (กดตอนนี้ หรือผลล่าสุดสำเร็จอยู่แล้ว) — ตาม Journey ข้อ 4
  const apptUnlocked = contactShown === 'ok';
  /** นัดไม่สำเร็จที่บันทึกไว้แล้ว (ผลติดต่อล่าสุด) */
  const apptSavedFail = !a.appointment_at && a.last_contact_ok === true && a.last_appointment_failed === true;
  /** ปุ่มขั้น 2 ติดสีตามผลที่บันทึกไว้ เหมือนขั้น 1 (เจ้าของ 18 พ.ย. 2569 "เปิดมาจะได้รู้ว่านัดได้ไหม") · กดเลือกใหม่ = ค่าที่กด */
  const apptShown: 'ok' | 'fail' | null = apptPick ?? (a.appointment_at ? 'ok' : apptSavedFail ? 'fail' : null);
  const profile = editing && draft ? profilePatchFromDraft(baseDraft, draft) : { patch: {}, error: null };
  const profileDirty = Object.keys(profile.patch).length > 0 || Boolean(profile.error);
  const dirty = profileDirty || contactPicked !== null || apptPick !== null || followPicked !== null || screenPicked !== null;
  /** ผลนัดที่โชว์อยู่ (ที่เพิ่งกด หรือของเดิม) — ผ่าน/ไม่ผ่าน เปิดเมื่อเป็น "มา" */
  const followNow = followPicked && followPicked !== 'fail' ? followPicked : followPicked ? null : followInitial;
  const screenShown = screenPicked ?? screenSaved ?? (a.screening_result ?? null);

  /** มา / ไม่มา / ผ่าน / ไม่ผ่าน = บันทึกทันที (เลื่อนนัดยังต้องกรอกวันใหม่แล้วกดบันทึก) — ตัวเดียวกับปุ่มบนแถว (`recordAppointmentAttendance`) */
  const quickAttend = async (result: 'showed' | 'no_show' | ScreeningResult) => {
    if (busy || !a.appointment_at) return;
    setBusy(true);
    setError(null);
    try {
      await recordAppointmentAttendance({ applicationId: a.id, appointmentAt: a.appointment_at, result });
      if (result === 'showed' || result === 'no_show') {
        setFollowSaved(result);
        setFollowPicked(null);
        setScreenPicked(null);
        setScreenSaved(null);
      } else {
        setScreenSaved(result);
        setScreenPicked(null);
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  /** ไม่โทร = บันทึกทันที แล้วปิดป๊อป (ชื่อย้ายไปกล่องของเหตุผล) — เส้นเดียวกับปุ่มไม่โทรของแท็บผู้สมัคร */
  const pickNoCall = async (reasonId: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const out = await setApplicationNoCall([a.id], reasonId);
      if (out.done === 0) {
        setError('คนอื่นเก็บชื่อนี้ไว้ — ให้คนเก็บหรือ Supervisor กดไม่โทร');
        return;
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่โทรไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy) return;
    setError(null);
    if (profile.error) return setError(profile.error);
    if (contactFailPicked && !selectedReason) return setError('เลือกเหตุผลที่ติดต่อไม่สำเร็จ');
    if (apptPick && contactFailPicked) return setError('ติดต่อไม่สำเร็จ นัดหมายไม่ได้');
    // 🔴 ติดต่อสำเร็จแล้วต้องบอกผลนัดเสมอ (เจ้าของ 11 พ.ย. 2569 "บังคับเลือก ถึงจะไม่หลุดการบันทึก")
    if (contactPicked === 'ok' && apptPick === null) return setError('ติดต่อสำเร็จแล้ว เลือก "นัดหมาย" หรือ "นัดหมายไม่สำเร็จ"');
    if (apptPick === 'ok' && !apptDate) return setError('นัดหมายต้องใส่วันนัด');
    if (apptPick === 'ok' && !apptTime) return setError('นัดหมายต้องใส่เวลา');
    if (apptPick === 'ok' && !placeValue) {
      return setError(apptPlace === APPOINTMENT_PLACE_OTHER ? 'พิมพ์ชื่อสถานที่นัดหมาย' : 'เลือกสถานที่นัดหมาย');
    }
    if (apptPick === 'fail' && !selectedApptReason) return setError('เลือกเหตุผลที่นัดหมายไม่สำเร็จ');
    if (followPicked === 'fail') return setError('เลือกว่าไม่มา หรือ เลื่อนนัด');
    if (followPicked === 'rescheduled' && !apptDate) return setError('เลื่อนนัดต้องใส่วันนัดใหม่');
    if (followPicked === 'rescheduled' && !apptTime) return setError('เลื่อนนัดต้องใส่เวลา');
    if (followPicked === 'rescheduled' && !placeValue) {
      return setError(apptPlace === APPOINTMENT_PLACE_OTHER ? 'พิมพ์ชื่อสถานที่นัดหมาย' : 'เลือกสถานที่นัดหมาย');
    }
    setBusy(true);
    const saved: string[] = [];
    try {
      if (Object.keys(profile.patch).length > 0) {
        await updateApplicationProfile(a.id, profile.patch);
        saved.push('ข้อมูลผู้สมัคร');
      }
      let patch: Partial<PublicApplication> | undefined;
      if (contactPicked !== null || apptPick !== null) {
        // นัดหมายโดยไม่ได้กดขั้น 1 = ผลล่าสุดติดต่อสำเร็จอยู่แล้ว (ปุ่มขั้น 2 ขึ้นเฉพาะตอนนั้น)
        const ok = contactPicked ? contactPicked === 'ok' : true;
        const booked = ok && apptPick === 'ok';
        const apptFailed = ok && apptPick === 'fail';
        const reason = ok ? (apptFailed ? selectedApptReason : null) : selectedReason;
        const apptAt = booked ? appointmentAtWithTime(apptDate, apptTime) : null;
        await saveContactLog({
          applicationId: a.id,
          ok,
          appointmentFailed: apptFailed,
          reasonId: reason?.id ?? null,
          reasonLabel: reason?.name ?? null,
          appointmentAt: apptAt,
          appointmentPlace: booked ? placeValue : null,
          jobId: booked && apptJob !== ADVANCE ? apptJob : null,
          jobLabel: booked ? (selectedJob ? appointmentUnitLabel(selectedJob) : 'หาล่วงหน้า') : null,
          note: null,
        });
        saved.push(booked ? 'นัดหมาย' : apptFailed ? 'ผลนัดหมาย' : 'ผลการติดต่อ');
        patch = {
          last_contact_ok: ok,
          last_contact_at: new Date().toISOString(),
          last_appointment_failed: apptFailed,
          last_contact_reason: reason?.name ?? null,
          ...(booked ? { appointment_at: apptAt, appointment_place: placeValue } : {}),
        };
      }
      if (screenPicked && followNow !== 'showed') {
        throw new Error('ลงผ่าน/ไม่ผ่านได้เมื่อเลือก "มา" แล้ว');
      }
      if (followPicked && a.appointment_at) {
        await recordAppointmentAttendance({
          applicationId: a.id,
          appointmentAt: a.appointment_at,
          result: followPicked,
        });
        saved.push('ผลติดตามนัด');
        // เลื่อนนัด = นัดใหม่ตามวัน/สถานที่ที่กรอก (ขึ้นในติดตามนัดหมายตามวันใหม่)
        if (followPicked === 'rescheduled') {
          await saveContactLog({
            applicationId: a.id,
            ok: true,
            appointmentFailed: false,
            reasonId: null,
            reasonLabel: null,
            appointmentAt: appointmentAtWithTime(apptDate, apptTime),
            appointmentPlace: placeValue,
            jobId: apptJob !== ADVANCE ? apptJob : null,
            jobLabel: selectedJob ? appointmentUnitLabel(selectedJob) : 'หาล่วงหน้า',
            note: null,
          });
          saved.push('นัดใหม่');
        }
      }
      // ผ่าน/ไม่ผ่าน — หลังบันทึก "มา" (server ตรวจซ้ำว่าผลนัดล่าสุดเป็นมา)
      if (screenPicked && a.appointment_at) {
        await recordAppointmentAttendance({
          applicationId: a.id,
          appointmentAt: a.appointment_at,
          result: screenPicked,
        });
        saved.push('ผ่าน/ไม่ผ่าน');
      }
      onSaved(patch);
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ';
      setError(saved.length > 0 ? `${msg} — บันทึกแล้ว: ${saved.join(', ')}` : msg);
      if (saved.length > 0) onSaved();
    } finally {
      setBusy(false);
    }
  };

  const phoneFixSlot =
    a.phone_callable === false ? <ApplicantPhoneFix applicationId={a.id} onFixed={onSaved} /> : null;

  const body = (
    <div className="space-y-4">
      <DialogHeaderLike embedded={embedded} name={a.full_name} />

      {mode !== 'profile' ? (
      <>
      {/* ── ขั้นตอนการดำเนินการ ── */}
      <section className="space-y-2" aria-label="ขั้นตอนการดำเนินการ">
        <p className="text-xs font-medium text-muted-foreground">ขั้นตอนการดำเนินการ</p>

        {mode === 'contact' ? (
        <>
        <div className="rounded-xl border border-border/70" data-testid="step-contact">
          <StepHead index={0} done={contactShown !== null}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={contactShown === 'ok'}
              disabled={busy}
              onClick={() => {
                setContactPicked('ok');
                setError(null);
              }}
              className={cn(contactShown === 'ok' && TONE.success.solid)}
            >
              <Check aria-hidden /> ติดต่อสำเร็จ
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={contactShown === 'fail'}
              disabled={busy}
              onClick={() => {
                setContactPicked('fail');
                setApptPick(null);
                setError(null);
              }}
              className={cn(contactShown === 'fail' && TONE.danger.solid)}
            >
              <X aria-hidden /> ติดต่อไม่สำเร็จ
            </Button>
            {/* 🔴 ไม่โทร (เจ้าของ 27 พ.ย. 2569 "ปุ่มไม่โทร เอาไปไว้หน้าติดต่อ ข้างๆกับพวก ติดต่อสำเร็จ ไม่สำเร็จ")
                เลือกเหตุผล = บันทึกทันที ชื่อย้ายไปกล่องของเหตุผลในแท็บผู้สมัคร (ปลดคนเก็บที่ server) */}
            {noCallReasons.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" size="sm" variant="outline" disabled={busy} data-testid="contact-nocall">
                    <PhoneOff aria-hidden /> ไม่โทร
                    <ChevronDown aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">ไม่โทรเพราะ</DropdownMenuLabel>
                  {noCallReasons.map((x) => (
                    <DropdownMenuItem key={x.id} onSelect={() => void pickNoCall(x.id)} data-testid={`contact-nocall-reason-${x.id}`}>
                      {x.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </StepHead>
          {contactFailPicked ? (
            <div className="border-t border-border/70 p-3">
              <Select value={reasonId || undefined} onValueChange={setReasonId} disabled={busy}>
                <SelectTrigger className="h-9 text-sm" aria-label="เหตุผลที่ติดต่อไม่สำเร็จ">
                  <SelectValue placeholder={reasons.length > 0 ? 'เลือกเหตุผลที่ติดต่อไม่สำเร็จ' : 'โหลดเหตุผลไม่ได้'} />
                </SelectTrigger>
                <SelectContent>
                  {reasons.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        {/* 🔴 ขั้น 2 โผล่หลังกด "ติดต่อสำเร็จ" เท่านั้น (เจ้าของสั่ง 4 ต.ค. 2569) · ฟอร์มนัดโผล่หลังเลือก "นัดหมาย" */}
        {apptUnlocked ? (
        <div className="overflow-hidden rounded-xl border border-border/70" data-testid="step-appointment">
          <StepHead index={1} done={Boolean(a.appointment_at) || apptSavedFail}>
            {apptUnlocked ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={apptShown === 'ok'}
                  disabled={busy}
                  onClick={() => {
                    setApptPick((v) => (v === 'ok' ? null : 'ok'));
                    setError(null);
                  }}
                  className={cn(apptShown === 'ok' && TONE.success.solid)}
                >
                  <CalendarCheck aria-hidden /> {a.appointment_at && apptPick === 'ok' ? 'นัดหมายใหม่' : 'นัดหมาย'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={apptShown === 'fail'}
                  disabled={busy}
                  onClick={() => {
                    setApptPick((v) => (v === 'fail' ? null : 'fail'));
                    setError(null);
                  }}
                  className={cn(apptShown === 'fail' && TONE.danger.solid)}
                >
                  <CalendarX aria-hidden /> นัดหมายไม่สำเร็จ
                </Button>
              </>
            ) : null}
          </StepHead>
          {/* นัดปัจจุบัน — ยังไม่มีนัดไม่ต้องโชว์ช่องขีด (เจ้าของสั่ง 4 ต.ค. 2569 · แบบ iRecruit) */}
          {a.appointment_at ? (
            <div
              className="grid grid-cols-1 gap-3 border-t border-border/70 bg-muted/30 p-3 sm:grid-cols-3"
              data-testid="current-appointment"
            >
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">นัดหมายวันที่</p>
                <p className="text-sm tabular-nums text-foreground">{appointmentWhenText(a.appointment_at)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">สถานที่นัดหมาย</p>
                <p className="text-sm text-foreground">{a.appointment_place || EM_DASH}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">ลงหน่วยงาน</p>
                <p className="text-sm text-foreground">{a.appointment_job || 'หาล่วงหน้า'}</p>
              </div>
            </div>
          ) : null}
          {/* ผลนัดที่บันทึกไว้แล้ว — นัดไม่ได้บอกเหตุผล · ยังไม่ลงผลนัดบอกตรง ๆ (เจ้าของ 18 พ.ย. 2569 "ติดต่อสำเร็จ แต่นัดได้หรือไม่ได้อะ") */}
          {!a.appointment_at && apptPick === null ? (
            <div className="border-t border-border/70 bg-muted/30 p-3 text-sm" data-testid="saved-appointment-result">
              {apptSavedFail ? (
                <span className={TONE.danger.value}>นัดหมายไม่สำเร็จ{a.last_contact_reason ? ` · ${a.last_contact_reason}` : ''}</span>
              ) : (
                <span className={TONE.warn.value}>ยังไม่ได้ลงผลนัด</span>
              )}
            </div>
          ) : null}
          {apptPick === 'ok' ? apptFields('new-appointment') : null}
          {apptPick === 'fail' ? (
            <div className="border-t border-border/70 p-3" data-testid="appointment-failed">
              <Select value={apptReasonId || undefined} onValueChange={setApptReasonId} disabled={busy}>
                <SelectTrigger className="h-9 text-sm" aria-label="เหตุผลที่นัดหมายไม่สำเร็จ">
                  <SelectValue
                    placeholder={apptReasons.length > 0 ? 'เลือกเหตุผลที่นัดหมายไม่สำเร็จ' : 'โหลดเหตุผลไม่ได้'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {apptReasons.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
        ) : null}
        </>
        ) : null}

        {/* 🔴 การติดตามนัด อยู่แท็บติดตามนัดหมายเท่านั้น (เจ้าของสั่ง 4 ต.ค. 2569) — โชว์นัดปัจจุบันให้ดูคู่กัน */}
        {mode === 'appointment' ? (
        <>
        <div
          className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-muted/30 p-3 sm:grid-cols-3"
          data-testid="appointment-summary"
        >
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">นัดหมายวันที่</p>
            <p className="text-sm tabular-nums text-foreground">
              {a.appointment_at ? appointmentWhenText(a.appointment_at) : EM_DASH}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">สถานที่นัดหมาย</p>
            <p className="text-sm text-foreground">{a.appointment_place || EM_DASH}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">ลงหน่วยงาน</p>
            <p className="text-sm text-foreground">{a.appointment_job || (a.appointment_at ? 'หาล่วงหน้า' : EM_DASH)}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border/70" data-testid="step-follow-up">
          <StepHead index={2} done={followInitial !== null}>
            {/* มา · ไม่มา · เลื่อนนัด กดได้ตรง ๆ (QA 18 ต.ค. 2569 — คำเดียวกับปุ่มบนแถวและชิป · เจ้าของเลือก "มา / ไม่มา") */}
            {(['showed', 'no_show', 'rescheduled'] as const).map((k) => {
              const on = followShownValue === k;
              const tone = k === 'showed' ? TONE.success.solid : k === 'no_show' ? TONE.danger.solid : TONE.warn.solid;
              return (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={on}
                  disabled={busy || Boolean(followBlocked)}
                  title={followBlocked ?? undefined}
                  onClick={() => {
                    if (k !== 'rescheduled') return void quickAttend(k);
                    setFollowPicked(k);
                    setScreenPicked(null);
                    setError(null);
                  }}
                  className={cn(on && tone)}
                >
                  {k === 'showed' ? <Check aria-hidden /> : k === 'no_show' ? <X aria-hidden /> : null}
                  {ATTENDANCE_LABEL[k]}
                </Button>
              );
            })}
          </StepHead>
          {followNow === 'showed' ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 p-3" role="group" aria-label="ผ่านไหม" data-testid="step-screening">
              <span className="text-xs text-muted-foreground">ผ่านไหม</span>
              {SCREENING_RESULTS.map((k) => (
                <Button
                  key={k}
                  type="button"
                  size="xs"
                  variant={screenShown === k ? 'default' : 'outline'}
                  aria-pressed={screenShown === k}
                  disabled={busy}
                  onClick={() => void quickAttend(k)}
                >
                  {SCREENING_LABEL[k]}
                </Button>
              ))}
            </div>
          ) : null}
          {followPicked === 'rescheduled' ? apptFields('reschedule-appointment') : null}
        </div>
        </>
        ) : null}
      </section>
      </>
      ) : null}

      {/* ── แท็บรายละเอียด ── */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as DetailTab)}>
        <TabsList variant="glass" className="h-auto flex-wrap justify-start gap-1 rounded-2xl">
          {DETAIL_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="text-xs">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="info" className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-foreground">ข้อมูลส่วนตัวและการสมัคร</p>
            <Button
              type="button"
              size="sm"
              variant={editing ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => {
                if (editing) {
                  setEditing(false);
                  setDraft(null);
                } else {
                  setDraft(baseDraft);
                  setEditing(true);
                }
                setError(null);
              }}
            >
              {editing ? (
                'ยกเลิกแก้ไข'
              ) : (
                <>
                  <Pencil aria-hidden /> แก้ไขข้อมูล
                </>
              )}
            </Button>
          </div>
          <ApplicantInfoPanel
            application={a}
            editing={editing}
            draft={draft ?? baseDraft}
            onDraft={setDraft}
            disabled={busy}
            phoneFixSlot={phoneFixSlot}
            recruiterName={recruiterName}
            jobRecruiterName={jobRecruiterName === undefined ? recruiterName : jobRecruiterName}
          />
          {/* ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (Choice 8 ธ.ค. 2569) — ผูกใบขอแล้วไม่แสดง */}
          <ApplicantBuMover application={a} onMoved={onSaved} />
          {/* กล่อง "ส่งเอกสาร" ถอดออกจากป๊อปนี้ (เจ้าของ 26 พ.ย. 2569 "ถอดออกด้วย") — ส่งเอกสารจากปุ่มบนแถวแท็บการติดต่อ (`docsApp` ใน RmWorkspace) */}
          {/* ยกเลิกข้อมูลผู้สมัคร (รูป iRecruit · Choice "ซ่อนจากรายชื่อหลัก กู้คืนได้" 4 ต.ค. 2569) */}
          {mode === 'profile' && !a.cancelled_at ? (
            <div className={cn('space-y-3 rounded-xl border p-3', TONE.danger.soft)} data-testid="cancel-applicant">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className={cn('text-sm font-medium', TONE.danger.value)}>ยกเลิกข้อมูลผู้สมัคร</p>
                  <p className="text-xs text-muted-foreground">นำออกจากรายการหลัก</p>
                </div>
                {!cancelAsk ? (
                  <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => setCancelAsk(true)}>
                    ยกเลิกข้อมูล
                  </Button>
                ) : null}
              </div>
              {cancelAsk ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="เหตุผลที่ยกเลิก"
                    className="min-w-0 flex-1"
                    placeholder="เหตุผล (ไม่ใส่ก็ได้)"
                    value={cancelReason}
                    maxLength={300}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError(null);
                      void setApplicationCancelled(a.id, true, cancelReason.trim() || null)
                        .then(() => onCancelled?.())
                        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'ยกเลิกข้อมูลไม่สำเร็จ'))
                        .finally(() => setBusy(false));
                    }}
                  >
                    {busy ? <Loader2 className="animate-spin" aria-hidden /> : null} ยืนยันยกเลิก
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setCancelAsk(false)}>
                    ไม่ยกเลิก
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </TabsContent>
        <TabsContent value="history" className="pt-2">
          <RecordLoadProvider state={recState.extras} onRetry={() => loadRecords(a.id)}>
            <HistoryTable items={extras.history} />
          </RecordLoadProvider>
        </TabsContent>
        <TabsContent value="calls" className="pt-2">
          <RecordLoadProvider state={recState.extras} onRetry={() => loadRecords(a.id)}>
            <CallsTable
              rows={mode === 'appointment' ? callRows.map((r) => ({ ...r, result: appointmentContactText(r.result) })) : callRows}
              application={a}
            />
          </RecordLoadProvider>
        </TabsContent>
        <TabsContent value="contacts" className="pt-2">
          <RecordLoadProvider state={recState.logs} onRetry={() => loadRecords(a.id)}>
            <ContactsTable logs={logs} words={mode === 'appointment' ? APPOINTMENT_CONTACT_WORDS : undefined} />
          </RecordLoadProvider>
        </TabsContent>
        <TabsContent value="appointments" className="pt-2">
          {/* ประวัตินัดหมายทุกใบของคนนี้ + ผล (24 พ.ย. 2569) — โหลดไม่ได้ฝั่งไหนก็ขึ้น "โหลดไม่ได้" */}
          <RecordLoadProvider
            state={recState.logs === 'ready' ? recState.extras : recState.logs}
            onRetry={() => loadRecords(a.id)}
          >
            <AppointmentHistoryTable rows={buildAppointmentHistory(extras.appointmentHistory ?? [], logs)} />
          </RecordLoadProvider>
        </TabsContent>
        <TabsContent value="attendance" className="pt-2">
          <RecordLoadProvider state={recState.attendance} onRetry={() => loadRecords(a.id)}>
            <AttendanceTable logs={attendance} />
          </RecordLoadProvider>
        </TabsContent>
      </Tabs>

      {error ? (
        <p role="alert" className={cn('text-xs font-medium', TONE.danger.value)}>
          {error}
        </p>
      ) : null}
      {/* แถบปุ่มติดล่างของป๊อป (QA รอบ 3 ข้อ 26 · เดิมปุ่มบันทึกอยู่หลังประวัติทั้งหน้า ต้องเลื่อน 1,884px) */}
      {/* ป๊อปเดี่ยว: กรอบมีขอบใน 24px · ติดที่ bottom-0 แล้วเนื้อหาโผล่ใต้แถบ ดูเหมือนแถบลอยกลางป๊อป (QA 5 ธ.ค. 2569 ข้อ 27)
          ⇒ ติดชิดขอบล่างจริง (-bottom-6) แล้วกินขอบในส่วนล่างแทน (-mb-6 pb-6) · ฝังในป๊อปอื่นใช้แบบเดิม */}
      <div
        className={cn(
          'sticky z-10 flex flex-wrap justify-end gap-2 border-t border-border/70 bg-background pt-3',
          embedded ? 'bottom-0 pb-1' : '-bottom-6 -mb-6 pb-6',
        )}
      >
        {/* ปุ่มบันทึกปิดอยู่ต้องบอกเหตุ (QA 5 ต.ค. 2569: กดแล้วเงียบ ไม่รู้ว่าทำไมไม่ไป) */}
        {editing && !dirty ? <span className="self-center text-xs text-muted-foreground">ยังไม่ได้แก้</span> : null}
        {mode !== 'profile' || editing ? (
          <Button type="button" size="sm" onClick={() => void save()} disabled={!dirty || busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null} บันทึก
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={busy}>
          ปิด
        </Button>
      </div>
    </div>
  );

  /** ฝังในป๊อปดูรายชื่อ = คืนเนื้อเปล่า ๆ (ห้ามซ้อน Dialog ใน Dialog) */
  if (embedded) return body;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      {/* มือถือ: ป๊อปชิดบน (สลับแท็บแล้วไม่กระโดดขึ้นลง) · แตะพื้นหลังไม่ปิด — ปิดด้วยปุ่มปิด/X/Esc (QA รอบ 3 ข้อ 25) */}
      <DialogContent
        className="max-h-[88vh] max-w-4xl overflow-y-auto max-sm:top-4 max-sm:translate-y-0"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}

/**
 * หัวป๊อป "รายละเอียดผู้สมัคร" — ในโหมดฝังใช้หัวข้อธรรมดา (ไม่มี Dialog ครอบ ใช้ DialogTitle ไม่ได้)
 * ชื่อคนอยู่ในคำอธิบายสำหรับโปรแกรมอ่านหน้าจอ (ตาเห็นชื่อในแท็บข้อมูลผู้สมัครอยู่แล้ว)
 */
function DialogHeaderLike({ embedded, name }: { embedded: boolean; name: string }) {
  const icon = (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', TONE.primary.soft, TONE.primary.value)}>
      <UserRound className="h-4 w-4" aria-hidden />
    </span>
  );
  if (embedded) {
    return (
      <div className="flex items-center gap-3">
        {icon}
        <div>
          <p className="text-sm font-medium text-foreground">รายละเอียดผู้สมัคร</p>
          <p className="sr-only">{name}</p>
        </div>
      </div>
    );
  }
  return (
    <DialogHeader className="flex-row items-center gap-3 space-y-0 text-left">
      {icon}
      <div>
        <DialogTitle className="text-sm font-medium text-foreground">รายละเอียดผู้สมัคร</DialogTitle>
        <DialogDescription className="sr-only">{name}</DialogDescription>
      </div>
    </DialogHeader>
  );
}

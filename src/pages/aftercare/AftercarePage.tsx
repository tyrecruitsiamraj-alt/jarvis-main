import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import DateSelectDmyBe from '@/components/shared/DateSelectDmyBe';
import ListPaginationBar from '@/components/shared/ListPaginationBar';
import { useListPagination } from '@/hooks/useListPagination';
import { cn } from '@/lib/utils';
import { localThaiPhone } from '@/lib/followDayReport';
import { DASH, TONE } from '@/lib/designTokens';
import { friendlyErrorText } from '@/lib/friendlyError';
import LoadErrorNotice from '@/components/shared/LoadErrorNotice';
import { Sheet2, SheetHead2, StatRow2, Stat2 } from '@/components/shared/ui-v2/Sheet2';
import { useUiV2 } from '@/lib/uiV2';
import { EM_DASH } from '@/lib/displayFallback';
import { formatYmdDmyBe } from '@/lib/dateTh';
import {
  fetchAftercarePeople,
  moveToAftercare,
  revertAftercare,
  updateAftercare,
  type AftercarePerson,
} from '@/lib/aftercareApi';
import AftercareScheduleDialog from '@/components/aftercare/AftercareScheduleDialog';
import { ChoiceDropdown } from '@/components/shared/ChoiceDropdown';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { aftercareOwnerOptions, filterAftercareByOwner, revertReopenIds } from '@/lib/aftercareSchedule';
import { reopenFollowEntry } from '@/lib/followApi';
import BoardPersonPicker from '@/components/follow/BoardPersonPicker';
import AftercarePlanningCalendar from '@/components/aftercare/AftercarePlanningCalendar';
import AftercareContactPanel from '@/components/aftercare/AftercareContactPanel';
import {
  aftercareMissingStartDate,
  aftercareRealPlanSummary,
  buildAftercareRealPlans,
} from '@/lib/aftercarePlanning';
import { phoneKey } from '@/lib/followDuplicateGuard';
import { listFollowEntries, type FollowEntry } from '@/lib/followApi';
import { toYmdBangkok } from '@/lib/dateTh';
import { pickerDisplayName } from '@/lib/boardPickerApi';
import {
  AFTERCARE_TOPIC,
  aftercareRoundsSummary,
  buildAftercareRounds,
  presetOverdueSince,
} from '@/lib/aftercareRounds';
import { LoaderCircle, UserCheck, Users } from 'lucide-react';
import { erpInformDateOf, fetchErpInformDates } from '@/lib/erpInformDatesApi';
import { formatYmdTh } from '@/lib/dateTh';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * หน้า **"ดูแลหลังเริ่มงาน"** (Phase 7.3-7.5 · ชื่อหน้าเจ้าของเคาะเอง)
 *
 * คนเข้ามาสองทาง: ปุ่ม [ย้ายไปดูแลหลังเริ่มงาน] ในการ์ด "ติดตามครบ" บนหน้าติดตาม (1 ต.ค. 2569 ·
 * ตั้งรอบถามความเป็นอยู่ให้เลยตอนกดย้าย — อีกกี่วัน/AI หรือคนโทร) หรือกดเพิ่มชื่อเองที่หน้านี้
 * ⚠️ ย้ายจากการ์ดแล้ววันเริ่มงานยังว่างได้ (ไม่เดาจากวันย้าย) — รอบที่ตั้งไว้แล้วอยู่ในหน้าติดตาม
 *
 * 🔴 **ไม่ทำระบบโทรใหม่** — ปุ่มตั้งรอบโทรพาไปหน้า Follow พร้อมชื่อ/เบอร์/เรื่อง/หน่วยงาน
 * (โครง follow เดิมทำเรื่องรอบ/ผล/ปฏิทินให้อยู่แล้ว · เพิ่มระบบที่สองคือของสองชุดต้องดูแล)
 * 🔴 **วันเริ่มงานไม่รู้ = บอกตรง ๆ** ว่ายังตั้งรอบไม่ได้ — ห้ามเดาจากวันที่ย้ายเข้ามา
 * ⚠️ ตารางยังไม่ migrate (`migrated: false`) → หน้าเปิดได้และบอกว่ายังว่าง ไม่ใช่จอพัง
 */
const AftercarePage: React.FC = () => {
  // ชื่อแท็บเบราว์เซอร์ (QA 5 ธ.ค. 2569 ข้อ 33 — เดิมขึ้นแค่ชื่อระบบ)
  usePageTitle('ดูแลหลังเริ่มงาน');
  const navigate = useNavigate();
  /**
   * ═══ 🔴 โฉมใหม่ (เฟส 5 · ทำจริง 7 ก.ย. 2569) ═══
   * แผน `docs/plan-ui-overhaul-2569-09-05.md` ติ๊กเฟส 5 ว่า ✅ แต่หน้านี้ไม่ได้ใช้
   * `StatCard` และไม่ได้ใช้ `PageHeroStrip` ⇒ **ไม่มีกิ่ง v2 เลย** เปิดสวิตช์แล้วเห็น
   * หน้าเดิม ปนอยู่กับหน้าอื่นที่เป็นผืนขาว จนอ่านได้ว่า "สวิตช์พังครึ่งระบบ"
   * (`docs/audit-v1-v2-functions-2569-09-07.md` §1.4 · งง-7)
   *
   * ⚠️ **เปลือกเท่านั้น** — สามเลขสรุปเดิม (กำลังดูแล · ยังไม่ระบุวันเริ่มงาน ·
   * เลยรอบที่ควรโทร) พร้อมคำอธิบายใต้เลข อยู่ครบทุกตัว · เปลี่ยนจากการ์ดพาสเทล 3 ใบ
   * เป็น **แถวตัวเลขมาตรฐาน** บนผืนขาวใบเดียว ตามที่แผนเฟส 5 เขียนไว้ตั้งแต่ต้น
   * · สีที่มีความหมายยังอยู่ครบ (ฟ้า=กำลังดูแล · เหลือง/เขียว=ยังไม่ระบุวัน · แดง/เขียว=เลยรอบ)
   * · ปฏิทิน/ลิสต์/ปุ่ม/ตัวกรอง **ไม่ถูกแตะสักบรรทัด** (หน้านี้เพิ่งรื้อตรรกะรอบ ก.ย.)
   */
  const uiV2 = useUiV2();
  const [items, setItems] = useState<AftercarePerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrated, setMigrated] = useState(true);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [savingPhone, setSavingPhone] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /**
   * เลือกชื่อจากบอร์ด ERP มาเพิ่มเข้าความดูแล (เจ้าของสั่ง 1 ก.ย. 2569:
   * *"เพิ่มให้ดึงชื่อคนเพื่อเอามาโทรจาก erp ทำเหมือนหน้าติดตามที่กดปุ่มมีชื่อให้เลือก"*)
   * 🔴 ใช้ `BoardPersonPicker` **ตัวเดียวกับหน้าติดตาม** — ขอบเขตรายชื่อ/การค้นหา
   * จึงเหมือนกันเป๊ะ ไม่ต้องมีลิสต์คนสองชุดที่วันหนึ่งจะไม่ตรงกัน
   */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  /**
   * สายจริงของงาน "ถามความเป็นอยู่ฯ" — มาจากหน้าติดตาม (หน้านี้ไม่มีระบบโทรของตัวเอง)
   * ⚠️ โหลดไม่ได้ = ปฏิทินยังขึ้นได้ แค่ไม่มีชั้น "สายจริง" · ห้ามทำให้หน้าพังทั้งหน้า
   */
  const [calls, setCalls] = useState<FollowEntry[]>([]);
  /** ทุกสาย (ทุกหัวข้อ) — ย้อนกลับต้องหาสายของแผนติดตามเดิม */
  /** ตัวกรองเจ้าของงาน (เจ้าของ 19 ต.ค. 2569) — '' = ทุกคน */
  const [owner, setOwner] = useState('');
  /** ป๊อปตั้งรอบ (หน้าต่างแบบป๊อปย้าย · 19 ต.ค. 2569) */
  const [scheduling, setScheduling] = useState<AftercarePerson | null>(null);
  /** ยืนยันย้อนกลับไปติดตามครบ */
  const [reverting, setReverting] = useState<AftercarePerson | null>(null);
  const [calMonth, setCalMonth] = useState(() => toYmdBangkok(new Date()).slice(0, 7));

  /** สายจริงโหลดไม่ได้ — ปฏิทินยังขึ้น แต่ต้องบอก (QA 17 ต.ค. 2569: เดิมกลืนเงียบ ชั้นสายจริงหายไม่มีใครรู้) */
  const [callsError, setCallsError] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    setCallsError(false);
    fetchAftercarePeople(includeClosed)
      .then((d) => {
        setItems(d.items);
        setMigrated(d.migrated !== false);
      })
      .catch((e) => setError(friendlyErrorText(e, 'โหลดรายชื่อไม่สำเร็จ')))
      .finally(() => setLoading(false));
    /* สายจริงของหัวข้อนี้ — พลาดแล้วปฏิทินยังขึ้นได้ (แค่ไม่มีชั้น "สายจริง") จึงกลืน error
     * 3 ธ.ค. 2569 ขอเฉพาะหัวข้อนี้จาก server (เดิมโหลดสายติดตามทั้งตาราง 26,000 แถว · 15 MB แล้วกรองเหลือ ~10 แถว) */
    listFollowEntries({ topic: AFTERCARE_TOPIC })
      .then((rows) => setCalls(rows.filter((r) => r.topic === AFTERCARE_TOPIC)))
      .catch(() => {
        setCalls([]);
        setCallsError(true);
      });
  }, [includeClosed]);

  useEffect(load, [load]);

  /** หมุดเวลาเดียวต่อ render — ทุกแถวคิด "เลยกำหนดไหม" จากจุดเดียวกัน */
  const now = new Date();

  const ownerOptions = useMemo(() => aftercareOwnerOptions(items), [items]);
  /** ทั้งหน้า (เลข · ปฏิทิน · รายชื่อ) ใช้ชุดที่กรองเจ้าของงานแล้ว */
  const shown = useMemo(() => filterAftercareByOwner(items, owner), [items, owner]);
  const open = useMemo(() => shown.filter((p) => !p.closed_at), [shown]);
  /**
   * แผนจริงจากตอนกดย้าย (การ์ดติดตามครบ) — แหล่งเดียวกับหน้าติดตาม (3 ต.ค. 2569)
   * มีแผนจริง = เลข/ปุ่ม/สรุปใช้แผนจริง · ไม่มี = ถอยไปรอบ preset จากวันเริ่มงาน
   */
  const realPlans = useMemo(
    () => buildAftercareRealPlans(calls, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calls],
  );
  const realPlanOf = useCallback(
    (p: AftercarePerson) => {
      const key = phoneKey(p.phone_e164);
      return key ? (realPlans.get(key) ?? null) : null;
    },
    [realPlans],
  );
  /* มีรอบจริงรออยู่แล้ว = ไม่ติดเรื่องวันเริ่มงาน (เดิมขึ้นค้างทั้งที่สายตั้งไว้แล้ว) */
  const needStartDate = useMemo(
    () => open.filter((p) => !p.start_date && !realPlanOf(p)),
    [open, realPlanOf],
  );
  const overdueCount = useMemo(
    () =>
      open.filter((p) => {
        const plan = realPlanOf(p);
        if (plan) return plan.overdue > 0;
        return presetOverdueSince(p.start_date, p.last_contact?.created_at, now) !== null;
      }).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, realPlanOf],
  );

  const { pageItems, bar } = useListPagination(shown);
  /** วันแจ้งเข้าจาก ERP ของคนที่ยังไม่มีวันเริ่มงาน (เจ้าของเคาะ 17 ต.ค. 2569) — ปุ่มให้กดใช้ ไม่เขียนเอง */
  const [erpDates, setErpDates] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const phones = open.filter((p) => !p.start_date).map((p) => p.phone_e164);
    if (phones.length === 0) return;
    let alive = true;
    void fetchErpInformDates(phones).then((m) => {
      if (alive) setErpDates(m);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const saveStartDate = async (phone: string, value: string) => {
    setSavingPhone(phone);
    setNotice(null);
    try {
      const next = await updateAftercare({ phone, start_date: value || null });
      setItems((cur) => cur.map((p) => (p.phone_e164 === phone ? next : p)));
      setNotice(`บันทึกวันเริ่มงานของ ${next.full_name} แล้ว — ตั้งรอบโทรได้เลย`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSavingPhone(null);
    }
  };

  const closeCare = async (p: AftercarePerson) => {
    setSavingPhone(p.phone_e164);
    setNotice(null);
    try {
      await updateAftercare({ phone: p.phone_e164, close: true, close_reason: 'ผ่านช่วงดูแลแล้ว' });
      setNotice(`ปิดการดูแล ${p.full_name} แล้ว`);
      load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'ปิดการดูแลไม่สำเร็จ');
    } finally {
      setSavingPhone(null);
    }
  };

  /**
   * ย้อนกลับไปการ์ด "ติดตามครบ" (เจ้าของ 19 ต.ค. 2569 "เผื่อย้ายผิด" · Choice "เก็บสายไว้")
   * ① เปิดสายของแผนเดิมที่ปิดเป็น "ไปแล้ว" ตอนย้ายคืน ② ลบแถวดูแล — ① ไม่ครบ = หยุด (ห้ามให้คนหายจากทั้งสองที่)
   */
  const revert = async (p: AftercarePerson) => {
    setSavingPhone(p.phone_e164);
    setNotice(null);
    try {
      // สายของแผนเดิม — ขอเฉพาะกลุ่มของคนนี้ตอนกด (ไม่มีกลุ่ม = ทั้งตาราง · ใบเก่ามาก ๆ เท่านั้น)
      const entries = await listFollowEntries(p.follow_group_id ? { groupId: p.follow_group_id } : undefined);
      const ids = revertReopenIds(entries, p);
      if (ids.length === 0) throw new Error('ไม่เจอสายติดตามที่ปิดตอนย้าย — ย้อนกลับเองไม่ได้');
      for (const id of ids) await reopenFollowEntry(id);
      await revertAftercare(p.phone_e164);
      setNotice(`ย้าย ${p.full_name} กลับไปการ์ดติดตามครบแล้ว`);
      load();
    } catch (e) {
      setNotice(friendlyErrorText(e, 'ย้อนกลับไม่สำเร็จ'));
    } finally {
      setSavingPhone(null);
      setReverting(null);
    }
  };

  /** เลขสรุปบนหัว — ระหว่างโหลด "…" · โหลดล้ม "—" (ห้ามขึ้น 0 ปลอม · QA 17 ต.ค. 2569) */
  const countText = (n: number) => (loading ? '…' : error ? '—' : `${n.toLocaleString('th-TH')} คน`);

  return (
    <div>
      <PageHeader
        /* ย้อนกลับไปหน้าติดตาม (4 ต.ค. 2569 ไล่ Journey — คนมาจากการ์ดติดตามครบ แต่ไม่มีทางกลับ) */
        backPath="/follow"
        title="ดูแลหลังเริ่มงาน"
        subtitle=""
      />

      <div className="mt-4 space-y-3">
        {/* สรุปที่ลงมือได้ (7.5) — ทุกเลขบอกหน่วยและมีทางไปต่อ */}
        {uiV2 ? (
          <Sheet2 aria-label="สรุปการดูแลหลังเริ่มงาน">
            <SheetHead2 eyebrow="ภาพรวมการดูแล" />
            {/* คอลัมน์ที่ 3 ยืดเต็มแถวบนมือถือ — ไม่งั้นเหลือช่องว่างครึ่งแถว */}
            <StatRow2 className="mt-3 sm:grid-cols-3 max-sm:[&>*:last-child]:col-span-2">
              <Stat2
                value={countText(open.length)}
                label="กำลังดูแล"
                valueClassName={TONE.info.value}
              />
              <Stat2
                value={countText(needStartDate.length)}
                label="ยังไม่ระบุวันเริ่มงาน"
                hint="ตั้งรอบโทรไม่ได้จนกรอกวัน"
                valueClassName={needStartDate.length > 0 ? TONE.warn.value : TONE.success.value}
              />
              <Stat2
                value={countText(overdueCount)}
                label="เลยรอบที่ควรโทร"
                valueClassName={overdueCount > 0 ? TONE.danger.value : TONE.success.value}
              />
            </StatRow2>
          </Sheet2>
        ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className={cn('rounded-xl border px-3 py-2', TONE.info.soft)}>
            <p className={cn('text-[11px] font-medium', DASH.muted)}>กำลังดูแล</p>
            <p className={cn('text-xl font-medium tabular-nums', TONE.info.num)}>
              {countText(open.length)}
            </p>
          </div>
          <div className={cn('rounded-xl border px-3 py-2', needStartDate.length > 0 ? TONE.warn.soft : TONE.neutral.soft)}>
            <p className={cn('text-[11px] font-medium', DASH.muted)}>ยังไม่ระบุวันเริ่มงาน</p>
            <p className={cn('text-xl font-medium tabular-nums', needStartDate.length > 0 ? TONE.warn.num : TONE.success.value)}>
              {countText(needStartDate.length)}
            </p>
            <p className={cn('text-[10px]', DASH.muted)}>ตั้งรอบโทรไม่ได้จนกรอกวัน</p>
          </div>
          <div className={cn('rounded-xl border px-3 py-2', overdueCount > 0 ? TONE.danger.soft : TONE.neutral.soft)}>
            <p className={cn('text-[11px] font-medium', DASH.muted)}>เลยรอบที่ควรโทร</p>
            <p className={cn('text-xl font-medium tabular-nums', overdueCount > 0 ? TONE.danger.num : TONE.success.value)}>
              {countText(overdueCount)}
            </p>
          </div>
        </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm"
            type="button"
            onClick={() => setPickerOpen(true)}
            disabled={adding}
            className="inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 text-sm touch-manipulation"
          >
            <Users aria-hidden />
            {adding ? 'กำลังเพิ่ม…' : 'เพิ่มคนจากบอร์ด ERP'}
          </Button>
          <ChoiceDropdown
            value={owner}
            options={[{ value: '', label: 'เจ้าของงาน: ทุกคน' }, ...ownerOptions.map((o) => ({ value: o, label: o }))]}
            onChange={setOwner}
            ariaLabel="เจ้าของงาน"
            active={owner !== ''}
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(e) => setIncludeClosed(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border"
            />
            รวมคนที่ปิดการดูแลแล้ว
          </label>
        </div>

        {notice ? (
          <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.info.soft, TONE.info.value)}>{notice}</p>
        ) : null}

        {/* ═══ ปฏิทิน Planning (เจ้าของสั่ง 1 ก.ย. 2569) ═══
            *"ขอเป็นภาพแบบ Planning ให้เห็นว่าแต่ละวันต้องโทรหาใครอะไรยังไงบ้าง"*
            รูปเดียวกับหน้าติดตาม — แถว = คน · คอลัมน์ = วัน */}
        {/* โหลดล้มบอกก่อนปฏิทิน (เดิมอยู่ท้ายหน้า · QA 17 ต.ค. 2569) */}
        {error ? <LoadErrorNotice message={error} onRetry={load} /> : null}
        {callsError && !error ? (
          <LoadErrorNotice message="โหลดสายที่โทรจริงไม่สำเร็จ ปฏิทินยังไม่มีผลโทร" onRetry={load} />
        ) : null}
        {/* 🔴 ปฏิทินอยู่เสมอ (ยังไม่มีใครก็เป็นตารางว่าง) — เจ้าของสั่ง 1 ต.ค. 2569 "ถ้าไม่มีข้อมูลก็เป็น 0 ไป" · ล้ม = ไม่วาดตารางว่างหลอก */}
        {!loading && !error ? (
          <AftercarePlanningCalendar
            people={open}
            calls={calls}
            month={calMonth}
            onMonthChange={setCalMonth}
            missingStartDate={aftercareMissingStartDate(open, calls).length}
            onOpenCell={(row) => setScheduling(row.person)}
          />
        ) : null}

        {!migrated ? (
          <p className={cn('rounded-xl border px-3 py-2 text-xs', TONE.warn.soft, TONE.warn.value)}>
            ฐานข้อมูลของหน้านี้ยังไม่พร้อม — แจ้งผู้ดูแลระบบ
          </p>
        ) : null}

        {error ? null : loading ? (
          <p className={cn('rounded-xl border px-3 py-6 text-center text-sm', DASH.card, DASH.muted)}>
            <LoaderCircle className="mr-1.5 inline h-4 w-4 animate-spin" /> กำลังโหลด…
          </p>
        ) : shown.length === 0 && items.length > 0 ? (
          <p className={cn('rounded-xl border px-3 py-6 text-center text-sm', DASH.card, DASH.muted)}>ไม่มีคนของเจ้าของงานนี้</p>
        ) : items.length === 0 ? (
          /**
           * หน้าว่างต้องบอกทางต่อ (Wave 1 ของ docs/plan-quality-100-2569-09-05.md
           * — เจ้าของเคาะคำ 5 ก.ย. 2569): ผู้ทดสอบตาใหม่ให้หน้านี้ 4/10 เพราะว่างเปล่า
           * ไม่บอกว่านี่คืออะไร ทำไมว่าง แล้วจะไปต่อตรงไหน ⇒ ใส่ครบสามอย่างนี้แทน
           * ⚠️ ปุ่ม/ลิงก์เดิมยังอยู่ครบ แค่ทำให้เด่นขึ้น + เพิ่มลิงก์ไปหน้า Follow
           */
          <div className={cn('rounded-xl border px-4 py-10 text-center', DASH.card)}>
            <UserCheck className={cn('mx-auto h-8 w-8', DASH.muted)} />
            <p className="mt-2 text-sm font-medium text-foreground">ยังไม่มีใครเข้าช่วงดูแลหลังเริ่มงาน</p>
            <p className={cn('mt-1 text-xs', DASH.muted)}>
              คนจะเข้ามาหน้านี้อัตโนมัติเมื่อติดตามจนถึงวันเริ่มงานจริงแล้ว — หรือเพิ่มเองจากบอร์ด ERP ก็ได้
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" type="button" onClick={() => setPickerOpen(true)}>
                <Users aria-hidden />
                เพิ่มคนจากบอร์ด ERP
              </Button>
            </div>
            <Button type="button" variant="link" size="sm" className="mt-3" onClick={() => navigate('/follow')}>
              ไปดูคนที่กำลังติดตาม →
            </Button>
          </div>
        ) : (
          <>
            <ul className="space-y-1.5">
              {pageItems.map((p) => {
                const plan = realPlanOf(p);
                /* มีแผนจริง = ไม่คิดรอบ preset ซ้อน (สองนิยามบนแถวเดียว = เลขทะเลาะกัน) */
                const rounds = plan ? [] : buildAftercareRounds(p.start_date, now);
                const busy = savingPhone === p.phone_e164;
                return (
                  <li
                    key={p.phone_e164}
                    className={cn('rounded-xl border px-3 py-2.5 text-sm', DASH.card, p.closed_at ? 'opacity-70' : '')}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="min-w-0">
                        <b className={DASH.cellStrong}>{p.full_name}</b>
                        <span className={cn('ml-1.5 text-[11px] tabular-nums', DASH.muted)}>{localThaiPhone(p.phone_e164)}</span>
                        {p.closed_at ? (
                          <span className={cn('ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium', TONE.neutral.chip)}>
                            ปิดการดูแลแล้ว
                          </span>
                        ) : null}
                        <span className={cn('block text-xs', DASH.muted)}>
                          {p.unit_name || EM_DASH}
                          {p.site_code ? ` · ${p.site_code}` : ''}
                          {p.owner_name ? ` · เจ้าของงาน ${p.owner_name}` : ''}
                          {p.moved_by_name ? ` · ย้ายโดย ${p.moved_by_name}` : ''}
                        </span>
                      </span>
                      {!p.closed_at ? (
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5 sm:shrink-0">
                          {/* มือถือห้าม shrink-0 — ปุ่มที่สองล้นขอบจอ 11px ตัวหนังสือขาด (QA 15 พ.ย. 2569) · ให้ขึ้นบรรทัดใหม่ได้ */}
                          {/* shadcn Button (QA 17 ต.ค. 2569: เดิมปุ่มเขียนเอง) */}
                          {/* หน้าต่างแบบป๊อปย้าย แก้รอบที่ตั้งไว้ได้ (เจ้าของ 19 ต.ค. 2569 · เดิมพาไปฟอร์มหน้าติดตาม) */}
                          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setScheduling(p)}>
                            ตั้งรอบโทรถามความเป็นอยู่
                          </Button>
                          {p.from_follow_id ? (
                            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setReverting(p)}>
                              ย้อนกลับไปติดตามครบ
                            </Button>
                          ) : null}
                          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void closeCare(p)}>
                            ปิดการดูแล
                          </Button>
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {/* 🔴 ห้าม <input type="date"> — พิมพ์ปีทีละหลักแล้ว onChange ยิงบันทึกทุกหลัก (ปี 0002 · 0025 · 0256 · 2569)
                          และพิมพ์ พ.ศ. ลงช่อง ค.ศ. ได้ (9 ต.ค. 2569 เจอสายปี ค.ศ. 2569 บนหน้าติดตาม) ⇒ ปฏิทินไทย เลือกแล้วบันทึกครั้งเดียว */}
                      <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        วันเริ่มงาน
                        <DateSelectDmyBe
                          value={p.start_date ?? ''}
                          onChange={(v) => void saveStartDate(p.phone_e164, v)}
                          allowEmpty
                          disabled={busy || !!p.closed_at}
                          ariaLabel="วันเริ่มงาน"
                          className="w-40"
                        />
                      </div>
                      {!p.start_date && erpInformDateOf(erpDates, p.phone_e164) && !p.closed_at ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => void saveStartDate(p.phone_e164, erpInformDateOf(erpDates, p.phone_e164)!)}
                        >
                          ใช้วันแจ้งเข้า ERP {formatYmdTh(erpInformDateOf(erpDates, p.phone_e164)!)}
                        </Button>
                      ) : null}
                      <span
                        className={cn(
                          'text-[11px]',
                          plan
                            ? plan.overdue > 0
                              ? TONE.danger.value
                              : DASH.muted
                            : rounds.length === 0
                              ? TONE.warn.value
                              : presetOverdueSince(p.start_date, p.last_contact?.created_at, now) !== null
                                ? TONE.danger.value
                                : DASH.muted,
                        )}
                      >
                        {plan ? aftercareRealPlanSummary(plan) : aftercareRoundsSummary(rounds)}
                      </span>
                      {/* นัดจริงที่ใกล้สุด — เวลาเดียวกับหน้าติดตาม (แหล่งเดียว) */}
                      {plan?.next?.scheduled_at ? (
                        <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', TONE.info.soft, TONE.info.value)}>
                          ถัดไป {formatYmdDmyBe(toYmdBangkok(new Date(plan.next.scheduled_at)))}
                          {plan.next.time_tbd === true
                            ? ' · ยังไม่ระบุเวลา'
                            : ` · ${new Date(plan.next.scheduled_at).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })} น.`}
                        </span>
                      ) : null}
                    </div>

                    {/* กดโทร + ลงผลบนแถว (เจ้าของ 10 ต.ค. 2569 "ทำคล้ายๆกับหน้าแท็บ การติดต่อ") */}
                    {!p.closed_at ? (
                      <AftercareContactPanel
                        phone={p.phone_e164}
                        lastContact={p.last_contact}
                        contactCount={p.contact_count ?? 0}
                        disabled={busy}
                        onSaved={(c) =>
                          setItems((prev) =>
                            prev.map((x) =>
                              x.phone_e164 === p.phone_e164
                                ? { ...x, last_contact: c, contact_count: (x.contact_count ?? 0) + 1 }
                                : x,
                            ),
                          )
                        }
                      />
                    ) : null}

                    {rounds.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {rounds.map((r) => (
                          <span
                            key={r.days}
                            className={cn(
                              'rounded-full border px-2 py-0.5 text-[10px] font-medium',
                              r.overdue ? cn(TONE.danger.soft, TONE.danger.value) : cn(TONE.info.soft, TONE.info.value),
                            )}
                          >
                            {r.label} · {formatYmdDmyBe(r.date)}
                            {r.overdue ? ' (เลยแล้ว)' : ''}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <ListPaginationBar {...bar} />
          </>
        )}
      </div>

      <AftercareScheduleDialog
        key={`schedule-${scheduling?.phone_e164 ?? 'none'}`}
        person={scheduling}
        calls={calls}
        onClose={() => setScheduling(null)}
        onDone={(text) => {
          setScheduling(null);
          setNotice(text);
          load();
        }}
      />

      <AlertDialog open={reverting !== null} onOpenChange={(o) => !o && savingPhone === null && setReverting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ย้อนกลับไปติดตามครบ</AlertDialogTitle>
            <AlertDialogDescription>
              {reverting ? `${reverting.full_name} จะกลับไปอยู่การ์ดติดตามครบบนหน้าติดตาม · รอบถามความเป็นอยู่ที่ตั้งไว้ยังอยู่` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingPhone !== null}>ปิด</AlertDialogCancel>
            <AlertDialogAction
              disabled={savingPhone !== null}
              onClick={(e) => {
                e.preventDefault();
                if (reverting) void revert(reverting);
              }}
            >
              ย้อนกลับ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* เลือกชื่อจากบอร์ด ERP — ตัวเดียวกับหน้าติดตาม (เจ้าของสั่ง 1 ก.ย. 2569)
          ⚠️ เพิ่มแล้ว **ยังไม่รู้วันเริ่มงาน** ⇒ ตั้งรอบโทรไม่ได้จนกว่าจะกรอกวัน
          (กติกาเดิมของหน้านี้: ห้ามเดาวันเริ่มงานจากวันที่ย้ายเข้ามา) */}
      <BoardPersonPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(person) => {
          setPickerOpen(false);
          const phone = (person.mobile || '').trim();
          if (!phone) {
            setError('คนนี้ไม่มีเบอร์ในบอร์ด — เพิ่มเข้าความดูแลไม่ได้ (คีย์หลักของหน้านี้คือเบอร์)');
            return;
          }
          setAdding(true);
          setError(null);
          setNotice(null);
          void moveToAftercare({
            phone,
            full_name: pickerDisplayName(person),
            /* ⚠️ **ไม่เดาหน่วยงานจาก `area` ของบอร์ด** — นั่นคือ "พื้นที่ที่เขาสะดวก"
               (เช่น "เขตพระโขนง กรุงเทพมหานคร") ไม่ใช่หน่วยงานที่ไปทำงาน
               ปล่อยว่างให้คนกรอกเอง ดีกว่าเติมค่าที่ดูเหมือนจริงแต่ผิด */
            source: 'manual',
          })
            .then((added) => {
              setNotice(
                `เพิ่ม ${added.full_name} เข้าความดูแลแล้ว — กรอกวันเริ่มงานก่อน จึงจะตั้งรอบโทรได้`,
              );
              return load();
            })
            .catch((e: unknown) =>
              setError(e instanceof Error ? e.message : 'เพิ่มเข้าความดูแลไม่สำเร็จ'),
            )
            .finally(() => setAdding(false));
        }}
      />
    </div>
  );
};

export default AftercarePage;

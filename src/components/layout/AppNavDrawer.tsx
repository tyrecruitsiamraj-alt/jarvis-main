import React, { useEffect, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useLocation, useNavigate } from 'react-router-dom';
import { ExternalLink, KeyRound, ListChecks, LogOut, Settings, Workflow } from 'lucide-react';
import { cn } from '@/lib/utils';
import { consumeBackMarkerForNavigation } from '@/hooks/useCloseOnBack';
import { useUiV2 } from '@/lib/uiV2';
import { useAuthConfig } from '@/hooks/useAuthConfig';
import { shouldShowPasswordUi } from '@/lib/authConfig';
import { BrandMark, BrandTitle } from '@/components/shared/BrandMark';
import { resolveDockNavTarget } from '@/components/layout/bottom-nav/dockNavConfig';
import { applyNavPreferences, type NavPreferences } from '@/lib/navPreferences';
import {
  CONVEYOR_HOME,
  CONVEYOR_STEPS,
  CONVEYOR_VAULT,
  isStepActive,
  isVaultActive,
} from '@/lib/soRecruitNav';

const groupLabelClass =
  'px-3 pb-1 pt-3 text-[10px] font-medium uppercase text-muted-foreground';

type Props = {
  open: boolean;
  onClose: () => void;
  /** ค่าจากหน้า ตั้งค่า › จัดเมนู (ชื่อ · ลำดับ · ซ่อน · คีย์ = path) — 23 พ.ย. 2569 แถบนี้อ่านครบแล้ว */
  prefs: NavPreferences;
  showJobBoard: boolean;
  showSettings: boolean;
  userName?: string;
  userRole?: string;
  onLogout: () => void;
};

/** เมนูนำทางหลักแบบ drawer เลื่อนออกจากซ้าย (ใช้เหมือนกันทั้งจอใหญ่และมือถือ) */
const AppNavDrawer: React.FC<Props> = ({
  open,
  onClose,
  prefs,
  showJobBoard,
  showSettings,
  userName,
  userRole,
  onLogout,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  // ล็อกเข้าทาง Microsoft = ซ่อนเมนูเปลี่ยนรหัสผ่าน (เงื่อนไขเดียวกับแถบบน/หน้า Login)
  const showPasswordUi = shouldShowPasswordUi(useAuthConfig());

  const uiV2 = useUiV2();
  /**
   * 🔴 "จับคู่งาน" ไม่อยู่ในเมนู (เจ้าของ 15 ต.ค. 2569: *"จับคู่งานอยู่ในแท็บ ใบขอ งั้น menu ก็เอา จับคู่งานออก"*)
   * ขั้นยังอยู่ใน CONVEYOR_STEPS (ชื่อหัวหน้า/แถบ "ต่อไป:"/หน้าหลักใช้) · อยู่หน้าจับคู่งาน = เมนู "ใบขอ" ติดไฮไลต์แทน
   * 🔴 23 พ.ย. 2569 (เจ้าของ "หน้าตั้งค่าที่จัดเมนูไม่เห็นจัดได้จริง") — ชื่อ · ลำดับในกลุ่ม · ซ่อน มาจากหน้า ตั้งค่า › จัดเมนู ทุกเมนู
   * (เดิมอ่านแค่การซ่อน 6 เมนูของรายการเก่า ลำดับ/ชื่อที่ตั้งไม่มีผล) · ชุดเมนูเดียวกับหน้าจัดเมนู = `navMenuGroups`
   */
  const visibleSteps = applyNavPreferences(
    CONVEYOR_STEPS.filter((s) => s.key !== 'matching' && (s.key === 'requests' || !s.path.startsWith('/jobs/board') || showJobBoard)),
    prefs,
  );
  const matchingPaths = CONVEYOR_STEPS.find((s) => s.key === 'matching')?.match ?? [];
  const visibleVault = applyNavPreferences(CONVEYOR_VAULT, prefs);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const go = (path: string) => {
    /**
     * 🔴 `replace` ตอนที่ลิ้นชักปักชั้นประวัติไว้ (5 ก.ย. 2569 · Wave 3.2)
     * ไม่งั้นหน้าใหม่จะไป push **ทับ** ป้ายของลิ้นชัก แล้วคนกดย้อนกลับครั้งที่สอง
     * จะ "ไม่ไปไหน" เพราะตกที่ป้ายซึ่ง URL เดียวกับหน้าเดิม (วัดจริงบนจอมือถือแล้ว)
     * รายละเอียดอยู่ที่ `consumeBackMarkerForNavigation` ใน `@/hooks/useCloseOnBack`
     */
    navigate(resolveDockNavTarget(path), { replace: consumeBackMarkerForNavigation() });
    onClose();
  };

  const rowClass = (active: boolean) =>
    cn(
      'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors touch-manipulation',
      active
        ? 'bg-primary/10 text-primary dark:bg-primary/25 dark:text-rose-100'
        : 'text-foreground/80 hover:bg-white/60 hover:text-foreground dark:hover:bg-white/10',
    );

  return (
    /**
     * 🔴 **ใช้ Sheet ของ shadcn** (4 ก.ย. 2569 — เจ้าของสั่ง *"ห้ามหลุด Framework"*)
     * เดิมปั้นลิ้นชักเอง: overlay `fixed inset-0` + `<aside role="dialog">` + สั่ง
     * translate เองตาม `open` ⇒ ไม่มี focus trap · ปิดด้วย Esc ไม่ได้ · ไม่ล็อกสกรอลล์พื้นหลัง
     * Sheet ให้ครบทั้งสามอย่างในตัว และปุ่มปิดมากับ `SheetContent` แล้ว
     */
    <Sheet open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <SheetContent
        side="left"
        surface="frosted" /* แผงเมนูกระจก (เจ้าของ 19 ต.ค. 2569 "เนี่ยเอาเนี่ยเป็น Glass") */
        className="flex w-[17rem] max-w-[85vw] flex-col gap-0 p-0 sm:max-w-[17rem]"
      >
        <SheetHeader className="flex-row items-center justify-between gap-2 space-y-0 border-b border-white/60 px-4 py-3 text-left dark:border-slate-700/70">
          <SheetTitle asChild>
            <button type="button" onClick={() => go('/')} className="flex min-w-0 items-center gap-2">
              <BrandMark size="sm" />
              <BrandTitle className="truncate text-base font-medium text-foreground" />
            </button>
          </SheetTitle>
          <SheetDescription className="sr-only">เมนูหลักของระบบ</SheetDescription>
        </SheetHeader>

        {userName ? (
          <div className="flex items-center gap-2 border-b border-white/50 px-4 py-2.5 dark:border-slate-700/70">
            <span className="truncate text-sm font-medium text-foreground">{userName}</span>
            {userRole ? (
              <span className="ml-auto rounded-full bg-ink px-2 py-0.5 text-[10px] font-medium uppercase text-white">
                {userRole}
              </span>
            ) : null}
          </div>
        ) : null}

        {/*
          🔴 **เมนูหลักของทั้งระบบอยู่ที่นี่ที่เดียวแล้ว** (27 ส.ค. 2569 ถอดแถบติดซ้ายออก
          ตามที่เจ้าของสั่งให้กลับไปเป็น burger เพื่อไม่ให้กินพื้นที่) — ทั้งจอเล็กและจอใหญ่
          ชื่อ · ลำดับในกลุ่ม · ซ่อน ตามหน้า ตั้งค่า › จัดเมนู (23 พ.ย. 2569 · เลขขั้นถอดแล้วตั้งแต่ 28 ส.ค. 2569 ลำดับจึงย้ายได้)
        */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="เมนูหลัก">
          <div className={groupLabelClass}>งานของฉัน</div>
          <button
            type="button"
            onClick={() => go(CONVEYOR_HOME.path)}
            className={rowClass(location.pathname === '/')}
          >
            <CONVEYOR_HOME.icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{CONVEYOR_HOME.label}</span>
          </button>
          {/* 🔴 "คิวงานของฉัน" — โผล่เฉพาะคนที่เปิดสวิตช์โฉมใหม่ (`?ui=v2`)
              เมนูของคนอื่นไม่มีรายการนี้เลย ⇒ โครงเมนูเดิมไม่เปลี่ยนสำหรับพนักงานทั่วไป
              (กติกาเจ้าของ 5 ก.ย. 2569: เมนูต้องเป็น Burger + ลิ้นชักเดิม) */}
          {uiV2 ? (
            <button
              type="button"
              onClick={() => go('/work')}
              className={rowClass(location.pathname === '/work')}
            >
              <ListChecks className="h-4 w-4 shrink-0" />
              <span className="truncate">คิวงานของฉัน</span>
            </button>
          ) : null}

          <div className={groupLabelClass}>สายพานงาน</div>
          {visibleSteps.map((step) => {
            const active =
              isStepActive(step, location.pathname, location.search) ||
              (step.key === 'requests' && matchingPaths.some((p) => location.pathname.startsWith(p)));
            return (
              <button
                key={step.key}
                type="button"
                onClick={() => go(step.path)}
                className={rowClass(active)}
              >
                {/* 🔴 **ไอคอนแทนเลขขั้น** (เจ้าของสั่ง 28 ส.ค. 2569:
                    *"ไม่เอาตัวเลข ขอเป็นสัญลักษณ์ที่บ่งบอกถึงข้อนั้น ๆ"*)
                    ไอคอนมาจาก `CONVEYOR_STEPS[].icon` — แหล่งเดียวกับหัวหน้าจอ */}
                <step.icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    active ? 'text-blue-600 dark:text-blue-300' : 'text-slate-400 dark:text-slate-500',
                  )}
                  aria-hidden
                />
                {/* ชื่อยาว "ติดตามคนเริ่มงาน / ติดตามส่งคนแทน" เคยถูกตัด (QA 5 ธ.ค. 2569 ข้อ 27) ⇒ ขึ้นบรรทัดใหม่ได้ ไม่ตัด */}
                <span className="min-w-0 text-left">{step.label}</span>
              </button>
            );
          })}

          <div className={groupLabelClass}>คลังข้อมูล</div>
          {visibleVault.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => go(item.path)}
              className={rowClass(isVaultActive(item, location.pathname, location.search))}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          ))}

          <div className={groupLabelClass}>ทางเข้าอื่น</div>
          <button
            type="button"
            onClick={() => {
              window.open('/apply', '_blank', 'noopener,noreferrer');
              onClose();
            }}
            className={cn(rowClass(false), 'text-muted-foreground')}
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            <span className="truncate">ประกาศ</span>
          </button>
        </nav>

        <div className="space-y-1 border-t border-white/60 p-3 dark:border-slate-700/70">
          {showSettings ? (
            <button
              type="button"
              onClick={() => go('/settings')}
              className={rowClass(location.pathname.startsWith('/settings'))}
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span className="truncate">ตั้งค่า</span>
            </button>
          ) : null}
          {/* Flow ระบบ — ผังปุ่มไหนกดแล้วไปไหน (เจ้าของ 13 พ.ย. 2569 · admin เท่านั้น) */}
          {userRole === 'admin' ? (
            <button type="button" onClick={() => go('/system-flow')} className={rowClass(location.pathname.startsWith('/system-flow'))}>
              <Workflow className="h-4 w-4 shrink-0" />
              <span className="truncate">Flow ระบบ</span>
            </button>
          ) : null}
          {/* ย้ายมาจากหัวเว็บ — จอมือถือใส่ปุ่มพวกนี้ไว้บนหัวไม่พอ ปุ่มจะเบียดทับกัน
              ซ่อนพร้อมกับปุ่มบนแถบบนเมื่อระบบล็อกให้เข้าทาง Microsoft (เงื่อนไขเดียวกัน) */}
          {showPasswordUi ? (
            <button
              type="button"
              onClick={() => go('/account/change-password')}
              className={rowClass(location.pathname.startsWith('/account/change-password'))}
            >
              <KeyRound className="h-4 w-4 shrink-0" />
              <span className="truncate">เปลี่ยนรหัสผ่าน</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className={cn(rowClass(false), 'text-muted-foreground hover:text-destructive')}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="truncate">ออกจากระบบ</span>
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default AppNavDrawer;

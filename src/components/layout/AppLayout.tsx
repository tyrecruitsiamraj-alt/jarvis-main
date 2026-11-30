import { actorNameOf } from '@/lib/actorName';
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useLocation, useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, Menu, Moon, Settings, Sun, UserCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { getAppShellBackgroundStyle } from '@/lib/brandingStorage';
import { cn } from '@/lib/utils';
import { useAuthConfig } from '@/hooks/useAuthConfig';
import { shouldShowPasswordUi } from '@/lib/authConfig';
import NotificationPanel from '@/components/notifications/NotificationPanel';
import JobNotificationWatcher from '@/components/notifications/JobNotificationWatcher';
import ClaimIdleAlertDialog from '@/components/notifications/ClaimIdleAlertDialog';
import DocumentNotificationToaster from '@/components/notifications/DocumentNotificationToaster';
import { BrandMark, BrandTitle } from '@/components/shared/BrandMark';
import AppNavDrawer from '@/components/layout/AppNavDrawer';
import StageBanner from '@/components/layout/StageBanner';
import type { NavPreferences } from '@/lib/navPreferences';
import { fetchNavPreferences } from '@/lib/navPreferencesApi';
import { NAV_PREFERENCES_CHANGED_EVENT } from '@/lib/navPreferencesEvent';
import { Switch } from '@/components/ui/switch';
import { useRolePermissions } from '@/contexts/RolePermissionsContext';
import { loadThemeMode, resolveTheme, setThemeMode } from '@/lib/theme';
import { HeaderSearchProvider, HeaderSearchSlot } from '@/contexts/HeaderSearchContext';
import { currentAiAgePolicy, setCurrentAiAgePolicy } from '@/lib/aiAgePolicy';
import { fetchAiAgePolicy } from '@/lib/aiAgePolicyApi';

const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  // ล็อกเข้าทาง Microsoft = ซ่อนของที่เกี่ยวกับรหัสผ่าน (ดู shouldShowPasswordUi)
  const showPasswordUi = shouldShowPasswordUi(useAuthConfig());
  const { config } = useBranding();
  const { isFunctionEnabled } = useRolePermissions();
  const location = useLocation();
  const navigate = useNavigate();
  const shellBg = getAppShellBackgroundStyle(config);
  /**
   * เมนูที่แอดมินจัดเอง (093) — ทับลำดับ/ชื่อ/ซ่อน ของลิสต์ตั้งต้น
   * ⚠️ โหลดไม่ได้ = ใช้ตั้งต้น (fetchNavPreferences ไม่ throw) — เมนูต้องขึ้นเสมอ
   */
  /**
   * อายุที่ AI ไม่โทร แยกตาม BU (ตั้งค่า · 30 พ.ย. 2569) — โหลดครั้งเดียวตอนเปิด ให้กล่อง "อายุเกิน" ทุกหน้าใช้เลขเดียวกับตัวส่ง AI
   * โหลดไม่ได้ = ค่าเริ่ม 58 · ค่าที่ตั้งต่างจากค่าเริ่ม = วาดเนื้อหาใหม่ครั้งเดียวให้กล่องคิดตามค่าใหม่
   */
  const [agePolicyVer, setAgePolicyVer] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void fetchAiAgePolicy()
      .then((p) => {
        if (cancelled || JSON.stringify(p) === JSON.stringify(currentAiAgePolicy())) return;
        setCurrentAiAgePolicy(p);
        setAgePolicyVer((v) => v + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const [navPrefs, setNavPrefs] = useState<NavPreferences>({});
  useEffect(() => {
    let cancelled = false;
    void fetchNavPreferences().then((p) => {
      if (!cancelled) setNavPrefs(p);
    });
    // ฟังสัญญาณจากหน้าตั้งค่า — บันทึกแล้วเมนูเปลี่ยนทันที ไม่ต้องรีเฟรช
    const onChanged = () => void fetchNavPreferences().then((p) => setNavPrefs(p));
    window.addEventListener(NAV_PREFERENCES_CHANGED_EVENT, onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(NAV_PREFERENCES_CHANGED_EVENT, onChanged);
    };
  }, []);
  const showJobBoardMenu = isFunctionEnabled('unit_requests_read');
  const showSettings = isFunctionEnabled('settings_access');
  const [navOpen, setNavOpen] = useState(false);
  /** ธีมที่ใช้จริงตอนนี้ — ปุ่มสลับ light/dark (จำค่าต่อเครื่อง) */
  const [theme, setTheme] = useState<'light' | 'dark'>(() => resolveTheme(loadThemeMode()));
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    setTheme(next);
  };
  /** สลับธีมด้วย Switch — เห็นสถานะปัจจุบันจากตำแหน่งปุ่ม ไม่ต้องเดาจากไอคอน
   *  ไอคอนสองข้างบอกทิศ · ข้างที่ใช้อยู่เข้มขึ้น */
  const themeSwitch = (
    <div
      className="flex min-h-[44px] items-center gap-1.5 px-1"
      title={theme === 'dark' ? 'ตอนนี้โหมดมืด' : 'ตอนนี้โหมดสว่าง'}
    >
      <Sun
        aria-hidden
        className={cn('h-4 w-4 transition-colors', theme === 'dark' ? 'text-muted-foreground/40' : 'text-amber-500')}
      />
      <Switch
        checked={theme === 'dark'}
        onCheckedChange={toggleTheme}
        aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
        className="data-[state=checked]:bg-slate-700 data-[state=unchecked]:bg-slate-300"
      />
      <Moon
        aria-hidden
        className={cn('h-4 w-4 transition-colors', theme === 'dark' ? 'text-sky-300' : 'text-muted-foreground/40')}
      />
    </div>
  );

  /**
   * สลับธีมแบบปุ่มเดียว — ใช้เฉพาะหัวเว็บจอเล็ก
   * ตัวเต็ม (Sun + Switch + Moon) กว้าง 108px ซึ่งกินที่จนปุ่มอื่นเบียดทับกันบนมือถือ
   * ตัวนี้กว้าง 44px เท่าเกณฑ์นิ้วโป้ง · ไอคอนบอก "กดแล้วจะไปโหมดไหน"
   */
  const themeSwitchCompact = (
    /* 🔴 ปุ่มไอคอนบนแถบหัวใช้ Button ของ shadcn ทรง icon — ทั้งแถบจะได้ขนาดเท่ากันหมด
       (4 ก.ย. 2569 · เจ้าของทักเรื่องปุ่มไอคอน) */
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
      title={theme === 'dark' ? 'ตอนนี้โหมดมืด — กดเพื่อไปโหมดสว่าง' : 'ตอนนี้โหมดสว่าง — กดเพื่อไปโหมดมืด'}
      className="shrink-0 text-muted-foreground hover:text-foreground"
    >
      {theme === 'dark' ? <Sun className="text-amber-500" /> : <Moon className="text-sky-600" />}
    </Button>
  );

  const hamburger = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => setNavOpen(true)}
      aria-label="เปิดเมนู"
      className="shrink-0 text-muted-foreground hover:text-foreground"
    >
      <Menu />
    </Button>
  );

  return (
    /* ช่องค้นหาของแต่ละหน้าขึ้นมาอยู่แถบบน ซ้ายกระดิ่ง (เจ้าของสั่ง 27 ก.ย. 2569 · ดู useHeaderSearch) */
    <HeaderSearchProvider>
    <div
      className={cn(
        'min-h-[100dvh] min-h-screen flex flex-col',
        config.pageBackgroundMode === 'solid' ? 'jarvis-warm-bg' : 'bg-background',
      )}
      style={config.pageBackgroundMode !== 'solid' ? shellBg : undefined}
    >
      <JobNotificationWatcher />
      {/* เตือนหัวหน้าทันทีเมื่อระบบถอดชื่อที่เก็บไว้แล้วไม่โทร (Phase 5.8) —
          อ่านจากกล่องขาเข้าที่ poll อยู่แล้ว ไม่ยิง query ใหม่ · เด้งครั้งเดียวต่อใบ */}
      <ClaimIdleAlertDialog />
      {/* ผู้สมัครส่งเอกสารแล้ว — toast กดเปิดชุดนั้น (22 พ.ย. 2569) */}
      <DocumentNotificationToaster />

      {/* Top header — จอใหญ่ (lg+) */}
      <header className="hidden lg:flex items-center justify-between gap-2 2xl:gap-4 px-3 xl:px-4 2xl:px-8 py-3 border-b border-border bg-background sticky top-0 z-40">
        <div className="flex items-center gap-2 min-w-0">
          {hamburger}
          <button type="button" onClick={() => navigate('/')} className="flex items-center gap-2 shrink-0">
            <BrandMark size="md" />
            <BrandTitle className="text-lg font-medium text-foreground truncate max-w-[220px]" />
          </button>
        </div>
        <div className="flex items-center gap-2 xl:gap-3 shrink-0">
          {/* 🔴 ช่องค้นหาของหน้านี้ — ซ้ายกระดิ่งเสมอ (หน้าไม่มีการค้นหา = ไม่มีช่อง)
              ย่อแล้ว 27 ก.ย. 2569 (เจ้าของ: "ใหญ่เกินไป") — ห้ามขยายกลับ */}
          <HeaderSearchSlot className="w-52 xl:w-60" />
          <NotificationPanel />
          <div className="hidden 2xl:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/55 border border-white/70 dark:bg-white/10 dark:border-white/15 max-w-[280px]">
            <UserCircle className="w-4 h-4 text-blue-600 shrink-0" />
            {/* ชื่อเล่นของบัญชีที่ล็อกอิน — งานที่กดบันทึกลงชื่อนี้ (เจ้าของ 20 พ.ย. 2569 "จะรู้ได้ไงว่าใครสั่ง") */}
            <span className="text-sm font-medium text-foreground truncate" data-testid="header-actor-name">{actorNameOf(user)}</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-ink text-white shrink-0 capitalize">{user?.role}</span>
            {showSettings ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate('/settings')}
                className={cn(
                  'h-7 shrink-0 gap-1 px-2 text-xs',
                  location.pathname.startsWith('/settings') && 'border-blue-300 bg-blue-500/12 text-blue-700',
                )}
              >
                <Settings aria-hidden />
                ตั้งค่า
              </Button>
            ) : null}
          </div>
          <div className="flex 2xl:hidden items-center gap-1.5 px-2 py-1 rounded-full bg-white/55 border border-white/70 dark:bg-white/10 dark:border-white/15">
            {/* สีจากธีม — เดิม blue-700 บนพื้นมืดอ่านไม่ออก (contrast 2.14:1 · QA รอบ 2 ข้อ 45) */}
            <UserCircle className="w-4 h-4 text-muted-foreground" />
            <span className="max-w-28 truncate text-xs font-medium text-foreground">{actorNameOf(user)}</span>
            {showSettings ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => navigate('/settings')}
                className="h-7 w-7 text-muted-foreground hover:text-blue-600"
                aria-label="ตั้งค่า"
              >
                <Settings />
              </Button>
            ) : null}
          </div>
          {themeSwitch}
          {/* ซ่อนเมื่อระบบล็อกให้เข้าทาง Microsoft (เจ้าของสั่ง 22 ส.ค. 2569)
              เงื่อนไขเดียวกับฟอร์มบนหน้า Login — อยู่ที่ shouldShowPasswordUi ที่เดียว
              🔴 หน้า /account/change-password กับ API ยังอยู่ครบ (ทางหนีไฟ) แค่ไม่มีทางเข้าจาก UI */}
          {showPasswordUi ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => navigate('/account/change-password')}
              className="text-muted-foreground hover:text-blue-600"
              aria-label="เปลี่ยนรหัสผ่าน"
              title="เปลี่ยนรหัสผ่าน"
            >
              <KeyRound />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void logout()}
            className="text-muted-foreground hover:text-destructive"
            aria-label="ออกจากระบบ"
          >
            <LogOut />
          </Button>
        </div>
      </header>

      {/* หัวแบบย่อ — แท็บเล็ต/มือถือ (ต่ำกว่า lg)
          ช่องค้นหา: แท็บเล็ต (sm+) อยู่แถวเดียวกัน ซ้ายกระดิ่ง · มือถือจอเล็กอยู่แถวที่สองใต้แถบ
          (ข้างกระดิ่งบนจอ < 640px ไม่มีที่พอ — ดูคอมเมนต์ข้างล่างเรื่องเบียด) */}
      <header className="lg:hidden border-b border-border bg-background sticky top-0 z-40 safe-area-pt">
      <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3">
        <div className="flex items-center gap-1 min-w-0">
          {hamburger}
          <button type="button" onClick={() => navigate('/')} className="flex items-center gap-2 text-left min-w-0 touch-manipulation py-1">
            <BrandMark size="sm" />
            <BrandTitle className="text-base font-medium text-foreground truncate" />
          </button>
        </div>
        {/*
          จอเล็กใส่ได้เท่าที่พอจริง ๆ — เดิมยัด 5 ชิ้น (กระดิ่ง + ป้าย role + สลับธีมตัวเต็ม
          + กุญแจ + ออกจากระบบ) รวม 306px ในกลุ่มที่ `shrink-0` มันจึงไปบีบกลุ่มซ้าย
          (burger + โลโก้) ให้เหลือ 24px ทั้งที่ปุ่ม burger เองกว้าง 50px
          ผลคือ burger ทะลุออกไปซ้อนกับกระดิ่ง 17px และชื่อแอปหายทั้งอัน
          เกณฑ์เดิมต้องการจอกว้าง ~438px ขึ้นไปถึงจะไม่เบียด = มือถือทุกรุ่นพัง

          "เปลี่ยนรหัสผ่าน" กับ "ออกจากระบบ" **ย้ายเข้าเมนูข้าง ไม่ได้ตัดทิ้ง**
          (ออกจากระบบมีอยู่ในเมนูอยู่แล้ว · เปลี่ยนรหัสผ่านเพิ่มเข้าไปคู่กัน)
        */}
        <div className="flex items-center gap-1 shrink-0">
          <HeaderSearchSlot className="hidden w-44 sm:block md:w-52" />
          <NotificationPanel />
          <span className="max-w-24 truncate text-[10px] sm:text-xs px-2 py-1 rounded-full bg-ink text-white font-medium">
            {actorNameOf(user)}
          </span>
          {themeSwitchCompact}
        </div>
      </div>
      <HeaderSearchSlot containerClassName="px-4 pb-3 sm:hidden" />
      </header>

      {/*
        🔴 **แถบสายพานติดซ้ายถูกถอดออก 27 ส.ค. 2569** — เจ้าของสั่ง:
        *"หน้า Menu ทำเป็น Burger ไว้แบบเดิมเพราะมันจะได้ไม่กินพื้นที่"*
        เมนูสายพานชุดเดียวกันอยู่ใน `AppNavDrawer` อยู่แล้ว (ทั้งจอเล็กและจอใหญ่)
        และปุ่ม burger มีอยู่บนหัวทั้งสองขนาดจอ ⇒ ไม่มีอะไรหาย ได้พื้นที่คืน 240px
        ⚠️ ระยะขอบ lg กลับไป px-8 ตามเดิม (ที่หด px-6 ไว้เพราะแถบเมนูกินที่)
      */}
      {/* pb เว้นที่ท้ายหน้าให้พ้นปุ่ม "ผู้ช่วย" ที่ลอยมุมขวาล่าง (QA 15 พ.ย. 2569 เลื่อนสุดหน้าแล้วยังบังช่องสุดท้าย) */}
      <main className="relative min-w-0 flex-1 w-full max-w-[1920px] mx-auto px-4 sm:px-5 md:px-6 lg:px-8 pb-24 lg:pb-20 pt-3 overflow-x-clip">
        <StageBanner />
        <React.Fragment key={agePolicyVer}>{children}</React.Fragment>
      </main>

      <AppNavDrawer
        open={navOpen}
        onClose={() => setNavOpen(false)}
        prefs={navPrefs}
        showJobBoard={showJobBoardMenu}
        showSettings={showSettings}
        userName={user?.full_name}
        userRole={user?.role}
        onLogout={() => void logout()}
      />
    </div>
    </HeaderSearchProvider>
  );
};

export default AppLayout;

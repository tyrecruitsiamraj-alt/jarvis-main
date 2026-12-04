import React, { useEffect } from 'react';
import { useBranding } from '@/contexts/BrandingContext';
import { COMPANY_NAME_TH, COMPANY_WEBSITE_LABEL, COMPANY_WEBSITE_URL } from '@/lib/companyInfo';
import { getAppShellBackgroundStyle } from '@/lib/brandingStorage';
import { BrandMark, BrandTitle } from '@/components/shared/BrandMark';
import { cn } from '@/lib/utils';
import { isEmbedMode, startEmbedHeightReporter } from '@/lib/embedMode';
import ThemeToggleButton from '@/components/layout/ThemeToggleButton';

/**
 * เลย์เอาต์สำหรับผู้สมัครงานเท่านั้น — ไม่มีเมนูเข้าระบบภายใน
 */
/** `kicker` = คำเล็กเหนือชื่อแบรนด์ · `hideFooter` = ไม่โชว์บรรทัดท้ายเรื่องตำแหน่งงาน (หน้าแบบทดสอบพนักงาน 12 พ.ย. 2569) */
const PublicApplyLayout: React.FC<{ children: React.ReactNode; kicker?: string; hideFooter?: boolean }> = ({ children, kicker = 'รับสมัครงาน', hideFooter = false }) => {
  const { config } = useBranding();
  const shellBg = getAppShellBackgroundStyle(config);
  /**
   * 🔴 โหมดฝัง `?embed=1` (เจ้าของถาม 3 ก.ย. 2569 ว่าเอาหน้าสาธารณะไปทำ iframe ได้ไหม)
   * ตัด **หัว-ท้าย-พื้นหลัง** ของเราออก เหลือแต่เนื้อในให้กลืนกับหน้าที่เอาไปวาง
   * ⚠️ เนื้อหา/ปุ่มสมัคร/ตัวกรอง ยังครบเหมือนเดิมทุกอย่าง
   */
  const embed = isEmbedMode();

  useEffect(() => startEmbedHeightReporter(), []);

  if (embed) {
    return <div className="min-h-screen bg-transparent">{children}</div>;
  }

  return (
    <div
      className={cn('min-h-screen flex flex-col jarvis-warm-bg relative overflow-hidden', config.pageBackgroundMode !== 'solid' && 'bg-background')}
      style={config.pageBackgroundMode !== 'solid' ? shellBg : undefined}
    >

      <header className="sticky top-0 z-50 border-b border-border bg-background/95">
        <div className="mx-auto flex h-14 md:h-16 max-w-6xl items-center gap-4 px-4 md:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size="sm" className="md:hidden" />
            <BrandMark size="md" className="hidden md:flex" />
            <div className="min-w-0">
              <p className="text-[10px] md:text-xs font-medium uppercase text-muted-foreground">
                {kicker}
              </p>
              <BrandTitle className="truncate text-base md:text-lg font-medium text-foreground tracking-tight" />
            </div>
          </div>
          {/* สลับโหมดสว่าง/มืด (4 ต.ค. 2569) — โหมดฝัง `?embed=1` ไม่มีหัวนี้ จึงไม่มีปุ่ม (ให้กลืนกับหน้าที่เอาไปวาง) */}
          <ThemeToggleButton className="ml-auto" />
        </div>
      </header>

      <div className="flex-1 relative z-10">{children}</div>

      {hideFooter ? null : (
      <footer className="relative z-10 border-t border-border bg-background/90 py-6 text-center text-xs text-muted-foreground">
        <p className="px-4">
          {/* QA 17 ต.ค. 2569: เดิมบอกให้ "ใช้ช่องทางสมัครที่ระบุ" ซึ่งไม่มีบนหน้า */}
          ข้อมูลตำแหน่งงานตามที่บริษัทประกาศ
        </p>
        {/* ผู้ว่าจ้างจริง + เว็บไซต์ (เจ้าของ 4 ธ.ค. 2569 "เอาตามตัวอย่าง เอา link สยามราช มาด้วย") */}
        <p className="mt-2 px-4">
          <span className="font-medium text-foreground">{COMPANY_NAME_TH}</span>
          <br />
          <a href={COMPANY_WEBSITE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
            {COMPANY_WEBSITE_LABEL}
          </a>
        </p>
      </footer>
      )}
    </div>
  );
};

export default PublicApplyLayout;

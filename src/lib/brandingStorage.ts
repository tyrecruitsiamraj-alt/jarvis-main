import type { CSSProperties } from 'react';

/** HSL components as in shadcn: "H S% L%" (no hsl() wrapper) */
export type BrandingConfig = {
  appName: string;
  logoDataUrl: string | null;
  /** Main brand color → primary, accent, ring, sidebar-primary */
  primaryHsl: string;
  backgroundHsl: string;
  foregroundHsl: string;
  cardHsl: string;
  pageBackgroundMode: 'solid' | 'gradient';
  /** Gradient endpoints (HSL components), used when pageBackgroundMode === 'gradient' */
  gradientFromHsl: string;
  gradientToHsl: string;
};

/** เปลี่ยนคีย์เมื่อ rebrand เพื่อไม่ให้ชื่อเก่าค้างใน localStorage ของผู้ใช้ */
const KEY = 'so_recruit_branding_v1';
const LEGACY_BRANDING_KEY = 'jarvis_branding_v1';
const DEFAULT_LOGO_PATH = '/so-work-logo.png';
const DEFAULT_FAVICON_PATH = '/favicon.png';

export const DEFAULT_BRANDING: BrandingConfig = {
  appName: 'So Recruit',
  logoDataUrl: DEFAULT_LOGO_PATH,
  /**
   * 🔴 **จานสีตั้งต้น = ขาว · กรมท่า · เบอร์กันดี** (เจ้าของเคาะ 5 ก.ย. 2569 จากหน้า Login)
   * เบอร์กันดี #8c2f39 = `353 50% 37%` · หมึกกรมท่า #12203c = `220 54% 15%`
   *
   * ⚠️ **ค่านี้ใช้กับคนที่ยังไม่มีค่าที่ตั้งไว้เท่านั้น** — ถ้าในฐานมีค่าที่ผู้ดูแลเคยบันทึกไว้
   * (ตอนนี้ของจริงคือแดง `0 72% 50%` + หมึกเทาเข้ม `0 0% 12%`) ค่าในฐาน **ชนะเสมอ**
   * และมันเขียนทับตัวแปรธีมของ `src/index.css` ด้วย inline style บน `<html>`
   * ⇒ อยากให้ทั้งระบบเป็นจานใหม่จริง ๆ ต้องไปแก้ที่ **ตั้งค่า → แบรนด์** ด้วย
   * (เป็นข้อมูลของ production จึงไม่แตะเอง — รอเจ้าของสั่ง)
   */
  /**
   * 🔴 5 ธ.ค. 2569 เจ้าของ QA ทั้งระบบ Choice "ใช้สีหน้าหลักทั้งระบบ" — ชุด SO Recruit (`SO_RECRUIT_V5_THEME`)
   * พื้นขาวนวล · หมึกเทาถ่าน · เบอร์กันดีอมไวน์ #90274a · ใช้กับทั้งแอป (ในฐานเป็นค่าเก่า → กด รีเซ็ตค่าเริ่มต้น + เผยแพร่ให้ทุกคน)
   */
  primaryHsl: '340 57% 36%',
  backgroundHsl: '60 9% 96%',
  foregroundHsl: '204 15% 16%',
  cardHsl: '0 0% 100%',
  pageBackgroundMode: 'solid',
  gradientFromHsl: '60 9% 97%',
  gradientToHsl: '40 8% 94%',
};

export function loadBranding(): BrandingConfig {
  if (typeof window === 'undefined') return DEFAULT_BRANDING;
  try {
    let raw = localStorage.getItem(KEY);
    if (!raw) raw = localStorage.getItem(LEGACY_BRANDING_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const p = JSON.parse(raw) as Partial<BrandingConfig>;
    const merged = { ...DEFAULT_BRANDING, ...p };
    if (merged.appName === 'JARVIS' || merged.appName === 'Lovable App') {
      merged.appName = DEFAULT_BRANDING.appName;
    }
    if (!merged.logoDataUrl || !String(merged.logoDataUrl).trim()) {
      merged.logoDataUrl = DEFAULT_LOGO_PATH;
    }
    return merged;
  } catch {
    return DEFAULT_BRANDING;
  }
}

export function saveBranding(c: BrandingConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
    localStorage.removeItem(LEGACY_BRANDING_KEY);
  } catch {
    /* quota */
  }
}

/** #rrggbb → "H S% L%" */
export function hexToHslComponents(hex: string): string {
  const h = hex.replace(/^#/, '');
  if (h.length !== 6) return DEFAULT_BRANDING.primaryHsl;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let hue = 0;
  const l = (max + min) / 2;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        hue = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        hue = ((b - r) / d + 2) / 6;
        break;
      default:
        hue = ((r - g) / d + 4) / 6;
    }
  }

  const H = Math.round(hue * 360);
  const S = Math.round(s * 100);
  const L = Math.round(l * 100);
  return `${H} ${S}% ${L}%`;
}

export function hslComponentsToHex(hsl: string): string {
  const parts = hsl.trim().split(/\s+/);
  if (parts.length < 3) return '#c41e3a';
  const h = Number(parts[0]) / 360;
  const s = Number(parts[1].replace('%', '')) / 100;
  const l = Number(parts[2].replace('%', '')) / 100;
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) return '#c41e3a';

  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function faviconHrefForBranding(logoDataUrl: string | null): string {
  const logo = (logoDataUrl || DEFAULT_LOGO_PATH).trim() || DEFAULT_LOGO_PATH;
  if (logo === DEFAULT_LOGO_PATH) return DEFAULT_FAVICON_PATH;
  return logo;
}

/**
 * ═══ ชื่อแท็บเบราว์เซอร์ = "หน้า · ชื่อระบบ" (QA 5 ต.ค. 2569: ทุกหน้าเป็น "So Recruit" เปิดหลายแท็บแยกไม่ออก) ═══
 * หน้าเรียก `setPageTitle('ติดตามคนเริ่มงาน')` · แบรนด์โหลดทีหลังก็ไม่ทับ เพราะประกอบจากตัวแปรชุดเดียวกัน
 */
let currentPageTitle: string | null = null;
let currentAppName: string = DEFAULT_BRANDING.appName;

function composeDocumentTitle(): string {
  return currentPageTitle ? `${currentPageTitle} · ${currentAppName}` : currentAppName;
}

export function setPageTitle(label: string | null): void {
  currentPageTitle = label?.trim() || null;
  if (typeof document !== 'undefined') document.title = composeDocumentTitle();
}

export function applyBrandingToDocument(c: BrandingConfig): void {
  if (typeof document === 'undefined') return;
  const name = (c.appName || DEFAULT_BRANDING.appName).trim() || DEFAULT_BRANDING.appName;
  currentAppName = name;
  document.title = composeDocumentTitle();

  const faviconHref = faviconHrefForBranding(c.logoDataUrl);
  const appleIconHref = (c.logoDataUrl || DEFAULT_LOGO_PATH).trim() || DEFAULT_LOGO_PATH;
  let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!iconLink) {
    iconLink = document.createElement('link');
    iconLink.rel = 'icon';
    document.head.appendChild(iconLink);
  }
  iconLink.href = faviconHref;
  iconLink.type = faviconHref.startsWith('data:') ? 'image/png' : faviconHref.endsWith('.png') ? 'image/png' : 'image/x-icon';

  let appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (!appleLink) {
    appleLink = document.createElement('link');
    appleLink.rel = 'apple-touch-icon';
    document.head.appendChild(appleLink);
  }
  appleLink.href = appleIconHref;

  const root = document.documentElement;

  // --primary / --ring / --sidebar-primary (+ ตัวหนังสือบนสีหลัก) ตั้งตามธีมที่ `applyBrandPrimaryVars` (เรียกจาก applyBrandSurfaceVars)
  /**
   * 🔴 **`--accent` ไม่ใช่สีแบรนด์ — ห้ามทับด้วยสีแบรนด์อีก** (5 ก.ย. 2569)
   * ใน shadcn `--accent` คือ **พื้นอ่อนตอนเอาเมาส์ชี้** (เมนู · รายการ · แถวที่เลือกอยู่)
   * ของเดิมตั้งเป็นสีแบรนด์เต็ม ๆ ⇒ ชี้เมนูทีเป็นแถบสีทึบทั้งแถบ และแถวที่เลือกในคิวงาน
   * กลายเป็นบล็อกสีทั้งก้อน (เห็นชัดบนจอจริงหลังเปลี่ยนแบรนด์เป็นเบอร์กันดี)
   * ⇒ ปล่อยให้ `--accent` มาจากธีมใน `src/index.css` (กรมท่าจาง ๆ) ตามที่ shadcn ตั้งใจ
   * สีแบรนด์ยังคุม `--primary` / `--ring` / `--sidebar-primary` เหมือนเดิม
   */
  root.style.removeProperty('--accent');
  root.style.removeProperty('--accent-foreground');

  const pp = c.primaryHsl.trim().split(/\s+/);
  const ph = pp[0] ?? '0';
  const ps = pp[1] ?? '72%';
  const plRaw = pp[2] ?? '50%';
  const lNum = parseInt(plRaw.replace('%', ''), 10);
  const darkerL = Math.max(0, lNum - 10);
  root.style.setProperty(
    '--gradient-primary',
    `linear-gradient(135deg, hsl(${c.primaryHsl}), hsl(${ph} ${ps} ${darkerL}%))`,
  );

  applyBrandSurfaceVars(c);
}

/** ตัวแปรพื้นผิวที่ธีมมืดต้องเป็นคนกำหนดเอง — เขียนทับได้เฉพาะตอนธีมสว่าง */
const SURFACE_VARS = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--gradient-card',
  '--gradient-hero',
] as const;

/** ค่าแบรนด์ล่าสุดที่ใช้อยู่ — เก็บไว้เพื่อ sync ใหม่ตอนสลับธีมโดยไม่ต้องให้คนเรียกส่งมาอีก */
let lastBrandingConfig: BrandingConfig | null = null;

function isDarkTheme(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

/**
 * สีพื้นผิวของแบรนด์ — เขียนเป็น inline style บน <html> ซึ่ง "ชนะ" กฎ .dark ใน index.css เสมอ
 *
 * ก่อนหน้านี้เขียนทับทุกครั้งไม่ดูธีม ผลคือโหมดมืดยังได้หมึกเข้มของธีมสว่าง (--foreground)
 * ตัวหนังสือจึงจมหายบนพื้นเข้ม (ช่องกรองทุกหน้าอ่านไม่ออก) — ตอนนี้ถ้าอยู่โหมดมืด
 * จะถอด inline ออกให้ .dark ทำงานตามปกติ · สีแบรนด์ที่เป็นตัวตน (primary/accent/ring)
 * ยังคุมทั้งสองธีมเหมือนเดิม
 */
export function applyBrandSurfaceVars(c: BrandingConfig): void {
  if (typeof document === 'undefined') return;
  lastBrandingConfig = c;
  const root = document.documentElement;
  applyBrandPrimaryVars(root, c.primaryHsl);

  if (isDarkTheme()) {
    for (const v of SURFACE_VARS) root.style.removeProperty(v);
    root.removeAttribute('data-page-bg');
    return;
  }

  root.style.setProperty('--background', c.backgroundHsl);
  root.style.setProperty('--foreground', c.foregroundHsl);
  root.style.setProperty('--card', c.cardHsl);
  root.style.setProperty('--card-foreground', c.foregroundHsl);
  root.style.setProperty('--popover', c.cardHsl);
  root.style.setProperty('--popover-foreground', c.foregroundHsl);

  root.style.setProperty('--gradient-card', `linear-gradient(145deg, hsl(${c.cardHsl}), hsl(${c.backgroundHsl}))`);

  if (c.pageBackgroundMode === 'gradient') {
    root.setAttribute('data-page-bg', 'gradient');
    root.style.setProperty(
      '--gradient-hero',
      `linear-gradient(135deg, hsl(${c.gradientFromHsl}), hsl(${c.gradientToHsl}))`,
    );
  } else {
    root.removeAttribute('data-page-bg');
    root.style.setProperty(
      '--gradient-hero',
      `linear-gradient(135deg, hsl(${c.backgroundHsl}), hsl(${c.backgroundHsl}))`,
    );
  }
}

/** ตัวแปรสีแบรนด์ที่ต้องเปลี่ยนตามธีม */
const PRIMARY_VARS = ['--primary', '--ring', '--sidebar-primary', '--sidebar-ring'] as const;
const PRIMARY_FOREGROUND_VARS = ['--primary-foreground', '--sidebar-primary-foreground'] as const;

/**
 * สีแบรนด์ (--primary ฯลฯ) ของธีมที่เปิดอยู่ — `null` = ใช้ค่าของธีมใน index.css (ถอด inline)
 *
 * 🔴 QA 5 ต.ค. 2569: เดิมเขียนค่าธีมสว่าง (353 50% 37%) ทับทั้งสองธีม ⇒ โหมดมืดตัวหนังสือ `text-primary`
 * บนพื้นเข้ม contrast 2.34:1 · ตอนนี้ธีมมืด + สีแบรนด์ตั้งต้น = ใช้ค่าธีมมืดของ index.css (ชุด KNOWA ชมพูแดง #ff4863 · 16 พ.ย. 2569)
 * · สีแบรนด์ที่ตั้งเองในโหมดมืด = โทนเดิม ความสว่าง 64% (เจ้าของ Choice 5 ต.ค. 2569)
 */
export function brandPrimaryForTheme(primaryHsl: string, dark: boolean): string | null {
  if (!dark) return primaryHsl;
  if (primaryHsl.trim() === DEFAULT_BRANDING.primaryHsl) return null;
  const [h = '0', sat = '50%'] = primaryHsl.trim().split(/\s+/);
  // สีแบรนด์ที่ตั้งเอง: โทนเดิม ความสว่างเท่าค่าโหมดมืดตั้งต้น (64%) — ตัวหนังสือกรมท่าบนปุ่มยังอ่านชัด
  return `${h} ${sat} 64%`;
}

function applyBrandPrimaryVars(root: HTMLElement, primaryHsl: string): void {
  const dark = isDarkTheme();
  const v = brandPrimaryForTheme(primaryHsl, dark);
  for (const name of PRIMARY_VARS) {
    if (v) root.style.setProperty(name, v);
    else root.style.removeProperty(name);
  }
  // ตัวหนังสือบนสีหลัก: ธีมสว่าง = ขาว · ธีมมืด = ค่าของ index.css (กรมท่าเข้ม)
  for (const name of PRIMARY_FOREGROUND_VARS) {
    if (dark) root.style.removeProperty(name);
    else root.style.setProperty(name, '0 0% 100%');
  }
}

/** เรียกหลังสลับธีม (src/lib/theme.ts) — ธีมเปลี่ยนแล้วต้องคำนวณพื้นผิวใหม่ */
export function resyncBrandingForTheme(): void {
  if (lastBrandingConfig) applyBrandSurfaceVars(lastBrandingConfig);
}

/**
 * พื้นหลังแบบ gradient สำหรับ wrapper หลัก (AppLayout / Login)
 * โหมดมืดไม่ใช้ gradient ของแบรนด์ (เป็นสีอ่อน) — ปล่อยให้พื้นของธีมมืดทำงาน
 */
export function getAppShellBackgroundStyle(c: BrandingConfig): CSSProperties | undefined {
  if (c.pageBackgroundMode !== 'gradient' || isDarkTheme()) return undefined;
  return {
    background: `linear-gradient(135deg, hsl(${c.gradientFromHsl}), hsl(${c.gradientToHsl}))`,
    minHeight: '100vh',
  };
}

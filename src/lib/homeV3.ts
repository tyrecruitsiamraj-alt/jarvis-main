/**
 * ═══ สวิตช์โฉมหน้าหลัก — ชั้นคู่ขนานตามกติกาโปรเจกต์ ═══
 *
 * - (ไม่ส่ง) = **โฉมเดโม 5 แท็บ** (`HomeOverviewPage layout="v6"`) — **ค่าตั้งต้นตั้งแต่ 9 ธ.ค. 2569** (เจ้าของ "หน้าหลักใหม่ใช้เลย")
 *   เดิม 10 พ.ย.–9 ธ.ค. 2569 = โฉม Codex (v5) — ยังเรียกได้ที่ `?home=v5` เป็นทางถอย
 * - `?home=overview` = หน้าหลักสรุปหน้าเดียวโฉมก่อนหน้า (28 ต.ค. 2569) — ทางถอย พิมพ์เองเท่านั้น · **ไม่จำ**
 * - `?home=exec` = หน้าหลักผู้บริหารแบบแท็บ (24–25 ต.ค. 2569 · `src/pages/HomeExecPage.tsx`) — ทางถอย พิมพ์เองเท่านั้น · **ไม่จำ**
 * - `?home=new` = หน้าแท็บ "ระบบไปกี่ %" (30 ก.ย. 2569 · `src/pages/HomeAiSharePage.tsx`) — ทางถอย พิมพ์เองเท่านั้น · **ไม่จำ**
 *   (25 ต.ค. 2569 รวมเข้าหน้าผู้บริหารแล้ว · เครื่องที่เคยกดปุ่ม "แบบแท็บเดิม" ต้องกลับมาหน้าเดียวกับทุกคน)
 * - `?home=classic` = หน้าเดิม (deck · บอร์ด 4 ทีม · KPI) — โค้ดยังอยู่ครบเป็นทางถอย
 * - `?home=v3` = โฉม 3 ก้อน (29 ก.ย. 2569 · แผน `docs/plan-home-v3-2569-09-29.md`)
 * - `?home=v5` = โฉม Codex — ทางถอย พิมพ์เองเท่านั้น · **ไม่จำ** (ค่าตั้งต้น 10 พ.ย.–9 ธ.ค. 2569)
 * - `?home=v6` = โฉมเดโม 5 แท็บ (8 ธ.ค. 2569) — เท่ากับค่าตั้งต้น
 * - `?home=online` = หน้าทีม Online ตามภาพต้นแบบของเจ้าของ (29 ก.ย. 2569 · แผน `docs/plan-team-online-2569-09-29.md`)
 * จำเลือกไว้ในเครื่อง (`jarvis.home.v3` — ค่า `1` เดิม = v3)
 *
 * 🔴 **ค่าตั้งต้น = หน้าหลักใหม่** (เปลี่ยนจากหน้าเดิม 30 ก.ย. 2569) — คนที่ไม่เคยกดสวิตช์เห็นหน้าใหม่
 *    หน้าเดิมยังเรียกได้ที่ `?home=classic` และโค้ดยังอยู่ครบ เป็นทางถอย (กติกา safe implementation)
 */
import * as React from 'react';

export const HOME_V3_KEY = 'jarvis.home.v3';

export type HomeVariant = 'overview' | 'exec' | 'new' | 'classic' | 'v3' | 'online' | 'v5' | 'v6';

const isVariant = (v: unknown): v is HomeVariant =>
  v === 'overview' || v === 'exec' || v === 'new' || v === 'classic' || v === 'v3' || v === 'online' || v === 'v5' || v === 'v6';

function paramMode(): HomeVariant | null {
  try {
    const v = new URLSearchParams(window.location.search).get('home');
    return isVariant(v) ? v : null;
  } catch {
    return null;
  }
}

export function homeVariant(): HomeVariant {
  if (typeof window === 'undefined') return 'v6';
  const forced = paramMode();
  try {
    // 'overview' = ค่าตั้งต้น · exec/new = ทางถอยพิมพ์เอง ⇒ ล้างค่าจำ · โฉมอื่นเก็บชื่อไว้ (v3 เก็บ '1' เดิมเพื่อความเข้ากันได้)
    if (forced === 'overview' || forced === 'exec' || forced === 'new' || forced === 'v5' || forced === 'v6') window.localStorage.removeItem(HOME_V3_KEY);
    else if (forced) window.localStorage.setItem(HOME_V3_KEY, forced === 'v3' ? '1' : forced);
  } catch {
    /* ปิด storage ก็ปล่อยผ่าน — URL ยังสั่งได้ต่อรอบ */
  }
  if (forced) return forced;
  try {
    const v = window.localStorage.getItem(HOME_V3_KEY);
    // 'new' ที่จำไว้จากปุ่มเดิม = ไม่ใช้แล้ว (หน้าแท็บรวมเข้าหน้าผู้บริหาร 25 ต.ค. 2569)
    return v === '1' || v === 'v3' ? 'v3' : v === 'online' ? 'online' : v === 'classic' ? 'classic' : 'v6';
  } catch {
    // อ่าน storage ไม่ได้ = ค่าตั้งต้น (โฉมเดโม 5 แท็บ)
    return 'v6';
  }
}

export function isHomeV3(): boolean {
  return homeVariant() === 'v3';
}

/** อ่านครั้งเดียวต่อการเปิดหน้า — กันหน้าสลับกลางทาง */
export function useHomeVariant(): HomeVariant {
  return React.useMemo(() => homeVariant(), []);
}

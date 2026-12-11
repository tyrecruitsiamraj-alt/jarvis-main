/**
 * BU ที่กล่องลอยแต่ละกล่องมีลิงก์ (เห็นเฉพาะ BU ของบัญชี — API กรองให้) · ใช้ตัดสิน BU ของใบที่เพิ่ม/นำเข้าเข้ากล่อง (11 ธ.ค. 2569)
 * ⇒ ป๊อปรู้ล่วงหน้าว่าต้องให้เลือก BU ไหม (ตัวเดียว = ใช้เลย) — ไม่รอให้กดบันทึกแล้วค่อยบอก
 */
import { useEffect, useState } from 'react';
import { fetchRecruitPostings } from '@/lib/recruitPostingsApi';

export function useStandaloneBoxBus(enabled: boolean): { byKind: Record<string, string[]>; loaded: boolean } {
  const [byKind, setByKind] = useState<Record<string, string[]>>({});
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoaded(false);
    fetchRecruitPostings({ standaloneOnly: true, slim: true })
      .then((ps) => {
        if (cancelled) return;
        const out: Record<string, string[]> = {};
        for (const p of ps) {
          const bu = p.departmentCode?.trim().toUpperCase();
          if (!p.standaloneKind || !bu) continue;
          const arr = (out[p.standaloneKind] ??= []);
          if (!arr.includes(bu)) arr.push(bu);
        }
        setByKind(out);
      })
      .catch(() => {
        if (!cancelled) setByKind({});
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return { byKind, loaded };
}

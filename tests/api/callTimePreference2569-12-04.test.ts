// @vitest-environment node
/**
 * ═══ ผู้สมัครเลือกช่วงที่สะดวกให้โทร → AI โทรในช่วงนั้น (เจ้าของ 4 ธ.ค. 2569) ═══
 * "เวลาที่สะดวกให้ติดต่อกลับก็ให้เขาเลือกมาเลยสิ่ จะไปพิมพ์ในหมายเหตุทำไม แล้วเราก็ตั้งเวลาไว้แล้วค่อยส่งให้ Lumos โทร"
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { callAtForPreference, callTimeLabel, isCallTimePreference } from '../../src/lib/callTimePreference';
import { applyExtraLines } from '../../src/lib/applyForms';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const bkk = (s: string) => new Date(`${s}+07:00`);

describe('เวลาเริ่มโทรตามช่วงที่เลือก (เวลากรุงเทพ)', () => {
  it('อยู่ในช่วงแล้ว = โทรตามปกติ (null)', () => {
    expect(callAtForPreference('morning', bkk('2026-12-04T10:30:00'))).toBeNull();
    expect(callAtForPreference('evening', bkk('2026-12-04T18:59:00'))).toBeNull();
  });
  it('ยังไม่ถึงช่วง = ต้นช่วงของวันนี้', () => {
    expect(callAtForPreference('afternoon', bkk('2026-12-04T08:00:00'))!.toISOString()).toBe(bkk('2026-12-04T12:00:00').toISOString());
    // 08:00–20:00 (เจ้าของ 4 ธ.ค. 2569): เย็นถึง 20:00 · เช้าเริ่ม 08:00
    expect(callAtForPreference('evening', bkk('2026-12-04T19:30:00'))).toBeNull();
    expect(callAtForPreference('morning', bkk('2026-12-04T07:00:00'))!.toISOString()).toBe(bkk('2026-12-04T08:00:00').toISOString());
    expect(callAtForPreference('evening', bkk('2026-12-04T12:00:00'))!.toISOString()).toBe(bkk('2026-12-04T16:00:00').toISOString());
  });
  it('เลยช่วงแล้ว (รวมกรอกตอนดึก) = ต้นช่วงของวันพรุ่งนี้', () => {
    expect(callAtForPreference('morning', bkk('2026-12-04T15:00:00'))!.toISOString()).toBe(bkk('2026-12-05T08:00:00').toISOString());
    expect(callAtForPreference('evening', bkk('2026-12-04T22:30:00'))!.toISOString()).toBe(bkk('2026-12-05T16:00:00').toISOString());
  });
  it('ได้ทุกช่วง / ไม่เลือก / ค่าแปลก = โทรตามปกติ', () => {
    expect(callAtForPreference('any', bkk('2026-12-04T22:00:00'))).toBeNull();
    expect(callAtForPreference(null)).toBeNull();
    expect(callAtForPreference('midnight')).toBeNull();
    expect(isCallTimePreference('midnight')).toBe(false);
  });
  it('ป๊อปผู้สมัครโชว์ "สะดวกให้โทร"', () => {
    expect(callTimeLabel('morning')).toBe('เช้า (08:00–12:00)');
    expect(applyExtraLines({ callTime: 'evening' })).toEqual([{ label: 'สะดวกให้โทร', value: 'เย็น (16:00–20:00)' }]);
  });
});

describe('ต่อสาย', () => {
  it('ฟอร์มสมัคร: เลือกช่วง (ไม่บังคับ) ส่ง call_time · หมายเหตุไม่ชวนพิมพ์เวลาแล้ว', () => {
    const f = read('src/components/jobs/PublicApplyDialog.tsx');
    expect(f).toContain('<Field label="สะดวกให้โทรช่วงไหน">');
    expect(f).toContain('call_time: callTime || null,');
    expect(f).not.toContain('เวลาที่สะดวกให้ติดต่อ');
  });
  it('server เก็บกับใบ · ส่งอัตโนมัติ (กรอกเอง + ตัวส่งซ้ำ) นัดเวลาตามช่วง · คนกดส่งเองไม่เลื่อน', () => {
    expect(read('api/_handlers/public/apply.ts')).toContain("jsonb_build_object('callTime', $2::text)");
    expect(read('api/_handlers/public/apply.ts')).toContain('{ autoPush: true, respectCallTime: true }');
    const retry = read('api/_lib/applicationDispatchRetry.ts');
    expect(retry.match(/respectCallTime: true/g)?.length).toBe(2);
    const d = read('api/_lib/lumosDispatch.ts');
    expect(d).toContain("scheduledFor: callAt.get(app.id) ?? null");
    expect(d).toContain('const base = itemNextAttempt ? new Date(itemNextAttempt) : new Date();');
  });
});

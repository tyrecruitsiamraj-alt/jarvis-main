import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AI_CALLS_PER_HOUR,
  bangkokAt,
  mergePaceSummaries,
  paceLine,
  paceSlot,
  paceSummary,
  todayCapacity,
  type AiCallPace,
} from '../../src/lib/aiCallPacing';
import { summarizeCallChoice } from '../../src/lib/callChoiceSummary';
import { DEFAULT_CALL_FOLLOWUP_POLICY, policyForQueueRef, shiftOutOfQuietHours } from '../../src/lib/callFollowupPolicy';
import { isQuietAt } from '../../src/lib/lumosPushRetryPolicy';

/**
 * กดส่ง AI เป็นก้อน → คิดเวลาโทรเสร็จ · ส่วนที่เลย 19:00 เลื่อนไปโทรวันรุ่งขึ้น 09:00 · ห้ามโทรผู้สมัครหลัง 19:00 (เจ้าของ 9 ธ.ค. 2569)
 * ที่มา: 8 ธ.ค. 2569 กด 519 ใบช่วง 15:48–16:08 · 19:10 ค้าง 244 สาย โทรต่อถึง 20:08
 */
const bkk = (s: string) => new Date(`${s}+07:00`);
const pace = (now: string, backlogToday = 0, backlogNext = 0, startAt?: string): AiCallPace => ({
  now: bkk(now),
  startAt: bkk(startAt ?? now),
  backlogToday,
  backlogNext,
});
const iso = (s: string) => bkk(s).toISOString();

describe('bangkokAt — เวลาไทยไม่พึ่งเครื่อง', () => {
  it('19:00 ของวันเดียวกัน · 09:00 วันถัดไปข้ามเดือน', () => {
    expect(bangkokAt(bkk('2026-12-08T15:48:00'), 19).toISOString()).toBe(iso('2026-12-08T19:00:00'));
    expect(bangkokAt(bkk('2026-11-30T23:30:00'), 9, 1).toISOString()).toBe(iso('2026-12-01T09:00:00'));
    // หลังเที่ยงคืนเวลาไทย แต่ UTC ยังเป็นวันก่อน
    expect(bangkokAt(bkk('2026-12-09T03:00:00'), 19).toISOString()).toBe(iso('2026-12-09T19:00:00'));
  });
});

describe('วันนี้รับได้อีกกี่สาย (200 สาย/ชม. ถึง 19:00)', () => {
  it('16:00 มีค้าง 300 สาย → รับได้อีก 300', () => {
    expect(AI_CALLS_PER_HOUR).toBe(200);
    expect(todayCapacity(pace('2026-12-08T16:00:00', 300))).toBe(300);
  });
  it('18:59 → เหลือ 3 สาย · ค้างเกินแล้ว = 0 ไม่ติดลบ', () => {
    expect(todayCapacity(pace('2026-12-08T18:59:00'))).toBe(3);
    expect(todayCapacity(pace('2026-12-08T18:00:00', 500))).toBe(0);
  });
  it('เริ่มหลัง 19:00 (นโยบายเปลี่ยน) = 0', () => {
    expect(todayCapacity(pace('2026-12-08T19:30:00'))).toBe(0);
  });
});

describe('ช่องเวลาของแต่ละสาย — ตามลำดับที่กด', () => {
  const p = pace('2026-12-08T16:00:00', 300);
  it('ส่วนของวันนี้โทรทันที (null)', () => {
    expect(paceSlot(0, p)).toBeNull();
    expect(paceSlot(299, p)).toBeNull();
  });
  it('สายที่ 301 เลื่อนไปพรุ่งนี้ 09:00 · ชั่วโมงละ 200 สาย', () => {
    expect(paceSlot(300, p)?.toISOString()).toBe(iso('2026-12-09T09:00:00'));
    expect(paceSlot(499, p)?.toISOString()).toBe(iso('2026-12-09T09:00:00'));
    expect(paceSlot(500, p)?.toISOString()).toBe(iso('2026-12-09T10:00:00'));
  });
  it('มีคนเลื่อนไปพรุ่งนี้ไว้แล้ว 150 → ก้อนนี้ต่อท้าย', () => {
    const q = pace('2026-12-08T16:00:00', 300, 150);
    expect(paceSlot(300, q)?.toISOString()).toBe(iso('2026-12-09T09:00:00'));
    expect(paceSlot(350, q)?.toISOString()).toBe(iso('2026-12-09T10:00:00'));
  });
  it('พรุ่งนี้เต็ม 2,000 สาย (09:00–19:00) → ต่อวันถัดไป ไม่ล้นเลย 19:00', () => {
    const q = pace('2026-12-08T18:59:00', 0, 1990);
    // วันนี้ได้ 3 สาย · สายที่ 4 คือลำดับ 1990 ของวันพรุ่งนี้ = 18:00
    expect(paceSlot(3, q)?.toISOString()).toBe(iso('2026-12-09T18:00:00'));
    expect(paceSlot(13, q)?.toISOString()).toBe(iso('2026-12-10T09:00:00'));
  });
  it('กดตอนห้ามโทร (เริ่มได้ 08:00) → สายของวันนั้นรอ 08:00 ไม่ใช่ทันที', () => {
    const q = pace('2026-12-08T22:00:00', 0, 0, '2026-12-09T08:00:00');
    expect(paceSlot(0, q)?.toISOString()).toBe(iso('2026-12-09T08:00:00'));
    // 08:00–19:00 = 2,200 สาย · ส่วนเกินไปวันที่ 10 09:00
    expect(paceSlot(2200, q)?.toISOString()).toBe(iso('2026-12-10T09:00:00'));
  });
});

describe('สรุปบนจอ', () => {
  it('เหตุการณ์ 8 ธ.ค.: 16:00 ค้าง 300 กดอีก 519 → วันนี้ 300 เสร็จ 19:00 · อีก 219 คนพรุ่งนี้ 09:00', () => {
    const now = bkk('2026-12-08T16:00:00');
    const s = paceSummary(519, pace('2026-12-08T16:00:00', 300));
    expect(s).toEqual({ today: 300, finishAt: iso('2026-12-08T19:00:00'), deferred: 219, deferredAt: iso('2026-12-09T09:00:00') });
    expect(paceLine(s, now)).toBe('AI โทรเสร็จราว 19:00 · อีก 219 คนเลื่อนไปโทรพรุ่งนี้ 09:00');
  });
  it('ก้อนเล็กตอนเช้า → บอกแค่เวลาโทรเสร็จ', () => {
    const now = bkk('2026-12-09T10:00:00');
    const s = paceSummary(100, pace('2026-12-09T10:00:00', 20));
    expect(s.deferred).toBe(0);
    expect(paceLine(s, now)).toBe('AI โทรเสร็จราว 10:36');
  });
  it('ทั้งก้อนเลื่อน → "ทั้ง N คน"', () => {
    const now = bkk('2026-12-08T18:30:00');
    const s = paceSummary(40, pace('2026-12-08T18:30:00', 200));
    expect(s.today).toBe(0);
    expect(s.finishAt).toBeNull();
    expect(paceLine(s, now)).toBe('ทั้ง 40 คนเลื่อนไปโทรพรุ่งนี้ 09:00');
  });
  it('กดตอนกลางคืน → "พรุ่งนี้ 08:xx"', () => {
    const now = bkk('2026-12-08T21:00:00');
    const s = paceSummary(20, pace('2026-12-08T21:00:00', 0, 0, '2026-12-09T08:00:00'));
    expect(paceLine(s, now)).toBe('AI โทรเสร็จราว พรุ่งนี้ 08:06');
  });
  it('หลายใบขอในครั้งเดียว → เสร็จช้าสุด · เลื่อนรวม', () => {
    const a = { today: 10, finishAt: iso('2026-12-08T17:00:00'), deferred: 0, deferredAt: null };
    const b = { today: 5, finishAt: iso('2026-12-08T18:50:00'), deferred: 30, deferredAt: iso('2026-12-09T09:00:00') };
    expect(mergePaceSummaries([a, null, b])).toEqual({
      today: 15,
      finishAt: iso('2026-12-08T18:50:00'),
      deferred: 30,
      deferredAt: iso('2026-12-09T09:00:00'),
    });
    expect(mergePaceSummaries([null, undefined])).toBeNull();
  });
  it('ข้อความหลังกด "ส่งให้ AI" มีบรรทัดเวลาโทรเสร็จ', () => {
    const now = bkk('2026-12-08T16:00:00');
    const text = summarizeCallChoice(
      {
        choice: 'ai',
        done: 519,
        skipped: [],
        pace: { today: 300, finishAt: iso('2026-12-08T19:00:00'), deferred: 219, deferredAt: iso('2026-12-09T09:00:00') },
      },
      now,
    );
    expect(text.split('\n')).toEqual([
      expect.stringContaining('519 คน'),
      'AI โทรเสร็จราว 19:00 · อีก 219 คนเลื่อนไปโทรพรุ่งนี้ 09:00',
    ]);
    // เก็บไปโทรเองไม่มีบรรทัดนี้
    expect(summarizeCallChoice({ choice: 'manual', done: 2, skipped: [] }, now)).not.toContain('โทรเสร็จ');
  });
});

describe('ห้ามโทรผู้สมัครหลัง 19:00 · สายติดตามคงเดิม', () => {
  it('ค่าเริ่มในโค้ด 19:00–08:00', () => {
    expect(DEFAULT_CALL_FOLLOWUP_POLICY.quietFromHour).toBe(19);
    expect(DEFAULT_CALL_FOLLOWUP_POLICY.quietToHour).toBe(8);
    expect(shiftOutOfQuietHours(bkk('2026-12-08T19:05:00'), DEFAULT_CALL_FOLLOWUP_POLICY).toISOString()).toBe(
      iso('2026-12-09T08:00:00'),
    );
    expect(isQuietAt(bkk('2026-12-08T18:59:00'), DEFAULT_CALL_FOLLOWUP_POLICY)).toBe(false);
    expect(isQuietAt(bkk('2026-12-08T19:00:00'), DEFAULT_CALL_FOLLOWUP_POLICY)).toBe(true);
  });
  it('สายติดตาม (follow) ไม่ติดช่วงห้ามโทร', () => {
    const p = policyForQueueRef(DEFAULT_CALL_FOLLOWUP_POLICY, 'follow');
    expect(isQuietAt(bkk('2026-12-08T19:30:00'), p)).toBe(false);
    expect(isQuietAt(bkk('2026-12-08T19:30:00'), policyForQueueRef(DEFAULT_CALL_FOLLOWUP_POLICY, 'siamraj-sql:OPL6912001'))).toBe(true);
  });
  it('migration 210 ตั้งค่าในฐานช่องเดียว', () => {
    const sql = readFileSync('migrations/210_call_quiet_from_19.sql', 'utf8');
    expect(sql).toMatch(/'\{"quietFromHour": 19\}'::jsonb/);
    expect(sql).toMatch(/where id = 'default'/);
    expect(sql).not.toMatch(/quietToHour"/);
  });
});

describe('ต่อสายจริง (อ่านซอร์ส)', () => {
  const dispatch = readFileSync('api/_lib/lumosDispatch.ts', 'utf8');
  const choice = readFileSync('api/_handlers/application-call-choice.ts', 'utf8');
  it('ปุ่มส่งให้ AI ส่งทั้งใบขอและทักทายแบบคิดเวลา', () => {
    expect(choice).toMatch(/enqueueLumosInterviewForApplications\(jobId, apps, \{[^}]*pace: true/);
    expect(choice).toMatch(/enqueueLumosGreetingForApplications\(greet, \{[^}]*pace: true/);
    expect(choice).toMatch(/pace: mergePaceSummaries\(paces\)/);
  });
  it('ตัวเข้าคิวใช้ช่องเวลาเฉพาะสายสัมภาษณ์ที่ไม่ใช่งานติดตาม และไม่ทับเวลาที่ผู้สมัครเลือก', () => {
    expect(dispatch).toMatch(/insertOpts\?\.pace && channel === 'interview' && jobRef !== 'follow'/);
    expect(dispatch).toMatch(/pace && !item\.scheduledFor \? paceSlot\(paced, pace\)/);
  });
  it('ตัวส่งอัตโนมัติไม่ใช้ (คนกดเองเท่านั้น)', () => {
    const autoCalls = dispatch.match(/pace: true/g) ?? [];
    expect(autoCalls).toHaveLength(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  LUMOS_PUSH_RETRY_DEFAULTS as CFG,
  decideLumosPushRetry,
  isQuietAt,
  readLumosPushRetryConfig,
  retryScheduledAt,
} from './lumosPushRetryPolicy';
import { DEFAULT_CALL_FOLLOWUP_POLICY as POLICY } from './callFollowupPolicy';

/** เวลาไทย → Date (ไทยไม่มีเวลาออมแสง) */
const bkk = (s: string) => new Date(`${s}+07:00`);

// ช่วงห้ามโทรผู้สมัครเริ่ม 19:00 (เดิม 20:00 · เจ้าของ 9 ธ.ค. 2569 · migration 210)
describe('ช่วงห้ามโทร (นโยบายกลาง 19:00–08:00)', () => {
  it('19:00–07:59 ห้าม · 08:00–18:59 ได้', () => {
    expect(isQuietAt(bkk('2026-09-28T19:00:00'), POLICY)).toBe(true);
    expect(isQuietAt(bkk('2026-09-28T20:00:00'), POLICY)).toBe(true);
    expect(isQuietAt(bkk('2026-09-29T02:14:00'), POLICY)).toBe(true);
    expect(isQuietAt(bkk('2026-09-29T07:59:00'), POLICY)).toBe(true);
    expect(isQuietAt(bkk('2026-09-29T08:00:00'), POLICY)).toBe(false);
    expect(isQuietAt(bkk('2026-09-29T18:59:00'), POLICY)).toBe(false);
    expect(isQuietAt(bkk('2026-09-29T19:59:00'), POLICY)).toBe(true);
  });
});

describe('ส่งซ้ำ / รอ / เลิก', () => {
  it('ส่งไม่ถึงตอนบ่าย ⇒ ยิงซ้ำทันที นัดโทรอีก 10 นาที', () => {
    const now = bkk('2026-09-28T14:01:00');
    const d = decideLumosPushRetry(bkk('2026-09-28T14:00:00'), CFG, POLICY, now);
    expect(d).toEqual({ action: 'push', scheduledAt: bkk('2026-09-28T14:11:00') });
  });

  it('🔴 ตอนนี้อยู่ในช่วงห้ามโทร ⇒ ไม่ยิงเลย (ไม่มีสายกลางคืนจากตัวส่งซ้ำ)', () => {
    const d = decideLumosPushRetry(bkk('2026-09-28T21:00:00'), CFG, POLICY, bkk('2026-09-28T21:05:00'));
    expect(d).toEqual({ action: 'wait', reason: 'quiet_hours' });
  });

  it('ส่งไม่ถึงตอน 21:00 ⇒ ยิงตอนเช้า 08:00 นัด 08:10 (ยังไม่เกิน 24 ชม.)', () => {
    const d = decideLumosPushRetry(bkk('2026-09-28T21:00:00'), CFG, POLICY, bkk('2026-09-29T08:00:00'));
    expect(d).toEqual({ action: 'push', scheduledAt: bkk('2026-09-29T08:10:00') });
  });

  it('นัดไว้ 09:00 (เคสกู้ 3 ใบ) ⇒ คืนนี้รอ · 08:00 ยิงโดยนัด 09:00 ตรง', () => {
    const due = bkk('2026-09-29T09:00:00');
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-28T20:30:00'))).toEqual({
      action: 'wait',
      reason: 'quiet_hours',
    });
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-29T08:00:00'))).toEqual({
      action: 'push',
      scheduledAt: due,
    });
  });

  it('นัดไว้ไกลกว่าช่วงยิงล่วงหน้า ⇒ ยังไม่ยิง', () => {
    const d = decideLumosPushRetry(bkk('2026-09-29T15:00:00'), CFG, POLICY, bkk('2026-09-29T10:00:00'));
    expect(d).toEqual({ action: 'wait', reason: 'not_due_yet' });
  });

  it('🔴 เกิน 24 ชม. นับจากเวลาที่ควรโทร ⇒ เลิกส่ง AI', () => {
    const due = bkk('2026-09-27T15:00:00');
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-28T14:59:00')).action).toBe('push');
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-28T15:01:00'))).toEqual({ action: 'give_up' });
  });

  it('เลยเพดานตอนกลางคืนก็เลิกเลย ไม่ต้องรอเช้า (เลิก = ไม่มีสาย)', () => {
    const due = bkk('2026-09-27T21:00:00');
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-28T20:59:00'))).toEqual({
      action: 'wait',
      reason: 'quiet_hours',
    });
    expect(decideLumosPushRetry(due, CFG, POLICY, bkk('2026-09-28T21:01:00'))).toEqual({ action: 'give_up' });
  });
});

describe('นัดเวลาโทรของรอบส่งซ้ำ', () => {
  it('ไม่มีนัด ⇒ อีก 10 นาที · อีก 10 นาทีตกช่วงห้าม ⇒ เลื่อนไปเช้า', () => {
    expect(retryScheduledAt(null, bkk('2026-09-28T13:00:00'), POLICY)).toEqual(bkk('2026-09-28T13:10:00'));
    expect(retryScheduledAt(null, bkk('2026-09-28T19:55:00'), POLICY)).toEqual(bkk('2026-09-29T08:00:00'));
  });
});

describe('ไม่มีช่วงห้ามโทร (เจ้าของยกเลิกทั้งระบบ · migration 125)', () => {
  const NONE = { ...POLICY, quietFromHour: 0, quietToHour: 0 };
  it('กลางคืนก็ยิงเลย นัดโทรอีก 10 นาที', () => {
    expect(isQuietAt(bkk('2026-09-29T02:14:00'), NONE)).toBe(false);
    expect(decideLumosPushRetry(bkk('2026-09-29T02:14:00'), CFG, NONE, bkk('2026-09-29T02:15:00'))).toEqual({
      action: 'push',
      scheduledAt: bkk('2026-09-29T02:25:00'),
    });
  });
  it('เคสกู้ 3 ใบยังเป็น 09:00 ตามที่เจ้าของคงไว้ (ยิงล่วงหน้าไม่เกิน 60 นาที)', () => {
    const due = bkk('2026-09-29T09:00:00');
    expect(decideLumosPushRetry(due, CFG, NONE, bkk('2026-09-28T23:00:00'))).toEqual({ action: 'wait', reason: 'not_due_yet' });
    expect(decideLumosPushRetry(due, CFG, NONE, bkk('2026-09-29T08:00:00'))).toEqual({ action: 'push', scheduledAt: due });
  });
});

describe('ค่าตั้งจาก env', () => {
  it('ไม่ได้ตั้ง = ค่าเริ่มต้น (ระวัง Number("") = 0) · ปิดได้ · ตัวเลขถูกบีบเข้าขอบ', () => {
    expect(readLumosPushRetryConfig({})).toEqual(CFG);
    expect(readLumosPushRetryConfig({ LUMOS_PUSH_RETRY_ENABLED: 'false' }).enabled).toBe(false);
    expect(readLumosPushRetryConfig({ LUMOS_PUSH_RETRY_GIVE_UP_MIN: '' }).giveUpAfterMinutes).toBe(1440);
    expect(readLumosPushRetryConfig({ LUMOS_PUSH_RETRY_GIVE_UP_MIN: '5' }).giveUpAfterMinutes).toBe(60);
  });
});

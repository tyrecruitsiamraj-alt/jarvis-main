/**
 * phone-box พักบัญชี (9 ธ.ค. 2569) — คำสั่ง 7 ใบตีกลับ "Posting is paused for this account" ป๊อปยังขึ้น "ใช้ได้" ทีมกดซ้ำ 5 รอบ
 * เจ้าของเลือก "เตือนในป๊อป + แปลไทย" (ไม่กันส่ง)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHONE_BOX_PAUSED_TEXT, phoneBoxOrderVerdict, phoneBoxPausedSince, phoneBoxReasonText } from '@/lib/phoneBoxPosts';
import { soAccountChoice, soAccountStatusText, soDefaultAccount, soRejectReason } from '@/lib/soScraping';

const PAUSED = 'Posting is paused for this account';
const failedPaused = { status: 'send_failed', reason: PAUSED };

describe('แปลเหตุของ phone-box เป็นไทย', () => {
  it('พักบัญชี → คำไทย · เหตุที่ไม่รู้จักคงเดิม · ว่าง = ว่าง', () => {
    expect(phoneBoxReasonText(PAUSED)).toBe(PHONE_BOX_PAUSED_TEXT);
    expect(phoneBoxReasonText(`ไม่สำเร็จ หางานขับรถ บางนา: ${PAUSED}`)).toBe(`ไม่สำเร็จ หางานขับรถ บางนา: ${PHONE_BOX_PAUSED_TEXT}`);
    expect(phoneBoxReasonText('ถาวร: ไม่พบกลุ่มในรายชื่อของบัญชี')).toBe('ถาวร: ไม่พบกลุ่มในรายชื่อของบัญชี');
    expect(phoneBoxReasonText(null)).toBe('');
  });
  it('ใบเก่าที่เก็บเหตุอังกฤษไว้ ขึ้นไทยตอนแสดง', () => {
    const notes = `ส่ง phone-box (บัญชีทดสอบ หนึ่ง) 0/2 กลุ่ม\nไม่สำเร็จ หางาน ลาดพร้าว: ${PAUSED}\nไม่สำเร็จ หางาน รังสิต: ${PAUSED}`;
    expect(soRejectReason(notes)).not.toContain('Posting is paused');
    expect(soRejectReason(notes)).toContain(PHONE_BOX_PAUSED_TEXT);
  });
  it('ตัวตีกลับของตัวเฝ้า (สรุปเหตุ) ก็เป็นไทย', () => {
    const v = phoneBoxOrderVerdict(
      [{ post_id: null, request_id: 'jarvis-x-1', group_name: 'หางาน ลาดพร้าว', status_url: null, status: 'send_failed', reason: PAUSED, post_url: null, checked_at: null, check_error: null }],
      0,
      1,
    );
    expect(v?.status).toBe('rejected');
    expect(v?.note).toContain(PHONE_BOX_PAUSED_TEXT);
    expect(v?.note).not.toContain('Posting is paused');
  });
  it('ขาส่งเขียน notes เป็นไทยตั้งแต่ตอนบันทึก', () => {
    expect(readFileSync('api/_handlers/matching-job-postings.ts', 'utf8')).toContain('${phoneBoxReasonText(f.message)}');
  });
});

describe('พักอยู่ไหม = ใบล่าสุดของบัญชี', () => {
  const at1 = '2026-12-09T02:38:00.000Z';
  const at0 = '2026-12-09T01:50:00.000Z';
  it('ใบล่าสุดส่งไม่ผ่านทุกกลุ่มเพราะพัก = พักตั้งแต่เวลาใบนั้น', () => {
    expect(phoneBoxPausedSince([{ created_at: at1, posts: [failedPaused, failedPaused] }, { created_at: at0, posts: [failedPaused] }])).toBe(at1);
  });
  it('ใบล่าสุดมีกลุ่มที่ phone-box รับ = เปิดแล้ว', () => {
    expect(phoneBoxPausedSince([{ created_at: at1, posts: [{ status: 'awaiting_executor', reason: null }] }, { created_at: at0, posts: [failedPaused] }])).toBeNull();
  });
  it('ตกด้วยเหตุอื่น / ปนกัน = ไม่นับว่าพัก', () => {
    expect(phoneBoxPausedSince([{ created_at: at1, posts: [{ status: 'send_failed', reason: 'phone-box ตอบ 500' }] }])).toBeNull();
    expect(phoneBoxPausedSince([{ created_at: at1, posts: [failedPaused, { status: 'failed', reason: 'ถาวร: ไม่พบกลุ่มในรายชื่อของบัญชี' }] }])).toBeNull();
  });
  it('ใบที่ไม่มีผลต่อกลุ่มข้ามไป · ไม่มีใบ = ไม่พัก', () => {
    expect(phoneBoxPausedSince([{ created_at: at1, posts: [] }, { created_at: at0, posts: [failedPaused] }])).toBe(at0);
    expect(phoneBoxPausedSince([])).toBeNull();
  });
});

describe('ป๊อปเตือน ไม่ขึ้น "ใช้ได้" แต่ยังเลือกได้', () => {
  const base = { id: 'fb-1', name: 'บัญชีทดสอบ หนึ่ง', status: 'ready' as const, sessionWorkers: [], remainingToday: null, worker: null, warning: null, phoneBox: true };
  it('พักอยู่ = เหลือง + คำไทย + เวลาตีกลับล่าสุด · ชื่อในช่องเลือกบอก "พักอยู่" · กดเลือกได้', () => {
    const st = soAccountStatusText({ ...base, phoneBoxPausedAt: '2026-12-09T02:38:00.000Z' });
    expect(st.tone).toBe('warn');
    expect(st.text).toContain(PHONE_BOX_PAUSED_TEXT);
    expect(st.text).toContain('ตีกลับล่าสุด');
    expect(st.text).toContain('09:38');
    const c = soAccountChoice({ ...base, phoneBoxPausedAt: '2026-12-09T02:38:00.000Z' }, []);
    expect(c.label).toBe('บัญชีทดสอบ หนึ่ง · ส่งผ่าน phone-box · พักอยู่');
    expect(c.disabled).toBe(false);
    expect(c.tone).toBe('warn');
  });
  it('ไม่พัก = ใช้ได้ เหมือนเดิม', () => {
    expect(soAccountStatusText({ ...base, phoneBoxPausedAt: null }).text).toBe('ใช้ได้');
    expect(soAccountChoice({ ...base, phoneBoxPausedAt: null }, []).label).toBe('บัญชีทดสอบ หนึ่ง · ส่งผ่าน phone-box');
  });
  it('บัญชีที่พักไม่เป็นค่าเริ่มต้น', () => {
    const a = { recommended: true, department: 'LBD', status: 'ready' as const, phoneBoxPausedAt: '2026-12-09T02:38:00.000Z', id: 'a' };
    const b = { recommended: true, department: 'LBD', status: 'ready' as const, phoneBoxPausedAt: null, id: 'b' };
    expect(soDefaultAccount([a, b], 'LBD')?.id).toBe('b');
  });
  it('server ใส่เวลาพักให้บัญชี phone-box จากใบล่าสุด (อ่านไม่ได้ = ไม่เตือน)', () => {
    const src = readFileSync('api/_lib/soScrapingOptions.ts', 'utf8');
    expect(src).toContain('listPhoneBoxPausedAccounts().catch(() => new Map<string, string>())');
    expect(src).toContain('phoneBoxPausedAt: paused.get(route.accountId) ?? null');
  });
});

describe('ใบ phone-box ที่ยังรอผล ไม่ขึ้นว่า So Scraping กำลังโพสต์ (9 ธ.ค. 2569)', () => {
  it('แยกคำตาม sent_via', () => {
    const src = readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8');
    expect(src).toContain("(runningOrder.job_snapshot as { sent_via?: unknown } | null)?.sent_via === 'phone-box'");
    expect(src).toContain("'ส่งผ่าน phone-box แล้ว รอผลอยู่ — สั่งใหม่ได้เมื่อได้ผล'");
  });
});

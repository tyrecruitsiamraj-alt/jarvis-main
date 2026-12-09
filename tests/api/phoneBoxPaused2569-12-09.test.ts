/**
 * phone-box พักบัญชี (9 ธ.ค. 2569) — คำสั่ง 7 ใบตีกลับ "Posting is paused for this account" ป๊อปยังขึ้น "ใช้ได้" ทีมกดซ้ำ 5 รอบ
 * เช้า: เจ้าของเลือก "เตือนในป๊อป + แปลไทย" · บ่าย: phone-box ส่งสถานะพักมาเอง (GET /v1/accounts) เจ้าของ Choice "เลือกไม่ได้ + บอกเหตุ"
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PHONE_BOX_PAUSED_TEXT, phoneBoxOrderVerdict, phoneBoxReasonText } from '@/lib/phoneBoxPosts';
import { phoneBoxPausedWarning, soAccountChoice, soAccountStatusText, soDefaultAccount, soPickError, soRejectReason } from '@/lib/soScraping';
import { accountStatesOf, sendPhoneBoxPost } from '../../api/_lib/phoneBox';

const PAUSED = 'Posting is paused for this account';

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

describe('สถานะพักจาก phone-box (GET /v1/accounts)', () => {
  it('อ่าน posting_paused · paused_reason · paused_until ตาม account_id · เวลาผิดรูป = null', () => {
    const m = accountStatesOf({
      accounts: [
        { account_id: 'fb-usb-a1', account_name: 'บัญชีทดสอบ หนึ่ง', posting_paused: true, paused_reason: 'บัญชีนี้ถูกพักโพสต์', paused_until: null },
        { account_id: 'fb-usb-a2', account_name: 'บัญชีทดสอบ สอง', posting_paused: true, paused_reason: 'Facebook จำกัดการโพสต์', paused_until: '2026-12-17T16:59:59Z' },
        { account_id: 'fb-usb-a3', account_name: 'บัญชีทดสอบ สาม', posting_paused: false, paused_reason: null, paused_until: null },
        { account_id: 'fb-usb-a4', posting_paused: true, paused_reason: '', paused_until: 'ไม่ใช่เวลา' },
        { account_name: 'ไม่มีรหัส', posting_paused: true },
      ],
    });
    expect(m.size).toBe(4);
    expect(m.get('fb-usb-a1')).toEqual({ paused: true, reason: 'บัญชีนี้ถูกพักโพสต์', until: null });
    expect(m.get('fb-usb-a2')?.until).toBe('2026-12-17T16:59:59Z');
    expect(m.get('fb-usb-a3')?.paused).toBe(false);
    expect(m.get('fb-usb-a4')).toEqual({ paused: true, reason: null, until: null });
    expect(accountStatesOf(null).size).toBe(0);
  });
  it('คำเตือน = เหตุของ phone-box · ครบกำหนดพัก (เวลาไทย) หรือ "ยังไม่มีกำหนดเปิดโพสต์"', () => {
    expect(phoneBoxPausedWarning('บัญชีนี้ถูกพักโพสต์', null)).toBe('บัญชีนี้ถูกพักโพสต์ · ยังไม่มีกำหนดเปิดโพสต์');
    expect(phoneBoxPausedWarning('Facebook จำกัดการโพสต์', '2026-12-17T16:59:00Z')).toMatch(/^Facebook จำกัดการโพสต์ · ครบกำหนดพัก .*23:59/);
    // ค่าจริงจาก phone-box (Gring) — 17:00 UTC = เที่ยงคืนวันที่ 18 เวลาไทย · ครบกำหนดแล้วยังต้องปลดพักเอง ห้ามบอกว่า "เปิดโพสต์"
    const w = phoneBoxPausedWarning('บัญชีนี้ถูก Facebook จำกัดการโพสต์ หลังครบกำหนดยังต้องปลดพักใน Phone Box ก่อนโพสต์', '2026-12-17T17:00:00+00:00');
    expect(w).toBe('บัญชีนี้ถูก Facebook จำกัดการโพสต์ หลังครบกำหนดยังต้องปลดพักใน Phone Box ก่อนโพสต์ · ครบกำหนดพัก 18 ธ.ค. 00:00');
    expect(w).not.toContain('เปิดโพสต์ 18');
    expect(phoneBoxPausedWarning(null, null)).toBe(`${PHONE_BOX_PAUSED_TEXT} · ยังไม่มีกำหนดเปิดโพสต์`);
  });
});

describe('บัญชีที่พัก = เลือกไม่ได้ + บอกเหตุ (เจ้าของ Choice 9 ธ.ค. 2569)', () => {
  const base = { id: 'fb-1', name: 'บัญชีทดสอบ หนึ่ง', status: 'ready' as const, sessionWorkers: [], remainingToday: null, worker: null, warning: null, phoneBox: true };
  const paused = { ...base, status: 'paused' as const, warning: 'บัญชีนี้ถูกพักโพสต์ · ยังไม่มีกำหนดเปิดโพสต์' };
  it('พัก = ช่องเลือกกดไม่ได้ ชื่อต่อท้ายเหตุ · สีแดงพร้อมคำ', () => {
    const c = soAccountChoice(paused, []);
    expect(c.disabled).toBe(true);
    expect(c.label).toBe('บัญชีทดสอบ หนึ่ง · ส่งผ่าน phone-box · บัญชีนี้ถูกพักโพสต์ · ยังไม่มีกำหนดเปิดโพสต์');
    expect(soAccountStatusText(paused)).toEqual({ text: 'บัญชีนี้ถูกพักโพสต์ · ยังไม่มีกำหนดเปิดโพสต์', tone: 'danger' });
  });
  it('ไม่พัก = ใช้ได้ เหมือนเดิม · อ่านสถานะไม่ได้ = เหลือง ยังเลือกได้', () => {
    expect(soAccountStatusText(base).text).toBe('ใช้ได้');
    expect(soAccountChoice(base, []).label).toBe('บัญชีทดสอบ หนึ่ง · ส่งผ่าน phone-box');
    const unknown = { ...base, phoneBoxStateUnknown: true };
    expect(soAccountStatusText(unknown)).toEqual({ text: 'ใช้ได้ · อ่านสถานะพักบัญชีจาก phone-box ไม่ได้', tone: 'warn' });
    expect(soAccountChoice(unknown, []).disabled).toBe(false);
  });
  it('บัญชีที่พักไม่เป็นค่าเริ่มต้น', () => {
    const a = { recommended: true, department: 'LBD', status: 'paused' as const, id: 'a' };
    const b = { recommended: true, department: 'LBD', status: 'ready' as const, id: 'b' };
    expect(soDefaultAccount([a, b], 'LBD')?.id).toBe('b');
  });
  it('server กันด้วย: ใบที่เลือกบัญชีพักถูกปัดพร้อมเหตุ', () => {
    expect(soPickError.length).toBeGreaterThan(0);
    const src = readFileSync('src/lib/soScraping.ts', 'utf8');
    expect(src).toContain('if (!soAccountSelectable(acc.status)) return soWarningText(acc.name, acc.status, acc.warning);');
  });
  it('server อ่านสถานะจาก phone-box เอง ไม่เดาจากใบที่ตีกลับ', () => {
    const src = readFileSync('api/_lib/soScrapingOptions.ts', 'utf8');
    expect(src).toContain('await readPhoneBoxAccountStates(baseUrl, key).catch(() => null)');
    expect(src).toContain("status: 'paused' as const, warning: phoneBoxPausedWarning(st.reason, st.until)");
    expect(src).not.toContain('listPhoneBoxPausedAccounts');
  });
});

describe('ใบ phone-box ที่ยังรอผล ไม่ขึ้นว่า So Scraping กำลังโพสต์ (9 ธ.ค. 2569)', () => {
  it('แยกคำตาม sent_via', () => {
    const src = readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8');
    expect(src).toContain("(runningOrder.job_snapshot as { sent_via?: unknown } | null)?.sent_via === 'phone-box'");
    expect(src).toContain("'ส่งผ่าน phone-box แล้ว รอผลอยู่ — สั่งใหม่ได้เมื่อได้ผล'");
  });
});

describe('ส่งแล้วโดน 423 (บัญชีถูกพักระหว่างเปิดป๊อปกับกดส่ง)', () => {
  it('เหตุภาษาไทยจาก phone-box ไปถึงจอ · ไม่ลองซ้ำ', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ message: 'บัญชีนี้ถูกพักโพสต์' }), { status: 423, headers: { 'content-type': 'application/json' } }));
    const r = await sendPhoneBoxPost('https://pb.test', 'k', { request_id: 'jarvis-x-1', account_id: 'fb-usb-a1', group_name: 'หางาน ลาดพร้าว', content: 'ทดสอบ' }, fetchImpl as unknown as typeof fetch, 0);
    expect(r).toMatchObject({ ok: false, status: 423, message: 'บัญชีนี้ถูกพักโพสต์' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('ตอบแบบ detail ก็อ่านได้', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: 'บัญชีนี้ถูกพักโพสต์' }), { status: 423 }));
    const r = await sendPhoneBoxPost('https://pb.test', 'k', { request_id: 'jarvis-x-2', account_id: 'fb-usb-a1', group_name: 'หางาน รังสิต', content: 'ทดสอบ' }, fetchImpl as unknown as typeof fetch, 0);
    expect(r.message).toBe('บัญชีนี้ถูกพักโพสต์');
  });
  it('ใบที่ส่งไม่ผ่านทุกกลุ่ม = ไม่สำเร็จ พร้อมเหตุรายกลุ่ม · ป๊อปขึ้นเหตุต่อกลุ่ม', () => {
    expect(readFileSync('api/_handlers/matching-job-postings.ts', 'utf8')).toContain("status: sent > 0 ? 'in_progress' : 'rejected', notes");
    expect(readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8')).toContain('ไม่สำเร็จ {r.groupName}{r.message ? ` · ${phoneBoxReasonText(r.message)}` : \'\'}');
  });
});

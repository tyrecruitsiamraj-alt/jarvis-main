/**
 * ติดตามผลโพสต์ Autopost ผ่าน phone-box (เจ้าของ 2 ธ.ค. 2569 สเปก 7 ข้อ)
 * รูปข้อมูลจริงจาก GET /v1/posts (อ่านจริง 2 ธ.ค. 2569: total 3,017 · ใบ efa5f06b… 34 กลุ่ม)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { isDueForCheck, mergeBackfill, orderIdOfRequestId, refreshTrackedPost, statusPathOf } from '../../api/_lib/phoneBoxTracking';
import { sendPhoneBoxPost, PHONE_BOX_SEND_TRIES } from '../../api/_lib/phoneBox';
import { parsePhoneBoxPost, phoneBoxStatusText, type PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts';
import { markPhoneBoxRows, type SoPostGroupRow } from '../../src/lib/soPostGroups';

const read = (p: string) => readFileSync(p, 'utf8');
const ORDER = 'efa5f06b-e1ef-4422-9b54-6b5a1baa5be0';
const apiPost = (over: Record<string, unknown> = {}) => ({
  id: '6bb62e4df1834627956d55de72255724',
  request_id: `jarvis-${ORDER}-1`,
  account_id: 'fb-usb-210969483d037ece',
  group_name: 'หางานขับรถ หาคนขับรถ กทม Bangkok',
  status: 'awaiting_executor',
  reason: null,
  post_url: null,
  published: null,
  status_url: '/v1/posts/6bb62e4df1834627956d55de72255724',
  ...over,
});

describe('คำบนจอตามสเปก', () => {
  it('8 สถานะ + สำเร็จไม่มีลิงก์', () => {
    const t = (status: string, post_url: string | null = null) => phoneBoxStatusText({ status, post_url }).text;
    expect(t('awaiting_executor')).toBe('รับงานแล้ว รอเครื่องโพสต์');
    expect(t('preparing')).toBe('กำลังเตรียมโพสต์');
    expect(t('submitting')).toBe('กำลังส่ง');
    expect(t('submitted', 'https://www.facebook.com/groups/1/posts/2')).toBe('โพสต์สำเร็จ');
    expect(t('submitted')).toBe('โพสต์สำเร็จ · ยังไม่มีลิงก์');
    expect(t('pending_approval')).toBe('รอแอดมินกลุ่มอนุมัติ');
    expect(t('uncertain')).toBe('ต้องตรวจผลบน Facebook');
    expect(t('failed')).toBe('ล้มเหลว');
    expect(t('cancelled')).toBe('ยกเลิกแล้ว');
  });

  it('ป๊อปสั่งงานโชว์ทรงเดียวกับกล่อง Autopost บนการ์ด · รายกลุ่ม/เหตุ/ลิงก์อยู่ในรายการ Autopost ของการ์ด', () => {
    // เจ้าของ 2 ธ.ค. 2569 "ทำไมเอาเหตุผลมาไว้ตรงนี้ ทำไมไม่ทำแบบ Autopost ที่บอกสั่งทั้งหมดเท่าไหร่ โพสต์แล้ว รอดำเนินการ"
    const ui = read('src/components/jobs/PhoneBoxStatusLine.tsx');
    expect(ui).toContain('สั่ง ${NUM.format(items.length)} กลุ่ม');
    expect(ui).toContain("label: 'เผยแพร่แล้ว'");
    expect(ui).toContain('soStatusOfPhoneBox(it.status, it.post_url)');
    expect(ui).not.toContain('<Table');
    // ปุ่มเปิดโพสต์ขึ้นเฉพาะแถวที่มีลิงก์ (post_url → postLink ผ่าน markPhoneBoxRows) · ไม่มีลิงก์ = เหตุ
    const list = read('src/components/jobs/JobPostActionsDialog.tsx');
    expect(list).toContain('{r.postLink ? (');
    expect(list).toContain('เปิดดูโพสต์');
  });

  it('(เดิม) คำบนจอแถวล้มเหลวมีเหตุ', () => {
    const ui = read('src/lib/soPostGroups.ts');
    // เหตุผลเฉพาะแถวล้มเหลว (เจ้าของ "ทำไมเอาเหตุผลมาไว้ในนี้ มันก็เละ")
    expect(ui).toContain('${p.reason ? ` · ${phoneBoxReasonText(p.reason)}` : \'\'}'); // 9 ธ.ค. 2569 เหตุอังกฤษแปลไทย
  });
});

describe('อ่านสถานะ', () => {
  it('แปลงคำตอบจริงของ phone-box', () => {
    const p = parsePhoneBoxPost(apiPost());
    expect(p).toMatchObject({ post_id: '6bb62e4df1834627956d55de72255724', request_id: `jarvis-${ORDER}-1`, status: 'awaiting_executor', status_url: '/v1/posts/6bb62e4df1834627956d55de72255724' });
  });

  it('ต่อ status_url กับ base เฉพาะ /v1/posts/<id> (ไม่ยิงไป host อื่น)', () => {
    expect(statusPathOf({ status_url: '/v1/posts/abc123', post_id: null })).toBe('/v1/posts/abc123');
    expect(statusPathOf({ status_url: 'https://evil.example/v1/posts/x', post_id: 'abc' })).toBe('/v1/posts/abc');
    expect(statusPathOf({ status_url: null, post_id: null })).toBeNull();
  });

  it('จังหวะอ่าน: รอ/กำลังส่ง 60 วิ · รออนุมัติ/ต้องตรวจ/สำเร็จไม่มีลิงก์ 10 นาที · จบแล้วไม่อ่าน', () => {
    const now = Date.parse('2026-12-02T08:00:00Z');
    const ago = (s: number) => new Date(now - s * 1000).toISOString();
    const p = (status: string, checked: string, post_url: string | null = null): PhoneBoxTrackedPost => ({ post_id: 'a1', status, checked_at: checked, post_url });
    expect(isDueForCheck(p('awaiting_executor', ago(61)), now)).toBe(true);
    expect(isDueForCheck(p('submitting', ago(20)), now)).toBe(false);
    expect(isDueForCheck(p('pending_approval', ago(120)), now)).toBe(false);
    expect(isDueForCheck(p('uncertain', ago(601)), now)).toBe(true);
    expect(isDueForCheck(p('submitted', ago(601)), now)).toBe(true);
    expect(isDueForCheck(p('submitted', ago(9999), 'https://www.facebook.com/x'), now)).toBe(false);
    expect(isDueForCheck(p('failed', ago(9999)), now)).toBe(false);
    expect(isDueForCheck(p('cancelled', ago(9999)), now)).toBe(false);
  });

  it('อ่านไม่ได้ = เก็บสถานะเดิม จดเหตุ ลองรอบหน้า · อ่านได้ = อัปเดต status/reason/post_url', async () => {
    const before: PhoneBoxTrackedPost = { post_id: '6bb62e4df1834627956d55de72255724', status: 'submitting', status_url: '/v1/posts/6bb62e4df1834627956d55de72255724' };
    const down = vi.fn(async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch;
    const r1 = await refreshTrackedPost('https://pb.example', 'k', before, '2026-12-02T08:00:00.000Z', down);
    expect(r1.ok).toBe(false);
    expect(r1.post.status).toBe('submitting');
    expect(r1.post.check_error).toBeTruthy();
    const ok = vi.fn(async (url: string) => {
      expect(url).toBe('https://pb.example/v1/posts/6bb62e4df1834627956d55de72255724');
      return new Response(JSON.stringify(apiPost({ status: 'submitted', post_url: 'https://www.facebook.com/groups/1/posts/2' })), { status: 200 });
    }) as unknown as typeof fetch;
    const r2 = await refreshTrackedPost('https://pb.example', 'k', before, '2026-12-02T08:01:00.000Z', ok);
    expect(r2.post).toMatchObject({ status: 'submitted', post_url: 'https://www.facebook.com/groups/1/posts/2', check_error: null });
    // 404 = ไม่มีรายการนี้ที่ phone-box แล้ว → จบ ไม่อ่านซ้ำ (เจอจริง 17 รายการ 2 ธ.ค. 2569)
    const gone = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    const r3 = await refreshTrackedPost('https://pb.example', 'k', before, '2026-12-02T08:02:00.000Z', gone);
    expect(r3.post.status).toBe('not_found');
    expect(isDueForCheck(r3.post, Date.parse('2026-12-03T08:00:00Z'))).toBe(false);
    expect(phoneBoxStatusText(r3.post).text).toBe('phone-box ไม่พบรายการนี้');
  });

  it('🔴 ตัวเฝ้าอ่านอย่างเดียว ไม่ POST · เฉพาะเซิร์ฟเวอร์จริง · ลงทะเบียนในเซิร์ฟเวอร์', () => {
    const w = read('api/_lib/phoneBoxTracking.ts');
    expect(w).not.toMatch(/method:\s*'POST'/);
    expect(w).toContain('return production;');
    expect(read('server/local-api.ts')).toContain('startPhoneBoxTrackingWorker();');
  });
});

describe('ส่งซ้ำเพราะเครือข่าย = request_id เดิม', () => {
  it('ล้มเครือข่าย/5xx แล้วลองใหม่ด้วย body เดิม · 4xx ไม่ลองซ้ำ · เก็บ id/status_url', async () => {
    const bodies: string[] = [];
    let n = 0;
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      bodies.push(String(init.body));
      n += 1;
      if (n === 1) throw new Error('network');
      if (n === 2) return new Response('{}', { status: 503 });
      return new Response(JSON.stringify(apiPost()), { status: 202 });
    }) as unknown as typeof fetch;
    const r = await sendPhoneBoxPost('https://pb.example', 'k', { request_id: `jarvis-${ORDER}-1`, account_id: 'a', group_name: 'g', content: 'c' }, f, 0);
    expect(n).toBe(PHONE_BOX_SEND_TRIES);
    expect(new Set(bodies.map((b) => JSON.parse(b).request_id))).toEqual(new Set([`jarvis-${ORDER}-1`]));
    expect(r).toMatchObject({ ok: true, postId: '6bb62e4df1834627956d55de72255724', statusUrl: '/v1/posts/6bb62e4df1834627956d55de72255724', postStatus: 'awaiting_executor' });
    const f4 = vi.fn(async () => new Response(JSON.stringify({ message: 'ถาวร: ไม่พบกลุ่ม' }), { status: 422 })) as unknown as typeof fetch;
    const r4 = await sendPhoneBoxPost('https://pb.example', 'k', { request_id: 'jarvis-x-1', account_id: 'a', group_name: 'g', content: 'c' }, f4, 0);
    expect(f4).toHaveBeenCalledTimes(1);
    expect(r4).toMatchObject({ ok: false, message: 'ถาวร: ไม่พบกลุ่ม' });
  });
});

describe('งานเก่า: จับคู่ด้วย id หรือ request_id เท่านั้น', () => {
  it('request_id ของ Jarvis → เลขใบสั่ง', () => {
    expect(orderIdOfRequestId(`jarvis-${ORDER}-34`)).toBe(ORDER);
    expect(orderIdOfRequestId('other-123')).toBeNull();
  });

  it('อัปเดตเฉพาะที่ตรงแน่นอน · เติมกลุ่มที่ใบยังไม่ได้เก็บเมื่อ request_id ชี้มาใบนี้ · id ขัดกัน = ไม่แตะ', () => {
    const posts: PhoneBoxTrackedPost[] = [
      { post_id: '6bb62e4df1834627956d55de72255724', request_id: `jarvis-${ORDER}-1`, group_name: 'ก' },
      { post_id: null, request_id: `jarvis-${ORDER}-2`, group_name: 'ข', status: 'send_failed' },
      { post_id: 'aaaa', request_id: `jarvis-${ORDER}-3`, group_name: 'ค' },
    ];
    const api = [
      parsePhoneBoxPost(apiPost({ status: 'submitted', post_url: 'https://www.facebook.com/p/1' })),
      parsePhoneBoxPost(apiPost({ id: 'b2', request_id: `jarvis-${ORDER}-2`, status: 'failed', reason: 'ถาวร: ไม่พบกลุ่ม' })),
      parsePhoneBoxPost(apiPost({ id: 'zzzz', request_id: `jarvis-${ORDER}-3`, status: 'submitted' })),
      parsePhoneBoxPost(apiPost({ id: 'c4', request_id: `jarvis-${ORDER}-4`, group_name: 'ง', status: 'awaiting_executor' })),
      parsePhoneBoxPost(apiPost({ id: 'x9', request_id: 'jarvis-11111111-2222-3333-4444-555555555555-1', status: 'submitted' })),
    ];
    const m = mergeBackfill(ORDER, posts, api, '2026-12-02T08:00:00.000Z');
    expect(m.posts[0]).toMatchObject({ status: 'submitted', post_url: 'https://www.facebook.com/p/1' });
    expect(m.posts[1]).toMatchObject({ post_id: 'b2', status: 'failed', reason: 'ถาวร: ไม่พบกลุ่ม' });
    expect(m.posts[2]).toEqual(posts[2]);
    expect(m.added).toBe(1);
    expect(m.posts.map((p) => p.request_id)).toContain(`jarvis-${ORDER}-4`);
    expect(m.posts.some((p) => p.post_id === 'x9')).toBe(false);
  });
});

describe('ยอด Autopost ต่อใบนับจากผลจริงรายกลุ่ม', () => {
  // 9 ธ.ค. 2569 ยังไม่มีผล = รอ (เดิมนับเผยแพร่แล้ว) — เผยแพร่แล้วเมื่อได้ลิงก์เท่านั้น แบบ So Scraping
  it('โพสต์สำเร็จมีลิงก์ = เผยแพร่แล้ว + ลิงก์ · ล้มเหลว = ไม่สำเร็จ + เหตุ · รอ = รอ · ยังไม่มีผล = รอ', () => {
    const row = (groupName: string): SoPostGroupRow =>
      ({ requestNo: 'OPL6905114', account: 'บัญชี ก', groupName, status: 'not_tried_unknown', statusLabel: 'ไม่ได้ลอง', postLink: null, error: null, reasonGroup: null }) as unknown as SoPostGroupRow;
    const out = markPhoneBoxRows(
      [row('กลุ่ม 1'), row('กลุ่ม 2'), row('กลุ่ม 3'), row('กลุ่ม 4')],
      [
        {
          requestNo: 'OPL6905114',
          account: 'บัญชี ก',
          posts: [
            { group_name: 'กลุ่ม 1', status: 'submitted', post_url: 'https://www.facebook.com/p/1' },
            { group_name: 'กลุ่ม 2', status: 'failed', reason: 'ถาวร: ไม่พบกลุ่ม' },
            { group_name: 'กลุ่ม 3', status: 'pending_approval' },
          ],
        },
      ],
      'เผยแพร่แล้ว',
      { failed: 'ไม่สำเร็จ', waiting: 'รอ' },
    );
    expect(out.map((r) => r.status)).toEqual(['posted', 'failed', 'waiting', 'waiting']);
    expect(out[0].postLink).toBe('https://www.facebook.com/p/1');
    expect(out[1].error).toContain('ถาวร: ไม่พบกลุ่ม');
  });
});

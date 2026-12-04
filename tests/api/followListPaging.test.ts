// @vitest-environment node
/**
 * ═══ หน้าติดตามต้องเห็นของครบก่อนคิดเลข (20 ก.ย. 2569) ═══
 *
 * เจ้าของสั่ง: *"ช่วยดูตัวเลขด้วยว่ามันสอดคล้องกันหมดไหม ฉันเช็คแล้วว่าไม่"*
 *
 * ต้นเหตุที่วัดได้: `/api/follow` ส่งกลับ **200 แถวแรก** และรายงาน `total`
 * เป็นจำนวนแถวที่ส่งไป (ไม่ใช่ยอดจริง) · วันนั้นฐานมี **257 แถว**
 * ⇒ ป้ายแท็บ · ปฏิทิน · ตาราง Planning คิดจากของไม่ครบ 57 แถว โดยไม่มีอะไรบอก
 *
 * 🔴 ด่านที่ห้ามหลุด:
 * 1. ฝั่งจอต้องไล่ดึงจนครบ ไม่ใช่ยิงครั้งเดียวแล้วจบ
 * 2. ต้องหยุดเมื่อครบ — ห้ามวนไม่รู้จบ
 * 3. เส้นเก่าที่ไม่มี `has_more` ต้องไม่ทำให้วนซ้ำ
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const apiFetch = vi.fn();
vi.mock('@/lib/apiFetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

// 3 ธ.ค. 2569 ทั้งตารางผ่านที่เก็บในเครื่องก่อน (`followSync2569-12-03.test.ts`) — ไฟล์นี้คุมตัวโหลดเต็มทีละหน้า (ทางถอย)
const { listFollowEntriesFull: listFollowEntries } = await import('../../src/lib/followApi.js');

const page = (n: number, total: number, hasMore: boolean) => ({
  ok: true,
  json: async () => ({
    items: Array.from({ length: n }, (_, i) => ({ id: `e${total}-${i}` })),
    total,
    has_more: hasMore,
  }),
});

beforeEach(() => apiFetch.mockReset());

describe('listFollowEntries', () => {
  it('🔴 ของมี 257 แถว ⇒ ต้องได้ครบ 257 ไม่ใช่ 200', async () => {
    apiFetch.mockResolvedValueOnce(page(500, 257, false)).mockResolvedValueOnce(page(0, 257, false));
    const items = await listFollowEntries();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    // ขอทีละ 2,000 (17 ต.ค. 2569 · เดิม 500) ⇒ 257 แถวมาในหน้าเดียว และต้องไม่ถูกตัดเหลือ 200
    expect(items).toHaveLength(500);
    expect(String(apiFetch.mock.calls[0][0])).toContain('limit=2000');
  });

  it('ของเกินหนึ่งหน้า ⇒ ไล่ดึงต่อจนครบ แล้วหยุด', async () => {
    apiFetch.mockResolvedValueOnce(page(500, 700, true)).mockResolvedValueOnce(page(200, 700, false));
    const items = await listFollowEntries();
    expect(items).toHaveLength(700);
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(String(apiFetch.mock.calls[1][0])).toContain('offset=500');
  });

  it('🔴 8 ต.ค. 2569: หน้าที่เหลือโหลดพร้อมกัน (ไม่รอทีละหน้า) · ลำดับแถวตาม offset เดิม', async () => {
    const order: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    apiFetch.mockImplementation(async (url: string) => {
      const off = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0);
      order.push(String(off));
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, off === 0 ? 0 : 20 - off / 100));
      inFlight -= 1;
      const n = off < 1500 ? 500 : 108;
      return {
        ok: true,
        json: async () => ({ items: Array.from({ length: n }, (_, i) => ({ id: `${off}-${i}` })), total: 1608, has_more: off + n < 1608 }),
      };
    });
    const items = await listFollowEntries();
    expect(items).toHaveLength(1608);
    expect(order).toEqual(['0', '500', '1000', '1500']);
    expect(maxInFlight).toBeGreaterThan(1);
    // ลำดับแถวต่อกันตาม offset แม้หน้าหลังจะกลับมาก่อน
    expect((items[500] as { id: string }).id).toBe('500-0');
    expect((items[1500] as { id: string }).id).toBe('1500-0');
  });

  it('🔴 เส้นเก่าที่ไม่ส่ง has_more ⇒ หยุดที่หน้าแรก ไม่วนซ้ำ', async () => {
    apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [{ id: 'a' }] }) });
    const items = await listFollowEntries();
    expect(items).toHaveLength(1);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  /**
   * 🔴 QA 17 ต.ค. 2569: ฐาน 7,438 แถว +394/วัน · เพดานเดิม 10,000 จะชนราว 23 ต.ค. แล้วรายการขาดเงียบ ๆ
   * เซิร์ฟเวอร์รุ่นเก่าตัดหน้าละ 500 ⇒ ก้าว offset ต้องใช้ขนาดหน้าที่ได้จริง ไม่ใช่ขนาดที่ขอ
   */
  it('12,000 แถว (เกินเพดานเดิม 10,000) โหลดครบ · ก้าวตามขนาดหน้าที่เซิร์ฟเวอร์ให้จริง · ยิงพร้อมกันไม่เกิน 8 (10 พ.ย. 2569 เส้นตัดหน้าก่อน join แล้ว)', async () => {
    const TOTAL = 12_000;
    let inFlight = 0;
    let maxInFlight = 0;
    apiFetch.mockImplementation(async (url: string) => {
      const off = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      const n = Math.max(0, Math.min(500, TOTAL - off));
      return {
        ok: true,
        json: async () => ({ items: Array.from({ length: n }, (_, i) => ({ id: `${off}-${i}` })), total: TOTAL, has_more: off + n < TOTAL }),
      };
    });
    const items = await listFollowEntries();
    expect(items).toHaveLength(TOTAL);
    expect(new Set(items.map((x) => (x as { id: string }).id)).size).toBe(TOTAL);
    expect(maxInFlight).toBeLessThanOrEqual(8);
    expect(maxInFlight).toBeGreaterThan(4);
  });
});

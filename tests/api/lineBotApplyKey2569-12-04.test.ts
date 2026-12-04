// @vitest-environment node
/**
 * บอท LINE ส่งใบเข้า /api/public/apply ตรงด้วยกุญแจ (เจ้าของ 4 ธ.ค. 2569 Choice "ให้บอทแนบกุญแจ")
 * บอทส่งแทนทุกคนจากเครื่องเดียว ⇒ กุญแจถูก = ไม่ติดเพดาน 5 ใบ/10 นาที/เครื่อง · กุญแจผิด = 401 · ไม่ส่ง = เพดานเดิม
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INTEGRATIONS } from '../../src/lib/integrationKeys';

describe('กุญแจบอท LINE', () => {
  it('ออกกุญแจได้จากหน้าตั้งค่า › เชื่อมระบบภายนอก', () => {
    const bot = INTEGRATIONS.find((i) => i.name === 'line-bot');
    expect(bot?.endpoints).toEqual(['/api/public/apply']);
  });
  it('หน้าสมัคร: กุญแจถูกข้ามเพดาน · ผิดปฏิเสธ · ไม่ส่งติดเพดานเดิม', () => {
    const src = readFileSync('api/_handlers/public/apply.ts', 'utf8');
    expect(src).toContain("const botKey = await integrationKeyStatus(req, 'line-bot');");
    expect(src).toContain("if (botKey === 'invalid') return sendError(res, 401");
    expect(src).toContain("if (botKey !== 'valid' && !rateLimitOrReject(req, res, 'public-apply', 5, 10 * 60 * 1000)) return;");
  });
});

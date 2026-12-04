// @vitest-environment node
/**
 * ═══ ผู้ช่วย AI ตอบได้แค่ตามสิทธิ์ของคนถาม (เจ้าของ 4 ธ.ค. 2569 "Ai ผู้ช่วยคุมให้คนสามารถถามได้แค่ตามสิทธิเขาหน่อย") ═══
 * ขอบเขต BU + บทบาท คุมอยู่แล้ว (เรียกด้วยคุกกี้ของคนถาม) · เพิ่ม: สิทธิ์ฟังก์ชันที่แอดมินเปิด/ปิด ต้องคุมผู้ช่วยด้วย
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const overrides = new Map<string, boolean>();
vi.mock('../../api/_lib/roleFunctionGrants.js', async (orig) => ({
  ...(await orig<typeof import('../../api/_lib/roleFunctionGrants.js')>()),
  loadGrantOverrides: async () => overrides,
}));

const { aiGateFor, aiFunctionFor, aiRuleOf } = await import('../../api/_lib/aiAssistant/functionGate');
const { API_CATALOG } = await import('../../api/_lib/aiAssistant/apiCatalog.generated');
const { resolveCall } = await import('../../api/_lib/aiAssistant/tools');
const { grantKey } = await import('../../api/_lib/roleFunctionGrants.js');

describe('ทุกคำสั่งที่ผู้ช่วยใช้ได้ ต้องผูกเรื่อง/สิทธิ์', () => {
  it('เส้นในสารบัญที่ไม่ถูกห้าม = มีกติกาสิทธิ์ครบ (เพิ่มเส้นใหม่แล้วลืมผูก = เทสต์ตก)', () => {
    const missing = API_CATALOG.filter((e) => resolveCall(e.methods[0], e.path).ok && !aiRuleOf(e.path)).map((e) => e.path);
    expect(missing).toEqual([]);
  });
  it('อ่าน = สิทธิ์ดู · เขียน = สิทธิ์จัดการ (ถ้ามี)', () => {
    expect(aiFunctionFor('/api/follow', 'GET')?.fn).toBe('follow_read');
    expect(aiFunctionFor('/api/follow', 'POST')?.fn).toBe('follow_manage');
    expect(aiFunctionFor('/api/job-applications', 'GET')?.fn).toBe('candidates_read');
    expect(aiFunctionFor('/api/exec-summary', 'GET')?.fn).toBe('dashboard');
    expect(aiFunctionFor('/api/notifications', 'GET')?.fn).toBeNull();
    expect(aiFunctionFor('/api/ไม่มีจริง', 'GET')).toBeUndefined();
  });
});

describe('ด่านของคนถาม', () => {
  it('แอดมินปิดหน้าติดตามให้ Staff = ผู้ช่วยไม่เรียกเส้นติดตาม + บอก AI ว่าไม่มีสิทธิ์เรื่องนี้', async () => {
    overrides.clear();
    overrides.set(grantKey('staff', 'follow_read'), false);
    const { gate, denied } = await aiGateFor('staff');
    const r = gate('/api/follow', 'GET');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('ไม่มีสิทธิ์');
    expect(denied).toContain('ติดตามคนเริ่มงาน');
    expect(gate('/api/job-applications', 'GET').ok).toBe(true);
  });
  it('Staff ไม่มีสิทธิ์ผู้ดูแลระบบ = ดูผู้ใช้งาน/Audit ไม่ได้ · แอดมินได้', async () => {
    overrides.clear();
    expect((await aiGateFor('staff')).gate('/api/app-users', 'GET').ok).toBe(false);
    expect((await aiGateFor('staff')).gate('/api/audit-logs', 'GET').ok).toBe(false);
    expect((await aiGateFor('admin')).gate('/api/app-users', 'GET').ok).toBe(true);
  });
  it('เส้นที่ยังไม่ผูก = ไม่ให้ใช้', async () => {
    overrides.clear();
    expect((await aiGateFor('admin')).gate('/api/ไม่มีจริง', 'GET').ok).toBe(false);
  });
});

describe('ต่อสาย', () => {
  it('ผู้ช่วยเช็กด่านก่อนอ่าน/เสนอการ์ดทุกครั้ง + บอกเรื่องที่ไม่มีสิทธิ์ในคำสั่งระบบ', () => {
    const h = readFileSync(new URL('../../api/_handlers/ai-chat.ts', import.meta.url), 'utf8');
    expect(h).toContain('const { gate, denied } = await aiGateFor(req.user.role);');
    expect(h).toContain('const allowed = gate(resolved.pathname, method);');
    expect(h.indexOf('const allowed = gate(')).toBeLessThan(h.indexOf('answer(await runRead('));
  });
});

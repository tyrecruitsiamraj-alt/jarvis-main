// @vitest-environment node
/**
 * 409 สมัครซ้ำใน 14 วัน — บอท LINE ได้ใบเดิมล่าสุด + เจ้าหน้าที่ของงานนั้น (ทีมบอทขอ 11 ธ.ค. 2569)
 *
 * 🔴 ด่าน:
 * - แนบกุญแจ line-bot ถูก = มี `previous` (job_id · request_no · job_title · applied_at · recruiter_name · recruiter_phone)
 * - หน้าเว็บสาธารณะ (ไม่มีกุญแจ) = ไม่มี `previous` — ใครพิมพ์เบอร์ใครก็ได้ ห้ามรู้ว่าคนนั้นสมัครงานไหน
 * - ทุกทางได้ `reapply_date` (วันเดียวกับในข้อความเดิม)
 * - ใบเดิมปิดแล้ว/อ่านไม่ขึ้น = ยังตอบ 409 ได้ ไม่ล้ม
 * fixture ข้อมูลสมมติทั้งหมด
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { repeatAllowedFromYmd, repeatBotPrevious, repeatPublicMessage } from '../../src/lib/applicationRepeat.js';

const txQuery = vi.fn();
const dbQuery = vi.fn();
const keyStatus = vi.fn(async () => 'missing' as 'missing' | 'valid' | 'invalid');
const linkedJob = vi.fn();

vi.mock('../../api/_lib/postgres.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../api/_lib/postgres.js')>();
  return {
    ...mod,
    dbQuery: (...a: unknown[]) => dbQuery(...a),
    dbTransaction: async (fn: (c: { query: typeof txQuery }) => Promise<unknown>) => fn({ query: txQuery }),
  };
});
vi.mock('../../api/_lib/audit.js', () => ({ auditFromAnonymous: vi.fn(async () => undefined), auditFromAuthed: vi.fn(async () => undefined) }));
vi.mock('../../api/_lib/applicationDepartment.js', () => ({ resolveApplicationDepartment: vi.fn(async () => null) }));
vi.mock('../../api/_lib/integrationKeyAuth.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../api/_lib/integrationKeyAuth.js')>();
  return { ...mod, integrationKeyStatus: () => keyStatus() };
});
vi.mock('../../api/_handlers/public/jobs.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../api/_handlers/public/jobs.js')>();
  return { ...mod, getLinkedPublicJob: (id: string) => linkedJob(id) };
});

import { resetRateLimitsForTests } from '../../api/_lib/rateLimit.js';
import applyHandler from '../../api/_handlers/public/apply.js';

const LAST = new Date('2026-12-05T03:00:00Z'); // 5 ธ.ค. 2569 10:00 ไทย
const PREV_ID = '7d1c2a4e-0000-4000-8000-00000000a001';

function mockRes() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  return { res: { status, json, setHeader: vi.fn() }, status, json };
}
const req = (headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'user-agent': 'vitest', 'cf-connecting-ip': '203.0.113.9', ...headers },
  query: {},
  body: {
    first_name: 'สมมติ',
    last_name: 'ทดลอง',
    phone: '0899990001',
    age: 31,
    gender: 'male',
    province: 'กรุงเทพมหานคร',
    district: 'บางนา',
    subdistrict: 'บางนา',
    job_id: 'siamraj-sql:OPL6999002',
  },
});

beforeEach(() => {
  process.env.AUTH_JWT_SECRET = 'test-secret-key-at-least-32-characters-long';
  process.env.NODE_ENV = 'development';
  resetRateLimitsForTests();
  keyStatus.mockReset().mockResolvedValue('missing');
  linkedJob.mockReset().mockResolvedValue({ id: 'siamraj-sql:OPL6999001', recruiter_contact: { name: 'พี่ทดสอบ', phone: '020000001' } });
  txQuery.mockReset().mockImplementation((sql: string) => {
    if (/where phone_e164 = jarvis_phone_e164_thai\(\$1\)/.test(sql)) return Promise.resolve({ rows: [{ id: PREV_ID, last_at: LAST }] });
    return Promise.resolve({ rows: [] });
  });
  dbQuery.mockReset().mockImplementation((sql: string) => {
    if (/where id = \$1::uuid/.test(sql)) {
      return Promise.resolve({ rows: [{ id: PREV_ID, job_id: 'siamraj-sql:OPL6999001', job: 'พนักงานขับรถผู้บริหาร', created_at: LAST }] });
    }
    return Promise.resolve({ rows: [] });
  });
});

describe('409 สมัครซ้ำ — ใบเดิมสำหรับบอท LINE', () => {
  it('🔴 บอทแนบกุญแจถูก ⇒ previous ครบทุกช่อง + reapply_date · ข้อความเดิมไม่เปลี่ยน', async () => {
    keyStatus.mockResolvedValue('valid');
    const { res, status, json } = mockRes();
    await applyHandler(req({ 'x-api-key': 'k' }) as never, res as never);
    expect(status).toHaveBeenCalledWith(409);
    const body = json.mock.calls[0][0];
    expect(body.message).toBe(repeatPublicMessage('phone', LAST));
    expect(body.reapply_date).toBe('2026-12-19');
    expect(body.previous).toEqual({
      job_id: 'siamraj-sql:OPL6999001',
      request_no: 'OPL6999001',
      job_title: 'พนักงานขับรถผู้บริหาร',
      applied_at: LAST.toISOString(),
      recruiter_name: 'พี่ทดสอบ',
      recruiter_phone: '020000001',
    });
    expect(linkedJob).toHaveBeenCalledWith('siamraj-sql:OPL6999001');
  });

  it('🔴 หน้าเว็บสาธารณะ (ไม่มีกุญแจ) ⇒ ไม่มี previous · ไม่อ่านใบเดิมเลย · มีแค่วันที่สมัครใหม่ได้', async () => {
    const { res, status, json } = mockRes();
    await applyHandler(req() as never, res as never);
    expect(status).toHaveBeenCalledWith(409);
    const body = json.mock.calls[0][0];
    expect(body.previous).toBeUndefined();
    expect(body.reapply_date).toBe(repeatAllowedFromYmd(LAST));
    expect(dbQuery.mock.calls.some((c) => /where id = \$1::uuid/.test(String(c[0])))).toBe(false);
    expect(linkedJob).not.toHaveBeenCalled();
  });

  it('ใบเดิมปิดแล้ว (ไม่มีหน้างานสาธารณะ) ⇒ ยังบอกงานไหน · เจ้าหน้าที่เป็น null', async () => {
    keyStatus.mockResolvedValue('valid');
    linkedJob.mockResolvedValue(null);
    const { res, json } = mockRes();
    await applyHandler(req({ 'x-api-key': 'k' }) as never, res as never);
    expect(json.mock.calls[0][0].previous).toMatchObject({ request_no: 'OPL6999001', recruiter_name: null, recruiter_phone: null });
  });

  it('อ่านใบเดิมไม่ขึ้น ⇒ ยังตอบ 409 แบบเดิม ไม่ล้ม', async () => {
    keyStatus.mockResolvedValue('valid');
    dbQuery.mockRejectedValue(new Error('db down'));
    const { res, status, json } = mockRes();
    await applyHandler(req({ 'x-api-key': 'k' }) as never, res as never);
    expect(status).toHaveBeenCalledWith(409);
    expect(json.mock.calls[0][0].previous).toBeUndefined();
    expect(json.mock.calls[0][0].reapply_date).toBe('2026-12-19');
  });

  it('ใบที่ไม่ผูกใบขอ (กล่องลอย/คีย์เอง) ⇒ job_id และ request_no เป็น null แต่ยังมีชื่องาน', () => {
    expect(repeatBotPrevious({ jobId: null, jobTitle: 'แม่บ้าน', appliedAt: LAST }, null)).toEqual({
      job_id: null,
      request_no: null,
      job_title: 'แม่บ้าน',
      applied_at: LAST.toISOString(),
      recruiter_name: null,
      recruiter_phone: null,
    });
  });
});

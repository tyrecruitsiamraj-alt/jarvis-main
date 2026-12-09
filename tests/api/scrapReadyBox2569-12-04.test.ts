// @vitest-environment node
/**
 * แท็บ Scrap: กล่องกดส่ง AI ได้ = ส่งได้ทุกคน · คนที่ไม่พร้อมอยู่กล่องของตัวเอง · เพิ่มกล่องผ่านหน้าจอได้เฉพาะ Admin
 * (เจ้าของ 4 ธ.ค. 2569 · รอบก่อนกดส่ง 56 คน ข้าม 55 เพราะ "สมัครงานอื่นมาแล้วภายใน 14 วัน" ทั้งที่อยู่กล่องพร้อมส่ง)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildScrapWorkRows, SCRAP_AI_SEND_BLOCKED, SCRAP_LIST_VIEW_LABEL, scrapVirtualStatus } from '../../src/lib/scrapApplicants';
import type { ScrapCandidateRow } from '../../src/lib/scrapCandidates';

const row = (over: Partial<ScrapCandidateRow> = {}): ScrapCandidateRow => ({
  candidate_id: 'c1',
  request_no: 'LBD6811001',
  full_name: 'สมชาย ใจดี',
  phone: '0812345678',
  age: 30,
  gender: 'male',
  province: 'กรุงเทพมหานคร',
  platform: 'jobthai',
  result: 'qualified',
  score: 80,
  reasons: [],
  found_at: '2026-12-01T03:00:00.000Z',
  in_jarvis: null,
  ...over,
});

describe('กล่องของคนจาก Scrap', () => {
  it('สมัครงานอื่นใน 14 วัน = กล่องของตัวเอง ไม่ใช่กล่องพร้อมส่ง', () => {
    const [w] = buildScrapWorkRows([], [row({ other_job: { title: 'พนักงานขับรถ', at: '2026-11-28T03:00:00.000Z' } })]);
    expect(w.view).toBe('scrap_other_job');
    expect(SCRAP_LIST_VIEW_LABEL.scrap_other_job).toBe('สมัครงานอื่นใน 14 วัน');
    expect(scrapVirtualStatus(w).detail).toBe('สมัคร พนักงานขับรถ');
    expect(buildScrapWorkRows([], [row()])[0].view).toBe('ready');
  });
  it('กล่องที่ส่งไม่ได้มีเหตุ · กล่องพร้อมส่งไม่มีเหตุ', () => {
    expect(SCRAP_AI_SEND_BLOCKED.scrap_other_job).toContain('14 วัน');
    expect(SCRAP_AI_SEND_BLOCKED.ready).toBeUndefined();
  });
  it('server บอกล่วงหน้าด้วยกติกา 14 วันเดียวกับตอนสร้างใบ · หน้าเว็บข้ามก่อนส่ง', () => {
    const api = readFileSync('api/_lib/scrapCandidates.ts', 'utf8');
    // 9 ธ.ค. 2569 ใบของกล่องลอยเทียบผ่านประกาศ (alias a) — กติกา 14 วันเดิม
    expect(api).toContain("where a.phone_e164 = any($1::text[]) and ${repeatWindowSql('a.created_at')}");
    expect(api).toContain('row.other_job = hit && hit.job_id !== scrapJobIdOf(r.request_no)');
    const ws = readFileSync('src/components/recruit-rm/RmWorkspace.tsx', 'utf8');
    expect(ws).toContain('const why = scrapWhy ?? (row ? aiSendBlockedReasonOf(row) : null);');
  });
});

describe('จัดการกล่องไม่โทร = Admin เท่านั้น', () => {
  it('server · ปุ่ม · ป๊อป', () => {
    const h = readFileSync('api/_handlers/applicant-no-call.ts', 'utf8');
    expect(h).toContain("const canEditBoxes = (req: AuthedReq) => req.user.role === 'admin';");
    expect(h).toContain("if (!canEditBoxes(req)) return sendError(res, 403");
    const ws = readFileSync('src/components/recruit-rm/RmWorkspace.tsx', 'utf8');
    expect(ws).toContain("user?.role === 'admin' ? (\n      <Button type=\"button\" variant=\"outline\" size=\"xs\" onClick={() => setBoxManagerOpen(true)}");
    expect(ws.match(/\{boxManagerButton\}/g)).toHaveLength(2);
    const dlg = readFileSync('src/components/recruit-rm/NoCallBoxManagerDialog.tsx', 'utf8');
    expect(dlg).toContain("createNoCallReason(name, 'own')");
    expect(dlg).toContain('updateNoCallReason(r.id, { active: v })');
  });
});

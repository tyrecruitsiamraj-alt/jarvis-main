/**
 * "ต้องทำต่อ" บนหน้าโพสต์ประกาศ + หน้าตาตาราง/การ์ดสั้น (เจ้าของ 8 ธ.ค. 2569 "ดูยากๆ ดูงงๆ" · "ขอแบบกดเล่นดูได้")
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boardTodoOf, parseBoardLook } from '@/lib/boardTodo';
import { EMPTY_JOB_POST_ACTIONS, type JobPostActionsSummary } from '@/lib/jobPostActions';
import { PUBLISH_GAP_LABEL, publishGapsOf } from '@/lib/publishReadiness';
import type { JobRequest } from '@/types';

const job = (over: Partial<JobRequest> = {}) => ({ id: 'siamraj-sql:R1', request_no: 'LBD6912001', recruiter_name: 'ทดสอบ', ...over }) as JobRequest;
const acted: JobPostActionsSummary = { ...EMPTY_JOB_POST_ACTIONS, autopost: { orders: 2, links: 10, clicks: 5, applicants: 1 } };
const base = { readiness: { kind: 'released' as const }, actions: acted, postGroups: null, applicants: 0, ai: null, hasContact: true, closed: false };
const texts = (j: JobRequest, over: Partial<Parameters<typeof boardTodoOf>[0]> = {}) =>
  boardTodoOf({ job: j, ...base, ...over }).map((t) => t.text);

describe('boardTodoOf', () => {
  it('ขาดข้อมูลประกาศ = ป้าย "ขาด…" ทีละช่อง จากตัวตัดสินเดิม', () => {
    expect(texts(job(), { readiness: { kind: 'gaps', gaps: ['place', 'gender'] } })).toEqual([`ขาด${PUBLISH_GAP_LABEL.place}`, `ขาด${PUBLISH_GAP_LABEL.gender}`]);
    const j = job();
    expect(texts(j)).toEqual(publishGapsOf(j).map((g) => `ขาด${PUBLISH_GAP_LABEL[g]}`));
  });

  it('ไม่มีเบอร์เจ้าหน้าที่: มีชื่อ = บอกชื่อ · ไม่มีชื่อ = ยังไม่ได้ตั้ง', () => {
    expect(texts(job(), { readiness: { kind: 'gaps', gaps: [] }, hasContact: false })).toEqual(['ทดสอบ ยังไม่มีเบอร์']);
    expect(texts(job({ recruiter_name: null }), { readiness: { kind: 'gaps', gaps: [] }, hasContact: false })).toEqual(['ยังไม่ได้ตั้งเจ้าหน้าที่สรรหา']);
  });

  it('ยังไม่โพสต์ = ไม่มี Autopost ไม่มีลิงก์โพสต์เอง ไม่มี Scrap · ยอดยังโหลดไม่มา = ไม่ขึ้นป้าย', () => {
    const r = { readiness: { kind: 'gaps' as const, gaps: [] } };
    expect(texts(job(), { ...r, actions: EMPTY_JOB_POST_ACTIONS })).toEqual(['ยังไม่โพสต์']);
    expect(texts(job(), { ...r, actions: null })).toEqual([]);
    expect(texts(job(), { ...r, actions: { ...EMPTY_JOB_POST_ACTIONS, manual: { links: 1, posted: 0, clicks: 0, applicants: 0 } } })).toEqual([]);
  });

  it('Autopost ไม่สำเร็จ = กลุ่มที่ไม่ใช่ขึ้นแล้ว/รอ (postGroupBuckets ตัวเดียวกับการ์ด)', () => {
    const t = texts(job(), { readiness: { kind: 'gaps', gaps: [] }, postGroups: { total: 60, counts: { posted: 9, pending_approval: 30, waiting: 5 } } });
    expect(t).toEqual(['Autopost ไม่สำเร็จ 16 กลุ่ม']);
  });

  it('รอส่ง AI = ผู้สมัครที่ยังไม่ถูกส่ง · ส่งครบ = ไม่ขึ้น', () => {
    const r = { readiness: { kind: 'gaps' as const, gaps: [] }, applicants: 123 };
    expect(texts(job(), { ...r, ai: { sent: 119, total: 123 } })).toEqual(['รอส่ง AI 4 คน']);
    expect(texts(job(), { ...r, ai: { sent: 123, total: 123 } })).toEqual([]);
  });

  it('ใบปิด = ไม่มีป้าย · ตั้งไม่ประกาศ = ป้ายเดียว', () => {
    expect(texts(job(), { closed: true, actions: EMPTY_JOB_POST_ACTIONS })).toEqual([]);
    expect(texts(job(), { readiness: { kind: 'skipped' }, actions: EMPTY_JOB_POST_ACTIONS, hasContact: false })).toEqual(['ตั้งไม่ประกาศ']);
  });

  it('หน้าตา: ค่าไม่รู้จัก = การ์ดเต็ม (ของเดิม)', () => {
    expect(parseBoardLook('table')).toBe('table');
    expect(parseBoardLook('compact')).toBe('compact');
    expect(parseBoardLook(null)).toBe('full');
    expect(parseBoardLook('x')).toBe('full');
  });
});

describe('หน้าโพสต์ประกาศสลับหน้าตาได้', () => {
  const view = readFileSync('src/components/jobs/JobBoardView.tsx', 'utf8');
  const lite = readFileSync('src/components/jobs/BoardJobLite.tsx', 'utf8');
  it('ปุ่มสลับ การ์ดเต็ม / ตาราง / การ์ดสั้น + ใช้ข้อมูลชุดเดียวกับการ์ดเดิม', () => {
    expect(view).toMatch(/data-testid="board-look"/);
    expect(view).toMatch(/<BoardJobRow \{\.\.\.cardProps\(job\)\}/);
    expect(view).toMatch(/<BoardJobCompactCard \{\.\.\.cardProps\(job\)\}/);
    expect(view).toMatch(/<BoardJobCard \{\.\.\.cardProps\(job\)\}/);
  });
  it('ไม่มีรายละเอียดงานในแบบใหม่ (ดูในป๊อปประกาศ) · ปุ่มนำเข้ามีคำ', () => {
    expect(lite).not.toMatch(/JobPublicFacts/);
    expect(lite).toMatch(/Excel\n/);
  });
});

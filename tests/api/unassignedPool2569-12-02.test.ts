/**
 * ใบที่ไม่ผูกใบขอและไม่มี BU = ทุก BU เห็นและทำงานได้ (เจ้าของ 2 ธ.ค. 2569 "ทำให้เห็นเลยไอที่ไม่ระบุ")
 * เดิมเฉพาะที่ระบบดึงจาก iRecruit (567) · คีย์เองไม่เลือกใบขอ 32 + สมัครเองไม่ผ่านลิงก์ 31 คนล็อก BU มองไม่เห็นเลย
 */
import { describe, expect, it } from 'vitest';
import { isUnassignedPoolRow } from '../../api/_lib/applicationScope';
import { buildApplicationsListQuery } from '../../api/_handlers/job-applications';

describe('คลังกลาง = ไม่ผูกใบขอ + ไม่มี BU ทุกที่มา', () => {
  it('ด่านเขียน', () => {
    expect(isUnassignedPoolRow({ job_id: null, department_code: null, created_by_name: 'iRecruit' })).toBe(true);
    expect(isUnassignedPoolRow({ job_id: null, department_code: null, created_by_name: 'admin@example.test' })).toBe(true);
    expect(isUnassignedPoolRow({ job_id: null, department_code: null, created_by_name: null })).toBe(true);
    expect(isUnassignedPoolRow({ job_id: null, department_code: 'LBD', created_by_name: null })).toBe(false);
    expect(isUnassignedPoolRow({ job_id: 'siamraj-sql:OPL6905114', department_code: null, created_by_name: null })).toBe(false);
  });
  it('ด่านอ่าน: คนล็อก BU เห็นใบไม่มีแผนกทุกที่มา', () => {
    const q = buildApplicationsListQuery({ scopedJobIds: new Set(['siamraj-sql:OPL6905114']), viewerDepartment: ['LBD'] } as never);
    expect(q.sql).toContain("(job_id is null and nullif(btrim(department_code), '') is null)");
    expect(q.sql).not.toContain("created_by_name = 'iRecruit' and job_id is null");
  });
});

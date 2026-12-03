/**
 * ตัวช่วยจากใบขอของหน้าผู้สมัคร — ผู้สรรหา · ความใกล้ · BU (ย้ายจาก RmWorkspace 3 ธ.ค. 2569 ให้ server ใช้ตัวเดียวกัน)
 * 🔴 จับใบด้วย `buildJobKeyIndex` (id ใบขอมี 3 รูป) · ใบที่ไม่อยู่ในชุดที่โหลด = ไม่ระบุ · ไม่มีใบเลย = ไม่มีหัวข้อพวกนี้
 */
import { buildJobKeyIndex } from './jobKeyIndex';
import { applicantAreaOf, type ApplicantArea } from './applicantArea';
import { jobBuOf } from './soScraping';
import { applicantRecruiterName } from './recruitRm';
import type { PublicApplication } from './publicApplicationsApi';
import type { JobRequest } from '../types';

export type RmJobLookups = {
  /** เจ้าหน้าที่สรรหาของใบขอ (ช่องผู้รับผิดชอบของใบ) */
  jobRecruiterOf?: (r: PublicApplication) => string | null;
  /** ผู้สรรหาที่ใช้จริง = ที่แก้รายคนก่อน ไม่มีค่อยใช้ของใบขอ · กล่องลอย = ที่เลือกตอน Gen link */
  recruiterOf: (r: PublicApplication) => string | null;
  unitOf?: (r: PublicApplication) => string | null;
  areaOf?: (r: PublicApplication) => ApplicantArea;
  buOf?: (r: PublicApplication) => string | null;
};

export function buildRmJobLookups(jobs: readonly JobRequest[] | undefined): RmJobLookups {
  if (!jobs || jobs.length === 0) {
    return { recruiterOf: (r) => applicantRecruiterName(r, undefined) };
  }
  const recruiterIdx = buildJobKeyIndex(
    jobs.map((j) => [j.id, (j.recruiter_name ?? '').trim() || null] as const),
    (existing) => existing,
  );
  const unitIdx = buildJobKeyIndex(
    jobs.map((j) => [j.id, (j.unit_name ?? '').trim() || null] as const),
    (existing) => existing,
  );
  const jobIdx = buildJobKeyIndex(
    jobs.map((j) => [j.id, j] as const),
    (existing) => existing,
  );
  const jobRecruiterOf = (r: PublicApplication) => (r.job_id ? (recruiterIdx.get(r.job_id) ?? null) : null);
  return {
    jobRecruiterOf,
    recruiterOf: (r) => applicantRecruiterName(r, jobRecruiterOf(r)),
    unitOf: (r) => (r.job_id ? (unitIdx.get(r.job_id) ?? null) : null),
    areaOf: (r) => applicantAreaOf(r, r.job_id ? jobIdx.get(r.job_id) : null),
    buOf: (r) => {
      const job = r.job_id ? jobIdx.get(r.job_id) : null;
      return job ? (jobBuOf(job) ?? null) : null;
    },
  };
}

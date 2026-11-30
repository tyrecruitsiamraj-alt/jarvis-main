import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isNewRequestDate, isNewSince } from '@/lib/newBadge';
import { extractJobSubtypeKey, extractJobSubtypeLabel, JOB_SUBTYPE_UNSET } from '@/lib/siamrajUnitFilters';
import type { JobRequest } from '@/types';

/** ป้าย new (เจ้าของ 30 พ.ย. 2569 "ใส่ระบบจริงเลย" · เข้ามาใน 24 ชม.) */
describe('ป้าย new', () => {
  const now = new Date('2026-11-30T05:00:00Z'); // 12:00 เวลาไทย
  it('ผู้สมัคร: กรอกไม่เกิน 24 ชม.', () => {
    expect(isNewSince('2026-11-29T06:00:00Z', now)).toBe(true);
    expect(isNewSince('2026-11-29T04:59:00Z', now)).toBe(false);
    expect(isNewSince(null, now)).toBe(false);
    expect(isNewSince('ไม่ใช่วันที่', now)).toBe(false);
  });
  it('ใบขอ: กรอกวันนี้หรือเมื่อวาน (เวลาไทย)', () => {
    expect(isNewRequestDate('2026-11-30', now)).toBe(true);
    expect(isNewRequestDate('2026-11-29', now)).toBe(true);
    expect(isNewRequestDate('2026-11-28', now)).toBe(false);
    expect(isNewRequestDate(null, now)).toBe(false);
  });
  it('ขึ้นที่ กล่องงาน · หน้าจับคู่งาน · รายชื่อผู้สมัคร', () => {
    expect(readFileSync('src/components/jobs/BoardJobCard.tsx', 'utf8')).toContain('isNewRequestDate(job.request_date) ? <NewBadge />');
    expect(readFileSync('src/pages/matching/MatchingPage.tsx', 'utf8')).toContain('isNewRequestDate(j.request_date) ? <NewBadge />');
    expect(readFileSync('src/components/recruit-rm/RmTable.tsx', 'utf8')).toContain('isNewSince(r.created_at, now) ? <NewBadge');
    expect(readFileSync('src/components/common/NewBadge.tsx', 'utf8')).toContain("from '@/components/ui/badge'");
  });
});

/** ลักษณะงานย่อย (เจ้าของ 30 พ.ย. 2569 Choice "ใช้ลักษณะงานแทน") */
describe('ลักษณะงานย่อย: ERP ช่อง 2 ว่าง/ไม่ระบุ = ใช้ลักษณะงาน', () => {
  const job = (c1?: string, c2?: string) => ({ job_description_code_1: c1, job_description_code_2: c2 }) as Pick<JobRequest, 'job_description_code_1' | 'job_description_code_2'>;
  it('LBD มีงานย่อย = ใช้งานย่อยเหมือนเดิม', () => {
    expect(extractJobSubtypeKey(job('ขับรถ', 'รถผู้บริหาร'))).toBe('รถผู้บริหาร');
  });
  it('LBA/LM งานย่อย "ไม่ระบุ" = ใช้ลักษณะงาน', () => {
    expect(extractJobSubtypeKey(job('ประชาสัมพันธ์', 'ไม่ระบุ'))).toBe('ประชาสัมพันธ์');
    expect(extractJobSubtypeKey(job('คนสวน', ''))).toBe('คนสวน');
  });
  it('ใบขับรถ LBD ที่ไม่ระบุชนิดรถ = คง "ไม่ระบุ" (ทีมต้องถามชนิดรถ) · ธุรการ/ผู้ประสานงาน LBD ใช้ลักษณะงาน', () => {
    expect(extractJobSubtypeKey(job('ขับรถ', 'ไม่ระบุ'))).toBe(JOB_SUBTYPE_UNSET);
    expect(extractJobSubtypeKey(job('พนักงานขับรถ แรงงานสำรอง', 'ไม่ระบุ'))).toBe(JOB_SUBTYPE_UNSET);
    expect(extractJobSubtypeKey(job('ธุรการ', 'ไม่ระบุ'))).toBe('ธุรการ');
  });
  it('ไม่มีทั้งสองช่อง = ไม่ระบุ', () => {
    expect(extractJobSubtypeKey(job(undefined, 'ไม่ระบุ'))).toBe(JOB_SUBTYPE_UNSET);
    expect(extractJobSubtypeLabel(job('', '') as JobRequest)).toBe('ไม่ระบุ');
  });
});

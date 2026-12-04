// @vitest-environment node
/**
 * ใบลาออกฉุกเฉินที่ทีมคีย์เอง (เจ้าของ 4 ธ.ค. 2569 · migration 206)
 * - ปุ่มอยู่หน้าจับคู่งาน · จำนวนคน/เพศ/อายุ/รายได้/ใบขับขี่ บังคับกรอก
 * - เป็นใบขอชั่วคราว (`siamraj-pre:EMG-0001`) จับคู่/ส่ง AI ได้ · ไม่นับในตัวเลขหน้าภาพรวม
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EMERGENCY_LICENSES as SERVER_LICENSES,
  emergencyNoOf,
  mapEmergencyRow,
  parseEmergencyInput,
  type EmergencyRequestRow,
} from '../../api/_lib/emergencyRequests';
import { EMERGENCY_LICENSES as CLIENT_LICENSES, EMERGENCY_GENDERS } from '../../src/lib/emergencyRequestsApi';
import { matchBlockersOf } from '../../src/lib/matchProximity';
import { isPrequestJob } from '../../src/lib/publicJobVisibility';

// รูปเดียวกับข้อความแจ้งลาออกที่ทีมได้ (ข้อมูลสมมติ) + ช่องที่ตัวจับคู่ต้องใช้
const sample: EmergencyRequestRow = {
  id: '6f1c2a4e-1b2c-4d5e-8f90-1a2b3c4d5e6f',
  request_no: 'EMG-0001',
  site_code: '69LBDL9999',
  unit_name: 'บริษัท ตัวอย่าง จำกัด',
  department_code: 'LBD',
  position: 'พนักงานขับรถส่วนกลาง',
  headcount: 1,
  required_date: '2026-12-05',
  work_time: '06.00-15.00 น.',
  work_place: 'อาคารตัวอย่าง ตำบลบางเมือง อำเภอเมืองสมุทรปราการ จ.สมุทรปราการ',
  gender: 'ชาย',
  age_min: 25,
  age_max: 50,
  income: 15000,
  license: 'ท.2',
  vehicle: 'ทุกประเภท',
  resigned_name: 'นายสมชาย ใจดี',
  resigned_reason: 'ได้งานใหม่',
  contact_name: 'คุณสมศรี (ลูกค้า)',
  contact_phone: '02-000-0000',
  status: 'open',
  created_by_name: 'staff@example.com',
  created_at: '2026-12-04T09:30:00.000Z',
};

describe('ใบฉุกเฉิน = ใบขอชั่วคราวที่จับคู่ได้', () => {
  it('id/ธง/ช่องที่ตัวจับคู่ใช้', () => {
    const j = mapEmergencyRow(sample);
    expect(j.id).toBe('siamraj-pre:EMG-0001');
    expect(j.is_prequest).toBe(true);
    expect(j.is_emergency).toBe(true);
    expect(isPrequestJob(j as never)).toBe(true);
    expect(j.department_code).toBe('LBD');
    expect(j.request_positions).toBe(1);
    expect(j.rate_unit).toBe('M');
    expect(j.requirements).toEqual(['มีใบขับขี่ ท.2']);
    // ครบทุกช่อง = ไม่มีอะไรกันการจับคู่/ส่ง AI
    expect(matchBlockersOf(j as unknown as Record<string, unknown>)).toEqual([]);
  });
  it('เลขใบ EMG ไม่ชนเลขใบพรีของ ERP', () => {
    expect(emergencyNoOf('siamraj-pre:EMG-0001')).toBe('EMG-0001');
    expect(emergencyNoOf('EMG-0012')).toBe('EMG-0012');
    expect(emergencyNoOf('siamraj-pre:LBD6912001')).toBeNull();
    expect(emergencyNoOf('siamraj-sql:OPL6912010')).toBeNull();
  });
});

describe('ช่องที่ขาด = บันทึกไม่ได้', () => {
  it('ไม่กรอกอะไร = ขาดทุกช่องบังคับ', () => {
    const r = parseEmergencyInput({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(['รหัสไซต์', 'ตำแหน่ง', 'จำนวนคน', 'วันที่ต้องการ', 'สถานที่ทำงาน', 'เพศ', 'อายุ', 'รายได้', 'ใบขับขี่']);
  });
  it('กรอกครบ · อายุมีขั้นเดียวก็ได้ · รายได้มีจุลภาค', () => {
    const r = parseEmergencyInput({
      site_code: '69lbdl9999',
      position: 'พนักงานขับรถส่วนกลาง',
      headcount: '1',
      required_date: '2026-12-05',
      work_place: 'อำเภอเมืองสมุทรปราการ จ.สมุทรปราการ',
      gender: 'ไม่จำกัด',
      age_min: '',
      age_max: '55',
      income: '15,000',
      license: 'ท.2',
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.site_code).toBe('69LBDL9999');
      expect(r.value.income).toBe(15000);
      expect(r.value.age_min).toBeNull();
    }
  });
  it('อายุกลับด้าน / เพศ "ไม่ระบุ" ไม่ผ่าน (ตัวจับคู่ถือว่าขาดเพศ)', () => {
    const r = parseEmergencyInput({ gender: 'ไม่ระบุ', age_min: 50, age_max: 20 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(expect.arrayContaining(['เพศ', 'อายุ']));
    expect(EMERGENCY_GENDERS).not.toContain('ไม่ระบุ');
  });
  it('รายการใบขับขี่สองฝั่งเท่ากัน', () => {
    expect([...CLIENT_LICENSES]).toEqual([...SERVER_LICENSES]);
  });
});

describe('ไม่นับในตัวเลขหน้าภาพรวม (เจ้าของ "ไม่นับไปก่อน")', () => {
  it('feed ค่าเริ่ม = ไม่ใส่ใบฉุกเฉิน · ผู้เรียกที่ต้องเห็นขอเอง', () => {
    const lib = readFileSync('api/_lib/siamrajUnitRequests.ts', 'utf8');
    expect(lib).toContain('if (!options.withEmergency) return dropClosedFromCache(outcome);');
    for (const f of ['api/_handlers/matching-list.ts', 'api/_lib/applyScriptFacts.ts', 'api/_lib/lumosPushRetryWorker.ts', 'api/_lib/matchPrecomputeWorker.ts']) {
      expect(readFileSync(f, 'utf8'), f).toContain('withEmergency: true');
    }
    for (const f of [
      'api/_handlers/siamraj-unit-requests.ts',
      'api/_handlers/home-overview.ts',
      'api/_handlers/recruit-overview.ts',
      'api/_lib/homeTopicReportSql.ts',
      'api/_handlers/office-team.ts',
      'api/_handlers/matching-flow-summary.ts',
    ]) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('withEmergency');
    }
  });
  it('เปิดใบเดียวด้วย id ได้เสมอ (จับคู่ · ส่ง AI · หน้าใบขอ)', () => {
    const lib = readFileSync('api/_lib/siamrajUnitRequests.ts', 'utf8');
    expect(lib).toContain('if (isEmergencyId(id)) {');
  });
});

describe('ทางเข้าบนจอ', () => {
  it('ปุ่มอยู่หน้าจับคู่งาน · แก้/ปิดใบจากหัวใบ · เส้นลงทะเบียนแล้ว', () => {
    const page = readFileSync('src/pages/matching/MatchingPage.tsx', 'utf8');
    expect(page).toContain('data-testid="emergency-request-new"');
    expect(page).toContain('data-testid="emergency-request-edit"');
    expect(page).toContain('data-testid="emergency-request-close"');
    expect(readFileSync('api/_handlers/registry.ts', 'utf8')).toContain("'/api/emergency-requests': emergencyRequestsHandler");
  });
});

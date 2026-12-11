/**
 * บัญชีหลาย BU เพิ่ม/นำเข้าผู้สมัครเข้ากล่องลอยได้ทุก BU ของตัวเอง (10 ธ.ค. 2569)
 * เดิมบังคับ BU หลัก — BU หลัก LBA + BU เพิ่ม LBD เพิ่มชื่อกล่องที่มีลิงก์แค่ LBD ไม่ได้ ขึ้น "กล่องนี้ยังไม่มีประกาศ"
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxBuFor, noStandalonePostingMessage, NO_STANDALONE_POSTING_MESSAGE } from '../../api/_lib/standaloneEntryPosting';
import { codeScope } from '../../api/_lib/departmentScope';
import { boxBuOptionsFor } from '../../src/lib/userBuPick';

const read = (f: string) => readFileSync(f, 'utf8');

describe('server: BU ของกล่องลอย', () => {
  it('BU เดียว = ตัวนั้น ไม่สนค่าที่ส่งมา', () => {
    expect(boxBuFor(codeScope('LBD'), 'SN')).toEqual({ bu: 'LBD', allowed: ['LBD'] });
  });
  it('หลาย BU = เลือกได้เฉพาะ BU ของตัวเอง', () => {
    const scope = codeScope('LBA', ['SN', 'LBD']);
    expect(boxBuFor(scope, 'lbd').bu).toBe('LBD');
    expect(boxBuFor(scope, 'LBA').bu).toBe('LBA');
    expect(boxBuFor(scope, 'LM').bu).toBeNull();
    expect(boxBuFor(scope, '').bu).toBeNull();
  });
  it('admin = ทุก BU แต่ต้องเลือก', () => {
    expect(boxBuFor({ mode: 'all' }, 'LM').bu).toBe('LM');
    expect(boxBuFor({ mode: 'all' }, undefined).bu).toBeNull();
  });
  it('ไม่มีสิทธิ์ BU = ไม่ได้', () => {
    expect(boxBuFor({ mode: 'none' }, 'LBD').bu).toBeNull();
  });
  it('ข้อความบอก BU ที่ยังไม่มีลิงก์', () => {
    expect(noStandalonePostingMessage('LBA', ['LBA', 'LBD'])).toBe('กล่องนี้ยังไม่มีลิงก์สมัครของ LBA — กด Gen link ของกล่องนี้ใน LBA ก่อน หรือเลือก BU อื่น');
    expect(noStandalonePostingMessage('LBD', ['LBD'])).toBe('กล่องนี้ยังไม่มีลิงก์สมัครของ LBD — กด Gen link ของกล่องนี้ใน LBD ก่อน');
    expect(noStandalonePostingMessage(null, [])).toBe(NO_STANDALONE_POSTING_MESSAGE);
  });
});

describe('จอ: ตัวเลือก BU ตรงกับ server', () => {
  it('หลาย BU = BU หลัก + BU เพิ่ม · BU เดียว = ตัวเดียว · admin = ทุก BU', () => {
    expect(boxBuOptionsFor({ role: 'supervisor', department_code: 'LBA', extra_department_codes: ['SN', 'DS', 'LM', 'LBD'] })).toEqual(['LBA', 'SN', 'DS', 'LM', 'LBD']);
    expect(boxBuOptionsFor({ role: 'staff', department_code: 'LBD', extra_department_codes: [] })).toEqual(['LBD']);
    expect(boxBuOptionsFor({ role: 'admin', department_code: 'LBD' })).toHaveLength(5);
  });
  it('ทั้งสองป๊อปใช้ตัวเดียวกัน · ทั้งสอง handler ใช้ boxBuFor', () => {
    for (const f of ['src/components/recruit-rm/AddApplicantDialog.tsx', 'src/components/recruit-rm/ImportApplicantsDialog.tsx']) {
      expect(read(f)).toContain('const boxBuOptions = boxBuOptionsFor(user);');
      expect(read(f)).toContain('...boxBuOptions.map((bu) => ({ value: bu, label: bu }))');
    }
    for (const f of ['api/_handlers/job-applications.ts', 'api/_handlers/job-applications-import.ts']) {
      expect(read(f)).toContain('boxBuFor(await loadUserDepartmentScope(req.user)');
      expect(read(f)).not.toContain('entryDept.code ?? ((APP_DEPARTMENT_CODES');
    }
  });
  it('หาผู้สมัครเพิ่มของกล่อง: BU = BU ที่กล่องมีลิงก์ ∩ BU ของบัญชี · ตัวเดียวส่งตัวนั้น', () => {
    const d = read('src/components/jobs/BoxRecruitLaneDialog.tsx');
    expect(d).toContain('const buChoices = (box?.bus ?? []).filter((b) => myBus.includes(b));');
    expect(d).toContain('departmentCode: seesAllBu ? bu : buChoices[0],');
    expect(d).not.toContain("user?.role === 'admin' || !user?.department_code");
  });
});

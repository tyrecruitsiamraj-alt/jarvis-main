/**
 * BU ของใบที่เพิ่ม/นำเข้าเข้ากล่องลอย = BU ของกล่อง (เจ้าของ 11 ธ.ค. 2569 "ก็มันมาจากกล่องลอยหนิ")
 * เดิม: บัญชีหลาย BU ถูกบังคับ BU หลัก (LBA) — กล่องที่มีลิงก์แค่ LBD เพิ่มชื่อไม่ได้
 * ตอนนี้: ตัวเลือก = BU ที่กล่องมีลิงก์ ∩ BU ของบัญชี (ไม่มี = BU ของบัญชี) · ตัวเดียว = ใช้เลย · หลายตัว = เลือก
 * กล่องยังไม่มีลิงก์ = สร้างที่เก็บชื่อให้เลย ไม่ต้อง Gen link ก่อน (เจ้าของ 11 ธ.ค. 2569)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxBuFor } from '../../api/_lib/standaloneEntryPosting';
import { codeScope } from '../../api/_lib/departmentScope';
import { boxBuChoicesFor } from '../../src/lib/userBuPick';

const read = (f: string) => readFileSync(f, 'utf8');
const multi = codeScope('LBA', ['SN', 'DS', 'LM', 'LBD']);

describe('server: BU มาจากกล่อง', () => {
  it('กล่องมีลิงก์ BU เดียว = ใช้ BU นั้นเลย ไม่ต้องเลือก (เคสจริง: บัญชี LBA+LBD · กล่องมีลิงก์แค่ LBD)', () => {
    expect(boxBuFor(multi, '', ['LBD'])).toEqual({ bu: 'LBD', choices: ['LBD'] });
    expect(boxBuFor({ mode: 'all' }, undefined, ['lbd'])).toEqual({ bu: 'LBD', choices: ['LBD'] });
  });
  it('กล่องมีลิงก์หลาย BU = ต้องเลือก (ห้ามเดา) · เลือกได้เฉพาะ BU ที่กล่องมี', () => {
    expect(boxBuFor(multi, '', ['LBA', 'LBD']).bu).toBeNull();
    expect(boxBuFor(multi, 'LBA', ['LBA', 'LBD']).bu).toBe('LBA');
    expect(boxBuFor(multi, 'SN', ['LBA', 'LBD']).bu).toBeNull();
  });
  it('กล่องยังไม่มีใน BU ของบัญชี = ใช้ BU ของบัญชี (บัญชี BU เดียวไม่ต้องเลือก · หลาย BU เลือก)', () => {
    expect(boxBuFor(codeScope('LBA'), '', ['LBD'])).toEqual({ bu: 'LBA', choices: ['LBA'] });
    expect(boxBuFor(codeScope('LBA'), '', [])).toEqual({ bu: 'LBA', choices: ['LBA'] });
    expect(boxBuFor(codeScope('LBD'), '', ['LBA', 'LBD'])).toEqual({ bu: 'LBD', choices: ['LBD'] });
    expect(boxBuFor(multi, '', []).bu).toBeNull();
    expect(boxBuFor(multi, 'LM', []).bu).toBe('LM');
    expect(boxBuFor({ mode: 'none' }, 'LBD', ['LBD']).choices).toEqual([]);
  });
  it('ไม่มีลิงก์ = สร้างที่เก็บชื่อของกล่อง (ประกาศเปล่า ไม่มีลิงก์) เฉพาะกล่องที่เปิดใช้', () => {
    const lib = read('api/_lib/standaloneEntryPosting.ts');
    expect(lib).toContain('export async function ensureStandaloneEntryPosting(');
    expect(lib).toContain("where code = $1 and is_active)");
    expect(lib).not.toContain('NO_STANDALONE_POSTING_MESSAGE');
  });
});

describe('จอ: ตรงกับ server', () => {
  const multiUser = { role: 'supervisor', department_code: 'LBA', extra_department_codes: ['SN', 'DS', 'LM', 'LBD'] };
  it('boxBuChoicesFor = ลิงก์ของกล่อง ∩ BU ของบัญชี', () => {
    expect(boxBuChoicesFor(multiUser, ['LBD'])).toEqual(['LBD']);
    expect(boxBuChoicesFor(multiUser, ['LBA', 'LBD'])).toEqual(['LBA', 'LBD']);
    expect(boxBuChoicesFor({ role: 'staff', department_code: 'LBA', extra_department_codes: [] }, ['LBD'])).toEqual(['LBA']);
    expect(boxBuChoicesFor(multiUser, [])).toEqual(['LBA', 'SN', 'DS', 'LM', 'LBD']);
    expect(boxBuChoicesFor({ role: 'admin', department_code: null }, ['LM'])).toEqual(['LM']);
  });
  it('3 ป๊อปโชว์ช่อง BU เฉพาะกล่องหลาย BU · ตัวเดียวส่งตัวนั้น', () => {
    const add = read('src/components/recruit-rm/AddApplicantDialog.tsx');
    expect(add).toContain('const seesAllBu = buChoices.length > 1;');
    expect(add).toContain("department_code: seesAllBu ? boxBu : (buChoices[0] ?? null)");
    const imp = read('src/components/recruit-rm/ImportApplicantsDialog.tsx');
    expect(imp).toContain('const seesAllBu = buChoices.length > 1;');
    expect(imp).toContain('departmentCode: boxKind ? (seesAllBu ? boxBu : (buChoices[0] ?? null)) : null,');
    const lane = read('src/components/jobs/BoxRecruitLaneDialog.tsx');
    expect(lane).toContain('const buChoices = boxBuChoicesFor(user, box?.bus ?? []);');
    expect(lane).toContain('departmentCode: seesAllBu ? bu : buChoices[0],');
  });
  it('server สองเส้นใช้ boxBuFor กับ BU ของลิงก์กล่อง', () => {
    for (const f of ['api/_handlers/job-applications.ts', 'api/_handlers/job-applications-import.ts']) {
      expect(read(f)).toContain('boxBuFor(await loadUserDepartmentScope(req.user)');
      expect(read(f)).toContain('await boxPostingBus(');
    }
  });
});

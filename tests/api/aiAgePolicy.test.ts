// @vitest-environment node
/**
 * อายุที่ AI ไม่โทร แยกตาม BU (เจ้าของ 30 พ.ย. 2569 "ปรับเรื่องอายุที่จะไม่ส่งโทรหน่อย ขอหน้าตั้งค่าหน่อย" · Choice "แยกตาม BU")
 * 🔴 ด่าน: ค่าเริ่ม = 58 ทุก BU (เหมือนเดิมเป๊ะ) · เว้นว่าง = ไม่กัน · ค่าขยะไม่ทำให้หลุดไปโทรคนที่ตั้งไว้ว่าไม่โทร
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_AI_AGE_POLICY,
  aiAgeBuOf,
  ageOkSql,
  isOverAgeFor,
  normalizeAiAgePolicy,
  overAgeReasonFor,
  setCurrentAiAgePolicy,
} from '../../src/lib/aiAgePolicy';
import { isOverAge, overAgeReason } from '../../src/lib/applicantAge';
import { SETTINGS_GROUP_TABS, SETTINGS_TAB_LABEL } from '../../src/lib/settingsNav';

const code = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const policy = normalizeAiAgePolicy({ fallback: 60, byBu: { LBD: 55, LBA: null, LM: 58, DS: 58, SN: 65 } });

afterEach(() => setCurrentAiAgePolicy(DEFAULT_AI_AGE_POLICY));

describe('ค่าเริ่ม = พฤติกรรมเดิม', () => {
  it('58 ทุก BU และใบที่ไม่รู้ BU', () => {
    expect(DEFAULT_AI_AGE_POLICY.fallback).toBe(58);
    expect(Object.values(DEFAULT_AI_AGE_POLICY.byBu)).toEqual([58, 58, 58, 58, 58]);
    expect(code('migrations/204_ai_age_policy.sql')).toContain('{"fallback":58,"byBu":{"LBD":58,"LBA":58,"LM":58,"DS":58,"SN":58}}');
  });

  it('ข้อมูลเสีย/ว่าง = ค่าเริ่ม ไม่ใช่ "ไม่กัน"', () => {
    expect(normalizeAiAgePolicy(null)).toEqual(DEFAULT_AI_AGE_POLICY);
    expect(normalizeAiAgePolicy('x')).toEqual(DEFAULT_AI_AGE_POLICY);
    expect(normalizeAiAgePolicy({ byBu: { LBD: 'abc', LBA: 7, LM: 120 } }).byBu).toMatchObject({ LBD: 58, LBA: 58, LM: 58 });
  });

  it('เว้นว่าง = ไม่กัน (null)', () => {
    expect(normalizeAiAgePolicy({ fallback: '', byBu: { LBD: null } })).toMatchObject({ fallback: null, byBu: { LBD: null } });
  });
});

describe('ตัดสินตาม BU ของใบ', () => {
  it('รหัส ERP แปลงเป็น BU ของค่า', () => {
    expect(aiAgeBuOf('LML')).toBe('LM');
    expect(aiAgeBuOf('dsl')).toBe('DS');
    expect(aiAgeBuOf('SNJ')).toBe('SN');
    expect(aiAgeBuOf('LBD')).toBe('LBD');
    expect(aiAgeBuOf('')).toBeNull();
    expect(aiAgeBuOf('XYZ')).toBeNull();
  });

  it('LBD 55 · LBA ไม่กัน · SN 65 · ไม่รู้ BU ใช้ 60', () => {
    expect(isOverAgeFor(55, 'LBD', policy)).toBe(true);
    expect(isOverAgeFor(54, 'LBD', policy)).toBe(false);
    expect(isOverAgeFor(90, 'LBA', policy)).toBe(false);
    expect(isOverAgeFor(64, 'SNJ', policy)).toBe(false);
    expect(isOverAgeFor(65, 'SNJ', policy)).toBe(true);
    expect(isOverAgeFor(59, null, policy)).toBe(false);
    expect(isOverAgeFor(60, null, policy)).toBe(true);
    expect(isOverAgeFor(null, 'LBD', policy)).toBe(false);
  });

  it('เหตุผลบอกเลขของ BU นั้น', () => {
    expect(overAgeReasonFor('LBD', policy)).toBe('อายุ 55 ปีขึ้นไป AI ไม่โทร');
    expect(overAgeReasonFor(null, policy)).toBe('อายุ 60 ปีขึ้นไป AI ไม่โทร');
  });

  it('isOverAge ของหน้าเว็บใช้ค่าที่ตั้งล่าสุด', () => {
    expect(isOverAge(56, 'LBD')).toBe(false);
    setCurrentAiAgePolicy(policy);
    expect(isOverAge(56, 'LBD')).toBe(true);
    expect(overAgeReason('LBD')).toBe('อายุ 55 ปีขึ้นไป AI ไม่โทร');
  });

  it('SQL: ไม่รู้อายุผ่าน · แต่ละ BU ใช้เลขตัวเอง · ไม่กัน = ผ่าน', () => {
    const sql = ageOkSql('a.age', 'b.bu', policy);
    expect(sql.startsWith('(a.age is null or ')).toBe(true);
    expect(sql).toContain("when 'LBD' then 55");
    expect(sql).toContain("when 'SN' then 65");
    expect(sql).toContain('else 60');
    expect(sql).toContain(', true)'); // ค่าไม่กัน (null) → coalesce เป็นผ่าน
  });
});

describe('หน้าตั้งค่า', () => {
  it('แท็บอยู่กลุ่มอัตโนมัติ ถัดจากโทรซ้ำ', () => {
    const auto = SETTINGS_GROUP_TABS.automation;
    expect(auto.indexOf('aiAge')).toBe(auto.indexOf('callRetry') + 1);
    expect(SETTINGS_TAB_LABEL.aiAge).toBe('อายุที่ AI ไม่โทร');
  });

  it('API ลงทะเบียน · admin แก้ · จดบันทึก', () => {
    expect(code('api/_handlers/registry.ts')).toContain("'/api/ai-age-policy'");
    const h = code('api/_handlers/ai-age-policy.ts');
    expect(h).toContain("req.user?.role !== 'admin'");
    expect(h).toContain("action: 'ai-age-policy.update'");
  });
});

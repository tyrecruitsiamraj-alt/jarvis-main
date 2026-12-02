/**
 * รายชื่อรอลงงาน: พิมพ์ค้น ≥ 2 ตัว = ค้นทุกวัน (เจ้าของ 2 ธ.ค. 2569 "ทำให้ค้นหาได้หน่อย ตอนนี้มันติดวัน")
 * + หน้าผู้สมัคร/การติดต่อ: "วันที่สมัคร" → "วันที่กรอก" (เจ้าของ 2 ธ.ค. 2569)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('รายชื่อรอลงงาน ค้นทุกวัน', () => {
  const page = read('src/pages/matching/ErpBoardPage.tsx');
  it('คำค้น ≥ 2 ตัว โหลดการ์ดช่วงแรกสุด–ล่าสุดของทุกเดือน', () => {
    expect(page).toContain('const searchAll = filters.q.trim().length >= 2;');
    expect(page).toContain('searchAll && allRange');
    expect(page).toContain('`from=${allRange.from}&to=${allRange.to}`');
  });
  it('โหลดใหม่เฉพาะตอนเข้า/ออกโหมดค้น ไม่ใช่ทุกตัวอักษร · ป้ายบอกว่าค้นทุกวัน', () => {
    expect(page).toContain('}, [overview, selectionKey, rev, searchAll]);');
    expect(page).toContain("{searchAll ? 'ค้นทุกวัน' : selectedLabel || '—'}");
  });
});

describe('วันที่กรอก แทน วันที่สมัคร', () => {
  it('ตาราง · ตัวกรอง · ป๊อปผู้สมัคร', () => {
    expect(read('src/components/recruit-rm/RmTable.tsx')).toContain('>วันที่กรอก</th>');
    expect(read('src/components/recruit-rm/RmWorkspace.tsx')).toContain("label: 'วันที่กรอก',");
    expect(read('src/components/recruit-rm/ApplicantInfoPanel.tsx')).toContain('<Field label="วันที่กรอก">');
  });
});

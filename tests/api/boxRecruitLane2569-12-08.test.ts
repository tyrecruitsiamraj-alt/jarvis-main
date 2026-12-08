// @vitest-environment node
/**
 * หาผู้สมัครเพิ่มของกล่องลอย (เจ้าของ 8 ธ.ค. 2569 Choice "ทำ" + "ก็ส่งให้โทรแบบ ทักทายไง")
 * ค้นอย่างเดียว → ติ๊กคน → เข้ากล่องผ่านการนำเข้า (กติกาเดียวกับไฟล์ Excel) → ตัวส่งอัตโนมัติโทรบททักทาย
 * ข้อมูลในเทสต์เป็นชื่อสมมติทั้งหมด
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOX_LANE_CHANNEL, laneMatchToImportRow, splitThaiName } from '../../src/lib/boxLaneRows';
import { IMPORT_COLUMNS, importRowsFromJson } from '../../src/lib/applicantImport';

describe('ชื่อ → ชื่อ/นามสกุล', () => {
  it('ตัดคำนำหน้า · ไม่มีนามสกุล = ว่าง', () => {
    expect(splitThaiName('นาย ทดสอบ สมมติ')).toEqual({ first: 'ทดสอบ', last: 'สมมติ' });
    expect(splitThaiName('นางสาวตัวอย่าง ใจดี มีสุข')).toEqual({ first: 'ตัวอย่าง', last: 'ใจดี มีสุข' });
    expect(splitThaiName('Mr. Test Sample')).toEqual({ first: 'Test', last: 'Sample' });
    expect(splitThaiName('สมมติ')).toEqual({ first: 'สมมติ', last: '' });
  });
});

describe('คนที่ค้นเจอ → แถวนำเข้า', () => {
  it('ตำแหน่งที่สนใจ = ชื่อกล่อง · เพศเป็นคำไทย · อายุ 0 = ว่าง', () => {
    const row = laneMatchToImportRow({ full_name: 'นาย ทดสอบ สมมติ', phone_number: ' 0800000000 ', age: 35, sex: 'M' }, 'พนักงานขับรถ');
    expect(row).toEqual({ first_name: 'ทดสอบ', last_name: 'สมมติ', phone: '0800000000', age: 35, gender: 'ชาย', position_interest: 'พนักงานขับรถ' });
    expect(laneMatchToImportRow({ full_name: 'ก ข', phone_number: null, age: 0, sex: 'female' }, 'แม่บ้าน')).toMatchObject({ age: '', gender: 'หญิง', phone: '' });
    expect(laneMatchToImportRow({ full_name: 'ก ข', phone_number: '1', age: null, sex: null }, 'x').gender).toBe('');
  });
  it('ช่องทางของใบตามกองที่เจอ', () => {
    expect(BOX_LANE_CHANNEL.irecruit).toBe('iRecruit');
    expect(BOX_LANE_CHANNEL.so_recruit).toBe('So Recruit');
  });
  it('แถว JSON → ตารางหัวคอลัมน์เดียวกับไฟล์ Excel (ตัวอ่านเดิมใช้ต่อได้)', () => {
    const t = importRowsFromJson([{ first_name: 'ทดสอบ', phone: '0800000000', age: 30, gender: 'ชาย', extra: 'ไม่ใช้' }, null]);
    expect(t[0]).toEqual(IMPORT_COLUMNS.map((c) => c.header));
    const i = (k: string) => IMPORT_COLUMNS.findIndex((c) => c.key === k);
    expect(t[1][i('first_name')]).toBe('ทดสอบ');
    expect(t[1][i('age')]).toBe(30);
    expect(t[1][i('last_name')]).toBe('');
    expect(t[2].every((v) => v === '')).toBe(true);
    expect(t[1]).toHaveLength(IMPORT_COLUMNS.length);
  });
});

describe('ฝั่ง server + จอ', () => {
  const lane = readFileSync('api/_handlers/matching-recruit-lane.ts', 'utf8');
  it('กล่องค้นได้อย่างเดียว (ไม่ส่งคิวสัมภาษณ์) · กันเฉพาะไม่มีจังหวัด · ใบงานแทนจาก boxJob', () => {
    expect(lane).toContain("if (boxKind && wantsSend) {\n      return sendError(res, 400, 'Bad request', BOX_LANE_NO_SEND);");
    expect(lane).toContain('boxKind ? await loadBoxJob(req.user, boxKind) : await getSiamrajUnitRequestById(');
    expect(lane).toContain("if (boxKind && blockers.includes('place'))");
    expect(lane).toContain('const blockedText = boxKind ? null : matchBlockedText(blockers);');
  });
  it('สิทธิ์กล่อง = มีประกาศเปิดใน BU ที่เห็น', () => {
    const box = readFileSync('api/_lib/boxJob.ts', 'utf8');
    expect(box).toMatch(/where job_id is null and standalone_kind = \$1 and status = 'open'[\s\S]*any\(\$2::text\[\]\)/);
  });
  it('นำเข้ารับแถว JSON แทนไฟล์ · จดที่มาใน audit', () => {
    const imp = readFileSync('api/_handlers/job-applications-import.ts', 'utf8');
    expect(imp).toContain('const jsonRows = Array.isArray(raw?.rows) ? (raw!.rows as unknown[]) : null;');
    expect(imp).toContain("...(jsonRows ? { source: 'box_search' } : {})");
  });
  it('ปุ่มบนการ์ดกล่อง + ป๊อปต้องติ๊ก PDPA ก่อนเข้ากล่อง', () => {
    const board = readFileSync('src/components/jobs/JobBoardView.tsx', 'utf8');
    expect(board).toContain('data-testid="standalone-find-more"');
    const dlg = readFileSync('src/components/jobs/BoxRecruitLaneDialog.tsx', 'utf8');
    expect(dlg).toContain('if (!consent) return setError(PDPA_CONSENT_REQUIRED_MESSAGE_STAFF);');
    expect(dlg).toContain('data-testid="box-lane-save"');
  });
});

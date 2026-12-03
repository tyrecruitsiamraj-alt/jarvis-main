// @vitest-environment node
/**
 * โพสต์เอง: เรียงกลุ่มที่ลิงก์เรามีคนคลิกมากขึ้นก่อน (เจ้าของ 3 ธ.ค. 2569 "โพสต์เอง เรียงกลุ่มที่มีคนคลิกเยอะขึ้นมาให้หน่อย")
 * เฉพาะโพสต์เอง (Gen link / Autopost ลำดับเดิม) · คลิกเท่ากัน = ลำดับเดิม · รอยอดคลิกก่อนค่อยขึ้นรายการ (แถวไม่กระโดด)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

describe('โพสต์เอง เรียงกลุ่มตามคลิก', () => {
  const picker = read('src/components/jobs/SoGroupPicker.tsx');
  it('เรียงคลิกมากก่อน · เท่ากันคงลำดับเดิม · ยอดยังไม่มา = ขึ้นกำลังโหลด', () => {
    expect(picker).toContain('.sort((a, b) => b.c - a.c || a.i - b.i)');
    expect(picker).toContain('const waitClicks = sortByClicks && !oursDone;');
    expect(picker).toContain('กำลังโหลดยอดคลิก…');
  });
  it('เปิดเฉพาะโพสต์เอง', () => {
    expect(read('src/components/jobs/ManualPostPanel.tsx')).toContain('onChange={setPicked} sortByClicks />');
    expect(read('src/components/jobs/GenApplyLinkDialog.tsx')).not.toContain('sortByClicks');
    expect(read('src/components/jobs/AutopostDialog.tsx')).not.toContain('sortByClicks');
  });
});

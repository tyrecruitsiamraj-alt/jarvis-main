// @vitest-environment node
/**
 * ลงผลแล้วแถวบนจอเปลี่ยนทันที (เจ้าของ 4 ธ.ค. 2569 "กดลงผลก็ชอบค้าง")
 * วัดกับผู้สมัครทดสอบบนเว็บจริง: บันทึก 0.09 วิ ป๊อปปิด 0.2 วิ แต่แถวเปลี่ยนหลังโหลดรายชื่อใหม่ 6 วิ
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('ลงผลแล้วแก้แถวบนจอก่อน', () => {
  it('ป๊อปส่งค่าที่บันทึก · หน้าแก้แถวก่อนโหลดใหม่', () => {
    const dlg = readFileSync('src/components/recruit-rm/ApplicantContactDialog.tsx', 'utf8');
    expect(dlg).toContain('onSaved: (patch?: Partial<PublicApplication>) => void;');
    expect(dlg).toContain('last_contact_ok: ok,');
    expect(dlg).toContain('onSaved(patch);');
    const ws = readFileSync('src/components/recruit-rm/RmWorkspace.tsx', 'utf8');
    const i = ws.indexOf('if (patch && id) setRows((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));');
    expect(i).toBeGreaterThan(0);
    expect(ws.indexOf('load();', i)).toBeGreaterThan(i);
  });
});

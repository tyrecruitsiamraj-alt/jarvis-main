// @vitest-environment node
/**
 * ═══ เพิ่มผู้สมัครเข้ากล่องลอย (เจ้าของ 3 ธ.ค. 2569) ═══
 * "ตรงหน้าเพิ่มชื่อสมัคร เพิ่มตำแหน่งเป็น ขับรถนายไทย / ขับรถนายต่างชาติ / ขับรถส่วนกลาง / Valet-Parking ฯลฯ กล่องลอย"
 * ช่องตำแหน่งมีกล่องลอยทุกประเภทที่เปิดอยู่ · เลือกแล้ว server ผูกประกาศล่าสุดของกล่อง (posting_id) · BU = BU ของประกาศ
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseStandaloneKind, pickStandaloneEntryPosting } from '../../api/_lib/standaloneEntryPosting';

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');

describe('รหัสกล่องที่รับ', () => {
  it('รหัสจริงของระบบผ่าน · ค่าแปลก/ว่าง = null', () => {
    expect(parseStandaloneKind('thai_executive')).toBe('thai_executive');
    expect(parseStandaloneKind(' k_795b158b ')).toBe('k_795b158b');
    expect(parseStandaloneKind('valet; drop table')).toBeNull();
    expect(parseStandaloneKind('')).toBeNull();
    expect(parseStandaloneKind(null)).toBeNull();
  });
});

describe('หาประกาศของกล่อง', () => {
  const fake = (rows: unknown[]) => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    return {
      calls,
      client: { query: async (sql: string, params: unknown[]) => (calls.push({ sql, params }), { rows }) } as never,
    };
  };

  it('ประกาศล่าสุดของกล่องที่ไม่ผูกใบขอ · คนล็อก BU ได้แค่ BU ตัวเอง', async () => {
    const f = fake([{ id: 'p-1', department_code: 'LBD', label: 'ผู้บริหารคนไทย', no_ai_call: false }]);
    const got = await pickStandaloneEntryPosting(f.client, 'thai_executive', 'LBD');
    expect(got?.id).toBe('p-1');
    expect(f.calls[0].params).toEqual(['thai_executive', 'LBD']);
    expect(f.calls[0].sql).toMatch(/p\.job_id is null and p\.standalone_kind = \$1/);
    expect(f.calls[0].sql).toMatch(/\$2::text is null or upper\(btrim\(p\.department_code\)\) = upper\(\$2\)/);
    expect(f.calls[0].sql).toMatch(/order by p\.created_at desc/);
  });

  it('กล่องที่ยังไม่มีประกาศ = null (API ตอบให้ Gen link ก่อน ไม่บันทึกแบบหลุดกล่อง)', async () => {
    expect(await pickStandaloneEntryPosting(fake([]).client, 'government', null)).toBeNull();
  });
});

describe('ต่อสายครบทั้งฟอร์มและ API', () => {
  const api = read('api/_handlers/job-applications.ts');
  const form = read('src/components/recruit-rm/AddApplicantDialog.tsx');

  it('API ผูก posting_id + BU ของประกาศ ในธุรกรรมเดียวกับ insert · ผูกใบขอแล้วไม่ใช้กล่อง', () => {
    expect(api).toContain('const standaloneKind = v.job_id ? null : parseStandaloneKind(b.standalone_kind)');
    expect(api).toMatch(/set posting_id = \$2, department_code = coalesce\(nullif\(btrim\(\$3\), ''\), a\.department_code\)/);
    expect(api).toContain('await ensureStandaloneEntryPosting(client, standaloneKind, boxBu,');
  });

  it('ช่องตำแหน่งมีกล่องลอยที่เปิดอยู่ทุกประเภท · กล่องที่ AI ไม่โทรเลือกส่ง AI ไม่ได้', () => {
    expect(form).toContain('activeKinds.map((k) => ({');
    // 4 ธ.ค. 2569 เจ้าของ 'เอาคำว่า กล่องลอยออก' — ชื่อกล่องอย่างเดียว ค้นด้วยคำว่ากล่องลอยยังเจอ
    expect(form).toContain('label: k.label,');
    expect(form).toContain("keywords: 'กล่องลอย',");
    expect(form).toContain('standalone_kind: pickedKind?.code ?? null');
    expect(form).toContain('disabled={kindNoAi}');
  });
});

// @vitest-environment node
/**
 * กล่องลอย: เพิ่ม/นำเข้าผู้สมัครเข้ากล่อง (เจ้าของ 2 ธ.ค. 2569 Choice · ทำ 8 ธ.ค. 2569)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(f, 'utf8');

describe('นำเข้า Excel เข้ากล่องลอย', () => {
  const h = read('api/_handlers/job-applications-import.ts');
  it('server: กล่องผูกประกาศล่าสุดของกล่อง · ดูทุก BU ต้องเลือก BU · ไม่มีประกาศ = สร้างที่เก็บชื่อตอนบันทึก (11 ธ.ค. 2569) · ขั้นดูตัวอย่างไม่เขียนฐาน', () => {
    expect(h).toContain('const standaloneKind = jobId ? null : parseStandaloneKind(raw?.standalone_kind);');
    expect(h).toContain("if (standaloneKind && !boxBu) return sendError(res, 400, 'Bad request', 'เลือก BU ของกล่องก่อน');");
    expect(h).toContain('? await pickStandaloneEntryPosting(boxDb, standaloneKind, boxBu)');
    expect(h).toContain(': await ensureStandaloneEntryPosting(boxDb, standaloneKind, boxBu,');
    expect(h).toContain('if (standaloneKind && !dryRun && !boxPosting)');
    expect(h).toMatch(/if \(ins\[0\]\?\.id && boxPosting\) \{[\s\S]*?set posting_id = \$2/);
  });
  it('หน้าจอ: ช่อง "เข้ากล่องลอย" + BU ของกล่อง · ส่งกล่องเฉพาะตอนบันทึก', () => {
    const d = read('src/components/recruit-rm/ImportApplicantsDialog.tsx');
    expect(d).toContain('ariaLabel="เข้ากล่องลอย"');
    expect(d).toContain("standaloneKind: job ? null : boxKind || null,");
    expect(read('src/lib/applicationImportApi.ts')).toContain('standalone_kind: input.standaloneKind');
  });
});

describe('เปิดจากรายชื่อของกล่อง = ฟอร์มเลือกกล่องไว้ให้', () => {
  it('หน้าผู้สมัครที่กรองกล่องเดียวส่ง kindCode ให้ฟอร์มเพิ่ม/นำเข้า', () => {
    const ws = read('src/components/recruit-rm/RmWorkspace.tsx');
    expect(ws).toContain("jobs.length === 1 && jobs[0].startsWith('standalone:')");
    expect(ws.match(/kindCode=\{filteredKindCode\}/g)?.length).toBe(2);
    expect(read('src/components/recruit-rm/AddApplicantDialog.tsx')).toContain('setJobPick(job?.id ?? (kindCode ? `${KIND_PREFIX}${kindCode}` : NO_JOB));');
  });
});

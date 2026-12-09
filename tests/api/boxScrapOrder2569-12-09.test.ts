// @vitest-environment node
/**
 * กล่องลอยสั่ง Scrap ด้วยเลขกล่องแทนเลขใบขอ (เจ้าของ 8 ธ.ค. 2569 Choice "ใช้เลขกล่องแทนเลขใบขอ" · ทำ 9 ธ.ค. 2569)
 * fixture เป็นข้อมูลสมมติทั้งหมด
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxJobIdOfRequestNo, boxRequestNo, parseBoxRequestNo } from '../../src/lib/boxRequestNo';
import { boxScrapSnapshot, type BoxJob } from '../../api/_lib/boxJob';
import { scrapJobIdOf } from '../../api/_lib/scrapCandidates';
import { soSnapshotError } from '../../src/lib/soScraping';

const read = (f: string) => readFileSync(f, 'utf8');

const box: BoxJob = {
  id: 'standalone:driver_exec',
  request_no: null,
  staff_title_name: 'ขับรถผู้บริหาร',
  job_description_code_1: 'พนักงานขับรถผู้บริหาร (ตัวอย่าง)',
  location_address: 'อาคารสมมติ ชลบุรี',
  department_code: 'LBD',
  standalone_kind: 'driver_exec',
  box_label: 'ขับรถผู้บริหาร',
  posting_id: '00000000-0000-4000-8000-000000000001',
  province: 'ชลบุรี',
  detail: 'รายละเอียดสมมติ',
};

describe('เลขกล่อง', () => {
  it('BOX-<BU>-<ประเภท> ตัวใหญ่ · ไม่ชนเลขใบขอ · แปลงกลับได้', () => {
    expect(boxRequestNo('lbd', 'driver_exec')).toBe('BOX-LBD-DRIVER_EXEC');
    expect(parseBoxRequestNo('box-lbd-driver_exec')).toEqual({ bu: 'LBD', kind: 'driver_exec' });
    expect(boxJobIdOfRequestNo('BOX-LBD-DRIVER_EXEC')).toBe('standalone:driver_exec');
    expect(parseBoxRequestNo('LBD6912001')).toBeNull();
    expect(boxRequestNo(null, 'driver_exec')).toBeNull();
    expect(boxRequestNo('LBD', 'ขับรถ')).toBeNull();
  });
  it('รายชื่อ Scrap ของเลขกล่อง → คีย์การ์ดกล่อง · เลขใบขอเดิมไม่เปลี่ยน', () => {
    expect(scrapJobIdOf('BOX-LBD-DRIVER_EXEC')).toBe('standalone:driver_exec');
    expect(scrapJobIdOf('lbd6912001')).toBe('siamraj-sql:LBD6912001');
  });
});

describe('ใบสั่ง Scrap ของกล่อง', () => {
  it('ตำแหน่ง/จังหวัด/รายละเอียดจากประกาศกล่อง · จำนวน = ที่สั่ง · ไม่เชื่อตำแหน่งที่จอส่ง', () => {
    const snap = boxScrapSnapshot(box, { position: 'อย่างอื่น', scrape_target: 15, scrape_connector_ids: ['c1', ''], scrape_worker: ' RM-X ' });
    expect(snap).toEqual({
      position: 'ขับรถผู้บริหาร',
      location: 'ชลบุรี',
      qty: 15,
      scrape_target: 15,
      job_description: 'พนักงานขับรถผู้บริหาร (ตัวอย่าง)\nรายละเอียดสมมติ',
      scrape_connector_ids: ['c1'],
      scrape_worker: 'RM-X',
    });
    expect(soSnapshotError('scraping', snap)).toBeNull();
  });
  it('ไม่ใส่จำนวน = ขาดจำนวนคน (So Scraping ใช้ qty)', () => {
    expect(soSnapshotError('scraping', boxScrapSnapshot(box, {}))).toContain('จำนวนคน');
  });
  it('เส้นสั่งงาน: กล่องสั่ง Scrap ได้ด้วยเลขกล่อง · Autopost ที่ไม่ใช่ phone-box ยังสั่งไม่ได้', () => {
    const h = read('api/_handlers/matching-job-postings.ts');
    expect(h).toContain("const boxKind = isBox && requestType === 'scraping' ? boxKindOf(jobId) : null;");
    expect(h).toContain('const boxScrapNo = boxJob ? boxRequestNo(boxJob.department_code, boxJob.standalone_kind) : null;');
    expect(h).toContain('const jobSnapshot = boxJob ? boxScrapSnapshot(boxJob, screenSnapshot) : screenSnapshot;');
    expect(h).toContain('requestNo: boxScrapNo ?? getString(body.request_no) ?? getString(body.requestNo),');
  });
});

describe('รายชื่อ Scrap กลับเข้ากล่อง', () => {
  const lib = read('api/_lib/scrapCandidates.ts');
  const h = read('api/_handlers/scrap-candidates.ts');
  it('ใบของกล่องเทียบด้วยประกาศที่ผูก (ใบกล่องไม่มี job_id)', () => {
    expect(lib).toContain("coalesce(a.job_id, (select 'standalone:' || p.standalone_kind from ${POSTINGS_TBL} p where p.id = a.posting_id and p.job_id is null))");
    expect(lib).toContain('where k.job_key = any($1::text[]) and a.phone_e164 = any($2::text[])');
  });
  it('เก็บเข้ากล่อง = ใบไม่มี job_id แล้วผูก posting_id/BU ของประกาศกล่อง', () => {
    expect(lib).toContain("job_id: box ? '' : job.id,");
    expect(lib).toContain('const posting = await pickStandaloneEntryPosting(client, box.kind, box.bu);');
  });
  it('สิทธิ์เลขกล่อง = BU ที่เห็น · การ์ดกล่องหาเลขจากประกาศล่าสุดของกล่อง', () => {
    expect(h).toContain('if (box) return buSet === null || buSet.includes(box.bu);');
    expect(h).toContain('return job ? boxRequestNo(job.department_code, kind) : null;');
    expect(h).toContain('const boxJob = await loadBoxJob(req.user, box.kind, box.bu);');
  });
});

describe('หน้าจอ', () => {
  it('ป๊อปกล่อง = ฟอร์มเดียวกับใบขอ (Autopost + Scrap · ไม่มีโพสต์เอง) · ขาดจังหวัดบอกให้แก้ประกาศกล่อง', () => {
    const d = read('src/components/jobs/AutopostDialog.tsx');
    expect(d).toContain('<OrderPostButton key={`standalone:${box.kind}`} job={boxPseudoJob(box)} box={box} defaultKind="autopost" onSent={onSent} />');
    const o = read('src/components/jobs/OrderPostButton.tsx');
    expect(o).toContain("KIND_OPTIONS.filter((o) => !box || o.value !== 'manual')");
    expect(o).toContain("const scrapMissing = box ? (boxProvince ? [] : ['จังหวัดหรือที่ทำงาน']) : soScrapMissing(job, title);");
  });
  it('การ์ดกล่องมีกล่อง Scrap · ป๊อปทำอะไรไปแล้วของกล่องเห็นคำสั่ง Scrap', () => {
    expect(read('src/components/jobs/BoardCardActions.tsx')).toContain('{manualOnly ? null : (');
    expect(read('src/components/jobs/JobPostActionsDialog.tsx')).toContain(".filter((x) => !standalone || x.key !== 'autopost')");
    expect(read('api/_lib/jobPostActions.ts')).toContain('const [links, orders] = await Promise.all([loadLinks(jobId), loadOrders(jobId)]);');
  });
});

describe('พื้นที่ของกล่อง (ประกาศล่าสุดที่มีจังหวัดหรือที่ทำงาน)', () => {
  const post = (o: Record<string, unknown>) => ({ status: 'open', province: null, locationText: null, createdAt: '2026-12-01T00:00:00Z', ...o }) as never;
  it('ข้ามประกาศล่าสุดที่ไม่มีพื้นที่ · จังหวัดก่อนที่ทำงาน · ประกาศปิดไม่นับ', async () => {
    const { boxScrapPlaceOf } = await import('../../src/components/jobs/OrderPostButton');
    expect(boxScrapPlaceOf([post({ createdAt: '2026-12-03T00:00:00Z' }), post({ locationText: 'เขตตัวอย่าง', createdAt: '2026-12-02T00:00:00Z' })])).toBe('เขตตัวอย่าง');
    expect(boxScrapPlaceOf([post({ province: 'จังหวัดตัวอย่าง', locationText: 'เขตตัวอย่าง' })])).toBe('จังหวัดตัวอย่าง');
    expect(boxScrapPlaceOf([post({ status: 'closed', province: 'จังหวัดตัวอย่าง' })])).toBeNull();
    expect(boxScrapPlaceOf([])).toBeNull();
  });
  it('server เลือกประกาศด้วยกติกาเดียวกัน', () => {
    expect(read('api/_lib/boxJob.ts')).toContain("order by (coalesce(btrim(p.province), '') <> '' or coalesce(btrim(p.location_text), '') <> '') desc, p.created_at desc limit 1");
  });
});

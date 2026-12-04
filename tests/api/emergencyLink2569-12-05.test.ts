// @vitest-environment node
/**
 * ใบฉุกเฉินขั้น 2: ผูกกับใบขอจริงเมื่อ ERP ออกเลข (เจ้าของ 4 ธ.ค. 2569 Choice "ผูกให้อัตโนมัติ" · migration 208)
 * ตรงใบเดียว = ผูกเอง · ตรงหลายใบ = ให้คนเลือก (ไม่เดา) · ใบที่เปิดอยู่ก่อนวันคีย์ไม่นับ (เป็นตำแหน่งอื่นของไซต์เดียวกัน)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkCandidatesOf, positionMatches, type RealJobLite } from '../../api/_lib/emergencyLink';

// รูปเดียวกับ feed จริง: ERP เก็บงาน 1 "ขับรถ" + งาน 2 "ส่วนกลาง" · ไซต์มีใบเปิดอยู่ก่อนแล้ว (ข้อมูลสมมติ)
const real = (over: Partial<RealJobLite>): RealJobLite => ({
  id: 'siamraj-sql:OPL6912099',
  request_no: 'OPL6912099',
  site_code: '69LBDL9999',
  request_date: '2026-12-05',
  job_description_code_1: 'ขับรถ',
  job_description_code_2: 'ส่วนกลาง',
  status: 'open',
  ...over,
});
const emg = { site_code: '69LBDL9999', position: 'พนักงานขับรถส่วนกลาง', createdYmd: '2026-12-04' };

describe('ตำแหน่งตรงไหม', () => {
  it('งาน 1 + งาน 2 ของ ERP ต้องอยู่ในตำแหน่งที่คีย์', () => {
    expect(positionMatches('พนักงานขับรถส่วนกลาง', 'ขับรถ', 'ส่วนกลาง')).toBe(true);
    expect(positionMatches('พนักงานขับรถ ส่วนกลาง', 'ขับรถ', 'ส่วนกลาง')).toBe(true);
    expect(positionMatches('พนักงานขับรถส่วนกลาง', 'ขับรถ', 'รถผู้บริหาร')).toBe(false);
    expect(positionMatches('แม่บ้าน', 'ขับรถ', null)).toBe(false);
    expect(positionMatches('พนักงานขับรถ', '', null)).toBe(false);
  });
});

describe('ใบจริงที่ตรง', () => {
  it('ใบเดียว = ผูกได้', () => {
    const c = linkCandidatesOf(emg, [real({})]);
    expect(c.map((x) => x.request_no)).toEqual(['OPL6912099']);
  });
  it('ใบที่เปิดก่อนวันคีย์เกิน 1 วัน / คนละไซต์ / ใบพรี / ปิดแล้ว / ผูกไปแล้ว = ไม่นับ', () => {
    const c = linkCandidatesOf(
      emg,
      [
        real({ id: 'siamraj-sql:OLD', request_no: 'OLD', request_date: '2026-12-02' }),
        real({ id: 'siamraj-sql:OTHER', request_no: 'OTHER', site_code: '69LBDL0001' }),
        real({ id: 'siamraj-pre:LBD6912001', request_no: 'LBD6912001' }),
        real({ id: 'siamraj-sql:CLOSED', request_no: 'CLOSED', status: 'closed' }),
        real({ id: 'siamraj-sql:TAKEN', request_no: 'TAKEN' }),
        real({ id: 'siamraj-sql:DAYBEFORE', request_no: 'DAYBEFORE', request_date: '2026-12-03' }),
      ],
      new Set(['siamraj-sql:TAKEN']),
    );
    expect(c.map((x) => x.request_no)).toEqual(['DAYBEFORE']);
  });
  it('ตรงหลายใบ = ส่งรายการทั้งหมด (ไม่เลือกให้)', () => {
    const c = linkCandidatesOf(emg, [real({}), real({ id: 'siamraj-sql:OPL6912100', request_no: 'OPL6912100' })]);
    expect(c).toHaveLength(2);
  });
});

describe('ผูกแล้วย้ายของ · ไม่แตะระบบนอก', () => {
  const lib = readFileSync('api/_lib/emergencyLink.ts', 'utf8');
  it('ย้ายใบสมัคร/ผลติดต่อ/ประกาศ · ไม่ย้ายคิว Lumos และคำขอโพสต์ของ So Scraping', () => {
    expect(lib).toContain("{ table: 'public_job_applications', idCol: 'id' }");
    expect(lib).toContain("{ table: 'recruit_postings', idCol: 'id' }");
    expect(lib).not.toMatch(/table: 'lumos_/);
    expect(lib).not.toMatch(/table: 'job_posting_requests'/);
    expect(lib).not.toMatch(/table: 'so_scraping_comment_leads'/);
  });
  it('ธุรกรรมมี lock_timeout · จด id ที่ย้ายไว้ถอยได้ · ของที่งอกทีหลังตามย้ายทุกรอบ', () => {
    expect(lib).toContain("set local lock_timeout = '3s'");
    expect(lib).toContain('link_result = $4::jsonb');
    expect(lib).toContain('async function relinkLateRows()');
  });
  it('เปิดเลขใบฉุกเฉินที่ผูกแล้ว = ได้ใบจริง · ผูกด้วยมือได้เฉพาะใบที่ระบบเสนอ', () => {
    expect(readFileSync('api/_lib/siamrajUnitRequests.ts', 'utf8')).toContain('if (linked) return getSiamrajUnitRequestById(linked, departmentScope, options);');
    expect(readFileSync('api/_handlers/emergency-requests.ts', 'utf8')).toContain('(cur.link_candidates ?? []).find((c) => c.id === body.link_to)');
  });
});

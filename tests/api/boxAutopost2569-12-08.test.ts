// @vitest-environment node
/**
 * กล่องลอยสั่ง Autopost ผ่าน phone-box (เจ้าของ 2 ธ.ค. 2569 Choice "สั่ง Autopost ได้" · ทำ 8 ธ.ค. 2569)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxAutopostCaption } from '../../src/components/jobs/AutopostDialog';

const read = (f: string) => readFileSync(f, 'utf8');

describe('server', () => {
  const h = read('api/_handlers/matching-job-postings.ts');
  it('กล่องลอย: สิทธิ์ = มีประกาศเปิดของกล่องใน BU ตัวเอง · ลิงก์ต้องเป็นของประกาศกล่อง · ได้แค่ Autopost ผ่าน phone-box', () => {
    expect(h).toContain("if (!jobId.startsWith(BOX_PREFIX)) return isSiamrajRequestInScope(user, jobId);");
    expect(h).toContain("where l.code = $1 and p.job_id is null and p.standalone_kind = $2 and p.status = 'open' limit 1");
    // 9 ธ.ค. 2569: Scrap ของกล่องใช้เลขกล่องได้ (boxScrapOrder2569-12-09) · Autopost ยังต้อง phone-box
    expect(h).toContain("if (isBox && requestType !== 'content' && requestType !== 'scraping') return sendError(res, 400, 'Bad request', BOX_AUTOPOST_ONLY_PHONE_BOX);");
    expect(h).toContain("if (isBox && !boxScrapNo) return sendError(res, 400, 'Bad request', BOX_AUTOPOST_ONLY_PHONE_BOX);");
    expect(h).not.toContain('isSiamrajRequestInScope(req.user,');
  });
  it('ยอดบนการ์ดกล่องนับคำสั่ง Autopost ของกล่องด้วย', () => {
    expect(read('api/_lib/jobPostActions.ts')).toContain('orders.filter((o) => isKind(o.job_id))');
  });
});

describe('หน้าจอ', () => {
  it('ข้อความร่างของกล่อง = ชื่อ + รายละเอียดประกาศล่าสุด + ลิงก์สมัคร', () => {
    const p = { title: 'ขับรถผู้บริหาร (ตัวอย่าง)', detail: 'รายละเอียดสมมติ' } as never;
    expect(boxAutopostCaption(p, 'ผู้บริหารคนไทย', '{{LINK}}')).toBe('ขับรถผู้บริหาร (ตัวอย่าง)\n\nรายละเอียดสมมติ\n\nสมัครงาน {{LINK}}');
    expect(boxAutopostCaption(null, 'ผู้บริหารคนไทย', '{{LINK}}')).toBe('ผู้บริหารคนไทย\n\nสมัครงาน {{LINK}}');
  });
  it('ป๊อปกล่อง: บัญชีเฉพาะ phone-box · ไม่มีประกาศ = บอกให้ Gen link ก่อน · ไม่ประกาศใบขอ/ไม่บันทึกข้อความต่อใบ', () => {
    const d = read('src/components/jobs/AutopostDialog.tsx');
    expect(d).toContain('accounts: oRaw.accounts.filter((a) => a.phoneBox)');
    expect(d).toContain("['ประกาศของกล่อง — กด Gen link ของกล่องก่อน']");
    expect(d).toContain('const noteKey = box ? null : unitRequestNoteKey(job);');
    expect(d).toContain("if (!posting && box) throw new Error('กล่องนี้ยังไม่มีประกาศ — กด Gen link ของกล่องก่อน');");
  });
  it('การ์ดกล่องลอย: กล่อง Autopost เปิดป๊อปสั่งงานของกล่อง · มี Scrap แล้ว (9 ธ.ค. 2569 เลขกล่อง)', () => {
    const v = read('src/components/jobs/JobBoardView.tsx');
    expect(v).toContain('setAutopostBox({ kind: k.code, label: k.label');
    expect(read('src/components/jobs/BoardCardActions.tsx')).toContain('{manualOnly ? null : (');
  });
});

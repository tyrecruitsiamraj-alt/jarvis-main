// @vitest-environment node
/**
 * ═══ ไล่หน้าช้าทั้งระบบ (เจ้าของ 3 ธ.ค. 2569 "แก้ให้เปิดหน้าครั้งแรกเร็วขึ้น · ไล่เช็คทุกหน้าเลยว่าหน้าไหนช้าอีก") ═══
 * วัดบนเว็บจริง: ดูแลหลังเริ่มงานโหลดสายติดตามทั้งตาราง 15 MB (ใช้จริง ~11 สาย) · กล่องงานโหลดประกาศพร้อมลิงก์ทุกตัว 3.7 MB
 * + ป้ายสถานะ Autopost/Scrap พร้อมข้อความโพสต์เต็ม 1.5 MB · JSON ทั้งเว็บบีบอัดระดับต่ำสุด
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { collapsePostingLinks, type RecruitPostingLink } from '../../src/lib/recruitPostings';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const link = (over: Partial<RecruitPostingLink>): RecruitPostingLink => ({
  id: crypto.randomUUID(), channelId: 'c', channelLabel: 'Facebook', code: 'abc', note: 'n', hitCount: 0, createdAt: '2026-12-01T03:00:00Z', ...over,
});

describe('ประกาศแบบย่อของการ์ดกล่องงาน', () => {
  it('รวมลิงก์ป้ายเดียวกัน: คลิกรวม · เวลา+คนของลิงก์ล่าสุด · ป้ายว่างแยกกอง', () => {
    const p = collapsePostingLinks({
      links: [
        link({ hitCount: 5, createdAt: '2026-12-01T03:00:00Z', createdByName: 'a@x' }),
        link({ hitCount: 7, createdAt: '2026-12-02T03:00:00Z', createdByName: 'เจมส์' }),
        link({ channelLabel: null, hitCount: 2 }),
      ],
    });
    expect(p.links).toHaveLength(2);
    const fb = p.links.find((l) => l.channelLabel === 'Facebook')!;
    expect(fb.hitCount).toBe(12);
    expect(fb.createdAt).toBe('2026-12-02T03:00:00Z');
    expect(fb.createdByName).toBe('เจมส์');
    expect(fb.code).toBe('');
    expect(p.links.find((l) => l.channelLabel === null)!.hitCount).toBe(2);
  });
  it('เกิน 3 ช่องทาง = 3 ช่องทางแรกตามเดิม + แถว "อื่น ๆ" แถวเดียว · คลิกรวม/ล่าสุดเท่าเดิม', () => {
    const links = ['A', 'B', 'C', 'D', 'E'].map((label, i) =>
      link({ channelLabel: label, hitCount: i + 1, createdAt: `2026-12-0${i + 1}T03:00:00Z`, createdByName: `คน${label}` }),
    );
    const out = collapsePostingLinks({ links }).links;
    expect(out.map((l) => l.channelLabel)).toEqual(['A', 'B', 'C', 'อื่น ๆ']);
    expect(out[3].hitCount).toBe(4 + 5);
    expect(out[3].createdAt).toBe('2026-12-05T03:00:00Z');
    expect(out[3].createdByName).toBe('คนE');
  });
  it('ยอดคลิกรวมของใบเท่าเดิม', () => {
    const links = [link({ hitCount: 3 }), link({ hitCount: 4, channelLabel: 'LINE' }), link({ hitCount: 1 })];
    const sum = (ls: RecruitPostingLink[]) => ls.reduce((s, l) => s + l.hitCount, 0);
    expect(sum(collapsePostingLinks({ links }).links)).toBe(sum(links));
  });
  it('API ?slim=1 · กล่องงานขอแบบย่อ · ป้าย Autopost/Scrap ไม่ส่งข้อความโพสต์', () => {
    expect(read('api/_handlers/recruit-postings.ts')).toContain("getQuery(req, 'slim') === '1' ? items.map(collapsePostingLinks) : items");
    expect(read('src/components/jobs/JobBoardView.tsx')).toContain('fetchRecruitPostings({ slim: true })');
    const mjp = read('api/_handlers/matching-job-postings.ts');
    expect(mjp).toContain('job_snapshot: boardSnapshotOf(it.job_snapshot)');
    expect(mjp).toContain("for (const k of ['sent_via', 'account_name', 'post_mode'])");
  });
});

describe('ดูแลหลังเริ่มงาน ขอเฉพาะสายหัวข้อของตัวเอง', () => {
  it('API กรองหัวข้อ/กลุ่มที่ฐาน · หน้าเว็บส่งหัวข้อ · ย้อนกลับขอเฉพาะกลุ่ม', () => {
    const api = read('api/_handlers/follow.ts');
    expect(api).toContain("if (topicFilter) out.push('btrim(f.topic) = $' + String(i++));");
    expect(api).toContain('[limit, offset, ...bandParams, buSet, ...extraParams]');
    const page = read('src/pages/aftercare/AftercarePage.tsx');
    expect(page).toContain('listFollowEntries({ topic: AFTERCARE_TOPIC })');
    expect(page).toContain('await listFollowEntries(p.follow_group_id ? { groupId: p.follow_group_id } : undefined)');
    expect(page).not.toContain('setAllEntries');
  });
});

describe('บีบอัด JSON', () => {
  it('nginx ระดับ 5 + บีบอัดแม้มาผ่าน proxy', () => {
    const conf = read('docker/nginx.conf');
    expect(conf).toContain('gzip_comp_level 5;');
    expect(conf).toContain('gzip_proxied any;');
  });
});

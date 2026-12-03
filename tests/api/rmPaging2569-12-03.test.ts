// @vitest-environment node
/**
 * ═══ หน้าผู้สมัคร/การติดต่อ/นัดหมาย โหลดทีละหน้า (เจ้าของ 3 ธ.ค. 2569 Choice "ทำทีละหน้าเต็มรูป") ═══
 * วัดจริง: รายชื่อทั้งก้อน 4.5 MB ถึงเครื่อง 4–14 วิ (server เตรียมเสร็จ 1–1.8 วิ) ⇒ server คิดเลขแล้วส่งแค่หน้าที่ดู
 * 🔴 เลขต้องเท่าโหมดเดิม ⇒ หน้าเว็บกับ server เรียกตัวคิดเดียวกัน (`rmListModel.ts`) · ทางถอย `?rows=full`
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { closedDaysOf, pageSizeOf, parseRmListState, shortCache } from '../../api/_lib/rmListPage';
import { buildRmListModel, type RmListState } from '../../src/lib/rmListModel';
import { CONTACT_CHIPS, EMPTY_RM_FILTERS, RM_TABS, isInRmTab } from '../../src/lib/recruitRm';
import { EMPTY_APPLICANT_FILTER_STATE } from '../../src/lib/applicantFilters';
import type { PublicApplication } from '../../src/lib/publicApplicationsApi';

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

describe('อ่านสภาพหน้าจอที่ส่งมา', () => {
  it('อ่านไม่ออก/ว่าง = ค่าเริ่มของหน้า (แท็บผู้สมัคร · กล่องสนใจ) ไม่ล้ม', () => {
    const s = parseRmListState('{bad json', new Date('2026-12-03T05:00:00Z'));
    expect(s.tab).toBe('candidates');
    expect(s.listViews).toEqual(['interested']);
    expect(s.filter).toEqual(EMPTY_APPLICANT_FILTER_STATE);
    expect(s.placeDay).toBe('2026-12-03');
    expect(parseRmListState(undefined).contactChip).toBe('all');
  });
  it('ค่าที่ไม่รู้จักถูกตัด · มี "ทั้งหมด" = ทั้งหมด · วันที่ต้องเป็น YYYY-MM-DD', () => {
    const s = parseRmListState(
      JSON.stringify({ tab: 'contact', listViews: ['interested', 'xxx', 'all'], dateFrom: '2026-12-01', dateTo: 'พรุ่งนี้', contactChip: 'nope', enteredSort: 'desc' }),
    );
    expect(s.tab).toBe('contact');
    expect(s.listViews).toEqual(['all']);
    expect(s.dateFrom).toBe('2026-12-01');
    expect(s.dateTo).toBeNull();
    expect(s.contactChip).toBe('all');
    expect(s.enteredSort).toBe('desc');
  });
  it('ขนาดหน้า/ช่วงใบปิด รับเฉพาะค่าที่หน้าเว็บมี', () => {
    expect(pageSizeOf('50')).toBe(50);
    expect(pageSizeOf('5000')).toBe(20);
    expect(closedDaysOf('90')).toBe(90);
    expect(closedDaysOf('7')).toBe(30);
  });
});

describe('แคชอายุสั้น', () => {
  it('ขอซ้อนกันรอก้อนเดียว · ล้มแล้วไม่จำ', async () => {
    const c = shortCache<number>(60_000);
    const load = vi.fn(async () => 1);
    await Promise.all([c('k', load), c('k', load)]);
    expect(load).toHaveBeenCalledTimes(1);
    const bad = vi.fn(async () => {
      throw new Error('x');
    });
    await expect(c('b', bad)).rejects.toThrow('x');
    await expect(c('b', bad)).rejects.toThrow('x');
    expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe('ตัวคิดเดียว', () => {
  const app = (over: Partial<PublicApplication>): PublicApplication =>
    ({ id: crypto.randomUUID(), full_name: 'ทดสอบ', phone: '0812345678', created_at: '2026-12-01T03:00:00Z', status: 'new', ...over }) as PublicApplication;
  const rows = [app({}), app({ claimed_by_me: true, claimed_at: '2026-12-02T03:00:00Z' } as Partial<PublicApplication>), app({ is_lead: true } as Partial<PublicApplication>)];
  const state: RmListState = {
    tab: 'candidates', listViews: ['all'], keyword: '', dateFrom: null, dateTo: null, filter: EMPTY_APPLICANT_FILTER_STATE,
    everyoneContact: false, everyoneView: false, jobAll: false, lockedJob: false, enteredSort: null,
    contactChip: 'all', appointmentChip: 'all', placeDay: '2026-12-03', placePick: null,
  };
  it('เลขต่อแท็บ = นิยามแท็บเดิม (isInRmTab) · ชุดที่โชว์อยู่ในแท็บนั้นจริง', () => {
    const m = buildRmListModel({ rows, state, rmFilters: EMPTY_RM_FILTERS, lookups: {}, now: new Date('2026-12-03T05:00:00Z'), contactChipIds: CONTACT_CHIPS.map((c) => c.id) });
    for (const t of RM_TABS) expect(m.tabCounts[t]).toBe(rows.filter((r) => isInRmTab(r, t)).length);
    expect(m.shown.every((r) => isInRmTab(r, 'candidates'))).toBe(true);
    expect(m.listViewCounts.all).toBe(m.shown.length);
    expect(m.dayRows).toEqual([]);
  });
});

describe('ต่อสายครบ', () => {
  it('server: ?paged=1 ใช้ตัวโหลดใบเดิม + ตัวคิดเดียวกับหน้าเว็บ · ใบขอชุดเดียวกับหน้ากล่องงาน', () => {
    const api = read('api/_handlers/job-applications.ts');
    expect(api).toContain("if (getString(req.query?.paged) === '1') return await listPage(req, res, scopedJobIds);");
    expect(api).toContain('items = await pageRowsCache(rowsKey, () => loadListItems(req, rowsQuery, scopedJobIds, serverTimer()));');
    expect(api).toContain('const model = buildRmListModel({');
    expect(api).toContain('readUnitRequestListThroughCache({ limit: 500, departmentScope: scope })');
  });
  it('หน้าเว็บ: ใช้โหมดทีละหน้าเมื่อไม่ใช่ ?bucket / Scrap / ใบเดียว · รอบแรกเปิดเฉพาะ ?rows=paged (เทียบเลขก่อน)', () => {
    const ws = read('src/components/recruit-rm/RmWorkspace.tsx');
    expect(ws).toContain("const pagedMode = !bucket && !scrapMode && !jobAll && searchParams.get('rows') === 'paged';");
    expect(ws).toContain('const jobLookups = useMemo(() => buildRmJobLookups(jobs), [jobs]);');
    expect(ws).toContain('buildRmListModel({ rows, state: listState');
  });
});

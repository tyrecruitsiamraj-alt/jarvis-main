/**
 * QA ทั้งระบบ 12 ธ.ค. 2569 กลุ่มบั๊ก (docs/qa-2569-12-12.md ข้อ 1–15) — ข้อมูลสมมติทั้งหมด
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { assignmentKeyOfJobRef } from '../../api/_lib/lumosDispatch';
import { appliedAgoText } from '../../src/lib/recruitRm';
import { callAtForPreference } from '../../src/lib/callTimePreference';
import { nextMorningBangkok } from '../../api/_lib/lumosDispatch';
import { MATCH_BLOCKED_PREFIX, matchBlockedText } from '../../src/lib/matchProximity';

const src = (p: string) => readFileSync(p, 'utf8');

describe('ข้อ 2 · หาผู้สมัครเพิ่มของกล่องลอยไม่ปนข้าม BU', () => {
  it('คีย์จำผลของกล่องลอยมีเลขประกาศ · ตัวถอดสเปกใช้คีย์เดียวกัน', () => {
    const h = src('api/_handlers/matching-recruit-lane.ts');
    expect(h).toContain("`${jobId}#${String((job as Record<string, unknown>).posting_id ?? '')}`");
    expect(h).toContain('{ owner, refresh, cacheKey }');
    const a = src('api/_lib/candidateSpecAnalyzer.ts');
    expect(a).toContain('const cacheKey = options?.cacheKey ?? jobId;');
    expect(a).toContain('specCache.set(cacheKey,');
  });
});

describe('ข้อ 3 + 11 · ใบสั่ง Scrap ของกล่องลอย', () => {
  it('เลข BOX-<BU>-<ประเภท> เช็กสิทธิ์ด้วย BU ในเลข', () => {
    const h = src('api/_handlers/matching-job-postings.ts');
    expect(h).toContain('const boxNo = parseBoxRequestNo(jobId);');
    expect(h).toContain('return boxRequestNoInScope(user, boxNo.bu);');
  });
  it('กล่องมีประกาศหลาย BU ต้องเลือก BU ก่อน — ระบบไม่เดาให้', () => {
    const h = src('api/_handlers/matching-job-postings.ts');
    expect(h).toContain('(await boxOpenBus(req.user, boxKind)).length > 1');
    expect(h).toContain('BOX_SCRAP_PICK_BU');
    const ui = src('src/components/jobs/OrderPostButton.tsx');
    expect(ui).toContain('so-scrap-box-bu');
    expect(ui).toContain('bu: box ? scrapBu : null');
  });
});

describe('ข้อ 4 + 15 · เพดานวันละ 2 ครั้งต่อเบอร์', () => {
  it('เช็กอีกครั้งตอนยิงจริง (ส่วนที่ 1 ของตัวยิงซ้ำ) · อ่านไม่ได้ = รอ ไม่ยิง', () => {
    const w = src('api/_lib/lumosPushRetryWorker.ts');
    expect(w).toMatch(/if \(today === null\) \{\s+run\.waiting \+= 1;\s+continue;/);
    expect(w).toContain('await postponePush(row.id, await cappedCallAt(row.person_ref, now));');
    expect(w).toContain('await replanRetry(r.id, await cappedCallAt(r.person_ref, now));');
  });
  it('เลื่อนไปพรุ่งนี้แล้ว 09:00 อยู่นอกช่วงที่ผู้สมัครเลือก = ไปต้นช่วงนั้น', () => {
    const now = new Date('2026-12-12T15:00:00+07:00');
    const morning = nextMorningBangkok(now);
    expect(morning.toISOString()).toBe('2026-12-13T02:00:00.000Z');
    const d = src('api/_lib/lumosDispatch.ts');
    expect(d).toContain('return callAtForPreference(pref, morning) ?? morning;');
    expect(d).toContain('const capAt = (await cappedCallAt(item.personRef)).toISOString();');
    // ช่วงเช้ารวม 09:00 แล้ว = ไม่ต้องขยับ · ไม่ได้เลือก = 09:00
    expect(callAtForPreference(undefined, morning)).toBeNull();
  });
});

describe('ข้อ 5 + 6 · เวลาที่ AI จะโทรเสร็จ', () => {
  it('สายที่เลื่อนข้ามวันยังนับในคิว', () => {
    expect(src('api/_lib/lumosDispatch.ts')).toContain('q.next_attempt_at > now()');
  });
  it('อ่านคิวไม่ได้ = ยังเว้นช่องเวลาของก้อนนี้ ไม่ยิงพร้อมกัน', () => {
    expect(src('api/_lib/lumosDispatch.ts')).toContain('pace = { now, startAt, backlogToday: 0, backlogNext: 0 };');
  });
  it('ปุ่มส่งที่คนกดเป็นก้อนเว้นช่องเวลา · ตัวส่งอัตโนมัติไม่เว้น (ข้อเคาะ 9 ธ.ค.)', () => {
    expect(src('api/_handlers/lumos-dispatch.ts')).toContain('{ autoPush: true, pace: true }');
    expect(src('api/_handlers/matching-recruit-lane.ts')).toContain('result, { pace: true })');
    expect(src('api/_handlers/matching-selection-recall.ts')).toContain('toSend, { pace: true })');
    expect(src('api/_lib/matchPrecomputeWorker.ts')).toContain('await enqueueLumosInterviewForRecall(job, result);');
  });
  it('นำเข้า Excel ส่ง AI แบบเว้นช่องเวลา', () => {
    expect(src('api/_handlers/job-applications-import.ts')).toContain('{ autoPush: true, pace: true }');
  });
});

describe('ข้อ 7 · ป้าย "วันนี้" = วันปฏิทินไทย', () => {
  const now = new Date('2026-12-12T10:43:00+07:00');
  it('เมื่อวานแต่ไม่ถึง 24 ชม. = ไม่ถึง 1 วัน ไม่ใช่วันนี้', () => {
    expect(appliedAgoText('2026-12-11T16:00:00+07:00', now)).toBe('ไม่ถึง 1 วัน');
  });
  it('วันเดียวกัน = วันนี้ · ครบ 24 ชม. = นับวัน · ไม่มีวันที่ = null', () => {
    expect(appliedAgoText('2026-12-12T08:00:00+07:00', now)).toBe('วันนี้');
    expect(appliedAgoText('2026-12-10T09:00:00+07:00', now)).toBe('2 วัน');
    expect(appliedAgoText(null, now)).toBeNull();
  });
});

describe('ข้อ 8 · มือถือ: แถวสวิตช์ AI อยู่ใต้แท็บ', () => {
  it('order-4 บนมือถือ (เดิม order-2 อยู่เหนือแท็บ)', () => {
    const f = src('src/pages/follow/FollowPage.tsx');
    expect(f).toContain('order-4 flex min-w-0 basis-full flex-wrap items-center gap-3 md:order-3');
    expect(f).not.toContain('order-2 flex shrink-0 items-center gap-3 md:order-3');
  });
});

describe('ข้อ 9 · Pre-Check ใบ ERP ไม่ครบ', () => {
  it('ข้อความใบขาดขึ้นต้นด้วยหัวเดียวกัน · จอแยกจากค้นหาล้ม ไม่มีปุ่มลองใหม่', () => {
    expect(matchBlockedText(['place'])?.startsWith(MATCH_BLOCKED_PREFIX)).toBe(true);
    const p = src('src/pages/matching/PreCheckPage.tsx');
    expect(p).toContain('jobMatchErrorById[jobDetail.id]?.startsWith(MATCH_BLOCKED_PREFIX)');
    expect(p).toContain('precheck-match-blocked');
  });
});

describe('ข้อ 12 · ใบล่วงหน้า/ใบฉุกเฉิน', () => {
  it('คีย์เจ้าหน้าที่ประจำใบ: ใบจริง = เลขเปล่า · ใบล่วงหน้า = id เต็ม', () => {
    expect(assignmentKeyOfJobRef('siamraj-sql:OPL6912001')).toBe('OPL6912001');
    expect(assignmentKeyOfJobRef('siamraj-pre:OPL6912001')).toBe('siamraj-pre:OPL6912001');
    expect(assignmentKeyOfJobRef('standalone:driver')).toBeNull();
  });
  it('ทุกทางส่ง AI ใช้คีย์ใหม่ · ใบฉุกเฉินไม่ถาม ERP', () => {
    const d = src('api/_lib/lumosDispatch.ts');
    expect(d).not.toContain('attachInterviewAdminPhone(items, requestNoFromJobRef(');
    expect(src('api/_lib/applyScriptFacts.ts')).toContain('!parsed.no.startsWith(EMERGENCY_NO_PREFIX)');
  });
});

describe('ข้อ 1 · Autopost ขึ้นจริงกี่กลุ่ม', () => {
  it('การ์ด Autopost บอกขึ้นจริง/ไม่สำเร็จ และจองบรรทัดไว้ตอนยังไม่โหลด', () => {
    const t = src('src/components/home-standard/HsOrdersTab.tsx');
    expect(t).toContain("sub={x.key === 'autopost' ? <AutopostPostedLine base={base} /> : undefined}");
    expect(t).toContain('ขึ้นจริง — กลุ่ม');
  });
});

describe('ข้อ 13 · webhook phone-box', () => {
  it('ผลที่มาช้าตอบเหตุจริง ไม่ใช่ duplicate event_id', () => {
    const h = src('api/_handlers/phone-box-webhook.ts');
    expect(h).toContain("note: 'stale: งานนี้จบแล้ว ไม่รับสถานะที่ยังไม่จบ'");
    expect(h).toContain("logWarn('phone-box.webhook.stale'");
    expect(h).not.toContain('for (const r of stale) duplicates.add(r);');
  });
});

describe('ข้อ 10 · แท็บการสั่งงานนับตาม BU ของคนสั่งทั้งแท็บ (เจ้าของเลือก 12 ธ.ค. 2569)', () => {
  it('เส้นยอดรายใบขอรับ doer=1&bu= แล้วกรองตามแผนกของคนกด Gen/คนสั่ง', () => {
    const h = src('api/_handlers/job-post-actions.ts');
    expect(h).toContain("one(req.query?.doer) === '1'");
    expect(h).toContain('listJobPostActions(allow, buSet)');
    const l = src('api/_lib/jobPostActions.ts');
    expect(l).toContain('upper(btrim(cu.department_code)) as doer_bu');
    expect(l).toContain('upper(btrim(u.department_code)) as doer_bu');
    expect(l).toContain('const byDoer = (bu: string | null) => doerBus === null || (bu !== null && doerBus.includes(bu));');
  });
  it('การ์ดรายใบขอใช้ยอดตาม BU ของคนสั่ง ไม่ตัดด้วยใบใน BU ของใบขอ', () => {
    const t = src('src/components/home-standard/HsOrdersTab.tsx');
    expect(t).toContain('fetchJobPostActions({ bu })');
    expect(t).toContain('Object.entries(byJob.d)');
    expect(t).not.toContain('.filter((r) => r.jobId && byJob[r.jobId])');
  });
  it('หน้าโพสต์ประกาศยังเรียกแบบเดิม (ไม่ส่ง doer = ทุกคน)', () => {
    expect(src('src/lib/jobPostActionsApi.ts')).toContain("const q = doer ? `?${new URLSearchParams({ doer: '1'");
  });
});

describe('ข้อ 16 — ใบ Scrap บนหน้าหลักไปตามเว็บที่ตามหลัง (ตรงกับภาพรวม)', () => {
  it('หน้าหลักมีกติกา Scrap ในตัวแยกช่องทาง', () => {
    expect(src('src/lib/homeOverviewFunnel.ts')).toMatch(/\^scrap\$/);
  });
});

describe('ข้อ 17 — Gen link นับเฉพาะลิงก์โพสต์เอง ชุดเดียวกับภาพรวม', () => {
  it('SQL ตัดลิงก์ที่ระบบสร้างตอนสั่ง Autopost ด้วยช่วงเวลาเดียวกับ jobPostLinkOrigin', async () => {
    const { manualLinkSql } = await import('../../src/lib/jobPostActions');
    const sql = manualLinkSql('l', 'p', 'orders_t');
    expect(sql).toContain("= 'Autopost' then false");
    expect(sql).toContain("= 'โพสต์เอง' then true");
    expect(sql).toContain("interval '300 seconds'");
    expect(sql).toContain("interval '60 seconds'");
    expect(sql).toContain('from orders_t ao');
  });
  it('งานรายคนใช้กติกานี้ทุกจุดที่นับ Gen link (ยอดรวม · รายการ · รายวัน · รายใบ · ความเคลื่อนไหว)', () => {
    const s = src('api/_handlers/staff-activity.ts');
    expect(s.match(/manualLinkSql\('l', 'p', ORDERS\)/g)?.length).toBe(5);
  });
});

describe('ข้อ 23 · ดูแลหลังเริ่มงาน เลยรอบโทร = นิยามเดียวสองหน้า', () => {
  it('ไม่มีแผน + เลยรอบ 3 วันยังไม่ลงผล = เลยรอบ · ปิดดูแลแล้วไม่นับ · หน้าหลักกับหน้าดูแลใช้ตัวเดียวกัน', async () => {
    const { aftercareOverduePeople } = await import('@/lib/aftercarePlanning');
    const now = new Date('2026-12-12T03:00:00Z');
    const person = (o: Record<string, unknown>) => ({ phone_e164: '+66810000001', full_name: 'สมมติ ทดสอบ', unit_name: null, site_code: '69LBD001', start_date: '2026-10-01', source: 'manual', from_follow_id: null, note: null, moved_by_name: null, closed_at: null, closed_reason: null, created_at: null, ...o }) as never;
    const list = [person({}), person({ phone_e164: '+66810000002', closed_at: '2026-11-01T00:00:00Z' })];
    expect(aftercareOverduePeople(list, new Map(), now)).toHaveLength(1);
    const page = readFileSync('src/pages/aftercare/AftercarePage.tsx', 'utf8');
    const home = readFileSync('src/components/home-standard/HomeStandardView.tsx', 'utf8');
    expect(page).toContain('aftercareOverduePeople(open, realPlans, now)');
    expect(home).toContain('aftercareOverduePeople(inBu, plans, now)');
  });
});

describe('ข้อ 22 · ช่วงของ Dashboard ครอบใบเปิดที่ต้องการคนเดือนหน้า', () => {
  it('ใบเปิดต้องการคน ก.พ. 2570 = ปลายช่วงขยายถึงสิ้น ก.พ. · ไม่มีใบเลยปีนี้ = จบสิ้นเดือนนี้เหมือนเดิม', async () => {
    const { resolveOpenStockTrendRange } = await import('@/lib/dashboard/buildDashboardData');
    const now = new Date('2026-12-12T03:00:00Z');
    const job = (required_date: string) => ({ id: `siamraj-sql:OPL69120${required_date.slice(5, 7)}`, required_date, request_date: '2026-12-11' }) as never;
    expect(resolveOpenStockTrendRange([job('2026-12-20')], now).to).toBe('2026-12-31');
    const r = resolveOpenStockTrendRange([job('2026-12-20'), job('2027-02-03')], now);
    expect(r.from).toBe('2026-01-01');
    expect(r.to).toBe('2027-02-28');
  });
});

describe('ข้อ 27 · หัวโพสต์ประกาศบอกว่าตัดใบสถานะอื่นออกกี่ใบ', () => {
  it('ใบเปิด − สถานะอื่น = เลขบนกล่อง', () => {
    const s = src('src/components/jobs/BoardReleaseHeader.tsx');
    expect(s).toContain('`เฉพาะกำลังดำเนินการสรรหา · ใบเปิด ${th(totalOpen)} − สถานะอื่น ${th(totalOpen - ledger.all)}`');
  });
});

describe('ข้อ 24 · 26 · ป้ายบอกเรื่องและหน่วย / นิยามอยู่ในพจนานุกรม', () => {
  it('ตาราง AI และคนโทร บอกว่าเป็นสายติดตาม (สาย) · การ์ดบน AI โทรแล้ว อ่านจากพจนานุกรม', async () => {
    expect(src('src/pages/HomeOverviewPage.tsx')).toContain('title="สายติดตาม · AI และคนโทร (สาย)"');
    const { METRICS } = await import('@/lib/metricDictionary');
    expect(METRICS['home.hero_ai_called'].unit).toBe('รายชื่อ');
    expect(src('src/components/home-standard/HomeStandardView.tsx')).toContain("METRICS['home.hero_ai_called'].label");
  });
});

describe('ข้อ 22 · รายการกล่องปิดแล้ว/ยกเลิก บอกอัตราที่อยู่ในใบสถานะอื่น', () => {
  it('อัตราบนกล่อง = อัตราในรายการ + บรรทัดใต้รายการ', () => {
    const s = src('src/pages/dashboard/SupervisorDashboard.tsx');
    expect(s).toContain('`ได้คนอีก ${movedPositions.toLocaleString(\'th-TH\')} อัตราอยู่ในใบที่ยังไม่ปิด`');
    expect(s).toContain('movedPositions = drill.rows.reduce((n, r) => n + r.positions, 0) - kept;');
  });
});

describe('ข้อ 16–17 · ช่องทางและ Gen link ตรงกันระหว่างหน้าหลักกับภาพรวม', () => {
  it('บอท LINE ที่ไม่มีป้ายช่องทาง = Tiktok · Tiktok Live ทั้งสองหน้า (เจ้าของ 9 พ.ย. ยืนยันซ้ำ 12 ธ.ค. 2569)', async () => {
    const home = await import('@/lib/homeOverviewFunnel');
    const ov = await import('@/lib/channelFunnel');
    const f = { channelLabel: null, referralSource: 'line_oa', sourceChannel: null } as never;
    expect(home.funnelChannelOf(f)).toBe('Tiktok');
    expect(ov.funnelChannelOf(f)).toBe('Tiktok Live');
    expect(ov.funnelPlaceOf(f).group).toBe('tiktok');
  });
  it('ภาพรวมดึงลิงก์ในกล่องลอยด้วย · ตารางลิงก์ขึ้น "ประกาศลอย"', () => {
    const api = src('api/_lib/jobPostActions.ts');
    expect(api).toContain("where (p.job_id is not null or p.standalone_kind is not null)");
    expect(src('src/components/dashboard-trends/topics/SelfLinksPanel.tsx')).toContain("r.jobId.startsWith(STANDALONE_JOB_PREFIX)");
  });
});

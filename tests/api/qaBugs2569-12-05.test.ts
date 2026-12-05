// @vitest-environment node
/**
 * QA + Review ทั้งระบบ 5 ธ.ค. 2569 (`docs/qa-2569-12-05.md`) — กลุ่ม Bug ข้อ 1–12 ที่แก้แล้ว
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeOntoCurrent } from '../../api/_lib/phoneBoxTracking';
import { parsePhoneBoxPost, type PhoneBoxTrackedPost } from '../../src/lib/phoneBoxPosts';

const read = (f: string) => readFileSync(f, 'utf8');

describe('ข้อ 1 · ฟอร์ม "ไม่ส่ง AI โทร" ห้ามถูกส่ง AI ทางกองรอเลือกวิธีโทร', () => {
  it('autoSendToAi มีเงื่อนไขเดียวกับตัวส่งอีก 2 ทาง', () => {
    expect(read('api/_lib/callChoiceWorker.ts')).toMatch(/async function autoSendToAi[\s\S]*?and \$\{notNoAiFormSql\('a'\)\}/);
  });
});

describe('ข้อ 2 · เพดาน AI โทรวันละ 2 ครั้ง', () => {
  const src = read('api/_lib/lumosDispatch.ts');
  it('แถวคิวที่ผลกลับมาแล้วไม่นับซ้ำกับกล่องผล', () => {
    expect(src).toContain('and (q.last_result_at is null or q.last_result_at < q.push_started_at)');
  });
  it('เบอร์เดียวหลายใบในรอบเดียว นับสายที่จะโทรวันนี้ด้วย', () => {
    expect(src).toContain("} else if (phone && channel === 'interview' && jobRef !== 'follow' && !item.scheduledFor) {");
    expect(src).toContain('callsToday.set(phone, (callsToday.get(phone) ?? 0) + 1);');
  });
});

describe('ข้อ 3 · ตัวอ่าน phone-box ไม่เขียนทับผลที่ webhook เพิ่งบันทึก', () => {
  const p = (over: Partial<PhoneBoxTrackedPost>): PhoneBoxTrackedPost => ({ request_id: 'jarvis-x-1', status: 'awaiting_executor', ...over }) as PhoneBoxTrackedPost;
  it('งานที่ในฐานเปลี่ยนระหว่างรอบ = เก็บของในฐาน · งานที่ไม่เปลี่ยน = ใช้ผลรอบนี้ · งานใหม่ = เติม', () => {
    const before = [p({ request_id: 'a' }), p({ request_id: 'b' })];
    const current = [p({ request_id: 'a', status: 'submitted', post_url: 'https://fb.com/1' }), p({ request_id: 'b' })];
    const after = [p({ request_id: 'a', status: 'preparing' }), p({ request_id: 'b', status: 'failed' }), p({ request_id: 'c' })];
    const out = mergeOntoCurrent(current, before, after);
    expect(out.map((x) => [x.request_id, x.status])).toEqual([
      ['a', 'submitted'],
      ['b', 'failed'],
      ['c', 'awaiting_executor'],
    ]);
  });
  it('เขียนในธุรกรรมที่ล็อกแถว + รอล็อกไม่เกิน 3 วิ (ตาราง So Scraping ใช้ร่วม)', () => {
    const src = read('api/_lib/phoneBoxTracking.ts');
    expect(src).toMatch(/async function savePosts[\s\S]*?set local lock_timeout = '3s'[\s\S]*?for update/);
  });
});

describe('ข้อ 4 · webhook สถานะจบแล้วไม่ถอยกลับ', () => {
  it('เหตุการณ์ "กำลังทำ" ที่มาหลังสถานะจบ = ข้าม', () => {
    expect(read('api/_handlers/phone-box-webhook.ts')).toContain('!PHONE_BOX_ACTIVE_STATUSES.has(cur as string) && PHONE_BOX_ACTIVE_STATUSES.has(String(it.status ?? \'\'))');
  });
});

describe('ข้อ 5 · นัด AI โทรรอบใหม่ทั้งชุด เช็ก BU รายใบ', () => {
  it('ส่งเฉพาะใบในสิทธิ์', () => {
    const src = read('api/_handlers/interview-restart.ts');
    expect(src).toContain('if (await isApplicationInWriteScope(req.user, r)) allowed.push(r.id);');
    expect(src).toContain('await scheduleInterviewRestart(allowed,');
  });
});

describe('ข้อ 6 · ตัวส่งอัตโนมัติโทรตามช่วงที่ผู้สมัครเลือก', () => {
  it('ตอนใส่รายได้ + กองรอเลือกวิธีโทร', () => {
    expect(read('api/_lib/incomeReadyDispatch.ts')).toContain('{ autoPush: true, respectCallTime: true }');
    expect(read('api/_lib/callChoiceWorker.ts')).toContain('{ autoPush: true, respectCallTime: true }');
  });
});

describe('ข้อ 9 · กล่องอายุเกินใช้อายุตาม BU ชุดเดียวกับตัวส่ง AI', () => {
  it('โหลดนโยบายก่อนคิดกล่อง', () => {
    expect(read('api/_handlers/job-applications.ts')).toMatch(/await loadAiAgePolicy\(\)[\s\S]{0,200}parseRmListState/);
  });
});

describe('ข้อ 10 · กล่องลอย: ดูทุก BU ต้องเลือก BU เอง', () => {
  it('server ไม่เดา · หน้าจอมีช่องเลือก', () => {
    expect(read('api/_handlers/job-applications.ts')).toContain("if (standaloneKind && !boxBu) return sendError(res, 400, 'Bad request', 'เลือก BU ของกล่องก่อน'");
    expect(read('src/components/recruit-rm/AddApplicantDialog.tsx')).toContain('ariaLabel="BU ของกล่อง"');
  });
});

describe('ข้อ 11 · ลิงก์โพสต์จาก phone-box ต้องเป็น http(s)', () => {
  it('javascript: ไม่เก็บ', () => {
    expect(parsePhoneBoxPost({ request_id: 'r', status: 'submitted', post_url: 'javascript:alert(1)' }).post_url).toBeNull();
    expect(parsePhoneBoxPost({ request_id: 'r', status: 'submitted', post_url: 'https://facebook.com/p/1' }).post_url).toBe('https://facebook.com/p/1');
  });
});

describe('ข้อ 12 · ใบฉุกเฉิน', () => {
  it('ชื่อคนคีย์เป็นชื่อเล่น · กรอง BU ที่ฐานก่อนตัดจำนวน', () => {
    const src = read('api/_lib/emergencyRequests.ts');
    expect(src).toContain('const name = await nicknameOf(actor.id, actor.name);');
    expect(src).toContain("upper(btrim(department_code)) = any($1::text[])");
  });
});

describe('ข้อ 16 · ชิป "ไม่มา" ของแท็บนัดหมายนับจากผลนัด (เจ้าของ Choice "นับจากผลนัด + กดดูรายชื่อได้")', () => {
  it('ไม่มาแล้วกลับแท็บผู้สมัคร ยังอยู่ในแท็บนัดหมาย · server ดึงคนที่ผลนัดล่าสุดคือไม่มาด้วย', async () => {
    const { isInRmTab } = await import('../../src/lib/recruitRm');
    const row = { status: 'contacted', attendance_result: 'no_show', claimed_by_me: false } as never;
    expect(isInRmTab(row, 'appointments')).toBe(true);
    expect(isInRmTab({ status: 'contacted', attendance_result: null } as never, 'appointments')).toBe(false);
    expect(read('api/_handlers/job-applications.ts')).toContain("conds.push(`(status = 'converted' or ${LATEST_NO_SHOW_SQL('a')})`);");
  });
});

describe('หน้าผู้สมัคร/การติดต่อ เปิดครั้งแรก: ข้อมูลประกอบดึงพร้อมกัน (5 ธ.ค. 2569)', () => {
  it('ตัวจำกัดรันไม่เกิน 4 ก้อนพร้อมกัน · ก้อนที่ล้มยังโยน error ตอน await', async () => {
    const { makeLimiter } = await import('../../api/_lib/limiter');
    const run = makeLimiter(4);
    let active = 0;
    let peak = 0;
    const task = (ms: number) => () => new Promise<number>((r) => { active++; peak = Math.max(peak, active); setTimeout(() => { active--; r(ms); }, ms); });
    const out = await Promise.all(Array.from({ length: 10 }, (_, i) => run(task(5 + i))));
    expect(out).toHaveLength(10);
    expect(peak).toBe(4);
    const bad = run(() => Promise.reject(new Error('x')));
    await new Promise((r) => setTimeout(r, 5));
    await expect(bad).rejects.toThrow('x');
  });
  it('ทุกก้อนอ่านจาก pre (ไม่เรียกซ้ำทีละก้อน)', () => {
    const src = read('api/_handlers/job-applications.ts');
    expect(src).toContain('const byPhone = await pre.outcome;');
    expect(src).toContain('const screening = await pre.screening;');
    expect(src).not.toContain('const answers = await loadLatestAiAnswerByApplication(');
  });
});

describe('คำตอบตอน AI โทร คิดไว้ล่วงหน้า (เจ้าของ 5 ธ.ค. 2569 "เก็บในหน่วยความจำ อ่านอย่างเดียว")', () => {
  const src = read('api/_lib/applicantCallOutcomes.ts');
  const refresh = src.slice(src.indexOf('export async function refreshCallSnapshots'), src.indexOf('export function resetAiAnswerSnapshot'));
  it('ตัวเตรียมอ่านในธุรกรรม read only + ตัดที่ 20 วิ · ไม่มีคำสั่งเขียน', () => {
    expect(refresh).toContain("await client.query('set transaction read only');");
    expect(refresh).toContain("set local statement_timeout = '20s'");
    expect(refresh).not.toMatch(/\b(insert|update|delete|truncate|alter|drop)\b/i);
  });
  it('ชุดเก่ากว่า 90 วิ = ดึงสดแบบเดิม · เตรียมเฉพาะช่วงมีคนเปิดหน้า · เซิร์ฟเวอร์จริงเท่านั้น', () => {
    expect(src).toContain('export const AI_ANSWER_SNAPSHOT_MAX_AGE_MS = 90_000;');
    expect(src).toContain('if (snap && Date.now() - snap.at < AI_ANSWER_SNAPSHOT_MAX_AGE_MS) {');
    expect(src).toContain('await dbQuery<AiAnswerRow>(aiAnswerSql(true), [keys]);');
    expect(src).toContain('if (Date.now() - aiAnswerDemandAt < AI_SNAPSHOT_IDLE_MS) {');
    expect(read('server/local-api.ts')).toContain('startAiAnswerSnapshotWorker(isProductionRuntime());');
  });
  it('ผลโทรฝั่ง AI + บทสนทนา "บอก AI" อยู่ในชุดเดียวกัน · ผลที่คนบันทึกเองดึงสดทุกครั้ง (กดแล้วต้องเห็นทันที)', () => {
    expect(refresh).toContain('aiOutcomeSql(false)');
    expect(refresh).toContain('GREETING_SQL, [GREETING_JOB_REF]');
    expect(src).toMatch(/const snap = aiOutcomeSnapshot;[\s\S]*?await dbQuery<AiOutcomeRow>\(aiOutcomeSql\(true\), \[keys\]\)/);
    expect(src).toContain('from candidate_call_holds\n        where phone_e164 = any($1::text[]) and result_outcome is not null');
    expect(src).toContain('if (snap && Date.now() - snap.at < AI_ANSWER_SNAPSHOT_MAX_AGE_MS) return Promise.resolve(snap.map);');
  });
  it('เหตุที่ยังไม่ส่ง AI ดึงสดพร้อมก้อนอื่น', () => {
    const h = read('api/_handlers/job-applications.ts');
    expect(h).toContain('const blocks = await pre.blocks;');
    expect(h).toContain('blocks: runLimited(() =>');
  });
  it('ไม่มีชุดล่วงหน้า + ไม่มีฐาน = ไม่โยน (id ไม่ใช่ uuid ไม่ถามฐาน)', async () => {
    const { loadLatestAiAnswerByApplication, resetAiAnswerSnapshot } = await import('../../api/_lib/applicantCallOutcomes');
    resetAiAnswerSnapshot();
    expect((await loadLatestAiAnswerByApplication(['not-a-uuid'])).size).toBe(0);
  });
});

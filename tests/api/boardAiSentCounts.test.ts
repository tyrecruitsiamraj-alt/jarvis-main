// @vitest-environment node
/**
 * 🔴 การ์ดกล่องงานบอก "ส่ง AI แล้ว x/y คน" (เจ้าของเคาะ 22 ก.ย. 2569 นิยามข้อ 6)
 *
 * handler คุย Postgres ตรง — SQL จริงถูกวัดกับฐาน production แล้ว (ใบที่มีผู้สมัคร
 * ส่งครบ 1/1 · ใบ lead/ไม่มี job_id ไม่ถูกนับ) · เทสต์นี้ pin โครงไว้กันย้อนกลับ
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf-8');
const HANDLER = read('api/_handlers/job-applications.ts');
const CLIENT = read('src/lib/publicApplicationsApi.ts');

describe('SQL ของ aiCounts ต้องแม่นและไม่โกหก', () => {
  it('🔴 sent จับด้วย person_ref = app-<id> (ไม่พึ่งเบอร์ที่ซ้ำข้ามใบได้)', () => {
    const at = HANDLER.indexOf('let aiCounts');
    expect(at).toBeGreaterThan(-1);
    const block = HANDLER.slice(at, at + 1500);
    expect(block).toContain("'app-' || a.id::text");
    expect(block).toContain('q.person_ref =');
  });

  it('🔴 total = ชุดเดียวกับ counts บนการ์ด (job_id not null · not is_lead)', () => {
    const at = HANDLER.indexOf('let aiCounts');
    const block = HANDLER.slice(at, at + 1500);
    expect(block).toContain('a.job_id is not null and not a.is_lead');
  });

  it('🔴 อ่านไม่ได้ = ไม่ส่งคีย์ ไม่ใช่ส่งศูนย์', () => {
    const at = HANDLER.indexOf('let aiCounts');
    const block = HANDLER.slice(at, at + 1700);
    expect(block).toContain('aiCounts = undefined;');
    // response ต่อคีย์เฉพาะเมื่อมีค่า
    expect(HANDLER).toContain('...(aiCounts ? { aiCounts } : {}),');
  });

  it('เคารพ department scope เหมือนตัวนับอื่น', () => {
    const at = HANDLER.indexOf('let aiCounts');
    const block = HANDLER.slice(at, at + 1500);
    expect(block).toContain('scopedJobIds');
  });
});

describe('ฝั่ง client ต้องรับ aiCounts และมี default ปลอดภัย', () => {
  it('type + ส่งต่อ + fallback ครบ', () => {
    // + called = โทรแล้ว (2 ธ.ค. 2569 คอลัมน์ "คนกรอก" หน้าใบขอ)
    expect(CLIENT).toContain('aiCounts: Record<string, { sent: number; total: number; called?: number }>');
    expect(CLIENT).toContain('aiCounts: body.aiCounts ?? {}');
    // 🔴 QA 5 ต.ค. 2569: !r.ok ต้องโยน — ก้อนว่างทำให้กล่องงานขึ้น "ยังไม่มีผู้สมัคร" ทุกใบตอน server พัง
    // (การ์ดขึ้น "โหลดยอดผู้สมัครไม่ได้" แทน · ดู tests/api/qaLoadingErrorStates2569-10-05.test.ts)
    const fn = CLIENT.slice(CLIENT.indexOf('export async function fetchJobApplicantBreakdown'));
    expect(fn.slice(0, 400)).toMatch(/if \(!r\.ok\) throw new Error/);
    expect(fn.slice(0, 400)).not.toContain('if (!r.ok) return {');
  });
});

describe('🔴 ใบที่ยกเลิกข้อมูลไม่ถูกนับบนการ์ด (เจ้าของ 15 ต.ค. 2569 "ไม่นับใบที่ยกเลิกแล้ว")', () => {
  it('ส่ง AI แล้ว x/y · แยกที่มา · Lead กรองใบยกเลิกด้วยตัวกรองเดียวกับยอดผู้สมัคร', () => {
    const start = HANDLER.indexOf("if (getString(req.query?.counts) === '1')");
    const end = HANDLER.indexOf('...(aiCounts ? { aiCounts } : {}),');
    const block = HANDLER.slice(start, end);
    expect(block).toContain('application_cancellations');
    for (const name of ['originRows', 'leadRows', 'aiRows', 'kindRows']) {
      expect(block).toMatch(new RegExp(`const ${name} = await withoutCancelled<`));
    }
    // ทุก query ของยอดบนการ์ดต้องต่อท้ายตัวกรอง \${f} (16 พ.ย. 2569 + ยอดผู้สมัครกล่องลอย = 4)
    expect((block.match(/\$\{f\}/g) ?? []).length).toBe(4);
  });
});

describe('🔴 แท็บผู้สมัครดึงครบทุกใบ ไม่ตัดที่ 500 (เจ้าของ 15 ต.ค. 2569)', () => {
  it('ลิสต์ไม่มี limit 500 · ใช้ราวกันตก APPLICATIONS_LIST_MAX (สูงกว่าจำนวนใบจริงมาก) + ล็อกเตือนเมื่อถึง', () => {
    expect(HANDLER).not.toMatch(/order by created_at desc limit 500/);
    // ลิสต์ปกติ · นัดทุกคน · การติดต่อทุกคน (10 พ.ย. 2569) — ทุกเส้นใช้ราวกันตกตัวเดียว
    expect((HANDLER.match(/order by created_at desc limit \$\{listLimit\}/g) ?? []).length).toBe(4); // + drill-down ทุกคนของ Admin/หัวหน้า (18 พ.ย. 2569)
    // 2 ธ.ค. 2569 ชุดแรก ?first=N (หน้าแรกขึ้นเร็ว) — ไม่ส่ง = ราวกันตกเดิม
    expect(HANDLER).toContain('const listLimit = input.first && input.first > 0 ? Math.min(Math.floor(input.first), APPLICATIONS_LIST_MAX) : APPLICATIONS_LIST_MAX;');
    expect(HANDLER).toMatch(/export const APPLICATIONS_LIST_MAX = 20000;/);
    expect(HANDLER).toContain('if (rows.length >= APPLICATIONS_LIST_MAX) {');
  });
});


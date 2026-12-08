/**
 * ═══ "ต้องทำต่อ" ของใบขอบนหน้าโพสต์ประกาศ (เจ้าของ 8 ธ.ค. 2569 "ดูยากๆ ดูงงๆ" · "มันไม่ Friendly กับ user") ═══
 * ป้ายบอกว่าใบนี้ติดอะไร เรียงจากเรื่องที่ต้องแก้ก่อน · กดป้าย = ไปทำเรื่องนั้น
 * ตัวเลขมาจากตัวคิดเดิมทั้งหมด (`publishReadiness` · `postGroupBuckets` · ยอดผู้สมัคร/ส่ง AI) — ไฟล์นี้เลือกคำอย่างเดียว
 * 🔴 ยอดยังโหลดไม่มา = ไม่ขึ้นป้ายของเรื่องนั้น (ห้ามขึ้น "ยังไม่โพสต์" ทั้งที่แค่ยังอ่านไม่เสร็จ)
 * pure — เทสต์ `tests/api/boardTodo2569-12-08.test.ts`
 */
import type { JobRequest } from '@/types';
import { PUBLISH_GAP_LABEL, publishGapsOf, type PublishReadiness } from '@/lib/publishReadiness';
import { postGroupBuckets, type JobPostActionsSummary } from '@/lib/jobPostActions';

export type BoardTodoTone = 'danger' | 'warn' | 'info';
/** กดป้ายแล้วไปไหน: ป๊อปประกาศของใบ · แท็บ Autopost · แท็บผู้สมัคร */
export type BoardTodoTarget = 'posting' | 'autopost' | 'applicants';
export type BoardTodo = { key: string; text: string; tone: BoardTodoTone; target: BoardTodoTarget };

const th = (n: number) => n.toLocaleString('th-TH');

export function boardTodoOf(input: {
  job: JobRequest;
  readiness: PublishReadiness | null;
  actions: JobPostActionsSummary | null | undefined;
  postGroups: { total: number; counts: Record<string, number> } | null | undefined;
  applicants: number | null | 'error';
  ai: { sent: number; total: number } | null | undefined;
  /** มีเบอร์เจ้าหน้าที่สรรหาขึ้นหน้าสมัครแล้ว */
  hasContact: boolean;
  closed: boolean;
}): BoardTodo[] {
  const { job, readiness, actions, postGroups, applicants, ai, hasContact, closed } = input;
  if (closed) return [];
  const out: BoardTodo[] = [];
  if (readiness?.kind === 'skipped') return [{ key: 'skipped', text: 'ตั้งไม่ประกาศ', tone: 'warn', target: 'posting' }];
  const gaps = readiness?.kind === 'gaps' ? readiness.gaps : readiness ? publishGapsOf(job) : [];
  for (const g of gaps) out.push({ key: `gap-${g}`, text: `ขาด${PUBLISH_GAP_LABEL[g]}`, tone: 'warn', target: 'posting' });
  if (!hasContact) {
    const name = (job.recruiter_name ?? '').trim();
    out.push({ key: 'contact', text: name ? `${name} ยังไม่มีเบอร์` : 'ยังไม่ได้ตั้งเจ้าหน้าที่สรรหา', tone: 'warn', target: 'posting' });
  }
  if (actions && actions.autopost.orders === 0 && actions.manual.links === 0 && actions.scrap.orders === 0) {
    out.push({ key: 'not-posted', text: 'ยังไม่โพสต์', tone: 'danger', target: 'autopost' });
  }
  if (postGroups) {
    const failed = postGroupBuckets(postGroups.total, postGroups.counts).failed;
    if (failed > 0) out.push({ key: 'autopost-failed', text: `Autopost ไม่สำเร็จ ${th(failed)} กลุ่ม`, tone: 'danger', target: 'autopost' });
  }
  if (typeof applicants === 'number' && applicants > 0 && ai && ai.total > ai.sent) {
    out.push({ key: 'ai-waiting', text: `รอส่ง AI ${th(ai.total - ai.sent)} คน`, tone: 'info', target: 'applicants' });
  }
  return out;
}

/* ═══ หน้าตาของรายการใบขอ (ให้เจ้าของลองเล่นก่อนเลือก · 8 ธ.ค. 2569) ═══
 * `full` = การ์ดเดิม · `table` = 1 ใบ = 1 แถว · `compact` = การ์ดสั้น — เลือกแล้วเหลือแบบเดียว */
export const BOARD_LOOKS = ['full', 'table', 'compact'] as const;
export type BoardLook = (typeof BOARD_LOOKS)[number];
export const BOARD_LOOK_LABEL: Record<BoardLook, string> = { full: 'การ์ดเต็ม', table: 'ตาราง', compact: 'การ์ดสั้น' };
export function parseBoardLook(v: string | null | undefined): BoardLook {
  return (BOARD_LOOKS as readonly string[]).includes(v ?? '') ? (v as BoardLook) : 'full';
}

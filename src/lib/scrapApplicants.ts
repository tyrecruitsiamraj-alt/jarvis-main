/**
 * ═══ แท็บ Scrap ทำงานแบบแท็บผู้สมัคร (เจ้าของ 25 พ.ย. 2569) ═══
 * > *"ฉันต้องการให้เลือกเพื่อส่ง Ai โทรได้แบบผู้สมัครเลย มีทุกอย่างเหมือนหน้าผู้สมัคร"*
 * > Choice: *"คงหน้าเดิมแค่ทำให้เหมือนหน้าผู้สมัครไง แยกยอดเป็น Scrap"* · แบบร่างที่เจ้าของ "ทำเลย"
 *
 * - รายชื่อ Scrap ยังอ่านสดจาก So Scraping (ไม่คัดลอกมาเก็บ) — ใบสมัครสร้างตอนกด "ส่ง AI โทร" / "เก็บไปโทรเอง" เท่านั้น
 *   (ยอด "รายชื่อ" ของระบบไม่พองขึ้นจากคนที่ยังไม่มีใครแตะ · เจ้าของไม่เลือกทางดึงเข้าทั้งหมด)
 * - แถวที่ยังไม่มีใบ = ใบเสมือน (id `scrap:<ใบขอ>:<คน>`) หน้าตาเหมือนผู้สมัคร · กดแล้วค่อยสร้างใบจริงแล้วทำต่อด้วยเส้นเดิม
 * - ใบที่สร้างจาก Scrap ไม่ขึ้นแท็บผู้สมัคร (`isScrapApplication`) — อยู่แท็บนี้ที่เดียว · การติดต่อ/นัดหมายใช้ร่วมกันตามเดิม
 * - ชิปไม่ทับกัน ทุกคนอยู่ชิปเดียว ⇒ ชิปรวมกัน = รายชื่อทั้งหมด
 * ตรรกะล้วน (เทสต์ `tests/api/scrapApplicants2569-11-25.test.ts`)
 */
import type { PublicApplication } from './publicApplicationsApi';
import { isInRmTab, rmShownViewOf, RM_LIST_VIEW_LABEL, RM_NOT_SENT_VIEWS, type RmNotSentView } from './recruitRm';
import {
  isScrapApplication,
  scrapChannelLabel,
  scrapSplitName,
  type ScrapCandidateRow,
  type ScrapResult,
} from './scrapCandidates';
import { SO_SCRAPING_CREATED_BY } from './soScrapingLeads';
import { boxJobIdOfRequestNo } from './boxRequestNo';
import { isOverAge, overAgeReason } from './applicantAge';
import { SCRAP_NOT_SENT_REASON } from './applicantAiAnswerText';
import type { NoCallView } from './applicantNoCall';

export const SCRAP_VIRTUAL_PREFIX = 'scrap:';

export function scrapVirtualId(r: Pick<ScrapCandidateRow, 'request_no' | 'candidate_id'>): string {
  return `${SCRAP_VIRTUAL_PREFIX}${r.request_no}:${r.candidate_id}`;
}

export function isScrapVirtualId(id: string): boolean {
  return id.startsWith(SCRAP_VIRTUAL_PREFIX);
}

export function parseScrapVirtualId(id: string): { requestNo: string; candidateId: string } | null {
  if (!isScrapVirtualId(id)) return null;
  const [requestNo, candidateId] = id.slice(SCRAP_VIRTUAL_PREFIX.length).split(':');
  return requestNo && candidateId ? { requestNo, candidateId } : null;
}

/** ใบขอจริงใน ERP ของเลขใบขอ (So Scraping ผูกด้วยเลขใบขอ) */
/** เลขใบขอ → job id · เลขกล่องลอย (`BOX-…` · 9 ธ.ค. 2569) → คีย์การ์ดกล่อง `standalone:<ประเภท>` (ตัวเดียวกับ server `scrapJobIdOf`) */
export const scrapRequestJobId = (requestNo: string) => boxJobIdOfRequestNo(requestNo) ?? `siamraj-sql:${requestNo.toUpperCase()}`;

/** ชิปของแท็บ Scrap — ชุดเดียวกับแท็บผู้สมัคร (คำเดียวกัน · ไม่มี iRecruit/ไม่ผูกใบขอ) + 3 อันของ Scrap */
// 26 พ.ย. 2569 ลำดับเดียวกับแท็บผู้สมัคร: กดส่ง AI ได้ → รอผล/รอคนตาม → ติดเรื่อง (ไม่มี iRecruit/ไม่ผูกใบขอ)
export const SCRAP_LIST_VIEWS = [
  'all',
  'ready',
  'request_closed',
  'irecruit_dup',
  'ai_cancelled',
  'ai_waiting',
  'interested',
  'no_pickup',
  'no_pickup_3',
  'ai_talked',
  'appt_failed',
  'offered_recently',
  'kept',
  'scrap_contact',
  'no_income',
  'bad_data',
  'no_name',
  'phone_paused',
  'over_age',
  'declined_job',
  'employed',
  'declined',
  'scrap_applicant',
  'scrap_other_job',
  'scrap_no_phone',
] as const;
export type ScrapListView = (typeof SCRAP_LIST_VIEWS)[number];
/** + กล่องของเหตุผล "ไม่โทร" (`nocall:<id>` · 26 พ.ย. 2569) */
export type ScrapRowView = Exclude<ScrapListView, 'all'> | NoCallView;

export const SCRAP_LIST_VIEW_LABEL: Record<ScrapListView, string> = {
  all: RM_LIST_VIEW_LABEL.all,
  ...(Object.fromEntries(RM_NOT_SENT_VIEWS.map((v) => [v, RM_LIST_VIEW_LABEL[v]])) as Record<RmNotSentView, string>),
  over_age: RM_LIST_VIEW_LABEL.over_age,
  ai_waiting: RM_LIST_VIEW_LABEL.ai_waiting,
  no_pickup: RM_LIST_VIEW_LABEL.no_pickup,
  no_pickup_3: RM_LIST_VIEW_LABEL.no_pickup_3,
  interested: RM_LIST_VIEW_LABEL.interested,
  declined: RM_LIST_VIEW_LABEL.declined,
  appt_failed: RM_LIST_VIEW_LABEL.appt_failed,
  ai_talked: RM_LIST_VIEW_LABEL.ai_talked,
  // มีเจ้าหน้าที่เก็บไปโทรเอง / เก็บเข้าการติดต่อแล้ว (ของใครก็ตาม)
  scrap_contact: 'อยู่ในการติดต่อ',
  // เบอร์นี้สมัครใบขอเดียวกันมาเองแล้ว — นับอยู่แท็บผู้สมัคร
  scrap_applicant: 'อยู่ในผู้สมัคร',
  // สมัครงานอื่นมาแล้วภายใน 14 วัน — ส่ง AI/เก็บไปโทรจาก Scrap ไม่ได้ (เจ้าของ 4 ธ.ค. 2569 "กล่องที่ส่ง Ai ได้ต้องพร้อมส่งทั้งหมด")
  scrap_other_job: 'สมัครงานอื่นใน 14 วัน',
  scrap_no_phone: 'ไม่มีเบอร์',
};

/**
 * กล่องของ Scrap ที่กดส่ง AI ไม่ได้ + เหตุ (ปุ่มรวมขึ้นเหตุ · ติ๊กมาแล้วข้ามก่อนส่ง) — กล่องพร้อมส่งต้องส่งได้ทุกคน
 * ใบจริงในกล่องอื่นใช้กติกาแท็บผู้สมัครเดิม (`aiSendBlockedReasonOf`)
 */
export const SCRAP_AI_SEND_BLOCKED: Partial<Record<ScrapListView, string>> = {
  scrap_other_job: 'สมัครงานอื่นมาแล้วภายใน 14 วัน — ดูที่แท็บผู้สมัคร',
  scrap_applicant: 'สมัครใบขอนี้มาเองแล้ว — ดูที่แท็บผู้สมัคร',
  scrap_contact: 'อยู่ในการติดต่อแล้ว',
  scrap_no_phone: 'ไม่มีเบอร์โทร',
};

export function isScrapListView(v: string | null | undefined): v is ScrapListView {
  return !!v && (SCRAP_LIST_VIEWS as readonly string[]).includes(v);
}

/** แถวของแท็บ Scrap — ใบจริง (มีใบแล้ว) หรือใบเสมือน (ยังไม่มีใครแตะ) */
export type ScrapWorkRow = {
  app: PublicApplication;
  scrap: ScrapCandidateRow | null;
  view: ScrapRowView;
  virtual: boolean;
};

type JobInfo = { title?: string | null; unitName?: string | null; recruiterName?: string | null };

/** ใบเสมือนจากรายชื่อ Scrap — ช่องที่ตารางผู้สมัครใช้ครบ · วันที่สมัคร = วันที่ So Scraping เจอ */
export function scrapRowAsApplication(s: ScrapCandidateRow, job?: JobInfo | null): PublicApplication {
  const name = scrapSplitName(s.full_name);
  return {
    id: scrapVirtualId(s),
    full_name: s.full_name,
    first_name: name.first,
    last_name: name.last,
    phone: s.phone ?? '',
    age: s.age ?? undefined,
    gender: s.gender ?? undefined,
    province: s.province ?? undefined,
    job_id: scrapRequestJobId(s.request_no),
    job_title: job?.title ?? undefined,
    unit_name: job?.unitName ?? undefined,
    // คนนำเข้า = คนสั่ง Scrap (เจ้าของ 26 พ.ย. 2569 · เดิมใส่เจ้าหน้าที่สรรหาของใบขอ)
    responsible_name: s.ordered_by ?? undefined,
    channel_label: scrapChannelLabel(s.platform),
    created_by_name: SO_SCRAPING_CREATED_BY,
    status: 'new',
    created_at: s.found_at ?? '',
    // มีใบในการติดต่อของคนอื่นแล้ว — บรรทัด "ใครเก็บ" ใต้ชื่อบอกตามจริง (ไม่ใช่ "ยังไม่มีคนเก็บ")
    is_lead: s.in_jarvis?.is_lead ?? undefined,
    lead_by_name: s.in_jarvis?.lead_by_name ?? undefined,
    claimed: s.in_jarvis?.claimed ?? undefined,
  };
}

/** ใบจริงอยู่ชิปไหน — ใบผู้สมัครที่มาเอง = "อยู่ในผู้สมัคร" · มีคนเก็บไปแล้ว = "อยู่ในการติดต่อ" · ที่เหลือใช้กติกาแท็บผู้สมัคร */
export function scrapViewOfApplication(app: PublicApplication): ScrapRowView {
  if (!isScrapApplication(app)) return 'scrap_applicant';
  if (!isInRmTab(app, 'candidates')) return 'scrap_contact';
  const v = rmShownViewOf(app);
  // ใบจาก Scrap ผูกใบขอเสมอ และไม่ใช่รายชื่อ iRecruit — สองชิปนี้ของแท็บผู้สมัครไม่มีทางเกิด ถ้าเกิดให้ถือว่ายังไม่ส่ง
  return v === 'irecruit_pull' || v === 'no_job' ? 'ready' : v;
}

/**
 * รวมรายชื่อ Scrap กับใบสมัครที่โหลดมาแล้ว → แถวของแท็บ Scrap (คนละหนึ่งแถว)
 * - มีใบในใบขอเดียวกัน (จับด้วยเบอร์ฝั่ง server) และเห็นใบนั้น = ใช้ใบจริง (ป๊อป/ผลโทรเหมือนผู้สมัคร)
 * - มีใบแต่มองไม่เห็น (การติดต่อของคนอื่น) = ใบเสมือนในชิป "อยู่ในการติดต่อ"
 * - ใบจาก Scrap ที่ So Scraping ไม่มีคนนั้นแล้ว = ยังขึ้น (ไม่หายเงียบ) ผลประเมินไม่รู้
 * - เบอร์เดียวกันในใบขอเดียวกันหลายแถว = แถวเดียว
 */
export function buildScrapWorkRows(
  apps: readonly PublicApplication[],
  scrapRows: readonly ScrapCandidateRow[],
  jobOf: (jobId: string) => JobInfo | null = () => null,
): ScrapWorkRow[] {
  const byId = new Map(apps.map((a) => [a.id, a] as const));
  const out: ScrapWorkRow[] = [];
  const seen = new Set<string>();
  for (const s of scrapRows) {
    const inj = s.in_jarvis;
    const app = inj ? byId.get(inj.application_id) : undefined;
    if (app) {
      if (seen.has(app.id)) continue;
      seen.add(app.id);
      out.push({ app, scrap: s, view: scrapViewOfApplication(app), virtual: false });
      continue;
    }
    const key = s.phone ? `${s.request_no}|${s.phone}` : scrapVirtualId(s);
    if (seen.has(key)) continue;
    seen.add(key);
    const view: ScrapRowView = !s.phone
      ? 'scrap_no_phone'
      : inj
        ? inj.is_lead || inj.claimed
          ? 'scrap_contact'
          : 'scrap_applicant'
        : s.other_job
          ? 'scrap_other_job'
          : isOverAge(s.age) // แถว Scrap ไม่รู้ BU = ค่ากลาง (ตั้งค่า › อายุที่ AI ไม่โทร) · ห้ามเดา BU จากเลขใบ
            ? 'over_age'
            : 'ready';
    out.push({ app: scrapRowAsApplication(s, jobOf(scrapRequestJobId(s.request_no))), scrap: s, view, virtual: true });
  }
  for (const a of apps) {
    if (seen.has(a.id) || !isScrapApplication(a)) continue;
    seen.add(a.id);
    out.push({ app: a, scrap: null, view: scrapViewOfApplication(a), virtual: false });
  }
  return out;
}

/** คำในคอลัมน์ "คำตอบกับ AI" ของคนที่ยังไม่มีใบ — ชื่อชิป + ข้อเท็จจริง (แบบเดียวกับ `rmRowStatusOf`) */
export function scrapVirtualStatus(w: Pick<ScrapWorkRow, 'view' | 'scrap'>): {
  title: string;
  detail: string | null;
  tone: 'neutral' | 'warn' | 'info';
} {
  const inj = w.scrap?.in_jarvis;
  if (w.view === 'scrap_no_phone') return { title: SCRAP_LIST_VIEW_LABEL.scrap_no_phone, detail: 'So Scraping ไม่ได้เบอร์มา', tone: 'warn' };
  if (w.view === 'scrap_contact')
    return { title: SCRAP_LIST_VIEW_LABEL.scrap_contact, detail: inj?.lead_by_name ? `ของ ${inj.lead_by_name}` : null, tone: 'info' };
  if (w.view === 'over_age') return { title: SCRAP_LIST_VIEW_LABEL.over_age, detail: overAgeReason(), tone: 'warn' };
  if (w.view === 'scrap_applicant') return { title: SCRAP_LIST_VIEW_LABEL.scrap_applicant, detail: 'สมัครใบขอนี้มาเองแล้ว', tone: 'info' };
  if (w.view === 'scrap_other_job') {
    const o = w.scrap?.other_job;
    return { title: SCRAP_LIST_VIEW_LABEL.scrap_other_job, detail: o?.title ? `สมัคร ${o.title}` : null, tone: 'info' };
  }
  return { title: SCRAP_LIST_VIEW_LABEL.ready, detail: SCRAP_NOT_SENT_REASON, tone: 'neutral' };
}

/** ผลประเมินของแถว — ใบที่ So Scraping ไม่มีคนนั้นแล้ว = ยังไม่ประเมิน */
export const scrapResultOfRow = (r: ScrapWorkRow): ScrapResult => r.scrap?.result ?? 'unscored';

/** นับต่อชิป — ทุกชิปรวมกัน = ทั้งหมด */
/** + กล่องของเหตุผลไม่โทร (`nocall:<id>`) นับด้วย — ไม่มีคน = ไม่มีคีย์ (ผู้เรียกใส่ 0 เอง) */
export function countScrapViews(rows: readonly ScrapWorkRow[]): Record<ScrapListView, number> & Record<string, number> {
  const out = Object.fromEntries(SCRAP_LIST_VIEWS.map((v) => [v, 0])) as Record<ScrapListView, number> & Record<string, number>;
  for (const r of rows) {
    out[r.view] = (out[r.view] ?? 0) + 1;
    out.all += 1;
  }
  return out;
}

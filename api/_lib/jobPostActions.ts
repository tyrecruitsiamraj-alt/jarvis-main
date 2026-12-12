/**
 * ═══ "ทำอะไรไปแล้ว" ของใบขอ ฝั่งเซิร์ฟเวอร์ (เจ้าของ 13 พ.ย. 2569) ═══
 * ตัวตัดสิน (ลิงก์มาจาก Autopost/โพสต์เอง · กองสถานะ) อยู่ `src/lib/jobPostActions.ts`
 * อ่านอย่างเดียว: ลิงก์สมัคร (`recruit_posting_links`) · คำสั่งไป So Scraping (`job_posting_requests`) · ผลรายกลุ่มจาก So Scraping
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { fetchPostGroupRowsWithPhoneBox } from './soPostGroups.js';
import { toBangkokYmd } from './businessDate.js';
import { buMatchSql, type BuSet } from './homeBuSql.js';
import { linkBuSql } from './postingLinkHits.js';
import { linkOwnerSql } from './recruitPostings.js';
import { STAFF_NAME_SQL } from './staffNameSql.js';
import {
  EMPTY_JOB_POST_ACTIONS,
  jobPostLinkOrigin,
  manualPostDays,
  summarizeJobPostActions,
  type ManualPostDays,
  manualLinkRows,
  type ManualLinkInput,
  type ManualLinkRow,
  type ManualPostLinkInput,
  type JobPostActionsSummary,
  type JobPostLinkInput,
  type JobPostLinkOrigin,
  type JobPostOrderInput,
} from '../../src/lib/jobPostActions.js';
import type { SoPostGroupRow, SoPostGroupStatus } from '../../src/lib/soPostGroups.js';

const LINKS = tableInAppSchema('recruit_posting_links');
const POSTINGS = tableInAppSchema('recruit_postings');
const APPS = tableInAppSchema('public_job_applications');
const ORDERS = tableInAppSchema('job_posting_requests');
const MAP = tableInAppSchema('job_site_map');
const POSTS = tableInAppSchema('recruit_posting_link_posts');
const HITS = tableInAppSchema('recruit_posting_link_hits');
const USERS = tableInAppSchema('users');

/** ช่วงที่ So Scraping มีผลรายกลุ่ม (เส้น post-groups เริ่ม 1 ต.ค. 2569 — ตัวเดียวกับ so-post-summary) */
const SO_POST_FROM = '2026-10-01';

/**
 * กล่องลอย (ประกาศไม่ผูกใบขอ · เจ้าของ 16 พ.ย. 2569 "ทำกล่องลอยให้เหมือนการ์ดใบขอ") ใช้ตัวนับเดียวกับใบขอ
 * โดยแทน job_id ด้วย `standalone:<ประเภท>` · กล่องลอยสั่ง Autopost/Scrap ไม่ได้ = มีแต่โพสต์เอง
 */
export const STANDALONE_KEY_PREFIX = 'standalone:';

async function loadLinks(jobId?: string) {
  const standalone = jobId?.startsWith(STANDALONE_KEY_PREFIX) ? jobId.slice(STANDALONE_KEY_PREFIX.length) : null;
  // ใครทำ (เจ้าของ 20 พ.ย. 2569 "มันต้องโชว์ทันทีเลยสิ่ว่าใครสั่งทำอะไร ไม่งั้นจะรู้ได้ไงว่าแต่ละวันทำอะไรไปแล้ว")
  // link_by = คนกด Gen (ชื่อเล่น) › ผู้รับผิดชอบที่เลือก (เจ้าของ 1 ธ.ค. 2569 ใครทำ ชื่อคนนั้น) · posted_* = ลิงก์โพสต์ล่าสุดของลิงก์ + คนวาง (ชื่อเล่น) + เวลาวาง
  const { rows } = await dbQuery<
    JobPostLinkInput & { id: string; code: string; channel_label: string | null; fb_group_id: string | null; created_by_name: string | null; post_url: string | null; posted_at: string | null; posted_by: string | null; link_by: string | null; doer_bu: string | null }
  >(
    `select l.id::text, coalesce(p.job_id, '${STANDALONE_KEY_PREFIX}' || p.standalone_kind) as job_id, l.note, l.created_at, l.hit_count, l.code, l.channel_label, l.fb_group_id, p.created_by_name,
       upper(btrim(cu.department_code)) as doer_bu,
       lp.post_url, lp.posted_at, lp.posted_by,
       coalesce(${STAFF_NAME_SQL('cu', 'p.created_by_name')}, nullif(btrim(l.responsible_name), '')) as link_by,
       coalesce(a.n, 0)::int as applicants
     from ${LINKS} l join ${POSTINGS} p on p.id = l.posting_id
     left join ${USERS} cu on cu.id = coalesce(l.created_by_user_id, l.responsible_user_id)
     left join lateral (
       select x.post_url, x.created_at as posted_at, ${STAFF_NAME_SQL('pu', 'x.posted_by_name')} as posted_by
         from ${POSTS} x left join ${USERS} pu on pu.id = x.posted_by_user_id
        where x.link_id = l.id and x.post_url is not null
        order by x.day desc, x.created_at desc limit 1
     ) lp on true
     left join (select link_id, count(*) as n from ${APPS} where link_id is not null group by link_id) a on a.link_id = l.id
     where ${standalone !== null ? 'p.job_id is null and p.standalone_kind = $1' : jobId ? 'p.job_id = $1' : '(p.job_id is not null or p.standalone_kind is not null)'}
     order by l.created_at`,
    standalone !== null ? [standalone] : jobId ? [jobId] : [],
  );
  return rows;
}

async function loadOrders(jobId?: string) {
  const { rows } = await dbQuery<JobPostOrderInput & { request_no: string | null; requested_by_name: string | null; notes: string | null; doer_bu: string | null }>(
    // คนสั่ง = ชื่อเล่น (เจ้าของ 13 พ.ย. 2569 Choice "ชื่อเล่น" แทนอีเมล)
    `select o.job_id, o.request_no, o.request_type, o.status, o.created_at, o.updated_at, upper(btrim(u.department_code)) as doer_bu,
       ${STAFF_NAME_SQL('u', 'o.requested_by_name')} as requested_by_name, o.notes
     from ${ORDERS} o left join ${USERS} u on u.id = o.requested_by_user_id ${jobId ? 'where o.job_id = $1' : ''} order by o.created_at`,
    jobId ? [jobId] : [],
  );
  return rows;
}

/**
 * ยอดทุกใบ (การ์ด) — `allowJob` = สิทธิ์ BU ของคนดู
 * `byKind` = กล่องลอยต่อประเภท (มีแต่โพสต์เอง) · ไม่กรอง BU เหมือนตัวเลขบนการ์ดกล่องลอยเดิม (ผู้สมัคร · ประกาศ)
 */
export async function listJobPostActions(
  allowJob: (jobId: string) => boolean,
  /**
   * BU ของคนทำ (แผนกในบัญชีผู้ใช้ของคนกด Gen/สั่ง) — หน้าหลักแท็บการสั่งงานนับทั้งแท็บตาม BU ของคนสั่ง
   * (เจ้าของเลือก 12 ธ.ค. 2569 QA ข้อ 10 · เดิมการ์ดรายใบขอนับตาม BU ของใบขอ ขัดกับการ์ดสถานะ Autopost) · null = ไม่กรอง
   */
  doerBus: readonly string[] | null = null,
): Promise<{ byJob: Record<string, JobPostActionsSummary>; byKind: Record<string, JobPostActionsSummary> }> {
  const [allLinks, allOrders] = await Promise.all([loadLinks(), loadOrders()]);
  const byDoer = (bu: string | null) => doerBus === null || (bu !== null && doerBus.includes(bu));
  const links = allLinks.filter((l) => byDoer(l.doer_bu));
  const orders = allOrders.filter((o) => byDoer(o.doer_bu));
  const isKind = (id: string) => id.startsWith(STANDALONE_KEY_PREFIX);
  const byJob = summarizeJobPostActions(
    links.filter((l) => !isKind(l.job_id) && allowJob(l.job_id)),
    orders.filter((o) => allowJob(o.job_id)),
  );
  const byKind: Record<string, JobPostActionsSummary> = {};
  // กล่องลอยสั่ง Autopost ผ่าน phone-box ได้แล้ว (8 ธ.ค. 2569) — นับคำสั่งของกล่องด้วย
  for (const [k, v] of Object.entries(summarizeJobPostActions(links.filter((l) => isKind(l.job_id)), orders.filter((o) => isKind(o.job_id))))) byKind[k.slice(STANDALONE_KEY_PREFIX.length)] = v;
  return { byJob, byKind };
}

export type JobPostActionsDetail = {
  summary: JobPostActionsSummary;
  links: Array<{ id: string; origin: JobPostLinkOrigin; code: string; channel_label: string | null; created_at: string; created_by_name: string | null; link_by: string | null; clicks: number; applicants: number; post_url: string | null; posted_at: string | null; posted_by: string | null }>;
  orders: Array<{ request_type: 'content' | 'scraping'; status: string; created_at: string; requested_by_name: string | null; notes: string | null }>;
  groups: { statuses: SoPostGroupStatus[]; rows: SoPostGroupRow[]; error: string | null };
};

/** รายละเอียดของใบเดียว (ป๊อป) — So Scraping อ่านไม่ได้ = บอกเหตุในแท็บ Autopost ส่วนอื่นยังขึ้น */
export async function getJobPostActions(jobId: string, requestNo: string): Promise<JobPostActionsDetail> {
  const standalone = jobId.startsWith(STANDALONE_KEY_PREFIX);
  // กล่องลอยมีใบสั่งของตัวเอง (Autopost phone-box 8 ธ.ค. · Scrap เลขกล่อง 9 ธ.ค. 2569) — job_id = `standalone:<ประเภท>`
  const [links, orders] = await Promise.all([loadLinks(jobId), loadOrders(jobId)]);
  const autopostTimes = orders.filter((o) => o.request_type === 'content').map((o) => new Date(o.created_at).getTime());
  let groups: JobPostActionsDetail['groups'] = { statuses: [], rows: [], error: null };
  // กล่องลอยไม่มีเลขใบขอ = ไม่มีผลรายกลุ่มจาก So Scraping
  if (!standalone) try {
    const all = await fetchPostGroupRowsWithPhoneBox({ from: SO_POST_FROM, to: toBangkokYmd(new Date()), bu: null });
    groups = { statuses: all.statuses, rows: all.rows.filter((r) => r.requestNo === requestNo), error: null };
  } catch (e) {
    groups = { statuses: [], rows: [], error: e instanceof Error ? e.message : 'อ่านผลจาก So Scraping ไม่ได้' };
  }
  return {
    summary: summarizeJobPostActions(links, orders)[jobId] ?? structuredClone(EMPTY_JOB_POST_ACTIONS),
    links: links
      .map((l) => ({
        id: l.id,
        origin: jobPostLinkOrigin(l, autopostTimes),
        code: l.code,
        channel_label: l.channel_label,
        created_at: l.created_at,
        created_by_name: l.created_by_name,
        link_by: l.link_by,
        clicks: l.hit_count,
        applicants: l.applicants,
        post_url: l.post_url,
        posted_at: l.posted_at,
        posted_by: l.posted_by,
      }))
      .reverse(),
    orders: orders
      .map((o) => ({ request_type: o.request_type, status: o.status, created_at: o.created_at, requested_by_name: o.requested_by_name, notes: o.notes }))
      .reverse(),
    groups,
  };
}

/**
 * จด "โพสต์เองแล้ว" ตอนกดคัดลอกข้อความของกลุ่ม (เจ้าของ 13 พ.ย. 2569 Choice "คัดลอกข้อความ") — (ลิงก์ · วันไทย) ละแถว กดซ้ำวันเดียวกันไม่นับเพิ่ม
 * คืน job_id ของลิงก์ (ให้เส้นเช็กสิทธิ์ BU) · ไม่มีลิงก์ = null
 */
export async function linkJobId(linkId: string): Promise<string | null> {
  // ลิงก์ของกล่องลอย = `standalone:<ประเภท>` (ไม่มีใบขอ ไม่มีเลขใบให้เช็ก BU)
  const { rows } = await dbQuery<{ job_id: string | null }>(
    `select coalesce(p.job_id, '${STANDALONE_KEY_PREFIX}' || p.standalone_kind) as job_id from ${LINKS} l join ${POSTINGS} p on p.id = l.posting_id where l.id = $1::uuid`,
    [linkId],
  );
  return rows[0]?.job_id ?? null;
}

/**
 * `postUrl` = ลิงก์โพสต์ที่วาง (ไม่ส่ง = คงของเดิม) · วางลิงก์ = นับว่าโพสต์วันนี้ด้วย
 * 🔴 (ลิงก์ · วันไทย · คนวาง) ละแถว (194 · เจ้าของ 20 พ.ย. 2569) — คนที่สองวางลงลิงก์เดียวกันวันเดียวกันได้แถวของตัวเอง
 * เดิมเขียนทับลิงก์โพสต์ของคนแรกแต่ชื่อยังเป็นคนแรก (ลิงก์ของเจ้าของไปอยู่ในชื่อเจมส์)
 */
export async function recordManualPost(linkId: string, by: { id: string | null; name: string | null }, postUrl?: string | null): Promise<void> {
  const upsert = (target: string) =>
    dbQuery(
      `insert into ${POSTS} (link_id, day, posted_by_user_id, posted_by_name, post_url)
       values ($1::uuid, (now() at time zone 'Asia/Bangkok')::date, $2::uuid, $3, $4)
       on conflict (${target}) do update set post_url = case when $5::boolean then excluded.post_url else ${POSTS}.post_url end`,
      [linkId, by.id, by.name, postUrl ?? null, postUrl !== undefined],
    );
  try {
    await upsert('link_id, day, posted_by_user_id');
  } catch (e) {
    // ช่วง deploy: โค้ดใหม่ขึ้นก่อน `db:migrate` รัน 194 (ยังไม่มีดัชนีใหม่ = 42P10) — ใช้ key เดิมไปก่อน ไม่ให้กดบันทึกแล้วล้ม
    if ((e as { code?: string })?.code !== '42P10') throw e;
    await upsert('link_id, day');
  }
}

/**
 * โพสต์เองรายวันของหน้าภาพรวม (การ์ด 6 · 13 พ.ย. 2569) — BU = BU ของใบขอ (`linkBuSql` ตัวเดียวกับตารางคลิกลิงก์)
 * ครั้งที่โพสต์ = วันที่สร้างลิงก์ (ลิงก์ที่ `jobPostLinkOrigin` ตัดสินว่าโพสต์เอง) + วันที่กดคัดลอกข้อความ (`recordManualPost`) · ลิงก์ละวันนับครั้งเดียว
 * คนโพสต์ = คนที่กดคัดลอกวันนั้น (ชื่อเล่น) · ไม่มี = คนสร้างลิงก์ (`linkOwnerSql`)
 * คลิก/กรอก = ของวันนั้นของลิงก์นั้น (คลิกรายวันมีตั้งแต่ 10 พ.ย. 2569 · กรอก = ใบสมัครที่กรอกวันนั้นผ่านลิงก์นั้น)
 */
/** โพสต์เองรายลิงก์ของลิงก์ที่สร้างในช่วง (ภาพรวม 16 พ.ย. 2569) — BU แบบเดียวกับรายวัน · อ่านอย่างเดียว */
export async function loadManualLinks(opts: { from: string; to: string; buSet: BuSet }): Promise<ManualLinkRow[]> {
  const { rows } = await dbQuery<ManualLinkInput>(
    `select l.id::text as link_id, coalesce(p.job_id, '${STANDALONE_KEY_PREFIX}' || p.standalone_kind) as job_id, l.note, l.created_at, l.channel_label,
       (select max(x.post_url) from ${POSTS} x where x.link_id = l.id) as post_url,
       coalesce(l.hit_count, 0)::int as hit_count,
       (select count(*) from ${APPS} a where a.link_id = l.id)::int as applicants,
       ${linkOwnerSql('l.id', 'p.id')} as created_by_name
     from ${LINKS} l join ${POSTINGS} p on p.id = l.posting_id
     left join ${MAP} bm on bm.job_id = p.job_id
     -- กล่องลอยนับด้วย (QA 12 ธ.ค. 2569 ข้อ 17 เจ้าของ "นับด้วย" — หน้าหลักนับอยู่แล้ว เดิมภาพรวมขาด 42) · BU = BU ของประกาศ
     where (p.job_id is not null or p.standalone_kind is not null)
       and l.created_at >= ($1::date)::timestamp at time zone 'Asia/Bangkok'
       and l.created_at < ($2::date + 1)::timestamp at time zone 'Asia/Bangkok'
       and ${buMatchSql(linkBuSql, '$3')}`,
    [opts.from, opts.to, opts.buSet],
  );
  const jobIds = [...new Set(rows.map((r) => r.job_id))];
  const times = new Map<string, number[]>();
  if (jobIds.length > 0) {
    const { rows: orders } = await dbQuery<{ job_id: string; created_at: string }>(
      `select job_id, created_at from ${ORDERS} where request_type = 'content' and job_id = any($1::text[])`,
      [jobIds],
    );
    for (const o of orders) times.set(o.job_id, [...(times.get(o.job_id) ?? []), new Date(o.created_at).getTime()]);
  }
  return manualLinkRows(rows, times);
}

export async function loadManualPostDays(opts: { from: string; to: string; buSet: BuSet }): Promise<ManualPostDays> {
  const { rows } = await dbQuery<ManualPostLinkInput & { link_id: string; recorded: boolean }>(
    `with ev as (
       select l.id as link_id, (l.created_at at time zone 'Asia/Bangkok')::date as day, false as recorded, null::uuid as by_id, null::text as by_name, null::text as post_url
         from ${LINKS} l
        where l.created_at >= ($1::date)::timestamp at time zone 'Asia/Bangkok'
          and l.created_at < ($2::date + 1)::timestamp at time zone 'Asia/Bangkok'
       union all
       select x.link_id, x.day, true, x.posted_by_user_id, x.posted_by_name, x.post_url from ${POSTS} x where x.day between $1::date and $2::date
     ), ev1 as (
       select link_id, day, bool_or(recorded) as recorded, max(by_id::text)::uuid as by_id, max(by_name) as by_name, max(post_url) as post_url
         from ev group by link_id, day
     )
     select l.id::text as link_id, ev1.recorded, ev1.post_url, p.job_id, l.note, l.created_at, to_char(ev1.day, 'YYYY-MM-DD') as day,
       coalesce(h.hits, 0)::int as hit_count, l.channel_label, p.title,
       coalesce(nullif(btrim(bu.nickname), ''), nullif(btrim(bu.full_name), ''), nullif(split_part(btrim(ev1.by_name), '@', 1), ''),
                ${linkOwnerSql('l.id', 'p.id')}) as created_by_name,
       (select count(*) from ${APPS} a where a.link_id = l.id
          and (a.created_at at time zone 'Asia/Bangkok')::date = ev1.day)::int as applicants
     from ev1 join ${LINKS} l on l.id = ev1.link_id join ${POSTINGS} p on p.id = l.posting_id
     left join ${MAP} bm on bm.job_id = p.job_id
     left join ${HITS} h on h.link_id = l.id and h.day = ev1.day
     left join ${USERS} bu on bu.id = ev1.by_id
     where p.job_id is not null and ${buMatchSql(linkBuSql, '$3')}`,
    [opts.from, opts.to, opts.buSet],
  );
  const jobIds = [...new Set(rows.map((r) => r.job_id))];
  const times = new Map<string, number[]>();
  if (jobIds.length > 0) {
    const { rows: orders } = await dbQuery<{ job_id: string; created_at: string }>(
      `select job_id, created_at from ${ORDERS} where request_type = 'content' and job_id = any($1::text[])`,
      [jobIds],
    );
    for (const o of orders) times.set(o.job_id, [...(times.get(o.job_id) ?? []), new Date(o.created_at).getTime()]);
  }
  return manualPostDays(rows, times, { from: opts.from, to: opts.to });
}

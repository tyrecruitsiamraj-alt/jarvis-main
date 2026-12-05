/**
 * ═══ คลิกลิงก์สมัครรายวัน → กลุ่มไหนคนเข้ามาดูงานเยอะ (เจ้าของ 10 พ.ย. 2569) ═══
 * > *"Tracking link หน่อยว่าคนคลิกเข้ามาเท่าไหร่ จะได้รู้ด้วยกลุ่มไหนคนเข้ามาดูงานเราเยอะ ต่อไปเวลาเลือกกลุ่ม Auto post ได้เลือกกลุ่มถูก"*
 * Choice "ตอนเลือกกลุ่ม Autopost + ตารางในภาพรวม"
 *
 * - นับ = เปิดลิงก์สมัคร 1 ครั้ง (ที่เดียวกับ `hit_count` · เจ้าหน้าที่เปิดดูไม่นับ) ⇒ ยอดรายวันต่อลิงก์ (175)
 * - รายวันเริ่มเก็บวันที่ขึ้นเว็บ (`CLICKS_SINCE`) ไว้ใช้ทีหลัง · จอตอนนี้ใช้ยอดทั้งหมด `hit_count` (เจ้าของ Choice "แบบ 1 ยอดทั้งหมด ใช้ได้เลย")
 * - So Scraping ไม่ได้เก็บคลิก — ลิงก์ที่โพสต์เป็นลิงก์สมัครของเรา คนกดเข้าระบบเราตรง
 */
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
import { siteBuSql, trendBuSql } from './siteBuSql.js';
import { buMatchSql, type BuSet } from './homeBuSql.js';
import { SO_SCHEMA } from './soScrapingGroups.js';

const HITS = tableInAppSchema('recruit_posting_link_hits');
const LINKS = tableInAppSchema('recruit_posting_links');
const POSTINGS = tableInAppSchema('recruit_postings');
const MAP = tableInAppSchema('job_site_map');
const APPS = tableInAppSchema('public_job_applications');
const CLICKS = tableInAppSchema('public_page_clicks');
const AUDIT = tableInAppSchema('audit_logs');

/** วันแรกที่มีคลิกรายวัน (ไทย) — ช่วงที่เริ่มก่อนวันนี้ต้องบอกว่าคลิกนับเฉพาะตั้งแต่วันนี้ */
export const CLICKS_SINCE = '2026-11-10';

/**
 * "กดสมัคร" กับ "สมัครซ้ำโดนกัน" ต่อลิงก์ เริ่มนับวันนี้ (10 พ.ย. 2569) — ก่อนนี้หน้าลิงก์ไม่ได้นับปุ่มสมัคร
 * และบันทึกโดนกันจดแค่ประกาศ (ประกาศเดียวมีหลายลิงก์ 427/612 ครั้ง แยกกลุ่มไม่ได้) ⇒ จอต้องบอกวันเริ่มนับ
 */
export const FUNNEL_SINCE = '2026-11-10';

/** +1 คลิกของวันนี้ (วันไทย) — พลาดไม่เป็นไร ไม่ให้ล้มการเปิดหน้า */
export async function recordDailyLinkHit(linkId: string): Promise<void> {
  try {
    await dbQuery(
      `insert into ${HITS} (link_id, day, hits) values ($1::uuid, (now() at time zone 'Asia/Bangkok')::date, 1)
       on conflict (link_id, day) do update set hits = ${HITS}.hits + 1, updated_at = now()`,
      [linkId],
    );
  } catch {
    /* ยังไม่มีตาราง/ฐานสะดุด — ยอดสะสมเดิมยังนับอยู่ */
  }
}

/** BU ของลิงก์ = BU ของใบขอที่ประกาศ (ไซต์) ไม่มีค่อยใช้แผนกของประกาศลอย */
export const linkBuSql = `${trendBuSql(`coalesce(${siteBuSql('bm.site_code')}, nullif(btrim(p.department_code), ''))`)}`;

/**
 * กลุ่มที่ So Scraping ลบไปแล้วไม่ขึ้นในการ์ด (เจ้าของ 10 พ.ย. 2569 *"กลุ่มที่ลบไปแล้วจาก So Scraping อันนี้ก็ลบด้วย"*)
 * ลิงก์มีรหัสกลุ่ม = เทียบรหัส · ลิงก์เก่าไม่มีรหัส = เทียบชื่อท้ายป้าย · ป้ายไม่มีชื่อกลุ่ม ("ไม่ระบุชื่อ") ยังนับ
 * อ่านตาราง So Scraping ไม่ได้ = การ์ดขึ้น "อ่านไม่ได้" (ไม่ถอยไปโชว์ทุกกลุ่ม)
 */
const stillInSoSql = `(
  l.channel_label !~* 'facebook group\\s*·\\s*\\S'
  or (nullif(btrim(l.fb_group_id), '') is not null
      and exists (select 1 from ${SO_SCHEMA}.groups g where lower(btrim(g.fb_group_id::text)) = lower(btrim(l.fb_group_id))))
  or (nullif(btrim(l.fb_group_id), '') is null
      and exists (select 1 from ${SO_SCHEMA}.groups g
                   where lower(btrim(g.name::text)) = lower(btrim(regexp_replace(l.channel_label, '^.*facebook group\\s*·\\s*', '', 'i')))))
)`;

export type LinkClickRow = {
  label: string;
  fbGroupId: string | null;
  clicks: number;
  appIds: string[];
  /** กดปุ่มสมัครบนหน้าลิงก์ ตั้งแต่ `FUNNEL_SINCE` */
  applyPresses: number;
  /** กรอกแล้วโดนกันเพราะสมัครซ้ำใน 14 วัน ตั้งแต่ `FUNNEL_SINCE` */
  repeatBlocked: number;
};

/**
 * ยอดทั้งหมดตั้งแต่สร้างลิงก์ ต่อป้ายลิงก์ (เจ้าของ 10 พ.ย. 2569 Choice "แบบ 1 ยอดทั้งหมด ใช้ได้เลย")
 * คลิก = `hit_count` สะสม · กรอก = ใบสมัครที่มาจากลิงก์ป้ายนั้น (ฐานเดียวกัน ไม่ตามปฏิทิน — เดิมคลิกเริ่ม 10 พ.ย. แต่กรอกนับทั้งช่วง เลขย้อนแย้ง)
 * `buSet` = ชุด BU ในสิทธิ์ (null = ไม่กรอง) · ป้ายว่าง = ไม่นับ
 */
export async function loadLinkClicks(opts: { buSet: BuSet }): Promise<LinkClickRow[]> {
  /**
   * 🔴 QA 5 ธ.ค. 2569: เดิมนับใบสมัคร/กดสมัคร/โดนกันซ้ำด้วยคิวรีย่อยต่อกลุ่ม (658 กลุ่ม × 3 ตาราง) ⇒ 6.1 วิ จาก 6.3 วิของ
   * /api/recruit-overview (หน้าหลัก + ภาพรวมช้าเพราะตัวนี้) · ตอนนี้ไล่แต่ละตารางครั้งเดียวต่อลิงก์ แล้วรวมตามป้าย — นิยามเลขเดิมทุกตัว
   */
  const { rows } = await dbQuery<{ label: string; fb_group_id: string | null; clicks: string; app_ids: string[] | null; apply_presses: string; repeat_blocked: string }>(
    `with lk as (
       select l.id, l.code, btrim(l.channel_label) as label, lower(nullif(btrim(l.fb_group_id), '')) as fb_group_id, l.hit_count
         from ${LINKS} l
         left join ${POSTINGS} p on p.id = l.posting_id
         left join ${MAP} bm on bm.job_id = p.job_id
        where nullif(btrim(l.channel_label), '') is not null
          and l.channel_label ilike '%facebook group%'
          and ${stillInSoSql}
          and ${buMatchSql(linkBuSql, '$1')}
     ),
     ap as (
       select lk.label, array_agg(a.id::text) as ids
         from lk join ${APPS} a on a.link_id = lk.id
        group by lk.label
     ),
     pr as (
       select lk.label, sum(c.hits) as n
         from lk join ${CLICKS} c on c.link_code = lk.code
        where c.action = 'open_apply' and c.day >= date '${FUNNEL_SINCE}'
        group by lk.label
     ),
     rb as (
       select lk.label, count(*) as n
         from (select (au.new_value::jsonb)->>'link_id' as link_id from ${AUDIT} au
                where au.action = 'public_application.repeat_rejected' and au.created_at >= timestamptz '${FUNNEL_SINCE}T00:00:00+07:00') x
         join lk on lk.id::text = x.link_id
        group by lk.label
     ),
     g as (
       select label, max(fb_group_id) as fb_group_id, sum(hit_count) as clicks from lk group by label
     )
     select g.label, g.fb_group_id, g.clicks::text as clicks, ap.ids as app_ids,
            coalesce(pr.n, 0)::text as apply_presses, coalesce(rb.n, 0)::text as repeat_blocked
       from g
       left join ap on ap.label = g.label
       left join pr on pr.label = g.label
       left join rb on rb.label = g.label`,
    [opts.buSet],
  );
  return rows.map((r) => ({
    label: r.label,
    fbGroupId: r.fb_group_id,
    clicks: Number(r.clicks) || 0,
    appIds: r.app_ids ?? [],
    applyPresses: Number(r.apply_presses) || 0,
    repeatBlocked: Number(r.repeat_blocked) || 0,
  }));
}

export type FbGroupStat = { clicks: number; apps: number };
export type FbGroupStats = { byId: Record<string, FbGroupStat>; byName: Record<string, FbGroupStat> };

/**
 * กลุ่ม Facebook ยอดทั้งหมด — ป๊อปเลือกกลุ่ม Autopost/Gen link
 * `byId` = รหัสกลุ่ม (`soGroupLinkKey` = fb_group_id ตัวเล็ก · ลิงก์ตั้งแต่ 4 พ.ย.) · `byName` = ชื่อกลุ่มท้ายป้าย (ตัวเล็ก · ลิงก์เก่าที่ไม่มีรหัส)
 * คลิก = `hit_count` สะสม · กรอก = ใบสมัครจากลิงก์นั้น · ทุกใบขอ (ดูภาพรวมของกลุ่ม ไม่ใช่ของใบเดียว)
 */
export async function loadFbGroupStats(): Promise<FbGroupStats> {
  const { rows } = await dbQuery<{ id_key: string | null; name_key: string; clicks: string; apps: string }>(
    `select lower(nullif(btrim(l.fb_group_id), '')) as id_key,
            lower(btrim(regexp_replace(l.channel_label, '^.*facebook group\\s*·\\s*', '', 'i'))) as name_key,
            sum(l.hit_count)::text as clicks,
            (select count(*) from ${APPS} a where a.link_id = any(array_agg(l.id)))::text as apps
       from ${LINKS} l
      where l.channel_label ~* 'facebook group\\s*·\\s*\\S'
      group by 1, 2`,
  );
  const out: FbGroupStats = { byId: {}, byName: {} };
  const add = (bag: Record<string, FbGroupStat>, k: string, c: number, a: number) => {
    const cur = bag[k] ?? { clicks: 0, apps: 0 };
    bag[k] = { clicks: cur.clicks + c, apps: cur.apps + a };
  };
  for (const r of rows) {
    const c = Number(r.clicks) || 0;
    const a = Number(r.apps) || 0;
    if (r.id_key) add(out.byId, r.id_key, c, a);
    else if (r.name_key) add(out.byName, r.name_key, c, a);
  }
  return out;
}

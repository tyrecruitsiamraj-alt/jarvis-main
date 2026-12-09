/**
 * ═══ คำสั่ง Autopost → คำขอโพสต์ของ phone-box ทีละกลุ่ม (เจ้าของ 18 พ.ย. 2569) ═══
 * phone-box รับ `group_name` (ชื่อกลุ่ม) + `content` · ลิงก์สมัครแยกกลุ่มละอัน (`group_links` · 2 พ.ย. 2569)
 * ⇒ ข้อความของแต่ละกลุ่ม = caption ที่แทนลิงก์หลักด้วยลิงก์ของกลุ่มนั้น · กลุ่มที่หาชื่อไม่เจอ = ข้าม
 */
export type PhoneBoxPostDraft = { groupId: string; groupName: string; content: string };

type Snapshot = {
  caption?: unknown;
  apply_link?: unknown;
  group_ids?: unknown;
  group_links?: unknown;
};

export function phoneBoxPostsOf(snapshot: Snapshot | null | undefined, groups: readonly { id: string; name: string | null }[]): PhoneBoxPostDraft[] {
  const caption = typeof snapshot?.caption === 'string' ? snapshot.caption.trim() : '';
  if (!caption) return [];
  const mainLink = typeof snapshot?.apply_link === 'string' ? snapshot.apply_link : '';
  const ids = Array.isArray(snapshot?.group_ids) ? snapshot.group_ids.filter((x): x is string => typeof x === 'string') : [];
  const links = Array.isArray(snapshot?.group_links) ? (snapshot.group_links as Array<{ group_id?: unknown; apply_link?: unknown }>) : [];
  const out: PhoneBoxPostDraft[] = [];
  for (const id of ids) {
    const name = groups.find((g) => g.id === id)?.name?.trim();
    if (!name) continue;
    const own = links.find((l) => l.group_id === id)?.apply_link;
    const content = mainLink && typeof own === 'string' && own ? caption.split(mainLink).join(own) : caption;
    out.push({ groupId: id, groupName: name, content });
  }
  return out;
}

/**
 * ═══ โพสต์หนึ่งกลุ่มที่ส่งผ่าน phone-box — เก็บไว้กับใบสั่ง (`job_snapshot.phone_box_posts`) ═══
 * ตัวเฝ้า `api/_lib/phoneBoxTracking.ts` อัปเดต status/reason/post_url/checked_at (เจ้าของ 2 ธ.ค. 2569)
 * `send_failed` = ฝั่งเราส่งไม่ถึง phone-box (ไม่ใช่สถานะของ phone-box)
 */
export type PhoneBoxTrackedPost = {
  post_id?: string | null;
  request_id?: string | null;
  group_name?: string | null;
  status_url?: string | null;
  status?: string | null;
  reason?: string | null;
  post_url?: string | null;
  /** เวลาที่อ่านสถานะล่าสุด (ISO) */
  checked_at?: string | null;
  /** อ่านรอบล่าสุดไม่ได้เพราะอะไร · null = อ่านได้ */
  check_error?: string | null;
  /** event_id ล่าสุดที่ webhook ของ phone-box ส่งมา — ตัวเดิมซ้ำ = ข้าม (4 ธ.ค. 2569) */
  last_event_id?: string | null;
};

/** รอคิว/กำลังเตรียม/กำลังส่ง — อ่านทุก 60 วิ */
export const PHONE_BOX_ACTIVE_STATUSES: ReadonlySet<string> = new Set(['awaiting_executor', 'preparing', 'submitting']);
/** ผลอาจมาทีหลัง — อ่านซ้ำเป็นระยะ ห้ามสร้างโพสต์ใหม่จากสถานะนี้ */
export const PHONE_BOX_RECHECK_STATUSES: ReadonlySet<string> = new Set(['pending_approval', 'uncertain']);

export type PhoneBoxStatusTone = 'success' | 'warn' | 'danger' | 'neutral';

/**
 * คำบนจอของสถานะที่ phone-box (สเปกเจ้าของ 2 ธ.ค. 2569 — แทนชุด 17 พ.ย.)
 * submitted ไม่มีลิงก์ = "โพสต์สำเร็จ · ยังไม่มีลิงก์" · ไม่รู้จัก = คำเดิมของ phone-box (ไม่เดา)
 */
export function phoneBoxStatusText(v: {
  status?: string | null;
  post_url?: string | null;
  published?: boolean | null;
  check_error?: string | null;
}): { text: string; tone: PhoneBoxStatusTone } {
  const base = phoneBoxStatusBase(v);
  // อ่านรอบล่าสุดไม่ได้ = บอกตรง ๆ แต่คงสถานะล่าสุดที่รู้ไว้ (เจ้าของ 4 ธ.ค. 2569 "ติดต่อ phone-box ไม่ได้ ให้แสดง ตรวจสถานะไม่ได้ชั่วคราว และเก็บสถานะล่าสุดไว้")
  if (v.check_error && v.status) return { text: `ตรวจสถานะไม่ได้ชั่วคราว · ล่าสุด ${base.text}`, tone: 'warn' };
  if (v.check_error) return { text: 'ตรวจสถานะไม่ได้ชั่วคราว', tone: 'warn' };
  return base;
}

function phoneBoxStatusBase(v: { status?: string | null; post_url?: string | null }): { text: string; tone: PhoneBoxStatusTone } {
  switch (v.status ?? '') {
    case 'awaiting_executor':
      // phone-box รับงานแล้ว ยังไม่มีเครื่องหยิบไปโพสต์ (ทีม phone-box 4 ธ.ค. 2569 "ให้แสดงว่า รับงานแล้ว รอเครื่องโพสต์")
      return { text: 'รับงานแล้ว รอเครื่องโพสต์', tone: 'warn' };
    case 'preparing':
      return { text: 'กำลังเตรียมโพสต์', tone: 'warn' };
    case 'submitting':
      return { text: 'กำลังส่ง', tone: 'warn' };
    case 'submitted':
      return v.post_url ? { text: 'โพสต์สำเร็จ', tone: 'success' } : { text: 'โพสต์สำเร็จ · ยังไม่มีลิงก์', tone: 'success' };
    case 'pending_approval':
      return { text: 'รอแอดมินกลุ่มอนุมัติ', tone: 'warn' };
    case 'uncertain':
      return { text: 'ต้องตรวจผลบน Facebook', tone: 'warn' };
    case 'failed':
      return { text: 'ล้มเหลว', tone: 'danger' };
    case 'cancelled':
      return { text: 'ยกเลิกแล้ว', tone: 'neutral' };
    case 'send_failed':
      return { text: 'ส่งไม่ถึง phone-box', tone: 'danger' };
    case 'not_found':
      return { text: 'phone-box ไม่พบรายการนี้', tone: 'neutral' };
    case 'error':
      return { text: 'อ่านสถานะไม่ได้', tone: 'danger' };
    case '':
      return { text: 'ยังไม่ได้อ่านสถานะ', tone: 'neutral' };
    default:
      return { text: String(v.status), tone: 'neutral' };
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** ช่องจากคำตอบ phone-box (POST/GET ตัวเดียวกัน) → ช่องที่เก็บ · ไม่มีค่า = ไม่ส่งคีย์นั้น (ไม่ทับของเดิมด้วย null) */
export function parsePhoneBoxPost(json: unknown): Partial<PhoneBoxTrackedPost> {
  const b = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const out: Partial<PhoneBoxTrackedPost> = {};
  const id = str(b.id);
  if (id) out.post_id = id;
  const rid = str(b.request_id);
  if (rid) out.request_id = rid;
  const url = str(b.status_url);
  if (url) out.status_url = url;
  const st = str(b.status);
  if (st) out.status = st;
  const g = str(b.group_name);
  if (g) out.group_name = g;
  // reason / post_url เป็น null ได้จริง (ล้มแล้วกลับมาสำเร็จ) — เก็บตามที่ API บอกเมื่อมีสถานะมาด้วย
  if (st) {
    out.reason = str(b.reason);
    // ลิงก์ที่ไม่ใช่ http(s) (เช่น javascript:) ไม่เก็บ — ค่านี้ไปเป็นลิงก์ให้คนกดบนจอ (QA 5 ธ.ค. 2569)
    const pu = str(b.post_url);
    out.post_url = pu && /^https?:\/\//i.test(pu) ? pu : null;
  }
  return out;
}

/** สถานะ phone-box → กองของตาราง Autopost (So Scraping) — ใช้นับยอดต่อใบให้ตรงผลจริง */
// นับเผยแพร่แล้วเมื่อได้ลิงก์เท่านั้น — กติกาเดียวกับ So Scraping (เจ้าของ 9 ธ.ค. 2569) · สำเร็จแต่ไม่มีลิงก์ = รอ
export function soStatusOfPhoneBox(status: string | null | undefined, postUrl: string | null | undefined): 'posted' | 'failed' | 'waiting' {
  if (postUrl) return 'posted';
  if (status === 'failed' || status === 'cancelled' || status === 'send_failed' || status === 'not_found') return 'failed';
  return 'waiting';
}

/**
 * ═══ สถานะใบสั่งโพสต์ที่ส่งผ่าน phone-box — กติกาเดียวกับ So Scraping (เจ้าของ 9 ธ.ค. 2569) ═══
 * > "สถานะทำไมไม่ทำให้เหมือนกับทาง So Scraping ไปเลย" + ทีม phone-box "202 = รับเข้าคิว · นับโพสต์แล้วเมื่อได้ post_url เท่านั้น"
 * เดิม phone-box ตอบ 202 ใบขึ้น "โพสต์แล้ว" ทันที ทั้งที่ยังไม่มีลิงก์ (รวมงานที่ phone-box ยกเลิกทีหลัง)
 * - มีกลุ่มที่ได้ลิงก์ → posted
 * - ยังมีกลุ่มรอคิว/กำลังโพสต์ → in_progress
 * - โพสต์แล้วแต่ยังไม่มีลิงก์ (ต้องตรวจผล · รอแอดมินอนุมัติ · สำเร็จไม่มีลิงก์) → รอ 24 ชม. นับจากวันสั่ง แล้วค่อยตีกลับ
 * - จบหมดแล้วไม่ได้ลิงก์สักกลุ่ม → rejected "ตีกลับ: …" · ภายหลังได้ลิงก์ = กลับเป็น posted (ตัวเฝ้าอ่านต่อ 14 วัน)
 * ตรรกะล้วน · ตัวเขียนฐานอยู่ `api/_lib/phoneBoxTracking.ts` (syncPhoneBoxOrderStatus)
 */
export const PHONE_BOX_UNCONFIRMED_GRACE_MS = 24 * 3_600_000;
/** คำนำหน้าใบที่ระบบตีกลับ — คำเดียวกับ So Scraping (soRejectReason ตัดคำนี้ออกตอนแสดง) */
export const PHONE_BOX_REJECT_PREFIX = 'ตีกลับ:';
const UNCONFIRMED_STATUSES: ReadonlySet<string> = new Set(['uncertain', 'pending_approval', 'submitted']);
const DONE_STATUSES: ReadonlySet<string> = new Set(['failed', 'cancelled', 'send_failed', 'not_found']);

/* ═══ phone-box พักบัญชี (9 ธ.ค. 2569) ═══
 * วันนี้ 08:50–09:38 คำสั่ง 7 ใบตีกลับเพราะ phone-box ตอบ "Posting is paused for this account" (น่าจะเพราะ Facebook จำกัดการโพสต์)
 * ป๊อปยังขึ้น "ใช้ได้" ทีมกดซ้ำบัญชีเดิม 5 รอบ · เจ้าของเลือก "เตือนในป๊อป + แปลไทย" (ไม่กันส่ง เพราะไม่รู้ว่า phone-box เปิดกลับตอนไหน)
 */
const PHONE_BOX_PAUSED = /posting is paused for this account/i;
export const PHONE_BOX_PAUSED_TEXT = 'phone-box พักการโพสต์ของบัญชีนี้อยู่';
/** เหตุที่ phone-box ตอบเป็นอังกฤษ → คำไทยบนจอ · ที่ไม่รู้จักคงเดิม */
export function phoneBoxReasonText(reason: string | null | undefined): string {
  return (reason ?? '').replace(/posting is paused for this account/gi, PHONE_BOX_PAUSED_TEXT);
}
/**
 * บัญชีนี้ phone-box พักอยู่ไหม — ดูใบล่าสุดของบัญชี: ส่งไม่ผ่านทุกกลุ่มเพราะพักบัญชี = พักตั้งแต่เวลาใบนั้น
 * ใบหลังจากนั้นมีกลุ่มที่ phone-box รับ = เปิดแล้ว (null)
 */
export function phoneBoxPausedSince(
  latestFirst: ReadonlyArray<{ created_at: string; posts: readonly Pick<PhoneBoxTrackedPost, 'status' | 'reason'>[] }>,
): string | null {
  const last = latestFirst.find((o) => o.posts.length > 0);
  if (!last) return null;
  return last.posts.every((p) => p.status === 'send_failed' && PHONE_BOX_PAUSED.test(p.reason ?? '')) ? last.created_at : null;
}

export type PhoneBoxOrderVerdict = { status: 'in_progress' | 'posted' | 'rejected'; note: string | null };

export function phoneBoxOrderVerdict(
  posts: readonly PhoneBoxTrackedPost[],
  sentAtMs: number,
  now: number,
): PhoneBoxOrderVerdict | null {
  if (posts.length === 0) return null;
  const linked = posts.filter((p) => p.post_url).length;
  if (linked > 0) return { status: 'posted', note: null };
  const st = (p: PhoneBoxTrackedPost) => (p.status ?? '').trim();
  // ยังไม่จบ = รอคิว/กำลังโพสต์/ยังไม่ได้อ่าน/สถานะที่ไม่รู้จัก (ไม่เดาว่าจบ)
  if (posts.some((p) => !UNCONFIRMED_STATUSES.has(st(p)) && !DONE_STATUSES.has(st(p)))) return { status: 'in_progress', note: null };
  const unconfirmed = posts.filter((p) => UNCONFIRMED_STATUSES.has(st(p))).length;
  if (unconfirmed > 0 && now - sentAtMs < PHONE_BOX_UNCONFIRMED_GRACE_MS) return { status: 'in_progress', note: null };
  // เหตุแยกตามคำที่ phone-box ตอบ (ไทยแล้วตั้งแต่ 9 ธ.ค.) · ไม่มีเหตุ = คำสถานะบนจอ
  const counts = new Map<string, number>();
  for (const p of posts) {
    const why = phoneBoxReasonText(p.reason).trim() || phoneBoxStatusText({ status: p.status }).text;
    counts.set(why, (counts.get(why) ?? 0) + 1);
  }
  const whys = [...counts].sort((a, b) => b[1] - a[1]);
  const shown = whys.slice(0, 3).map(([w, n]) => `${w} ${n} กลุ่ม`);
  if (whys.length > 3) shown.push(`อื่น ๆ ${whys.slice(3).reduce((n, [, c]) => n + c, 0)} กลุ่ม`);
  return { status: 'rejected', note: `${PHONE_BOX_REJECT_PREFIX} ส่งผ่าน phone-box ไม่ได้ลิงก์โพสต์สักกลุ่ม · ${shown.join(' · ')}` };
}

/**
 * ใบที่เขียนทับได้ — เฉพาะที่ระบบตั้งเอง: in_progress · posted · rejected ที่ระบบตีกลับ (ตัวนี้หรือขาส่งรุ่นก่อน "ส่ง phone-box (")
 * ใบที่คนตีกลับ/ยกเลิกเอง ไม่แตะ
 */
export function phoneBoxOrderStatusOwnedBySystem(status: string | null | undefined, notes: string | null | undefined): boolean {
  if (status === 'in_progress' || status === 'posted') return true;
  if (status !== 'rejected') return false;
  const n = (notes ?? '').trim();
  return n.startsWith(`${PHONE_BOX_REJECT_PREFIX} ส่งผ่าน phone-box`) || n.startsWith('ส่ง phone-box (');
}

/* ═══ กลุ่มของบัญชีมือถือ (เจ้าของ 25 พ.ย. 2569 · Choice "เลือกได้เฉพาะกลุ่มของบัญชี") ═══
 * > "ดู jarvis ขาส่งงานมา phone box … มันส่งกลุ่มมาไม่ตรงเยอะเลย เหมือนมันไม่ใช่กลุ่มของ account นั้น"
 * ต้นเหตุ: ป๊อป Autopost ให้ทุกบัญชีเลือกได้ทุกกลุ่มของ So Scraping (2 พ.ย. 2569 — So Scraping กดเข้าร่วมให้เอง)
 * แต่มือถือโพสต์ได้เฉพาะกลุ่มที่บัญชีอยู่จริง ⇒ phone-box ตีกลับ "ถาวร: ไม่พบกลุ่มในรายชื่อของบัญชี" (OPL6910028 ตีกลับ 25/27)
 * ⇒ บัญชีที่ส่งผ่าน phone-box เหลือเฉพาะกลุ่มที่ชื่อตรงกับรายชื่อกลุ่มของบัญชีนั้นที่ phone-box (GET /v1/accounts/{id}/groups)
 * อ่านไม่ได้ = ไม่มีกลุ่มให้เลือก (ไม่ส่งมั่ว) · ป๊อปกับ server ใช้ `soGroupsOfAccount` ตัวเดียวกัน
 */

/** ชื่อกลุ่มเทียบกันได้ — ตัดช่องว่างล่องหน/ช่องว่างซ้ำ ตัวพิมพ์เล็ก */
export function phoneBoxGroupKey(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** ชื่อกลุ่มจากคำตอบของ phone-box · ไม่มีรายการ / มีรายการแต่อ่านชื่อไม่ได้เลย = null (ถือว่าอ่านไม่ได้) */
export function phoneBoxGroupNamesOf(body: unknown): string[] | null {
  const list = (body as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(list)) return null;
  const pick = (g: Record<string, unknown>) =>
    [g.name, g.group_name, g.title, g.display_name].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? null;
  const names = list.map((g) => (g && typeof g === 'object' ? pick(g as Record<string, unknown>) : null)).filter((v): v is string => Boolean(v));
  return list.length > 0 && names.length === 0 ? null : names;
}

type AccountGroups = { id: string; groupIds: string[]; warning: string | null };
type GroupOwners = { id: string; name: string | null; accountIds: string[] };

/**
 * จำกัดกลุ่มของบัญชีมือถือ — `groupIds` = กลุ่มของ So Scraping ที่ชื่อตรงกับรายชื่อของบัญชีที่ phone-box · ถอดบัญชีออกจาก `accountIds` ของกลุ่มอื่น
 * `names` null = อ่านไม่ได้ ⇒ ไม่มีกลุ่ม + คำเตือน
 */
export function limitToPhoneBoxGroups<A extends AccountGroups, G extends GroupOwners>(
  acc: A,
  groups: readonly G[],
  names: readonly string[] | null,
): { account: A; groups: G[]; matched: number } {
  const keys = new Set((names ?? []).map(phoneBoxGroupKey));
  const mine = new Set(groups.filter((g) => keys.has(phoneBoxGroupKey(g.name))).map((g) => g.id));
  return {
    account: {
      ...acc,
      groupIds: [...mine],
      warning: names === null ? 'อ่านรายชื่อกลุ่มของบัญชีมือถือไม่ได้ — ลองเปิดป๊อปใหม่' : acc.warning,
    },
    groups: groups.map((g) => (mine.has(g.id) || !g.accountIds.includes(acc.id) ? g : { ...g, accountIds: g.accountIds.filter((x) => x !== acc.id) })),
    matched: mine.size,
  };
}

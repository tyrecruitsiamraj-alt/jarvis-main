import { CONNECTED_CALL_OUTCOMES, UNREACHED_CALL_OUTCOMES } from './callOutcomeBuckets';

/**
 * กรอง "คนของเรา" ในผลแมทที่เก็บไว้ (board_match_results) ให้เหลือเฉพาะคนที่ "ยังพร้อม"
 *
 * ผลแมทเป็น snapshot ตอนคิด — คนในนั้นอาจถูกดึงไปใบขออื่นหรือหลุดจาก pool รอลงงานไปแล้ว
 * ฟังก์ชันนี้กรองตอน "แสดง/เสิร์ฟ" โดยไม่แตะ snapshot และไม่ต้องคิด AI ใหม่ เพื่อให้
 * server (matching-list, board-candidates) และ client (หน้า Matching) กรองด้วยตรรกะชุดเดียวกัน
 *
 * เกณฑ์ "ไม่พร้อม" (ซ่อน):
 *  - ไม่อยู่ใน board pool "รอลงงาน" ปัจจุบันแล้ว (ถูกลงงาน/เปลี่ยนสถานะใน ERP), หรือ
 *  - มีการจอง/ติดต่อ/ลงงาน (active proposal) ค้างอยู่กับใบขอ "อื่น"
 * ยังแสดง ถ้าคนนั้น active อยู่กับใบขอ "นี้" เอง (เป็นตัวเลือกของใบนี้)
 */
export type BoardAvailabilityContext = {
  /** card_id ของคนที่ยังอยู่ใน pool รอลงงานปัจจุบัน */
  availableCardIds: ReadonlySet<number>;
  /** card_id → job_id ของใบขอที่คนนั้นถูกจอง/ติดต่อ/ลงงานอยู่ (active) */
  activeJobByCardId: ReadonlyMap<number, string>;
  /**
   * card_id → ถังปัจจุบันบนบอร์ด (ไม่มีงาน / Re Use / Drop) — ป้ายถังในผลแมทเป็นค่าตอนคิด (snapshot)
   * QA 17 ต.ค. 2569: ผลแมท 3 ก.ย. ติดป้าย "To do" ทั้งที่คนนั้นอยู่ Drop แล้ว ⇒ ทับด้วยถังปัจจุบันตอนเสิร์ฟ
   */
  columnLabelByCardId?: ReadonlyMap<number, string>;
  /**
   * เก็บไปโทรเองแล้ว (เจ้าของ 27 พ.ย. 2569 "ทำเหมือนหน้าการติดต่อเลย" · "หน้า match คนเก็บไปแล้วทำไมไม่หาย มันจะชนกับคนอื่น")
   * มีคนถือล็อกอยู่ = ออกจากกองจับคู่ทุกใบ (อยู่หน้าการติดต่อของคนเก็บ) — ล็อกหมดอายุ/ปล่อย = กลับมา
   */
  heldCardIds?: ReadonlySet<number>;
  /** ผลโทรที่ห้ามจับคู่ใบเดิม: ไม่สนใจงานนี้ · ติดต่อไม่ได้ (Choice 27 พ.ย. 2569) — card_id → ใบขอ */
  blockedJobsByCardId?: ReadonlyMap<number, ReadonlySet<string>>;
  /** ผลโทรที่ห้ามจับคู่ทุกใบ: ไม่หางานแล้ว · ผิดคน/เบอร์ผิด */
  blockedAllCardIds?: ReadonlySet<number>;
  /**
   * ติดต่อไม่ได้สะสม 3 ใบในงานลักษณะเดียวกัน (คน + AI รวม) = ไม่แนะนำงานลักษณะนั้น 30 วัน (เจ้าของ 30 พ.ย. 2569)
   * card_id → รหัสลักษณะงาน (job family A–F) ที่ยังโดนกันอยู่ · คิดจาก `buildBoardContactBlocks`
   */
  blockedFamiliesByCardId?: ReadonlyMap<number, ReadonlySet<string>>;
  /** ใบขอ → ลักษณะงาน (job_family_code ของผลแมท) — ใช้คู่กับ `blockedFamiliesByCardId` · ไม่รู้ลักษณะงาน = ไม่กัน */
  jobFamilyByJobId?: ReadonlyMap<string, string>;
  /**
   * แจ้งเข้าใน ERP แล้ว (เทียบเบอร์) หลังการ์ดขยับครั้งสุดท้าย = ได้งานแล้วแต่บอร์ดยังไม่ย้าย ⇒ ไม่อยู่ในกองว่าง
   * คิดจาก `cardsPlacedSinceLastMove`
   */
  placedCardIds?: ReadonlySet<number>;
};

/** ทับป้ายถังในผลแมทด้วยถังปัจจุบัน (pure) — ไม่รู้ถังปัจจุบัน = คงค่าเดิม */
export function withCurrentColumnLabels<T extends { card_id: number; column_label?: string | null }>(
  matches: readonly T[],
  ctx: BoardAvailabilityContext,
): T[] {
  const labels = ctx.columnLabelByCardId;
  if (!labels || labels.size === 0) return [...matches];
  return matches.map((m) => {
    const now = labels.get(m.card_id);
    return now && now !== m.column_label ? { ...m, column_label: now } : m;
  });
}

/** คนนี้ยังพร้อมสำหรับใบขอ jobId ไหม (pure) */
export function isBoardCandidateAvailable(
  cardId: number,
  jobId: string,
  ctx: BoardAvailabilityContext,
): boolean {
  if (!ctx.availableCardIds.has(cardId)) return false;
  if (ctx.placedCardIds?.has(cardId)) return false;
  if (ctx.heldCardIds?.has(cardId) || ctx.blockedAllCardIds?.has(cardId)) return false;
  if (ctx.blockedJobsByCardId?.get(cardId)?.has(jobId)) return false;
  const family = ctx.jobFamilyByJobId?.get(jobId);
  if (family && ctx.blockedFamiliesByCardId?.get(cardId)?.has(family)) return false;
  const activeJob = ctx.activeJobByCardId.get(cardId);
  if (activeJob != null && activeJob !== jobId) return false;
  return true;
}

/** กรอง array ของแมท (อะไรก็ได้ที่มี card_id) ให้เหลือเฉพาะคนที่ยังพร้อมสำหรับ jobId */
export function filterAvailableBoardMatches<T extends { card_id: number }>(
  matches: readonly T[] | null | undefined,
  jobId: string,
  ctx: BoardAvailabilityContext,
): T[] {
  if (!matches) return [];
  return matches.filter((m) => isBoardCandidateAvailable(m.card_id, jobId, ctx));
}

// ─── เรียนรู้จากผลโทร (เจ้าของ 30 พ.ย. 2569 "ที่จับคู่คนแล้วไม่ได้ ทำไงให้ระบบรู้ และเรียนรู้ว่าจะไม่ทำซ้ำอีก") ───

/** เบอร์ → 9 หลักท้าย (กุญแจเดียวกับ `K9` ฝั่ง ERP) · ไม่ถึง 9 หลัก = null */
export function phoneKey9(raw: string | null | undefined): string | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : null;
}

/**
 * ผลโทรหนึ่งครั้งของเลนจับคู่งาน — มาจากสองทาง แต่ตัดสินด้วยกติกาเดียว
 * - `staff` = เจ้าหน้าที่ลงผลจากการ "เก็บไปโทรเอง" (`candidate_call_holds`)
 * - `ai` = ผล AI โทร (`lumos_dispatch_queue` person_ref `card-` / `ir-`)
 */
export type BoardContactEvent = {
  source: 'staff' | 'ai';
  /** card_id บนบอร์ด (ref `card-<id>` / hold source=board) · คนจาก iRecruit = null แล้วโยงด้วยเบอร์ */
  cardId: number | null;
  phone: string | null;
  jobId: string;
  outcome: string;
  /** ขอบเขตของ "ไม่สนใจ" ที่เจ้าหน้าที่เลือก (job / all) */
  scope?: string | null;
  /** เวลาที่ได้ผล (ISO) */
  at: string;
};

/** ติดต่อไม่ได้กี่ใบ (ในงานลักษณะเดียวกัน) ถึงจะกัน */
export const UNREACHED_FAMILY_BLOCK_COUNT = 3;
/** กันงานลักษณะนั้นกี่วัน นับจากใบที่ครบจำนวน */
export const UNREACHED_FAMILY_BLOCK_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * แปลงผลโทรทั้งหมดเป็นรายการกัน (pure · นิยามเดียวของทั้งระบบ)
 * - ผิดคน/เบอร์ผิด · ไม่หางานแล้ว (ไม่สนใจ · ทุกงาน) = ไม่แนะนำทุกใบ
 * - ไม่สนใจใบนี้ (คนหรือ AI) · ติดต่อไม่ได้ (คนหรือ AI · ไม่รับสาย/สายไม่ว่าง/ไม่ตอบ/โทรไม่ออก) = ไม่แนะนำใบนั้น
 * - ติดต่อไม่ได้สะสม 3 ใบในลักษณะงานเดียวกัน = ไม่แนะนำงานลักษณะนั้น 30 วัน
 *   นับหนึ่งใบต่อหนึ่งทาง (AI โทรซ้ำในใบเดิมกี่รอบก็นับ 1 · คนโทรใบเดียวกันอีกที่ก็นับอีก 1)
 *   คุยติดเมื่อไหร่ (สนใจ/ไม่สนใจ/ขอเลื่อน) ตัวนับของลักษณะนั้นเริ่มใหม่
 * คนจาก iRecruit (`ir-`) โยงเข้าการ์ดด้วยเบอร์ — ถ้าเบอร์ตรงการ์ดหลายใบ กันทุกใบ
 */
export function buildBoardContactBlocks(
  events: readonly BoardContactEvent[],
  opts: {
    cardIdsByPhone: ReadonlyMap<string, readonly number[]>;
    jobFamilyByJobId: ReadonlyMap<string, string>;
    now: Date;
  },
): Required<Pick<BoardAvailabilityContext, 'blockedJobsByCardId' | 'blockedAllCardIds' | 'blockedFamiliesByCardId'>> {
  const blockedAllCardIds = new Set<number>();
  const blockedJobsByCardId = new Map<number, Set<string>>();
  const familyEvents = new Map<number, Map<string, Array<{ at: number; key: string; reached: boolean }>>>();

  for (const e of events) {
    const cards = new Set<number>();
    if (e.cardId != null && Number.isFinite(e.cardId) && e.cardId !== 0) cards.add(e.cardId);
    const k = phoneKey9(e.phone);
    for (const id of (k && opts.cardIdsByPhone.get(k)) || []) cards.add(id);
    if (cards.size === 0) continue;

    const out = e.outcome;
    const unreached = (UNREACHED_CALL_OUTCOMES as readonly string[]).includes(out);
    const reached = (CONNECTED_CALL_OUTCOMES as readonly string[]).includes(out);
    const blockAll = out === 'wrong_person' || (out === 'declined' && e.scope === 'all');
    const blockJob = !blockAll && (out === 'declined' || unreached);
    const family = opts.jobFamilyByJobId.get(e.jobId);
    const at = new Date(e.at).getTime();

    for (const id of cards) {
      if (blockAll) blockedAllCardIds.add(id);
      if (blockJob) {
        const set = blockedJobsByCardId.get(id) ?? new Set<string>();
        set.add(e.jobId);
        blockedJobsByCardId.set(id, set);
      }
      if (family && Number.isFinite(at) && (unreached || reached)) {
        const byFam = familyEvents.get(id) ?? new Map();
        const list = byFam.get(family) ?? [];
        list.push({ at, key: `${e.source}|${e.jobId}`, reached });
        byFam.set(family, list);
        familyEvents.set(id, byFam);
      }
    }
  }

  const nowMs = opts.now.getTime();
  const blockedFamiliesByCardId = new Map<number, Set<string>>();
  for (const [id, byFam] of familyEvents) {
    for (const [family, list] of byFam) {
      list.sort((a, b) => a.at - b.at);
      let counted = new Set<string>();
      let blockedUntil = 0;
      for (const ev of list) {
        if (ev.at < blockedUntil) continue; // ช่วงที่กันอยู่ไม่นับซ้อน
        if (ev.reached) {
          counted = new Set();
          continue;
        }
        counted.add(ev.key);
        if (counted.size >= UNREACHED_FAMILY_BLOCK_COUNT) {
          blockedUntil = ev.at + UNREACHED_FAMILY_BLOCK_DAYS * DAY_MS;
          counted = new Set();
        }
      }
      if (blockedUntil > nowMs) {
        const set = blockedFamiliesByCardId.get(id) ?? new Set<string>();
        set.add(family);
        blockedFamiliesByCardId.set(id, set);
      }
    }
  }
  return { blockedAllCardIds, blockedJobsByCardId, blockedFamiliesByCardId };
}

/**
 * คนในกองที่แจ้งเข้าใน ERP แล้ว (เทียบเบอร์) **หลัง** การ์ดขยับครั้งสุดท้าย — ได้งานแล้วแต่บอร์ดยังไม่ย้าย
 * แจ้งเข้าก่อนการ์ดขยับ = มีคนย้ายเขากลับเข้ากองเองหลังจบงานเดิม ⇒ ยังว่าง
 * การ์ดไม่มีวันขยับ = แจ้งเข้าครั้งไหนก็ถือว่าได้งานแล้ว
 * วันที่เทียบเป็นวันปฏิทินไทย (YYYY-MM-DD) · แจ้งเข้าวันเดียวกับวันที่ขยับ = ได้งาน
 */
export function cardsPlacedSinceLastMove(
  pool: ReadonlyArray<{ card_id: number; mobile: string | null; last_activity_at: string | null }>,
  informDaysByPhone: ReadonlyMap<string, readonly string[]>,
): Set<number> {
  const placed = new Set<number>();
  for (const c of pool) {
    const k = phoneKey9(c.mobile);
    const days = k ? informDaysByPhone.get(k) : undefined;
    if (!days?.length) continue;
    const moved = c.last_activity_at
      ? new Date(c.last_activity_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
      : '';
    if (days.some((d) => d >= moved)) placed.add(c.card_id);
  }
  return placed;
}

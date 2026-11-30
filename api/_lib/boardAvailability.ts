import { listBoardMatchPool } from './boardCandidatesSql.js';
import { listActiveProposals } from './candidateProposals.js';
import { loadInformDaysByPhone } from './applicantSourceSql.js';
import { logError } from './logger.js';
import { queueCancelled, queueLastResultAt, queueOutcome } from './lumosQueueDefs.js';
import { dbQuery } from './postgres.js';
import { tableInAppSchema } from './schema.js';
// pure filter ใช้ร่วมกับหน้าเว็บ (zero-drift) — src ถูก ship เข้า production image แล้ว (ดู deploy-topology)
import {
  buildBoardContactBlocks,
  cardsPlacedSinceLastMove,
  phoneKey9,
  type BoardAvailabilityContext,
  type BoardContactEvent,
} from '@/lib/boardMatchAvailability';

/** ย้อนดูใบแจ้งเข้า ERP กี่วัน — คนที่แจ้งเข้านานกว่านี้แล้วยังอยู่ในกอง = กลับมาว่างแล้ว */
const PLACED_LOOKBACK_DAYS = 180;

/**
 * รวบรวมสถานะ "ความพร้อม" ของคนของเรา ณ ปัจจุบัน เพื่อกรองผลแมทที่เก็บไว้:
 *  - availableCardIds = คนที่ยังอยู่ในกองจับคู่งาน (ไม่มีงาน/Re Use/Drop · 17 ต.ค. 2569)
 *  - activeJobByCardId = คนที่ถูกจอง/ติดต่อ/ลงงานค้างอยู่ (source=board) แมพไปยังใบขอนั้น
 *  - ผลโทรของคนและ AI (`loadBoardContactBlocks`) · แจ้งเข้า ERP แล้ว (`placedCardIds`)
 */
export async function loadBoardAvailabilityContext(): Promise<BoardAvailabilityContext> {
  const availableCardIds = new Set<number>();
  const activeJobByCardId = new Map<number, string>();
  const columnLabelByCardId = new Map<number, string>();
  const cardIdsByPhone = new Map<string, number[]>();
  let placedCardIds = new Set<number>();
  try {
    const [pool, active, informs] = await Promise.all([
      listBoardMatchPool(5000),
      listActiveProposals(),
      loadInformDaysByPhone(ymdDaysAgo(PLACED_LOOKBACK_DAYS)).catch((e) => {
        // ERP ล่ม = ไม่กรองเพิ่ม (ถอยไปพฤติกรรมเดิม · ห้ามทำให้หน้าจับคู่ล้ม)
        logError('board-availability.informs.fail', { message: e instanceof Error ? e.message : String(e) });
        return new Map<string, string[]>();
      }),
    ]);
    for (const c of pool) {
      if (!Number.isFinite(c.card_id)) continue;
      availableCardIds.add(c.card_id);
      if (c.column_label) columnLabelByCardId.set(c.card_id, c.column_label);
      const k = phoneKey9(c.mobile);
      if (k) cardIdsByPhone.set(k, [...(cardIdsByPhone.get(k) ?? []), c.card_id]);
    }
    placedCardIds = cardsPlacedSinceLastMove(pool, informs);
    for (const p of active) {
      if (p.source !== 'board') continue;
      const cardId = Number(String(p.candidate_ref).replace(/[^0-9]/g, ''));
      if (Number.isFinite(cardId) && cardId !== 0) activeJobByCardId.set(cardId, p.job_id);
    }
  } catch (e) {
    logError('board-availability.load.fail', { message: e instanceof Error ? e.message : String(e) });
  }
  const contact = await loadBoardContactBlocks(cardIdsByPhone);
  return { availableCardIds, activeJobByCardId, columnLabelByCardId, placedCardIds, ...contact };
}

function ymdDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
}

type ContactBlocks = Pick<
  BoardAvailabilityContext,
  'heldCardIds' | 'blockedJobsByCardId' | 'blockedAllCardIds' | 'blockedFamiliesByCardId' | 'jobFamilyByJobId'
>;

/**
 * ผลโทรของเลนจับคู่งาน → ใครออกจากกองจับคู่ (กติกาอยู่ `buildBoardContactBlocks` ที่เดียว)
 * - ล็อก "เก็บไปโทรเอง" ที่ยังถืออยู่ (source=board · ไม่ปล่อย · ไม่หมดอายุ) = ออกทุกใบ (เจ้าของ 27 พ.ย. 2569)
 * - ผลที่เจ้าหน้าที่ลง (board + irecruit) และผล AI โทร (`card-` / `ir-` · ไม่นับสายที่ยกเลิก) ใช้กติกาเดียวกัน (30 พ.ย. 2569)
 * อ่านไม่ได้ = ไม่กรอง (ถอยไปพฤติกรรมเดิม · ห้ามทำให้หน้าจับคู่ล้ม)
 */
async function loadBoardContactBlocks(cardIdsByPhone: ReadonlyMap<string, readonly number[]>): Promise<ContactBlocks> {
  const heldCardIds = new Set<number>();
  const events: BoardContactEvent[] = [];
  const jobFamilyByJobId = new Map<string, string>();
  const read = async <T>(tag: string, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await fn();
    } catch (e) {
      logError(`board-availability.${tag}.fail`, { message: e instanceof Error ? e.message : String(e) });
      return [];
    }
  };
  const [holds, calls, families] = await Promise.all([
    read('holds', async () =>
      (
        await dbQuery<{
          source: string; candidate_ref: string; phone_e164: string | null; job_id: string; held: boolean;
          result_outcome: string | null; result_scope: string | null; at: string;
        }>(
          `select source, candidate_ref, phone_e164, job_id,
                  (source = 'board' and released_at is null and expires_at > now()) as held,
                  result_outcome, result_scope, coalesce(result_at, updated_at) as at
             from ${tableInAppSchema('candidate_call_holds')}
            where source in ('board', 'irecruit')
              and ((source = 'board' and released_at is null and expires_at > now()) or result_outcome is not null)`,
        )
      ).rows,
    ),
    read('ai-calls', async () =>
      (
        await dbQuery<{ person_ref: string; job_ref: string; phone: string | null; outcome: string; at: string }>(
          `select q.person_ref, q.job_ref,
                  coalesce(q.payload->>'recipient_phone', q.payload->>'phone', q.result->>'phone') as phone,
                  ${queueOutcome('q')} as outcome, ${queueLastResultAt('q')} as at
             from ${tableInAppSchema('lumos_dispatch_queue')} q
            where (q.person_ref like 'card-%' or q.person_ref like 'ir-%')
              and coalesce(q.job_ref, '') <> 'follow'
              and ${queueOutcome('q')} is not null
              and not ${queueCancelled('q')}`,
        )
      ).rows,
    ),
    read('families', async () =>
      (
        await dbQuery<{ job_id: string; family: string }>(
          `select job_id, result->>'job_family_code' as family
             from ${tableInAppSchema('board_match_results')}
            where result->>'job_family_code' is not null`,
        )
      ).rows,
    ),
  ]);

  for (const f of families) jobFamilyByJobId.set(f.job_id, f.family);
  const cardIdOf = (ref: string) => {
    const n = Number(String(ref).replace(/[^0-9]/g, ''));
    return Number.isFinite(n) && n !== 0 ? n : null;
  };
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ''));
  for (const h of holds) {
    const cardId = h.source === 'board' ? cardIdOf(h.candidate_ref) : null;
    if (h.held && cardId != null) heldCardIds.add(cardId);
    if (h.result_outcome) {
      events.push({
        source: 'staff', cardId, phone: h.phone_e164, jobId: h.job_id,
        outcome: h.result_outcome, scope: h.result_scope, at: iso(h.at),
      });
    }
  }
  for (const c of calls) {
    events.push({
      source: 'ai',
      cardId: c.person_ref.startsWith('card-') ? cardIdOf(c.person_ref) : null,
      phone: c.phone, jobId: c.job_ref, outcome: c.outcome, at: iso(c.at),
    });
  }
  const blocks = buildBoardContactBlocks(events, { cardIdsByPhone, jobFamilyByJobId, now: new Date() });
  return { heldCardIds, jobFamilyByJobId, ...blocks };
}

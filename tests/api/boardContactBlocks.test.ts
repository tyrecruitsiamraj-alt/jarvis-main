import { describe, expect, it } from 'vitest';
import {
  buildBoardContactBlocks,
  cardsPlacedSinceLastMove,
  isBoardCandidateAvailable,
  phoneKey9,
  type BoardAvailabilityContext,
  type BoardContactEvent,
} from '../../src/lib/boardMatchAvailability';

// หน้าตาเหมือนข้อมูลจริง: ใบขอ siamraj-sql:<เลขใบ> · การ์ดบอร์ด 4 หลัก · เบอร์ +66 ในคิว / 0xx ในบอร์ด
const DRIVER_A = 'siamraj-sql:OPL6905114';
const DRIVER_B = 'siamraj-sql:OPL6910055';
const DRIVER_C = 'siamraj-sql:OPL6911035';
const DRIVER_D = 'siamraj-sql:OPL6911104';
const RECEPTION = 'siamraj-sql:LBA6911020';
const FAMILY = new Map([
  [DRIVER_A, 'C'],
  [DRIVER_B, 'C'],
  [DRIVER_C, 'C'],
  [DRIVER_D, 'C'],
  [RECEPTION, 'A'],
]);
const NOW = new Date('2026-11-30T10:00:00+07:00');
const PHONES = new Map<string, number[]>([
  ['894616748', [3336]],
  ['935530050', [3785]],
  ['937403487', [3295, 3301]], // เบอร์เดียวมีสองการ์ด
]);

const ev = (over: Partial<BoardContactEvent>): BoardContactEvent => ({
  source: 'ai',
  cardId: 3336,
  phone: '+66894616748',
  jobId: DRIVER_A,
  outcome: 'no_answer',
  at: '2026-11-20T14:00:00+07:00',
  ...over,
});

const build = (events: BoardContactEvent[], now = NOW) =>
  buildBoardContactBlocks(events, { cardIdsByPhone: PHONES, jobFamilyByJobId: FAMILY, now });

const ctxOf = (blocks: ReturnType<typeof build>, extra: Partial<BoardAvailabilityContext> = {}): BoardAvailabilityContext => ({
  availableCardIds: new Set([3336, 3785, 3295, 3301, 1256]),
  activeJobByCardId: new Map(),
  jobFamilyByJobId: FAMILY,
  ...blocks,
  ...extra,
});

describe('phoneKey9', () => {
  it('ตัดให้เหลือ 9 หลักท้าย ทั้งรูป +66 และ 0xx', () => {
    expect(phoneKey9('+66894616748')).toBe('894616748');
    expect(phoneKey9('089-461-6748')).toBe('894616748');
    expect(phoneKey9('1234')).toBeNull();
    expect(phoneKey9(null)).toBeNull();
  });
});

describe('ผลโทร AI เข้ากติกาเดียวกับผลที่คนลง', () => {
  it('AI ไม่สนใจใบนี้ = ไม่แนะนำใบนั้น แต่ใบอื่นยังได้', () => {
    const b = build([ev({ outcome: 'declined' })]);
    expect(isBoardCandidateAvailable(3336, DRIVER_A, ctxOf(b))).toBe(false);
    expect(isBoardCandidateAvailable(3336, DRIVER_B, ctxOf(b))).toBe(true);
  });

  it('AI ติดต่อไม่ได้ (unresponsive/busy/failed) = ไม่แนะนำใบนั้น', () => {
    for (const outcome of ['unresponsive', 'busy', 'failed', 'no_answer']) {
      const b = build([ev({ outcome })]);
      expect(isBoardCandidateAvailable(3336, DRIVER_A, ctxOf(b))).toBe(false);
    }
  });

  it('AI สนใจ (confirmed) ไม่กัน', () => {
    const b = build([ev({ outcome: 'confirmed' })]);
    expect(isBoardCandidateAvailable(3336, DRIVER_A, ctxOf(b))).toBe(true);
  });

  it('เจ้าหน้าที่ลง ผิดคน = ไม่แนะนำทุกใบ · ไม่หางานแล้ว (all) = ไม่แนะนำทุกใบ', () => {
    const b = build([
      ev({ source: 'staff', outcome: 'wrong_person', cardId: 3785, phone: '+66935530050' }),
      ev({ source: 'staff', outcome: 'declined', scope: 'all', cardId: 3336 }),
    ]);
    expect(isBoardCandidateAvailable(3785, RECEPTION, ctxOf(b))).toBe(false);
    expect(isBoardCandidateAvailable(3336, RECEPTION, ctxOf(b))).toBe(false);
  });

  it('คนจาก iRecruit (ir-) โยงเข้าการ์ดด้วยเบอร์ — เบอร์ตรงสองการ์ด กันทั้งคู่', () => {
    const b = build([ev({ cardId: null, phone: '+66937403487', outcome: 'declined' })]);
    expect(isBoardCandidateAvailable(3295, DRIVER_A, ctxOf(b))).toBe(false);
    expect(isBoardCandidateAvailable(3301, DRIVER_A, ctxOf(b))).toBe(false);
    expect(isBoardCandidateAvailable(1256, DRIVER_A, ctxOf(b))).toBe(true);
  });

  it('เบอร์ไม่ตรงการ์ดไหนและไม่มี card_id = ไม่มีผล', () => {
    const b = build([ev({ cardId: null, phone: '+66811111111', outcome: 'wrong_person' })]);
    expect(b.blockedAllCardIds.size).toBe(0);
  });
});

describe('ติดต่อไม่ได้สะสม 3 ใบ = ไม่แนะนำงานลักษณะเดียวกัน 30 วัน', () => {
  const three = [
    ev({ jobId: DRIVER_A, at: '2026-11-10T10:00:00+07:00' }),
    ev({ jobId: DRIVER_B, at: '2026-11-15T10:00:00+07:00', outcome: 'unresponsive' }),
    ev({ source: 'staff', jobId: DRIVER_C, at: '2026-11-27T14:41:00+07:00', outcome: 'no_answer' }),
  ];

  it('ครบ 3 ใบ (คน + AI รวม) → ใบขับรถใบใหม่ไม่แนะนำ · งานต้อนรับยังแนะนำ', () => {
    const b = build(three);
    expect(isBoardCandidateAvailable(3336, DRIVER_D, ctxOf(b))).toBe(false);
    expect(isBoardCandidateAvailable(3336, RECEPTION, ctxOf(b))).toBe(true);
  });

  it('ใบที่ไม่รู้ลักษณะงาน ไม่โดนกฎลักษณะงาน', () => {
    const b = build(three);
    expect(isBoardCandidateAvailable(3336, 'siamraj-sql:OPL6911999', ctxOf(b))).toBe(true);
  });

  it('2 ใบยังไม่กัน', () => {
    const b = build(three.slice(0, 2));
    expect(isBoardCandidateAvailable(3336, DRIVER_D, ctxOf(b))).toBe(true);
  });

  it('AI โทรซ้ำในใบเดิม (interview + reminder) นับเป็น 1 ใบ', () => {
    const b = build([
      ev({ jobId: DRIVER_A, at: '2026-11-10T10:00:00+07:00' }),
      ev({ jobId: DRIVER_A, at: '2026-11-11T10:00:00+07:00', outcome: 'busy' }),
      ev({ jobId: DRIVER_B, at: '2026-11-15T10:00:00+07:00' }),
    ]);
    expect(b.blockedFamiliesByCardId.get(3336)).toBeUndefined();
  });

  it('คุยติดระหว่างทาง → ตัวนับเริ่มใหม่', () => {
    const b = build([
      three[0],
      three[1],
      ev({ jobId: DRIVER_D, at: '2026-11-20T10:00:00+07:00', outcome: 'declined' }),
      three[2],
    ]);
    expect(b.blockedFamiliesByCardId.get(3336)).toBeUndefined();
  });

  it('พ้น 30 วันนับจากใบที่ครบ → กลับมาแนะนำได้', () => {
    const b = build(three, new Date('2026-12-28T10:00:00+07:00'));
    expect(b.blockedFamiliesByCardId.get(3336)).toBeUndefined();
    const b2 = build(three, new Date('2026-12-26T10:00:00+07:00'));
    expect(b2.blockedFamiliesByCardId.get(3336)?.has('C')).toBe(true);
  });
});

describe('แจ้งเข้า ERP แล้ว (เทียบเบอร์) = ไม่อยู่ในกองว่าง', () => {
  const informs = new Map([
    ['894616748', ['2026-10-14']],
    ['935530050', ['2025-05-19']],
  ]);

  it('แจ้งเข้าหลังการ์ดขยับครั้งสุดท้าย = ได้งานแล้ว บอร์ดยังไม่ย้าย', () => {
    const placed = cardsPlacedSinceLastMove(
      [{ card_id: 3336, mobile: '0894616748', last_activity_at: '2026-09-02T03:00:00.000Z' }],
      informs,
    );
    expect([...placed]).toEqual([3336]);
    expect(isBoardCandidateAvailable(3336, DRIVER_A, ctxOf(build([]), { placedCardIds: placed }))).toBe(false);
  });

  it('การ์ดขยับหลังแจ้งเข้า (ย้ายกลับเข้ากองหลังจบงาน) = ยังว่าง', () => {
    const placed = cardsPlacedSinceLastMove(
      [{ card_id: 3785, mobile: '093-553-0050', last_activity_at: '2026-11-17T02:00:00.000Z' }],
      informs,
    );
    expect(placed.size).toBe(0);
  });

  it('แจ้งเข้าวันเดียวกับวันที่การ์ดขยับ (เวลาไทย) = ได้งาน', () => {
    const placed = cardsPlacedSinceLastMove(
      // 13 ต.ค. 20:00 UTC = 14 ต.ค. 03:00 เวลาไทย
      [{ card_id: 3336, mobile: '0894616748', last_activity_at: '2026-10-13T20:00:00.000Z' }],
      informs,
    );
    expect(placed.has(3336)).toBe(true);
  });

  it('การ์ดไม่มีวันขยับ + มีใบแจ้งเข้า = ได้งาน · ไม่มีเบอร์ = ไม่ตัดสิน', () => {
    const placed = cardsPlacedSinceLastMove(
      [
        { card_id: 3336, mobile: '0894616748', last_activity_at: null },
        { card_id: 1256, mobile: null, last_activity_at: null },
      ],
      informs,
    );
    expect([...placed]).toEqual([3336]);
  });
});

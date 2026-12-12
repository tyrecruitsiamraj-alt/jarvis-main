/**
 * ═══ หัวกล่องงาน — "ปล่อยไปแล้วเท่าไหร่ เหลืออีกเท่าไหร่" ═══
 *
 * เจ้าของสั่งรื้อ 27 ส.ค. 2569:
 * > *"ฉันอยากเปิดมาแล้วรู้ว่า อ้อ ตอนนี้มีใบขอเท่านี้นะ เราปล่อยไปหน้าสาธารณะเท่านี้แล้วนะ
 * >  เหลืออีกเท่านี้นะ แล้วพอจะปล่อยก็ไปกดดู แล้วก็ตามขั้นตอน 1 2 3 4 แล้วก็ปล่อยไป"*
 *
 * 🔴 **5 ต.ค. 2569 — แบบ C** (เจ้าของเคาะ "การ์ดเดิมแต่กระชับ" ทุกแท็บ): การ์ดตัวเลข 3 ใบ → แถวชิปกรองแถวเดียว
 *   (เลนครบเหมือนเดิม กดกรองได้ทุกอัน) · ประวัติด้านล่างคือหน้าตาก่อนหน้า
 *
 * 🔴 **รื้อหน้าตารอบ 27 ก.ย. 2569 — แบบ A** (เจ้าของ: *"หน้ากล่องงานไม่เข้ากับหน้าอื่นๆเลย รกมาก"*)
 * - ตัวเลข 3 ก้อน = **การ์ดตัวเลขทรงเดียวกับหน้าติดตาม** (ป้าย · ตราไอคอนมุมขวา · เลขใหญ่ · บรรทัดท้ายคั่นเส้น)
 * - ก้อนย่อยของ "ยังไม่ปล่อย" / "ปล่อยแล้ว" ย้ายเข้าบรรทัดท้ายของการ์ดใบนั้น (เดิมเป็นกล่องแยกอีก 2 ก้อน)
 * - % ปล่อยประกาศย้ายขึ้นคำอธิบายใต้ชื่อหน้า (PageHeader) · แถบ % ถูกถอด
 * - 🔴 แถว "ติดขั้น 1–4" **ถอดแล้ว 30 ก.ย. 2569** (เจ้าของ: *"ติดขั้น เอาไปไว้ในแต่ละกล่อง แล้วไปทำ Filter"*) —
 *   การ์ดใบขอแต่ละใบบอก "ติดขั้น N" เอง · จำนวนต่อขั้นอยู่หัวข้อ "ติดขั้น" ในปุ่มตัวกรอง (`boardFilters`)
 * - ⛔ ห้ามเติมประโยคอธิบาย ("ต้องทำ:", "บวกกันได้ … ใบพอดี" ฯลฯ) กลับมาโดยไม่ได้สั่ง
 *
 * 🔴 **ทุกเลขกดได้และกดแล้วการ์ดข้างล่างตรงกับเลขนั้นเป๊ะ** ตรรกะการนับอยู่
 * `src/lib/boardRelease.ts` (มีเทสต์คุมว่าบวกกันลงตัว) ไฟล์นี้แค่วาด · ป้ายทุกคำมาจาก `RELEASE_LANE_TEXT`
 */
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { DASH, TONE } from '@/lib/designTokens';
import { RELEASE_LANE_TEXT, type ReleaseLaneKey, type ReleaseLedger } from '@/lib/boardRelease';
import { cn } from '@/lib/utils';
import { ledgerStateText, type LedgerState } from '@/lib/boardDataState';

export type BoardReleaseHeaderProps = {
  /**
   * 🔴 สภาพของตัวเลข — **โชว์เลขได้เฉพาะตอน `ready`**
   * (เจอตอนให้โมเดลมาลองเล่น: กดแล้วเลขกลายเป็น 0 ทั้งแถว เพราะหน้าถูกสร้างใหม่
   * แล้วยังโหลดไม่เสร็จ · เลขปลอมที่ "ดูเหมือนจริง" อันตรายกว่า 0 ด้วย)
   *
   * 31 ส.ค. 2569: เปลี่ยนจาก `ready: boolean` เป็นสภาพเต็ม เพราะ "กำลังโหลด" กับ "พัง"
   * กับ "ไม่มีสิทธิ์" ต้องบอกคนละอย่าง — เดิมทั้งสามอันหน้าตาเหมือนกันหมด
   */
  state: LedgerState;
  /** กดลองอ่านใหม่ — โชว์เฉพาะตอนพังแบบที่ลองใหม่แล้วมีโอกาสสำเร็จ */
  onRetry?: () => void;
  /** ป้ายบอกอายุข้อมูล (จาก `dataAgeLabel`) — `null` = สดพอจนไม่ต้องบอก */
  ageLabel?: string | null;
  ledger: ReleaseLedger;
  /** ใบเปิดทั้งหมดของ feed — ต่างจาก `ledger.all` = บอกใต้ช่อง "ใบขอทั้งหมด" ว่านับเฉพาะกำลังดำเนินการสรรหา (QA 5 ธ.ค. 2569 · 153 ใบ vs หน้าอื่น 316) */
  totalOpen?: number | null;
  /** เลนที่เลือก — `null` = ดูทุกใบเปิด */
  lane: ReleaseLaneKey | null;
  onLaneChange: (lane: ReleaseLaneKey | null) => void;
  className?: string;
};

const th = (n: number) => n.toLocaleString('th-TH');

/**
 * แถบเดียว 7 ช่อง (เจ้าของ 11 พ.ย. 2569 แบบ C "บอกด้วยว่ายังไม่ประกาศเท่าไหร่ ประกาศแล้วเท่าไหร่ มี 7 ช่อง")
 * 🔴 โฉม 13 พ.ย. 2569 (แบบแถบเดียวที่เจ้าของอนุมัติ · preview/strip.html): ช่องเท่ากันแถวเดียว กรอบบาง มุม xl พื้นการ์ด
 * · จอแคบกว่า lg = แถวเดียวเหมือนเดิม เลื่อนแนวนอนในแถบ (ช่องละ ≥ 9rem) ไม่ซ่อนช่อง ไม่ทำทั้งหน้าล้น
 * · ประกอบจาก Tailwind ล้วน (กติกา repo ห้ามไฟล์ CSS ใหม่) · ใช้ทั้งตอนโหลดและตอนมีเลข ⇒ หน้าไม่กระโดด
 */
const LANE_GRID =
  'grid snap-x grid-cols-[repeat(5,minmax(9rem,1fr))] overflow-x-auto rounded-xl border border-border bg-card p-1.5 lg:grid-cols-5';
/** เส้นคั่นบาง ๆ ซ้ายของแต่ละช่อง (ช่องแรกไม่มี) · ช่อง 2 กับ 5 (ต้นก้อนประกาศแล้ว / ยังไม่ประกาศ) เส้นเข้มกว่า */
const CELL_DIVIDER =
  "before:absolute before:inset-y-3 before:-left-px before:w-px before:bg-border/60 before:content-[''] first:before:hidden [&:nth-child(2)]:before:bg-border [&:nth-child(5)]:before:bg-border";
/** ลำดับช่องซ้ายไปขวา: ทั้งหมด · ประกาศแล้ว (มีคนกรอก · ยังไม่มีคนกรอก) · ยังไม่ประกาศ */
// 25 พ.ย. 2569 ถอด "ยังต้องหาคน · เริ่มงานแล้ว" (หน้านี้ขึ้นเฉพาะใบกำลังดำเนินการสรรหา — เริ่มงานแล้วเป็น 0 เสมอ · เจ้าของ Choice "ถอดออก")
const CELL_ORDER = ['all', 'released', 'applied', 'silent', 'unreleased'] as const;


/**
 * ช่องเลน — กดแล้วการ์ดข้างล่างเหลือใบชุดนั้น · กดซ้ำ = ทุกใบ (เจ้าของ 11 พ.ย. 2569 "Visual Control ที่กดเพื่อพาไปลิสต์นั้นๆ")
 * ช่องที่เลือก = พื้นเข้มขึ้น ไม่เปลี่ยนขนาด ของรอบข้างไม่ขยับ · ยังไม่มีคนกรอก/ยังต้องหาคน เลขเป็นสีเตือน
 */
function LaneCell({
  laneKey,
  count,
  active,
  onClick,
  sub,
  tone,
}: {
  laneKey: ReleaseLaneKey;
  count: number | null;
  active: boolean;
  onClick?: () => void;
  sub?: string;
  tone?: 'warn' | 'danger';
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={onClick ? active : undefined}
      title={RELEASE_LANE_TEXT[laneKey].hint}
      data-testid={`board-lane-${laneKey}`}
      className={cn(
        'relative h-auto min-h-24 min-w-0 snap-start flex-col items-start justify-center gap-0 whitespace-nowrap rounded-lg px-3.5 py-2.5 text-left font-normal shadow-none transition-colors duration-150 motion-reduce:transition-none disabled:opacity-100',
        CELL_DIVIDER,
        // ช่องที่เลือก = พื้นอ่อน + เส้นล่าง 2px · ไม่ขยายขนาด ช่องอื่นไม่ขยับ
        active
          ? "bg-primary/5 hover:bg-primary/10 after:absolute after:inset-x-3.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary after:content-['']"
          : 'hover:bg-muted',
      )}
    >
      <span className={cn('text-xs', active ? 'text-primary' : 'text-muted-foreground')}>{RELEASE_LANE_TEXT[laneKey].label}</span>
      <span className={cn('text-[26px] font-medium leading-9 tabular-nums', active ? 'text-primary' : tone ? TONE[tone].value : 'text-foreground')}>
        {count === null ? '—' : th(count)}
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">ใบ</span>
      </span>
      <span className="min-h-4 text-xs tabular-nums text-muted-foreground">{sub ?? ''}</span>
    </Button>
  );
}

const BoardReleaseHeader: React.FC<BoardReleaseHeaderProps> = ({
  state,
  onRetry,
  ageLabel,
  ledger,
  totalOpen,
  lane,
  onLaneChange,
  className,
}) => {
  /**
   * ยังบอกเลขไม่ได้ — 🔴 **ห้ามโชว์ 0** ให้โชว์ขีดกับบอกตรง ๆ ว่าทำไม
   * กำลังโหลด = โครงเปล่ากะพริบ · พัง = ขีด + ปุ่มลองใหม่ · ไม่มีสิทธิ์ = ขีด + บอกว่าต้องขอสิทธิ์
   */
  const stateText = ledgerStateText(state);
  if (stateText) {
    const broken = state.status === 'broken';
    return (
      <div className={cn('space-y-3', className)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={cn('text-xs font-medium', broken ? TONE.warn.value : DASH.muted)}>
            {stateText.title}{stateText.hint ? ` · ${stateText.hint}` : ''}
          </p>
          {stateText.canRetry && onRetry ? (
            <Button type="button" size="xs" variant="outline" onClick={onRetry}>
              กดลองใหม่
            </Button>
          ) : null}
        </div>
        {/* โครงเดียวกับแถบตอนโหลดเสร็จ — โหลดเสร็จแล้วหน้าไม่กระโดด */}
        <div className={LANE_GRID}>
          {CELL_ORDER.map((laneKey) =>
            broken ? (
              <LaneCell key={laneKey} laneKey={laneKey} count={null} active={false} />
            ) : (
              <div key={laneKey} className="min-h-24 animate-pulse rounded-lg bg-muted/70 motion-reduce:animate-none" />
            ),
          )}
        </div>
      </div>
    );
  }

  const toggle = (key: ReleaseLaneKey) => onLaneChange(lane === key ? null : key);

  return (
    <div className={cn('space-y-3', className)}>
      {/* อายุข้อมูล — โชว์เฉพาะตอนเก่าพอจะทำให้ตัดสินใจผิด หรือกำลังดูสำเนาเพราะต่อไม่ติด */}
      {ageLabel ? <p className={cn('text-xs', DASH.muted)}>{ageLabel}</p> : null}

      {/* 🔴 เลขชุดนี้ **ตรงกับหน้าหลัก** · ประกาศแล้ว + ยังไม่ประกาศ = ใบขอทั้งหมด · มีคนกรอก + ยังไม่มีคนกรอก = ประกาศแล้ว
          · ทุกช่องกดกรองการ์ดข้างล่าง · ก้อนย่อยใต้ยังไม่ประกาศถอดแล้ว 25 พ.ย. 2569 */}
      <div className={LANE_GRID} data-testid="board-release-tree">
        <LaneCell
          laneKey="all"
          count={ledger.all}
          // บอกว่าตัดอะไรออก (QA 12 ธ.ค. 2569 ข้อ 27 — เดิม "จาก 327 ใบเปิด" ไม่บอกว่าอีก 155 ใบหายไปไหน)
          sub={totalOpen != null && totalOpen !== ledger.all ? `เฉพาะกำลังดำเนินการสรรหา · ใบเปิด ${th(totalOpen)} − สถานะอื่น ${th(totalOpen - ledger.all)}` : undefined}
          active={lane === null || lane === 'all'}
          onClick={() => onLaneChange(null)}
        />
        <LaneCell laneKey="released" count={ledger.released} active={lane === 'released'} onClick={() => toggle('released')} />
        <LaneCell
          laneKey="applied"
          count={ledger.releasedWithApplicants}
          sub={`${th(ledger.applicantHeads)} คน`}
          active={lane === 'applied'}
          onClick={() => toggle('applied')}
        />
        <LaneCell laneKey="silent" count={ledger.releasedSilent} tone="warn" active={lane === 'silent'} onClick={() => toggle('silent')} />
        <LaneCell laneKey="unreleased" count={ledger.unreleased} active={lane === 'unreleased'} onClick={() => toggle('unreleased')} />
      </div>
    </div>
  );
};

export default BoardReleaseHeader;

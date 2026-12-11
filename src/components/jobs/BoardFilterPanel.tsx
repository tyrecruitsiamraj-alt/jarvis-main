import React, { useState } from 'react';
import { Check, ChevronLeft, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import DateRangeCalendarPicker from '@/components/shared/DateRangeCalendarPicker';
import { ChoiceDropdown } from '@/components/shared/ChoiceDropdown';
import { filterTriggerClass } from '@/lib/filterTrigger';
import { cn } from '@/lib/utils';
import { TONE } from '@/lib/designTokens';
import {
  BOARD_FACET_ATTACH,
  BOARD_PRIMARY_FACETS,
  BOARD_SORT_OPTIONS,
  type BoardDateField,
  type BoardDateRange,
  type BoardFacetKey,
  type BoardSort,
} from '@/lib/boardFilters';
import { Slider } from '@/components/ui/slider';
import { TREE_SEP, rangeValue, visibleFacetOptions, type FacetOption, type FacetView } from '@/lib/facetEngine';

/**
 * ═══ ตัวกรองของกล่องงาน + แท็บผู้สมัคร — เนื้อในชุดเดียว วางได้สองแบบ ═══
 *
 * ประวัติ: 26 ก.ย. แถบซ้ายแบบ iRecruit → 27 ก.ย. เช้า Dropdown เรียงเต็มแถว ("อันไหนเป็น Filter ทำเป็น Dropdown")
 * → 27 ก.ย. บ่าย เจ้าของเลือกแบบ A (*"หน้ากล่องงานไม่เข้ากับหน้าอื่นๆเลย รกมาก"*) = ปุ่มเดียวทั้งสองที่
 * → **28 ก.ย. เจ้าของแยกกัน:** *"หน้ากล่องงาน … เป็นช่องๆแบบเดิม ส่วนหน้าอื่นๆพวก รายชื่อผู้สมัคร การโทรของฉัน ฯลฯ
 *   ทำแบบ Irecruit เลย"* แล้วเลือก Choice "แถบกรองซ้ายตามแบบร่างที่เคาะไว้"
 *   - แท็บกล่องงาน = `BoardFilterBar` → ปุ่ม `[ตัวกรอง (N)] [เรียง ▾]` (แบบ A เหมือนเดิม)
 *   - แท็บรายชื่อผู้สมัคร / การโทรของฉัน / ติดตามนัดหมาย = `FilterSidebar` (จอ xl = 1280px ขึ้นไป) +
 *     `FilterSheetButton` (จอเล็กกว่า xl เปิดแผงด้านซ้าย)
 *     ⚠️ ไม่ใช่ lg — จอ 1024–1279 มีแถบซ้ายแล้วตารางรายชื่อเหลือช่อง ~660px ไม่พอ (ต้อง ~770px ถึงไม่ถอดข้อมูล)
 *   ทั้งสามแบบวาดด้วย `FilterAccordion` ตัวเดียว — หัวข้อ/ลำดับ/เลขต่อท้ายจึงตรงกันเสมอ
 * (🔴 Dropdown เรียงเต็มแถวยังถูกถอด — ห้ามเอากลับโดยไม่ได้สั่งใหม่)
 *
 * 🔴 **วาดอย่างเดียว ไม่คิดเอง** — ตัวเลือก/เลขต่อท้าย/หัวข้อไหนซ่อน มาจาก `facetEngine`
 * (`buildBoardFacets` / `buildApplicantFacets`) ทั้งหมด · จอห้ามนับเลขเอง
 * หลักการเดิมยังอยู่ครบ: เลือกได้หลายค่า อัปเดตทันที · หัวข้อค่าเยอะมีช่องค้นหา · เลข 0 จางแต่ยังกดได้ ·
 * หัวข้อลูกอยู่ในหัวข้อเดียวกับแม่ (อำเภอในจังหวัด · งานย่อยในตำแหน่งงาน)
 */

/** หน้าตาปุ่มเปิด Dropdown — มีค่าติ๊กอยู่ = กรอบสีฟ้า (มีคู่ dark ครบ) */
const triggerClass = filterTriggerClass;

function TriggerCount({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className={cn('rounded-full px-1.5 text-xs tabular-nums', TONE.primary.chip)}>{n}</span>;
}

/** เลขที่ติ๊กอยู่ แปะมุมปุ่มไอคอน (ปุ่มไม่มีคำ — เจ้าของสั่ง 30 ก.ย. 2569) */
function IconCount({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="absolute -right-2 -top-2">
      <TriggerCount n={n} />
    </span>
  );
}

/** แถวตัวเลือกแบบเรียงลงมา (ช่องติ๊ก · คำ · เลข) — ใช้ทั้งหัวข้อธรรมดาและหัวข้อเป็นชั้น */
function OptionRow<K extends string>({
  facetKey,
  option: o,
  onToggle,
  indent = 0,
}: {
  facetKey: K;
  option: FacetOption;
  onToggle: (key: K, value: string) => void;
  indent?: number;
}) {
  const id = `bf-${facetKey}-${o.value}`;
  return (
    <li className={cn(indent === 1 && 'pl-5', indent >= 2 && 'pl-10')}>
      <label
        htmlFor={id}
        className={cn(
          'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 hover:bg-secondary',
          o.count === 0 && !o.selected && 'opacity-50',
        )}
      >
        <Checkbox id={id} checked={o.selected} onCheckedChange={() => onToggle(facetKey, o.value)} />
        <span className="min-w-0 flex-1 truncate text-xs text-foreground" title={o.label}>
          {o.label}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.count.toLocaleString('th-TH')}</span>
      </label>
    </li>
  );
}

/**
 * แถบลากช่วงตัวเลข 0 ถึงค่าสูงสุดในรายชื่อ (อายุ · จำนวนวันที่ผ่านมา — เจ้าของ 25 พ.ย. 2569)
 * ลากระหว่างทางขยับแค่ตัวเลขบนหัว · ปล่อยมือแล้วค่อยกรอง · ลากกลับเต็มแถบ = ไม่กรอง
 */
function RangeBody<K extends string>({ facet, onToggle }: { facet: FacetView<K>; onToggle: (key: K, value: string) => void }) {
  const r = facet.range;
  const [draft, setDraft] = useState<[number, number] | null>(null);
  if (!r || r.max <= 0) return <p className="px-2 text-xs text-muted-foreground">ไม่มีข้อมูล</p>;
  const [from, to] = draft ?? [r.from, r.to];
  return (
    <div className="space-y-3 px-2 pb-1">
      <p className="text-xs tabular-nums text-foreground" aria-live="polite">
        {from.toLocaleString('th-TH')} – {to.toLocaleString('th-TH')} {r.unit}
      </p>
      <Slider
        min={r.min}
        max={r.max}
        step={1}
        value={[from, to]}
        minStepsBetweenThumbs={0}
        onValueChange={(v) => setDraft([v[0] ?? r.min, v[1] ?? r.max])}
        onValueCommit={(v) => {
          setDraft(null);
          const a = v[0] ?? r.min;
          const b = v[1] ?? r.max;
          onToggle(facet.key, a <= r.min && b >= r.max ? '' : rangeValue(a, b));
        }}
        aria-label={facet.label}
      />
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>{r.min.toLocaleString('th-TH')}</span>
        <span>{r.max.toLocaleString('th-TH')}</span>
      </div>
    </div>
  );
}

/**
 * รายการเป็นชั้น หลัก › รอง › กลุ่ม (ช่องทาง — เจ้าของ 25 พ.ย. 2569) — ชั้นบนโชว์เสมอ ·
 * ชั้นถัดไปโผล่ใต้แม่เมื่อเลือกแม่ (หรือเลือกลูกตัวใดตัวหนึ่งไว้) · เรียงลงมาแถวเดียวเหมือนหัวข้ออื่น
 */
function TreeBody<K extends string>({ facet, onToggle }: { facet: FacetView<K>; onToggle: (key: K, value: string) => void }) {
  if (facet.options.length === 0) return <p className="px-2 text-xs text-muted-foreground">ไม่มีข้อมูล</p>;
  const picked = facet.options.filter((o) => o.selected).map((o) => o.value);
  const parentOf = (v: string) => (v.includes(TREE_SEP) ? v.slice(0, v.lastIndexOf(TREE_SEP)) : '');
  const open = (parent: string) => picked.some((p) => p === parent || p.startsWith(`${parent}${TREE_SEP}`));
  const shown = facet.options.filter((o) => (o.depth ?? 0) === 0 || open(parentOf(o.value)));
  return (
    <ul className="space-y-1">
      {shown.map((o) => (
        <OptionRow key={o.value} facetKey={facet.key} option={o} onToggle={onToggle} indent={o.depth ?? 0} />
      ))}
    </ul>
  );
}

function FacetBody<K extends string>({
  facet,
  onToggle,
}: {
  facet: FacetView<K>;
  onToggle: (key: K, value: string) => void;
}) {
  const [query, setQuery] = useState('');
  // หัวข้อมีไว้รอเสมอ (เจ้าของ 11 พ.ย. 2569) — ยังโหลด/ไม่มีค่า = บอกในหัวข้อ ไม่ซ่อนหัวข้อ
  if (facet.pending) return <p className="px-2 text-xs text-muted-foreground">กำลังโหลด…</p>;
  if (facet.ui === 'range') return <RangeBody facet={facet} onToggle={onToggle} />;
  if (facet.ui === 'tree') return <TreeBody facet={facet} onToggle={onToggle} />;
  if (facet.options.length === 0) return <p className="px-2 text-xs text-muted-foreground">ไม่มีข้อมูล</p>;
  const { shown, hiddenCount } = facet.searchable
    ? visibleFacetOptions(facet.options, query, 10, facet.showAll)
    : { shown: facet.options, hiddenCount: 0 };

  if (facet.ui === 'chip') {
    return (
      <div className="flex flex-wrap gap-2">
        {facet.options.map((o) => (
          <Button
            key={o.value}
            type="button"
            size="xs"
            variant={o.selected ? 'default' : 'outline'}
            aria-pressed={o.selected}
            onClick={() => onToggle(facet.key, o.value)}
            className={cn('rounded-full', o.count === 0 && !o.selected && 'opacity-50')}
          >
            {o.label}
            <span className="tabular-nums opacity-70">{o.count.toLocaleString('th-TH')}</span>
          </Button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {facet.searchable ? (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`ค้นหา${facet.label}`}
          aria-label={`ค้นหา${facet.label}`}
          className="h-8 text-xs"
        />
      ) : null}
      <ul className="space-y-1">
        {shown.map((o) => (
          <OptionRow key={o.value} facetKey={facet.key} option={o} onToggle={onToggle} />
        ))}
      </ul>
      {shown.length === 0 ? <p className="px-2 text-xs text-muted-foreground">ไม่เจอค่าที่ตรงกับคำค้น</p> : null}
      {hiddenCount > 0 ? (
        <p className="px-2 text-xs text-muted-foreground">
          อีก {hiddenCount.toLocaleString('th-TH')} ค่า — พิมพ์ค้นหาเพื่อหา
        </p>
      ) : null}
    </div>
  );
}

/** หัวข้อหนึ่งในกล่อง — มีหัวชื่อเมื่ออยู่ร่วมกับหัวข้ออื่น (แม่ + ลูก) */
function FacetSection<K extends string>({
  facet,
  onToggle,
  showTitle,
}: {
  facet: FacetView<K>;
  onToggle: (key: K, value: string) => void;
  showTitle: boolean;
}) {
  return (
    <div className="space-y-2">
      {showTitle ? <p className="text-xs font-medium text-muted-foreground">{facet.label}</p> : null}
      <FacetBody facet={facet} onToggle={onToggle} />
    </div>
  );
}

type FacetGroup<K extends string> = { head: FacetView<K>; children: FacetView<K>[] };

/** จัดกลุ่มแม่-ลูก — ลูกที่แม่ไม่มีข้อมูล (ไม่โชว์) กลายเป็นกลุ่มเดี่ยวของตัวเอง */
function groupFacets<K extends string>(
  facets: FacetView<K>[],
  attach: Partial<Record<K, K>>,
): FacetGroup<K>[] {
  const present = new Set(facets.map((f) => f.key));
  const groups: FacetGroup<K>[] = [];
  const byHead = new Map<K, FacetGroup<K>>();
  for (const f of facets) {
    const parent = attach[f.key];
    if (parent && present.has(parent)) continue;
    const g = { head: f, children: [] as FacetView<K>[] };
    groups.push(g);
    byHead.set(f.key, g);
  }
  for (const f of facets) {
    const parent = attach[f.key];
    if (parent && present.has(parent)) byHead.get(parent)?.children.push(f);
  }
  return groups;
}

const groupSelected = <K extends string>(g: FacetGroup<K>) =>
  g.head.selectedCount + g.children.reduce((n, c) => n + c.selectedCount, 0);

/** หัวข้อเพิ่มที่ไม่ได้มาจากเครื่องกรอง (ใบที่จบแล้ว · ช่วงวันที่) — วางในกล่องเดียวกับหัวข้ออื่น */
export type FilterExtraSection = { key: string; label: string; selected: number; content: React.ReactNode };

/** ของที่ตัวกรองทุกแบบรับเหมือนกัน (ปุ่มเดียว · แถบซ้าย · แผงมือถือ) */
type FilterContentProps<K extends string> = {
  facets: FacetView<K>[];
  /** หัวข้อที่ขึ้นก่อน ตามลำดับนี้ · ที่เหลือตามลำดับของเครื่องกรอง */
  primary?: readonly K[];
  /** หัวข้อลูก → หัวข้อแม่ (อำเภอในจังหวัด · งานย่อยในตำแหน่งงาน) */
  attach?: Partial<Record<K, K>>;
  onToggle: (key: K, value: string) => void;
  /** หัวข้อเพิ่ม ต่อท้ายหัวข้อของเครื่องกรอง */
  sections?: FilterExtraSection[];
};

/** จำนวนค่าที่ติ๊กอยู่ทั้งชุด — เลขบนปุ่ม (หัวข้อลูกนับรวมอยู่ใน `facets` แล้ว ไม่นับซ้ำ) */
function selectedTotal<K extends string>(facets: FacetView<K>[], sections: FilterExtraSection[] = []): number {
  return facets.reduce((a, f) => a + f.selectedCount, 0) + sections.reduce((a, x) => a + x.selected, 0);
}

/**
 * เนื้อในของตัวกรอง — หัวข้อพับได้ **เปิดได้ทีละหัวข้อ** (แบบ iRecruit) · หัวข้อลูกอยู่ในหัวข้อแม่ ·
 * หัวข้อเพิ่ม (`sections`) ต่อท้าย · 🔴 ตัวเดียวที่วาดหัวข้อ — ปุ่มเดียว/แถบซ้าย/แผงมือถือ ห้ามวาดเอง
 */
export function FilterAccordion<K extends string>({
  facets,
  primary = [],
  attach = {},
  onToggle,
  sections = [],
}: FilterContentProps<K>) {
  const rank = (k: K) => {
    const i = primary.indexOf(k);
    return i === -1 ? primary.length : i;
  };
  const ordered = [...groupFacets(facets, attach)].sort((a, b) => rank(a.head.key) - rank(b.head.key));
  if (ordered.length === 0 && sections.length === 0) {
    return <p className="px-1 py-2 text-xs text-muted-foreground">ยังไม่มีหัวข้อให้กรอง</p>;
  }
  return (
    <Accordion type="single" collapsible className="w-full">
      {ordered.map((g) => (
        <AccordionItem key={g.head.key} value={g.head.key} className="border-border">
          <AccordionTrigger className="py-2 text-xs font-medium hover:no-underline">
            {/* min-h-6 = สูงเท่าป้ายเลขที่ติ๊ก — ติ๊กแล้วหัวข้อไม่สูงขึ้น ตัวเลือกข้างล่างไม่เลื่อน (เจ้าของ 11 พ.ย. 2569) */}
            <span className="flex min-h-6 items-center gap-2">
              {g.head.label}
              <TriggerCount n={groupSelected(g)} />
            </span>
          </AccordionTrigger>
          <AccordionContent className="space-y-4 pb-3">
            <FacetBody facet={g.head} onToggle={onToggle} />
            {/* หัวข้อลูกยังว่าง (ยังไม่เลือกแม่) = ไม่ขึ้นหัวลูก */}
            {g.children
              .filter((c) => c.options.length > 0 || c.selectedCount > 0)
              .map((c) => (
                <FacetSection key={c.key} facet={c} onToggle={onToggle} showTitle />
              ))}
          </AccordionContent>
        </AccordionItem>
      ))}
      {sections.map((x) => (
        <AccordionItem key={`extra-${x.key}`} value={`extra-${x.key}`} className="border-border">
          <AccordionTrigger className="py-2 text-xs font-medium hover:no-underline">
            {/* min-h-6 = สูงเท่าป้ายเลขที่ติ๊ก — ติ๊กแล้วหัวข้อไม่สูงขึ้น ตัวเลือกข้างล่างไม่เลื่อน (เจ้าของ 11 พ.ย. 2569) */}
            <span className="flex min-h-6 items-center gap-2">
              {x.label}
              <TriggerCount n={x.selected} />
            </span>
          </AccordionTrigger>
          <AccordionContent className="pb-3">{x.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

/**
 * ปุ่มตัวกรอง + กล่องทุกหัวข้อ — ของแท็บกล่องงาน (แบบ A) · เปิดได้ทีละหัวข้อ (กล่องไม่ยาวเกินจอ)
 * 🔴 ไอคอนอย่างเดียว ไม่มีคำ (เจ้าของ 30 ก.ย. 2569: *"ตัวกรองทำเป็นไอค่อน ไม่เอาคำว่าตัวกรอง มันดูใหญ่ไป"* → Choice
 * "เป็นไอคอนเหมือนกัน" ทุกแท็บ) · ติ๊กอยู่กี่ข้อแปะเลขที่มุม · ชื่อปุ่มอยู่ใน aria-label/title
 */
export function FilterButton<K extends string>(props: FilterContentProps<K>) {
  const n = selectedTotal(props.facets, props.sections);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="iconXs"
          aria-label={n > 0 ? `ตัวกรอง (ติ๊กอยู่ ${n})` : 'ตัวกรอง'}
          title="ตัวกรอง"
          className={cn(triggerClass(n > 0), 'relative')}
        >
          <SlidersHorizontal aria-hidden />
          <IconCount n={n} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-96 w-80 overflow-y-auto p-3">
        <FilterAccordion {...props} />
      </PopoverContent>
    </Popover>
  );
}

/** แถบซ้าย/แผงมือถือรับเพิ่ม: ปุ่มล้าง + บรรทัดผลลัพธ์ (โผล่เฉพาะตอนมีอะไรติ๊กอยู่) */
type FilterPanelProps<K extends string> = FilterContentProps<K> & {
  /** ล้างทุกอย่างในแถบ — รวมหัวข้อเพิ่ม (เช่น วันที่สมัคร) */
  onClear: () => void;
  /** เช่น "เหลือ 26 รายชื่อ" — ไม่ส่ง = ไม่มีบรรทัดนี้ */
  resultText?: string;
};

/** หัวแถบ "ตัวกรองเพิ่มเติม  ✕ ล้าง" — ชื่อเดียวกับแบบร่างที่เจ้าของเคาะ · ส่ง `onCollapse` มา = มีปุ่มพับแถบ */
function FilterPanelHeader({
  selected,
  onClear,
  resultText,
  onCollapse,
}: {
  selected: number;
  onClear: () => void;
  resultText?: string;
  onCollapse?: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        {/* ปุ่มพับอยู่มุมซ้ายบน = จุดเดียวกับปุ่มกาง (`FilterRail` · m-3 เท่า p-3 ของแถบ) — กางแล้วกดพับได้โดยไม่ต้องขยับเมาส์
            (เจ้าของ 11 พ.ย. 2569 "กดแล้วเลื่อน เม้าต้องขยับตาม") */}
        <span className="flex items-center gap-1">
          {onCollapse ? (
            <Button type="button" variant="ghost" size="iconXs" onClick={onCollapse} aria-label="พับตัวกรอง" title="พับตัวกรอง">
              <ChevronLeft aria-hidden />
            </Button>
          ) : null}
          <p className="text-sm font-medium text-foreground">ตัวกรองเพิ่มเติม</p>
        </span>
        <Button type="button" variant="ghost" size="xs" onClick={onClear} disabled={selected === 0}>
          <X aria-hidden /> ล้าง
        </Button>
      </div>
      {/* 🔴 จองบรรทัดไว้เสมอ (เจ้าของ 11 พ.ย. 2569 "ปุ่มมันขยับ … เม้าต้องขยับตามเพื่อกดอีกรอบ") — เดิมบรรทัดนี้โผล่ตอนติ๊กแรก
          ดันทุกตัวเลือกลงหนึ่งบรรทัด · ยังไม่ติ๊ก = ซ่อนตัวหนังสือแต่กินที่เท่าเดิม */}
      {resultText ? (
        <p className={cn('text-xs text-muted-foreground', selected === 0 && 'invisible')} aria-hidden={selected === 0}>
          {resultText}
        </p>
      ) : null}
    </div>
  );
}

/**
 * ═══ ตัวกรองลอยทับตาราง — แท็บผู้สมัคร / การติดต่อ / ติดตามนัดหมาย (เจ้าของ 25 พ.ย. 2569) ═══
 * > *"ดูมันจะใช้ยากๆนะถ้าเป็นแบบนี้"* → Choice "ตัวกรองลอยทับตาราง ไม่บีบ"
 * เดิม (30 ก.ย.) แถบกางอยู่ข้างรายชื่อ 224px ⇒ จอแคบตารางถูกบีบ คอลัมน์คำตอบ AI/สถานะตกบรรทัดทีละคำ
 * ตอนนี้: ปุ่มไอคอนข้างรายชื่อ (ไม่มีคำ · เลขที่ติ๊กมุมปุ่ม) → กดแล้วแผงลอยลงมาทับตาราง ตารางเต็มกว้างเสมอ ·
 * ติ๊กแล้วรายชื่อข้างหลังเปลี่ยนทันที · กดนอกแผง / กดพับ = หุบ · ตั้งแต่จอ sm — จอมือถือใช้ `FilterSheetButton`
 */
export function FilterPopoverPanel<K extends string>({
  open,
  onOpenChange,
  onClear,
  resultText,
  ...content
}: FilterPanelProps<K> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const n = selectedTotal(content.facets, content.sections);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="iconXs"
          aria-expanded={open}
          aria-label={n > 0 ? `ตัวกรอง (ติ๊กอยู่ ${n})` : 'ตัวกรอง'}
          title="ตัวกรอง"
          className={cn(triggerClass(n > 0), 'relative hidden shrink-0 sm:inline-flex')}
        >
          <SlidersHorizontal aria-hidden />
          <IconCount n={n} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        aria-label="ตัวกรองเพิ่มเติม"
        className="max-h-[75vh] w-72 overflow-y-auto p-3"
      >
        <FilterPanelHeader selected={n} onClear={onClear} resultText={resultText} onCollapse={() => onOpenChange(false)} />
        <div className="mt-2">
          <FilterAccordion {...content} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** ปุ่มไอคอนเปิดแผงด้านซ้าย — เฉพาะจอมือถือ (เล็กกว่า sm · แถบข้างรายชื่อซ่อนอยู่) · ไม่มีคำเหมือน `FilterRail` */
export function FilterSheetButton<K extends string>({ onClear, resultText, ...content }: FilterPanelProps<K>) {
  const n = selectedTotal(content.facets, content.sections);
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="iconXs"
          aria-label={n > 0 ? `ตัวกรอง (ติ๊กอยู่ ${n})` : 'ตัวกรอง'}
          title="ตัวกรอง"
          className={cn(triggerClass(n > 0), 'relative sm:hidden')}
        >
          <SlidersHorizontal aria-hidden />
          <IconCount n={n} />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-sm">
        <SheetHeader className="text-left">
          <SheetTitle className="sr-only">ตัวกรองเพิ่มเติม</SheetTitle>
          <SheetDescription className="sr-only">เลือกได้หลายค่า รายชื่อเปลี่ยนทันทีที่ติ๊ก</SheetDescription>
        </SheetHeader>
        {/* pr-6 = เว้นที่ให้ปุ่มปิด (X) มุมขวาบนของแผง */}
        <div className="pr-6">
          <FilterPanelHeader selected={n} onClear={onClear} resultText={resultText} />
        </div>
        <div className="mt-2">
          <FilterAccordion {...content} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Dropdown เลือกได้ค่าเดียว — ย้ายไป `@/components/shared/ChoiceDropdown` แล้ว (ส่งออกชื่อเดิมต่อที่นี่) */
export { ChoiceDropdown };

/**
 * "ล้างตัวกรอง" — อยู่ท้ายบรรทัด "แสดง N จาก M ใบขอ" และ**โผล่เฉพาะตอนมีอะไรกรองอยู่**
 * (เดิมเป็นปุ่มจางค้างอยู่ท้ายแถว Dropdown แล้วตกบรรทัดเดี่ยว ๆ — ไม่ Clean)
 * 🔴 ล้าง**ทุกอย่าง** รวมการ์ด/ขั้นที่กดไว้ (แถบ "กำลังดู" ที่เคยมีปุ่มล้างถูกถอดแล้ว)
 */
export function BoardResetButton({ onReset }: { onReset: () => void }) {
  return (
    <Button type="button" variant="ghost" size="xs" onClick={onReset}>
      <RotateCcw aria-hidden /> ล้างตัวกรอง
    </Button>
  );
}

const DATE_FIELD_OPTIONS: readonly { value: BoardDateField; label: string }[] = [
  { value: 'required', label: 'วันที่ต้องการ' },
  { value: 'request', label: 'วันที่ขอ' },
];

type DoneLane = 'closed' | 'cancelled';

/** ปุ่มเลือกค่าเดียวในกล่องตัวกรอง (ใบที่จบแล้ว · ช่องวันที่) — กดซ้ำ = เอาออก */
function OptionButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      aria-pressed={selected}
      onClick={onClick}
      className={cn('rounded-full', selected ? TONE.info.outline : TONE.neutral.outline)}
    >
      {selected ? <Check aria-hidden /> : null}
      {children}
    </Button>
  );
}

/**
 * แถบตัวกรองของกล่องงาน (แบบ A): `[ตัวกรอง (N)] [เรียง ▾]`
 * ในกล่องตัวกรอง: ทุกหัวข้อของเครื่องกรอง + "ใบที่จบแล้ว" (ปิดแล้ว/ยกเลิก 30 วัน — แทนแถวเดิมบนหัวกล่องงาน)
 * + "ช่วงวันที่" · ปุ่มล้างอยู่ท้ายบรรทัดจำนวนผลลัพธ์ (`BoardResetButton`)
 */
export function BoardFilterBar({
  facets,
  onToggle,
  done,
  dates,
  onDatesChange,
  sort,
  onSortChange,
}: {
  facets: FacetView<BoardFacetKey>[];
  onToggle: (key: BoardFacetKey, value: string) => void;
  done: { closed: number; cancelled: number; lane: DoneLane | null; onChange: (lane: DoneLane | null) => void };
  dates: BoardDateRange | null;
  onDatesChange: (patch: Partial<BoardDateRange>) => void;
  sort: BoardSort;
  onSortChange: (sort: BoardSort) => void;
}) {
  const field: BoardDateField = dates?.field ?? 'required';
  const hasDates = Boolean(dates && (dates.from || dates.to));
  const sections: FilterExtraSection[] = [
    {
      key: 'done',
      label: 'ใบที่จบแล้ว (30 วันล่าสุด)',
      selected: done.lane ? 1 : 0,
      content: (
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'closed', label: 'ปิดแล้ว', count: done.closed },
              { key: 'cancelled', label: 'ยกเลิก', count: done.cancelled },
            ] as const
          ).map((o) => (
            <OptionButton
              key={o.key}
              selected={done.lane === o.key}
              onClick={() => done.onChange(done.lane === o.key ? null : o.key)}
            >
              {o.label} <span className="tabular-nums opacity-70">{o.count.toLocaleString('th-TH')}</span>
            </OptionButton>
          ))}
        </div>
      ),
    },
    {
      key: 'dates',
      label: 'ช่วงวันที่',
      selected: hasDates ? 1 : 0,
      content: (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {DATE_FIELD_OPTIONS.map((o) => (
              <OptionButton key={o.value} selected={field === o.value} onClick={() => onDatesChange({ field: o.value })}>
                {o.label}
              </OptionButton>
            ))}
          </div>
          {/* 🔴 ห้าม <input type="date"> (ภาษาตามเครื่องคนใช้) — ปฏิทินช่วงวันตัวเดียวกับแท็บผู้สมัคร */}
          <DateRangeCalendarPicker
            triggerVariant="filter"
            value={hasDates && dates ? { from: dates.from, to: dates.to } : null}
            onChange={(next) => onDatesChange({ field, from: next?.from ?? '', to: next?.to ?? '' })}
          />
        </div>
      ),
    },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterButton
        facets={facets}
        primary={BOARD_PRIMARY_FACETS}
        attach={BOARD_FACET_ATTACH}
        onToggle={onToggle}
        sections={sections}
      />
      <ChoiceDropdown
        value={sort}
        options={BOARD_SORT_OPTIONS}
        onChange={onSortChange}
        triggerLabel={`เรียง: ${BOARD_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? ''}`}
        ariaLabel="เรียงการ์ด"
        active={sort !== 'age'}
      />
    </div>
  );
}

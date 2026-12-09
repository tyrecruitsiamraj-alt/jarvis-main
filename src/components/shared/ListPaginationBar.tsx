import React from 'react';
import { cn } from '@/lib/utils';
import {
  DEFAULT_PAGE_SIZE,
  getVisiblePageNumbers,
  PAGE_SIZE_OPTIONS,
  type PageSizeOption,
} from '@/lib/pagination';

type ListPaginationBarProps = {
  page: number;
  pageSize: PageSizeOption;
  totalItems: number;
  totalPages: number;
  pageFrom: number;
  pageTo: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSizeOption) => void;
  /** ยอดรวมต่อท้าย "แสดง x–y จาก N" แถวเดียวกัน (หน้ารายการใบขอ: ใบ · อัตรา — เจ้าของ 9 ธ.ค. 2569) */
  summary?: React.ReactNode;
  className?: string;
};

const ListPaginationBar: React.FC<ListPaginationBarProps> = ({
  page,
  pageSize,
  totalItems,
  totalPages,
  pageFrom,
  pageTo,
  onPageChange,
  onPageSizeChange,
  summary,
  className,
}) => {
  const pageNumbers = getVisiblePageNumbers(page, totalPages);

  return (
    <div className={cn('flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          แสดง {pageFrom}–{pageTo} จาก {totalItems}
        </span>
        {summary ? <span className="font-medium text-foreground tabular-nums">{summary}</span> : null}
        <div className="flex items-center gap-2">
          <label htmlFor="list-page-size" className="whitespace-nowrap">
            ต่อหน้า
          </label>
          <select
            id="list-page-size"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSizeOption)}
            className="jarvis-soft-field py-1.5 px-2 text-xs min-w-[4.5rem]"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      </div>

      {totalPages > 1 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 🔴 py-1.5 (แค่ padding แนวตั้ง ไม่มี h-*) วัดจริงบนมือถือ 375px ได้ ~33.5px
              < 36px ขั้นต่ำสัมผัสได้ง่าย (ผู้ทดสอบมือถือทัก 5 ก.ย. 2569)
              → ดัน min-h-9 เฉพาะจอเล็ก sm: คืนค่าเดิม — คุมทั้งแถบเลขหน้าที่ใช้ร่วมกันทั้งระบบ */}
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="min-h-9 sm:min-h-0 px-3 py-1.5 rounded-full border border-border text-xs disabled:opacity-40"
          >
            ก่อนหน้า
          </button>

          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              // กว้างเท่าปุ่มเลข — สลับช่องเลข ↔ … แล้วปุ่มข้าง ๆ ไม่เลื่อน
              <span key={`ellipsis-${idx}`} className="min-w-[2.25rem] text-center text-xs text-muted-foreground">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                aria-current={page === item ? 'page' : undefined}
                className={cn(
                  'min-h-9 sm:min-h-0 min-w-[2.25rem] px-2.5 py-1.5 rounded-full text-xs font-medium border',
                  page === item
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'border-border text-foreground hover:bg-secondary/60',
                )}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="min-h-9 sm:min-h-0 px-3 py-1.5 rounded-full border border-border text-xs disabled:opacity-40"
          >
            ถัดไป
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">หน้า 1 / 1</p>
      )}
    </div>
  );
};

export default ListPaginationBar;
export { DEFAULT_PAGE_SIZE };

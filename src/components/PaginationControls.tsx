import React from 'react';
import { PAGE_SIZE_OPTIONS, PageSizeOption } from '../types/inventory';

interface PaginationControlsProps {
  currentPage: number;
  pageSize: PageSizeOption;
  totalItems: number | null;
  currentCount: number;
  hasNextPage: boolean;
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSizeOption) => void;
}

function buildPageNumbers(current: number, totalPages: number): (number | '...')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | '...')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);

  if (left > 2) pages.push('...');
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('...');
  pages.push(totalPages);
  return pages;
}

export const PaginationControls: React.FC<PaginationControlsProps> = React.memo(
  ({
    currentPage,
    pageSize,
    totalItems,
    currentCount,
    hasNextPage,
    loading = false,
    onPageChange,
    onPageSizeChange,
  }) => {
    const knownTotal = typeof totalItems === 'number' && totalItems >= 0 ? totalItems : null;
    const totalPages =
      knownTotal !== null
        ? Math.max(1, Math.ceil(knownTotal / pageSize))
        : Math.max(currentPage + (hasNextPage ? 1 : 0), 1);

    const startIdx = currentCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
    const endIdx = currentCount === 0 ? 0 : startIdx + currentCount - 1;
    const pageList = buildPageNumbers(currentPage, totalPages);

    return (
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#edf1f7] bg-[#f8fafc] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[#475569]">
          <span className="font-semibold tabular-nums">
            Showing <strong>{startIdx}</strong>–<strong>{endIdx}</strong>
            {knownTotal !== null ? (
              <>
                {' '}
                of <strong>{knownTotal.toLocaleString('en-IN')}</strong>
              </>
            ) : (
              ''
            )}
          </span>

          <label className="inline-flex items-center gap-1.5 font-semibold text-[#475569]">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              disabled={loading}
              onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSizeOption)}
              className="rounded-lg border border-[#d6dfe9] bg-white px-2 py-1 text-xs font-bold text-[#1e293b] focus:border-[#347ee8] focus:outline-none disabled:opacity-60"
            >
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / page
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={loading || currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="rounded-lg border border-[#dce3ed] bg-white px-3 py-1.5 font-bold text-[#26364b] transition hover:bg-[#eef2f8] disabled:cursor-not-allowed disabled:opacity-45"
          >
            ← Prev
          </button>

          {pageList.map((item, idx) =>
            item === '...' ? (
              <span key={`ellipsis-${idx}`} className="px-1.5 font-bold text-[#94a3b8]">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={loading || item === currentPage}
                onClick={() => onPageChange(item)}
                className={`min-w-[32px] rounded-lg px-2.5 py-1.5 font-bold tabular-nums transition ${
                  item === currentPage
                    ? 'bg-[#1b3044] text-white shadow-xs'
                    : 'border border-[#dce3ed] bg-white text-[#334155] hover:bg-[#eef5ff] hover:text-[#1d4ed8]'
                } disabled:cursor-default`}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            disabled={loading || !hasNextPage}
            onClick={() => onPageChange(currentPage + 1)}
            className="rounded-lg border border-[#dce3ed] bg-white px-3 py-1.5 font-bold text-[#26364b] transition hover:bg-[#eef2f8] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Next →
          </button>
        </div>
      </div>
    );
  }
);

PaginationControls.displayName = 'PaginationControls';

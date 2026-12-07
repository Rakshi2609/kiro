"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBarProps {
  page: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (nextPage: number) => void;
}

export function PaginationBar({
  page,
  totalItems,
  pageSize = 7,
  onPageChange,
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex items-center justify-between gap-3 border-t border-[#E2DFD7] bg-[#F7F6F2] px-4 py-2.5 text-xs">
      <span className="font-mono text-[11px] tabular-nums text-[#525651]">
        {start}–{end} of {totalItems}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex items-center gap-1 rounded border border-[#D4CFC4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#161816] transition hover:border-[#005588] disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <span className="px-2 font-mono text-[11px] font-semibold tabular-nums text-[#161816]">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex items-center gap-1 rounded border border-[#D4CFC4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#161816] transition hover:border-[#005588] disabled:opacity-40"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

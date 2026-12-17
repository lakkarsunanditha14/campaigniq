import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import type { TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";

/**
 * Data table. Rows follow the density setting (Comfortable or Compact). With maxHeight the body scrolls inside the
 * table and the header row stays in view.
 */
export function Table({ className, maxHeight, ...props }: TableHTMLAttributes<HTMLTableElement> & { maxHeight?: string }) {
  return (
    <div className={cn("w-full overflow-x-auto", maxHeight && "overflow-y-auto")} style={maxHeight ? { maxHeight } : undefined}>
      <table className={cn("data-table w-full border-collapse text-[13px]", className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn("sticky top-0 z-[1] h-[var(--th-h)] border-b border-line bg-th px-3 text-left text-xs font-medium whitespace-nowrap text-ink-2", className)} {...props} />;
}

export function Td({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-line px-3 py-[var(--td-py)] align-top text-ink", className)} {...props} />;
}

export type Sort<K extends string> = { key: K; dir: "asc" | "desc" };

export function SortTh<K extends string>({ label, k, sort, onSort, className, align = "left" }:
  { label: string; k: K; sort: Sort<K>; onSort: (s: Sort<K>) => void; className?: string; align?: "left" | "right" }) {
  const active = sort.key === k;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Th className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort({ key: k, dir: active && sort.dir === "asc" ? "desc" : "asc" })}
        className={cn("inline-flex cursor-pointer items-center gap-1 hover:text-ink", align === "right" && "w-full flex-row-reverse", active && "text-ink")}>
        {label}<Icon aria-hidden className={cn("size-3", !active && "text-ink-3")} />
      </button>
    </Th>
  );
}

export function compareBy<T, K extends string>(sort: Sort<K>, get: (row: T, key: K) => string | number | null) {
  return (a: T, b: T) => {
    const x = get(a, sort.key), y = get(b, sort.key);
    const r = x == null ? 1 : y == null ? -1 : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true });
    return sort.dir === "asc" ? r : -r;
  };
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-ink-2">
      <span className="tabular">{from}–{to} of {total}</span>
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
        <span className="tabular px-1">Page {page + 1} of {pages}</span>
        <Button size="icon-sm" variant="ghost" aria-label="Next page" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
      </div>
    </nav>
  );
}

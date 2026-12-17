import type { ReactNode } from "react";
import { cn } from "@/lib/format";

/** A key cap. Sized to sit inside a 32 px row without changing its height. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn("inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-line border-b-line-strong " +
      "bg-surface px-1 font-sans text-[10px] font-medium leading-none text-ink-2", className)}>{children}</kbd>
  );
}

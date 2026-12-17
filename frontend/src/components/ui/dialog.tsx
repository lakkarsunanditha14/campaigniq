import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/format";

export function Dialog({ open, onOpenChange, title, description, children, footer, className }:
  { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children: ReactNode;
    footer?: ReactNode; className?: string }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-navy/40" />
        <D.Content className={cn("fixed left-1/2 top-[12vh] z-50 flex max-h-[76vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 flex-col " +
          "rounded-lg border border-line bg-surface shadow-pop", className)}>
          <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
            <div>
              <D.Title className="text-sm font-semibold text-ink">{title}</D.Title>
              {description ? <D.Description className="mt-0.5 text-xs text-ink-2">{description}</D.Description>
                : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close className="-mr-1 cursor-pointer rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Close">
              <X aria-hidden className="size-4" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

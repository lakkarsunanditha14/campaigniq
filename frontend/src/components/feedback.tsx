import type { UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";

export function Loading({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn("flex items-center gap-2 px-4 py-10 text-[13px] text-ink-2", className)}>
      <Loader2 aria-hidden className="size-4 animate-spin text-ink-3" />{label}…
    </div>
  );
}

export function ErrorState({ title = "This data could not be loaded", message, onRetry }:
  { title?: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-line bg-surface p-4">
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-negative" />
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="mt-0.5 text-[13px] text-ink-2">{message}</p>
        {onRetry && <Button size="sm" className="mt-2" onClick={onRetry}>Try again</Button>}
      </div>
    </div>
  );
}

/** Explains why nothing is shown and what the user can do about it. */
export function EmptyState({ title, children, action, className }:
  { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-8 text-center", className)}>
      <Inbox aria-hidden className="size-5 text-ink-3" />
      <p className="mt-2 text-[13px] font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-md text-[13px] text-ink-2">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Loading and error handling for one query; children render only with data. */
export function QueryView<T>({ query, children, label }:
  { query: UseQueryResult<T>; children: (data: T) => ReactNode; label?: string }) {
  if (query.isPending) return <Loading label={label} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  return <>{children(query.data)}</>;
}

import type { ReactNode } from "react";
import { Definition } from "@/components/ui/tooltip";
import { cn } from "@/lib/format";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        <h1 className="text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h1>
        {description && <p className="mt-0.5 text-[13px] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Metric = { label: string; value: ReactNode; detail?: ReactNode; definition?: ReactNode; tone?: "warning" | "negative" };

/**
 * A row of figures inside one bordered strip, divided by hairlines. Denser than a grid of cards, and every
 * figure carries its definition.
 */
export function MetricStrip({ metrics, className }: { metrics: Metric[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3",
      metrics.length >= 6 ? "xl:grid-cols-6" : metrics.length === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4", className)}>
      {metrics.map((m) => (
        <div key={m.label} className="-mb-px -mr-px border-b border-r border-line px-4 py-3">
          <dt className="flex items-center gap-1 text-xs text-ink-2">
            {m.label}{m.definition && <Definition term={m.label}>{m.definition}</Definition>}
          </dt>
          <dd className={cn("mt-1 text-xl font-semibold tracking-[-0.01em] tabular",
            m.tone === "warning" ? "text-warning" : m.tone === "negative" ? "text-negative" : "text-ink")}>{m.value}</dd>
          {m.detail && <dd className="mt-0.5 text-xs text-ink-3">{m.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function KV({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5 text-[13px]", className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cn("font-mono text-[12px] text-ink", className)}>{children}</code>;
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn("mb-2 text-xs font-medium text-ink-2", className)}>{children}</h3>;
}

/** Text from the dataset or a model is shown as text only: React escapes it and nothing is parsed as HTML. */
export function Quote({ children, className }: { children: ReactNode; className?: string }) {
  return <blockquote className={cn("border-l-2 border-line-strong pl-3 text-[13px] text-ink", className)}>{children}</blockquote>;
}

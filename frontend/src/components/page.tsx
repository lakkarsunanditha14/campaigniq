import { ArrowRight, Info, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Definition } from "@/components/ui/tooltip";
import { cn } from "@/lib/format";

/** What a first-time reader needs on every page: what it shows, why it matters, what to do next. */
export type Guide = { what: ReactNode; why: ReactNode; next: ReactNode; nextLink?: { to: string; label: string } };

const GUIDE_KEY = "campaigniq-guides";

function useGuidesVisible(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem(GUIDE_KEY) !== "hidden"; } catch { return true; }
  });
  return [on, (v: boolean) => {
    setOn(v);
    try { localStorage.setItem(GUIDE_KEY, v ? "shown" : "hidden"); } catch { /* private mode: keep it for this visit */ }
  }];
}

export function PageHeader({ title, description, actions, guide }:
  { title: string; description?: ReactNode; actions?: ReactNode; guide?: Guide }) {
  const [show, setShow] = useGuidesVisible();
  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-3xl">
          <h1 className="text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          {description && <p className="mt-0.5 text-[13px] text-ink-2">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {guide && !show && (
            <button type="button" onClick={() => setShow(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-surface-2 hover:text-ink">
              <Info aria-hidden className="size-3.5" />How to read this page
            </button>
          )}
          {actions}
        </div>
      </div>
      {guide && show && (
        <section aria-label="How to read this page"
          className="relative mt-3 grid gap-x-6 gap-y-2 rounded-lg border border-line bg-surface-2/60 py-3 pl-4 pr-10 text-[13px] sm:grid-cols-3">
          <div><h2 className="text-xs font-medium text-ink-2">What this shows</h2><p className="mt-0.5 text-ink">{guide.what}</p></div>
          <div><h2 className="text-xs font-medium text-ink-2">Why it matters</h2><p className="mt-0.5 text-ink">{guide.why}</p></div>
          <div><h2 className="text-xs font-medium text-ink-2">What to do next</h2>
            <p className="mt-0.5 text-ink">{guide.next}</p>
            {guide.nextLink && (
              <Link to={guide.nextLink.to} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                {guide.nextLink.label}<ArrowRight aria-hidden className="size-3" />
              </Link>
            )}
          </div>
          <button type="button" onClick={() => setShow(false)} aria-label="Hide page guides"
            title="Hide page guides (you can show them again from any page)"
            className="absolute right-2 top-2 cursor-pointer rounded p-1 text-ink-3 hover:bg-surface hover:text-ink">
            <X aria-hidden className="size-3.5" />
          </button>
        </section>
      )}
    </div>
  );
}

/** What kind of figure this is. Plans, records and estimates are never mixed in one number. */
export type FigureKind = "recommended" | "historical" | "estimated" | "check" | "live";
const KIND_LABEL: Record<FigureKind, string> = {
  recommended: "Plan", historical: "Historical", estimated: "Estimated", check: "Check", live: "Live",
};
const KIND_HELP: Record<FigureKind, string> = {
  recommended: "A plan computed by the engine. Nothing has been spent.",
  historical: "Measured in a past run. It does not change with this server.",
  estimated: "A projection with uncertainty, not a promise.",
  check: "The result of an automatic check.",
  live: "Read from this server now.",
};

export function KindTag({ kind }: { kind: FigureKind }) {
  return (
    <span title={KIND_HELP[kind]} data-kind={kind}
      className={cn("rounded px-1 py-px text-[10px] font-medium uppercase tracking-wide",
        kind === "recommended" ? "bg-accent-soft text-accent" : kind === "estimated" ? "bg-warning-soft text-warning"
          : "bg-surface-2 text-ink-2")}>
      {KIND_LABEL[kind]}<span className="sr-only">: {KIND_HELP[kind]}</span>
    </span>
  );
}

export type Metric = { label: string; value: ReactNode; detail?: ReactNode; definition?: ReactNode; tone?: "warning" | "negative";
  kind?: FigureKind };

/**
 * A row of figures inside one bordered strip, divided by hairlines. Denser than a grid of cards, and every
 * figure carries its definition.
 */
export function MetricStrip({ metrics, className }: { metrics: Metric[]; className?: string }) {
  // Columns follow the width of the strip's own container, not the window: the same strip sits in a full-width page
  // and in a narrow results column.
  const n = metrics.length;
  return (
    <div className={cn("@container", className)}>
      <dl className={cn("grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface",
        n === 4 ? "@3xl:grid-cols-4" : n >= 6 ? "@xl:grid-cols-3 @5xl:grid-cols-6" : n === 5 ? "@xl:grid-cols-3 @4xl:grid-cols-5" : "@xl:grid-cols-3")}>
        {metrics.map((m) => (
          <div key={m.label} className="-mb-px -mr-px min-w-0 border-b border-r border-line px-4 py-3">
            <dt className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-ink-2">
              <span className="inline-flex items-center gap-1">{m.label}{m.definition && <Definition term={m.label}>{m.definition}</Definition>}</span>
              {m.kind && <span className="ml-auto shrink-0"><KindTag kind={m.kind} /></span>}
            </dt>
            <dd className={cn("mt-1 text-xl font-semibold tracking-[-0.01em] tabular",
              m.tone === "warning" ? "text-warning" : m.tone === "negative" ? "text-negative" : "text-ink")}>{m.value}</dd>
            {m.detail && <dd className="mt-0.5 text-xs text-ink-3">{m.detail}</dd>}
          </div>
        ))}
      </dl>
    </div>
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

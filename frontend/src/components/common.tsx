import {
  AlertTriangle, BadgeCheck, CircleDashed, CircleHelp, CircleSlash, Clock, Loader2, OctagonX, ShieldAlert,
  ShieldCheck, ShieldQuestion, Trophy, UserCheck,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Segmented } from "@/components/ui/primitives";
import { cn } from "@/lib/format";

type Tone = "good" | "warning" | "serious" | "critical" | "neutral";

const TONE: Record<Tone, string> = {
  good: "text-good border-[color-mix(in_srgb,var(--good)_35%,transparent)] bg-[color-mix(in_srgb,var(--good)_10%,transparent)]",
  warning: "text-warning border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)]",
  serious: "text-serious border-[color-mix(in_srgb,var(--serious)_45%,transparent)] bg-[color-mix(in_srgb,var(--serious)_12%,transparent)]",
  critical: "text-critical border-[color-mix(in_srgb,var(--critical)_40%,transparent)] bg-[color-mix(in_srgb,var(--critical)_10%,transparent)]",
  neutral: "text-ink-2 border-line bg-surface-2",
};

/** Every state carries an icon and a word, never color alone. */
const STATES: Record<string, { tone: Tone; icon: typeof Trophy; label: string }> = {
  WINNER: { tone: "good", icon: Trophy, label: "Winner" },
  INCONCLUSIVE: { tone: "neutral", icon: CircleHelp, label: "Inconclusive" },
  CONFOUNDED: { tone: "serious", icon: AlertTriangle, label: "Confounded" },
  PENDING: { tone: "warning", icon: Clock, label: "Pending" },
  INSUFFICIENT_DATA: { tone: "neutral", icon: CircleDashed, label: "Insufficient data" },
  VERIFIED: { tone: "good", icon: ShieldCheck, label: "Verified" },
  DISPROVED: { tone: "critical", icon: OctagonX, label: "Disproved" },
  UNCERTAIN: { tone: "warning", icon: ShieldQuestion, label: "Uncertain" },
  verbatim: { tone: "good", icon: BadgeCheck, label: "Verbatim quote" },
  paraphrased: { tone: "neutral", icon: BadgeCheck, label: "Faithful paraphrase" },
  fabricated: { tone: "critical", icon: CircleSlash, label: "Fabricated quote" },
  reversed: { tone: "critical", icon: CircleSlash, label: "Meaning reversed" },
  partial: { tone: "critical", icon: CircleSlash, label: "Altered quote" },
  exception_omitted: { tone: "critical", icon: CircleSlash, label: "Exception dropped" },
  outdated: { tone: "serious", icon: Clock, label: "Outdated limit" },
  irrelevant: { tone: "serious", icon: CircleSlash, label: "Wrong ad or scope" },
  passed: { tone: "good", icon: BadgeCheck, label: "Passed" },
  repaired: { tone: "warning", icon: AlertTriangle, label: "Repaired" },
  quarantined: { tone: "critical", icon: OctagonX, label: "Quarantined" },
  human_review: { tone: "warning", icon: ShieldAlert, label: "Needs human review" },
  human_decided: { tone: "neutral", icon: UserCheck, label: "Human decided" },
  verified_automatically: { tone: "good", icon: ShieldCheck, label: "Accepted" },
  rejected_automatically: { tone: "critical", icon: OctagonX, label: "Rejected" },
};

export function StateBadge({ state, className }: { state: string; className?: string }) {
  const s = STATES[state] ?? { tone: "neutral" as Tone, icon: CircleHelp, label: state };
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
      TONE[s.tone], className)}>
      <Icon aria-hidden className="size-3.5" />{s.label}
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
      </div>
      {actions}
    </div>
  );
}

export function StatTile({ label, value, note, icon }: { label: string; value: ReactNode; note?: ReactNode; icon?: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-2">{icon}{label}</div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-ink">{value}</div>
      {note && <div className="mt-1 text-xs text-ink-2">{note}</div>}
    </Card>
  );
}

/** Every chart has a table twin: the chart never gates a value. */
export function ChartCard({ title, description, chart, table, legend, actions }:
  { title: string; description?: ReactNode; chart: ReactNode; table: ReactNode; legend?: ReactNode; actions?: ReactNode }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <Segmented label={`${title} view`} value={view} onChange={setView}
            options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
        </div>
      </CardHeader>
      <CardContent>
        {view === "chart" ? <>{legend && <div className="mb-3">{legend}</div>}{chart}</> : table}
      </CardContent>
    </Card>
  );
}

export function LegendItem({ color, label, kind = "rect" }: { color: string; label: string; kind?: "rect" | "line" | "dot" }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
      {kind === "rect" && <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} />}
      {kind === "line" && <span aria-hidden className="inline-block h-0.5 w-4 rounded" style={{ background: color }} />}
      {kind === "dot" && <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: color }} />}
      {label}
    </span>
  );
}

export function LoadState({ loading, error, children, onRetry }:
  { loading: boolean; error: string | null; children: ReactNode; onRetry?: () => void }) {
  if (error) {
    return (
      <Card className="flex items-start gap-3 p-5" role="alert">
        <AlertTriangle aria-hidden className="mt-0.5 size-5 text-critical" />
        <div>
          <div className="text-sm font-medium text-ink">Could not load this page</div>
          <div className="mt-1 text-sm text-ink-2">{error}</div>
          {onRetry && <button className="mt-2 text-sm font-medium text-accent hover:underline cursor-pointer" onClick={onRetry}>Try again</button>}
        </div>
      </Card>
    );
  }
  if (loading && !children) return <Spinner />;
  return <>{children}</>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-8 text-sm text-ink-2" role="status">
      <Loader2 aria-hidden className="size-4 animate-spin" />{label}…
    </div>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cn("rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.8em] text-ink", className)}>{children}</code>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-line p-6 text-center text-sm text-ink-2">{children}</div>;
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

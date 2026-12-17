import {
  AlertTriangle, BadgeCheck, CircleDashed, CircleHelp, CircleSlash, Clock, OctagonX, PauseCircle, ShieldAlert,
  ShieldCheck, ShieldQuestion, Trophy, UserCheck, Wrench,
} from "lucide-react";
import { cn } from "@/lib/format";

type Tone = "positive" | "warning" | "negative" | "neutral" | "accent";

const TONE: Record<Tone, string> = {
  positive: "text-positive",
  warning: "text-warning",
  negative: "text-negative",
  neutral: "text-ink-3",
  accent: "text-accent",
};

/** Every engine state: one icon, one tone, one short label. Colour never carries the meaning alone. */
const STATES: Record<string, { tone: Tone; icon: typeof Trophy; label: string }> = {
  WINNER: { tone: "positive", icon: Trophy, label: "Winner" },
  INCONCLUSIVE: { tone: "neutral", icon: CircleHelp, label: "Inconclusive" },
  CONFOUNDED: { tone: "negative", icon: AlertTriangle, label: "Confounded" },
  PENDING: { tone: "warning", icon: Clock, label: "Pending" },
  INSUFFICIENT_DATA: { tone: "neutral", icon: CircleDashed, label: "Insufficient data" },
  VERIFIED: { tone: "positive", icon: ShieldCheck, label: "Supported by records" },
  DISPROVED: { tone: "negative", icon: OctagonX, label: "Contradicted by records" },
  UNCERTAIN: { tone: "warning", icon: ShieldQuestion, label: "Uncertain" },
  verbatim: { tone: "positive", icon: BadgeCheck, label: "Verbatim quote" },
  paraphrased: { tone: "neutral", icon: BadgeCheck, label: "Faithful paraphrase" },
  fabricated: { tone: "negative", icon: CircleSlash, label: "Fabricated quote" },
  reversed: { tone: "negative", icon: CircleSlash, label: "Meaning reversed" },
  partial: { tone: "negative", icon: CircleSlash, label: "Altered quote" },
  exception_omitted: { tone: "negative", icon: CircleSlash, label: "Exception dropped" },
  outdated: { tone: "warning", icon: Clock, label: "Outdated limit" },
  irrelevant: { tone: "warning", icon: CircleSlash, label: "Wrong ad or market" },
  passed: { tone: "positive", icon: BadgeCheck, label: "Passed" },
  repaired: { tone: "warning", icon: Wrench, label: "Rebuilt from code" },
  quarantined: { tone: "negative", icon: OctagonX, label: "Quarantined" },
  human_review: { tone: "warning", icon: ShieldAlert, label: "Review required" },
  human_decided: { tone: "accent", icon: UserCheck, label: "Reviewer decided" },
  verified_automatically: { tone: "positive", icon: ShieldCheck, label: "Block applied" },
  rejected_automatically: { tone: "negative", icon: OctagonX, label: "Claim rejected" },
  review: { tone: "warning", icon: ShieldAlert, label: "Review required" },
  unfunded: { tone: "negative", icon: CircleSlash, label: "Nothing funded" },
  held_back: { tone: "neutral", icon: PauseCircle, label: "Budget held back" },
  allocated: { tone: "positive", icon: BadgeCheck, label: "Fully allocated" },
};

export const stateLabel = (s: string) => STATES[s]?.label ?? s;

export function Status({ state, className, quiet }: { state: string; className?: string; quiet?: boolean }) {
  const s = STATES[state] ?? { tone: "neutral" as Tone, icon: CircleHelp, label: state };
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", quiet ? "text-ink-2" : "text-ink", className)}>
      <Icon aria-hidden className={cn("size-3.5 shrink-0", TONE[s.tone])} />{s.label}
    </span>
  );
}

/** Small square swatch for legends and distribution bars. */
export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-[2px]", className)} style={{ background: color }} />;
}

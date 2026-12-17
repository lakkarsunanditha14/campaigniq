import type { SimulationInput } from "./api";

/** The numeric limit in a guardrail rule such as "late_delivery_rate <= 12%"; NaN when the rule has none. */
export const ruleLimit = (rule: string) => Number(rule.match(/([\d.]+)\s*%/)?.[1] ?? NaN);

export const MAX_BUDGET = 1_000_000;

export function budgetError(text: string): string | null {
  const v = Number(text);
  if (!text.trim() || !Number.isFinite(v) || v <= 0) return "Enter a budget above $0.";
  if (v > MAX_BUDGET) return "The simulator accepts up to $1,000,000.";
  return null;
}

/** A scenario may tighten the client's guardrail, never loosen it. The server enforces the same rule. */
export function limitError(text: string, max: number): string | null {
  if (text.trim() === "") return null;
  const v = Number(text);
  if (!Number.isFinite(v)) return "Enter a number.";
  if (v < 0) return "The limit cannot be negative.";
  if (!Number.isNaN(max) && v > max) return `The brief allows at most ${max}%. A scenario can tighten the guardrail, never loosen it.`;
  return null;
}

/** Only the inputs that differ from the original request are sent, so an unchanged form re-runs the original plan. */
export function scenarioBody(caseId: string, original: { budget: number; limit: number }, inputs: { budget: string; limit: string },
  excluded: [string, string][]): SimulationInput {
  const b: SimulationInput = { case_id: caseId };
  const budget = Number(inputs.budget), limit = Number(inputs.limit);
  if (inputs.budget.trim() && budget !== original.budget) b.budget_usd = budget;
  if (inputs.limit.trim() !== "" && limit !== original.limit) b.secondary_limit_pct = limit;
  if (excluded.length) b.exclude_pairs = excluded;
  return b;
}

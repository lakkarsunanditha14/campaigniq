import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (x: number | null | undefined, cents = false) =>
  x == null || Number.isNaN(x) ? "–" : (cents ? usd2 : usd0).format(x);
export const pct = (x: number | null | undefined, digits = 1) => (x == null ? "–" : `${(x * 100).toFixed(digits)}%`);
export const num = (x: number | null | undefined, digits = 0) =>
  x == null ? "–" : x.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const pvalue = (p: number | null | undefined) =>
  p == null ? "–" : p < 0.001 ? "< 0.001" : p.toFixed(3);

export const OBJECTIVE_LABEL: Record<string, string> = {
  cost_per_outcome: "Lowest cost per outcome",
  max_confirmed_outcomes: "Most confirmed outcomes",
  net_value: "Highest net value",
};

export const humanize = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const caseNo = (id: string) => Number(id.split("_")[1] ?? 0);

export function shortTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

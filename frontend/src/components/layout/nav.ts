import { Activity, FlaskConical, FolderKanban, LayoutDashboard, ScrollText, ShieldCheck, SlidersHorizontal } from "lucide-react";

/** Sidebar order follows the work: plan the money, weigh the evidence, then check the record. */
export const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, section: "Plan", end: true },
  { to: "/campaigns", label: "Campaigns", icon: FolderKanban, section: "Plan" },
  { to: "/budget", label: "Budget Optimizer", icon: SlidersHorizontal, section: "Plan" },
  { to: "/experiments", label: "Experiments", icon: FlaskConical, section: "Evidence" },
  { to: "/compliance", label: "Compliance", icon: ShieldCheck, section: "Evidence" },
  { to: "/audit", label: "Decision Audit", icon: ScrollText, section: "Record" },
  { to: "/system", label: "System Analytics", icon: Activity, section: "Record" },
] as const;

export const NAV_SECTIONS = ["Plan", "Evidence", "Record"] as const;

/** Breadcrumb trail for a path: the section, then the record id if there is one. */
export function crumbs(pathname: string): { label: string; to?: string }[] {
  const [first, second] = pathname.split("/").filter(Boolean);
  if (!first) return [{ label: "Overview" }];
  const section = NAV.find((n) => n.to === `/${first}`);
  if (!section) return [{ label: "Not found" }];
  return second ? [{ label: section.label, to: section.to }, { label: decodeURIComponent(second) }] : [{ label: section.label }];
}

import { Activity, FlaskConical, FolderKanban, LayoutDashboard, ScrollText, ShieldCheck, SlidersHorizontal } from "lucide-react";

export const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/campaigns", label: "Campaigns", icon: FolderKanban },
  { to: "/budget", label: "Budget Optimizer", icon: SlidersHorizontal },
  { to: "/experiments", label: "Experiments", icon: FlaskConical },
  { to: "/compliance", label: "Compliance", icon: ShieldCheck },
  { to: "/audit", label: "Decision Audit", icon: ScrollText },
  { to: "/system", label: "System Analytics", icon: Activity },
] as const;

/** Breadcrumb trail for a path: the section, then the record id if there is one. */
export function crumbs(pathname: string): { label: string; to?: string }[] {
  const [first, second] = pathname.split("/").filter(Boolean);
  if (!first) return [{ label: "Overview" }];
  const section = NAV.find((n) => n.to === `/${first}`);
  if (!section) return [{ label: "Not found" }];
  return second ? [{ label: section.label, to: section.to }, { label: decodeURIComponent(second) }] : [{ label: section.label }];
}

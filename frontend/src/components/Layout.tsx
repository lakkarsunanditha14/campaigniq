import {
  Activity, BarChart3, FlaskConical, FolderKanban, LayoutDashboard, Moon, ScrollText, ShieldCheck, Sun, Wallet,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { Spinner } from "@/components/common";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/format";

const NAV = [
  { to: "/", label: "Executive Overview", icon: LayoutDashboard, end: true },
  { to: "/campaigns", label: "Campaign Explorer", icon: FolderKanban },
  { to: "/budget", label: "Budget Optimization", icon: Wallet },
  { to: "/experiments", label: "A/B Testing", icon: FlaskConical },
  { to: "/compliance", label: "Creative Compliance", icon: ShieldCheck },
  { to: "/evidence", label: "Evidence & Audit", icon: ScrollText },
  { to: "/system", label: "System Analytics", icon: Activity },
];

function useTheme() {
  const initial = () => (localStorage.getItem("campaigniq-theme") as "light" | "dark" | null)
    ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const [theme, setTheme] = useState<"light" | "dark">(initial);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("campaigniq-theme", theme);
  }, [theme]);
  return [theme, setTheme] as const;
}

export default function Layout() {
  const [theme, setTheme] = useTheme();
  const { data: health, error } = useApi(api.health, []);
  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="flex items-center gap-2 px-5 py-5">
          <BarChart3 aria-hidden className="size-5 text-accent" />
          <span className="text-base font-semibold tracking-tight">CampaignIQ</span>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm",
              isActive ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}>
              <Icon aria-hidden className="size-4" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-line px-5 py-4 text-xs text-ink-2">
          {health ? <>Engine <span className="font-mono">{health.engine_hash}</span><br />Data <span className="font-mono">{health.dataset_hash}</span></>
            : error ? <span className="text-critical">API unreachable</span> : "Connecting…"}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur md:px-8">
          <nav aria-label="Main (compact)" className="flex gap-1 overflow-x-auto md:hidden">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} aria-label={label} title={label} className={({ isActive }) => cn(
                "rounded-md p-2", isActive ? "bg-surface-2 text-ink" : "text-ink-2")}>
                <Icon aria-hidden className="size-4" />
              </NavLink>
            ))}
          </nav>
          {health && (
            <div className="flex min-w-0 items-center gap-2 text-xs text-ink-2">
              <span className={cn("rounded-full border px-2 py-0.5 font-medium",
                health.mode === "demo" ? "border-line bg-surface-2 text-ink" : "border-accent text-accent")}>
                {health.mode === "demo" ? "Demo mode" : "Live mode"}
              </span>
              <span className="hidden truncate sm:inline">
                {health.synthetic_demo_data ? "Synthetic data: invented brands and numbers. " : ""}
                {health.mode === "demo" ? "No model calls are made." : health.live_review.reason}
              </span>
            </div>
          )}
          <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="ml-auto rounded-md p-2 text-ink-2 hover:bg-surface-2 hover:text-ink cursor-pointer">
            {theme === "dark" ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
          </button>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 md:px-8 md:py-8">
          <Suspense fallback={<Spinner />}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}

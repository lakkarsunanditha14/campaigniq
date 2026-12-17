import { ChevronRight, Menu, Moon, PanelLeftClose, PanelLeftOpen, Rows3, Rows4, Search, Sun, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Loading } from "@/components/feedback";
import { Wordmark } from "@/components/layout/Logo";
import { crumbs, NAV, NAV_SECTIONS } from "@/components/layout/nav";
import { SearchDialog } from "@/components/layout/SearchDialog";
import { ShortcutsDialog } from "@/components/layout/ShortcutsDialog";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/format";
import { useHealth } from "@/lib/queries";
import { useShortcuts } from "@/lib/shortcuts";

type Theme = "light" | "dark";

function useStored<T extends string>(key: string, initial: () => T) {
  const [v, setV] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? initial());
  useEffect(() => localStorage.setItem(key, v), [key, v]);
  return [v, setV] as const;
}

function NavItems({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      {NAV_SECTIONS.map((section) => (
        <div key={section}>
          {collapsed ? (section !== NAV_SECTIONS[0] && <div aria-hidden className="mx-auto mb-1.5 h-px w-5 bg-line-strong" />)
            : <p className="mb-1 px-2.5 text-[11px] font-medium text-ink-3">{section}</p>}
          <NavGroup items={NAV.filter((n) => n.section === section)} collapsed={collapsed} onNavigate={onNavigate} />
        </div>
      ))}
    </div>
  );
}

function NavGroup({ items, collapsed, onNavigate }: { items: (typeof NAV)[number][]; collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <ul className="flex flex-col gap-px">
      {items.map(({ to, label, icon: Icon, ...rest }) => {
        const link = (
          <NavLink to={to} end={"end" in rest} onClick={onNavigate} aria-label={collapsed ? label : undefined}
            className={({ isActive }) => cn(
              "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px]",
              collapsed && "justify-center px-0",
              isActive ? "bg-surface-2 font-medium text-ink before:absolute before:inset-y-1.5 before:-left-3 before:w-0.5 before:rounded-r before:bg-accent"
                : "text-ink-2 hover:bg-surface-2 hover:text-ink")}>
            <Icon aria-hidden className="size-4 shrink-0" />
            {!collapsed && label}
          </NavLink>
        );
        return <li key={to}>{collapsed ? <Tip content={label}>{link}</Tip> : link}</li>;
      })}
    </ul>
  );
}

/** The run every page is reading, so a screenshot or a printout can be traced back to it. */
function RunFooter({ collapsed }: { collapsed: boolean }) {
  const { data } = useHealth();
  if (!data || collapsed) return null;
  return (
    <div className="mx-3 mb-2 rounded-md border border-line px-2.5 py-2 text-[11px] leading-4 text-ink-3">
      <div className="flex justify-between gap-2"><span>Run</span><span className="font-mono text-ink-2">{data.current_run_id.replace("run_", "").slice(0, 8)}</span></div>
      <div className="flex justify-between gap-2"><span>Requests</span><span className="tabular text-ink-2">{data.cases}</span></div>
      <div className="flex justify-between gap-2"><span>Model calls</span><span className="tabular text-ink-2">{data.mode === "demo" ? "0 (demo)" : "live"}</span></div>
    </div>
  );
}

function SystemStatus() {
  const { data, isError } = useHealth();
  const ok = !!data && !isError;
  return (
    <div className="flex min-w-0 items-center gap-3 text-xs">
      {data && (
        <Tip content={data.mode === "demo"
          ? `Demo mode: no model calls are made. ${data.synthetic_demo_data ? "The dataset is synthetic: invented brands and numbers." : "Dataset: " + data.dataset_hash}`
            + (data.read_only ? " Read-only: saving scenarios and review decisions are turned off on this server." : "")
          : `Live mode: ${data.live_review.reason}`}>
          <span tabIndex={0} className="hidden items-center gap-1.5 rounded-[4px] border border-line px-1.5 py-0.5 font-medium text-ink-2 sm:inline-flex">
            {data.mode === "demo" ? (data.read_only ? "Read-only demo" : "Demo") : "Live"}{data.synthetic_demo_data && <span className="font-normal text-ink-3">· synthetic data</span>}
          </span>
        </Tip>
      )}
      <span className="inline-flex items-center gap-1.5 text-ink-2" role="status">
        <span aria-hidden className={cn("size-1.5 rounded-full", ok ? "bg-positive" : isError ? "bg-negative" : "bg-ink-3")} />
        <span className="hidden md:inline">{ok ? "API online" : isError ? "API unreachable" : "Connecting"}</span>
      </span>
    </div>
  );
}

export default function AppShell() {
  const [theme, setTheme] = useStored<Theme>("campaigniq-theme",
    () => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [collapsed, setCollapsed] = useStored<"0" | "1">("campaigniq-sidebar", () => "0");
  const [density, setDensity] = useStored<"comfortable" | "compact">("campaigniq-density", () => "comfortable");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const trail = crumbs(pathname);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.dataset.density = density; }, [density]);
  const toggleDensity = () => setDensity((d) => (d === "compact" ? "comfortable" : "compact"));
  const toggleSidebar = () => setCollapsed((c) => (c === "1" ? "0" : "1"));
  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));
  useShortcuts({ palette: () => setSearchOpen(true), help: () => setHelpOpen(true), sidebar: toggleSidebar, go: (p) => navigate(p) });
  useEffect(() => {
    document.title = `${trail.map((c) => c.label).reverse().join(" · ")} · CampaignIQ`;
    window.scrollTo(0, 0);
  }, [pathname]);

  const isCollapsed = collapsed === "1";
  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      <aside className={cn("sticky top-0 hidden h-screen print:!hidden shrink-0 flex-col border-r border-line bg-surface lg:flex", isCollapsed ? "w-14" : "w-56")}>
        <div className={cn("flex h-12 items-center", isCollapsed ? "justify-center" : "px-4")}>
          <Link to="/" aria-label="CampaignIQ overview"><Wordmark collapsed={isCollapsed} /></Link>
        </div>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pt-3"><NavItems collapsed={isCollapsed} /></nav>
        <RunFooter collapsed={isCollapsed} />
        <div className={cn("border-t border-line p-2", isCollapsed && "flex justify-center")}>
          <Button variant="ghost" size={isCollapsed ? "icon-sm" : "sm"} className={cn(!isCollapsed && "w-full justify-start text-ink-3")}
            onClick={toggleSidebar} aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {isCollapsed ? <PanelLeftOpen /> : <><PanelLeftClose />Collapse<Kbd className="ml-auto">[</Kbd></>}
          </Button>
        </div>
      </aside>

      <D.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-navy/40 lg:hidden" />
          <D.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-surface lg:hidden">
            <div className="flex h-12 items-center justify-between px-4">
              <D.Title asChild><span><Wordmark /></span></D.Title>
              <D.Close className="cursor-pointer rounded p-1 text-ink-3 hover:bg-surface-2" aria-label="Close menu"><X aria-hidden className="size-4" /></D.Close>
            </div>
            <nav aria-label="Main" className="px-3 pt-2"><NavItems onNavigate={() => setMenuOpen(false)} /></nav>
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 print:hidden items-center gap-3 border-b border-line bg-surface/95 px-3 backdrop-blur-sm sm:px-5">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu /></Button>
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
            <ol className="flex min-w-0 items-center gap-1 text-[13px]">
              <li className="hidden text-ink-3 sm:block">CampaignIQ</li>
              {trail.map((c, i) => (
                <li key={i} className="flex min-w-0 items-center gap-1">
                  <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-ink-3", i === 0 && "hidden sm:block")} />
                  {c.to ? <Link to={c.to} className="truncate text-ink-2 hover:text-ink">{c.label}</Link>
                    : <span aria-current="page" className="truncate font-medium text-ink">{c.label}</span>}
                </li>
              ))}
            </ol>
          </nav>
          <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search (Ctrl K)"
            className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-2.5 text-[13px] text-ink-3 hover:bg-surface-2 md:w-64">
            <Search aria-hidden className="size-4" /><span className="hidden md:inline">Search</span>
            <span className="ml-auto hidden items-center gap-0.5 md:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
          </button>
          <SystemStatus />
          <Tip content={density === "compact" ? "Comfortable rows" : "Compact rows"}>
            <Button variant="ghost" size="icon-sm" className="hidden sm:inline-flex" aria-label={density === "compact" ? "Use comfortable rows" : "Use compact rows"}
              aria-pressed={density === "compact"} onClick={toggleDensity}>{density === "compact" ? <Rows3 /> : <Rows4 />}</Button>
          </Tip>
          <Tip content={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
            <Button variant="ghost" size="icon-sm" aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              onClick={toggleTheme}>{theme === "dark" ? <Sun /> : <Moon />}</Button>
          </Tip>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-5 print:max-w-none print:p-0 sm:px-5 lg:px-6">
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<Loading />}><Outlet /></Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen}
        ctx={{ theme, toggleTheme, sidebarCollapsed: isCollapsed, toggleSidebar, showHelp: () => setHelpOpen(true), density, toggleDensity }} />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}

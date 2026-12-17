import { BookOpen, CornerDownLeft, Rows3, Rows4, FileDown, FlaskConical, FolderKanban, Keyboard, Moon, PanelLeft, Printer, ScrollText, Search,
  ShieldCheck, SlidersHorizontal, Sun, type LucideIcon } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { NAV } from "@/components/layout/nav";
import { Kbd } from "@/components/ui/kbd";
import { apiUrl, type SearchHit } from "@/lib/api";
import { cn } from "@/lib/format";
import { useSearch } from "@/lib/queries";
import { GO_KEYS } from "@/lib/shortcuts";

/** One row in the palette: a page, an action or a search result. */
type Item = {
  key: string; group: string; label: string; detail?: string; icon: LucideIcon; keys?: string[];
  run: () => void; alt?: { label: string; run: () => void };
};

const HIT_GROUPS = [
  { key: "campaigns", label: "Campaigns", icon: FolderKanban, href: (id: string) => `/campaigns/${id}` },
  { key: "cases", label: "Decision requests", icon: ScrollText, href: (id: string) => `/audit/${id}` },
  { key: "experiments", label: "Experiments", icon: FlaskConical, href: (id: string) => `/experiments?focus=${id}` },
  { key: "compliance", label: "Compliance claims", icon: ShieldCheck, href: (id: string) => `/compliance?block=${encodeURIComponent(id)}` },
] as const;

const goKeyFor = (to: string) => Object.entries(GO_KEYS).find(([, p]) => p === to)?.[0];

/** Every word typed must appear somewhere in the label or its keywords. */
const matches = (q: string, text: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.toLowerCase().includes(w));

export type PaletteContext = {
  theme: "light" | "dark"; toggleTheme: () => void; sidebarCollapsed: boolean; toggleSidebar: () => void; showHelp: () => void;
  density: "comfortable" | "compact"; toggleDensity: () => void;
};

export function SearchDialog({ open, onOpenChange, ctx }: { open: boolean; onOpenChange: (o: boolean) => void; ctx: PaletteContext }) {
  const [q, setQ] = useState("");
  const typed = q.trim();
  const deferred = useDeferredValue(typed);
  const res = useSearch(deferred);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const close = () => onOpenChange(false);
  const go = (href: string) => { close(); nav(href); };

  const commands: Item[] = (() => {
    const pages: Item[] = NAV.map((n) => {
      const k = goKeyFor(n.to);
      return { key: `page:${n.to}`, group: "Pages", label: n.label, icon: n.icon, keys: k ? ["G", k.toUpperCase()] : undefined, run: () => go(n.to) };
    });
    const here: Item[] = [];
    const audit = pathname.match(/^\/audit\/(case_\d+)$/);
    if (audit) {
      const id = audit[1];
      const group = `This request · ${id}`;
      here.push(
        { key: "ctx:print", group, label: "Print decision report", detail: "A clean layout for paper or PDF", icon: Printer,
          run: () => { close(); setTimeout(() => window.print(), 150); } },
        { key: "ctx:sim", group, label: "Open in Budget Optimizer", icon: SlidersHorizontal, run: () => go(`/budget?case=${id}`) },
        { key: "ctx:json", group, label: "Download sanitized report (JSON)", icon: FileDown,
          run: () => { close(); window.open(apiUrl(`/api/reports/${id}`), "_blank", "noopener"); } },
      );
    }
    const actions: Item[] = [
      { key: "act:theme", group: "Actions", label: ctx.theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
        detail: "theme appearance", icon: ctx.theme === "dark" ? Sun : Moon, run: () => { ctx.toggleTheme(); close(); } },
      { key: "act:density", group: "Actions", label: ctx.density === "compact" ? "Use comfortable rows" : "Use compact rows",
        detail: "density table rows spacing", icon: ctx.density === "compact" ? Rows3 : Rows4, run: () => { ctx.toggleDensity(); close(); } },
      { key: "act:sidebar", group: "Actions", label: ctx.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar", detail: "navigation",
        icon: PanelLeft, keys: ["["], run: () => { ctx.toggleSidebar(); close(); } },
      { key: "act:keys", group: "Actions", label: "Keyboard shortcuts", detail: "help keys", icon: Keyboard, keys: ["?"],
        run: () => { close(); setTimeout(ctx.showHelp, 50); } },
      { key: "act:api", group: "Actions", label: "Open API documentation", detail: "openapi swagger docs endpoints", icon: BookOpen,
        run: () => { close(); window.open(apiUrl("/api/docs"), "_blank", "noopener"); } },
    ];
    return [...here, ...pages, ...actions];
  })();

  const cmds = typed ? commands.filter((c) => matches(typed, `${c.label} ${c.detail ?? ""}`)) : commands;
  const hits: Item[] = deferred.length >= 2 && res.data ? HIT_GROUPS.flatMap((g) => ((res.data?.[g.key] ?? []) as SearchHit[]).map<Item>((h) => ({
    key: `${g.key}:${h.id}`, group: g.label, label: h.label, detail: h.detail, icon: g.icon, run: () => go(g.href(h.id)),
    alt: g.key === "cases" ? { label: "Budget Optimizer", run: () => go(`/budget?case=${h.id}`) } : undefined,
  }))) : [];
  const items = hits.length ? [...cmds.slice(0, 5), ...hits] : cmds;

  useEffect(() => setActive(0), [typed, res.data]);
  useEffect(() => { if (!open) setQ(""); }, [open]);
  useEffect(() => { listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  const groups = useMemo(() => items.reduce<{ name: string; rows: { item: Item; i: number }[] }[]>((acc, item, i) => {
    const last = acc[acc.length - 1];
    if (last && last.name === item.group) last.rows.push({ item, i }); else acc.push({ name: item.group, rows: [{ item, i }] });
    return acc;
  }, []), [items]);
  const searching = deferred.length >= 2 && res.isPending;
  const current = items[active];
  const run = (item: Item, shift: boolean) => (shift && item.alt ? item.alt.run : item.run)();

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-navy/40" />
        <D.Content aria-describedby={undefined}
          className="fixed left-1/2 top-[10vh] z-50 flex w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
          <D.Title className="sr-only">Command palette</D.Title>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search aria-hidden className="size-4 text-ink-3" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} maxLength={80}
              placeholder="Search requests, campaigns, claims, or type a command"
              role="combobox" aria-expanded={items.length > 0} aria-autocomplete="list" aria-label="Search" aria-controls="search-results"
              aria-activedescendant={current ? `hit-${active}` : undefined}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                if (e.key === "Enter" && current) { e.preventDefault(); run(current, e.shiftKey); }
              }}
              className="h-11 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none" />
            <Kbd>Esc</Kbd>
          </div>
          <div ref={listRef} id="search-results" role="listbox" aria-label="Results" className="max-h-[55vh] overflow-y-auto p-1.5">
            {res.isError && deferred.length >= 2 && <p className="px-2 py-2 text-[13px] text-negative">Search failed: {res.error.message}</p>}
            {items.length === 0 ? (
              <p className="px-2 py-6 text-center text-[13px] text-ink-3">
                {searching ? "Searching…" : typed.length < 2 ? "No command matches. Type two characters to search the data too." : `No match for “${typed}”.`}
              </p>
            ) : groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name} className="mb-1">
                <p className="px-2 pb-1 pt-2 text-[11px] font-medium text-ink-3">{g.name}</p>
                {g.rows.map(({ item, i }) => {
                  const Icon = item.icon;
                  const on = i === active;
                  return (
                    <div key={item.key} id={`hit-${i}`} data-index={i} role="option" aria-selected={on}
                      onMouseMove={() => setActive(i)} onClick={(e) => run(item, e.shiftKey)}
                      className={cn("flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2", on && "bg-surface-2")}>
                      <Icon aria-hidden className={cn("size-4 shrink-0", on ? "text-ink" : "text-ink-3")} />
                      <span className="shrink-0 text-[13px] font-medium text-ink">{item.label}</span>
                      {item.detail && item.group !== "Actions" && <span className="min-w-0 truncate text-xs text-ink-2">{item.detail}</span>}
                      <span className="ml-auto flex shrink-0 items-center gap-1">
                        {on && item.alt && <span className="hidden items-center gap-1 text-[11px] text-ink-3 sm:flex"><Kbd>Shift</Kbd><Kbd>↵</Kbd>{item.alt.label}</span>}
                        {!on && item.keys?.map((k) => <Kbd key={k}>{k}</Kbd>)}
                        {on && <CornerDownLeft aria-hidden className="size-3.5 text-ink-3" />}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {searching && items.length > 0 && <p className="px-2 py-1.5 text-xs text-ink-3">Searching the data…</p>}
          </div>
          <div className="hidden items-center gap-3 border-t border-line bg-surface-2/60 px-3 py-1.5 text-[11px] text-ink-3 sm:flex">
            <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
            <span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span>
            <span className="ml-auto flex items-center gap-1"><Kbd>?</Kbd> all shortcuts</span>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

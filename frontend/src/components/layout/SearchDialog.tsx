import { FlaskConical, FolderKanban, ScrollText, Search, ShieldCheck } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { SearchHit } from "@/lib/api";
import { cn } from "@/lib/format";
import { useSearch } from "@/lib/queries";

const GROUPS = [
  { key: "campaigns", label: "Campaigns", icon: FolderKanban, href: (id: string) => `/campaigns/${id}` },
  { key: "cases", label: "Decision requests", icon: ScrollText, href: (id: string) => `/audit/${id}` },
  { key: "experiments", label: "Experiments", icon: FlaskConical, href: (id: string) => `/experiments?focus=${id}` },
  { key: "compliance", label: "Compliance claims", icon: ShieldCheck, href: (id: string) => `/compliance?block=${encodeURIComponent(id)}` },
] as const;

export function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const res = useSearch(deferred);
  const nav = useNavigate();
  const [active, setActive] = useState(0);

  const flat = useMemo(() => GROUPS.flatMap((g) =>
    ((res.data?.[g.key] ?? []) as SearchHit[]).map((h) => ({ ...h, group: g, href: g.href(h.id) }))), [res.data]);
  useEffect(() => setActive(0), [deferred]);
  useEffect(() => { if (!open) setQ(""); }, [open]);

  const go = (href: string) => { onOpenChange(false); nav(href); };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-navy/40" />
        <D.Content aria-describedby={undefined}
          className="fixed left-1/2 top-[10vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
          <D.Title className="sr-only">Search CampaignIQ</D.Title>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search aria-hidden className="size-4 text-ink-3" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} maxLength={80}
              placeholder="Search campaigns, requests, experiments, claims"
              role="combobox" aria-expanded={flat.length > 0} aria-autocomplete="list" aria-label="Search" aria-controls="search-results"
              aria-activedescendant={flat[active] ? `hit-${active}` : undefined}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, flat.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                if (e.key === "Enter" && flat[active]) go(flat[active].href);
              }}
              className="h-11 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
            <kbd className="rounded border border-line px-1.5 text-[10px] text-ink-3">Esc</kbd>
          </div>
          <div id="search-results" role="listbox" aria-label="Results" className="max-h-[55vh] overflow-y-auto p-1.5">
            {deferred.length < 2 ? <p className="px-2 py-6 text-center text-[13px] text-ink-3">Type at least two characters. Try a brand, a case id or a quote.</p>
              : res.isError ? <p className="px-2 py-6 text-center text-[13px] text-negative">{res.error.message}</p>
              : res.isPending ? <p className="px-2 py-6 text-center text-[13px] text-ink-3">Searching…</p>
              : flat.length === 0 ? <p className="px-2 py-6 text-center text-[13px] text-ink-3">No match for “{deferred}”.</p>
              : GROUPS.map((g) => {
                const hits = flat.filter((h) => h.group.key === g.key);
                if (!hits.length) return null;
                return (
                  <div key={g.key} className="mb-1">
                    <p className="px-2 pb-1 pt-2 text-[11px] font-medium text-ink-3">{g.label}</p>
                    {hits.map((h) => {
                      const i = flat.indexOf(h);
                      const Icon = g.icon;
                      return (
                        <div key={h.href} id={`hit-${i}`} role="option" aria-selected={i === active}
                          onMouseEnter={() => setActive(i)} onClick={() => go(h.href)}
                          className={cn("flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5", i === active && "bg-surface-2")}>
                          <Icon aria-hidden className="size-4 shrink-0 text-ink-3" />
                          <span className="shrink-0 text-[13px] font-medium text-ink">{h.label}</span>
                          <span className="truncate text-xs text-ink-2">{h.detail}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

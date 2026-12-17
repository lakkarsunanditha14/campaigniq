import { ChevronDown, ChevronRight, Download, GitCompare, Search, X } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState, QueryView } from "@/components/feedback";
import { KV, PageHeader } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Label } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { compareBy, Pagination, SortTh, Table, Td, Th, type Sort } from "@/components/ui/table";
import { Definition } from "@/components/ui/tooltip";
import type { CampaignSummary, CaseRow } from "@/lib/api";
import { byId, cn, download, money, OBJECTIVE_LABEL, pct, shortDate, toCsv } from "@/lib/format";
import { useCampaigns, useCases } from "@/lib/queries";

const PAGE = 10;
const STATUS_OPTIONS = [
  { value: "all", label: "Any status" }, { value: "review", label: "Review required" }, { value: "unfunded", label: "Nothing funded" },
  { value: "held_back", label: "Budget held back" }, { value: "allocated", label: "Fully allocated" }, { value: "repaired", label: "Rebuilt from code" },
];

type CampKey = "brand" | "objective" | "cases" | "budget_usd" | "allocated_usd" | "unallocated_usd" | "last_decision";
type CaseKey = "case_id" | "as_of" | "budget_usd" | "allocated_usd" | "unallocated_usd";

function useFilters() {
  const [sp, setSp] = useSearchParams();
  const get = (k: string, d = "") => sp.get(k) ?? d;
  const set = (patch: Record<string, string>) => setSp((prev) => {
    const n = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) { if (v && v !== "all") n.set(k, v); else n.delete(k); }
    n.delete("page");
    return n;
  }, { replace: true });
  return { get, set, page: Number(get("page", "0")) || 0, setPage: (p: number) => setSp((prev) => { const n = new URLSearchParams(prev); n.set("page", String(p)); return n; }, { replace: true }) };
}

function Toolbar({ f, objectives, view }: { f: ReturnType<typeof useFilters>; objectives: string[]; view: string }) {
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-line px-3 py-2.5">
      <div className="relative w-full sm:w-64">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2 size-4 text-ink-3" />
        <Input aria-label="Search" placeholder={view === "campaigns" ? "Brand, title or id" : "Request id, campaign or question"}
          value={f.get("q")} maxLength={80} onChange={(e) => f.set({ q: e.target.value })} className="pl-8" />
      </div>
      <Select label="Objective" value={f.get("objective", "all")} onChange={(v) => f.set({ objective: v })} className="w-48"
        options={[{ value: "all", label: "Any objective" }, ...objectives.map((o) => ({ value: o, label: OBJECTIVE_LABEL[o] ?? o }))]} />
      {view === "campaigns" && <Select label="Status" value={f.get("status", "all")} onChange={(v) => f.set({ status: v })} className="w-40" options={STATUS_OPTIONS} />}
      {view === "requests" && <Select label="Status" value={f.get("rstatus", "all")} onChange={(v) => f.set({ rstatus: v })} className="w-40"
        options={[{ value: "all", label: "Any status" }, { value: "needs_review", label: "Review required" }, { value: "unfunded", label: "Nothing funded" }]} />}
      <div className="flex items-end gap-1.5">
        <div className="flex flex-col gap-0.5"><Label htmlFor="from" className="text-[11px]">Decided from</Label>
          <Input id="from" type="date" value={f.get("from")} onChange={(e) => f.set({ from: e.target.value })} className="w-36" /></div>
        <div className="flex flex-col gap-0.5"><Label htmlFor="to" className="text-[11px]">to</Label>
          <Input id="to" type="date" value={f.get("to")} onChange={(e) => f.set({ to: e.target.value })} className="w-36" /></div>
      </div>
      {["q", "objective", "status", "rstatus", "from", "to"].some((k) => f.get(k)) && (
        <Button variant="ghost" size="sm" onClick={() => f.set({ q: "", objective: "", status: "", rstatus: "", from: "", to: "" })}><X />Clear filters</Button>
      )}
    </div>
  );
}

function CampaignTable({ items, objectives }: { items: CampaignSummary[]; objectives: string[] }) {
  const f = useFilters();
  const [sort, setSort] = useState<Sort<CampKey>>({ key: "brand", dir: "asc" });
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const rows = useMemo(() => {
    const q = f.get("q").toLowerCase(), obj = f.get("objective"), st = f.get("status"), from = f.get("from"), to = f.get("to");
    return items.filter((c) => (!q || `${c.brand} ${c.title} ${c.campaign_id}`.toLowerCase().includes(q))
      && (!obj || c.objective === obj) && (!st || c.status === st)
      && (!from || c.last_decision >= from) && (!to || c.first_decision <= to))
      .sort(compareBy<CampaignSummary, CampKey>(sort, (r, k) => (k === "brand" ? r.brand ?? r.campaign_id : r[k])));
  }, [items, sort, f]);
  const pageRows = rows.slice(f.page * PAGE, (f.page + 1) * PAGE);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 3 ? [...p, id] : p));

  const exportCsv = () => download("campaigniq-campaigns.csv", toCsv(rows.map((c) => ({
    campaign_id: c.campaign_id, brand: c.brand, objective: c.objective, secondary_rule: c.secondary_rule, markets: c.markets.join("; "),
    placements: c.placements.join("; "), decision_requests: c.cases, first_decision: c.first_decision, last_decision: c.last_decision,
    latest_request: c.latest_case_id, latest_available_usd: c.latest.budget_usd, latest_recommended_usd: c.latest.allocated_usd,
    sum_available_usd_all_requests: c.budget_usd, sum_recommended_usd_all_requests: c.allocated_usd, status: c.status,
  })), ["campaign_id", "brand", "objective", "secondary_rule", "markets", "placements", "decision_requests", "first_decision", "last_decision",
    "latest_request", "latest_available_usd", "latest_recommended_usd", "sum_available_usd_all_requests", "sum_recommended_usd_all_requests", "status"]));

  const chosen = items.filter((c) => picked.includes(c.campaign_id));
  return (
    <>
      <Toolbar f={f} objectives={objectives} view="campaigns" />
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-ink-2">
        <span>{picked.length ? `${picked.length} selected for comparison (up to 3)` : "Select up to three campaigns to compare."}</span>
        <div className="flex gap-2">
          <Button size="sm" disabled={picked.length < 2} onClick={() => setComparing(true)}><GitCompare />Compare</Button>
          <Button size="sm" onClick={exportCsv} disabled={!rows.length}><Download />Export CSV</Button>
        </div>
      </div>
      {rows.length === 0 ? <EmptyState title="No campaign matches these filters">Clear a filter or widen the date range.</EmptyState> : (
        <Table>
          <thead><tr>
            <Th className="w-8"><span className="sr-only">Compare</span></Th><Th className="w-8"><span className="sr-only">Details</span></Th>
            <SortTh label="Campaign" k="brand" sort={sort} onSort={setSort} />
            <SortTh label="Objective" k="objective" sort={sort} onSort={setSort} />
            <SortTh label="Requests" k="cases" sort={sort} onSort={setSort} align="right" />
            <SortTh label="Last decision" k="last_decision" sort={sort} onSort={setSort} />
            <Th className="text-right">Latest available</Th><Th className="text-right">Latest recommended</Th>
            <Th><span className="inline-flex items-center gap-1">Status<Definition term="status">Of the latest request, like the amounts beside it. A compliance claim waiting for review on any request shows first, because it needs action.</Definition></span></Th>
            <Th><span className="sr-only">Actions</span></Th>
          </tr></thead>
          <tbody>{pageRows.map((c) => (
            <Fragment key={c.campaign_id}>
              <tr>
                <Td><Checkbox aria-label={`Compare ${c.brand}`} checked={picked.includes(c.campaign_id)} onChange={() => toggle(c.campaign_id)}
                  disabled={!picked.includes(c.campaign_id) && picked.length >= 3} /></Td>
                <Td><button type="button" aria-expanded={open === c.campaign_id} aria-label={`Details for ${c.brand}`} className="cursor-pointer text-ink-3 hover:text-ink"
                  onClick={() => setOpen(open === c.campaign_id ? null : c.campaign_id)}>
                  {open === c.campaign_id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button></Td>
                <Td><Link to={`/campaigns/${c.campaign_id}`} className="font-medium hover:text-accent">{c.brand ?? c.campaign_id}</Link>
                  <div className="text-xs text-ink-3">{c.campaign_id}</div></Td>
                <Td className="text-ink-2">{OBJECTIVE_LABEL[c.objective] ?? c.objective}</Td>
                <Td className="text-right tabular">{c.cases}</Td>
                <Td className="whitespace-nowrap text-ink-2">{shortDate(c.last_decision)}</Td>
                <Td className="text-right tabular">{money(c.latest.budget_usd)}</Td>
                <Td className="text-right tabular">{money(c.latest.allocated_usd)}</Td>
                <Td><Status state={c.status} /></Td>
                <Td className="whitespace-nowrap text-right">
                  <Link to={`/budget?case=${c.latest_case_id}`} className="text-xs font-medium text-accent hover:underline">Optimize</Link>
                </Td>
              </tr>
              {open === c.campaign_id && (
                <tr><td colSpan={10} className="border-b border-line bg-surface-2/40 px-12 py-3">
                  <KV items={[
                    ["Brief", c.title], ["Guardrail", <span className="font-mono text-xs">{c.secondary_rule}</span>],
                    ["Markets", c.markets.join(", ") || "–"], ["Placements", c.placements.join(", ") || "–"],
                    ["Advertisements", `${c.ads} client ads, ${c.peer_ads} peer ads for context`],
                    ["Decision dates", `${shortDate(c.first_decision)} – ${shortDate(c.last_decision)}`],
                    ["All requests", `${money(c.allocated_usd)} recommended of ${money(c.budget_usd)} (${pct(c.budget_usd ? c.allocated_usd / c.budget_usd : null, 0)}); requests overlap`],
                  ]} />
                </td></tr>
              )}
            </Fragment>
          ))}</tbody>
        </Table>
      )}
      <Pagination page={f.page} pageSize={PAGE} total={rows.length} onPage={f.setPage} />
      <Dialog open={comparing} onOpenChange={setComparing} title="Compare campaigns" className="max-w-3xl"
        description="Latest decision request of each campaign; sums cover every request and overlap.">
        <Table>
          <thead><tr><Th />{chosen.map((c) => <Th key={c.campaign_id}>{c.brand}</Th>)}</tr></thead>
          <tbody>{([
            ["Objective", (c) => OBJECTIVE_LABEL[c.objective] ?? c.objective],
            ["Guardrail", (c) => c.secondary_rule],
            ["Markets", (c) => c.markets.length],
            ["Decision requests", (c) => c.cases],
            ["Latest request", (c) => c.latest_case_id],
            ["Latest available", (c) => money(c.latest.budget_usd)],
            ["Latest recommended", (c) => money(c.latest.allocated_usd)],
            ["Latest utilization", (c) => pct(c.latest.budget_usd ? c.latest.allocated_usd / c.latest.budget_usd : null, 0)],
            ["Funded placements (all requests)", (c) => c.funded_pairs],
            ["Experiments decided", (c) => Object.entries(c.test_verdicts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ") || "none"],
            ["Status", (c) => <Status state={c.status} />],
          ] as [string, (c: CampaignSummary) => React.ReactNode][]).map(([k, fn]) => (
            <tr key={k}><Td className="text-ink-2">{k}</Td>{chosen.map((c) => <Td key={c.campaign_id} className="tabular">{fn(c)}</Td>)}</tr>
          ))}</tbody>
        </Table>
      </Dialog>
    </>
  );
}

function RequestTable({ items, campaigns, objectives }: { items: CaseRow[]; campaigns: CampaignSummary[]; objectives: string[] }) {
  const f = useFilters();
  const [sort, setSort] = useState<Sort<CaseKey>>({ key: "case_id", dir: "asc" });
  const brand = (id: string) => campaigns.find((c) => c.campaign_id === id)?.brand ?? id;
  const rows = useMemo(() => {
    const q = f.get("q").toLowerCase(), obj = f.get("objective"), st = f.get("rstatus"), from = f.get("from"), to = f.get("to");
    return items.filter((r) => (!q || `${r.case_id} ${r.campaign_id} ${brand(r.campaign_id)} ${r.question}`.toLowerCase().includes(q))
      && (!obj || r.objective === obj) && (!from || r.as_of >= from) && (!to || r.as_of <= to)
      && (!st || (st === "needs_review" ? r.needs_review : !r.allocations.length)))
      .sort(compareBy<CaseRow, CaseKey>(sort, (r, k) => (k === "case_id" ? Number(r.case_id.split("_")[1]) : r[k])));
  }, [items, sort, f]);
  const pageRows = rows.slice(f.page * PAGE, (f.page + 1) * PAGE);
  const exportCsv = () => download("campaigniq-decision-requests.csv", toCsv(rows.map((r) => ({
    ...r, allocations: r.allocations.map((a) => `${a.ad}@${a.scope}=${a.usd}`).join("; "), tests: r.tests.join("; "),
  })), ["case_id", "campaign_id", "objective", "as_of", "budget_usd", "allocated_usd", "unallocated_usd", "allocations", "validation", "needs_review", "question"]));
  return (
    <>
      <Toolbar f={f} objectives={objectives} view="requests" />
      <div className="flex items-center justify-between px-3 py-2 text-xs text-ink-2">
        <span>Each request is one budget decision at an evidence cutoff. Requests for the same campaign can overlap.</span>
        <Button size="sm" onClick={exportCsv} disabled={!rows.length}><Download />Export CSV</Button>
      </div>
      {rows.length === 0 ? <EmptyState title="No decision request matches these filters">Clear a filter or widen the date range.</EmptyState> : (
        <Table>
          <thead><tr>
            <SortTh label="Request" k="case_id" sort={sort} onSort={setSort} /><Th>Campaign</Th>
            <SortTh label="Cutoff" k="as_of" sort={sort} onSort={setSort} />
            <SortTh label="Available" k="budget_usd" sort={sort} onSort={setSort} align="right" />
            <SortTh label="Recommended" k="allocated_usd" sort={sort} onSort={setSort} align="right" />
            <SortTh label="Unallocated" k="unallocated_usd" sort={sort} onSort={setSort} align="right" />
            <Th>Status</Th><Th><span className="sr-only">Actions</span></Th>
          </tr></thead>
          <tbody>{pageRows.map((r) => (
            <tr key={r.case_id}>
              <Td className="font-mono text-xs">{r.case_id}</Td>
              <Td>{brand(r.campaign_id)}<div className="max-w-[clamp(12rem,calc(100vw-70rem),28rem)] truncate text-xs text-ink-3" title={r.question}>{r.question}</div></Td>
              <Td className="whitespace-nowrap text-ink-2">{shortDate(r.as_of)}</Td>
              <Td className="text-right tabular">{money(r.budget_usd)}</Td>
              <Td className="text-right tabular">{money(r.allocated_usd)}</Td>
              <Td className={cn("text-right tabular", r.unallocated_usd > 0 && "text-ink-2")}>{money(r.unallocated_usd)}</Td>
              <Td>{r.needs_review ? <Status state="human_review" /> : !r.allocations.length ? <Status state="unfunded" /> : <Status state={r.validation} />}</Td>
              <Td className="whitespace-nowrap text-right text-xs">
                <Link to={`/audit/${r.case_id}`} className="font-medium text-accent hover:underline">Audit</Link>
                <span className="px-1.5 text-ink-3">·</span>
                <Link to={`/budget?case=${r.case_id}`} className="font-medium text-accent hover:underline">Optimize</Link>
              </Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
      <Pagination page={f.page} pageSize={PAGE} total={rows.length} onPage={f.setPage} />
    </>
  );
}

export default function Campaigns() {
  const camps = useCampaigns();
  const cases = useCases();
  const [sp, setSp] = useSearchParams();
  const view = sp.get("view") === "requests" ? "requests" : "campaigns";
  return (
    <>
      <PageHeader title="Campaigns" description="Every campaign and each budget decision requested for it."
        guide={{
          what: "One row per campaign: its goal, how much budget it asked for and how much the engine recommends, and below, every decision request.",
          why: "A campaign can ask several times as its results come in. The latest request reflects the newest evidence; earlier ones show how the plan changed.",
          next: "Filter for requests that need review or fund nothing, then open one to see its markets, ads and the reasons behind the plan.",
        }} />
      <Panel>
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <Segmented label="View" value={view} onChange={(v) => setSp(v === "requests" ? { view: v } : {}, { replace: true })}
            options={[{ value: "campaigns", label: `Campaigns${camps.data ? ` (${camps.data.total})` : ""}` },
              { value: "requests", label: `Decision requests${cases.data ? ` (${cases.data.total})` : ""}` }]} />
        </div>
        <QueryView query={camps}>{(c) => {
          const objectives = [...new Set(c.items.map((x) => x.objective))].sort();
          return view === "campaigns" ? <CampaignTable items={c.items} objectives={objectives} />
            : <QueryView query={cases}>{(cs) => <RequestTable items={[...cs.items].sort((a, b) => byId(a.case_id, b.case_id))} campaigns={c.items} objectives={objectives} />}</QueryView>;
        }}</QueryView>
      </Panel>
    </>
  );
}

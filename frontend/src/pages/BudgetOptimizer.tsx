import { Download, Play, RotateCcw, Save } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CompareBars } from "@/charts/charts";
import { EmptyState, ErrorState, Loading, QueryView } from "@/components/feedback";
import { KV, MetricStrip, Mono, PageHeader, SectionLabel } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { Definition } from "@/components/ui/tooltip";
import type { CaseDetail, CaseRow, PlanPair, Scenario, Simulation, SimulationInput } from "@/lib/api";
import { byId, cn, download, money, num, pct, shortDate, shortTime, toCsv } from "@/lib/format";
import { useCampaigns, useCaseDetail, useCases, useReadOnly, useSaveScenario, useScenarios, useSimulate } from "@/lib/queries";
import { budgetError, limitError, ruleLimit, scenarioBody } from "@/lib/scenario";

const BINDING: Record<string, string> = {
  budget: "Budget used up", scope_cap: "Market cap reached", ad_limit: "Ad spending limit reached",
  booking: "Signed booking terms", remaining_capacity: "Remaining capacity reached",
};

const pairKey = (p: { ad: string; scope: string }) => `${p.ad}|${p.scope}`;

function reasonText(p: PlanPair) {
  if (p.allocation_usd > 0) return p.binding ? BINDING[p.binding] ?? p.binding.replace(/_/g, " ") : "Funded";
  if (!p.fundable) return p.meets_limit === false ? "Fails the guardrail" : "Results not settled at the cutoff";
  if (p.step.includes("excluded")) return "Taken off offer in this scenario";
  if (p.step.includes("compliance") || p.step.includes("hold")) return "Compliance hold";
  return "Fundable, but the budget went to cheaper placements";
}

type Inputs = { budget: string; limit: string; offered: Set<string> };

/** A numbered step of the what-if workflow. */
function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="grid size-5 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">{n}</span>
      <span><span className="sr-only">Step {n}: </span>{children}</span>
    </span>
  );
}

function Workspace({ caseRow, detail, brand }: { caseRow: CaseRow; detail: CaseDetail; brand: string }) {
  const sim = useSimulate();
  const save = useSaveScenario();
  const readOnly = useReadOnly();
  const saved = useScenarios(caseRow.case_id);
  const limitMax = useMemo(() => ruleLimit(detail.secondary_rule), [detail.secondary_rule]);
  const allPairs = detail.pairs_eligible;
  const initial = (): Inputs => ({ budget: String(caseRow.budget_usd), limit: Number.isNaN(limitMax) ? "" : String(limitMax), offered: new Set(allPairs.map(pairKey)) });
  const [inp, setInp] = useState<Inputs>(initial);
  const [result, setResult] = useState<Simulation | null>(null);
  const [view, setView] = useState<"chart" | "table">("chart");
  const [name, setName] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const body = (): SimulationInput => scenarioBody(caseRow.case_id, { budget: caseRow.budget_usd, limit: limitMax }, inp,
    allPairs.filter((p) => !inp.offered.has(pairKey(p))).map((p) => [p.ad, p.scope] as [string, string]));

  // The original recommendation, through the same endpoint: a run with no overrides.
  useEffect(() => { sim.mutate({ case_id: caseRow.case_id }, { onSuccess: setResult }); }, [caseRow.case_id]);

  const budgetErr = budgetError(inp.budget);
  const limitErr = limitError(inp.limit, limitMax);
  const run = () => { if (!budgetErr && !limitErr) sim.mutate(body(), { onSuccess: setResult }); };
  const reset = () => { setInp(initial()); setName(""); sim.mutate({ case_id: caseRow.case_id }, { onSuccess: setResult }); };
  const isModified = result && Object.keys(result.overrides).length > 0;

  const rows = useMemo(() => {
    if (!result) return [];
    const base = new Map(result.baseline_detail.pairs.map((p) => [pairKey(p), p]));
    return result.scenario_detail.pairs.map((s) => ({ s, b: base.get(pairKey(s)) }))
      .sort((x, y) => (y.s.allocation_usd + (y.b?.allocation_usd ?? 0)) - (x.s.allocation_usd + (x.b?.allocation_usd ?? 0)));
  }, [result]);
  const funded = rows.filter(({ s, b }) => s.allocation_usd > 0 || (b?.allocation_usd ?? 0) > 0);

  const exportCsv = () => result && download(`campaigniq-${caseRow.case_id}-scenario.csv`, toCsv(rows.map(({ s, b }) => ({
    ad: s.ad, scope: s.scope, original_usd: b?.allocation_usd ?? 0, scenario_usd: s.allocation_usd,
    change_usd: s.allocation_usd - (b?.allocation_usd ?? 0), projected_outcomes_expected: s.projected?.expected,
    projected_outcomes_low: s.projected?.pessimistic, projected_outcomes_high: s.projected?.optimistic,
    scope_cap_usd: s.scope_cap_usd, ad_limit_usd: s.ad_limit_usd, binding_constraint: s.binding, engine_step: s.step,
  })), ["ad", "scope", "original_usd", "scenario_usd", "change_usd", "projected_outcomes_expected", "projected_outcomes_low",
    "projected_outcomes_high", "scope_cap_usd", "ad_limit_usd", "binding_constraint", "engine_step"]));

  const scen = result?.scenario, sd = result?.scenario_detail, bd = result?.baseline_detail;
  const allocated = (v: { budget_usd: number; unallocated_budget_usd: number }) => v.budget_usd - v.unallocated_budget_usd;
  const comparing = (saved.data?.items ?? []).filter((s) => compareIds.includes(s.id));

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* ------------------------------------------------------------ configuration */}
      <div className="space-y-4">
        <Panel>
          <PanelHeader title={<Step n={2}>Change the inputs</Step>} description="Try a different budget, a stricter guardrail or fewer placements, then run. Fixed rules (eligible markets, spending caps, ad limits, compliance blocks) always apply." />
          <PanelBody className="space-y-4">
            <Field label="Budget (USD)" htmlFor="budget" error={budgetErr} hint={`Original: ${money(caseRow.budget_usd)}`}>
              <Input id="budget" type="number" inputMode="decimal" min={1} max={1000000} step={10} value={inp.budget}
                aria-invalid={!!budgetErr} onChange={(e) => setInp({ ...inp, budget: e.target.value })} />
            </Field>
            <Field label={<span className="inline-flex items-center gap-1">Guardrail limit (%)<Definition term="guardrail limit">The client's secondary-metric limit: {detail.secondary_rule}. A scenario may only lower it.</Definition></span>}
              htmlFor="limit" error={limitErr} hint={`Brief: ${detail.secondary_rule}. Tighten only.`}>
              <Input id="limit" type="number" inputMode="decimal" min={0} max={limitMax} step={0.5} value={inp.limit}
                aria-invalid={!!limitErr} disabled={Number.isNaN(limitMax)} onChange={(e) => setInp({ ...inp, limit: e.target.value })} />
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-ink-2">Placements on offer</legend>
              {allPairs.length === 0 ? <p className="text-[13px] text-ink-3">This request has no eligible placement.</p> : (
                <ul className="divide-y divide-line rounded-md border border-line">{allPairs.map((p) => {
                  const k = pairKey(p);
                  return (
                    <li key={k}>
                      <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[13px] hover:bg-surface-2/60">
                        <Checkbox checked={inp.offered.has(k)} onChange={() => {
                          const o = new Set(inp.offered); if (o.has(k)) o.delete(k); else o.add(k); setInp({ ...inp, offered: o });
                        }} />
                        <Mono>{p.ad} · {p.scope}</Mono>
                        <span className={cn("ml-auto text-xs tabular", p.fundable ? "text-ink-2" : "text-ink-3")}>
                          {p.fundable ? `${money(p.primary.cost_per_outcome ?? null, true)} · ${num(p.secondary_pct, 1)}%` : "not fundable"}</span>
                      </label>
                    </li>
                  );
                })}</ul>
              )}
            </fieldset>
            <div className="flex gap-2">
              <Button variant="primary" onClick={run} disabled={sim.isPending || !!budgetErr || !!limitErr}><Play />Run simulation</Button>
              <Button onClick={reset} disabled={sim.isPending}><RotateCcw />Reset</Button>
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader title={<Step n={4}>Save it (optional)</Step>} description={readOnly ? "Saving is turned off in this read-only public demo. Simulations still work; nothing is stored." : "Stored with its inputs so you can compare it later. The engine recomputes the plan on save."} />
          <PanelBody className="space-y-2">
            <Field label="Name" htmlFor="scn-name" error={save.isError ? save.error.message : null}>
              <Input id="scn-name" maxLength={80} disabled={readOnly} placeholder="e.g. Budget +50%, tighter limit" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Button disabled={readOnly || !isModified || !name.trim() || save.isPending || !!budgetErr || !!limitErr}
              onClick={() => save.mutate({ ...body(), name: name.trim() }, { onSuccess: () => setName("") })}><Save />Save scenario</Button>
            {!isModified && !readOnly && <p className="text-xs text-ink-3">Run a simulation with at least one change to save it.</p>}
            {save.isSuccess && <p role="status" className="text-xs text-positive">Saved “{save.data.name}”.</p>}
          </PanelBody>
        </Panel>
      </div>

      {/* -------------------------------------------------------------- results */}
      <div className="min-w-0 space-y-4">
        {sim.isError && <ErrorState title="The simulation was refused" message={sim.error.message} />}
        {!result ? <Panel><Loading label="Planning with the engine" /></Panel> : scen && sd && bd && (
          <>
            <h2 className="text-[13px] font-semibold text-ink"><Step n={3}>Compare with the original</Step></h2>
            <MetricStrip metrics={[
              { label: "Recommended spend", kind: "recommended",
                value: <>{money(allocated(scen))}<span className="ml-1 text-sm font-normal text-ink-3">of {money(scen.budget_usd)}</span></>,
                detail: `original ${money(allocated(result.baseline))} of ${money(result.baseline.budget_usd)}`,
                definition: "The engine's allocations in this scenario. The budget is what you entered; the original is the request as asked." },
              { label: "Left unassigned", kind: "recommended", value: money(scen.unallocated_budget_usd),
                detail: `${pct(scen.budget_usd ? allocated(scen) / scen.budget_usd : null, 0)} planned · original ${money(result.baseline.unallocated_budget_usd)}`,
                definition: "Budget no eligible, guardrail-passing placement could take under the caps and limits (unallocated). It is held back, not lost." },
              { label: "Expected outcomes", kind: "estimated", value: sd.projected_total ? num(sd.projected_total.expected, 1) : "–",
                detail: sd.projected_total ? `likely range ${num(sd.projected_total.pessimistic, 1)}–${num(sd.projected_total.optimistic, 1)} (95%)` : "nothing funded",
                definition: sd.assumption ?? "Projection from observed outcomes per dollar. An estimate, not a promise." },
              { label: "Automatic checks", kind: "check", value: <Status state={result.validation.status} />,
                detail: result.validation.problems.length ? `${result.validation.problems.length} problems` : "the verifier passed this plan" },
            ]} />

            <Panel>
              <PanelHeader title="Original versus scenario allocation"
                description={result.changed ? "The scenario changes the plan." : isModified ? "These inputs leave the plan unchanged." : "Showing the original recommendation. Change an input and run a simulation."}
                actions={<>
                  <Segmented label="Allocation view" value={view} onChange={setView} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
                  <Button size="sm" onClick={exportCsv}><Download />Export CSV</Button>
                </>} />
              {view === "chart" ? (
                <PanelBody>
                  <div className="mb-2 flex gap-4 text-xs text-ink-2">
                    <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px] bg-[var(--series-2)]" />Original</span>
                    <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px] bg-[var(--series-1)]" />Scenario</span>
                  </div>
                  {funded.length ? <CompareBars aName="original" bName="scenario" rows={funded.map(({ s, b }) => ({ pair: `${s.ad} · ${s.scope}`, a: b?.allocation_usd ?? 0, b: s.allocation_usd }))} />
                    : <EmptyState title="Nothing funded in either plan">Neither plan funds a placement. The table view lists every placement and why.</EmptyState>}
                  {funded.length > 0 && funded.length < rows.length && <p className="mt-2 text-xs text-ink-3">
                    {rows.length - funded.length} placements funded in neither plan are listed in the table view with the reason.</p>}
                </PanelBody>
              ) : (
                <Table>
                  <thead><tr><Th>Ad · market</Th><Th className="text-right">Original</Th><Th className="text-right">Scenario</Th><Th className="text-right">Change</Th>
                    <Th className="text-right">Projected outcomes</Th><Th className="text-right">Market cap</Th><Th className="text-right">Ad limit</Th><Th>Why this amount</Th></tr></thead>
                  <tbody>{rows.map(({ s, b }) => {
                    const d = s.allocation_usd - (b?.allocation_usd ?? 0);
                    return (
                      <tr key={pairKey(s)}>
                        <Td className="font-mono text-xs">{s.ad} · {s.scope}</Td>
                        <Td className="text-right tabular text-ink-2">{money(b?.allocation_usd ?? 0)}</Td>
                        <Td className="text-right font-medium tabular">{money(s.allocation_usd)}</Td>
                        <Td className={cn("text-right tabular", d > 0 ? "text-positive" : d < 0 ? "text-negative" : "text-ink-3")}>{d === 0 ? "–" : `${d > 0 ? "+" : "−"}${money(Math.abs(d))}`}</Td>
                        <Td className="text-right tabular">{s.projected ? <>{num(s.projected.expected, 1)} <span className="text-xs text-ink-3">({num(s.projected.pessimistic, 1)}–{num(s.projected.optimistic, 1)})</span></> : "–"}</Td>
                        <Td className="text-right tabular text-ink-2">{typeof s.scope_cap_usd === "number" ? money(s.scope_cap_usd) : s.scope_cap_usd ?? "–"}</Td>
                        <Td className="text-right tabular text-ink-2">{money(s.ad_limit_usd)}</Td>
                        <Td className="text-xs" title={s.step}>{reasonText(s)}</Td>
                      </tr>
                    );
                  })}</tbody>
                </Table>
              )}
            </Panel>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel>
                <PanelHeader title="Uncertainty" description="Projections are estimates, not guarantees." />
                <PanelBody>
                  <KV items={[
                    ["Scenario outcomes", sd.projected_total ? `${num(sd.projected_total.expected, 1)} expected (95% range ${num(sd.projected_total.pessimistic, 1)}–${num(sd.projected_total.optimistic, 1)})` : "nothing funded"],
                    ["Original outcomes", bd.projected_total ? `${num(bd.projected_total.expected, 1)} expected (95% range ${num(bd.projected_total.pessimistic, 1)}–${num(bd.projected_total.optimistic, 1)})` : "nothing funded"],
                    ["Ranking", sd.ranking ? `${sd.ranking.status.replace(/_/g, " ")}${sd.ranking.reading ? `: ${sd.ranking.reading}` : ""}` : "–"],
                    ["Assumption", sd.assumption ?? "–"],
                    ["Booking mode", sd.booking_mode],
                  ]} />
                </PanelBody>
              </Panel>
              <Panel>
                <PanelHeader title="Engine rationale" description={result.note} />
                <PanelBody>
                  <p className="text-[13px] leading-relaxed">{result.scenario_rationale}</p>
                  {sd.held_note.map((n) => <p key={n} className="mt-2 text-xs text-warning">{n}</p>)}
                </PanelBody>
              </Panel>
            </div>
          </>
        )}

        <Panel>
          <PanelHeader title="Saved scenarios" description="Select up to three to compare with the original plan." />
          <QueryView query={saved}>{(s) => s.items.length === 0
            ? <EmptyState title="No saved scenarios for this request">Run a simulation with a change, name it, and save it to compare later.</EmptyState>
            : <SavedScenarios items={s.items} selected={compareIds} onToggle={(id) => setCompareIds((c) => c.includes(id) ? c.filter((x) => x !== id) : c.length < 3 ? [...c, id] : c)}
              comparing={comparing} result={result} brand={brand} />}</QueryView>
        </Panel>
      </div>
    </div>
  );
}

function SavedScenarios({ items, selected, onToggle, comparing, result, brand }:
  { items: Scenario[]; selected: string[]; onToggle: (id: string) => void; comparing: Scenario[]; result: Simulation | null; brand: string }) {
  const pairs = [...new Set([...(result?.baseline.allocations ?? []), ...comparing.flatMap((c) => c.result.scenario.allocations)].map((a) => `${a[0]} · ${a[1]}`))].sort();
  const amount = (allocs: [string, string, number][], pair: string) => allocs.find((a) => `${a[0]} · ${a[1]}` === pair)?.[2] ?? 0;
  return (
    <>
      <Table>
        <thead><tr><Th className="w-8"><span className="sr-only">Compare</span></Th><Th>Name</Th><Th>Saved</Th><Th>Inputs</Th><Th className="text-right">Recommended</Th><Th className="text-right">Projected</Th></tr></thead>
        <tbody>{items.map((s) => (
          <tr key={s.id}>
            <Td><Checkbox aria-label={`Compare ${s.name}`} checked={selected.includes(s.id)} onChange={() => onToggle(s.id)} disabled={!selected.includes(s.id) && selected.length >= 3} /></Td>
            <Td className="font-medium">{s.name}</Td>
            <Td className="whitespace-nowrap text-xs text-ink-2">{shortTime(s.created_at)}</Td>
            <Td className="text-xs text-ink-2">{[s.inputs.budget_usd != null && `budget ${money(s.inputs.budget_usd)}`, s.inputs.secondary_limit_pct != null && `limit ${s.inputs.secondary_limit_pct}%`,
              s.inputs.exclude_pairs.length > 0 && `${s.inputs.exclude_pairs.length} placement${s.inputs.exclude_pairs.length > 1 ? "s" : ""} off`].filter(Boolean).join(", ") || "no change"}</Td>
            <Td className="text-right tabular">{money(s.result.scenario.budget_usd - s.result.scenario.unallocated_budget_usd)}</Td>
            <Td className="text-right tabular">{s.result.scenario_detail.projected_total ? num(s.result.scenario_detail.projected_total.expected, 1) : "–"}</Td>
          </tr>
        ))}</tbody>
      </Table>
      {comparing.length > 0 && result && (
        <div className="border-t border-line p-4">
          <SectionLabel>Comparison · {brand} · {result.case_id}</SectionLabel>
          <Table>
            <thead><tr><Th>Placement</Th><Th className="text-right">Original</Th>{comparing.map((c) => <Th key={c.id} className="text-right">{c.name}</Th>)}</tr></thead>
            <tbody>
              {pairs.map((p) => (
                <tr key={p}><Td className="font-mono text-xs">{p}</Td><Td className="text-right tabular">{money(amount(result.baseline.allocations, p))}</Td>
                  {comparing.map((c) => <Td key={c.id} className="text-right tabular">{money(amount(c.result.scenario.allocations, p))}</Td>)}</tr>))}
              <tr><Td className="text-ink-2">Unallocated</Td><Td className="text-right tabular text-ink-2">{money(result.baseline.unallocated_budget_usd)}</Td>
                {comparing.map((c) => <Td key={c.id} className="text-right tabular text-ink-2">{money(c.result.scenario.unallocated_budget_usd)}</Td>)}</tr>
              <tr><Td className="text-ink-2">Projected outcomes</Td><Td className="text-right tabular">{num(result.baseline_detail.projected_total?.expected, 1)}</Td>
                {comparing.map((c) => <Td key={c.id} className="text-right tabular">{num(c.result.scenario_detail.projected_total?.expected, 1)}</Td>)}</tr>
            </tbody>
          </Table>
        </div>
      )}
    </>
  );
}

export default function BudgetOptimizer() {
  const cases = useCases();
  const camps = useCampaigns();
  const [sp, setSp] = useSearchParams();
  const list = useMemo(() => [...(cases.data?.items ?? [])].sort((a, b) => byId(a.case_id, b.case_id)), [cases.data]);
  const caseId = sp.get("case") ?? list[0]?.case_id;
  const detail = useCaseDetail(caseId);
  const row = list.find((c) => c.case_id === caseId);
  const brand = (id: string) => camps.data?.items.find((c) => c.campaign_id === id)?.brand ?? id;

  return (
    <>
      <PageHeader title="Budget Optimizer"
        description="Ask “what if?”: re-plan one decision request with a different budget, a stricter guardrail or fewer placements. Nothing is booked and the original recommendation never changes."
        guide={{
          what: "The original recommendation for one request next to a scenario you set up, placement by placement.",
          why: "It shows what more or less money would buy, and which rule (budget, market cap, ad limit) stops the plan from going further.",
          next: "Pick a request, change one input at a time, run it, and compare the two plans.",
        }} />
      {list.length > 0 && caseId && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-semibold text-ink"><Step n={1}>Choose a decision request</Step></span>
          <Select label="Decision request" value={caseId} onChange={(v) => setSp({ case: v })} className="w-72"
            options={list.map((c) => ({ value: c.case_id, label: `${c.case_id} · ${brand(c.campaign_id)}`, hint: money(c.budget_usd) }))} />
        </div>
      )}
      <QueryView query={cases} label="Loading decision requests">{() => !row ? (
        <EmptyState title="Decision request not found" action={<Button asChild><Link to="/budget">Open the first request</Link></Button>}>
          {caseId ? `There is no request ${caseId} in this dataset.` : "The dataset has no decision requests."}
        </EmptyState>
      ) : (
        <QueryView query={detail} label="Loading the request">{(d) => (
          <>
            <Panel className="mb-4">
              <PanelBody className="grid gap-x-6 gap-y-2 py-3 xl:grid-cols-[minmax(0,1fr)_auto]">
                <p className="text-[13px] text-ink">{d.question}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2">
                  <span>Cutoff <span className="text-ink">{shortDate(d.as_of)}</span></span>
                  <span>Deadline <span className="text-ink">{shortDate(d.decision_deadline)}</span></span>
                  <span>Guardrail <span className="font-mono text-ink">{d.secondary_rule}</span></span>
                  <Link to={`/audit/${d.case_id}`} className="font-medium text-accent hover:underline">Audit trail</Link>
                </div>
              </PanelBody>
            </Panel>
            <Workspace key={d.case_id} caseRow={row} detail={d} brand={brand(row.campaign_id)} />
          </>
        )}</QueryView>
      )}</QueryView>
    </>
  );
}

import { Info, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ScenarioBars } from "@/charts/charts";
import { ChartCard, KV, LegendItem, LoadState, PageHeader, StateBadge } from "@/components/common";
import {
  Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select, Table, Td, Th,
} from "@/components/ui/primitives";
import { api, type Simulation, useApi } from "@/lib/api";
import { caseNo, money, num, OBJECTIVE_LABEL } from "@/lib/format";

type Unc = {
  funded?: { ad_variant_id: string; scope_id: string; allocation_usd: number; projected_outcomes?: { expected: number; pessimistic: number; optimistic: number } }[];
  projected_outcomes_total?: { expected: number; pessimistic: number; optimistic: number };
  ranking?: { status: string; reading?: string };
  assumption?: string;
};

export default function BudgetStudio() {
  const [params, setParams] = useSearchParams();
  const cases = useApi(api.cases, []);
  const caseId = params.get("case") ?? "case_01";
  const ev = useApi(() => api.evidence(caseId), [caseId]);
  const [budget, setBudget] = useState("");
  const [limit, setLimit] = useState("");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [sim, setSim] = useState<Simulation | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!ev.data) return;
    setBudget(String(ev.data.budget_usd));
    setLimit(ev.data.secondary_rule.match(/([\d.]+)%/)?.[1] ?? "");
    setExcluded(new Set()); setSim(null); setErr(null);
  }, [ev.data]);

  const pairs = useMemo(() => (ev.data?.evidence.pairs_eligible ?? []).filter((p) => p.fundable)
    .map((p) => ({ ad: String(p.ad), scope: String(p.scope), primary: p.primary as Record<string, number | null>, sec: p.secondary_pct as number | null, outcomes: p.outcomes as number | null })), [ev.data]);

  async function run() {
    if (!ev.data) return;
    const b = Number(budget), l = Number(limit);
    if (!(b > 0) || !(l >= 0 && l <= 100)) { setErr("Enter a budget above $0 and a guardrail limit between 0 and 100%."); return; }
    setBusy(true); setErr(null);
    try {
      const baseLimit = Number(ev.data.secondary_rule.match(/([\d.]+)%/)?.[1]);
      setSim(await api.simulate({ case_id: caseId,
        ...(b !== ev.data.budget_usd ? { budget_usd: b } : {}),
        ...(l !== baseLimit ? { secondary_limit_pct: l } : {}),
        exclude_pairs: [...excluded].map((k) => k.split("|") as [string, string]) }));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  const bars = useMemo(() => {
    if (!sim) return [];
    const key = (a: [string, string, number]) => `${a[0]} · ${a[1]}`;
    const m = new Map<string, { pair: string; baseline: number; scenario: number }>();
    for (const a of sim.baseline.allocations) m.set(key(a), { pair: key(a), baseline: a[2], scenario: 0 });
    for (const a of sim.scenario.allocations) m.set(key(a), { ...(m.get(key(a)) ?? { pair: key(a), baseline: 0, scenario: 0 }), scenario: a[2] });
    return [...m.values()];
  }, [sim]);

  const unc = ev.data?.uncertainty as Unc | undefined;
  const metricName = ev.data?.objective ?? "";

  return (
    <>
      <PageHeader title="Budget Optimization Studio"
        description="Change the budget, the guardrail limit or the placements on offer and see how the engine would re-plan. Scenarios are never saved or booked." />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="case">Decision request</Label>
          <Select id="case" value={caseId} onChange={(e) => setParams({ case: e.target.value })}>
            {[...(cases.data?.items ?? [])].sort((a, b) => caseNo(a.case_id) - caseNo(b.case_id)).map((c) => (
              <option key={c.case_id} value={c.case_id}>{c.case_id} · {money(c.budget_usd)}</option>))}
          </Select>
        </div>
      </div>
      <LoadState loading={ev.loading} error={ev.error} onRetry={ev.reload}>
        {ev.data && (
          <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
            <div className="space-y-6">
              <Card>
                <CardHeader><div><CardTitle>Current plan</CardTitle><CardDescription>{OBJECTIVE_LABEL[ev.data.objective]}; guardrail <span className="font-mono">{ev.data.secondary_rule}</span></CardDescription></div></CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-ink-2">{ev.data.question}</p>
                  <ul className="space-y-1">{ev.data.output.allocations.map((a) => (
                    <li key={a.ad_variant_id + a.scope.scope_id} className="flex justify-between gap-2">
                      <span><span className="font-mono text-xs">{a.ad_variant_id}</span> in <span className="font-mono text-xs">{a.scope.scope_id}</span></span>
                      <span className="tabular font-medium">{money(a.allocation_usd)}</span></li>))}
                    <li className="flex justify-between gap-2 border-t border-line pt-1 text-ink-2"><span>Held back</span><span className="tabular">{money(Number(ev.data.output.unallocated_budget_usd))}</span></li>
                  </ul>
                  {unc?.projected_outcomes_total && (
                    <div className="rounded-md bg-surface-2 p-3 text-xs">
                      <div className="font-medium text-ink">Projected outcomes from this plan</div>
                      <div className="mt-1 text-ink-2">Expected <span className="tabular font-medium text-ink">{num(unc.projected_outcomes_total.expected, 1)}</span>,
                        95% range <span className="tabular">{num(unc.projected_outcomes_total.pessimistic, 1)}–{num(unc.projected_outcomes_total.optimistic, 1)}</span>.
                        {unc.ranking?.reading && <> Ranking: {unc.ranking.reading}.</>}</div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><div><CardTitle>What-if inputs</CardTitle><CardDescription>Only eligible placements that pass the rules can be offered.</CardDescription></div></CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1"><Label htmlFor="budget">Budget (USD)</Label>
                      <Input id="budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
                    <div className="flex flex-col gap-1"><Label htmlFor="limit">Guardrail limit (%)</Label>
                      <Input id="limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></div>
                  </div>
                  <fieldset>
                    <legend className="text-xs font-medium text-ink-2">Placements on offer</legend>
                    <div className="mt-2 space-y-1.5">
                      {pairs.length === 0 && <p className="text-xs text-ink-2">No fundable placements in this request.</p>}
                      {pairs.map((p) => {
                        const k = `${p.ad}|${p.scope}`;
                        return (
                          <label key={k} className="flex items-center justify-between gap-2 rounded-md border border-line px-2.5 py-1.5 text-xs">
                            <span className="flex items-center gap-2">
                              <input type="checkbox" checked={!excluded.has(k)} onChange={(e) => {
                                const n = new Set(excluded); if (e.target.checked) n.delete(k); else n.add(k); setExcluded(n); }} />
                              <span className="font-mono">{p.ad}</span> in <span className="font-mono">{p.scope}</span>
                            </span>
                            <span className="tabular text-ink-2">{metricName === "cost_per_outcome" ? money(p.primary[metricName], true) : num(p.primary[metricName], 2)} · {p.sec == null ? "–" : `${p.sec}%`}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  {err && <p role="alert" className="text-sm text-critical">{err}</p>}
                  <div className="flex gap-2">
                    <Button onClick={run} disabled={busy}><Play aria-hidden />{busy ? "Planning…" : "Run what-if"}</Button>
                    <Button variant="outline" onClick={() => { setBudget(String(ev.data!.budget_usd)); setLimit(ev.data!.secondary_rule.match(/([\d.]+)%/)?.[1] ?? ""); setExcluded(new Set()); setSim(null); }}>
                      <RotateCcw aria-hidden />Reset</Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              {!sim ? (
                <Card className="flex items-start gap-3 p-6 text-sm text-ink-2">
                  <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                  Adjust the inputs and run a what-if. The engine re-plans this request with exactly the same rules it used for the current plan.
                </Card>
              ) : (
                <>
                  <ChartCard title="Allocation per placement" description={sim.changed ? "The what-if plan differs from the current plan." : "The what-if plan is the same as the current plan."}
                    legend={<div className="flex gap-4"><LegendItem color="var(--series-1)" label="Current plan" /><LegendItem color="var(--series-2)" label="What-if plan" /></div>}
                    chart={bars.length ? <ScenarioBars rows={bars} /> : <p className="text-sm text-ink-2">Neither plan funds any placement.</p>}
                    table={<Table><thead><tr><Th>Placement</Th><Th className="text-right">Current</Th><Th className="text-right">What-if</Th><Th className="text-right">Change</Th></tr></thead>
                      <tbody>{bars.map((r) => <tr key={r.pair}><Td className="font-mono text-xs">{r.pair}</Td><Td className="text-right tabular">{money(r.baseline)}</Td>
                        <Td className="text-right tabular">{money(r.scenario)}</Td><Td className="text-right tabular">{r.scenario - r.baseline > 0 ? "+" : ""}{money(r.scenario - r.baseline)}</Td></tr>)}</tbody></Table>} />
                  <Card>
                    <CardHeader><div><CardTitle>What-if summary</CardTitle></div><StateBadge state={sim.validation.status} /></CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <KV items={[
                        ["Budget", <span className="tabular">{money(sim.baseline.budget_usd)} → {money(sim.scenario.budget_usd)}</span>],
                        ["Held back", <span className="tabular">{money(sim.baseline.unallocated_budget_usd)} → {money(sim.scenario.unallocated_budget_usd)}</span>],
                        ["Overrides", <span className="font-mono text-xs">{JSON.stringify(sim.overrides)}</span>],
                      ]} />
                      <p className="rounded-md bg-surface-2 p-3 text-ink">{sim.scenario_rationale}</p>
                      <p className="text-xs text-ink-2">{sim.note}</p>
                    </CardContent>
                  </Card>
                </>
              )}
            </div>
          </div>
        )}
      </LoadState>
    </>
  );
}

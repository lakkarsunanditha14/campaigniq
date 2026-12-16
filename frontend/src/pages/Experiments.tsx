import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { ForestPlot } from "@/charts/charts";
import { ChartCard, KV, LoadState, PageHeader, StateBadge } from "@/components/common";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Segmented, Table, Td, Th } from "@/components/ui/primitives";
import { api, type Experiment, useApi } from "@/lib/api";
import { money, num, pvalue } from "@/lib/format";

type V = "all" | "WINNER" | "INCONCLUSIVE" | "PENDING" | "CONFOUNDED";

function Interpretation({ e }: { e: Experiment }) {
  const it = e.statistics.interpretation;
  if (!it) return null;
  const rows: [string, string][] = [
    ["Observed leader", it.observed_leader ? `${it.observed_leader} (${it.observed_leader_basis})` : "none (no settled difference)"],
    ["Statistically significant", it.statistically_significant == null ? "not tested (counts not settled)" : it.statistically_significant ? "yes, at α = 0.05" : "no"],
    ["Significant winner", it.significant_winner ?? "none"],
    ["Causal conclusion", it.causal_conclusion],
    ["Funding", it.funding],
  ];
  return (
    <ol className="space-y-1.5 text-sm">
      {rows.map(([k, v], i) => (
        <li key={k} className="grid grid-cols-[1.25rem_9.5rem_1fr] gap-2">
          <span className="text-ink-3 tabular">{i + 1}.</span><span className="text-ink-2">{k}</span><span className="text-ink">{v}</span>
        </li>))}
    </ol>
  );
}

function ExperimentCard({ e }: { e: Experiment }) {
  const p = e.statistics.primary;
  const metric = e.objective;
  return (
    <Card id={e.comparison_id} className="scroll-mt-20">
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2"><span className="font-mono">{e.comparison_id}</span><StateBadge state={e.statistics.verdict} /></CardTitle>
          <CardDescription>Request <Link className="text-accent hover:underline" to={`/evidence/${e.case_id}`}>{e.case_id}</Link> · reported {e.reported_on} · guardrail <span className="font-mono">{e.secondary_rule}</span></CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-ink">{e.statistics.reason}</p>
        <Table>
          <thead><tr><Th>Arm</Th><Th>Ad</Th><Th className="text-right">Spend</Th><Th className="text-right">Outcomes</Th><Th className="text-right">{metric === "cost_per_outcome" ? "Cost per outcome" : "Primary metric"}</Th><Th className="text-right">Guardrail</Th><Th>Assignment</Th></tr></thead>
          <tbody>{e.arms.map((a) => (
            <tr key={a.arm_id}>
              <Td className="font-mono text-xs">{a.arm_id}</Td><Td className="font-mono text-xs">{a.ads.join(", ")}</Td>
              <Td className="text-right tabular">{money(a.spend_usd)}</Td>
              <Td className="text-right tabular">{a.outcomes ?? <span className="text-ink-2">{a.outcome_status}</span>}</Td>
              <Td className="text-right tabular">{metric === "cost_per_outcome" ? money(a.primary[metric], true) : num(a.primary[metric], 2)}</Td>
              <Td className="text-right tabular">{a.secondary_pct == null ? <span className="text-ink-2">{a.secondary_status}</span> : `${a.secondary_pct}%`}</Td>
              <Td className="max-w-80 text-xs text-ink-2">{a.assignment}</Td>
            </tr>))}</tbody>
        </Table>
        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-2">Statistics (recomputed by code)</h3>
            {p ? <KV items={[
              ["Test", p.test], ["p-value", <span className="tabular">{pvalue(p.p_value)}</span>],
              ["Rate ratio (arm 2 ÷ arm 1)", <span className="tabular">{p.rate_ratio ?? "–"}{p.ci95 ? ` (95% CI ${p.ci95[0]}–${p.ci95[1]})` : ""}</span>],
              ["Change in cost per outcome", <span className="tabular">{p.cost_per_outcome_change_pct == null ? "–" : `${p.cost_per_outcome_change_pct}%`}</span>],
              ["Power at observed effect", <span className="tabular">{p.power_at_observed_effect ?? "–"}</span>],
              ["Outcomes per arm for a 20% change", <span className="tabular">{p.outcomes_per_arm_for_20pct ?? "–"}</span>],
            ]} /> : <p className="text-sm text-ink-2">No test: the counts are not settled.</p>}
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-2">What the result does and does not mean</h3>
            <Interpretation e={e} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Experiments() {
  const { data, error, loading, reload } = useApi(api.experiments, []);
  const [v, setV] = useState<V>("all");
  const items = useMemo(() => (data?.items ?? []).filter((e) => v === "all" || e.statistics.verdict === v), [data, v]);
  const forest = items.filter((e) => e.statistics.primary?.ci95 && e.statistics.primary.rate_ratio)
    .map((e) => ({ id: e.comparison_id, label: `${e.comparison_id} (${e.statistics.verdict.toLowerCase()})`,
      ratio: e.statistics.primary!.rate_ratio!, lo: e.statistics.primary!.ci95![0], hi: e.statistics.primary!.ci95![1],
      note: e.statistics.reason ?? "" }));
  return (
    <>
      <PageHeader title="A/B Testing Intelligence"
        description="Exact tests on settled counts. The observed leader, statistical significance, the causal reading and the funding decision are reported separately." />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="space-y-6">
            <Segmented label="Verdict filter" value={v} onChange={setV} options={[
              { value: "all", label: `All (${data.total})` }, { value: "WINNER", label: "Winner" }, { value: "INCONCLUSIVE", label: "Inconclusive" },
              { value: "PENDING", label: "Pending" }, { value: "CONFOUNDED", label: "Confounded" }]} />
            <ChartCard title="Effect size with 95% confidence interval"
              description="Outcomes per dollar of the second arm relative to the first (log scale). An interval crossing 1.0 is not a significant difference. Click a row to jump to it."
              chart={forest.length ? <ForestPlot rows={forest} onSelect={(id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })} />
                : <p className="text-sm text-ink-2">No comparison in this filter has settled counts to test.</p>}
              table={<Table><thead><tr><Th>Comparison</Th><Th>Verdict</Th><Th className="text-right">Rate ratio</Th><Th className="text-right">95% CI</Th><Th className="text-right">p-value</Th></tr></thead>
                <tbody>{items.map((e) => <tr key={e.comparison_id}><Td className="font-mono text-xs">{e.comparison_id}</Td><Td><StateBadge state={e.statistics.verdict} /></Td>
                  <Td className="text-right tabular">{e.statistics.primary?.rate_ratio ?? "–"}</Td>
                  <Td className="text-right tabular">{e.statistics.primary?.ci95 ? `${e.statistics.primary.ci95[0]}–${e.statistics.primary.ci95[1]}` : "–"}</Td>
                  <Td className="text-right tabular">{pvalue(e.statistics.primary?.p_value)}</Td></tr>)}</tbody></Table>} />
            {items.map((e) => <ExperimentCard key={e.comparison_id} e={e} />)}
          </div>
        )}
      </LoadState>
    </>
  );
}

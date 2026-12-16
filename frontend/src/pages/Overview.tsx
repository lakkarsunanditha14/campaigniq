import { ArrowRight, CircleDollarSign, Layers, PiggyBank, ShieldAlert, Target } from "lucide-react";
import { Link } from "react-router-dom";
import { BudgetBars } from "@/charts/charts";
import { ChartCard, LegendItem, LoadState, PageHeader, StatTile, StateBadge } from "@/components/common";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Table, Td, Th } from "@/components/ui/primitives";
import { api, useApi } from "@/lib/api";
import { money, OBJECTIVE_LABEL, pct, shortTime } from "@/lib/format";

const VERDICT_ORDER = ["WINNER", "INCONCLUSIVE", "PENDING", "CONFOUNDED", "INSUFFICIENT_DATA"];
const STATE_ORDER = ["VERIFIED", "UNCERTAIN", "DISPROVED"];

export default function Overview() {
  const { data, error, loading, reload } = useApi(api.overview, []);
  const s = data?.summary;
  return (
    <>
      <PageHeader title="Executive Overview"
        description={data ? <>Plan from run <span className="font-mono">{data.run.id}</span>, computed {shortTime(data.run.created_at)}.
          Every amount, metric and verdict below comes from the decision engine.</> : "Portfolio budget decisions at a glance."} />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && s && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <StatTile icon={<CircleDollarSign aria-hidden className="size-4" />} label="Budget requested" value={money(s.budget_usd)}
                note={`${s.cases} decision requests`} />
              <StatTile icon={<Target aria-hidden className="size-4" />} label="Allocated" value={money(s.allocated_usd)}
                note={`${pct(s.allocated_share, 0)} of the budget`} />
              <StatTile icon={<PiggyBank aria-hidden className="size-4" />} label="Held back" value={money(s.unallocated_usd)}
                note="No eligible, limit-passing placement had room" />
              <StatTile icon={<Layers aria-hidden className="size-4" />} label="Funded placements" value={s.funded_pairs}
                note={`${s.unfunded_cases} request${s.unfunded_cases === 1 ? "" : "s"} funded nothing`} />
              <StatTile icon={<ShieldAlert aria-hidden className="size-4" />} label="Awaiting human review" value={data.review_queue}
                note={<Link to="/compliance" className="text-accent hover:underline">Open the compliance queue</Link>} />
            </div>

            <ChartCard title="Budget by campaign" description="Allocated versus held back; the label is the allocated share."
              legend={<div className="flex gap-4"><LegendItem color="var(--series-1)" label="Allocated" /><LegendItem color="var(--track)" label="Held back" /></div>}
              chart={<BudgetBars rows={data.campaigns.map((c) => ({ name: c.brand ?? c.campaign_id, allocated: c.allocated_usd, unallocated: c.unallocated_usd }))} />}
              table={
                <Table>
                  <thead><tr><Th>Campaign</Th><Th className="text-right">Budget</Th><Th className="text-right">Allocated</Th><Th className="text-right">Held back</Th><Th className="text-right">Share</Th></tr></thead>
                  <tbody>{data.campaigns.map((c) => (
                    <tr key={c.campaign_id}><Td>{c.brand}</Td><Td className="text-right tabular">{money(c.budget_usd)}</Td>
                      <Td className="text-right tabular">{money(c.allocated_usd)}</Td><Td className="text-right tabular">{money(c.unallocated_usd)}</Td>
                      <Td className="text-right tabular">{pct(c.budget_usd ? c.allocated_usd / c.budget_usd : null, 0)}</Td></tr>))}</tbody>
                </Table>} />

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader><div><CardTitle>A/B test verdicts</CardTitle>
                  <CardDescription>Exact tests at α = 0.05 with minimum sample sizes. A winner is never declared on the observed leader alone.</CardDescription></div>
                  <Link to="/experiments" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Details <ArrowRight aria-hidden className="size-3" /></Link></CardHeader>
                <CardContent className="flex flex-wrap gap-3">
                  {VERDICT_ORDER.filter((v) => s.test_verdicts[v]).map((v) => (
                    <div key={v} className="flex items-center gap-2 rounded-md border border-line px-3 py-2">
                      <StateBadge state={v} /><span className="text-lg font-semibold">{s.test_verdicts[v]}</span></div>))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><div><CardTitle>Compliance checks on model reviews</CardTitle>
                  <CardDescription>Each claimed violation is checked against records the reviewer did not write.</CardDescription></div>
                  <Link to="/compliance" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Details <ArrowRight aria-hidden className="size-3" /></Link></CardHeader>
                <CardContent className="flex flex-wrap gap-3">
                  {STATE_ORDER.filter((v) => s.compliance_states[v]).map((v) => (
                    <div key={v} className="flex items-center gap-2 rounded-md border border-line px-3 py-2">
                      <StateBadge state={v} /><span className="text-lg font-semibold">{s.compliance_states[v]}</span></div>))}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><div><CardTitle>Campaigns</CardTitle><CardDescription>Objective and guardrail as set in each request.</CardDescription></div></CardHeader>
              <CardContent>
                <Table>
                  <thead><tr><Th>Campaign</Th><Th>Objective</Th><Th>Guardrail</Th><Th className="text-right">Requests</Th><Th className="text-right">Allocated</Th><Th /></tr></thead>
                  <tbody>{data.campaigns.map((c) => (
                    <tr key={c.campaign_id}>
                      <Td><div className="font-medium">{c.brand}</div><div className="text-xs text-ink-2">{c.title.split("·")[1]?.trim()}</div></Td>
                      <Td>{OBJECTIVE_LABEL[c.objective] ?? c.objective}</Td>
                      <Td className="font-mono text-xs">{c.secondary_rule}</Td>
                      <Td className="text-right tabular">{c.cases}</Td>
                      <Td className="text-right tabular">{money(c.allocated_usd)} <span className="text-ink-2">of {money(c.budget_usd)}</span></Td>
                      <Td className="text-right"><Link className="text-sm font-medium text-accent hover:underline" to={`/campaigns/${c.campaign_id}`}>Open</Link></Td>
                    </tr>))}</tbody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </LoadState>
    </>
  );
}

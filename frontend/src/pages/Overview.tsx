import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AllocationBars, DistributionBar } from "@/charts/charts";
import { QueryView } from "@/components/feedback";
import { MetricStrip, PageHeader } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import type { Overview as O } from "@/lib/api";
import { money, pct, shortDate, shortTime } from "@/lib/format";
import { useOverview } from "@/lib/queries";

const VERDICTS = [
  { key: "WINNER", label: "Winner", color: "var(--positive)" },
  { key: "INCONCLUSIVE", label: "Inconclusive", color: "var(--series-2)" },
  { key: "PENDING", label: "Pending", color: "var(--warning)" },
  { key: "CONFOUNDED", label: "Confounded", color: "var(--negative)" },
];
const STATES = [
  { key: "VERIFIED", label: "Supported", color: "var(--positive)" },
  { key: "UNCERTAIN", label: "Uncertain", color: "var(--warning)" },
  { key: "DISPROVED", label: "Contradicted", color: "var(--negative)" },
];

type Basis = "latest" | "all";

function Body({ data }: { data: O }) {
  const [basis, setBasis] = useState<Basis>("latest");
  const [campaign, setCampaign] = useState("all");
  const camps = data.campaigns.filter((c) => campaign === "all" || c.campaign_id === campaign);
  const recent = useMemo(() => data.recent.filter((r) => campaign === "all" || r.campaign_id === campaign), [data.recent, campaign]);
  const brand = (id: string) => data.campaigns.find((c) => c.campaign_id === id)?.brand ?? id;
  const lr = data.latest_requests;

  return (
    <>
      <PageHeader title="Overview"
        description={<>Run <span className="font-mono">{data.run.id}</span>, computed {shortTime(data.run.created_at)} from {data.decision_requests} decision requests.
          Recommended amounts are plans, not spend.</>}
        actions={<Button asChild variant="primary"><Link to="/budget">Open Budget Optimizer</Link></Button>} />

      <MetricStrip metrics={[
        { label: "Campaigns", value: data.unique_campaigns, detail: `${data.decision_requests} decision requests`,
          definition: "Distinct campaign ids across all decision requests in the dataset." },
        { label: "Recommended spend", value: money(lr.allocated_usd), detail: `of ${money(lr.budget_usd)} available`,
          definition: "Sum of the engine's allocations for the latest decision request of each campaign. Requests overlap, so earlier requests are not added again." },
        { label: "Unallocated", value: money(lr.unallocated_usd), detail: "latest request per campaign",
          definition: "Budget the engine held back because no eligible, guardrail-passing placement had room (latest request per campaign)." },
        { label: "Budget utilization", value: pct(lr.utilization, 0), detail: `all requests: ${pct(data.all_requests.allocated_share, 0)}`,
          definition: "Recommended ÷ available, for the latest request per campaign. The figure after it uses every request." },
        { label: "Awaiting review", value: data.compliance.awaiting_review, tone: data.compliance.awaiting_review ? "warning" : undefined,
          detail: `compliance claims · ${data.compliance.blocking_funding} block${data.compliance.blocking_funding === 1 ? "" : "s"} in force overall`,
          definition: "Claims a model review made that the records neither support nor contradict. Each holds its ad unfunded until a reviewer decides." },
        { label: "Validated decisions", value: `${data.validation.passed ?? 0}/${data.decision_requests}`,
          tone: (data.validation.passed ?? 0) < data.decision_requests ? "warning" : undefined,
          detail: (data.validation.repaired ?? 0) ? `${data.validation.repaired} rebuilt from code` : "every row passed the verifier",
          definition: "Rows that passed the engine's verifier unchanged. Rows whose model review was rejected are rebuilt from code only." },
      ]} />

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <PanelHeader title="Recommended and unallocated budget by campaign"
            description={basis === "latest" ? "Latest decision request per campaign." : "Sum over all decision requests. Requests overlap; this is not unique spend."}
            actions={<>
              <Select label="Campaign" value={campaign} onChange={setCampaign} className="w-44"
                options={[{ value: "all", label: "All campaigns" }, ...data.campaigns.map((c) => ({ value: c.campaign_id, label: c.brand ?? c.campaign_id }))]} />
              <Segmented label="Budget basis" value={basis} onChange={setBasis}
                options={[{ value: "latest", label: "Latest request" }, { value: "all", label: "All requests" }]} />
            </>} />
          <PanelBody>
            <div className="mb-3 flex gap-4 text-xs text-ink-2">
              <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px] bg-[var(--series-1)]" />Recommended</span>
              <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px] bg-[var(--track)]" />Unallocated</span>
              <span className="ml-auto text-ink-3">Label: share recommended</span>
            </div>
            <AllocationBars label="Recommended and unallocated budget by campaign" rows={camps.map((c) => ({
              name: c.brand ?? c.campaign_id,
              allocated: basis === "latest" ? c.latest.allocated_usd : c.allocated_usd,
              unallocated: basis === "latest" ? c.latest.unallocated_usd : c.unallocated_usd }))} />
            <Table className="mt-3">
              <thead><tr><Th>Campaign</Th><Th className="text-right">Requests</Th><Th className="text-right">Available</Th><Th className="text-right">Recommended</Th><Th className="text-right">Unallocated</Th></tr></thead>
              <tbody>{camps.map((c) => {
                const b = basis === "latest" ? c.latest : c;
                return (
                  <tr key={c.campaign_id}>
                    <Td><Link className="font-medium hover:text-accent" to={`/campaigns/${c.campaign_id}`}>{c.brand ?? c.campaign_id}</Link></Td>
                    <Td className="text-right tabular">{basis === "latest" ? <span className="font-mono text-xs text-ink-2">{c.latest_case_id}</span> : c.cases}</Td>
                    <Td className="text-right tabular">{money(b.budget_usd)}</Td>
                    <Td className="text-right tabular">{money(b.allocated_usd)}</Td>
                    <Td className="text-right tabular">{money(b.unallocated_usd)}</Td>
                  </tr>
                );
              })}</tbody>
            </Table>
          </PanelBody>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel>
            <PanelHeader title="Experiment results" description={`${data.experiments.unique} completed A/B comparisons, exact tests at α = 0.05.`}
              actions={<Link to="/experiments" className="text-xs font-medium text-accent hover:underline">Details</Link>} />
            <PanelBody><DistributionBar label="Experiment verdicts" parts={VERDICTS.map((v) => ({ ...v, value: data.experiments.verdicts[v.key] ?? 0 }))} /></PanelBody>
          </Panel>
          <Panel>
            <PanelHeader title="Compliance claims" description={`${data.compliance.blocks} claims from model reviews, checked against the records.`}
              actions={<Link to="/compliance" className="text-xs font-medium text-accent hover:underline">Review queue</Link>} />
            <PanelBody><DistributionBar label="Compliance claim states" parts={STATES.map((v) => ({ ...v, value: data.compliance.states[v.key] ?? 0 }))} /></PanelBody>
          </Panel>
          <Panel className="flex-1">
            <PanelHeader title="Needs attention" />
            <ul className="divide-y divide-line">
              {data.attention.length === 0 && <li className="px-4 py-3 text-[13px] text-ink-2">No campaign needs attention: nothing is waiting for review and every latest request funds something.</li>}
              {data.attention.map((a) => (
                <li key={a.campaign_id} className="px-4 py-2.5">
                  <Link to={`/campaigns/${a.campaign_id}`} className="text-[13px] font-medium text-ink hover:text-accent">{a.brand ?? a.campaign_id}</Link>
                  <ul className="mt-0.5 text-xs text-ink-2">{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Panel className="mt-4">
        <PanelHeader title="Recent decision requests" description="Newest evidence cutoff first."
          actions={<Link to="/audit" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Decision audit<ArrowRight aria-hidden className="size-3" /></Link>} />
        <Table>
          <thead><tr><Th>Request</Th><Th>Campaign</Th><Th>Cutoff</Th><Th className="text-right">Available</Th><Th className="text-right">Recommended</Th><Th>Funded placements</Th><Th>Status</Th></tr></thead>
          <tbody>{recent.map((r) => (
            <tr key={r.case_id} className="hover:bg-surface-2/60">
              <Td><Link to={`/audit/${r.case_id}`} className="font-mono text-xs text-accent hover:underline">{r.case_id}</Link></Td>
              <Td>{brand(r.campaign_id)}</Td>
              <Td className="whitespace-nowrap text-ink-2">{shortDate(r.as_of)}</Td>
              <Td className="text-right tabular">{money(r.budget_usd)}</Td>
              <Td className="text-right tabular">{money(r.allocated_usd)}</Td>
              <Td className="font-mono text-xs text-ink-2">{r.allocations.length ? r.allocations.map((a) => `${a.ad}·${a.scope.replace("scope_", "s")}`).join(", ") : "none"}</Td>
              <Td>{r.needs_review ? <Status state="human_review" /> : <Status state={r.validation} />}</Td>
            </tr>
          ))}</tbody>
        </Table>
      </Panel>
    </>
  );
}

export default function Overview() {
  const q = useOverview();
  return <QueryView query={q} label="Loading the portfolio">{(d) => <Body data={d} />}</QueryView>;
}

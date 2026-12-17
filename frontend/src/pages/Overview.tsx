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
  { key: "WINNER", label: "Clear winner (WINNER)", color: "var(--positive)" },
  { key: "INCONCLUSIVE", label: "No clear difference (INCONCLUSIVE)", color: "var(--series-2)" },
  { key: "PENDING", label: "Results not in yet (PENDING)", color: "var(--warning)" },
  { key: "CONFOUNDED", label: "Unfair comparison (CONFOUNDED)", color: "var(--negative)" },
];
const STATES = [
  { key: "VERIFIED", label: "Supported by records (VERIFIED)", color: "var(--positive)" },
  { key: "DISPROVED", label: "Contradicted (DISPROVED)", color: "var(--negative)" },
  { key: "UNCERTAIN", label: "Needs a person (UNCERTAIN)", color: "var(--warning)" },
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
        description={<>Where each campaign&rsquo;s next budget should go, and what still needs a person&rsquo;s decision.{" "}
          <span className="text-ink-3">Run <span className="font-mono">{data.run.id}</span>, computed {shortTime(data.run.created_at)}.</span></>}
        actions={<Button asChild variant="primary"><Link to="/budget">Open Budget Optimizer</Link></Button>}
        guide={{
          what: <>The engine&rsquo;s recommended split of each campaign&rsquo;s latest budget across markets and ads, plus anything it could not decide alone.</>,
          why: <>Recommended amounts are a plan: nothing has been spent. Money moves only after the evidence, the statistics and the compliance checks agree.</>,
          next: data.compliance.awaiting_review
            ? <>{data.compliance.awaiting_review} compliance claim{data.compliance.awaiting_review === 1 ? " is" : "s are"} waiting for a person. Start there.</>
            : <>Nothing is waiting for review. Open a campaign, or try a different budget in the optimizer.</>,
          nextLink: data.compliance.awaiting_review ? { to: "/compliance", label: "Open the review queue" } : { to: "/campaigns", label: "Browse campaigns" },
        }} />

      <MetricStrip metrics={[
        { label: "Recommended budget", kind: "recommended",
          value: <>{money(lr.allocated_usd)}<span className="ml-1 text-sm font-normal text-ink-3">of {money(lr.budget_usd)}</span></>,
          detail: lr.unallocated_usd ? `${money(lr.unallocated_usd)} left unassigned · ${pct(lr.utilization, 0)} planned` : `all of it planned (${pct(lr.utilization, 0)})`,
          definition: <>The engine&rsquo;s plan for the latest decision request of each campaign (allocations). Requests overlap in time, so earlier ones are not added again; across every request {pct(data.all_requests.allocated_share, 0)} is planned. Money is left unassigned (unallocated) when no eligible, guardrail-passing placement has room.</> },
        { label: "Needs your decision", kind: "check", value: data.compliance.awaiting_review,
          tone: data.compliance.awaiting_review ? "warning" : undefined,
          detail: data.compliance.awaiting_review ? "compliance claims on hold" : "nothing waiting",
          definition: <>Claims from a model review that the records neither support nor contradict (UNCERTAIN). Each keeps its ad unfunded until a reviewer decides. {data.compliance.blocking_funding} claim{data.compliance.blocking_funding === 1 ? "" : "s"} currently block funding in total.</> },
        { label: "Automatic checks passed", kind: "check", value: `${data.validation.passed ?? 0} of ${data.decision_requests}`,
          tone: (data.validation.passed ?? 0) < data.decision_requests ? "warning" : undefined,
          detail: (data.validation.repaired ?? 0) ? `${data.validation.repaired} rebuilt from code` : "every decision passed the verifier",
          definition: "Decisions that passed the engine's verifier unchanged (budget, caps, eligibility, output format). A decision whose model review is rejected is rebuilt from code only." },
        { label: "Campaigns", value: data.unique_campaigns, detail: `${data.decision_requests} decision requests`,
          definition: "Distinct campaigns in the dataset. A decision request asks how to spend one budget for one campaign at one date." },
      ]} />
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <PanelHeader title="Recommended and unassigned budget by campaign"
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
              <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px] bg-[var(--track)]" />Unassigned</span>
              <span className="ml-auto text-ink-3">Label: share recommended</span>
            </div>
            <AllocationBars label="Recommended and unallocated budget by campaign" rows={camps.map((c) => ({
              name: c.brand ?? c.campaign_id,
              allocated: basis === "latest" ? c.latest.allocated_usd : c.allocated_usd,
              unallocated: basis === "latest" ? c.latest.unallocated_usd : c.unallocated_usd }))} />
            <Table className="mt-3">
              <thead><tr><Th>Campaign</Th><Th className="text-right">Requests</Th><Th className="text-right">Available</Th><Th className="text-right">Recommended</Th><Th className="text-right">Unassigned</Th></tr></thead>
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
            <PanelHeader title="What the A/B tests show" description={`${data.experiments.unique} completed comparisons. Only a winner is statistically supported.`}
              actions={<Link to="/experiments" className="text-xs font-medium text-accent hover:underline">Details</Link>} />
            <PanelBody><DistributionBar label="Experiment verdicts" parts={VERDICTS.map((v) => ({ ...v, value: data.experiments.verdicts[v.key] ?? 0 }))} /></PanelBody>
          </Panel>
          <Panel>
            <PanelHeader title="Compliance claims" description={`${data.compliance.blocks} claims that an ad breaks a client rule, each checked against the records.`}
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
        <PanelHeader title="Recent decision requests" description="Newest first, by the date the evidence was read up to (the cutoff)."
          actions={<Link to="/audit" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Decision audit<ArrowRight aria-hidden className="size-3" /></Link>} />
        <Table>
          <thead><tr><Th>Request</Th><Th>Campaign</Th><Th>Cutoff</Th><Th className="text-right">Available</Th><Th className="text-right">Recommended</Th><Th>Funded placements</Th><Th>Status</Th></tr></thead>
          <tbody>{recent.map((r) => (
            <tr key={r.case_id}>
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

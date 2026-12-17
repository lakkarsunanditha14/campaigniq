import { AlertTriangle, CheckCircle2, CircleMinus, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { IntervalPlot } from "@/charts/charts";
import { EmptyState, QueryView } from "@/components/feedback";
import { KV, PageHeader, SectionLabel } from "@/components/page";
import { Status } from "@/components/status";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { Definition } from "@/components/ui/tooltip";
import type { Experiment, ProposedTest, SamplePlan } from "@/lib/api";
import { cn, money, num, pvalue, shortDate } from "@/lib/format";
import { useCampaigns, useExperiments } from "@/lib/queries";

type V = "all" | "WINNER" | "INCONCLUSIVE" | "PENDING" | "CONFOUNDED";

const primaryLabel = (objective: string) =>
  objective === "cost_per_outcome" ? "Cost per outcome" : objective === "net_value" ? "Net value" : "Confirmed outcomes";

function fmtPrimary(objective: string, v: number | null | undefined) {
  return objective === "max_confirmed_outcomes" ? num(v) : money(v ?? null, true);
}

/** The four readings the engine keeps apart, in the order a reader should take them. */
function Readings({ e }: { e: Experiment }) {
  const it = e.statistics.interpretation;
  if (!it) return <p className="text-[13px] text-ink-3">No interpretation: the comparison was not analyzed.</p>;
  const steps: { k: string; v: string; state: boolean | null }[] = [
    { k: "Observed difference", v: it.observed_leader ? `${it.observed_leader} leads on ${it.observed_leader_basis}` : "No settled difference to compare", state: it.observed_leader ? true : null },
    { k: "Statistical significance", v: it.statistically_significant == null ? "Not tested: counts not settled" : it.statistically_significant ? `Significant at α = ${e.statistics.alpha ?? 0.05}` : `Not significant at α = ${e.statistics.alpha ?? 0.05}`, state: it.statistically_significant },
    { k: "Causal reading", v: it.causal_conclusion, state: it.causal_conclusion.startsWith("supported") ? true : it.causal_conclusion.startsWith("none") ? false : null },
    { k: "Funding decision", v: it.funding, state: null },
  ];
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => {
        const Icon = s.state === true ? CheckCircle2 : s.state === false ? XCircle : CircleMinus;
        return (
          <li key={s.k} className="grid grid-cols-[1.25rem_8.5rem_1fr] gap-2 text-[13px]">
            <span className="text-ink-3 tabular">{i + 1}</span>
            <span className="flex items-start gap-1 text-ink-2"><Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", s.state === true ? "text-positive" : s.state === false ? "text-ink-3" : "text-ink-3")} />{s.k}</span>
            <span className="text-ink">{s.v}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** How many more settled outcomes the engine's test would need, per arm, for a chosen effect size. */
function Planner({ e, plan }: { e: Experiment; plan: SamplePlan | null }) {
  const verdict = e.statistics.verdict;
  const rows = plan?.rows ?? [];
  const initial = rows.find((r) => r.kind === "observed" && verdict === "INCONCLUSIVE") ?? rows.find((r) => r.label === "20% change") ?? rows[0];
  const [pick, setPick] = useState(initial?.label ?? "");
  if (verdict === "CONFOUNDED") return (
    <p className="flex gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-ink">
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      More data would not settle this comparison: the arms are not comparable, so a larger sample only measures the confound more precisely. A new, cleanly randomized test is needed.
    </p>);
  if (!plan || !rows.length) return <p className="text-[13px] text-ink-3">No plan: outcome counts were not settled at the cutoff, so there is no observed rate to plan from.</p>;
  const row = rows.find((r) => r.label === pick) ?? rows[0];
  const isObserved = row.kind === "observed";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Effect to detect" value={row.label} onChange={setPick}
          options={rows.map((r) => ({ value: r.label, label: r.kind === "observed" ? `Observed ×${r.ratio}` : r.label.replace(" change", "") }))} />
        <span className="text-xs text-ink-3">at α = {plan.alpha}, power {Math.round(plan.power * 100)}%</span>
      </div>
      <p className="text-[13px] text-ink">
        {isObserved ? <>If the observed ratio of <span className="tabular">{row.ratio}</span> is real, </> : <>To detect a {row.label.replace(" change", "")} change in outcomes per dollar, </>}
        each arm needs <span className="font-medium tabular">{num(row.outcomes_per_arm)}</span> settled outcomes.{" "}
        {row.enough_now ? <span className="text-positive">Both arms already have enough.</span>
          : <>That is <span className="font-medium tabular">{num(row.extra_outcomes)}</span> more in total{row.extra_spend_usd != null && <>, about <span className="font-medium tabular">{money(Math.round(row.extra_spend_usd))}</span> of further test spend</>}.</>}
      </p>
      <ul className="space-y-2">
        {row.arms.map((a) => {
          const pct = Math.min(100, (a.have / row.outcomes_per_arm) * 100);
          return (
            <li key={a.arm_id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 text-xs">
              <span className="font-mono text-ink-2">{a.arm_id}</span>
              <span className="h-2 overflow-hidden rounded-[2px] bg-surface-3" role="img"
                aria-label={`${a.arm_id}: ${a.have} of ${row.outcomes_per_arm} outcomes`}>
                <span className={cn("block h-full rounded-[2px]", a.extra === 0 ? "bg-positive" : "bg-accent")} style={{ width: `${Math.max(pct, 1)}%` }} />
              </span>
              <span className="tabular text-right text-ink-2">
                <span className="text-ink">{num(a.have)}</span> / {num(row.outcomes_per_arm)}
                {a.extra > 0 && <span className="ml-2 text-ink-3">+{num(a.extra)}{a.extra_spend_usd != null && ` · ~${money(Math.round(a.extra_spend_usd))}`}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-3">
        Sample sizes use the engine's own formula (the same one behind "Outcomes per arm for a 20% effect"). Spend is an estimate that assumes
        each arm keeps its observed cost per outcome; it is a planning figure, not a budget recommendation.
      </p>
    </div>
  );
}

/** The result in one plain sentence, with "who looked better" and "who is proven better" kept apart. */
function BottomLine({ e }: { e: Experiment }) {
  const it = e.statistics.interpretation;
  const who = (arm?: string | null) => {
    if (!arm) return null;
    const a = e.arms.find((x) => x.arm_id === arm);
    return a ? `${arm} (${a.ads.join(", ")})` : arm;
  };
  const leader = who(it?.observed_leader), winner = who(e.statistics.winner_arm);
  const v = e.statistics.verdict;
  const text = v === "WINNER" ? <>{winner} did better, and the data is strong enough to say so with 95% confidence.</>
    : v === "INCONCLUSIVE" ? <>{leader ? <>{leader} looked better, but </> : <>The arms look similar and </>}the difference could be chance. No winner is supported yet.</>
      : v === "CONFOUNDED" ? <>{leader ? <>{leader} looked better, but </> : null}the two arms differed in more than one way, so this test cannot say what caused any difference.</>
        : v === "PENDING" ? <>The results were not settled at the cutoff, so nothing can be concluded yet.</>
          : <>There is not enough data to compare the arms fairly.</>;
  return (
    <div className="rounded-md border border-line bg-surface-2/60 px-3 py-2.5">
      <p className="text-[13px] font-medium text-ink">{text}</p>
      <dl className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1 text-xs">
        <div className="flex gap-1.5"><dt className="text-ink-2">Observed leader:</dt><dd className="font-mono text-ink">{it?.observed_leader ?? "none"}</dd></div>
        <div className="flex gap-1.5"><dt className="text-ink-2">Supported winner:</dt><dd className="font-mono text-ink">{e.statistics.winner_arm ?? "none"}</dd></div>
        <div className="flex gap-1.5"><dt className="text-ink-2">Engine verdict:</dt><dd className="font-mono text-ink">{v}</dd></div>
      </dl>
    </div>
  );
}

function Detail({ e, brand }: { e: Experiment; brand: string }) {
  const p = e.statistics.primary;
  const sec = e.statistics.secondary?.arms;
  const limit = Number(e.secondary_rule.match(/([\d.]+)\s*%/)?.[1] ?? NaN);
  const secRows = sec ? Object.entries(sec).map(([arm, v]) => ({ id: arm, label: arm, value: v.rate_pct, lo: v.ci95_pct[0], hi: v.ci95_pct[1],
    note: v.within_limit_whole_interval ? "Whole interval within the limit" : v.within_limit ? "Observed rate within the limit; the interval crosses it" : "Observed rate above the limit" })) : [];
  return (
    <Panel id={e.comparison_id} className="scroll-mt-16">
      <PanelHeader title={<span className="flex items-center gap-2"><span className="font-mono">{e.comparison_id}</span><Status state={e.statistics.verdict} /></span>}
        description={<>{brand} · request <Link className="text-accent hover:underline" to={`/audit/${e.case_id}`}>{e.case_id}</Link> · reported {shortDate(e.reported_on)} · guardrail <span className="font-mono">{e.secondary_rule}</span></>} />
      <PanelBody className="space-y-5">
        <BottomLine e={e} />
        <p className="text-xs text-ink-2"><span className="font-medium text-ink">Engine&rsquo;s reason: </span>{e.statistics.reason}</p>

        <div className={cn("grid gap-3", e.arms.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3")}>
          {e.arms.map((a) => {
            const winner = e.statistics.winner_arm === a.arm_id;
            return (
              <div key={a.arm_id} className={cn("rounded-md border p-3", winner ? "border-positive" : "border-line")}>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-xs font-medium">{a.arm_id} · {a.ads.join(", ")}</span>
                  {winner && <Status state="WINNER" />}
                </div>
                <KV className="text-xs" items={[
                  ["Market", a.scope],
                  ["Spend (sample)", <span className="tabular">{money(a.spend_usd)}</span>],
                  ["Qualifying outcomes", a.outcomes == null ? <span className="text-ink-3">{a.outcome_status}</span> : <span className="tabular">{num(a.outcomes)}</span>],
                  [primaryLabel(e.objective), <span className="tabular">{fmtPrimary(e.objective, a.primary[e.objective])}</span>],
                  ["Guardrail metric", a.secondary_pct == null ? <span className="text-ink-3">{a.secondary_status}</span>
                    : <span className="tabular">{num(a.secondary_pct, 2)}% <span className="text-ink-3">({a.secondary_counts})</span> {a.meets_limit ? "· within limit" : "· above limit"}</span>],
                  ["What changed", a.changed_element || "–"],
                  ["Assignment", a.assignment],
                ]} />
              </div>
            );
          })}
        </div>
        {e.held_fixed_note && <p className="text-xs text-ink-2"><span className="font-medium text-ink">Confounding check: </span>{e.held_fixed_note}</p>}

        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <SectionLabel>Primary test (recomputed by code)</SectionLabel>
            {p ? <KV items={[
              ["Test", p.test],
              ["p-value", <span className="tabular">{pvalue(p.p_value)} <span className="text-ink-3">vs α = {e.statistics.alpha ?? 0.05}</span></span>],
              [<span className="inline-flex items-center gap-1">Rate ratio<Definition term="rate ratio">Outcomes per dollar of the second arm divided by the first. 1.0 means no difference.</Definition></span>,
                <span className="tabular">{p.rate_ratio ?? "–"}{p.ci95 ? ` (95% CI ${p.ci95[0]}–${p.ci95[1]})` : ""}</span>],
              ["Change in cost per outcome", <span className="tabular">{p.cost_per_outcome_change_pct == null ? "–" : `${p.cost_per_outcome_change_pct > 0 ? "+" : ""}${p.cost_per_outcome_change_pct}%`}</span>],
              ["Power at observed effect", <span className="tabular">{p.power_at_observed_effect ?? "–"}</span>],
              ["Smallest detectable ratio", <span className="tabular">{p.min_detectable_ratio ?? "–"}</span>],
              ["Outcomes per arm for a 20% effect", <span className="tabular">{num(p.outcomes_per_arm_for_20pct)}</span>],
            ]} /> : <p className="text-[13px] text-ink-3">No test: outcome counts were not settled at the cutoff, or below the minimum sample.</p>}
          </div>
          <div>
            <SectionLabel>How to read this result</SectionLabel>
            <Readings e={e} />
          </div>
        </div>

        <div>
          <SectionLabel>Sample planner · how much more data would settle it</SectionLabel>
          <Planner e={e} plan={e.plan} />
        </div>

        {secRows.length > 0 && (
          <div>
            <SectionLabel>Guardrail rate per arm, with 95% Wilson interval{e.statistics.secondary?.p_value != null && ` · Fisher exact p = ${pvalue(e.statistics.secondary.p_value)}`}</SectionLabel>
            <IntervalPlot rows={secRows} scale="linear" reference={Number.isNaN(limit) ? undefined : limit} referenceLabel={Number.isNaN(limit) ? undefined : `limit ${limit}%`}
              format={(v) => `${num(v, 1)}%`} ariaLabel={`Guardrail rate per arm for ${e.comparison_id}`} />
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}

function Proposals({ items, brand }: { items: ProposedTest[]; brand: (id: string) => string }) {
  if (!items.length) return <EmptyState title="No follow-up tests proposed">None of the decisions in this dataset proposed a new test. Proposals appear here with their cost and deadline checks when a decision includes one.</EmptyState>;
  return (
    <Table>
      <thead><tr><Th>Request</Th><Th>What varies</Th><Th>Decision rule</Th><Th className="text-right">Cost</Th><Th>Budget</Th><Th>Result by</Th><Th>Deadline</Th></tr></thead>
      <tbody>{items.map((t, i) => (
        <tr key={i}>
          <Td><Link to={`/audit/${t.case_id}`} className="font-mono text-xs text-accent hover:underline">{t.case_id}</Link><div className="text-xs text-ink-3">{brand(t.campaign_id)}</div></Td>
          <Td className="max-w-56 text-xs">{t.varied?.join("; ") ?? "–"}</Td>
          <Td className="max-w-80 text-xs text-ink-2">{t.decision_rule ?? "–"}</Td>
          <Td className="text-right tabular">{money(t.estimated_cost_usd ?? null)}<div className="text-xs text-ink-3">of {money(t.available_for_test_usd ?? null)}</div></Td>
          <Td>{t.fits_budget == null ? "–" : t.fits_budget ? <Status state="passed" /> : <Status state="unfunded" />}</Td>
          <Td className="whitespace-nowrap text-xs">{t.estimated_result_date ? shortDate(t.estimated_result_date) : "–"}</Td>
          <Td className="text-xs">{t.fits_deadline == null ? "–" : t.fits_deadline ? "fits" : "too late"}</Td>
        </tr>
      ))}</tbody>
    </Table>
  );
}

export default function Experiments() {
  const q = useExperiments();
  const camps = useCampaigns();
  const [sp, setSp] = useSearchParams();
  const v = (sp.get("verdict") ?? "all") as V;
  const campaign = sp.get("campaign") ?? "all";
  const focus = sp.get("focus");
  const set = (k: string, val: string) => setSp((p) => { const n = new URLSearchParams(p); if (val === "all") n.delete(k); else n.set(k, val); n.delete("focus"); return n; }, { replace: true });
  const brand = (id: string) => camps.data?.items.find((c) => c.campaign_id === id)?.brand ?? id;

  const items = useMemo(() => (q.data?.items ?? []).filter((e) => (v === "all" || e.statistics.verdict === v)
    && (campaign === "all" || e.campaign_id === campaign) && (!focus || e.comparison_id === focus)), [q.data, v, campaign, focus]);
  const forest = items.filter((e) => e.statistics.primary?.ci95 && e.statistics.primary.rate_ratio != null).map((e) => ({
    id: e.comparison_id, label: `${e.comparison_id}`, value: e.statistics.primary!.rate_ratio!, lo: e.statistics.primary!.ci95![0], hi: e.statistics.primary!.ci95![1],
    note: `${e.statistics.verdict.toLowerCase()} · p = ${pvalue(e.statistics.primary!.p_value)}`, muted: e.statistics.verdict !== "WINNER" }));

  return (
    <>
      <PageHeader title="Experiments"
        description="Did the change in an ad actually work? Each A/B test compares two versions of an ad on real results, with exact statistical tests."
        guide={{
          what: "Every completed A/B test: what was changed, the results of each version, and what the statistics allow us to say.",
          why: <>Looking better is not the same as being better. Only a <b>supported winner</b> passed the significance test; an <b>observed leader</b> may be luck. Even a winner informs the plan but never moves money on its own.</>,
          next: "Read the bottom line of a test first, then its numbers. For an unclear result, the sample planner shows how much more data would settle it.",
        }} />
      <QueryView query={q} label="Loading experiments">{(data) => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Verdict" value={v} onChange={(x) => set("verdict", x)} options={[
              { value: "all", label: `All (${data.total})` }, { value: "WINNER", label: "Winner" }, { value: "INCONCLUSIVE", label: "Inconclusive" },
              { value: "PENDING", label: "Pending" }, { value: "CONFOUNDED", label: "Confounded" }]} />
            <Select label="Campaign" value={campaign} onChange={(x) => set("campaign", x)} className="w-48"
              options={[{ value: "all", label: "All campaigns" }, ...(camps.data?.items ?? []).map((c) => ({ value: c.campaign_id, label: c.brand ?? c.campaign_id }))]} />
            {focus && <button type="button" className="cursor-pointer text-xs font-medium text-accent hover:underline" onClick={() => set("focus", "all")}>Showing {focus} only · show all</button>}
          </div>

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <Panel>
              <PanelHeader title="Effect size with 95% confidence interval" description="Rate ratio of outcomes per dollar, second arm over first, log scale. An interval that crosses 1.0 is not a significant difference." />
              <PanelBody>{forest.length ? <IntervalPlot rows={forest} reference={1} referenceLabel="no difference" ariaLabel="Rate ratio with 95% interval per comparison"
                format={(x) => (x < 1 ? x.toFixed(2) : String(Math.round(x * 100) / 100))}
                leftNote="← first arm better" rightNote="second arm better →" onSelect={(id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })} />
                : <EmptyState title="Nothing to plot">No comparison in this filter has settled counts for a test.</EmptyState>}
                <p className="mt-2 text-xs text-ink-3">Winners in indigo; other verdicts in grey. Select a row to open it.</p>
              </PanelBody>
            </Panel>
            <Panel>
              <PanelHeader title="Comparison summary"
                description={`Tests run at α = ${data.thresholds.alpha} only with at least ${data.thresholds.min_outcomes_per_arm} settled outcomes per arm and ${data.thresholds.min_secondary_denominator} guardrail observations.`} />
              <Table>
                <thead><tr><Th>Comparison</Th><Th>Verdict</Th><Th className="text-right">Ratio</Th><Th className="text-right">p</Th></tr></thead>
                <tbody>{items.map((e) => (
                  <tr key={e.comparison_id}>
                    <Td><a href={`#${e.comparison_id}`} className="font-mono text-xs text-accent hover:underline">{e.comparison_id}</a><div className="text-xs text-ink-3">{brand(e.campaign_id)}</div></Td>
                    <Td><Status state={e.statistics.verdict} /></Td>
                    <Td className="text-right tabular">{e.statistics.primary?.rate_ratio ?? "–"}</Td>
                    <Td className="text-right tabular">{pvalue(e.statistics.primary?.p_value)}</Td>
                  </tr>))}</tbody>
              </Table>
            </Panel>
          </div>

          {items.length === 0 ? <Panel><EmptyState title="No comparison matches these filters">Choose another verdict or campaign.</EmptyState></Panel>
            : items.map((e) => <Detail key={e.comparison_id} e={e} brand={brand(e.campaign_id)} />)}

          <Panel>
            <PanelHeader title="Proposed follow-up tests" description="Tests the decisions recommend next, with the engine's cost and deadline feasibility checks." />
            <Proposals items={data.proposed.filter((t) => campaign === "all" || t.campaign_id === campaign)} brand={brand} />
          </Panel>
        </div>
      )}</QueryView>
    </>
  );
}

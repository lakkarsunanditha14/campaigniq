import { CheckCircle2, ChevronDown, Download, Printer, RefreshCw, Search, XCircle } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { RetentionLine } from "@/charts/charts";
import { EmptyState, QueryView } from "@/components/feedback";
import { PrintReport } from "@/components/PrintReport";
import { KV, Mono, PageHeader, Quote, SectionLabel } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Select } from "@/components/ui/select";
import { Table, Td, Th } from "@/components/ui/table";
import { api, apiUrl, type CaseRow, type Evidence } from "@/lib/api";
import { byId, cn, money, num, OBJECTIVE_LABEL, shortDate } from "@/lib/format";
import { useCampaigns, useCases, useEvidence } from "@/lib/queries";

/** The six stages every decision passes through, in order. Each audit step belongs to one. */
const STAGES = ["Input", "Evidence", "Analysis", "Constraints", "Recommendation", "Verification"] as const;
type Stage = (typeof STAGES)[number];

function StageStrip() {
  return (
    <ol aria-label="Stages of a decision" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-ink-2">
      {STAGES.map((st) => (
        <li key={st} className="flex items-center gap-1 after:text-ink-3 after:content-['→'] last:after:content-none">
          <span className="rounded border border-line bg-surface px-1.5 py-0.5 font-medium text-ink">{st}</span>
        </li>
      ))}
    </ol>
  );
}

function Step({ n, stage, title, summary, children, defaultOpen = false, state }:
  { n: number; stage: Stage; title: string; summary: ReactNode; children: ReactNode; defaultOpen?: boolean; state?: "ok" | "warn" | "bad" }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = `step-${n}`;
  return (
    <li className="relative pl-9">
      <span aria-hidden className={cn("absolute left-0 top-2.5 flex size-6 items-center justify-center rounded-full border bg-surface text-[11px] font-semibold tabular",
        state === "bad" ? "border-negative text-negative" : state === "warn" ? "border-warning text-warning" : "border-line-strong text-ink-2")}>{n}</span>
      <div className="rounded-lg border border-line bg-surface">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">
              <span className="mr-1.5 text-[11px] font-medium uppercase tracking-wide text-accent">{stage}</span>{title}</span>
            <span className="block text-xs text-ink-2">{summary}</span>
          </span>
          <ChevronDown aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
        </button>
        {open && <div id={id} className="border-t border-line px-4 py-3">{children}</div>}
      </div>
    </li>
  );
}

function Recheck({ ev }: { ev: Evidence }) {
  const [state, setState] = useState<{ s: "idle" | "running" | "same" | "different" | "failed"; msg?: string }>({ s: "idle" });
  async function go() {
    setState({ s: "running" });
    try {
      const { job_id } = await api.startAnalysis(ev.case_id);
      for (let i = 0; i < 120; i++) {
        const j = await api.job(job_id);
        if (j.status === "completed") {
          const same = JSON.stringify(j.result?.output) === JSON.stringify(ev.output);
          return setState({ s: same ? "same" : "different", msg: same ? "A fresh engine run reproduced this decision exactly." : "A fresh engine run produced a different decision." });
        }
        if (j.status === "failed") return setState({ s: "failed", msg: j.error ?? "The job failed." });
        await new Promise((r) => setTimeout(r, 250));
      }
      setState({ s: "failed", msg: "The job did not finish within 30 seconds." });
    } catch (e) { setState({ s: "failed", msg: e instanceof Error ? e.message : String(e) }); }
  }
  return (
    <>
      <Button size="sm" onClick={go} disabled={state.s === "running"}><RefreshCw className={state.s === "running" ? "animate-spin" : ""} />Reproduce</Button>
      {state.msg && <span role="status" className={cn("inline-flex items-center gap-1 text-xs", state.s === "same" ? "text-positive" : "text-negative")}>
        {state.s === "same" ? <CheckCircle2 aria-hidden className="size-3.5" /> : <XCircle aria-hidden className="size-3.5" />}{state.msg}</span>}
    </>
  );
}

function Timeline({ ev, brand }: { ev: Evidence; brand: string }) {
  const tests = ev.evidence.completed_ab_tests ?? [];
  const analyzed = ev.output.comparisons.filter((c) => c.status === "analyzed");
  const blocks = ev.compliance_blocks;
  const accepted = blocks.filter((b) => b.accepted).length;
  const [seg, setSeg] = useState(0);
  const segs = ev.evidence.video_segments ?? [];
  const cur = segs[Math.min(seg, Math.max(0, segs.length - 1))];
  const points = cur ? [{ t: "0s", playbacks: cur.segments[0]?.playbacks_start ?? 0 }, ...cur.segments.map((s) => ({ t: `${s.end_ms / 1000}s`, playbacks: s.playbacks_end }))] : [];
  const fundable = ev.evidence.pairs_eligible.filter((p) => p.fundable).length;

  return (
    <>
    <StageStrip />
    <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-3 before:top-4 before:w-px before:bg-line">
      <Step n={1} stage="Input" title="Decision request" defaultOpen summary={`${brand} · ${money(ev.budget_usd)} · evidence cutoff ${shortDate(ev.as_of)} · deadline ${shortDate(ev.decision_deadline)}`}>
        <Quote className="mb-3">{ev.question}</Quote>
        <KV items={[["Primary metric", OBJECTIVE_LABEL[ev.objective] ?? ev.objective], ["Guardrail", <Mono>{ev.secondary_rule}</Mono>],
          ["Success event", ev.success_event], ["Evidence cutoff", `${shortDate(ev.as_of)}: nothing reported after this date is used`]]} />
        {ev.evidence.brief && <details className="mt-3 text-[13px]"><summary className="cursor-pointer text-xs font-medium text-ink-2">Campaign brief</summary>
          <p className="mt-2 whitespace-pre-wrap text-ink-2">{ev.evidence.brief}</p></details>}
      </Step>

      <Step n={2} stage="Evidence" title="Evidence retrieved" summary={`${ev.tool_calls.length} data reads · ${ev.evidence.scopes.length} markets · ${ev.evidence.pairs_eligible.length} ad-market results · ${ev.output.evidence_refs.length} cited sources`}>
        <div className="space-y-4">
          <Table>
            <thead><tr><Th>Ad · market</Th><Th className="text-right">Spend</Th><Th className="text-right">Outcomes</Th><Th className="text-right">Primary</Th><Th className="text-right">Guardrail</Th><Th>Sources</Th></tr></thead>
            <tbody>{ev.evidence.pairs_eligible.map((p) => (
              <tr key={p.ad + p.scope}>
                <Td className="font-mono text-xs">{p.ad} · {p.scope}</Td>
                <Td className="text-right tabular">{money(p.spend_usd)}</Td>
                <Td className="text-right tabular">{p.outcomes ?? <span className="text-ink-3">{p.outcome_status}</span>}</Td>
                <Td className="text-right tabular">{num(p.primary[ev.objective], 2)}</Td>
                <Td className="text-right tabular">{p.secondary_pct == null ? <span className="text-ink-3">{p.secondary_status}</span> : `${num(p.secondary_pct, 2)}%`}</Td>
                <Td className="font-mono text-[11px] text-ink-3">{[...(p.deliveries ?? []), ...(p.outcome_reports ?? [])].slice(0, 4).join(", ")}{((p.deliveries?.length ?? 0) + (p.outcome_reports?.length ?? 0)) > 4 ? " …" : ""}</Td>
              </tr>))}</tbody>
          </Table>
          <div>
            <SectionLabel>Cited sources</SectionLabel>
            <ul className="space-y-0.5 text-[13px]">{ev.output.evidence_refs.map((r, i) => (
              <li key={i} className="grid grid-cols-[9rem_1fr] gap-2"><Mono className="text-ink-2">{r.source_id}</Mono><span>{r.detail}</span></li>))}</ul>
          </div>
          <div>
            <SectionLabel>Tool execution record</SectionLabel>
            <ol className="list-decimal space-y-0.5 pl-5 font-mono text-[11px] text-ink-2">{ev.tool_calls.map((t, i) => <li key={i}>{t}</li>)}</ol>
          </div>
          {cur && (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <SectionLabel className="mb-0">Video retention · {cur.delivery} ({cur.ad})</SectionLabel>
                {segs.length > 1 && <Select label="Delivery" value={String(seg)} onChange={(v) => setSeg(Number(v))} className="w-40"
                  options={segs.map((s, i) => ({ value: String(i), label: s.delivery }))} />}
              </div>
              <RetentionLine points={points} />
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer text-ink-2">Show the data</summary>
                <Table className="mt-1">
                  <thead><tr><Th>Window</Th><Th>From</Th><Th>To</Th><Th className="text-right">Playbacks at start</Th><Th className="text-right">At end</Th></tr></thead>
                  <tbody>{cur.segments.map((sg) => (
                    <tr key={sg.id}><Td>{sg.window}</Td><Td className="tabular">{sg.start_ms / 1000} s</Td><Td className="tabular">{sg.end_ms / 1000} s</Td>
                      <Td className="text-right tabular">{num(sg.playbacks_start)}</Td><Td className="text-right tabular">{num(sg.playbacks_end)}</Td></tr>))}</tbody>
                </Table>
              </details>
            </div>
          )}
        </div>
      </Step>

      <Step n={3} stage="Analysis" title="Statistical findings" summary={tests.length ? `${tests.length} completed A/B comparison${tests.length > 1 ? "s" : ""}: ${tests.map((t) => t.statistics.verdict.toLowerCase()).join(", ")}` : "No completed A/B comparison at the cutoff"}>
        {tests.length === 0 ? <p className="text-[13px] text-ink-3">The request had no completed comparison, so the decision rests on per-placement results.</p> : (
          <ul className="space-y-2">{analyzed.map((c) => (
            <li key={c.comparison_id} className="text-[13px]">
              <div className="flex items-center gap-2"><Link to={`/experiments?focus=${c.comparison_id}`} className="font-mono text-xs text-accent hover:underline">{c.comparison_id}</Link>
                <Status state={tests.find((t) => t.comparison_id === c.comparison_id)?.statistics.verdict ?? "INCONCLUSIVE"} /></div>
              <p className="mt-0.5 text-ink-2">{c.finding}</p>
            </li>))}</ul>
        )}
      </Step>

      <Step n={4} stage="Analysis" title="Model review" summary={ev.review_source}
        state={ev.validation.review_notes.length ? "warn" : "ok"}>
        <SectionLabel>Rationale (as delivered)</SectionLabel>
        <p className="rounded-md bg-surface-2 p-3 text-[13px] leading-relaxed">{ev.output.rationale}</p>
        {ev.validation.review_notes.length > 0 && <>
          <SectionLabel className="mt-3">Parts of the review the validator rejected</SectionLabel>
          <ul className="list-disc space-y-0.5 pl-4 text-[13px] text-ink-2">{ev.validation.review_notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
        <p className="mt-3 text-xs text-ink-3">The model writes the rationale and compliance claims. It does not compute metrics, statistics or amounts; code does, and checks every number the text contains.</p>
      </Step>

      <Step n={5} stage="Constraints" title="Compliance verification" summary={blocks.length ? `${blocks.length} claim${blocks.length > 1 ? "s" : ""}: ${accepted} accepted, ${blocks.length - accepted} rejected${ev.overturned_blocks.length ? `, ${ev.overturned_blocks.length} overturned by a reviewer` : ""}` : "No compliance claim in the review"}
        state={blocks.some((b) => (b.violation as { state?: string } | undefined)?.state === "UNCERTAIN" && b.accepted) ? "warn" : undefined}>
        {blocks.length + ev.overturned_blocks.length === 0 ? <p className="text-[13px] text-ink-3">Nothing to verify.</p> : (
          <ul className="space-y-1.5 text-[13px]">
            {blocks.map((b) => (
              <li key={b.block_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link to={`/compliance?block=${encodeURIComponent(b.block_id)}`} className="font-mono text-xs text-accent hover:underline">{String(b.ad_variant_id)} · {String(b.scope_id)}</Link>
                <Status state={String(b.requirement_status)} />
                {String(b.requirement_status) === "verbatim" || String(b.requirement_status) === "paraphrased" ? <Status state={String((b.violation as { state?: string } | undefined)?.state ?? "UNCERTAIN")} /> : null}
                <span className="text-xs text-ink-2">{b.accepted ? "accepted" : `rejected${b.ignored_because ? `: ${String(b.ignored_because)}` : ""}`}</span>
              </li>))}
            {ev.overturned_blocks.map((b) => <li key={b} className="text-xs text-ink-2"><Mono>{b}</Mono> overturned by a reviewer</li>)}
          </ul>
        )}
      </Step>

      <Step n={6} stage="Recommendation" title="Allocation" defaultOpen state={ev.output.allocations.length ? undefined : "warn"}
        summary={`${ev.output.allocations.length ? `${ev.output.allocations.length} placement${ev.output.allocations.length > 1 ? "s" : ""} funded` : "Nothing funded"} · ${money(Number(ev.output.unallocated_budget_usd))} unallocated · ${fundable} fundable of ${ev.evidence.pairs_eligible.length}`}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <SectionLabel>Recommended allocation</SectionLabel>
            <ul className="space-y-1 text-[13px]">
              {ev.output.allocations.map((a) => <li key={a.ad_variant_id + a.scope.scope_id} className="flex justify-between"><Mono>{a.ad_variant_id} · {a.scope.scope_id}</Mono><span className="font-medium tabular">{money(a.allocation_usd)}</span></li>)}
              <li className="flex justify-between border-t border-line pt-1 text-ink-2"><span>Unallocated</span><span className="tabular">{money(Number(ev.output.unallocated_budget_usd))}</span></li>
            </ul>
            {ev.uncertainty.projected_outcomes_total && <p className="mt-2 text-xs text-ink-2">Projected outcomes (estimate): {num(ev.uncertainty.projected_outcomes_total.expected, 1)},
              95% range {num(ev.uncertainty.projected_outcomes_total.pessimistic, 1)}–{num(ev.uncertainty.projected_outcomes_total.optimistic, 1)}.</p>}
          </div>
          <div>
            <SectionLabel>Allocator trace, in order</SectionLabel>
            <ol className="list-decimal space-y-0.5 pl-5 font-mono text-[11px] text-ink-2">{ev.allocation_trace.map((t, i) => <li key={i}>{t}</li>)}</ol>
          </div>
        </div>
      </Step>

      <Step n={7} stage="Verification" title="Validation" state={ev.validation.status === "passed" ? "ok" : ev.validation.status === "repaired" ? "warn" : "bad"}
        summary={<span className="inline-flex items-center gap-2"><Status state={ev.validation.status} quiet />{ev.validation.problems.length ? `${ev.validation.problems.length} problems` : "Budget, caps, limits, eligibility and every cited number checked"}</span>}>
        {ev.validation.problems.length > 0 && <ul className="mb-2 list-disc pl-4 text-[13px] text-negative">{ev.validation.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {ev.assembler_notes.length ? <ul className="list-disc space-y-0.5 pl-4 text-[13px] text-ink-2">{ev.assembler_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          : <p className="text-[13px] text-ink-3">No engine notes.</p>}
      </Step>

      <Step n={8} stage="Verification" title="Provenance" summary={`Run ${ev.provenance.run_id} · ${ev.provenance.synthetic_demo_data ? "synthetic demo data" : "client dataset"}`}>
        <KV items={[["Run", <Mono>{ev.provenance.run_id}</Mono>], ["Engine fingerprint", <Mono>{ev.provenance.engine_hash.slice(0, 16)}</Mono>],
          ["Dataset fingerprint", <Mono>{ev.provenance.dataset_hash.slice(0, 16)}</Mono>], ["Review source", ev.provenance.review_source],
          ["Reviewer decisions", ev.human_decisions.length ? ev.human_decisions.map((d) => `${d.decision} ${d.block_id}`).join("; ") : "none"]]} />
      </Step>
    </ol>
    </>
  );
}

function CaseList({ cases, selected, brand }: { cases: CaseRow[]; selected: string; brand: (id: string) => string }) {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [camp, setCamp] = useState("all");
  const [flag, setFlag] = useState("all");
  const list = useMemo(() => cases.filter((c) => (camp === "all" || c.campaign_id === camp)
    && (flag === "all" || (flag === "review" ? c.needs_review : flag === "unfunded" ? !c.allocations.length : c.validation !== "passed"))
    && (!q || `${c.case_id} ${c.question} ${brand(c.campaign_id)}`.toLowerCase().includes(q.toLowerCase()))), [cases, camp, flag, q, brand]);
  const camps = [...new Set(cases.map((c) => c.campaign_id))].sort(byId);
  return (
    <Panel className="self-start lg:sticky lg:top-16">
      <div className="space-y-2 border-b border-line p-2.5">
        <div className="relative"><Search aria-hidden className="pointer-events-none absolute left-2.5 top-2 size-4 text-ink-3" />
          <Input aria-label="Filter requests" placeholder="Filter requests" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} className="pl-8" /></div>
        <div className="grid grid-cols-2 gap-2">
          <Select label="Campaign" value={camp} onChange={setCamp} options={[{ value: "all", label: "All campaigns" }, ...camps.map((c) => ({ value: c, label: brand(c) }))]} />
          <Select label="Status" value={flag} onChange={setFlag} options={[{ value: "all", label: "Any status" }, { value: "review", label: "Review required" },
            { value: "unfunded", label: "Nothing funded" }, { value: "repaired", label: "Not passed" }]} />
        </div>
      </div>
      {list.length === 0 ? <EmptyState title="No request matches">Clear the filters.</EmptyState> : (
        <ul className="max-h-[calc(100vh-14rem)] overflow-y-auto">{list.map((c) => (
          <li key={c.case_id}>
            <button type="button" onClick={() => nav(`/audit/${c.case_id}`)} aria-current={c.case_id === selected ? "true" : undefined}
              className={cn("block w-full cursor-pointer border-b border-line px-3 py-2 text-left", c.case_id === selected ? "bg-accent-soft" : "hover:bg-surface-2/60")}>
              <span className="flex items-center justify-between gap-2"><Mono>{c.case_id}</Mono><span className="text-xs text-ink-3 tabular">{money(c.budget_usd)}</span></span>
              <span className="block truncate text-xs text-ink-2">{brand(c.campaign_id)} · {shortDate(c.as_of)}</span>
            </button>
          </li>))}</ul>
      )}
    </Panel>
  );
}

export default function DecisionAudit() {
  const { id } = useParams();
  const cases = useCases();
  const camps = useCampaigns();
  const list = useMemo(() => [...(cases.data?.items ?? [])].sort((a, b) => byId(a.case_id, b.case_id)), [cases.data]);
  const caseId = id ?? list[0]?.case_id;
  const ev = useEvidence(caseId);
  const brand = useMemo(() => (cid: string) => camps.data?.items.find((c) => c.campaign_id === cid)?.brand ?? cid, [camps.data]);

  return (
    <>
      <div className="print:hidden"><PageHeader title="Decision Audit"
        description="The full trail behind one decision, from the question asked to the final checks."
        guide={{
          what: "For each request, in order: Input (what was asked) → Evidence (the records read) → Analysis (tests and figures) → Constraints (rules applied) → Recommendation (the plan) → Verification (checks passed).",
          why: "Anyone can check a decision without trusting the tool: every figure links to the record it came from. It shows tool records and delivered summaries, not hidden model reasoning.",
          next: "Pick a request on the left and read the trail top to bottom. Print it or export it as JSON to share.",
        }} /></div>
      <QueryView query={cases} label="Loading decision requests">{() => (
        <div className="grid gap-4 print:block lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="print:hidden"><CaseList cases={list} selected={caseId ?? ""} brand={brand} /></div>
          <div className="min-w-0">
            {!caseId ? <EmptyState title="No decision requests">The dataset has none.</EmptyState> : (
              <QueryView query={ev} label={`Loading ${caseId}`}>{(e) => (
                <>
                  <PrintReport ev={e} brand={brand(e.campaign_id)} />
                  <div className="print:hidden">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <h2 className="mr-auto text-[15px] font-semibold"><span className="font-mono">{e.case_id}</span> <span className="font-normal text-ink-2">· {brand(e.campaign_id)}</span></h2>
                    <Recheck key={e.case_id} ev={e} />
                    <Button asChild size="sm"><a href={apiUrl(`/api/reports/${e.case_id}`)} download={`campaigniq-${e.case_id}-report.json`}><Download />Export JSON</a></Button>
                    <Button size="sm" onClick={() => window.print()}><Printer />Print report</Button>
                    <Button asChild size="sm" variant="primary"><Link to={`/budget?case=${e.case_id}`}>Optimize</Link></Button>
                  </div>
                  <Timeline key={e.case_id} ev={e} brand={brand(e.campaign_id)} />
                  </div>
                </>
              )}</QueryView>
            )}
          </div>
        </div>
      )}</QueryView>
    </>
  );
}

import type { ReactNode } from "react";
import { LogoMark } from "@/components/layout/Logo";
import type { Evidence } from "@/lib/api";
import { money, num, OBJECTIVE_LABEL, shortDate } from "@/lib/format";

const H = ({ n, children }: { n: number; children: ReactNode }) => (
  <h2 className="mb-1.5 mt-5 flex items-baseline gap-2 border-b border-line pb-1 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink">
    <span className="tabular text-ink-3">{n}</span>{children}
  </h2>
);

const Fig = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className="border-l border-line pl-3 first:border-l-0 first:pl-0">
    <div className="text-[10px] text-ink-3">{label}</div>
    <div className="text-[15px] font-semibold tabular text-ink">{value}</div>
    {note && <div className="text-[10px] text-ink-2">{note}</div>}
  </div>
);

/**
 * A paper version of one decision, shown only when printing (hidden on screen).
 * Every value comes from the same evidence record as the Decision Audit page; nothing is added or recomputed.
 */
export function PrintReport({ ev, brand }: { ev: Evidence; brand: string }) {
  const market = (scopeId: string) => ev.evidence.scopes.find((s) => s.id === scopeId)?.market ?? scopeId;
  const unalloc = Number(ev.output.unallocated_budget_usd);
  const allocated = ev.output.allocations.reduce((a, x) => a + x.allocation_usd, 0);
  const proj = ev.uncertainty.projected_outcomes_total;
  const funded = new Map((ev.uncertainty.funded ?? []).map((f) => [`${f.ad_variant_id}|${f.scope_id}`, f]));
  const tests = ev.evidence.completed_ab_tests ?? [];
  const findings = ev.output.comparisons.filter((c) => c.finding);
  const blocks = ev.compliance_blocks;

  return (
    <article className="print-report hidden text-[11px] leading-snug text-ink print:block">
      <header className="flex items-center justify-between border-b-2 border-ink pb-2">
        <span className="flex items-center gap-2 text-[13px] font-semibold"><LogoMark className="size-5" />CampaignIQ</span>
        <span className="text-[11px] text-ink-2">Decision report · printed {new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
      </header>

      <div className="mt-4">
        <h1 className="text-[20px] font-semibold tracking-tight"><span className="font-mono">{ev.case_id}</span> · {brand}</h1>
        <p className="mt-0.5 text-ink-2">
          Evidence cutoff {shortDate(ev.as_of)} · decision deadline {shortDate(ev.decision_deadline)} · primary metric {OBJECTIVE_LABEL[ev.objective] ?? ev.objective} ·
          guardrail <span className="font-mono">{ev.secondary_rule}</span>
        </p>
        {ev.provenance.synthetic_demo_data && <p className="mt-1 text-[10px] font-medium text-warning">Synthetic demonstration data: brands and figures are invented.</p>}
      </div>

      <section className="mt-4 grid grid-cols-5 gap-3 rounded-md border border-line p-3">
        <Fig label="Budget available" value={money(ev.budget_usd)} />
        <Fig label="Recommended" value={money(allocated)} note={`${ev.output.allocations.length} placement${ev.output.allocations.length === 1 ? "" : "s"}`} />
        <Fig label="Unallocated" value={money(unalloc)} note={ev.budget_usd ? `${num((unalloc / ev.budget_usd) * 100, 0)}% of budget` : undefined} />
        <Fig label="Projected outcomes" value={proj ? num(proj.expected, 1) : "–"} note={proj ? `estimate, 95% range ${num(proj.pessimistic, 1)}–${num(proj.optimistic, 1)}` : "no projection"} />
        <Fig label="Validation" value={ev.validation.status === "passed" ? "Passed" : ev.validation.status} note={`${ev.validation.problems.length} problem${ev.validation.problems.length === 1 ? "" : "s"}`} />
      </section>

      <H n={1}>The request</H>
      <p className="border-l-2 border-line-strong pl-3 italic text-ink-2">{ev.question}</p>

      <H n={2}>Recommended allocation</H>
      {ev.output.allocations.length === 0 ? <p className="text-ink-2">Nothing is funded. The full budget stays unallocated; the reasons are in the allocator trace below.</p> : (
        <table className="w-full border-collapse">
          <thead><tr className="border-b border-line text-left text-[10px] text-ink-3">
            <th className="py-1 font-medium">Ad</th><th className="py-1 font-medium">Market</th><th className="py-1 text-right font-medium">Amount</th>
            <th className="py-1 text-right font-medium">Share</th><th className="py-1 text-right font-medium">Projected outcomes (est.)</th><th className="py-1 text-right font-medium">Cost per outcome, 95%</th>
          </tr></thead>
          <tbody>
            {ev.output.allocations.map((a) => {
              const f = funded.get(`${a.ad_variant_id}|${a.scope.scope_id}`);
              return (
                <tr key={a.ad_variant_id + a.scope.scope_id} className="border-b border-line">
                  <td className="py-1 font-mono">{a.ad_variant_id}</td>
                  <td className="py-1">{market(a.scope.scope_id)} <span className="font-mono text-[9px] text-ink-3">{a.scope.scope_id}</span></td>
                  <td className="py-1 text-right font-medium tabular">{money(a.allocation_usd)}</td>
                  <td className="py-1 text-right tabular">{ev.budget_usd ? `${num((a.allocation_usd / ev.budget_usd) * 100, 0)}%` : "–"}</td>
                  <td className="py-1 text-right tabular">{f?.projected_outcomes ? `${num(f.projected_outcomes.expected, 1)} (${num(f.projected_outcomes.pessimistic, 1)}–${num(f.projected_outcomes.optimistic, 1)})` : "–"}</td>
                  <td className="py-1 text-right tabular">{f?.cost_per_outcome_95 ? `${money(f.cost_per_outcome_95[0], true)}–${money(f.cost_per_outcome_95[1], true)}` : "–"}</td>
                </tr>
              );
            })}
            <tr className="text-ink-2"><td className="py-1" colSpan={2}>Unallocated</td><td className="py-1 text-right tabular">{money(unalloc)}</td><td colSpan={3} /></tr>
          </tbody>
        </table>
      )}

      <H n={3}>Why</H>
      <p className="text-ink">{ev.output.rationale}</p>
      <p className="mt-1 text-[10px] text-ink-3">Written by the model review and checked by code: every number in this text was compared with the computed figures.</p>

      <div className="grid grid-cols-2 gap-6">
        <div>
          <H n={4}>Statistical findings</H>
          {tests.length === 0 ? <p className="text-ink-2">No completed A/B comparison at the cutoff.</p> : (
            <ul className="space-y-1">{findings.map((c) => (
              <li key={c.comparison_id}><span className="font-mono font-medium">{c.comparison_id}</span>{" "}
                <span className="text-ink-3">({tests.find((t) => t.comparison_id === c.comparison_id)?.statistics.verdict.toLowerCase() ?? c.status})</span>: {c.finding}</li>))}
            </ul>
          )}
          <p className="mt-1 text-[10px] text-ink-3">A significant difference is not proof of cause.</p>
        </div>
        <div>
          <H n={5}>Compliance</H>
          {blocks.length + ev.overturned_blocks.length === 0 ? <p className="text-ink-2">No compliance claim was raised.</p> : (
            <ul className="space-y-1">
              {blocks.map((b) => (
                <li key={b.block_id}><span className="font-mono">{String(b.ad_variant_id)} · {String(b.scope_id)}</span>{" "}
                  <span className="text-ink-2">— requirement {String(b.requirement_status)}, {b.accepted
                    ? `accepted (${String((b.violation as { state?: string } | undefined)?.state ?? "uncertain").toLowerCase()})` : "rejected"}</span></li>))}
              {ev.overturned_blocks.map((b) => <li key={b}><span className="font-mono">{b}</span> <span className="text-ink-2">— overturned by a reviewer</span></li>)}
            </ul>
          )}
          {ev.human_decisions.length > 0 && <p className="mt-1 text-ink-2">Reviewer decisions: {ev.human_decisions.map((d) => `${d.decision} by ${d.reviewer} (“${d.note}”)`).join("; ")}</p>}
        </div>
      </div>

      <H n={6}>Checks and trace</H>
      <p className="mb-1">Validation <span className="font-medium">{ev.validation.status}</span>: budget identity, caps, ad limits, eligibility and every cited number.
        {ev.validation.problems.length > 0 && <> Problems: {ev.validation.problems.join("; ")}.</>}</p>
      <ol className="list-decimal space-y-px pl-5 font-mono text-[9.5px] text-ink-2">{ev.allocation_trace.map((t, i) => <li key={i}>{t}</li>)}</ol>

      <H n={7}>Evidence cited</H>
      <ul className="columns-2 gap-6 text-[10px]">{ev.output.evidence_refs.map((r, i) => (
        <li key={i} className="break-inside-avoid"><span className="font-mono text-ink-2">{r.source_id}</span> {r.detail}</li>))}</ul>

      <footer className="mt-6 border-t border-line pt-2 text-[9px] text-ink-3">
        Run <span className="font-mono">{ev.provenance.run_id}</span> · engine <span className="font-mono">{ev.provenance.engine_hash.slice(0, 12)}</span> ·
        dataset <span className="font-mono">{ev.provenance.dataset_hash.slice(0, 12)}</span> · review source {ev.provenance.review_source}.
        Projections and cost ranges are estimates. Amounts are recommendations, not spend.
      </footer>
    </article>
  );
}

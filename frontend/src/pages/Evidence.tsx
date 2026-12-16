import { CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { RetentionLine } from "@/charts/charts";
import { ChartCard, KV, LoadState, Mono, PageHeader, StateBadge } from "@/components/common";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Select, Table, Td, Th } from "@/components/ui/primitives";
import { api, type Evidence as Ev, useApi } from "@/lib/api";
import { caseNo, money, num } from "@/lib/format";

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <Card><CardHeader><div><CardTitle>{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</div></CardHeader><CardContent>{children}</CardContent></Card>;
}

function Recheck({ ev }: { ev: Ev }) {
  const [state, setState] = useState<"idle" | "running" | "same" | "different" | "failed">("idle");
  const [msg, setMsg] = useState("");
  async function go() {
    setState("running");
    try {
      const { job_id } = await api.startAnalysis(ev.case_id);
      for (let i = 0; i < 120; i++) {
        const j = await api.job(job_id);
        if (j.status === "completed") {
          const same = JSON.stringify(j.result?.output) === JSON.stringify(ev.output);
          setState(same ? "same" : "different");
          setMsg(same ? `Job ${job_id}: the fresh engine run produced exactly the stored plan.` : `Job ${job_id}: the fresh run differs from the stored plan.`);
          return;
        }
        if (j.status === "failed") { setState("failed"); setMsg(j.error ?? "job failed"); return; }
        await new Promise((r) => setTimeout(r, 250));
      }
      setState("failed"); setMsg("The job did not finish in time.");
    } catch (e) { setState("failed"); setMsg(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={go} disabled={state === "running"}><RefreshCw aria-hidden className={state === "running" ? "animate-spin" : ""} />Re-run this decision</Button>
      {state === "same" && <span className="inline-flex items-center gap-1 text-sm text-good" role="status"><CheckCircle2 aria-hidden className="size-4" />{msg}</span>}
      {(state === "different" || state === "failed") && <span className="inline-flex items-center gap-1 text-sm text-critical" role="alert"><XCircle aria-hidden className="size-4" />{msg}</span>}
    </div>
  );
}

export default function Evidence() {
  const { id } = useParams();
  const nav = useNavigate();
  const cases = useApi(api.cases, []);
  const caseId = id ?? "case_01";
  const { data: ev, error, loading, reload } = useApi(() => api.evidence(caseId), [caseId]);
  const [segIdx, setSegIdx] = useState(0);
  const segs = ev?.evidence.video_segments ?? [];
  const seg = segs[Math.min(segIdx, Math.max(0, segs.length - 1))];
  const points = seg ? [{ t: "0s", playbacks: seg.segments[0]?.playbacks_start ?? 0 },
    ...seg.segments.map((s) => ({ t: `${s.end_ms / 1000}s`, playbacks: s.playbacks_end }))] : [];

  return (
    <>
      <PageHeader title="Evidence & Decision Audit"
        description="Everything behind one decision: the records the engine read, the rules it applied, the checks it passed and where each input came from." />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="ev-case">Decision request</Label>
          <Select id="ev-case" value={caseId} onChange={(e) => { setSegIdx(0); nav(`/evidence/${e.target.value}`); }}>
            {[...(cases.data?.items ?? [])].sort((a, b) => caseNo(a.case_id) - caseNo(b.case_id)).map((c) => <option key={c.case_id} value={c.case_id}>{c.case_id}</option>)}
          </Select>
        </div>
        {ev && <Recheck key={ev.case_id} ev={ev} />}
      </div>
      <LoadState loading={loading} error={error} onRetry={reload}>
        {ev && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
              <Section title="Decision">
                <p className="mb-3 text-sm text-ink-2">{ev.question}</p>
                <ul className="mb-3 space-y-1 text-sm">{ev.output.allocations.map((a) => (
                  <li key={a.ad_variant_id + a.scope.scope_id} className="flex justify-between gap-2"><span><Mono>{a.ad_variant_id}</Mono> in <Mono>{a.scope.scope_id}</Mono></span><span className="tabular font-medium">{money(a.allocation_usd)}</span></li>))}
                  <li className="flex justify-between gap-2 border-t border-line pt-1 text-ink-2"><span>Held back</span><span className="tabular">{money(Number(ev.output.unallocated_budget_usd))}</span></li></ul>
                <p className="rounded-md bg-surface-2 p-3 text-sm">{ev.output.rationale}</p>
              </Section>
              <Section title="Provenance and checks">
                <KV items={[
                  ["Cutoff (as of)", ev.as_of], ["Deadline", ev.decision_deadline], ["Budget", money(ev.budget_usd)],
                  ["Validation", <StateBadge state={ev.validation.status} />],
                  ["Run", <Mono>{ev.provenance.run_id}</Mono>],
                  ["Engine fingerprint", <Mono>{ev.provenance.engine_hash.slice(0, 16)}</Mono>],
                  ["Dataset fingerprint", <Mono>{ev.provenance.dataset_hash.slice(0, 16)}</Mono>],
                  ["Review source", ev.provenance.review_source],
                  ["Data", ev.provenance.synthetic_demo_data ? "Synthetic demo data" : "Client dataset"],
                ]} />
                {ev.validation.problems.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm text-critical">{ev.validation.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              </Section>
            </div>

            <Section title="Markets" description="Eligibility and caps as recorded for this request.">
              <Table><thead><tr><Th>Scope</Th><Th>Market</Th><Th>Placement</Th><Th>Audience</Th><Th>Eligible</Th><Th className="text-right">Cap</Th></tr></thead>
                <tbody>{ev.evidence.scopes.map((s) => <tr key={s.id}><Td className="font-mono text-xs">{s.id}</Td><Td>{s.market}</Td><Td>{s.placement}</Td><Td className="text-xs text-ink-2">{s.audience}</Td>
                  <Td>{s.eligible ? "yes" : "no"}</Td><Td className="text-right tabular">{typeof s.scope_cap_usd === "number" ? money(s.scope_cap_usd) : s.scope_cap_usd ?? "–"}</Td></tr>)}</tbody></Table>
            </Section>

            <Section title="Placement results at the cutoff" description="Pooled deliveries per ad and market; only fundable rows can receive money.">
              <Table><thead><tr><Th>Ad · market</Th><Th className="text-right">Spend</Th><Th className="text-right">Outcomes</Th><Th className="text-right">Primary</Th><Th className="text-right">Guardrail</Th><Th>Status</Th></tr></thead>
                <tbody>{ev.evidence.pairs_eligible.map((p) => {
                  const prim = p.primary as Record<string, number | null>;
                  return <tr key={`${p.ad}${p.scope}`}><Td className="font-mono text-xs">{String(p.ad)} · {String(p.scope)}</Td>
                    <Td className="text-right tabular">{money(p.spend_usd as number)}</Td><Td className="text-right tabular">{(p.outcomes as number | null) ?? "–"}</Td>
                    <Td className="text-right tabular">{num(prim[ev.objective], 2)}</Td>
                    <Td className="text-right tabular">{p.secondary_pct == null ? String(p.secondary_status) : `${p.secondary_pct}%`}</Td>
                    <Td className="text-xs">{p.fundable ? "fundable" : String(p.outcome_status) === "pending" ? "pending results" : "not fundable"}</Td></tr>;
                })}</tbody></Table>
            </Section>

            {ev.evidence.ad_limits.length > 0 && (
              <Section title="Ad limits and signed terms">
                <Table><thead><tr><Th>Limit</Th><Th>Ad · market</Th><Th className="text-right">Max spend</Th><Th>Effective</Th><Th>Reason</Th></tr></thead>
                  <tbody>{ev.evidence.ad_limits.map((l) => <tr key={l.id}><Td className="font-mono text-xs">{l.id}</Td><Td className="font-mono text-xs">{l.ad} · {l.scope}</Td>
                    <Td className="text-right tabular">{money(l.max_spend_usd)}</Td><Td>{l.effective_on}</Td><Td className="text-sm">{l.reason}</Td></tr>)}</tbody></Table>
              </Section>
            )}

            {seg && (
              <ChartCard title="Video retention" description={`Playbacks still watching at each segment boundary, delivery ${seg.delivery} (${seg.ad}).`}
                actions={segs.length > 1 ? <Select aria-label="Delivery" value={segIdx} onChange={(e) => setSegIdx(Number(e.target.value))}>
                  {segs.map((s, i) => <option key={s.delivery} value={i}>{s.delivery}</option>)}</Select> : undefined}
                chart={<RetentionLine points={points} />}
                table={<Table><thead><tr><Th>Segment</Th><Th>Window</Th><Th className="text-right">Start</Th><Th className="text-right">End</Th><Th className="text-right">CTA clicks</Th></tr></thead>
                  <tbody>{seg.segments.map((s) => <tr key={s.id}><Td className="font-mono text-xs">{s.id}</Td><Td>{s.window}</Td><Td className="text-right tabular">{num(s.playbacks_start)}</Td>
                    <Td className="text-right tabular">{num(s.playbacks_end)}</Td><Td className="text-right tabular">{s.cta_clicks ?? "–"}</Td></tr>)}</tbody></Table>} />
            )}

            {(ev.evidence.completed_ab_tests ?? []).length > 0 && (
              <Section title="A/B tests in this request">
                <ul className="space-y-2 text-sm">{(ev.evidence.completed_ab_tests ?? []).map((t) => (
                  <li key={t.comparison_id} className="flex flex-wrap items-center gap-2"><Link to={`/experiments#${t.comparison_id}`} className="font-mono text-xs text-accent hover:underline">{t.comparison_id}</Link>
                    <StateBadge state={t.statistics.verdict} /><span className="text-ink-2">{t.statistics.reason}</span></li>))}</ul>
              </Section>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="Tool calls" description="Data the engine read, in order.">
                <ol className="list-decimal space-y-1 pl-5 font-mono text-xs">{ev.tool_calls.map((t, i) => <li key={i}>{t}</li>)}</ol>
              </Section>
              <Section title="Allocation trace" description="Every placement the allocator considered and why.">
                <ol className="list-decimal space-y-1 pl-5 font-mono text-xs">{ev.allocation_trace.map((t, i) => <li key={i}>{t}</li>)}</ol>
              </Section>
            </div>

            {ev.compliance_blocks.length + ev.overturned_blocks.length > 0 && (
              <Section title="Compliance claims" description="Details and decisions are on the compliance page.">
                <ul className="space-y-1 text-sm">
                  {ev.compliance_blocks.map((b) => <li key={b.block_id} className="flex flex-wrap items-center gap-2"><Mono>{b.block_id}</Mono>
                    <StateBadge state={String(b.requirement_status)} /><StateBadge state={String((b.violation as { state?: string } | undefined)?.state ?? "UNCERTAIN")} />
                    <span className="text-ink-2">{b.accepted ? "accepted" : "rejected"}</span></li>)}
                  {ev.overturned_blocks.map((b) => <li key={b} className="flex items-center gap-2"><Mono>{b}</Mono><span className="text-ink-2">overturned by a reviewer</span></li>)}
                </ul>
                <Link to="/compliance" className="mt-2 inline-block text-sm text-accent hover:underline">Open the compliance center</Link>
              </Section>
            )}

            {ev.assembler_notes.length > 0 && (
              <Section title="Engine notes">
                <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">{ev.assembler_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </Section>
            )}
          </div>
        )}
      </LoadState>
    </>
  );
}

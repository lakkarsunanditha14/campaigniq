import { Download } from "lucide-react";
import { DistributionBar } from "@/charts/charts";
import { EmptyState, QueryView } from "@/components/feedback";
import { KV, MetricStrip, Mono, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Table, Td, Th } from "@/components/ui/table";
import { apiUrl, type Health, type History, type Run, type Usage } from "@/lib/api";
import { compact, num, shortTime } from "@/lib/format";
import { useHealth, useRuns, useUsage } from "@/lib/queries";

function uptime(s: number) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${Math.round(s)} s`;
}

function Live({ health, runs, usage }: { health: Health; runs: { items: Run[]; current_run_id: string }; usage: Usage }) {
  const current = runs.items.find((r) => r.id === runs.current_run_id);
  return (
    <section aria-labelledby="live-h" className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 id="live-h" className="text-[15px] font-semibold">This server, now</h2>
        <span className="text-xs text-ink-3">Measured live; refreshes every 30 s</span>
      </div>
      <MetricStrip metrics={[
        { label: "Server", kind: "live", value: health.status === "ok" ? "Online" : "Degraded", tone: health.status === "ok" ? undefined : "negative",
          detail: `version ${health.version} · up ${uptime(health.uptime_s)}` },
        { label: "Mode", kind: "live", value: health.mode === "demo" ? (health.read_only ? "Read-only demo" : "Demo") : "Live",
          detail: `${num(usage.model_calls)} model calls by this server`,
          definition: <>{health.live_review.reason}. {usage.note}{health.read_only ? " Saving and review decisions are turned off on this server." : ""}</> },
        { label: "Data", kind: "live", value: health.dataset_available ? "Available" : "Missing", tone: health.dataset_available ? undefined : "negative",
          detail: `${health.cases} requests${health.synthetic_demo_data ? " · synthetic" : ""}` },
        { label: "Planning time", kind: "live", value: current ? `${num(current.seconds, 2)} s` : "–", detail: "for every request, this run",
          definition: "Wall time the engine took to plan all requests for the current run, measured by this server when the run was created." },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          <PanelHeader title="Engine runs" description="A new run is created when the engine, the dataset or a reviewer decision changes."
            actions={current && <>
              <Button asChild size="sm"><a href={apiUrl(`/api/reports/${current.id}?format=csv`)} download><Download />Output CSV</a></Button>
              <Button asChild size="sm"><a href={apiUrl(`/api/reports/${current.id}?format=json`)} download={`campaigniq-${current.id}.json`}><Download />Run JSON</a></Button>
            </>} />
          <Table>
            <thead><tr><Th>Run</Th><Th>Created</Th><Th>Trigger</Th><Th className="text-right">Requests</Th><Th className="text-right">Seconds</Th><Th>Validation</Th></tr></thead>
            <tbody>{runs.items.map((r) => (
              <tr key={r.id}>
                <Td><Mono>{r.id}</Mono>{r.id === runs.current_run_id && <span className="ml-2 text-xs font-medium text-accent">current</span>}</Td>
                <Td className="whitespace-nowrap text-ink-2">{shortTime(r.created_at)}</Td>
                <Td className="max-w-64 truncate text-xs text-ink-2" title={r.trigger}>{r.trigger}</Td>
                <Td className="text-right tabular">{r.summary.cases}</Td>
                <Td className="text-right tabular">{num(r.seconds, 2)}</Td>
                <Td className="text-xs">{Object.entries(r.summary.validation).map(([k, v]) => `${v} ${k}`).join(", ")}</Td>
              </tr>))}</tbody>
          </Table>
        </Panel>
        <Panel>
          <PanelHeader title="Fingerprints" description="SHA-256 of the engine code and the dataset files the API loaded." />
          <PanelBody>
            <KV items={[["Engine", <Mono>{health.engine_hash}</Mono>], ["Dataset", <Mono>{health.dataset_hash}</Mono>], ["Current run", <Mono>{health.current_run_id}</Mono>],
              ["Historical files", health.history_available ? "found" : "not found"]]} />
            {usage.by_model.length > 0 && (
              <Table className="mt-3"><thead><tr><Th>Model</Th><Th className="text-right">Calls</Th><Th className="text-right">Tokens</Th></tr></thead>
                <tbody>{usage.by_model.map((u) => <tr key={u.model + u.mode}><Td><Mono>{u.model}</Mono></Td><Td className="text-right tabular">{u.calls}</Td>
                  <Td className="text-right tabular">{compact(u.input_tokens + u.output_tokens)}</Td></tr>)}</tbody></Table>
            )}
          </PanelBody>
        </Panel>
      </div>
    </section>
  );
}

function Historical({ h }: { h: History }) {
  if (!h.sources.length) {
    return <EmptyState title="Historical records unavailable">This deployment does not include the engine's historical run records, so there is nothing to show here. Live figures above are unaffected. To show them, set CAMPAIGNIQ_HISTORY_DIR to a folder whose evaluation/ subfolder holds those records.</EmptyState>;
  }
  const totals = h.usage?.reduce((a, u) => ({ calls: a.calls + u.calls, input: a.input + u.input_tokens, output: a.output + u.output_tokens, thinking: a.thinking + u.thinking_tokens }),
    { calls: 0, input: 0, output: 0, thinking: 0 });
  const costTotal = h.cost?.rows.find((r) => r.Stage === "Total")?.["Est. cost (USD, assumed rates)"];
  const ev = h.evaluator;
  return (
    <section aria-labelledby="hist-h" className="space-y-4">
      <div>
        <h2 id="hist-h" className="text-[15px] font-semibold">Competition run, historical</h2>
        <p className="text-xs text-ink-2">{h.scope}</p>
      </div>
      <MetricStrip metrics={[
        { label: "Model calls", kind: "historical", value: totals ? num(totals.calls) : "–", detail: h.run ? `for ${num(h.run.requests)} requests` : undefined },
        { label: "Tokens", kind: "historical", value: totals ? compact(totals.input + totals.output + totals.thinking) : "–",
          detail: totals ? `${compact(totals.input)} in · ${compact(totals.output)} out · ${compact(totals.thinking)} thinking` : undefined },
        { label: "Cost at list prices", kind: "estimated", value: costTotal ? `$${costTotal}` : "–", detail: "at assumed list rates", definition: h.cost?.note },
        { label: "Actually charged", kind: "historical", value: h.cost?.actual_charge?.split(" ")[0] ?? "–", detail: h.cost?.actual_charge?.split(" ").slice(1).join(" ") || undefined },
      ]} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader title="Model usage by stage" description="One entry per model call the submitted output depends on (usage ledger)." />
          <Table>
            <thead><tr><Th>Stage</Th><Th>Model</Th><Th className="text-right">Calls</Th><Th className="text-right">Input</Th><Th className="text-right">Output</Th><Th className="text-right">Thinking</Th></tr></thead>
            <tbody>{(h.usage ?? []).map((u) => (
              <tr key={u.stage + u.model}><Td className="capitalize">{u.stage}</Td><Td><Mono>{u.model}</Mono></Td><Td className="text-right tabular">{u.calls}</Td>
                <Td className="text-right tabular">{num(u.input_tokens)}</Td><Td className="text-right tabular">{num(u.output_tokens)}</Td><Td className="text-right tabular">{num(u.thinking_tokens)}</Td></tr>))}</tbody>
          </Table>
          {totals && <PanelBody><DistributionBar label="Tokens by type" parts={[
            { key: "in", label: "Input", value: totals.input, color: "var(--series-1)" },
            { key: "out", label: "Output", value: totals.output, color: "var(--series-2)" },
            { key: "think", label: "Thinking", value: totals.thinking, color: "var(--ink-3)" }]} format={compact} /></PanelBody>}
        </Panel>

        <Panel>
          <PanelHeader title="Reproducibility and reuse" />
          <PanelBody>
            <KV items={[
              ["Final run mode", h.manifest?.mode ?? "–"],
              ["Models called in final run", h.manifest ? (h.manifest.models_called_in_run ? "yes" : "no: saved reviews were reused") : "–"],
              ["Cached model responses", h.run ? `${h.run.cached_model_responses} reused` : "–"],
              ["Engine run time", h.run ? `${num(h.run.seconds, 1)} s for ${num(h.run.requests)} requests` : "–"],
              ["Creative assets inspected", h.media ? `${h.media.files} (${Object.entries(h.media.by_kind).map(([k, v]) => `${v} ${k}`).join(", ")}), each once` : "–"],
              ["Prompt version", h.manifest ? <Mono>{h.manifest.prompt_version}</Mono> : "–"],
              ["Python", h.manifest?.python ?? "–"],
            ]} />
          </PanelBody>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader title="Local evaluation" description={ev?.note} />
          <PanelBody>
            <KV items={[
              ["Evaluator verdicts", ev?.verdicts ? Object.entries(ev.verdicts).map(([k, v]) => `${v} ${k}`).join(", ") + (ev.cases ? ` of ${ev.cases}` : "") : "–"],
              ["Independent constraint check", ev?.independent ? `${ev.independent.rows_with_violations} rows with violations, ${ev.independent.unknown_refs} unknown references in ${ev.independent.rows} rows` : "–"],
              ["Worked samples", h.samples ? `${h.samples.allocations_match}/${h.samples.cases} allocations and ${h.samples.unallocated_match}/${h.samples.cases} unallocated amounts match` : "–"],
              ["Allocation regressions", ev?.allocation_regressions != null ? `${ev.allocation_regressions} cases changed against the baseline run` : "–"],
              ["Verifier", h.run ? `${h.run.verifier_issues} issues · ${Object.entries(h.run.validation).filter(([, v]) => typeof v === "number").map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ")}` : "–"],
            ]} />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader title="Automated tests" description={h.tests ? `Recorded ${shortTime(h.tests.recorded_at)} by scripts/record_test_results.py.` : undefined} />
          {h.tests ? (
            <Table>
              <thead><tr><Th>Suite</Th><Th className="text-right">Passed</Th><Th className="text-right">Failed</Th></tr></thead>
              <tbody>{h.tests.suites.map((s) => (
                <tr key={s.name}><Td>{s.name}<div className="font-mono text-[11px] text-ink-3">{s.command}</div></Td>
                  <Td className="text-right tabular">{s.passed}</Td><Td className={s.failed ? "text-right tabular text-negative" : "text-right tabular"}>{s.failed}</Td></tr>))}</tbody>
            </Table>
          ) : <EmptyState title="No recorded test run">Run <span className="font-mono">python scripts/record_test_results.py</span> to record the test suites' results here.</EmptyState>}
        </Panel>
      </div>

      <Panel>
        <PanelHeader title="Source files" description="Read at request time from the engine folder." />
        <Table>
          <thead><tr><Th>File</Th><Th>Modified</Th></tr></thead>
          <tbody>{h.sources.map((s) => <tr key={s.name}><Td><Mono>{s.path}</Mono></Td><Td className="text-ink-2">{shortTime(s.modified)}</Td></tr>)}
            {h.missing.map((m) => <tr key={m}><Td><Mono className="text-ink-3">{m}</Mono></Td><Td className="text-negative">missing</Td></tr>)}</tbody>
        </Table>
      </Panel>
    </section>
  );
}

export default function SystemAnalytics() {
  const health = useHealth();
  const runs = useRuns();
  const usage = useUsage();
  return (
    <>
      <PageHeader title="System Analytics" description="Is the system healthy, and what did the full run cost? Live figures and historical ones are kept apart."
        guide={{
          what: "First, live figures read from this server now. Below, figures measured once during the historical 500-request run, when that record is available.",
          why: "Live figures tell you whether this deployment works. Historical figures show what a real run used (model calls, tokens, estimated cost). They do not change here.",
          next: "If a live figure is red, check the server. If the historical section says unavailable, this deployment does not include that run’s records.",
        }} />
      <div className="space-y-8">
        <QueryView query={health}>{(h) => <QueryView query={runs}>{(r) => <QueryView query={usage}>{(u) => <Live health={h} runs={r} usage={u} />}</QueryView>}</QueryView>}</QueryView>
        <QueryView query={usage}>{(u) => <Historical h={u.historical} />}</QueryView>
      </div>
    </>
  );
}

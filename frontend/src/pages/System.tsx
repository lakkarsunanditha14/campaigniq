import { Cpu, Database, Download, Gauge, Server } from "lucide-react";
import { Empty, KV, LoadState, Mono, PageHeader, StatTile, StateBadge } from "@/components/common";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Table, Td, Th } from "@/components/ui/primitives";
import { api, useApi } from "@/lib/api";
import { num, shortTime } from "@/lib/format";

export default function System() {
  const health = useApi(api.health, []);
  const runs = useApi(api.runs, []);
  const usage = useApi(api.usage, []);
  const current = runs.data?.items.find((r) => r.id === runs.data?.current_run_id);
  return (
    <>
      <PageHeader title="System Analytics" description="Service health, run history, model usage and exports. Figures are measured by the server, not estimated." />
      <LoadState loading={health.loading || runs.loading || usage.loading} error={health.error ?? runs.error ?? usage.error}
        onRetry={() => { health.reload(); runs.reload(); usage.reload(); }}>
        {health.data && runs.data && usage.data && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile icon={<Server aria-hidden className="size-4" />} label="API" value={health.data.status === "ok" ? "Healthy" : health.data.status}
                note={`version ${health.data.version}, up ${num(health.data.uptime_s)} s`} />
              <StatTile icon={<Cpu aria-hidden className="size-4" />} label="Model calls" value={usage.data.model_calls} note={usage.data.note} />
              <StatTile icon={<Gauge aria-hidden className="size-4" />} label="Last full run" value={current ? `${current.seconds.toFixed(2)} s` : "–"}
                note={current ? `${current.summary.cases} requests re-planned` : undefined} />
              <StatTile icon={<Database aria-hidden className="size-4" />} label="Runs recorded" value={runs.data.total} />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader><div><CardTitle>Configuration</CardTitle></div></CardHeader>
                <CardContent><KV items={[
                  ["Mode", health.data.mode], ["Live model review", health.data.live_review.available ? "available" : `off: ${health.data.live_review.reason}`],
                  ["Data", health.data.synthetic_demo_data ? "synthetic demo dataset" : "client dataset"],
                  ["Engine fingerprint", <Mono>{health.data.engine_hash}</Mono>], ["Dataset fingerprint", <Mono>{health.data.dataset_hash}</Mono>],
                ]} /></CardContent>
              </Card>
              <Card>
                <CardHeader><div><CardTitle>Current run</CardTitle><CardDescription>Validation of every output row.</CardDescription></div></CardHeader>
                <CardContent>{current ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">{Object.entries(current.summary.validation).map(([k, v]) => (
                      <span key={k} className="flex items-center gap-1.5"><StateBadge state={k} /><span className="font-semibold">{v}</span></span>))}</div>
                    <div className="flex flex-wrap gap-2">
                      <a className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface-2" href={`/api/reports/${current.id}?format=csv`}><Download aria-hidden className="size-4" />CSV export</a>
                      <a className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface-2" href={`/api/reports/${current.id}?format=json`} target="_blank" rel="noreferrer"><Download aria-hidden className="size-4" />JSON report</a>
                    </div>
                  </div>) : <Empty>No run yet.</Empty>}</CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><div><CardTitle>Run history</CardTitle><CardDescription>A new run is recorded whenever a human decision changes the inputs; identical inputs reuse the stored run.</CardDescription></div></CardHeader>
              <CardContent>
                <Table><thead><tr><Th>Run</Th><Th>When</Th><Th>Trigger</Th><Th className="text-right">Duration</Th><Th className="text-right">Allocated</Th><Th>Engine</Th><Th>Dataset</Th></tr></thead>
                  <tbody>{runs.data.items.map((r) => (
                    <tr key={r.id}><Td className="font-mono text-xs">{r.id}{r.id === runs.data!.current_run_id && <span className="ml-2 text-ink-2">(current)</span>}</Td>
                      <Td className="whitespace-nowrap text-xs">{shortTime(r.created_at)}</Td><Td className="text-sm">{r.trigger}</Td>
                      <Td className="text-right tabular">{r.seconds.toFixed(2)} s</Td><Td className="text-right tabular">${num(r.summary.allocated_usd)}</Td>
                      <Td className="font-mono text-xs">{r.engine_hash.slice(0, 10)}</Td><Td className="font-mono text-xs">{r.dataset_hash.slice(0, 10)}</Td></tr>))}</tbody></Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><div><CardTitle>Model usage by model</CardTitle></div></CardHeader>
              <CardContent>{usage.data.by_model.length === 0 ? <Empty>No model calls have been made by this server.</Empty> : (
                <Table><thead><tr><Th>Model</Th><Th>Mode</Th><Th className="text-right">Calls</Th><Th className="text-right">Input tokens</Th><Th className="text-right">Output tokens</Th></tr></thead>
                  <tbody>{usage.data.by_model.map((u) => <tr key={u.model + u.mode}><Td className="font-mono text-xs">{u.model}</Td><Td>{u.mode}</Td>
                    <Td className="text-right tabular">{u.calls}</Td><Td className="text-right tabular">{num(u.input_tokens)}</Td><Td className="text-right tabular">{num(u.output_tokens)}</Td></tr>)}</tbody></Table>)}
              </CardContent>
            </Card>
          </div>
        )}
      </LoadState>
    </>
  );
}

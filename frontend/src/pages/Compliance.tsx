import { ChevronDown, ChevronRight, ShieldAlert } from "lucide-react";
import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, KV, LoadState, PageHeader, StatTile, StateBadge } from "@/components/common";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Table, Td, Textarea, Th } from "@/components/ui/primitives";
import { api, type Block, type PlanView, useApi } from "@/lib/api";
import { money, shortTime } from "@/lib/format";

function planText(p: PlanView) {
  return p.allocations.length ? p.allocations.map((a) => `${a[0]} in ${a[1]}: ${money(a[2])}`).join("; ") : "nothing funded";
}

type Outcome = { blockId: string; before: PlanView; after: PlanView; decision: string };

function ReviewForm({ block, onDone }: { block: Block; onDone: (o: Outcome) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function decide(decision: "uphold" | "overturn") {
    if (note.trim().length < 3) { setErr("Write a short note explaining the decision (at least 3 characters)."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api.review(block.block_id, decision, note.trim());
      onDone({ blockId: block.block_id, before: r.plan_before, after: r.plan_after, decision });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2">
      <Label htmlFor={`note-${block.block_id}`}>Reviewer note (kept in the audit history)</Label>
      <Textarea id={`note-${block.block_id}`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="What did you check, and what did you find?" />
      {err && <p role="alert" className="text-sm text-critical">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => decide("uphold")} disabled={busy || block.human_decision?.decision === "uphold"}>Uphold block (keep the ad unfunded)</Button>
        <Button variant="outline" onClick={() => decide("overturn")} disabled={busy || block.human_decision?.decision === "overturn"}>Overturn (allow funding)</Button>
      </div>
    </div>
  );
}

function BlockDetail({ b }: { b: Block }) {
  return (
    <div className="grid gap-4 py-2 lg:grid-cols-2">
      <div className="space-y-2 text-sm">
        <div><div className="text-xs font-medium text-ink-2">Quoted requirement</div><blockquote className="mt-1 border-l-2 border-line pl-3">{b.requirement_quote}</blockquote></div>
        <div><div className="text-xs font-medium text-ink-2">Source text {b.requirement_id && <span className="font-mono">({b.requirement_id})</span>}</div>
          <blockquote className="mt-1 border-l-2 border-line pl-3 text-ink-2">{b.requirement_text ?? "No matching requirement was found in any record visible at the cutoff."}</blockquote></div>
        <div><div className="text-xs font-medium text-ink-2">Claimed conflict</div><p className="mt-1">{b.conflict}</p></div>
      </div>
      <div className="space-y-2 text-sm">
        <KV items={[
          ["Quote check", <StateBadge state={b.requirement_status} />],
          ["Violation check", b.quote_accepted ? <StateBadge state={b.violation_state} /> : <span className="text-ink-2">not used: the quote failed first</span>],
          ["Record support", b.record_support == null ? "–" : `${Math.round(b.record_support * 100)}% of the claim's words found in the ad's records`],
          ["Outcome", !b.accepted ? `Rejected: ${b.rejection_reason ?? "failed an integrity check"}`
            : b.blocks_funding ? "Block in force: the ad is excluded from funding in this market"
            : "Overturned by a reviewer: the ad may be funded again"],
          ["Source", b.review_source],
        ]} />
        {b.violation_problems.length > 0 && <div><div className="text-xs font-medium text-ink-2">Contradicted by the records</div>
          <ul className="mt-1 list-disc pl-5">{b.violation_problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        {b.checked.length > 0 && <div><div className="text-xs font-medium text-ink-2">Confirmed against the records</div>
          <ul className="mt-1 list-disc pl-5">{b.checked.map((p) => <li key={p}>{p}</li>)}</ul></div>}
      </div>
    </div>
  );
}

export default function Compliance() {
  const { data, error, loading, reload } = useApi(api.compliance, []);
  const [open, setOpen] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const done = (o: Outcome) => { setOutcome(o); reload(); };
  return (
    <>
      <PageHeader title="Creative Compliance Center"
        description="A model may claim an ad breaks a client requirement. Before that can block spending, the quote is matched to the source text and the claim is checked against records the model did not write." />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile label="Claims checked" value={data.blocks.length} />
              <StatTile label="Blocks in force" value={data.blocks.filter((b) => b.blocks_funding).length} note="exclude that ad in that market" />
              <StatTile label="Rejected automatically" value={data.blocks.filter((b) => b.routing === "rejected_automatically").length} note="bad quote or contradicted claim" />
              <StatTile icon={<ShieldAlert aria-hidden className="size-4" />} label="Awaiting a human" value={data.queue.length} />
            </div>

            {outcome && (
              <Card className="p-4 text-sm" role="status">
                <div className="font-medium">Decision recorded on <span className="font-mono">{outcome.blockId}</span>: {outcome.decision}. The request was re-planned.</div>
                <div className="mt-1 text-ink-2">Before: {planText(outcome.before)}</div>
                <div className="text-ink-2">After: {planText(outcome.after)}</div>
              </Card>
            )}
            <Card>
              <CardHeader><div><CardTitle>Human review queue</CardTitle>
                <CardDescription>Accepted blocks whose claim the records neither confirm nor contradict. The ad stays unfunded until a reviewer decides.</CardDescription></div></CardHeader>
              <CardContent className="space-y-4">
                {data.queue.length === 0 ? <Empty>Nothing is waiting for review.</Empty> : data.queue.map((b) => (
                  <div key={b.block_id} className="space-y-3 rounded-md border border-line p-4">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono text-xs">{b.block_id}</span><StateBadge state={b.violation_state} />
                      <Link className="text-accent hover:underline" to={`/evidence/${b.case_id}`}>Open evidence</Link>
                    </div>
                    <BlockDetail b={b} />
                    <ReviewForm block={b} onDone={done} />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><div><CardTitle>All compliance claims</CardTitle><CardDescription>Select a row for the full check.</CardDescription></div></CardHeader>
              <CardContent>
                <Table>
                  <thead><tr><Th /><Th>Request</Th><Th>Ad · market</Th><Th>Quote check</Th><Th>Violation check</Th><Th>Routing</Th></tr></thead>
                  <tbody>{data.blocks.map((b) => (
                    <Fragment key={b.block_id}>
                      <tr className="cursor-pointer hover:bg-surface-2" onClick={() => setOpen(open === b.block_id ? null : b.block_id)}>
                        <Td><button aria-expanded={open === b.block_id} aria-label={`Details for ${b.block_id}`} className="cursor-pointer text-ink-2"
                          onClick={(e) => { e.stopPropagation(); setOpen(open === b.block_id ? null : b.block_id); }}>
                          {open === b.block_id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button></Td>
                        <Td className="font-mono text-xs">{b.case_id}</Td>
                        <Td className="font-mono text-xs">{b.ad_variant_id} · {b.scope_id}</Td>
                        <Td><StateBadge state={b.requirement_status} /></Td>
                        <Td>{b.quote_accepted ? <StateBadge state={b.violation_state} /> : <span className="text-xs text-ink-2">not used</span>}</Td>
                        <Td><StateBadge state={b.routing} />{b.human_decision && <span className="ml-2 text-xs text-ink-2">{b.human_decision.decision}</span>}</Td>
                      </tr>
                      {open === b.block_id && <tr><td colSpan={6} className="border-b border-line px-3 pb-4"><BlockDetail b={b} />
                        {b.human_decision && <div className="mt-2 border-t border-line pt-3">
                          <p className="mb-2 text-sm text-ink-2">Latest decision: <span className="text-ink">{b.human_decision.decision}</span> by {b.human_decision.reviewer}. You can revise it; the history keeps both.</p>
                          <ReviewForm block={b} onDone={done} /></div>}</td></tr>}
                    </Fragment>))}</tbody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><div><CardTitle>Decision history</CardTitle><CardDescription>Every decision is kept; the latest one per claim applies.</CardDescription></div></CardHeader>
              <CardContent>
                {data.history.length === 0 ? <Empty>No human decisions yet.</Empty> : (
                  <Table><thead><tr><Th>When</Th><Th>Claim</Th><Th>Decision</Th><Th>Reviewer</Th><Th>Note</Th></tr></thead>
                    <tbody>{[...data.history].reverse().map((h) => (
                      <tr key={h.id}><Td className="whitespace-nowrap text-xs">{shortTime(h.created_at)}</Td><Td className="font-mono text-xs">{h.block_id}</Td>
                        <Td>{h.decision}</Td><Td className="text-xs">{h.reviewer}</Td><Td className="text-sm">{h.note}</Td></tr>))}</tbody></Table>)}
              </CardContent>
            </Card>
          </div>
        )}
      </LoadState>
    </>
  );
}

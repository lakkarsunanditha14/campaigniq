import { ImageOff } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState, QueryView } from "@/components/feedback";
import { KV, MetricStrip, Mono, PageHeader, Quote, SectionLabel } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/field";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { apiUrl, type Block, type Compliance as C, type CreativeRec, type Evidence, type PlanView } from "@/lib/api";
import { cn, money, shortTime } from "@/lib/format";
import { useCompliance, useEvidence, useMedia, useReadOnly, useReview } from "@/lib/queries";

type Filter = "queue" | "all" | "applied" | "rejected" | "decided";
const FILTERS: Record<Filter, (b: Block) => boolean> = {
  queue: (b) => b.routing === "human_review",
  all: () => true,
  applied: (b) => b.routing === "verified_automatically",
  rejected: (b) => b.routing === "rejected_automatically",
  decided: (b) => b.routing === "human_decided",
};

const planText = (p: PlanView) =>
  p.allocations.length ? p.allocations.map((a) => `${a[0]} in ${a[1]}: ${money(a[2])}`).join("; ") : "nothing funded";

function MediaPreview({ adId }: { adId: string }) {
  const m = useMedia(adId);
  if (!m.data) return null;
  if (m.data.kind === "text only") return <p className="text-xs text-ink-3">Text-only ad: no image or video.</p>;
  if (!m.data.serving) {
    return <p className="flex items-center gap-1.5 text-xs text-ink-3"><ImageOff aria-hidden className="size-3.5" />
      {m.data.kind} ad. Previews are off on this server; the engine's checks used its stored creative notes.</p>;
  }
  return (
    <div className="flex gap-2 overflow-x-auto">
      {m.data.files.map((f) => f.type.startsWith("video/")
        ? <video key={f.index} controls preload="metadata" className="h-48 rounded-md border border-line bg-navy" src={apiUrl(`/api/media/${adId}/${f.index}`)} />
        : f.type.startsWith("image/") ? <img key={f.index} alt={`${adId} creative ${f.index + 1}`} loading="lazy" className="h-48 rounded-md border border-line object-contain"
          src={apiUrl(`/api/media/${adId}/${f.index}`)} /> : null)}
    </div>
  );
}

function Creative({ ev, block }: { ev: Evidence; block: Block }) {
  const ad = ev.evidence.ads.find((a) => a.ad === block.ad_variant_id);
  const segs = (ev.evidence.video_segments ?? []).filter((v) => v.ad === block.ad_variant_id);
  const scope = ev.evidence.scopes.find((s) => s.id === block.scope_id);
  return (
    <div className="space-y-3">
      <KV items={[
        ["Ad", <><Mono>{block.ad_variant_id}</Mono>{ad && <span className="text-ink-2"> · {ad.media}{ad.cta ? ` · CTA “${ad.cta}”` : ""}</span>}</>],
        ["Market", scope ? `${scope.market} · ${scope.placement}${scope.language ? ` · ${scope.language}` : ""}` : block.scope_id],
      ]} />
      {ad?.copy && <Quote className="text-ink-2">{ad.copy}</Quote>}
      <MediaPreview adId={block.ad_variant_id} />
      {segs.length > 0 && (
        <div>
          <SectionLabel>Video timeline evidence</SectionLabel>
          {segs.map((v) => (
            <ol key={v.delivery} className="mb-2 flex flex-wrap gap-1.5 text-xs">
              {v.segments.map((s) => (
                <li key={s.id} className="rounded-[4px] border border-line px-1.5 py-0.5 tabular" title={`${s.playbacks_start} → ${s.playbacks_end} playbacks`}>
                  {s.window} <span className="text-ink-3">{(s.start_ms / 1000).toFixed(0)}–{(s.end_ms / 1000).toFixed(0)}s</span>
                </li>
              ))}
            </ol>
          ))}
        </div>
      )}
    </div>
  );
}

function ReviewDialog({ block, open, onOpenChange, onDone }:
  { block: Block; open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: { before: PlanView; after: PlanView; decision: string; block: string }) => void }) {
  const [decision, setDecision] = useState<"uphold" | "overturn">("uphold");
  const [note, setNote] = useState("");
  const m = useReview();
  const short = note.trim().length < 3;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Record a review decision"
      description={<>Claim <Mono>{block.block_id}</Mono>. The request is re-planned with your decision; the model's original finding and every earlier decision stay in the history.</>}
      footer={<>
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="primary" disabled={short || m.isPending} onClick={() => m.mutate({ blockId: block.block_id, decision, note: note.trim() }, {
          onSuccess: (r) => { onDone({ before: r.plan_before, after: r.plan_after, decision, block: block.block_id }); setNote(""); onOpenChange(false); },
        })}>{m.isPending ? "Re-planning…" : "Record decision"}</Button>
      </>}>
      <div className="space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium text-ink-2">Decision</legend>
          {([["uphold", "Uphold the block", "The ad stays unfunded in this market."],
            ["overturn", "Overturn the block", "The claim is not a real violation; the ad may be funded again."]] as const).map(([v, label, hint]) => (
            <label key={v} className={cn("flex cursor-pointer gap-2.5 rounded-md border p-2.5", decision === v ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2/60")}>
              <input type="radio" name="decision" value={v} checked={decision === v} onChange={() => setDecision(v)} className="mt-0.5 accent-[var(--accent)]" />
              <span><span className="block text-[13px] font-medium text-ink">{label}</span><span className="text-xs text-ink-2">{hint}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label="Explanation (kept in the audit history)" htmlFor="review-note" error={m.isError ? m.error.message : null}
          hint="What did you check, and what did you find? At least 3 characters.">
          <Textarea id="review-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

/** The three outcomes of the records check, always in this order, with the claim's own outcome marked. */
const OUTCOMES = [
  { state: "VERIFIED", title: "Supported", text: "The records confirm what the claim says about the ad. The ad is kept out of that market." },
  { state: "DISPROVED", title: "Contradicted", text: "A fact in the claim is false. The claim is ignored and funding is unchanged." },
  { state: "UNCERTAIN", title: "Can’t tell", text: "The records neither confirm nor contradict it. The ad’s money is held until a person decides." },
] as const;

function OutcomeSequence({ current, skipped }: { current: string | null; skipped: boolean }) {
  return (
    <div className="@container">
    <ol className="grid gap-2 @xl:grid-cols-3" aria-label="Possible outcomes of the records check">
      {OUTCOMES.map((o) => {
        const on = !skipped && current === o.state;
        return (
          <li key={o.state} aria-current={on ? "step" : undefined}
            className={cn("rounded-md border px-2.5 py-2 text-xs", on ? "border-accent bg-accent-soft" : "border-line text-ink-2 opacity-80")}>
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <span className="font-medium text-ink">{o.title}</span>
              <span className="font-mono text-[10px] text-ink-3">{o.state}</span>
            </div>
            <p className="mt-0.5">{o.text}</p>
            {on && <p className="mt-1 font-medium text-accent">This claim</p>}
          </li>
        );
      })}
    </ol>
    </div>
  );
}

function ClaimDetail({ b, onDecided }: { b: Block; onDecided: (r: { before: PlanView; after: PlanView; decision: string; block: string }) => void }) {
  const ev = useEvidence(b.case_id);
  const [open, setOpen] = useState(false);
  const readOnly = useReadOnly();
  const canReview = b.accepted || !!b.human_decision;
  return (
    <Panel>
      <PanelHeader title={<span className="font-mono">{b.block_id}</span>}
        description={<>Request <Link to={`/audit/${b.case_id}`} className="text-accent hover:underline">{b.case_id}</Link> · source {b.review_source}</>}
        actions={canReview && (readOnly
          ? <span className="text-xs text-ink-3" title="Review decisions are turned off in the read-only public demo">Read-only demo: decisions are off</span>
          : <Button variant={b.routing === "human_review" ? "primary" : "secondary"} size="sm" onClick={() => setOpen(true)}>
            {b.human_decision ? "Revise decision" : "Record decision"}</Button>)} />
      <PanelBody className="space-y-5">
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
          <div><SectionLabel>1 · Quote check</SectionLabel><Status state={b.requirement_status} /></div>
          <div><SectionLabel>2 · Records check</SectionLabel>{b.quote_accepted ? <Status state={b.violation_state} /> : <span className="text-xs text-ink-3">Skipped: the quote failed</span>}</div>
          <div><SectionLabel>3 · Effect on funding</SectionLabel>
            <span className="text-xs font-medium text-ink">{!b.accepted ? "None: claim rejected" : !b.blocks_funding ? "Allowed after review"
              : b.violation_state === "UNCERTAIN" && !b.human_decision ? "Ad’s money held until a person decides" : "Ad excluded in this market"}</span></div>
        </div>

        <div>
          <SectionLabel>Records check: the three possible outcomes</SectionLabel>
          <OutcomeSequence current={b.violation_state} skipped={!b.quote_accepted} />
          {!b.quote_accepted && <p className="mt-1 text-xs text-ink-3">Not reached: the quote did not match the requirement it cites, so the claim was rejected first.</p>}
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <div><SectionLabel>Requirement as quoted by the review</SectionLabel><Quote>{b.requirement_quote}</Quote></div>
            <div><SectionLabel>Source text {b.requirement_id && <Mono className="text-ink-3">({b.requirement_id})</Mono>} · {b.requirement_source}</SectionLabel>
              <Quote className="text-ink-2">{b.requirement_text ?? "No matching requirement was found in any record visible at the cutoff."}</Quote></div>
            <div><SectionLabel>Claimed conflict</SectionLabel><p className="text-[13px]">{b.conflict}</p></div>
          </div>
          <div className="space-y-3">
            <SectionLabel>Creative</SectionLabel>
            <QueryView query={ev} label="Loading the creative">{(e) => <Creative ev={e} block={b} />}</QueryView>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <SectionLabel>Facts confirmed in the records</SectionLabel>
            {b.checked.length ? <ul className="list-disc space-y-0.5 pl-4 text-[13px]">{b.checked.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="text-[13px] text-ink-3">None.</p>}
            {b.record_support != null && <p className="mt-1 text-xs text-ink-3">{Math.round(b.record_support * 100)}% of the claim's words appear in the ad's records.</p>}
          </div>
          <div>
            <SectionLabel>Contradicted by the records</SectionLabel>
            {b.violation_problems.length ? <ul className="list-disc space-y-0.5 pl-4 text-[13px]">{b.violation_problems.map((c) => <li key={c}>{c}</li>)}</ul> : <p className="text-[13px] text-ink-3">None.</p>}
          </div>
        </div>
        {!b.accepted && b.rejection_reason && <p className="text-[13px] text-ink-2"><span className="font-medium text-ink">Why the claim was rejected: </span>{b.rejection_reason}</p>}
        <p className="rounded-md border border-line bg-surface-2/60 p-2.5 text-xs text-ink-2">
          The records check matches words and recorded facts (media type, CTA, language). A fact it confirms shows the claim describes the ad correctly;
          it does not prove the requirement was broken. Uncertain claims stay on hold until a person decides.
        </p>
        {b.human_decision && (
          <p className="text-[13px]"><span className="font-medium">Latest decision:</span> {b.human_decision.decision} by {b.human_decision.reviewer}, {shortTime(b.human_decision.created_at)}. “{b.human_decision.note}”</p>
        )}
      </PanelBody>
      <ReviewDialog block={b} open={open} onOpenChange={setOpen} onDone={onDecided} />
    </Panel>
  );
}

function Recommendations({ items }: { items: CreativeRec[] }) {
  if (!items.length) return <EmptyState title="No creative recommendations">The decisions in this dataset did not propose a creative change.</EmptyState>;
  return (
    <ul className="divide-y divide-line">{items.map((r, i) => (
      <li key={i} className="px-4 py-2.5 text-[13px]">
        <div className="flex flex-wrap items-center gap-2"><Mono>{r.ad_variant_id}</Mono><span className="text-xs text-ink-3">{r.element}</span>
          <Link to={`/audit/${r.case_id}`} className="ml-auto font-mono text-xs text-accent hover:underline">{r.case_id}</Link></div>
        <p className="mt-0.5">{r.proposed_change}</p>
        {r.reason && <p className="text-xs text-ink-2">{r.reason}</p>}
      </li>))}</ul>
  );
}

function Body({ data }: { data: C }) {
  const [sp, setSp] = useSearchParams();
  const [filter, setFilter] = useState<Filter>(data.queue.length ? "queue" : "all");
  const [outcome, setOutcome] = useState<{ before: PlanView; after: PlanView; decision: string; block: string } | null>(null);
  const list = useMemo(() => data.blocks.filter(FILTERS[filter]), [data.blocks, filter]);
  const selectedId = sp.get("block") ?? list[0]?.block_id;
  const selected = data.blocks.find((b) => b.block_id === selectedId);
  const count = (f: Filter) => data.blocks.filter(FILTERS[f]).length;

  return (
    <>
      <MetricStrip className="mb-4" metrics={[
        { label: "Needs a person", kind: "check", value: data.queue.length, tone: data.queue.length ? "warning" : undefined,
          detail: data.queue.length ? "ads held until decided" : "nothing waiting",
          definition: "Claims the records neither support nor contradict (UNCERTAIN). The ad is held unfunded until a person decides." },
        { label: "Keeping an ad out", kind: "check", value: data.blocks.filter((b) => b.blocks_funding).length,
          detail: "claims in force now", definition: "Claims that currently exclude an ad from a market (blocks in force)." },
        { label: "Rejected automatically", kind: "check", value: count("rejected"), detail: "no effect on money",
          definition: "Claims whose quote did not match the source, or that the records contradict. They change nothing." },
        { label: "Claims checked", value: data.blocks.length, detail: `${data.history.length} reviewer decision${data.history.length === 1 ? "" : "s"} recorded`,
          definition: "Every claim a model review made that an ad breaks a client rule. Every reviewer decision is kept; the latest per claim applies." },
      ]} />

      {outcome && (
        <div role="status" className="mb-4 rounded-lg border border-accent bg-accent-soft p-3 text-[13px]">
          <p className="font-medium">Decision recorded on <Mono>{outcome.block}</Mono>: {outcome.decision}. The request was re-planned.</p>
          <p className="mt-0.5 text-ink-2">Before: {planText(outcome.before)}</p>
          <p className="text-ink-2">After: {planText(outcome.after)}</p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Panel className="self-start">
          <div className="border-b border-line p-2">
            <Segmented label="Claims shown" value={filter} onChange={(f) => { setFilter(f); setSp({}, { replace: true }); }} className="flex w-full flex-wrap" options={[
              { value: "queue", label: `Queue ${count("queue")}` }, { value: "all", label: `All ${data.blocks.length}` },
              { value: "applied", label: "Applied" }, { value: "rejected", label: "Rejected" }, { value: "decided", label: "Decided" }]} />
          </div>
          {list.length === 0 ? <EmptyState title={filter === "queue" ? "The review queue is empty" : "No claims in this group"}>
            {filter === "queue" ? "Every accepted claim is either supported or contradicted by the records, or a reviewer has decided it." : "Choose another group."}</EmptyState> : (
            <ul role="listbox" aria-label="Compliance claims" className="max-h-[70vh] overflow-y-auto">
              {list.map((b) => (
                <li key={b.block_id} role="option" aria-selected={b.block_id === selectedId}>
                  <button type="button" onClick={() => setSp({ block: b.block_id }, { replace: true })}
                    className={cn("block w-full cursor-pointer border-b border-line px-3 py-2.5 text-left", b.block_id === selectedId ? "bg-accent-soft" : "hover:bg-surface-2/60")}>
                    <span className="flex items-center justify-between gap-2"><Mono className="truncate">{b.ad_variant_id} · {b.scope_id}</Mono><Status state={b.routing} /></span>
                    <span className="mt-0.5 block truncate text-xs text-ink-2">{b.case_id} · {b.requirement_quote}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {selected ? <ClaimDetail key={selected.block_id} b={selected} onDecided={setOutcome} />
          : <Panel><EmptyState title="Select a claim">Choose a claim on the left to inspect its evidence.</EmptyState></Panel>}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader title="Review history" description="Every decision, newest first. The model's original finding is never edited." />
          {data.history.length === 0 ? <EmptyState title="No reviewer decisions yet">Decisions recorded on a claim appear here with their explanation.</EmptyState> : (
            <ul className="divide-y divide-line">{[...data.history].reverse().map((h) => (
              <li key={h.id} className="px-4 py-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{h.decision === "uphold" ? "Upheld" : "Overturned"}</span>
                  <Mono className="text-ink-2">{h.block_id}</Mono><span className="ml-auto text-xs text-ink-3">{shortTime(h.created_at)} · {h.reviewer}</span></div>
                <p className="mt-0.5 text-ink-2">{h.note}</p>
              </li>))}</ul>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="Creative recommendations" description="Changes the decisions propose, with the ad copy they refer to." />
          <Recommendations items={data.recommendations} />
        </Panel>
      </div>
    </>
  );
}

export default function Compliance() {
  const q = useCompliance();
  return (
    <>
      <PageHeader title="Compliance"
        description="Claims that an ad breaks one of the client’s rules, and what each claim was allowed to do to the budget."
        guide={{
          what: "Each claim a model review made, the exact rule it quotes, and two independent checks: does the quote match the rule, and do the ad’s own records back the claim?",
          why: "A model can misquote a rule or describe an ad wrongly. A claim can affect money only after both checks pass; if the records can’t tell, the ad’s money is held, never moved elsewhere.",
          next: "Work through the queue: read the rule, the claim and the creative, then uphold or overturn it with a short note.",
        }} />
      <QueryView query={q} label="Loading compliance claims">{(d) => <Body data={d} />}</QueryView>
    </>
  );
}

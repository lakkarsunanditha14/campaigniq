import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState, QueryView } from "@/components/feedback";
import { KV, Mono, PageHeader, Quote, SectionLabel } from "@/components/page";
import { Status } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Table, Td, Th } from "@/components/ui/table";
import type { CampaignDetail, CaseDetail } from "@/lib/api";
import { byId, cn, money, num, OBJECTIVE_LABEL, shortDate } from "@/lib/format";
import { useCampaign, useCaseDetail } from "@/lib/queries";

/** The brief is shown as text: headings and bullet lines are recognised, nothing is interpreted as HTML. */
/** Inline **bold** and `code`, as React elements: the brief is data and is never injected as HTML. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return <>{parts.map((p, i) => p.startsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong>
    : p.startsWith("`") ? <code key={i} className="font-mono text-[12px]">{p.slice(1, -1)}</code> : p)}</>;
}

function BriefText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-ink">
      {text.split("\n").filter((l) => l.trim()).map((line, i) => {
        const h = line.match(/^#+\s*(.*)$/);
        if (h) return <p key={i} className={cn("font-semibold", i > 0 && "pt-2")}><Inline text={h[1]} /></p>;
        const b = line.match(/^\s*[-*]\s+(.*)$/);
        if (b) return <p key={i} className="pl-3 before:-ml-3 before:mr-1.5 before:text-ink-3 before:content-['–']"><Inline text={b[1]} /></p>;
        const q = line.match(/^\s*>\s?(.*)$/);
        if (q) return <p key={i} className="border-l-2 border-line pl-2.5 text-ink-2"><Inline text={q[1]} /></p>;
        return <p key={i}><Inline text={line} /></p>;
      })}
    </div>
  );
}

function RequestDetail({ c }: { c: CaseDetail }) {
  const fundable = c.pairs_eligible.filter((p) => p.fundable);
  const notFundable = c.pairs_eligible.filter((p) => !p.fundable);
  return (
    <div className="space-y-4">
      <KV items={[
        ["Question", c.question], ["Evidence cutoff", shortDate(c.as_of)], ["Decision deadline", shortDate(c.decision_deadline)],
        ["Available budget", money(c.budget_usd)], ["Primary metric", OBJECTIVE_LABEL[c.objective] ?? c.objective],
        ["Secondary metric", <Mono>{c.secondary_rule}</Mono>], ["Success event", c.success_event],
      ]} />
      <div>
        <SectionLabel>Recommended allocation</SectionLabel>
        {c.allocations.length === 0 ? <p className="text-[13px] text-ink-2">Nothing funded: no eligible ad passed the guardrail with settled results.</p> : (
          <Table><thead><tr><Th>Ad</Th><Th>Market</Th><Th className="text-right">Amount</Th></tr></thead>
            <tbody>{c.allocations.map((a) => {
              const s = c.scopes.find((x) => x.id === a.scope);
              return <tr key={a.ad + a.scope}><Td className="font-mono text-xs">{a.ad}</Td><Td>{s ? `${s.market} · ${s.placement}` : a.scope}</Td>
                <Td className="text-right font-medium tabular">{money(a.usd)}</Td></tr>;
            })}
              <tr><Td className="text-ink-2" colSpan={2}>Unallocated</Td><Td className="text-right tabular text-ink-2">{money(c.unallocated_usd)}</Td></tr></tbody></Table>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <SectionLabel>Eligible for funding ({fundable.length})</SectionLabel>
          <ul className="space-y-1 text-[13px]">{fundable.map((p) => (
            <li key={p.ad + p.scope} className="flex justify-between gap-2"><Mono>{p.ad} · {p.scope}</Mono>
              <span className="text-ink-2 tabular">{p.secondary_pct == null ? p.secondary_status : `${num(p.secondary_pct, 2)}%`}</span></li>))}
            {!fundable.length && <li className="text-ink-3">None.</li>}</ul>
        </div>
        <div>
          <SectionLabel>Not eligible ({notFundable.length + c.pairs_ineligible.length})</SectionLabel>
          <ul className="space-y-1 text-[13px]">
            {notFundable.map((p) => <li key={p.ad + p.scope} className="flex justify-between gap-2"><Mono>{p.ad} · {p.scope}</Mono>
              <span className="text-ink-2">{p.meets_limit === false ? "fails guardrail" : p.outcome_status === "pending" ? "results pending" : "not settled"}</span></li>)}
            {c.pairs_ineligible.map((p) => <li key={`i${p.ad}${p.scope}`} className="flex justify-between gap-2"><Mono>{p.ad} · {p.scope}</Mono>
              <span className="text-ink-2">market not eligible</span></li>)}
            {!notFundable.length && !c.pairs_ineligible.length && <li className="text-ink-3">None.</li>}
          </ul>
        </div>
      </div>
      {c.compliance.length > 0 && (
        <div>
          <SectionLabel>Compliance restrictions</SectionLabel>
          <ul className="space-y-1.5 text-[13px]">{c.compliance.map((b) => (
            <li key={b.block_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Mono>{b.ad_variant_id} · {b.scope_id}</Mono><Status state={b.routing} />
              <span className="text-ink-2">{b.blocks_funding ? "excluded from funding" : b.accepted ? "allowed after review" : "claim rejected; no effect"}</span>
            </li>))}</ul>
        </div>
      )}
      <div>
        <SectionLabel>Decision rationale</SectionLabel>
        <p className="rounded-md bg-surface-2 p-3 text-[13px] leading-relaxed">{c.rationale}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="primary"><Link to={`/budget?case=${c.case_id}`}>Open in Budget Optimizer</Link></Button>
        <Button asChild size="sm"><Link to={`/audit/${c.case_id}`}>Decision audit</Link></Button>
      </div>
    </div>
  );
}

function Workspace({ c }: { c: CampaignDetail }) {
  const cases = [...c.case_list].sort((a, b) => byId(a.case_id, b.case_id));
  const [sel, setSel] = useState(c.latest_case_id);
  const detail = useCaseDetail(sel);
  const clientAds = c.ad_list.filter((a) => a.source === "campaign");
  return (
    <>
      <PageHeader title={c.brand ?? c.campaign_id}
        description={<>{c.title} · <span className="font-mono">{c.campaign_id}</span> · {OBJECTIVE_LABEL[c.objective] ?? c.objective} · guardrail <span className="font-mono">{c.secondary_rule}</span></>}
        actions={<><Status state={c.status} /><Button asChild variant="primary"><Link to={`/budget?case=${c.latest_case_id}`}>Optimize latest request</Link></Button></>} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Panel>
            <PanelHeader title="Decision requests" description={`${cases.length} requests between ${shortDate(c.first_decision)} and ${shortDate(c.last_decision)}. Select one to inspect it.`} />
            <Table>
              <thead><tr><Th>Request</Th><Th>Cutoff</Th><Th className="text-right">Available</Th><Th className="text-right">Recommended</Th><Th className="text-right">Unallocated</Th><Th>Status</Th></tr></thead>
              <tbody>{cases.map((r) => (
                <tr key={r.case_id} onClick={() => setSel(r.case_id)} aria-selected={sel === r.case_id}
                  className={cn("cursor-pointer", sel === r.case_id ? "bg-accent-soft" : "hover:bg-surface-2/60")}>
                  <Td><button type="button" className="cursor-pointer font-mono text-xs text-accent" onClick={() => setSel(r.case_id)}>{r.case_id}</button></Td>
                  <Td className="text-ink-2">{shortDate(r.as_of)}</Td>
                  <Td className="text-right tabular">{money(r.budget_usd)}</Td><Td className="text-right tabular">{money(r.allocated_usd)}</Td>
                  <Td className="text-right tabular text-ink-2">{money(r.unallocated_usd)}</Td>
                  <Td>{r.needs_review ? <Status state="human_review" /> : !r.allocations.length ? <Status state="unfunded" /> : <Status state={r.validation} />}</Td>
                </tr>))}</tbody>
            </Table>
          </Panel>
          <Panel>
            <PanelHeader title={<>Request <span className="font-mono">{sel}</span></>} />
            <PanelBody><QueryView query={detail}>{(d) => <RequestDetail c={d} />}</QueryView></PanelBody>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel>
            <PanelHeader title="Client brief" />
            <PanelBody className="max-h-96 overflow-y-auto">{c.brief_markdown ? <BriefText text={c.brief_markdown} />
              : <EmptyState title="No brief on file">The dataset has no brief for this campaign; requirements come from the request records only.</EmptyState>}</PanelBody>
          </Panel>
          <Panel>
            <PanelHeader title="Markets and placements" />
            <PanelBody><KV items={[["Markets", c.markets.join(", ") || "–"], ["Placements", c.placements.join(", ") || "–"]]} /></PanelBody>
          </Panel>
          <Panel>
            <PanelHeader title={`Advertisements (${clientAds.length})`} description={`${c.peer_ads} peer ads are used as context and never funded.`} />
            <ul className="divide-y divide-line">{clientAds.map((a) => (
              <li key={a.ad_id} className="px-4 py-2.5">
                <div className="flex items-center justify-between gap-2"><Mono>{a.ad_id}</Mono><span className="text-xs text-ink-3">{a.media}{a.cta ? ` · ${a.cta}` : ""}</span></div>
                {a.copy && <Quote className="mt-1 text-ink-2">{a.copy}</Quote>}
              </li>))}</ul>
          </Panel>
        </div>
      </div>
    </>
  );
}

export default function CampaignWorkspace() {
  const { id = "" } = useParams();
  const q = useCampaign(id);
  return <QueryView query={q} label="Loading the campaign">{(c) => <Workspace c={c} />}</QueryView>;
}

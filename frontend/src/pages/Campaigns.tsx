import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { LoadState, PageHeader, StateBadge } from "@/components/common";
import { Card, CardContent, Input, Segmented, Select, Table, Td, Th } from "@/components/ui/primitives";
import { api, useApi } from "@/lib/api";
import { caseNo, money, OBJECTIVE_LABEL } from "@/lib/format";

type Filter = "all" | "unfunded" | "needs_review" | "held";

export default function Campaigns() {
  const camps = useApi(api.campaigns, []);
  const cases = useApi(api.cases, []);
  const [q, setQ] = useState("");
  const [campaign, setCampaign] = useState("all");
  const [filter, setFilter] = useState<Filter>("all");
  const brand = useMemo(() => Object.fromEntries((camps.data?.items ?? []).map((c) => [c.campaign_id, c.brand ?? c.campaign_id])), [camps.data]);

  const rows = useMemo(() => (cases.data?.items ?? []).filter((c) =>
    (campaign === "all" || c.campaign_id === campaign) &&
    (filter === "all" || (filter === "unfunded" && c.allocations.length === 0) ||
      (filter === "needs_review" && c.needs_review) || (filter === "held" && c.unallocated_usd > 0)) &&
    (!q || `${c.case_id} ${brand[c.campaign_id]} ${c.question} ${c.allocations.map((a) => a.ad).join(" ")}`.toLowerCase().includes(q.toLowerCase())),
  ).sort((a, b) => caseNo(a.case_id) - caseNo(b.case_id)), [cases.data, campaign, filter, q, brand]);

  return (
    <>
      <PageHeader title="Campaign Explorer" description="Every decision request with its plan. Open a campaign for its brief and ads, or a request for the full evidence." />
      <LoadState loading={camps.loading || cases.loading} error={camps.error ?? cases.error} onRetry={() => { camps.reload(); cases.reload(); }}>
        {camps.data && cases.data && (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              {camps.data.items.map((c) => (
                <Link key={c.campaign_id} to={`/campaigns/${c.campaign_id}`} className="block rounded-lg border border-line bg-surface p-4 hover:border-ink-3">
                  <div className="text-xs text-ink-2">{c.campaign_id}</div>
                  <div className="mt-0.5 font-semibold">{c.brand}</div>
                  <div className="text-sm text-ink-2">{c.title.split("·")[1]?.trim()}</div>
                  <div className="mt-3 flex items-baseline justify-between text-sm">
                    <span className="text-ink-2">{OBJECTIVE_LABEL[c.objective]}</span>
                    <span className="tabular">{money(c.allocated_usd)} / {money(c.budget_usd)}</span>
                  </div>
                </Link>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3" role="search">
              <div className="relative w-64">
                <Search aria-hidden className="absolute left-2.5 top-2.5 size-4 text-ink-3" />
                <Input aria-label="Search requests" placeholder="Search requests, ads, questions" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
              </div>
              <Select aria-label="Campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                <option value="all">All campaigns</option>
                {camps.data.items.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.brand}</option>)}
              </Select>
              <Segmented label="Request filter" value={filter} onChange={setFilter} options={[
                { value: "all", label: "All" }, { value: "held", label: "Budget held back" },
                { value: "unfunded", label: "Nothing funded" }, { value: "needs_review", label: "Needs review" }]} />
              <span className="text-sm text-ink-2" aria-live="polite">{rows.length} of {cases.data.total} requests</span>
            </div>

            <Card>
              <CardContent className="pt-3">
                <Table>
                  <thead><tr><Th>Request</Th><Th>Campaign</Th><Th className="text-right">Budget</Th><Th>Plan</Th><Th className="text-right">Held back</Th><Th>Tests</Th><Th>Checks</Th><Th /></tr></thead>
                  <tbody>{rows.map((c) => (
                    <tr key={c.case_id}>
                      <Td className="font-mono text-xs">{c.case_id}</Td>
                      <Td>{brand[c.campaign_id]}</Td>
                      <Td className="text-right tabular">{money(c.budget_usd)}</Td>
                      <Td>{c.allocations.length ? <ul className="space-y-0.5">{c.allocations.map((a) => (
                        <li key={a.ad + a.scope} className="whitespace-nowrap text-xs"><span className="font-mono">{a.ad} · {a.scope}</span> <span className="tabular font-medium">{money(a.usd)}</span></li>))}</ul>
                        : <span className="text-xs text-ink-2">Nothing funded</span>}
                        {c.booking_mode !== "split" && <div className="mt-1 text-xs text-ink-2">Signed booking considered</div>}</Td>
                      <Td className="text-right tabular">{money(c.unallocated_usd)}</Td>
                      <Td><div className="flex flex-wrap gap-1">{c.tests.map((t, i) => <StateBadge key={i} state={t} />)}</div></Td>
                      <Td><div className="flex flex-wrap gap-1"><StateBadge state={c.validation} />{c.needs_review && <StateBadge state="human_review" />}</div></Td>
                      <Td><Link className="text-sm font-medium text-accent hover:underline" to={`/evidence/${c.case_id}`}>Evidence</Link></Td>
                    </tr>))}</tbody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </LoadState>
    </>
  );
}

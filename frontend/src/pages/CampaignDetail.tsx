import { ArrowLeft, Film, Image as ImageIcon, Type } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { LoadState, PageHeader, StatTile, StateBadge } from "@/components/common";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, Td, Th } from "@/components/ui/primitives";
import { api, useApi } from "@/lib/api";
import { caseNo, money, OBJECTIVE_LABEL } from "@/lib/format";

const MEDIA_ICON: Record<string, typeof Film> = { video: Film, image: ImageIcon };

/** Minimal, safe rendering of the brief: text only (React escapes it), headings and bullets recognised. */
function Brief({ md }: { md: string }) {
  return (
    <div className="space-y-1.5 text-sm">
      {md.split("\n").map((line, i) => {
        const t = line.replace(/\*\*|`/g, "");
        if (line.startsWith("# ")) return null;
        if (line.startsWith("## ")) return <h3 key={i} className="pt-2 text-xs font-semibold uppercase tracking-wide text-ink-2">{t.slice(3)}</h3>;
        if (line.startsWith("> ")) return <p key={i} className="rounded bg-surface-2 px-2 py-1 text-xs text-ink-2">{t.slice(2)}</p>;
        if (line.startsWith("- ")) return <p key={i} className="pl-3 text-ink">• {t.slice(2)}</p>;
        return t.trim() ? <p key={i} className="text-ink">{t}</p> : null;
      })}
    </div>
  );
}

export default function CampaignDetail() {
  const { id = "" } = useParams();
  const { data, error, loading, reload } = useApi(() => api.campaign(id), [id]);
  return (
    <>
      <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink"><ArrowLeft aria-hidden className="size-4" />Campaign Explorer</Link>
      <PageHeader title={data ? `${data.brand}` : id} description={data ? data.title.split("·")[1]?.trim() : "Campaign"} />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile label="Objective" value={<span className="text-base">{OBJECTIVE_LABEL[data.objective]}</span>} note={<span className="font-mono">{data.success_event}</span>} />
              <StatTile label="Guardrail" value={<span className="block break-all font-mono text-sm">{data.secondary_rule}</span>} />
              <StatTile label="Allocated" value={money(data.allocated_usd)} note={`of ${money(data.budget_usd)} across ${data.cases} requests`} />
              <StatTile label="Funded placements" value={data.funded_pairs} note={`${data.ads} campaign ads, ${data.peer_ads} peer ad`} />
            </div>
            <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
              <Card>
                <CardHeader><div><CardTitle>Campaign brief</CardTitle><CardDescription>As stored in the dataset.</CardDescription></div></CardHeader>
                <CardContent>{data.brief_markdown ? <Brief md={data.brief_markdown} /> : <p className="text-sm text-ink-2">No brief on file.</p>}</CardContent>
              </Card>
              <Card>
                <CardHeader><div><CardTitle>Ads</CardTitle><CardDescription>Copy and call to action; peer ads are competitors shown for context only.</CardDescription></div></CardHeader>
                <CardContent className="space-y-3">
                  {data.ad_list.map((a) => {
                    const Icon = MEDIA_ICON[a.media] ?? Type;
                    return (
                      <div key={a.ad_id} className="flex gap-3 rounded-md border border-line p-3">
                        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs">{a.ad_id}</span>
                            <Badge>{a.media === "text only" ? "no media file" : a.media}</Badge>
                            {a.source === "peer" && <Badge>peer: {a.brand}</Badge>}
                          </div>
                          <p className="mt-1 text-sm">{a.copy}</p>
                          {a.cta && <p className="mt-1 text-xs text-ink-2">Button: {a.cta}</p>}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
            <Card>
              <CardHeader><div><CardTitle>Decision requests</CardTitle></div></CardHeader>
              <CardContent>
                <Table>
                  <thead><tr><Th>Request</Th><Th className="text-right">Budget</Th><Th className="text-right">Allocated</Th><Th>Tests</Th><Th>Checks</Th><Th /></tr></thead>
                  <tbody>{[...data.case_list].sort((a, b) => caseNo(a.case_id) - caseNo(b.case_id)).map((c) => (
                    <tr key={c.case_id}>
                      <Td className="font-mono text-xs">{c.case_id}</Td>
                      <Td className="text-right tabular">{money(c.budget_usd)}</Td>
                      <Td className="text-right tabular">{money(c.allocated_usd)}</Td>
                      <Td><div className="flex flex-wrap gap-1">{c.tests.map((t, i) => <StateBadge key={i} state={t} />)}</div></Td>
                      <Td><div className="flex flex-wrap gap-1"><StateBadge state={c.validation} />{c.needs_review && <StateBadge state="human_review" />}</div></Td>
                      <Td className="text-right"><Link className="text-sm font-medium text-accent hover:underline" to={`/evidence/${c.case_id}`}>Evidence</Link></Td>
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

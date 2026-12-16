// Typed client for the CampaignIQ API. Shapes mirror backend/campaigniq_api (engine results, reshaped only).
import { useCallback, useEffect, useRef, useState } from "react";

export type Allocation = { ad_variant_id: string; scope: { scope_id: string }; allocation_usd: number };
export type PlanView = { allocations: [string, string, number][]; unallocated_budget_usd: number; budget_usd: number };

export type Summary = {
  cases: number; budget_usd: number; allocated_usd: number; unallocated_usd: number; allocated_share: number | null;
  funded_pairs: number; unfunded_cases: number; test_verdicts: Record<string, number>;
  compliance_states: Record<string, number>; needs_review: number; validation: Record<string, number>;
  booking_modes: Record<string, number>;
};

export type Run = {
  id: string; created_at: string; trigger: string; mode: string; dataset_hash: string; engine_hash: string;
  decisions_hash: string; status: string; seconds: number; summary: Summary;
};

export type CampaignSummary = {
  campaign_id: string; brand: string | null; title: string; objective: string; success_event: string;
  secondary_rule: string; cases: number; ads: number; peer_ads: number; budget_usd: number; allocated_usd: number;
  unallocated_usd: number; funded_pairs: number; test_verdicts: Record<string, number>;
  compliance_states: Record<string, number>;
};

export type CaseRow = {
  case_id: string; campaign_id: string; objective: string; as_of: string; budget_usd: number; allocated_usd: number;
  unallocated_usd: number; allocations: { ad: string; scope: string; usd: number }[]; booking_mode: string;
  validation: string; tests: string[]; compliance_blocks: number; needs_review: boolean; question: string;
};

export type CampaignDetail = CampaignSummary & {
  brief_markdown: string | null;
  ad_list: { ad_id: string; brand: string; source: string; copy: string | null; cta: string | null; media: string }[];
  case_list: CaseRow[];
};

export type Arm = {
  arm_id: string; ads: string[]; deliveries: string[]; scope: string; spend_usd: number | null; outcomes: number | null;
  outcome_status: string; primary: Record<string, number | null>; secondary_pct: number | null;
  secondary_counts: string | null; secondary_status: string; meets_limit: boolean | null; assignment: string;
  changed_element: string;
};

export type Interpretation = {
  observed_leader: string | null; observed_leader_basis: string | null; statistically_significant: boolean | null;
  significant_winner: string | null; causal_conclusion: string; funding: string;
};

export type Statistics = {
  verdict: string; winner_arm?: string | null; reason?: string; alpha?: number;
  primary?: { test: string; p_value: number | null; rate_ratio: number | null; ci95: [number, number] | null;
    cost_per_outcome_change_pct?: number | null; power_at_observed_effect?: number | null;
    min_detectable_ratio?: number | null; outcomes_per_arm_for_20pct?: number | null };
  secondary?: { test: string; p_value: number | null;
    arms?: Record<string, { rate_pct: number; ci95_pct: [number, number]; within_limit: boolean; within_limit_whole_interval: boolean }> } | null;
  interpretation?: Interpretation;
};

export type Experiment = {
  comparison_id: string; case_id: string; campaign_id: string; objective: string; secondary_rule: string;
  reported_on: string; held_fixed_note: string; arms: Arm[]; statistics: Statistics;
};
export type PackTest = Pick<Experiment, "comparison_id" | "reported_on" | "held_fixed_note" | "arms" | "statistics">;

export type Decision = { id: number; block_id: string; decision: "uphold" | "overturn"; note: string; reviewer: string; created_at: string };

export type Block = {
  block_id: string; case_id: string; campaign_id: string; ad_variant_id: string; scope_id: string;
  requirement_source: string; requirement_quote: string; requirement_status: string; requirement_id: string | null;
  requirement_text: string | null; conflict: string; violation_state: string; violation_problems: string[];
  checked: string[]; record_support: number | null; accepted: boolean; quote_accepted: boolean; blocks_funding: boolean;
  rejection_reason: string | null;
  routing: "verified_automatically" | "rejected_automatically" | "human_review" | "human_decided";
  human_decision: Decision | null; review_source: string;
};

export type Compliance = { blocks: Block[]; queue: Block[]; states: Record<string, number>; statuses: Record<string, number>; history: Decision[] };

export type Segment = { id: string; window: string; start_ms: number; end_ms: number; playbacks_start: number; playbacks_end: number; cta_clicks: number | null; cta_per_100_playbacks?: number | null };

export type Evidence = {
  case_id: string; campaign_id: string; question: string; as_of: string; decision_deadline: string; objective: string;
  success_event: string; budget_usd: number; secondary_rule: string;
  output: { allocations: Allocation[]; unallocated_budget_usd: string; decision_metrics: unknown[];
    creative_recommendations: unknown[]; comparisons: unknown[]; evidence_refs: unknown[]; rationale: string };
  tool_calls: string[]; allocation_trace: string[]; booking_mode: string;
  evidence: {
    scopes: { id: string; market: string; audience: string; placement: string; eligible: boolean; scope_cap_usd: number | string | null }[];
    pairs_eligible: Record<string, unknown>[]; pairs_ineligible_context: Record<string, unknown>[];
    ad_limits: { id: string; scope: string; ad: string; max_spend_usd: number | null; remaining_capacity: number | null; effective_on: string; reason: string }[];
    completed_ab_tests: PackTest[] | null;
    video_segments: { delivery: string; ad: string; segments: Segment[] }[] | null;
    peer_ads: Record<string, unknown>[] | null;
    ads: { ad: string; source: string; brand: string; copy: string | null; cta: string | null; media: string }[];
    signed_booking_options: Record<string, unknown>[] | null;
    brief: string | null;
  };
  compliance_blocks: (Record<string, unknown> & { block_id: string })[];
  overturned_blocks: string[];
  uncertainty: Record<string, unknown>;
  validation: { status: string; problems: string[]; review_notes: string[] };
  assembler_notes: string[]; review_source: string;
  provenance: { run_id: string; dataset_hash: string; engine_hash: string; review_source: string; synthetic_demo_data: boolean };
  human_decisions: Decision[];
};

export type Health = {
  status: string; version: string; mode: string; live_review: { available: boolean; reason: string };
  synthetic_demo_data: boolean; cases: number; current_run_id: string; engine_hash: string; dataset_hash: string; uptime_s: number;
};

export type Page<T> = { items: T[]; total: number; limit: number; offset: number };

export type Simulation = {
  case_id: string; overrides: Record<string, unknown>; baseline: PlanView; scenario: PlanView; changed: boolean;
  scenario_rationale: string; validation: { status: string; problems: string[] }; note: string;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? `request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return body as T;
}

export const api = {
  health: () => request<Health>("/api/health"),
  overview: () => request<{ run: Run; summary: Summary; campaigns: CampaignSummary[]; mode: string; synthetic_demo_data: boolean; review_queue: number }>("/api/overview"),
  campaigns: () => request<Page<CampaignSummary>>("/api/campaigns?limit=100"),
  campaign: (id: string) => request<CampaignDetail>(`/api/campaigns/${encodeURIComponent(id)}`),
  cases: () => request<Page<CaseRow>>("/api/cases?limit=100"),
  experiments: () => request<Page<Experiment>>("/api/experiments?limit=100"),
  compliance: () => request<Compliance>("/api/compliance"),
  evidence: (id: string) => request<Evidence>(`/api/evidence/${encodeURIComponent(id)}`),
  runs: () => request<Page<Run> & { current_run_id: string }>("/api/runs?limit=100"),
  usage: () => request<{ mode: string; by_model: { model: string; mode: string; calls: number; input_tokens: number; output_tokens: number }[]; model_calls: number; note: string }>("/api/usage"),
  simulate: (body: { case_id: string; budget_usd?: number; secondary_limit_pct?: number; exclude_pairs?: [string, string][] }) =>
    request<Simulation>("/api/simulate", { method: "POST", body: JSON.stringify(body) }),
  review: (blockId: string, decision: "uphold" | "overturn", note: string) =>
    request<{ block_id: string; decision: string; run_id: string; plan_before: PlanView; plan_after: PlanView }>(
      `/api/reviews/${encodeURIComponent(blockId)}`, { method: "POST", body: JSON.stringify({ decision, note }) }),
  startAnalysis: (case_id: string) =>
    request<{ job_id: string; status: string }>("/api/analysis", { method: "POST", body: JSON.stringify({ case_id, mode: "engine" }) }),
  job: (id: string) => request<{ id: string; status: string; error: string | null; result: Evidence | null; created_at: string; finished_at: string | null }>(`/api/analysis/${encodeURIComponent(id)}`),
};

/** Load data; on refetch keep the previous data on screen (no skeleton flash). */
export function useApi<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(() => {
    const n = ++seq.current;
    setLoading(true);
    run().then((d) => { if (n === seq.current) { setData(d); setError(null); } })
      .catch((e: unknown) => { if (n === seq.current) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (n === seq.current) setLoading(false); });
  }, [run]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload };
}

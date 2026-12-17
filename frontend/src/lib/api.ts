// Typed client for the CampaignIQ API. Shapes mirror backend/campaigniq_api: engine results, reorganised only.

export type PlanView = { allocations: [string, string, number][]; unallocated_budget_usd: number; budget_usd: number };
export type Allocation = { ad_variant_id: string; scope: { scope_id: string }; allocation_usd: number };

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

export type CaseRow = {
  case_id: string; campaign_id: string; objective: string; as_of: string; budget_usd: number; allocated_usd: number;
  unallocated_usd: number; allocations: { ad: string; scope: string; usd: number }[]; booking_mode: string;
  validation: string; tests: string[]; compliance_blocks: number; needs_review: boolean; question: string;
};

export type CampaignStatus = "review" | "repaired" | "unfunded" | "held_back" | "allocated";

export type CampaignSummary = {
  campaign_id: string; brand: string | null; title: string; objective: string; success_event: string;
  secondary_rule: string; cases: number; ads: number; peer_ads: number; budget_usd: number; allocated_usd: number;
  unallocated_usd: number; funded_pairs: number; test_verdicts: Record<string, number>;
  compliance_states: Record<string, number>; markets: string[]; placements: string[]; first_decision: string;
  last_decision: string; latest_case_id: string; latest: CaseRow; needs_review: number; status: CampaignStatus;
};

export type AdRecord = { ad_id: string; brand: string; source: string; copy: string | null; cta: string | null; media: string };

export type CampaignDetail = CampaignSummary & { brief_markdown: string | null; ad_list: AdRecord[]; case_list: CaseRow[] };

export type Overview = {
  run: Run; summary: Summary; mode: string; synthetic_demo_data: boolean;
  unique_campaigns: number; decision_requests: number;
  latest_requests: { budget_usd: number; allocated_usd: number; unallocated_usd: number; utilization: number | null };
  all_requests: { budget_usd: number; allocated_usd: number; unallocated_usd: number; allocated_share: number | null;
    funded_pairs: number; unfunded_cases: number };
  experiments: { unique: number; verdicts: Record<string, number> };
  compliance: { blocks: number; states: Record<string, number>; awaiting_review: number; blocking_funding: number };
  validation: Record<string, number>;
  campaigns: CampaignSummary[]; attention: { campaign_id: string; brand: string | null; reasons: string[] }[];
  recent: CaseRow[];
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
  reported_on: string; held_fixed_note: string; arms: Arm[]; statistics: Statistics; plan: SamplePlan | null;
};

export type PlanRow = {
  label: string; kind: "observed" | "target"; ratio: number; outcomes_per_arm: number; extra_outcomes: number;
  extra_spend_usd: number | null; enough_now: boolean;
  arms: { arm_id: string; have: number; extra: number; cost_per_outcome: number | null; extra_spend_usd: number | null }[];
};
export type SamplePlan = { alpha: number; power: number; rows: PlanRow[] };
export type PackTest = Pick<Experiment, "comparison_id" | "reported_on" | "held_fixed_note" | "arms" | "statistics">;

export type Decision = { id: number; block_id: string; decision: "uphold" | "overturn"; note: string; reviewer: string; created_at: string };

export type Routing = "verified_automatically" | "rejected_automatically" | "human_review" | "human_decided";

export type Block = {
  block_id: string; case_id: string; campaign_id: string; ad_variant_id: string; scope_id: string;
  requirement_source: string; requirement_quote: string; requirement_status: string; requirement_id: string | null;
  requirement_text: string | null; conflict: string; violation_state: string; violation_problems: string[];
  checked: string[]; record_support: number | null; accepted: boolean; quote_accepted: boolean; blocks_funding: boolean;
  rejection_reason: string | null; routing: Routing; human_decision: Decision | null; review_source: string;
};

export type CreativeRec = { case_id: string; campaign_id: string; ad_variant_id?: string; element?: string; proposed_change?: string;
  reference?: string; reason?: string; source_id?: string };

export type Compliance = { blocks: Block[]; queue: Block[]; states: Record<string, number>; statuses: Record<string, number>;
  history: Decision[]; recommendations: CreativeRec[] };

export type ProposedTest = {
  case_id: string; campaign_id: string; status: string; arms?: string[]; varied?: string[]; held_fixed?: string[];
  decision_rule?: string; estimated_cost_usd?: number | null; available_for_test_usd?: number | null; fits_budget?: boolean | null;
  sample_per_arm?: number | null; estimated_result_date?: string | null; fits_deadline?: boolean | null; stage?: string | null;
};

export type Segment = { id: string; window: string; start_ms: number; end_ms: number; playbacks_start: number; playbacks_end: number; cta_clicks: number | null };

export type Scope = { id: string; market: string; audience: string; placement: string; os?: string; language?: string; age?: string; eligible: boolean; scope_cap_usd: number | string | null };
export type AdLimit = { id: string; scope: string; ad: string; max_spend_usd: number | null; remaining_capacity: number | null; effective_on: string; reason: string };
export type PairRecord = {
  ad: string; scope: string; spend_usd: number | null; outcomes: number | null; outcome_status: string;
  primary: Record<string, number | null>; secondary_pct: number | null; secondary_status: string; meets_limit: boolean | null;
  fundable?: boolean; notes?: string[]; deliveries?: string[]; outcome_reports?: string[]; secondary_reports?: string[];
};

export type Comparison = { status: string; comparison_id: string; finding?: string; arms?: string[] };
export type CreativeRecommendation = Record<string, unknown>;

export type Projection = { expected: number; pessimistic: number; optimistic: number };
export type Uncertainty = {
  funded?: { ad_variant_id: string; scope_id: string; allocation_usd: number; cost_per_outcome_95?: [number, number]; projected_outcomes?: Projection }[];
  projected_outcomes_total?: Projection;
  ranking?: { status: string; reading?: string; p_value?: number | null };
  assumption?: string;
};

export type Evidence = {
  case_id: string; campaign_id: string; question: string; as_of: string; decision_deadline: string; objective: string;
  success_event: string; budget_usd: number; secondary_rule: string;
  output: { allocations: Allocation[]; unallocated_budget_usd: string; decision_metrics: unknown[];
    creative_recommendations: CreativeRecommendation[]; comparisons: Comparison[];
    evidence_refs: { source_id: string; detail: string }[]; rationale: string };
  tool_calls: string[]; allocation_trace: string[]; booking_mode: string;
  evidence: {
    scopes: Scope[]; pairs_eligible: PairRecord[]; pairs_ineligible_context: PairRecord[]; ad_limits: AdLimit[];
    completed_ab_tests: PackTest[] | null;
    video_segments: { delivery: string; ad: string; segments: Segment[] }[] | null;
    ads: { ad: string; source: string; brand: string; copy: string | null; cta: string | null; media: string }[];
    brief: string | null;
  };
  compliance_blocks: (Record<string, unknown> & { block_id: string })[];
  overturned_blocks: string[];
  uncertainty: Uncertainty;
  validation: { status: string; problems: string[]; review_notes: string[] };
  assembler_notes: string[]; review_source: string;
  provenance: { run_id: string; dataset_hash: string; engine_hash: string; review_source: string; synthetic_demo_data: boolean };
  human_decisions: Decision[];
};

export type Health = {
  status: string; version: string; mode: string; read_only?: boolean; live_review: { available: boolean; reason: string };
  synthetic_demo_data: boolean; cases: number; current_run_id: string; engine_hash: string; dataset_hash: string;
  uptime_s: number; dataset_available: boolean; history_available: boolean;
};

export type Page<T> = { items: T[]; total: number; limit: number; offset: number };

export type PlanPair = {
  ad: string; scope: string; allocation_usd: number; fundable: boolean; cost_per_outcome: number | null;
  secondary_pct: number | null; meets_limit: boolean | null; scope_cap_usd: number | string | null; ad_limit_usd: number | null;
  binding: string | null; step: string; projected: Projection | null; cost_per_outcome_95: [number, number] | null;
};
export type PlanDetail = {
  pairs: PlanPair[]; projected_total: Projection | null; ranking: Uncertainty["ranking"] | null;
  assumption: string | null; booking_mode: string; held_note: string[];
};

export type SimulationInput = { case_id: string; budget_usd?: number; secondary_limit_pct?: number; exclude_pairs?: [string, string][] };

export type Simulation = {
  case_id: string; overrides: Record<string, unknown>; guardrail_limit_pct: number | null;
  baseline: PlanView; scenario: PlanView; changed: boolean;
  baseline_detail: PlanDetail; scenario_detail: PlanDetail;
  scenario_rationale: string; validation: { status: string; problems: string[] }; note: string;
};

export type Scenario = {
  id: string; created_at: string; case_id: string; name: string; author: string;
  inputs: { budget_usd: number | null; secondary_limit_pct: number | null; exclude_pairs: [string, string][] };
  result: Simulation;
};

export type SearchHit = { id: string; label: string; detail: string };
export type SearchResult = { q: string; campaigns: SearchHit[]; cases: SearchHit[]; experiments: SearchHit[]; compliance: SearchHit[] };

export type History = {
  scope: string; sources: { name: string; path: string; modified: string }[]; missing: string[];
  usage?: { stage: string; model: string; calls: number; input_tokens: number; output_tokens: number; thinking_tokens: number; requests_reviewed: number }[];
  cost?: { rows: Record<string, string>[]; actual_charge: string | null; note: string };
  run?: { requests: number; model_reviews: number; code_fallback_rationales: number; verifier_issues: number;
    validation: Record<string, number | string[]>; seconds: number; reviews_reused: boolean; cached_model_responses: number };
  manifest?: { mode: string; python: string; models_called_in_run: boolean; prompt_version: string; dataset_files: number };
  evaluator?: { verdicts?: Record<string, number>; cases?: number; allocation_regressions?: number; note: string;
    independent?: { rows: number; file_problems: number; rows_with_violations: number; unknown_refs: number } };
  samples?: { cases: number; allocations_match: number; unallocated_match: number };
  media?: { files: number; by_kind: Record<string, number> };
  ranking?: Record<string, number>;
  tests?: { recorded_at: string; suites: { name: string; passed: number; failed: number; command: string }[] };
};

export type Usage = {
  mode: string; by_model: { model: string; mode: string; calls: number; input_tokens: number; output_tokens: number }[];
  model_calls: number; note: string; historical: History;
};

export type CaseDetail = CaseRow & {
  decision_deadline: string; success_event: string; secondary_rule: string; rationale: string; scopes: Scope[];
  ad_limits: AdLimit[]; pairs_eligible: PairRecord[]; pairs_ineligible: PairRecord[];
  ads: Evidence["evidence"]["ads"]; creative_recommendations: CreativeRecommendation[]; comparisons: Comparison[];
  uncertainty: Uncertainty; allocation_trace: string[]; review_source: string; compliance: Block[];
};

export type MediaInfo = { ad_id: string; kind: string; serving: boolean; files: { index: number; type: string }[] };

export type Job = { id: string; status: string; error: string | null; result: Evidence | null; created_at: string; finished_at: string | null };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Where the API lives. Empty (the default) means the same origin: the dev proxy, or the API serving the build.
 * A separately hosted frontend (for example on Vercel) sets VITE_API_BASE to the API's origin at build time.
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");
export const apiUrl = (path: string) => `${API_BASE}${path}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError(0, "The CampaignIQ API is not reachable. Check that the backend is running on port 8000.");
  }
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* a proxy or server error page, not JSON */ }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? `The server answered ${res.status}.`;
    throw new ApiError(res.status, msg);
  }
  return body as T;
}

const qs = (params: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  overview: () => request<Overview>("/api/overview"),
  campaigns: () => request<Page<CampaignSummary>>("/api/campaigns?limit=100"),
  campaign: (id: string) => request<CampaignDetail>(`/api/campaigns/${encodeURIComponent(id)}`),
  cases: () => request<Page<CaseRow>>("/api/cases?limit=100"),
  caseDetail: (id: string) => request<CaseDetail>(`/api/cases/${encodeURIComponent(id)}`),
  experiments: () => request<Page<Experiment> & { proposed: ProposedTest[]; thresholds: { alpha: number; min_outcomes_per_arm: number; min_secondary_denominator: number; power: number } }>("/api/experiments?limit=100"),
  compliance: () => request<Compliance>("/api/compliance"),
  evidence: (id: string) => request<Evidence>(`/api/evidence/${encodeURIComponent(id)}`),
  runs: () => request<Page<Run> & { current_run_id: string }>("/api/runs?limit=100"),
  usage: () => request<Usage>("/api/usage"),
  search: (q: string) => request<SearchResult>(`/api/search${qs({ q })}`),
  scenarios: (caseId: string) => request<Page<Scenario>>(`/api/scenarios${qs({ case_id: caseId, limit: 50 })}`),
  simulate: (body: SimulationInput) => post<Simulation>("/api/simulate", body),
  saveScenario: (body: SimulationInput & { name: string }) => post<Scenario>("/api/scenarios", body),
  review: (blockId: string, decision: "uphold" | "overturn", note: string) =>
    post<{ block_id: string; decision: string; run_id: string; plan_before: PlanView; plan_after: PlanView }>(
      `/api/reviews/${encodeURIComponent(blockId)}`, { decision, note }),
  startAnalysis: (caseId: string) => post<{ job_id: string; status: string }>("/api/analysis", { case_id: caseId, mode: "engine" }),
  media: (adId: string) => request<MediaInfo>(`/api/media/${encodeURIComponent(adId)}`),
  job: (id: string) => request<Job>(`/api/analysis/${encodeURIComponent(id)}`),
};

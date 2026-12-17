// TanStack Query bindings: one key per resource, so a review decision or a saved scenario can invalidate exactly
// the views that depend on it.
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type SimulationInput } from "@/lib/api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Client errors (bad id, refused) will not change on retry; network and server errors get one more try.
      retry: (count, err) => count < 1 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
});

export const keys = {
  health: ["health"] as const,
  overview: ["overview"] as const,
  campaigns: ["campaigns"] as const,
  campaign: (id: string) => ["campaign", id] as const,
  cases: ["cases"] as const,
  caseDetail: (id: string) => ["case", id] as const,
  experiments: ["experiments"] as const,
  compliance: ["compliance"] as const,
  evidence: (id: string) => ["evidence", id] as const,
  runs: ["runs"] as const,
  usage: ["usage"] as const,
  scenarios: (caseId: string) => ["scenarios", caseId] as const,
  search: (q: string) => ["search", q] as const,
};

export const useHealth = () => useQuery({ queryKey: keys.health, queryFn: api.health, refetchInterval: 30_000 });
/** True when the server is a read-only public demo: saving actions are refused by the API, so the UI disables them. */
export const useReadOnly = () => useHealth().data?.read_only === true;
export const useOverview = () => useQuery({ queryKey: keys.overview, queryFn: api.overview });
export const useCampaigns = () => useQuery({ queryKey: keys.campaigns, queryFn: api.campaigns });
export const useCampaign = (id: string) => useQuery({ queryKey: keys.campaign(id), queryFn: () => api.campaign(id) });
export const useCases = () => useQuery({ queryKey: keys.cases, queryFn: api.cases });
export const useCaseDetail = (id: string | undefined) =>
  useQuery({ queryKey: keys.caseDetail(id ?? ""), queryFn: () => api.caseDetail(id!), enabled: !!id });
export const useExperiments = () => useQuery({ queryKey: keys.experiments, queryFn: api.experiments });
export const useCompliance = () => useQuery({ queryKey: keys.compliance, queryFn: api.compliance });
export const useEvidence = (id: string | undefined) =>
  useQuery({ queryKey: keys.evidence(id ?? ""), queryFn: () => api.evidence(id!), enabled: !!id });
export const useRuns = () => useQuery({ queryKey: keys.runs, queryFn: api.runs });
export const useUsage = () => useQuery({ queryKey: keys.usage, queryFn: api.usage });
export const useScenarios = (caseId: string | undefined) =>
  useQuery({ queryKey: keys.scenarios(caseId ?? ""), queryFn: () => api.scenarios(caseId!), enabled: !!caseId });
export const useSearch = (q: string) =>
  useQuery({ queryKey: keys.search(q), queryFn: () => api.search(q), enabled: q.trim().length >= 2, staleTime: 60_000 });

export const useMedia = (adId: string | undefined) =>
  useQuery({ queryKey: ["media", adId ?? ""], queryFn: () => api.media(adId!), enabled: !!adId, staleTime: Infinity });

export const useSimulate = () => useMutation({ mutationFn: (body: SimulationInput) => api.simulate(body) });

export function useSaveScenario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SimulationInput & { name: string }) => api.saveScenario(body),
    onSuccess: (s) => qc.invalidateQueries({ queryKey: keys.scenarios(s.case_id) }),
  });
}

/** A review decision re-plans the request, so every derived view is refreshed. */
export function useReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { blockId: string; decision: "uphold" | "overturn"; note: string }) => api.review(v.blockId, v.decision, v.note),
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "health" }),
  });
}

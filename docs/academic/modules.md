# Module descriptions

## Backend (`backend/campaigniq_api`)

| Module | Responsibility |
|---|---|
| `config.py` | Reads settings from the environment: paths, mode, admin token, CORS origins, rate limits, media serving (off by default). |
| `engine.py` | The single adapter around the engine. Loads the dataset through the engine's own `DataStore`, fingerprints the engine and the dataset, and exposes `analyze()` and the engine's statistical thresholds. It never changes engine behaviour. |
| `service.py` | Read models for the pages: campaigns with status, request detail, overview aggregation (latest-request and all-request), simulations and saved scenarios, review decisions and re-planning, search, proposed tests, creative recommendations and sanitized case reports. Its only arithmetic is addition, plus parsing of the engine's trace. |
| `history.py` | Reads the engine's `evaluation/` files (usage ledger, cost report, run summary and manifest, evaluator results, samples, media counts) and `docs/test-results.json`. Returns each file's modified time and lists missing files. Marks the evaluator as a self-check. |
| `store.py` | SQLite for application state: runs, results, jobs, reviews, usage, scenarios. All queries are parameterized. |
| `main.py` | FastAPI routes, a two-thread job pool for background analyses (unfinished jobs are marked failed at the next start), Pydantic input models with strict patterns, security middleware (headers, CSP, body limit, rate limit, request IDs), review permission, media serving with path containment, and static file serving for the built interface. |

## Frontend (`frontend/src`)

| Area | Files | Responsibility |
|---|---|---|
| Data | `lib/api.ts`, `lib/queries.ts` | Typed API client (with `VITE_API_BASE` support) and TanStack Query hooks with cache keys and invalidation. |
| Rules | `lib/scenario.ts`, `lib/format.ts` | Scenario input validation (tighten-only guardrail) and request body; number, date and money formatting; CSV with a formula-injection guard. |
| Shell | `components/layout/*` | Sidebar (collapsible, remembered), mobile drawer, breadcrumbs, global search dialog, demo indicator, API status, theme toggle, error boundary. |
| UI kit | `components/ui/*` | Button, fields, select, dialog, tooltip and definitions, panel, table with sorting and pagination, segmented control. Written in the shadcn/ui style on Radix primitives. |
| Shared | `components/status.tsx`, `feedback.tsx`, `page.tsx` | Status with icon and label, loading, error and empty states, page header, metric strip, key-value lists. |
| Charts | `charts/charts.tsx` | Allocation bars, original-vs-scenario bars, distribution bar, interval (forest) plot, scatter, retention line. Recharts with a validated two-colour palette. |
| Pages | `pages/*.tsx` | Overview, Campaigns, CampaignWorkspace, BudgetOptimizer, Experiments, Compliance, DecisionAudit, SystemAnalytics, NotFound. |

## Tooling

| Path | Purpose |
|---|---|
| `demo_data/generate.py` | Seeded synthetic dataset in the engine's schema, with `--check` for reproducibility. |
| `e2e/` | Playwright fixtures, browser tests and the screenshot script. |
| `scripts/record_test_results.py` | Runs all suites and records the real counts. |
| `start.ps1` | Windows startup in demo mode, for development or a production build. |
| `.github/workflows/ci.yml` | Hygiene and secret scan, frontend typecheck, unit tests, build and audit, then API and browser tests. |

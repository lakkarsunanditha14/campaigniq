# Resume description

**CampaignIQ: auditable marketing budget decision dashboard** · Python, FastAPI, SQLite, React, TypeScript,
TanStack Query, Tailwind CSS, Recharts, Pytest, Vitest, Playwright

- Built a full-stack dashboard over a constrained budget-allocation engine. It has seven pages (overview,
  campaigns, budget optimizer, experiments, compliance review, decision audit, system analytics), and a test
  checks every API result against a direct engine call.
- Designed a scenario optimizer that re-plans budgets through the engine. The server enforces that a scenario can
  only tighten a client's guardrail, so input from the browser cannot weaken a mandatory rule.
- Added a human-in-the-loop compliance workflow. Model-generated claims must quote their source verbatim and pass
  record checks before they can hold back money; uncertain claims go to a review queue with a full decision
  history.
- Made decisions traceable: an eight-step audit timeline, one-click reproduction of the engine run, and sanitized
  JSON reports keyed by dataset, engine and review fingerprints.
- Wrote 142 automated tests (65 API, 25 unit, 52 browser). They found and fixed defects in caching headers, input
  validation and responsive layout. Captured real screenshots at five viewport sizes.

Short version (one line): *Full-stack FastAPI + React dashboard that makes an AI-assisted budget engine
auditable: tighten-only scenario planning, verified compliance claims with human review, and reproducible
decision records; 98 automated tests.*

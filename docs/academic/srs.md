# Software Requirements Specification: CampaignIQ

Version 1.1 (dashboard release) · status: implemented and tested locally; not deployed.

## 1. Introduction

### 1.1 Purpose
This document states what CampaignIQ must do and the qualities it must have. It is written for evaluators,
maintainers and anyone extending the dashboard.

### 1.2 Scope
CampaignIQ is a web dashboard over an existing campaign decision engine (`campaign_agent`). It presents the
engine's budget decisions and lets users explore scenarios, inspect experiments, review compliance claims and
audit any decision. It does not make decisions of its own, book media or spend money.

### 1.3 Definitions
| Term | Meaning |
|---|---|
| Decision request (case) | A question with a budget, an evidence cutoff, a primary metric and a guardrail rule. |
| Placement (pair) | One ad in one market (scope). The unit that receives money. |
| Guardrail | The client's secondary-metric limit, for example "late_delivery_rate <= 12%". |
| Compliance claim (block) | A model's claim that an ad breaks a client requirement in a market. |
| Run | One planning pass over every request, identified by dataset, engine and review fingerprints. |
| Scenario | A re-plan of one request with a changed budget, a tighter guardrail or excluded placements. |

### 1.4 Users
- **Marketing analyst**: reads decisions, runs scenarios, exports data.
- **Compliance reviewer**: decides claims that are waiting for review.
- **Evaluator or auditor**: traces a decision to its evidence and checks it reproduces.

## 2. Overall description

### 2.1 Context
Browser → FastAPI backend → engine (imported, unchanged) → read-only dataset. The backend's own SQLite database
holds runs, jobs, reviews, usage and scenarios.

### 2.2 Constraints
- C1. The engine, its predictions, models and prompts must not be modified.
- C2. The source dataset is read-only. Application state lives in a separate database.
- C3. Demo mode must work without any API key, and must make no model calls.
- C4. Live model calls are off by default and need an admin token.
- C5. No figure may be invented: anything without a source is shown as missing.
- C6. The local evaluator's pass count must never be presented as an official score.

## 3. Functional requirements

| ID | Requirement | Implemented in |
|---|---|---|
| F1 | Show portfolio totals for the latest request per campaign, and for all requests separately. | Overview, `GET /api/overview` |
| F2 | List campaigns and requests with search, objective, status and date filters, sorting and pagination. | Campaigns, `GET /api/campaigns`, `GET /api/cases` |
| F3 | Compare up to three campaigns side by side. | Campaigns (compare dialog) |
| F4 | Export any list or scenario as CSV, neutralizing spreadsheet formulas. | `toCsv` in `lib/format.ts` |
| F5 | Re-plan a request with a new budget, a tighter guardrail or excluded placements, using the engine. | Budget Optimizer, `POST /api/simulate` |
| F6 | Refuse any scenario that loosens the guardrail, in the browser and on the server. | `limitError`, `service.simulate` (422) |
| F7 | Save a named scenario. The server recomputes it; the browser never sends a result. | `POST /api/scenarios` |
| F8 | Show A/B results with test, p-value, effect interval, power and the four separate readings. | Experiments, `GET /api/experiments` |
| F9 | Show the review queue, each claim's checks and evidence, and accept an uphold or overturn decision with a note. | Compliance, `POST /api/reviews/{id}` |
| F10 | Keep every review decision. The latest applies, and the request is re-planned. | `reviews` table, `service.decide` |
| F11 | Present a decision as an ordered audit record, re-run it, and export a sanitized report. | Decision Audit, `/api/evidence`, `/api/analysis`, `/api/reports/case_X` |
| F12 | Report live server health, runs and model calls, apart from historical competition figures. | System Analytics, `/api/health`, `/api/runs`, `/api/usage` |
| F13 | Search across campaigns, requests, experiments and claims. | Search dialog, `GET /api/search` |
| F14 | Provide light and dark themes and a collapsible sidebar, both remembered. | `AppShell` |
| F15 | Offer a command palette and keyboard shortcuts for every page and the common actions, silent while typing. | `SearchDialog`, `lib/shortcuts.ts` |
| F16 | Estimate the settled outcomes, and the spend, a test needs to detect a chosen effect, using the engine's formula; say so when more data cannot help (confounded). | Experiments (sample planner), `Engine.outcomes_per_arm` |
| F17 | Print a decision as a self-contained report from the same record, in light colours, on A4. | Decision Audit, `PrintReport` |
| F18 | Let the user choose compact or comfortable table rows, remembered. | `AppShell`, `index.css` |

## 4. Non-functional requirements

| ID | Quality | Requirement and how it is checked |
|---|---|---|
| N1 | Correctness | Every API result equals a direct engine call (API test on all 24 requests). |
| N2 | Integrity | Frontend input cannot fund a blocked or ineligible placement, or loosen a rule (API tests). |
| N3 | Security | Strict ID patterns, a 16 KB body limit, a rate limit, CSP and security headers, CORS allow-list, parameterized SQL, no secrets or local paths in responses (API tests). |
| N4 | Privacy | Competition media is never served unless explicitly enabled; reports are sanitized. |
| N5 | Accessibility | Status is shown by icon and label, keyboard reachable, a skip link and ARIA roles, every chart has a table (browser tests and review). |
| N6 | Responsiveness | No horizontal page overflow at 390 and 768 px; screenshots at five sizes. |
| N7 | Performance | Planning all 24 demo requests takes under a second on a laptop. Pages are split into separate chunks. |
| N8 | Reproducibility | Runs are keyed by fingerprints; the audit's reproduce button must return the identical plan. |
| N9 | Honesty | Synthetic data is labelled on every page; historical figures name their source files; nothing is estimated silently. |

## 5. External interfaces
- **API:** JSON over HTTP; OpenAPI documentation at `/api/docs`.
- **Dataset:** the engine's SQLite and CSV schema.
- **Model:** Gemini free tier, in live mode only.

## 6. Out of scope
Booking media, spending money, user accounts and roles beyond the admin token, multi-tenant hosting, and
browsers other than Chromium in automated tests.

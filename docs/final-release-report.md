# CampaignIQ final release report (2026-12-17)

Status labels: **PASS**, **PARTIAL**, **FAIL**, **NOT IMPLEMENTED**, **NOT VERIFIED**, **BLOCKED**.
Every number below was produced by a command run on the development machine (Windows 11, Python 3.11, Node 26) on
2026-12-17. Synthetic demo data throughout. Nothing is published or deployed.

## Summary of statuses

| # | Item | Status |
|---|---|---|
| 1 | Executive summary | — |
| 2 | Confirmed defects resolved | PASS |
| 3 | Files modified or created | — |
| 4 | Dashboard design refinements | PASS |
| 5 | Content removed or consolidated | PASS |
| 6 | Beginner usability | PASS (tested by scripts; no real first-time user: NOT VERIFIED) |
| 7 | Before-and-after screenshots | PASS |
| 8 | Compliance verification | PASS |
| 9 | Statistical verification | PASS |
| 10 | Security corrections | PASS |
| 11 | Decision engine tests | PASS (139/139) |
| 12 | Backend tests | PASS on Windows (65/65); Linux NOT VERIFIED until CI runs |
| 13 | Frontend tests | PASS (typecheck, 25/25, build); lint NOT IMPLEMENTED |
| 14 | End-to-end tests | PASS (52/52, Chromium only) |
| 15 | Adversarial tests | PASS |
| 16 | Official sample verification | PASS (37/37) |
| 17 | 500-case local evaluation | PASS (500 PASS, a local self-check, not an official score) |
| 18 | Prediction and allocation changes | Documented (2 rows, no allocation change) |
| 19 | Offline reproducibility | PASS |
| 20 | Performance | PASS (measured) |
| 21 | Dependency vulnerabilities | npm PASS (0); Python NOT VERIFIED (pip-audit not installed; runs in CI) |
| 22 | Credential scan | PASS (no credential found; one personal path noted) |
| 23 | External AI calls and tokens | 0 model calls, 0 tokens |
| 24 | GitHub repository readiness | PARTIAL (prepared; BLOCKED on publication rights and your commit approval) |
| 25 | GitHub repository URL | BLOCKED (none) |
| 26 | Deployment architecture | PASS (prepared) |
| 27 | Live application URL | BLOCKED (none) |
| 28 | Hosted application verification | BLOCKED; image layout checked locally without Docker; Docker build NOT VERIFIED |
| 29 | Startup and deployment commands | PASS (documented and run locally) |
| 30 | Remaining limitations | — |
| 31 | Blocked or unverified requirements | — |
| 32 | Release version and commit | Uncommitted, waiting for your approval |

## 1. Executive summary

CampaignIQ now explains itself to a first-time visitor. Every page opens with "what this shows / why it matters /
what to do next", and every key figure is tagged as a plan, estimate, check, live or historical number.

The engine defects found in inspection are fixed and covered by generalized tests with no case IDs:
- reversed and truncated compliance quotes;
- facts that were true but irrelevant to the rule being counted as evidence;
- statistical mutations not reaching the verdict or the exit code.

The two security issues are fixed and tested:
- the live quota is now reserved atomically;
- job errors no longer reveal file paths.

The app is packaged for a free public demo that is read-only by server rule, uses synthetic data, makes no model
calls and builds from this repository alone.

What is not done, because it needs you: committing, confirming the right to publish, creating the GitHub
repository and the hosting account, and deploying.

## 2. Confirmed defects resolved

| Defect (reproduced first) | Fix | Proof |
|---|---|---|
| A quote with its negation removed or reversed ("Do not …" turned around, scope dropped) was accepted | Polarity, condition, exception and clause-scope checks in `requirements.py`; new hold statuses `scope_omitted` and `condition_omitted` | 12 reproduced cases now rejected or held; 0 genuine quotes rejected (all 58 real accepted blocks unchanged) |
| A true but unrelated fact (case_41 CTA variant) made a claim VERIFIED and moved $135 | Facts count only if they are about the requirement's topic (`violation.py`); uncertain claims hold the pair's money | The claim is UNCERTAIN, $135 held, nothing re-planned |
| Statistical tampering was missed by the independent checker (5 of 9 mutations) and the evaluator still reported 500 PASS | Checker recomputes arm rates, Wilson intervals, limits, causal and funding statements; evaluator marks the case FAIL and exits non-zero | 9/9 mutations caught by both tools |
| Rounded interval used for `within_limit_whole_interval` (case_216, case_456) | Uses the unrounded Wilson bound | Field corrected in 2 rows |
| SEC-01 live quota race; SEC-02 file paths in job errors | See item 10 | 15 security tests |
| Relative `CAMPAIGNIQ_STATIC_DIR` broke when started from another folder | Resolved against the project folder | Test |

## 3. Files modified or created

**campaigniq (dashboard), 69 paths against commit 772595a:**
- *Backend:*
  - modified: `config.py`, `main.py`, `service.py`, `store.py`, `history.py`, `requirements.txt`;
  - new: `requirements-dev.txt`, `requirements-live.txt`, `tests/test_security.py`;
  - modified: `tests/test_dashboard.py`.
- *Engine:* new `engine/campaign_agent/*.py` (19 files, pinned copy) and `engine/ENGINE_MANIFEST.json`; new
  `scripts/sync_engine.py`.
- *Frontend:*
  - modified: `components/page.tsx`, `components/layout/AppShell.tsx`, `components/ui/segmented.tsx`,
    `lib/api.ts`, `lib/queries.ts`, and all seven pages (`Overview`, `Campaigns`, `BudgetOptimizer`,
    `Experiments`, `Compliance`, `DecisionAudit`, `SystemAnalytics`), plus `package.json`;
  - new: `.nvmrc`, `src/test/guidance.test.tsx`.
- *Browser tests:* modified `e2e/conftest.py`, `e2e/test_app.py`, `e2e/screenshots.py`, `e2e/requirements.txt`;
  new `e2e/test_journeys.py`.
- *Packaging and docs:*
  - modified: `Dockerfile`, `.dockerignore`, `.gitignore`, `.env.example`, `start.ps1`,
    `.github/workflows/ci.yml`, `README.md`, `docs/architecture.md`, `docs/deployment.md`, `docs/security.md`,
    `docs/test-results.json`, `docs/screenshots/*.png` (recaptured);
  - new: `docs/walkthrough.md`, `docs/final-release-report.md`, `docs/screenshots/before/`,
    `docs/screenshots/budget-optimizer-read-only-1440x900-light.png`.

**campaigniq-engine (separate local repository, against baseline 02ff247):**
- modified:
  - `code/campaign_agent/requirements.py`, `violation.py`, `assemble.py`, `stats.py`;
  - `code/evaluation/main.py`, `independent_check.py`, `test_evaluator.py`;
  - `code/README.md`, `.gitignore`;
  - regenerated evaluation reports;
- removed from tracking only (still on disk): `code/traces/` (537 generated files), `problem_statement.md`,
  `AGENTS.md`, `agent_trace_instructions.md`, `code/creative_notes.json`.

**Not modified:** the competition repository's files during this brief, and the 2026-12-13 backup in
`submitted-2026-12-13/` (file dates are still 2026-12-13).

## 4. Dashboard design refinements

- A page guide on all seven pages. It can be hidden and brought back, and the choice is remembered.
- Figure-kind tags (Plan / Estimated / Check / Live / Historical), with screen-reader explanations.
- *Overview:* a one-line purpose; plain verdict and compliance labels with the technical term kept in brackets;
  a next-step link to the review queue.
- *Budget Optimizer:* four numbered workflow steps; projected outcomes tagged Estimated.
- *Experiments:* a bottom line in plain words for each test, with "Observed leader" and "Supported winner" shown
  separately.
- *Compliance:* the three record-check outcomes always shown in the order VERIFIED → DISPROVED → UNCERTAIN, with
  the claim's own outcome marked; an uncertain claim says its money is held.
- *Decision Audit:* the trail shown as Input → Evidence → Analysis → Constraints → Recommendation → Verification,
  with each step labelled by its stage.
- *System Analytics:* live figures and historical figures labelled apart; a clear unavailable state.
- *Read-only demo:* the header shows "Read-only demo", and saving and review controls are disabled with a reason.
- *Layout:* metric strips size to their container; segmented filters wrap (fixes a 29 px overflow at 360 px on
  Experiments).

## 5. Content removed or consolidated

Overview: 6 → 4 metrics. Budget Optimizer: 6 → 4 (utilization folded into "Left unassigned"). Compliance: 5 → 4
(reviewer decisions folded into "Claims checked"). System Analytics: live 5 → 4 (model calls folded into Mode);
historical 6 → 4 (three token counts merged into one, with the split shown as detail).

## 6. Beginner usability

Guides, plain labels, figure kinds, numbered steps, and a scripted first-visit walkthrough
(`docs/walkthrough.md`), each step backed by a named browser test. **No real first-time user was observed; that is
NOT VERIFIED.**

## 7. Screenshots

Before: `docs/screenshots/before/` (six pages at 1440×900, from commit 772595a). After: `docs/screenshots/`,
recaptured from the running app by `python e2e/screenshots.py`, including the read-only demo.

## 8. Compliance verification

Requirement quotes:
- 0 of 12 reproduced reversal and omission attacks are accepted;
- all 58 genuinely accepted blocks in the 500-case run still pass;
- section 13 of `test_evaluator.py` runs reversed, omitted and faithful quote lists for both question and limit
  sources, plus an assembler attack on an automatically chosen case:
  - a true CTA with an unrelated claim is held and no money moves;
  - a fragment is held for review;
  - "Do not …" is rejected as reversed.

## 9. Statistical verification

Nine statistical mutations, run against the independent checker and the evaluator:
- they include the five the old checker missed: arm fields, secondary interval, secondary rate, causal statement
  and causal finding;
- each is caught by both tools (18/18), and each makes them exit non-zero with a per-case FAIL;
- seven of these run inside the engine test suite.

## 10. Security corrections

- **SEC-01:** atomic per-UTC-day reservation in one SQLite transaction. Three parallel requests with a limit of
  one return 202, 429, 429; two separate store objects cannot both reserve the last slot; a failed job releases
  its slot; a restart releases queued jobs and keeps running ones counted.
- **SEC-02:** clients see a reference such as `err_…`; the details go only to the server log. Unexpected errors
  become a generic 500 with a request ID.
- **Read-only public demo:** the API refuses saving, review decisions and live analysis with 403, with or
  without the admin token. Tested in both the API and browser suites.
- **Startup settings validation:** read-only plus live, a short admin token, a wildcard or malformed CORS origin,
  and a missing `index.html` each stop the server with the variable named.

## 11–17. Test results

| Suite | Result |
|---|---|
| Engine (`code/evaluation/test_evaluator.py`) | 139/139 |
| Backend (pytest) | 65 passed (was 48) |
| Frontend: clean `npm ci`, typecheck, Vitest, build | pass; 25 passed (was 20) |
| End-to-end (Playwright, Chromium) | 52 passed (was 30): 22 new journeys, including the read-only demo, unauthorized actions, an unreachable API, 360–1920 px widths, accessible names and the skip link |
| Adversarial (quotes, irrelevant evidence, 9 statistical mutations) | all caught |
| Official samples | 37/37 allocations, 37/37 unallocated, 37/37 metric pairs, 2152/2160 metric fields (unchanged from submission) |
| 500-case local evaluator | 500 PASS, exit 0; independent checker 0 violations, exit 0 |

## 18. Prediction and allocation changes

Compared with the competition repository's current `output.csv`, two rows differ: `case_216` and `case_456`. Only
`comparisons_json` changes, where `within_limit_whole_interval` goes from true to false. This is the rounding fix
from item 2. No allocation, unallocated amount or verdict changed.

The corrected output is at `campaigniq-engine/output.csv` (SHA-256 starts a049ade5c3422ead). Neither the
historical submission nor the competition repository's output was overwritten.

**Note:** that baseline is the competition repository as improved after submission (2026-12-14 to 12-17, with
your approval). It differs from the 2026-12-13 backup in 120 rows, so baseline commit 02ff247 calls it "as
submitted on 2026-12-13" inaccurately. Correcting the message would rewrite a commit, which is left to you.

## 19. Offline reproducibility

A clean copy (no key, no cache, no git, no zips) reproduced all 500 rows from the saved reviews in 18.5 s, with 0
verifier issues. The output is byte-identical to `campaigniq-engine/output.csv`.

## 20. Performance (median / 95th percentile, 20 requests each, development machine)

| Endpoint | Median | 95th percentile |
|---|---|---|
| health | 17 ms | 27 ms |
| case list | 72 ms | 108 ms |
| experiments | 92 ms | 214 ms |
| compliance | 80 ms | 160 ms |
| audit trail | 64 ms | 131 ms |
| search | 119 ms | 169 ms |
| simulation | 134 ms | 364 ms |
| overview | 426 ms | 635 ms |

Frontend bundle, gzipped: main 159 kB, charts 125 kB (loaded separately).

## 21. Dependency vulnerabilities

`npm audit`: 0 vulnerabilities. Python: **NOT VERIFIED** locally, because `pip-audit` is not installed and
installing it needs your approval. CI runs it on `backend/requirements.txt`. Runtime dependencies are pinned.

## 22. Credential scan

Working trees and the full git history of both repositories were scanned for:
- Google, Anthropic, OpenAI-style, GitHub and Groq key patterns, and private keys;
- the actual value of the Gemini key (compared without printing it);
- your email address;
- Windows user paths.

No credential and no email address was found anywhere. **No rotation needed.**

One exposure: `campaigniq-engine/code/evaluation/run_summary_marketing_requests.json` contains a
`C:\Users\…` path, in the working tree and in commit 02ff247. Remove or sanitize it before that repository is ever
published. History was not rewritten.

## 23. External AI calls

None: 0 Gemini or Claude API calls and 0 tokens in this brief. Three web searches were made to check
free-hosting limits.

## 24–25. GitHub

The repository is prepared:
- ignore files and a clean secret scan;
- generated and competition-owned files kept out;
- a README with real screenshots;
- CI covering Linux and Windows backend tests, browser tests, npm and pip audits, and a Docker build-and-probe
  job;
- no license, because rights are not confirmed.

What is **BLOCKED**: publication rights for the engine code, your approval to commit, and you creating the
repository. There is no URL.

## 26–29. Deployment

The prepared architecture is one container: FastAPI serves the built React app. Its defaults are demo,
read-only, synthetic data, a non-root user, a health check and `$PORT`. The recommended free host is a Render
free web service (see `docs/deployment.md`).

What is **BLOCKED**: your account, the rights confirmation and the deploy itself. There is no live URL and no
hosted verification. As a substitute check, the image's exact file set was run locally with the image's
environment: health reported demo and read-only; saving was refused with 403; a simulation returned 200; the
interface and deep links were served. Docker itself has not been built here.

Commands:
- local: `./start.ps1` or `./start.ps1 -Production`;
- container: `docker build -t campaigniq .` then `docker run --rm -p 8000:8000 campaigniq`.

## 30. Remaining limitations

- The compliance records check matches words and recorded facts; it cannot judge meaning, so uncertain claims
  need a person.
- No user accounts.
- SQLite with a single process.
- Browser tests run on Chromium only.
- No ESLint.
- Local checks ran on Node 26 (Node 22 declared).
- The overview endpoint is the slowest (about 0.4 s).
- The free host sleeps when idle (about a minute to wake).

## 31. Blocked or unverified

- *BLOCKED:* publication rights; GitHub repository and URL; hosting account; deployment; hosted verification.
- *NOT VERIFIED:* Docker build; CI runs; Linux test runs; Python dependency audit; real first-time users; Node 22
  locally.
- *NOT IMPLEMENTED:* lint configuration.

## 32. Version

Release 1.1.0, committed on top of 772595a (the commit that contains this report). Pinned engine:
`engine_sha256` 0ebb2850a071729a…, from engine commit 8c91009 with no uncommitted changes.

## Final verdicts

| Use | Verdict |
|---|---|
| Final-year B.Tech project | **Ready.** Working full-stack system, tested end to end, documented, with honest limits. |
| GitHub portfolio | **Ready once committed and rights are confirmed.** Nothing else outstanding. |
| Public synthetic demo | **Ready to deploy, not deployed.** It depends on a first successful Docker build on the host. |
| Real financial production | **Not ready.** Synthetic data, no user accounts, a single SQLite process, no audit by a third party, compliance checks that cannot judge meaning. A successful synthetic demonstration is not certification for real money decisions. |

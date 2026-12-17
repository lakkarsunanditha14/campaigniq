# CampaignIQ

A campaign decision dashboard built on an existing, tested decision engine (`campaign_agent`). CampaignIQ adds
an API, an application database, background jobs, a human review queue and a seven-page web interface. It
contains **no decision logic of its own**. Every allocation, metric, statistic, verdict and compliance state
comes from the engine's functions, and a test checks that each API result equals a direct engine call.

**Status.** Built and tested on synthetic demo data. Not deployed yet: there is no public URL. Demo mode needs no API key. Live model calls are off by default and protected by an
admin token. A public deployment runs **read-only** (`CAMPAIGNIQ_READ_ONLY=1`, the container default): anyone can
explore and run what-if simulations, and the API refuses every saving action.

**New to it?** Every page opens with a short "How to read this page" panel: what the page shows, why it matters,
and what to do next. Figures carry a small tag that says what kind of number they are: **Plan** (the engine's
recommendation), **Estimated** (a projection, not a promise), **Historical** (measured once, in the past),
**Live** (measured by this server now) or **Check** (an automatic or human check).

![Overview at 1440×900 (synthetic demo data)](docs/screenshots/overview-1440x900-light.png)

| | |
|---|---|
| ![Budget Optimizer](docs/screenshots/budget-optimizer-1440x900-light.png) | ![Experiments](docs/screenshots/experiments-1440x900-light.png) |
| ![Compliance, dark theme](docs/screenshots/compliance-1440x900-dark.png) | ![Decision Audit, dark theme](docs/screenshots/decision-audit-1440x900-dark.png) |
| ![Command palette](docs/screenshots/command-palette-1440x900-light.png) | ![Sample planner](docs/screenshots/experiment-planner-1440x900-light.png) |
| ![Read-only public demo: saving is off and says why](docs/screenshots/budget-optimizer-read-only-1440x900-light.png) | ![Decision report as printed](docs/screenshots/decision-report-print-794x1123-light.png) |

<img src="docs/screenshots/overview-390x844-light.png" alt="Overview on a phone (390×844)" width="260">

All screenshots are real captures of the running app, made by `python e2e/screenshots.py`
([docs/screenshots](docs/screenshots)). The browser tests check every page for overflow at 360, 390, 768, 1024,
1440 and 1920 pixels wide.

## Pages

| Page | What it answers |
|---|---|
| **Overview** | Where is the money going? It shows the latest request per campaign; earlier requests overlap, so their budgets are not added up as spend. Experiment and compliance distributions, and what needs attention. |
| **Campaigns** | Every campaign and every decision request, with search, filters, date range, sorting, pagination, a comparison of up to three campaigns, and CSV export. Each campaign has a workspace with its brief, markets, ads and requests. |
| **Budget Optimizer** | What if the budget, the guardrail or the placements change? The engine re-plans. The guardrail can only be tightened (the server enforces this too). Shows original against scenario, the binding constraint for each amount, and projected-outcome intervals. Scenarios can be saved and compared. |
| **Experiments** | Which A/B results can be trusted? Exact tests on settled counts, effect sizes with 95% intervals, and four readings kept separate: observed difference, significance, causal reading and funding. A sample planner shows how many more settled outcomes, and roughly how much more spend, each arm needs to detect a chosen effect (the engine's own sample-size formula). Also proposed follow-up tests. |
| **Compliance** | Can a model's compliance claim hold money back? The claim's quote is matched to the source and its facts are checked against records. Shows the review queue and a review dialog that re-plans the request, plus the full decision history. |
| **Decision Audit** | Why was this decided? An eight-step timeline (request, evidence, statistics, model review, compliance, allocation, validation, provenance), a reproduce button that re-runs the engine, a sanitized JSON report, and a printable report (paper or PDF) laid out for someone who never opens the app. |
| **System Analytics** | Live server figures (health, runs, model calls), kept apart from historical measurements of the competition run (tokens, cost, cache reuse, local evaluation, recorded test results). |

There is also a command palette (Ctrl K or `/`) that searches the data and runs actions, keyboard shortcuts (G then
a letter opens a page; `?` lists them all), a sidebar grouped by task (Plan, Evidence, Record) that can collapse,
breadcrumbs, a demo/synthetic-data indicator, an API status dot, compact or comfortable table rows, and light and
dark themes. Every chart has a table view or a data table. Status is always shown with
an icon and a label, never by colour alone.

## Quick start (Windows)

```powershell
./start.ps1                # API on 127.0.0.1:8000, web interface on http://localhost:5173 (demo mode)
./start.ps1 -Production    # build once and serve everything from http://127.0.0.1:8000
```

The script checks for Python and Node.js, generates the synthetic dataset if it is missing, runs `npm ci` on the
first run, and sets demo mode explicitly. It uses the pinned engine in `engine/`.

## Manual setup

```
pip install -r backend/requirements.txt        # API and the engine's own imports, pinned
python demo_data/generate.py
cd backend && python -m uvicorn campaigniq_api.main:app --port 8000          # API docs: /api/docs
cd frontend && npm ci && npm run dev                                          # http://localhost:5173
```

Needs Python 3.11 or later and Node.js 22 LTS (`frontend/.nvmrc`). `backend/requirements-dev.txt` adds the test
tools; `backend/requirements-live.txt` adds the model SDKs, which only live mode needs.

On Linux or macOS the same steps work in a shell. For a single-port production build:

```
cd frontend && npm ci && npm run build && cd ..
export CAMPAIGNIQ_STATIC_DIR=frontend/dist CAMPAIGNIQ_MODE=demo
cd backend && python -m uvicorn campaigniq_api.main:app --host 127.0.0.1 --port 8000
```

Docker is optional. `docker build -t campaigniq .` needs nothing outside this repository, and the image starts in
the public-demo configuration (demo mode, read-only, non-root user, health check, `$PORT` honoured). It has not
been built by the author (Docker was not installed); CI builds and probes it. See
[docs/deployment.md](docs/deployment.md).

## How a decision is made

1. **Evidence.** For one request, the engine reads only records reported on or before the request's evidence
   cutoff: deliveries, settled outcomes, guardrail reports, ad limits, A/B tests and video drop-off.
2. **Statistics.** A/B arms are compared with an exact conditional binomial test on outcomes per dollar
   (α = 0.05). A test runs only when each arm has at least 10 settled outcomes and 30 guardrail observations.
   Guardrail rates get Wilson 95% intervals and a Fisher exact test. Each comparison reports four separate
   readings: the observed difference, statistical significance, a causal reading (supported only for randomized
   arms where nothing but the creative changed), and the funding consequence.
3. **Allocation.** Code, not a model, funds placements in order of the primary metric. A placement must be
   eligible, meet the guardrail limit and respect market caps, ad limits and indivisible signed bookings. Budget
   that cannot be placed under these rules stays unallocated, and every step is written to an allocation trace.
4. **Model review.** A language model writes the rationale and may claim compliance violations. A claim must
   quote its source requirement verbatim, and its facts are checked against records the model did not write.
   Only verified claims block money; uncertain ones wait for a person. Numbers in the text are checked against
   the computed figures.
5. **Validation.** A verifier checks the budget identity, caps, limits, eligibility and every cited number before
   a decision is accepted.

The Budget Optimizer re-runs steps 3 to 5 with the user's changes. It can only make the rules stricter.

## Verified results (2026-12-17, on the development machine)

- Dashboard: 65 API, 25 unit and 52 browser tests pass (`docs/test-results.json`). The browser tests include
  journeys for the page guides, the what-if workflow, plain-language verdicts, the compliance outcome order, the
  audit stages, the read-only demo (interface and API), an unreachable API, widths from 360 to 1920 pixels, and
  accessible names on every control.
- Clean frontend install (`npm ci` from the lock file in an empty folder): typecheck, unit tests and build pass;
  `npm audit` reports 0 vulnerabilities.
- Decision engine (the version pinned in `engine/`), re-checked from a clean copy with no key and no cache:
  - 139/139 engine tests, including adversarial quote and evidence tests and 7 statistical mutations that the
    independent checker and the evaluator must each catch;
  - 500 rows reproduced offline from saved reviews, 0 verifier issues;
  - 37/37 sample allocations;
  - local evaluator 500 PASS (a self-check, **not** an official score);
  - independent checker with 0 violations.
- API response times on the development machine (synthetic data, 20 requests each, median): health 17 ms, case
  list 72 ms, experiments 92 ms, compliance 80 ms, one audit trail 64 ms, a simulation 134 ms, the overview 426 ms.

## Known limitations

- **Not tested in practice:** nothing is deployed; the container image and the CI workflow have never run (the
  image's file layout was started and probed without Docker); the browser tests use Chromium only; Node 22 is the
  declared version but the local checks ran on Node 26.
- **No linter yet:** the project has no ESLint configuration; TypeScript's strict type check is the static check.
- **Nobody new has used it yet:** the page guides were written and tested for first-time readers, but no
  first-time user has tried them.
- **Live mode:** live analysis is available only through the protected API (admin token) and has no screen in
  the interface. It was tested manually with six real calls.
- **Compliance checks:** the record check matches words and recorded facts. It cannot judge meaning, so uncertain
  claims rely on a person.
- **Demo data:** the synthetic dataset has no media files, so media previews are only exercised for their refusal
  and path rules. It also has no proposed tests or creative recommendations, so those panels show empty states.
- **Saving scenarios and reviews:** saving from another machine needs the admin token. There are no user accounts.

## Demo data

`demo_data/generate.py` writes a **synthetic** dataset in the engine's schema:
- three invented brands (Larkspur Coffee, Tidewell Mobile, Fernway Grocer);
- 24 decision requests;
- deliveries, outcome and guardrail reports, ad limits, 12 A/B tests and video drop-off.

No record comes from the HackerRank Orchestrate dataset. Output is seeded, and `--check` proves it regenerates
identically.

Six hand-written compliance reviews, each labelled `demo_fixture` and **not model output**, exercise the engine's
safeguards. One request carries a prompt-injection sentence; the allocation is unaffected because code decides
the money.

## Modes

- **demo** (default): synthetic data; model keys are blanked before the engine loads; zero model calls.
- **read-only** (`CAMPAIGNIQ_READ_ONLY=1`, for a public demo): on top of demo mode, the API refuses saved
  scenarios, review decisions and live analysis for everyone, admin token or not. Simulations still run and are
  never stored. The interface shows "Read-only demo" in the header and disables those controls with a reason.
- **live**: `POST /api/analysis` with `"mode": "live"` runs one model review per case. It needs
  `GEMINI_API_KEY` and `CAMPAIGNIQ_ADMIN_TOKEN` in the backend's environment and the `X-Admin-Token` header,
  and is capped per day. See [docs/live-test.md](docs/live-test.md).

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | status, mode, live availability, dataset and engine fingerprints |
| GET | /api/overview | latest-request and all-request totals, experiment and compliance counts, attention list |
| GET | /api/campaigns, /api/campaigns/{id} | campaigns (`q`, `objective`, `status`, `decided_from`/`to`, `sort`, `order`) and one campaign |
| GET | /api/cases, /api/cases/{id} | decision requests (filters, sorting, pagination) and one request in detail |
| POST | /api/simulate | scenario plan: budget, tighter guardrail, excluded placements; not stored |
| GET, POST | /api/scenarios | saved scenarios for a request; saving recomputes the plan on the server |
| GET | /api/search | campaigns, requests, experiments and claims (up to 8 each) |
| GET | /api/experiments | A/B comparisons with statistics, engine thresholds, proposed tests |
| GET | /api/compliance | claims, verification states, queue, history, creative recommendations |
| GET | /api/evidence/{case_id} | full evidence, trace and provenance for one request |
| POST | /api/reviews/{block_id} | human decision (uphold or overturn) on an accepted claim; re-plans |
| POST, GET | /api/analysis, /api/analysis/{job_id} | background engine (or live) analysis of one request |
| GET | /api/media/{ad_id}[/{index}] | ad media listing; file previews only when `CAMPAIGNIQ_SERVE_MEDIA=1` (off by default) |
| GET | /api/runs, /api/usage | run history; live usage and historical competition measurements |
| GET | /api/reports/{run_id or case_id} | run export (JSON or the engine's CSV columns), or a sanitized case report |

Security measures:
- strict ID patterns, a 16 KB body limit and a POST rate limit;
- security headers, a content security policy and CORS restricted to configured origins;
- generic errors that carry request IDs;
- an admin token for live calls, and for reviews and saved scenarios from other machines.

See [docs/security.md](docs/security.md).

## Tests

| Suite | Command | Result (recorded in `docs/test-results.json`) |
|---|---|---|
| API | `cd backend && python -m pytest -q tests` | 65 passed |
| Frontend units | `cd frontend && npm test` | 25 passed |
| Browser (Chromium) | `python -m pytest e2e -q` after `npm run build` | 52 passed |

`python scripts/record_test_results.py` runs all three suites and records the real counts, which System
Analytics then shows. The engine's own local evaluator is a self-check written for this project; **its PASS count
is not the official competition score**.

## Deploying the frontend separately

The frontend is a static Vite build. `frontend/vercel.json` adds the single-page-app fallback. To host the
interface apart from the API:
- set `VITE_API_BASE` to the API's origin at build time;
- add the frontend origin to `CAMPAIGNIQ_CORS_ORIGINS` on the API.

Nothing has been deployed; see [docs/deployment.md](docs/deployment.md).

## Documentation

- [Final release report](docs/final-release-report.md), [first-visit walkthrough](docs/walkthrough.md), [architecture](docs/architecture.md), [security](docs/security.md), [deployment](docs/deployment.md),
  [testing](docs/testing.md)
- Academic set: [abstract](docs/academic/abstract.md), [SRS](docs/academic/srs.md),
  [diagrams (ER and sequence)](docs/academic/diagrams.md), [modules](docs/academic/modules.md),
  [testing report](docs/academic/testing-report.md), [user manual](docs/academic/user-manual.md),
  [demo script](docs/academic/demo-script.md), [resume description](docs/academic/resume.md)

## Engine location

The backend imports the decision engine from `engine/campaign_agent`, a pinned copy of the engine package (Python
source only: no dataset, media, creative notes, cache, traces, run output or `.env`). `engine/ENGINE_MANIFEST.json`
records each file's SHA-256 and the source commit; `python scripts/sync_engine.py --check` (also a backend test and
a CI step) proves the copy was not edited by hand. To update it, change the engine in its own repository and run
`python scripts/sync_engine.py <engine code folder>`. `CAMPAIGNIQ_ENGINE_DIR` can point elsewhere.

Historical run records (System Analytics, lower half) are **not** in this repository. Set `CAMPAIGNIQ_HISTORY_DIR`
to a folder whose `evaluation/` subfolder holds them; without it that section says the records are unavailable.

The engine was written by the author for the HackerRank Orchestrate December 2026 challenge, and the author holds
the right to publish it. No competition dataset, media, problem statement or brand data is included.

# CampaignIQ

A campaign decision workspace built on an existing, tested decision engine (`campaign_agent`). The app adds an
API, storage, background jobs, a human review queue and a web interface. It contains **no decision
logic of its own**: every allocation, metric, statistic, verdict and compliance state comes from the engine's
functions, and a test checks that each API result equals a direct engine call.

Status: built and tested locally on synthetic demo data. **Not deployed and not published**: no remote, no public
URL. Live mode was tested with a handful of real free-tier calls; the container image and the CI workflow have
not been run yet (see
[docs/deployment.md](docs/deployment.md)).

![Executive overview (synthetic demo data)](docs/screenshots/overview-light.png)

More screenshots are in [docs/screenshots](docs/screenshots). Docs: [architecture](docs/architecture.md),
[security](docs/security.md), [deployment](docs/deployment.md), [testing](docs/testing.md).

## Demo data

`demo_data/generate.py` writes a **synthetic** dataset in the engine's schema: three invented brands
(Larkspur Coffee, Tidewell Mobile, Fernway Grocer), 24 requests, deliveries, outcome and guardrail reports,
ad limits (caps, signed indivisible bookings, creative restrictions), A/B tests and video drop-off. No record
comes from the HackerRank Orchestrate dataset. Output is seeded; `--check` proves it regenerates identically.

The demo includes six hand-written compliance reviews, each labelled `demo_fixture` and **not model output**,
that exercise the engine's safeguards: a verified block, a reversed quote, a disproved played window, a
fabricated quote, an unsupported claim (sent to the human queue) and an altered quote. One request carries a
prompt-injection sentence; the allocation is unaffected because money is decided by code.

## Run the backend

```
pip install -r ../hackerrank-orchestrate-december26/code/requirements.txt   # the engine's dependencies
pip install -r backend/requirements.txt
python demo_data/generate.py
cd backend
python -m uvicorn campaigniq_api.main:app --port 8000      # API docs: http://127.0.0.1:8000/api/docs
python -m pytest -q                                        # 29 tests, no model calls
```

## Run the web interface

Needs Node.js 20 or later. With the backend running on port 8000:

```
cd frontend
npm ci
npm run dev          # http://localhost:5173, proxies /api to 127.0.0.1:8000
npm run typecheck
npm run build        # static files in frontend/dist
```

Pages: Executive Overview, Campaign Explorer (with a page per campaign), Budget Optimization Studio (what-if
plans from the same engine; nothing is saved), A/B Testing Intelligence, Creative Compliance Center (with the
human review queue), Evidence & Decision Audit (with a background re-run that checks the stored plan is
reproduced), System Analytics (health, run history, usage, CSV and JSON exports). Every chart has a table view;
light and dark themes; the interface only displays engine output and computes no figures of its own.

## Modes

- **demo** (default): synthetic data, model keys blanked before the engine loads, zero model calls.
- **live**: allows `POST /api/analysis` with `"mode": "live"` (one model review per case). Needs
  `GEMINI_API_KEY` and `CAMPAIGNIQ_ADMIN_TOKEN` in the backend's environment, a dataset with worked examples,
  and the `X-Admin-Token` header; capped by `CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY`. Tested on three competition
  cases with six real free-tier calls; that test found and fixed a bug (see [docs/live-test.md](docs/live-test.md)).

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | status, mode, live availability, dataset and engine fingerprints |
| GET | /api/overview | portfolio totals for the current run |
| GET | /api/campaigns, /api/campaigns/{id} | campaigns with brief, ads and cases (paginated, `q` filter) |
| GET | /api/cases | requests with their plans (paginated; `campaign_id`, `status` filters) |
| POST | /api/analysis | queue an engine (or live) analysis of one case; returns a job id |
| GET | /api/analysis/{job_id} | job status and result |
| POST | /api/simulate | what-if plan: budget, guardrail limit, excluded pairs; nothing is saved |
| GET | /api/experiments | A/B comparisons with statistics and the four-part interpretation |
| GET | /api/compliance | compliance blocks, verification states, human queue and decision history |
| GET | /api/evidence/{case_id} | full evidence, trace and provenance for one case |
| POST | /api/reviews/{block_id} | human decision (uphold / overturn) on an accepted block; re-plans |
| GET | /api/runs | run history with fingerprints |
| GET | /api/usage | model calls (zero in demo mode) |
| GET | /api/reports/{run_id} | run export, `format=json` or `csv` (the engine's output columns) |

Security: strict ID patterns, 16 KB body limit, POST rate limit, security headers and a content security policy,
CORS limited to the local frontend, generic error messages with request IDs, and an admin token for live calls
and for review decisions from other machines or through a proxy. Details and known limits:
[docs/security.md](docs/security.md).

## Tests

```
cd backend && python -m pytest -q                 # 29 API tests
cd frontend && npm run build && cd ..
pip install -r e2e/requirements.txt && python -m playwright install chromium
python -m pytest e2e -q                           # 20 browser tests on the production build
python e2e/screenshots.py                         # refresh docs/screenshots from the running app
```

## Engine location

The backend imports the engine from `CAMPAIGNIQ_ENGINE_DIR` (default `../hackerrank-orchestrate-december26/code`).
That engine is a competition submission; it is referenced, not copied, and this repository must not be
published until its publication rights are confirmed.

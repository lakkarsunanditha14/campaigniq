# Architecture

CampaignIQ is a workspace around an existing decision engine (`campaign_agent`, pinned in `engine/` from its own
repository by `scripts/sync_engine.py`, with a checksum manifest). It adds an API, storage, background jobs, a human review queue
and a web interface. **It has no decision logic of its own.**

```
 Browser (React)  ──/api──▶  FastAPI (backend/campaigniq_api)  ──imports──▶  campaign_agent (engine/, pinned)
   displays only              main.py     routes, validation, security          build_pack → assemble → check_row
                              service.py  read models, re-plans, scenarios        validate_review, uncertainty.report
                              engine.py   one adapter around the engine
                              history.py  reads the engine's evaluation files (historical figures)
                              store.py    app SQLite: runs, results, jobs, reviews, usage, scenarios
                                   │
                                   └──reads──▶ dataset (demo_data/dataset: synthetic, same schema as the engine's)
```

## Who computes what

| Figure | Computed by |
|---|---|
| Allocations, held-back budget, rationale | engine (`build_pack`, `assemble`) |
| Metrics, guardrail rates, A/B statistics, verdicts, interpretation | engine (`metrics`, `stats`) |
| Compliance checks (quote status, violation state) and repair or quarantine | engine (`validate_review`, `assemble`) |
| Output validation | engine (`check_row`) |
| Projected outcomes | engine (`uncertainty.report`) |
| Sample planner (outcomes per arm for a chosen effect) | the engine's sample-size formula from `stats.rate_comparison`, with the effect as a parameter (`Engine.outcomes_per_arm`); a test requires it to equal the engine's own 20% figure. The extra spend multiplies by each arm's observed cost per outcome and is labelled an estimate. |
| Totals on the overview (sums of the rows above) | backend `service.summarize` (addition only). The headline uses the latest request per campaign, because a campaign's requests overlap in time and their budgets are not additive spend. |
| Per-placement detail in a scenario (binding constraint, step) | parsed from the engine's own allocation trace, not recomputed |
| Historical usage, cost and evaluation figures | read from the engine's `evaluation/` files by `history.py`; never measured by this server |
| Anything shown in the browser | nothing: the web interface formats numbers and never derives new ones |

A backend test runs every case through the API and directly through the engine and requires identical output.
Private engine fields (names starting with `_`, such as full-precision p-values) are stripped from responses,
and a test checks that none appear.

## Runs and human decisions

- A **run** re-plans every case. It is keyed by three fingerprints: the dataset, the engine source, and the
  set of human decisions. Identical inputs reuse the stored run, so restarting the server does not create
  new runs.
- A **human decision** (uphold or overturn) applies only to a compliance block that the engine accepted.
  - Overturning removes that block from the case's review, and the engine re-plans the case.
  - Every decision is kept; the latest one per block applies.
  - The response shows the plan before and after.
- **What-if simulations** call the same engine with overrides (budget, guardrail limit, excluded
  placements). Excluded placements must be ones the engine found eligible. The guardrail limit can only be
  tightened: a looser value is refused with 422, so no input from the browser can weaken a mandatory rule.
  Simulations are not stored. A user can **save a scenario**: the server recomputes the plan and stores the
  inputs and result in the `scenarios` table. The browser never sends a result to be stored.
- **Background analysis jobs** run on a pool of two threads. Jobs still unfinished when the server stops are
  marked failed at the next start, never left "running".

## Modes

- **Demo** (default):
  - the synthetic dataset;
  - model API keys removed from the environment before the engine is imported;
  - compliance reviews come from hand-written fixtures marked `demo_fixture: true`;
  - zero model calls.
- **Live** reviews one case with the engine's Gemini reviewer. It needs:
  - an admin token;
  - a model key;
  - a dataset containing the engine's worked examples. The demo dataset has none, so live mode reports
    itself unavailable there.

  Live mode was tested on three competition cases (see `live-test.md`).
- **Read-only** (`CAMPAIGNIQ_READ_ONLY=1`, the container default for a public demo): on top of demo mode, the API
  refuses saved scenarios, review decisions and live analysis for everyone, admin token or not. Simulations still
  run and are never stored. The interface shows "Read-only demo" and disables those controls with a reason.

The engine's creative notes (`creative_notes.json`, written once by its vision step; not part of this
repository because it names competition media) describe each image and video. The adapter passes them into every evidence pack, as the engine's own run does, but only for media
files that exist in the active dataset. The demo dataset has no media, so it gets none.

## Web interface

React 19, TypeScript (strict), Vite, Tailwind CSS 4, Recharts and Lucide icons. The UI pieces are written
in the shadcn/ui style, using class-variance-authority, clsx and tailwind-merge; the shadcn CLI was not used.
- Each page is a separate code chunk. The chart library loads only on pages with charts.
- Every chart has a table view, and status is always shown with an icon and a label, never by color alone.
- Light and dark themes have their own color values.

Pages (React Router, one lazy chunk each): Overview, Campaigns (with a workspace per campaign), Budget Optimizer,
Experiments, Compliance, Decision Audit and System Analytics. Server state goes through TanStack Query, with a
30-second freshness window, no retry on 4xx, and invalidation after a review or a saved scenario. Filters and the
selected request are kept in the URL, so a view can be bookmarked or shared.

Keyboard and print:
- **Command palette** (`SearchDialog.tsx`): pages, actions and context actions (on an audit page: print, optimize,
  export) mixed with live search results in one keyboard-driven list.
- **Shortcuts** (`lib/shortcuts.ts`): one table drives the handler, the palette hints and the `?` sheet, and a unit
  test keeps it in step with the sidebar. Single-key shortcuts are ignored while a field has focus or a dialog is open.
- **Density**: a `data-density` attribute on `<html>` sets the row padding through CSS variables; tables use them.
- **Printing** (`PrintReport.tsx`): a print-only layout on the Decision Audit page, from the same evidence record.
  Print CSS hides the app shell, forces the light palette and sets A4 margins.

Design system: an Inter variable font with tabular numerals, a 4/8 px spacing scale, 6–8 px radii, hairline
borders instead of shadows, navy #0F172A with a single indigo accent #4F46E5, and reserved status colours
(#15803D positive, #B45309 warning, #B91C1C negative) that always come with an icon and a label.

Diagrams (entity-relationship and sequence) are in [academic/diagrams.md](academic/diagrams.md).

## API reference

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

Interactive API documentation is served at `/api/docs` when the server runs.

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

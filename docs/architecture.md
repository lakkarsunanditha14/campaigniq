# Architecture

CampaignIQ is a workspace around an existing decision engine (`campaign_agent`, in the separate
`hackerrank-orchestrate-december26/code` folder). It adds an API, storage, background jobs, a human review queue
and a web interface. **It has no decision logic of its own.**

```
 Browser (React)  ──/api──▶  FastAPI (backend/campaigniq_api)  ──imports──▶  campaign_agent (engine, unchanged)
   displays only              main.py     routes, validation, security          build_pack → assemble → check_row
                              service.py  read models, re-plans, what-ifs        validate_review, uncertainty.report
                              engine.py   one adapter around the engine
                              store.py    SQLite: runs, results, jobs, reviews, usage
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
| Totals on the overview (sums of the rows above) | backend `service.summarize` (addition only) |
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
  placements). Excluded placements must be ones the engine found eligible. Simulations are never stored.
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

The engine's creative notes (`creative_notes.json`, written once by its vision step) describe each image and
video. The adapter passes them into every evidence pack, as the engine's own run does, but only for media
files that exist in the active dataset. The demo dataset has no media, so it gets none.

## Web interface

React 19, TypeScript (strict), Vite, Tailwind CSS 4, Recharts and Lucide icons. The UI pieces are written
in the shadcn/ui style, using class-variance-authority, clsx and tailwind-merge; the shadcn CLI was not used.
- Each page is a separate code chunk. The chart library loads only on pages with charts.
- Every chart has a table view, and status is always shown with an icon and a label, never by color alone.
- Light and dark themes have their own color values.

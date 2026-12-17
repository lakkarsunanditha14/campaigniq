# Deployment

**Status: deployed** on a Render free web service from `render.yaml`: **https://campaigniq-cxkl.onrender.com**

Verified on 2026-12-17 against the live site: health reports demo mode, read-only and 24 synthetic cases; saving a
scenario is refused with 403; all seven pages load with no errors; the content security policy and security headers
are present. The free instance sleeps after 15 minutes without traffic, so the first request after that can take
about a minute.

## The public-demo configuration

A public deployment should run exactly what the container runs by default:

| Setting | Value | Why |
|---|---|---|
| `CAMPAIGNIQ_MODE` | `demo` | No model calls and no API key on the server |
| `CAMPAIGNIQ_READ_ONLY` | `1` | The API refuses saved scenarios, review decisions and live analysis for everyone |
| `CAMPAIGNIQ_DATASET_DIR` | `demo_data/dataset` | Synthetic data only: invented brands, seeded, reproducible |
| `CAMPAIGNIQ_HISTORY_DIR` | unset | Historical run records stay private; System Analytics says they are unavailable |
| `CAMPAIGNIQ_SERVE_MEDIA` | unset | No media is served (the demo set has none) |

What visitors can still do: browse every page, filter and export tables, open audit trails, print reports, and
run what-if simulations in the Budget Optimizer. Simulations are computed by the engine and never stored.

The server checks its settings at startup and stops with a message naming the variable if, for example, read-only
and live mode are both set, live mode has no admin token of at least 16 characters, a CORS entry is not an origin
(or is `*`), or the static folder has no `index.html`.

## One container

```
docker build -t campaigniq .
docker run --rm -p 8000:8000 campaigniq          # http://127.0.0.1:8000
```

- The build needs nothing outside this repository. The engine is the pinned copy in `engine/`.
- The image runs as the non-root user `campaigniq`, keeps its state in `/var/lib/campaigniq`, has a health check
  on `/api/health`, and listens on `$PORT` (default 8000), which most hosting platforms set.
- State is not needed for the public demo: a restart starts clean. Mount a volume on `/var/lib/campaigniq` only if
  run history should survive restarts.

Checked without Docker: the exact set of files the image copies was assembled in a temporary folder and started
with the image's environment and a `$PORT`. Health reported demo, read-only and synthetic data; saving was refused
with 403; a simulation returned 200; the interface and deep links were served.

## Recommended free host (checked 2026-12-17, not yet used)

**Render, free web service, from the `Dockerfile`.** As reported in December 2026 (secondary sources; confirm on
render.com before deploying): 750 free instance hours per workspace per month, enough for one service running all
month; the service sleeps after 15 minutes without traffic and takes about a minute to wake; the local disk is
wiped on every restart or sleep; no persistent disk on the free plan. None of these hurt a read-only demo: nothing
is meant to be saved, and the engine rebuilds its run from the synthetic data at startup. Settings to keep: the
image's defaults (demo, read-only). Render sets `$PORT`, which the image honours, and its health check path is
`/api/health`.

Not chosen: Hugging Face Spaces (Docker Spaces now appear to need a paid plan), any host that requires a payment
card on file for a free tier.

`render.yaml` describes this service (free plan, Dockerfile, health check, demo and read-only). The owner creates the account, connects the repository and presses deploy. No token is needed here, and none
should be shared in chat.

## Without a container

```
pip install -r backend/requirements.txt
cd frontend && npm ci && npm run build && cd ..
export CAMPAIGNIQ_STATIC_DIR=frontend/dist CAMPAIGNIQ_READ_ONLY=1     # PowerShell: $env:NAME="value"
cd backend && python -m uvicorn campaigniq_api.main:app --host 0.0.0.0 --port 8000
```

A relative `CAMPAIGNIQ_STATIC_DIR` is resolved against the project folder, so it works from any directory.

## Frontend on a static host (optional)

`frontend/vercel.json` configures the Vite build with a single-page-app fallback. Build with `VITE_API_BASE` set
to the API's origin, and add the frontend's origin to `CAMPAIGNIQ_CORS_ORIGINS` on the API. One container is
simpler: one origin, no CORS.

## All settings

| Variable | Default | Notes |
|---|---|---|
| `CAMPAIGNIQ_MODE` | `demo` | `live` enables model reviews (needs an admin token and a model key) |
| `CAMPAIGNIQ_READ_ONLY` | off (container: on) | Public demo; cannot be combined with live mode |
| `CAMPAIGNIQ_ADMIN_TOKEN` | empty | Required for live mode, at least 16 characters |
| `GEMINI_API_KEY` | empty | Live mode only; use a free-tier key; never commit it |
| `CAMPAIGNIQ_ENGINE_DIR` | `engine/` | Folder containing `campaign_agent/` |
| `CAMPAIGNIQ_HISTORY_DIR` | unset | Folder whose `evaluation/` holds historical run records |
| `CAMPAIGNIQ_DATASET_DIR` | `demo_data/dataset` | Same schema as the engine's dataset |
| `CAMPAIGNIQ_VAR_DIR` | `var/` | SQLite database (runs, reviews, jobs, live quota) |
| `CAMPAIGNIQ_STATIC_DIR` | empty (off) | Built web interface to serve; relative to the project folder |
| `CAMPAIGNIQ_CORS_ORIGINS` | local dev server | Only needed when the UI is on another origin; `*` is refused |
| `CAMPAIGNIQ_POST_RATE_PER_MINUTE` | `30` | Per client address |
| `CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY` | `20` | Per UTC day, reserved atomically before a job starts |
| `PORT` | `8000` | Container only |

# Deployment

**Status: pending.** CampaignIQ has not been deployed anywhere, and there is no public URL. Three things are
outstanding:
- hosting credentials;
- confirmed rights to publish the engine and this app;
- a container build test (Docker is not installed on the development machine, so the `Dockerfile` has never
  been built or run).

## One container (prepared, not yet built)

The API serves the built web interface when `CAMPAIGNIQ_STATIC_DIR` is set. The `Dockerfile` does this in
demo mode. The engine is passed as a named build context, so only its `campaign_agent` package and
`requirements.txt` are copied in, never its `.env`, cache or traces.

```
docker build --build-context engine=../hackerrank-orchestrate-december26/code -t campaigniq .
docker run --rm -p 8000:8000 campaigniq          # http://localhost:8000
```

The image runs as a non-root user, keeps its state in `/var/lib/campaigniq` (mount a volume to keep run
history), and has a health check on `/api/health`.

## Without a container

```
cd frontend && npm ci && npm run build && cd ..
set CAMPAIGNIQ_STATIC_DIR=frontend/dist       (PowerShell: $env:CAMPAIGNIQ_STATIC_DIR="frontend/dist")
cd backend && python -m uvicorn campaigniq_api.main:app --host 127.0.0.1 --port 8000
```

## Settings

| Variable | Default | Notes |
|---|---|---|
| `CAMPAIGNIQ_MODE` | `demo` | `live` enables model reviews (needs the next two) |
| `CAMPAIGNIQ_ADMIN_TOKEN` | empty | Set on any shared or public deployment |
| `GEMINI_API_KEY` | empty | Live mode only; use a free-tier key |
| `CAMPAIGNIQ_ENGINE_DIR` | `../hackerrank-orchestrate-december26/code` | Folder containing `campaign_agent/` |
| `CAMPAIGNIQ_DATASET_DIR` | `demo_data/dataset` | Same schema as the engine's dataset |
| `CAMPAIGNIQ_VAR_DIR` | `var/` | SQLite database (runs, reviews, jobs, usage) |
| `CAMPAIGNIQ_STATIC_DIR` | empty (off) | Built web interface to serve |
| `CAMPAIGNIQ_CORS_ORIGINS` | local dev server | Only needed when the UI is on another origin |
| `CAMPAIGNIQ_POST_RATE_PER_MINUTE` | `30` | Per client address |
| `CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY` | `20` | Counts all recorded live calls |

## Before going public

1. Confirm publication rights for the engine and for CampaignIQ.
2. Build and run the image, then run the browser tests against it.
3. Set `CAMPAIGNIQ_ADMIN_TOKEN`. Keep `CAMPAIGNIQ_MODE=demo` unless live reviews are wanted and funded.
4. Put TLS and request limits at the proxy (see `security.md`, Known limits).
5. Push the repository and set the CI variable `ENGINE_REPOSITORY` (see `.github/workflows/ci.yml`), so CI
   tests against the real engine.

## Frontend on a static host (prepared, not deployed)

`frontend/vercel.json` configures a Vite build with a single-page-app fallback and basic headers. The interface
calls the API at the same origin unless `VITE_API_BASE` is set at build time. A separately hosted interface also
needs its origin added to `CAMPAIGNIQ_CORS_ORIGINS` on the API. Review decisions and saved scenarios from
another machine need the admin token, which only a trusted proxy should add. No hosting account was used, and no
URL exists.

# Security

## What is protected

- **Model keys.**
  - In demo mode, keys are removed from the environment before the engine loads, so a misconfigured demo
    cannot call a model.
  - Keys are never returned by the API. A test checks that the health response contains no secrets or paths.
- **Paid model calls (live mode).** They need `CAMPAIGNIQ_ADMIN_TOKEN` and the `X-Admin-Token` header (compared
  in constant time), and are capped by `CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY` per UTC day (see SEC-01 below).
- **Public demo (read-only).** With `CAMPAIGNIQ_READ_ONLY=1` the API itself refuses saved scenarios, review
  decisions and live analysis with 403 for every caller, with or without the admin token. The interface disables
  those controls and says why, but the protection is the server's, not the browser's. Simulations still run and
  are never stored.
- **Human review decisions** change plans, so:
  - with an admin token set, they require it;
  - without one, they are accepted only from the same machine;
  - requests carrying proxy headers (`Forwarded`, `X-Forwarded-For`, `X-Real-IP`) are never treated as
    local. Without this, a reverse proxy on the same machine would make every visitor look local. A test covers it.
- **The engine and its output.** The API cannot change the engine's decision rules. Overrides are limited to
  budget, guardrail limit and excluding placements the engine already found eligible.

## Controls

| Control | Where |
|---|---|
| Strict request bodies (unknown fields rejected), typed ID patterns on every path parameter | `main.py` (Pydantic) |
| POST bodies must declare a length of at most 16 KB (411 or 413 otherwise) | middleware |
| POST rate limit per client address (default 30 per minute; 429) | middleware |
| Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` | middleware |
| Content Security Policy: `default-src 'none'` for the API; for the web interface only same-origin scripts, no inline scripts, no framing | middleware |
| `Cache-Control: no-store`, except content-hashed static assets | middleware |
| CORS limited to the configured origins (default: the local dev server) | `CAMPAIGNIQ_CORS_ORIGINS` |
| Generic error bodies with a request ID; stack traces stay in the server log | exception handlers |
| Briefs and model text rendered as text, never as HTML | `CampaignDetail.tsx`, all pages |
| Static files served only from inside the build folder (path traversal refused) | `web_interface` route |
| CI: fails if an env file or something shaped like an API key is committed | `.github/workflows/ci.yml` |

The prompt-injection probe in the demo data (case_08) is treated as data. A test checks that it does not
change the plan.

## Fixed in the final release

**SEC-01: the live-review limit could be exceeded by parallel requests.** The old check counted finished calls,
then started a job; several requests arriving together all passed the check before any of them finished.

- *Now:* the count and the job's reservation happen in one SQLite transaction (`BEGIN IMMEDIATE`). Queued, running
  and finished jobs all hold their slot for that UTC day. A job that fails releases its slot; one that ran is
  counted as used. After a restart, queued jobs are released and running ones are counted, so a crash cannot
  refund work that may have reached the model.
- *Order of checks:* read-only refusal, then whether live mode is available, then the admin token, then the
  atomic reservation. A request without a valid token reserves nothing.
- *Tests:* three parallel requests with a limit of one return 202, 429, 429; two separate store objects on the
  same database cannot both reserve the last slot; the limit resets per UTC day.

**SEC-02: job errors could reveal server file paths.** A failed background job stored the raw exception text,
which could include absolute paths, and the job-status endpoint returned it.

- *Now:* the client sees "the analysis could not be completed (reference err_...); the details are in the server
  log". The full exception is written to the server log under the same reference, so an operator can find it.
- *Also:* only the API's own input errors (`InputError`) are explained to the client. Any other unexpected error
  becomes a generic 500 with a request ID.
- *Tests:* a worker failure whose message contains a file path never reaches the client, and the reference appears
  in the log.

## Known limits

- Behind a reverse proxy the rate limit sees the proxy's address, so all visitors share one budget. Set
  limits at the proxy too.
- No user accounts. The admin token is a single shared secret, and the decision history records "admin" or
  "local reviewer", not a person.
- With an admin token set, the web interface cannot submit reviews (it has no token field). A public deployment
  should use `CAMPAIGNIQ_READ_ONLY=1`, which refuses saving actions for everyone.
- SQLite suits one server process. Several replicas would need a shared database.
- No independent penetration test has been done.

## Dashboard additions (this release)

- **Guardrail input:** a scenario's guardrail limit may only be equal to or below the client's limit. The server
  refuses a looser value with 422; the browser check is a convenience, not the protection.
- **Saved scenarios:** the body carries inputs only. The server recomputes the plan before storing it, so a client
  cannot store invented results. Saving needs the same permission as a review decision: a local request, or the
  admin token.
- **Media:** `/api/media/{ad_id}/{index}` is off unless `CAMPAIGNIQ_SERVE_MEDIA=1`, because competition creatives
  must not be redistributed. When on:
  - the file is found through the dataset's ad record, never a path from the client;
  - it must resolve inside the dataset's `media` folder;
  - only image and MP4 types are served, with `Cross-Origin-Resource-Policy: same-origin`.
- **Case reports:** `/api/reports/case_N` returns the decision record without private engine fields, keys or local
  paths (tested).
- **Search and filters:** inputs are length-limited, the sort keys come from an allow-list, and dates are
  validated. All SQL is parameterized.

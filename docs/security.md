# Security

## What is protected

- **Model keys.**
  - In demo mode, keys are removed from the environment before the engine loads, so a misconfigured demo
    cannot call a model.
  - Keys are never returned by the API. A test checks that the health response contains no secrets or paths.
- **Paid model calls (live mode).** They need `CAMPAIGNIQ_ADMIN_TOKEN` and the `X-Admin-Token` header (compared
  in constant time), and are capped by `CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY`. The cap counts all live calls ever
  recorded by the server, which is stricter than a daily limit.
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

## Known limits

- Behind a reverse proxy the rate limit sees the proxy's address, so all visitors share one budget. Set
  limits at the proxy too.
- No user accounts. The admin token is a single shared secret, and the decision history records "admin" or
  "local reviewer", not a person.
- With an admin token set, the web interface cannot submit reviews (it has no token field). A public
  deployment is therefore read-only for reviews, which matches the brief's "demo is read-only".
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

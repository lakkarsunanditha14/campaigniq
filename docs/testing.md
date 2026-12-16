# Testing

All tests run in demo mode and make no model calls.

| Suite | Command | What it covers |
|---|---|---|
| API (29 tests) | `cd backend && python -m pytest -q` | See the API list below |
| Browser (20 tests) | `python -m pytest e2e -q` (after `npm run build`) | See the browser list below |
| Demo data | `python demo_data/generate.py --check` | Regenerates from the seed and compares content hashes |
| Web types and build | `cd frontend && npm run typecheck && npm run build` | Strict TypeScript, production build |

The API suite covers:
- engine parity on all 24 cases and the budget identity;
- verdicts and their interpretation;
- compliance routing and the human-review flow;
- simulations and background jobs;
- security headers, CORS, body limits, the rate limit and token rules;
- proxy-forwarded requests;
- no leaked private fields;
- exports and demo-data reproducibility.

The browser suite runs the real API serving the production build in Chromium. It covers:
- every page renders with no console errors, failed requests or server errors;
- the totals on screen equal the API's;
- chart table views and search;
- a what-if run;
- experiment filters;
- the evidence re-run reproducing the stored plan;
- theme persistence and the keyboard skip link;
- no horizontal overflow at 375 px;
- the content security policy;
- the full review flow (a note that is too short is rejected first).

## Screenshots

`python e2e/screenshots.py` starts its own server with clean state and saves real captures of the running app
to `docs/screenshots/`. They show synthetic demo data, which the app's banner says.

## Not covered

- Live mode: six real calls on three cases only (see `live-test.md`). There is no automated live test, since each run costs free-tier quota.
- The container image: never built.
- The CI workflow: never run on GitHub.
- Browsers other than Chromium, and screen-reader testing.

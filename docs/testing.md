# Testing

All tests run in demo mode and make no model calls.

| Suite | Command | What it covers |
|---|---|---|
| API (65 tests) | `cd backend && python -m pytest -q tests` | See the API list below |
| Frontend units (25 tests) | `cd frontend && npm test` | Formatting and CSV safety, scenario input rules, status labels, pagination, the segmented control, the keyboard shortcut table |
| Browser (52 tests) | `python -m pytest e2e -q` (after `npm run build`) | See the browser list below |
| All of the above, recorded | `python scripts/record_test_results.py` | Writes real counts to `docs/test-results.json` |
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
- exports and demo-data reproducibility;
- dashboard endpoints (`test_dashboard.py`):
  - latest-request totals, which count each campaign once;
  - filters, sorting and unknown-sort refusal;
  - request detail;
  - the guardrail that can only be tightened;
  - scenario detail that reconciles with the plan;
  - saved scenarios recomputed by the server;
  - bounded search;
  - engine thresholds;
  - the sample planner, which must equal the engine's own 20% figure for every analyzed comparison;
  - historical figures read from the files, and handling of missing files;
  - the sanitized case report;
  - media off by default, and paths that cannot be controlled by the client.

The browser suite runs the real API serving the production build in Chromium. It covers:
- every page renders with no console errors, failed requests or server errors;
- overview figures equal the API's, including the table view;
- the redirect from old evidence links;
- global search (Ctrl K) to a campaign;
- campaign filters kept in the URL across a reload;
- a scenario run, and refusal of a looser guardrail;
- experiment filters and the interval plot;
- the audit reproduce button and expandable timeline steps;
- theme and sidebar persistence, and the keyboard skip link;
- no horizontal overflow at 360, 390, 768, 1024, 1440 and 1920 px;
- the page guides (what / why / what next), and hiding them across pages and reloads;
- the optimizer's numbered steps, observed leader versus supported winner, the compliance outcome order and the
  audit stages;
- the read-only public demo: controls disabled with a reason, and the API refusing every protected action;
- an unreachable API explained with a retry, not a crash;
- an accessible name on every control;
- the content security policy;
- saving a scenario;
- the full review flow in the dialog;
- command palette actions, G-letter page shortcuts, the `?` sheet, and shortcuts staying quiet while typing;
- Shift+Enter opening a request in the Budget Optimizer;
- the row-density setting (rows get shorter and the choice persists);
- the sample planner's figure against the API, and its warning on a confounded test;
- the print layout: only the report is shown, with the API's allocations and unallocated amount.

## Screenshots

`python e2e/screenshots.py` starts its own server with clean state and saves real captures of the running app
to `docs/screenshots/`:
- every page at 1440×900;
- the Overview and the Budget Optimizer also at 1920×1080, 1280×800, 768×1024 and 390×844;
- four pages in the dark theme;
- close-ups of the command palette and the sample planner, and the decision report in print layout at A4 width.

They show synthetic demo data, which the app's header says.

## Not covered

- Live mode: six real calls on three cases only (see `live-test.md`). There is no automated live test, since each run costs free-tier quota.
- The container image: never built.
- The CI workflow: never run on GitHub.
- Browsers other than Chromium (Firefox and WebKit were not installed), and screen-reader testing.
- Media previews with real files: the demo dataset has no media, so only the refusal and path rules are tested.
- Printing on a physical printer: the print layout is tested with Chromium's print emulation and a PDF render, not on paper.

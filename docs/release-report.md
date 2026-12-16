# Release report: CampaignIQ and the decision engine

Date: 2026-12-17. Everything below was run on the development machine, and the results are stated as observed.
Anything not run is marked **not verified**.

## Verdict: CONDITIONAL GO

- **The competition engine:** verified and reproducible.
- **CampaignIQ:** complete and tested locally on synthetic demo data.
- **What it needs before release:** publication rights, a built container, a CI run, and a decision on live
  mode. None of these can be done or claimed without the owner's credentials and approval.

## Competition engine (`hackerrank-orchestrate-december26`)

The checks ran in a temporary copy with no `.env` and no model keys, from the saved model reviews:

| Check | Result |
|---|---|
| Re-run of all 500 requests (`--reuse-reviews`, no model calls) | 500 rows, 0 verifier issues, validation 500 passed / 0 repaired / 0 quarantined |
| Reproduced `output.csv` against the submitted one | **byte-identical** |
| Evaluator | 500 PASS, no file problems |
| Independent checker (separate re-implementation of the statistics and rules) | 0 rows with violations, 0 unknown references |
| Worked samples | allocations 37/37, held-back budget 37/37, metric pairs 37/37, metric fields 2152/2160 (see below) |
| Regression, mutation and adversarial tests | 84/84 passed |
| Engine files changed since the stage-1 safeguards | none |

The 8 missed metric fields are known gaps in the reference file. The reference leaves `spend_usd` and
`qualifying_outcomes` empty for 4 pairs (for example ad_13 in scope_29). The allocations on those rows still match.

## CampaignIQ (`campaigniq`, local git repository, no remote)

| Check | Result |
|---|---|
| API tests, demo mode | 29 passed |
| Browser tests (Chromium on the production build, real API) | 20 passed: every page loads with no console errors |
| Engine parity | every case through the API equals a direct engine call (API test); on the competition data, the 500 saved submission reviews reproduce all 500 submitted rows exactly |
| TypeScript strict typecheck and production build | pass (first load 369 KB, 117 KB gzipped) |
| `npm audit` | 0 vulnerabilities |
| Demo data regenerated from its seed | content hash matches |
| Scan of every repository file for the model key and the owner's email | 0 hits |
| Screenshots | 11 real captures of the running app in `docs/screenshots` (synthetic data, labelled on screen) |

Security work found and fixed one real gap during this stage. Without an admin token, a reverse proxy on the
same machine would have let any visitor post review decisions; a test now covers it. See `security.md`.

## Not verified

- **Live model mode (tested on three cases only).** See `live-test.md`. Six real free-tier calls were made on
  the competition dataset.
  - The guards held: missing or wrong token gave 401, and the call cap gave 429.
  - No key appeared in any response, log or stored state.
  - The test found a real bug: the live review was not given the engine's creative notes, so it missed an image
    violation in case_101 and funded the non-compliant ad. After the fix, both models caught the violation and
    matched the submission.
  - Three cases are a smoke test, not a measure of live accuracy. The demo dataset still has no worked
    examples, so live mode stays unavailable there.
- **Container image:** the `Dockerfile` is written but has never been built, because Docker is not installed.
- **CI workflow:** written and parsed as valid YAML, but never run on GitHub (no remote). Its backend and
  browser jobs need the repository variable `ENGINE_REPOSITORY`, and fail with an explicit message until it is set.
- **Deployment:** pending, with no URL. It needs hosting credentials and publication rights.
- **Accessibility and browsers:** no screen-reader test; browsers other than Chromium not tested.

## Conditions for GO

1. The owner confirms the right to publish the engine and CampaignIQ.
2. The container builds and the browser tests pass against it.
3. A remote is added, `ENGINE_REPOSITORY` is set, and CI goes green.
4. Live mode passed a three-case smoke test. Before relying on it, test a larger sample, or release it disabled.
5. `CAMPAIGNIQ_ADMIN_TOKEN` is set on any shared deployment.

# Testing report

Date of the recorded run: 17 December 2026. Machine: Windows 11, Python 3.11, Node.js LTS, Chromium (Playwright).
Data: the synthetic demo dataset (24 requests). Mode: demo, with no model calls.

## Results

| Suite | Tests | Passed | Failed | Source |
|---|---|---|---|---|
| API (pytest) | 65 | 65 | 0 | `docs/test-results.json` |
| Frontend units (Vitest) | 25 | 25 | 0 | `docs/test-results.json` |
| Browser (Playwright, Chromium) | 52 | 52 | 0 | `docs/test-results.json` |
| TypeScript strict typecheck | – | clean | – | `npm run typecheck` |
| Dependency audit | – | 0 vulnerabilities | – | `npm audit` |

Regenerate with `python scripts/record_test_results.py`.

## Defects found by testing during this release

| Found by | Defect | Fix |
|---|---|---|
| API test (media) | The media listing endpoint returned a `None` Cache-Control header and crashed in middleware. | Default to `no-store`. |
| Code review | Simulations could loosen the client's guardrail. | Server refuses with 422; the browser validates too. |
| Code review | The old overview added overlapping requests' budgets as if they were spend. | Latest request per campaign, with all-requests shown separately. |
| Unit test design | Non-numeric budget or limit text passed browser validation (the server still refused it). | `budgetError` and `limitError` reject non-finite input. |
| Browser test (390 px, 768 px) | Wide tables pushed grid columns past the screen. | Grid items may shrink (`min-width: 0`); tables scroll inside their panel. |
| Screenshot review (768 px) | The optimizer's question text was squeezed into one word per line. | Two-column header only from 1280 px. |
| Screenshot review | Campaign status was computed over all requests, while the amounts beside it were for the latest request. | Status follows the latest request; a pending review still shows first. |
| Screenshot review | Chart axis ticks fell on $55 and $110. | Ticks on 1-2-2.5-5 steps. |
| Screenshot review | The "share recommended" label disappeared when nothing was unallocated. | Label drawn on whichever segment ends the bar. |

## Decision engine (final release, 2026-12-17)

Run on the engine version pinned in `engine/`, from a clean copy with no key and no cache:
- `test_evaluator.py`: 139 tests passed, including adversarial quote and evidence tests and statistical
  mutations that the independent checker and the evaluator must each catch.
- 500 rows reproduced offline from saved reviews; the verifier reported 0 issues and validation passed 500.
- Compared with the earlier output, two rows changed in one rounding field (`within_limit_whole_interval`, case_216
  and case_456); no allocation changed. The historical submission files were not touched.

The local evaluator's 500 PASS is a self-check written for this project. **It is not the official competition
score.**

## Not covered
- Live mode: no automated test, because every call uses free-tier quota (a manual test of six calls is in
  `docs/live-test.md`).
- Firefox, WebKit and screen readers.
- The Docker image (never built) and the CI workflow (never run on GitHub; there is no remote).
- Media previews with real files: the demo dataset has none.

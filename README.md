<div align="center">

# CampaignIQ

**A decision dashboard that shows where a campaign's next budget should go, and why.**

[![CI](https://github.com/lakkarsunanditha14/campaigniq/actions/workflows/ci.yml/badge.svg)](https://github.com/lakkarsunanditha14/campaigniq/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.128-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

</div>

![CampaignIQ overview](docs/screenshots/overview-1440x900-light.png)

## What it does

Marketing teams run A/B tests and ask how to split the next budget across ads and markets. CampaignIQ answers with
a plan that can be checked, not just trusted:

- **Code decides the money, not a language model.** Budgets are allocated by a deterministic engine that respects
  every cap, limit and booking.
- **Statistics before claims.** A/B results use exact tests; "looked better" and "proven better" are shown apart.
- **Compliance claims are verified.** A model's claim that an ad breaks a rule is checked against the source text
  and the ad's records. Anything uncertain waits for a person.
- **Every decision has an audit trail**, from the question asked to the final checks, with a printable report.

## Architecture

```mermaid
flowchart LR
    U(["User"]) --> W

    subgraph WEB["Web interface: React and TypeScript"]
        W["7 pages with guides, charts and audit trail"]
    end

    subgraph API["API: FastAPI"]
        R["REST endpoints"] --> J["Background jobs"]
        R --> G["Read-only guard, quota, rate limit"]
    end

    subgraph ENG["Decision engine: campaign_agent"]
        E1["Evidence"] --> E2["Statistics"] --> E3["Allocation"] --> E4["Compliance checks"] --> E5["Validation"]
    end

    W -->|JSON| R
    J --> E1
    R --> DB[("SQLite: runs, reviews, jobs")]
    E1 --> DS[("Synthetic demo dataset")]
    E4 -.->|live mode only| M["Gemini model review"]
```

The API has **no decision logic of its own**: every figure comes from the engine, and a test checks that each API
result equals a direct engine call.

### How one decision is made

```mermaid
flowchart TD
    A["Decision request: budget, goal, guardrail"] --> B["Read evidence up to the cutoff date"]
    B --> C{"A/B test settled?"}
    C -->|yes| D["Exact test and 95 percent intervals"]
    C -->|no| E["Pending: no claim made"]
    D --> F["Allocate budget within caps, ad limits and bookings"]
    E --> F
    F --> Q{"Compliance claim?"}
    Q -->|supported by records| H["Exclude the ad and re-plan"]
    Q -->|contradicted| I["Ignore the claim"]
    Q -->|uncertain| J["Hold the money for a person"]
    H --> K["Verifier: budget identity, limits, every cited number"]
    I --> K
    J --> K
    K --> L(["Recommendation and audit trail"])
```

## Pages

| Page | Answers |
|---|---|
| **Overview** | Where is the money going, and what needs a decision? |
| **Campaigns** | Every campaign and each budget request made for it |
| **Budget Optimizer** | What if the budget, guardrail or placements change? |
| **Experiments** | Which A/B results can actually be trusted? |
| **Compliance** | Which claims hold money back, and which need a person? |
| **Decision Audit** | Why was this decided, step by step? |
| **System Analytics** | Is the system healthy, and what did a full run cost? |

Every page opens with a short guide (what it shows, why it matters, what to do next), and every key number is
tagged as a **Plan**, **Estimate**, **Check**, **Live** or **Historical** figure.

<table>
<tr>
<td><img src="docs/screenshots/budget-optimizer-1440x900-light.png" alt="Budget Optimizer"></td>
<td><img src="docs/screenshots/compliance-1440x900-dark.png" alt="Compliance review, dark theme"></td>
</tr>
<tr>
<td align="center"><sub>Budget Optimizer: what-if scenarios, re-planned by the engine</sub></td>
<td align="center"><sub>Compliance: every claim verified before it can move money</sub></td>
</tr>
</table>

## Quick start

**Docker** (the public-demo setup: synthetic data, read-only, no API key)

```bash
docker build -t campaigniq .
docker run --rm -p 8000:8000 campaigniq      # open http://127.0.0.1:8000
```

**Local development** (Python 3.11, Node.js 22)

```bash
pip install -r backend/requirements.txt
cd backend && python -m uvicorn campaigniq_api.main:app --port 8000     # API
cd frontend && npm ci && npm run dev                                     # http://localhost:5173
```

On Windows, `./start.ps1` does all of this in one step.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Recharts, Radix UI |
| Backend | FastAPI, Pydantic, SQLite (WAL), background job pool |
| Engine | Python, SciPy (exact tests, Wilson intervals), JSON Schema validation |
| Testing | pytest, Vitest, Playwright (Chromium) |
| Delivery | Docker (non-root, health check), GitHub Actions, Render |

## Quality

| Check | Result |
|---|---|
| API tests | 65 passed |
| Frontend unit tests | 25 passed |
| Browser end-to-end tests | 52 passed |
| Decision engine tests | 139 passed, including adversarial and tamper tests |
| Dependency audit (npm) | 0 vulnerabilities |
| Secret scan, files and history | clean |

## Security

- **Read-only public demo:** saving, review decisions and live model calls are refused by the server itself.
- **Live model calls** need an admin token and are capped per day by an atomic quota.
- **No internal details leak:** errors return a reference ID, never file paths or stack traces.
- Strict input validation, rate limiting, a content security policy and security headers.

Details: [docs/security.md](docs/security.md).

## Project structure

```
backend/      FastAPI app and API tests
frontend/     React web interface and unit tests
engine/       decision engine (pinned copy, checksum manifest)
demo_data/    synthetic dataset and its generator
e2e/          Playwright browser tests
docs/         architecture, security, deployment, testing, reports
```

## Documentation

[Architecture](docs/architecture.md) · [Security](docs/security.md) · [Deployment](docs/deployment.md) ·
[Testing](docs/testing.md) · [First-visit walkthrough](docs/walkthrough.md) ·
[Final release report](docs/final-release-report.md) · [Academic documents](docs/academic)

## Limitations

- Built and tested on **synthetic data**; not certified for real financial decisions.
- The compliance check matches words and recorded facts; it cannot judge meaning, so uncertain claims need a person.
- No user accounts; SQLite with a single server process.

---

<sub>The decision engine was written by the author for the HackerRank Orchestrate December 2026 challenge. No
competition dataset, media or brand data is included.</sub>

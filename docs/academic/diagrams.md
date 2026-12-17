# Diagrams

The diagrams are written in Mermaid, which GitHub renders. They describe the code as it is: the table and
column names come from `backend/campaigniq_api/store.py`.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["React + TypeScript<br/>7 pages, TanStack Query"]
    end
    subgraph Backend["FastAPI backend (campaigniq_api)"]
        M["main.py<br/>routes, validation, security"]
        SV["service.py<br/>read models, scenarios, reviews"]
        H["history.py<br/>historical figures"]
        EA["engine.py<br/>adapter"]
        ST[("App SQLite<br/>runs, results, jobs,<br/>reviews, usage, scenarios")]
    end
    subgraph Engine["campaign_agent (unchanged)"]
        E["evidence → stats → allocate<br/>→ review checks → validate"]
    end
    DS[("Dataset<br/>read-only")]
    EV["Engine evaluation files<br/>read-only"]
    G["Gemini<br/>live mode only, admin token"]
    UI -- "/api JSON" --> M
    M --> SV
    SV --> EA
    SV --> ST
    M --> H
    H --> EV
    EA --> E
    E --> DS
    E -. "live only" .-> G
```

## Entity-relationship: application database (SQLite, read-write)

```mermaid
erDiagram
    RUNS ||--o{ RESULTS : "plans one row per request"
    RUNS {
        text id PK "run_ + 12 hex"
        text created_at
        text trigger "startup, review, ..."
        text mode "demo or live"
        text dataset_hash
        text engine_hash
        text decisions_hash "fingerprint of review decisions"
        text status
        real seconds
        text summary_json
    }
    RESULTS {
        text run_id PK, FK
        text case_id PK
        text result_json "engine output, trace, evidence"
    }
    JOBS {
        text id PK
        text kind "analysis"
        text status "queued, running, completed, failed"
        text created_at
        text started_at
        text finished_at
        text input_json
        text result_json
        text error
    }
    REVIEWS {
        int id PK
        text block_id "case:ad:scope"
        text decision "uphold or overturn"
        text note
        text reviewer
        text created_at
    }
    USAGE {
        int id PK
        text created_at
        text job_id
        text mode
        text model
        int calls
        int input_tokens
        int output_tokens
    }
    SCENARIOS {
        text id PK
        text created_at
        text case_id "indexed with created_at"
        text name
        text inputs_json "budget, limit, exclusions"
        text result_json "recomputed by the server"
        text author
    }
    JOBS ||--o{ USAGE : "may record model calls"
```

`REVIEWS.block_id` and `SCENARIOS.case_id` refer to records in the read-only dataset, not to tables in this
database. The latest review per block applies, and all of them are kept.

## Entity-relationship: source dataset (read-only, engine schema)

```mermaid
erDiagram
    CAMPAIGN ||--o{ DECISION_REQUEST : "asks"
    CAMPAIGN ||--o{ AD : "owns (peer ads are context only)"
    DECISION_REQUEST ||--o{ CASE_SCOPE : "offers markets"
    CASE_SCOPE ||--o{ AD_LIMIT : "caps and bookings"
    AD ||--o{ DELIVERY : "runs as"
    DELIVERY ||--o{ OUTCOME_REPORT : "settles"
    DELIVERY ||--o{ SECONDARY_REPORT : "guardrail metric"
    DELIVERY ||--o{ VIDEO_SEGMENT : "drop-off"
    AB_TEST }o--|| DELIVERY : "arm uses"
```

## Sequence: running a scenario

```mermaid
sequenceDiagram
    actor U as Analyst
    participant W as Web (BudgetOptimizer)
    participant A as API (main.py)
    participant S as Service
    participant E as Engine (unchanged)
    U->>W: change budget, guardrail, placements
    W->>W: budgetError / limitError (tighten only)
    W->>A: POST /api/simulate {case_id, overrides}
    A->>A: validate IDs, body size, rate limit
    A->>S: simulate(...)
    S->>S: refuse a looser guardrail (422)
    S->>E: analyze(original) and analyze(with overrides)
    E-->>S: plans, allocation trace, uncertainty
    S->>S: parse each placement's binding constraint from the trace
    S-->>A: baseline, scenario, per-placement detail
    A-->>W: JSON
    W-->>U: metrics, original vs scenario chart and table
```

## Sequence: a compliance review decision

```mermaid
sequenceDiagram
    actor R as Reviewer
    participant W as Web (Compliance)
    participant A as API
    participant S as Service
    participant DB as App SQLite
    participant E as Engine
    R->>W: Record decision (uphold / overturn + note)
    W->>A: POST /api/reviews/{block_id}
    A->>A: review_permission (local or admin token)
    A->>S: decide(block, decision, note, reviewer)
    S->>DB: INSERT INTO reviews
    S->>E: re-plan the request with the overturned set
    E-->>S: new plan
    S->>DB: new run keyed by the decisions fingerprint
    S-->>W: plan before and after
    W-->>R: outcome banner; queue and history refresh
```

## Sequence: reproducing a decision (audit)

```mermaid
sequenceDiagram
    actor U as Auditor
    participant W as Web (DecisionAudit)
    participant A as API
    participant J as Job pool (2 threads, in main.py)
    participant E as Engine
    U->>W: Reproduce
    W->>A: POST /api/analysis {case_id}
    A->>J: queue job
    A-->>W: 202 {job_id}
    loop every 250 ms, up to 30 s
        W->>A: GET /api/analysis/{job_id}
    end
    J->>E: analyze(case)
    E-->>J: output
    A-->>W: completed + output
    W->>W: compare with the stored output
    W-->>U: "reproduced exactly" or "different"
```

# Abstract

**CampaignIQ: an auditable decision dashboard for marketing budget allocation**

Marketing teams often have to decide how to split a small weekly budget across ads and markets. They decide on
partial, delayed evidence: outcome counts that are still settling, A/B tests that may be confounded, and
creative-compliance claims that may be wrong. Automated assistants built on large language models can draft such
decisions. But a model that both reads the evidence and decides the money can be steered by a sentence in the
input, can invent a compliance violation, and cannot show why it chose an amount.

CampaignIQ is a full-stack dashboard around an existing decision engine that separates these roles. Code decides
every amount: eligibility, guardrail limits, spend caps and indivisible bookings are enforced before anything is
funded. A language model only writes the rationale and proposes compliance claims. Each claim must quote its
source requirement verbatim and is then checked against records the model did not write. Only verified claims
can hold money back. Uncertain claims wait for a person.

The system has three layers:
- a FastAPI backend that imports the engine unchanged and stores runs, jobs, human review decisions and saved
  scenarios in its own SQLite database, keeping the source dataset read-only;
- a React and TypeScript interface with seven pages: overview, campaigns, budget optimizer, experiments,
  compliance, decision audit and system analytics;
- a test suite that checks every API result against a direct engine call.

The budget optimizer lets a user change the budget, tighten the guardrail or remove placements, and re-plans
through the same engine. The server refuses any attempt to loosen a mandatory rule. The decision audit
reconstructs each decision as an eight-step record, from the request and the evidence to the validation and the
provenance fingerprints, and can re-run the engine to show the decision reproduces.

Evaluation on a synthetic 24-request dataset: 65 API tests, 25 frontend unit tests and 52 browser tests all pass.
Screenshots were captured at five viewport sizes, and a prompt-injection sentence in one request does not change
its allocation. The engine's competition run is reported in a separate historical section: 26 model calls for
500 requests on the free tier, with a local self-check (not an official score). The result is a decision tool
whose numbers can be traced, reproduced and challenged.

**Keywords:** decision support, budget allocation, A/B testing, LLM safety, auditability, human-in-the-loop,
FastAPI, React.

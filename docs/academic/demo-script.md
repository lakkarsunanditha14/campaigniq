# Demo script (about 6 minutes)

Before the demo, run `./start.ps1` and open http://localhost:5173 in a 1440-wide window. Every step uses the
synthetic demo data.

| Time | Page and action | What to say |
|---|---|---|
| 0:00 | **Overview** | "Each campaign's latest request in one strip. Requests overlap, so they aren't added up as spend; the toggle shows all of them. Code decides every dollar; a language model only writes text, and its claims are checked." |
| 0:45 | Point at **Needs attention** → Fernway Grocer | "One compliance claim is waiting for a person. Until then, that ad stays unfunded." |
| 1:00 | **Campaigns** → Decision requests, search `case_19`, then open Fernway Grocer | "Filters live in the URL. Here are the brief, ads and every request with its plan." |
| 1:45 | **Budget Optimizer** → case_02, budget 300, **Run simulation** | "The engine re-plans. Each amount names what bound it: a market cap, an ad limit, or the guardrail." |
| 2:30 | Type 50 into the guardrail limit | "A scenario can only tighten the client's rule. The button disables, and the server would refuse it too." |
| 2:50 | Name it and **Save scenario** | "Saved scenarios are recomputed on the server; the browser never sends numbers to store." |
| 3:15 | **Experiments** → Winner, open ab-test_01 | "An exact test on settled counts. Four separate readings: observed, significant, causal, funding. A confounded test stays confounded however small the p-value." |
| 4:00 | **Compliance** → the queued claim | "The quote matches the source, but the records neither support nor contradict the claim, so a person decides." **Record decision** → Uphold, with a note. "The request is re-planned and the history keeps everything." |
| 4:50 | **Decision Audit** → case_08 | "This request contains a prompt-injection sentence. Open the allocation: the ad it asks for gets nothing, because the model never decides money." Press **Reproduce**: "the engine gives the identical result." |
| 5:30 | **System Analytics** | "Live figures for this server, kept apart from the competition run's history: 26 model calls for 500 requests, free tier. The evaluator count is our own self-check, not an official score." |
| 5:50 | Toggle the dark theme; show the phone layout | Close. |

If anything fails during the demo, the Decision Audit and System Analytics pages show the server's state.

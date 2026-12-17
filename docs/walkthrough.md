# A first visit, step by step

A guided path for someone who has never seen the app. Each step names the browser test that walks the same path,
so the steps stay true as the app changes. **This was written and checked by the author and the tests; no
first-time user has tried it yet.**

1. **Overview.** Read the line under the title: where each campaign's next budget should go. The "How to read
   this page" panel says what the page shows, why it matters, and what to do next. If a claim waits for a person,
   its link opens the review queue. Each figure carries a tag: **Plan**, **Check**, **Estimated**, **Historical**
   or **Live**. *(test_every_page_answers_what_why_and_what_next, test_overview_next_step_leads_to_the_work_waiting)*
2. **Budget Optimizer.** Four numbered steps: choose a request, change one input (for example double the budget),
   run it, then compare. "Expected outcomes" is tagged Estimated: a projection, not a promise. Nothing is booked.
   *(test_optimizer_is_a_numbered_workflow_and_reports_the_engine_figures)*
3. **Experiments.** Read each test's bottom line first. "Observed leader" is the arm that looked better; "Supported
   winner" is the arm the statistics back. An unclear result says "No winner is supported yet", and the sample
   planner shows how much more data would settle it.
   *(test_experiments_separate_the_observed_leader_from_the_supported_winner)*
4. **Compliance.** Each claim passes two checks: does the quote match the rule, and do the ad's records back the
   claim? The three possible outcomes are always shown in the same order (Supported, Contradicted, Can't tell),
   with this claim's outcome marked. "Can't tell" holds the ad's money until a person decides.
   *(test_compliance_shows_the_three_outcomes_in_order_and_marks_the_claim)*
5. **Decision Audit.** One request's full trail: Input → Evidence → Analysis → Constraints → Recommendation →
   Verification. Every step can be opened; the report can be printed.
   *(test_audit_trail_runs_from_input_to_verification)*
6. **System Analytics.** Live figures from this server, then historical figures from the engine's full run, or a
   plain "Historical records unavailable" when the deployment does not include them.
   *(test_system_page_labels_live_and_historical_figures)*

On a public deployment the header says **Read-only demo**: saving a scenario and recording a review are turned off
and say why, and the server refuses them even if the interface is bypassed. Simulations still work.
*(test_read_only_demo_disables_saving_and_decisions_but_allows_simulation,
test_read_only_backend_refuses_protected_actions)*

The guides can be hidden with the ✕ and brought back from any page with "How to read this page".
*(test_hiding_the_guides_persists_across_pages_and_reloads)*

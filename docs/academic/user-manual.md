# User manual

## Starting
Run `./start.ps1` in PowerShell from the `campaigniq` folder, then open http://localhost:5173. The header shows
**Demo · synthetic data**: brands and numbers are invented, and no AI model is called.

## Finding your way
- **Sidebar:** the seven pages, grouped as Plan, Evidence and Record. "Collapse" (or the `[` key) narrows it, and
  the choice is remembered. The box at the bottom names the run every page is reading.
- **Command palette (Ctrl K or `/`):** lists the pages and actions (theme, row density, sidebar, API docs). On a
  Decision Audit page it also offers to print, optimize or export that request. Type two or more letters to search
  campaigns, requests, experiments and compliance claims. Arrow keys move, Enter opens, and Shift+Enter opens a
  request in the Budget Optimizer.
- **Keyboard shortcuts:** press G and then a letter to open a page: O Overview, C Campaigns, B Budget Optimizer,
  E Experiments, R Compliance, A Decision Audit, S System Analytics. Press `?` for the full list. Single-key
  shortcuts are ignored while you type in a field.
- **Row density:** the rows button in the header switches tables between comfortable and compact rows.
- **Theme:** the sun or moon button switches between light and dark.
- **The (i) buttons** explain how a figure is calculated.

## Overview
The headline figures describe the **latest request of each campaign**. A campaign's requests overlap in time, so
adding their budgets would count the same money more than once. Switch the chart to **All requests** to see
every request. "Needs attention" lists campaigns with a claim waiting for review or a latest request that funds
little or nothing.

## Campaigns
- **Campaigns** and **Decision requests** switch the list.
- The filters (search, objective, status, dates) are kept in the address bar, so you can bookmark a view.
- Expand a row for its markets and placements.
- Tick up to three campaigns and press **Compare** to see them side by side.
- **Export CSV** downloads the rows on screen.
- Open a campaign to see its brief, ads and every request with its allocation.

## Budget Optimizer
1. Choose a request at the top right.
2. Change the **budget**, lower the **guardrail limit**, or untick **placements**.
   - The limit can only go down: a scenario may tighten the client's rule, never loosen it.
   - Mandatory rules (eligibility, caps, ad limits and compliance blocks) always apply.
3. Press **Run simulation**. The figures show the original next to the scenario. The table view explains each
   amount: the market cap, the ad limit or the engine step that bound it.
4. To keep a scenario, give it a name and press **Save scenario**. The server recomputes it. Tick up to three
   saved scenarios to compare them with the original.

Nothing here books media or changes the stored decision.

## Experiments
Filter by verdict or campaign. The effect-size plot shows each comparison's rate ratio with a 95% interval; an
interval that crosses 1.0 is not a significant difference. Each comparison has four separate readings:
1. what was observed;
2. whether it is statistically significant;
3. whether a causal reading is supported (randomized, with only the creative changed);
4. what that means for funding.

A significant result in a confounded test is not proof that the creative caused it.

**Sample planner.** Under each comparison, pick the effect to detect (the observed ratio, or a 10%, 20%, 30% or
50% change). The planner shows how many settled outcomes each arm needs at α = 0.05 and 80% power, how far each arm
is from that, and roughly what the extra outcomes would cost at each arm's observed cost per outcome. The sample
sizes use the engine's own formula; the spend is an estimate for planning, not a budget recommendation. For a
confounded comparison the planner says that more data would not help, because the arms are not comparable.

## Compliance
The **Queue** lists claims the records can neither support nor contradict. Their ads stay unfunded until a person
decides.

For each claim, check three things:
1. whether the quote matches the source text;
2. what the records confirm or contradict;
3. the creative itself.

Then press **Record decision**, choose **Uphold** or **Overturn**, and explain what you checked (at least 3
characters). The request is re-planned, and the before and after plans are shown. Every decision stays in the
history.

A fact confirmed in the records shows that the claim describes the ad correctly. It does not prove that the
requirement was broken.

## Decision Audit
Pick a request on the left. The timeline shows, in order:
1. the request;
2. the evidence read;
3. the statistical findings;
4. the model review;
5. the compliance checks;
6. the allocation trace;
7. the validation;
8. the provenance.

Click a step to open it.
- **Reproduce** re-runs the engine and reports whether the result is identical.
- **Export JSON** downloads a JSON record with no keys or local paths.
- **Print report** opens the browser's print dialog with a one-to-two-page report: the request, the recommended
  allocation with projected ranges, the rationale, the statistical and compliance findings, the checks, the cited
  evidence and the run fingerprints. Choose "Save as PDF" for a file. It always prints in light colours.

## System Analytics
The top section shows this server now: health, mode, the dataset, engine runs and model calls (always 0 in demo
mode). The lower section is **historical**: figures from the engine's competition run, read from its files.
**Output CSV** and **Run JSON** export the current run.

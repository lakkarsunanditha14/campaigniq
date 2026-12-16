# Live mode test (2026-12-17)

A manual smoke test of live model review on the competition dataset, made with the owner's approval and the
owner's free-tier Gemini key. The API ran on 127.0.0.1 with temporary state that was deleted afterwards. A
launcher passed the key and a random admin token into the server's environment; neither was printed.

## Guards

| Check | Result |
|---|---|
| Live request with no token | 401, no model call |
| Live request with a wrong token | 401, no model call |
| Fourth live request with the cap set to 3 | 429, no model call |
| Key or admin token in any API response (health, usage, runs, evidence) | none |
| Key in the server's database, engine cache, logs or result files | none |

## Results

Six real model calls in total. A seventh request reused the engine's cached answer to an identical prompt, so it
made no call.

| Run | Case | Model | Creative notes in prompt | Compliance block on ad_101 | Funded | Same as submission |
|---|---|---|---|---|---|---|
| 1 | case_100 | gemini-3.8-flash | no | n/a (none expected) | as submitted | yes |
| 1 | case_101 | gemini-3.8-flash | no | **missed** | ad_101 | **no** |
| 1 | case_103 | gemini-3.8-flash | no | found (VERIFIED, accepted) | as submitted | yes |
| 2 | case_101 | gemini-4-hydrogen | no | **missed** | ad_101 | **no** |
| 3 | case_101 | gemini-4-hydrogen | yes | found (verbatim, VERIFIED, accepted) | ad_102 | yes |
| 4 | case_101 | gemini-3.8-flash | yes | found (verbatim, VERIFIED, accepted) | ad_102 | yes |

Every plan passed the engine's output validation.

Tokens (input / output):
- run 1: 13,935 / 7,662 (three calls);
- run 2: 6,283 / 5,281;
- run 3: 7,416 / 3,971;
- run 4: 6,146 / 3,542.

Each review took between 20 s and 4 min.

## Bug found and fixed

**What went wrong.** CampaignIQ built the model's evidence pack without the engine's creative notes. Those are
the image and video descriptions in `creative_notes.json`, which the engine's own run always includes.

In case_101 the client's requirement allows "a single served cocoa-topped cup", and ad_101's image shows two
matcha cups. Without the notes the model could not see this, so it raised no violation. The engine can reject a
false claim, but it cannot add a claim the model never made. So the non-compliant ad was funded.

**The fix.** The adapter now loads the notes for media files present in the active dataset and passes them into
every evidence pack (`engine.media_notes_for`). The notes also feed the engine fingerprint, so a change to them
starts a new run. A test covers the filtering and checks that demo mode, which has no media, is unchanged.

**Check without model calls.** All 500 saved submission reviews were fed through CampaignIQ's adapter on the
competition data. Every row came out identical to the submitted `output.csv` (500/500), with or without notes.
The notes change what the model sees, not how the engine checks its answer.

## Limits

- Three cases and six calls are a smoke test. They show the live path works end to end and the guards hold.
  They do not measure live accuracy.
- The submission reviewed 30 cases per call; CampaignIQ reviews one. Results can differ between the two.
- The demo dataset has no worked examples, so live mode is unavailable in demo deployments.

"""Beginner journeys and failure paths: page guides, the what-if workflow, plain-language verdicts, the compliance
outcome sequence, the audit stages, the read-only public demo, an unreachable backend, and layout at common widths.

Every figure a test checks is read from the API first, so the tests follow the data rather than a fixed case.
"""
from __future__ import annotations

import json
import re
import urllib.request

import pytest
from playwright.sync_api import expect

GUIDED = [("/", "Overview"), ("/campaigns", "Campaigns"), ("/budget", "Budget Optimizer"), ("/experiments", "Experiments"),
          ("/compliance", "Compliance"), ("/audit/case_11", "Decision Audit"), ("/system", "System Analytics")]


def _get(base: str, path: str):
    with urllib.request.urlopen(base + path, timeout=10) as r:
        return json.loads(r.read())


# ------------------------------------------------------------------ 1. every page explains itself
@pytest.mark.parametrize("path,heading", GUIDED)
def test_every_page_answers_what_why_and_what_next(page, path, heading):
    page.goto(path)
    expect(page.get_by_role("heading", level=1)).to_have_text(heading)
    guide = page.get_by_role("region", name="How to read this page")
    for part in ("What this shows", "Why it matters", "What to do next"):
        expect(guide.get_by_role("heading", name=part)).to_be_visible()


# ------------------------------------------------------------------ 2. guides can be hidden, and stay hidden
def test_hiding_the_guides_persists_across_pages_and_reloads(page):
    page.goto("/")
    page.get_by_role("button", name="Hide page guides").click()
    expect(page.get_by_role("region", name="How to read this page")).to_have_count(0)
    page.goto("/experiments")
    expect(page.get_by_role("region", name="How to read this page")).to_have_count(0)
    page.reload()
    page.get_by_role("button", name="How to read this page").click()
    expect(page.get_by_role("region", name="How to read this page")).to_be_visible()


# ------------------------------------------------------------------ 3. the overview points to the next step
def test_overview_next_step_leads_to_the_work_waiting(page, api):
    o = api("/api/overview")
    page.goto("/")
    guide = page.get_by_role("region", name="How to read this page")
    if o["compliance"]["awaiting_review"]:
        guide.get_by_role("link", name="Open the review queue").click()
        expect(page).to_have_url(re.compile(r"/compliance"))
    else:
        guide.get_by_role("link", name="Browse campaigns").click()
        expect(page).to_have_url(re.compile(r"/campaigns"))
    # historical, recommended and estimated figures are labelled apart
    page.goto("/")
    for kind in ("recommended", "check"):
        expect(page.locator(f"[data-kind={kind}]").first).to_be_visible()


# ------------------------------------------------------------------ 4. the what-if workflow, step by step
def test_optimizer_is_a_numbered_workflow_and_reports_the_engine_figures(page, api):
    case = api("/api/cases?limit=1")["items"][0]
    page.goto(f"/budget?case={case['case_id']}")
    steps = ["Choose a decision request", "Change the inputs", "Compare with the original", "Save it (optional)"]
    for i, s in enumerate(steps, 1):
        expect(page.get_by_text(f"Step {i}: {s}")).to_have_count(1)
    expect(page.locator("[data-kind=estimated]")).to_be_visible()
    budget = round(case["budget_usd"] * 2)
    page.get_by_label("Budget (USD)").fill(str(budget))
    page.get_by_role("button", name="Run simulation").click()
    strip = page.locator("dl").filter(has=page.get_by_text("Recommended spend", exact=True)).first
    expect(strip).to_contain_text(f"of ${budget:,}")


# ------------------------------------------------------------------ 5. looking better is not being better
def test_experiments_separate_the_observed_leader_from_the_supported_winner(page, api):
    items = api("/api/experiments?limit=100")["items"]
    for verdict in ("WINNER", "INCONCLUSIVE"):
        e = next((x for x in items if x["statistics"]["verdict"] == verdict), None)
        if e is None:
            continue
        page.goto(f"/experiments?focus={e['comparison_id']}")
        detail = page.locator(f"section#{e['comparison_id']}")
        winner = e["statistics"].get("winner_arm") or "none"
        expect(detail.get_by_text("Supported winner:").locator("xpath=following-sibling::dd")).to_have_text(winner)
        if verdict == "INCONCLUSIVE":
            assert winner == "none"
            expect(detail).to_contain_text("No winner is supported yet")
        else:
            expect(detail).to_contain_text("the data is strong enough to say so")


# ------------------------------------------------------------------ 6. compliance outcomes in a fixed order
def test_compliance_shows_the_three_outcomes_in_order_and_marks_the_claim(page, api):
    c = api("/api/compliance")
    block = next((b for b in c["blocks"] if b["quote_accepted"]), None)
    if block is None:
        pytest.skip("no claim reached the records check in this dataset")
    page.goto(f"/compliance?block={block['block_id']}")
    page.get_by_role("radio", name=re.compile(r"^All")).click()
    page.goto(f"/compliance?block={block['block_id']}")
    seq = page.get_by_role("list", name="Possible outcomes of the records check")
    expect(seq.get_by_role("listitem")).to_have_count(3)
    texts = seq.get_by_role("listitem").all_inner_texts()
    assert [t for t in ("VERIFIED", "DISPROVED", "UNCERTAIN") if any(t in x for x in texts)] == ["VERIFIED", "DISPROVED", "UNCERTAIN"]
    order = [next(i for i, x in enumerate(texts) if s in x) for s in ("VERIFIED", "DISPROVED", "UNCERTAIN")]
    assert order == [0, 1, 2]
    expect(seq.locator("[aria-current=step]")).to_contain_text(block["violation_state"])


# ------------------------------------------------------------------ 7. the audit follows the decision's stages
def test_audit_trail_runs_from_input_to_verification(page):
    page.goto("/audit/case_11")
    strip = page.get_by_role("list", name="Stages of a decision")
    expect(strip.get_by_role("listitem")).to_have_text(["Input", "Evidence", "Analysis", "Constraints", "Recommendation", "Verification"])
    buttons = page.locator("main ol li button[aria-expanded]")
    first, last = buttons.first.inner_text(), buttons.last.inner_text()
    assert first.upper().startswith("INPUT") and last.upper().startswith("VERIFICATION"), (first, last)


# ------------------------------------------------------------------ 8. live and historical figures kept apart
def test_system_page_labels_live_and_historical_figures(page, api):
    h = api("/api/health")
    page.goto("/system")
    expect(page.locator("[data-kind=live]").first).to_be_visible()
    if h["history_available"]:
        expect(page.locator("[data-kind=historical]").first).to_be_visible()
    else:
        expect(page.get_by_text("Historical records unavailable")).to_be_visible()


# ------------------------------------------------------------------ 9. the public demo says it is read-only
def test_read_only_demo_disables_saving_and_decisions_but_allows_simulation(ro_page):
    pg = ro_page
    pg.goto("/budget")
    expect(pg.get_by_role("banner").get_by_text(re.compile(r"^Read-only demo"))).to_be_visible()
    expect(pg.get_by_text("Saving is turned off in this read-only public demo")).to_be_visible()
    expect(pg.get_by_role("button", name="Save scenario")).to_be_disabled()
    pg.get_by_label("Budget (USD)").fill("90")
    pg.get_by_role("button", name="Run simulation").click()
    expect(pg.locator("dl").filter(has=pg.get_by_text("Recommended spend", exact=True)).first).to_contain_text("of $90")
    pg.goto("/compliance")
    expect(pg.get_by_role("heading", level=1)).to_have_text("Compliance")
    expect(pg.get_by_role("button", name=re.compile("Record decision|Revise decision"))).to_have_count(0)


# ------------------------------------------------------------------ 10. the backend refuses, whatever the UI shows
def test_read_only_backend_refuses_protected_actions(ro_page, ro_server):
    req = ro_page.request
    comp = _get(ro_server, "/api/compliance")
    block = comp["blocks"][0]["block_id"] if comp["blocks"] else "case_1:ad_01:scope_001"
    attempts = [
        ("/api/scenarios", {"case_id": "case_01", "name": "attempt"}, {}),
        (f"/api/reviews/{block}", {"decision": "overturn", "note": "attempt"}, {}),
        (f"/api/reviews/{block}", {"decision": "overturn", "note": "attempt"}, {"X-Admin-Token": "x" * 32}),
        ("/api/analysis", {"case_id": "case_01", "mode": "live"}, {}),
    ]
    for path, body, headers in attempts:
        r = req.post(ro_server + path, data=body, headers={"Origin": ro_server, **headers})
        assert r.status == 403, (path, r.status, r.text())
    assert _get(ro_server, "/api/scenarios?case_id=case_01")["items"] == []
    # a simulation is allowed: it is computed and nothing is stored
    r = req.post(ro_server + "/api/simulate", data={"case_id": "case_01", "budget_usd": 90}, headers={"Origin": ro_server})
    assert r.status == 200, r.text()


# ------------------------------------------------------------------ 11. an unreachable backend is explained
def test_unreachable_backend_shows_an_explanation_not_a_crash(browser, server):
    ctx = browser.new_context(base_url=server, viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    errors: list[str] = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    try:
        pg.route("**/api/**", lambda route: route.abort("connectionrefused"))
        pg.goto("/experiments")
        expect(pg.get_by_role("heading", level=1)).to_have_text("Experiments")
        expect(pg.get_by_role("alert").first).to_be_visible(timeout=15000)
        expect(pg.get_by_text("API unreachable")).to_be_visible(timeout=15000)
        expect(pg.get_by_role("button", name="Try again").first).to_be_visible()
        # the service comes back: retrying loads the page
        pg.unroute("**/api/**")
        pg.get_by_role("button", name="Try again").first.click()
        expect(pg.get_by_role("alert")).to_have_count(0, timeout=15000)
        assert not errors, errors
    finally:
        ctx.close()


# ------------------------------------------------------------------ 12. layout at the widths people use
@pytest.mark.parametrize("width,height", [(1920, 1080), (1440, 900), (1024, 768), (360, 740)])
def test_no_page_overflows_at_common_widths(browser, server, width, height):
    ctx = browser.new_context(base_url=server, viewport={"width": width, "height": height})
    pg = ctx.new_page()
    try:
        for path, heading in GUIDED:
            pg.goto(path)
            expect(pg.get_by_role("heading", level=1)).to_have_text(heading)
            pg.wait_for_load_state("networkidle")   # measure once the data has rendered, not the loading state
            w = pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
            assert w[0] <= w[1], (path, width, w)
    finally:
        ctx.close()


# ------------------------------------------------------------------ 13. every control has a name
def test_every_control_has_an_accessible_name_and_the_skip_link_works(page):
    for path, heading in GUIDED:
        page.goto(path)
        expect(page.get_by_role("heading", level=1)).to_have_text(heading)
        unnamed = page.evaluate("""() => [...document.querySelectorAll('button, a[href], input, select, textarea, [role=radio], [role=combobox]')]
            .filter(e => e.offsetParent !== null)
            .filter(e => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title
                || (e.labels && e.labels.length) || e.textContent.trim()))
            .map(e => e.outerHTML.slice(0, 120))""")
        assert not unnamed, (path, unnamed)
    page.goto("/")
    page.keyboard.press("Tab")
    expect(page.get_by_role("link", name="Skip to content")).to_be_focused()

"""Browser tests of the CampaignIQ web interface against the real API (synthetic demo data, no model calls)."""
from __future__ import annotations

import re

import pytest
from playwright.sync_api import expect

PAGES = [
    ("/", "Executive Overview"), ("/campaigns", "Campaign Explorer"), ("/campaigns/campaign_02", "Tidewell Mobile"),
    ("/budget", "Budget Optimization Studio"), ("/experiments", "A/B Testing Intelligence"),
    ("/compliance", "Creative Compliance Center"), ("/evidence/case_11", "Evidence & Decision Audit"),
    ("/system", "System Analytics"), ("/no-such-page", "Page not found"),
]


def card(page, title: str):
    """The innermost card (rounded bordered panel) whose heading is `title`."""
    return page.locator("div.rounded-lg").filter(has=page.get_by_role("heading", name=title, exact=True)).last


def money(x: float) -> str:
    return f"${x:,.0f}"


@pytest.mark.parametrize("path,heading", PAGES)
def test_every_page_renders_without_errors(page, path, heading):
    page.goto(path)
    expect(page.get_by_role("heading", level=1)).to_have_text(heading)
    expect(page.get_by_text("Demo mode", exact=True)).to_be_visible()
    expect(page.get_by_text("Something went wrong")).to_have_count(0)


def test_overview_shows_the_engine_totals(page, api):
    t = api("/api/overview")["summary"]
    page.goto("/")
    for label, value in (("Budget requested", t["budget_usd"]), ("Allocated", t["allocated_usd"]),
                         ("Held back", t["unallocated_usd"])):
        tile = page.locator("div", has=page.get_by_text(label, exact=True)).filter(has_text=money(value))
        expect(tile.first).to_be_visible()


def test_chart_has_a_table_view(page, api):
    page.goto("/")
    panel = card(page, "Budget by campaign")
    panel.get_by_role("radio", name="Table").click()
    table = panel.get_by_role("table")
    for c in api("/api/campaigns")["items"]:
        expect(table).to_contain_text(c["brand"])


def test_campaign_search_filters_requests(page):
    page.goto("/campaigns")
    expect(page.get_by_text("24 of 24 requests")).to_be_visible()
    page.get_by_placeholder(re.compile("Search")).fill("case_07")
    expect(page.get_by_text("1 of 24 requests")).to_be_visible()


def test_budget_what_if_runs_on_the_engine(page):
    page.goto("/budget?case=case_02")
    page.get_by_label("Budget (USD)").fill("300")
    page.get_by_role("button", name="Run what-if").click()
    summary = card(page, "What-if summary")
    expect(summary).to_contain_text("$160")
    expect(summary).to_contain_text("$300")
    expect(summary.get_by_text("Passed")).to_be_visible()


def test_experiment_filter_and_forest_plot(page, api):
    page.goto("/experiments")
    expect(page.get_by_role("img", name=re.compile("confidence interval", re.I))).to_be_visible()
    page.get_by_role("radio", name="Winner").click()
    winners = [e for e in api("/api/experiments?limit=100")["items"] if e["statistics"]["verdict"] == "WINNER"]
    expect(page.locator("[id^='ab-test']")).to_have_count(len(winners))


def test_evidence_rerun_reproduces_the_stored_plan(page):
    page.goto("/evidence/case_01")
    page.get_by_role("button", name="Re-run this decision").click()
    expect(page.get_by_role("status")).to_contain_text("produced exactly the stored plan", timeout=30_000)


def test_theme_choice_persists(page):
    page.goto("/")
    page.get_by_role("button", name=re.compile("Switch to (light|dark) theme")).click()
    first = page.evaluate("document.documentElement.dataset.theme")
    page.reload()
    assert page.evaluate("document.documentElement.dataset.theme") == first


def test_keyboard_skip_link(page):
    page.goto("/")
    page.keyboard.press("Tab")
    expect(page.get_by_role("link", name="Skip to content")).to_be_focused()


def test_phone_width_has_no_page_overflow(browser, server):
    ctx = browser.new_context(base_url=server, viewport={"width": 375, "height": 812})
    pg = ctx.new_page()
    try:
        for path, heading in PAGES[:-1]:
            pg.goto(path)
            expect(pg.get_by_role("heading", level=1)).to_have_text(heading)
            width = pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
            assert width[0] <= width[1], (path, width)
    finally:
        ctx.close()


def test_pages_are_served_with_a_strict_policy(page):
    resp = page.goto("/compliance")
    csp = resp.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "frame-ancestors 'none'" in csp
    assert resp.headers["x-frame-options"] == "DENY"


# Changes server state: keep last.
def test_human_review_flow(page):
    page.goto("/compliance")
    queue = card(page, "Human review queue")
    expect(queue).to_contain_text("case_19:ad_09:scope_047")
    queue.get_by_role("button", name=re.compile("Uphold block")).click()
    expect(page.get_by_role("alert")).to_contain_text("at least 3 characters")
    queue.get_by_placeholder("What did you check, and what did you find?").fill("E2E: checked the served footage.")
    queue.get_by_role("button", name=re.compile("Uphold block")).click()
    expect(page.get_by_role("status").filter(has_text="Decision recorded")).to_contain_text("uphold")
    expect(page.get_by_text("Nothing is waiting for review.")).to_be_visible()
    history = card(page, "Decision history")
    expect(history).to_contain_text("E2E: checked the served footage.")

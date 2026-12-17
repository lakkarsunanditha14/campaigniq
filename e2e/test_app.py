"""Browser tests of the CampaignIQ web interface against the real API (synthetic demo data, no model calls)."""
from __future__ import annotations

import re

import pytest
from playwright.sync_api import expect

PAGES = [
    ("/", "Overview"), ("/campaigns", "Campaigns"), ("/campaigns/campaign_02", "Tidewell Mobile"),
    ("/budget", "Budget Optimizer"), ("/experiments", "Experiments"), ("/compliance", "Compliance"),
    ("/audit/case_11", "Decision Audit"), ("/system", "System Analytics"), ("/no-such-page", "Page not found"),
]


def panel(page, title: str):
    """The panel (section) whose heading is `title`."""
    return page.locator("section").filter(has=page.get_by_role("heading", name=title, exact=True)).last


def money(x: float) -> str:
    return f"${x:,.0f}"


@pytest.mark.parametrize("path,heading", PAGES)
def test_every_page_renders_without_errors(page, path, heading):
    page.goto(path)
    expect(page.get_by_role("heading", level=1)).to_have_text(heading)
    expect(page.get_by_role("banner").get_by_text(re.compile(r"^Demo")).first).to_be_visible()
    expect(page.get_by_text("Something went wrong")).to_have_count(0)


def test_overview_metrics_equal_the_api(page, api):
    o = api("/api/overview")
    page.goto("/")
    strip = page.get_by_text("Recommended spend", exact=True).locator("xpath=ancestor::div[2]")
    expect(strip).to_contain_text(money(o["latest_requests"]["allocated_usd"]))
    page.get_by_role("radio", name="All requests").click()
    table = panel(page, "Recommended and unallocated budget by campaign").get_by_role("table")
    for c in api("/api/campaigns")["items"]:
        expect(table).to_contain_text(c["brand"])


def test_old_evidence_links_redirect_to_the_audit(page):
    page.goto("/evidence/case_04")
    expect(page).to_have_url(re.compile(r"/audit"))
    expect(page.get_by_role("heading", level=1)).to_have_text("Decision Audit")


def test_global_search_opens_a_campaign(page):
    page.goto("/")
    expect(page.get_by_role("heading", level=1)).to_have_text("Overview")
    page.keyboard.press("Control+k")
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    dialog.get_by_role("combobox").fill("tidewell")
    dialog.get_by_role("option", name=re.compile("Tidewell Mobile")).first.click()
    expect(page).to_have_url(re.compile(r"/campaigns/campaign_\d+"))
    expect(page.get_by_role("heading", level=1)).to_have_text("Tidewell Mobile")


def test_campaign_filters_live_in_the_url(page):
    page.goto("/campaigns?view=requests")
    page.get_by_placeholder(re.compile("Search|Brand|Request", re.I)).first.fill("case_07")
    expect(page).to_have_url(re.compile(r"q=case_07"))
    expect(page.get_by_text("1–1 of 1")).to_be_visible()
    page.reload()
    expect(page.get_by_text("1–1 of 1")).to_be_visible()


def test_optimizer_runs_a_scenario_and_refuses_a_looser_guardrail(page):
    page.goto("/budget?case=case_02")
    page.get_by_label("Budget (USD)").fill("300")
    page.get_by_role("button", name="Run simulation").click()
    expect(page.get_by_text("original $160")).to_be_visible()
    expect(page.get_by_text("$300", exact=True).first).to_be_visible()
    page.get_by_label(re.compile("Guardrail limit")).fill("99")
    expect(page.get_by_text(re.compile("never loosen"))).to_be_visible()
    expect(page.get_by_role("button", name="Run simulation")).to_be_disabled()


def test_experiment_filter_and_interval_plot(page, api):
    page.goto("/experiments")
    expect(page.get_by_role("img", name=re.compile("Rate ratio with 95% interval"))).to_be_visible()
    page.get_by_role("radio", name="Winner").click()
    winners = [e for e in api("/api/experiments?limit=100")["items"] if e["statistics"]["verdict"] == "WINNER"]
    expect(page.locator("section[id^='ab-test']")).to_have_count(len(winners))
    expect(page.get_by_text("Proposed follow-up tests")).to_be_visible()


def test_audit_rerun_reproduces_the_stored_plan(page):
    page.goto("/audit/case_01")
    page.get_by_role("button", name="Reproduce").click()
    expect(page.get_by_role("status").filter(has_text="reproduced")).to_be_visible(timeout=30_000)


def test_audit_timeline_steps_expand(page):
    page.goto("/audit/case_19")
    step = page.get_by_role("button", name=re.compile("Compliance verification"))
    expect(step).to_have_attribute("aria-expanded", "false")
    step.click()
    expect(step).to_have_attribute("aria-expanded", "true")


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


def test_sidebar_collapses_and_remembers(page):
    page.goto("/")
    page.get_by_role("button", name="Collapse").click()
    page.reload()
    expect(page.get_by_role("button", name=re.compile("Expand"))).to_be_visible()


@pytest.mark.parametrize("width,height", [(390, 844), (768, 1024)])
def test_small_screens_have_no_page_overflow(browser, server, width, height):
    ctx = browser.new_context(base_url=server, viewport={"width": width, "height": height})
    pg = ctx.new_page()
    try:
        for path, heading in PAGES[:-1]:
            pg.goto(path)
            expect(pg.get_by_role("heading", level=1)).to_have_text(heading)
            w = pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
            assert w[0] <= w[1], (path, w)
    finally:
        ctx.close()


def test_pages_are_served_with_a_strict_policy(page):
    resp = page.goto("/compliance")
    csp = resp.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "frame-ancestors 'none'" in csp
    assert resp.headers["x-frame-options"] == "DENY"


# Change server state: keep last.
def test_saved_scenario_appears_in_the_list(page):
    page.goto("/budget?case=case_03")
    page.get_by_label("Budget (USD)").fill("90")
    page.get_by_role("button", name="Run simulation").click()
    page.get_by_label("Name").fill("E2E ninety")
    page.get_by_role("button", name="Save scenario").click()
    expect(page.get_by_role("cell", name="E2E ninety", exact=True)).to_be_visible()


def test_human_review_flow(page):
    page.goto("/compliance")
    page.get_by_role("button", name="Record decision").click()
    dialog = page.get_by_role("dialog")
    expect(dialog.get_by_role("button", name="Record decision")).to_be_disabled()
    dialog.get_by_label(re.compile("Explanation")).fill("E2E: checked the served footage.")
    dialog.get_by_role("button", name="Record decision").click()
    expect(page.get_by_role("status").filter(has_text="Decision recorded")).to_contain_text("uphold")
    expect(page.get_by_text("The review queue is empty")).to_be_visible()
    expect(panel(page, "Review history")).to_contain_text("E2E: checked the served footage.")

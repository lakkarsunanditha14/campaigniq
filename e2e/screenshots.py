"""Capture real screenshots of the running app into docs/screenshots/ (synthetic demo data, no model calls).

Usage (after `npm run build` in frontend/):  python e2e/screenshots.py
Starts its own API on a free port with temporary state, so the shots always show the clean demo. Every image is a
capture of the real interface: nothing is drawn or edited afterwards.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from conftest import ROOT, ro_server, server  # noqa: E402  (reuse the test server fixtures as generators)
from playwright.sync_api import Page, sync_playwright  # noqa: E402

OUT = ROOT / "docs" / "screenshots"
PAGES = [  # (name, path)
    ("overview", "/"), ("campaigns", "/campaigns"), ("campaign-workspace", "/campaigns/campaign_03"),
    ("budget-optimizer", "/budget?case=case_02"), ("experiments", "/experiments"), ("compliance", "/compliance"),
    ("decision-audit", "/audit/case_19"), ("system-analytics", "/system"),
]
# The shots the README uses: four pages in light, two in dark, the overview on a phone, and feature close-ups.
PLAN = ([(n, p, (1440, 900), "light") for n, p in PAGES if n in ("overview", "budget-optimizer", "experiments")]
        + [(n, p, (1440, 900), "dark") for n, p in PAGES if n in ("compliance", "decision-audit")]
        + [("overview", "/", (390, 844), "light")]
        # feature close-ups: the command palette, the sample planner, and the decision report as printed (A4 width)
        + [("command-palette", "/audit/case_19", (1440, 900), "light"),
           ("experiment-planner", "/experiments?focus=ab-test_02", (1440, 900), "light"),
           ("decision-report-print", "/audit/case_19", (794, 1123), "light")])


def prepare(page: Page, name: str) -> bool:
    """Put the page in the state the shot shows. Returns True when the shot keeps its own scroll position."""
    if name == "budget-optimizer":  # show a real scenario result from the engine
        page.get_by_label("Budget (USD)").fill("300")
        page.get_by_role("button", name="Run simulation").click()
        page.get_by_text("original $160").first.wait_for()
    elif name == "command-palette":
        page.keyboard.press("Control+k")
        page.get_by_role("dialog").get_by_role("combobox").fill("case_1")
        page.get_by_role("option", name="case_10").first.wait_for()
    elif name == "experiment-planner":
        page.get_by_role("heading", name="Sample planner · how much more data would settle it").scroll_into_view_if_needed()
        page.evaluate("window.scrollBy(0, 260)")
        return True
    elif name == "decision-report-print":
        page.emulate_media(media="print")
        page.locator(".print-report").wait_for()
    return False


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    gen = server.__wrapped__()  # the fixture's generator: start the API, get its base URL
    base = next(gen)
    written = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for name, path, (w, h), theme in PLAN:
                ctx = browser.new_context(base_url=base, viewport={"width": w, "height": h}, reduced_motion="reduce",
                                          device_scale_factor=1)
                ctx.add_init_script(f"localStorage.setItem('campaigniq-theme', '{theme}')")
                page = ctx.new_page()
                page.goto(path)
                page.get_by_role("heading", level=1).wait_for()
                page.wait_for_load_state("networkidle")
                keep_scroll = prepare(page, name)
                if not keep_scroll:
                    page.evaluate("window.scrollTo(0, 0)")
                page.wait_for_timeout(600)
                target = OUT / f"{name}-{w}x{h}-{theme}.png"
                page.screenshot(path=str(target))  # the viewport as a user sees it
                written.append(target)
                print(target.relative_to(ROOT))
                ctx.close()
            browser.close()
    finally:
        next(gen, None)
    # The public-demo configuration (read-only), as a visitor to a public deployment sees the optimizer.
    gen = ro_server.__wrapped__()
    base = next(gen)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(base_url=base, viewport={"width": 1440, "height": 900}, reduced_motion="reduce",
                                      device_scale_factor=1)
            ctx.add_init_script("localStorage.setItem('campaigniq-theme', 'light')")
            page = ctx.new_page()
            page.goto("/budget?case=case_02")
            page.get_by_text("Saving is turned off in this read-only public demo").wait_for()
            page.wait_for_load_state("networkidle")
            page.evaluate("window.scrollTo(0, 260)")
            page.wait_for_timeout(600)
            target = OUT / "budget-optimizer-read-only-1440x900-light.png"
            page.screenshot(path=str(target))
            written.append(target)
            print(target.relative_to(ROOT))
            browser.close()
    finally:
        next(gen, None)
    stale = sorted(set(OUT.glob("*.png")) - set(written))
    if stale:
        print("not produced by this run (left in place):", ", ".join(s.name for s in stale))


if __name__ == "__main__":
    main()

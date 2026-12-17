"""Capture real screenshots of the running app into docs/screenshots/ (synthetic demo data, no model calls).

Usage (after `npm run build` in frontend/):  python e2e/screenshots.py
Starts its own API on a free port with temporary state, so the shots always show the clean demo. Every image is a
capture of the real interface: nothing is drawn or edited afterwards.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from conftest import ROOT, server  # noqa: E402  (reuse the test server fixture as a context manager)
from playwright.sync_api import Page, sync_playwright  # noqa: E402

OUT = ROOT / "docs" / "screenshots"
VIEWPORTS = [(1920, 1080), (1440, 900), (1280, 800), (768, 1024), (390, 844)]
PAGES = [  # (name, path)
    ("overview", "/"), ("campaigns", "/campaigns"), ("campaign-workspace", "/campaigns/campaign_03"),
    ("budget-optimizer", "/budget?case=case_02"), ("experiments", "/experiments"), ("compliance", "/compliance"),
    ("decision-audit", "/audit/case_19"), ("system-analytics", "/system"),
]
# Every page at the main desktop size; the overview and the optimizer at every size; a dark set at 1440.
PLAN = ([(n, p, (1440, 900), "light") for n, p in PAGES]
        + [(n, p, vp, "light") for n, p in PAGES if n in ("overview", "budget-optimizer") for vp in VIEWPORTS if vp != (1440, 900)]
        + [(n, p, (1440, 900), "dark") for n, p in PAGES if n in ("overview", "experiments", "compliance", "decision-audit")])


def prepare(page: Page, name: str) -> None:
    if name == "budget-optimizer":  # show a real scenario result from the engine
        page.get_by_label("Budget (USD)").fill("300")
        page.get_by_role("button", name="Run simulation").click()
        page.get_by_text("original $160").first.wait_for()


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
                prepare(page, name)
                page.evaluate("window.scrollTo(0, 0)")
                page.wait_for_timeout(600)
                target = OUT / f"{name}-{w}x{h}-{theme}.png"
                page.screenshot(path=str(target))  # the viewport as a user sees it on first load
                written.append(target)
                print(target.relative_to(ROOT))
                ctx.close()
            browser.close()
    finally:
        next(gen, None)
    stale = sorted(set(OUT.glob("*.png")) - set(written))
    if stale:
        print("not produced by this run (left in place):", ", ".join(s.name for s in stale))


if __name__ == "__main__":
    main()

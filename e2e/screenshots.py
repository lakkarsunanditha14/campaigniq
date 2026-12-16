"""Capture real screenshots of the running app into docs/screenshots/ (synthetic demo data).

Usage (after `npm run build` in frontend/):  python e2e/screenshots.py
Starts its own API on a free port with temporary state, so the shots always show the clean demo.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from conftest import ROOT, server  # noqa: E402  (reuse the test server fixture as a context manager)
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = ROOT / "docs" / "screenshots"
SHOTS = [  # (file name, path, themes)
    ("overview", "/", ("light", "dark")), ("campaigns", "/campaigns", ("light",)),
    ("campaign-detail", "/campaigns/campaign_01", ("light",)), ("budget-studio", "/budget?case=case_02", ("light",)),
    ("ab-testing", "/experiments", ("light", "dark")), ("compliance", "/compliance", ("light", "dark")),
    ("evidence", "/evidence/case_11", ("light",)), ("system", "/system", ("light",)),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    gen = server.__wrapped__()  # the fixture's generator: start the API, get its base URL
    base = next(gen)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for theme in ("light", "dark"):
                ctx = browser.new_context(base_url=base, viewport={"width": 1440, "height": 900},
                                          reduced_motion="reduce", device_scale_factor=1)
                ctx.add_init_script(f"localStorage.setItem('campaigniq-theme', '{theme}')")
                page = ctx.new_page()
                for name, path, themes in SHOTS:
                    if theme not in themes:
                        continue
                    page.goto(path)
                    page.wait_for_load_state("networkidle")
                    page.get_by_role("heading", level=1).wait_for()
                    if name == "budget-studio":  # show a real what-if result
                        page.get_by_label("Budget (USD)").fill("300")
                        page.get_by_role("button", name="Run what-if").click()
                        page.get_by_role("heading", name="What-if summary").wait_for()
                    page.evaluate("window.scrollTo(0, 0)")  # fixed header/sidebar must be captured at the top
                    page.wait_for_timeout(800)
                    target = OUT / f"{name}-{theme}.png"
                    if name in ("overview", "budget-studio"):  # whole page: grow the window (the sidebar is window-high)
                        page.set_viewport_size({"width": 1440, "height": page.evaluate("document.documentElement.scrollHeight")})
                        page.wait_for_timeout(500)
                    page.screenshot(path=str(target))
                    page.set_viewport_size({"width": 1440, "height": 900})
                    print(target.relative_to(ROOT))
                ctx.close()
            browser.close()
    finally:
        next(gen, None)


if __name__ == "__main__":
    main()

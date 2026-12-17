"""End-to-end fixtures: the real API serving the production build, driven by Chromium (Playwright).

Build the web interface first (cd frontend && npm run build). Each test session gets its own temporary state
directory, so the demo review queue starts clean and nothing in var/ is touched.
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _serve(extra: dict[str, str]):
    """Start the real API on a free port with its own temporary state directory; yield its base URL."""
    if not (DIST / "index.html").is_file():
        pytest.fail("frontend/dist is missing: run `npm run build` in frontend/ first")
    port, var = _free_port(), tempfile.mkdtemp(prefix="campaigniq-e2e-")
    env = {**os.environ, "CAMPAIGNIQ_MODE": "demo", "CAMPAIGNIQ_VAR_DIR": var, "CAMPAIGNIQ_ADMIN_TOKEN": "",
           "CAMPAIGNIQ_STATIC_DIR": str(DIST), "CAMPAIGNIQ_POST_RATE_PER_MINUTE": "1000", "PYTHONUTF8": "1",
           "CAMPAIGNIQ_READ_ONLY": "0", **extra}
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "campaigniq_api.main:app", "--host", "127.0.0.1",
                             "--port", str(port), "--log-level", "warning"], cwd=ROOT / "backend", env=env)
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(120):
            try:
                with urllib.request.urlopen(base + "/api/health", timeout=1) as r:
                    if r.status == 200:
                        break
            except OSError:
                time.sleep(0.25)
        else:
            pytest.fail("API did not start")
        yield base
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        shutil.rmtree(var, ignore_errors=True)


@pytest.fixture(scope="session")
def server():
    """A demo server that allows saving scenarios and recording review decisions (a local workstation)."""
    yield from _serve({})


@pytest.fixture(scope="session")
def ro_server():
    """A read-only public demo: the configuration a public deployment uses."""
    yield from _serve({"CAMPAIGNIQ_READ_ONLY": "1"})


def _watch(pg):
    """Collect console errors, page errors, failed requests and 5xx responses on a page."""
    problems: list[str] = []
    pg.on("console", lambda m: problems.append(f"console {m.type}: {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: problems.append(f"page error: {e}"))
    # A request the page itself cancels by navigating away (ERR_ABORTED) is not a failure.
    pg.on("requestfailed", lambda r: problems.append(f"request failed: {r.url} {r.failure}")
          if "ERR_ABORTED" not in (r.failure or "") else None)
    pg.on("response", lambda r: problems.append(f"HTTP {r.status}: {r.url}") if r.status >= 500 else None)
    pg.problems = problems
    return problems


@pytest.fixture(scope="session")
def api(server):
    def get(path: str):
        with urllib.request.urlopen(server + path, timeout=10) as r:
            return json.loads(r.read())
    return get


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def page(browser, server):
    """A fresh page; fails the test on any console error, page error or failed request."""
    ctx = browser.new_context(base_url=server, viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    problems = _watch(pg)
    yield pg
    ctx.close()
    assert not problems, problems


@pytest.fixture
def ro_page(browser, ro_server):
    """A fresh page on the read-only public demo. A refused action is a 403, which is expected, not a problem."""
    ctx = browser.new_context(base_url=ro_server, viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    problems = _watch(pg)
    yield pg
    ctx.close()
    assert not problems, problems

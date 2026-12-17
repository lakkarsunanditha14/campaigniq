"""Run every test suite and record the real counts in docs/test-results.json (shown on the System Analytics page).

Usage:  python scripts/record_test_results.py            (from the campaigniq folder; build the frontend first
                                                          for the browser suite: cd frontend && npm run build)
Counts are parsed from each runner's own summary line. A suite that cannot run is recorded as an error, never
as passed. Exit code 1 if any suite failed or could not run.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NPM = shutil.which("npm") or shutil.which("npm.cmd")
SUITES = [  # (name, command, working directory)
    ("API (pytest)", [sys.executable, "-X", "utf8", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests"], ROOT / "backend"),
    ("Frontend units (Vitest)", [NPM or "npm", "test"], ROOT / "frontend"),
    ("Browser (Playwright, Chromium)", [sys.executable, "-X", "utf8", "-m", "pytest", "-q", "-p", "no:cacheprovider", "e2e"], ROOT),
]


def counts(text: str) -> tuple[int, int]:
    """(passed, failed) from a pytest or Vitest summary; failed includes errors."""
    if m := re.search(r"Tests\s+(?:(\d+) failed \| )?(\d+) passed", text):  # Vitest
        return int(m.group(2)), int(m.group(1) or 0)
    tail = text.strip().splitlines()[-1] if text.strip() else ""
    get = lambda word: sum(int(n) for n in re.findall(rf"(\d+) {word}", tail))  # noqa: E731
    return get("passed"), get("failed") + get("errors?")


def main() -> int:
    suites, ok = [], True
    for name, cmd, cwd in SUITES:
        shown = " ".join(Path(c).stem.lower() if i == 0 else c for i, c in enumerate(cmd))
        try:
            run = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800)
            passed, failed = counts(run.stdout + "\n" + run.stderr)
            if run.returncode != 0 and failed == 0:
                failed = 1  # the runner failed without a parsable summary
        except (OSError, subprocess.TimeoutExpired) as e:
            passed, failed = 0, 1
            print(f"{name}: could not run ({e})", file=sys.stderr)
        ok &= failed == 0 and passed > 0
        suites.append({"name": name, "command": shown, "passed": passed, "failed": failed})
        print(f"{name}: {passed} passed, {failed} failed")
    out = {"recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "suites": suites,
           "note": "Counts parsed from each runner's summary on the machine that ran this script; synthetic demo data."}
    target = ROOT / "docs" / "test-results.json"
    target.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {target.relative_to(ROOT)}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

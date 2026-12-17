"""Historical measurements, read from the decision engine's own evaluation files.

These describe the engine's competition run (model calls, tokens, evaluator verdicts), not this server. Every figure
is read from a file at request time and reported with the file it came from; nothing is typed in here. Files that
are missing are reported as missing, never filled in. Only aggregates leave this module: no media file names, case
text or cache keys.
"""
from __future__ import annotations

import ast
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

FILES = {
    "usage_ledger": "evaluation/usage_ledger.json",
    "usage_report": "evaluation/usage_report.md",
    "run_summary": "evaluation/run_summary_marketing_requests.json",
    "run_manifest": "evaluation/run_manifest_marketing_requests.json",
    "evaluation": "evaluation/evaluation.md",
    "independent_check": "evaluation/independent_check.md",
    "sample_comparison": "evaluation/sample_comparison.json",
    "media_evidence": "evaluation/media_evidence.json",
    "uncertainty_summary": "evaluation/uncertainty_summary.json",
}


def _json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _modified(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _cost_rows(report: str) -> tuple[list[dict], str | None]:
    """The cost table and the 'Actual charge' line of usage_report.md."""
    lines = [ln for ln in report.splitlines() if ln.startswith("|")]
    rows: list[dict] = []
    if len(lines) > 2:
        head = [h.strip() for h in lines[0].strip("|").split("|")]
        for ln in lines[2:]:
            cells = [c.strip().strip("*") for c in ln.strip("|").split("|")]
            if len(cells) == len(head):
                rows.append(dict(zip(head, cells)))
    m = re.search(r"Actual charge:\s*([^\n]+)", report)
    return rows, (m.group(1).strip().rstrip(".") if m else None)


def _evaluator(text: str) -> dict:
    out: dict[str, Any] = {}
    m = re.search(r"Verdicts:\s*(\{[^}]*\})", text)
    if m:
        out["verdicts"] = ast.literal_eval(m.group(1))
    m = re.search(r"Cases evaluated:\s*(\d+)", text)
    if m:
        out["cases"] = int(m.group(1))
    m = re.search(r"\[independent\] rows (\d+); file problems (\d+); rows with violations (\d+); unknown refs (\d+)", text)
    if m:
        out["independent"] = dict(zip(("rows", "file_problems", "rows_with_violations", "unknown_refs"),
                                      map(int, m.groups())))
    m = re.search(r"Baseline `[^`]+`: (\d+) cases changed", text)
    if m:
        out["allocation_regressions"] = int(m.group(1))
    return out


def historical_unavailable() -> dict:
    """The answer when no historical record folder is configured (CAMPAIGNIQ_HISTORY_DIR unset)."""
    return {"scope": "Historical records are not included in this deployment (CAMPAIGNIQ_HISTORY_DIR is not set).",
            "sources": [], "missing": sorted(FILES)}


def historical(engine_dir: Path, project_root: Path) -> dict:
    found = {k: engine_dir / v for k, v in FILES.items()}
    present = {k: p for k, p in found.items() if p.is_file()}
    out: dict[str, Any] = {
        "scope": "Historical: the decision engine's competition run, read from its evaluation files. "
                 "Not measured by this server.",
        "sources": [{"name": k, "path": FILES[k], "modified": _modified(p)} for k, p in present.items()],
        "missing": sorted(set(found) - set(present)),
    }
    if "usage_ledger" in present:
        calls = _json(present["usage_ledger"]).get("calls", [])
        agg: dict[tuple[str, str], Counter] = defaultdict(Counter)
        for c in calls:
            a = agg[(c.get("stage", "?"), c.get("model", "?"))]
            a["calls"] += 1
            for k in ("input_tokens", "output_tokens", "thinking_tokens", "requests_reviewed"):
                a[k] += int(c.get(k) or 0)
        out["usage"] = [{"stage": s, "model": m, **dict(v)} for (s, m), v in sorted(agg.items())]
    if "usage_report" in present:
        rows, actual = _cost_rows(present["usage_report"].read_text(encoding="utf-8"))
        out["cost"] = {"rows": rows, "actual_charge": actual,
                       "note": "Estimated cost uses the assumed rates stated in usage_report.md."}
    if "run_summary" in present:
        rs = _json(present["run_summary"])
        out["run"] = {k: rs.get(k) for k in ("requests", "model_reviews", "code_fallback_rationales", "verifier_issues",
                                             "validation", "seconds")}
        out["run"]["reviews_reused"] = bool(rs.get("reviews_reused_from"))
        out["run"]["cached_model_responses"] = len(rs.get("model_cache_keys") or [])
    if "run_manifest" in present:
        mf = _json(present["run_manifest"])
        out["manifest"] = {"mode": mf.get("mode"), "python": (mf.get("environment") or {}).get("python"),
                           "models_called_in_run": (mf.get("models") or {}).get("called_in_this_run"),
                           "prompt_version": (mf.get("prompt") or {}).get("prompt_version"),
                           "dataset_files": len(mf.get("dataset") or {})}
    if "evaluation" in present:
        out["evaluator"] = _evaluator(present["evaluation"].read_text(encoding="utf-8"))
        out["evaluator"]["note"] = ("Local evaluator written for this project; its PASS count is a self-check, "
                                    "not the official competition score.")
    if "sample_comparison" in present:
        st = _json(present["sample_comparison"]).get("stats", {})
        out["samples"] = {"cases": st.get("n"), "allocations_match": st.get("alloc"),
                          "unallocated_match": st.get("unalloc")}
    if "media_evidence" in present:
        kinds = Counter(v.get("kind", "?") for v in _json(present["media_evidence"]).values() if isinstance(v, dict))
        out["media"] = {"files": sum(kinds.values()), "by_kind": dict(kinds)}
    if "uncertainty_summary" in present:
        out["ranking"] = _json(present["uncertainty_summary"]).get("ranking")
    tests = project_root / "docs" / "test-results.json"
    if tests.is_file():
        out["tests"] = _json(tests)
    return out

"""Adapter around the existing decision engine (`campaign_agent`). No decision logic lives here.

Every number the API returns (allocations, metrics, statistics, verdicts, compliance states, uncertainty) is
produced by the engine's own functions: build_pack -> assemble -> check_row, exactly as its command-line run
does for one request. This module only selects inputs (a case, optional what-if overrides, a review, the human
decisions on compliance blocks) and reshapes the engine's result for JSON.
"""
from __future__ import annotations

import copy
import dataclasses
import hashlib
import math
import json
import os
import sys
import threading
from pathlib import Path
from typing import Any

from .config import CONFIG, Config

DEMO_REVIEW_NOTE = "demo fixture: written by hand for the synthetic demo, not model output"


def _prepare_environment(cfg: Config) -> None:
    """Point the engine at this app's dataset and state folders before it is imported.

    The engine reads its settings from environment variables once, at import time, and loads its own .env
    file without overriding variables that are already set. In demo mode the model keys are set to empty
    strings first, so no key from anywhere else on the machine can reach a model call.
    """
    os.environ["CAMPAIGN_DATASET_DIR"] = str(cfg.dataset_dir)
    os.environ["CAMPAIGN_CACHE_DIR"] = str(cfg.var_dir / "engine-cache")
    os.environ["CAMPAIGN_TRACES_DIR"] = str(cfg.var_dir / "engine-traces")
    for key in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY"):
        if cfg.mode != "live" or not os.environ.get(key):
            os.environ[key] = ""


def _sha_files(paths: list[Path], root: Path) -> str:
    h = hashlib.sha256()
    for p in sorted(paths):
        h.update(str(p.relative_to(root)).replace("\\", "/").encode() + b"\0" + p.read_bytes())
    return h.hexdigest()


def media_notes_for(engine_dir: Path, dataset_dir: Path) -> dict[str, dict]:
    """The engine's creative notes (descriptions of each image and video, written once by its vision step and
    shipped as creative_notes.json), limited to media files that exist in this dataset. The model review and the
    violation checks depend on them, exactly as in the engine's own run. A dataset without media gets none."""
    notes_file, media = engine_dir / "creative_notes.json", dataset_dir / "media"
    if not notes_file.is_file() or not media.is_dir():
        return {}
    names = {f.name for f in media.rglob("*") if f.is_file()}
    return {k: v for k, v in json.loads(notes_file.read_text(encoding="utf-8")).items() if k in names}


def block_id(case_id: str, ad: str, scope: str) -> str:
    return f"{case_id}:{ad}:{scope}"


class Engine:
    def __init__(self, cfg: Config = CONFIG) -> None:
        if not (cfg.engine_dir / "campaign_agent" / "__init__.py").exists():
            raise RuntimeError(f"decision engine not found in {cfg.engine_dir} (set CAMPAIGNIQ_ENGINE_DIR)")
        if not (cfg.dataset_dir / "marketing_requests.csv").exists():
            raise RuntimeError(f"dataset not found in {cfg.dataset_dir} (run demo_data/generate.py)")
        self.cfg = cfg
        _prepare_environment(cfg)
        if str(cfg.engine_dir) not in sys.path:
            sys.path.insert(0, str(cfg.engine_dir))
        from campaign_agent import assemble as _assemble, data as _data, evidence as _evidence  # noqa: PLC0415
        from campaign_agent import metrics as _metrics, uncertainty as _uncertainty, validation as _validation  # noqa: PLC0415
        from campaign_agent import stats as _stats  # noqa: PLC0415
        self._A, self._E, self._M, self._U, self._V = _assemble, _evidence, _metrics, _uncertainty, _validation
        # The statistical thresholds as the engine defines them, so no page restates them by hand.
        self.thresholds = {"alpha": _stats.ALPHA, "min_outcomes_per_arm": _stats.MIN_OUTCOMES,
                           "min_secondary_denominator": _stats.MIN_SECONDARY_DEN, "power": _stats.POWER}
        self._stats = _stats
        self.columns = list(_assemble.COLUMNS)
        self.store = _data.DataStore(cfg.dataset_dir)
        self.requests = {r["case_id"]: r for r in self.store.load_requests()}
        self.fixtures = self._load_fixtures()
        self.media_notes = media_notes_for(cfg.engine_dir, cfg.dataset_dir)
        self.engine_hash = _sha_files(list((cfg.engine_dir / "campaign_agent").glob("*.py")), cfg.engine_dir)
        if self.media_notes:  # the notes are engine input too: a change to them must start a new run
            self.engine_hash = hashlib.sha256((self.engine_hash + json.dumps(self.media_notes, sort_keys=True)).encode()).hexdigest()
        data_files = [p for p in cfg.dataset_dir.rglob("*") if p.is_file() and p.suffix in (".sqlite", ".csv", ".md", ".json")
                      and "media" not in p.relative_to(cfg.dataset_dir).parts]
        self.dataset_hash = _sha_files(data_files, cfg.dataset_dir)
        self.is_demo_dataset = (cfg.dataset_dir / "CONTENTS.sha256").exists()
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ inputs
    def _load_fixtures(self) -> dict[str, dict]:
        out = {}
        folder = self.cfg.dataset_dir / "demo_reviews"
        for p in sorted(folder.glob("case_*.json")) if folder.exists() else []:
            rv = json.loads(p.read_text(encoding="utf-8"))
            if rv.get("demo_fixture") is True and rv.get("case_id") in self.requests:
                out[rv["case_id"]] = rv
        return out

    def live_available(self) -> tuple[bool, str]:
        if self.cfg.mode != "live":
            return False, "demo mode: model calls are disabled"
        if not (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")):
            return False, "live mode needs GEMINI_API_KEY in the backend's own environment"
        if not (self.cfg.dataset_dir / "sample_output.csv").exists():
            return False, "the model review needs worked examples (sample_output.csv) in the dataset"
        if not self.cfg.admin_token:
            return False, "live mode needs CAMPAIGNIQ_ADMIN_TOKEN"
        return True, "live model review available"

    def request(self, case_id: str):
        row = self.requests.get(case_id)
        return None if row is None else self._M.Request.from_row(row)

    # ---------------------------------------------------------------- analysis
    def outcomes_per_arm(self, ratio: float) -> int | None:
        """Settled outcomes each arm needs so the engine's test detects this rate ratio at the engine's alpha and power.

        This is the engine's own sample-size formula (``stats.rate_comparison``, field ``outcomes_per_arm_for_20pct``)
        with the ratio as a parameter; a test checks that both agree at 1.2.
        """
        if not ratio or ratio <= 0 or ratio == 1 or math.isinf(ratio):
            return None
        z = self._stats._Z_A + self._stats._Z_B
        return math.ceil(z ** 2 * (1 + 1 / ratio) / math.log(ratio) ** 2)

    def analyze(self, case_id: str, *, budget_usd: float | None = None, secondary_limit_pct: float | None = None,
                exclude: set[tuple[str, str]] | None = None, overturned: set[str] | None = None,
                review: dict | None = None, review_source: str | None = None) -> dict[str, Any]:
        """Plan one case with the engine. `review` defaults to the case's demo fixture, if any."""
        req = self.request(case_id)
        if req is None:
            raise KeyError(case_id)
        overrides = {}
        if budget_usd is not None:
            req = dataclasses.replace(req, budget_usd=float(budget_usd))
            overrides["budget_usd"] = float(budget_usd)
        if secondary_limit_pct is not None:
            req = dataclasses.replace(req, secondary_limit_pct=float(secondary_limit_pct))
            overrides["secondary_limit_pct"] = float(secondary_limit_pct)
        if exclude:
            overrides["excluded_pairs"] = sorted([list(p) for p in exclude])

        if review is None and case_id in self.fixtures:
            review = {k: v for k, v in copy.deepcopy(self.fixtures[case_id]).items() if k not in ("demo_fixture", "scenario")}
            review_source = DEMO_REVIEW_NOTE
        dropped = []
        if review and overturned:
            keep = []
            for b in review.get("compliance_blocks", []):
                bid = block_id(case_id, b.get("ad_variant_id"), b.get("scope_id"))
                if bid in overturned:
                    dropped.append(bid)
                else:
                    keep.append(b)
            review["compliance_blocks"] = keep
        review_notes: list[str] = []
        clean = None
        if review:
            clean, review_notes = self._V.validate_review(review, case_id, require_rationale=False)

        with self._lock:
            pack = self._E.build_pack(self.store, req, self.media_notes, exclude=exclude)
            row, info = self._A.assemble(self.store, pack, clean, {})
            problems = info["issues"] + self._V.check_row(row)
            status = "passed"
            if problems:  # same policy as the engine's run: rebuild from code only, else quarantine
                row2, info2 = self._A.assemble(self.store, self._E.build_pack(self.store, req, self.media_notes, exclude=exclude), None, {})
                problems2 = info2["issues"] + self._V.check_row(row2)
                if problems2:
                    status = "quarantined"
                else:
                    status, row, info = "repaired", row2, info2
            final = info["pack"]
            allocations = json.loads(row["allocations_json"])
            blocked = {(b["ad_variant_id"], b["scope_id"]) for b in info.get("compliance_blocks", []) if b.get("accepted")}
            unc = self._U.report(req, final, allocations, blocked)

        blocks = []
        for b in info.get("compliance_blocks", []):
            b = dict(b)
            b["block_id"] = block_id(case_id, b.get("ad_variant_id"), b.get("scope_id"))
            blocks.append(b)
        p = final.pack
        return _jsonable({
            "case_id": case_id,
            "campaign_id": req.campaign_id,
            "question": req.question,
            "as_of": req.as_of,
            "decision_deadline": req.decision_deadline,
            "objective": req.objective,
            "success_event": req.success_event,
            "budget_usd": req.budget_usd,
            "secondary_rule": p.get("secondary_rule"),
            "overrides": overrides,
            "output": {k.removesuffix("_json"): (json.loads(v) if k.endswith("_json") else v) for k, v in row.items()},
            "row": row,
            "tool_calls": final.retrieval_log,
            "allocation_trace": final.plan.trace,
            "booking_mode": final.plan.booking_mode,
            "evidence": {k: p.get(k) for k in ("scopes", "pairs_eligible", "pairs_ineligible_context", "ad_limits",
                                               "completed_ab_tests", "video_segments", "peer_ads", "ads",
                                               "signed_booking_options", "brief")},
            "compliance_blocks": blocks,
            "overturned_blocks": dropped,
            "uncertainty": unc,
            "validation": {"status": status, "problems": problems, "review_notes": review_notes},
            "assembler_notes": info["notes"],
            "review_source": review_source if review else "none: code-written rationale",
        })

    def analyze_all(self, overturned: set[str]) -> dict[str, dict]:
        return {cid: self.analyze(cid, overturned=overturned) for cid in self.requests}

    def live_review(self, case_id: str) -> tuple[dict | None, dict]:
        """One model review for one case (live mode only). Returns (review, usage)."""
        ok, why = self.live_available()
        if not ok:
            raise PermissionError(why)
        from campaign_agent.llm import LLM  # noqa: PLC0415
        from campaign_agent.reviewer import review_batch  # noqa: PLC0415
        req = self.request(case_id)
        llm = LLM()
        with self._lock:
            pack = self._E.build_pack(self.store, req, self.media_notes)
        got = review_batch(llm, [pack])
        return got.get(case_id), llm.usage.to_dict()


def _jsonable(x: Any) -> Any:
    return _public(json.loads(json.dumps(x, ensure_ascii=False, default=lambda o: sorted(o) if isinstance(o, set) else str(o))))


def _public(x: Any) -> Any:
    """Drop the engine's private fields (keys starting with "_", e.g. full-precision p-values used for decisions)."""
    if isinstance(x, dict):
        return {k: _public(v) for k, v in x.items() if not str(k).startswith("_")}
    if isinstance(x, list):
        return [_public(v) for v in x]
    return x

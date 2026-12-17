"""Data layer: loads the supplied dataset and answers cutoff-aware queries.

Every query that returns reports takes `as_of`. A report is visible only when
its `reported_on` date is on or before `as_of`. This is the single place that
enforces the "no evidence from the future" rule.
"""
from __future__ import annotations

import csv
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import SETTINGS

DEFAULT_DATASET = SETTINGS.dataset_dir  # CAMPAIGN_DATASET_DIR, else <repo>/dataset


def check_dataset(root: Path) -> Path:
    """The dataset folder, or a FileNotFoundError that says what is missing and how to point at the dataset."""
    root = Path(root).expanduser().resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"dataset folder not found: {root}. Set CAMPAIGN_DATASET_DIR to the folder that holds "
                                "marketing_requests.csv and the *.sqlite tables (absolute, or relative to the current "
                                "directory).")
    missing = [f"{n}.sqlite" for n in _TABLES if not (root / f"{n}.sqlite").is_file()]
    if missing:
        raise FileNotFoundError(f"dataset folder {root} is missing {missing}. Set CAMPAIGN_DATASET_DIR to a complete "
                                "copy of the dataset.")
    return root

_TABLES = {
    "case_scopes": "case_scopes",
    "delivery_report": "delivery_report",
    "outcome_reports": "outcome_reports",
    "secondary_reports": "secondary_reports",
    "ad_limits": "ad_limits",
    "ads": "ads",
    "ab_tests": "ab_tests",
    "video_segment_metrics": "video_segment_metrics",
}


def _load_table(path: Path, table: str) -> list[dict[str, Any]]:
    con = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)  # URI-escaped: spaces, '#', '%'
    con.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in con.execute(f'SELECT * FROM "{table}"')]
    finally:
        con.close()


def _index(rows: list[dict], key: str) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        out[r[key]].append(r)
    return out


@dataclass
class DataStore:
    """In-memory copy of the dataset (it is small: a few thousand rows)."""

    root: Path = DEFAULT_DATASET
    rows: dict[str, list[dict]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.root = check_dataset(self.root)
        for name, table in _TABLES.items():
            self.rows[name] = _load_table(self.root / f"{name}.sqlite", table)
        self.scopes_by_case = _index([r for r in self.rows["case_scopes"] if r["case_id"]], "case_id")
        self.scope_by_id = {r["scope_id"]: r for r in self.rows["case_scopes"]}
        self.delivery_by_id = {r["delivery_id"]: r for r in self.rows["delivery_report"]}
        self.deliveries_by_scope = _index(self.rows["delivery_report"], "scope_id")
        self.delivery_by_id = {r["delivery_id"]: r for r in self.rows["delivery_report"]}
        self.outcomes_by_delivery = _index(self.rows["outcome_reports"], "delivery_id")
        self.secondary_by_delivery = _index(self.rows["secondary_reports"], "delivery_id")
        self.limits_by_scope = _index(self.rows["ad_limits"], "scope_id")
        self.ad_by_id = {r["ad_id"]: r for r in self.rows["ads"]}
        self.ads_by_campaign = _index(self.rows["ads"], "campaign_id")
        self.abtests_by_delivery = _index(self.rows["ab_tests"], "delivery_id")
        self.abtests_by_id = _index(self.rows["ab_tests"], "comparison_id")
        self.segments_by_delivery = _index(self.rows["video_segment_metrics"], "delivery_id")
        self._briefs = self._load_briefs()

    # ------------------------------------------------------------------ requests
    def load_requests(self, filename: str = "marketing_requests.csv") -> list[dict[str, str]]:
        with open(self.root / filename, encoding="utf-8", newline="") as fh:
            return list(csv.DictReader(fh))

    # -------------------------------------------------------------------- briefs
    def _load_briefs(self) -> dict[str, dict[str, str]]:
        briefs: dict[str, dict[str, str]] = {}
        for path in sorted((self.root / "campaign_briefs").glob("*.md")):
            text = path.read_text(encoding="utf-8")
            for line in text.splitlines():
                if "Campaign ID" in line and "`" in line:
                    cid = line.split("`")[1]
                    briefs[cid] = {"file": path.name, "text": text}
                    break
        return briefs

    def brief(self, campaign_id: str) -> dict[str, str] | None:
        return self._briefs.get(campaign_id)

    # -------------------------------------------------------------------- scopes
    def case_scopes(self, case_id: str) -> list[dict]:
        return sorted(self.scopes_by_case.get(case_id, []), key=lambda s: s["scope_id"])

    def deliveries(self, scope_id: str, as_of: str | None = None) -> list[dict]:
        rows = self.deliveries_by_scope.get(scope_id, [])
        if as_of:
            rows = [d for d in rows if d["delivery_date"] <= as_of]
        return sorted(rows, key=lambda d: (d["delivery_date"], d["delivery_id"]))

    # ------------------------------------------------------------------- reports
    def outcome_reports(self, delivery_id: str, as_of: str, event: str | None = None) -> list[dict]:
        rows = [r for r in self.outcomes_by_delivery.get(delivery_id, []) if r["reported_on"] <= as_of]
        if event:
            rows = [r for r in rows if r["event"] == event]
        return sorted(rows, key=lambda r: (r["reported_on"], r["report_id"]))

    def hidden_outcome_reports(self, delivery_id: str, as_of: str) -> list[dict]:
        """Reports published after the cutoff. Used only to explain what is pending."""
        return [r for r in self.outcomes_by_delivery.get(delivery_id, []) if r["reported_on"] > as_of]

    def secondary_reports(self, delivery_id: str, as_of: str, metric: str | None = None) -> list[dict]:
        rows = [r for r in self.secondary_by_delivery.get(delivery_id, []) if r["reported_on"] <= as_of]
        if metric:
            rows = [r for r in rows if r["metric"] == metric]
        return sorted(rows, key=lambda r: (r["reported_on"], r["report_id"]))

    def ad_limits(self, scope_id: str, as_of: str, ad_id: str | None = None) -> list[dict]:
        rows = [
            r for r in self.limits_by_scope.get(scope_id, [])
            if r["reported_on"] <= as_of and r["effective_on"] <= as_of
        ]
        if ad_id:
            rows = [r for r in rows if r["ad_id"] == ad_id]
        return sorted(rows, key=lambda r: (r["reported_on"], r["effective_on"], r["limit_id"]))

    def ab_tests_for_deliveries(self, delivery_ids: list[str], as_of: str) -> dict[str, list[dict]]:
        """Completed comparisons that touch these deliveries and were reported by the cutoff."""
        found: dict[str, list[dict]] = {}
        for did in delivery_ids:
            for row in self.abtests_by_delivery.get(did, []):
                cid = row["comparison_id"]
                if cid in found:
                    continue
                arms = [r for r in self.abtests_by_id[cid] if r["reported_on"] <= as_of]
                if arms:
                    found[cid] = sorted(arms, key=lambda r: (r["arm_id"], r["delivery_id"]))
        return found

    def video_segments(self, delivery_id: str, as_of: str) -> list[dict]:
        rows = [r for r in self.segments_by_delivery.get(delivery_id, []) if r["reported_on"] <= as_of]
        return sorted(rows, key=lambda r: r["segment_start_ms"])

    def ad(self, ad_id: str) -> dict | None:
        return self.ad_by_id.get(ad_id)

    def media_paths(self, ad_id: str) -> list[Path]:
        """All media files of an ad. Carousel ads list several paths, one per line."""
        ad = self.ad(ad_id)
        if not ad or not ad["media_path"]:
            return []
        return [self.root / p.strip() for p in ad["media_path"].splitlines() if p.strip()]

    def media_kind(self, ad_id: str) -> str:
        paths = self.media_paths(ad_id)
        if not paths:
            return "text only"
        if any(p.suffix.lower() == ".mp4" for p in paths):
            return "video"
        return "carousel" if len(paths) > 1 else "image"

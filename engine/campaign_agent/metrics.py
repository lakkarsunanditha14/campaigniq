"""Metric engine: turns cutoff-visible reports into decision metrics.

All arithmetic lives here so the language model never has to do maths.
Each (ad, scope) pair gets one record with spend, qualifying outcomes, the
client's primary metric and the secondary-limit check, plus the IDs of the
source records behind every number.
"""
from __future__ import annotations

import re

from dataclasses import dataclass, field
from typing import Any

from .data import DataStore

PRIMARY_UNITS = {
    "cost_per_outcome": "USD",
    "net_value": "USD",
    "max_confirmed_outcomes": "count",
}


def _num(x: Any) -> float | None:
    if x is None or x == "":
        return None
    return float(x)


@dataclass
class Request:
    """One row of marketing_requests.csv with typed fields."""

    case_id: str
    campaign_id: str
    question: str
    as_of: str
    decision_deadline: str
    budget_usd: float
    objective: str
    success_event: str
    outcome_value_usd: float | None
    incentive_cost_usd: float | None
    secondary_metric: str
    secondary_operator: str
    secondary_limit_pct: float

    @classmethod
    def from_row(cls, row: dict[str, str]) -> "Request":
        return cls(
            case_id=row["case_id"],
            campaign_id=row["campaign_id"],
            question=row["question"],
            as_of=row["as_of"],
            decision_deadline=row["decision_deadline"],
            budget_usd=float(row["budget_usd"] or 0),
            objective=row["objective"],
            success_event=row["success_event"],
            outcome_value_usd=_num(row.get("outcome_value_usd")),
            incentive_cost_usd=_num(row.get("incentive_cost_usd")),
            secondary_metric=row["secondary_metric"],
            secondary_operator=row["secondary_operator"],
            secondary_limit_pct=float(row["secondary_limit_pct"]),
        )


@dataclass
class PairMetrics:
    """Evidence for one ad in one scope, as visible at the cutoff."""

    ad_id: str
    scope_id: str
    ad_source: str
    delivery_ids: list[str]
    spend_usd: float
    outcomes: int | None
    outcome_status: str  # confirmed | pending | unavailable
    outcome_report_ids: list[str]
    secondary_value: float | None
    secondary_num: int | None
    secondary_den: int | None
    secondary_status: str
    secondary_report_ids: list[str]
    pending_secondary_settles_on: str | None
    primary_value: float | None
    meets_limit: bool | None
    notes: list[str] = field(default_factory=list)
    secondary_bounds: dict[str, Any] | None = None  # worst/best case for a pending audit, from the request

    @property
    def fundable(self) -> bool:
        """Can this pair receive money today? Needs confirmed results that pass the limit."""
        return (
            self.ad_source == "campaign"
            and self.outcome_status == "confirmed"
            and self.primary_value is not None
            and self.meets_limit is True
        )

    def to_output(self, req: Request) -> dict[str, Any]:
        """Shape used in decision_metrics_json."""
        return {
            "ad_variant_id": self.ad_id,
            "scope": {"scope_id": self.scope_id},
            "spend_usd": _clean(self.spend_usd),
            "qualifying_outcomes": self.outcomes,
            "primary": {
                "name": req.objective,
                "value": _clean(self.primary_value),
                "unit": PRIMARY_UNITS.get(req.objective, "USD"),
                "status": self.outcome_status,
            },
            "secondary": {
                "name": req.secondary_metric,
                "value": _clean(self.secondary_value),
                "unit": "percent",
                "status": self.secondary_status,
                "operator": req.secondary_operator,
                "limit": _clean(req.secondary_limit_pct),
                "meets_limit": self.meets_limit,
                **(self.secondary_bounds or {}),
            },
        }


def _clean(x: float | None) -> float | int | None:
    if x is None:
        return None
    x = round(float(x), 2)
    return int(x) if x == int(x) else x


def passes(op: str, value: float, limit: float) -> bool:
    return value <= limit + 1e-9 if op == "<=" else value >= limit - 1e-9


def primary_value(req: Request, spend: float, outcomes: int | None) -> float | None:
    if outcomes is None:
        return None
    if req.objective == "cost_per_outcome":
        return spend / outcomes if outcomes > 0 else None
    if req.objective == "max_confirmed_outcomes":
        return float(outcomes)
    if req.objective == "net_value":
        value = req.outcome_value_usd or 0.0
        incentive = req.incentive_cost_usd or 0.0
        return outcomes * (value - incentive) - spend
    raise ValueError(f"unknown objective {req.objective}")


def rank_key(req: Request, m: PairMetrics) -> float:
    """Smaller is better. Used to order fundable pairs."""
    if req.objective == "cost_per_outcome":
        return m.primary_value
    if req.objective == "max_confirmed_outcomes":
        return -float(m.outcomes or 0)
    # net_value: return per dollar of observed spend
    return -(m.primary_value / m.spend_usd) if m.spend_usd else 0.0


NON_DECISION_GRADE = re.compile(r"^\s*operational dashboard export", re.I)


def decision_grade(report: dict) -> bool:
    """Outcome reports that may count as qualifying outcomes.

    An "Operational dashboard export" (rolling submissions at refresh time, with repeat submissions and pending
    checks) explains demand but is not a reconciled count, so it never replaces a signed/reconciled report.
    """
    return not NON_DECISION_GRADE.search(report.get("measurement_definition") or "")


def pair_metrics(store: DataStore, req: Request, scope_id: str, ad_id: str, deliveries: list[dict]) -> PairMetrics:
    """Pool every visible delivery of `ad_id` in `scope_id` into one record."""
    ad = store.ad(ad_id) or {}
    spend = 0.0
    outcomes: int | None = 0
    out_status = "confirmed"
    out_ids: list[str] = []
    num: int | None = 0
    den: int | None = 0
    sec_status = "confirmed"
    sec_ids: list[str] = []
    settles: str | None = None
    notes: list[str] = []

    for d in deliveries:
        spend += d["spend_usd"]
        outs = [r for r in store.outcome_reports(d["delivery_id"], req.as_of, req.success_event) if decision_grade(r)]
        if not outs:
            out_status, outcomes = "unavailable", None
        else:
            latest = outs[-1]
            out_ids.append(latest["report_id"])
            if latest["count"] is None:
                out_status, outcomes = "pending", None
            elif outcomes is not None:
                outcomes += latest["count"]
        secs = store.secondary_reports(d["delivery_id"], req.as_of, req.secondary_metric)
        if not secs:
            if sec_status != "pending":
                sec_status = "unavailable"
            num = den = None
        else:
            latest = secs[-1]
            sec_ids.append(latest["report_id"])
            if latest["numerator"] is None:
                sec_status, num = "pending", None
                den = None if den is None else (den + (latest["denominator"] or 0))
                settles = latest["settles_on"]
            elif num is not None and den is not None:
                num += latest["numerator"]
                den += latest["denominator"] or 0

    if len(deliveries) > 1:
        notes.append(f"pooled {len(deliveries)} deliveries")

    sec_value = None
    meets = None
    if sec_status == "confirmed":
        if den:
            sec_value = 100.0 * num / den
            meets = passes(req.secondary_operator, sec_value, req.secondary_limit_pct)
        else:
            sec_status = "unavailable"

    pv = primary_value(req, spend, outcomes) if out_status == "confirmed" else None
    if out_status == "confirmed" and pv is None:
        notes.append("zero outcomes: cost per outcome undefined")

    return PairMetrics(
        ad_id=ad_id,
        scope_id=scope_id,
        ad_source=ad.get("ad_source", "unknown"),
        delivery_ids=[d["delivery_id"] for d in deliveries],
        spend_usd=spend,
        outcomes=outcomes,
        outcome_status=out_status,
        outcome_report_ids=out_ids,
        secondary_value=sec_value,
        secondary_num=num,
        secondary_den=den,
        secondary_status=sec_status,
        secondary_report_ids=sec_ids,
        pending_secondary_settles_on=settles,
        primary_value=pv,
        meets_limit=meets,
        notes=notes,
    )


def case_metrics(store: DataStore, req: Request, eligible_only: bool = True) -> list[PairMetrics]:
    """Metrics for every ad that ran in the case's scopes."""
    result: list[PairMetrics] = []
    for scope in store.case_scopes(req.case_id):
        if eligible_only and scope["eligible"] != 1:
            continue
        by_ad: dict[str, list[dict]] = {}
        for d in store.deliveries(scope["scope_id"], req.as_of):
            by_ad.setdefault(d["ad_id"], []).append(d)
        for ad_id, ds in by_ad.items():
            result.append(pair_metrics(store, req, scope["scope_id"], ad_id, ds))
    return [_apply_contract_value(store, req, _apply_question_bounds(req, m)) for m in result]


_WORDS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
          "nine": 9, "ten": 10}


def _int(tok: str) -> int:
    return int(tok) if tok.isdigit() else _WORDS[tok.lower()]


def _apply_question_bounds(req: Request, m: PairMetrics) -> PairMetrics:
    """Uncertainty bounds for a pending secondary audit when the request states them.

    Pattern (the request text): a fixed N-item cohort, A adjudicated with K events, U unresolved, each unresolved
    item can add at most one event, and the worst-case rate must meet the limit. Applied only to a pending
    secondary report whose denominator equals N, so it cannot attach to the wrong delivery.
    best = K/N, worst = (K+U)/N, tolerated additional events = floor(limit * N) - K.
    """
    q = req.question
    if m.secondary_status != "pending" or len(m.delivery_ids) != 1 or not m.secondary_den:
        return m
    n = re.search(r"fixed (\d+)-\w+ cohort", q)
    au = re.search(r"(\d+) have been adjudicated and (\w+) (?:is|are) unresolved", q)
    k = re.search(r"records (\w+) \w+ among the (\d+) adjudicated", q)
    if not (n and au and k and re.search(r"each unresolved \w+ can add at most one", q)
            and re.search(r"worst-case rate", q, re.I)):
        return m
    try:
        total, adj, unres, known = int(n.group(1)), int(au.group(1)), _int(au.group(2)), _int(k.group(1))
    except (KeyError, ValueError):
        return m
    if total != m.secondary_den or adj + unres != total or int(k.group(2)) != adj:
        return m
    best, worst = 100.0 * known / total, 100.0 * (known + unres) / total
    allowed = int(req.secondary_limit_pct * total / 100 + 1e-9)
    m.secondary_bounds = {
        "basis": "request-stated audit bounds (pending audit)",
        "best_case_pct": _clean(best),
        "worst_case_pct": _clean(worst),
        "best_case_counts": f"{known}/{total}",
        "worst_case_counts": f"{known + unres}/{total}",
        "additional_tolerated": max(0, allowed - known),
        "worst_case_meets_limit": passes(req.secondary_operator, worst, req.secondary_limit_pct),
    }
    m.meets_limit = m.secondary_bounds["worst_case_meets_limit"]
    m.notes.append(f"pending audit bounded by the request: best {_clean(best)}%, worst {_clean(worst)}%, "
                   f"{m.secondary_bounds['additional_tolerated']} more events tolerated within the limit")
    return m


_STATED = re.compile(r"contribution terms[^.]*? are \$([\d,]+(?:\.\d+)?) per qualifying unit for (ad_\d+)"
                     r"((?:,? (?:and )?\$[\d,]+(?:\.\d+)? for ad_\d+)+)")


def question_contributions(question: str) -> dict[str, float]:
    """Per-ad contribution stated in the request, e.g. "...are $22 per qualifying unit for ad_09 and $25 for ad_11"."""
    m = _STATED.search(question)
    if not m:
        return {}
    out = {m.group(2): float(m.group(1).replace(",", ""))}
    for amt, ad in re.findall(r"\$([\d,]+(?:\.\d+)?) for (ad_\d+)", m.group(3)):
        out[ad] = float(amt.replace(",", ""))
    return out


def _apply_contract_value(store: DataStore, req: Request, m: PairMetrics) -> PairMetrics:
    """Net value needs a value per outcome. When the request has none but the pair's signed
    reservation terms give a contribution per qualifying outcome, use that contribution."""
    if req.objective != "net_value" or req.outcome_value_usd is not None or m.outcome_status != "confirmed":
        return m
    from .contracts import read_contract  # local import keeps metrics free of booking logic

    stated = question_contributions(req.question)
    if m.ad_id in stated and m.outcomes is not None:
        # "These amounts already reflect returns and offer credits": the stated amount is the full value per unit.
        m.primary_value = m.outcomes * stated[m.ad_id] - m.spend_usd
        m.notes.append(f"net value uses the request's signed contribution ${stated[m.ad_id]:g} per unit")
        return m
    lims = store.ad_limits(m.scope_id, req.as_of, m.ad_id)
    c = read_contract(lims[-1] if lims else None)
    if c is None or c.contribution_usd is None or m.outcomes is None:
        return m
    m.primary_value = m.outcomes * (c.contribution_usd - (req.incentive_cost_usd or 0.0)) - m.spend_usd
    m.notes.append(f"net value uses signed contribution ${c.contribution_usd:g} per outcome ({c.limit_id})")
    return m

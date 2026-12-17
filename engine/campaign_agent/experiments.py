"""Signed test-slot quotes: cost, sample size, inventory, timing and feasibility, computed by code.

Some ad-limit records carry a signed quote for a follow-up experiment, e.g.

  "Start February 22 and allow two more days after delivery for confirmed download and failure reports.
   Standard costs $28 total, needs 24 assigned users per arm, has 30 available per arm in total, and delivers
   12 per arm per day. Accelerated costs $22 total, needs 16 per arm, can deliver 16 per arm per day, and has
   17 approved unique users per arm ... Compute the result date by adding full delivery days and then full
   review days to the start date. The start date is day zero."

For each slot this module computes the cost of both arms plus one-time fees, the sample each arm must book, the
inventory available, delivery days = ceil(needed / per-day rate), the result date = slot start + delivery days +
review days, and whether the slot fits the money left after rollout and the result deadline. The model only names
the arms, what varies and the decision rule; these numbers are never taken from it.

Stages: rollout money is `allocations_json`; a proposed test is `fundable_now` only when its slot has enough
inventory, fits the balance left after rollout and settles by the deadline; otherwise `not_fundable` with the
reasons. Nothing in a proposed test is booked.
"""
from __future__ import annotations

import math
import re
from datetime import date, timedelta
from typing import Any

_MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                       "september", "october", "november", "december"], 1)}
_MD = r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})"
_NUM_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7}

QUOTE_TEXT = re.compile(r"\b(per arm|each arm|for each arm)\b", re.I)
NOT_USABLE = re.compile(r"\bprovisional\b|too late to use", re.I)


def _int(tok: str) -> int:
    return _NUM_WORDS.get(tok.lower()) or int(tok)


def _date(text: str, year: int) -> date | None:
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", text)
    if m:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.search(_MD, text)
    return date(year, _MONTHS[m.group(1).lower()], int(m.group(2))) if m else None


def _first(pats: list[str], text: str) -> int | None:
    for p in pats:
        m = re.search(p, text, re.I)
        if m:
            return int(m.group(1))
    return None


def _slot(name: str, text: str, setup: float) -> dict[str, Any] | None:
    total = re.search(r"costs \$([\d.]+) total", text, re.I)
    per_arm = re.search(r"\$([\d.]+) (?:for each arm|per arm)", text, re.I)
    needed = _first([r"needs (\d+)", r"must book (\d+)", r"takes (\d+)"], text)
    available = _first([r"has (\d+) available per arm", r"with (\d+) available per arm",
                        r"has (\d+) approved unique users per arm", r"(\d+) available per arm"], text)
    per_day = _first([r"delivers (\d+) per arm per day", r"deliver (\d+) per arm per day",
                      r"(\d+) assigned per arm per day", r"assign (\d+) per arm each day"], text)
    if not (total or per_arm) or needed is None or per_day is None:
        return None
    cost = float(total.group(1)) + setup if total else 2 * float(per_arm.group(1)) + setup
    return {"slot": name, "cost_both_arms_usd": round(cost, 2), "needed_per_arm": needed,
            "available_per_arm": available, "per_arm_per_day": per_day}


def read_slots(text: str, as_of: str) -> dict[str, Any] | None:
    """Parse one signed quote into its slot options (None if the text is not a usable test quote)."""
    if not QUOTE_TEXT.search(text) or NOT_USABLE.search(text):
        return None
    year = int(as_of[:4])
    start_m = (re.search(r"(?:Start|test slot is|begins)\s+(" + _MD + r"|\d{4}-\d{2}-\d{2})", text))
    start = _date(start_m.group(1), year) if start_m else None
    review = re.search(r"allow (\w+) (?:more )?days? after delivery", text, re.I)
    review_days = _int(review.group(1)) if review else None
    setup_m = re.search(r"setup is \$([\d.]+) once", text, re.I)
    setup = float(setup_m.group(1)) if setup_m else 0.0
    named = list(re.finditer(r"(?:^|\.\s+)([A-Z][a-z]+) costs \$", text))
    slots = []
    if named:
        for i, m in enumerate(named):
            seg = text[m.start(1): named[i + 1].start(1) if i + 1 < len(named) else len(text)]
            s = _slot(m.group(1).lower(), seg, setup)
            if s:
                slots.append(s)
    else:
        s = _slot("signed slot", text, setup)
        if s:
            slots.append(s)
    if not slots or start is None or review_days is None:
        return None
    return {"start": start, "review_days": review_days, "setup_usd": setup, "slots": slots}


def evaluate(quote: dict, available_usd: float, needed_by: date | None) -> list[dict[str, Any]]:
    out = []
    for s in quote["slots"]:
        days = math.ceil(s["needed_per_arm"] / s["per_arm_per_day"])
        ready = quote["start"] + timedelta(days=days + quote["review_days"])
        why = []
        if s["available_per_arm"] is not None and s["available_per_arm"] < s["needed_per_arm"]:
            why.append(f"only {s['available_per_arm']} available per arm, needs {s['needed_per_arm']}")
        if s["cost_both_arms_usd"] > available_usd + 1e-9:
            why.append(f"costs ${s['cost_both_arms_usd']:g}, ${available_usd:g} left after rollout")
        if needed_by and ready > needed_by:
            why.append(f"result {ready.isoformat()} is after {needed_by.isoformat()}")
        out.append({**s, "start_date": quote["start"].isoformat(), "delivery_days": days,
                    "review_days": quote["review_days"], "estimated_result_date": ready.isoformat(),
                    "fits_budget": s["cost_both_arms_usd"] <= available_usd + 1e-9,
                    "fits_deadline": (ready <= needed_by) if needed_by else None,
                    "feasible": not why, "blocked_by": why})
    return out


def choose(options: list[dict]) -> dict:
    """Largest feasible sample; if none is feasible, the option with the fewest blockers (then the cheapest)."""
    feas = [o for o in options if o["feasible"]]
    if feas:
        return max(feas, key=lambda o: (o["needed_per_arm"], -o["cost_both_arms_usd"]))
    return min(options, key=lambda o: (len(o["blocked_by"]), o["cost_both_arms_usd"]))


def deadline_from_question(question: str, as_of: str, model_value: str | None) -> date | None:
    """The model may name the deadline, but only a date that is written in the question is used."""
    if not model_value:
        return None
    try:
        d = date.fromisoformat(model_value[:10])
    except ValueError:
        return None
    q = question
    month_day = f"{list(_MONTHS)[d.month - 1]} {d.day}"
    if d.isoformat() in q or re.search(rf"\b{month_day}\b", q, re.I):
        return d
    return None

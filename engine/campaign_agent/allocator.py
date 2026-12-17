"""Budget allocator: deterministic, auditable split of the request budget.

Rules (checked against all 37 worked samples):
1. Only eligible scopes with a positive spend cap can be funded.
2. Only client ("campaign") ads whose primary result is confirmed and whose
   secondary metric is confirmed and within the limit are fundable.
3. Fundable (ad, scope) pairs are funded best-first across the whole case:
   lowest cost per outcome, most outcomes, or highest net value per dollar.
4. Each pair gets min(ad limit, scope cap left, budget left).
5. Whatever is not supported stays unallocated.

Signed booking contracts (see contracts.py) switch to an all-or-nothing choice:
when the fundable pairs are offered as indivisible blocks or full-budget
reservations, exactly one option is booked at its signed price. Each option's
outcomes are projected as floor(price x historical outcomes / historical spend),
the option with the best projected primary metric wins, and a net-value booking
is made only if its projected net value is positive.
"""
from __future__ import annotations

import math

from dataclasses import dataclass, field
from typing import Any

from .contracts import Contract, read_contract
from .data import DataStore
from .metrics import PairMetrics, Request, _clean, rank_key


@dataclass
class Allocation:
    ad_id: str
    scope_id: str
    amount: float
    bound_by: str  # what stopped it growing: ad_limit | scope_cap | budget
    limit_id: str | None = None

    def to_output(self) -> dict[str, Any]:
        return {
            "ad_variant_id": self.ad_id,
            "scope": {"scope_id": self.scope_id},
            "allocation_usd": _clean(self.amount),
        }


@dataclass
class AllocationPlan:
    allocations: list[Allocation]
    unallocated: float
    trace: list[str] = field(default_factory=list)
    caps: dict[str, float] = field(default_factory=dict)
    ad_limits: dict[tuple[str, str], dict] = field(default_factory=dict)
    booking_mode: str = "split"  # split | indivisible_block | reservation
    booking_options: list[dict] = field(default_factory=list)

    def to_output(self) -> list[dict]:
        return [a.to_output() for a in self.allocations]


def latest_ad_limit(store: DataStore, scope_id: str, ad_id: str, as_of: str) -> dict | None:
    rows = store.ad_limits(scope_id, as_of, ad_id)
    return rows[-1] if rows else None


def allocate(store: DataStore, req: Request, metrics: list[PairMetrics],
             exclude: set[tuple[str, str]] | None = None) -> AllocationPlan:
    """Build the rollout allocation. `exclude` lets the agent veto pairs it has a reason to skip."""
    exclude = exclude or set()
    scopes = {s["scope_id"]: s for s in store.case_scopes(req.case_id)}
    # A NULL cap on an eligible scope means "no scope cap": only the budget and ad limits bind.
    caps = {
        sid: float("inf") if s["max_spend_usd"] is None else float(s["max_spend_usd"])
        for sid, s in scopes.items()
        if s["eligible"] == 1
    }
    trace: list[str] = []
    limits: dict[tuple[str, str], dict] = {}

    candidates = []
    for m in metrics:
        key = (m.ad_id, m.scope_id)
        if key in exclude:
            trace.append(f"{m.ad_id}@{m.scope_id}: excluded by agent")
            continue
        if m.scope_id not in caps:
            continue
        if not m.fundable:
            why = (
                "peer ad" if m.ad_source != "campaign"
                else f"primary {m.outcome_status}" if m.outcome_status != "confirmed"
                else "no outcomes" if m.primary_value is None
                else f"secondary {m.secondary_status}" if m.secondary_status != "confirmed"
                else "fails secondary limit"
            )
            trace.append(f"{m.ad_id}@{m.scope_id}: not fundable ({why})")
            continue
        candidates.append(m)

    candidates.sort(key=lambda m: (rank_key(req, m), m.scope_id, m.ad_id))

    contracts = {}
    for m in candidates:
        c = read_contract(latest_ad_limit(store, m.scope_id, m.ad_id, req.as_of))
        if c and c.kind in ("indivisible_block", "reservation"):
            contracts[(m.ad_id, m.scope_id)] = c
    if contracts:
        return book_contracts(store, req, candidates, contracts, caps, trace)

    used = {sid: 0.0 for sid in caps}
    budget_left = req.budget_usd
    allocations: list[Allocation] = []
    for m in candidates:
        cap_left = caps[m.scope_id] - used[m.scope_id]
        lim = latest_ad_limit(store, m.scope_id, m.ad_id, req.as_of)
        if lim is not None:
            limits[(m.ad_id, m.scope_id)] = lim
        ad_cap = lim["max_spend_usd"] if lim and lim["max_spend_usd"] is not None else float("inf")
        amount = min(ad_cap, cap_left, budget_left)
        if amount <= 0:
            reason = "scope cap is zero" if caps[m.scope_id] <= 0 else (
                "ad limit is zero" if ad_cap <= 0 else "scope cap used" if cap_left <= 0 else "budget used")
            trace.append(f"{m.ad_id}@{m.scope_id}: fundable but gets $0 ({reason})")
            continue
        bound = "ad_limit" if amount == ad_cap else "scope_cap" if amount == cap_left else "budget"
        allocations.append(Allocation(m.ad_id, m.scope_id, amount, bound, lim["limit_id"] if lim else None))
        used[m.scope_id] += amount
        budget_left -= amount
        trace.append(f"{m.ad_id}@{m.scope_id}: fund ${amount:g} (bound by {bound})")

    return AllocationPlan(
        allocations=allocations,
        unallocated=round(req.budget_usd - sum(a.amount for a in allocations), 2),
        trace=trace,
        caps=caps,
        ad_limits=limits,
    )


def project_option(req: Request, m: PairMetrics, c: Contract) -> dict:
    """Projected result of buying one signed option, using its own delivery history."""
    projected = math.floor(c.price_usd * m.outcomes / m.spend_usd + 1e-9) if m.spend_usd and m.outcomes is not None else 0
    value = c.contribution_usd if c.contribution_usd is not None else (req.outcome_value_usd or 0.0)
    incentive = req.incentive_cost_usd or 0.0
    net = round(projected * (value - incentive) - c.price_usd, 2)
    cpo = round(c.price_usd / projected, 2) if projected else None
    return {"ad_variant_id": m.ad_id, "scope_id": m.scope_id, "limit_id": c.limit_id, "kind": c.kind,
            "price_usd": _clean(c.price_usd), "historical_spend_usd": _clean(m.spend_usd),
            "historical_outcomes": m.outcomes, "projected_outcomes": projected,
            "projected_cost_per_outcome_usd": cpo,
            "contribution_per_outcome_usd": _clean(c.contribution_usd) if c.contribution_usd is not None else None,
            "projected_net_value_usd": _clean(net) if req.objective == "net_value" else None}


def book_contracts(store: DataStore, req: Request, candidates: list[PairMetrics],
                   contracts: dict[tuple[str, str], Contract], caps: dict[str, float],
                   trace: list[str]) -> AllocationPlan:
    """All-or-nothing booking: choose one signed option, or none."""
    kind = next(iter(contracts.values())).kind
    options = []
    for m in candidates:
        c = contracts.get((m.ad_id, m.scope_id))
        if c is None:
            trace.append(f"{m.ad_id}@{m.scope_id}: no signed {kind.replace('_', ' ')} offered; not bookable this time")
            continue
        o = project_option(req, m, c)
        fits = c.price_usd <= req.budget_usd + 1e-9 and c.price_usd <= caps[m.scope_id] + 1e-9
        o["fits_budget_and_cap"] = fits
        options.append((o, m, c))
        trace.append(f"{m.ad_id}@{m.scope_id}: signed option ${c.price_usd:g} -> {o['projected_outcomes']} projected outcomes"
                     + (f", projected net ${o['projected_net_value_usd']:g}" if req.objective == "net_value" else "")
                     + ("" if fits else " (does not fit budget or scope cap)"))

    def score(o: dict) -> float:
        if req.objective == "max_confirmed_outcomes":
            return -o["projected_outcomes"]
        if req.objective == "cost_per_outcome":
            return o["projected_cost_per_outcome_usd"] if o["projected_cost_per_outcome_usd"] is not None else float("inf")
        return -o["projected_net_value_usd"]

    viable = [(o, m, c) for o, m, c in options if o["fits_budget_and_cap"] and o["projected_outcomes"] > 0
              and (req.objective != "net_value" or o["projected_net_value_usd"] > 0)]
    viable.sort(key=lambda t: (score(t[0]), t[0]["price_usd"], t[0]["ad_variant_id"]))
    allocations: list[Allocation] = []
    if viable:
        o, m, c = viable[0]
        allocations.append(Allocation(m.ad_id, m.scope_id, c.price_usd, f"signed_{c.kind}", c.limit_id))
        trace.append(f"book {m.ad_id}@{m.scope_id} at its full signed price ${c.price_usd:g}: best projected "
                     f"{req.objective.replace('_', ' ')} among {len(options)} signed options; no partial booking")
    else:
        trace.append("no signed option is viable (limit, budget, or non-positive projected value): budget stays unallocated")
    for o, _, _ in options:
        o["booked"] = bool(allocations) and o["ad_variant_id"] == allocations[0].ad_id and o["scope_id"] == allocations[0].scope_id
    return AllocationPlan(
        allocations=allocations,
        unallocated=round(req.budget_usd - sum(a.amount for a in allocations), 2),
        trace=trace, caps=caps,
        ad_limits={(m.ad_id, m.scope_id): {"limit_id": c.limit_id} for _, m, c in options},
        booking_mode=kind, booking_options=[o for o, _, _ in options],
    )

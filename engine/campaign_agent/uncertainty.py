"""Uncertainty-aware reporting: how sure are we about the funded ads and what they will deliver?

Reporting only. Nothing here changes the allocation: the plan still funds the best measured result, which is the rule
the sample worked plans follow. For each case this adds:

* performance uncertainty: an exact 95% interval (Garwood, Poisson) for each funded pair's outcomes per dollar, shown
  as the objective's own metric (cost per outcome, or net value per dollar);
* risk-adjusted projections: outcomes (and net value, for net_value requests) expected from the planned amount, with a
  pessimistic and an optimistic figure from that interval. Assumes the observed rate holds at the new spend level
  (no saturation): a projection, not a promise;
* ranking robustness: the funded pair against the best fundable pair left unfunded, with the exact conditional
  binomial test used for A/B tests. "robust" when the 95% interval of the ratio (alternative / funded, in the
  objective's direction) lies entirely on the funded pair's side; otherwise "close call".
"""
from __future__ import annotations

from typing import Any

from scipy import stats as st

from .metrics import rank_key
from .stats import rate_comparison

LEVEL = 0.95


def _r(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(float(x), nd)


def rate_interval(outcomes: int, spend: float) -> tuple[float, float, float]:
    """Exact 95% interval for outcomes per dollar (Garwood)."""
    a = (1 - LEVEL) / 2
    lo = st.chi2.ppf(a, 2 * outcomes) / 2 if outcomes > 0 else 0.0
    hi = st.chi2.ppf(1 - a, 2 * outcomes + 2) / 2
    return outcomes / spend, lo / spend, hi / spend


def _value_per_outcome(req, m) -> float | None:
    """Net value contribution per outcome implied by the code's own primary value (net_value requests only)."""
    if req.objective != "net_value" or not m.outcomes or m.primary_value is None:
        return None
    return (m.primary_value + m.spend_usd) / m.outcomes


def _pair(req, m, amount: float) -> dict[str, Any]:
    rate, lo, hi = rate_interval(m.outcomes, m.spend_usd)
    out: dict[str, Any] = {"ad_variant_id": m.ad_id, "scope_id": m.scope_id, "allocation_usd": amount,
                           "observed": {"spend_usd": m.spend_usd, "outcomes": m.outcomes}}
    if req.objective == "net_value":
        c = _value_per_outcome(req, m)
        out["net_value_per_dollar_95"] = [_r(lo * c - 1, 3), _r(hi * c - 1, 3)]
        out["projected_net_value_usd"] = {"expected": _r(amount * (rate * c - 1)),
                                          "pessimistic": _r(amount * (lo * c - 1)),
                                          "optimistic": _r(amount * (hi * c - 1))}
    else:
        out["cost_per_outcome_95"] = [_r(1 / hi), _r(1 / lo) if lo > 0 else None]
    out["projected_outcomes"] = {"expected": _r(amount * rate, 1), "pessimistic": _r(amount * lo, 1),
                                 "optimistic": _r(amount * hi, 1)}
    return out


def _robustness(req, top, alt) -> dict[str, Any]:
    if alt is None:
        return {"status": "no fundable alternative", "alternative": None}
    if req.objective == "max_confirmed_outcomes":
        # ranked by total confirmed outcomes: compare the two counts as equal-exposure Poisson rates
        cmp = rate_comparison(top.outcomes, 1.0, alt.outcomes, 1.0)
        scale = 1.0
    else:
        cmp = rate_comparison(top.outcomes, top.spend_usd, alt.outcomes, alt.spend_usd)
        ct, ca = _value_per_outcome(req, top), _value_per_outcome(req, alt)
        scale = (ca / ct) if (ct and ca) else 1.0  # gross value per dollar orders pairs like net value per dollar
    ci = cmp.get("ci95")
    ratio = None if cmp.get("rate_ratio") is None else cmp["rate_ratio"] * scale
    hi = None if not ci else ci[1] * scale
    robust = hi is not None and hi < 1
    return {"status": "robust" if robust else "close call",
            "alternative": {"ad_variant_id": alt.ad_id, "scope_id": alt.scope_id},
            "alternative_vs_funded_ratio": _r(ratio, 3),
            "ratio_95": None if not ci else [_r(ci[0] * scale, 3), _r(hi, 3)],
            "p_value": cmp.get("p_value"),
            "reading": ("the funded pair is better beyond the 95% interval" if robust else
                        "the data cannot rule out that the best unfunded pair is as good or better")}


def report(req, pack, allocations: list[dict], blocked: set) -> dict[str, Any]:
    funded_amt = {(a["ad_variant_id"], a["scope"]["scope_id"]): a["allocation_usd"] for a in allocations
                  if a.get("allocation_usd")}
    by_key = {(m.ad_id, m.scope_id): m for m in pack.metrics}
    funded = [by_key[k] for k in funded_amt if k in by_key and by_key[k].outcomes is not None and by_key[k].spend_usd]
    if not funded:
        return {"status": "nothing funded"}
    alts = sorted((m for m in pack.metrics if m.fundable and (m.ad_id, m.scope_id) not in funded_amt
                   and (m.ad_id, m.scope_id) not in blocked), key=lambda m: rank_key(req, m))
    top = min(funded, key=lambda m: rank_key(req, m))
    pairs = [_pair(req, m, funded_amt[(m.ad_id, m.scope_id)]) for m in funded]
    total = {k: _r(sum(p["projected_outcomes"][k] for p in pairs), 1) for k in ("expected", "pessimistic", "optimistic")}
    out = {"objective": req.objective, "funded": pairs, "projected_outcomes_total": total,
           "ranking": _robustness(req, top, alts[0] if alts else None),
           "assumption": "observed outcomes per dollar hold at the planned spend; exact 95% Poisson intervals"}
    if req.objective == "net_value":
        out["projected_net_value_total_usd"] = {k: _r(sum(p["projected_net_value_usd"][k] for p in pairs))
                                                for k in ("expected", "pessimistic", "optimistic")}
    return out

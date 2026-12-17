"""Statistics and the deterministic verdict for completed A/B comparisons.

Code, not the model, decides whether a comparison shows a winner. The model may explain a verdict but never
change it (assemble.py appends the verdict to the finding; the evaluator fails a finding that claims a winner
the statistics do not support).

Primary metric (all three objectives rest on qualifying outcomes bought with spend):
  Outcomes per dollar in each arm are Poisson rates. Conditional on the total, arm B's count is Binomial(n, p)
  with p = spend_B / (spend_A + spend_B) under the null of equal rates. That gives an exact two-sided p-value
  (scipy binomtest), an exact 95% confidence interval for the rate ratio B/A (Clopper-Pearson on p), and the
  effect size as the rate ratio and the matching change in cost per outcome.
Power and sample size (normal approximation on the log rate ratio, alpha 0.05 two-sided):
  power to detect the observed ratio at the arms' outcome counts; the minimum detectable ratio at the current
  counts with 80% power; and the outcomes per arm needed to detect a 20% change with 80% power.
Secondary metric (a rate with numerator/denominator, e.g. returns or failures):
  Fisher's exact test between the arms, a Wilson 95% interval per arm, and whether each arm is within the limit
  on the point estimate and on its whole interval.

Verdict, first rule that applies:
  PENDING            an arm's outcome or secondary report is not settled at as_of, or the record says a required
                     verification is still open at the cutoff.
  CONFOUNDED         assignment is not clean: an arm's record lacks a randomization or roster-reconciliation
                     statement and describes contamination (repeat or already-exposed subjects, an unlinked or
                     unsigned roster, audience expansion outside the roster, overlap that cannot be cleared), or
                     the arms ran in different scopes.
  INSUFFICIENT_DATA  an arm has fewer than MIN_OUTCOMES qualifying outcomes, or a secondary denominator below
                     MIN_SECONDARY_DEN, so neither the primary nor the limit check can be trusted.
  WINNER             primary difference significant (p < ALPHA) and the better arm meets the secondary limit.
  INCONCLUSIVE       otherwise (no significant difference, or the significantly better arm breaks the limit).
"""
from __future__ import annotations

import math
import re
from typing import Any

from scipy import stats as st

ALPHA = 0.05
POWER = 0.80
TARGET_CHANGE = 0.20  # the change in outcomes per dollar a follow-up test should be able to detect
MIN_OUTCOMES = 10
MIN_SECONDARY_DEN = 30

_Z_A = st.norm.ppf(1 - ALPHA / 2)
_Z_B = st.norm.ppf(POWER)

CLEAN_ASSIGNMENT = re.compile(
    r"drew its control group at random|received a randomized share|established before randomization|"
    r"found one eligible assignment per subject|passed deduplication and no replacements", re.I)
CONTAMINATION = re.compile(
    r"repeat shoppers|already exposed|unlinked roster|cannot be joined back|never used the [\w\s-]*roster|"
    r"audience expansion|cannot clear [\w\s]*overlap|no cross-list [\w\s]*signed off|open countertop", re.I)
OPEN_CHECK = re.compile(r"still open at the (?:booking )?cutoff|not yet (?:reconciled|verified|signed)", re.I)


def _r(x: float | None, nd: int = 4) -> float | None:
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return None
    return round(float(x), nd)


def _p(x: float | None) -> float | None:
    """p-values keep 3 significant figures so tiny values do not print as 0.0."""
    return None if x is None else float(f"{x:.3g}")


def rate_comparison(o_a: int, s_a: float, o_b: int, s_b: float) -> dict[str, Any]:
    """Exact comparison of outcomes per dollar, arm B versus arm A."""
    n = o_a + o_b
    out: dict[str, Any] = {"test": "exact conditional binomial test on outcomes per dollar (Poisson rates)"}
    if n == 0 or s_a <= 0 or s_b <= 0:
        out.update(p_value=None, rate_ratio=None, ci95=None)
        return out
    p0 = s_b / (s_a + s_b)
    res = st.binomtest(o_b, n, p0, alternative="two-sided")
    lo, hi = res.proportion_ci(confidence_level=1 - ALPHA, method="exact")
    to_ratio = lambda p: (p / (1 - p)) * (s_a / s_b) if 0 < p < 1 else (0.0 if p <= 0 else math.inf)
    ratio = (o_b / s_b) / (o_a / s_a) if o_a else math.inf
    out.update(p_value=_p(res.pvalue), rate_ratio=_r(ratio, 3), ci95=[_r(to_ratio(lo), 3), _r(to_ratio(hi), 3)])
    # full-precision values for decisions; the rounded ones above are for presentation only (not copied to output)
    out.update(_p_exact=float(res.pvalue), _ratio_exact=float(ratio))
    # effect size: change in cost per outcome implied by the rate ratio (B relative to A)
    out["cost_per_outcome_change_pct"] = _r((1 / ratio - 1) * 100, 1) if ratio and ratio != math.inf else None
    if o_a and o_b:
        se = math.sqrt(1 / o_a + 1 / o_b)
        out["power_at_observed_effect"] = _r(st.norm.cdf(abs(math.log(ratio)) / se - _Z_A), 3)
        out["min_detectable_ratio"] = _r(math.exp((_Z_A + _Z_B) * se), 3)
    r = 1 + TARGET_CHANGE
    out["outcomes_per_arm_for_20pct"] = math.ceil((_Z_A + _Z_B) ** 2 * (1 + 1 / r) / math.log(r) ** 2)
    return out


def _wilson_raw(num: int, den: int) -> tuple[float, float]:
    z = _Z_A
    p = num / den
    c = (p + z * z / (2 * den)) / (1 + z * z / den)
    h = z * math.sqrt(p * (1 - p) / den + z * z / (4 * den * den)) / (1 + z * z / den)
    return float(100 * (c - h)), float(100 * (c + h))


def wilson(num: int, den: int) -> list[float] | None:
    """Wilson 95% interval in percent, rounded for display. Decisions use _wilson_raw: a bound of 10.0027% rounds to
    10.0 but still lies above a 10% limit."""
    if not den:
        return None
    lo, hi = _wilson_raw(num, den)
    return [_r(lo, 2), _r(hi, 2)]


def _counts(text: str | None) -> tuple[int, int] | None:
    m = re.fullmatch(r"\s*(\d+)\s*/\s*(\d+)\s*", text or "")
    return (int(m.group(1)), int(m.group(2))) if m else None


def _within(v: float, limit: float, op: str) -> bool:
    return v <= limit + 1e-9 if op == "<=" else v >= limit - 1e-9 if op == ">=" else True


def arm_problems(arms: list[dict]) -> list[str]:
    """Settled arms must carry complete, internally consistent counts before any statistic is trusted."""
    out = []
    for x in arms:
        aid, o, sp = x.get("arm_id"), x.get("outcomes"), x.get("spend_usd")
        if o is None or sp is None:
            out.append(f"{aid} has no {'outcomes' if o is None else 'spend'} although settled")
            continue
        if not isinstance(o, (int, float)) or o < 0 or o != int(o):
            out.append(f"{aid} outcomes {o!r} is not a non-negative whole number")
        if not isinstance(sp, (int, float)) or sp <= 0:
            out.append(f"{aid} spend {sp!r} is not positive")
        c = _counts(x.get("secondary_counts"))
        if x.get("secondary_counts") and not c:
            out.append(f"{aid} secondary counts {x.get('secondary_counts')!r} are not 'events/denominator'")
        elif c and c[0] > c[1]:
            out.append(f"{aid} secondary events {c[0]} exceed the denominator {c[1]}")
    return out


def assess(test: dict, objective: str, limit: float, op: str, eligible_scopes: set[str] | None = None) -> dict:
    """Statistics, verdict and a four-way interpretation (observed leader, statistical significance, causal
    conclusion, funding) for one completed comparison."""
    out = _assess(test, objective, limit, op, eligible_scopes)
    arms, pr = test["arms"], out.get("primary") or {}
    leader = None
    if len(arms) == 2 and all(x.get("outcomes") is not None and (x.get("spend_usd") or 0) > 0 for x in arms):
        ra, rb = (x["outcomes"] / x["spend_usd"] for x in arms)
        leader = arms[0]["arm_id"] if ra > rb else arms[1]["arm_id"] if rb > ra else None
    clean = len(arms) == 2 and all(CLEAN_ASSIGNMENT.search(x.get("assignment") or "") for x in arms)
    out["interpretation"] = {
        "observed_leader": leader,
        "observed_leader_basis": (None if leader is None else
                                  "provisional: counts not settled at as_of" if out["verdict"] == "PENDING" else
                                  "settled counts, but the arms are not comparable" if out["verdict"] == "CONFOUNDED" else
                                  "settled counts"),
        "statistically_significant": None if pr.get("_p_exact") is None else pr["_p_exact"] < ALPHA,
        "significant_winner": out.get("winner_arm"),
        "causal_conclusion": ("supported: randomized arms with a clean assignment record" if out["verdict"] == "WINNER" and clean
                              else "association only: the assignment record does not show clean randomization"
                              if out["verdict"] == "WINNER" else "none: no statistically supported winner"),
        "funding": "decided by the allocator from eligibility, limits and the client's metrics; a test result "
                   "informs the plan but never authorizes spending on its own",
    }
    return out


def _assess(test: dict, objective: str, limit: float, op: str, eligible_scopes: set[str] | None = None) -> dict:
    """Statistics and verdict for one completed comparison (two arms) from the evidence pack."""
    arms = test["arms"]
    out: dict[str, Any] = {"alpha": ALPHA}
    if len(arms) != 2:
        return {**out, "verdict": "INSUFFICIENT_DATA", "reason": f"{len(arms)} arms; the rules cover two-arm tests"}
    a, b = arms
    texts = [x.get("assignment") or "" for x in arms]
    reasons: list[str] = []

    # Primary and secondary statistics (computed whenever the counts exist, also for non-WINNER verdicts).
    # Statistics are computed only from well-formed counts; malformed arms are rejected by arm_problems() below.
    ok_o = lambda x: isinstance(x.get("outcomes"), (int, float)) and x["outcomes"] >= 0 and x["outcomes"] == int(x["outcomes"])
    if ok_o(a) and ok_o(b):
        out["primary"] = rate_comparison(int(a["outcomes"]), a["spend_usd"] or 0, int(b["outcomes"]), b["spend_usd"] or 0)
    ca, cb = _counts(a.get("secondary_counts")), _counts(b.get("secondary_counts"))
    ca = ca if ca and ca[0] <= ca[1] else None
    cb = cb if cb and cb[0] <= cb[1] else None
    if ca and cb:
        _, p = st.fisher_exact([[ca[0], ca[1] - ca[0]], [cb[0], cb[1] - cb[0]]])
        out["secondary"] = {
            "test": "Fisher's exact test between arms; Wilson 95% interval per arm",
            "p_value": _p(p),
            "arms": {x["arm_id"]: {"rate_pct": _r(100 * c[0] / c[1], 2) if c[1] else None, "ci95_pct": wilson(*c),
                                   "within_limit": _within(100 * c[0] / c[1], limit, op) if c[1] else None,
                                   "within_limit_whole_interval": (_within(_wilson_raw(*c)[1 if op == "<=" else 0], limit, op)
                                                                   if c[1] else None)}
                     for x, c in ((a, ca), (b, cb))},
        }

    # Verdict rules, in order.
    pending = [x["arm_id"] for x in arms if x.get("outcome_status") != "confirmed" or x.get("secondary_status") != "confirmed"]
    open_check = [x["arm_id"] for x, t in zip(arms, texts) if OPEN_CHECK.search(t)]
    if pending or open_check:
        why = (f"arms {pending} not settled at as_of" if pending else
               f"a required verification is still open at the cutoff ({open_check})")
        return {**out, "verdict": "PENDING", "winner_arm": None, "reason": why}
    bad = arm_problems(arms)
    if bad:
        return {**out, "verdict": "INSUFFICIENT_DATA", "winner_arm": None,
                "reason": "incomplete or inconsistent arm results: " + "; ".join(bad)}
    dirty = [x["arm_id"] for x, t in zip(arms, texts) if not CLEAN_ASSIGNMENT.search(t) and CONTAMINATION.search(t)]
    scopes = {x.get("scope") for x in arms}
    if dirty or len(scopes) > 1 or (eligible_scopes is not None and not scopes <= eligible_scopes):
        why = (f"assignment record of {dirty} describes contamination outside a clean randomized roster" if dirty else
               f"arms ran in different scopes {sorted(scopes)}" if len(scopes) > 1 else
               f"arms ran outside the case's eligible scopes {sorted(scopes)}")
        return {**out, "verdict": "CONFOUNDED", "winner_arm": None, "reason": why}
    small = [x["arm_id"] for x in arms if (x.get("outcomes") or 0) < MIN_OUTCOMES]
    thin = [x["arm_id"] for x, c in ((a, ca), (b, cb)) if c is None or c[1] < MIN_SECONDARY_DEN]
    if small or thin:
        why = (f"arms {small} have fewer than {MIN_OUTCOMES} qualifying outcomes" if small else
               f"arms {thin} have a secondary denominator below {MIN_SECONDARY_DEN}")
        return {**out, "verdict": "INSUFFICIENT_DATA", "winner_arm": None, "reason": why}

    pr = out.get("primary") or {}
    pv, ratio = pr.get("p_value"), pr.get("rate_ratio")            # rounded, for the reason text
    p_dec, r_dec = pr.get("_p_exact"), pr.get("_ratio_exact")       # full precision, for the decision
    if p_dec is None or r_dec is None or p_dec >= ALPHA:
        return {**out, "verdict": "INCONCLUSIVE", "winner_arm": None,
                "reason": f"no significant difference in outcomes per dollar (p = {pv}, alpha {ALPHA})"}
    better, worse = (b, a) if r_dec > 1 else (a, b)
    if not better.get("meets_limit"):
        return {**out, "verdict": "INCONCLUSIVE", "winner_arm": None,
                "reason": f"{better['arm_id']} is significantly better on the primary metric (p = {pv}) but breaks "
                          f"the secondary limit, so it cannot win"}
    reasons.append(f"{better['arm_id']} buys significantly more qualifying outcomes per dollar (p = {pv}, rate "
                   f"ratio {ratio if better is b else round(1 / ratio, 3)}) and meets the secondary limit")
    return {**out, "verdict": "WINNER", "winner_arm": better["arm_id"], "reason": "; ".join(reasons)}


def verdict_sentence(s: dict) -> str:
    """One plain sentence for the finding, written by code."""
    pr = s.get("primary") or {}
    bits = [f"Statistical verdict: {s['verdict']}"]
    if s.get("winner_arm"):
        bits[0] += f" ({s['winner_arm']})"
    if pr.get("p_value") is not None:
        bits.append(f"p = {pr['p_value']}, rate ratio {pr['rate_ratio']} (95% CI {pr['ci95'][0]}-{pr['ci95'][1]})")
    bits.append(s["reason"])
    return "; ".join(bits) + "."

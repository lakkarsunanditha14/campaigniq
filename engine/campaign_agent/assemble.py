"""Turn an evidence pack plus the model's review into one output.csv row, then verify it.

Code owns every number in the row (allocations, unallocated budget, metrics,
test cost arithmetic). The review contributes judgement and wording. Anything
the review cites must exist in the case's records, or it is dropped.
"""
from __future__ import annotations

import re
import json
from dataclasses import replace
from datetime import date, timedelta
from typing import Any

from .allocator import allocate
from .data import DataStore
from .evidence import EvidencePack, build_pack
from .metrics import _clean

COLUMNS = ["case_id", "allocations_json", "unallocated_budget_usd", "decision_metrics_json",
           "creative_recommendations_json", "comparisons_json", "evidence_refs_json", "rationale"]


def _fmt_usd(x: float | None) -> str:
    if x is None:
        return "n/a"
    sign = "-" if x < 0 else ""
    return f"{sign}${abs(x):,.2f}".replace(".00", "")


def _primary_phrase(pack: EvidencePack, m) -> str:
    obj = pack.request.objective
    if obj == "cost_per_outcome":
        return f"{_fmt_usd(m.primary_value)} per outcome"
    if obj == "max_confirmed_outcomes":
        return f"{m.outcomes} confirmed outcomes"
    return f"{_fmt_usd(m.primary_value)} net value"


def fallback_rationale(pack: EvidencePack) -> str:
    """Plain explanation written by code when no model review is available."""
    req = pack.request
    by_pair = {(m.ad_id, m.scope_id): m for m in pack.metrics}
    opts = pack.pack.get("signed_booking_options") or []
    sentences = []
    if opts:
        kind = "indivisible blocks" if pack.plan.booking_mode == "indivisible_block" else "full-budget reservations"
        parts = [f"{o['ad_variant_id']} at {_fmt_usd(o['price_usd'])} projects {o['projected_outcomes']} outcomes"
                 + (f" and {_fmt_usd(o['projected_net_value_usd'])} net value" if o.get("projected_net_value_usd") is not None else "")
                 for o in opts]
        sentences.append(f"The signed options are {kind}, so only one can be booked at its full price: " + "; ".join(parts) + ".")
        if pack.plan.allocations:
            a = pack.plan.allocations[0]
            m = by_pair[(a.ad_id, a.scope_id)]
            sentences.append(f"Book {a.ad_id} in {a.scope_id} for {_fmt_usd(a.amount)}: it has the best projected "
                             f"{req.objective.replace('_', ' ')}, and its settled {req.secondary_metric.replace('_', ' ')} "
                             f"of {_clean(m.secondary_value)}% meets the {req.secondary_operator} {_clean(req.secondary_limit_pct)}% limit.")
            if pack.plan.unallocated > 0:
                sentences.append(f"{_fmt_usd(pack.plan.unallocated)} stays unallocated because a block cannot be split.")
        else:
            sentences.append(f"Neither option has a positive projected net value, so the full {_fmt_usd(req.budget_usd)} "
                             f"stays unallocated.")
        return " ".join(sentences)
    def _secondary_phrase(m) -> str:
        b = m.secondary_bounds
        if m.secondary_value is None and b:
            return (f"{req.secondary_metric.replace('_', ' ')} audit still pending, bounded at {b['best_case_pct']}% "
                    f"best case and {b['worst_case_pct']}% worst case ({b['worst_case_counts']}) against the "
                    f"{req.secondary_operator} {_clean(req.secondary_limit_pct)}% limit, so up to "
                    f"{b['additional_tolerated']} more events are tolerated")
        return (f"{req.secondary_metric.replace('_', ' ')} at {_clean(m.secondary_value)}% against the "
                f"{req.secondary_operator} {_clean(req.secondary_limit_pct)}% limit")

    for a in pack.plan.allocations:
        m = by_pair[(a.ad_id, a.scope_id)]
        sentences.append(f"Fund {a.ad_id} in {a.scope_id} with {_fmt_usd(a.amount)}: {_primary_phrase(pack, m)} and "
                         f"{_secondary_phrase(m)}.")
    funded = {(a.ad_id, a.scope_id) for a in pack.plan.allocations}
    failing = [m for m in pack.metrics if m.meets_limit is False and m.ad_source == "campaign"]
    for m in failing:
        if m.secondary_bounds:
            sentences.append(f"{m.ad_id} in {m.scope_id} is not funded: its {_secondary_phrase(m)}; the worst case "
                             f"misses the limit until the audit settles"
                             + (f" on {m.pending_secondary_settles_on}" if m.pending_secondary_settles_on else "") + ".")
    failing = [m for m in failing if not m.secondary_bounds]
    pending = [m for m in pack.metrics if "pending" in (m.outcome_status, m.secondary_status)
               and (m.ad_id, m.scope_id) not in funded and not m.secondary_bounds]
    if failing:
        sentences.append("Not funded because they miss the limit: " +
                         ", ".join(f"{m.ad_id} in {m.scope_id}" for m in failing[:4]) + ".")
    if pending:
        sentences.append("Pending results that cannot change today's booking: " +
                         ", ".join(f"{m.ad_id} in {m.scope_id}" for m in pending[:4]) + ".")
    if pack.plan.unallocated > 0:
        sentences.append(f"{_fmt_usd(pack.plan.unallocated)} stays unallocated because no further eligible, "
                         f"limit-passing placement has room under its cap.")
    if not pack.plan.allocations:
        sentences.insert(0, "No placement can be funded today on confirmed, limit-passing evidence.")
    return " ".join(sentences)


def _fallback_finding(test: dict[str, Any], req) -> str:
    parts = []
    for arm in test["arms"]:
        prim = list(arm["primary"].values())[0]
        parts.append(f"{arm['arm_id']} ({', '.join(arm['ads'])}): {req.objective.replace('_', ' ')} {prim}, "
                     f"{req.secondary_metric.replace('_', ' ')} {arm['secondary_pct']}% "
                     f"({'meets' if arm['meets_limit'] else 'misses' if arm['meets_limit'] is False else 'unknown vs'} the limit)")
    return "; ".join(parts) + "."


def _evidence_refs(store: DataStore, pack: EvidencePack, review: dict | None, comparisons: list[dict],
                   creatives: list[dict]) -> list[dict]:
    req = pack.request
    refs: list[dict] = [{"source_id": req.case_id,
                         "detail": f"{_fmt_usd(req.budget_usd)} budget; {req.secondary_metric} must be "
                                   f"{req.secondary_operator} {_clean(req.secondary_limit_pct)}%"}]
    scopes = {s["id"]: s for s in pack.pack["scopes"]}
    for a in pack.plan.allocations:
        s = scopes[a.scope_id]
        refs.append({"source_id": a.scope_id, "detail": f"{s['market']} is eligible with cap {s['scope_cap_usd']}"})
        m = next((m for m in pack.metrics if (m.ad_id, m.scope_id) == (a.ad_id, a.scope_id)), None)
        for did in (m.delivery_ids if m else []):
            d = store.delivery_by_id.get(did)
            if d:
                refs.append({"source_id": did, "detail": f"{a.ad_id} ran in {s['market']} on {d['delivery_date']}: "
                             f"{_fmt_usd(d['spend_usd'])} spent, {d['impressions']:,} impressions, {d['clicks']:,} clicks"})
        if a.limit_id:
            refs.append({"source_id": a.limit_id, "detail": f"{a.ad_id} in {a.scope_id} is limited to {_fmt_usd(a.amount)}"
                         if a.bound_by == "ad_limit" else f"ad limit for {a.ad_id} in {a.scope_id}"})
    if not pack.plan.allocations:  # nothing booked: cite the eligible placements that were considered
        for sc in pack.pack["scopes"]:
            if sc["eligible"]:
                refs.append({"source_id": sc["id"], "detail": f"{sc['market']} is eligible (cap {sc['scope_cap_usd']}); "
                                                               "no compliant, limit-passing ad can be booked today"})
    for o in pack.pack.get("signed_booking_options") or []:
        detail = (f"signed {o['kind'].replace('_', ' ')} for {o['ad_variant_id']} at {_fmt_usd(o['price_usd'])}: "
                  f"{o['projected_outcomes']} projected outcomes")
        if o.get("projected_net_value_usd") is not None:
            detail += f", projected net {_fmt_usd(o['projected_net_value_usd'])}"
        refs.append({"source_id": o["limit_id"], "detail": detail + (" (booked)" if o.get("booked") else "")})
    for m in pack.metrics:
        for rid in m.outcome_report_ids:
            refs.append({"source_id": rid, "detail": f"{m.ad_id} in {m.scope_id}: {m.outcomes} qualifying outcomes "
                                                      f"on {_fmt_usd(m.spend_usd)} spend" if m.outcome_status == "confirmed"
                         else f"{m.ad_id} in {m.scope_id}: outcome count {m.outcome_status}"})
        for rid in m.secondary_report_ids:
            refs.append({"source_id": rid, "detail": f"{m.ad_id} in {m.scope_id}: {m.secondary_num} of {m.secondary_den} "
                                                      f"({_clean(m.secondary_value)}%)" if m.secondary_status == "confirmed"
                         else f"{m.ad_id} in {m.scope_id}: {req.secondary_metric} {m.secondary_status}"
                              + (f", settles {m.pending_secondary_settles_on}" if m.pending_secondary_settles_on else "")})
    for c in comparisons:
        if c.get("comparison_id"):
            refs.append({"source_id": c["comparison_id"], "detail": "completed comparison used for the finding"})
    for cr in creatives:
        if cr.get("source_id"):
            refs.append({"source_id": cr["source_id"], "detail": f"{cr.get('element')}: {cr.get('reference') or cr.get('proposed_change')}"})
    for b in (review or {}).get("compliance_blocks", []):
        src = b.get("requirement_source")
        if src and src in pack.known_ids:
            refs.append({"source_id": src, "detail": f"{b.get('ad_variant_id')} blocked: {b.get('conflict', '')}"[:240]})
    for e in (review or {}).get("extra_evidence", []):
        if e.get("source_id") in pack.known_ids:
            refs.append({"source_id": e["source_id"], "detail": e.get("detail", "")})
    seen, out = set(), []
    for r in refs:
        if r["source_id"] not in seen:
            seen.add(r["source_id"])
            out.append(r)
    return out


WINNER_CLAIM = re.compile(r"\b(outperform\w*|beat|beats|won|wins|winner|clear(?:ly)? better|significant(?:ly)?|"
                          r"proven|proves|confirms? (?:a|the) lift)\b", re.I)


def _stats_view(s: dict | None) -> dict | None:
    """Compact, code-computed statistics for comparisons_json."""
    if not s:
        return None
    pr, se = s.get("primary") or {}, s.get("secondary") or {}
    view = {"verdict": s["verdict"], "winner_arm": s.get("winner_arm"), "reason": s["reason"], "alpha": s.get("alpha")}
    if pr:
        view["primary_test"] = {k: pr.get(k) for k in ("test", "p_value", "rate_ratio", "ci95", "cost_per_outcome_change_pct",
                                                       "power_at_observed_effect", "min_detectable_ratio",
                                                       "outcomes_per_arm_for_20pct") if pr.get(k) is not None}
    if se:
        view["secondary_test"] = {"test": se["test"], "p_value": se["p_value"], "arms": se["arms"]}
    if s.get("interpretation"):
        view["interpretation"] = s["interpretation"]
    return view


def _with_verdict(finding: str, s: dict | None) -> str:
    """Append the code verdict. A model sentence claiming a winner the statistics do not support is kept for the
    record but the code verdict, written after it, is what the row states."""
    if not s:
        return finding
    from .stats import verdict_sentence
    extra = verdict_sentence(s)
    if s["verdict"] != "WINNER" and WINNER_CLAIM.search(finding or ""):
        extra += " The difference described above is not a statistically supported win."
    return f"{(finding or '').rstrip()} {extra}".strip()


def _nonblank(items) -> list:
    """Drop empty strings a model may emit inside a list (e.g. ["arm A", "", "arm B"])."""
    return [x for x in (items or []) if not (isinstance(x, str) and not x.strip())]


def _slot_terms(row: dict, t: dict, unallocated: float, req, limits: list[dict]) -> bool:
    """Signed test-slot quote in the case's ad limits: code computes cost, sample, timing and feasibility."""
    from . import experiments as ex
    quotes = [(l["effective_on"] or "", l["id"], q) for l in limits
              if (q := ex.read_slots(l.get("reason") or "", req.as_of))]
    if not quotes:
        return False
    _, lid, quote = max(quotes)
    deadline = ex.deadline_from_question(req.question, req.as_of, t.get("result_needed_by"))
    if deadline is None and t.get("result_needed_by") and getattr(req, "decision_deadline", None) \
            and t["result_needed_by"][:10] == req.decision_deadline[:10]:
        deadline = date.fromisoformat(req.decision_deadline[:10])
    options = ex.evaluate(quote, unallocated, deadline)
    pick = next((o for o in options if o["feasible"]), None) and ex.choose(options)
    if pick is None:  # nothing feasible: report the slot the review discussed, else the one closest to feasible
        price, fees = t.get("price_per_arm_usd"), t.get("one_time_fees_usd")
        named = [o for o in options if price is not None
                 and abs(o["cost_both_arms_usd"] - (2 * price + (fees or 0))) < 0.01]
        pick = named[0] if named else ex.choose(options)
    row["estimated_cost_usd"] = _clean(pick["cost_both_arms_usd"])
    row["available_for_test_usd"] = _clean(unallocated)
    row["fits_budget"] = pick["fits_budget"]
    row["sample_per_arm"] = pick["needed_per_arm"]
    row["estimated_result_date"] = pick["estimated_result_date"]
    if deadline is not None:
        row["fits_deadline"] = pick["fits_deadline"]
    row["stage"] = "fundable_now" if pick["feasible"] else "not_fundable"
    if pick["blocked_by"]:
        row["blocked_by"] = pick["blocked_by"]
    row["slot_quote"] = {"limit_id": lid, "chosen": pick["slot"], "options": [
        {k: o[k] for k in ("slot", "cost_both_arms_usd", "needed_per_arm", "available_per_arm", "start_date",
                           "delivery_days", "review_days", "estimated_result_date", "feasible", "blocked_by")}
        for o in options]}
    return True


def _proposed(t: dict, unallocated: float, req, limits: list[dict] | None = None) -> dict[str, Any]:
    row: dict[str, Any] = {
        "status": "proposed", "comparison_id": None,
        "arms": [str(a) for a in _nonblank(t.get("arms"))][:4],
        "varied": _nonblank(t.get("varied")), "held_fixed": _nonblank(t.get("held_fixed")),
        "decision_rule": t.get("decision_rule", ""),
    }
    if limits and _slot_terms(row, t, unallocated, req, limits):
        return row
    price, fees = t.get("price_per_arm_usd"), t.get("one_time_fees_usd")
    if price is not None or fees is not None:
        est = (price or 0) * max(len(row["arms"]), 2) + (fees or 0)
        row["estimated_cost_usd"] = _clean(est)
        row["available_for_test_usd"] = _clean(unallocated)
        row["fits_budget"] = est <= unallocated + 1e-9
    needed_by = t.get("result_needed_by")
    days = (t.get("delivery_days") or 0) + (t.get("reporting_days") or 0)
    if needed_by and days:
        try:
            ready = date.fromisoformat(req.as_of) + timedelta(days=int(round(days)))
            row["estimated_result_date"] = ready.isoformat()
            row["fits_deadline"] = ready <= date.fromisoformat(needed_by[:10])
        except ValueError:
            pass
    if "fits_budget" in row:  # priced without a signed slot quote: stage from budget and deadline only
        ok = row["fits_budget"] and row.get("fits_deadline") is not False
        row["stage"] = "fundable_now" if ok else "not_fundable"
    return row


def assemble(store: DataStore, pack: EvidencePack, review: dict | None,
             media_notes: dict | None = None) -> tuple[dict[str, str], dict[str, Any]]:
    """Return (csv row, trace info)."""
    req = pack.request
    notes: list[str] = []

    # 1. Allocation: code plan, re-run without pairs the model shows break a question or limit requirement.
    #    A VERIFIED violation removes the pair and its money is re-planned. An UNCERTAIN one (nothing in the records
    #    contradicts it, nothing establishes it) puts the pair on hold: it stays unfunded and its money stays
    #    unallocated, so an unsupported claim can neither authorize risky spending nor redirect the budget.
    excl, held, blocks = set(), set(), []
    fundable = {(m.ad_id, m.scope_id) for m in pack.metrics if m.fundable}
    # Reviews from the first run used `allocation_exclusions` (question quotes only); read them as blocks too.
    legacy = [{"ad_variant_id": e.get("ad_variant_id"), "scope_id": e.get("scope_id"), "requirement_source": "question",
               "requirement_quote": e.get("question_quote", ""), "conflict": "excluded by the question (first-run review)"}
              for e in (review or {}).get("allocation_exclusions", [])]
    from .requirements import ACCEPTED, REVIEW, build_registry, classify
    from .violation import check as check_violation
    registry = build_registry(req.question, pack.pack["ad_limits"])
    for e in list((review or {}).get("compliance_blocks", [])) + legacy:
        key = (e.get("ad_variant_id"), e.get("scope_id"))
        quote = " ".join((e.get("requirement_quote") or "").lower().split())
        about_blocks = any(w in quote for w in ("partial", "complete block", "indivisible"))
        cls = classify(e, registry)
        ref = {"requirement_status": cls["status"], "requirement_id": cls["requirement_id"],
               "requirement_text": cls["requirement_text"], **({"requirement_note": cls["note"]} if cls.get("note") else {})}
        vio = check_violation(e, next((a for a in pack.pack["ads"] if a["ad"] == key[0]), None),
                              pack.pack["video_segments"], cls["requirement_text"] or "")
        ref["violation"] = vio
        if key in fundable and cls["status"] in REVIEW and not about_blocks and vio["state"] != "DISPROVED":
            # A real requirement quoted without its scope or condition: whether it applies to this pair cannot be
            # decided from the quote, so the pair is neither removed (that would move its money) nor funded.
            held.add(key)
            blocks.append({**e, **ref, "accepted": False,
                           "decision": f"held: the quote leaves out part of the requirement ({cls['status']}); the "
                                       "pair stays unfunded and its budget stays unallocated pending review",
                           "needs_review": f"requirement quoted without its {cls['status'].split('_')[0]}"})
        elif key in fundable and cls["status"] in ACCEPTED and not about_blocks and vio["state"] != "DISPROVED":
            if vio["state"] == "UNCERTAIN":
                held.add(key)
                blocks.append({**e, **ref, "accepted": True,
                               "decision": "held: the records neither establish nor contradict the conflict; the pair "
                                           "stays unfunded and its budget stays unallocated pending review",
                               "needs_review": "violation not independently supported by the records"})
            else:
                excl.add(key)
                blocks.append({**e, **ref, "accepted": True,
                               "decision": "excluded: violation established by the records ("
                                           + "; ".join(vio["established_by"]) + ")"})
        else:
            why = ("not a fundable pair" if key not in fundable else
                   f"requirement is {cls['status']}" if cls["status"] not in ACCEPTED else
                   "block rule is handled by the contract engine" if about_blocks else
                   "conflict disproved by the records: " + "; ".join(vio["problems"]))
            notes.append(f"ignored compliance block {key}: {why}")
            blocks.append({**e, **ref, "accepted": False, "ignored_because": why, "decision": f"rejected: {why}"})
    held -= excl  # a verified violation on the same pair already removes it
    if excl:
        notes.append(f"re-allocated without non-compliant {sorted(excl)}")
        pack = build_pack(store, req, media_notes, exclude=excl)
    hold_note = ""
    on_hold = [a for a in pack.plan.allocations if (a.ad_id, a.scope_id) in held]
    if on_hold:
        amount = sum(a.amount for a in on_hold)
        pack.plan = replace(pack.plan, allocations=[a for a in pack.plan.allocations if (a.ad_id, a.scope_id) not in held],
                            unallocated=pack.plan.unallocated + amount,
                            trace=pack.plan.trace + [f"{a.ad_id}@{a.scope_id}: {_fmt_usd(a.amount)} held pending "
                                                     "compliance review" for a in on_hold])
        pairs = ", ".join(f"{a.ad_id} in {a.scope_id}" for a in on_hold)
        notes.append(f"held for compliance review: {sorted((a.ad_id, a.scope_id) for a in on_hold)} ({_fmt_usd(amount)})")
        hold_note = (f" Compliance hold: {_fmt_usd(amount)} planned for {pairs} stays unallocated because a reported "
                     "requirement conflict could not be established or ruled out from the records; it needs review "
                     "before that money is spent or moved.")

    # 2. Comparisons: every completed test gets an analyzed entry; proposals come from the review.
    rev_ab = {c.get("comparison_id"): c for c in (review or {}).get("analyzed_comparisons", [])}
    comparisons: list[dict] = []
    for t in pack.pack["completed_ab_tests"]:
        r = rev_ab.get(t["comparison_id"], {})
        comparisons.append({
            "status": "analyzed", "comparison_id": t["comparison_id"],
            "arms": [a["arm_id"] for a in t["arms"]],
            "varied": r.get("varied") or ["see finding"],
            "held_fixed": r.get("held_fixed") or [],
            "finding": _with_verdict(r.get("finding") or _fallback_finding(t, req), t.get("statistics")),
            "statistics": _stats_view(t.get("statistics")),
            "arm_results": [{"arm_id": a["arm_id"], "ads": a["ads"], "deliveries": a["deliveries"],
                             "spend_usd": a["spend_usd"], "qualifying_outcomes": a["outcomes"],
                             "primary": a["primary"], "secondary_pct": a["secondary_pct"],
                             "secondary_counts": a["secondary_counts"], "meets_limit": a["meets_limit"],
                             "status": a["outcome_status"] if a["secondary_status"] == "confirmed" else a["secondary_status"]}
                            for a in t["arms"]],
        })
    for t in (review or {}).get("proposed_tests", []):
        comparisons.append(_proposed(t, pack.plan.unallocated, req, pack.pack["ad_limits"]))

    # 3. Creative recommendations: keep only ones tied to known ads / sources.
    creatives = []
    for c in (review or {}).get("creative_recommendations", []):
        ad = c.get("ad_variant_id")
        if ad is not None and ad not in pack.known_ids:
            notes.append(f"dropped creative for unknown ad {ad}")
            continue
        if c.get("source_id") and c["source_id"] not in pack.known_ids:
            notes.append(f"dropped unknown source {c['source_id']}")
            c["source_id"] = None
        creatives.append({k: c.get(k) for k in ("ad_variant_id", "element", "proposed_change", "reference",
                                                "reason", "source_id") if c.get(k) is not None or k == "ad_variant_id"})

    refs = _evidence_refs(store, pack, review, comparisons, creatives)
    rationale = ((review or {}).get("rationale") or fallback_rationale(pack)) + hold_note
    if not review:
        notes.append("no model review: code-written rationale")

    row = {
        "case_id": req.case_id,
        "allocations_json": _dump(pack.plan.to_output()),
        "unallocated_budget_usd": _num(pack.plan.unallocated),
        "decision_metrics_json": _dump([m.to_output(req) for m in pack.metrics]),
        "creative_recommendations_json": _dump(creatives),
        "comparisons_json": _dump([{k: (_nonblank(v) if isinstance(v, list) else v) for k, v in c.items()}
                                   for c in comparisons]),
        "evidence_refs_json": _dump(refs),
        "rationale": " ".join(rationale.split()),
    }
    issues = verify_row(store, pack, row)
    return row, {"notes": notes, "issues": issues, "pack": pack, "compliance_blocks": blocks}


def _dump(x: Any) -> str:
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def _num(x: float) -> str:
    v = _clean(x)
    return str(v)


def verify_row(store: DataStore, pack: EvidencePack, row: dict[str, str]) -> list[str]:
    """Deterministic checks every plan must pass. Returns a list of problems (empty = pass)."""
    req = pack.request
    issues: list[str] = []
    allocs = json.loads(row["allocations_json"])
    scopes = {s["scope_id"]: s for s in store.case_scopes(req.case_id)}
    by_pair = {(m.ad_id, m.scope_id): m for m in pack.metrics}
    total = 0.0
    per_scope: dict[str, float] = {}
    for a in allocs:
        ad, sid, usd = a["ad_variant_id"], a["scope"]["scope_id"], float(a["allocation_usd"])
        total += usd
        per_scope[sid] = per_scope.get(sid, 0) + usd
        s = scopes.get(sid)
        if not s or s["eligible"] != 1:
            issues.append(f"{ad}@{sid}: scope not eligible for this case")
        m = by_pair.get((ad, sid))
        if not m:
            issues.append(f"{ad}@{sid}: no evidence for this pair")
        elif not m.fundable:
            issues.append(f"{ad}@{sid}: funded without confirmed, limit-passing evidence")
        if (store.ad(ad) or {}).get("ad_source") != "campaign":
            issues.append(f"{ad}: peer ad funded")
        lims = store.ad_limits(sid, req.as_of, ad)
        if lims and lims[-1]["max_spend_usd"] is not None and usd > lims[-1]["max_spend_usd"] + 1e-6:
            issues.append(f"{ad}@{sid}: exceeds ad limit {lims[-1]['limit_id']}")
    for sid, usd in per_scope.items():
        cap = scopes.get(sid, {}).get("max_spend_usd")
        if cap is not None and usd > cap + 1e-6:
            issues.append(f"{sid}: exceeds scope cap {cap}")
    if total > req.budget_usd + 1e-6:
        issues.append(f"allocations {total} exceed budget {req.budget_usd}")
    if abs(req.budget_usd - total - float(row["unallocated_budget_usd"])) > 0.01:
        issues.append("unallocated does not reconcile with budget minus allocations")
    for col in COLUMNS[1:]:
        if col.endswith("_json"):
            val = json.loads(row[col])
            if not isinstance(val, list) or not all(isinstance(v, dict) for v in val):
                issues.append(f"{col} is not an array of objects")
    for r in json.loads(row["evidence_refs_json"]):
        if r["source_id"] not in pack.known_ids:
            issues.append(f"unknown evidence id {r['source_id']}")
    if not row["rationale"].strip():
        issues.append("empty rationale")
    return issues

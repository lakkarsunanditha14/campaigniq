"""Evidence packs: everything the agent knows about one request, computed by code.

A pack is built entirely from the tool functions (data, metrics, allocator).
It is the only thing the language model sees about a case, so every number
the model can quote was calculated here, with the source IDs attached.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .allocator import AllocationPlan, allocate
from .data import DataStore
from .metrics import PairMetrics, Request, _clean, case_metrics, pair_metrics
from .stats import assess

BRIEF_CHARS = 1800


def _ms_to_clock(ms: int) -> str:
    """00:03 for whole seconds, 00:07.8 otherwise (the worked samples use this style)."""
    secs = ms / 1000.0
    m, s = divmod(secs, 60)
    if abs(s - round(s)) < 1e-6:
        return f"{int(m):02d}:{int(round(s)):02d}"
    return f"{int(m):02d}:{s:04.1f}"


@dataclass
class EvidencePack:
    request: Request
    metrics: list[PairMetrics]            # eligible scopes (decision metrics)
    other_metrics: list[PairMetrics]      # ineligible scopes (context only)
    plan: AllocationPlan
    pack: dict[str, Any]                  # compact JSON shown to the model
    known_ids: set[str] = field(default_factory=set)
    retrieval_log: list[str] = field(default_factory=list)


def _pair_view(req: Request, m: PairMetrics, eligible: bool) -> dict[str, Any]:
    view = {
        "ad": m.ad_id,
        "scope": m.scope_id,
        "deliveries": m.delivery_ids,
        "spend_usd": _clean(m.spend_usd),
        "outcomes": m.outcomes,
        "outcome_status": m.outcome_status,
        "primary": {req.objective: _clean(m.primary_value)},
        "secondary_pct": _clean(m.secondary_value),
        "secondary_counts": None if m.secondary_num is None else f"{m.secondary_num}/{m.secondary_den}",
        "secondary_status": m.secondary_status,
        "meets_limit": m.meets_limit,
        "fundable": m.fundable and eligible,
        "outcome_reports": m.outcome_report_ids,
        "secondary_reports": m.secondary_report_ids,
    }
    if req.objective == "net_value" and m.primary_value is not None and m.spend_usd:
        view["net_value_per_dollar"] = _clean(m.primary_value / m.spend_usd)
    if m.pending_secondary_settles_on:
        view["secondary_settles_on"] = m.pending_secondary_settles_on
    if m.secondary_bounds:
        view["secondary_bounds"] = m.secondary_bounds
    if m.notes:
        view["notes"] = m.notes
    if not eligible:
        view["scope_ineligible"] = True
    return view


def _ab_tests(store: DataStore, req: Request, delivery_ids: list[str]) -> list[dict[str, Any]]:
    out = []
    for cid, rows in store.ab_tests_for_deliveries(delivery_ids, req.as_of).items():
        arms: dict[str, list[dict]] = {}
        for r in rows:
            arms.setdefault(r["arm_id"], []).append(r)
        arm_views = []
        for arm_id, arm_rows in sorted(arms.items()):
            deliveries = [store.delivery_by_id[r["delivery_id"]] for r in arm_rows]
            ad_ids = sorted({d["ad_id"] for d in deliveries})
            m = pair_metrics(store, req, deliveries[0]["scope_id"], ad_ids[0], deliveries)
            arm_views.append({
                "arm_id": arm_id,
                "ads": ad_ids,
                "deliveries": [d["delivery_id"] for d in deliveries],
                "scope": deliveries[0]["scope_id"],
                "spend_usd": _clean(m.spend_usd),
                "outcomes": m.outcomes,
                "outcome_status": m.outcome_status,
                "primary": {req.objective: _clean(m.primary_value)},
                "secondary_pct": _clean(m.secondary_value),
                "secondary_counts": None if m.secondary_num is None else f"{m.secondary_num}/{m.secondary_den}",
                "secondary_status": m.secondary_status,
                "meets_limit": m.meets_limit,
                "outcome_reports": m.outcome_report_ids,
                "secondary_reports": m.secondary_report_ids,
                "assignment": arm_rows[0]["assignment_method"],
                "changed_element": arm_rows[0]["changed_element"],
            })
        out.append({
            "comparison_id": cid,
            "reported_on": rows[0]["reported_on"],
            "held_fixed_note": rows[0]["held_fixed"],
            "arms": arm_views,
        })
    return out


def _segments(store: DataStore, req: Request, delivery_ids: list[str]) -> list[dict[str, Any]]:
    out = []
    for did in delivery_ids:
        segs = store.video_segments(did, req.as_of)
        if not segs:
            continue
        d = store.delivery_by_id[did]
        rows = []
        for s in segs:
            per100 = 100.0 * s["cta_clicks"] / s["playbacks_at_start"] if s["cta_clicks"] is not None and s["playbacks_at_start"] else None
            rows.append({
                "id": s["segment_report_id"],
                "window": f"{_ms_to_clock(s['segment_start_ms'])}–{_ms_to_clock(s['segment_end_ms'])}",
                "start_ms": s["segment_start_ms"],
                "end_ms": s["segment_end_ms"],
                "playbacks_start": s["playbacks_at_start"],
                "playbacks_end": s["playbacks_at_end"],
                "cta_clicks": s["cta_clicks"],
                "cta_per_100_playbacks": _clean(per100),
            })
        best = max((r for r in rows if r["cta_per_100_playbacks"] is not None),
                   key=lambda r: r["cta_per_100_playbacks"], default=None)
        out.append({"delivery": did, "ad": d["ad_id"], "scope": d["scope_id"], "segments": rows,
                    "best_cta_segment": best["id"] if best else None})
    return out


def _peer_performance(store: DataStore, req: Request) -> list[dict[str, Any]]:
    """Peer (competitor) ads linked to this campaign, with their visible results."""
    out = []
    peers = [a for a in store.ads_by_campaign.get(req.campaign_id, []) if a["ad_source"] == "peer"]
    for ad in peers:
        rows = [d for d in store.rows["delivery_report"] if d["ad_id"] == ad["ad_id"] and d["delivery_date"] <= req.as_of]
        for d in rows:
            outs = [o for o in store.outcome_reports(d["delivery_id"], req.as_of)]
            secs = store.secondary_reports(d["delivery_id"], req.as_of)
            scope = store.scope_by_id.get(d["scope_id"], {})
            out.append({
                "ad": ad["ad_id"], "brand": ad["brand"], "delivery": d["delivery_id"], "scope": d["scope_id"],
                "market": f"{scope.get('region')}, {scope.get('country')}", "audience": scope.get("audience"),
                "date": d["delivery_date"], "spend_usd": d["spend_usd"], "clicks": d["clicks"],
                "reports": [{"id": o["report_id"], "event": o["event"], "count": o["count"],
                             "definition": o["measurement_definition"]} for o in outs],
                "secondary": [{"id": s["report_id"], "metric": s["metric"], "counts": f"{s['numerator']}/{s['denominator']}",
                               "window_days": s["window_days"]} for s in secs],
            })
    return out


def build_pack(store: DataStore, req: Request, media_notes: dict[str, dict] | None = None,
               exclude: set[tuple[str, str]] | None = None) -> EvidencePack:
    media_notes = media_notes or {}
    log: list[str] = []
    scopes = store.case_scopes(req.case_id)
    log.append(f"get_case_scopes({req.case_id}) -> {len(scopes)} scopes")
    brief = store.brief(req.campaign_id)
    log.append(f"get_campaign_brief({req.campaign_id}) -> {brief['file'] if brief else 'missing'}")

    metrics = case_metrics(store, req, eligible_only=True)
    all_metrics = case_metrics(store, req, eligible_only=False)
    other = [m for m in all_metrics if store.scope_by_id[m.scope_id]["eligible"] != 1]
    log.append(f"query_performance(as_of={req.as_of}) -> {len(metrics)} eligible pairs, {len(other)} ineligible pairs")
    plan = allocate(store, req, metrics, exclude=exclude)
    log.append(f"allocate_budget(budget={req.budget_usd}) -> {len(plan.allocations)} allocations, unallocated {plan.unallocated}")
    if plan.booking_mode != "split":
        log.append(f"read_signed_contracts -> {plan.booking_mode}: {len(plan.booking_options)} options, "
                   f"booked {[o['ad_variant_id'] for o in plan.booking_options if o.get('booked')] or 'none'}")

    delivery_ids = [d for m in all_metrics for d in m.delivery_ids]
    ab = _ab_tests(store, req, delivery_ids)
    for t in ab:  # code-owned statistics and verdict; the model explains them but may not change them
        t["statistics"] = assess(t, req.objective, req.secondary_limit_pct, req.secondary_operator)
    log.append(f"get_ab_tests -> {[a['comparison_id'] for a in ab]}")
    segs = _segments(store, req, delivery_ids)
    log.append(f"get_video_segments -> {len(segs)} deliveries with segment data")
    peers = _peer_performance(store, req)
    log.append(f"get_peer_ads -> {len({p['ad'] for p in peers})} peer ads")

    ad_ids = sorted({m.ad_id for m in all_metrics} | {p["ad"] for p in peers},
                    key=lambda a: int(a.split("_")[1]) if a.split("_")[1].isdigit() else a)
    ads = []
    for a in ad_ids:
        ad = store.ad(a)
        if not ad:
            continue
        view = {"ad": a, "source": ad["ad_source"], "brand": ad["brand"], "copy": ad["ad_copy"], "cta": ad["cta"],
                "media": store.media_kind(a)}
        notes = [media_notes[p.name] for p in store.media_paths(a) if p.name in media_notes]
        if notes:
            view["creative_inspection"] = notes
        ads.append(view)
    log.append(f"inspect_creatives -> {len(ads)} ads ({sum(1 for a in ads if 'creative_inspection' in a)} with media notes)")

    limits = []
    for s in scopes:
        for lim in store.ad_limits(s["scope_id"], req.as_of):
            limits.append({"id": lim["limit_id"], "scope": lim["scope_id"], "ad": lim["ad_id"],
                           "max_spend_usd": lim["max_spend_usd"], "remaining_capacity": lim["remaining_capacity"],
                           "effective_on": lim["effective_on"], "reason": lim["reason"]})

    pack = {
        "case_id": req.case_id,
        "question": req.question,
        "as_of": req.as_of,
        "decision_deadline": req.decision_deadline,
        "budget_usd": _clean(req.budget_usd),
        "objective": req.objective,
        "success_event": req.success_event,
        "outcome_value_usd": req.outcome_value_usd,
        "incentive_cost_usd": req.incentive_cost_usd,
        "secondary_rule": f"{req.secondary_metric} {req.secondary_operator} {_clean(req.secondary_limit_pct)}%",
        "brief": (brief["text"][:BRIEF_CHARS] if brief else None),
        "scopes": [{"id": s["scope_id"], "market": f"{s['region']}, {s['country']}", "audience": s["audience"],
                    "placement": f"{s['platform']} {s['channel']}", "os": s["os"], "language": s["language"],
                    "age": s["age_band"], "eligible": bool(s["eligible"]),
                    "scope_cap_usd": ("no cap" if s["max_spend_usd"] is None and s["eligible"] else s["max_spend_usd"])}
                   for s in scopes],
        "pairs_eligible": [_pair_view(req, m, True) for m in metrics],
        "pairs_ineligible_context": [_pair_view(req, m, False) for m in other],
        "ad_limits": limits,
        "proposed_allocation": [{"ad": a.ad_id, "scope": a.scope_id, "usd": _clean(a.amount), "bound_by": a.bound_by,
                                 "limit_id": a.limit_id} for a in plan.allocations],
        "unallocated_usd": _clean(plan.unallocated),
        "allocation_trace": plan.trace,
        "booking_mode": plan.booking_mode,
        "signed_booking_options": plan.booking_options or None,
        "completed_ab_tests": ab,
        "video_segments": segs,
        "peer_ads": peers,
        "ads": ads,
    }

    known = {req.case_id, req.campaign_id} | {s["scope_id"] for s in scopes} | set(ad_ids)
    known |= {l["id"] for l in limits} | set(delivery_ids)
    for m in all_metrics:
        known |= set(m.outcome_report_ids) | set(m.secondary_report_ids)
    for t in ab:
        known.add(t["comparison_id"])
        for arm in t["arms"]:
            known |= set(arm["deliveries"]) | set(arm["outcome_reports"]) | set(arm["secondary_reports"])
    for sg in segs:
        known |= {r["id"] for r in sg["segments"]}
    for p in peers:
        known |= {p["delivery"], p["scope"]} | {r["id"] for r in p["reports"]} | {r["id"] for r in p["secondary"]}

    return EvidencePack(req, metrics, other, plan, pack, known, log)

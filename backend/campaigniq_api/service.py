"""Application logic: runs, read models for the pages, what-if simulation and the human review queue.

Read models only reorganise engine results; nothing here recomputes a metric, statistic or allocation.
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections import Counter, defaultdict
from typing import Any

from .engine import Engine
from .store import Store


def _money(x: Any) -> float:
    try:
        return round(float(x), 2)
    except (TypeError, ValueError):
        return 0.0


class InputError(ValueError):
    """A request the service refuses, with a message written for the user. Only these reach the client verbatim;
    any other exception is logged and answered with a generic error and a reference id."""

class Service:
    def __init__(self, engine: Engine, store: Store) -> None:
        self.engine = engine
        self.store = store
        self._lock = threading.Lock()
        self.current_run_id: str | None = None
        self._baseline_cache: dict[tuple[str, str], dict] = {}

    # ------------------------------------------------------------------- runs
    def overturned(self) -> set[str]:
        return {b for b, r in self.store.latest_decisions().items() if r["decision"] == "overturn"}

    def _decisions_hash(self) -> str:
        items = sorted((b, r["decision"]) for b, r in self.store.latest_decisions().items())
        return hashlib.sha256(json.dumps(items).encode()).hexdigest()

    def ensure_current_run(self, trigger: str = "startup") -> str:
        with self._lock:
            dh = self._decisions_hash()
            rid = self.store.find_run(self.engine.dataset_hash, self.engine.engine_hash, dh)
            if rid is None:
                t0 = time.time()
                results = self.engine.analyze_all(self.overturned())
                rid = self.store.add_run(trigger, self.engine.cfg.mode, self.engine.dataset_hash,
                                         self.engine.engine_hash, dh, results, time.time() - t0, summarize(results))
            self.current_run_id = rid
            return rid

    def results(self) -> dict[str, dict]:
        return self.store.results(self.current_run_id or self.ensure_current_run())

    # ------------------------------------------------------------- read models
    def campaigns(self) -> list[dict]:
        res = self.results()
        by: dict[str, list[dict]] = defaultdict(list)
        for r in res.values():
            by[r["campaign_id"]].append(r)
        out = []
        for cid in sorted(by):
            rs = by[cid]
            ads = [a for a in self.engine.store.ads_by_campaign.get(cid, [])]
            brand = next((a["brand"] for a in ads if a["ad_source"] == "campaign"), None)
            brief = self.engine.store.brief(cid)
            title = brief["text"].splitlines()[0].lstrip("# ").strip() if brief else cid
            s = summarize({r["case_id"]: r for r in rs})
            scopes = [sc for r in rs for sc in r["evidence"]["scopes"] or []]
            latest = max(rs, key=lambda r: (r["as_of"], int(r["case_id"].split("_")[1])))
            rows = [case_row(r) for r in rs]
            out.append({"campaign_id": cid, "brand": brand, "title": title, "objective": rs[0]["objective"],
                        "success_event": rs[0]["success_event"], "secondary_rule": rs[0]["secondary_rule"],
                        "cases": len(rs), "ads": sum(1 for a in ads if a["ad_source"] == "campaign"),
                        "peer_ads": sum(1 for a in ads if a["ad_source"] == "peer"), **{k: s[k] for k in (
                            "budget_usd", "allocated_usd", "unallocated_usd", "funded_pairs", "test_verdicts",
                            "compliance_states")},
                        "markets": sorted({sc["market"] for sc in scopes if sc.get("market")}),
                        "placements": sorted({sc["placement"] for sc in scopes if sc.get("placement")}),
                        "first_decision": min(r["as_of"] for r in rs), "last_decision": max(r["as_of"] for r in rs),
                        "latest_case_id": latest["case_id"], "latest": case_row(latest),
                        "needs_review": sum(1 for x in rows if x["needs_review"]),
                        "status": campaign_status(rows, case_row(latest))})
        return out

    def campaign(self, campaign_id: str) -> dict | None:
        c = next((x for x in self.campaigns() if x["campaign_id"] == campaign_id), None)
        if c is None:
            return None
        brief = self.engine.store.brief(campaign_id)
        ads = [{"ad_id": a["ad_id"], "brand": a["brand"], "source": a["ad_source"], "copy": a["ad_copy"],
                "cta": a["cta"], "media": self.engine.store.media_kind(a["ad_id"])}
               for a in self.engine.store.ads_by_campaign.get(campaign_id, [])]
        cases = [case_row(r) for r in self.results().values() if r["campaign_id"] == campaign_id]
        return {**c, "brief_markdown": brief["text"] if brief else None, "ad_list": ads, "case_list": cases}

    def cases(self, campaign_id: str | None = None, status: str | None = None) -> list[dict]:
        rows = [case_row(r) for r in self.results().values()
                if campaign_id is None or r["campaign_id"] == campaign_id]
        if status == "unfunded":
            rows = [r for r in rows if not r["allocations"]]
        elif status == "needs_review":
            rows = [r for r in rows if r["needs_review"]]
        return sorted(rows, key=lambda r: int(r["case_id"].split("_")[1]))

    def case(self, case_id: str) -> dict | None:
        r = self.results().get(case_id)
        if r is None:
            return None
        ev = r["evidence"]
        return {**case_row(r), "question": r["question"], "decision_deadline": r["decision_deadline"],
                "success_event": r["success_event"], "secondary_rule": r["secondary_rule"],
                "rationale": r["output"]["rationale"], "scopes": ev["scopes"], "ad_limits": ev["ad_limits"],
                "pairs_eligible": ev["pairs_eligible"], "pairs_ineligible": ev["pairs_ineligible_context"],
                "ads": ev["ads"], "creative_recommendations": r["output"]["creative_recommendations"],
                "comparisons": r["output"]["comparisons"], "uncertainty": r["uncertainty"],
                "allocation_trace": r["allocation_trace"], "review_source": r["review_source"],
                "compliance": [b for b in self.compliance()["blocks"] if b["case_id"] == case_id]}

    def overview(self) -> dict:
        """Portfolio figures. Decision requests overlap (several requests can concern the same campaign and week), so
        money is reported two ways: the latest request per campaign (non-overlapping) and the sum over all requests."""
        camps = self.campaigns()
        latest = [c["latest"] for c in camps]
        lb = sum(x["budget_usd"] for x in latest)
        la = sum(x["allocated_usd"] for x in latest)
        rows = self.cases()
        comp = self.compliance()
        verdicts = Counter(e["statistics"].get("verdict") for e in self.experiments())
        attention = [{"campaign_id": c["campaign_id"], "brand": c["brand"], "reasons": reasons}
                     for c in camps if (reasons := attention_reasons(c))]
        recent = sorted(rows, key=lambda r: (r["as_of"], int(r["case_id"].split("_")[1])), reverse=True)[:8]
        return {"unique_campaigns": len(camps), "decision_requests": len(rows),
                "latest_requests": {"budget_usd": _money(lb), "allocated_usd": _money(la),
                                    "unallocated_usd": _money(lb - la), "utilization": round(la / lb, 4) if lb else None},
                "all_requests": {k: self.results_summary()[k] for k in ("budget_usd", "allocated_usd", "unallocated_usd",
                                                                         "allocated_share", "funded_pairs", "unfunded_cases")},
                "experiments": {"unique": sum(verdicts.values()), "verdicts": dict(verdicts)},
                "compliance": {"blocks": len(comp["blocks"]), "states": comp["states"], "awaiting_review": len(comp["queue"]),
                               "blocking_funding": sum(1 for b in comp["blocks"] if b["blocks_funding"])},
                "validation": dict(Counter(r["validation"] for r in rows)),
                "campaigns": camps, "attention": attention, "recent": recent}

    def results_summary(self) -> dict:
        return summarize(self.results())

    def experiments(self, verdict: str | None = None) -> list[dict]:
        seen, out = set(), []
        for r in sorted(self.results().values(), key=lambda r: r["case_id"]):
            for t in r["evidence"]["completed_ab_tests"] or []:
                if t["comparison_id"] in seen:
                    continue
                seen.add(t["comparison_id"])
                st = t.get("statistics") or {}
                if verdict and st.get("verdict") != verdict:
                    continue
                out.append({"comparison_id": t["comparison_id"], "case_id": r["case_id"],
                            "campaign_id": r["campaign_id"], "objective": r["objective"],
                            "secondary_rule": r["secondary_rule"], "reported_on": t.get("reported_on"),
                            "held_fixed_note": t.get("held_fixed_note"), "arms": t["arms"], "statistics": st,
                            "plan": self.sample_plan(t["arms"], st)})
        return out

    PLAN_TARGETS = (0.10, 0.20, 0.30, 0.50)

    def sample_plan(self, arms: list[dict], st: dict) -> dict | None:
        """How many more settled outcomes, and roughly how much more spend, a test needs to detect a given effect.

        Sample sizes come from the engine's formula (Engine.outcomes_per_arm). The extra spend assumes each arm keeps
        its observed cost per outcome, so it is an estimate, labelled as such on the page.
        """
        if len(arms) != 2 or any(not isinstance(a.get("outcomes"), (int, float)) or not a.get("spend_usd") for a in arms):
            return None
        ratio = (st.get("primary") or {}).get("rate_ratio")

        def row(label: str, r: float, kind: str) -> dict | None:
            need = self.engine.outcomes_per_arm(r)
            if need is None:
                return None
            per_arm = []
            for a in arms:
                have = int(a["outcomes"])
                extra = max(0, need - have)
                cpo = a["spend_usd"] / have if have else None
                per_arm.append({"arm_id": a["arm_id"], "have": have, "extra": extra,
                                "cost_per_outcome": round(cpo, 2) if cpo else None,
                                "extra_spend_usd": round(extra * cpo, 2) if cpo is not None else None})
            spend = [x["extra_spend_usd"] for x in per_arm]
            return {"label": label, "kind": kind, "ratio": round(r, 3), "outcomes_per_arm": need, "arms": per_arm,
                    "extra_outcomes": sum(x["extra"] for x in per_arm),
                    "extra_spend_usd": round(sum(spend), 2) if all(v is not None for v in spend) else None,
                    "enough_now": all(x["extra"] == 0 for x in per_arm)}

        rows = [row(f"{round(c * 100)}% change", 1 + c, "target") for c in self.PLAN_TARGETS]
        if isinstance(ratio, (int, float)) and ratio > 0 and ratio != 1:
            rows.insert(0, row(f"Observed ({ratio})", float(ratio), "observed"))
        return {"alpha": self.engine.thresholds["alpha"], "power": self.engine.thresholds["power"],
                "rows": [r for r in rows if r]}

    def proposed_tests(self) -> list[dict]:
        """Follow-up tests the decisions propose, with the engine's cost and deadline checks."""
        out = []
        for r in sorted(self.results().values(), key=lambda r: int(r["case_id"].split("_")[1])):
            for c in r["output"]["comparisons"] or []:
                if c.get("status") != "analyzed":
                    out.append({"case_id": r["case_id"], "campaign_id": r["campaign_id"], **c})
        return out

    def creative_recommendations(self) -> list[dict]:
        return [{"case_id": r["case_id"], "campaign_id": r["campaign_id"], **c}
                for r in sorted(self.results().values(), key=lambda r: int(r["case_id"].split("_")[1]))
                for c in r["output"]["creative_recommendations"] or []]

    def compliance(self) -> dict:
        decisions = self.store.latest_decisions()
        blocks = []
        for r in self.results().values():
            for b in r["compliance_blocks"]:
                blocks.append(_block_view(r, b, decisions.get(b["block_id"])))
            for bid in r.get("overturned_blocks") or []:
                base = self._baseline(r["case_id"])  # classification of the block before the human overturned it
                b = next((x for x in base["compliance_blocks"] if x["block_id"] == bid), None)
                if b:
                    blocks.append(_block_view(r, b, decisions.get(bid)))
        blocks.sort(key=lambda b: (int(b["case_id"].split("_")[1]), b["block_id"]))
        queue = [b for b in blocks if b["routing"] == "human_review"]
        return {"blocks": blocks, "queue": queue,
                "states": dict(Counter(b["violation_state"] for b in blocks)),
                "statuses": dict(Counter(b["requirement_status"] for b in blocks)),
                "history": self.store.reviews()}

    def _baseline(self, case_id: str) -> dict:
        key = (self.current_run_id or "", case_id)
        if key not in self._baseline_cache:
            self._baseline_cache[key] = self.engine.analyze(case_id)
        return self._baseline_cache[key]

    def evidence(self, case_id: str) -> dict | None:
        r = self.results().get(case_id)
        if r is None:
            return None
        decisions = self.store.latest_decisions()
        return {**r, "provenance": {"run_id": self.current_run_id, "dataset_hash": self.engine.dataset_hash,
                                    "engine_hash": self.engine.engine_hash, "review_source": r["review_source"],
                                    "synthetic_demo_data": self.engine.is_demo_dataset},
                "human_decisions": [decisions[b["block_id"]] for b in r["compliance_blocks"] if b["block_id"] in decisions]
                + [decisions[b] for b in r.get("overturned_blocks") or [] if b in decisions]}

    # -------------------------------------------------------------- simulation
    def simulate(self, case_id: str, budget_usd: float | None, secondary_limit_pct: float | None,
                 exclude: list[tuple[str, str]]) -> dict:
        base = self.results()[case_id]
        known = {(p["ad"], p["scope"]) for p in base["evidence"]["pairs_eligible"]}
        bad = [list(p) for p in exclude if tuple(p) not in known]
        if bad:
            raise InputError(f"not an eligible pair of {case_id}: {bad}")
        limit = self.engine.request(case_id).secondary_limit_pct
        # A what-if may tighten the client's guardrail, never loosen it.
        if secondary_limit_pct is not None and limit is not None and secondary_limit_pct > float(limit):
            raise InputError(f"the guardrail limit can only be tightened: the brief allows at most {float(limit):g}%")
        scen = self.engine.analyze(case_id, budget_usd=budget_usd, secondary_limit_pct=secondary_limit_pct,
                                   exclude=set(map(tuple, exclude)) or None, overturned=self.overturned())
        return {"case_id": case_id, "overrides": scen["overrides"], "guardrail_limit_pct": limit,
                "baseline": _plan_view(base), "scenario": _plan_view(scen),
                "changed": _plan_view(base)["allocations"] != _plan_view(scen)["allocations"],
                "baseline_detail": _plan_detail(base), "scenario_detail": _plan_detail(scen),
                "scenario_rationale": scen["output"]["rationale"],
                "validation": scen["validation"],
                "note": "What-if plan from the same engine. Projections are estimates; nothing is booked."}

    def save_scenario(self, case_id: str, name: str, budget_usd: float | None, secondary_limit_pct: float | None,
                      exclude: list[tuple[str, str]], author: str) -> dict:
        """The plan is recomputed here from the inputs; a client never supplies the stored result."""
        result = self.simulate(case_id, budget_usd, secondary_limit_pct, exclude)
        inputs = {"budget_usd": budget_usd, "secondary_limit_pct": secondary_limit_pct,
                  "exclude_pairs": [list(p) for p in exclude]}
        return self.store.add_scenario(case_id, name, inputs, result, author)

    def case_report(self, case_id: str) -> dict | None:
        """Sanitized decision report: the auditable record of one request, without internal engine fields."""
        r = self.results().get(case_id)
        if r is None:
            return None
        return {"report": "CampaignIQ decision report", "case_id": case_id, "campaign_id": r["campaign_id"],
                "question": r["question"], "as_of": r["as_of"], "decision_deadline": r["decision_deadline"],
                "objective": r["objective"], "secondary_rule": r["secondary_rule"], "budget_usd": r["budget_usd"],
                "allocations": r["output"]["allocations"],
                "unallocated_budget_usd": r["output"]["unallocated_budget_usd"],
                "rationale": r["output"]["rationale"], "evidence_refs": r["output"]["evidence_refs"],
                "comparisons": r["output"]["comparisons"], "creative_recommendations": r["output"]["creative_recommendations"],
                "uncertainty": r["uncertainty"], "allocation_trace": r["allocation_trace"], "tool_calls": r["tool_calls"],
                "compliance": [{k: b[k] for k in ("block_id", "requirement_source", "requirement_quote",
                                                  "requirement_status", "violation_state", "routing", "blocks_funding",
                                                  "rejection_reason")}
                               for b in self.compliance()["blocks"] if b["case_id"] == case_id],
                "validation": r["validation"], "review_source": r["review_source"],
                "provenance": {"run_id": self.current_run_id, "dataset_hash": self.engine.dataset_hash,
                               "engine_hash": self.engine.engine_hash,
                               "synthetic_demo_data": self.engine.is_demo_dataset}}

    # ----------------------------------------------------------------- reviews
    def decide(self, bid: str, decision: str, note: str, reviewer: str) -> dict:
        comp = self.compliance()
        block = next((b for b in comp["blocks"] if b["block_id"] == bid), None)
        if block is None:
            raise KeyError(bid)
        if not block["accepted"] and not block["human_decision"]:
            raise InputError("only blocks the engine accepted can be reviewed; rejected blocks failed an integrity check")
        before = self.results()[block["case_id"]]
        self.store.add_review(bid, decision, note, reviewer)
        self.ensure_current_run(trigger=f"review decision on {bid}")
        after = self.results()[block["case_id"]]
        return {"block_id": bid, "decision": decision, "run_id": self.current_run_id,
                "plan_before": _plan_view(before), "plan_after": _plan_view(after)}


# ---------------------------------------------------------------------- helpers
def _plan_view(r: dict) -> dict:
    return {"allocations": sorted(([a["ad_variant_id"], a["scope"]["scope_id"], a["allocation_usd"]]
                                   for a in r["output"]["allocations"]), key=lambda x: (x[0], x[1])),
            "unallocated_budget_usd": _money(r["output"]["unallocated_budget_usd"]), "budget_usd": r["budget_usd"]}


_BOUND = re.compile(r"^(ad_\d+)@(scope_\d+): (.*)$")


def _plan_detail(r: dict) -> dict:
    """Per-pair view of one plan: amount, projected outcomes and the constraint that stopped it (from the engine's trace)."""
    proj = {(f["ad_variant_id"], f["scope_id"]): f for f in r["uncertainty"].get("funded") or []}
    steps = {}
    for line in r["allocation_trace"]:
        m = _BOUND.match(line)
        if m:
            steps[(m.group(1), m.group(2))] = m.group(3)
    caps = {s["id"]: s.get("scope_cap_usd") for s in r["evidence"]["scopes"] or []}
    limits = {(a["ad"], a["scope"]): a.get("max_spend_usd") for a in r["evidence"]["ad_limits"] or []}
    alloc = {(a["ad_variant_id"], a["scope"]["scope_id"]): a["allocation_usd"] for a in r["output"]["allocations"]}
    pairs = []
    for p in r["evidence"]["pairs_eligible"]:
        key = (p["ad"], p["scope"])
        step = steps.get(key, "")
        bound = re.search(r"bound by (\w+)", step)
        f = proj.get(key) or {}
        pairs.append({"ad": p["ad"], "scope": p["scope"], "allocation_usd": alloc.get(key, 0),
                      "fundable": bool(p.get("fundable")), "cost_per_outcome": (p.get("primary") or {}).get("cost_per_outcome"),
                      "secondary_pct": p.get("secondary_pct"), "meets_limit": p.get("meets_limit"),
                      "scope_cap_usd": caps.get(p["scope"]), "ad_limit_usd": limits.get(key),
                      "binding": bound.group(1) if bound else None, "step": step,
                      "projected": f.get("projected_outcomes"), "cost_per_outcome_95": f.get("cost_per_outcome_95")})
    return {"pairs": pairs, "projected_total": r["uncertainty"].get("projected_outcomes_total"),
            "ranking": r["uncertainty"].get("ranking"), "assumption": r["uncertainty"].get("assumption"),
            "booking_mode": r["booking_mode"], "held_note": [n for n in r["assembler_notes"] if "hold" in n.lower()]}


def campaign_status(rows: list[dict], latest: dict) -> str:
    """A pending compliance review on any request needs action, so it wins; otherwise the status describes the
    latest request, the same one the list's amounts show."""
    if any(x["needs_review"] for x in rows):
        return "review"
    if latest["validation"] != "passed":
        return "repaired"
    if not latest["allocations"]:
        return "unfunded"
    if latest["unallocated_usd"] > 0:
        return "held_back"
    return "allocated"


def attention_reasons(c: dict) -> list[str]:
    out = []
    if c["needs_review"]:
        out.append(f"{c['needs_review']} request{'s' if c['needs_review'] > 1 else ''} waiting for compliance review")
    lt = c["latest"]
    if not lt["allocations"]:
        out.append(f"latest request ({lt['case_id']}) funds nothing")
    elif lt["budget_usd"] and lt["unallocated_usd"] / lt["budget_usd"] >= 0.25:
        out.append(f"latest request holds back {lt['unallocated_usd'] / lt['budget_usd']:.0%} of its budget")
    if c["status"] == "repaired":
        out.append("a model review was rejected and the plan rebuilt from code")
    return out


def _block_view(r: dict, b: dict, decision: dict | None) -> dict:
    v = b.get("violation") or {}
    accepted = bool(b.get("accepted"))
    state = v.get("state", "UNCERTAIN")
    if decision:
        routing = "human_decided"
    elif not accepted:
        routing = "rejected_automatically"
    elif state == "UNCERTAIN":
        routing = "human_review"
    else:
        routing = "verified_automatically"
    return {"block_id": b["block_id"], "case_id": r["case_id"], "campaign_id": r["campaign_id"],
            "ad_variant_id": b.get("ad_variant_id"), "scope_id": b.get("scope_id"),
            "requirement_source": b.get("requirement_source"), "requirement_quote": b.get("requirement_quote"),
            "requirement_status": b.get("requirement_status"), "requirement_id": b.get("requirement_id"),
            "requirement_text": b.get("requirement_text"), "conflict": b.get("conflict"),
            "violation_state": state, "violation_problems": v.get("problems", []), "checked": v.get("checked", []),
            "record_support": v.get("record_support"), "accepted": accepted,
            "quote_accepted": b.get("requirement_status") in ("verbatim", "paraphrased"),
            "blocks_funding": accepted and not (decision and decision["decision"] == "overturn"),
            "rejection_reason": b.get("ignored_because"),
            "routing": routing, "human_decision": decision, "review_source": r["review_source"]}


def case_row(r: dict) -> dict:
    al = r["output"]["allocations"]
    blocks = r["compliance_blocks"]
    return {"case_id": r["case_id"], "campaign_id": r["campaign_id"], "objective": r["objective"],
            "as_of": r["as_of"], "budget_usd": r["budget_usd"],
            "allocated_usd": _money(sum(a["allocation_usd"] for a in al)),
            "unallocated_usd": _money(r["output"]["unallocated_budget_usd"]),
            "allocations": [{"ad": a["ad_variant_id"], "scope": a["scope"]["scope_id"], "usd": a["allocation_usd"]}
                            for a in al],
            "booking_mode": r["booking_mode"], "validation": r["validation"]["status"],
            "tests": [t["statistics"]["verdict"] for t in r["evidence"]["completed_ab_tests"] or [] if t.get("statistics")],
            "compliance_blocks": len(blocks),
            "needs_review": any(b.get("accepted") and (b.get("violation") or {}).get("state") == "UNCERTAIN"
                                for b in blocks),
            "question": r["question"]}


def summarize(results: dict[str, dict]) -> dict:
    rows = [case_row(r) for r in results.values()]
    verdicts: Counter = Counter()
    for r in results.values():
        for t in r["evidence"]["completed_ab_tests"] or []:
            if t.get("statistics"):
                verdicts[t["statistics"]["verdict"]] += 1
    states = Counter((b.get("violation") or {}).get("state", "UNCERTAIN") for r in results.values()
                     for b in r["compliance_blocks"])
    budget = sum(x["budget_usd"] for x in rows)
    allocated = sum(x["allocated_usd"] for x in rows)
    return {"cases": len(rows), "budget_usd": _money(budget), "allocated_usd": _money(allocated),
            "unallocated_usd": _money(budget - allocated),
            "allocated_share": round(allocated / budget, 4) if budget else None,
            "funded_pairs": sum(len(x["allocations"]) for x in rows),
            "unfunded_cases": sum(1 for x in rows if not x["allocations"]),
            "test_verdicts": dict(verdicts), "compliance_states": dict(states),
            "needs_review": sum(1 for x in rows if x["needs_review"]),
            "validation": dict(Counter(x["validation"] for x in rows)),
            "booking_modes": dict(Counter(x["booking_mode"] for x in rows))}

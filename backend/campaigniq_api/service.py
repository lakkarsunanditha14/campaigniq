"""Application logic: runs, read models for the pages, what-if simulation and the human review queue.

Read models only reorganise engine results; nothing here recomputes a metric, statistic or allocation.
"""
from __future__ import annotations

import hashlib
import json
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
            out.append({"campaign_id": cid, "brand": brand, "title": title, "objective": rs[0]["objective"],
                        "success_event": rs[0]["success_event"], "secondary_rule": rs[0]["secondary_rule"],
                        "cases": len(rs), "ads": sum(1 for a in ads if a["ad_source"] == "campaign"),
                        "peer_ads": sum(1 for a in ads if a["ad_source"] == "peer"), **{k: s[k] for k in (
                            "budget_usd", "allocated_usd", "unallocated_usd", "funded_pairs", "test_verdicts",
                            "compliance_states")}})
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
                            "held_fixed_note": t.get("held_fixed_note"), "arms": t["arms"], "statistics": st})
        return out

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
            raise ValueError(f"not an eligible pair of {case_id}: {bad}")
        scen = self.engine.analyze(case_id, budget_usd=budget_usd, secondary_limit_pct=secondary_limit_pct,
                                   exclude=set(map(tuple, exclude)) or None, overturned=self.overturned())
        return {"case_id": case_id, "overrides": scen["overrides"],
                "baseline": _plan_view(base), "scenario": _plan_view(scen),
                "changed": _plan_view(base)["allocations"] != _plan_view(scen)["allocations"],
                "scenario_rationale": scen["output"]["rationale"],
                "validation": scen["validation"], "note": "What-if plan from the same engine; nothing is saved or booked."}

    # ----------------------------------------------------------------- reviews
    def decide(self, bid: str, decision: str, note: str, reviewer: str) -> dict:
        comp = self.compliance()
        block = next((b for b in comp["blocks"] if b["block_id"] == bid), None)
        if block is None:
            raise KeyError(bid)
        if not block["accepted"] and not block["human_decision"]:
            raise ValueError("only blocks the engine accepted can be reviewed; rejected blocks failed an integrity check")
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

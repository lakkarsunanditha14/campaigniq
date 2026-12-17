"""Tests for the dashboard endpoints: overview aggregation, filters, case detail, scenarios, search, history, media."""
from __future__ import annotations

import json

from fastapi.testclient import TestClient


def cases(client):
    return client.get("/api/cases?limit=100").json()["items"]


# --------------------------------------------------------------- overview
def test_latest_budget_counts_each_campaign_once(client):
    o = client.get("/api/overview").json()
    cs = cases(client)
    latest = {}
    for c in cs:
        if c["campaign_id"] not in latest or c["as_of"] >= latest[c["campaign_id"]]["as_of"]:
            latest[c["campaign_id"]] = c
    lr = o["latest_requests"]
    assert len(latest) == o["unique_campaigns"] == 3
    assert lr["budget_usd"] == round(sum(c["budget_usd"] for c in latest.values()), 2)
    assert lr["allocated_usd"] + lr["unallocated_usd"] == lr["budget_usd"]
    ar = o["all_requests"]
    assert ar["budget_usd"] == round(sum(c["budget_usd"] for c in cs), 2)
    assert ar["allocated_usd"] == round(sum(c["allocated_usd"] for c in cs), 2)
    assert o["decision_requests"] == len(cs) == 24


def test_overview_counts_match_the_detail_endpoints(client):
    o = client.get("/api/overview").json()
    comp = client.get("/api/compliance").json()
    assert o["compliance"]["blocks"] == len(comp["blocks"])
    assert o["compliance"]["blocking_funding"] == sum(b["blocks_funding"] for b in comp["blocks"])
    assert o["compliance"]["awaiting_review"] == len(comp["queue"])
    exp = client.get("/api/experiments?limit=100").json()
    assert sum(o["experiments"]["verdicts"].values()) == exp["total"] == 12
    assert o["synthetic_demo_data"] is True and o["mode"] == "demo"


# ---------------------------------------------------------- campaigns list
def test_campaign_filters_and_sorting(client):
    all_ = client.get("/api/campaigns").json()["items"]
    assert len(all_) == 3 and all({"status", "latest_case_id", "markets", "placements"} <= set(c) for c in all_)
    review = client.get("/api/campaigns?status=review").json()["items"]
    assert [c["campaign_id"] for c in review] == [c["campaign_id"] for c in all_ if c["status"] == "review"]
    q = client.get("/api/campaigns?q=larkspur").json()["items"]
    assert len(q) == 1 and q[0]["brand"] == "Larkspur Coffee"
    by_brand = client.get("/api/campaigns?sort=brand&order=desc").json()["items"]
    assert [c["brand"] for c in by_brand] == sorted((c["brand"] for c in all_), reverse=True)
    assert client.get("/api/campaigns?sort=__class__").status_code == 422
    assert client.get("/api/campaigns?decided_from=not-a-date").status_code == 422


def test_case_filters_by_date_and_text(client):
    cs = cases(client)
    day = sorted(c["as_of"] for c in cs)[len(cs) // 2]
    later = client.get(f"/api/cases?limit=100&decided_from={day}").json()["items"]
    assert later and all(c["as_of"] >= day for c in later)
    assert len(later) == sum(c["as_of"] >= day for c in cs)
    assert client.get("/api/cases?q=%27%20OR%201%3D1--").json()["items"] == []


# ------------------------------------------------------------ case detail
def test_case_detail_is_consistent_with_the_evidence(client):
    d = client.get("/api/cases/case_02").json()
    ev = client.get("/api/evidence/case_02").json()
    assert d["case_id"] == "case_02"
    assert sum(a["allocation_usd"] for a in ev["output"]["allocations"]) + float(ev["output"]["unallocated_budget_usd"]) == ev["budget_usd"]
    assert {p["ad"] for p in d["pairs_eligible"]} <= {a["ad"] for a in d["ads"]}
    assert d["allocations"] == client.get("/api/cases?limit=100").json()["items"][1]["allocations"]
    assert client.get("/api/cases/case_999").status_code == 404
    assert client.get("/api/cases/..%2Fsecret").status_code in (404, 422)


# --------------------------------------------------------------- simulate
def test_guardrail_can_only_be_tightened(client):
    r = client.post("/api/simulate", json={"case_id": "case_01", "secondary_limit_pct": 50})
    assert r.status_code == 422 and "tightened" in r.text
    ok = client.post("/api/simulate", json={"case_id": "case_01", "secondary_limit_pct": 5.5}).json()
    assert ok["guardrail_limit_pct"] == 10
    for p in ok["scenario_detail"]["pairs"]:
        if p["allocation_usd"] > 0:
            assert p["secondary_pct"] is not None and p["secondary_pct"] <= 5.5


def test_simulation_detail_reconciles_with_the_plan(client):
    r = client.post("/api/simulate", json={"case_id": "case_02", "budget_usd": 300}).json()
    for side, plan in (("baseline_detail", "baseline"), ("scenario_detail", "scenario")):
        detail = {(p["ad"], p["scope"]): p["allocation_usd"] for p in r[side]["pairs"] if p["allocation_usd"]}
        assert detail == {(a[0], a[1]): a[2] for a in r[plan]["allocations"]}, side


def test_frontend_input_cannot_fund_a_blocked_or_ineligible_pair(client):
    ev = client.get("/api/evidence/case_19").json()
    blocked = [(b["ad_variant_id"], b["scope_id"]) for b in ev["compliance_blocks"] if b.get("accepted")]
    r = client.post("/api/simulate", json={"case_id": "case_19", "budget_usd": 100000}).json()
    funded = {(a[0], a[1]) for a in r["scenario"]["allocations"]}
    assert blocked and not funded & set(blocked)
    r2 = client.post("/api/simulate", json={"case_id": "case_19", "budget_usd": 1, "unknown": "x"})
    assert r2.status_code == 422  # unknown fields are refused, not ignored


# -------------------------------------------------------------- scenarios
def test_scenarios_are_recomputed_by_the_server_and_listed(client):
    body = {"case_id": "case_03", "budget_usd": 90, "name": "Ninety dollars"}
    r = client.post("/api/scenarios", json=body)
    assert r.status_code == 201
    s = r.json()
    direct = client.post("/api/simulate", json={"case_id": "case_03", "budget_usd": 90}).json()
    assert s["result"]["scenario"] == direct["scenario"]
    listed = client.get("/api/scenarios?case_id=case_03").json()["items"]
    assert listed[0]["id"] == s["id"] and listed[0]["name"] == "Ninety dollars"
    assert client.post("/api/scenarios", json={**body, "name": ""}).status_code == 422
    assert client.post("/api/scenarios", json={**body, "name": "x" * 500}).status_code == 422
    assert client.get("/api/scenarios?case_id=bad").status_code == 422


def test_scenario_save_needs_review_permission():
    from fastapi import HTTPException
    from starlette.requests import Request

    import pytest

    from campaigniq_api.main import review_permission
    req = Request({"type": "http", "client": ("198.51.100.4", 5000), "headers": []})
    with pytest.raises(HTTPException):
        review_permission(req, None)


# ----------------------------------------------------------------- search
def test_search_is_bounded_and_typed(client):
    r = client.get("/api/search?q=case").json()
    assert all(len(v) <= 8 for v in r.values() if isinstance(v, list))
    lark = client.get("/api/search?q=lark").json()
    assert any(c["label"] == "Larkspur Coffee" for c in lark["campaigns"])
    assert all(set(x) == {"id", "label", "detail"} for v in lark.values() if isinstance(v, list) for x in v)
    assert client.get("/api/search?q=" + "a" * 200).status_code == 422


# ---------------------------------------------------- experiments, proposals
def test_experiments_include_engine_thresholds_and_proposals(client):
    e = client.get("/api/experiments?limit=100").json()
    assert e["thresholds"] == {"alpha": 0.05, "min_outcomes_per_arm": 10, "min_secondary_denominator": 30, "power": 0.8}
    assert isinstance(e["proposed"], list)
    assert isinstance(client.get("/api/compliance").json()["recommendations"], list)


# ---------------------------------------------------------------- history
def test_historical_metrics_are_read_from_files_and_labelled(client):
    h = client.get("/api/usage").json()["historical"]
    if h["sources"]:
        assert "not the official" in h["evaluator"]["note"]
        ledger = [s for s in h["sources"] if s["name"] == "usage_ledger"]
        if ledger and h["usage"]:
            from campaigniq_api.config import CONFIG
            entries = json.loads((CONFIG.history_dir / "evaluation" / "usage_ledger.json").read_text(encoding="utf-8"))
            assert sum(u["calls"] for u in h["usage"]) == len(entries["calls"])
    assert client.get("/api/usage").json()["model_calls"] == 0  # this server made none


def test_history_is_reported_unavailable_when_not_configured(client, monkeypatch):
    from campaigniq_api import main
    from campaigniq_api.config import CONFIG
    import dataclasses
    monkeypatch.setattr(main, "CONFIG", dataclasses.replace(CONFIG, history_dir=None))
    assert client.get("/api/health").json()["history_available"] is False
    h = client.get("/api/usage").json()["historical"]
    assert h["sources"] == [] and "not included" in h["scope"]


def test_the_vendored_engine_matches_its_manifest():
    import subprocess
    import sys
    from campaigniq_api.config import PROJECT_ROOT
    r = subprocess.run([sys.executable, str(PROJECT_ROOT / "scripts" / "sync_engine.py"), "--check"],
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stdout + r.stderr


def test_history_handles_a_missing_engine_folder(tmp_path):
    from campaigniq_api.history import historical
    h = historical(tmp_path, tmp_path)
    assert h["sources"] == [] and h["missing"]


# -------------------------------------------------------------------- reports
def test_case_report_is_sanitized_json(client):
    r = client.get("/api/reports/case_05")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    rep = r.json()
    assert rep["case_id"] == "case_05" and {"allocations", "unallocated_budget_usd", "provenance"} <= set(rep)
    ev = client.get("/api/evidence/case_05").json()
    assert rep["unallocated_budget_usd"] == ev["output"]["unallocated_budget_usd"]
    text = r.text.lower()
    assert "gemini_api_key" not in text and "c:\\\\users" not in text and "/home/" not in text
    assert client.get("/api/reports/case_05?format=csv").status_code == 422


# ---------------------------------------------------------------------- media
def test_media_is_off_by_default_and_paths_are_not_client_controlled(client):
    info = client.get("/api/media/ad_01").json()
    assert info["serving"] is False and all(set(f) == {"index", "type"} for f in info["files"])
    assert client.get("/api/media/ad_01/0").status_code == 403
    assert client.get("/api/media/..%2F..%2Fsecret/0").status_code in (404, 422)
    assert client.get("/api/media/ad_01/99").status_code in (403, 422)


def test_media_serving_stays_inside_the_dataset(client):
    from campaigniq_api import main
    object.__setattr__(main.CONFIG, "serve_media", True)
    try:
        info = client.get("/api/media/ad_01").json()
        for f in info["files"]:
            r = client.get(f"/api/media/ad_01/{f['index']}")
            assert r.status_code in (200, 404)
            if r.status_code == 200:
                assert r.headers["content-type"].split(";")[0] in ("image/jpeg", "image/png", "image/webp", "video/mp4")
        assert client.get("/api/media/ad_9999/0").status_code == 404
    finally:
        object.__setattr__(main.CONFIG, "serve_media", False)


def test_spa_routes_are_not_shadowed_by_the_api(client: TestClient):
    assert client.get("/api/nope").status_code == 404


def test_sample_planner_uses_the_engine_formula(client):
    from campaigniq_api.main import S
    items = client.get("/api/experiments?limit=100").json()["items"]
    analyzed = [e for e in items if e["statistics"].get("primary", {}).get("outcomes_per_arm_for_20pct")]
    assert analyzed
    for e in analyzed:
        plan = e["plan"]
        row = next(r for r in plan["rows"] if r["label"] == "20% change")
        # identical to the figure the engine itself reports for a 20% change
        assert row["outcomes_per_arm"] == e["statistics"]["primary"]["outcomes_per_arm_for_20pct"]
        for a, arm in zip(row["arms"], e["arms"]):
            assert a["have"] == arm["outcomes"] and a["extra"] == max(0, row["outcomes_per_arm"] - arm["outcomes"])
        assert row["extra_outcomes"] == sum(a["extra"] for a in row["arms"])
        smaller = [r["outcomes_per_arm"] for r in plan["rows"] if r["kind"] == "target"]
        assert smaller == sorted(smaller, reverse=True)  # bigger effects need fewer outcomes
    assert S.engine.outcomes_per_arm(1.0) is None and S.engine.outcomes_per_arm(0) is None
    pending = [e for e in items if e["statistics"]["verdict"] == "PENDING"]
    assert all(e["plan"] is None for e in pending)

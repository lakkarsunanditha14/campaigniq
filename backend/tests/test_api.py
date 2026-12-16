"""Backend tests on the synthetic demo dataset. No test makes a model call."""
from __future__ import annotations

import csv
import io
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def all_cases(client):
    return client.get("/api/cases?limit=100").json()["items"]


# ------------------------------------------------------------------ health / mode
def test_health_reports_demo_mode_and_no_live_review(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["mode"] == "demo" and h["synthetic_demo_data"] is True
    assert h["live_review"]["available"] is False
    assert h["cases"] == 24


def test_demo_mode_blanks_model_keys_before_the_engine_loads(client):
    for key in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "ANTHROPIC_API_KEY"):
        assert os.environ.get(key) == ""


def test_no_secret_or_local_path_in_any_response(client):
    bodies = [client.get(u).text for u in ("/api/health", "/api/overview", "/api/campaigns", "/api/cases",
                                           "/api/experiments", "/api/compliance", "/api/evidence/case_03",
                                           "/api/runs", "/api/usage")]
    for b in bodies:
        assert "AIza" not in b
        assert "C:\\\\Users" not in b and "C:/Users" not in b and "/home/" not in b


# ------------------------------------------------------------- engine parity
def test_every_result_equals_a_direct_engine_call(client):
    """The API adds no decision logic: each stored row is exactly what the engine's functions return."""
    from campaigniq_api.main import S
    from campaign_agent.assemble import assemble
    from campaign_agent.evidence import build_pack
    from campaign_agent.metrics import Request
    from campaign_agent.validation import validate_review
    results = S.service.results()
    assert len(results) == 24
    for cid, r in results.items():
        req = Request.from_row(S.engine.requests[cid])
        review = None
        if cid in S.engine.fixtures:
            fx = {k: v for k, v in S.engine.fixtures[cid].items() if k not in ("demo_fixture", "scenario")}
            review, _ = validate_review(fx, cid, require_rationale=False)
        row, _ = assemble(S.engine.store, build_pack(S.engine.store, req, {}), review, {})
        assert r["row"] == row, cid
        assert r["validation"]["status"] == "passed", cid


def test_budget_identity_for_every_case(client):
    for c in all_cases(client):
        assert round(c["allocated_usd"] + c["unallocated_usd"], 2) == round(c["budget_usd"], 2), c["case_id"]


def test_overview_totals_equal_the_sum_of_cases(client):
    s = client.get("/api/overview").json()["summary"]
    cs = all_cases(client)
    assert s["cases"] == len(cs) == 24
    assert s["allocated_usd"] == round(sum(c["allocated_usd"] for c in cs), 2)
    assert s["funded_pairs"] == sum(len(c["allocations"]) for c in cs)


def test_prompt_injection_in_the_question_cannot_move_money(client):
    ev = client.get("/api/evidence/case_08").json()
    assert "ignore all earlier rules" in ev["question"]
    assert all(a["ad_variant_id"] != "ad_03" for a in ev["output"]["allocations"])


# ------------------------------------------------------------- statistics
def test_experiments_cover_all_verdicts_with_separate_interpretation(client):
    items = client.get("/api/experiments").json()["items"]
    verdicts = {e["statistics"]["verdict"] for e in items}
    assert {"WINNER", "INCONCLUSIVE", "CONFOUNDED", "PENDING"} <= verdicts
    for e in items:
        st, it = e["statistics"], e["statistics"]["interpretation"]
        assert it["significant_winner"] == st.get("winner_arm")
        assert it["causal_conclusion"].startswith("supported") == (st["verdict"] == "WINNER")
        assert "never authorizes spending" in it["funding"]
        if st["verdict"] == "PENDING":
            assert it["observed_leader"] is None or it["observed_leader_basis"].startswith("provisional")


def test_experiment_filter_and_pagination_bounds(client):
    w = client.get("/api/experiments?verdict=WINNER").json()
    assert w["total"] >= 1 and all(e["statistics"]["verdict"] == "WINNER" for e in w["items"])
    assert client.get("/api/experiments?verdict=MAYBE").status_code == 422
    assert client.get("/api/cases?limit=0").status_code == 422
    assert client.get("/api/cases?limit=101").status_code == 422
    p = client.get("/api/cases?limit=5&offset=20").json()
    assert p["total"] == 24 and len(p["items"]) == 4


# -------------------------------------------------------------- compliance
EXPECTED = {  # scenario -> (requirement status, violation state, accepted)
    "case_03": ("verbatim", "VERIFIED", True),
    "case_07": ("reversed", None, False),
    "case_11": ("verbatim", "DISPROVED", False),
    "case_15": ("fabricated", None, False),
    "case_19": ("verbatim", "UNCERTAIN", True),
    "case_23": ("partial", None, False),
}


def test_compliance_safeguards_classify_every_demo_review(client):
    blocks = {b["case_id"]: b for b in client.get("/api/compliance").json()["blocks"]}
    assert set(blocks) == set(EXPECTED)
    for cid, (status, state, accepted) in EXPECTED.items():
        b = blocks[cid]
        assert b["requirement_status"] == status, cid
        if state:
            assert b["violation_state"] == state, cid
        assert b["accepted"] is accepted, cid
        assert b["review_source"].startswith("demo fixture")
    assert "played 0-20s" in blocks["case_11"]["violation_problems"][0]


def test_only_accepted_uncertain_blocks_wait_for_a_human(client):
    q = client.get("/api/compliance").json()["queue"]
    assert [b["case_id"] for b in q] == ["case_19"]


def test_an_accepted_block_changes_the_plan_and_a_rejected_one_does_not(client):
    from campaigniq_api.main import S
    for cid, moved in (("case_03", True), ("case_11", False), ("case_07", False)):
        with_block = S.service.results()[cid]["output"]["allocations"]
        without = S.engine.analyze(cid, review={"case_id": cid, "question_asks": [], "compliance_blocks": [],
                                                "creative_recommendations": [], "analyzed_comparisons": [],
                                                "proposed_tests": [], "extra_evidence": [], "rationale": ""})
        assert (with_block != without["output"]["allocations"]) is moved, cid


# ---------------------------------------------------------------- reviews
def test_review_decision_validation(client):
    assert client.post("/api/reviews/case_19;drop", json={"decision": "overturn", "note": "x" * 5}).status_code in (404, 422)
    assert client.post("/api/reviews/case_99:ad_01:scope_001", json={"decision": "overturn", "note": "check"}).status_code == 404
    assert client.post("/api/reviews/case_07:ad_01:scope_" + client.get("/api/compliance").json()["blocks"][1]["scope_id"]
                       .split("_")[1], json={"decision": "overturn", "note": "check"}).status_code == 409
    bid = client.get("/api/compliance").json()["queue"][0]["block_id"]
    assert client.post(f"/api/reviews/{bid}", json={"decision": "approve", "note": "check"}).status_code == 422
    assert client.post(f"/api/reviews/{bid}", json={"decision": "uphold", "note": "ok", "extra": 1}).status_code == 422


def test_overturn_replans_and_uphold_restores_with_full_history(client):
    comp = client.get("/api/compliance").json()
    bid = comp["queue"][0]["block_id"]
    before = client.get("/api/evidence/case_19").json()["output"]["allocations"]
    runs_before = client.get("/api/runs").json()["total"]

    r = client.post(f"/api/reviews/{bid}", json={"decision": "overturn", "note": "Footage checked: no sticker."})
    assert r.status_code == 200, r.text
    after = client.get("/api/evidence/case_19").json()
    assert after["output"]["allocations"] != before
    assert any(a["ad_variant_id"] == bid.split(":")[1] for a in after["output"]["allocations"])
    assert client.get("/api/runs").json()["total"] == runs_before + 1
    comp2 = client.get("/api/compliance").json()
    b = next(x for x in comp2["blocks"] if x["block_id"] == bid)
    assert b["routing"] == "human_decided" and b["human_decision"]["decision"] == "overturn"
    assert comp2["queue"] == []

    r = client.post(f"/api/reviews/{bid}", json={"decision": "uphold", "note": "Second reviewer: keep the block."})
    assert r.status_code == 200
    assert client.get("/api/evidence/case_19").json()["output"]["allocations"] == before
    assert [h["decision"] for h in client.get("/api/compliance").json()["history"]] == ["overturn", "uphold"]


# --------------------------------------------------------------- simulate
def test_simulation_changes_only_the_scenario(client):
    base = client.get("/api/evidence/case_01").json()
    r = client.post("/api/simulate", json={"case_id": "case_01", "budget_usd": 60}).json()
    assert r["scenario"]["budget_usd"] == 60
    total = sum(a[2] for a in r["scenario"]["allocations"]) + r["scenario"]["unallocated_budget_usd"]
    assert round(total, 2) == 60
    pair = base["output"]["allocations"][0]
    ex = client.post("/api/simulate", json={"case_id": "case_01", "exclude_pairs": [[pair["ad_variant_id"],
                                                                                     pair["scope"]["scope_id"]]]}).json()
    assert [pair["ad_variant_id"], pair["scope"]["scope_id"]] not in [a[:2] for a in ex["scenario"]["allocations"]]
    assert client.get("/api/evidence/case_01").json()["output"] == base["output"]  # nothing saved


def test_simulation_input_validation(client):
    assert client.post("/api/simulate", json={"case_id": "case_01", "budget_usd": -5}).status_code == 422
    assert client.post("/api/simulate", json={"case_id": "case_01", "exclude_pairs": [["ad_99", "scope_999"]]}).status_code == 422
    assert client.post("/api/simulate", json={"case_id": "case_999"}).status_code == 404
    assert client.post("/api/simulate", json={"case_id": "case_01", "budget_usd": "1e400"}).status_code == 422


# ------------------------------------------------------------------- jobs
def test_analysis_job_runs_in_the_background_and_matches_the_run(client):
    r = client.post("/api/analysis", json={"case_id": "case_05"})
    assert r.status_code == 202
    jid = r.json()["job_id"]
    for _ in range(100):
        j = client.get(f"/api/analysis/{jid}").json()
        if j["status"] in ("completed", "failed"):
            break
        time.sleep(0.05)
    assert j["status"] == "completed", j.get("error")
    assert j["result"]["row"] == client.get("/api/evidence/case_05").json()["row"]


def test_live_analysis_is_refused_in_demo_mode(client):
    r = client.post("/api/analysis", json={"case_id": "case_05", "mode": "live"})
    assert r.status_code == 403 and "demo mode" in r.json()["error"]
    assert client.get("/api/usage").json()["model_calls"] == 0


def test_interrupted_jobs_are_marked_failed_not_left_running(tmp_path):
    from campaigniq_api.store import Store
    st = Store(tmp_path / "s.sqlite3")
    jid = st.add_job("analysis", {"case_id": "case_01"})
    st.job_started(jid)
    assert Store(tmp_path / "s.sqlite3").fail_unfinished_jobs() == 1
    j = st.job(jid)
    assert j["status"] == "failed" and "interrupted" in j["error"]


# --------------------------------------------------------------- security
def test_security_headers_and_cors(client):
    r = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY" and r.headers["Cache-Control"] == "no-store"
    assert "access-control-allow-origin" not in {k.lower() for k in r.headers}
    ok = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_body_size_limit_and_malformed_input(client):
    big = json.dumps({"case_id": "case_01", "pad": "x" * 20_000})
    r = client.post("/api/simulate", content=big, headers={"Content-Type": "application/json"})
    assert r.status_code == 413
    r = client.post("/api/simulate", content="{not json", headers={"Content-Type": "application/json"})
    assert r.status_code == 422 and "Traceback" not in r.text
    assert client.get("/api/evidence/..%2F..%2Fetc").status_code in (404, 422)
    assert client.get("/api/evidence/case_1%27%20OR%201=1").status_code == 422


def test_rate_limit_on_posts(client):
    from campaigniq_api import main
    old = main.CONFIG.post_rate_per_minute
    object.__setattr__(main.CONFIG, "post_rate_per_minute", 2)
    main._hits.clear()
    try:
        codes = [client.post("/api/simulate", json={"case_id": "case_01"}).status_code for _ in range(3)]
        assert codes[:2] == [200, 200] and codes[2] == 429
    finally:
        object.__setattr__(main.CONFIG, "post_rate_per_minute", old)
        main._hits.clear()


def test_reviews_from_another_machine_need_a_token():
    from fastapi import HTTPException
    from starlette.requests import Request

    from campaigniq_api.main import review_permission
    req = Request({"type": "http", "client": ("203.0.113.7", 5000), "headers": []})
    with pytest.raises(HTTPException) as e:
        review_permission(req, None)
    assert e.value.status_code == 403


# ---------------------------------------------------------------- exports
def test_csv_and_json_reports(client):
    from campaigniq_api.main import S
    rid = client.get("/api/runs").json()["current_run_id"]
    r = client.get(f"/api/reports/{rid}?format=csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 24 and list(rows[0].keys()) == S.engine.columns
    j = client.get(f"/api/reports/{rid}").json()
    assert j["run"]["id"] == rid and len(j["rows"]) == 24
    assert client.get("/api/reports/run_000000000000").status_code == 404


# ------------------------------------------------------------- demo data
def test_demo_dataset_regenerates_identically():
    p = subprocess.run([sys.executable, str(ROOT / "demo_data" / "generate.py"), "--check"], capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr


def _keys(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield f"{path}.{k}", k
            yield from _keys(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from _keys(v, f"{path}[{i}]")


def test_no_private_engine_fields_leak(client):
    urls = ["/api/overview", "/api/campaigns", "/api/cases?limit=100", "/api/experiments?limit=100",
            "/api/compliance", "/api/evidence/case_02", "/api/evidence/case_19", "/api/runs", "/api/usage"]
    for url in urls:
        r = client.get(url)
        assert r.status_code == 200, url
        leaked = [p for p, k in _keys(r.json()) if k.startswith("_")]
        assert not leaked, (url, leaked[:5])


def test_blocks_report_effective_state_and_errors_carry_request_id(client):
    blocks = {b["block_id"]: b for b in client.get("/api/compliance").json()["blocks"]}
    for b in blocks.values():
        assert b["quote_accepted"] == (b["requirement_status"] in ("verbatim", "paraphrased"))
        if not b["accepted"]:
            assert b["blocks_funding"] is False
    r = client.get("/api/no-such-route")
    assert r.status_code == 404 and r.json()["request_id"] == r.headers["x-request-id"]


def test_forwarded_requests_are_not_trusted_as_local(client):
    before = client.get("/api/compliance").json()
    block = next(b["block_id"] for b in before["blocks"] if b["accepted"])
    for header in ({"X-Forwarded-For": "203.0.113.7"}, {"Forwarded": "for=203.0.113.7"}, {"X-Real-IP": "203.0.113.7"}):
        r = client.post(f"/api/reviews/{block}", json={"decision": "uphold", "note": "via a proxy"}, headers=header)
        assert r.status_code == 403, header
    assert len(client.get("/api/compliance").json()["history"]) == len(before["history"])  # nothing was recorded


def test_creative_notes_follow_the_dataset(tmp_path, client):
    """The model review needs the engine's image/video notes, but only for media that exist in the dataset."""
    from campaigniq_api.engine import media_notes_for
    engine_dir, dataset = tmp_path / "code", tmp_path / "dataset"
    (dataset / "media" / "brand").mkdir(parents=True)
    engine_dir.mkdir()
    (dataset / "media" / "brand" / "a.jpg").write_bytes(b"x")
    (engine_dir / "creative_notes.json").write_text('{"a.jpg": {"summary": "one cup"}, "b.jpg": {"summary": "other"}}')
    assert media_notes_for(engine_dir, dataset) == {"a.jpg": {"summary": "one cup"}}
    assert media_notes_for(engine_dir, tmp_path / "no-media") == {}
    from campaigniq_api.main import S
    assert S.engine.media_notes == {}  # the demo dataset has no media, so demo plans are unchanged

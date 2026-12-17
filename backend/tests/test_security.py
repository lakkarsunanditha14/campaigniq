"""SEC-01 (live review quota under concurrency and restarts) and SEC-02 (no internal error text reaches a client).

Every model call is mocked: these tests never contact a model provider and need no key."""
from __future__ import annotations

import dataclasses
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import pytest

TOKEN = "test-admin-token"
SECRET_PATH = r"C:\Users\someone\private\engine\cache\response_7f3a.json"


@pytest.fixture
def live(client, monkeypatch):
    """Switch the running app to live mode with a mocked model; returns a function to set the limit and review."""
    import campaigniq_api.main as M

    def setup(limit=1, review=None, delay=0.3):
        monkeypatch.setattr(M, "CONFIG", dataclasses.replace(M.CONFIG, admin_token=TOKEN, max_live_cases_per_day=limit))
        monkeypatch.setattr(M.S.engine, "live_available", lambda: (True, "mocked"))

        def fake_review(case_id):
            time.sleep(delay)
            return {}, {"mock-model": {"calls": 1, "input_tokens": 10, "output_tokens": 5}}
        monkeypatch.setattr(M.S.engine, "live_review", review or fake_review)
        real = M.S.engine.analyze
        monkeypatch.setattr(M.S.engine, "analyze", lambda cid, **k: real(cid, **{x: v for x, v in k.items()
                                                                                if x not in ("review", "review_source")}))
        with M.S.store._lock, M.S.store._con:  # each test starts with an empty quota
            M.S.store._con.execute("DELETE FROM live_quota")
        return M
    return setup


def post_live(client, case="case_01", token=TOKEN):
    return client.post("/api/analysis", json={"case_id": case, "mode": "live"},
                       headers={"X-Admin-Token": token} if token else {})


def wait(client, jid, timeout=10.0):
    end = time.time() + timeout
    while time.time() < end:
        j = client.get(f"/api/analysis/{jid}").json()
        if j["status"] in ("completed", "failed"):
            return j
        time.sleep(0.05)
    raise AssertionError(f"job {jid} did not finish")


def today():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ------------------------------------------------------------------ SEC-01
def test_concurrent_live_requests_never_exceed_the_limit(client, live):
    live(limit=1)
    start = threading.Barrier(3)

    def fire(_):
        start.wait()
        return post_live(client)
    with ThreadPoolExecutor(3) as ex:
        res = list(ex.map(fire, range(3)))
    codes = sorted(r.status_code for r in res)
    assert codes == [202, 429, 429], codes
    assert "limit reached" in next(r for r in res if r.status_code == 429).json()["error"]
    wait(client, next(r for r in res if r.status_code == 202).json()["job_id"])


def test_queued_running_and_completed_jobs_all_hold_their_slot(client, live):
    M = live(limit=2, delay=0.5)
    first = post_live(client)
    assert first.status_code == 202
    assert M.S.store.live_slots_in_use(today()) == 1           # queued or running already counts
    assert post_live(client).status_code == 202
    assert post_live(client).status_code == 429                 # two in flight fill a limit of two
    wait(client, first.json()["job_id"])
    assert post_live(client).status_code == 429                 # a completed review keeps its slot


def test_a_failed_live_review_gives_its_slot_back(client, live):
    def broken(case_id):
        raise RuntimeError("provider unavailable")
    M = live(limit=1, review=broken)
    j = wait(client, post_live(client).json()["job_id"])
    assert j["status"] == "failed"
    assert M.S.store.live_slots_in_use(today()) == 0
    live(limit=1)                                               # the model works again: the slot is usable
    assert post_live(client).status_code == 202


def test_reservations_are_atomic_across_separate_connections(tmp_path):
    """Two Store objects on one database file stand in for two server processes."""
    from campaigniq_api.store import Store
    a, b = Store(tmp_path / "q.sqlite3"), Store(tmp_path / "q.sqlite3")
    start = threading.Barrier(8)

    def reserve(i):
        start.wait()
        return (a if i % 2 else b).reserve_live_job({"case_id": "case_01", "mode": "live"}, 3, "2026-12-17")[0]
    with ThreadPoolExecutor(8) as ex:
        got = [j for j in ex.map(reserve, range(8)) if j]
    assert len(got) == 3
    assert a.live_slots_in_use("2026-12-17") == 3


def test_restart_releases_queued_slots_and_keeps_running_ones(tmp_path):
    from campaigniq_api.store import Store
    s = Store(tmp_path / "r.sqlite3")
    queued, _ = s.reserve_live_job({"case_id": "case_01"}, 5, "2026-12-17")
    running, _ = s.reserve_live_job({"case_id": "case_02"}, 5, "2026-12-17")
    s.job_started(running)
    restarted = Store(tmp_path / "r.sqlite3")                   # a new process opens the same database
    assert restarted.fail_unfinished_jobs() == 2
    assert restarted.job(queued)["status"] == "failed" and restarted.job(running)["status"] == "failed"
    # the queued job never reached the model; the running one may have, so it stays counted
    assert restarted.live_slots_in_use("2026-12-17") == 1


def test_the_quota_is_per_utc_day(tmp_path):
    from campaigniq_api.store import Store
    s = Store(tmp_path / "d.sqlite3")
    assert s.reserve_live_job({}, 1, "2026-12-16")[0]
    assert s.reserve_live_job({}, 1, "2026-12-16")[0] is None
    assert s.reserve_live_job({}, 1, "2026-12-17")[0]


def test_live_requests_without_the_admin_token_are_refused_and_reserve_nothing(client, live):
    M = live(limit=5)
    assert post_live(client, token=None).status_code == 401
    assert post_live(client, token="wrong").status_code == 401
    assert M.S.store.live_slots_in_use(today()) == 0


def test_demo_mode_refuses_live_review(client):
    r = post_live(client)
    assert r.status_code == 403 and "demo mode" in r.json()["error"]


# ------------------------------------------------------------------ SEC-02
def test_worker_exception_text_never_reaches_the_client(client, live, caplog):
    def leaky(case_id):
        raise FileNotFoundError(f"[Errno 2] No such file or directory: '{SECRET_PATH}'")
    live(limit=5, review=leaky)
    with caplog.at_level(logging.ERROR, logger="campaigniq"):
        j = wait(client, post_live(client).json()["job_id"])
    assert j["status"] == "failed"
    body = client.get(f"/api/analysis/{j['id']}").text
    for leak in ("Users", "someone", "private", "FileNotFoundError", "Errno", ".json", "\\"):
        assert leak not in body, leak
    ref = j["error"].split("reference ")[1].split(")")[0]
    assert ref.startswith("err_")
    logged = "\n".join(r.getMessage() + (r.exc_text or "") for r in caplog.records)
    assert ref in logged and "response_7f3a.json" in logged        # the details stay in the server log


def test_unexpected_errors_in_requests_are_generic_with_a_request_id(client, monkeypatch):
    import campaigniq_api.main as M

    def broken(*a, **k):
        raise ValueError(f"engine table missing at {SECRET_PATH}")  # not an InputError: never echoed
    monkeypatch.setattr(M.S.service, "simulate", broken)
    r = _RawClient(client).post("/api/simulate", json={"case_id": "case_01", "budget_usd": 100})
    assert r.status_code == 500
    assert r.json()["error"] == "internal error" and r.json()["request_id"]
    assert "someone" not in r.text and "engine table" not in r.text


def test_user_input_errors_are_still_explained(client):
    r = client.post("/api/simulate", json={"case_id": "case_01", "exclude_pairs": [["ad_99999", "scope_99999"]]})
    assert r.status_code == 422 and "not an eligible pair" in r.json()["error"]


class _RawClient:
    """The shared TestClient re-raises server exceptions; this wrapper sees the response a real client gets."""

    def __init__(self, client):
        from fastapi.testclient import TestClient
        self.c = TestClient(client.app, raise_server_exceptions=False)

    def post(self, *a, **k):
        return self.c.post(*a, **k)


# ------------------------------------------------------------- public demo
@pytest.fixture
def read_only(client, monkeypatch):
    import campaigniq_api.main as M
    monkeypatch.setattr(M, "CONFIG", dataclasses.replace(M.CONFIG, read_only=True))
    return M


def test_read_only_demo_refuses_every_saving_action(client, read_only):
    assert client.get("/api/health").json()["read_only"] is True
    blocks = client.get("/api/compliance").json()["blocks"]
    bid = next(b["block_id"] for b in blocks if b["accepted"])
    for r in (client.post(f"/api/reviews/{bid}", json={"decision": "overturn", "note": "x" * 12}),
              client.post(f"/api/reviews/{bid}", json={"decision": "overturn", "note": "x" * 12},
                          headers={"X-Admin-Token": "anything"}),
              client.post("/api/scenarios", json={"case_id": "case_01", "name": "attempt", "budget_usd": 500}),
              post_live(client)):
        assert r.status_code == 403 and "read-only public demo" in r.json()["error"], r.text


def test_read_only_demo_still_allows_unsaved_simulations(client, read_only):
    before = client.get("/api/scenarios").json()["total"]
    r = client.post("/api/simulate", json={"case_id": "case_01", "budget_usd": 500})
    assert r.status_code == 200
    assert client.get("/api/scenarios").json()["total"] == before


def test_configuration_errors_name_the_variable(monkeypatch):
    from campaigniq_api.config import Config
    for env, value, needle in (("CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY", "lots", "whole number"),
                               ("CAMPAIGNIQ_POST_RATE_PER_MINUTE", "0", "between"),
                               ("CAMPAIGNIQ_READ_ONLY", "maybe", "1 or 0"),
                               ("CAMPAIGNIQ_CORS_ORIGINS", "*", "origins"),
                               ("CAMPAIGNIQ_CORS_ORIGINS", "https://x.org/path", "origins"),
                               ("CAMPAIGNIQ_STATIC_DIR", "no-such-folder", "index.html")):
        monkeypatch.setenv(env, value)
        with pytest.raises(ValueError, match=needle):
            Config()
        monkeypatch.delenv(env)
    monkeypatch.setenv("CAMPAIGNIQ_MODE", "live")
    monkeypatch.setenv("CAMPAIGNIQ_ADMIN_TOKEN", "short")
    with pytest.raises(ValueError, match="at least 16"):
        Config()
    monkeypatch.setenv("CAMPAIGNIQ_ADMIN_TOKEN", "x" * 20)
    monkeypatch.setenv("CAMPAIGNIQ_READ_ONLY", "1")
    with pytest.raises(ValueError, match="cannot be combined"):
        Config()


def test_relative_static_dir_does_not_depend_on_the_current_directory(monkeypatch, tmp_path):
    from campaigniq_api.config import PROJECT_ROOT, Config
    dist = PROJECT_ROOT / "frontend" / "dist"
    if not (dist / "index.html").is_file():
        pytest.skip("frontend not built")
    monkeypatch.setenv("CAMPAIGNIQ_STATIC_DIR", "frontend/dist")
    monkeypatch.chdir(tmp_path)                       # e.g. after `cd backend`
    assert Config().static_dir == dist.resolve()

"""SQLite persistence for runs, per-case results, background jobs, human review decisions, saved scenarios and
model usage.

The dataset itself is never written. All statements use parameters; nothing from a request is formatted into SQL.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, trigger TEXT NOT NULL, mode TEXT NOT NULL,
    dataset_hash TEXT NOT NULL, engine_hash TEXT NOT NULL, decisions_hash TEXT NOT NULL,
    status TEXT NOT NULL, seconds REAL, summary_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS results (
    run_id TEXT NOT NULL REFERENCES runs(id), case_id TEXT NOT NULL, result_json TEXT NOT NULL,
    PRIMARY KEY (run_id, case_id));
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
    started_at TEXT, finished_at TEXT, input_json TEXT NOT NULL, result_json TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT, block_id TEXT NOT NULL, decision TEXT NOT NULL
        CHECK (decision IN ('uphold','overturn')), note TEXT NOT NULL, reviewer TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, job_id TEXT, mode TEXT NOT NULL,
    model TEXT NOT NULL, calls INTEGER NOT NULL, input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scenarios (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, case_id TEXT NOT NULL, name TEXT NOT NULL,
    inputs_json TEXT NOT NULL, result_json TEXT NOT NULL, author TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS scenarios_case ON scenarios(case_id, created_at);
CREATE TABLE IF NOT EXISTS live_quota (
    job_id TEXT PRIMARY KEY REFERENCES jobs(id), day TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('reserved','used','released')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS live_quota_day ON live_quota(day, status);
"""


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Store:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._con = sqlite3.connect(path, check_same_thread=False)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(SCHEMA)
        self._lock = threading.Lock()

    def _q(self, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, args).fetchall()

    def _w(self, sql: str, args: tuple = ()) -> int:
        with self._lock, self._con:
            return self._con.execute(sql, args).lastrowid

    # ------------------------------------------------------------------- runs
    def add_run(self, trigger: str, mode: str, dataset_hash: str, engine_hash: str, decisions_hash: str,
                results: dict[str, dict], seconds: float, summary: dict) -> str:
        rid = "run_" + uuid.uuid4().hex[:12]
        with self._lock, self._con:
            self._con.execute("INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?,?)",
                              (rid, now(), trigger, mode, dataset_hash, engine_hash, decisions_hash, "completed",
                               round(seconds, 3), json.dumps(summary)))
            self._con.executemany("INSERT INTO results VALUES (?,?,?)",
                                  [(rid, cid, json.dumps(r, ensure_ascii=False)) for cid, r in results.items()])
        return rid

    def find_run(self, dataset_hash: str, engine_hash: str, decisions_hash: str) -> str | None:
        rows = self._q("SELECT id FROM runs WHERE dataset_hash=? AND engine_hash=? AND decisions_hash=? "
                       "AND status='completed' ORDER BY created_at DESC, rowid DESC LIMIT 1",
                       (dataset_hash, engine_hash, decisions_hash))
        return rows[0]["id"] if rows else None

    def runs(self, limit: int, offset: int) -> tuple[list[dict], int]:
        total = self._q("SELECT COUNT(*) n FROM runs")[0]["n"]
        rows = self._q("SELECT * FROM runs ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?", (limit, offset))
        return [_run(r) for r in rows], total

    def run(self, run_id: str) -> dict | None:
        rows = self._q("SELECT * FROM runs WHERE id=?", (run_id,))
        return _run(rows[0]) if rows else None

    def results(self, run_id: str) -> dict[str, dict]:
        return {r["case_id"]: json.loads(r["result_json"])
                for r in self._q("SELECT case_id, result_json FROM results WHERE run_id=? ORDER BY case_id", (run_id,))}

    # ------------------------------------------------------------------- jobs
    def add_job(self, kind: str, payload: dict) -> str:
        jid = "job_" + uuid.uuid4().hex[:12]
        self._w("INSERT INTO jobs (id, kind, status, created_at, input_json) VALUES (?,?,?,?,?)",
                (jid, kind, "queued", now(), json.dumps(payload)))
        return jid

    def reserve_live_job(self, payload: dict, limit: int, day: str) -> tuple[str | None, int]:
        """Atomically reserve one of the day's live model reviews and create its job.

        The count of the day's reserved and used slots and the insert of the new job and its reservation happen in one
        write transaction (BEGIN IMMEDIATE: SQLite's write lock, so also across processes sharing the database), so
        concurrent requests can never all see room and all start. Returns (job id, slots in use) or (None, slots in use)
        when the limit is reached."""
        with self._lock:
            self._con.execute("BEGIN IMMEDIATE")
            try:
                used = self._con.execute("SELECT COUNT(*) FROM live_quota WHERE day=? AND status IN ('reserved','used')",
                                         (day,)).fetchone()[0]
                if used >= limit:
                    self._con.rollback()
                    return None, used
                jid, ts = "job_" + uuid.uuid4().hex[:12], now()
                self._con.execute("INSERT INTO jobs (id, kind, status, created_at, input_json) VALUES (?,?,?,?,?)",
                                  (jid, "analysis", "queued", ts, json.dumps(payload)))
                self._con.execute("INSERT INTO live_quota VALUES (?,?,?,?,?)", (jid, day, "reserved", ts, ts))
                self._con.commit()
                return jid, used + 1
            except BaseException:
                self._con.rollback()
                raise

    def settle_live_job(self, jid: str, used: bool) -> None:
        """A finished live job keeps its slot ('used'); a failed one gives it back ('released')."""
        self._w("UPDATE live_quota SET status=?, updated_at=? WHERE job_id=? AND status='reserved'",
                ("used" if used else "released", now(), jid))

    def live_slots_in_use(self, day: str) -> int:
        return self._q("SELECT COUNT(*) n FROM live_quota WHERE day=? AND status IN ('reserved','used')", (day,))[0]["n"]

    def job_started(self, jid: str) -> None:
        self._w("UPDATE jobs SET status='running', started_at=? WHERE id=?", (now(), jid))

    def job_finished(self, jid: str, result: dict | None, error: str | None) -> None:
        self._w("UPDATE jobs SET status=?, finished_at=?, result_json=?, error=? WHERE id=?",
                ("failed" if error else "completed", now(), None if result is None else json.dumps(result), error, jid))

    def job(self, jid: str) -> dict | None:
        rows = self._q("SELECT * FROM jobs WHERE id=?", (jid,))
        if not rows:
            return None
        r = dict(rows[0])
        r["input"] = json.loads(r.pop("input_json"))
        r["result"] = json.loads(r.pop("result_json")) if r["result_json"] else None
        return r

    def fail_unfinished_jobs(self) -> int:
        """Jobs left queued or running by a previous process can never finish: mark them failed, visibly.

        Live quota on restart: a job that was still queued never reached the model, so its slot is released; a job
        that was running may already have called the model, so its slot stays counted ('used')."""
        ts = now()
        with self._lock, self._con:
            self._con.execute("UPDATE live_quota SET status='released', updated_at=? WHERE status='reserved' AND job_id IN "
                              "(SELECT id FROM jobs WHERE status='queued')", (ts,))
            self._con.execute("UPDATE live_quota SET status='used', updated_at=? WHERE status='reserved' AND job_id IN "
                              "(SELECT id FROM jobs WHERE status='running')", (ts,))
            return self._con.execute("UPDATE jobs SET status='failed', finished_at=?, error=? "
                                     "WHERE status IN ('queued','running')",
                                     (ts, "interrupted: the server stopped before the job finished")).rowcount

    # ---------------------------------------------------------------- reviews
    def add_review(self, block_id: str, decision: str, note: str, reviewer: str) -> int:
        return self._w("INSERT INTO reviews (block_id, decision, note, reviewer, created_at) VALUES (?,?,?,?,?)",
                       (block_id, decision, note, reviewer, now()))

    def reviews(self) -> list[dict]:
        return [dict(r) for r in self._q("SELECT * FROM reviews ORDER BY id")]

    def latest_decisions(self) -> dict[str, dict]:
        """The most recent decision per block wins; earlier ones stay in the audit history."""
        out: dict[str, dict] = {}
        for r in self.reviews():
            out[r["block_id"]] = r
        return out

    # -------------------------------------------------------------- scenarios
    def add_scenario(self, case_id: str, name: str, inputs: dict, result: dict, author: str) -> dict:
        sid = "scn_" + uuid.uuid4().hex[:12]
        self._w("INSERT INTO scenarios VALUES (?,?,?,?,?,?,?)",
                (sid, now(), case_id, name, json.dumps(inputs), json.dumps(result, ensure_ascii=False), author))
        return self.scenario(sid)  # type: ignore[return-value]

    def scenario(self, sid: str) -> dict | None:
        rows = self._q("SELECT * FROM scenarios WHERE id=?", (sid,))
        return _scenario(rows[0]) if rows else None

    def scenarios(self, case_id: str | None, limit: int, offset: int) -> tuple[list[dict], int]:
        where, args = ("WHERE case_id=?", (case_id,)) if case_id else ("", ())
        total = self._q(f"SELECT COUNT(*) n FROM scenarios {where}", args)[0]["n"]  # noqa: S608 (constant clause)
        rows = self._q(f"SELECT * FROM scenarios {where} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?",  # noqa: S608
                       (*args, limit, offset))
        return [_scenario(r) for r in rows], total

    # ------------------------------------------------------------------ usage
    def add_usage(self, job_id: str | None, mode: str, usage: dict) -> None:
        """`usage` is the engine's UsageLedger.to_dict(): {model: {calls, input_tokens, output_tokens, ...}}."""
        for model, u in usage.items():
            self._w("INSERT INTO usage (created_at, job_id, mode, model, calls, input_tokens, output_tokens) "
                    "VALUES (?,?,?,?,?,?,?)", (now(), job_id, mode, model, int(u.get("calls", 0)),
                                               int(u.get("input_tokens", 0)),
                                               int(u.get("output_tokens", 0)) + int(u.get("thinking_tokens", 0))))

    def usage(self) -> list[dict]:
        return [dict(r) for r in self._q("SELECT model, mode, SUM(calls) calls, SUM(input_tokens) input_tokens, "
                                         "SUM(output_tokens) output_tokens FROM usage GROUP BY model, mode ORDER BY model")]


def _run(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["summary"] = json.loads(d.pop("summary_json"))
    return d


def _scenario(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["inputs"] = json.loads(d.pop("inputs_json"))
    d["result"] = json.loads(d.pop("result_json"))
    return d

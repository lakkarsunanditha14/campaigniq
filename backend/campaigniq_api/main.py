"""CampaignIQ API (FastAPI). Run: uvicorn campaigniq_api.main:app --port 8000  (from backend/)."""
from __future__ import annotations

import csv
import hmac
import io
import logging
import threading
import time
import uuid
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Path, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__
from .config import CONFIG
from .config import PROJECT_ROOT
from .engine import Engine
from .history import historical, historical_unavailable
from .service import InputError, Service
from .store import Store

log = logging.getLogger("campaigniq")

CASE_ID = Annotated[str, Path(pattern=r"^case_\d{1,5}$")]
CAMPAIGN_ID = Annotated[str, Path(pattern=r"^campaign_\d{1,5}$")]
REPORT_ID = Annotated[str, Path(pattern=r"^(run_[0-9a-f]{12}|case_\d{1,5})$")]
JOB_ID = Annotated[str, Path(pattern=r"^job_[0-9a-f]{12}$")]
BLOCK_ID = Annotated[str, Path(pattern=r"^case_\d{1,5}:ad_\d{1,5}:scope_\d{1,5}$")]
LIMIT = Annotated[int, Query(ge=1, le=100)]
DATE = Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")]
TEXT = Annotated[str | None, Query(max_length=80)]
ORDER = Literal["asc", "desc"]
OFFSET = Annotated[int, Query(ge=0, le=100_000)]


class State:
    engine: Engine
    store: Store
    service: Service
    pool: ThreadPoolExecutor
    started: float


S = State()


@asynccontextmanager
async def lifespan(_: FastAPI):
    S.started = time.time()
    S.engine = Engine(CONFIG)
    S.store = Store(CONFIG.db_path)
    interrupted = S.store.fail_unfinished_jobs()
    if interrupted:
        log.warning("marked %d interrupted jobs as failed", interrupted)
    S.service = Service(S.engine, S.store)
    S.service.ensure_current_run("startup")
    S.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="campaigniq-job")
    yield
    S.pool.shutdown(wait=False, cancel_futures=True)


app = FastAPI(title="CampaignIQ API", version=__version__, lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=list(CONFIG.cors_origins), allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type", "X-Admin-Token", "X-Request-ID"], allow_credentials=False)


# ------------------------------------------------------------------ middleware
_hits: dict[str, deque] = defaultdict(deque)
_hits_lock = threading.Lock()


@app.middleware("http")
async def guard(request: Request, call_next):
    rid = uuid.uuid4().hex[:16]
    request.state.request_id = rid
    if request.method == "POST":
        size = request.headers.get("content-length")
        if size is None or not size.isdigit() or int(size) > CONFIG.max_body_bytes:
            return _error(413 if size and size.isdigit() else 411, "request body missing or larger than 16 KB", rid)
        client = request.client.host if request.client else "unknown"
        now = time.time()
        with _hits_lock:
            q = _hits[client]
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= CONFIG.post_rate_per_minute:
                return _error(429, "too many requests: try again in a minute", rid)
            q.append(now)
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/media/") and response.headers.get("content-type", "").startswith(("image/", "video/")):
        csp = "default-src 'none'; frame-ancestors 'none'"
        response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    elif path.startswith("/api/docs"):
        csp = response.headers.get("Content-Security-Policy", "")
    elif path.startswith("/api/"):
        csp = "default-src 'none'; frame-ancestors 'none'"
    else:
        csp = APP_CSP
    response.headers.update({
        "X-Request-ID": rid, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer", "Content-Security-Policy": csp,
        # Built assets have content hashes in their names, so they can be cached; nothing else is.
        "Cache-Control": (response.headers.get("Cache-Control") or "no-store") if path.startswith("/api/media/") and response.status_code == 200
        else "public, max-age=31536000, immutable" if path.startswith("/assets/") else "no-store",
    })
    if not response.headers.get("Content-Security-Policy"):
        del response.headers["Content-Security-Policy"]
    return response


# Policy for the web interface: own scripts only, no inline scripts; inline style attributes are needed by the charts.
APP_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; "
           "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def _error(status: int, message: str, rid: str | None = None) -> JSONResponse:
    return JSONResponse({"error": message, "status": status, "request_id": rid}, status_code=status)


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    return _error(exc.status_code, str(exc.detail), getattr(request.state, "request_id", None))


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(x) for x in first.get("loc", []))
    return _error(422, f"invalid input at {where}: {first.get('msg', 'invalid')}", getattr(request.state, "request_id", None))


@app.exception_handler(Exception)
async def unexpected(request: Request, exc: Exception):
    rid = getattr(request.state, "request_id", None)
    log.exception("unhandled error (request %s)", rid)  # details stay in the server log; the client gets no stack trace
    return _error(500, "internal error", rid)


def require_admin(x_admin_token: Annotated[str | None, Header()] = None) -> None:
    if not CONFIG.admin_token:
        raise HTTPException(403, "this action needs CAMPAIGNIQ_ADMIN_TOKEN to be configured on the server")
    if not x_admin_token or not hmac.compare_digest(x_admin_token.encode(), CONFIG.admin_token.encode()):
        raise HTTPException(401, "missing or wrong X-Admin-Token")


READ_ONLY_MESSAGE = "this is a read-only public demo: saving and review decisions are disabled"


def review_permission(request: Request, x_admin_token: Annotated[str | None, Header()] = None) -> str:
    """With an admin token configured it is required; without one, decisions are accepted only from this machine.
    In a read-only public demo every saving action is refused, whoever asks."""
    if CONFIG.read_only:
        raise HTTPException(403, READ_ONLY_MESSAGE)
    if CONFIG.admin_token:
        require_admin(x_admin_token)
        return "admin"
    host = request.client.host if request.client else ""
    # A reverse proxy on this machine makes every visitor look local; forwarded requests are never trusted as local.
    proxied = any(h in request.headers for h in ("forwarded", "x-forwarded-for", "x-real-ip"))
    if proxied or host not in ("127.0.0.1", "::1", "localhost", "testclient"):
        raise HTTPException(403, "review decisions from other machines need CAMPAIGNIQ_ADMIN_TOKEN")
    return "local reviewer"


def sort_items(items: list[dict], key: str | None, order: str) -> list[dict]:
    if not key:
        return items
    def k(x: dict):
        v = x.get(key)
        if key == "case_id" or key == "campaign_id":
            return (0, int(str(v).split("_")[1]))
        return (1, "") if v is None else (0, v)
    return sorted(items, key=k, reverse=order == "desc")


def page(items: list, limit: int, offset: int) -> dict:
    return {"items": items[offset:offset + limit], "total": len(items), "limit": limit, "offset": offset}


# ---------------------------------------------------------------------- bodies
class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class AnalysisIn(Strict):
    case_id: str = Field(pattern=r"^case_\d{1,5}$")
    mode: Literal["engine", "live"] = "engine"


class SimulateIn(Strict):
    case_id: str = Field(pattern=r"^case_\d{1,5}$")
    budget_usd: float | None = Field(default=None, gt=0, le=1_000_000)
    secondary_limit_pct: float | None = Field(default=None, ge=0, le=100)
    exclude_pairs: list[tuple[Annotated[str, Field(pattern=r"^ad_\d{1,5}$")],
                              Annotated[str, Field(pattern=r"^scope_\d{1,5}$")]]] = Field(default_factory=list,
                                                                                           max_length=20)


class ScenarioIn(SimulateIn):
    name: str = Field(min_length=1, max_length=80)


class ReviewIn(Strict):
    decision: Literal["uphold", "overturn"]
    note: str = Field(min_length=3, max_length=1000)


# ---------------------------------------------------------------------- routes
@app.get("/api/health")
def health():
    live, why = S.engine.live_available()
    return {"status": "ok", "version": __version__, "mode": CONFIG.mode, "read_only": CONFIG.read_only,
            "live_review": {"available": live, "reason": why},
            "synthetic_demo_data": S.engine.is_demo_dataset, "cases": len(S.engine.requests),
            "current_run_id": S.service.current_run_id, "engine_hash": S.engine.engine_hash[:12],
            "dataset_hash": S.engine.dataset_hash[:12], "uptime_s": round(time.time() - S.started, 1),
            "dataset_available": CONFIG.dataset_dir.is_dir(),
            "history_available": CONFIG.history_dir is not None and (CONFIG.history_dir / "evaluation").is_dir()}


@app.get("/api/overview")
def overview():
    run = S.store.run(S.service.current_run_id)
    return {"run": run, "summary": run["summary"], **S.service.overview(),
            "mode": CONFIG.mode, "synthetic_demo_data": S.engine.is_demo_dataset}


@app.get("/api/campaigns")
def campaigns(limit: LIMIT = 20, offset: OFFSET = 0, q: TEXT = None, objective: TEXT = None,
              status: Literal["review", "repaired", "unfunded", "held_back", "allocated"] | None = None,
              decided_from: DATE = None, decided_to: DATE = None,
              sort: Literal["campaign_id", "brand", "budget_usd", "allocated_usd", "unallocated_usd", "cases",
                            "last_decision"] | None = None, order: ORDER = "asc"):
    items = S.service.campaigns()
    if q:
        ql = q.lower()
        items = [c for c in items if ql in (c["brand"] or "").lower() or ql in c["title"].lower() or ql in c["campaign_id"]]
    if objective:
        items = [c for c in items if c["objective"] == objective]
    if status:
        items = [c for c in items if c["status"] == status]
    if decided_from:
        items = [c for c in items if c["last_decision"] >= decided_from]
    if decided_to:
        items = [c for c in items if c["first_decision"] <= decided_to]
    return page(sort_items(items, sort, order), limit, offset)


@app.get("/api/campaigns/{campaign_id}")
def campaign(campaign_id: CAMPAIGN_ID):
    c = S.service.campaign(campaign_id)
    if c is None:
        raise HTTPException(404, f"no campaign {campaign_id}")
    return c


@app.get("/api/cases")
def cases(limit: LIMIT = 50, offset: OFFSET = 0,
          campaign_id: Annotated[str | None, Query(pattern=r"^campaign_\d{1,5}$")] = None,
          status: Literal["unfunded", "needs_review"] | None = None, q: TEXT = None,
          decided_from: DATE = None, decided_to: DATE = None,
          sort: Literal["case_id", "as_of", "budget_usd", "allocated_usd", "unallocated_usd"] | None = None,
          order: ORDER = "asc"):
    items = S.service.cases(campaign_id, status)
    if q:
        ql = q.lower()
        items = [c for c in items if ql in c["case_id"] or ql in c["campaign_id"] or ql in c["question"].lower()]
    if decided_from:
        items = [c for c in items if c["as_of"] >= decided_from]
    if decided_to:
        items = [c for c in items if c["as_of"] <= decided_to]
    return page(sort_items(items, sort, order), limit, offset)


@app.get("/api/cases/{case_id}")
def case(case_id: CASE_ID):
    c = S.service.case(case_id)
    if c is None:
        raise HTTPException(404, f"no case {case_id}")
    return c


def _safe_failure(job_id: str) -> str:
    """Log the full failure server-side under a reference id; give the client only that reference.

    Exception text can carry file paths, configuration and provider responses, so it never leaves the server."""
    ref = "err_" + uuid.uuid4().hex[:10]
    log.exception("analysis job %s failed (reference %s)", job_id, ref)
    return f"the analysis could not be completed (reference {ref}); the details are in the server log"


def _run_analysis(job_id: str, case_id: str, mode: str) -> None:
    S.store.job_started(job_id)
    try:
        if mode == "live":
            review, usage = S.engine.live_review(case_id)
            S.store.add_usage(job_id, "live", usage)
            result = S.engine.analyze(case_id, overturned=S.service.overturned(), review=review,
                                      review_source="live model review")
        else:
            result = S.engine.analyze(case_id, overturned=S.service.overturned())
        S.store.job_finished(job_id, result, None)
        if mode == "live":
            S.store.settle_live_job(job_id, used=True)
    except Exception:  # recorded on the job with a safe message; the details go to the server log
        S.store.job_finished(job_id, None, _safe_failure(job_id))
        if mode == "live":
            S.store.settle_live_job(job_id, used=False)  # a failed live review gives its slot back


@app.post("/api/analysis", status_code=202)
def start_analysis(body: AnalysisIn, x_admin_token: Annotated[str | None, Header()] = None):
    if body.case_id not in S.engine.requests:
        raise HTTPException(404, f"no case {body.case_id}")
    if body.mode == "live":
        if CONFIG.read_only:
            raise HTTPException(403, "this is a read-only public demo: live model review is disabled")
        live, why = S.engine.live_available()
        if not live:
            raise HTTPException(403, why)
        require_admin(x_admin_token)
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        # One atomic step: count today's queued, running and finished live reviews, then create the job and its
        # reservation. Concurrent requests cannot all pass the check (SEC-01).
        jid, _ = S.store.reserve_live_job(body.model_dump(), CONFIG.max_live_cases_per_day, today)
        if jid is None:
            raise HTTPException(429, f"live review limit reached ({CONFIG.max_live_cases_per_day} per UTC day); "
                                     "try again tomorrow")
    else:
        jid = S.store.add_job("analysis", body.model_dump())
    try:
        S.pool.submit(_run_analysis, jid, body.case_id, body.mode)
    except RuntimeError:  # the pool is shutting down: the job never runs, so it must not hold a slot
        S.store.job_finished(jid, None, "the server is shutting down; the job was not started")
        if body.mode == "live":
            S.store.settle_live_job(jid, used=False)
        raise HTTPException(503, "the server is shutting down; try again shortly") from None
    return {"job_id": jid, "status": "queued", "poll": f"/api/analysis/{jid}"}


@app.get("/api/analysis/{job_id}")
def get_analysis(job_id: JOB_ID):
    j = S.store.job(job_id)
    if j is None:
        raise HTTPException(404, f"no job {job_id}")
    return j


@app.post("/api/simulate")
def simulate(body: SimulateIn):
    if body.case_id not in S.engine.requests:
        raise HTTPException(404, f"no case {body.case_id}")
    try:
        return S.service.simulate(body.case_id, body.budget_usd, body.secondary_limit_pct,
                                  [tuple(p) for p in body.exclude_pairs])
    except InputError as exc:  # only messages the service wrote for the user; anything else is a logged 500
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/scenarios")
def scenarios(limit: LIMIT = 20, offset: OFFSET = 0,
              case_id: Annotated[str | None, Query(pattern=r"^case_\d{1,5}$")] = None):
    items, total = S.store.scenarios(case_id, limit, offset)
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@app.post("/api/scenarios", status_code=201)
def save_scenario(body: ScenarioIn, who: Annotated[str, Depends(review_permission)]):
    if body.case_id not in S.engine.requests:
        raise HTTPException(404, f"no case {body.case_id}")
    try:
        return S.service.save_scenario(body.case_id, body.name, body.budget_usd, body.secondary_limit_pct,
                                       [tuple(p) for p in body.exclude_pairs], who)
    except InputError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/search")
def search(q: Annotated[str, Query(min_length=2, max_length=80)]):
    """Global search across campaigns, decision requests, experiments and compliance blocks (at most 8 of each)."""
    ql = q.lower()
    camps = [{"id": c["campaign_id"], "label": c["brand"] or c["campaign_id"], "detail": c["title"]}
             for c in S.service.campaigns()
             if ql in c["campaign_id"] or ql in (c["brand"] or "").lower() or ql in c["title"].lower()]
    cases_ = [{"id": c["case_id"], "label": c["case_id"], "detail": c["question"][:120]}
              for c in S.service.cases() if ql in c["case_id"] or ql in c["question"].lower()]
    exps = [{"id": e["comparison_id"], "label": e["comparison_id"], "detail": f"{e['case_id']} · {e['statistics'].get('verdict')}"}
            for e in S.service.experiments() if ql in e["comparison_id"] or ql in e["case_id"]]
    blocks = [{"id": b["block_id"], "label": b["block_id"], "detail": (b["requirement_quote"] or "")[:120]}
              for b in S.service.compliance()["blocks"]
              if ql in b["block_id"] or ql in (b["requirement_quote"] or "").lower()]
    return {"q": q, "campaigns": camps[:8], "cases": cases_[:8], "experiments": exps[:8], "compliance": blocks[:8]}


@app.get("/api/experiments")
def experiments(limit: LIMIT = 50, offset: OFFSET = 0,
                verdict: Literal["WINNER", "INCONCLUSIVE", "CONFOUNDED", "PENDING", "INSUFFICIENT_DATA"] | None = None):
    return {**page(S.service.experiments(verdict), limit, offset), "proposed": S.service.proposed_tests(),
            "thresholds": S.engine.thresholds}


@app.get("/api/compliance")
def compliance():
    return {**S.service.compliance(), "recommendations": S.service.creative_recommendations()}


@app.get("/api/evidence/{case_id}")
def evidence(case_id: CASE_ID):
    e = S.service.evidence(case_id)
    if e is None:
        raise HTTPException(404, f"no case {case_id}")
    return e


@app.post("/api/reviews/{block_id}")
def review(block_id: BLOCK_ID, body: ReviewIn, who: Annotated[str, Depends(review_permission)]):
    try:
        return S.service.decide(block_id, body.decision, body.note, who)
    except KeyError as exc:
        raise HTTPException(404, f"no compliance block {block_id}") from exc
    except InputError as exc:
        raise HTTPException(409, str(exc)) from exc


MEDIA_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4"}


@app.get("/api/media/{ad_id}")
def media_list(ad_id: Annotated[str, Path(pattern=r"^ad_\d{1,5}$")]):
    paths = S.engine.store.media_paths(ad_id)
    return {"ad_id": ad_id, "kind": S.engine.store.media_kind(ad_id), "serving": CONFIG.serve_media,
            "files": [{"index": i, "type": MEDIA_TYPES.get(p.suffix.lower(), "unsupported")} for i, p in enumerate(paths)]}


@app.get("/api/media/{ad_id}/{index}")
def media_file(ad_id: Annotated[str, Path(pattern=r"^ad_\d{1,5}$")], index: Annotated[int, Path(ge=0, le=20)]):
    """An ad's image or video, for preview. Off unless CAMPAIGNIQ_SERVE_MEDIA=1. The file is located through the
    dataset's own ad record (never a client-supplied path) and must resolve inside the dataset's media folder."""
    if not CONFIG.serve_media:
        raise HTTPException(403, "media previews are off on this server (CAMPAIGNIQ_SERVE_MEDIA)")
    paths = S.engine.store.media_paths(ad_id)
    if index >= len(paths):
        raise HTTPException(404, f"{ad_id} has no media file {index}")
    root = (CONFIG.dataset_dir / "media").resolve()
    target = paths[index].resolve()
    kind = MEDIA_TYPES.get(target.suffix.lower())
    if kind is None or not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(404, "media file not available")
    return FileResponse(target, media_type=kind, headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/runs")
def runs(limit: LIMIT = 20, offset: OFFSET = 0):
    items, total = S.store.runs(limit, offset)
    return {"items": items, "total": total, "limit": limit, "offset": offset, "current_run_id": S.service.current_run_id}


@app.get("/api/usage")
def usage():
    rows = S.store.usage()
    return {"mode": CONFIG.mode, "by_model": rows, "model_calls": sum(r["calls"] for r in rows),
            "note": "Demo mode makes no model calls; every figure comes from the engine's code."
            if CONFIG.mode == "demo" else "Live review calls made through this server.",
            "historical": historical(CONFIG.history_dir, PROJECT_ROOT) if CONFIG.history_dir else historical_unavailable()}


@app.get("/api/reports/{run_id}")
def report(run_id: REPORT_ID, format: Literal["json", "csv"] = "json"):  # noqa: A002
    if run_id.startswith("case_"):  # one decision request: the sanitized audit record
        rep = S.service.case_report(run_id)
        if rep is None:
            raise HTTPException(404, f"no case {run_id}")
        if format == "csv":
            raise HTTPException(422, "case reports are JSON; CSV export is per run")
        return JSONResponse(rep, headers={"Content-Disposition": f'attachment; filename="campaigniq-{run_id}-report.json"'})
    run = S.store.run(run_id)
    if run is None:
        raise HTTPException(404, f"no run {run_id}")
    results = S.store.results(run_id)
    rows = [results[c]["row"] for c in sorted(results, key=lambda c: int(c.split("_")[1]))]
    if format == "csv":
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=S.engine.columns, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
        return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="campaigniq-{run_id}.csv"'})
    return {"run": run, "columns": S.engine.columns, "rows": rows}


# Optional single-process deployment: serve the built web interface. Registered last so /api routes win.
if CONFIG.static_dir is not None:
    _STATIC = CONFIG.static_dir

    @app.get("/{path:path}", include_in_schema=False)
    def web_interface(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        target = (_STATIC / path).resolve()
        if path and target.is_file() and target.is_relative_to(_STATIC):
            return FileResponse(target)
        index = _STATIC / "index.html"
        if not index.is_file():
            raise HTTPException(404, "web interface not built")
        return FileResponse(index)  # client-side routes (/campaigns, /evidence/case_01, ...) load the app

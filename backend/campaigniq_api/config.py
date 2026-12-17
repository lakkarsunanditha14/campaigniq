"""CampaignIQ settings, read once from environment variables.

CAMPAIGNIQ_ENGINE_DIR   folder that contains the decision engine's `campaign_agent` package (default: engine/, the
                        copy pinned by scripts/sync_engine.py and listed in engine/ENGINE_MANIFEST.json)
CAMPAIGNIQ_HISTORY_DIR  folder whose evaluation/ subfolder holds the engine's historical run records (usage ledger,
                        evaluator report). Optional: without it System Analytics shows the history as unavailable
CAMPAIGNIQ_DATASET_DIR  dataset in the engine's schema (default: the engine's own CAMPAIGN_DATASET_DIR if set,
                        else demo_data/dataset, the synthetic demo)
CAMPAIGNIQ_VAR_DIR      app state: SQLite database and engine cache (default: var/)
CAMPAIGNIQ_MODE         "demo" (default: no model calls, synthetic data) or "live" (model review allowed)
CAMPAIGNIQ_ADMIN_TOKEN  required for live analysis; if set, also required for human review decisions
CAMPAIGNIQ_SERVE_MEDIA  "1" to serve the dataset's ad images and videos for preview (default off: competition media must
                        not be redistributed, so only turn it on for private local demonstrations)
CAMPAIGNIQ_CORS_ORIGINS comma-separated browser origins allowed to call the API (default: the Vite dev server)
CAMPAIGNIQ_READ_ONLY    "1" for a public demo: saving scenarios, review decisions and live analysis are refused by the
                        API for everyone; what-if simulations (not saved) still work. Off by default for local use.
CAMPAIGNIQ_STATIC_DIR   serve the built web interface (frontend/dist) from this process. A relative path is resolved
                        against the project folder, not the current directory, so `cd backend` does not break it.
CAMPAIGNIQ_POST_RATE_PER_MINUTE      POST requests per client per minute (default 30)
CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY    live model reviews per UTC day, counted from reservation (default 20)

Every value is checked at startup; a wrong value stops the server with a message naming the variable.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _path(name: str, default: Path) -> Path:
    """An absolute path is used as given; a relative one is resolved against the project folder, so the result does
    not depend on the directory the server was started from."""
    v = os.getenv(name, "").strip()
    if not v:
        return default.resolve()
    p = Path(v).expanduser()
    return (p if p.is_absolute() else PROJECT_ROOT / p).resolve()


def _int(name: str, default: int, low: int, high: int) -> int:
    v = os.getenv(name, "").strip()
    try:
        n = int(v) if v else default
    except ValueError:
        raise ValueError(f"{name} must be a whole number, not {v!r}") from None
    if not low <= n <= high:
        raise ValueError(f"{name} must be between {low} and {high}, not {n}")
    return n


def _flag(name: str) -> bool:
    v = os.getenv(name, "").strip().lower()
    if v not in ("", "0", "1", "true", "false", "yes", "no"):
        raise ValueError(f"{name} must be 1 or 0, not {v!r}")
    return v in ("1", "true", "yes")


@dataclass(frozen=True)
class Config:
    engine_dir: Path = field(default_factory=lambda: _path("CAMPAIGNIQ_ENGINE_DIR", PROJECT_ROOT / "engine"))
    # Historical run records are optional and live outside this repository; None means "not provided".
    history_dir: Path | None = field(default_factory=lambda: _path("CAMPAIGNIQ_HISTORY_DIR", Path("."))
                                     if os.getenv("CAMPAIGNIQ_HISTORY_DIR", "").strip() else None)
    dataset_dir: Path = field(default_factory=lambda: _path(
        "CAMPAIGNIQ_DATASET_DIR", _path("CAMPAIGN_DATASET_DIR", PROJECT_ROOT / "demo_data" / "dataset")))
    var_dir: Path = field(default_factory=lambda: _path("CAMPAIGNIQ_VAR_DIR", PROJECT_ROOT / "var"))
    # Optional: serve the built web interface (frontend/dist) from this process. Off unless set.
    static_dir: Path | None = field(default_factory=lambda: _path("CAMPAIGNIQ_STATIC_DIR", Path("."))
                                    if os.getenv("CAMPAIGNIQ_STATIC_DIR", "").strip() else None)
    serve_media: bool = field(default_factory=lambda: _flag("CAMPAIGNIQ_SERVE_MEDIA"))
    read_only: bool = field(default_factory=lambda: _flag("CAMPAIGNIQ_READ_ONLY"))
    mode: str = field(default_factory=lambda: os.getenv("CAMPAIGNIQ_MODE", "demo").strip().lower())
    admin_token: str = field(default_factory=lambda: os.getenv("CAMPAIGNIQ_ADMIN_TOKEN", "").strip())
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        o.strip() for o in os.getenv("CAMPAIGNIQ_CORS_ORIGINS",
                                     "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()))
    max_body_bytes: int = 16_384
    post_rate_per_minute: int = field(default_factory=lambda: _int("CAMPAIGNIQ_POST_RATE_PER_MINUTE", 30, 1, 100_000))
    max_live_cases_per_day: int = field(default_factory=lambda: _int("CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY", 20, 0, 10_000))

    def __post_init__(self) -> None:
        if self.mode not in ("demo", "live"):
            raise ValueError(f"CAMPAIGNIQ_MODE must be 'demo' or 'live', not {self.mode!r}")
        if self.read_only and self.mode == "live":
            raise ValueError("CAMPAIGNIQ_READ_ONLY=1 is for the public demo and cannot be combined with CAMPAIGNIQ_MODE=live")
        if self.mode == "live" and len(self.admin_token) < 16:
            raise ValueError("CAMPAIGNIQ_MODE=live needs CAMPAIGNIQ_ADMIN_TOKEN of at least 16 characters")
        for o in self.cors_origins:
            if o != "*" and not (o.startswith(("http://", "https://")) and "/" not in o.split("://", 1)[1].rstrip("/")):
                raise ValueError(f"CAMPAIGNIQ_CORS_ORIGINS entries must be origins like https://example.org, not {o!r}")
        if "*" in self.cors_origins:
            raise ValueError("CAMPAIGNIQ_CORS_ORIGINS must list origins; '*' is not allowed")
        if self.static_dir is not None and not (self.static_dir / "index.html").is_file():
            raise ValueError(f"CAMPAIGNIQ_STATIC_DIR has no index.html (resolved to the folder named "
                             f"{self.static_dir.name!r}); build the frontend first: npm run build")

    @property
    def db_path(self) -> Path:
        return self.var_dir / "campaigniq.sqlite3"


CONFIG = Config()

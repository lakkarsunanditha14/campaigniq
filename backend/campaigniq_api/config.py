"""CampaignIQ settings, read once from environment variables.

CAMPAIGNIQ_ENGINE_DIR   folder that contains the decision engine's `campaign_agent` package
                        (default: ../hackerrank-orchestrate-december26/code next to this project)
CAMPAIGNIQ_DATASET_DIR  dataset in the engine's schema (default: the engine's own CAMPAIGN_DATASET_DIR if set,
                        else demo_data/dataset, the synthetic demo)
CAMPAIGNIQ_VAR_DIR      app state: SQLite database and engine cache (default: var/)
CAMPAIGNIQ_MODE         "demo" (default: no model calls, synthetic data) or "live" (model review allowed)
CAMPAIGNIQ_ADMIN_TOKEN  required for live analysis; if set, also required for human review decisions
CAMPAIGNIQ_SERVE_MEDIA  "1" to serve the dataset's ad images and videos for preview (default off: competition media must
                        not be redistributed, so only turn it on for private local demonstrations)
CAMPAIGNIQ_CORS_ORIGINS comma-separated browser origins allowed to call the API (default: the Vite dev server)
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _path(name: str, default: Path) -> Path:
    v = os.getenv(name, "").strip()
    return Path(v).resolve() if v else default.resolve()


@dataclass(frozen=True)
class Config:
    engine_dir: Path = field(default_factory=lambda: _path(
        "CAMPAIGNIQ_ENGINE_DIR", PROJECT_ROOT.parent / "hackerrank-orchestrate-december26" / "code"))
    dataset_dir: Path = field(default_factory=lambda: _path(
        "CAMPAIGNIQ_DATASET_DIR", _path("CAMPAIGN_DATASET_DIR", PROJECT_ROOT / "demo_data" / "dataset")))
    var_dir: Path = field(default_factory=lambda: _path("CAMPAIGNIQ_VAR_DIR", PROJECT_ROOT / "var"))
    # Optional: serve the built web interface (frontend/dist) from this process. Off unless set.
    static_dir: Path | None = field(default_factory=lambda: _path("CAMPAIGNIQ_STATIC_DIR", Path("."))
                                    if os.getenv("CAMPAIGNIQ_STATIC_DIR", "").strip() else None)
    serve_media: bool = field(default_factory=lambda: os.getenv("CAMPAIGNIQ_SERVE_MEDIA", "").strip() == "1")
    mode: str = field(default_factory=lambda: os.getenv("CAMPAIGNIQ_MODE", "demo").strip().lower())
    admin_token: str = field(default_factory=lambda: os.getenv("CAMPAIGNIQ_ADMIN_TOKEN", "").strip())
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        o.strip() for o in os.getenv("CAMPAIGNIQ_CORS_ORIGINS",
                                     "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()))
    max_body_bytes: int = 16_384
    post_rate_per_minute: int = int(os.getenv("CAMPAIGNIQ_POST_RATE_PER_MINUTE", "30"))
    max_live_cases_per_day: int = int(os.getenv("CAMPAIGNIQ_MAX_LIVE_CASES_PER_DAY", "20"))

    def __post_init__(self) -> None:
        if self.mode not in ("demo", "live"):
            raise ValueError(f"CAMPAIGNIQ_MODE must be 'demo' or 'live', not {self.mode!r}")

    @property
    def db_path(self) -> Path:
        return self.var_dir / "campaigniq.sqlite3"


CONFIG = Config()

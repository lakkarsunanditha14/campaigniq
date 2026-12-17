"""Runtime configuration, read from environment variables or code/.env."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

CODE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = CODE_DIR.parent

load_dotenv(CODE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    model: str = os.getenv("CAMPAIGN_AGENT_MODEL", "gemini-3.8-flash")
    # Used for images and videos; defaults to the main model.
    vision_model: str = os.getenv("CAMPAIGN_VISION_MODEL", "") or os.getenv("CAMPAIGN_AGENT_MODEL", "gemini-3.8-flash")
    # Absolute or relative (to the current directory) path; "~" is expanded. Resolved once, so a later chdir
    # cannot change which dataset is read.
    dataset_dir: Path = Path(os.getenv("CAMPAIGN_DATASET_DIR") or str(REPO_ROOT / "dataset")).expanduser().resolve()
    cache_dir: Path = Path(os.getenv("CAMPAIGN_CACHE_DIR", str(CODE_DIR / "cache")))
    traces_dir: Path = Path(os.getenv("CAMPAIGN_TRACES_DIR", str(CODE_DIR / "traces")))
    # Used in order when a model's daily free quota is exhausted.
    fallback_models: tuple[str, ...] = tuple(
        m.strip() for m in os.getenv(
            "CAMPAIGN_FALLBACK_MODELS", "gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"
        ).split(",") if m.strip()
    )
    # Free-tier friendly pacing: 5 requests per minute -> at least 12 s apart.
    min_seconds_between_calls: float = float(os.getenv("CAMPAIGN_MIN_SECONDS_BETWEEN_CALLS", "13"))
    max_attempts: int = int(os.getenv("CAMPAIGN_MAX_ATTEMPTS", "4"))  # per model call, including the first
    # Hard limit for one model request (milliseconds); timed-out calls are retried.
    request_timeout_ms: int = int(os.getenv("CAMPAIGN_REQUEST_TIMEOUT_MS", "480000"))
    # Requests reviewed together in one model call.
    batch_size: int = int(os.getenv("CAMPAIGN_BATCH_SIZE", "20"))


SETTINGS = Settings()

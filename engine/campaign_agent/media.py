"""Creative inspection: the model looks at every image and video once.

Results are stored in code/creative_notes.json keyed by file name, so all
requests that mention an ad reuse the same inspection. Files are sent in
batches (several per call) to stay inside the free-tier daily request limit.
Exact video timestamps used in plans still come from video_segment_metrics;
the model's timeline explains *what* is on screen in each window.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import cv2

from .config import SETTINGS
from .data import DataStore
from .llm import LLM, Media

SYSTEM = (
    "You inspect advertising creatives for a marketing agency. Describe only what is visible or audible. "
    "Quote on-screen text and spoken lines exactly. Do not guess brand claims that are not shown. "
    "Video times are seconds from the start of the file."
)

SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "media_id": {"type": "string"},
                    "summary": {"type": "string", "description": "One or two sentences: what the creative shows and its angle."},
                    "people": {"type": "string"},
                    "objects_and_product": {"type": "string"},
                    "background_setting": {"type": "string"},
                    "on_screen_text": {"type": "array", "items": {"type": "string"}},
                    "call_to_action": {"type": "string"},
                    "offer_or_incentive": {"type": "string"},
                    "timeline": {
                        "type": "array",
                        "description": "Videos only: consecutive scenes. Empty for images.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "start_s": {"type": "number"},
                                "end_s": {"type": "number"},
                                "scene": {"type": "string"},
                                "text_or_speech": {"type": "string"},
                            },
                            "required": ["start_s", "end_s", "scene", "text_or_speech"],
                        },
                    },
                    "product_first_visible_s": {"type": ["number", "null"]},
                },
                "required": ["media_id", "summary", "people", "objects_and_product", "background_setting",
                             "on_screen_text", "call_to_action", "offer_or_incentive", "timeline",
                             "product_first_visible_s"],
            },
        }
    },
    "required": ["items"],
}


def _duration(path: Path) -> float:
    cap = cv2.VideoCapture(str(path))
    try:
        frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
        fps = cap.get(cv2.CAP_PROP_FPS) or 1
        return frames / fps
    finally:
        cap.release()


def all_media_files(store: DataStore) -> list[Path]:
    files = {p for ad in store.rows["ads"] for p in store.media_paths(ad["ad_id"])}
    return sorted(files, key=lambda p: (p.suffix, str(p)))


def _batches(files: list[Path], max_images: int = 20, max_video_seconds: float = 200) -> list[list[Path]]:
    images = [f for f in files if f.suffix.lower() != ".mp4"]
    videos = [f for f in files if f.suffix.lower() == ".mp4"]
    out = [images[i:i + max_images] for i in range(0, len(images), max_images)]
    batch: list[Path] = []
    secs = 0.0
    for v in videos:
        d = _duration(v)
        if batch and secs + d > max_video_seconds:
            out.append(batch)
            batch, secs = [], 0.0
        batch.append(v)
        secs += d
    if batch:
        out.append(batch)
    return out


def notes_path() -> Path:
    """Creative notes ship with the code (code/creative_notes.json) so a rerun needs no vision calls."""
    return Path(__file__).resolve().parent.parent / "creative_notes.json"


def load_notes() -> dict[str, dict]:
    p = notes_path()
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def inspect_all(store: DataStore, llm: LLM, files: list[Path] | None = None) -> dict[str, dict]:
    """Inspect every media file not yet in the notes file. Safe to re-run."""
    notes = load_notes()
    todo = [f for f in (files or all_media_files(store)) if f.name not in notes]
    for batch in _batches(todo):
        labels = {f"m{i + 1:02d}": f for i, f in enumerate(batch)}
        media = [Media.from_path(f, label=f"MEDIA {mid} (file {f.name}):") for mid, f in labels.items()]
        prompt = (
            f"Inspect each of the {len(batch)} creatives above. Return one item per MEDIA id "
            f"({', '.join(labels)}), in that order, with media_id set to the id."
        )
        try:
            result = llm.generate_json(SYSTEM, prompt, SCHEMA, media=media, model=SETTINGS.vision_model,
                                       max_output_tokens=32000)
        except Exception as exc:  # keep going: plans can still be made without this batch
            print(f"[media] batch of {len(batch)} failed: {type(exc).__name__}: {str(exc)[:200]}", flush=True)
            continue
        for item in result.get("items", []):
            f = labels.get(item.get("media_id", ""))
            if f is not None:
                item["file"] = f.name
                item["kind"] = "video" if f.suffix.lower() == ".mp4" else "image"
                notes[f.name] = item
        notes_path().parent.mkdir(parents=True, exist_ok=True)
        notes_path().write_text(json.dumps(notes, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"[media] inspected {len(batch)} files; {len(notes)} total", flush=True)
    return notes

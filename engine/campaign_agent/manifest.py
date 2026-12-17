"""Run manifest: everything needed to reproduce or audit a run, written next to the run summary.

* dataset: SHA-256 of every input file (tables, request CSVs, briefs, media);
* code: SHA-256 of every agent and evaluator source file;
* prompt: SHA-256 of the system prompt, the response schema and the worked-example block (prompt version);
* models: primary, vision and fallback models, batch size, pacing;
* reviews: for each case, the SHA-256 of the model review used and, when found in the local cache, the cache key
  and the model that wrote it (the cache key is itself a hash of model, prompt, schema and media, so any change to
  them invalidates the cache entry instead of silently reusing it);
* output: SHA-256 of the output file and of every trace;
* environment: Python and package versions. No secrets or paths outside the repository are recorded, and there is
  no timestamp, so the same inputs give a byte-identical manifest.

`check(manifest)` re-hashes the dataset, code and prompt and lists every difference.
"""
from __future__ import annotations

import hashlib
import json
import platform
import sys
from importlib import metadata
from pathlib import Path
from typing import Any

from .config import CODE_DIR, SETTINGS

PACKAGES = ("google-genai", "anthropic", "python-dotenv", "scipy", "numpy", "jsonschema", "opencv-python", "Pillow")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _files(root: Path, patterns: tuple[str, ...], prefix: str) -> dict[str, str]:
    """Hash files under root, keyed by prefix + path relative to root, so the keys do not depend on where the
    folder lives (an external CAMPAIGN_DATASET_DIR hashes to the same keys as dataset/ in the checkout)."""
    out = {}
    for pat in patterns:
        for p in sorted(root.glob(pat)):
            if p.is_file() and "__pycache__" not in p.parts:
                out[prefix + p.relative_to(root).as_posix()] = _sha(p.read_bytes())
    return dict(sorted(out.items()))


def dataset_hashes() -> dict[str, str]:
    return _files(Path(SETTINGS.dataset_dir), ("*.sqlite", "*.csv", "*.md", "campaign_briefs/*", "media/**/*"), "dataset/")


def code_hashes() -> dict[str, str]:
    # agent and evaluator sources (the evaluator's reports are outputs, not hashed here)
    return _files(CODE_DIR, ("main.py", "requirements.txt", "creative_notes.json", "campaign_agent/*.py",
                             "evaluation/*.py"), "code/")


def prompt_hashes() -> dict[str, str]:
    from .reviewer import SCHEMA, SYSTEM, _examples
    parts = {"system": _sha(SYSTEM.encode()),
             "schema": _sha(json.dumps(SCHEMA, sort_keys=True).encode()),
             "examples": _sha(_examples(SETTINGS.dataset_dir).encode())}
    parts["prompt_version"] = _sha("".join(parts.values()).encode())[:12]
    return parts


def _review_sources(reviews: dict[str, dict]) -> dict[str, dict]:
    """Map each review to the cached model answer that contains it (by content hash)."""
    index: dict[str, tuple[str, str]] = {}
    cache = Path(SETTINGS.cache_dir) / "llm"
    for p in sorted(cache.glob("*.json")) if cache.exists() else []:
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            continue
        res = d.get("result")
        for r in (res.get("reviews") or []) if isinstance(res, dict) else []:
            index.setdefault(_sha(json.dumps(r, sort_keys=True, ensure_ascii=False).encode()), (p.stem, d.get("model")))
    # A clean extraction has no response cache: fall back to the provenance recorded in the shipped run manifests,
    # matched by the review's content hash, so a reused review keeps the model and call that actually wrote it.
    shipped: dict[str, tuple[str, str]] = {}
    for mf in sorted((CODE_DIR / "evaluation").glob("run_manifest_*.json")):
        try:
            for v in json.loads(mf.read_text(encoding="utf-8")).get("reviews", {}).values():
                if v.get("model") and v.get("review_sha256"):
                    shipped.setdefault(v["review_sha256"], (v.get("cache_key"), v["model"]))
        except (ValueError, OSError):
            continue
    out = {}
    for cid, r in sorted(reviews.items(), key=lambda kv: int(kv[0].split("_")[1]) if kv[0].split("_")[1].isdigit() else 0):
        h = _sha(json.dumps(r, sort_keys=True, ensure_ascii=False).encode())
        if h in index:
            (key, model), src = index[h], "local response cache"
        elif h in shipped:
            (key, model), src = shipped[h], "shipped run manifest"
        else:
            key, model, src = None, None, "unknown"
        out[cid] = {"review_sha256": h, "cache_key": key, "model": model, "provenance_from": src}
    return out


def build(summary: dict, reviews: dict[str, dict], output: Path, traces_dir: Path, mode: str) -> dict[str, Any]:
    traces = {p.name: _sha(p.read_bytes()) for p in sorted(traces_dir.glob("*.json"))}
    srcs = _review_sources(reviews)
    return {
        "mode": mode,
        "requests_file": summary["requests_file"],
        "requests": summary["requests"],
        "environment": {"python": platform.python_version(), "implementation": sys.implementation.name,
                        "packages": {p: _version(p) for p in PACKAGES}},
        "models": {"called_in_this_run": mode == "model",
                   "note": ("no model was called; review_models lists the models that wrote the reused reviews"
                            if mode != "model" else "settings used for this run's calls"),
                   "primary": SETTINGS.model, "vision": SETTINGS.vision_model, "fallbacks": list(SETTINGS.fallback_models),
                   "batch_size": SETTINGS.batch_size, "min_seconds_between_calls": SETTINGS.min_seconds_between_calls},
        "prompt": prompt_hashes(),
        "dataset": dataset_hashes(),
        "code": code_hashes(),
        "reviews": srcs,
        "review_models": _count(v["model"] or "not in local cache" for v in srcs.values()),
        "validation": summary.get("validation"),
        "output": {"file": output.name, "sha256": _sha(output.read_bytes()), "traces": len(traces),
                   "traces_sha256": _sha(json.dumps(traces, sort_keys=True).encode())},
    }


def _version(pkg: str) -> str | None:
    try:
        return metadata.version(pkg)
    except metadata.PackageNotFoundError:
        return None


def _count(xs) -> dict[str, int]:
    out: dict[str, int] = {}
    for x in xs:
        out[x] = out.get(x, 0) + 1
    return dict(sorted(out.items()))


def check(manifest: dict) -> list[str]:
    """Differences between the manifest and the files on disk now (empty = reproducible inputs)."""
    diffs = []
    for name, now in (("dataset", dataset_hashes()), ("code", code_hashes())):
        old = manifest.get(name, {})
        for k in sorted(set(old) | set(now)):
            if old.get(k) != now.get(k):
                diffs.append(f"{name}: {k} {'added' if k not in old else 'removed' if k not in now else 'changed'}")
    if manifest.get("prompt", {}).get("prompt_version") != prompt_hashes()["prompt_version"]:
        diffs.append("prompt: version changed (cached model answers will not be reused)")
    return diffs

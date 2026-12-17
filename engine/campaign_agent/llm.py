"""Provider-neutral model layer.

The agent only ever calls `LLM.generate_json(...)`. Which provider answers is
decided by the model name: `gemini-*` uses Google's Gemini API (free tier in
this submission), `claude-*` uses Anthropic's API. Every call is

* cached on disk by a hash of (model, prompt, media, schema), so re-runs are
  free and deterministic,
* retried with backoff when the provider rate-limits or has a server error,
* recorded in a usage ledger (calls and tokens per model) for usage_report.md.
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import SETTINGS


@dataclass
class Media:
    """An image or video to show the model."""

    path: Path
    mime_type: str
    label: str = ""  # shown to the model right before the file, e.g. "MEDIA m03 (file x.mp4)"

    @classmethod
    def from_path(cls, path: Path, label: str = "") -> "Media":
        ext = path.suffix.lower()
        mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
                ".mp4": "video/mp4", ".mov": "video/quicktime", ".webp": "image/webp"}.get(ext)
        if not mime:
            raise ValueError(f"unsupported media type: {path}")
        return cls(path, mime, label)

    def digest(self) -> str:
        return hashlib.sha256(self.path.read_bytes()).hexdigest()


@dataclass
class UsageLedger:
    """Thread-safe counters for the usage report."""

    calls: dict[str, int] = field(default_factory=dict)
    cached_calls: dict[str, int] = field(default_factory=dict)
    input_tokens: dict[str, int] = field(default_factory=dict)
    output_tokens: dict[str, int] = field(default_factory=dict)
    thinking_tokens: dict[str, int] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(self, model: str, inp: int, out: int, thinking: int, cached: bool) -> None:
        with self._lock:
            book = self.cached_calls if cached else self.calls
            book[model] = book.get(model, 0) + 1
            if not cached:
                self.input_tokens[model] = self.input_tokens.get(model, 0) + inp
                self.output_tokens[model] = self.output_tokens.get(model, 0) + out
                self.thinking_tokens[model] = self.thinking_tokens.get(model, 0) + thinking

    def to_dict(self) -> dict[str, Any]:
        models = sorted(set(self.calls) | set(self.cached_calls))
        return {
            m: {
                "calls": self.calls.get(m, 0),
                "cached_calls": self.cached_calls.get(m, 0),
                "input_tokens": self.input_tokens.get(m, 0),
                "output_tokens": self.output_tokens.get(m, 0),
                "thinking_tokens": self.thinking_tokens.get(m, 0),
            }
            for m in models
        }


class LLMError(RuntimeError):
    pass


class DailyQuotaExhausted(LLMError):
    """The provider's per-day request quota for this model is used up."""


class LLM:
    def __init__(self, model: str | None = None, cache_dir: Path | None = None) -> None:
        self.model = model or SETTINGS.model
        self.cache_dir = Path(cache_dir or SETTINGS.cache_dir) / "llm"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.usage = UsageLedger()
        self._pace_lock = threading.Lock()
        self._last_call = 0.0
        self._gemini = None
        self._anthropic = None
        self._uploaded: dict[str, Any] = {}
        self.exhausted: set[str] = set()
        self.used_keys: list[str] = []  # cache entries behind this run's answers (for the usage report)

    # ----------------------------------------------------------------- public
    def generate_json(self, system: str, prompt: str, schema: dict[str, Any],
                      media: list[Media] | None = None, model: str | None = None,
                      max_output_tokens: int = 8192) -> dict[str, Any]:
        """Ask the model for a JSON object that follows `schema`."""
        model = model or self.model
        media = media or []
        key = self._cache_key(model, system, prompt, schema, media)
        path = self.cache_dir / f"{key}.json"
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            made_by = data.get("model", model)
            # Reuse an answer written by a fallback model only while the requested model is unavailable.
            if made_by == model or model in self.exhausted:
                self.usage.add(made_by, 0, 0, 0, cached=True)
                self.used_keys.append(key)
                return data["result"]
            print(f"[llm] cached answer was written by fallback {made_by}; asking {model} again", flush=True)

        chain = [model] + [m for m in SETTINGS.fallback_models if m != model and m.split("-")[0] == model.split("-")[0]]
        last_exc: Exception | None = None
        for candidate in chain:
            if candidate in self.exhausted:
                continue
            if candidate != model and path.exists():
                data = json.loads(path.read_text(encoding="utf-8"))
                if data.get("model") == candidate:  # this fallback already answered it in an earlier attempt
                    self.usage.add(candidate, 0, 0, 0, cached=True)
                    self.used_keys.append(key)
                    return data["result"]
            try:
                if candidate.startswith("gemini"):
                    result, usage = self._call_gemini(candidate, system, prompt, schema, media, max_output_tokens)
                elif candidate.startswith("claude"):
                    result, usage = self._call_anthropic(candidate, system, prompt, schema, media, max_output_tokens)
                else:
                    raise LLMError(f"unknown model family: {candidate}")
            except DailyQuotaExhausted as exc:
                print(f"[llm] daily quota used up for {candidate}; trying the next model", flush=True)
                self.exhausted.add(candidate)
                last_exc = exc
                continue
            self.usage.add(candidate, usage["input"], usage["output"], usage["thinking"], cached=False)
            path.write_text(json.dumps({"model": candidate, "usage": usage, "result": result},
                                       ensure_ascii=False, indent=1), encoding="utf-8")
            self.used_keys.append(key)
            return result
        raise LLMError(f"all models exhausted: {chain}") from last_exc

    # ---------------------------------------------------------------- helpers
    @staticmethod
    def _cache_key(model: str, system: str, prompt: str, schema: dict, media: list[Media]) -> str:
        h = hashlib.sha256()
        for part in (model, system, prompt, json.dumps(schema, sort_keys=True)):
            h.update(part.encode("utf-8"))
            h.update(b"\x00")
        for m in media:
            h.update(m.label.encode("utf-8"))
            h.update(m.digest().encode())
        return h.hexdigest()[:32]

    def _pace(self) -> None:
        """Keep a minimum gap between calls so the free tier is not overrun."""
        with self._pace_lock:
            wait = SETTINGS.min_seconds_between_calls - (time.monotonic() - self._last_call)
            if wait > 0:
                time.sleep(wait)
            self._last_call = time.monotonic()

    @staticmethod
    def _parse_json(text: str) -> dict[str, Any]:
        text = (text or "").strip()
        if text.startswith("```"):
            text = text.strip("`")
            text = text[text.find("\n") + 1:] if "\n" in text else text
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end < 0:
            raise LLMError(f"model did not return JSON: {text[:200]}")
        return json.loads(text[start:end + 1])

    def _retrying(self, fn, *, is_retryable, attempts: int | None = None):
        # Each retry can count against a free daily request quota, so the number of attempts is capped.
        attempts = attempts or SETTINGS.max_attempts
        delay = 5.0
        for attempt in range(1, attempts + 1):
            self._pace()
            try:
                return fn()
            except Exception as exc:  # noqa: BLE001 - provider-specific classes checked by is_retryable
                if attempt == attempts or not is_retryable(exc):
                    raise
                sleep = min(delay, 90.0) + random.uniform(0, 2)
                print(f"[llm] retry {attempt}/{attempts - 1} after {type(exc).__name__}: sleeping {sleep:.0f}s", flush=True)
                time.sleep(sleep)
                delay *= 2

    # ----------------------------------------------------------------- gemini
    def _gemini_client(self):
        if self._gemini is None:
            from google import genai

            key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
            if not key:
                raise LLMError("GEMINI_API_KEY is not set (put it in code/.env)")
            from google.genai import types

            # A batched review takes ~2-4 minutes; never wait forever on a dropped connection.
            self._gemini = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=SETTINGS.request_timeout_ms))
        return self._gemini

    def _gemini_media_part(self, m: Media):
        from google.genai import types

        if m.mime_type.startswith("image/"):
            return types.Part.from_bytes(data=m.path.read_bytes(), mime_type=m.mime_type)
        # Videos go through the Files API and must finish processing before use.
        digest = m.digest()
        if digest not in self._uploaded:
            client = self._gemini_client()
            f = client.files.upload(file=str(m.path), config=types.UploadFileConfig(mime_type=m.mime_type))
            for _ in range(60):
                state = str(getattr(f, "state", "")).upper()
                if "ACTIVE" in state:
                    break
                if "FAILED" in state:
                    raise LLMError(f"video processing failed: {m.path.name}")
                time.sleep(3)
                f = client.files.get(name=f.name)
            self._uploaded[digest] = f
        return self._uploaded[digest]

    def _call_gemini(self, model, system, prompt, schema, media, max_output_tokens):
        from google.genai import errors, types

        client = self._gemini_client()
        contents: list[Any] = []
        for m in media:
            if m.label:
                contents.append(m.label)
            contents.append(self._gemini_media_part(m))
        contents.append(prompt)
        config = types.GenerateContentConfig(
            system_instruction=system,
            response_mime_type="application/json",
            response_json_schema=schema,
            max_output_tokens=min(max_output_tokens, 32000) if model.startswith("gemma") else max_output_tokens,
            temperature=0,
        )

        def retryable(exc: Exception) -> bool:
            if isinstance(exc, errors.ServerError) or "timeout" in type(exc).__name__.lower():
                return True
            return isinstance(exc, errors.ClientError) and getattr(exc, "code", None) in (408, 429)

        def call():
            try:
                return client.models.generate_content(model=model, contents=contents, config=config)
            except errors.ClientError as exc:
                # A per-day quota will not recover by waiting: switch models instead.
                if getattr(exc, "code", None) == 429 and "PerDay" in str(exc):
                    raise DailyQuotaExhausted(str(exc)[:300]) from exc
                raise

        resp = self._retrying(call, is_retryable=retryable)
        meta = resp.usage_metadata
        usage = {
            "input": (meta.prompt_token_count or 0) if meta else 0,
            "output": (meta.candidates_token_count or 0) if meta else 0,
            "thinking": (meta.thoughts_token_count or 0) if meta else 0,
        }
        return self._parse_json(resp.text), usage

    # -------------------------------------------------------------- anthropic
    def _call_anthropic(self, model, system, prompt, schema, media, max_output_tokens):
        """Optional path for a Claude key. Videos are not sent (Claude takes images only)."""
        import base64

        import anthropic

        if self._anthropic is None:
            self._anthropic = anthropic.Anthropic()
        content: list[dict[str, Any]] = []
        for m in media:
            if m.label:
                content.append({"type": "text", "text": m.label})
            if m.mime_type.startswith("image/"):
                content.append({"type": "image", "source": {"type": "base64", "media_type": m.mime_type,
                                                            "data": base64.b64encode(m.path.read_bytes()).decode()}})
        content.append({"type": "text", "text": prompt + "\n\nReturn only a JSON object matching this JSON Schema:\n"
                        + json.dumps(schema)})

        def retryable(exc: Exception) -> bool:
            return isinstance(exc, (anthropic.RateLimitError, anthropic.InternalServerError, anthropic.APIConnectionError))

        resp = self._retrying(
            lambda: self._anthropic.messages.create(model=model, max_tokens=max_output_tokens, system=system,
                                                    messages=[{"role": "user", "content": content}]),
            is_retryable=retryable,
        )
        text = "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")
        usage = {"input": resp.usage.input_tokens, "output": resp.usage.output_tokens, "thinking": 0}
        return self._parse_json(text), usage

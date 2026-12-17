"""Token-aware adaptive batching for the review calls.

Fixed batches of N requests ignore that evidence packs differ about threefold in size. Batches are planned by
estimated tokens instead:

* input tokens  = (system prompt + worked examples + packs) characters x TOKENS_PER_CHAR. 0.32 is the upper end of
  0.27-0.32 measured on the cached calls (input tokens reported by the API / prompt characters);
* output tokens = OUT_TOKENS_PER_CASE per request (upper end of the measured 300-1,300 per review, thinking
  included), so a batch never runs into max_output_tokens and gets truncated;
* a batch closes when the next pack would pass MAX_INPUT_TOKENS or the output budget, or MAX_CASES
  (CAMPAIGN_BATCH_SIZE) is reached.
  Order is kept, so the same inputs give the same batches and the same cache keys;
* pacing: on top of the requests-per-minute gap, the next call waits until the tokens sent in the last minute
  stay under the free tier's tokens-per-minute limit;
* failure: a batch whose answer is malformed, truncated or missing reviews is split in half and each half retried
  (up to MAX_SPLITS levels), instead of dropping all of its cases to the code fallback. A quota error is not
  retried by splitting: the model chain's fallback handles it.
"""
from __future__ import annotations

import json
import math
import os

from .config import SETTINGS

TOKENS_PER_CHAR = float(os.getenv("CAMPAIGN_TOKENS_PER_CHAR", "0.32"))
OUT_TOKENS_PER_CASE = int(os.getenv("CAMPAIGN_OUT_TOKENS_PER_CASE", "1500"))
MAX_OUTPUT_TOKENS = int(os.getenv("CAMPAIGN_MAX_OUTPUT_TOKENS", "60000"))
MAX_INPUT_TOKENS = int(os.getenv("CAMPAIGN_MAX_INPUT_TOKENS", "160000"))
MAX_CASES = SETTINGS.batch_size  # CAMPAIGN_BATCH_SIZE, one setting shared with the run manifest
TPM_LIMIT = int(os.getenv("CAMPAIGN_TPM_LIMIT", "250000"))
MAX_SPLITS = 3


def pack_tokens(pack) -> int:
    return math.ceil(len(json.dumps(pack.pack, ensure_ascii=False, separators=(",", ":"))) * TOKENS_PER_CHAR)


def fixed_tokens() -> int:
    from .config import SETTINGS
    from .reviewer import SYSTEM, _examples
    return math.ceil((len(SYSTEM) + len(_examples(SETTINGS.dataset_dir)) + 400) * TOKENS_PER_CHAR)


def plan(packs: list, base: int | None = None) -> list[list]:
    base = fixed_tokens() if base is None else base
    max_cases = max(1, min(MAX_CASES, MAX_OUTPUT_TOKENS // OUT_TOKENS_PER_CASE))
    batches, cur, tok = [], [], base
    for p in packs:
        t = pack_tokens(p)
        if cur and (tok + t > MAX_INPUT_TOKENS or len(cur) >= max_cases):
            batches.append(cur)
            cur, tok = [], base
        cur.append(p)
        tok += t
    if cur:
        batches.append(cur)
    return batches


def batch_tokens(batch: list, base: int | None = None) -> int:
    return (fixed_tokens() if base is None else base) + sum(pack_tokens(p) for p in batch)


class TokenPacer:
    """Keep the tokens sent within any 60 s window under the tokens-per-minute limit."""

    def __init__(self, limit: int = TPM_LIMIT) -> None:
        self.limit, self.sent = limit, []

    def wait_for(self, tokens: int, now: float) -> float:
        self.sent = [(t, n) for t, n in self.sent if now - t < 60]
        used = sum(n for _, n in self.sent)
        if used + tokens <= self.limit or not self.sent:
            return 0.0
        return max(0.0, 60 - (now - self.sent[0][0]))

    def record(self, tokens: int, now: float) -> None:
        self.sent.append((now, tokens))


def review_adaptive(review_fn, batch: list, depth: int = 0, log=print) -> dict:
    """Call review_fn(batch); on a malformed or incomplete answer split the batch and retry the halves."""
    from .llm import LLMError
    want = {p.request.case_id for p in batch}
    try:
        got = review_fn(batch)
    except LLMError:
        raise
    except Exception as exc:  # malformed JSON, truncation, schema errors
        got, err = {}, f"{type(exc).__name__}: {str(exc)[:120]}"
    else:
        err = None
    missing = [p for p in batch if p.request.case_id not in got]
    if not missing:
        return got
    if depth >= MAX_SPLITS or len(batch) == 1:
        log(f"[batch] {len(missing)} reviews still missing after {depth} splits ({err or 'incomplete answer'}); "
            f"code fallback for {[p.request.case_id for p in missing][:5]}")
        return {k: v for k, v in got.items() if k in want}
    log(f"[batch] {err or f'{len(missing)} of {len(batch)} reviews missing'}; splitting {len(missing)} cases in two")
    half = len(missing) // 2 or 1
    out = {k: v for k, v in got.items() if k in want}
    for part in (missing[:half], missing[half:]):
        if part:
            out.update(review_adaptive(review_fn, part, depth + 1, log))
    return out

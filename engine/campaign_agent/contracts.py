"""Booking contracts: read the signed terms written into ad-limit records.

Most ad limits are plain spend ceilings. Some carry a signed contract in their
`reason` text that changes how money may be booked:

* indivisible block  - "Signed indivisible booking ... $75 total ... No partial placement."
                       The whole block is bought at its quoted price or not at all.
* reservation terms  - "Signed account finance terms for this full $135 booking.
                       Contribution is $6.30 per qualifying order ..."
                       A full-budget alternative with its own value per outcome.

These records are the client's own contract wording, so they are parsed
exactly; the booking choice itself is then computed by `allocator.book_contracts`.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

_PRICE = re.compile(r"\$([\d,]+(?:\.\d+)?)")
_CONTRIB = re.compile(r"[Cc]ontribution is \$([\d,]+(?:\.\d+)?) per qualifying")


@dataclass(frozen=True)
class Contract:
    kind: str                 # "indivisible_block" | "reservation"
    limit_id: str
    price_usd: float          # full price of the booking
    contribution_usd: float | None = None  # per qualifying outcome, before incentives
    text: str = ""


def read_contract(limit: dict | None) -> Contract | None:
    """Return the signed contract carried by an ad-limit row, if any."""
    if not limit or limit.get("max_spend_usd") is None:
        return None
    reason = limit.get("reason") or ""
    low = reason.lower()
    price = float(limit["max_spend_usd"])
    if low.startswith("signed") and ("indivisible" in low or "no partial placement" in low):
        return Contract("indivisible_block", limit["limit_id"], price, None, reason)
    m = _CONTRIB.search(reason)
    if low.startswith("signed") and "finance terms" in low and m:
        return Contract("reservation", limit["limit_id"], price, float(m.group(1).replace(",", "")), reason)
    return None

"""Does the blocked ad actually break the requirement it is blocked for?

A compliance block has two claims: the requirement (checked in requirements.py) and the conflict, the model's
description of what the ad shows. This module checks the conflict against evidence the review model did not write:

* the ad's own media files, deliveries and video segment reports (dataset records, cutoff-filtered);
* the creative observation record (creative_notes.json), written by a separate vision call before any review.

States:
  DISPROVED  a checkable fact in the conflict is false: every media file it names belongs to other ads, it names
             a delivery or segment report of another ad, or it states a played window ("delivery_2090 played
             00:00-00:05.2") that differs from what that delivery actually served (segments merged when they touch
             or overlap; gaps kept). The block is rejected: it cannot remove the ad from the plan.
             It is also DISPROVED when what the conflict says the ad IS (the part before "rather than", "instead of",
             ...) contradicts the ad's record: its media type (text only, single image, carousel), its CTA button,
             or the script its copy is written in.
  VERIFIED   nothing is contradicted, and the records independently establish what the conflict says: either a
             checkable fact about the ad matches (played window, media type, CTA, copy language), or at least half of
             the conflict's content words that are not taken from the requirement itself appear in the ad's record
             (media notes, copy, CTA). Words the conflict says are absent ("no logo", "without the badge") are not
             counted: finding them in the record would contradict the claim, not support it.
             A checkable fact establishes the violation only when it is about what the requirement governs: a true
             CTA label proves nothing about a requirement on shipping timing, so a correct but irrelevant fact
             cannot carry an unrelated (possibly invented) claim into a block. Such facts are listed as checked but
             not relevant, and the block is judged on the rest of its description.
  UNCERTAIN  nothing is contradicted, but the records do not establish the description. The assembler holds the
             pair: the ad stays unfunded and its budget stays unallocated instead of moving to another ad, so an
             unsupported claim can neither authorize risky spending nor redirect money. The case is listed for review.
"""
from __future__ import annotations

import json
import re
from typing import Any

MEDIA = re.compile(r"\bm\d{2,3}\b")
DELIVERY = re.compile(r"\bdelivery_\d+\b")
SEGMENT = re.compile(r"\bvideo-segment_\d+\b")
_CLOCK = r"(\d{1,2}):(\d{2}(?:\.\d+)?)"
PLAYED = re.compile(r"(delivery_\d+)?[^.;]{0,60}?\b(?:played|plays|playing|ran|served)\b[^.;0-9]{0,30}?"
                    + _CLOCK + r"\s*(?:–|-|to)\s*" + _CLOCK)
WORD = re.compile(r"[a-z][a-z0-9-]{3,}")
STOP = set("""that this with from have does uses shows using shown which while their there into rather than only also
about other image video frame scene text instead placement required requirement limit cited footage played served
delivery segment opening opener shot shots show appears appear visible before after until uses used none neither
showing displays display displayed contains contain includes include lacks lacking omits omitting omitted falls
through whereas without being whose plays opens featuring depicting promotes promote focuses serves reads directs
copy wording another cannot during covering instead
""".split())  # function words and generic verbs: they say how the ad is described, not what it shows
TOL_S = 0.15
SUPPORT = 0.5

# What the conflict says the ad is comes before a contrast ("... rather than the required ...").
_CONTRAST = re.compile(r"\b(?:rather than|instead of|whereas|as opposed to|in place of)\b", re.I)
_FORMATS = (  # claim pattern -> media kind (data.DataStore.media_kind) that makes it true
    (re.compile(r"\btext[- ]only\b", re.I), "text only"),
    (re.compile(r"\b(?:carousel|multi-image|multiple images|swipe gallery)\b", re.I), "carousel"),
    (re.compile(r"\b(?:single|stand-alone|standalone|static|still)\s+(?:image|picture|photo|tile)\b", re.I), "image"),
)
_CTA = re.compile(r"\b(?:uses|has|shows|carries|with)\s+(?:the|a|an)\s+[\"'“]?([A-Za-z][A-Za-z ]{1,24}?)[\"'”]?\s+"
                  r"(?:button|CTA|call[- ]to[- ]action)\b")
_SCRIPTS = {"telugu": (0x0C00, 0x0C7F), "hindi": (0x0900, 0x097F), "marathi": (0x0900, 0x097F),
            "tamil": (0x0B80, 0x0BFF), "kannada": (0x0C80, 0x0CFF), "malayalam": (0x0D00, 0x0D7F),
            "bengali": (0x0980, 0x09FF), "gujarati": (0x0A80, 0x0AFF), "punjabi": (0x0A00, 0x0A7F)}
_LANG = re.compile(r"\b(english|" + "|".join(_SCRIPTS) + r")(?:[- ]language)?\s+(?:body\s+|ad\s+)?"
                   r"(?:copy|text|caption|headline)\b", re.I)
_ABSENT = re.compile(r"\b(?:no|not|without|lacks|lacking|missing|omits|omitting|absent|never)\b((?:\W+\w+){1,3})", re.I)


# What a requirement must be about for a checked fact to bear on it (a fact true of the ad but about something the
# requirement does not govern establishes nothing about the requirement).
_CTA_LABELS = ("learn more", "shop now", "book now", "sign up", "order now", "buy now", "download", "install now",
               "get offer", "apply now", "contact us", "subscribe", "watch more", "send message", "get quote",
               "see menu", "get directions", "call now", "play game", "listen now", "donate now", "get started")
_TOPIC = {
    "CTA": re.compile(r"\b(?:cta|call[- ]to[- ]action|button|" + "|".join(_CTA_LABELS) + r")\b", re.I),
    "media type": re.compile(r"\b(?:text[- ]only|carousel|images?|photos?|pictures?|static|still|videos?|footage|"
                             r"tiles?|gallery|format|cards?|slides?|swipe)\b", re.I),
    "copy language": re.compile(r"\b(?:language|script|english|translat\w*|" + "|".join(_SCRIPTS) + r")\b", re.I),
    "played window": re.compile(r"\b(?:seconds?|secs?|\d+(?:\.\d+)?\s?s|\d+-second|frames?|opening|opener|first|"
                                r"final|last|end|ending|start|beginning|footage|clip|cut|crop\w*|segments?|scenes?|"
                                r"shots?|played|plays?|playback|minutes?|duration|timestamps?|slot|screen|on-screen|"
                                r"visible|visibly|shown|appears?|seen|watch\w*)\b", re.I),
}


def _relevant(fact: str, requirement_text: str) -> bool:
    topic = "played window" if fact.startswith("played window") else fact.split(":", 1)[0]
    pat = _TOPIC.get(topic)
    return bool(pat and pat.search(requirement_text or ""))


def _language_of(copy: str) -> str | None:
    """'english' for Latin-script copy, the language for an Indic script, None when unclear."""
    letters = [c for c in copy if c.isalpha()]
    if not letters:
        return None
    for lang, (lo, hi) in _SCRIPTS.items():
        if sum(lo <= ord(c) <= hi for c in letters) / len(letters) > 0.5:
            return "hindi" if lang == "marathi" else lang
    return "english" if sum(c.isascii() for c in letters) / len(letters) > 0.8 else None


def _record_facts(text: str, ad_view: dict | None) -> tuple[list[str], list[str]]:
    """Check what the conflict says the ad IS against the ad's record. Returns (matches, contradictions)."""
    if not ad_view:
        return [], []
    head = _CONTRAST.split(text, maxsplit=1)[0]
    ok, bad = [], []
    kind = ad_view.get("media")
    for pat, want in _FORMATS:
        if kind and pat.search(head):
            (ok if kind == want else bad).append(f"media type: claim says {want}, record says {kind}")
    m = _CTA.search(head)
    if m and ad_view.get("cta"):
        said, has = m.group(1).strip().lower(), str(ad_view["cta"]).strip().lower()
        (ok if said == has else bad).append(f"CTA: claim says {m.group(1).strip()!r}, record says {ad_view['cta']!r}")
    m = _LANG.search(head)
    lang = _language_of(str(ad_view.get("copy") or ""))
    if m and lang:
        said = "hindi" if m.group(1).lower() == "marathi" else m.group(1).lower()
        (ok if said == lang else bad).append(f"copy language: claim says {m.group(1)}, record script is {lang}")
    return ok, bad


def merge(windows: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Union of served windows: overlapping or touching windows merge; gaps stay (discontinuous playback)."""
    out: list[list[float]] = []
    for a, b in sorted(windows):
        if out and a <= out[-1][1] + 0.05:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(a, b) for a, b in out]


def _secs(m: str, s: str) -> float:
    return int(m) * 60 + float(s)


def check(block: dict, ad_view: dict | None, segment_groups: list[dict], requirement_text: str) -> dict[str, Any]:
    ad = block.get("ad_variant_id")
    text = block.get("conflict") or ""
    notes = (ad_view or {}).get("creative_inspection") or []
    own_media = {n.get("media_id") for n in notes if n.get("media_id")}
    groups = [g for g in segment_groups if g.get("ad") == ad]
    own_deliveries = {g["delivery"] for g in groups}
    own_segments = {s["id"] for g in groups for s in g["segments"]}
    all_deliveries = {g["delivery"] for g in segment_groups}
    all_segments = {s["id"] for g in segment_groups for s in g["segments"]}
    problems, checked = [], []

    cited_media = set(MEDIA.findall(text))
    if cited_media and own_media:
        if not cited_media & own_media:
            problems.append(f"names {sorted(cited_media)}, none of which belongs to {ad} (its media: {sorted(own_media)})")
        else:
            checked.append(f"media {sorted(cited_media & own_media)} belong to {ad}")
    foreign_del = {d for d in DELIVERY.findall(text) if d in all_deliveries and d not in own_deliveries}
    if foreign_del:
        problems.append(f"cites {sorted(foreign_del)}, deliveries of another ad")
    foreign_seg = {s for s in SEGMENT.findall(text) if s in all_segments and s not in own_segments}
    if foreign_seg:
        problems.append(f"cites {sorted(foreign_seg)}, segment reports of another ad")
    for m in PLAYED.finditer(text):
        did = m.group(1)
        gs = [g for g in groups if g["delivery"] == did] if did else groups
        if not gs or (not did and len(gs) != 1):
            continue
        served = merge([(s["start_ms"] / 1000, s["end_ms"] / 1000) for g in gs for s in g["segments"]])
        claim = (_secs(m.group(2), m.group(3)), _secs(m.group(4), m.group(5)))
        lo, hi = served[0][0], served[-1][1]
        if abs(claim[0] - lo) > TOL_S or abs(claim[1] - hi) > TOL_S:
            problems.append(f"claims {did or ad} played {claim[0]:g}-{claim[1]:g}s; served windows were "
                            + ", ".join(f"{a:g}-{b:g}s" for a, b in served))
        else:
            checked.append(f"played window {claim[0]:g}-{claim[1]:g}s matches the served segments"
                           + (f" (gaps: {len(served) - 1})" if len(served) > 1 else ""))

    facts_ok, facts_bad = _record_facts(text, ad_view)
    problems += facts_bad  # a false fact disproves the claim whatever it is about
    checked += facts_ok
    # Only facts about what the requirement governs can establish the violation.
    facts_ok = [f for f in facts_ok if _relevant(f, requirement_text)]
    played_ok = [c for c in checked if c.startswith("played window") and _relevant(c, requirement_text)]
    irrelevant = [c for c in checked if (c.startswith(("played window", "CTA:", "media type:", "copy language:"))
                                         and not _relevant(c, requirement_text))]
    checked = [c if c not in irrelevant else c + " (true, but not about this requirement; not counted)" for c in checked]

    record = (json.dumps(notes, ensure_ascii=False) + " " + str((ad_view or {}).get("copy") or "") + " "
              + str((ad_view or {}).get("cta") or "")).lower()
    req_words = set(WORD.findall((requirement_text or "").lower()))
    absent = {w for m in _ABSENT.finditer(text.lower()) for w in WORD.findall(m.group(1))}
    words = sorted({w for w in WORD.findall(text.lower()) if w not in STOP and w not in req_words and w not in absent
                    and not MEDIA.fullmatch(w) and not w.startswith(("delivery_", "video-segment", "ad_"))})
    found = [w for w in words if w in record]
    support = len(found) / len(words) if words else 0.0
    # Record words establish the description only if the description is about the requirement's subject: it must
    # share at least one content word with the requirement ("a Secret Santa poster" is true of an ad but says
    # nothing about a rule on shipping confirmations).
    on_topic = bool({w for w in WORD.findall(text.lower()) if w not in STOP} & {w for w in req_words if w not in STOP})

    if problems:
        state = "DISPROVED"
    elif (words and support >= SUPPORT and on_topic) or facts_ok or played_ok:
        state = "VERIFIED"
    else:
        state = "UNCERTAIN"
    established_by = facts_ok + played_ok + (
        [f"record support {support:.2f} ({len(found)} of {len(words)} description words found in the ad's record)"]
        if words and support >= SUPPORT and on_topic else [])
    return {"state": state, "problems": problems, "checked": checked, "on_topic": on_topic,
            "established_by": established_by if state == "VERIFIED" else [],
            "record_support": round(support, 2), "record_words_found": found, "record_words_missing":
            [w for w in words if w not in found]}

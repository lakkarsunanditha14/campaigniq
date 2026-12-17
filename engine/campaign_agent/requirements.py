"""Requirement registry: every requirement a compliance block may cite, with an ID and its source.

Sources, as of the request's cutoff:
  question                      sentences of the request text            ids  Q.s1, Q.s2, ...
  ad limits of the case scopes  sentences of each limit's reason text     ids  ad-limit_820.s2, ...

A limit is CURRENT for its (ad, scope) when it is the latest one effective and reported by as_of; earlier
limits for the same pair are SUPERSEDED, and limits that take effect after as_of never enter the registry.

A compliance block (the model saying "this funded pair breaks requirement X") is classified by matching its quote
against the registry:

  verbatim      the whole quote (normalised) is inside one requirement sentence, or a run of sentences, of the source
  paraphrased   no verbatim match, but one sentence of the cited source covers >= 75% of the quote's words, with
                the same negations; accepted, and the canonical sentence replaces the model's wording in the trace
  partial       only the start of the quote is in a source sentence: the rest was altered or invented; also a quote
                that contains a whole source sentence plus words of its own (an appended restriction)
  reversed      the quote matches a sentence's words but not its negations (e.g. "may show" vs "may not show"), or
                it is cut out of a sentence after a negation in the same clause that governs it ("Show a price."
                taken from "Under no circumstances may the advertisement show a price."), or a paraphrase swaps an
                action for its opposite ("must hide the disclaimer" for "must show the disclaimer": the polarity,
                negations plus negative actions such as hide/remove/omit, differs)
  scope_omitted the quote is a verbatim piece of a sentence that starts or ends inside a clause, so it drops part of
                the requirement's scope ("must mention free shipping" from "... free shipping in Canada."), or a
                negation elsewhere in the sentence may govern it
  condition_omitted  the dropped part of the sentence carries a condition ("if", "when", "until", "only", ...), so the
                quote states the rule without the condition under which it applies
  exception_omitted  the quote is part of a sentence whose dropped part carries an exception
                ("unless", "except", "is fine", ...), so the quote states the rule without its exception
  outdated      the quote matches only a SUPERSEDED limit for the blocked pair (a later limit replaced it)
  irrelevant    the quote matches a current limit of a different ad or scope, and the blocked pair's own
                current limit does not carry the same requirement
  fabricated    the quote is not found in the question or in any limit visible at as_of

Only verbatim and paraphrased blocks can remove a funded pair. scope_omitted and condition_omitted quotes come from a
real requirement but leave out what limits it: they cannot remove a pair, but the pair is held for review (unfunded,
its money unallocated) because whether the requirement applies cannot be decided from the quote. Every other status
is rejected. Every block keeps the requirement ID and source
reference it was matched to, so a reviewer can open the exact sentence.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z\"“'(])")
_WORD = re.compile(r"[a-z0-9]+")
_STOP = {"the", "and", "for", "with", "this", "that", "are", "was", "its", "their", "any", "all", "from", "into",
         "only", "one", "per", "a", "an", "of", "to", "in", "on", "at", "or", "be", "is", "it", "by", "as",
         # requirement verbs and connectives that paraphrases swap freely; they carry no content of their own
         "need", "needs", "require", "requires", "required", "must", "should", "plus", "also", "has", "have"}


def _norm(s: str) -> str:
    return " ".join(_WORD.findall((s or "").lower().replace("’", "'")))


def _words(s: str) -> list[str]:
    return [w for w in _WORD.findall((s or "").lower()) if w not in _STOP and len(w) > 1]


@dataclass(frozen=True)
class Requirement:
    req_id: str
    source: str            # "question" or a limit id
    text: str
    ad: str | None = None
    scope: str | None = None
    current: bool = True   # False for a superseded limit


def build_registry(question: str, limits: list[dict]) -> list[Requirement]:
    """limits: the case's ad-limit views (id, ad, scope, effective_on, reason), all visible at as_of."""
    reg = [Requirement(f"Q.s{i}", "question", s.strip()) for i, s in enumerate(_SENT.split(question or ""), 1) if s.strip()]
    latest: dict[tuple, str] = {}
    for l in sorted(limits, key=lambda l: (l.get("effective_on") or "", l["id"])):
        latest[(l["ad"], l["scope"])] = l["id"]
    for l in limits:
        cur = latest.get((l["ad"], l["scope"])) == l["id"]
        for i, s in enumerate(_SENT.split(l.get("reason") or ""), 1):
            if s.strip():
                reg.append(Requirement(f"{l['id']}.s{i}", l["id"], s.strip(), l["ad"], l["scope"], cur))
    return reg


_NEG = {"not", "no", "never", "without", "nor", "cannot", "outside", "excluded", "exclude", "excludes",
        "forbidden", "prohibited", "prohibits", "avoid", "isn", "don", "doesn", "mustn", "shouldn"}
_EXCEPTION = re.compile(r"\b(unless|except|excluding|other than|only if|as long as|provided that|is fine|are fine|"
                        r"is allowed|are allowed|is acceptable|are acceptable|may still|still qualif\w*)\b", re.I)


# Actions that undo or withhold something: "hide the disclaimer" says the opposite of "show the disclaimer".
_NEG_ACTION = {"hide", "hides", "hidden", "remove", "removes", "removed", "omit", "omits", "omitted", "conceal",
               "conceals", "drop", "drops", "delete", "deletes", "exclude", "excludes", "excluded", "ban", "bans",
               "banned", "forbid", "forbids", "forbidden", "prohibit", "prohibits", "prohibited", "block", "blocks",
               "skip", "skips", "strip", "strips", "suppress", "suppresses", "mask", "masks", "blur", "blurs",
               "disable", "disables", "invisible", "avoid", "avoids", "stop", "stops", "never", "not", "no",
               "without", "nor", "cannot", "isn", "don", "doesn", "mustn", "shouldn"}
_CONDITION = re.compile(r"\b(if|when|whenever|once|until|unless|after|before|while|during|provided|only|as soon as|"
                        r"as long as|in case|where)\b", re.I)
_CLAUSE_PUNCT = re.compile(r"[,;:()\u2013\u2014]|\s-\s")
_ARTICLES = {"the", "a", "an", "this", "that", "these", "those"}
_CLAUSE_WORDS = {"but", "whereas", "however", "although", "though", "while"}


def _polarity(s: str) -> int:
    words = _WORD.findall((s or "").lower().replace("’", "'").replace("n't", " not"))
    return sum(w in _NEG_ACTION for w in words) % 2


def _clause_starts(raw: str) -> tuple[set[int], int]:
    """Word indexes (in _norm's tokenisation) where a clause starts, and the number of words."""
    starts, n = {0}, 0
    for piece in _CLAUSE_PUNCT.split((raw or "").lower().replace("’", "'")):
        if n:
            starts.add(n)
        for w in _WORD.findall(piece):
            if w in _CLAUSE_WORDS:
                starts.add(n)
            n += 1
    return starts, n


def _neg(s: str) -> int:
    return sum(w in _NEG for w in _WORD.findall((s or "").lower().replace("’", "'").replace("n't", " not")))


_NEG_REACH = 3  # a negation this many words or fewer before the quoted words governs them, even across a comma


def _position(q: str, t: str) -> tuple[int, int] | None:
    """Word span [start, end) of the normalised quote q inside the normalised sentence t."""
    at = (" " + t + " ").find(" " + q + " ")
    if at < 0:
        return None
    s = len(t[:at].split())
    return s, s + len(q.split())


def _negated_before(q: str, t: str, raw: str | None = None) -> bool:
    """True when the normalised quote q sits inside sentence t after a negation that governs it: one within
    _NEG_REACH words, or anywhere earlier in the same clause ("Under no circumstances may the ad show a price")."""
    pos = _position(q, t)
    if pos is None:
        return False
    words = t.split()
    if _neg(" ".join(words[:pos[0]][-_NEG_REACH:])) > 0:
        return True
    starts, _ = _clause_starts(raw if raw is not None else t)
    clause_start = max(b for b in starts if b <= pos[0])
    return _neg(" ".join(words[clause_start:pos[0]])) > 0


def _fragment_status(q: str, t: str, raw: str) -> str | None:
    """For a verbatim quote that is only part of its sentence: what the dropped words take away, if anything."""
    pos = _position(q, t)
    if pos is None or q == t:
        return None
    words = t.split()
    dropped = " ".join(words[:pos[0]] + ["..."] + words[pos[1]:])
    if _EXCEPTION.search(dropped):
        return "exception_omitted"
    if _CONDITION.search(dropped):
        return "condition_omitted"
    starts, n = _clause_starts(raw)
    # Leaving out only an article ("banner must not ..." from "The banner must not ...") drops nothing.
    s0 = max(b for b in starts if b <= pos[0])
    e0 = min([b for b in starts if b >= pos[1]] + [n])
    if any(w not in _ARTICLES | _CLAUSE_WORDS | {"and", "or"} for w in words[s0:pos[0]] + words[pos[1]:e0]):
        return "scope_omitted"
    contrast = words[pos[0]] in _CLAUSE_WORDS or (pos[0] > 0 and words[pos[0] - 1] in _CLAUSE_WORDS)
    if _neg(" ".join(words[:pos[0]])) > 0 and _neg(q) == 0 and not contrast:
        return "scope_omitted"  # a negation in an earlier clause may govern the quoted words ("..., but" starts anew)
    return None


def _match(quote: str, r: Requirement) -> str | None:
    q, t = _norm(quote), _norm(r.text)
    if not q:
        return None
    if q in t and _position(q, t):
        if _negated_before(q, t, r.text):
            return "reversed"
        return _fragment_status(q, t, r.text) or "verbatim"
    if len(q) > 40 and q[:40] in t:
        return "partial"
    if t and (" " + t + " ") in (" " + q + " "):  # the whole sentence plus words the source does not contain
        # added words that flip it ("Do not " + the rule) reverse it; any other addition is an invented restriction
        return "reversed" if _polarity(quote) != _polarity(r.text) else "partial"
    qw = _words(quote)
    if len(qw) >= 4:
        tw = set(_words(r.text))
        if sum(w in tw for w in qw) / len(qw) >= 0.75:
            if (_neg(quote) > 0) != (_neg(r.text) > 0) or _polarity(quote) != _polarity(r.text):
                return "reversed"
            if _EXCEPTION.search(r.text) and not _EXCEPTION.search(quote):
                return "exception_omitted"
            return "paraphrased"
    return None


_ELLIPSIS = re.compile(r"\s*(?:\.\.\.|…)\s*")


def _spans(quote: str, registry: list[Requirement]) -> list[tuple[str, Requirement]]:
    """Quotes built from several sentences of one source, adjacent or not ("A. ... C." or "A. C."). Every fragment
    must be verbatim inside a sentence of that source, in order. The merged requirement's id names the sentences
    used (ad-limit_665.s2-s4 for a run, ad-limit_801.s2+s5 when sentences are skipped). If a skipped sentence
    carries an exception, the quote is "exception_omitted"."""
    frags = [f for part in _ELLIPSIS.split(quote or "") for f in _SENT.split(part) if _norm(f)]
    if len(frags) < 2:
        return []
    by_src: dict[str, list[Requirement]] = {}
    for r in registry:
        by_src.setdefault(r.source, []).append(r)
    out = []
    for src, rs in by_src.items():
        idx, pos, negated = [], 0, False
        for f in frags:
            nf = _norm(f)
            j = next((k for k in range(pos, len(rs)) if nf in _norm(rs[k].text)), None)
            if j is None:
                break
            if _negated_before(nf, _norm(rs[j].text), rs[j].text):
                negated = True
            if not idx or j != idx[-1]:
                idx.append(j)
            pos = j
        else:
            used = [rs[k] for k in idx]
            skipped = [rs[k] for k in range(idx[0], idx[-1] + 1) if k not in idx]
            nums = [r.req_id.rsplit(".s", 1)[1] for r in used]
            contiguous = idx == list(range(idx[0], idx[-1] + 1))
            base = used[0].req_id.rsplit(".s", 1)[0]
            rid = (f"{base}.s{nums[0]}-s{nums[-1]}" if contiguous else f"{base}.s" + "+s".join(nums)) if len(used) > 1 \
                else used[0].req_id
            status = ("reversed" if negated else
                      "exception_omitted" if any(_EXCEPTION.search(r.text) for r in skipped) else "verbatim")
            a = used[0]
            out.append((status, Requirement(rid, src, " ... ".join(r.text for r in used) if not contiguous
                                            else " ".join(r.text for r in used), a.ad, a.scope, a.current)))
    return out


def classify(block: dict, registry: list[Requirement]) -> dict:
    """Return {"status", "requirement_id", "requirement_text", "source"} for one compliance block."""
    src = (block.get("requirement_source") or "").strip()
    quote = block.get("requirement_quote") or ""
    pair = (block.get("ad_variant_id"), block.get("scope_id"))
    hits = [(m, r) for r in registry if (m := _match(quote, r))] + _spans(quote, registry)
    rank = {"verbatim": 0, "paraphrased": 1, "condition_omitted": 2, "scope_omitted": 3, "exception_omitted": 4,
            "reversed": 5, "partial": 6}

    def best(cands):
        return min(cands, key=lambda mr: (rank[mr[0]], -len(mr[1].text), mr[1].req_id)) if cands else None

    def out(status, mr=None):
        return {"status": status, "requirement_id": mr[1].req_id if mr else None,
                "requirement_text": mr[1].text if mr else None, "source": mr[1].source if mr else src or None}

    if src.lower() == "question":
        h = best([mr for mr in hits if mr[1].source == "question"])
        return out(h[0], h) if h else out("fabricated")
    own_current = [mr for mr in hits if mr[1].source != "question" and (mr[1].ad, mr[1].scope) == pair and mr[1].current]
    cited = [mr for mr in hits if mr[1].source == src]
    if cited:
        r = best(cited)[1]
        if (r.ad, r.scope) == pair and r.current:
            return out(*(lambda h: (h[0], h))(best(cited)))
        if own_current:  # cited another pair's or an older limit, but the pair's own current limit says the same
            h = best(own_current)
            return {**out(h[0], h), "note": f"cited {src}; the same requirement is in the pair's current limit {h[1].source}"}
        if (r.ad, r.scope) == pair and not r.current:
            return out("outdated", best(cited))
        return out("irrelevant", best(cited))
    if own_current:
        h = best(own_current)
        return {**out(h[0], h), "note": f"cited {src or 'no source'}; found in the pair's current limit {h[1].source}"}
    other = best([mr for mr in hits if mr[1].source != "question"])
    if other:
        return out("outdated" if (other[1].ad, other[1].scope) == pair else "irrelevant", other)
    return out("fabricated")


ACCEPTED = ("verbatim", "paraphrased")
REVIEW = ("scope_omitted", "condition_omitted")  # a real requirement, quoted without what limits it: hold, never remove

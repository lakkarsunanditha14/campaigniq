"""Batched reviewer: one model call reads up to N evidence packs and returns a review per case.

The reviewer does the reading and judgement the code cannot: what the client
actually asks, whether a creative edit or a new test is requested, what a
completed A/B comparison isolates, and how to explain the plan. It never does
arithmetic for the output: test prices and dates are extracted as inputs and
the assembler computes the totals.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from .config import SETTINGS
from .evidence import EvidencePack
from .llm import LLM

# Worked samples shown to the model as style examples. The evaluator reports
# these cases separately because the model has seen their answers.
EXAMPLE_CASES = ("case_01", "case_32", "case_636")

SYSTEM = """You are the planning analyst at a marketing agency. For each client request you get an EVIDENCE PACK
built by code from the agency's records, as visible on the request's as_of date. Your job is to read the
client's question and turn the evidence into a campaign plan review.

Hard rules
1. Use only numbers and IDs that appear in the evidence pack. Never invent a figure, ID, timestamp or quote.
   You may do simple arithmetic on pack numbers when the question asks (e.g. limit x reviewed cohort).
2. Evidence after as_of does not exist for today's decision. A "pending" result cannot change today's booking;
   say when it settles if the pack gives the date.
3. Compliance check. proposed_allocation was computed by code: eligible scopes only, client ads only, confirmed
   results that pass the secondary limit, best primary metric first, capped by scope cap, ad limit and budget.
   Code cannot read creative or wording requirements, so you check them. For EVERY pair with fundable=true, read
   the requirements that apply to it: (a) the question (e.g. "Placement approval requires the shipped creative to
   use X creative", "needs one existing render", "do not use ad_X"), and (b) the current ad_limits reason text for
   that ad and scope (e.g. "Single-serve oolong artwork is excluded", "the only cleared render is ..."). Compare
   them with the ad's copy, CTA and creative_inspection. If a fundable pair clearly does NOT meet a requirement,
   list it in compliance_blocks with requirement_source ("question" or the limit id), the exact requirement_quote,
   and the conflict (what in the ad breaks it). A requirement that offers alternatives ("X or Y") is met when the
   ad meets any one of them; block only when it meets none. When the request or limit names an approved or cleared
   version the ad can ship for this booking (e.g. "the only cleared render is the top 76% of the photo", a signed
   crop), that is a shipping condition, not a block: keep the pair and state in the rationale exactly what must be
   displayed. Block only when no approved version exists ("no crop or alternate artwork is approved"). Never block for weaker performance, preferences, or anything code
   already enforces (eligibility, secondary limit, caps, budget, indivisible blocks). Return [] when all comply.
   Code then re-runs the allocation without blocked pairs: the next best compliant pair takes the money under the
   same caps, or the budget stays unallocated. Write the rationale for that final plan.
   When booking_mode is indivisible_block or reservation, the client offered signed all-or-nothing options:
   code books exactly one at its full signed price (or none), using signed_booking_options, where projected
   outcomes = floor(price x historical outcomes / historical spend). Explain the choice with those projections
   (and projected net value for net_value requests), and say why the other option loses or why none is booked.
4. Peer (competitor) ads are ideas and benchmarks only, never funded. Use peer results as a benchmark only when
   goal, audience and measurement window are comparable; otherwise say why not.
5. A/B comparisons: give a specific element credit only when the comparison isolates it (held_fixed). If the
   arms differ in several ways, the result compares the full ads. For language comparisons check both the ad
   copy language and the audience language setting.
6. For every completed_ab_tests entry, write an analyzed comparison: what varied, what was held fixed, and a
   finding that reports each arm's primary result and secondary rate (with counts when useful), which arms met
   the secondary limit, anything pending, and whether it changes today's plan.
   Each completed test carries `statistics`, computed by code: a verdict (WINNER, INCONCLUSIVE, CONFOUNDED,
   INSUFFICIENT_DATA or PENDING), the p-value and 95% interval of the rate ratio, power and sample sizes. The
   verdict is final. Only for WINNER may the finding or rationale say an arm won, beat or outperformed the other.
   For any other verdict, report the observed numbers as observations ("cost $9.94 vs $13.45 per order"), state
   the verdict and its reason, and do not call either arm better. Today's funding still follows
   proposed_allocation (best observed metric within the rules); say so instead of claiming a proven winner.
7. Only add creative_recommendations and proposed_tests when the question asks for a creative edit, new
   creative, copy line, opening, test, experiment or follow-up. Otherwise return empty lists.
   - Creative edit: name the ad and element, the concrete change, and cite the exact timestamp window, image
     detail or copy line in `reference`, with the source ID (video-segment_*, ad_*). For video openings use the
     segment windows from video_segments (e.g. the best CTA segment) and creative_inspection to say what is shown.
   - Keep / retain / display: when the question asks what to keep visible, which wording must be retained, what
     must be displayed, or what to keep in a shorter version, answer it as a creative recommendation for the
     funded ad: element = that part, proposed_change = "Keep ..." (or the required crop/display), with the exact
     timestamp, image detail or copy line in `reference`.
   - Confounded or unclean comparison: when the question asks whether a lift can be credited or whether the next
     test needs a different design or assignment, and the comparison does not isolate the change, add the clean
     proposed test that would.
   - New creative brief (no base ad): ad_variant_id null; describe scene, headline/copy and CTA.
   - Proposed test: two short arm names, what varies, what is held fixed (audience, placement, offer, spend,
     dates...), and a decision_rule: "Switch if <primary improves> and <secondary metric> stays <operator>
     <limit>% after both arms settle." If the question states test prices, fill price_per_arm_usd /
     one_time_fees_usd; if it states a date the result is needed by, fill result_needed_by and the delivery
     and reporting days the question or pack implies. Do not compute totals.
8. rationale: 2-4 short plain sentences that answer the client's actual question with the key numbers: which ads
   are funded where and why, what fails the limit or is pending, and what would change the plan. No markdown.
9. extra_evidence: cite the specific records behind claims you make beyond the allocation itself (ads, peer
   deliveries, video segments, A/B tests, limits), each with a short detail of what it supports.
"""

REVIEW_ITEM: dict[str, Any] = {
    "type": "object",
    "properties": {
        "case_id": {"type": "string"},
        "question_asks": {"type": "array", "items": {"type": "string"},
                          "description": "Each thing the client explicitly asks for, in a few words."},
        "compliance_blocks": {
            "type": "array",
            "items": {"type": "object", "properties": {
                "ad_variant_id": {"type": "string"}, "scope_id": {"type": "string"},
                "requirement_source": {"type": "string", "description": "\"question\" or an ad-limit id"},
                "requirement_quote": {"type": "string"},
                "conflict": {"type": "string"}},
                "required": ["ad_variant_id", "scope_id", "requirement_source", "requirement_quote", "conflict"]},
        },
        "creative_recommendations": {
            "type": "array",
            "items": {"type": "object", "properties": {
                "ad_variant_id": {"type": ["string", "null"]},
                "element": {"type": "string"},
                "proposed_change": {"type": "string"},
                "reference": {"type": ["string", "null"]},
                "reason": {"type": "string"},
                "source_id": {"type": ["string", "null"]}},
                "required": ["ad_variant_id", "element", "proposed_change", "reference", "reason", "source_id"]},
        },
        "analyzed_comparisons": {
            "type": "array",
            "items": {"type": "object", "properties": {
                "comparison_id": {"type": "string"},
                "varied": {"type": "array", "items": {"type": "string"}},
                "held_fixed": {"type": "array", "items": {"type": "string"}},
                "finding": {"type": "string"}},
                "required": ["comparison_id", "varied", "held_fixed", "finding"]},
        },
        "proposed_tests": {
            "type": "array",
            "items": {"type": "object", "properties": {
                "arms": {"type": "array", "items": {"type": "string"}},
                "varied": {"type": "array", "items": {"type": "string"}},
                "held_fixed": {"type": "array", "items": {"type": "string"}},
                "decision_rule": {"type": "string"},
                "price_per_arm_usd": {"type": ["number", "null"]},
                "one_time_fees_usd": {"type": ["number", "null"]},
                "result_needed_by": {"type": ["string", "null"]},
                "delivery_days": {"type": ["number", "null"]},
                "reporting_days": {"type": ["number", "null"]}},
                "required": ["arms", "varied", "held_fixed", "decision_rule", "price_per_arm_usd",
                             "one_time_fees_usd", "result_needed_by", "delivery_days", "reporting_days"]},
        },
        "extra_evidence": {
            "type": "array",
            "items": {"type": "object", "properties": {
                "source_id": {"type": "string"}, "detail": {"type": "string"}},
                "required": ["source_id", "detail"]},
        },
        "rationale": {"type": "string"},
    },
    "required": ["case_id", "question_asks", "compliance_blocks", "creative_recommendations",
                 "analyzed_comparisons", "proposed_tests", "extra_evidence", "rationale"],
}

SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"reviews": {"type": "array", "items": REVIEW_ITEM}},
    "required": ["reviews"],
}


def _examples(dataset_dir: Path) -> str:
    """Worked plans from sample_output.csv, shown as style references."""
    reqs = {r["case_id"]: r for r in csv.DictReader(open(dataset_dir / "sample_marketing_requests.csv", encoding="utf-8"))}
    outs = {r["case_id"]: r for r in csv.DictReader(open(dataset_dir / "sample_output.csv", encoding="utf-8"))}
    parts = []
    for cid in EXAMPLE_CASES:
        r, o = reqs[cid], outs[cid]
        parts.append(json.dumps({
            "question": r["question"],
            "creative_recommendations": json.loads(o["creative_recommendations_json"]),
            "comparisons": json.loads(o["comparisons_json"]),
            "rationale": o["rationale"],
        }, ensure_ascii=False))
    return "\n".join(parts)


def review_batch(llm: LLM, packs: list[EvidencePack]) -> dict[str, dict[str, Any]]:
    """One model call for a batch of evidence packs. Returns reviews keyed by case_id."""
    prompt = (
        "STYLE EXAMPLES (worked plans for other requests; match their tone and level of detail):\n"
        + _examples(SETTINGS.dataset_dir)
        + "\n\nEVIDENCE PACKS:\n"
        + "\n".join(json.dumps(p.pack, ensure_ascii=False, separators=(",", ":")) for p in packs)
        + f"\n\nReturn exactly {len(packs)} reviews, one per evidence pack, with case_id set: "
        + ", ".join(p.request.case_id for p in packs) + "."
    )
    result = llm.generate_json(SYSTEM, prompt, SCHEMA, max_output_tokens=60000)
    return {r.get("case_id"): r for r in result.get("reviews", []) if r.get("case_id")}

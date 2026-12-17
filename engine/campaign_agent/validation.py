"""Strict validation of model reviews and output rows: repair, reject or quarantine.

Model review (before it is used):
  * validated against the reviewer's JSON schema (jsonschema);
  * repaired where the intent is unambiguous: a list item that breaks its item schema is dropped, a missing list
    defaults to [], a number written as a string is converted; each repair is recorded;
  * rejected (the case falls back to the code-only plan and code rationale) when it is for another case, has no
    usable rationale, or is not an object.

Output row (after assembly):
  * every JSON column must match the field-guide shape below (types, required keys, allowed status values), on top
    of the decision checks in assemble.verify_row (caps, budget, eligibility, evidence ids);
  * a row that fails is rebuilt from code only (no model content): "repaired";
  * if the code-only row still fails it is written but listed as "quarantined" in the run summary and the run exits
    non-zero, so a bad file is never mistaken for a good one.
"""
from __future__ import annotations

import copy
import json
from typing import Any

from jsonschema import Draft202012Validator

from .reviewer import REVIEW_ITEM

_NUM = {"type": "number"}
_STR = {"type": "string"}
_SCOPE = {"type": "object", "required": ["scope_id"], "properties": {"scope_id": _STR}}

ROW_SCHEMAS: dict[str, dict[str, Any]] = {
    "allocations_json": {"type": "array", "items": {
        "type": "object", "required": ["ad_variant_id", "scope", "allocation_usd"],
        "properties": {"ad_variant_id": _STR, "scope": _SCOPE, "allocation_usd": {"type": "number", "minimum": 0}}}},
    "decision_metrics_json": {"type": "array", "items": {
        "type": "object", "required": ["ad_variant_id", "scope", "primary", "secondary"],
        "properties": {"ad_variant_id": _STR, "scope": _SCOPE, "primary": {"type": "object"},
                       "secondary": {"type": "object"}, "spend_usd": _NUM,
                       "qualifying_outcomes": {"type": ["number", "null"]}}}},
    "creative_recommendations_json": {"type": "array", "items": {
        "type": "object", "required": ["ad_variant_id", "element", "proposed_change"],
        "properties": {"ad_variant_id": {"type": ["string", "null"]}, "element": _STR, "proposed_change": _STR,
                       "reference": {"type": ["string", "null"]}, "reason": _STR,
                       "source_id": {"type": ["string", "null"]}}}},
    "comparisons_json": {"type": "array", "items": {"oneOf": [
        {"type": "object", "required": ["status", "comparison_id", "arms", "varied", "held_fixed", "finding"],
         "properties": {"status": {"const": "analyzed"}, "comparison_id": _STR,
                        "arms": {"type": "array", "items": _STR, "minItems": 2},
                        "varied": {"type": "array", "items": _STR}, "held_fixed": {"type": "array", "items": _STR},
                        "finding": {"type": "string", "minLength": 1}}},
        {"type": "object", "required": ["status", "comparison_id", "arms", "varied", "held_fixed", "decision_rule"],
         "properties": {"status": {"const": "proposed"}, "comparison_id": {"type": "null"},
                        "arms": {"type": "array", "items": _STR}, "varied": {"type": "array", "items": _STR},
                        "held_fixed": {"type": "array", "items": _STR}, "decision_rule": _STR,
                        "estimated_cost_usd": _NUM, "available_for_test_usd": _NUM, "fits_budget": {"type": "boolean"},
                        "fits_deadline": {"type": "boolean"},
                        "stage": {"enum": ["fundable_now", "not_fundable"]}}},
    ]}},
    "evidence_refs_json": {"type": "array", "items": {
        "type": "object", "required": ["source_id", "detail"],
        "properties": {"source_id": {"type": "string", "minLength": 1}, "detail": _STR}}},
}
_ROW_VALIDATORS = {k: Draft202012Validator(v) for k, v in ROW_SCHEMAS.items()}
_REVIEW_VALIDATOR = Draft202012Validator(REVIEW_ITEM)
_ITEM_VALIDATORS = {k: Draft202012Validator(v["items"]) for k, v in REVIEW_ITEM["properties"].items()
                    if v.get("type") == "array" and isinstance(v.get("items"), dict)}


def _to_number(item: dict, schema: dict) -> bool:
    changed = False
    for k, s in (schema.get("properties") or {}).items():
        t = s.get("type")
        if isinstance(item.get(k), str) and (t == "number" or (isinstance(t, list) and "number" in t)):
            try:
                item[k] = float(item[k].replace("$", "").replace(",", ""))
                changed = True
            except ValueError:
                pass
    return changed


def validate_review(review: Any, case_id: str, require_rationale: bool = True) -> tuple[dict | None, list[str]]:
    """Return (usable review or None, notes). None means rejected: the case uses the code-only plan."""
    if not isinstance(review, dict):
        return None, ["review rejected: not an object"]
    if review.get("case_id") != case_id:
        return None, [f"review rejected: written for {review.get('case_id')!r}"]
    r = copy.deepcopy(review)
    notes: list[str] = []
    for key, val in _ITEM_VALIDATORS.items():
        items = r.get(key)
        if items is None:
            r[key] = []
            notes.append(f"review repaired: missing {key} set to []")
            continue
        if not isinstance(items, list):
            r[key] = []
            notes.append(f"review repaired: {key} was not a list, dropped")
            continue
        kept = []
        for it in items:
            if isinstance(it, dict) and _to_number(it, REVIEW_ITEM["properties"][key]["items"]):
                notes.append(f"review repaired: number written as text in {key}")
            errs = list(val.iter_errors(it))
            if errs:
                notes.append(f"review repaired: dropped invalid {key} item ({errs[0].message[:80]})")
            else:
                kept.append(it)
        r[key] = kept
    if not isinstance(r.get("rationale"), str) or (require_rationale and not r["rationale"].strip()):
        return None, notes + ["review rejected: no rationale"]
    left = [e.message[:80] for e in _REVIEW_VALIDATOR.iter_errors(r)]
    if left:
        return None, notes + [f"review rejected: {left[0]}"]
    return r, notes


def check_row(row: dict[str, str]) -> list[str]:
    """Field-guide shape of one output row. Empty list = valid."""
    issues = []
    for col, v in _ROW_VALIDATORS.items():
        try:
            val = json.loads(row[col])
        except (KeyError, ValueError):
            issues.append(f"{col}: not valid JSON")
            continue
        if row[col] != json.dumps(val, separators=(",", ":"), ensure_ascii=False):
            issues.append(f"{col}: not compact single-line JSON")
        for e in v.iter_errors(val):
            issues.append(f"{col}{'/' + '/'.join(map(str, e.absolute_path)) if e.absolute_path else ''}: {e.message[:100]}")
            break
    try:
        if float(row["unallocated_budget_usd"]) < -1e-9:
            issues.append("unallocated_budget_usd is negative")
    except (KeyError, ValueError):
        issues.append("unallocated_budget_usd is not a number")
    return issues

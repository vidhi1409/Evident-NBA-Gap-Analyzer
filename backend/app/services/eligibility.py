"""Framework-level eligibility and simulated accreditation outcome evaluation.

Rules are declarative data stored on the framework version. This module does not
hardcode eligibility thresholds and never produces an official accreditation decision.
"""
from __future__ import annotations

from typing import Any

OPERATORS = {
    ">=": lambda a, b: a >= b,
    "<=": lambda a, b: a <= b,
    ">": lambda a, b: a > b,
    "<": lambda a, b: a < b,
    "==": lambda a, b: abs(a - b) < 1e-9,
    "!=": lambda a, b: abs(a - b) >= 1e-9,
}


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if f != f or f in (float("inf"), float("-inf")):
        return None
    return f


def evaluate_eligibility(
    rules: dict | None,
    *,
    total_marks: float,
    criterion_scores: dict[str, float],
    criterion_max: dict[str, float],
    inputs: dict[str, float | None],
) -> dict:
    """Evaluate framework eligibility rules.

    Missing required inputs always produce ``insufficient_information``.
    The highest ranked outcome whose conditions all pass is the expected estimate.
    """
    rules = rules or {}
    required_inputs = rules.get("requiredInputs") or []
    outcomes = rules.get("outcomes") or []
    if not outcomes:
        return {
            "status": "not_configured",
            "outcomeCode": "not_configured",
            "expectedOutcome": "Eligibility not confirmed",
            "label": "Eligibility not confirmed",
            "reason": "No eligibility rules are configured for this framework version. Marks alone never determine eligibility.",
            "missingInputs": [],
            "requiredInputs": required_inputs,
            "inputs": inputs,
            "outcomes": [],
            "totalMarks": round(total_marks, 2),
            "officialDecision": None,
            "note": "Evident is an internal readiness tool. Eligibility is not evaluated without framework eligibility rules.",
        }

    missing: list[str] = []
    for item in required_inputs:
        key = item.get("key")
        if _num(inputs.get(key)) is None:
            missing.append(str(key))
    # Also detect input keys referenced by conditions but missing from the inputs dict.
    for outcome in outcomes:
        for cond in outcome.get("conditions") or []:
            if cond.get("type") == "input":
                key = str(cond.get("input") or cond.get("key") or "")
                if key and _num(inputs.get(key)) is None and key not in missing:
                    missing.append(key)

    evaluated_outcomes: list[dict] = []
    for outcome in outcomes:
        checks: list[dict] = []
        all_pass = True
        outcome_missing = False
        for cond in outcome.get("conditions") or []:
            ctype = cond.get("type")
            op = cond.get("operator", ">=")
            fn = OPERATORS.get(op)
            value = _num(cond.get("value"))
            check = {
                "id": cond.get("id"), "label": cond.get("label", cond.get("id", "")), "type": ctype,
                "operator": op, "threshold": value, "passed": False, "actual": None, "detail": "",
            }
            if fn is None or value is None:
                check["detail"] = "Invalid eligibility condition configuration."
                all_pass = False
                checks.append(check)
                continue
            if ctype == "total_score":
                actual = _num(total_marks)
                passed = actual is not None and fn(actual, value)
                check.update({"actual": round(actual or 0, 2), "passed": bool(passed),
                              "detail": f"Total {actual:g} {op} {value:g}" if actual is not None else "Total score unavailable."})
                all_pass = all_pass and passed
            elif ctype == "criterion_percent_min":
                target_codes = [str(c).upper() for c in (cond.get("criteria") or [])]
                per: list[dict] = []
                for code in target_codes:
                    maximum = _num(criterion_max.get(code))
                    score = _num(criterion_scores.get(code))
                    pct = round((score or 0.0) / maximum * 100, 2) if maximum else 0.0
                    per.append({"criterionId": code, "score": round(score or 0.0, 2), "maxMarks": maximum,
                                "percent": pct, "passed": bool(fn(pct, value))})
                passed = bool(per) and all(p["passed"] for p in per)
                check.update({
                    "actual": per, "passed": passed,
                    "detail": "; ".join(f"{p['criterionId']} {p['percent']:g}% (minimum {value:g}%)" for p in per),
                })
                all_pass = all_pass and passed
            elif ctype == "input":
                key = str(cond.get("input") or cond.get("key") or "")
                actual = _num(inputs.get(key))
                if actual is None:
                    outcome_missing = True
                    all_pass = False
                    check.update({"actual": None, "passed": False, "detail": f"Input '{key}' is missing.",
                                  "input": key})
                else:
                    passed = fn(actual, value)
                    check.update({"actual": actual, "passed": bool(passed),
                                  "detail": f"{key} = {actual:g} {op} {value:g}", "input": key})
                    all_pass = all_pass and passed
            else:
                check["detail"] = f"Unsupported eligibility condition type '{ctype}'."
                all_pass = False
            checks.append(check)
        status = "insufficient_information" if outcome_missing else ("pass" if all_pass else "fail")
        evaluated_outcomes.append({
            "id": outcome.get("id"), "label": outcome.get("label", outcome.get("id", "")),
            "minScore": _num(outcome.get("minScore")), "rank": int(outcome.get("rank", 0) or 0),
            "status": status, "conditions": checks,
            "satisfied": bool(all_pass and not outcome_missing),
        })

    if missing:
        selected = None
        status = "insufficient_information"
        expected = "Insufficient information to estimate eligibility"
        outcome_code = "insufficient_information"
        reason = "Required eligibility input(s) are missing: " + ", ".join(missing) + ". Missing inputs are never assumed to be satisfied."
    else:
        passing = [o for o in evaluated_outcomes if o["status"] == "pass"]
        passing.sort(key=lambda o: o.get("rank", 0), reverse=True)
        if passing:
            selected = passing[0]
            status = "evaluated"
            outcome_code = str(selected["id"])
            expected = str(selected["label"])
            reason = "All conditions for this estimate are satisfied by the current provisional marks and recorded eligibility inputs."
        else:
            selected = None
            status = "evaluated"
            outcome_code = str(rules.get("fallbackCode", "not_accredited"))
            expected = str(rules.get("fallbackLabel", "Not Accredited estimate"))
            reason = "The current provisional marks or eligibility inputs do not satisfy the conditions for a 3-year or 6-year estimate."

    return {
        "status": status,
        "outcomeCode": outcome_code,
        "expectedOutcome": expected,
        "label": expected,
        "reason": reason,
        "missingInputs": sorted(set(missing)),
        "requiredInputs": required_inputs,
        "inputs": {k: _num(v) for k, v in inputs.items()},
        "outcomes": sorted(evaluated_outcomes, key=lambda o: o.get("rank", 0), reverse=True),
        "selectedOutcomeId": selected["id"] if selected else None,
        "totalMarks": round(total_marks, 2),
        "fallbackLabel": rules.get("fallbackLabel", "Not Accredited estimate"),
        "source": rules.get("source", ""),
        "note": rules.get("note", ""),
        "officialDecision": None,
        "officialDecisionNote": "Evident never issues an official NBA accreditation decision.",
        "provisionalDisclaimer": (
            "Simulated internal estimate only. A high score alone does not establish eligibility; every applicable condition must pass."
        ),
    }

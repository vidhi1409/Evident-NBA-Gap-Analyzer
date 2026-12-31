"""Typed, validated NBA scoring rule definitions.

Rules are declarative data, never executable code. Administrators configure a small,
fixed vocabulary of rule types and calculation methods. Validation status is tracked
explicitly: an administrator cannot mark a rule as officially validated merely by
publishing a framework or entering a source reference.
"""
from __future__ import annotations

import re
from typing import Any

RULE_TYPES = {"evidence_requirement", "quantitative", "qualitative", "attainment"}
CALC_METHODS = {"ratio_scaled", "linear_scale", "weighted_components", "weighted_ratio", "mean_ratio_product"}
OPERATORS = {">=", "<=", ">", "<", "==", "!="}
VALIDATION_STATUSES = {"demo_provisional", "source_declared", "official_source_verified", "externally_validated"}

ALLOWED_KEYS = {
    "id", "type", "scope", "target", "title", "description", "maxMarks", "sourceReference",
    "validationStatus", "academicYears", "programmes", "assessmentCycles",
    "evidence", "partialCredit", "inputs", "calculation", "eligibility", "qualitativePrompt", "reviewers",
}

SUB_CODE_RE = re.compile(r"\bC\d+(?:\.\d+)?\b", re.I)


def doc_sub_code(doc) -> str:
    """Resolve the subcriterion code of a document record."""
    code = getattr(doc, "sub_code", "") or ""
    if code:
        return code.upper()
    m = SUB_CODE_RE.search(getattr(doc, "sub_item", "") or "")
    return m.group(0).upper() if m else ""


def framework_validation_status(fw) -> dict:
    """Explicit validation state of a framework version.

    Publishing or entering a source reference is an administrative declaration only.
    Evident never treats a framework as officially validated automatically.
    """
    if getattr(fw, "is_demo_configuration", True):
        status = "demo_provisional"
        label = "Demonstration configuration — not official"
        reason = "This framework version is a demonstration configuration. Its marks and rules are provisional."
    elif getattr(fw, "source_reference", ""):
        status = "source_declared"
        label = "Source declared by administrator — not independently validated"
        reason = (
            "A source reference was entered by an administrator. Evident has not verified that it is the applicable "
            "official NBA framework for this diploma programme, so calculations remain provisional."
        )
    else:
        status = "unvalidated"
        label = "Not validated — no source reference"
        reason = "No official source reference is recorded. Calculations are provisional."
    source_verified = getattr(fw, "validation_status", "") == "official_source_verified"
    externally = getattr(fw, "validation_status", "") == "externally_validated"
    if source_verified:
        status = "official_source_verified"
        label = "Verified against official NBA source — internal estimate only"
        reason = (
            "Criteria, subcriteria and marks were verified against the official NBA source recorded on this framework. "
            "Results remain internal readiness estimates and are never an official NBA accreditation decision."
        )
    return {
        "status": "externally_validated" if externally else status,
        "label": "Externally validated configuration" if externally else label,
        "reason": reason if not externally else "Validation was recorded outside the self-service framework editor.",
        "official": bool(externally or source_verified),
        "sourceVerified": bool(source_verified),
        "officialDecision": None,
        "note": "Evident is an internal readiness assistant. It never issues an official NBA accreditation decision.",
    }


def _req_keys(rule: dict) -> set[str]:
    keys = set()
    for inp in rule.get("inputs") or []:
        if inp.get("required", True):
            keys.add(inp["key"])
    return keys


def _validate_inputs(raw: Any) -> list[dict]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError("Rule 'inputs' must be a list.")
    out, seen = [], set()
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("Each rule input must be an object.")
        key = str(item.get("key", "")).strip()
        if not re.fullmatch(r"[a-z][a-z0-9_]{1,60}", key):
            raise ValueError(f"Invalid input key '{key}'. Use lowercase letters, digits and underscores.")
        if key in seen:
            raise ValueError(f"Duplicate input key '{key}'.")
        seen.add(key)
        label = str(item.get("label", "")).strip() or key.replace("_", " ")
        entry = {"key": key, "label": label[:120], "required": bool(item.get("required", True))}
        if item.get("unit"):
            entry["unit"] = str(item["unit"])[:20]
        for bound in ("min", "max"):
            if item.get(bound) is not None:
                try:
                    entry[bound] = float(item[bound])
                except (TypeError, ValueError):
                    raise ValueError(f"Input '{key}' has a non-numeric {bound} bound.")
        if entry.get("min") is not None and entry.get("max") is not None and entry["min"] > entry["max"]:
            raise ValueError(f"Input '{key}' has min greater than max.")
        out.append(entry)
    return out


def _validate_calculation(calc: Any, declared: set[str]) -> dict:
    if not isinstance(calc, dict):
        raise ValueError("A quantitative/attainment rule needs a 'calculation' object.")
    method = str(calc.get("method", "")).strip()
    if method not in CALC_METHODS:
        raise ValueError(f"Calculation method '{method}' is not supported. Use one of: {', '.join(sorted(CALC_METHODS))}.")
    out: dict[str, Any] = {"method": method}
    if method == "weighted_components":
        comps = calc.get("components")
        if not isinstance(comps, list) or not comps:
            raise ValueError("weighted_components needs a non-empty 'components' list.")
        clean, total = [], 0.0
        for comp in comps:
            if not isinstance(comp, dict):
                raise ValueError("Each component must be an object.")
            inp = str(comp.get("input", "")).strip()
            if inp not in declared:
                raise ValueError(f"Component input '{inp}' is not declared in rule inputs.")
            try:
                weight = float(comp.get("weight", 0))
            except (TypeError, ValueError):
                raise ValueError("Component weight must be numeric.")
            if weight <= 0:
                raise ValueError("Component weight must be greater than 0.")
            try:
                target = float(comp.get("target", 100))
            except (TypeError, ValueError):
                raise ValueError("Component target must be numeric.")
            if target <= 0:
                raise ValueError("Component target must be greater than 0.")
            total += weight
            clean.append({"input": inp, "weight": weight, "target": target})
        if abs(total - 1.0) > 0.02:
            raise ValueError(f"Component weights must add up to 1.0 (got {total:g}).")
        out["components"] = clean
    elif method == "ratio_scaled":
        num = str(calc.get("numeratorInput", "")).strip()
        den = str(calc.get("denominatorInput", "")).strip()
        if num not in declared or den not in declared:
            missing = num if num not in declared else den
            raise ValueError(f"ratio_scaled input '{missing}' is not declared in rule inputs.")
        try:
            cap = float(calc.get("cap", 1))
        except (TypeError, ValueError):
            raise ValueError("ratio_scaled cap must be numeric.")
        if not 0 < cap <= 2:
            raise ValueError("ratio_scaled cap must be between 0 and 2.")
        out.update({"numeratorInput": num, "denominatorInput": den, "cap": cap})
    elif method == "linear_scale":
        inp = str(calc.get("input", "")).strip()
        if inp not in declared:
            raise ValueError(f"linear_scale input '{inp}' is not declared in rule inputs.")
        try:
            lo, hi = float(calc.get("min", 0)), float(calc.get("max", 100))
        except (TypeError, ValueError):
            raise ValueError("linear_scale min/max must be numeric.")
        if hi == lo:
            raise ValueError("linear_scale min and max must differ.")
        out.update({"input": inp, "min": lo, "max": hi})
    elif method == "weighted_ratio":
        terms = calc.get("terms")
        if not isinstance(terms, list) or not terms:
            raise ValueError("weighted_ratio needs a non-empty 'terms' list.")
        clean_terms, total_weight = [], 0.0
        for term in terms:
            if not isinstance(term, dict):
                raise ValueError("Each weighted_ratio term must be an object.")
            inp = str(term.get("input", "")).strip()
            if inp not in declared:
                raise ValueError(f"weighted_ratio term input '{inp}' is not declared in rule inputs.")
            try:
                weight = float(term.get("weight"))
            except (TypeError, ValueError):
                raise ValueError("weighted_ratio term weight must be numeric.")
            if weight < 0:
                raise ValueError("weighted_ratio term weight cannot be negative.")
            total_weight += weight
            clean_terms.append({"input": inp, "weight": weight})
        if total_weight <= 0:
            raise ValueError("weighted_ratio needs at least one positive term weight.")
        den = str(calc.get("denominatorInput", "")).strip()
        if den not in declared:
            raise ValueError(f"weighted_ratio input '{den}' is not declared in rule inputs.")
        try:
            factor = float(calc.get("factor", 1))
            target = float(calc.get("target", 100))
        except (TypeError, ValueError):
            raise ValueError("weighted_ratio factor/target must be numeric.")
        if factor <= 0 or target <= 0:
            raise ValueError("weighted_ratio factor and target must be greater than 0.")
        out.update({"terms": clean_terms, "denominatorInput": den, "factor": factor, "target": target})
    elif method == "mean_ratio_product":
        comps = calc.get("components")
        if not isinstance(comps, list) or not comps:
            raise ValueError("mean_ratio_product needs a non-empty 'components' list.")
        clean_comps = []
        for comp in comps:
            if not isinstance(comp, dict):
                raise ValueError("Each mean_ratio_product component must be an object.")
            keys = {}
            for field in ("factorInput", "numeratorInput", "denominatorInput"):
                key = str(comp.get(field, "")).strip()
                if key not in declared:
                    raise ValueError(f"mean_ratio_product input '{key}' is not declared in rule inputs.")
                keys[field] = key
            clean_comps.append(keys)
        try:
            target = float(calc.get("target", 10))
        except (TypeError, ValueError):
            raise ValueError("mean_ratio_product target must be numeric.")
        if target <= 0:
            raise ValueError("mean_ratio_product target must be greater than 0.")
        out.update({"components": clean_comps, "target": target})
    return out


def _validate_eligibility(raw: Any, declared: set[str]) -> list[dict]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError("Rule 'eligibility' must be a list.")
    out = []
    for cond in raw:
        if not isinstance(cond, dict):
            raise ValueError("Each eligibility condition must be an object.")
        inp = str(cond.get("input", "")).strip()
        op = str(cond.get("operator", "")).strip()
        if inp not in declared:
            raise ValueError(f"Eligibility input '{inp}' is not declared in rule inputs.")
        if op not in OPERATORS:
            raise ValueError(f"Eligibility operator '{op}' is not supported.")
        try:
            value = float(cond.get("value", 0))
        except (TypeError, ValueError):
            raise ValueError("Eligibility condition value must be numeric.")
        out.append({"input": inp, "operator": op, "value": value})
    return out


def normalise_rules(raw: Any, criterion_code: str, sub_codes: list[str], criterion_max: float,
                    is_demo: bool, allow_external: bool = False) -> list[dict]:
    """Validate and clean typed scoring rules for one criterion. Raises ValueError on invalid input."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError(f"Rules for {criterion_code} must be a list.")
    out: list[dict] = []
    seen_ids: set[str] = set()
    total_marks = 0.0
    for idx, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ValueError(f"Rule {idx + 1} in {criterion_code} must be an object.")
        unknown = set(item.keys()) - ALLOWED_KEYS
        if unknown:
            raise ValueError(f"Rule in {criterion_code} has unsupported fields: {', '.join(sorted(unknown))}. Rules are declarative data, not code.")
        rid = str(item.get("id", "")).strip() or f"R-{criterion_code}-{idx + 1}"
        if not re.fullmatch(r"[A-Za-z0-9_.-]{2,60}", rid):
            raise ValueError(f"Rule id '{rid}' is invalid.")
        if rid in seen_ids:
            raise ValueError(f"Duplicate rule id '{rid}'.")
        seen_ids.add(rid)
        rtype = str(item.get("type", "")).strip()
        if rtype not in RULE_TYPES:
            raise ValueError(f"Rule '{rid}' has unsupported type '{rtype}'.")
        try:
            marks = float(item.get("maxMarks", 0))
        except (TypeError, ValueError):
            raise ValueError(f"Rule '{rid}' maxMarks must be numeric.")
        if marks <= 0:
            raise ValueError(f"Rule '{rid}' must have maxMarks greater than 0.")
        total_marks += marks
        scope = str(item.get("scope", "subcriterion" if rtype == "evidence_requirement" else "criterion"))
        if scope not in ("criterion", "subcriterion"):
            raise ValueError(f"Rule '{rid}' scope must be 'criterion' or 'subcriterion'.")
        target = str(item.get("target", criterion_code if scope == "criterion" else "")).strip().upper()
        if scope == "criterion" and target != criterion_code.upper():
            raise ValueError(f"Rule '{rid}' targets '{target}', but it is attached to {criterion_code}.")
        if scope == "subcriterion":
            if not target:
                raise ValueError(f"Rule '{rid}' needs a target subcriterion code.")
            if target not in {c.upper() for c in sub_codes}:
                raise ValueError(f"Rule '{rid}' targets unknown subcriterion '{target}'.")
        years = [str(y).strip() for y in (item.get("academicYears") or []) if str(y).strip()]
        programmes = [str(p).strip() for p in (item.get("programmes") or []) if str(p).strip()]
        cycles = [str(c).strip() for c in (item.get("assessmentCycles") or []) if str(c).strip()]
        status = str(item.get("validationStatus", "") or ("demo_provisional" if is_demo else "source_declared"))
        if status == "externally_validated" and not allow_external:
            raise ValueError(
                f"Rule '{rid}' cannot be marked externally validated through the framework editor. "
                "Official validation requires verified official documentation and is recorded separately."
            )
        if status not in VALIDATION_STATUSES:
            raise ValueError(f"Rule '{rid}' has invalid validationStatus '{status}'.")
        source = str(item.get("sourceReference", "")).strip()[:300]
        clean: dict[str, Any] = {
            "id": rid, "type": rtype, "scope": scope, "target": target,
            "title": str(item.get("title", "")).strip() or rtype.replace("_", " ").title(),
            "description": str(item.get("description", "")).strip()[:600],
            "maxMarks": marks, "sourceReference": source,
            "validationStatus": "demo_provisional" if is_demo else status,
            "academicYears": years, "programmes": programmes, "assessmentCycles": cycles,
        }
        if rtype == "evidence_requirement":
            ev = item.get("evidence")
            if not isinstance(ev, list) or not ev:
                raise ValueError(f"Rule '{rid}' needs a non-empty 'evidence' list.")
            cleaned_ev = []
            for e in ev:
                if not isinstance(e, dict):
                    raise ValueError(f"Evidence entries in rule '{rid}' must be objects.")
                etype = str(e.get("type", "")).strip()
                if not etype:
                    raise ValueError(f"Each evidence entry in rule '{rid}' needs a 'type'.")
                sub = str(e.get("subCode", "")).strip().upper() or (target if scope == "subcriterion" else "")
                if sub and sub not in {c.upper() for c in sub_codes}:
                    raise ValueError(f"Evidence entry for '{etype}' references unknown subcriterion '{sub}'.")
                cleaned_ev.append({
                    "type": etype[:160], "label": str(e.get("label", etype)).strip()[:200],
                    "subCode": sub, "required": bool(e.get("required", True)),
                })
            if not any(e["required"] for e in cleaned_ev):
                raise ValueError(f"Rule '{rid}' must have at least one required evidence entry.")
            clean["evidence"] = cleaned_ev
            clean["partialCredit"] = bool(item.get("partialCredit", True))
        elif rtype in ("quantitative", "attainment"):
            inputs = _validate_inputs(item.get("inputs"))
            if not inputs:
                raise ValueError(f"Rule '{rid}' needs at least one declared input.")
            declared = {i["key"] for i in inputs}
            clean["inputs"] = inputs
            clean["calculation"] = _validate_calculation(item.get("calculation"), declared)
            clean["eligibility"] = _validate_eligibility(item.get("eligibility"), declared)
            if rtype == "attainment" and clean["calculation"]["method"] not in ("ratio_scaled", "weighted_components"):
                raise ValueError(f"Attainment rule '{rid}' must use ratio_scaled or weighted_components.")
        elif rtype == "qualitative":
            clean["qualitativePrompt"] = str(item.get("qualitativePrompt", "")).strip()[:600]
            reviewers = item.get("reviewers") or ["coordinator", "admin"]
            if not isinstance(reviewers, list) or not reviewers:
                raise ValueError(f"Qualitative rule '{rid}' needs a non-empty 'reviewers' list.")
            clean["reviewers"] = [str(r) for r in reviewers if str(r) in ("coordinator", "hod", "admin")] or ["coordinator", "admin"]
        out.append(clean)
    if criterion_max and total_marks > criterion_max + 1e-6:
        raise ValueError(
            f"Rules for {criterion_code} add up to {total_marks:g} marks, which exceeds the criterion maximum of {criterion_max:g}."
        )
    return out


# ---------------------------------------------------------------------------
# Rule evaluation (pure, typed)
# ---------------------------------------------------------------------------

def eligibility_ok(rule: dict, values: dict[str, float]) -> tuple[bool, list[dict]]:
    results = []
    ok = True
    for cond in rule.get("eligibility") or []:
        val = values.get(cond["input"])
        if val is None:
            results.append({**cond, "passed": False, "reason": "input missing"})
            ok = False
            continue
        passed = {
            ">=": val >= cond["value"], "<=": val <= cond["value"], ">": val > cond["value"],
            "<": val < cond["value"], "==": val == cond["value"], "!=": val != cond["value"],
        }[cond["operator"]]
        results.append({**cond, "passed": bool(passed), "reason": ""})
        ok = ok and passed
    return ok, results


def evaluate_calculation(rule: dict, values: dict[str, float]) -> tuple[float | None, str, dict]:
    """Evaluate a typed calculation. Returns (marks or None when not calculable, formula text, trace)."""
    calc = rule.get("calculation") or {}
    method = calc.get("method")
    max_marks = float(rule.get("maxMarks", 0))

    def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
        return max(lo, min(hi, v))

    if method == "ratio_scaled":
        num = values.get(calc["numeratorInput"])
        den = values.get(calc["denominatorInput"])
        if num is None or den is None or den == 0:
            return None, "maxMarks × clamp(numerator / denominator, 0, cap)", {
                "method": method, "error": "A required input is missing or the denominator is zero.",
            }
        ratio = clamp(float(num) / float(den), 0.0, float(calc.get("cap", 1)))
        marks = round(max_marks * ratio, 2)
        formula = f"maxMarks × clamp({calc['numeratorInput']} / {calc['denominatorInput']}, 0, {calc.get('cap', 1)}) = {max_marks:g} × {ratio:.4f}"
        return marks, formula, {"method": method, "ratio": ratio, "clamped": ratio}
    if method == "linear_scale":
        val = values.get(calc["input"])
        if val is None:
            return None, "maxMarks × clamp((input - min) / (max - min), 0, 1)", {
                "method": method, "error": "A required input is missing.",
            }
        span = float(calc["max"]) - float(calc["min"])
        ratio = clamp((float(val) - float(calc["min"])) / span)
        marks = round(max_marks * ratio, 2)
        formula = f"maxMarks × clamp(({calc['input']} - {calc['min']:g}) / ({calc['max']:g} - {calc['min']:g}), 0, 1) = {max_marks:g} × {ratio:.4f}"
        return marks, formula, {"method": method, "ratio": ratio}
    if method == "weighted_components":
        parts = []
        total = 0.0
        for comp in calc.get("components") or []:
            val = values.get(comp["input"])
            if val is None:
                return None, "maxMarks × Σ(weight × clamp(input / target, 0, 1))", {
                    "method": method, "error": f"Input '{comp['input']}' is missing.",
                }
            ratio = clamp(float(val) / float(comp["target"]))
            total += float(comp["weight"]) * ratio
            parts.append(f"{comp['weight']:g} × {comp['input']}/{comp['target']:g} ({ratio:.3f})")
        total = clamp(total)
        marks = round(max_marks * total, 2)
        formula = f"maxMarks × Σ(weight × clamp(input/target, 0, 1)) = {max_marks:g} × ({' + '.join(parts)}) = {max_marks:g} × {total:.4f}"
        return marks, formula, {"method": method, "weighted_ratio": total}
    if method == "weighted_ratio":
        den = values.get(calc["denominatorInput"])
        if den is None or den == 0:
            return None, "maxMarks × clamp(factor × Σ(weight × input) / denominator / target, 0, 1)", {
                "method": method, "error": "The denominator input is missing or zero.",
            }
        weighted = 0.0
        parts = []
        for term in calc.get("terms") or []:
            val = values.get(term["input"])
            if val is None:
                return None, "maxMarks × clamp(factor × Σ(weight × input) / denominator / target, 0, 1)", {
                    "method": method, "error": f"Input '{term['input']}' is missing.",
                }
            weighted += float(term["weight"]) * float(val)
            parts.append(f"{term['weight']:g}×{term['input']} ({val:g})")
        raw = float(calc.get("factor", 1)) * weighted / float(den)
        ratio = clamp(raw / float(calc.get("target", 100)))
        marks = round(max_marks * ratio, 2)
        formula = (
            f"maxMarks × clamp({calc.get('factor', 1):g} × ({' + '.join(parts)}) / {calc['denominatorInput']} ({den:g}) / "
            f"{calc.get('target', 100):g}, 0, 1) = {max_marks:g} × {ratio:.4f}"
        )
        return marks, formula, {"method": method, "rawPoints": round(raw, 4), "ratio": ratio}
    if method == "mean_ratio_product":
        comps = calc.get("components") or []
        if not comps:
            return None, "maxMarks × clamp(mean(factor × numerator / denominator) / target, 0, 1)", {
                "method": method, "error": "No components are configured.",
            }
        products = []
        parts = []
        for comp in comps:
            factor = values.get(comp["factorInput"])
            num = values.get(comp["numeratorInput"])
            den = values.get(comp["denominatorInput"])
            if factor is None or num is None or den is None or den == 0:
                return None, "maxMarks × clamp(mean(factor × numerator / denominator) / target, 0, 1)", {
                    "method": method, "error": f"A required input for {comp['factorInput']}/{comp['numeratorInput']}/{comp['denominatorInput']} is missing or the denominator is zero.",
                }
            product = float(factor) * (float(num) / float(den))
            products.append(product)
            parts.append(f"{comp['factorInput']}×{comp['numeratorInput']}/{comp['denominatorInput']} ({product:.3f})")
        mean_product = sum(products) / len(products)
        ratio = clamp(mean_product / float(calc.get("target", 10)))
        marks = round(max_marks * ratio, 2)
        formula = (
            f"maxMarks × clamp(mean({', '.join(parts)}) / {calc.get('target', 10):g}, 0, 1) = "
            f"{max_marks:g} × ({mean_product:.4f}/{calc.get('target', 10):g}) = {max_marks:g} × {ratio:.4f}"
        )
        return marks, formula, {"method": method, "meanProduct": round(mean_product, 4), "ratio": ratio, "components": products}
    return None, "Unsupported calculation method.", {"method": method, "error": "Unsupported calculation method."}


def rule_applies_to_cycle(rule: dict, cycle_label: str) -> bool:
    years = rule.get("academicYears") or []
    cycles = rule.get("assessmentCycles") or []
    if years and cycle_label not in years:
        return False
    if cycles and cycle_label not in cycles:
        return False
    return True

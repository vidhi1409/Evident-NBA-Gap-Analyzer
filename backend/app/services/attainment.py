"""Persistent CO-PO-PSO attainment parsing, recalculation and validation.

The validator reads actual uploaded XLSX/CSV workbooks or manual inputs, stores the
records and mappings in the database, recalculates attainment with the configured
method, and writes concrete validation findings. It never invents missing values.
"""
from __future__ import annotations

import csv
import io
import re
import uuid
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session

from ..models import (
    AttainmentDataset, AttainmentFinding, AttainmentMapping, AttainmentRecord, Document, FrameworkVersion,
    Program, ScoreInput, User, now_iso,
)
from . import get_setting, log_audit, set_setting

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
DEFAULT_METHOD_NAME = "Weighted 30% internal + 70% end-semester"
DEFAULT_WEIGHTS = {"internal": 0.30, "endSem": 0.70, "indirect": 0.0}

HEADER_ALIASES = {
    "code": {"co", "co code", "cocode", "outcome", "outcome code", "co no", "co number"},
    "name": {"co statement", "description", "statement", "name", "course outcome", "outcome statement"},
    "internal": {"internal", "internal score", "internal attainment", "internal %", "internal_weighted_avg", "internal marks %"},
    "end": {"end semester", "end-semester", "end sem", "end_sem", "end semester attainment", "end sem attainment", "end-sem %"},
    "indirect": {"indirect", "indirect score", "indirect attainment", "survey", "indirect %"},
    "reported": {"reported", "reported attainment", "reported %", "reported score", "claimed attainment"},
    "target": {"target", "target attainment", "target %"},
    "course_code": {"course code", "course_code", "course"},
    "course_name": {"course name", "course_name"},
    "semester": {"semester", "sem"},
    "academic_year": {"academic year", "academic_year", "ay"},
    "method": {"method", "method name", "calculation method"},
    "internal_weight": {"internal weight", "internal_weight", "w_internal"},
    "end_weight": {"end semester weight", "end sem weight", "end_weight", "end sem weight"},
    "indirect_weight": {"indirect weight", "indirect_weight"},
    "note": {"note", "remarks", "comment", "source"},
}


def normalize_digits_text(value: Any) -> str:
    return str(value if value is not None else "").translate(DEVANAGARI_DIGITS)


def parse_number(value: Any) -> tuple[float | None, str | None]:
    """Parse a numeric value, including Devanagari digits and percent signs.

    Returns (number, error). Blank returns (None, None); malformed returns (None, message).
    """
    if value is None:
        return None, None
    if isinstance(value, bool):
        return None, f"Boolean value '{value}' is not numeric."
    if isinstance(value, (int, float)):
        f = float(value)
        if f != f or f in (float("inf"), float("-inf")):
            return None, "Non-finite numeric value."
        return f, None
    raw = normalize_digits_text(value).strip().replace(",", "").replace("%", "").replace("−", "-")
    if raw in ("", "-", "—", "–", "N/A", "NA", "n/a"):
        return None, None
    try:
        f = float(raw)
    except ValueError:
        return None, f"'{value}' is not a valid number."
    if f != f or f in (float("inf"), float("-inf")):
        return None, f"'{value}' is not a finite number."
    return f, None


def _round_score(value: float | None, rounding: str) -> float | None:
    if value is None:
        return None
    if rounding == "two_decimals":
        return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    return float(Decimal(str(value)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _norm_header(value: Any) -> str:
    return re.sub(r"\s+", " ", normalize_digits_text(value).strip().lower())


def _code(value: Any) -> str:
    raw = re.sub(r"\s+", "", normalize_digits_text(value).strip().upper()).replace("-", "").replace("_", "")
    m = re.match(r"^(PSO|PO|CO)\.?0*(\d+)$", raw)
    if m:
        return f"{m.group(1)}{int(m.group(2))}"
    return normalize_digits_text(value).strip().upper()


def _kind_of(code: str) -> str:
    if code.startswith("PSO"):
        return "PSO"
    if code.startswith("PO"):
        return "PO"
    return "CO"


def _find_header(rows: list[list[Any]]) -> tuple[int, list[str], dict[str, int], dict[str, int]]:
    """Find a header row and return row index, normalised headers, alias map and mapping columns."""
    for idx, row in enumerate(rows[:15]):
        headers = [_norm_header(c) for c in row]
        if not any(headers):
            continue
        alias_map: dict[str, int] = {}
        for field, aliases in HEADER_ALIASES.items():
            for i, h in enumerate(headers):
                if h in aliases:
                    alias_map.setdefault(field, i)
                    break
        mapping_cols: dict[str, int] = {}
        for i, h in enumerate(headers):
            compact = h.replace(" ", "").upper()
            if re.fullmatch(r"PSO[1-9]", compact) or re.fullmatch(r"PO[1-9]", compact):
                mapping_cols[compact] = i
        has_scores = any(k in alias_map for k in ("internal", "end", "reported"))
        has_code_and_scores = "code" in alias_map and has_scores
        outcome_idx = next((i for i, h in enumerate(headers) if h in {"outcome", "po/pso", "mapped outcome", "outcome code"}), None)
        strength_idx = next((i for i, h in enumerate(headers) if h in {"strength", "mapping strength", "correlation", "level"}), None)
        is_mapping_sheet = "code" in alias_map and not has_scores and outcome_idx is not None and strength_idx is not None
        if has_code_and_scores or is_mapping_sheet:
            return idx, headers, alias_map, mapping_cols
    raise ValueError(
        "Could not find an attainment table header. Include columns such as CO Code, CO Statement, Internal, "
        "End Semester, Reported, Target and mapping columns PO1..PO5 / PSO1..PSO2."
    )


def _rows_from_csv(data: bytes) -> list[list[Any]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("latin-1", errors="replace")
    return [row for row in csv.reader(io.StringIO(text))]


def _rows_from_xlsx(data: bytes) -> list[tuple[str, list[list[Any]]]]:
    import openpyxl
    try:
        wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except Exception as exc:
        raise ValueError(f"The spreadsheet could not be opened: {exc.__class__.__name__}. Upload a valid .xlsx or .csv file.")
    sheets: list[tuple[str, list[list[Any]]]] = []
    for ws in wb.worksheets:
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        if any(any(c not in (None, "") for c in r) for r in rows):
            sheets.append((ws.title, rows))
    wb.close()
    if not sheets:
        raise ValueError("The spreadsheet is empty.")
    return sheets


def parse_workbook(filename: str, data: bytes) -> dict:
    """Parse an attainment workbook into metadata, CO/PO/PSO records and mappings."""
    ext = (filename or "").lower().rsplit(".", 1)[-1] if "." in (filename or "") else ""
    if len(data) == 0:
        raise ValueError("The workbook is empty.")
    if len(data) > 20 * 1024 * 1024:
        raise ValueError("The workbook is larger than 20 MB.")
    if ext == "csv":
        sheets = [("CSV", _rows_from_csv(data))]
    elif ext in ("xlsx", "xlsm"):
        sheets = _rows_from_xlsx(data)
    elif ext == "xls":
        raise ValueError("Legacy .xls files are not supported. Save the workbook as .xlsx or .csv and upload again.")
    else:
        raise ValueError("Unsupported workbook format. Upload an .xlsx or .csv spreadsheet.")

    records: list[dict] = []
    mappings: list[dict] = []
    mapping_pairs: set[tuple[str, str]] = set()
    meta: dict[str, Any] = {"issues": [], "sheet": ""}
    mapping_sheet_used = False

    for sheet_name, rows in sheets:
        try:
            header_idx, headers, alias_map, mapping_cols = _find_header(rows)
        except ValueError:
            continue
        # A separate CO | Outcome | Strength mapping sheet.
        outcome_idx = next((i for i, h in enumerate(headers) if h in {"outcome", "po/pso", "mapped outcome", "outcome code"}), None)
        strength_idx = next((i for i, h in enumerate(headers) if h in {"strength", "mapping strength", "correlation", "level"}), None)
        has_scores = any(k in alias_map for k in ("internal", "end", "reported"))
        if not has_scores and outcome_idx is not None and strength_idx is not None:
            mapping_sheet_used = True
            for rn, row in enumerate(rows[header_idx + 1:], start=header_idx + 2):
                if not row or not any(c not in (None, "") for c in row):
                    continue
                co = _code(row[alias_map["code"]] if alias_map["code"] < len(row) else "")
                oc = _code(row[outcome_idx] if outcome_idx < len(row) else "")
                if not co or not oc or co.startswith("CO") is False:
                    continue
                st_num, st_err = parse_number(row[strength_idx] if strength_idx < len(row) else None)
                if st_err or st_num is None:
                    meta["issues"].append({
                        "outcomeCode": co, "category": "invalid_mapping_strength", "severity": "high",
                        "message": f"Mapping {co} → {oc} has invalid strength '{row[strength_idx] if strength_idx < len(row) else ''}'.",
                        "recommendation": "Use a correlation strength of 1, 2 or 3 (or '-' for no mapping).",
                    })
                    continue
                strength = int(round(st_num))
                if (co, oc) in mapping_pairs:
                    meta["issues"].append({
                        "outcomeCode": co, "category": "duplicate_mapping", "severity": "medium",
                        "message": f"Duplicate mapping row for {co} → {oc}; the first value was retained.",
                        "recommendation": "Keep one mapping strength per CO and outcome.",
                    })
                    continue
                mapping_pairs.add((co, oc))
                mappings.append({"co_code": co, "outcome_code": oc, "outcome_kind": _kind_of(oc), "strength": strength,
                                 "source_ref": f"{sheet_name}!{rn}"})
            continue

        if not has_scores:
            continue
        if not meta["sheet"]:
            meta["sheet"] = sheet_name
        for rn, row in enumerate(rows[header_idx + 1:], start=header_idx + 2):
            if not row or not any(c not in (None, "") for c in row):
                continue
            get = lambda field: row[alias_map[field]] if field in alias_map and alias_map[field] < len(row) else None
            code = _code(get("code"))
            if not code:
                continue
            if not re.match(r"^(CO|PO|PSO)\d+$", code):
                # Skip notes/total rows that do not look like outcomes.
                continue
            kind = _kind_of(code)
            values: dict[str, Any] = {}
            errors: list[str] = []
            for field in ("internal", "end", "indirect", "reported", "target"):
                num, err = parse_number(get(field))
                if err:
                    errors.append(f"{field}: {err}")
                values[field] = num
            rec = {
                "code": code, "kind": kind, "name": str(get("name") or "").strip()[:300],
                "internal_score": values["internal"], "end_sem_score": values["end"],
                "indirect_score": values["indirect"], "reported_score": values["reported"],
                "target": values["target"], "source_ref": f"{sheet_name}!{rn}",
                "note": " | ".join(errors)[:800],
            }
            if any(v is not None for v in (rec["internal_score"], rec["end_sem_score"], rec["reported_score"])):
                records.append(rec)
            for field, key in (("course_code", "courseCode"), ("course_name", "courseName"), ("semester", "semester"),
                               ("academic_year", "academicYear"), ("method", "methodName")):
                val = get(field)
                if val not in (None, "") and not meta.get(key):
                    meta[key] = normalize_digits_text(val).strip()
            for field, key in (("internal_weight", "internalWeight"), ("end_weight", "endSemWeight"), ("indirect_weight", "indirectWeight")):
                num, err = parse_number(get(field))
                if num is not None and not err and not meta.get(key):
                    meta[key] = num
            if kind == "CO":
                for outcome_code, col_idx in mapping_cols.items():
                    raw = row[col_idx] if col_idx < len(row) else None
                    if raw is None or normalize_digits_text(raw).strip() in ("", "-", "—", "–", "0"):
                        continue
                    num, err = parse_number(raw)
                    if err or num is None or num not in (1, 2, 3):
                        meta["issues"].append({
                            "outcomeCode": code, "category": "invalid_mapping_strength", "severity": "high",
                            "message": f"Mapping {code} → {outcome_code} has invalid strength '{raw}'. Valid values are 1, 2 or 3.",
                            "recommendation": "Correct the mapping strength to 1 (slight), 2 (moderate) or 3 (substantial).",
                        })
                        # Store an out-of-range strength so the finding is persisted and visible.
                        strength = int(num) if (not err and num is not None and abs(num) < 100) else 0
                    else:
                        strength = int(num)
                    if (code, outcome_code) in mapping_pairs:
                        meta["issues"].append({
                            "outcomeCode": code, "category": "duplicate_mapping", "severity": "medium",
                            "message": f"Duplicate mapping {code} → {outcome_code} in the workbook; the first value was retained.",
                            "recommendation": "Keep one mapping strength per CO and outcome.",
                        })
                        continue
                    mapping_pairs.add((code, outcome_code))
                    mappings.append({"co_code": code, "outcome_code": outcome_code, "outcome_kind": _kind_of(outcome_code),
                                     "strength": strength, "source_ref": f"{sheet_name}!{rn}"})

    if not records:
        raise ValueError(
            "No attainment rows were found. Include at least one row with CO Code and Internal / End Semester / Reported scores."
        )
    co_records = [r for r in records if r["kind"] == "CO"]
    if not co_records:
        raise ValueError("The workbook has no Course Outcome (CO) rows to validate.")
    # Only CO rows take mappings; PO/PSO rows from the workbook are summary claims.
    if not mapping_sheet_used and not mappings:
        meta["issues"].append({
            "outcomeCode": "", "category": "missing_mapping", "severity": "medium",
            "message": "No CO-PO/PSO mapping strengths were found in the workbook.",
            "recommendation": "Add mapping columns PO1..PO5 and PSO1..PSO2 (strength 1-3) or a separate mapping sheet.",
        })
    return {"records": records, "mappings": mappings, "meta": meta, "sheet": meta.get("sheet", "")}


def _clean_weights(internal: float, end_sem: float, indirect: float) -> tuple[float, float, float, str | None]:
    vals = [internal, end_sem, indirect]
    if any(v is None for v in vals):
        return internal, end_sem, indirect, "Weights are required."
    if any(abs(v) > 1 or v < 0 for v in vals):
        return internal, end_sem, indirect, "Weights must be between 0 and 1."
    if abs(sum(vals) - 1.0) > 0.01:
        return internal, end_sem, indirect, f"Weights must add up to 1.0 (current sum {sum(vals):.3f})."
    return internal, end_sem, indirect, None


def _dataset_out(db: Session, ds: AttainmentDataset) -> dict:
    records = db.query(AttainmentRecord).filter(AttainmentRecord.dataset_id == ds.id).order_by(AttainmentRecord.sort_order, AttainmentRecord.code).all()
    mappings = db.query(AttainmentMapping).filter(AttainmentMapping.dataset_id == ds.id).order_by(AttainmentMapping.co_code, AttainmentMapping.outcome_code).all()
    findings = db.query(AttainmentFinding).filter(AttainmentFinding.dataset_id == ds.id).order_by(AttainmentFinding.created_at, AttainmentFinding.id).all()
    co = [r for r in records if r.kind == "CO"]
    po = [r for r in records if r.kind == "PO"]
    pso = [r for r in records if r.kind == "PSO"]
    return {
        "id": ds.id, "departmentId": ds.department_id, "programmeId": ds.programme_id,
        "courseCode": ds.course_code, "courseName": ds.course_name, "semester": ds.semester,
        "academicYear": ds.academic_year, "frameworkId": ds.framework_id,
        "methodName": ds.method_name, "internalWeight": ds.internal_weight, "endSemWeight": ds.end_sem_weight,
        "indirectWeight": ds.indirect_weight, "target": ds.target, "rounding": ds.rounding,
        "sourceFileName": ds.source_file_name, "hasStoredFile": bool(ds.source_file_path),
        "evidenceDocId": ds.evidence_doc_id, "status": ds.status,
        "validationSummary": ds.validation_summary or {}, "notes": ds.notes,
        "uploadedBy": ds.uploaded_by, "updatedBy": ds.updated_by, "createdAt": ds.created_at, "updatedAt": ds.updated_at,
        "records": [{
            "id": r.id, "code": r.code, "kind": r.kind, "name": r.name, "target": r.target,
            "internalScore": r.internal_score, "endSemScore": r.end_sem_score, "indirectScore": r.indirect_score,
            "reportedScore": r.reported_score, "calculatedScore": r.calculated_score,
            "sourceRef": r.source_ref, "note": r.note,
        } for r in records],
        "mappings": [{
            "id": m.id, "coCode": m.co_code, "outcomeCode": m.outcome_code, "outcomeKind": m.outcome_kind,
            "strength": m.strength, "sourceRef": m.source_ref,
        } for m in mappings],
        "findings": [{
            "id": f.id, "outcomeCode": f.outcome_code, "category": f.category, "severity": f.severity,
            "message": f.message, "recommendation": f.recommendation, "field": f.field, "createdAt": f.created_at,
        } for f in findings],
        "coRecords": [r.code for r in co],
        "poOutcomes": [{"code": r.code, "calculatedScore": r.calculated_score, "reportedScore": r.reported_score} for r in po],
        "psoOutcomes": [{"code": r.code, "calculatedScore": r.calculated_score, "reportedScore": r.reported_score} for r in pso],
        "outcomeCounts": {"co": len(co), "po": len(po), "pso": len(pso)},
    }


def _create_findings(db: Session, ds: AttainmentDataset) -> list[AttainmentFinding]:
    return db.query(AttainmentFinding).filter(AttainmentFinding.dataset_id == ds.id).all()


def recalculate_dataset(db: Session, ds: AttainmentDataset, actor: User | None = None) -> dict:
    """Recalculate all CO and aggregated PO/PSO attainment and persist findings."""
    records = db.query(AttainmentRecord).filter(AttainmentRecord.dataset_id == ds.id).order_by(AttainmentRecord.sort_order, AttainmentRecord.code).all()
    co_records = [r for r in records if r.kind == "CO"]
    summary_claims = {r.code: r.reported_score for r in records if r.kind in ("PO", "PSO")}
    mappings = db.query(AttainmentMapping).filter(AttainmentMapping.dataset_id == ds.id).all()

    # Existing findings are replaced with fresh results from current values.
    for f in db.query(AttainmentFinding).filter(AttainmentFinding.dataset_id == ds.id).all():
        db.delete(f)
    db.flush()

    findings: list[dict] = []
    stamp = now_iso()

    def add(category: str, severity: str, message: str, recommendation: str, outcome_code: str = "", field: str = "") -> None:
        findings.append({
            "id": f"AF-{uuid.uuid4().hex[:10]}", "dataset_id": ds.id, "outcome_code": outcome_code,
            "category": category, "severity": severity, "message": message,
            "recommendation": recommendation, "field": field, "created_at": stamp,
        })

    w_int, w_end, w_ind = float(ds.internal_weight), float(ds.end_sem_weight), float(ds.indirect_weight)
    *_, w_err = _clean_weights(w_int, w_end, w_ind)
    if w_err:
        add("invalid_method", "high", f"Configured attainment weights are invalid: {w_err}",
            "Correct the weights so they add up to 1.0 and are between 0 and 1.", field="weights")
    tol = 0.500001 if ds.rounding == "nearest_integer" else 0.050001

    # Duplicate CO codes would make aggregation ambiguous.
    seen_codes: set[str] = set()
    for r in co_records:
        if r.code in seen_codes:
            add("duplicate_outcome", "medium", f"Outcome code {r.code} appears more than once.",
                "Keep one row per course outcome.", r.code, "code")
        seen_codes.add(r.code)

    co_calc: dict[str, float | None] = {}
    for r in co_records:
        code = r.code
        for field_name, label in (("internal_score", "Internal score"), ("end_sem_score", "End-semester score"), ("reported_score", "Reported attainment"), ("target", "Target")):
            val = getattr(r, field_name)
            if val is not None and (val < 0 or val > 100):
                add("invalid_value", "high", f"{code} {label} is {val:g}%, outside the permitted 0-100% range.",
                    f"Correct the {label.lower()} to a value between 0 and 100.", code, field_name)
        if r.note and "not a valid number" in r.note:
            add("invalid_value", "high", f"{code} contains non-numeric input: {r.note}",
                "Replace the invalid input with a numeric percentage.", code, "input")
        missing_components = []
        if r.internal_score is None:
            missing_components.append("internal score")
        if r.end_sem_score is None:
            missing_components.append("end-semester score")
        if w_ind > 0 and r.indirect_score is None:
            missing_components.append("indirect score")
        if missing_components:
            add("missing_input", "high", f"{code} is missing required input(s): {', '.join(missing_components)}.",
                "Enter the missing assessment component or leave the outcome uncalculated; do not assume a value.",
                code, "components")
        calc: float | None = None
        if not missing_components:
            parts = []
            total = 0.0
            if r.internal_score is not None:
                total += w_int * r.internal_score
                parts.append(f"{w_int:g} × {r.internal_score:g}")
            if r.end_sem_score is not None:
                total += w_end * r.end_sem_score
                parts.append(f"{w_end:g} × {r.end_sem_score:g}")
            if r.indirect_score is not None and w_ind > 0:
                total += w_ind * r.indirect_score
                parts.append(f"{w_ind:g} × {r.indirect_score:g}")
            calc = _round_score(total, ds.rounding)
            trace = " + ".join(parts)
            r.note = ((r.note + " | ") if r.note and "not a valid number" not in r.note else "") + f"Recalculated: {trace} = {total:.4f} → {calc:g}%."
        else:
            calc = None
        r.calculated_score = calc
        co_calc[code] = calc

        target = r.target if r.target is not None else ds.target
        if r.reported_score is None:
            add("missing_reported", "medium", f"{code} has no reported attainment value.",
                "Record the attainment value claimed by the department or state that it is not reported.", code, "reported_score")
        elif calc is None:
            if r.internal_score is None and r.end_sem_score is None:
                add("unsupported_claim", "high", f"{code} reports {r.reported_score:g}% without supporting internal or end-semester assessment inputs.",
                    "Provide the assessment records behind the claimed attainment, then recalculate.", code, "reported_score")
        else:
            diff = r.reported_score - calc
            if abs(diff) > tol:
                add("formula_inconsistent", "high",
                    f"{code} reports {r.reported_score:g}% but the configured weighted method gives {calc:g}% (difference {diff:+g} percentage points).",
                    f"Recompute {code} with {ds.method_name} and upload or save the corrected value with a calculation note.",
                    code, "reported_score")
            if abs(diff) >= 15 or (r.reported_score >= 99 and calc < 85):
                add("unusual_attainment", "high",
                    f"{code} reported attainment {r.reported_score:g}% is unusually far from the calculated {calc:g}% for the recorded components.",
                    "Check for a wrong formula, best-of-attempts selection, missing students or a data-entry error.", code, "reported_score")
        if calc is not None and target is not None and calc < target:
            add("below_target", "low", f"{code} calculated attainment {calc:g}% is below the configured target {target:g}%.",
                "Record an improvement action for this course outcome.", code, "target")

    # Mapping validation and aggregation.
    mapping_pairs: dict[tuple[str, str], int] = {}
    co_codes = {r.code for r in co_records}
    for m in mappings:
        if m.co_code not in co_codes:
            add("invalid_mapping", "medium", f"Mapping references {m.co_code}, which is not present in the CO rows.",
                "Correct the mapping or add the missing course outcome.", m.co_code, "mapping")
        if m.strength not in (1, 2, 3):
            add("invalid_mapping_strength", "high", f"Mapping {m.co_code} → {m.outcome_code} has strength {m.strength}; valid strengths are 1, 2 or 3.",
                "Set the CO-PO/PSO correlation to 1 (slight), 2 (moderate) or 3 (substantial).", m.co_code, "mapping")
        else:
            mapping_pairs[(m.co_code, m.outcome_code)] = m.strength
    for r in co_records:
        if not any(k[0] == r.code for k in mapping_pairs):
            add("missing_mapping", "medium", f"{r.code} is not mapped to any PO or PSO with a valid strength.",
                "Add CO-PO/PSO mapping strengths for this outcome.", r.code, "mapping")

    # Rebuild PO/PSO aggregated records from mappings and CO calculated scores.
    for old in [r for r in records if r.kind in ("PO", "PSO")]:
        db.delete(old)
    db.flush()
    outcome_codes: list[str] = []
    for (_, oc) in mapping_pairs:
        if oc not in outcome_codes:
            outcome_codes.append(oc)
    outcome_codes.sort(key=lambda c: (0 if c.startswith("PO") else 1, int(re.sub(r"\D", "", c) or 0)))
    aggregated: dict[str, float | None] = {}
    for oc in outcome_codes:
        pairs = [(co, strength) for (co, out), strength in mapping_pairs.items() if out == oc]
        usable = [(co, co_calc.get(co), strength) for co, strength in pairs if co_calc.get(co) is not None]
        weight_sum = sum(strength for _, _, strength in usable)
        value = round(sum(float(score) * strength for _, score, strength in usable) / weight_sum, 2) if weight_sum else None
        aggregated[oc] = value
        kind = _kind_of(oc)
        reported = summary_claims.get(oc)
        if reported is not None and value is not None and abs(reported - value) > 0.500001:
            add("aggregation_inconsistent", "high",
                f"{oc} reports {reported:g}% but the mapping-weighted aggregation of recalculated COs gives {value:g}%.",
                "Recalculate PO/PSO attainment from the corrected CO values and mapping strengths using the approved aggregation method.",
                oc, "reported_score")
        if value is None and pairs:
            add("missing_input", "medium", f"{oc} cannot be aggregated because its mapped COs have no calculated attainment.",
                "Complete the required assessment inputs for the mapped course outcomes.", oc, "aggregation")
        db.add(AttainmentRecord(
            id=f"ar-{uuid.uuid4().hex[:10]}", dataset_id=ds.id, code=oc, kind=kind,
            name=f"{'Programme Specific Outcome' if kind == 'PSO' else 'Programme Outcome'} {oc}",
            target=ds.target, reported_score=reported, calculated_score=value,
            source_ref="Calculated from CO-PO/PSO mapping", note="Mapping-weighted aggregation of recalculated CO attainment.",
            sort_order=100 + outcome_codes.index(oc),
        ))

    # Cross-department method and mapping consistency (do not assume equal values).
    if ds.course_code:
        others = db.query(AttainmentDataset).filter(
            AttainmentDataset.id != ds.id,
            func_lower(AttainmentDataset.course_code) == ds.course_code.strip().lower(),
            AttainmentDataset.academic_year == ds.academic_year,
            AttainmentDataset.department_id != ds.department_id,
        ).all()
        for other in others:
            if (abs(other.internal_weight - ds.internal_weight) > 1e-6 or abs(other.end_sem_weight - ds.end_sem_weight) > 1e-6
                    or abs(other.indirect_weight - ds.indirect_weight) > 1e-6):
                add("method_inconsistent", "high",
                    f"Calculation weights for {ds.course_code} differ from {other.department_id} ({other.method_name}: "
                    f"{other.internal_weight:g}/{other.end_sem_weight:g}/{other.indirect_weight:g} vs {w_int:g}/{w_end:g}/{w_ind:g}).",
                    "Confirm and apply the institution-approved calculation method consistently across departments.", field="weights")
            other_maps = {(m.co_code, m.outcome_code): m.strength for m in db.query(AttainmentMapping).filter(AttainmentMapping.dataset_id == other.id).all()}
            for (co, oc), strength in mapping_pairs.items():
                if (co, oc) in other_maps and other_maps[(co, oc)] != strength:
                    add("mapping_inconsistent", "medium",
                        f"Mapping strength {co} → {oc} is {strength} here but {other_maps[(co, oc)]} in {other.department_id} for the same course.",
                        "Align the approved CO-PO/PSO mapping strengths across departments for the same course.", co, "mapping")

    # Supporting evidence link.
    if ds.evidence_doc_id:
        doc = db.get(Document, ds.evidence_doc_id)
        if doc is None or doc.deleted_at:
            add("missing_evidence_link", "medium", f"Linked evidence record {ds.evidence_doc_id} was not found.",
                "Link the attainment dataset to a valid evidence record.", field="evidence")
        elif doc.status != "verified":
            add("unsupported_claim", "high",
                f"Linked evidence {doc.file_name} is in status '{doc.status}', not verified. Attainment is not validated evidence yet.",
                "Verify the corrected workbook in Classification review before relying on it for scoring.", field="evidence")
    else:
        add("missing_evidence_link", "medium", "No evidence document is linked to this attainment dataset.",
            "Upload the workbook as evidence and link its evidence record to this dataset.", field="evidence")

    # Persist findings and summary.
    for payload in findings:
        db.add(AttainmentFinding(**payload))
    sev_counts = {s: sum(1 for f in findings if f["severity"] == s) for s in ("critical", "high", "medium", "low")}
    inconsistent = sum(1 for f in findings if f["category"] in ("formula_inconsistent", "aggregation_inconsistent", "unusual_attainment"))
    if sev_counts["critical"] or sev_counts["high"]:
        status = "needs_correction"
    elif sev_counts["medium"]:
        status = "needs_review"
    else:
        status = "consistent"
    ds.status = status
    ds.updated_at = now_iso()
    valid_co = [v for v in co_calc.values() if v is not None]
    ds.validation_summary = {
        "findingCount": len(findings), "severityCounts": sev_counts,
        "inconsistentOutcomeCount": inconsistent, "outcomesChecked": len(co_records),
        "outcomesCalculated": len(valid_co),
        "meanCalculated": round(sum(valid_co) / len(valid_co), 2) if valid_co else None,
        "poCount": len([o for o in outcome_codes if o.startswith("PO")]),
        "psoCount": len([o for o in outcome_codes if o.startswith("PSO")]),
        "status": status, "checkedAt": now_iso(),
    }
    if actor is not None:
        log_audit(
            db, actor, "Attainment recalculated", "Attainment", f"{ds.course_code} · {ds.semester or ds.academic_year} · {ds.department_id}",
            f"Recalculated {len(co_records)} CO(s) using {ds.method_name} ({w_int:g}/{w_end:g}/{w_ind:g}); "
            f"{len(findings)} finding(s) persisted ({sev_counts['high']} high). Status: {status}.",
            ds.department_id,
        )
    return _dataset_out(db, ds)


def func_lower(column):
    from sqlalchemy import func
    return func.lower(column)


def _create_records_and_mappings(db: Session, ds: AttainmentDataset, records: list[dict], mappings: list[dict]) -> None:
    seen_mapping: set[tuple[str, str]] = set()
    for idx, r in enumerate(records):
        rec_code = _code(r.get("code"))
        if not rec_code:
            continue
        kind = str(r.get("kind") or _kind_of(rec_code)).upper()
        if kind not in ("CO", "PO", "PSO"):
            kind = "CO"
        target, _ = parse_number(r.get("target")) if isinstance(r.get("target"), str) else (r.get("target"), None)
        vals = {}
        for key, field in (("internalScore", "internal_score"), ("endSemScore", "end_sem_score"), ("indirectScore", "indirect_score"), ("reportedScore", "reported_score")):
            raw = r.get(key) if key in r else r.get(field)
            num, err = parse_number(raw)
            vals[field] = num
        db.add(AttainmentRecord(
            id=f"ar-{uuid.uuid4().hex[:10]}", dataset_id=ds.id, code=rec_code, kind=kind,
            name=str(r.get("name") or "").strip()[:300], target=target if target is not None else ds.target,
            internal_score=vals["internal_score"], end_sem_score=vals["end_sem_score"],
            indirect_score=vals["indirect_score"], reported_score=vals["reported_score"],
            calculated_score=None, source_ref=str(r.get("sourceRef") or r.get("source_ref") or "")[:200],
            note=str(r.get("note") or "")[:800], sort_order=idx,
        ))
    for m in mappings:
        co = _code(m.get("coCode") or m.get("co_code"))
        oc = _code(m.get("outcomeCode") or m.get("outcome_code"))
        if not co or not oc or (co, oc) in seen_mapping:
            continue
        seen_mapping.add((co, oc))
        raw_strength = m.get("strength")
        num, err = parse_number(raw_strength)
        strength = int(round(num)) if (num is not None and not err) else 0
        db.add(AttainmentMapping(
            dataset_id=ds.id, co_code=co, outcome_code=oc, outcome_kind=_kind_of(oc), strength=strength,
            source_ref=str(m.get("sourceRef") or m.get("source_ref") or "")[:120],
        ))
    db.flush()


def create_dataset(
    db: Session, actor: User, *, department_id: str, programme_id: str, course_code: str, course_name: str,
    semester: str, academic_year: str, method_name: str, internal_weight: float, end_sem_weight: float,
    indirect_weight: float, target: float, rounding: str, records: list[dict], mappings: list[dict],
    source_file_name: str = "", source_file_path: str | None = None, evidence_doc_id: str | None = None,
    notes: str = "", parse_issues: list[dict] | None = None,
) -> dict:
    _, _, _, w_err = _clean_weights(float(internal_weight), float(end_sem_weight), float(indirect_weight))
    if w_err:
        raise ValueError(w_err)
    if target is None or target < 0 or target > 100:
        raise ValueError("Target attainment must be between 0 and 100.")
    if rounding not in ("nearest_integer", "two_decimals"):
        raise ValueError("Rounding must be 'nearest_integer' or 'two_decimals'.")
    if not records:
        raise ValueError("At least one attainment record is required.")
    fw_id = str(get_setting(db, "activeFrameworkId", "") or "")
    ds = AttainmentDataset(
        id=f"ATT-{uuid.uuid4().hex[:10]}", department_id=department_id, programme_id=programme_id,
        course_code=course_code.strip(), course_name=course_name.strip(), semester=semester.strip(),
        academic_year=academic_year.strip() or "2025-26", framework_id=fw_id,
        method_name=method_name.strip() or DEFAULT_METHOD_NAME,
        internal_weight=float(internal_weight), end_sem_weight=float(end_sem_weight), indirect_weight=float(indirect_weight),
        target=float(target), rounding=rounding, source_file_name=source_file_name[:255], source_file_path=source_file_path,
        evidence_doc_id=evidence_doc_id or None, status="needs_review",
        validation_summary={}, notes=notes.strip()[:2000], uploaded_by=actor.name, updated_by=actor.name,
        created_at=now_iso(), updated_at=now_iso(),
    )
    db.add(ds)
    db.flush()
    _create_records_and_mappings(db, ds, records, mappings)
    out = recalculate_dataset(db, ds, actor=actor)
    # Keep explicit workbook parse issues as persisted findings as well.
    for issue in parse_issues or []:
        db.add(AttainmentFinding(
            id=f"AF-{uuid.uuid4().hex[:10]}", dataset_id=ds.id, outcome_code=str(issue.get("outcomeCode") or ""),
            category=str(issue.get("category") or "parse_issue"), severity=str(issue.get("severity") or "medium"),
            message=str(issue.get("message") or "")[:1000], recommendation=str(issue.get("recommendation") or "")[:1000],
            field="workbook", created_at=now_iso(),
        ))
    if parse_issues:
        db.flush()
        out = _dataset_out(db, ds)
    log_audit(
        db, actor, "Attainment dataset imported", "Attainment", f"{ds.course_code} · {ds.course_name} · {ds.department_id}",
        f"Created dataset {ds.id} from {source_file_name or 'manual entry'} with {len(records)} record(s), "
        f"{len(mappings)} mapping(s). Method: {ds.method_name} ({ds.internal_weight:g}/{ds.end_sem_weight:g}/{ds.indirect_weight:g}), "
        f"target {ds.target:g}%. {len(out['findings'])} validation finding(s).",
        ds.department_id,
    )
    return out


def apply_dataset_to_scoring(db: Session, ds: AttainmentDataset, actor: User) -> dict:
    """Write validated/calculated attainment values into declared attainment-rule inputs of the active framework."""
    fw_id = str(get_setting(db, "activeFrameworkId", "") or "")
    fw = db.get(FrameworkVersion, fw_id) if fw_id else None
    if not fw:
        raise ValueError("No active framework is configured.")
    records = db.query(AttainmentRecord).filter(AttainmentRecord.dataset_id == ds.id).all()
    co_vals = [r.calculated_score for r in records if r.kind == "CO" and r.calculated_score is not None]
    po_vals = [r.calculated_score for r in records if r.kind == "PO" and r.calculated_score is not None]
    pso_vals = [r.calculated_score for r in records if r.kind == "PSO" and r.calculated_score is not None]
    means = {
        "co": round(sum(co_vals) / len(co_vals), 2) if co_vals else None,
        "po": round(sum(po_vals) / len(po_vals), 2) if po_vals else None,
        "pso": round(sum(pso_vals) / len(pso_vals), 2) if pso_vals else None,
    }
    cycle = ds.academic_year or str(get_setting(db, "selectedAcademicYear", "2025-26"))
    programme = ds.programme_id or "ALL"
    applied: list[dict] = []
    for crit in fw.criteria:
        for rule in (crit.rules or []):
            if rule.get("type") != "attainment":
                continue
            for inp in rule.get("inputs") or []:
                key = str(inp.get("key") or "")
                low = key.lower()
                if "pso" in low:
                    kind = "pso"
                elif "po" in low and "co" not in low:
                    kind = "po"
                else:
                    kind = "co"
                value = means[kind]
                if value is None or not key:
                    continue
                row = db.query(ScoreInput).filter(
                    ScoreInput.framework_id == fw.id, ScoreInput.cycle_id == cycle,
                    ScoreInput.programme_id == programme, ScoreInput.key == key,
                ).first()
                if row is None:
                    row = ScoreInput(
                        id=f"SI-{uuid.uuid4().hex[:10]}", framework_id=fw.id, cycle_id=cycle, programme_id=programme,
                        key=key, value=value, unit=inp.get("unit", "%"), source=f"Attainment dataset {ds.id}",
                        note=f"Calculated from {ds.course_code or 'course'} {ds.semester or ''} attainment dataset; mean {kind.upper()} attainment.",
                        updated_by=actor.name, updated_at=now_iso(),
                    )
                    db.add(row)
                else:
                    row.value = value
                    row.source = f"Attainment dataset {ds.id}"
                    row.note = f"Recalculated mean {kind.upper()} attainment from dataset {ds.id}."
                    row.updated_by = actor.name
                    row.updated_at = now_iso()
                applied.append({"frameworkId": fw.id, "ruleId": rule.get("id"), "criterionId": crit.code,
                                "key": key, "value": value, "unit": inp.get("unit", "%"), "kind": kind})
    if not applied:
        raise ValueError("The active framework has no attainment-type rule inputs to receive these values.")
    log_audit(
        db, actor, "Attainment applied to scoring", "Attainment", f"{ds.id} · {ds.course_code}",
        "Applied recalculated attainment (" + ", ".join(f"{a['key']}={a['value']:g}" for a in applied) + f") to framework {fw.id} "
        f"for cycle {cycle}, programme {programme}. Attainment findings: {ds.status}.",
        ds.department_id,
    )
    return {"ok": True, "applied": applied, "frameworkId": fw.id, "cycleId": cycle, "programmeId": programme,
            "means": means, "dataset": _dataset_out(db, ds)}


def ensure_demo_attainment(db: Session) -> bool:
    """Seed one persisted synthetic attainment dataset (CSE Semester 4 DSA) if absent."""
    if db.get(AttainmentDataset, "ATT-DEMO-CSE-DSA") is not None:
        return False
    from ..models import Department
    if db.get(Department, "CSE") is None:
        return False
    prog = db.query(Program).filter(Program.department_id == "CSE").first()
    evidence = db.get(Document, "d-cse-attain-4")
    ds = AttainmentDataset(
        id="ATT-DEMO-CSE-DSA", department_id="CSE", programme_id=prog.id if prog else "ALL",
        course_code="22317", course_name="Data Structures & Algorithms", semester="Semester 4",
        academic_year="2025-26", framework_id=str(get_setting(db, "activeFrameworkId", "fw-2-4") or "fw-2-4"),
        method_name="DEMO-WEIGHTED-30-70 v1", internal_weight=0.30, end_sem_weight=0.70, indirect_weight=0.0,
        target=65.0, rounding="nearest_integer", source_file_name="CO_PO_Attainment_Semester_4.xlsx",
        source_file_path=None, evidence_doc_id=evidence.id if evidence else None, status="needs_review",
        validation_summary={}, notes="Synthetic demonstration workbook values stored as database records. Replace with an approved institutional workbook before real use.",
        uploaded_by="Rohan Mehta", updated_by="System", created_at=now_iso(), updated_at=now_iso(),
    )
    db.add(ds)
    db.flush()
    records = [
        {"code": "CO1", "kind": "CO", "name": "Describe linear data structures and their operations", "internalScore": 80, "endSemScore": 77, "reportedScore": 78, "target": 65, "sourceRef": "CO_Attainment!C11:G11 · Summary!D11"},
        {"code": "CO2", "kind": "CO", "name": "Apply stacks and queues to solve computational problems", "internalScore": 80, "endSemScore": 63, "reportedScore": 82, "target": 65, "sourceRef": "Summary!D14 · CO_Attainment!D18:G22"},
        {"code": "CO3", "kind": "CO", "name": "Implement searching and sorting techniques", "internalScore": 74, "endSemScore": 74, "reportedScore": 74, "target": 65, "sourceRef": "CO_Attainment!C25:G25 · Summary!D17"},
        {"code": "CO4", "kind": "CO", "name": "Select an appropriate data structure for a given problem", "internalScore": 72, "endSemScore": 68, "reportedScore": 69, "target": 65, "sourceRef": "CO_Attainment!C32:G32 · Summary!D20"},
    ]
    mapping_rows = {
        "CO1": [3, 2, 1, 1, 1, 2, 1],
        "CO2": [3, 3, 3, 2, 2, 3, 2],
        "CO3": [2, 3, 3, 2, 2, 3, 3],
        "CO4": [3, 3, 2, 2, 3, 3, 3],
    }
    cols = ["PO1", "PO2", "PO3", "PO4", "PO5", "PSO1", "PSO2"]
    mappings = []
    for co, vals in mapping_rows.items():
        for col, val in zip(cols, vals):
            mappings.append({"co_code": co, "outcome_code": col, "outcome_kind": _kind_of(col), "strength": val, "source_ref": "CO_PO_Mapping"})
    _create_records_and_mappings(db, ds, records, mappings)
    recalculate_dataset(db, ds, actor=None)
    db.flush()
    return True

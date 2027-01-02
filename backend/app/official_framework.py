"""Insert the source-verified official NBA Diploma Engineering SAR (January 2026) framework.

The framework is kept as a separate published version so the existing demonstration framework
and its seeded readiness data remain unchanged until an administrator explicitly activates it.
"""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from . import models
from .services.rules import normalise_rules

OFFICIAL_FRAMEWORK_ID = "fw-nba-2026"
OFFICIAL_FRAMEWORK_FILE = Path(__file__).resolve().parent / "official_framework_2026.json"


def scoped_input_rules(rules: list[dict]) -> list[dict]:
    """Give C4 year groups and shared first-year faculty their own input keys."""
    prefixes = {"NBA-4_3": "api_first_", "NBA-4_4": "api_second_", "NBA-4_5": "api_third_", "NBA-8_2": "shared_"}
    result = []
    for rule in rules:
        prefix = prefixes.get(rule["id"])
        if not prefix:
            result.append(rule)
            continue
        names = {item["key"]: prefix + item["key"] for item in rule["inputs"] if not item["key"].startswith(prefix)}
        # These names occur as values in the input declarations and formula references.
        def replace(value):
            if isinstance(value, str):
                return names.get(value, value)
            if isinstance(value, dict):
                return {key: replace(item) for key, item in value.items()}
            if isinstance(value, list):
                return [replace(item) for item in value]
            return value
        scoped = replace(rule)
        if prefix.startswith("api_"):
            level = {"api_first_": "First-year", "api_second_": "Second-year", "api_third_": "Third-year"}[prefix]
            scoped["inputs"] = [
                {**item, "label": item["label"] if item["label"].startswith(level) else f"{level} · {item['label']}"}
                for item in scoped["inputs"]
            ]
        result.append(scoped)
    return result


def load_official_framework() -> dict:
    data = json.loads(OFFICIAL_FRAMEWORK_FILE.read_text(encoding="utf-8"))
    for criterion in data["criteria"]:
        criterion["rules"] = scoped_input_rules(criterion["rules"])
    return data


def ensure_official_framework(db: Session) -> bool:
    """Create the official framework version if absent. Returns True when inserted."""
    existing = db.get(models.FrameworkVersion, OFFICIAL_FRAMEWORK_ID)
    if existing is not None:
        updated = False
        for criterion in existing.criteria:
            rules = scoped_input_rules(criterion.rules or [])
            if rules != criterion.rules:
                criterion.rules = rules
                updated = True
        return updated
    data = load_official_framework()
    fw = models.FrameworkVersion(
        id=data["id"], label=data["label"], sar_version=data["sarVersion"],
        effective_cycle=data.get("effectiveCycle", "2025-26"), effective_date=data.get("effectiveDate"),
        status=data.get("status", "published"), source_reference=data["sourceReference"][:300],
        publication_info=data.get("publicationInfo", ""), notes=data.get("notes", ""),
        total_marks=float(data["totalMarks"]), is_demo_configuration=False,
        validation_status="official_source_verified", created_at=data.get("createdAt", "2026-12-21"),
        created_by=data.get("createdBy", "Evident official source import"),
        approved_by="Verified against NBA published SAR (source import)", approved_at=data.get("createdAt", "2026-12-21"),
    )
    db.add(fw)
    db.flush()
    for idx, c in enumerate(data["criteria"]):
        subs = []
        for s in c.get("subcriteria") or []:
            entry = {
                "code": str(s.get("code", "")).upper(), "label": str(s.get("label", "")),
                "hint": str(s.get("hint", "")), "requiredEvidence": bool(s.get("requiredEvidence", True)),
            }
            if s.get("evidenceType"):
                entry["evidenceType"] = str(s["evidenceType"])[:160]
            subs.append(entry)
        sub_codes = sorted(s["code"] for s in subs)
        rules = normalise_rules(c.get("rules") or [], c["code"], sub_codes, float(c["maxMarks"]), False, allow_external=True)
        db.add(models.FrameworkCriterion(
            framework_id=fw.id, code=c["code"], name=c["name"], short_name=c.get("shortName", c["name"])[:120],
            max_marks=float(c["maxMarks"]), kind=c.get("kind", "program"), description=c.get("description", ""),
            reference=str(c.get("reference", ""))[:200], subcriteria=subs,
            checklist=[{"id": s["code"], "label": s["label"], "hint": s["hint"]} for s in subs],
            rules=rules, sort_order=idx,
        ))
    db.flush()
    return True

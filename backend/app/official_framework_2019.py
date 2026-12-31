"""Insert the source-verified official NBA 2019 Diploma Engineering framework."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from . import models
from .services.rules import normalise_rules

OFFICIAL_2019_FRAMEWORK_ID = "fw-nba-2019"
OFFICIAL_2019_FRAMEWORK_FILE = Path(__file__).resolve().parent / "official_framework_2019.json"


def load_official_framework_2019() -> dict:
    return json.loads(OFFICIAL_2019_FRAMEWORK_FILE.read_text(encoding="utf-8"))


def ensure_official_framework_2019(db: Session) -> bool:
    """Create the official 2019 framework if absent. Returns True when inserted."""
    if db.get(models.FrameworkVersion, OFFICIAL_2019_FRAMEWORK_ID) is not None:
        return False
    data = load_official_framework_2019()
    fw = models.FrameworkVersion(
        id=data["id"], label=data["label"], sar_version=data["sarVersion"],
        effective_cycle=data.get("effectiveCycle", "2025-26"), effective_date=data.get("effectiveDate"),
        status=data.get("status", "published"), source_reference=data["sourceReference"][:300],
        publication_info=data.get("publicationInfo", ""), notes=data.get("notes", ""),
        total_marks=float(data["totalMarks"]), is_demo_configuration=False,
        validation_status="official_source_verified", created_at=data.get("createdAt", "2026-12-27"),
        created_by=data.get("createdBy", "Evident official source import"),
        approved_by="Verified against NBA published Manual (November 2019) and SAR (January 2019)",
        approved_at=data.get("createdAt", "2026-12-27"),
        eligibility_rules=data.get("eligibilityRules") or {},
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
        # normalise_rules accepts externally_validated only through allow_external; keep official source stamp.
        for r in rules:
            r["validationStatus"] = "official_source_verified"
        db.add(models.FrameworkCriterion(
            framework_id=fw.id, code=c["code"], name=c["name"], short_name=c.get("shortName", c["name"])[:120],
            max_marks=float(c["maxMarks"]), kind=c.get("kind", "program"), description=c.get("description", ""),
            reference=str(c.get("reference", ""))[:200], subcriteria=subs,
            checklist=[{"id": s["code"], "label": s["label"], "hint": s["hint"]} for s in subs],
            rules=rules, sort_order=idx,
        ))
    db.flush()
    return True

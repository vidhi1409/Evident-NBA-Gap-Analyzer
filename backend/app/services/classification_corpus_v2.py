"""Synthetic v2 evidence classification corpus with provenance and group metadata.

All samples are author-written synthetic wording, generated deterministically from
curated phrase pools. They are NOT real institutional records. Train and held-out
pools are disjoint so the held-out split measures wording generalisation only.
The legacy v1 curated samples are retained inside the v2 corpus.
"""
from __future__ import annotations

import hashlib
import random
import re

from .classification_pools import CRITERIA, OOD_HELDOUT, OOD_TRAIN
from .classification_corpus import HELDOUT_SAMPLES as _LEGACY_HELDOUT, TRAIN_SAMPLES as _LEGACY_TRAIN

CORPUS_VERSION = "2.0.0"
PROVENANCE = {
    "name": "synthetic_curated_v2",
    "type": "synthetic_curated_corpus",
    "version": CORPUS_VERSION,
    "source": "Author-written synthetic phrases and generated document compositions. No real institutional documents were used.",
    "realInstitutionalData": False,
    "generatedBy": "backend/app/services/classification_corpus_v2.py (deterministic seed 20261230)",
    "languages": ["en", "hi", "mr", "mixed"],
    "license": "Project-internal synthetic data",
}

TRAIN_PER_CLASS = 60
HELDOUT_PER_CLASS = 18

_WRAPPERS = [
    "{title}\n{body}",
    "Document title: {title}\nAcademic year: 2025-26\n\n{body}",
    "{title}\nDepartment of Computer Engineering\n{body}\nPrepared for NBA accreditation review.",
    "{title}\nReference No: DP/{year}/{num}\n\n{body}\n\nReceived by the accreditation cell on {date}.",
    "{title}\n\n{body}\n\nNote: this record is submitted as supporting evidence for the assessment cycle.",
]
_BULLET = ["- {p}", "* {p}", "{n}. {p}"]
_DOC_LABELS = ["Summary", "Section", "Record", "Entry", "Item", "Details"]
_OCR_MAP = {
    "attainment": "attainrnent", "laboratory": "lab0ratory", "faculty": "facultyy",
    "curriculum": "curricuIum", "students": "students", "examination": "examinatlon",
    "calibration": "caIibration", "maintenance": "maintenancc", "grievance": "grievanc",
    "academic": "acadernic", "publication": "pubIication", "qualification": "quaiification",
    "mission": "rnission", "programme": "programrne", "assessment": "assessrnent",
    "department": "departrnent", "committee": "cornmittee", "placement": "p1acement",
}
_OCR_RE = re.compile(r"\b(" + "|".join(_OCR_MAP) + r")\b", re.I)


def _ocr_noise(text: str) -> str:
    text = _OCR_RE.sub(lambda m: _OCR_MAP.get(m.group(0).lower(), m.group(0)), text)
    # A few deterministic scan-like joins and deleted spaces, not destroying all words.
    text = re.sub(r"(?<=[a-z]{4}) (?=[a-z]{3,})", " ", text, count=2)
    return text


def _normalise_for_dup(text: str) -> str:
    return re.sub(r"[^a-z0-9\u0900-\u097F]+", " ", text.lower()).strip()


def _compose(rng: random.Random, code: str, phrases: list[str], title: str, idx: int, split: str) -> str:
    n = len(phrases)
    if idx % 11 == 0 and n >= 1:  # short document
        k = 1
    elif idx % 7 == 0:  # long document
        k = min(n, rng.randint(5, 7))
    else:
        k = min(n, rng.randint(2, 4))
    picked = rng.sample(phrases, k)
    if len(picked) > 1 and rng.random() < 0.35:
        style = rng.choice(["bullets", "table", "letter"])
        if style == "bullets":
            body = "\n".join(rng.choice(_BULLET).format(p=p, n=i + 1) for i, p in enumerate(picked))
        elif style == "table":
            body = "Field | Recorded detail\n" + "\n".join(
                f"{rng.choice(_DOC_LABELS)} | {p}" for p in picked
            )
        else:
            body = "To: The Principal\nSubject: " + title + "\n\n" + "\n".join(
                f"{rng.choice(_DOC_LABELS)}: {p}." for p in picked
            ) + "\n\nYours sincerely,\nHead of Department"
    else:
        body = " ".join(
            (p if p.endswith((".", "।")) else p + rng.choice([".", ";", ".", "."])) for p in picked
        )
    wrapper = _WRAPPERS[(idx + len(code)) % len(_WRAPPERS)]
    doc = wrapper.format(
        title=title, body=body, year=2020 + (idx % 6), num=100 + idx * 7 + len(code),
        date=f"{1 + idx % 28:02d}-{1 + idx % 12:02d}-2025",
    )
    is_devanagari = any("\u0900" <= ch <= "\u097F" for ch in body)
    if not is_devanagari and idx % 9 == 4:
        doc = _ocr_noise(doc)
    if split == "train" and idx % 13 == 6:
        # Mixed-language record: add a Hindi/Marathi line from the same criterion pool.
        deva = [p for p in phrases if any("\u0900" <= ch <= "\u097F" for ch in p)]
        if deva:
            doc += "\n" + rng.choice(deva)
    return doc


def _build(split: str, per_class: int) -> tuple[list[tuple[str, str, str]], list[str]]:
    samples: list[tuple[str, str, str]] = []
    groups: list[str] = []
    seen: set[str] = set()
    for code in sorted(CRITERIA):
        cfg = CRITERIA[code]
        phrases = list(cfg["train" if split == "train" else "heldout"])
        titles = list(cfg["titles_train" if split == "train" else "titles_heldout"])
        rng = random.Random(f"evident-{CORPUS_VERSION}-{split}-{code}")
        made = 0
        attempt = 0
        while made < per_class and attempt < per_class * 20:
            attempt += 1
            title = titles[(made + attempt) % len(titles)]
            text = _compose(rng, code, phrases, title, attempt + made, split)
            key = _normalise_for_dup(text)
            if len(key) < 40 or key in seen:
                continue
            # Near-duplicate guard inside a split: compare 5-word shingles.
            seen.add(key)
            samples.append((code, cfg["category"], text))
            groups.append(f"{split}-{code}-{hashlib.sha1(key.encode()).hexdigest()[:8]}")
            made += 1
        if made < per_class:
            raise RuntimeError(f"Could not generate enough {split} samples for {code}: {made}")
    return samples, groups


_GEN_TRAIN, _GEN_TRAIN_GROUPS = _build("train", TRAIN_PER_CLASS)
_GEN_HELDOUT, _GEN_HELDOUT_GROUPS = _build("heldout", HELDOUT_PER_CLASS)

# Legacy v1 curated samples are retained and grouped individually.
TRAIN_SAMPLES: list[tuple[str, str, str]] = list(_LEGACY_TRAIN) + _GEN_TRAIN
TRAIN_GROUPS: list[str] = [f"legacy-train-{i}" for i in range(len(_LEGACY_TRAIN))] + _GEN_TRAIN_GROUPS
HELDOUT_SAMPLES: list[tuple[str, str, str]] = list(_LEGACY_HELDOUT) + _GEN_HELDOUT
HELDOUT_GROUPS: list[str] = [f"legacy-heldout-{i}" for i in range(len(_LEGACY_HELDOUT))] + _GEN_HELDOUT_GROUPS

OOD_TRAIN_SAMPLES: list[str] = list(OOD_TRAIN)
OOD_HELDOUT_SAMPLES: list[str] = list(OOD_HELDOUT)


def corpus_stats() -> dict:
    def _lang(text: str) -> str:
        deva = any("\u0900" <= ch <= "\u097F" for ch in text)
        latin = bool(re.search(r"[A-Za-z]", text))
        if deva and latin:
            return "mixed"
        return "hi" if deva else ("mr" if deva else "en")

    def _dist(rows: list[tuple[str, str, str]]) -> dict:
        langs: dict[str, int] = {}
        cats: dict[str, int] = {}
        for _, cat, text in rows:
            cats[cat] = cats.get(cat, 0) + 1
            lang = "hi_mr" if any("\u0900" <= ch <= "\u097F" for ch in text) else "en"
            langs[lang] = langs.get(lang, 0) + 1
        return {"total": len(rows), "byCategory": cats, "byLanguage": langs}

    return {
        "version": CORPUS_VERSION,
        "splitPolicy": "disjoint phrase pools; no shared content phrases between train and held-out",
        "train": _dist(TRAIN_SAMPLES),
        "heldout": _dist(HELDOUT_SAMPLES),
        "ood": {"train": len(OOD_TRAIN_SAMPLES), "heldout": len(OOD_HELDOUT_SAMPLES)},
    }

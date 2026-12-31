"""Generate Hindi and Marathi translations for extracted static UI strings.

Uses the public Google Translate web endpoint for draft translations of the source catalogue.
Translations are saved to src/lib/translations.generated.ts so the UI can switch immediately.
Existing curated translations in src/lib/i18n.tsx take precedence over generated entries.
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "scripts" / "ui-strings.json"
OUTPUT = ROOT / "src" / "lib" / "translations.generated.ts"
CACHE = ROOT / "scripts" / "ui-translations-cache.json"

PROTECT_RE = re.compile(
    r"(\{[A-Za-z0-9_]+\}|https?://\S+|\b(?:Evident|NBA|SAR|API|OCR|ERP|PDF|CSV|XLSX|DOCX|PNG|JPG|JPEG|ZIP|SMTP|TLS|SSL|STARTTLS|FDP|STTP|SGPA|CGPA|SWAYAM|NPTEL|MOOC|MOOCs|AI|ID|URL|SHA-256|C\d+(?:\.\d+)?)\b)"
)


def protect(text: str) -> tuple[str, list[str]]:
    tokens: list[str] = []

    def repl(match: re.Match[str]) -> str:
        tokens.append(match.group(0))
        return f"ZQ{len(tokens) - 1}QZ"

    return PROTECT_RE.sub(repl, text), tokens


def restore(text: str, tokens: list[str]) -> str:
    for idx, value in enumerate(tokens):
        text = text.replace(f"ZQ{idx}QZ", value).replace(f"ZQ {idx} QZ", value)
        text = re.sub(rf"ZQ\s*{idx}\s*QZ", lambda _m, v=value: v, text)
    return text


def translate_batch(lines: list[str], lang: str) -> list[str]:
    query = "\n".join(lines)
    url = (
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl="
        + lang + "&dt=t&q=" + urllib.parse.quote(query)
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=45) as response:
                data = json.load(response)
            out = "".join(part[0] for part in data[0] if part and part[0])
            got = out.split("\n")
            if len(got) == len(lines):
                return [x.strip() for x in got]
            # If line count changed, retry one by one below.
            break
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    # Fallback: translate each line separately so one bad line does not spoil a batch.
    results = []
    for line in lines:
        one = urllib.request.Request(
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl="
            + lang + "&dt=t&q=" + urllib.parse.quote(line),
            headers={"User-Agent": "Mozilla/5.0"},
        )
        try:
            with urllib.request.urlopen(one, timeout=30) as response:
                data = json.load(response)
            results.append("".join(part[0] for part in data[0] if part and part[0]).strip())
        except Exception:
            results.append("")
        time.sleep(0.1)
    return results


def batches(items: list[str], max_chars: int = 1800) -> list[list[str]]:
    out, cur, size = [], [], 0
    for item in items:
        if cur and size + len(item) + 1 > max_chars:
            out.append(cur)
            cur, size = [], 0
        cur.append(item)
        size += len(item) + 1
    if cur:
        out.append(cur)
    return out


def main() -> None:
    strings: list[str] = json.loads(INPUT.read_text(encoding="utf-8"))
    cache: dict[str, dict[str, str]] = {}
    if CACHE.exists():
        cache = json.loads(CACHE.read_text(encoding="utf-8"))
    todo = [s for s in strings if s not in cache or not cache[s].get("hi") or not cache[s].get("mr")]
    print(f"strings={len(strings)} cached={len(strings) - len(todo)} todo={len(todo)}", flush=True)
    for lang in ("hi", "mr"):
        remaining = [s for s in strings if not cache.get(s, {}).get(lang)]
        for idx, batch in enumerate(batches(remaining)):
            protected, token_maps = [], []
            for text in batch:
                p, tokens = protect(text)
                protected.append(p)
                token_maps.append(tokens)
            translated = translate_batch(protected, lang)
            for original, result, tokens in zip(batch, translated, token_maps):
                if not result:
                    continue
                restored = restore(result, tokens)
                cache.setdefault(original, {})[lang] = restored
            if idx % 5 == 0:
                CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"{lang} batch {idx + 1}/{len(batches(remaining))} cached={len(cache)}", flush=True)
            time.sleep(0.15)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    missing = [s for s in strings if not cache.get(s, {}).get("hi") or not cache.get(s, {}).get("mr")]
    print(f"translated={len(strings) - len(missing)} missing={len(missing)}", flush=True)
    if missing:
        print("MISSING SAMPLE:", missing[:10], flush=True)
    lines = [
        "// Auto-generated by scripts/translate-ui-strings.py. Curated entries in i18n.tsx override these.",
        "export const GENERATED_TRANSLATIONS: Record<string, { hi: string; mr: string }> = {",
    ]
    for text in strings:
        entry = cache.get(text, {})
        hi, mr = entry.get("hi", ""), entry.get("mr", "")
        if hi and mr:
            lines.append(f"  {json.dumps(text, ensure_ascii=False)}: {{ hi: {json.dumps(hi, ensure_ascii=False)}, mr: {json.dumps(mr, ensure_ascii=False)} }},")
    lines.append("};")
    OUTPUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {OUTPUT}", flush=True)
    sys.exit(1 if missing else 0)


if __name__ == "__main__":
    main()

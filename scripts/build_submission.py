"""Build the clean final submission ZIP with explicit include/exclude rules."""
from __future__ import annotations

import fnmatch
import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "release"
OUT = OUT_DIR / os.environ.get("EVIDENT_RELEASE_ZIP", "Evident_Production_Release_v1.0.zip")

EXCLUDE_DIRS = {
    "node_modules", ".venv", "__pycache__", ".pytest_cache", ".git", "release",
    ".mypy_cache", ".ruff_cache", "venv", ".idea", ".vscode", "dist-ssr",
}
EXCLUDE_FILES = {
    "*.pyc", "*.pyo", "*.log", "*.sqlite", "*.sqlite3", "*.db", "*.db-*", "*.sqlite-*",
    ".env", ".env.*", "*.pem", "*.key", "*.tsbuildinfo", "*.tmp", "*.zip",
}
INCLUDE_TOP = {
    "src", "backend", "docs", "scripts", "sample-docs", "public", "dist",
}
INCLUDE_ROOT_FILES = [
    "README.md", "CHECKPOINT.md", ".env.example", ".gitignore", "package.json", "package-lock.json",
    "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json", "vite.config.ts", "tailwind.config.js",
    "tailwind.config.ts", "postcss.config.js", "index.html", "eslint.config.js", "Dockerfile",
    "docker-compose.yml", "nginx.conf", ".dockerignore", "vercel.json", "compose.local.yml", "render.yaml",
    "Dockerfile.render", "Dockerfile.render.dockerignore",
]


def excluded(rel: Path) -> bool:
    if any(part in EXCLUDE_DIRS for part in rel.parts):
        return True
    # Runtime data directories are excluded, but source folders such as src/data must stay
    # so the packaged frontend can build on its own.
    if rel.parts and rel.parts[0] == "data":
        return True
    if len(rel.parts) >= 2 and rel.parts[0] == "backend" and rel.parts[1] == "data":
        return True
    name = rel.name
    return name != ".env.example" and any(fnmatch.fnmatch(name, pat) for pat in EXCLUDE_FILES)


def main() -> int:
    OUT_DIR.mkdir(exist_ok=True)
    count = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for entry in sorted(ROOT.iterdir()):
            if entry.name in INCLUDE_ROOT_FILES and entry.is_file():
                zf.write(entry, entry.name)
                count += 1
        for top in sorted(INCLUDE_TOP):
            base = ROOT / top
            if not base.exists():
                continue
            for dirpath, dirnames, filenames in os.walk(base):
                dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDE_DIRS)
                for fname in sorted(filenames):
                    p = Path(dirpath) / fname
                    rel = p.relative_to(ROOT)
                    if excluded(rel):
                        continue
                    zf.write(p, rel.as_posix())
                    count += 1
    size = OUT.stat().st_size
    print(f"Built {OUT} ({count} files, {size / 1024 / 1024:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

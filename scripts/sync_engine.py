"""Copy the decision engine's `campaign_agent` package into engine/ and record exactly what was copied.

    python scripts/sync_engine.py <engine code folder>      # e.g. ../campaigniq-engine/code
    python scripts/sync_engine.py --check                   # verify engine/ against its manifest

Only the package's Python source is copied: no dataset, media, creative notes, cache, traces, run output or .env.
engine/ENGINE_MANIFEST.json lists each file with its SHA-256, the source commit when the source is a git checkout,
and whether that checkout had uncommitted changes, so a deployment can show which engine it runs and a test can
prove the copy was not edited by hand.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "engine"
PKG = "campaign_agent"
MANIFEST = DEST / "ENGINE_MANIFEST.json"


def _sha(path: Path) -> str:
    # Hash text with LF line ends so the manifest is the same on Windows and Linux checkouts.
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _files(pkg: Path) -> list[Path]:
    return sorted(p for p in pkg.glob("*.py") if p.is_file())


def _combined(entries: dict[str, str]) -> str:
    h = hashlib.sha256()
    for name in sorted(entries):
        h.update(f"{name}\0{entries[name]}\n".encode())
    return h.hexdigest()


def _git(src: Path, *args: str) -> str | None:
    try:
        out = subprocess.run(["git", "-C", str(src), *args], capture_output=True, text=True, timeout=20, check=True)
        return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None


def check() -> int:
    if not MANIFEST.is_file():
        print(f"missing {MANIFEST.relative_to(ROOT)}")
        return 1
    m = json.loads(MANIFEST.read_text(encoding="utf-8"))
    have = {p.name: _sha(p) for p in _files(DEST / PKG)}
    problems = [f"changed or missing: {n}" for n, s in m["files"].items() if have.get(n) != s]
    problems += [f"not in the manifest: {n}" for n in have if n not in m["files"]]
    if _combined(have) != m["engine_sha256"] and not problems:
        problems.append("combined hash differs")
    for p in problems:
        print(p)
    print("engine matches its manifest" if not problems else f"{len(problems)} problem(s)")
    return 1 if problems else 0


def sync(src: Path) -> int:
    pkg = src / PKG
    if not (pkg / "__init__.py").is_file():
        print(f"no {PKG} package in {src}")
        return 1
    out = DEST / PKG
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    entries = {}
    for f in _files(pkg):
        shutil.copyfile(f, out / f.name)
        entries[f.name] = _sha(out / f.name)
    commit = _git(src, "rev-parse", "HEAD")
    dirty = _git(src, "status", "--porcelain", "--", f"{PKG}/")
    manifest = {
        "package": PKG,
        "source_commit": commit,
        "source_had_uncommitted_changes": bool(dirty) if dirty is not None else None,
        "engine_sha256": _combined(entries),
        "files": entries,
        "note": "Copied by scripts/sync_engine.py. Edit the engine in its own repository and sync again; "
                "do not edit these files here.",
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"copied {len(entries)} files; engine_sha256 {manifest['engine_sha256'][:16]}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("source", nargs="?", type=Path, help="the engine's code folder (contains campaign_agent/)")
    ap.add_argument("--check", action="store_true", help="verify engine/ against its manifest")
    a = ap.parse_args()
    if a.check:
        return check()
    if not a.source:
        ap.error("give the engine's code folder, or --check")
    return sync(a.source.resolve())


if __name__ == "__main__":
    sys.exit(main())

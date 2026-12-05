#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Render Canon CHORD-track LCD shots from the official browser FM-1 wasm.

See shots/README.md and shots/scenarios.txt.
  python3 tools/shots.py              # working tree only
  python3 tools/shots.py --compare    # origin/main, unfixed HEAD, working tree
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ROOT / "shots" / "scenarios.txt"
OUT = ROOT / "shots-out"
CACHE = OUT / ".cache"
WORKTREES = OUT / ".worktrees"

# Encoder roles and button labels: tests/emu_script.txt / firmware/src/panel.c
ENC = {"SELECT": 0, "ALGORITHM": 1, "PRESETS": 2, "KNOB1": 3, "K1": 3,
       "KNOB2": 4, "K2": 4, "KNOB3": 5, "K3": 5, "KNOB4": 6, "K4": 6}
BTN = {"FX": 0, "SEL": 1, "SCL": 1, "ENV": 2, "LFO": 3, "EDIT": 4, "GLO": 5,
       "HOME": 6, "SAVE": 7, "ARP": 8, "SEQ": 9, "PLAY": 10, "REC": 11,
       "OCT-": 12, "OCTDN": 12, "OCT+": 13, "OCTUP": 13}
# Keys: F3 = 0 … G5 = 26 (tests/emu_script.txt). Common names used in scenarios.
_KEYS = {}
_NOTES = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab",
          "A", "A#", "Bb", "B"]
_PC = {"C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3, "E": 4, "F": 5,
       "F#": 6, "GB": 6, "G": 7, "G#": 8, "AB": 8, "A": 9, "A#": 10, "BB": 10, "B": 11}
for _k in range(27):
    _midi = 53 + _k  # F3
    _pc = _midi % 12
    _oct = _midi // 12 - 1
    _name = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][_pc]
    _KEYS[f"{_name}{_oct}"] = _k
    if _name.endswith("#"):
        _flat = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"][_pc]
        _KEYS[f"{_flat}{_oct}"] = _k

TREES = {
    "after": "Working tree (fix + OPTIONS list)",
    "gates": "HEAD, clean (e436569 screens, no uncommitted fix)",
    "main": "origin/main",
}

# ---------------------------------------------------------------------------
# scenarios.txt
# ---------------------------------------------------------------------------

def parse_scenarios(path: Path) -> tuple[int, list[dict]]:
    text = path.read_text()
    upscale = 4
    shots: list[dict] = []
    cur: dict | None = None
    in_script = False
    script: list[str] = []

    def flush():
        nonlocal cur, in_script, script
        if cur is not None:
            cur["script"] = "\n".join(script).strip()
            if not cur.get("id"):
                raise SystemExit("scenarios.txt: a [shot] is missing its id")
            shots.append(cur)
        cur, in_script, script = None, False, []

    for raw in text.splitlines():
        line = raw.rstrip()
        stripped = line.strip()
        if stripped.startswith("#") and not in_script:
            continue
        if not stripped and not in_script:
            continue
        if stripped.startswith("upscale") and cur is None and not in_script:
            upscale = int(stripped.split("=", 1)[1].strip())
            continue
        if stripped.startswith("[shot ") and stripped.endswith("]"):
            flush()
            cur = {"id": stripped[len("[shot "):-1].strip(), "trees": None}
            continue
        if cur is None:
            continue
        if in_script:
            if stripped and not line.startswith((" ", "\t")) and "=" in stripped and not stripped.startswith(("ms ", "btn ", "keys ", "enc ", "tap ", "hold ", "focus ", "knob", "release")):
                in_script = False
            else:
                if stripped:
                    script.append(stripped)
                continue
        if stripped.startswith("script"):
            rest = stripped.split("=", 1)[1].strip() if "=" in stripped else ""
            in_script = True
            script = [rest] if rest else []
            continue
        if "=" not in stripped:
            raise SystemExit(f"scenarios.txt: cannot parse: {line}")
        key, val = stripped.split("=", 1)
        key, val = key.strip(), val.strip()
        if key == "trees":
            cur["trees"] = [t.strip() for t in val.split(",") if t.strip()]
        else:
            cur[key] = val
    flush()
    return upscale, shots


def expand_script(src: str) -> str:
    """High-level words → tests/emu_script.txt steps. focus N is from bar 0."""
    out: list[str] = []
    focus = 0
    for raw in src.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        cmd = parts[0].lower()
        if cmd == "tap" and len(parts) >= 2:
            bit = BTN[parts[1].upper()]
            out += [f"btn {1 << bit}", "ms 80", "btn 0"]
        elif cmd == "hold" and len(parts) >= 3:
            key, ms = parts[1], parts[2]
            if key not in _KEYS:
                raise SystemExit(f"unknown key {key} (use B3, C4, …)")
            out += [f"keys {1 << _KEYS[key]}", f"ms {ms}"]
        elif cmd == "release":
            out.append("keys 0")
        elif cmd == "focus" and len(parts) >= 2:
            # Same as knobs: the firmware reads only the sign each UI pass, so N bars are N detents.
            want = int(parts[1])
            delta = want - focus
            if delta:
                sign = 1 if delta > 0 else -1
                for _ in range(abs(delta)):
                    out += [f"enc {ENC['SELECT']} {sign}", "ms 20"]
            focus = want
        elif cmd in ("knob1", "knob2", "knob3", "knob4") and len(parts) >= 2:
            # The firmware reads only the sign of a turn each UI pass (~15 ms), so N detents are N frames.
            role = ENC[cmd.upper()]
            steps = int(parts[1])
            sign = 1 if steps > 0 else -1
            for _ in range(abs(steps)):
                out += [f"enc {role} {sign}", "ms 20"]
        elif cmd == "enc" and len(parts) >= 3:
            role = parts[1]
            n = int(parts[2])
            if role.upper() in ENC:
                role = str(ENC[role.upper()])
            sign = 1 if n > 0 else -1
            for _ in range(max(1, abs(n))):
                out += [f"enc {role} {sign}", "ms 20"]
        elif cmd in ("ms", "btn", "keys", "midi", "snap"):
            out.append(line)
        else:
            raise SystemExit(f"unknown script step: {line}")
    return "\n".join(out) + "\n"


# ---------------------------------------------------------------------------
# toolchain / emu build
# ---------------------------------------------------------------------------

def wasm_env() -> dict[str, str]:
    env = os.environ.copy()
    extras: list[str] = []
    home = Path.home()
    # Prefer a real emsdk / llvm, not a mise shim that needs a trusted mise.toml.
    for cand in (
        home / ".local/share/mise/installs/emsdk/7.0.2",
        home / ".local/share/mise/installs/emsdk/latest",
        Path("/opt/homebrew/opt/emscripten"),
    ):
        for sub in ("upstream/emscripten", "upstream/bin", "bin"):
            p = cand / sub
            if (p / "emcc").exists() or (p / "wasm-ld").exists() or (p / "clang").exists():
                extras.append(str(p))
    for brew in (Path("/opt/homebrew/opt/llvm@21/bin"), Path("/opt/homebrew/opt/lld@21/bin")):
        if brew.is_dir():
            extras.append(str(brew))
    path = extras + [p for p in env.get("PATH", "").split(":") if "mise/shims" not in p]
    env["PATH"] = ":".join(dict.fromkeys(path))  # stable unique, extras first
    env["PYTHON"] = sys.executable
    return env


def which_in(env: dict[str, str], name: str) -> str | None:
    return shutil.which(name, path=env["PATH"])


def require_wasm_tools() -> dict[str, str]:
    env = wasm_env()
    emcc = which_in(env, "emcc")
    clang, wasm_ld = which_in(env, "clang"), which_in(env, "wasm-ld")
    ok = False
    if emcc:
        ok = True
    elif clang and wasm_ld:
        targets = subprocess.run([clang, "--print-targets"], capture_output=True, text=True, env=env)
        ok = "wasm32" in (targets.stdout or "")
    if not ok:
        raise SystemExit(
            "shots: need Emscripten (emcc) or clang with a wasm32 target plus wasm-ld.\n"
            "  macOS: mise run setup:wasm   Debian/Ubuntu: sudo apt install clang lld\n"
            "  or install emsdk so emcc is on PATH."
        )
    return env


def run(cmd: list[str], cwd: Path, env: dict[str, str], log: Path) -> None:
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("ab") as fh:
        fh.write(f"\n$ {' '.join(cmd)}  (cwd={cwd})\n".encode())
        fh.flush()
        r = subprocess.run(cmd, cwd=cwd, env=env, stdout=fh, stderr=subprocess.STDOUT)
        if r.returncode:
            raise SystemExit(f"shots: command failed ({r.returncode}): {' '.join(cmd)}\n  log: {log}")


def build_emu(src: Path, dest_wasm: Path, env: dict[str, str], log: Path) -> None:
    py = sys.executable
    # Font/icon/logo headers need Pillow; tables/samples too. build_preview does the gen.
    run([py, str(src / "tools" / "build_preview.py")], src, env, log)
    # Older trees (origin/main) do not emit these from build_emu.py; the device UI needs them.
    gen = src / "build" / "gen"
    gen.mkdir(parents=True, exist_ok=True)
    for script, header in (("gen_font.py", "felucca_font.h"), ("gen_icons.py", "felucca_icons.h"),
                           ("gen_logo.py", "sloop_logo.h")):
        tool, dest = src / "tools" / script, gen / header
        if tool.is_file() and not dest.is_file():
            run([py, str(tool), str(dest)], src, env, log)
    run([py, str(src / "tools" / "build_emu.py")], src, env, log)
    built = src / "build" / "emu" / "sloop-emu.wasm"
    if not built.is_file():
        raise SystemExit(f"shots: emu build produced no wasm at {built}")
    dest_wasm.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(built, dest_wasm)
    print(f"shots: built {dest_wasm} ({dest_wasm.stat().st_size} B) from {src}", flush=True)


def ensure_worktree(name: str, rev: str) -> Path:
    path = WORKTREES / name
    if path.is_dir() and (path / ".git").exists() or (path / ".git").is_file():
        subprocess.run(["git", "-C", str(path), "checkout", "--detach", "--force", rev],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(["git", "-C", str(path), "reset", "--hard", rev],
                       check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["git", "-C", str(path), "clean", "-fdq", "-e", "build"],
                       check=True)
        return path
    WORKTREES.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["git", "worktree", "add", "--detach", str(path), rev],
                       cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"shots: git worktree add {path} {rev} failed:\n{r.stderr or r.stdout}")
    return path


def stale(wasm: Path, src: Path) -> bool:
    if not wasm.is_file():
        return True
    mt = wasm.stat().st_mtime
    # Dirty working tree: any newer firmware / host / web-emu / tools build file.
    roots = [src / "firmware", src / "tools" / "build_emu.py", src / "tools" / "build_preview.py",
             src / "web" / "emu"]
    for root in roots:
        if root.is_file():
            if root.stat().st_mtime > mt:
                return True
            continue
        if not root.is_dir():
            continue
        for p in root.rglob("*"):
            if p.is_file() and p.stat().st_mtime > mt:
                return True
    return False


# ---------------------------------------------------------------------------
# render + sheet
# ---------------------------------------------------------------------------

def bun() -> str:
    b = shutil.which("bun") or str(Path.home() / ".local/share/mise/installs/bun/latest/bin/bun")
    if not Path(b).exists() and not shutil.which("bun"):
        raise SystemExit("shots: bun is required (mise tools, or install bun)")
    return shutil.which("bun") or b


def render_one(wasm: Path, script: str, png: Path, scale: int) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as fh:
        fh.write(script)
        tmp = Path(fh.name)
    try:
        r = subprocess.run(
            [bun(), str(ROOT / "tools" / "shots_render.mjs"),
             "--wasm", str(wasm), "--script", str(tmp), "--png", str(png), "--scale", str(scale)],
            cwd=ROOT, capture_output=True, text=True,
        )
        if r.returncode:
            raise SystemExit(f"shots: render failed for {png.name}:\n{r.stdout}\n{r.stderr}")
        print(f"  {r.stdout.strip()}", flush=True)
    finally:
        tmp.unlink(missing_ok=True)


def write_index(shots: list[dict], trees: list[str], scale: int, dest: Path,
                 html_name: str = "index.html", heading: str | None = None) -> Path:
    cols = "".join(f"<th>{TREES.get(t, t)}</th>" for t in trees)
    sections = []
    for s in shots:
        cells = []
        for t in trees:
            png = f"{s['id']}--{t}.png"
            path = dest / png
            if path.is_file():
                cells.append(
                    f'<td><figure><img class="frame" src="{png}" width="360" '
                    f'height="360" alt="{s["id"]} {t}"><figcaption>{t}</figcaption></figure></td>'
                )
            else:
                cells.append(f"<td class='missing'><p>not rendered ({t})</p></td>")
        note = f"<p class='note'>{_esc(s['note'])}</p>" if s.get("note") else ""
        meta = " · ".join(
            x for x in (
                s.get("screen"),
                f"key {s['key']}" if s.get("key") else "",
                s.get("scale"),
                s.get("context"),
            ) if x
        )
        sections.append(
            f"<section class='shot' data-id='{_esc(s['id'])}'>"
            f"<h2>{_esc(s['id'])}: {_esc(s.get('title', s['id']))}</h2>"
            f"<p class='meta'>{_esc(meta)}</p>{note}"
            f"<table><tr>{cols}</tr><tr>{''.join(cells)}</tr></table></section>"
        )
    title = heading or "SLOOP Canon CHORD track — firmware UI shots"
    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{_esc(title)}</title>
<style>
  :root {{ color-scheme: dark; }}
  body {{ margin: 0; font: 15px/1.45 ui-sans-serif, system-ui, sans-serif; background: #111; color: #eee; }}
  header {{ padding: 24px 32px 8px; max-width: 1400px; }}
  h1 {{ font-size: 22px; font-weight: 600; margin: 0 0 8px; }}
  header p {{ margin: 0 0 8px; color: #bbb; max-width: 70rem; }}
  section.shot {{ padding: 16px 32px 32px; border-top: 1px solid #2a2a2a; }}
  h2 {{ font-size: 16px; font-weight: 600; margin: 0 0 4px; }}
  .meta, .note, figcaption {{ color: #9aa; font-size: 13px; }}
  table {{ border-collapse: collapse; }}
  td, th {{ vertical-align: top; padding: 8px 16px 8px 0; font-weight: 500; text-align: left; }}
  img.frame {{ image-rendering: pixelated; image-rendering: crisp-edges; background: #000;
              display: block; border: 1px solid #333; width: 360px; height: 360px; }}
  td.missing {{ color: #888; font-style: italic; }}
</style>
</head>
<body>
<header>
  <h1>{_esc(title)}</h1>
  <p>Official browser FM-1 (<code>firmware/host/emu.c</code>): the same firmware C, fonts and
     240×240 RGB565 LCD as the device, upscaled ×{scale} nearest-neighbour. Not the editor’s
     <code>?mock=1</code> mock, and not a custom JavaScript /try emulator.</p>
</header>
{''.join(sections)}
</body>
</html>
"""
    dest.mkdir(parents=True, exist_ok=True)
    path = dest / html_name
    path.write_text(html)
    print(f"shots: wrote {path}", flush=True)
    return path


def _esc(s: str) -> str:
    return s.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace('"', "&quot;")


def browse_sheet(dest: Path, url_path: str = "index.html",
                  out_name: str = "sheet.png", cards: bool = True) -> None:
    env = os.environ.copy()
    node_paths = [
        str(Path.home() / ".local/lib/node_modules"),
        "/usr/local/lib/node_modules",
        str(Path.home() / ".local/share/mise/installs/bun/latest/lib/node_modules"),
    ]
    existing = [p for p in node_paths if (Path(p) / "playwright").exists()]
    if existing:
        env["NODE_PATH"] = os.pathsep.join(existing + ([env["NODE_PATH"]] if env.get("NODE_PATH") else []))
    handler = SimpleHTTPRequestHandler
    # Quiet the access log.

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(dest), **k)

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
    port = httpd.server_address[1]
    import threading
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    url = f"http://127.0.0.1:{port}/{url_path}"
    try:
        browse_cmd = [bun(), str(ROOT / "tools" / "shots_browse.mjs"),
                      "--dir", str(dest), "--url", url, "--out", out_name]
        if not cards:
            browse_cmd.append("--no-cards")
        r = subprocess.run(
            browse_cmd,
            cwd=ROOT, env=env, capture_output=True, text=True,
        )
        if r.returncode:
            # Fallback: system Chrome, one full-page-ish window shot.
            chrome = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
            if not chrome:
                print(f"shots: Playwright failed and no Chrome found:\n{r.stdout}\n{r.stderr}", flush=True)
                return
            sheet = dest / out_name
            cr = subprocess.run(
                [chrome, "--headless=new", "--disable-gpu", "--no-sandbox",
                 f"--window-size=1400,2400", f"--screenshot={sheet}", url],
                capture_output=True, text=True,
            )
            if cr.returncode:
                print(f"shots: Chrome screenshot failed:\n{r.stderr}\n{cr.stderr}", flush=True)
            else:
                print(f"shots: sheet {sheet} (Chrome fallback; Playwright: {r.stderr.strip()})", flush=True)
        else:
            sys.stdout.write(r.stdout)
    finally:
        httpd.shutdown()



SCALE_ORDER = ("MAJ", "MIN", "DOR", "MIX", "CHROM")
# Representative frames on each per-scale contact sheet (and the overview).
SCALE_SHEET_IDS = {
    "MAJ": ("knob1-vii", "ivmaj7-options", "vii-halfdim"),
    "MIN": ("min-ii-dim", "min-options"),
    "DOR": ("dor-vi-dim", "dor-options"),
    "MIX": ("mix-iii-dim", "mix-options"),
    "CHROM": ("chrom-knob1", "chrom-options"),
}
# SHOTS_REVIEW_DIR (optional): also copy the contact sheets there (scales/, numerals/, the --compare pairs);
# unset, everything stays in shots-out/.
REVIEW = Path(os.environ["SHOTS_REVIEW_DIR"]) if os.environ.get("SHOTS_REVIEW_DIR") else None


def _shots_by_id(shots: list[dict]) -> dict[str, dict]:
    return {s["id"]: s for s in shots}


def write_scale_sheets(shots: list[dict], trees: list[str], scale: int, dest: Path) -> None:
    """One contact sheet per firmware scale, plus an all-scales overview."""
    by_id = _shots_by_id(shots)
    overview: list[dict] = []
    for sc in SCALE_ORDER:
        subset = [by_id[i] for i in SCALE_SHEET_IDS[sc] if i in by_id]
        if not subset:
            print(f"shots: no frames for scale {sc} sheet", flush=True)
            continue
        overview.extend(subset)
        name = f"index-scale-{sc}.html"
        write_index(
            subset, trees, scale, dest, html_name=name,
            heading=f"SLOOP Canon CHORD — {sc} (C root)",
        )
        browse_sheet(dest, url_path=name, out_name=f"sheet-scale-{sc}.png", cards=False)
    if overview:
        write_index(
            overview, trees, scale, dest, html_name="index-scales-overview.html",
            heading="SLOOP Canon CHORD — every scale (C root)",
        )
        browse_sheet(dest, url_path="index-scales-overview.html",
                     out_name="sheet-scales-overview.png", cards=False)


def copy_scale_review(dest: Path) -> None:
    REVIEW_SCALES = REVIEW / "scales"
    REVIEW_SCALES.mkdir(parents=True, exist_ok=True)
    # Overview first, then one sheet per scale (filenames sort in that order).
    mapping = [("sheet-scales-overview.png", "00-overview-all-scales.png")]
    for i, sc in enumerate(SCALE_ORDER, start=1):
        mapping.append((f"sheet-scale-{sc}.png", f"{i:02d}-{sc.lower()}.png"))
    copied = []
    for src_name, dst_name in mapping:
        src = dest / src_name
        if src.is_file():
            shutil.copy2(src, REVIEW_SCALES / dst_name)
            copied.append(dst_name)
    (REVIEW_SCALES / "README.txt").write_text(
        "Canon CHORD scale contact sheets from the official browser FM-1 wasm\n"
        "(same firmware C / 240×240 LCD), ×4 nearest-neighbour, pixelated.\n"
        "Overview first, then one sheet per firmware scale (CHROM, MAJ, MIN, DOR, MIX).\n"
        "There is no Phrygian, Lydian, Locrian, or harmonic minor in this firmware.\n"
        "Columns: after = working tree; gates = unfixed HEAD; main = origin/main\n"
        "(a missing or different column means that screen does not exist on that tree).\n"
        "Files:\n  " + "\n  ".join(copied) + "\n"
    )
    print(f"shots: copied {len(copied)} scale sheets to {REVIEW_SCALES}", flush=True)


def copy_numerals_v2(dest: Path) -> None:
    """Standard roman-analysis frames: overview, per-scale sheets, and the m7 / ø7 / ° frames."""
    REVIEW_NUMERALS_V2 = REVIEW / "numerals"
    REVIEW_NUMERALS_V2.mkdir(parents=True, exist_ok=True)
    mapping = [
        ("sheet-scales-overview.png", "00-overview-all-scales.png"),
        ("sheet-scale-MAJ.png", "01-maj.png"),
        ("sheet-scale-MIN.png", "02-min.png"),
        ("sheet-scale-DOR.png", "03-dor.png"),
        ("sheet-scale-MIX.png", "04-mix.png"),
        ("sheet-scale-CHROM.png", "05-chrom.png"),
        ("ivmaj7-options--after.png", "ivmaj7-options--after.png"),
        ("ivmaj7-spine--after.png", "ivmaj7-spine--after.png"),
        ("sheet-ivmaj7-options.png", "sheet-ivmaj7-options.png"),
        ("sheet-ivmaj7-spine.png", "sheet-ivmaj7-spine.png"),
        ("knob1-vii--after.png", "knob1-vii--after.png"),
        ("sheet-knob1-vii.png", "sheet-knob1-vii.png"),
        ("vii-halfdim--after.png", "vii-halfdim--after.png"),
        ("sheet-vii-halfdim.png", "sheet-vii-halfdim.png"),
        ("min-ii-dim--after.png", "min-ii-dim--after.png"),
        ("min-options--after.png", "min-options--after.png"),
        ("dor-vi-dim--after.png", "dor-vi-dim--after.png"),
        ("dor-options--after.png", "dor-options--after.png"),
        ("mix-iii-dim--after.png", "mix-iii-dim--after.png"),
        ("mix-options--after.png", "mix-options--after.png"),
        ("chrom-knob1--after.png", "chrom-knob1--after.png"),
        ("chrom-options--after.png", "chrom-options--after.png"),
    ]
    copied = []
    for src_name, dst_name in mapping:
        src = dest / src_name
        if src.is_file():
            shutil.copy2(src, REVIEW_NUMERALS_V2 / dst_name)
            copied.append(dst_name)
    (REVIEW_NUMERALS_V2 / "README.txt").write_text(
        "Standard Roman numeral analysis reshoot (official browser FM-1 wasm, \u00d74 nearest-neighbour).\n"
        "Overview first, then one contact sheet per firmware scale, then key after frames\n"
        "and after/gates/main compare sheets for IVmaj7, vii\u00b0, and vii\u00f87.\n"
        "after = working tree; gates = unfixed HEAD; main = origin/main.\n"
        "Files:\n  " + "\n  ".join(copied) + "\n"
    )
    print(f"shots: copied {len(copied)} files to {REVIEW_NUMERALS_V2}", flush=True)


def copy_review(dest: Path, trees: list[str]) -> None:
    review = REVIEW
    review.mkdir(parents=True, exist_ok=True)
    # Best before/after pairs for the parent to attach.
    wanted = [
        "sheet-knob1-vii.png",
        "sheet-audition-B-after-C.png",
        "sheet-options-now.png",
        "knob1-vii--after.png",
        "audition-B-after-C--after.png",
        "options-mid--after.png",
    ]
    copied = []
    for name in wanted:
        src = dest / name
        if src.is_file():
            shutil.copy2(src, review / name)
            copied.append(name)
    (review / "README.txt").write_text(
        "Key before/after frames from mise run shots:compare.\n"
        "Source: official browser FM-1 wasm (same firmware C / 240×240 LCD), ×4 nearest-neighbour.\n"
        "main = origin/main; gates = unfixed HEAD; after = working tree (vii° fix + OPTIONS list).\n"
        "Files:\n  " + "\n  ".join(copied) + "\n"
    )
    print(f"shots: copied {len(copied)} files to {review}", flush=True)


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--compare", action="store_true",
                    help="render origin/main and unfixed HEAD as well as the working tree")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    dest: Path = args.out if args.out.is_absolute() else (ROOT / args.out)
    dest.mkdir(parents=True, exist_ok=True)

    if not SCENARIOS.is_file():
        raise SystemExit(f"shots: missing {SCENARIOS}")
    upscale, shots = parse_scenarios(SCENARIOS)
    trees = ["after", "gates", "main"] if args.compare else ["after"]

    env = require_wasm_tools()
    wasm_for: dict[str, Path] = {}

    t0 = time.time()
    # after: this working tree (dirty files included).
    if "after" in trees:
        after_wasm = dest / ".cache" / "after" / "sloop-emu.wasm"
        if stale(after_wasm, ROOT):
            build_emu(ROOT, after_wasm, env, dest / ".cache" / "after-build.log")
        else:
            print(f"shots: reuse {after_wasm}", flush=True)
        wasm_for["after"] = after_wasm

    if "main" in trees or "gates" in trees:
        # Worktrees leave the dirty working tree alone.
        revs = {}
        if "main" in trees:
            revs["main"] = "origin/main"
        if "gates" in trees:
            revs["gates"] = "HEAD"
        for name, rev in revs.items():
            src = ensure_worktree(name, rev)
            wasm = dest / ".cache" / name / "sloop-emu.wasm"
            # Always rebuild if the worktree's emu is missing; reuse if present and src not newer.
            if stale(wasm, src):
                build_emu(src, wasm, env, dest / ".cache" / f"{name}-build.log")
            else:
                print(f"shots: reuse {wasm}", flush=True)
            wasm_for[name] = wasm

    print(f"shots: rendering {len(shots)} scenario(s) × {len(trees)} tree(s)", flush=True)
    for s in shots:
        want = s["trees"] or trees
        script = expand_script(s["script"])
        for t in trees:
            if t not in want:
                continue
            if t not in wasm_for:
                continue
            png = dest / f"{s['id']}--{t}.png"
            render_one(wasm_for[t], script, png, upscale)

    write_index(shots, trees, upscale, dest)
    browse_sheet(dest)
    write_scale_sheets(shots, trees, upscale, dest)
    if REVIEW:
        copy_scale_review(dest)
        copy_numerals_v2(dest)
        if args.compare:
            copy_review(dest, trees)
    print(f"shots: done in {time.time() - t0:.1f}s → {dest}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

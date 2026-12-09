#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""The public WebMIDI installer site (https://sloop.dpslabs.dev, cloudflare.config.ts).

  python3 tools/build_site.py stage [--allow-dirty]   build/installer + build/felucca.fwsc -> build/site
  python3 tools/build_site.py check-live URL          the live site serves exactly build/site

stage refuses (exit 1) unless:
  - the package passes fm1_install.load_package (FM-1 identity, Felucca update loader, header / file CRCs),
    and its identity is the one the page declares;
  - the page's sha256 is the package's;
  - the tree is clean and HEAD is on origin (the page's GPL source link names that commit), unless
    --allow-dirty (dry runs only: the source link then names HEAD with a -dirty mark);
  - the page loads nothing from outside the site (the Content-Security-Policy below allows only itself).
Only `mise run site:deploy` should publish build/site: it runs every test and safety gate first.
"""
import base64
import hashlib
import json
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import fm1_install as I  # noqa: E402

SRC_HTML = ROOT / "build/installer/index.html"
FWSC = ROOT / "build/felucca.fwsc"
THEME = ROOT / "docs/webapp/canon-site"           # canon.css, wordmark, icon, fonts (Canon's theme)
ICON = THEME / "icon-192.png"
SITE = ROOT / "build/site"
REPO = "https://github.com/dpshde/sloop-fm1"
FILES = {"index.html", "guide.html", "guide-search.js", "guide-install.js", "live.html", "live.js", "changelog",
         "felucca.fwsc", "icon-192.png", "version.json", "404.html", "_headers", "canon.css", "canon-wordmark.png",
         "fonts", "wasm", "canon_gap.bin"}   # canon_gap.bin: the Canon gap (CANON-GAP.md)


def die(msg):
    sys.exit(f"build_site: {msg}")


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def source_commit(allow_dirty):
    sha = git("rev-parse", "HEAD")
    dirty = bool(git("status", "--porcelain"))
    if not allow_dirty:
        if dirty:
            die("uncommitted changes: commit and push first (the GPL source link must name the built code)")
        subprocess.run(["git", "fetch", "-q", "origin"], cwd=ROOT, check=False)
        if not git("branch", "-r", "--contains", sha):
            die(f"HEAD {sha[:12]} is not on origin: push it first (the GPL source link must resolve)")
    return sha, dirty


def csp_hashes(html, tag):
    """sha256 sources for every inline <script> / <style> (no 'unsafe-inline' for scripts)"""
    out = []
    for body in re.findall(rf"<{tag}\b[^>]*>(.*?)</{tag}>", html, re.S):
        out.append("'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'")
    return out


CANON_TITLE = "Canon SLOOP installer"
CANON_HEAD = """  <h1>Canon SLOOP for the M-VAVE FM-1</h1>
  <p class="lead">SLOOP, the live groovebox firmware, with a harmony co-pilot on Track 1. The CHORD track holds a
    16-bar chord spine: play a chord and Canon's on-device model suggests what comes next — Safe, Color or Bold —
    in under 1 KB of integer math, no phone, no cloud. Sculpt each chord's quality, extension and inversion from the
    knobs, let the arpeggiator follow the progression in sync, and keep everything SLOOP already does: two more synth
    tracks, a drum machine, every SLOOP engine and kit, punch-in effects, song mode.</p>
  <div class="tiles">
    <div class="tile" style="--c: var(--gold)"><b>T1</b><span>CHORD track: a 16-bar chord spine</span></div>
    <div class="tile" style="--c: var(--safe)"><b>1 KB</b><span>chord model, on the device</span></div>
    <div class="tile" style="--c: var(--color)"><b>3</b><span>suggestion decks: Safe, Color, Bold</span></div>
    <div class="tile" style="--c: var(--bold)"><b>arp</b><span>follows the chords, in sync</span></div>
  </div>
  <p class="small"><a href="./guide.html">Read the SLOOP + Canon walkthrough →</a> · Canon SLOOP is an unofficial fork of SLOOP. Report problems at
    <a href="https://github.com/dpshde/sloop-fm1/issues" target="_blank" rel="noopener">github.com/dpshde/sloop-fm1</a>,
    not to the SLOOP or Felucca authors.</p>
"""


def canon_brand(html):
    """the stock SLOOP header (title, h1, lead, tiles) -> Canon SLOOP's; fails if the stock page changed"""
    html, n = re.subn(r"<title>[^<]*</title>", f"<title>{CANON_TITLE}</title>", html, count=1)
    if n != 1:
        die("no <title> in the installer page")
    html = html.replace('<meta name="viewport"', '<meta name="description" content="Install Canon SLOOP — SLOOP '
                        'with an on-device chord co-pilot — on the M-VAVE FM-1 from Chrome or Edge, over USB.">\n'
                        '<meta name="viewport"', 1)
    # Canon's theme: its stylesheet for SLOOP's, its wordmark for SLOOP's SVG logo
    html, n = re.subn(r"<style>.*?</style>", '<link rel="stylesheet" href="./canon.css">', html, count=1, flags=re.S)
    if n != 1:
        die("no <style> block in the installer page")
    html, n = re.subn(r'<div class="logo"><svg .*?</svg>\n</div>',
                      '<div class="logo"><img src="./canon-wordmark.png" width="168" height="40" alt="Canon">'
                      '<span>SLOOP</span></div>', html, count=1, flags=re.S)
    if n != 1:
        die("SLOOP logo SVG not found in the installer page")
    html, n = re.subn(r'  <h1>Firmware for the M-VAVE FM-1</h1>\n  <p class="lead">.*?</p>\n  <div class="tiles">\n'
                      r'(?:    <div class="tile".*?</div>\n){4}  </div>\n', lambda _: CANON_HEAD, html, count=1, flags=re.S)
    if n != 1:
        die("installer page header changed (h1 / lead / 4 tiles): update canon_brand in build_site.py")
    return html


def stage(allow_dirty):
    for f in (SRC_HTML, FWSC, ICON):
        if not f.exists():
            die(f"missing {f.relative_to(ROOT)} (run: mise run build:fw)")
    raw = FWSC.read_bytes()
    try:
        product, _ = I.load_package(str(FWSC), force=False)
    except I.InstallError as e:
        die(f"package rejected: {e}")
    sha = hashlib.sha256(raw).hexdigest()

    html = SRC_HTML.read_text()
    m = re.search(r"const meta = (\{.*?\});", html)
    if not m:
        die("no `const meta = {...};` in the installer page")
    meta = json.loads(m.group(1))
    if meta.get("pkg") != "./felucca.fwsc":
        die(f"page loads {meta.get('pkg')!r}, expected ./felucca.fwsc")
    if meta.get("sha256") != sha:
        die("page sha256 differs from build/felucca.fwsc (rebuild: mise run build:fw)")
    if meta.get("product") != product:
        die(f"page declares {meta.get('product')!r}, the package is {product!r}")

    commit, dirty = source_commit(allow_dirty)
    ref = commit + ("-dirty" if dirty else "")
    html = canon_brand(html)
    # the PWA block points at the full site's manifest (../); this site is the installer alone
    html, n = re.subn(r"<!--PWA-->.*?<!--/PWA-->", '<link rel="icon" href="./icon-192.png">', html, flags=re.S)
    if n != 1:
        die("PWA block not found in the installer page")
    # the editor and the offline service worker belong to the full site too (../editor/, ../sw.js)
    for old in ('  <a class="ed" href="../editor/" data-t="editor"></a>\n',
                '  <p class="small"><a href="../editor/sloop-editor.html" download="sloop-editor-2.8.5.html" '
                'data-t="edOffline"></a></p>\n',
                '  navigator.serviceWorker.register("../sw.js").catch(() => {});\n'):
        if old not in html:
            die(f"installer page changed, update build_site.py: {old.strip()[:60]!r}")
        html = html.replace(old, "  {}\n" if "serviceWorker" in old else "")
    old = '<a href="https://github.com/hugelton/Felucca" target="_blank" rel="noopener">github.com/hugelton/Felucca</a>'
    if old not in html:
        die("GPL source link not found in the installer page")
    html = html.replace(old, f'<a href="{REPO}/tree/{commit}" target="_blank" rel="noopener">'
                             f'github.com/dpshde/sloop-fm1</a> ({ref[:12]}), based on {old}')
    for attr in re.findall(r'(?:src|href)="([^"#]*)"', html):
        if attr.startswith("../") or (attr.startswith("//")):
            die(f"page references {attr!r} outside the site")
    if re.search(r"<(?:script|link|img|iframe)\b[^>]*(?:src|href)=\"https?://", html):
        die("page loads a resource from another origin (the CSP would block it)")

    if SITE.exists():
        shutil.rmtree(SITE)
    SITE.mkdir(parents=True)
    (SITE / "index.html").write_text(html)
    shutil.copy2(FWSC, SITE / "felucca.fwsc")
    gap_len = None
    gap_crc32 = None
    if meta.get("gap"):                          # the Canon gap the page's step writes (tools/canon_installer.py)
        gapf = SRC_HTML.parent / "canon_gap.bin"
        if meta["gap"] != "./canon_gap.bin" or not gapf.is_file() or \
                hashlib.sha256(gapf.read_bytes()).hexdigest() != meta.get("gap_sha256"):
            die("the page's canon_gap.bin is missing or differs (rebuild: mise run build:fw)")
        gap_raw = gapf.read_bytes()
        if len(gap_raw) >= 64 and gap_raw[:4] == b"CNGP":
            gap_len = int.from_bytes(gap_raw[12:16], "little")
            gap_crc32 = int.from_bytes(gap_raw[16:20], "little")
        shutil.copy2(gapf, SITE / "canon_gap.bin")
    shutil.copy2(ICON, SITE / "icon-192.png")
    shutil.copy2(THEME / "guide.html", SITE / "guide.html")
    shutil.copy2(THEME / "guide-search.js", SITE / "guide-search.js")
    shutil.copy2(THEME / "guide-install.js", SITE / "guide-install.js")
    shutil.copy2(THEME / "live.html", SITE / "live.html")
    shutil.copy2(THEME / "live.js", SITE / "live.js")
    shutil.copy2(THEME / "canon.css", SITE / "canon.css")
    shutil.copy2(THEME / "canon-wordmark.png", SITE / "canon-wordmark.png")
    shutil.copytree(THEME / "fonts", SITE / "fonts")
    if (THEME / "wasm").is_dir():
        shutil.copytree(THEME / "wasm", SITE / "wasm")
    if (THEME / "changelog").is_dir():
        shutil.copytree(THEME / "changelog", SITE / "changelog")
    (SITE / "404.html").write_text('<!DOCTYPE html><meta charset="utf-8"><title>Not found</title>'
                                   '<p>Not found. <a href="/">SLOOP installer</a></p>\n')
    version = {"version": meta["version"], "product": product, "sha256": sha, "bytes": len(raw), "commit": ref,
               "source": f"{REPO}/tree/{commit}", "min_proto": 5, "canon_trk_cmd": 78}
    if gap_len is not None and gap_crc32 is not None:
        version["gap_len"] = gap_len
        version["gap_crc32"] = gap_crc32
    (SITE / "version.json").write_text(json.dumps(version, indent=1) + "\n")
    csp = "; ".join([
        "default-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval' " + " ".join(csp_hashes(html, "script")),
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ])
    (SITE / "_headers").write_text(f"""/*
  Content-Security-Policy: {csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: midi=(self), camera=(), microphone=(), geolocation=(), usb=()
  Strict-Transport-Security: max-age=31536000
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/guide.html
  Cache-Control: no-cache
/guide-search.js
  Cache-Control: no-cache
/guide-install.js
  Cache-Control: no-cache
/live.html
  Cache-Control: no-cache
/live.js
  Cache-Control: no-cache
/fonts/*
  Cache-Control: public, max-age=604800
/wasm/*
  Cache-Control: public, max-age=604800
/felucca.fwsc
  Cache-Control: no-cache
  Content-Type: application/octet-stream
/canon_gap.bin
  Cache-Control: no-cache
  Content-Type: application/octet-stream
/version.json
  Cache-Control: no-cache
""")
    if {p.name for p in SITE.iterdir()} != (FILES if meta.get("gap") else FILES - {"canon_gap.bin"}):
        die(f"unexpected files in build/site: {sorted(p.name for p in SITE.iterdir())}")
    print(f"site staged: {SITE} ({meta['version']}, {product}, sha256 {sha[:16]}..., source {ref[:12]})")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sloop-site-check", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(), r.headers


def check_live(base):
    base = base.rstrip("/")
    want = json.loads((SITE / "version.json").read_text())
    got = json.loads(fetch(f"{base}/version.json")[0])
    if got != want:
        die(f"live version.json differs:\n  live  {got}\n  local {want}")
    body, _ = fetch(f"{base}/felucca.fwsc")
    if hashlib.sha256(body).hexdigest() != want["sha256"]:
        die("live felucca.fwsc does not match the staged package")
    gap = SITE / "canon_gap.bin"                    # the Canon build's page: the gap it sends must be the staged one
    if gap.is_file():
        body, _ = fetch(f"{base}/canon_gap.bin")
        if body != gap.read_bytes():
            die("live canon_gap.bin does not match build/site/canon_gap.bin")
    page, headers = fetch(f"{base}/")
    if page != (SITE / "index.html").read_bytes():
        die("live index.html differs from build/site/index.html")
    for h in ("Content-Security-Policy", "X-Content-Type-Options", "X-Frame-Options"):
        if not headers.get(h):
            die(f"live page is missing the {h} header (_headers not applied)")
    print(f"live site OK: {base} serves {want['version']} sha256 {want['sha256'][:16]}... ({want['commit'][:12]})"
          + (", canon_gap.bin matches" if gap.is_file() else ""))


def main():
    if len(sys.argv) >= 2 and sys.argv[1] == "stage":
        stage("--allow-dirty" in sys.argv[2:])
    elif len(sys.argv) == 3 and sys.argv[1] == "check-live":
        check_live(sys.argv[2])
    else:
        die(__doc__)


if __name__ == "__main__":
    main()

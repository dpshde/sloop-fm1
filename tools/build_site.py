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
FILES = {"index.html", "guide.html", "guide-search.js", "guide-install.js", "live.html", "live.js",
         "canon-model.js", "studio-audio.js", "changelog", "try",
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


def render_landing_page(installer_html, commit, ref):
    """Build build/site/index.html from docs/webapp/canon-site/index.html + the verified installer <script>."""
    tpl_path = THEME / "index.html"
    if not tpl_path.is_file():
        die(f"missing {tpl_path.relative_to(ROOT)}")
    m = re.search(r"<script type=\"module\">.*?</script>", installer_html, flags=re.S)
    if not m:
        die("installer <script type=\"module\"> not found in build/installer/index.html")
    script = m.group(0)
    sw_line = '  navigator.serviceWorker.register("../sw.js").catch(() => {});\n'
    if sw_line not in script:
        die(f"installer script changed, update build_site.py: {sw_line.strip()!r}")
    script = script.replace(sw_line, "  {}\n", 1)

    # Make applyLang() idempotent so pre-rendered English DOM has zero intermediary mutations on load
    old_apply = (
        'function applyLang() {\n'
        '  document.documentElement.lang = lang;\n'
        '  document.querySelectorAll("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });\n'
        '  $("lang").textContent = t("other");\n'
        '  if (lastKey) $("status").textContent = t(lastKey) + lastArg;\n'
        '}'
    )
    new_apply = (
        'function applyLang() {\n'
        '  if (document.documentElement.lang !== lang) document.documentElement.lang = lang;\n'
        '  document.querySelectorAll("[data-t]").forEach((e) => { const v = t(e.dataset.t); if (e.textContent !== v) e.textContent = v; });\n'
        '  const other = t("other"); if ($("lang").textContent !== other) $("lang").textContent = other;\n'
        '  if (lastKey) { const s = t(lastKey) + lastArg; if ($("status").textContent !== s) $("status").textContent = s; }\n'
        '}'
    )
    if old_apply not in script:
        die("applyLang() changed in installer script, update build_site.py")
    script = script.replace(old_apply, new_apply, 1)

    html = tpl_path.read_text(encoding="utf-8")
    if "<!--INSTALLER_SCRIPT-->" not in html:
        die("docs/webapp/canon-site/index.html is missing <!--INSTALLER_SCRIPT-->")
    if "<!--SOURCE_LINK-->" not in html:
        die("docs/webapp/canon-site/index.html is missing <!--SOURCE_LINK-->")
    upstream = '<a href="https://github.com/hugelton/Felucca" target="_blank" rel="noopener">github.com/hugelton/Felucca</a>'
    source_link = (f'<a href="{REPO}/tree/{commit}" target="_blank" rel="noopener">'
                   f'github.com/dpshde/sloop-fm1</a> ({ref[:12]}), based on {upstream}')
    html = html.replace("<!--SOURCE_LINK-->", source_link, 1)
    html = html.replace("<!--INSTALLER_SCRIPT-->", script, 1)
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
    html = render_landing_page(html, commit, ref)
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
    shutil.copy2(THEME / "canon-model.js", SITE / "canon-model.js")
    shutil.copy2(THEME / "studio-audio.js", SITE / "studio-audio.js")
    shutil.copy2(THEME / "canon.css", SITE / "canon.css")
    shutil.copy2(THEME / "canon-wordmark.png", SITE / "canon-wordmark.png")
    shutil.copytree(THEME / "fonts", SITE / "fonts")
    if (THEME / "wasm").is_dir():
        shutil.copytree(THEME / "wasm", SITE / "wasm")
    if (THEME / "changelog").is_dir():
        shutil.copytree(THEME / "changelog", SITE / "changelog")
    try_src = ROOT / "build/emu" if (ROOT / "build/emu/sloop-emu.wasm").is_file() else ROOT / "docs/webapp/try"
    if not (try_src / "index.html").is_file():
        die("missing browser FM-1 emulator in build/emu or docs/webapp/try")
    shutil.copytree(try_src, SITE / "try")
    try_html_path = SITE / "try" / "index.html"
    try_html = try_html_path.read_text(encoding="utf-8")
    try_html = try_html.replace(
        '<a href="../installer/">Install</a><a href="../editor/">Editor</a>',
        '<a href="../">Home &amp; Installer</a><a href="../live.html">Studio</a><a href="../guide.html">Handbook</a>',
    )
    try_html_path.write_text(try_html, encoding="utf-8")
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
    try_csp = "; ".join([
        "default-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval' " + " ".join(csp_hashes(try_html, "script")),
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "worker-src 'self'",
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
/try/*
  Content-Security-Policy: {try_csp}
  Cache-Control: no-cache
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
/canon-model.js
  Cache-Control: no-cache
/studio-audio.js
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

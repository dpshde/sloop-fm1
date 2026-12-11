#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Dylan Shade
"""Build, validate, and optionally preview the Canon SLOOP Handbook & Installer page.

  python3 tools/build_guide.py                  rebuild guide-install.js from web/ & validate CSP/JS
  python3 tools/build_guide.py --check-design   also run Impeccable's design detector (if installed)
  python3 tools/build_guide.py --preview        stage & publish to Canvi (CANVI_URL or 127.0.0.1:7070)

Keeping guide-install.js generated from web/fm1pkg.js, web/fm1ota.js, and web/canon_gap.js
ensures the embedded WebMIDI installer never drifts from the canonical protocol modules.
"""
import argparse
import html as html_lib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE_SRC = ROOT / "docs/webapp/canon-site"
INDEX_HTML = SITE_SRC / "index.html"
CANON_CSS = SITE_SRC / "canon.css"
GUIDE_HTML = SITE_SRC / "guide.html"
GUIDE_SEARCH = SITE_SRC / "guide-search.js"
GUIDE_INSTALL = SITE_SRC / "guide-install.js"
LIVE_HTML = SITE_SRC / "live.html"
LIVE_JS = SITE_SRC / "live.js"
CANON_MODEL_JS = SITE_SRC / "canon-model.js"
STUDIO_AUDIO_JS = SITE_SRC / "studio-audio.js"
CHANGELOG_JSON = SITE_SRC / "changelog.json"
PROTOCOL_SRCS = ("web/fm1pkg.js", "web/fm1ota.js", "web/canon_gap.js")
CANVI_ID_FILE = ROOT / ".canvi-guide-id"

INSTALLER_UI = r'''
// ---- Canon SLOOP Book Installer UI ----
(() => {
  const $ = (id) => document.getElementById(id);
  const goBtn = $("go");
  if (!goBtn) return;

  const bar = $("bar");
  const statusEl = $("status");
  const logEl = $("log");
  const localWrap = $("inst-local");
  const fwscIn = $("inst-fwsc");
  const gapIn = $("inst-gap");
  const stockFile = $("stock-file");
  const stockBtn = $("stock-go");

  let pkgBytes = null;
  let gapBytes = null;
  let meta = null;

  const say = (t) => { if (statusEl) statusEl.textContent = t; };
  const log = (t) => { if (logEl) logEl.textContent += t + "\n"; };

  async function sha256(bytes) {
    const d = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  async function initInstaller() {
    if (!navigator.requestMIDIAccess) {
      say("WebMIDI is required. Open this page in Chrome or Edge over USB.");
      return;
    }
    try {
      const r = await fetch("./version.json", { cache: "no-cache" });
      if (r.ok) {
        meta = await r.json();
        const fr = await fetch("./felucca.fwsc", { cache: "no-cache" });
        if (fr.ok) {
          pkgBytes = new Uint8Array(await fr.arrayBuffer());
          if (meta.sha256 && await sha256(pkgBytes) !== meta.sha256) {
            throw new Error("felucca.fwsc checksum mismatch");
          }
        }
        try {
          const gr = await fetch("./canon_gap.bin", { cache: "no-cache" });
          if (gr.ok) gapBytes = new Uint8Array(await gr.arrayBuffer());
        } catch {}
      }
    } catch (e) {
      log(String(e));
    }

    if (pkgBytes) {
      goBtn.disabled = false;
      say(`Ready: Canon SLOOP ${meta?.version || ""} (${Math.round(pkgBytes.length / 1024)} KB${gapBytes ? " + Canon gap" : ""}). Connect the FM-1 via USB and press Install.`);
    } else {
      if (localWrap) localWrap.hidden = false;
      say("Connect the FM-1 via USB and select a felucca.fwsc package (or use the hosted installer at sloop.dpslabs.dev).");
    }
  }

  fwscIn?.addEventListener("change", async () => {
    const f = fwscIn.files?.[0];
    if (!f) return;
    pkgBytes = new Uint8Array(await f.arrayBuffer());
    goBtn.disabled = false;
    say(`Loaded ${f.name} (${Math.round(pkgBytes.length / 1024)} KB). Ready to install.`);
  });

  gapIn?.addEventListener("change", async () => {
    const f = gapIn.files?.[0];
    if (!f) return;
    gapBytes = new Uint8Array(await f.arrayBuffer());
    say(`Loaded Canon gap ${f.name} (${gapBytes.length} B). Ready to install.`);
  });

  async function flashGap(midi) {
    if (!gapBytes) return;
    const said = {
      gapcheck: "Canon: checking gap…",
      gaperase: "Canon: erasing gap…",
      gapwrite: "Canon: writing gap…",
      gapok: "Canon: already up to date.",
      gapdone: "Done — switch the FM-1 off and back on to start Canon."
    };
    await canonGapWrite(midi, gapBytes, (k, a) => {
      log(`${k} ${a ?? ""}`);
      if (k === "gapwrite" && bar) bar.value = Math.round(a * 100);
      if (said[k]) say(said[k]);
    }, { wait: 60000 });
    say("Done: Canon SLOOP installed. Switch the FM-1 off and back on.");
  }

  goBtn.addEventListener("click", async () => {
    if (!pkgBytes) return;
    goBtn.disabled = true;
    if (bar) bar.value = 0;
    if (logEl) logEl.textContent = "";
    try {
      say("Requesting WebMIDI access…");
      const midi = await navigator.requestMIDIAccess({ sysex: true });
      const product = meta?.product || productOf(pkgBytes);
      const image = logicalImage(pkgBytes);
      const up = new Updater(midi);
      const step = (k, a) => {
        log(`${k} ${a ?? ""}`);
        if (k === "progress" && bar) bar.value = Math.round(a * 100);
        if (k === "stage") say("Staging update loader…");
        if (k === "reboot") say("Restarting into update loader…");
        if (k === "write") say("Writing SLOOP firmware…");
        if (k === "wait") say("Waiting for FM-1 to restart…");
      };
      await up.install(image, product, step);
      if (gapBytes) await flashGap(midi);
      else say("Done: SLOOP firmware installed. Switch the FM-1 off and back on.");
    } catch (e) {
      say(`Install paused: ${e.message || e}`);
      log(String(e?.stack || e));
    } finally {
      goBtn.disabled = false;
    }
  });

  stockFile?.addEventListener("change", () => {
    if (stockBtn) stockBtn.disabled = !stockFile.files?.length;
  });

  stockBtn?.addEventListener("click", async () => {
    const f = stockFile?.files?.[0];
    if (!f) return;
    stockBtn.disabled = true;
    if (bar) bar.value = 0;
    if (logEl) logEl.textContent = "";
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const { product, image } = await validateStockPackage(bytes);
      say("Verified official FM-1 V15 package. Requesting WebMIDI…");
      const midi = await navigator.requestMIDIAccess({ sysex: true });
      const up = new Updater(midi);
      await up.install(image, product, (k, a) => {
        log(`${k} ${a ?? ""}`);
        if (k === "progress" && bar) bar.value = Math.round(a * 100);
      });
      say("Done: Official FM-1 V15 restored.");
    } catch (e) {
      say(`Restore failed: ${e.message || e}`);
      log(String(e?.stack || e));
    } finally {
      stockBtn.disabled = false;
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initInstaller);
  else initInstaller();
})();
'''


def die(msg: str) -> None:
    sys.exit(f"build_guide: {msg}")


def build_installer_js() -> None:
    parts = []
    for rel in PROTOCOL_SRCS:
        p = ROOT / rel
        if not p.is_file():
            die(f"missing {rel}")
        src = p.read_text(encoding="utf-8")
        src = re.sub(r"^import .*?;\n", "", src, flags=re.M)
        src = re.sub(r"^export ", "", src, flags=re.M)
        parts.append(f"// ---- {rel} ----\n{src.strip()}\n")
    content = "/* SPDX-License-Identifier: GPL-3.0-only */\n/* Generated by tools/build_guide.py — do not edit by hand. */\n" + "\n".join(parts) + INSTALLER_UI
    if not GUIDE_INSTALL.is_file() or GUIDE_INSTALL.read_text(encoding="utf-8") != content:
        GUIDE_INSTALL.write_text(content, encoding="utf-8")


def render_changelog(check_freshness: bool = False) -> None:
    if not CHANGELOG_JSON.is_file():
        die(f"missing {CHANGELOG_JSON.relative_to(ROOT)}")
    try:
        entries = json.loads(CHANGELOG_JSON.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        die(f"invalid JSON in changelog.json: {e}")
    if not isinstance(entries, list) or not entries:
        die("changelog.json must be a non-empty JSON array")

    def render_imgs(images: list, idx: int) -> str:
        if not images:
            return ""
        figs = []
        for img in images:
            src = img.get("src", "")
            cap = img.get("caption", "")
            if not src or src.startswith(("http://", "https://", "/", "..")):
                die(f"changelog.json[{idx}] image src must be a relative local path: {src!r}")
            img_path = SITE_SRC / src
            if not img_path.is_file():
                die(f"changelog.json[{idx}] image not found: {img_path.relative_to(ROOT)}")
            if not cap.strip():
                die(f"changelog.json[{idx}] image {src!r} is missing a caption")
            cap_e = html_lib.escape(cap)
            figs.append(
                f'<figure class="cl-shot"><img src="./{html_lib.escape(src)}" alt="{cap_e}" loading="lazy">'
                f"<figcaption>{cap_e}</figcaption></figure>"
            )
        return f'<div class="cl-shots">{"".join(figs)}</div>'

    blocks = []
    for idx, entry in enumerate(entries):
        for req in ("date", "commit", "title", "summary"):
            if not isinstance(entry.get(req), str) or not entry[req].strip():
                die(f"changelog.json[{idx}] missing required string field {req!r}")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", entry["date"]):
            die(f"changelog.json[{idx}] date must be YYYY-MM-DD, got {entry['date']!r}")
        eid = f"cl-{entry['date']}-{entry['commit'][:7]}"
        title_e = html_lib.escape(entry["title"])
        summary_e = html_lib.escape(entry["summary"])
        commit_e = html_lib.escape(entry["commit"][:7])
        date_e = html_lib.escape(entry["date"])
        hl_html = ""
        highlights = entry.get("highlights") or []
        if highlights:
            items = []
            for h in highlights:
                if isinstance(h, str):
                    items.append(f"<li>{html_lib.escape(h)}</li>")
                elif isinstance(h, dict) and isinstance(h.get("text"), str):
                    sub_imgs = render_imgs(h.get("images") or [], idx)
                    items.append(f"<li>{html_lib.escape(h['text'])}{sub_imgs}</li>")
                else:
                    die(f"changelog.json[{idx}] highlight must be a string or {{text, images}}")
            hl_html = f'<ul class="cl-list">{"".join(items)}</ul>'
        imgs_html = render_imgs(entry.get("images") or [], idx)
        tags = html_lib.escape(f"changelog update {entry['date']} {entry['commit']} {entry['title']}")
        blocks.append(
            f'<div class="cl-entry" id="{eid}" data-search data-cat="spine" data-title="Changelog: {title_e}" '
            f'data-ctrl="{date_e} · {commit_e}" data-tags="{tags}">\n'
            f'  <p class="cl-meta"><span>{date_e}</span><code>{commit_e}</code></p>\n'
            f'  <h3 class="cl-title">{title_e}</h3>\n'
            f'  <p>{summary_e}</p>\n'
            f'  {hl_html}\n'
            f'  {imgs_html}\n'
            f'</div>'
        )

    html = GUIDE_HTML.read_text(encoding="utf-8")
    new_html, n = re.subn(
        r"<!--CHANGELOG-->.*?<!--/CHANGELOG-->",
        lambda _: "<!--CHANGELOG-->\n" + "\n".join(blocks) + "\n<!--/CHANGELOG-->",
        html, count=1, flags=re.S,
    )
    if n != 1:
        die("guide.html is missing <!--CHANGELOG--><!--/CHANGELOG--> markers")
    if new_html != html:
        GUIDE_HTML.write_text(new_html, encoding="utf-8")

    if check_freshness:
        latest = entries[0]["commit"]
        r = subprocess.run(
            ["git", "log", f"{latest}..HEAD", "--oneline", "--", "firmware/src/"],
            cwd=ROOT, capture_output=True, text=True,
        )
        if r.returncode != 0:
            die(f"changelog.json latest commit {latest!r} is not reachable in git history")
        undoc = [ln for ln in r.stdout.strip().splitlines() if ln.strip()]
        if undoc:
            joined = "\n  ".join(undoc)
            die(
                f"firmware/src/ has {len(undoc)} commit(s) newer than changelog.json ({latest}):\n  {joined}\n"
                "Update docs/webapp/canon-site/changelog.json (with FM-1 LCD image(s) in changelog/) and re-run `mise run guide:check`."
            )
    print(f"changelog OK: {len(entries)} entries (latest {entries[0]['date']} {entries[0]['commit'][:7]})")


def validate() -> None:
    for page in (INDEX_HTML, GUIDE_HTML, LIVE_HTML):
        if not page.is_file():
            die(f"missing {page.relative_to(ROOT)}")
        phtml = page.read_text(encoding="utf-8")
        ext = re.findall(r"<(?:script|link|img|iframe)\b[^>]*(?:src|href)=\"(https?://[^\"]+)\"", phtml)
        if ext:
            die(f"{page.name} loads external resources (violates CSP): {ext}")
    html = GUIDE_HTML.read_text(encoding="utf-8")
    docs_n = len(re.findall(r"\bdata-search\b", html))
    if docs_n < 20:
        die(f"guide.html has too few searchable entries ({docs_n})")
    if shutil.which("node"):
        for js in (GUIDE_SEARCH, GUIDE_INSTALL, CANON_MODEL_JS, STUDIO_AUDIO_JS, LIVE_JS):
            r = subprocess.run(["node", "--check", str(js)], capture_output=True, text=True)
            if r.returncode != 0:
                die(f"JS syntax error in {js.name}:\n{r.stderr}")
    print(f"guide OK: {docs_n} indexed entries, {GUIDE_INSTALL.stat().st_size} B installer bundle, live view + CSP clean")


def check_design() -> None:
    imp = ROOT / ".gemini/skills/impeccable/scripts/impeccable"
    if not imp.is_file():
        print("guide: Impeccable not installed in .gemini; skipping design check")
        return
    r = subprocess.run(
        [str(imp), "detect", "--json", str(INDEX_HTML), str(CANON_CSS), str(GUIDE_HTML), str(GUIDE_SEARCH), str(GUIDE_INSTALL), str(LIVE_HTML), str(CANON_MODEL_JS), str(STUDIO_AUDIO_JS), str(LIVE_JS)],
        capture_output=True, text=True,
    )
    out = r.stdout.strip()
    if "[" in out:
        findings = json.loads(out[out.index("["):])
        if findings:
            for f in findings[:10]:
                print(f"  [{f.get('severity')}] {f.get('antipattern')}: {f.get('snippet')}")
            die(f"Impeccable reported {len(findings)} finding(s)")
    print("guide design check OK (Impeccable: 0 findings)")


def publish_canvi() -> None:
    canvi = shutil.which("canvi")
    if not canvi:
        die("canvi CLI not found in PATH")
    env = os.environ.copy()
    env.setdefault("CANVI_URL", "http://127.0.0.1:7070")
    canvi_id = os.environ.get("CANVI_GUIDE_ID") or (CANVI_ID_FILE.read_text().strip() if CANVI_ID_FILE.is_file() else "varjdpxpu7ce")
    with tempfile.TemporaryDirectory(prefix="canvi-guide-") as td:
        stage = Path(td)
        shutil.copytree(SITE_SRC, stage, dirs_exist_ok=True)
        shutil.copy2(stage / "guide.html", stage / "index.html")
        cmd = [canvi, "publish", str(stage), "--title", "Canon SLOOP — Installer & Handbook",
               "--msg", "Automated update via mise run guide:preview"]
        if canvi_id:
            cmd += ["--id", canvi_id]
        r = subprocess.run(cmd, env=env, capture_output=True, text=True)
        if r.returncode != 0:
            die(f"canvi publish failed:\n{r.stderr or r.stdout}")
        print(r.stdout.strip())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check-changelog", action="store_true", help="Fail if firmware/src/ has commits newer than changelog.json")
    ap.add_argument("--check-design", action="store_true", help="Run Impeccable detector over guide files")
    ap.add_argument("--preview", action="store_true", help="Publish guide preview to Canvi")
    args = ap.parse_args()
    build_installer_js()
    render_changelog(check_freshness=args.check_changelog)
    validate()
    if args.check_design:
        check_design()
    if args.preview:
        publish_canvi()


if __name__ == "__main__":
    main()

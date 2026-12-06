#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Dylan Shade
"""The Canon gap step of the WebMIDI installer (CANON-GAP.md).

  canon_installer.py build/installer/index.html build/canon_gap.bin

Copies canon_gap.bin next to the page and adds to the page (only the Canon build has a gap): meta.gap and its sha256,
web/canon_gap.js inlined, and a step after Install (and after a resumed install) that sends the gap to the FM-1. The
update itself (Updater, the loader, what it writes below flash 0x93000) is unchanged; a failed gap step leaves the
FM-1 running as upstream SLOOP and says so.
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

STEP = """
/* ---- the Canon gap (tools/canon_installer.py, web/canon_gap.js): after the update, the fork's code past the app slot */
async function canonGap(midi) {
  if (!meta.gap) return;
  try {
    const r = await fetch(meta.gap, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${meta.gap}: HTTP ${r.status}`);
    const gap = new Uint8Array(await r.arrayBuffer());
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", gap))].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (h !== meta.gap_sha256) throw new Error("canon_gap.bin is damaged");
    const said = { gapcheck: "Canon: checking", gaperase: "Canon: erasing", gapwrite: "Canon: writing", gapok: "Canon: already there", gapdone: "Done: switch the FM-1 off and on to start Canon" };
    /* (after Install or a resumed install the FM-1 restarts: canonGapWrite polls for it, by handshake, up to 60 s,
     * so the step waits for the reboot itself; resume() is not given opts.product, which would also let it write
     * over another firmware's loader) */
    await canonGapWrite(midi, gap, (k, a) => {
      log(`${k} ${a ?? ""}`);
      if (k === "gapwrite") $("bar").value = Math.round(a * 100);
      if (said[k]) say(said[k]);
    }, { wait: 60000 });
    say("Done: SLOOP + Canon");
  } catch (e) {
    say(`SLOOP is installed; the Canon features are not (${e.message}): it runs as upstream SLOOP. Press Install again to retry.`);
    log(String(e && e.stack || e));
  }
}
"""


def die(msg):
    sys.exit(f"canon_installer: {msg}")


def inject(html, gap):
    m = re.search(r"const meta = (\{.*?\});", html)
    if not m:
        die("no `const meta = {...};` in the installer page")
    meta = json.loads(m.group(1))
    meta["gap"] = "./canon_gap.bin"
    meta["gap_sha256"] = hashlib.sha256(gap).hexdigest()
    html = html.replace(m.group(0), f"const meta = {json.dumps(meta)};", 1)
    js = (ROOT / "web/canon_gap.js").read_text()
    js = re.sub(r"^export ", "", js, flags=re.M)
    hooks = [
        ('      await up.install(image, meta.product, step);\n',
         '      await up.install(image, meta.product, step);\n      await canonGap(midi);\n'),
        ('      sayK((await up.resume(image, step)) ? "done" : "stopped");\n',
         '      const resumed = await up.resume(image, step);\n      sayK(resumed ? "done" : "stopped");\n'
         '      if (resumed) await canonGap(midi);\n'),
        ('\n$("go").addEventListener("click"', "\n" + js + STEP + '\n$("go").addEventListener("click"'),
    ]
    for old, new in hooks:
        if html.count(old) != 1:
            die(f"installer page changed: {old.strip()[:50]!r} not found once")
        html = html.replace(old, new)
    return html


def main():
    if len(sys.argv) != 3:
        die("usage: canon_installer.py build/installer/index.html build/canon_gap.bin")
    page, gapf = Path(sys.argv[1]), Path(sys.argv[2])
    gap = gapf.read_bytes()
    page.write_text(inject(page.read_text(), gap))
    if gapf.resolve() != (page.parent / "canon_gap.bin").resolve():
        shutil.copy2(gapf, page.parent / "canon_gap.bin")
    print(f"installer: + the Canon gap step ({len(gap)} B canon_gap.bin)")


if __name__ == "__main__":
    main()

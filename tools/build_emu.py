#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Compile the whole SLOOP firmware (engines, sequencer, UI, screen) for the browser FM-1 (web/emu/).

python3 tools/build_emu.py   ->  build/emu/{index.html, worklet.js, sloop-emu.wasm, fonts/}
Needs build/gen (python3 tools/build_preview.py makes it) and Emscripten, or clang + lld (wasm-ld).
After Felucca's web/emu/build.sh (Hügelton Instruments, GPL-3.0).
"""
from pathlib import Path
import hashlib
import os
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'build/gen'
OUT = ROOT / 'build/emu'
EXPORTS = ['boot', 'render', 'out_l', 'out_r', 'buttons', 'keys', 'enc', 'master', 'midi', 'lit_buttons', 'lit_keys',
           'dim_buttons', 'dim_keys', 'screen', 'screen_draws', 'now_ms', 'sample_rate']


def main():
    if not (GEN / 'felucca_tables.h').exists():
        sys.exit('Run python3 tools/build_preview.py once first (build/gen).')
    # The emulator draws the screen, so it also needs the UI headers that only tools/build.py made (Pillow).
    # (the font always, with the Canon fork's lower-case slots: a flag-off firmware build may have left upstream's)
    for script, header in [('gen_font.py', 'felucca_font.h'), ('gen_icons.py', 'felucca_icons.h'),
                           ('gen_logo.py', 'sloop_logo.h')]:
        if header == 'felucca_font.h' or not (GEN / header).exists():
            subprocess.run([sys.executable, str(ROOT / 'tools' / script), str(GEN / header)], cwd=ROOT, check=True,
                           env={**os.environ, 'FELUCCA_CANON': '1'})
    emcc = shutil.which('emcc')
    if not emcc and not (shutil.which('clang') and shutil.which('wasm-ld')):
        sys.exit('Install Emscripten (macOS: brew install emscripten), or clang and lld (wasm-ld).')
    OUT.mkdir(parents=True, exist_ok=True)
    src, wasm = ROOT / 'firmware/host/emu.c', OUT / 'sloop-emu.wasm'
    if emcc:
        subprocess.run(['emcc', str(src), '-O2', '-fwrapv', '-fno-strict-aliasing', '-w', '-I' + str(GEN),
                        '-I' + str(ROOT / 'firmware/src'), '--no-entry', '-sSTANDALONE_WASM=1', '-sFILESYSTEM=0',
                        '-sINITIAL_MEMORY=33554432', '-sSTACK_SIZE=1048576',
                        '-sEXPORTED_FUNCTIONS=' + str(['_web_' + n for n in EXPORTS]), '-o', str(wasm)],
                       cwd=ROOT, check=True)
    else:                                            # clang + wasm-ld, freestanding, with tools/wasm_shim
        shim, mem = ROOT / 'tools/wasm_shim', OUT / 'mem.o'
        subprocess.run(['clang', '--target=wasm32', '-O2', '-fno-builtin', '-ffreestanding', '-c', str(shim / 'mem.c'),
                        '-o', str(mem)], cwd=ROOT, check=True)
        subprocess.run(['clang', '--target=wasm32', '-O2', '-fwrapv', '-fno-strict-aliasing', '-ffreestanding',
                        '-nostdlib', '-w', '-I' + str(shim), '-I' + str(GEN), '-I' + str(ROOT / 'firmware/src'),
                        str(src), str(mem), '-Wl,--no-entry', '-Wl,--export-memory', '-Wl,--initial-memory=33554432',
                        '-Wl,-z,stack-size=1048576']
                       + ['-Wl,--export=web_' + n for n in EXPORTS] + ['-o', str(wasm)], cwd=ROOT, check=True)
        mem.unlink()
    version = re.search(r'#define FELUCCA_VERSION "([^"]*)"', (ROOT / 'firmware/src/ui.c').read_text())
    version = version.group(1).replace('SLOOP ', '') if version else 'dev'
    stamp = hashlib.sha256(wasm.read_bytes() + (ROOT / 'web/emu/worklet.js').read_bytes()).hexdigest()[:10]
    page = (ROOT / 'web/emu/index.html').read_text().replace('@VERSION@', version)
    page = page.replace('fetch("sloop-emu.wasm")', f'fetch("sloop-emu.wasm?v={stamp}")')   # a new build: no stale copy
    page = page.replace('addModule("worklet.js")', f'addModule("worklet.js?v={stamp}")')
    (OUT / 'index.html').write_text(page)
    shutil.copy(ROOT / 'web/emu/worklet.js', OUT / 'worklet.js')
    (OUT / 'fonts').mkdir(exist_ok=True)
    for f in (ROOT / 'web/emu/fonts').iterdir():
        shutil.copy(f, OUT / 'fonts' / f.name)
    print(f'Browser FM-1 built: {OUT} ({wasm.stat().st_size} B wasm, SLOOP {version})')


if __name__ == '__main__':
    main()

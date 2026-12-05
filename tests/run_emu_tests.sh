#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# The browser FM-1 (/try/): build it (tools/build_emu.py), then the same script through the native build and the
# WebAssembly one -- the screen and the audio must match hash for hash (tests/emu_test.mjs).
set -e
cd "$(dirname "$0")/.."
mkdir -p build/host
python3 tools/build_emu.py
CC="${CC:-cc}"
"$CC" -O2 -fwrapv -fno-strict-aliasing -w "-D__attribute__(x)=" -Ibuild/gen -Ifirmware/src \
    tests/emu_native.c -o build/host/emu_native -lm
build/host/emu_native tests/emu_script.txt > build/host/emu_native.txt
node tests/emu_test.mjs build/emu/sloop-emu.wasm build/host/emu_native.txt

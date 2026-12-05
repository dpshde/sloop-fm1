#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# The editor protocol / external input fuzz (tests/editor_fuzz.c) under AddressSanitizer + UBSan.
#   sh tests/editor_fuzz.sh [ITER] [SEED]     (from the repo root, after ./build.sh)
set -e
cd "$(dirname "$0")/.."
OUT=build/host/edfz
mkdir -p "$OUT/gen" "$OUT/logs"
# SMP_DATA read through a pointer: the user sample slots are addressed as offsets from it (one flash), which
# -fsanitize=bounds would take for an overflow of the array; AddressSanitizer still checks every byte.
# Only overwrite when content changes so incremental builds keep their mtime.
TMP_HDR="$OUT/gen/felucca_samples.h.tmp"
{ echo '#define SMP_DATA (smp_data_v)'; sed 's/^static const uint8_t SMP_DATA\[/static const uint8_t SMP_DATA_ARR[/' build/gen/felucca_samples.h;
  echo 'static const uint8_t *volatile smp_data_v = SMP_DATA_ARR;'; } > "$TMP_HDR"
if [ ! -f "$OUT/gen/felucca_samples.h" ] || ! cmp -s "$TMP_HDR" "$OUT/gen/felucca_samples.h"; then
    mv "$TMP_HDR" "$OUT/gen/felucca_samples.h"
else
    rm -f "$TMP_HDR"
fi

ASAN_CC="${CC:-cc} -O1 -g -w -fsanitize=address,undefined -fno-sanitize=shift-base,signed-integer-overflow -fno-sanitize-recover=all -I$OUT/gen -Ibuild/gen -Ifirmware/src -Ifirmware/hal"

# Compile missing or stale binaries in parallel (run_tests.py pre-builds them incrementally)
b_pids=""
if [ ! -x "$OUT/editor_fuzz" ] || [ tests/editor_fuzz.c -nt "$OUT/editor_fuzz" ] || [ "$OUT/gen/felucca_samples.h" -nt "$OUT/editor_fuzz" ]; then
    $ASAN_CC -o "$OUT/editor_fuzz" tests/editor_fuzz.c -lm &
    b_pids="$b_pids $!"
fi
if [ ! -x "$OUT/editor_repro" ] || [ tests/editor_repro.c -nt "$OUT/editor_repro" ] || [ "$OUT/gen/felucca_samples.h" -nt "$OUT/editor_repro" ]; then
    $ASAN_CC -o "$OUT/editor_repro" tests/editor_repro.c -lm &
    b_pids="$b_pids $!"
fi
if [ ! -x "$OUT/boot_sound_test" ] || [ tests/boot_sound_test.c -nt "$OUT/boot_sound_test" ] || [ "$OUT/gen/felucca_samples.h" -nt "$OUT/boot_sound_test" ]; then
    $ASAN_CC -o "$OUT/boot_sound_test" tests/boot_sound_test.c -lm &
    b_pids="$b_pids $!"
fi
for p in $b_pids; do wait "$p"; done

N=${1:-20000}
S=${2:-1}

# Run all 7 fuzz modes, 3 reproducers, and boot_sound_test in parallel with isolated logs
run_bg() {
    log="$OUT/logs/$1.log"; shift
    "$@" > "$log" 2>&1
    echo $? > "$log.rc"
}
run_bg f0 "$OUT/editor_fuzz" 0 $((N * 10)) "$S" & p0=$!
run_bg f1 "$OUT/editor_fuzz" 1 "$N" "$S" & p1=$!
run_bg f2 "$OUT/editor_fuzz" 2 "$N" "$S" & p2=$!
run_bg f3 "$OUT/editor_fuzz" 3 $((N / 20)) "$S" & p3=$!
run_bg f4 "$OUT/editor_fuzz" 4 1 "$S" & p4=$!
run_bg f5 "$OUT/editor_fuzz" 5 "$N" "$S" & p5=$!
run_bg f6 "$OUT/editor_fuzz" 6 $((N / 100)) "$S" & p6=$!
run_bg r1 "$OUT/editor_repro" 1 & pr1=$!
run_bg r2 "$OUT/editor_repro" 2 & pr2=$!
run_bg r3 "$OUT/editor_repro" 3 & pr3=$!
run_bg bs "$OUT/boot_sound_test" & pbs=$!

wait $p0 $p1 $p2 $p3 $p4 $p5 $p6 $pr1 $pr2 $pr3 $pbs

fail=0
for k in f0 f1 f2 f3 f4 f5 f6 r1 r2 r3; do
    cat "$OUT/logs/$k.log"
    rc=$(cat "$OUT/logs/$k.log.rc" 2>/dev/null || echo 1)
    [ "$rc" -eq 0 ] || fail=1
done
bs_rc=$(cat "$OUT/logs/bs.log.rc" 2>/dev/null || echo 1)
if [ "$bs_rc" -eq 0 ]; then
    tail -n 1 "$OUT/logs/bs.log"
else
    cat "$OUT/logs/bs.log"
    fail=1
fi
exit $fail

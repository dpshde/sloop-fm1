#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Andre Rezemini (the SLOOP dualcore branch, github.com/andrerezemini/sloop-lab)
# The render split over the two cores (fx.c mix_units) under every mode of the host double of core 1
# (tests/cpu1_host.c). The golden renders (tests/regress.c) and tests/mix_split_test.c must give the same hashes
# with CORES=1 (the job inline, deferred to the wait), CORES=2 (a thread), CORES=2 CHAOS=7 (a slow, erratic
# thread), CORES=2 CPU1_TIMEOUT_AT=K (a lost job: the fallback, then one core), CPU1_UNITS=0 (no split) and
# CPU1_UNITS=15 (every unit that may go, goes); and mix_split_test must be clean under ThreadSanitizer.
# Of regress only the golden renders, health, voices and crashes count here: its CPU budget is the default
# run's business (tests/run_tests.sh), and a thread's hand-off is not in the baseline.
# From the repo root, after tests/run_tests.sh built build/host/regress (it calls this script), or alone:
#   sh tests/cpu1_modes.sh
set -u
cd "$(dirname "$0")/.."
unset CPU_VALGRIND
OUT=build/host
LOGDIR="$OUT/cpu1_modes"
mkdir -p "$LOGDIR"
CC="${CC:-cc} -O2 -w -Ibuild/gen -Ifirmware/src"
TSAN="${CC_UB:-cc} -O1 -g -w -fsanitize=thread -Ibuild/gen -Ifirmware/src"
fail=0

# Build missing binaries in parallel (run_tests.py pre-builds them incrementally)
b_pids=""
if [ ! -x "$OUT/regress" ]; then
    $CC -o "$OUT/regress" tests/regress.c -lm &
    b_pids="$b_pids $!"
fi
if [ ! -x "$OUT/mix_split_test" ] || [ tests/mix_split_test.c -nt "$OUT/mix_split_test" ]; then
    $CC -o "$OUT/mix_split_test" tests/mix_split_test.c -lm &
    b_pids="$b_pids $!"
fi
tsan_ok=0
if [ -x "$OUT/mix_split_tsan" ] && [ "$OUT/mix_split_tsan" -nt tests/mix_split_test.c ]; then
    tsan_ok=1
else
    $TSAN -o "$OUT/mix_split_tsan" tests/mix_split_test.c -lm 2>/dev/null &
    tsan_pid=$!
fi
for p in $b_pids; do wait "$p" || exit 1; done
if [ "$tsan_ok" -eq 0 ]; then
    if wait "$tsan_pid" 2>/dev/null; then tsan_ok=1; fi
fi

INNER_JOBS="${CPU1_INNER_JOBS:-2}"

# Launch every mode in parallel with its own isolated log file (no shared mutable log)
run_golden() {
    id=$1; shift
    env SPLIT_ONLY=1 JOBS="$INNER_JOBS" "$@" "$OUT/regress" tests/golden.txt tests/cpu_baseline.txt > "$LOGDIR/g_$id.log" 2>&1 || true
}
run_split() {
    id=$1; shift
    env JOBS="$INNER_JOBS" "$@" "$OUT/mix_split_test" > "$LOGDIR/s_$id.log" 2>&1
    echo $? > "$LOGDIR/s_$id.rc"
}

run_golden 1 CORES=1 & p_g1=$!
run_golden 2 CORES=2 & p_g2=$!
run_golden 3 CORES=2 CHAOS=7 & p_g3=$!
run_golden 4 CORES=2 CPU1_TIMEOUT_AT=300 & p_g4=$!
run_golden 5 CORES=1 CPU1_UNITS=0 & p_g5=$!
run_golden 6 CORES=2 CPU1_UNITS=15 & p_g6=$!

run_split 1 CORES=1 & p_s1=$!
run_split 2 CORES=2 & p_s2=$!
run_split 3 CORES=2 CHAOS=7 & p_s3=$!
run_split 4 CORES=2 CPU1_TIMEOUT_AT=700 & p_s4=$!

if [ "$tsan_ok" -eq 1 ]; then
    (
        env JOBS="${TSAN_INNER_JOBS:-4}" CORES=2 CHAOS=3 TSAN_OPTIONS="halt_on_error=1" \
            "$OUT/mix_split_tsan" QUICK > "$LOGDIR/tsan.log" 2>&1
        echo $? > "$LOGDIR/tsan.rc"
    ) &
    p_tsan=$!
fi

wait $p_g1 $p_g2 $p_g3 $p_g4 $p_g5 $p_g6 $p_s1 $p_s2 $p_s3 $p_s4
[ "$tsan_ok" -eq 1 ] && wait $p_tsan

check_golden() {
    id=$1; name=$2
    log="$LOGDIR/g_$id.log"
    if grep -E "golden renders \(0 changed, 0 gone\), 0 health failures, 0 voice / routing checks failed, [0-9]+ CPU entries over budget \([0-9]+ notes\), 0 crashes" "$log" >/dev/null; then
        echo "   golden renders, $name: same hashes"
    else
        echo "   golden renders, $name: FAIL"; grep -E "CHANGED|GONE|CRASH|HEALTH|FAIL|regress: [0-9]+ golden" "$log" | head -20; fail=1
    fi
}
check_split() {
    id=$1; name=$2
    log="$LOGDIR/s_$id.log"
    rc=$(cat "$LOGDIR/s_$id.rc" 2>/dev/null || echo 1)
    if [ "$rc" -eq 0 ]; then
        echo "   every split of the units, $name: $(tail -n 1 "$log" | sed 's/.*: //')"
    else
        echo "   every split of the units, $name: FAIL"; grep -v " same$" "$log" | head -20; fail=1
    fi
}

echo "== the render split, the second core as the host double has it"
check_golden 1 "CORES=1 (the job inline, at the wait)"
check_golden 2 "CORES=2 (a thread)"
check_golden 3 "CORES=2 CHAOS=7 (a slow, erratic thread)"
check_golden 4 "CORES=2 CPU1_TIMEOUT_AT=300 (a lost job: the fallback, then one core)"
check_golden 5 "CPU1_UNITS=0 (no split)"
check_golden 6 "CORES=2 CPU1_UNITS=15 (every unit that may go, goes)"
check_split 1 "CORES=1"
check_split 2 "CORES=2"
check_split 3 "CORES=2 CHAOS=7"
check_split 4 "CORES=2 CPU1_TIMEOUT_AT=700"
if [ "$tsan_ok" -eq 1 ]; then
    rc=$(cat "$LOGDIR/tsan.rc" 2>/dev/null || echo 1)
    if [ "$rc" -eq 0 ]; then
        echo "   under ThreadSanitizer (CORES=2 CHAOS=3, the splits 0, 15, -1): $(tail -n 1 "$LOGDIR/tsan.log" | sed 's/.*: //'), no race"
    else
        echo "   under ThreadSanitizer: FAIL"; grep -A 12 "WARNING: ThreadSanitizer" "$LOGDIR/tsan.log" | head -40; grep -v " same$" "$LOGDIR/tsan.log" | head; fail=1
    fi
else
    echo "   (under ThreadSanitizer: this compiler has none, skipped)"
fi
[ $fail -eq 0 ] && echo "   the render split: every mode gives the same output" || { echo "   the render split: FAILED"; exit 1; }

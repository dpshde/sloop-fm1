#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments
"""Explicit 3-stage DAG runner for host tests (the fork's runner: python3 tests/run_tests.py, after a build with the same FELUCCA_CANON; tests/run_tests.sh is upstream's own, unchanged).

Eliminates implicit state machines from the legacy sequential shell script:
  1. Generate: explicit input->output file generators with mtime/content checks.
  2. Compile:  incremental parallel C builds tracked via compiler -MMD depfiles + command stamps.
  3. Execute:  slot-aware parallel test scheduler (LPT order) with isolated output dirs,
               isolated per-job environments (no leaked CPU_VALGRIND), and buffered output.
"""
from __future__ import annotations

import hashlib
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "build/host"
DEPS_DIR = OUT / ".deps"


# ---------------------------------------------------------------------------
# Helpers: depfile parsing, incremental stamps, content-preserving writes
# ---------------------------------------------------------------------------

def parse_depfile(dep_path: Path) -> list[Path]:
    """Parse a GCC/Clang -MMD .d Makefile dependency file into a list of Paths."""
    text = dep_path.read_text(encoding="utf-8", errors="replace")
    text = text.replace("\\\n", " ")
    colon = text.find(":")
    if colon < 0:
        return []
    rhs = text[colon + 1 :]
    deps: list[Path] = []
    for tok in re.findall(r'(?:\\ |[^\s])+', rhs):
        p = Path(tok.replace("\\ ", " "))
        if not p.is_absolute():
            p = ROOT / p
        deps.append(p)
    return deps


def is_binary_fresh(out_path: Path, dep_path: Path, cmd_path: Path, cmd_sig: str) -> bool:
    if not (out_path.is_file() and dep_path.is_file() and cmd_path.is_file()):
        return False
    try:
        if cmd_path.read_text(encoding="utf-8") != cmd_sig:
            return False
        out_mtime = out_path.stat().st_mtime_ns
        for dep in parse_depfile(dep_path):
            if not dep.exists() or dep.stat().st_mtime_ns > out_mtime:
                return False
        return True
    except OSError:
        return False


def write_if_changed(path: Path, content: bytes) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_file() and path.read_bytes() == content:
        return False
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(content)
    tmp.replace(path)
    return True


def newest_mtime(paths: list[Path]) -> int:
    m = 0
    for p in paths:
        if p.exists():
            t = p.stat().st_mtime_ns
            if t > m:
                m = t
    return m


# ---------------------------------------------------------------------------
# Stage 1: Explicit file generation
# ---------------------------------------------------------------------------

def generate_inputs(have_node: bool) -> None:
    (ROOT / "build/gen").mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    DEPS_DIR.mkdir(parents=True, exist_ok=True)

    tasks: list[Callable[[], None]] = []

    def gen_tables() -> None:
        dst = ROOT / "build/gen/felucca_tables.h"
        src = ROOT / "tools/gen_tables.py"
        if not dst.is_file() or src.stat().st_mtime_ns > dst.stat().st_mtime_ns:
            subprocess.run([sys.executable, str(src), str(dst)], cwd=ROOT, check=True)

    def gen_fm6() -> None:
        dst = ROOT / "build/gen/felucca_fm6.h"
        src = ROOT / "tools/gen_fm6_patches.py"
        if not dst.is_file() or src.stat().st_mtime_ns > dst.stat().st_mtime_ns:
            subprocess.run([sys.executable, str(src), str(dst)], cwd=ROOT, check=True)

    def gen_old_fwsc() -> None:
        old_app = OUT / "old_app.bin"
        old_fwsc = OUT / "old.fwsc"
        inputs = [ROOT / "build/felucca.bin", ROOT / "build/loader/ota.bin", ROOT / "tools/fm1pkg_make.py"]
        if old_fwsc.is_file() and old_fwsc.stat().st_mtime_ns >= newest_mtime(inputs):
            return
        with open(ROOT / "build/felucca.bin", "rb") as f:
            head = f.read(200000)
        old_app.write_bytes(head)
        subprocess.run(
            [sys.executable, "tools/fm1pkg_make.py", str(old_app), "build/loader/ota.bin", str(old_fwsc)],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            check=True,
        )

    def gen_edfz_samples() -> None:
        src = ROOT / "build/gen/felucca_samples.h"
        dst = OUT / "edfz/gen/felucca_samples.h"
        if not src.is_file():
            return
        raw = src.read_text(encoding="utf-8", errors="replace")
        patched = re.sub(
            r"^static const uint8_t SMP_DATA\[",
            "static const uint8_t SMP_DATA_ARR[",
            raw,
            flags=re.MULTILINE,
        )
        content = (
            "#define SMP_DATA (smp_data_v)\n"
            + patched
            + "\nstatic const uint8_t *volatile smp_data_v = SMP_DATA_ARR;\n"
        ).encode("utf-8")
        write_if_changed(dst, content)

    def gen_pwa_site() -> None:
        site_dir = OUT / "pwa-site"
        stamp = site_dir / ".stamp"
        inputs = [ROOT / "build/felucca.fwsc", ROOT / "web/make_site.py"] + sorted((ROOT / "web").glob("*"))
        inputs = [p for p in inputs if p.is_file()]
        if stamp.is_file() and stamp.stat().st_mtime_ns >= newest_mtime(inputs):
            return
        if site_dir.exists():
            shutil.rmtree(site_dir)
        subprocess.run(
            [sys.executable, "web/make_site.py", "build/felucca.fwsc", "2.7", str(site_dir)],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            check=True,
        )
        stamp.write_text("ok\n", encoding="utf-8")

    tasks = [gen_tables, gen_fm6, gen_old_fwsc, gen_edfz_samples]
    if have_node:
        tasks.append(gen_pwa_site)

    with ThreadPoolExecutor(max_workers=len(tasks)) as ex:
        futs = [ex.submit(fn) for fn in tasks]
        for fut in futs:
            fut.result()


# ---------------------------------------------------------------------------
# Stage 2: Incremental parallel C compilation
# ---------------------------------------------------------------------------

@dataclass
class BuildTarget:
    name: str
    out: Path
    src: str
    cmd: list[str]
    optional: bool = False


def compile_target(t: BuildTarget) -> tuple[str, bool, bool, str]:
    """Returns (name, compiled, ok, error_output)."""
    dep_path = DEPS_DIR / f"{t.name}.d"
    cmd_path = DEPS_DIR / f"{t.name}.cmd"
    t.out.parent.mkdir(parents=True, exist_ok=True)
    full_cmd = t.cmd + ["-MMD", "-MF", str(dep_path), "-o", str(t.out), t.src]
    # Keep linker flags like -lm at the end
    libs = [a for a in t.cmd if a.startswith("-l")]
    base = [a for a in t.cmd if not a.startswith("-l")]
    full_cmd = base + ["-MMD", "-MF", str(dep_path), "-o", str(t.out), t.src] + libs
    cmd_sig = hashlib.sha256("\0".join(full_cmd).encode()).hexdigest()

    if is_binary_fresh(t.out, dep_path, cmd_path, cmd_sig):
        return (t.name, False, True, "")

    r = subprocess.run(full_cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode == 0:
        cmd_path.write_text(cmd_sig, encoding="utf-8")
        return (t.name, True, True, "")
    return (t.name, True, False, r.stdout)


# ---------------------------------------------------------------------------
# Stage 3: Slot-aware parallel test execution
# ---------------------------------------------------------------------------

@dataclass
class TestJob:
    label: str
    fn: Callable[[], tuple[bool, str]]
    slots: int = 1
    weight: float = 1.0
    spin_exclusive: bool = False
    needs: list[str] = field(default_factory=list)


def run_cmd_job(
    cmd: list[str],
    env_extra: Optional[dict[str, str]] = None,
    unset_env: tuple[str, ...] = (),
    check_output: Optional[Callable[[int, str], tuple[bool, str]]] = None,
) -> Callable[[], tuple[bool, str]]:
    def _run() -> tuple[bool, str]:
        env = os.environ.copy()
        for k in unset_env:
            env.pop(k, None)
        if env_extra:
            env.update(env_extra)
        r = subprocess.run(cmd, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        if check_output is not None:
            return check_output(r.returncode, r.stdout)
        return (r.returncode == 0, r.stdout)

    return _run


def run_slot_pool(jobs: list[TestJob], max_slots: int) -> tuple[int, list[tuple[str, bool, float, str]]]:
    """Run TestJobs respecting per-job core slot reservations and spin-exclusivity, ordered LPT."""
    pending = sorted(jobs, key=lambda j: (-int(j.spin_exclusive), -j.weight, -j.slots))
    lock = threading.Lock()
    cond = threading.Condition(lock)
    used_slots = 0
    spin_active = False
    results: list[tuple[str, bool, float, str]] = []
    failures = 0

    def worker(job: TestJob) -> None:
        nonlocal used_slots, spin_active, failures
        t0 = time.monotonic()
        try:
            ok, out = job.fn()
        except Exception as exc:
            ok, out = False, f"runner exception: {exc}\n"
        dt = time.monotonic() - t0
        with cond:
            used_slots -= min(job.slots, max_slots)
            if job.spin_exclusive:
                spin_active = False
            results.append((job.label, ok, dt, out))
            if not ok:
                failures += 1
            cond.notify_all()

    threads: list[threading.Thread] = []
    with cond:
        while pending:
            launched = False
            for i, job in enumerate(pending):
                need = min(job.slots, max_slots)
                if job.spin_exclusive and spin_active:
                    continue
                if used_slots + need <= max_slots or used_slots == 0:
                    pending.pop(i)
                    used_slots += need
                    if job.spin_exclusive:
                        spin_active = True
                    th = threading.Thread(target=worker, args=(job,), daemon=True)
                    th.start()
                    threads.append(th)
                    launched = True
                    break
            if not launched:
                cond.wait()
        while used_slots > 0:
            cond.wait()

    for th in threads:
        th.join()

    return failures, results


# ---------------------------------------------------------------------------
# Main orchestration
# ---------------------------------------------------------------------------

def main() -> int:
    t_total = time.monotonic()
    os.chdir(ROOT)

    if not (ROOT / "build/felucca.fwsc").is_file():
        print("run ./build.sh first")
        return 1

    os.environ.setdefault("AC79_SDK", str(Path.home() / "fw-AC79_AIoT_SDK"))

    ncpu = os.cpu_count() or 4
    max_jobs = int(os.environ.get("TEST_JOBS", str(ncpu)))
    if max_jobs < 1:
        max_jobs = 1

    # FELUCCA_CANON=1 tests the Canon build (`mise run test:canon-all`, after a FELUCCA_CANON=1 build: build/gen has
    # the Canon font); unset or 0 compiles every host test as upstream SLOOP (CANON-GAP.md), as tests/run_tests.sh does
    is_canon = os.environ.get("FELUCCA_CANON") == "1"
    canon = ["-DFELUCCA_CANON=1"] if is_canon else []
    cc_env = shlex.split(os.environ.get("CC", "cc")) + canon
    cc_ub = shlex.split(os.environ.get("CC_UB", "cc")) + canon
    div0_flags = ["-fsanitize=integer-divide-by-zero", "-fno-sanitize-recover=integer-divide-by-zero"]
    cc_base = cc_env + ["-O1", "-Wall", "-Wno-unused-function"]
    cc_opt = cc_env + ["-O2", "-w", "-Ibuild/gen", "-Ifirmware/src"]
    cc_opt_hal = cc_opt + ["-Ifirmware/hal"]
    cc_opt_div0 = cc_opt + div0_flags
    cc_opt_hal_div0 = cc_opt_hal + div0_flags
    tsan_base = cc_ub + ["-O2", "-g", "-w", "-fsanitize=thread"]
    asan_base = cc_ub + [
        "-O2", "-g", "-w",
        "-fsanitize=address,undefined",
        "-fno-sanitize=shift-base,signed-integer-overflow",
        "-fno-sanitize-recover=all",
    ]
    edfz_asan = cc_env + [
        "-O2", "-g", "-w",
        "-fsanitize=address,undefined",
        "-fno-sanitize=shift-base,signed-integer-overflow",
        "-fno-sanitize-recover=all",
        f"-I{OUT / 'edfz/gen'}", "-Ibuild/gen", "-Ifirmware/src", "-Ifirmware/hal",
    ]

    have_node = shutil.which("node") is not None
    have_valgrind = shutil.which("valgrind") is not None
    have_preview = (ROOT / "build/preview/sloop-preview.wasm").is_file()
    preview_cc = os.environ.get("CC") or shutil.which("clang") or "cc"

    # Parse HALF_FRAMES from firmware/src/core.h
    core_h = (ROOT / "firmware/src/core.h").read_text(encoding="utf-8", errors="replace")
    m_half = re.search(r"^#define HALF_FRAMES\s+(\d+)", core_h, re.MULTILINE)
    if not m_half:
        print("failed to parse HALF_FRAMES from firmware/src/core.h")
        return 1
    half_frames = m_half.group(1)

    # ---- Stage 1: Generate ----
    t_gen0 = time.monotonic()
    generate_inputs(have_node)
    t_gen = time.monotonic() - t_gen0

    # Ensure isolated output directories exist
    for d in [
        OUT / "knob_walk",
        OUT / "ui_pages",
        OUT / "ub",
        ROOT / "build/tracks_demo",
        ROOT / "build/slicer_demo",
        ROOT / "build/fm6_demo",
    ]:
        d.mkdir(parents=True, exist_ok=True)

    # ---- Stage 2: Incremental Parallel Compile ----
    t_cmp0 = time.monotonic()
    targets: list[BuildTarget] = [
        BuildTarget("storage_test", OUT / "storage_test", "tests/storage_test.c", cc_base),
        BuildTarget("recovery_test", OUT / "recovery_test", "tests/recovery_test.c", cc_base),
        BuildTarget("arranger_test", OUT / "arranger_test", "tests/arranger_test.c", cc_base),
        BuildTarget("song_audio_test", OUT / "song_audio_test", "tests/song_audio_test.c", cc_opt + ["-lm"]),
        BuildTarget("song_ui_test", OUT / "song_ui_test", "tests/song_ui_test.c", cc_opt + ["-lm"]),
        BuildTarget("song_arm_test", OUT / "song_arm_test", "tests/song_arm_test.c", cc_opt + ["-lm"]),
        BuildTarget("studio_drums_test", OUT / "studio_drums_test", "tests/studio_drums_test.c", cc_opt + ["-lm"]),
        BuildTarget("seq2_test", OUT / "seq2_test", "tests/seq2_test.c", cc_opt_div0 + ["-lm"]),
        BuildTarget("hold_rec_test", OUT / "hold_rec_test", "tests/hold_rec_test.c", cc_opt + ["-lm"]),
        BuildTarget("len_test", OUT / "len_test", "tests/len_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("drum_steal_test", OUT / "drum_steal_test", "tests/drum_steal_test.c", cc_opt + ["-lm"]),
        BuildTarget("chop_attack_test", OUT / "chop_attack_test", "tests/chop_attack_test.c", cc_opt + ["-lm"]),
        BuildTarget("fade_noise_test", OUT / "fade_noise_test", "tests/fade_noise_test.c", cc_opt + ["-lm"]),
        BuildTarget("knob_walk_test", OUT / "knob_walk_test", "tests/knob_walk_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("drumkit_test", OUT / "drumkit_test", "tests/drumkit_test.c", cc_opt + ["-lm"]),
        BuildTarget("userkit_test", OUT / "userkit_test", "tests/userkit_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("dsyn_test", OUT / "dsyn_test", "tests/dsyn_test.c", cc_opt + ["-lm"]),
        BuildTarget("font_test", OUT / "font_test", "tests/font_test.c", cc_opt),
        BuildTarget("punch_test", OUT / "punch_test", "tests/punch_test.c", cc_opt + ["-lm"]),
        BuildTarget("fx251_test", OUT / "fx251_test", "tests/fx251_test.c", cc_opt + ["-lm"]),
        BuildTarget("ui_pages_test", OUT / "ui_pages_test", "tests/ui_pages_test.c", cc_opt_hal_div0 + ["-lm"]),
        BuildTarget("cpu1_test", OUT / "cpu1_test", "tests/cpu1_test.c", cc_base + ["-w", "-Ifirmware/src"]),
        BuildTarget("cpu1_tsan", OUT / "cpu1_tsan", "tests/cpu1_test.c", tsan_base + ["-Ifirmware/src"], optional=True),
        BuildTarget("soak_test", OUT / "soak_test", "tests/soak_test.c", cc_opt_div0 + ["-lm"]),
        BuildTarget("stress_test", OUT / "stress_test", "tests/stress_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget(
            "stress_asan", OUT / "stress_asan", "tests/stress_test.c",
            asan_base + ["-Ibuild/gen", "-Ifirmware/src", "-Ifirmware/hal", "-lm"], optional=True,
        ),
        BuildTarget("upreset_test", OUT / "upreset_test", "tests/upreset_test.c", cc_base),
        BuildTarget("midi_uart_test", OUT / "midi_uart_test", "tests/midi_uart_test.c", cc_base),
        BuildTarget("encoder_test", OUT / "encoder_test", "tests/encoder_test.c", cc_base + ["-Ifirmware/hal"]),
        BuildTarget("uac_test", OUT / "uac_test", "tests/uac_test.c", cc_base + ["-DT_CDC=1", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("uac_test_nocdc", OUT / "uac_test_nocdc", "tests/uac_test.c", cc_base + ["-DT_CDC=0", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("uac_test_seroff", OUT / "uac_test_seroff", "tests/uac_test.c", cc_base + ["-DT_CDC=2", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("uac_test_441", OUT / "uac_test_441", "tests/uac_test.c", cc_base + ["-DT_CDC=2", "-DT_RATE=1", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("uac_test_48", OUT / "uac_test_48", "tests/uac_test.c", cc_base + ["-DT_CDC=1", "-DT_RATE=2", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("uac_test_no48", OUT / "uac_test_no48", "tests/uac_test.c", cc_base + ["-w", "-DT_CDC=0", "-DFELUCCA_UAC_48K=0", f"-DHALF_FRAMES={half_frames}", "-lm"]),
        BuildTarget("ota_test", OUT / "ota_test", "tests/ota_test.c", cc_base),
        BuildTarget("ldr_test", OUT / "ldr_test", "tests/ldr_test.c", cc_base),
        BuildTarget("hostsim", OUT / "hostsim", "tests/hostsim.c", cc_opt + ["-lm"]),
        BuildTarget("scale_test", OUT / "scale_test", "tests/scale_test.c", cc_opt + ["-lm"]),
        BuildTarget("canon_m2_1k_test", OUT / "canon_m2_1k_test", "tests/canon_m2_1k_test.c", cc_env + ["-O2", "-w", "-Ifirmware/src"]),
        BuildTarget("project_test", OUT / "project_test", "tests/project_test.c", cc_base + div0_flags + ["-w", "-Ibuild/gen", "-Ifirmware/src", "-lm"]),
        BuildTarget("slicer_test", OUT / "slicer_test", "tests/slicer_test.c", cc_opt + ["-lm"]),
        BuildTarget("fm6_test", OUT / "fm6_test", "tests/fm6_test.c", cc_opt + ["-lm"]),
        BuildTarget("noise_clock_test", OUT / "noise_clock_test", "tests/noise_clock_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("sample_pitch_test", OUT / "sample_pitch_test", "tests/sample_pitch_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("grain_release_test", OUT / "grain_release_test", "tests/grain_release_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("phys_tune_test", OUT / "phys_tune_test", "tests/phys_tune_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("unison_level_test", OUT / "unison_level_test", "tests/unison_level_test.c", cc_opt_hal + ["-lm"]),
        BuildTarget("editor_fuzz", OUT / "edfz/editor_fuzz", "tests/editor_fuzz.c", edfz_asan + ["-lm"]),
        BuildTarget("editor_repro", OUT / "edfz/editor_repro", "tests/editor_repro.c", edfz_asan + ["-lm"]),
        BuildTarget("boot_sound_test", OUT / "edfz/boot_sound_test", "tests/boot_sound_test.c", edfz_asan + ["-lm"]),
        BuildTarget("regress", OUT / "regress", "tests/regress.c", cc_opt + ["-lm"]),
        BuildTarget("mix_split_test", OUT / "mix_split_test", "tests/mix_split_test.c", cc_opt + ["-lm"]),
        BuildTarget(
            "mix_split_tsan", OUT / "mix_split_tsan", "tests/mix_split_test.c",
            tsan_base + ["-Ibuild/gen", "-Ifirmware/src", "-lm"], optional=True,
        ),
    ]
    if is_canon:                                        # the Canon fork's own tests (FELUCCA_CANON=1 only)
        targets += [
            BuildTarget("canon_test", OUT / "canon_test", "tests/canon_test.c", cc_opt + ["-lm"]),
            BuildTarget("canon_gap_test", OUT / "edfz/canon_gap_test", "tests/canon_gap_test.c", edfz_asan + ["-lm"]),
        ]
    if have_preview:
        targets.append(
            BuildTarget(
                "preview_native",
                OUT / "preview_native",
                "tests/preview_native.c",
                shlex.split(preview_cc) + ["-O2", "-fwrapv", "-fno-strict-aliasing", "-w", "-Ibuild/gen", "-Ifirmware/src"],
            )
        )

    built_ok: dict[str, bool] = {}
    compile_failures: list[tuple[str, str]] = []
    rebuilt_count = 0

    with ThreadPoolExecutor(max_workers=max_jobs) as ex:
        fut_map = {ex.submit(compile_target, t): t for t in targets}
        for fut in as_completed(fut_map):
            t = fut_map[fut]
            name, compiled, ok, err = fut.result()
            if compiled:
                rebuilt_count += 1
            built_ok[name] = ok
            if not ok and not t.optional:
                compile_failures.append((name, err))
    t_cmp = time.monotonic() - t_cmp0

    # ---- Stage 3: Build explicit test job graph ----
    jobs: list[TestJob] = []

    def add_bin(
        label: str,
        target: str,
        args: list[str] = [],
        weight: float = 1.0,
        slots: int = 1,
        spin_exclusive: bool = False,
        env_extra: Optional[dict[str, str]] = None,
        unset_env: tuple[str, ...] = (),
        check_output: Optional[Callable[[int, str], tuple[bool, str]]] = None,
    ) -> None:
        if not built_ok.get(target, False):
            return
        bin_path = next(t.out for t in targets if t.name == target)
        jobs.append(
            TestJob(
                label=label,
                fn=run_cmd_job([str(bin_path)] + args, env_extra=env_extra, unset_env=unset_env, check_output=check_output),
                slots=slots,
                weight=weight,
                spin_exclusive=spin_exclusive,
            )
        )

    soak_min = os.environ.get("SOAK_MIN", "10")
    stress_frames = os.environ.get("STRESS_FRAMES", "40000")
    stress_asan_frames = os.environ.get("STRESS_ASAN_FRAMES", "15000")
    edfz_n = int(os.environ.get("EDFZ_N", "2000"))

    add_bin("flash storage (A/B, torn writes)", "storage_test", weight=0.2)
    add_bin("application USB recovery and boot-loop guard", "recovery_test", weight=0.2)
    add_bin("song order, timing, repeats and missing scenes", "arranger_test", weight=0.2)
    add_bin("song: four simultaneous tracks, scene transition and stop", "song_audio_test", [str(OUT / "song-demo.wav")], weight=0.4)
    add_bin("song screen: commands, load (OCT+ twice), display bounds", "song_ui_test", [str(OUT / "song-screen.ppm")], weight=0.3)
    add_bin("song screen: a confirmation left unconfirmed asks again weeks later (no load / replace on one press)", "song_arm_test", weight=0.3)
    add_bin("drum lanes, kit audio, metronome, record arm, free take", "studio_drums_test", [str(OUT / "drum-styles.wav")], weight=0.5)
    add_bin("sequencer 2.0: no drift, ratchets, roll, erase / undo, ghost / hard, chords, mute / solo, nudge, locks", "seq2_test", weight=1.9)
    add_bin("2.8.3: a note held under others (live, recorded, overdubbed), MIDI in overflow", "hold_rec_test", weight=0.5)
    add_bin("2.8.3: SEQ > NOTES, LEN under later notes, MONO / STEP FULL, shorter, delete", "len_test", weight=0.5)
    add_bin("2.8.3: drum voices on a busy beat, every kit: no kick cut by another sound", "drum_steal_test", weight=1.4)
    add_bin("2.8.3: a sample played again starts from silence with its ATK (POLY same note, MONO, LEGATO, UNISON), no click", "chop_attack_test", weight=0.5)
    add_bin("SLOOP Pro #4: a note fading out keeps 16-bit resolution (DAC, MASTER 2048, USB FULL, 808 SLIDE): no 16 LSB floor", "fade_noise_test", weight=0.6)
    add_bin("every page, HOME, REC READY: a knob turned alone changes one value (sloop-pro #6: REC READY K3 not K2 too)", "knob_walk_test", [str(OUT / "knob_walk")], weight=0.8)
    add_bin("synthesised drum kits: every kit x sound bounded, audible, finite, levels, cost", "drumkit_test", [str(OUT / "drum-kits.wav"), str(OUT / "drum-kits.txt")], weight=0.5)
    add_bin("user drum kits (KIT USR1..USR3): a user slot's sounds on the drum lanes", "userkit_test", weight=0.4)
    add_bin("SYN1..SYN4 drum kits and the editor's DRUM SYNTH commands (v10)", "dsyn_test", weight=0.4)
    add_bin("the screen font at 1 bit a pixel: every glyph, the same pixels as 2.5", "font_test", weight=0.2)
    add_bin("punch-in FX: 27 effects (11 on the black keys), bounded, dry after release, FX-held keys", "punch_test", [str(OUT / "punch-fx.wav")], weight=0.5)
    add_bin("after Felucca 1.4 / 1.5: INSERT, filter TYPE, ENV SYNC, LFO 2, drum mutes, MIDI LEARN", "fx251_test", weight=0.5)
    add_bin("live UI: pages, layers (punch, steps, erase, roll, key, mix), holds, drums, REC, fuzz (UBSan div0)", "ui_pages_test", [str(OUT / "ui_pages")], weight=1.5)

    # Second core host double
    add_bin("second core, host double: inline, deferred to the wait (CORES=1)", "cpu1_test", env_extra={"CORES": "1"}, weight=0.1)
    add_bin("second core, host double: a thread (CORES=2)", "cpu1_test", env_extra={"CORES": "2"}, slots=2, weight=0.2)
    add_bin("second core, host double: a thread with random delays (CORES=2 CHAOS=7)", "cpu1_test", env_extra={"CORES": "2", "CHAOS": "7"}, slots=2, weight=0.4)
    add_bin("second core, host double: a lost job, the hold and the fallback (CPU1_TIMEOUT_AT=777)", "cpu1_test", env_extra={"CORES": "2", "CPU1_TIMEOUT_AT": "777"}, slots=2, weight=0.1)
    if built_ok.get("cpu1_tsan"):
        add_bin("second core, host double under ThreadSanitizer (CORES=2 CHAOS=3)", "cpu1_tsan", env_extra={"CORES": "2", "CHAOS": "3"}, slots=2, weight=2.2)

    add_bin(f"soak: {soak_min} minutes of random live use (bounded, no hanging voices, idle after stop)", "soak_test", [soak_min], weight=1.6)
    add_bin("stress (2.4): FONT_L = FONT_S at 2x, hard random use of every 2.4 addition, clean stop", "stress_test", [stress_frames], weight=3.8)
    if built_ok.get("stress_asan"):
        add_bin("stress under ASan + UBSan (no access out of bounds)", "stress_asan", [stress_asan_frames, "7"], weight=2.5)

    add_bin("user presets (UP_PUT parser, bank round trip, versions)", "upreset_test", weight=0.1)
    add_bin("TRS MIDI parser", "midi_uart_test", weight=0.1)
    add_bin("knobs: one click = one step (slow, fast, pauses, bounce)", "encoder_test", weight=0.1)

    # UAC tests + descriptor comparisons + preprocessor check
    add_bin("USB audio input: descriptors (with CDC), ring and packets", "uac_test", weight=0.1)
    add_bin("USB audio input: descriptors (without CDC), ring and packets", "uac_test_nocdc", weight=0.1)
    add_bin("USB audio input: descriptors (CDC built in, menu USB SERIAL OFF), ring and packets", "uac_test_seroff", weight=0.1)
    if built_ok.get("uac_test_seroff") and built_ok.get("uac_test_nocdc"):
        def cmp_uac_seroff() -> tuple[bool, str]:
            e = {**os.environ, "UAC_DUMP": "1"}
            a = subprocess.run([str(OUT / "uac_test_seroff")], env=e, stdout=subprocess.PIPE, text=True, check=False)
            b = subprocess.run([str(OUT / "uac_test_nocdc")], env=e, stdout=subprocess.PIPE, text=True, check=False)
            la = "\n".join(a.stdout.splitlines()[-2:])
            lb = "\n".join(b.stdout.splitlines()[-2:])
            ok = a.returncode == 0 and b.returncode == 0 and la == lb
            return ok, ("same\n" if ok else f"diff:\n{la}\nvs\n{lb}\n")
        jobs.append(TestJob("USB SERIAL OFF: the descriptors of a build without CDC, byte for byte", cmp_uac_seroff, weight=0.1))

    add_bin("USB audio input, menu USB RATE 44.1 (2.7): descriptors, ring and packets", "uac_test_441", weight=0.1)
    add_bin("USB audio input, menu USB RATE 48 (2.7): descriptors, ring and packets", "uac_test_48", weight=0.1)
    if built_ok.get("uac_test_441") and built_ok.get("uac_test_no48"):
        def cmp_uac_441() -> tuple[bool, str]:
            e = {**os.environ, "UAC_DUMP": "1"}
            a = subprocess.run([str(OUT / "uac_test_441")], env=e, stdout=subprocess.PIPE, text=True, check=False)
            b = subprocess.run([str(OUT / "uac_test_no48")], env=e, stdout=subprocess.PIPE, text=True, check=False)
            la = "\n".join(a.stdout.splitlines()[-2:])
            lb = "\n".join(b.stdout.splitlines()[-2:])
            ok = a.returncode == 0 and b.returncode == 0 and la == lb
            return ok, ("same\n" if ok else f"diff:\n{la}\nvs\n{lb}\n")
        jobs.append(TestJob("USB RATE 44.1: the descriptors of a build without 48 kHz (SLOOP 2.4), byte for byte", cmp_uac_441, weight=0.1))

    def check_uac_in_app() -> tuple[bool, str]:
        r = subprocess.run(
            [cc_env[0], "-E", "-Ibuild/gen", "-Ifirmware/hal", "-Ifirmware/src", "firmware/src/felucca.c"],
            cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )
        ok = "uac_service" in r.stdout
        return ok, "" if ok else "uac_service not found in preprocessed felucca.c\n"
    jobs.append(TestJob("USB audio input: built into the firmware (FELUCCA_UAC set before usb.c)", check_uac_in_app, weight=0.2))

    def check_canon_off() -> tuple[bool, str]:          # CANON-GAP.md: FELUCCA_CANON=0 is upstream SLOOP
        r = subprocess.run(
            [cc_env[0], "-E", "-P", "-DFELUCCA_CANON=0", "-Ibuild/gen", "-Ifirmware/hal", "-Ifirmware/src",
             "firmware/src/felucca.c"],
            cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )
        hits = sorted(set(re.findall(r"\b(?:canon_\w+|cn_\w+|ct_\w+|ch_last_\w+|cgap_\w+)", r.stdout)))
        ok = r.returncode == 0 and not hits
        return ok, "" if ok else f"rc {r.returncode}; Canon names in the FELUCCA_CANON=0 firmware: {hits[:12]}\n"
    jobs.append(TestJob("Canon off (FELUCCA_CANON=0): no Canon code in the preprocessed firmware", check_canon_off, weight=0.2))

    def check_emu_power_on() -> tuple[bool, str]:       # firmware/host/emu.c keeps a copy of main.c felucca_init
        def fn(path: str) -> str:
            t = (ROOT / path).read_text(encoding="utf-8")
            i = t.index("UI_SMALL static void felucca_init(void)")
            return t[i:t.index("\n}\n", i)]
        ok = fn("firmware/src/main.c") == fn("firmware/host/emu.c")
        return ok, "" if ok else "firmware/host/emu.c felucca_init differs from firmware/src/main.c: copy it again\n"
    jobs.append(TestJob("browser FM-1 powers on as main.c (emu.c felucca_init == main.c)", check_emu_power_on, weight=0.1))

    add_bin("M-UPGRADE entry", "ota_test", ["build/felucca.fwsc"], weight=0.1)
    add_bin("update loader: other app -> this build", "ldr_test", [str(OUT / "old.fwsc"), "build/felucca.fwsc"], weight=0.2)

    add_bin("scales: white-key mapping and note lifecycle", "scale_test", weight=0.2)
    if is_canon:
        add_bin("canon: CANON / CANON TOP chord modes, Canon's chord theory (names, numerals: every quality, major and minor keys)", "canon_test", weight=0.2)
    add_bin("canon m2 1k: a next-chord model under 1 KB (C decoder vs Canon vectors)", "canon_m2_1k_test", weight=0.2)
    add_bin("DSP render (ANALOG preset 0)", "hostsim", ["0", "0", "1", str(OUT / "render.wav")], weight=0.2)
    add_bin(
        "TRACKS: 4-track pattern, live recording (lengths, swing), voice budget, engine switch, cost",
        "hostsim", ["0", "0", "1", str(OUT / "tracks.wav")],
        env_extra={"TRACKS": "build/tracks_demo"}, weight=2.0,
    )
    add_bin("project formats (FUN4 / FUN3 / FUN2 / FUN1 -> FUN5), capture / apply, autosave", "project_test", weight=0.3)
    add_bin("SLICER: no clicks, timing, sync with the sequencer, STUT, cost, demos", "slicer_test", ["build/slicer_demo"], weight=0.5)
    add_bin("FM6: algorithms, envelopes, retrigger, DC, clipping, macros, patch formats, voices, the bank, demos", "fm6_test", ["build/fm6_demo"], weight=1.3)
    add_bin("NOISE LFSR: the clock follows the keys past the sample rate (NZ ARCADE, clipper-fm1 #10)", "noise_clock_test", weight=0.3)
    add_bin("SAMPLE, GRAIN: the pitch follows the keys to the top of the keyboard (up to the decode bound)", "sample_pitch_test", weight=1.5)
    add_bin("GRAIN: a note played in the release of the one before is not starved of grains", "grain_release_test", weight=0.4)
    add_bin("PHYS: every pitched preset in tune (+-5 cents; a curved bridge +-20), notes 28..100", "phys_tune_test", weight=1.7)
    add_bin("UNISON: every engine spreads its voices' phases (no stack of voices in phase over POLY)", "unison_level_test", weight=1.5)

    # Editor fuzz + repros + boot_sound (run directly in global pool)
    if built_ok.get("editor_fuzz"):
        for mode, count, desc, w in [
            ("0", str(edfz_n * 10), "single frames", 0.4),
            ("1", str(edfz_n), "sequences", 0.5),
            ("2", str(edfz_n), "USB-MIDI + TRS", 0.5),
            ("3", str(max(1, edfz_n // 20)), "damaged flash boots", 2.4),
            ("4", "1", "all commands", 0.3),
            ("5", str(edfz_n), "MIDI in held-note check", 0.5),
            ("6", str(max(1, edfz_n // 100)), "backup/autosave round trips", 0.4),
        ]:
            add_bin(f"editor fuzz mode {mode} ({desc})", "editor_fuzz", [mode, count, "1"], weight=w)
    if built_ok.get("editor_repro"):
        for r in ("1", "2", "3"):
            add_bin(f"editor reproducer {r}", "editor_repro", [r], weight=0.2)
    if built_ok.get("boot_sound_test"):
        add_bin("power-on after install (boot_sound_test)", "boot_sound_test", weight=0.3)
    if built_ok.get("canon_gap_test"):
        add_bin("Canon gap: boot check, upload commands, flash range (canon_gap_test)", "canon_gap_test", weight=0.2)

    # Regression suite (CPU_VALGRIND=1 scoped ONLY to this job, never leaked!)
    regress_env: dict[str, str] = {"JOBS": str(min(2, max_jobs))}
    if not os.environ.get("SKIP_CPU_VALGRIND") and have_valgrind:
        regress_env["CPU_VALGRIND"] = "1"
    add_bin(
        "regression: golden renders, health, voices, CPU budget",
        "regress", ["tests/golden.txt", "tests/cpu_baseline.txt"],
        env_extra=regress_env, slots=min(2, max_jobs), weight=2.0,
    )

    jobs.append(
        TestJob(
            "regression: target cost of the render loops",
            run_cmd_job([sys.executable, "tests/target_budget.py", "build/felucca.dis", "tests/target_budget.txt"]),
            weight=0.2,
        )
    )

    # Dual-core render split modes (scheduled directly in global slot pool: zero nested oversubscription!)
    golden_re = re.compile(
        r"golden renders \(0 changed, 0 gone\), 0 health failures, 0 voice / routing checks failed, "
        r"[0-9]+ CPU entries over budget \([0-9]+ notes\), 0 crashes"
    )

    def check_golden_mode(name: str) -> Callable[[int, str], tuple[bool, str]]:
        def _chk(_rc: int, out: str) -> tuple[bool, str]:
            if golden_re.search(out):
                return True, f"   golden renders, {name}: same hashes\n"
            bad = [l for l in out.splitlines() if re.search(r"CHANGED|GONE|CRASH|HEALTH|FAIL|regress: [0-9]+ golden", l)][:20]
            return False, f"   golden renders, {name}: FAIL\n" + "\n".join(bad) + "\n"
        return _chk

    def check_split_mode(name: str) -> Callable[[int, str], tuple[bool, str]]:
        def _chk(rc: int, out: str) -> tuple[bool, str]:
            lines = out.splitlines()
            if rc == 0 and lines:
                tail = lines[-1].split(": ", 1)[-1]
                return True, f"   every split of the units, {name}: {tail}\n"
            bad = [l for l in lines if not l.endswith(" same")][:20]
            return False, f"   every split of the units, {name}: FAIL\n" + "\n".join(bad) + "\n"
        return _chk

    g_slots_1 = 2
    g_slots_2 = min(3, max_jobs)  # JOBS=2 x 2 threads; spin_exclusive keeps all CORES=2 spin-yield jobs from colliding across P/E clusters
    # Note: CORES=1 (inline, deferred to wait) is already verified by the default regress job above.
    for name, env_m, slots, weight, spin_ex in [
        ("CORES=2 (a thread)", {"CORES": "2", "JOBS": "2"}, g_slots_2, 1.5, True),
        ("CORES=2 CHAOS=7 (a slow, erratic thread)", {"CORES": "2", "CHAOS": "7", "JOBS": "2"}, g_slots_2, 1.6, True),
        ("CORES=2 CPU1_TIMEOUT_AT=300 (a lost job: the fallback, then one core)", {"CORES": "2", "CPU1_TIMEOUT_AT": "300", "JOBS": "2"}, g_slots_2, 1.2, True),
        ("CPU1_UNITS=0 (no split)", {"CORES": "1", "CPU1_UNITS": "0", "JOBS": "2"}, g_slots_1, 1.5, False),
        ("CORES=2 CPU1_UNITS=15 (every unit that may go, goes)", {"CORES": "2", "CPU1_UNITS": "15", "JOBS": "2"}, g_slots_2, 1.5, True),
    ]:
        add_bin(
            f"render split golden: {name}",
            "regress", ["tests/golden.txt", "tests/cpu_baseline.txt"],
            env_extra={"SPLIT_ONLY": "1", **env_m},
            unset_env=("CPU_VALGRIND",),
            slots=slots,
            weight=weight,
            spin_exclusive=spin_ex,
            check_output=check_golden_mode(name),
        )

    for name, env_m, slots, weight, spin_ex in [
        ("CORES=1", {"CORES": "1", "JOBS": "2"}, 1, 0.4, False),
        ("CORES=2", {"CORES": "2", "JOBS": "2"}, 2, 0.6, True),
        ("CORES=2 CHAOS=7", {"CORES": "2", "CHAOS": "7", "JOBS": "2"}, 2, 0.7, True),
        ("CORES=2 CPU1_TIMEOUT_AT=700", {"CORES": "2", "CPU1_TIMEOUT_AT": "700", "JOBS": "2"}, 2, 0.5, True),
    ]:
        add_bin(
            f"render split units: {name}",
            "mix_split_test", [],
            env_extra=env_m,
            slots=slots,
            weight=weight,
            spin_exclusive=spin_ex,
            check_output=check_split_mode(name),
        )

    if built_ok.get("mix_split_tsan"):
        def check_tsan(rc: int, out: str) -> tuple[bool, str]:
            lines = out.splitlines()
            if rc == 0 and lines:
                tail = lines[-1].split(": ", 1)[-1]
                return True, f"   under ThreadSanitizer (CORES=2 CHAOS=3, the splits 0, 15, -1): {tail}, no race\n"
            return False, "   under ThreadSanitizer: FAIL\n" + "\n".join(lines[:40]) + "\n"

        add_bin(
            "render split under ThreadSanitizer (CORES=2 CHAOS=3)",
            "mix_split_tsan", ["QUICK"],
            env_extra={"CORES": "2", "CHAOS": "3", "TSAN_OPTIONS": "halt_on_error=1", "JOBS": str(min(3, max_jobs))},
            slots=min(3, max_jobs),
            weight=4.0,
            spin_exclusive=False,
            check_output=check_tsan,
        )

    jobs.append(TestJob("installer CLI (fm1_install.py) against a simulated FM-1", run_cmd_job([sys.executable, "tests/install_test.py"]), weight=1.3))
    jobs.append(TestJob("the offline editor (one file, nothing next to it); the offline site (sw.js, manifest)", run_cmd_job([sys.executable, "tests/site_test.py"]), weight=0.2))

    if have_node:
        jobs.append(TestJob("web pages: editor protocol, samples, packages, update protocol", run_cmd_job(["node", "web/test_web.mjs"]), weight=4.2))
        jobs.append(TestJob("Canon gap: the installer's upload step against a simulated FM-1", run_cmd_job(["node", "tests/canon_gap_web_test.mjs"]), weight=0.3))
        jobs.append(TestJob("the site without internet in Chromium (skipped without Playwright)", run_cmd_job(["node", "tests/pwa_test.mjs", str(OUT / "pwa-site")]), weight=0.5))

    if have_preview and built_ok.get("preview_native"):
        jobs.append(TestJob("the editor's audio preview: WASM == host, all 12 engines", run_cmd_job(["node", "tests/preview_test.mjs"]), weight=0.6))

    # ---- Execute all test jobs ----
    t_run0 = time.monotonic()
    test_failures, results = run_slot_pool(jobs, max_jobs)
    t_run = time.monotonic() - t_run0

    # ---- Print results cleanly (no interleaved output) ----
    if not built_ok.get("cpu1_tsan"):
        print("(cpu1 under TSan: this compiler has no ThreadSanitizer, skipped)")
    if not built_ok.get("stress_asan"):
        print("(stress under ASan: this compiler has no AddressSanitizer, skipped)")
    if not have_node:
        print("== skip web tests (no node)")

    for name, err in compile_failures:
        print(f"== COMPILE FAILED: {name}")
        if err:
            print(err.rstrip())

    verbose = bool(os.environ.get("VERBOSE"))
    failed_labels: list[str] = []
    for label, ok, dt, out in results:
        if not ok or verbose:
            status = "PASS" if ok else "FAIL"
            print(f"== {label} [{status} {dt:.2f}s]")
            if out.strip():
                print(out.rstrip())
        else:
            print(f"== {label} [ok {dt:.2f}s]")
        if not ok:
            failed_labels.append(label)

    total_s = time.monotonic() - t_total
    total_fail = len(compile_failures) + test_failures
    print(
        f"\nSummary: {len(results) - test_failures}/{len(results)} tests passed, "
        f"{len(compile_failures)} compile errors | "
        f"gen {t_gen:.2f}s + compile {t_cmp:.2f}s ({rebuilt_count}/{len(targets)} rebuilt) + run {t_run:.2f}s = {total_s:.2f}s total"
    )
    if total_fail == 0:
        print("ALL HOST TESTS PASSED")
        return 0
    print(f"HOST TESTS FAILED ({total_fail} failures)")
    return 1


if __name__ == "__main__":
    sys.exit(main())

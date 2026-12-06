#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Dylan Shade
"""Decode a FELUCCA CRASH screen (main.c fm1_fault) from a photo of it.

The screen shows, top to bottom: VEC, PC, EMU, DBG, RETS, SP, then "C1 n LATE n BAD n".
Type the hex lines in that order (the first two are enough):

  tools/fm1_crash.py VEC PC [EMU DBG RETS SP]
  tools/fm1_crash.py 1 0208f052 0 1000 0201a2c4 01c79e80

PC and RETS (the return address) are named from the build's own disassembly (build/felucca.dis, or --dis),
so decode with the build that was flashed. DBG is the guard register (hal/fm1_guard.h): bit 12 is the PC limit,
the fault behind the Canon gap crashes of 2026-12-05/06 (CANON-GAP.md "Hardware status").
"""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DBG_BITS = {           # hal/fm1_guard.h, fm1_irq.h
    4: "bus invalid (fetch / read of unmapped space)",
    5: "bus invalid (write of unmapped space, e.g. an XIP write)",
    10: "PC limit on the second core (core 1)",
    12: "PC limit: an instruction fetched outside the allowed code window",
    13: "write limit: a write into a stack guard band or the vector / mailbox area",
    **{b: "bus invalid (peripheral / DMA access)" for b in range(16, 22)},
}
LABEL = re.compile(r"^([A-Za-z_.$][\w.$]*):$")
INSN = re.compile(r"^\s*([0-9a-f]{6,8}):")


def symbols(dis):
    """function start address -> name, from objdump -d text (label line, then its first instruction)"""
    out, pending = [], None
    for ln in dis.splitlines():
        m = LABEL.match(ln)
        if m:
            pending = m.group(1)
            continue
        m = INSN.match(ln)
        if m and pending:
            out.append((int(m.group(1), 16), pending))
            pending = None
    out.sort()
    return out


def gap_range(dis):
    """the addresses objdump lists under "Disassembly of section .canon_gap:" (none: not a Canon build)"""
    lo = hi = None
    sect = ""
    for ln in dis.splitlines():
        if ln.startswith("Disassembly of section "):
            sect = ln[len("Disassembly of section "):].rstrip(":")
            continue
        m = INSN.match(ln)
        if m and sect == ".canon_gap":
            x = int(m.group(1), 16)
            lo, hi = (x if lo is None else min(lo, x)), (x if hi is None else max(hi, x))
    return (lo, hi + 8) if lo is not None else None


def region(a, gap):
    if gap and gap[0] <= a < gap[1]:
        return "the Canon gap (flash 0x93000+)"
    if 0x02000120 <= a < 0x02100000:
        return "the app (XIP flash)"
    if 0x01C00000 <= a < 0x01C08000:
        return "RAM code (.ram_text / .c1_text) or lowram"
    if 0x01C08000 <= a < 0x01C80000:
        return "RAM (data, pool, stacks): code should never run here"
    if a >= 0xFFC00000:
        return "the chip ROM"
    return "unmapped"


def name(a, table):
    best = None
    for start, n in table:
        if start > a:
            break
        best = (start, n)
    return f"{best[1]}+{a - best[0]:#x}" if best else "?"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("hex", nargs="+", help="VEC PC [EMU DBG RETS SP] as shown on the screen")
    ap.add_argument("--dis", default=str(ROOT / "build/felucca.dis"), help="the flashed build's disassembly")
    a = ap.parse_args()
    v = [int(x, 16) for x in a.hex]
    if len(v) < 2:
        ap.error("give at least VEC and PC")
    dis_path = Path(a.dis)
    if not dis_path.exists():
        sys.exit(f"{dis_path} missing: build the firmware that was flashed first")
    dis = dis_path.read_text(errors="replace")
    table = symbols(dis)
    gap = gap_range(dis)
    labels = ["VEC", "PC", "EMU", "DBG", "RETS", "SP"]
    for i, x in enumerate(v[:6]):
        line = f"{labels[i]:5} {x:08x}"
        if labels[i] in ("PC", "RETS"):
            line += f"  {name(x, table)}  in {region(x, gap)}"
        if labels[i] == "EMU" and x == 0xC1:
            line += "  (the second core faulted)"
        if labels[i] == "DBG":
            bits = [f"bit {b}: {d}" for b, d in DBG_BITS.items() if x >> b & 1]
            line += "  " + ("; ".join(bits) if bits else "no guard bit set")
        print(line)
    if len(v) > 3 and v[3] >> 12 & 1 and "Canon gap" in region(v[1], gap):
        print("=> the gap's code ran outside the PC limit: the guard does not cover the gap in this build "
              "(fixed in ec82aaa; tools/build.py checks it)")


if __name__ == "__main__":
    main()

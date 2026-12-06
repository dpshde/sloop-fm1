#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Dylan Shade
"""Write the Canon gap (CANON-GAP.md) to an FM-1 running the Canon build of SLOOP, over USB-MIDI.

  fm1_canon_gap.py info
  fm1_canon_gap.py write build/canon_gap.bin [--force]

The same four editor commands as the web installer's step (web/canon_gap.js): 96 INFO, 97 BEGIN, 98 WRITE, 99 END.
Writes only flash 0x93000..0x96FFF (the firmware refuses anything else). Needs mido (and python-rtmidi).
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fm1_sample_upload import Link, pack7  # noqa: E402

INFO, BEGIN, WRITE, END = 96, 97, 98, 99
STATE = ["not checked", "ok", "no flash", "no gap", "wrong length", "wrong CRC", "unpatched build", "open",
         "unsafe (tried, never confirmed: the last run crashed)"]


def info(link):
    r = link.req(INFO, [], 2.0)
    want_len = r[2] | r[3] << 7 | r[4] << 14
    want_crc = (r[5] | r[6] << 7 | r[7] << 14 | r[8] << 21 | (r[9] & 15) << 28) & 0xFFFFFFFF
    return r[0], r[1], want_len, want_crc


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("info", "write"):
        sys.exit(__doc__)
    link = Link()
    try:
        st, live, wl, wc = info(link)
    except TimeoutError:
        sys.exit("no answer to INFO: the FM-1 does not run the Canon build")
    print(f"gap: {STATE[st] if st < len(STATE) else st}, {'live' if live else 'closed'}; "
          f"the firmware wants {wl} B, CRC {wc:08x}")
    if sys.argv[1] == "info":
        return
    gap = Path(sys.argv[2]).read_bytes()
    magic, _ver, hdr, _load, n, crc = struct.unpack_from("<4sHHIII", gap)
    if magic != b"CNGP" or hdr != 64 or len(gap) != 64 + n:
        sys.exit("not a canon_gap.bin")
    if (n, crc) != (wl, wc):
        sys.exit("this canon_gap.bin is for another build than the one on the FM-1")
    if live and "--force" not in sys.argv:
        print("already there")
        return
    if link.req(BEGIN, [], 10.0)[0]:
        sys.exit("erase failed")
    for off in range(0, len(gap), 256):
        r = link.req(WRITE, [off & 0x7F, (off >> 7) & 0x7F, (off >> 14) & 0x7F] + pack7(gap[off:off + 256]))
        if r[3]:
            sys.exit(f"write at {off} failed ({r[3]})")
    r = link.req(END, [], 10.0)
    print(f"gap: {STATE[r[0]] if r[0] < len(STATE) else r[0]}, {'live' if r[1] else 'closed'}")
    if r[0] == 1:   # END only checks it: the gap opens at the next power-on, on trial (CANON-GAP.md "Safety")
        print("written and checked: switch the FM-1 off and on to start Canon")
    sys.exit(0 if r[0] == 1 else 1)


if __name__ == "__main__":
    main()

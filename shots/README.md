# Firmware UI shots (browser FM-1)

The FM-1's own screen, from the official browser FM-1 (`firmware/host/emu.c` →
`sloop-emu.wasm`). That is the same firmware C as the device (including
`canon_track.c`), the same generated fonts and icons (`felucca_font.h`,
`felucca_icons.h`), and the same 240×240 RGB565 LCD the panel uses. Colour
unpacking matches `web/emu/index.html` (byte-swap, then RGB565). Frames are
upscaled with nearest-neighbour so the pixels stay honest.

This is **not** the web editor's `?mock=1` path (a JavaScript protocol mock;
it never draws the firmware UI). It is **not** a custom JavaScript /try
chord emulator. It is the same wasm `mise try` serves, driven the same way
as `tests/emu_test.mjs`.

## Commands

```
mise run shots              # working tree only → shots-out/
mise run shots:compare      # origin/main, unfixed HEAD, and the working tree
```

Output is gitignored (`shots-out/`). Re-running overwrites the same names
(idempotent). Compare builds `origin/main` and `HEAD` in git worktrees under
`shots-out/.worktrees/` (the working tree is left untouched).

Edit `shots/scenarios.txt` to choose what gets shot.

`mise run shots` and `shots:compare` also write one contact sheet per firmware
scale (`sheet-scale-MAJ.png`, `MIN`, `DOR`, `MIX`, `CHROM`) plus
`sheet-scales-overview.png`. Firmware scales are only those five; there is no
Phrygian, Lydian, Locrian, or harmonic minor. With `SHOTS_REVIEW_DIR` set, the
sheets are also copied there: `scales/` (overview first), `numerals/` (IVmaj7,
vii°, viiø7 frames) and, with `--compare`, the key before/after pairs.


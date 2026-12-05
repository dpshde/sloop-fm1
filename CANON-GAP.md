# Canon SLOOP: one source, two builds, and the Canon gap

This fork stays mergeable with upstream SLOOP (isod89/sloop-fm1, v2.8.5). Every Canon feature sits behind one
compile-time flag:

| Build | How | What it is |
| --- | --- | --- |
| `FELUCCA_CANON=0` (the source's default) | `python3 tools/build.py`, `FELUCCA_CANON=0 mise run build:fw` | upstream SLOOP 2.8.5. `felucca.bin` and `felucca.fwsc` are byte for byte the ones upstream's tree builds (571,820 B app). |
| `FELUCCA_CANON=1` (`mise` sets it) | `mise run build:fw`, `FELUCCA_CANON=1 python3 tools/build.py` | SLOOP + the Canon CHORD track, CANON / CANON TOP chord modes, the 996 B model, standard roman numerals. |

Both builds keep upstream's assets where upstream has them. That means all eight CC0 sample sets (PIANO, BASS,
VIBES, HORNS, STRGS, FLUTE, SCRCH, PERC: `SMP_DATA` 283,212 B, 49 zones) and the bitmap boot logo
(`SLOOP_SPLASH_RLE` 4,635 B). Their bytes are identical to upstream's.

## How the hooks are kept small

- Upstream files carry only `#if FELUCCA_CANON` blocks. With the flag off, each block preprocesses to upstream's
  text exactly. The `#if !FELUCCA_CANON` / `#else` pairs hold upstream's line next to the fork's.
- Fork-only files are `canon_harm.c`, `canon_m2_1k.[ch]`, `canon_track.c` and `canon_gap.c` in `firmware/src/`,
  plus `firmware/canon_gap.ld`. `app.ld` is upstream's and stays untouched.
- `tools/gen_font.py` adds the flat sign and the lower-case slots only under `FELUCCA_CANON=1`.
- `tests/run_tests.py` checks that the flag-off firmware preprocesses without a single Canon name.

## Why a gap

Upstream's app already fills the app slot: 571,820 of 581,564 B, with 9,744 B free. The Canon code needs about
25 KB, so it cannot fit beside the eight sets and the logo. Dropping assets would break compatibility. Instead,
the Canon build links the fork's own overflow just past the app slot.

## Flash layout (1 MiB, Canon build)

| Flash | Size | What | Written by |
| --- | --- | --- | --- |
| 0x00000–0x03FFF | 16 KiB | boot head | never (no plan here touches it) |
| 0x04000–0x92FFF | 588 KiB | the app slot: upstream's app incl. the 8 sets and the logo (Canon app 580,968 B of 581,564) | the updater (unchanged) |
| **0x93000–0x96FFF** | **16 KiB** | **the Canon gap**: a 64 B header, then the fork's code (16,224 of 16,320 B) | the installer's gap step only |
| 0x97000–0x9EFFF | | projects | SLOOP |
| 0x9F000 | | autosave A | SLOOP |
| 0xA0000–0xDBFFF | | user samples USR1–3 | SLOOP |
| 0xDC000–0xDFFFF | | user presets | SLOOP |
| 0xE0000–0xE4FFF | | update staging | the updater |
| 0xE5000–0xE6FFF | | FM6 bank | SLOOP |
| 0xE7000–0xFAFFF | | USR4 | SLOOP |
| 0xFB000–0xFBFFF | 4 KiB | free (the reserve if the gap ever outgrows 16 KiB; unused today) | nobody |
| 0xFC000–0xFEFFF | | settings, autosave B | SLOOP |

The gap is inside the plain XIP window that SLOOP already maps at boot (`fm1_flash.h` `fl_plain_window_init`,
flash 0x93000 and up = XIP 0x0208F000). It is also below the first user byte (0x97000), and above `FLASH_SIZE`
0x93000, the most the updater writes.

### What goes into the gap

`firmware/canon_gap.ld` lists the fork's own functions, selected by name through `-ffunction-sections`. They are:

- the CHORD track UI: all of `canon_track.c`'s `ct_*`
- the model: `canon_m2_1k.c`'s `cm_*`, `canon_m2_*` and its 996 B of weights
- the suggestion deck: `cn_sug_*`, `cn_candidates`

`build.py` merges it into a copy of `app.ld` (`build/app_canon.ld`). Code that runs from the audio interrupt
(`chord_key_notes`, voicing) stays in the app slot. So do every upstream function and every asset.

### Gap header (flash 0x93000, little endian)

| Offset | Field |
| --- | --- |
| 0 | `"CNGP"` |
| 4 | version 1 (u16), header size 64 (u16) |
| 8 | load address 0x0208F040 |
| 12 | code length |
| 16 | code CRC-32 (zlib) |
| 20 | text, `0xFF` padding to 64 |

`build.py` writes `build/canon_gap.bin` (header + code). It also writes the length and CRC into the app's
`canon_gap_want` (found by its `"CNGPWANT"` marker). Each app therefore accepts only its own gap.

## Safety: the FM-1 is upstream SLOOP until the gap is right

- `canon_gap.c` checks the gap once, from the UI, after `persist_boot`. It verifies the header, the length and
  the CRC against `canon_gap_want`. Only then does it set `canon_live`.
- Every path from the app into the gap is gated on `canon_live`: the `canon_trk_*` wrappers and the model calls
  in `chord_key_notes`.
- If the gap is missing, from another build, or damaged:
  - the CHORD track does not open;
  - CANON / CANON TOP play the upstream chord shapes (`clamp` → POWER);
  - the rest is SLOOP 2.8.5.
- After an update without the gap step, the CRC no longer matches, so the FM-1 runs as upstream SLOOP. It stays
  that way until the gap is sent again.

## Installing the gap

The updater and the loader are unchanged. For a flag-off build they write exactly what they always wrote.

- **Web installer:** `mise run build:fw` runs `tools/canon_installer.py`, which:
  - adds `canon_gap.bin` and its sha256 to the page's `meta`;
  - inlines `web/canon_gap.js`;
  - adds a step after Install, or after a resumed install.

  The step waits for SLOOP to come back, then sends the gap with editor commands 96–99
  (`web/EDITOR_PROTOCOL.md`, "Canon gap"). Before writing, it refuses an FM-1 that does not answer (not the
  Canon build), or one that wants another gap. If the step fails, the page says so. SLOOP stays installed and
  runs as upstream SLOOP.
- **CLI:** `python3 tools/fm1_canon_gap.py info`, then `python3 tools/fm1_canon_gap.py write build/canon_gap.bin`.
- **Firmware side** (`canon_gap.c`): `FL_RANGE_OK` gains 0x93000–0x96FFF in Canon builds only (`felucca.c`). The
  commands erase and write nothing outside it. `tests/canon_gap_test.c` runs this on the simulated flash, and
  `tests/canon_gap_web_test.mjs` runs the web step against a simulated FM-1.

## Hardware status: untested

None of this has run on an FM-1 yet. No flash, no device. Specifically unproven:

1. executing code from the plain (unencrypted) XIP window at 0x0208F000+;
2. the gap upload (`fl_erase4k_quiet` / `fl_write` on 0x93000–0x96FFF from the editor protocol);
3. the web installer's gap step on a real WebMIDI port;
4. whether anything in the stock bootloader / VM-region handling (`fm1pkg_make`'s region entry at 0x93000)
   touches 0x93000–0x96FFF on install. SLOOP's own data at 0x97000+ survives installs, but the gap sectors
   themselves have not been observed.

What has been verified on the host:

- the flag-off build is byte-identical to upstream;
- the Canon build fits (app 596 B free, gap 96 B free);
- no app code reaches into the gap except through the gated entry points (disassembly scan);
- the host suite, the browser FM-1 parity tests, and the gap tests above all pass.

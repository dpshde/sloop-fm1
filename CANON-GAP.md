# Canon SLOOP: one source, two builds, and the Canon gap

This fork stays mergeable with upstream SLOOP (isod89/sloop-fm1, v2.8.5). Every Canon feature sits behind one
compile-time flag:

| Build | How | What it is |
| --- | --- | --- |
| `FELUCCA_CANON=0` (the default, in the source and in `mise.toml`) | `python3 tools/build.py`, `mise run build:fw`, `sh tests/run_tests.sh` | upstream SLOOP 2.8.5. `felucca.bin` and `felucca.fwsc` are byte for byte the ones upstream's tree builds (571,820 B app), and so is the generated font. |
| `FELUCCA_CANON=1` | `mise run build:canon`, `FELUCCA_CANON=1 python3 tools/build.py` | SLOOP + the Canon CHORD track, CANON / CANON TOP chord modes, the 996 B model, roman numerals from Canon's theory ([CANON-GUIDE.md](CANON-GUIDE.md)). |

Tests: `python3 tests/run_tests.py` runs the suite of the build in `build/` (flag off: upstream's tests, plus the
check that no Canon name is compiled in); `FELUCCA_CANON=1 python3 tests/run_tests.py` (`mise run test:canon-all`)
adds `canon_test` and `canon_gap_test`. Build the firmware with the same flag first: the host tests read
`build/gen`. `mise run test:both` runs both. `tests/run_tests.sh` is upstream's, unchanged.

Both builds keep upstream's assets where upstream has them. That means all eight CC0 sample sets (PIANO, BASS,
VIBES, HORNS, STRGS, FLUTE, SCRCH, PERC: `SMP_DATA` 283,212 B, 49 zones) and the bitmap boot logo
(`SLOOP_SPLASH_RLE` 4,635 B). Their bytes are identical to upstream's.

## How the hooks are kept small

- Upstream files carry only `#if FELUCCA_CANON` blocks. With the flag off, each block preprocesses to upstream's
  text exactly. The `#if !FELUCCA_CANON` / `#else` pairs hold upstream's line next to the fork's.
- Fork-only files are `canon_harm.c`, `canon_m2_1k.[ch]`, `canon_track.c` and `canon_gap.c` in `firmware/src/`,
  plus `firmware/canon_gap.ld`. `app.ld` is upstream's and stays untouched.
- `tools/gen_font.py` adds the flat sign, the lower-case slots and the jazz Δ (0x8A, for FΔ7) only under `FELUCCA_CANON=1`.
- `tests/run_tests.py` checks that the flag-off firmware preprocesses without a single Canon name.
- Web: `web/editor.html`'s mock FM-1 lists CANON / CN TOP only with `?canon=1` (`opt.canon`); the preview worklet
  asks for `preview_chord` only when the wasm exports it (a Canon build of `tools/build_preview.py`). `GUIDE.md` is
  upstream's; the Canon modes are in [CANON-GUIDE.md](CANON-GUIDE.md).

## Why a gap

Upstream's app already fills the app slot: 571,820 of 581,564 B, with 9,744 B free. The Canon code needs about
25 KB, so it cannot fit beside the eight sets and the logo. Dropping assets would break compatibility. Instead,
the Canon build links the fork's own overflow just past the app slot.

## Flash layout (1 MiB, Canon build)

| Flash | Size | What | Written by |
| --- | --- | --- | --- |
| 0x00000–0x03FFF | 16 KiB | boot head | never (no plan here touches it) |
| 0x04000–0x92FFF | 588 KiB | the app slot: upstream's app incl. the 8 sets and the logo (Canon app 581,492 B of 581,564) | the updater (unchanged) |
| **0x93000–0x96FFF** | **16 KiB** | **the Canon gap**: a 64 B header, then the fork's code (16,132 of 16,320 B) | the installer's gap step only |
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

`build.py` merges it into a copy of `app.ld` (`build/app_canon.ld`). Every upstream function and every asset stays
in the app slot, and so does the entry code that runs from the audio interrupt (`chord_key_notes`, voicing).

**Gap code in the audio interrupt.** A key (or MIDI note) in a CANON mode is turned into its chord in the audio
interrupt (`chord_key_notes`, as every chord mode upstream). When the track has a history, that asks the suggestion
deck (`cn_sug_get`: the model's two forward passes, in the gap, run from XIP flash). To keep that out of the
interrupt, the main loop builds the selected track's deck once per frame (`cn_sug_prewarm`, called from
`canon_trk_tick`; interrupts off while it writes the cache, so the interrupt never sees half a deck). The interrupt
then only reads the cache. It still builds a deck itself when a second chord comes within the same frame (before
the main loop has run again), or when a chord is played on a track that is not selected (MIDI in). How long one build
takes on the FM-1, and whether running from the plain XIP window in the interrupt is safe while the flash is busy
(an erase or write by the main loop), has not been measured on hardware: see "Hardware status".

### Gap header (flash 0x93000, little endian)

| Offset | Field |
| --- | --- |
| 0 | `"CNGP"` |
| 4 | version 1 (u16), header size 64 (u16): checked |
| 8 | load address 0x0208F040 (`FL_XIP(0x93040)`, where `canon_gap.ld` links it): checked |
| 12 | code length |
| 16 | code CRC-32 (zlib) |
| 20 | text, `0xFF` padding to 64 |

`build.py` writes `build/canon_gap.bin` (header + code). It also writes the length and CRC into the app's
`canon_gap_want` (found by its `"CNGPWANT"` marker). Each app therefore accepts only its own gap: the magic, the
version, the header size, the load address, the length and the CRC must all match, else the gap stays closed
(`CGAP_NO_HEADER`, `CGAP_LENGTH`, `CGAP_CRC`).

## Safety: the FM-1 is upstream SLOOP until the gap is right

- `canon_gap.c` checks the gap once, at power-on, after `persist_boot` (the first time the UI asks for the default
  sounds, `ui.c` `canon_trk_def`). It verifies the header, the length and the CRC against `canon_gap_want`. Only
  then does it set `canon_live`. Power-on is the only way in: `END` checks a fresh upload but never opens it, so the
  gap never goes live under a running session (switch the FM-1 off and on after the upload).
- **The power-on trial.** Header bytes 62 and 63 (TRIED, GOOD) are `0xFF` as uploaded. The first power-on that finds
  a good gap clears TRIED (a one-byte page program, 1 → 0, no erase) *before* any gap code runs, then opens it. After
  30 s of the gap running (`ct_gap_confirm`, called from inside the gap every frame) GOOD is cleared too. A power-on
  that finds TRIED without GOOD means the last run never got there: the gap crashed the FM-1, or it was switched off
  within 30 s. The gap then stays closed (state 8, `CGAP_UNSAFE`) and the FM-1 starts as upstream SLOOP on its own,
  no USB rescue needed. Uploading the gap again (BEGIN erases the sectors) starts a new trial.
- Every path from the app into the gap is gated on `canon_live`: the `canon_trk_*` wrappers, the model calls in
  `chord_key_notes`, the arpeggiator's chord hooks (`seq.c` `arp_list` / `arp_tick` / `seq_step`), the chord
  messages and the SEL page's labels.
- If the gap is missing, from another build, or damaged, the Canon build behaves as SLOOP 2.8.5:
  - the CHORD track does not open (Track 1 is SLOOP's own track; its EDIT / SEL are upstream's);
  - the default sounds of a new project are upstream's (Track 1 the 808 BOOM at TRN −24, `ui.c` `TRK_DEF_SLOOP`);
  - SEL + KNOB 1 CHORD stops at POWER (0..5). A project saved with CANON / CANON TOP on a track plays POWER there
    (`clamp` in `chord_key_notes`), and the SEL page shows the upstream label "5";
  - no chord name in the header, no chord or "SET VOICE POLY" messages, no tag on the KEY line;
  - the arpeggiator plays the held keys' chord as upstream does;
  - the CHORD track's screen is cleared when the gap closes while it was showing (the next page redraws in full).
- After an update without the gap step, the CRC no longer matches, so the FM-1 runs as upstream SLOOP. It stays
  that way until the gap is sent again.
- While the gap is being written (`CGAP_BEGIN` .. `CGAP_END`) it is closed: `BEGIN` clears `canon_live` and the
  CHORD track's live keys (`ct_klive`, `ct_aud_keys`) with interrupts off before the first erase, feeds the watchdog
  between the four sector erases, and `END` drops the cached XIP lines of the gap (`fl_inval`, with interrupts off as
  upstream's `editor.c` `ed_smp_inval`: the audio interrupt must not fetch through the cache mid-flush) before it
  checks it.
  `WRITE` refuses (rc 1) a frame under 4 bytes, a misaligned or out-of-range offset, and a payload over 256 bytes
  (it is never cut short).
- **The update loader's record scan.** After an update the loader (`firmware/loader/ldr_core.c`
  `ldr_records_drop`, lines 96–103) looks at the last 256 B of every 4 KiB sector from 0xFBF00 down to 0x93F00 for an
  update record (`0x5441` at +6 and a matching CRC-16) and erases a sector that has one. That scan reads 0x93F00,
  0x94F00, 0x95F00 and 0x96F00, inside the gap. The gap's code would have to contain a valid record by chance (a
  2^-32-ish match of the magic and the CRC); if it ever did, that sector is erased, the CRC check fails, and the FM-1
  runs as upstream SLOOP until the gap is sent again.

## Installing the gap

The updater and the loader are unchanged. For a flag-off build they write exactly what they always wrote.

- **Web installer:** `mise run build:fw` runs `tools/canon_installer.py`, which:
  - adds `canon_gap.bin` and its sha256 to the page's `meta`;
  - inlines `web/canon_gap.js`;
  - adds a step after Install, or after a resumed install.

  The step finds the FM-1 by handshake: it asks every connected MIDI input / output pair (never the loader's
  `ota-` port) for `INFO` (command 96), the pairs whose names match first, and opens each port (awaited) before
  asking. It polls for up to 60 s, so it waits for the FM-1 to restart after Install or a resumed install (the
  resumed install is not given `opts.product`, which would also let it write over another firmware's loader). Then
  it sends the gap with editor commands 96–99 (`web/EDITOR_PROTOCOL.md`, "Canon gap"). Before writing, it refuses an
  FM-1 that does not answer (not the Canon build), or one that wants another gap. If the step fails, the page says
  so. SLOOP stays installed and runs as upstream SLOOP.
- **CLI:** `python3 tools/fm1_canon_gap.py info`, then `python3 tools/fm1_canon_gap.py write build/canon_gap.bin`.
- **Firmware side** (`canon_gap.c`): `FL_RANGE_OK` gains 0x93000–0x96FFF in Canon builds only
  (`firmware/src/canon_flash.h`, included by `felucca.c`). The commands erase and write nothing outside it.
  `tests/canon_gap_test.c` runs this on the simulated flash with the firmware's own `FL_RANGE_OK`, and
  `tests/canon_gap_web_test.mjs` runs the web step against a simulated FM-1.
- **Site:** `tools/build_site.py check-live` also compares the live `canon_gap.bin` with the staged one.

## Hardware status

**Root cause of both crashes on the FM-1 (2026-12-05 at `END`, 2026-12-06 at the first power-on): the PC limit.**
SLOOP arms a hardware guard (`hal/fm1_guard.h`) that faults any instruction fetch outside [0x02000120, `_etext`] and
the RAM code window. The gap's code is linked at 0x0208F040..`_cg_end`, past `_etext` (0x0208C89C in 3356cad), so
the first call into it faulted (DBG bit 12) and the fault handler rebooted. On 12-05 `END` opened the gap under the
running session and the next frame's `ct_trk_tick` faulted (no reply to `END`; USB rescue, recovered with the
flag-off build). On 12-06 `END` only checked it; the power-on that opened it faulted at once, and the power-on trial
did its job: the next boot came up as plain SLOOP by itself (state 8, unsafe), no rescue. The host could not see it:
it has no PC limit (a mid-session switch to live under ASan + UBSan, 3000 random frames, ran clean).

Fixed: in Canon builds the guard's code window ends at `_cg_end - 1` (`FM1_PC_TOP`; the flag-off build is
unchanged, byte for byte), and `tools/build.py` fails the build if the guard does not load that bound (checked: it
fails with the fix reverted). Kept from the first round, though not the cause: `END` flushes with interrupts off as
upstream does, opens the gap only at power-on, and the power-on trial.

Still unproven on hardware:

1. executing code from the plain (unencrypted) XIP window at 0x0208F000+ (never reached before the PC limit fix),
   including from the audio interrupt (above), and how long the model's deck takes to build there;
2. the gap upload: proven (2026-12-06: erase, write, `END` check, the power-on trial);
3. the web installer's gap step on a real WebMIDI port;
4. whether anything in the stock bootloader / VM-region handling (`fm1pkg_make`'s region entry at 0x93000)
   touches 0x93000–0x96FFF on install. SLOOP's own data at 0x97000+ survives installs, but the gap sectors
   themselves have not been observed.

What has been verified on the host:

- the flag-off build is byte-identical to upstream;
- the Canon build fits (app 24 B free, gap 60 B free);
- no app code reaches into the gap except through the gated entry points (disassembly scan);
- the host suite, the browser FM-1 parity tests, and the gap tests above all pass.

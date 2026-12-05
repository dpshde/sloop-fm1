# A sub-1 KB chord deck recommender (Safe / Color / Bold)

Canon's full M2 network is 20,832 bytes. SLOOP now carries a calibrated,
integer-only **Factored 12×6 `ChordMixer`** plus a novelty-aware **Safe / Color /
Bold** distribution picker in **996 bytes of model data**:

- [canon_m2_1k.h](file:///Users/dylanshade/Developer/sloop-fm1/firmware/src/canon_m2_1k.h):
  **996 B** (`954 B` packed int4 weights + `42 B` int8 biases, 0 codebook bytes).
- [canon_m2_1k.c](file:///Users/dylanshade/Developer/sloop-fm1/firmware/src/canon_m2_1k.c):
  `canon_m2_deck()`, `canon_m2_topk()`, `canon_m2_next()`, `canon_m2_qbucket()`
  (`3,140 B` `-Os` host `.text`; ~4.0 KB total, zero float, zero heap, read-only).
- [canon_m2_1k_test.c](file:///Users/dylanshade/Developer/sloop-fm1/tests/canon_m2_1k_test.c) +
  [canon_m2_1k_vec.h](file:///Users/dylanshade/Developer/sloop-fm1/tests/canon_m2_1k_vec.h):
  256 bit-exact deck parity vectors verified under ASan + UBSan.

## In the firmware

[canon_harm.c](file:///Users/dylanshade/Developer/sloop-fm1/firmware/src/canon_harm.c) includes this
runtime and powers the two CANON chord modes (`P_CHORD` 6 and 7, the SEL page's CHORD values):

- **History**: up to 8 chords per track, newest first, as the trainer encodes them — the input quality
  bucket of each chord, and the root motion to the chord that came after it (semitones up; slot 0
  holds 12). A played chord appends to it; the first chord of a track has none and uses Canon's rules.
- **The answers, cached per played chord**: `canon_m2_deck()` for the Safe → Color → Bold suggestions,
  and `canon_m2_topk()` for every pitch class's chord — in CANON the deck suggestion on the played root
  (else its best-ranked chord), in CANON TOP the first suggestion holding the played note (else the
  best ranked one that is not the chord before). Two forward passes per played chord; both the played
  chord and the SEL page read the same cache, so a key sounds exactly what its label says.
- **The page**: every key labelled with its chord ("Am", "Dm7", "Fmaj7"); the deck's suggestions carry
  a 3-px top strip — Safe bright grey, Color yellow, Bold white. Playing a striped key takes it.
- **Voice leading**: with VLEAD on, CANON TOP keeps the played note as the top and moves the tones
  under it to the octaves nearest the last chord on the track.

Tests: `tests/canon_test.c` (the sample decks below, exact, plus the history encoding, the strips and
the voice leading) and `tests/canon_m2_1k_test.c` (the 256 vectors). Both run under ASan + UBSan.

## Architecture: separated model + novelty-aware picker

1. **Calibrated 996 B model (`cm_forward`):**
   - Shared `d=10` int4 embeddings for chord quality bucket (`8×10`),
     cumulative **relative root pitch class** (`13×10`), and step interval
     (`13×10`) across all 8 history slots.
   - Separable `8 → 4` temporal mixer → `40 → 22` ReLU hidden layer →
     **factored `12 × 6` head** covering **72 chords** (`12` root intervals ×
     `{M, m, 7, m7, maj7, sus4}`, 0 codebook bytes).
   - Trained with **pure KL divergence (`temp = 1.0`, `ce_w = 0.0`)** on real
     human progressions (95% corpus M2 top-24 + empirical human mix, 5% FM-1)
     so Q4 integer logits (`16` units = `1.0` nat) stay calibrated down into
     the Color and Bold tail.
2. **Novelty-aware integer picker (`canon_m2_deck`):**
   - Never suggests an exact static self-repeat (`iv == 0 && qi == cur_q`).
   - **Safe (`0..2`, `Δ ≤ 20`):** high-confidence resolutions with distinct
     root intervals.
   - **Color (`0..2`):** slot 1 surfaces the highest-probability color quality
     (`7/m7/maj7/sus4`) or mode-change on the current root (`Δ ≤ 54`); slot 2
     picks the highest-probability unused-root move (`Δ ≤ 44`).
   - **Bold (`0..1`, `Δ ≤ 64`):** picks the **highest-probability** chord whose
     root is genuinely **fresh** (neither in Safe/Color nor in the last 4
     chords of history), maximizing both surprise and human plausibility.
   - Always ordered **Safe → Color → Bold**.

## Sealed held-out benchmark (judged by the original human dataset)

Scored on the **5,394 sealed held-out human progressions** (`c_held`) from
Canon's `chordIndexInterval.json`.

| Model | Data size | CE (bits) | Human mass | Deck len / roots | `P_human` (S / C / B) | Real human hit (S / C / B) | Color ext | Fresh Bold |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Full M2 + picker | 20,832 B | 3.38 | 65.5% | 4.8 / 4.6 | 0.26 / 0.07 / 0.04 | 59% / 50% / 40% | 42% | 99% |
| **Ours + picker (shipped)** | **996 B** | **3.39** | **62.8%** | **4.8 / 4.7** | **0.24 / 0.07 / 0.04** | **55% / 47% / 39%** | **31%** | **100%** |

- **Within 0.01 bits CE** of the 20.9× larger full M2 network across 72 chords.
- **Bold matches full M2:** `0.04` mean human probability (tie), **39%** real
  human hit (vs M2's 40%), and **100%** fresh roots not in the last 4 bars.

## Sample integer-only decks (996 B model)

```text
C              -> SAFE:G   | SAFE:F     | COLOR:Dm7 | COLOR:Bb | BOLD:Am
C->G->Am->F    -> SAFE:C   | SAFE:G     | COLOR:Am  | COLOR:Dm | BOLD:Bb
Am->F->C->G    -> SAFE:Am  | SAFE:C     | COLOR:Am7 | COLOR:F  | BOLD:Dm
Dm7->G7        -> SAFE:C   | COLOR:Cmaj7| COLOR:F   | BOLD:Am7
Am->Dm->E7     -> SAFE:Am  | SAFE:F     | COLOR:Am7 | COLOR:Dm | BOLD:G
```

## Rebuilding

In `/Users/dylanshade/Developer/canon`:

```bash
bun ml/sloop_labels.ts                                       # ~22 s: top-24 M2 labels
DS=20 DC=44 DCE=54 DB=64 ml/train/.venv/bin/python \
  ml/train_sloop_deck.py build \
  ../sloop-fm1/firmware/src/canon_m2_1k.h \
  ../sloop-fm1/tests/canon_m2_1k_vec.h                       # ~34 s on MPS
```

In `/Users/dylanshade/Developer/sloop-fm1`:

```bash
cc -O2 -Wall -Wextra -pedantic -Ifirmware/src -o build/canon_m2_1k_test tests/canon_m2_1k_test.c
./build/canon_m2_1k_test
```

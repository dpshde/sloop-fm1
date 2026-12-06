# The Canon build: the CANON chord modes (guide)

This page adds to [GUIDE.md](GUIDE.md) (upstream SLOOP's, unchanged). It is about the Canon build only
(`FELUCCA_CANON=1`, [CANON-GAP.md](CANON-GAP.md)), and only once its gap is installed. An upstream build, or a Canon
build whose gap is missing, is SLOOP 2.8.5 exactly as GUIDE.md describes it.

## SEL + KNOB 1: two more chord modes

**SEL + KNOB 1** (CHORD of the selected synth track), and the SEL page's CHORD knob, go on past POWER:
OFF, TRIAD, 7TH, 9TH, SUS4, POWER, **CANON**, **CANON TOP** (the SEL column shows **CN TOP**).

| Mode | Plays |
| --- | --- |
| **CANON** | the note is the chord's **root**; the model chooses the chord (below) |
| **CANON TOP** | the note is the chord's **top**; the model chooses the chord under it (below) |

The white keys walk the scale from C4 as in GUIDE.md. In the fixed shapes (TRIAD through POWER) every chord is built
from the scale, so it always fits the song; the CANON modes take theirs from the model instead and may leave the key.

## CANON: the chord that fits the song

The two CANON modes play the chord at once, like the other modes; there is nothing to accept. The choice is a
**996-byte chord model trained on tens of thousands of human progressions** (Canon's ChordMixer,
github.com/dpshde/canon): it learns what chord players actually play next, from the up to 8 chords you played last on
that track.

- **CANON**: play a note and it becomes the chord's **root**; the model picks its quality. The key's own chord wins; a
  note outside the key takes the chord borrowed from the parallel mode (in C major, E♭ plays E♭ major), and if the key
  has neither, a plain major chord.
- **CANON TOP**: play a note and it stays the chord's **top**; the model picks the chord under it. The same note can be
  the third of one chord or the fifth of another, and the chord before it decides: after a C played with G on top, an
  E on top takes A minor, not C major again. It prefers chords where your note is the **third, seventh or another
  colour tone** over chords built on it (after C, an F on top takes Dm7, F its third, rather than F major). The chord
  on your note still comes when the model is sure of it, and a tune that starts on the key's own note starts on the
  key's own chord.
- **The chord you play is named on the screen and stays there**, in any chord mode, with its roman numeral in the key:
  **Dm7  ii7**, **G7  V7**, **FΔ7  IVmaj7**, **B♭  ♭VII**, **B°  vii°**, **Bm7♭5  viiø7**. The header of every page keeps the last
  chord of the selected track (in that track's colour, until another chord is played on it or its chord mode is turned
  off). Hold SEL and the key's line keeps the last chord ("C MAJ  Dm7 ii7"); the keys' labels use the same names.
- **With the arpeggiator on**, the chord's notes are what it plays: hold a key and CANON's chord is arpeggiated.
- **A chord needs a POLY sound.** On a MONO, LEGATO or UNISON sound one note of the chord sounds; the screen says
  **CHORD: SET VOICE POLY** (once a session for each track).
- **Your scale is favoured.** CANON makes each chord pay for its notes outside the track's SCALE: in C minor, C plays
  C minor and F plays F minor; in harmonic minor, G plays G major (its V). With SCALE on CHR there is no key, and
  nothing is favoured.
- **The same note again plays the same chord again**, in either mode and in any octave.

## The chord names and numerals

Every chord name and roman numeral on the device (the header tag, the SEL page's key labels, the CHORD track's bars
and the editor preview) comes from one function, Canon's chord theory (`firmware/src/canon_harm.c` `cn_qual` /
`cn_numeral`, a port of dps-studios/canon `engine/theory`), so a chord is spelled the same everywhere. It names the
chord from its notes, so the fixed shapes are named for what they play (SLOOP's 9TH on D in C, 1-3-7-9 with no fifth,
is **Dm9  ii9**).

- **Case is the third**: upper case for a major third (**IV**, **V7**), lower case for a minor third or a diminished
  chord (**ii7**, **vi**, **vii°**). The numeral's figure drops the minor *m* (Dm7 is **ii7**).
- **Signs**: ° diminished (**vii°**, **vii°7**), ø half-diminished (**viiø7**, the name **Bm7♭5**), + augmented
  (**III+**), maj7 a major seventh (**IVmaj7**; on a minor triad **imaj7**, the name **CmΔ7**).
- **Degrees out of the key** take a ♭ or ♯ as Canon spells them: in major ♭II ♭III ♯IV ♭VI ♭VII; in minor ♭II ♯III ♯IV
  ♯VI ♯VII. A minor key counts from its own scale: C in A minor is **III** (not ♭III), and in A harmonic minor the
  G♯ chord is the key's own **vii°7** (in natural minor, Canon's **♯vii°7**).
- **The screen** draws the lower-case letters, ♭, ø and the jazz Δ from the font's spare slots (the Canon font only).
  A major seventh is **FΔ7**, **CΔ9**, **CmΔ7**, **+Δ7** (the big header's FONT_L, and every other on-screen name:
  all-caps "FMAJ7" blurred together). Other qualities keep SLOOP's capitals where they already read clearly
  (**CSUS4**, **G7**); a minor quality uses the lower-case *m* (**Dm7**, never the ambiguous "DM7"). Text outside the
  screen (the editor preview) is plain ASCII: `ii7`, `bVII`, `viio7`, `vii/o7`, `Fmaj7`.

## The suggestions on the SEL page

With a chord mode on, open the SEL page and every key is labelled with the chord it plays. When CANON or CANON TOP is
on, the model's next-chord suggestions are striped along the top of their keys, in three bands:

| Strip | Band | What it is |
| --- | --- | --- |
| bright grey | **Safe** | the most likely next chords, confident (G and F after C) |
| yellow | **Color** | the colorful ones: a 7th, a maj7, or a borrowed chord (Dm7 or B♭ after C) |
| white | **Bold** | a chord on a root you have not played recently (A minor after C) |

Play the striped key to take that suggestion. Keys without a strip still play the model's best chord for their root.
The **first** chord of a track has nothing before it to learn from, so it comes from the key's own scale (like TRIAD).

CHORD+'s black keys still apply; in CANON TOP a modifier never takes the played note out of the chord. VLEAD voices
CANON nearest the last chord; CANON TOP keeps the played note on top and moves the tones under it nearest the last
chord.

/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* Dedicated Canon CHORD track (Track 1 / trk[0]) inside SLOOP.
 *
 * When Track 1 is selected on HOME, the FM-1 becomes the Canon Harmonic Spine +
 * Chord Sculptor, while SLOOP provides all 13 synth engines (PRESETS), FX,
 * sample-accurate 4-track transport, Tracks 2-3 synths, Track 4 drums, Song
 * mode, Web Editor, and brick-proof OTA. */

/* FELUCCA_CANON_GAP (CANON-GAP.md): every ct_* function links into the Canon gap (flash 0x93000, outside the
 * app slot: firmware/canon_gap.ld); the canon_trk_* wrappers at the end of this file stay in the app and call in
 * only while canon_live (canon_gap.c: the gap checked against this very build). The entry points are noinline so
 * that the compiler cannot pull their bodies into the wrappers (into the app). */
#if FELUCCA_CANON_GAP
#define CT_ENTRY __attribute__((noinline))
#else
#define CT_ENTRY
#endif

#define CT_BARS 16u
#define CT_HOLD 0xFEu           /* bar holds / ties the previous bar's chord */
#define CT_NO_CHORD 0xFFu
#define CT_K_MAX 12u
#define CT_LIST_MAX 96u
#define CT_OPTS_HIDE_MS 1300u  /* a knob's list hides this many ms after its last turn (or SELECT's); SEL's stays */
#define CT_SUG_PER 4u          /* SUGGEST: at most this many Safe, Color and Bold chords each */
enum { CT_LK_SUG, CT_LK_ALL, CT_LK_VAR, CT_LK_SCALE,   /* the Spine's list modal: KNOB 1, 2, 3, 4 */
       CT_LK_ROOT, CT_LK_QUAL, CT_LK_EXT, CT_LK_INV,   /* the Chord Sculptor's: the same modal, one list per knob */
       CT_LK_BAR, CT_LK_PAT, CT_LK_LEN, CT_LK_RATE };  /* the SEQ Timing view's: BAR / RHYTHM / LOOP / RATE */

/* Chord qualities: the first CT_QM are the model's 6 output qualities, in its order (canon_m2_1k:
   M, m, 7, m7, maj7, sus4), so a suggestion's quality index is a CT_Q_* as is. The rest let the
   EDIT Sculptor rebuild any chord; the model hears them through their bucket (canon_m2_qbucket). */
enum { CT_Q_MAJ, CT_Q_MIN, CT_Q_7, CT_Q_M7, CT_Q_MAJ7, CT_Q_SUS4,
       CT_Q_DIM, CT_Q_AUG, CT_Q_SUS2, CT_Q_5, CT_Q_6, CT_Q_M6, CT_Q_M7B5, CT_Q_DIM7, CT_Q_MMAJ7,
       CT_Q_7SUS4, CT_Q_AUG7, CT_Q_AUGMAJ7, CT_Q_7B5, CT_Q_COUNT };
#define CT_QM 6u
enum { CT_INV_ROOT = 0, CT_INV_1ST, CT_INV_2ND, CT_INV_3RD, CT_INV_COUNT };
enum { CT_SCALE_CHROM = 0, CT_SCALE_MAJ, CT_SCALE_MIN, CT_SCALE_DOR, CT_SCALE_MIX };   /* SLOOP's scales (seq.c
                                                     * SCALE_MASK, params.c N_SCALE): all NSCALES of them */
#define CT_SCALE_COUNT NSCALES
#define CT_EXT_NONE 0u

typedef struct {
    uint8_t root;       /* 0..11, CT_HOLD (==), or CT_NO_CHORD (-) */
    uint8_t quality;    /* CT_Q_* */
    uint8_t ext;        /* CT_EXT_* */
    uint8_t inv;        /* CT_INV_* */
    uint8_t pat;        /* 0..CT_PAT_COUNT-1 (4-beat rhythm pattern) */
} ct_bar_t;

typedef struct {
    ct_bar_t bar[CT_BARS];
    uint8_t focus;          /* 0..15 */
    uint8_t key_root;       /* 0..11 */
    uint8_t scale;          /* CT_SCALE_* */
    uint8_t edit_mode;      /* 0: 16-bar Spine, 1: Chord Sculptor */
    uint8_t seq_mode;       /* 0: off, 1: Timing / Rhythm SEQ view */
    uint8_t loop_bars;      /* 0: AUTO (4/8/12/16), 1..16: explicit bar count */
    uint8_t rate;           /* 0: 1/2 BAR, 1: 1 BAR (default), 2: 2 BAR */
    uint8_t rec_mode;       /* 0: off, 1: armed (waiting first chord), 2: recording (replaced) */
    uint8_t rec_last_seq;   /* last ct_aud_seq seen during rec_mode */
    uint8_t rec_last_bar;   /* last play_bar seen while playing in rec_mode */
    uint8_t base_root;
    uint8_t base_kind;      /* 0 maj, 1 min, 2 sus4 */
    uint8_t base_valid;
    uint8_t inited;
    uint8_t prev_n;
    uint8_t prev_notes[4];
    uint32_t preview_off_ms;
    uint32_t last_sig;
    uint8_t was_drawn;

    /* The list modal, one per knob (list_kind). On the Spine: KNOB 1 SUGGEST (the model's chords, Safe / Color /
       Bold, at most CT_SUG_PER of each), KNOB 2 BROWSE (every chord the key holds, by root from the tonic, then by
       quality), KNOB 3 VARIATIONS (the base chord's relatives and colour tones), KNOB 4 the scales (it sets the
       scale, not the bar). In the Chord Sculptor the same overlay lists that knob's own values: KNOB 1 ROOT
       (C..B, then "-"), KNOB 2 QUAL, KNOB 3 EXT, KNOB 4 INV. SEL on the Spine opens SUGGEST sticky (no timeout);
       SEL in the Sculptor dismisses the list and stays there. A knob opens its list as an overlay that hides
       CT_OPTS_HIDE_MS after the last turn. Each detent moves the highlight one row (wrapping) and writes it
       (audible when stopped). */
    uint8_t list_mode;
    uint8_t list_kind;      /* CT_LK_* */
    uint8_t list_sticky;    /* 1: opened by SEL, no auto-hide */
    uint8_t list_n, list_sel, list_top;
    uint32_t list_hide_ms;  /* 0: none; else hide when (int32_t)(fm1_ms - list_hide_ms) >= 0 */
    uint8_t list_r[CT_LIST_MAX], list_q[CT_LIST_MAX], list_t[CT_LIST_MAX];   /* root, quality, tier 0 S / 1 C / 2 B
                                                                                 * (SCALE: 3, none) */
    uint8_t list_e[CT_LIST_MAX];                    /* the colour tone (VARIATIONS; CT_EXT_NONE in the others) */
} canon_trk_t;

static canon_trk_t ct;

/* The screen font is capitals only (gfx.c folds a-z); these C1 slots hold real lower-case letters
   (gen_font.py, 0x80..0x89): b m for "Eb", "Am7"; i v for "vii"; a j s u d for roman suffixes
   "IVmaj7", "Isus4", "Iadd9"; oslash (x-height) for "viiø7". Joined by string concatenation, never
   followed directly by a hex digit inside one literal. */
#define CT_b "\x80"
#define CT_m "\x81"
#define CT_i "\x82"
#define CT_v "\x83"
#define CT_a "\x84"
#define CT_j "\x85"
#define CT_s "\x86"
#define CT_u "\x87"
#define CT_d "\x88"
#define CT_o "\x89"            /* Terminus lower-case oslash; not folded Ø, not a zero */
#define CT_maj7 CT_m CT_a CT_j "7"
#define CT_sus4 CT_s CT_u CT_s "4"
#define CT_sus2 CT_s CT_u CT_s "2"
#define CT_hdim CT_o "7"        /* half-diminished: viiø7 */

/* Canon's theory colours (the book, canon/apps/tui styles.go): one family for intervals, chord
   qualities and roman numerals alike. Perfect / sus steel blue, major / dominant amber, minor
   mint, tension (a tritone, an altered 5th) coral. */
enum { CT_FAM_PERFECT, CT_FAM_MAJOR, CT_FAM_MINOR, CT_FAM_TENSION };
#define CT_FAM_RGB(f) ((f) == CT_FAM_PERFECT ? RGB(91, 155, 213) : (f) == CT_FAM_MAJOR ? RGB(255, 176, 32) \
                     : (f) == CT_FAM_MINOR ? RGB(47, 211, 154) : RGB(255, 77, 58))

typedef struct {
    uint16_t rel;           /* pitch classes above the root (bit 0 = the root); its symbol and numeral figure come from
                             * Canon's theory, canon_harm.c cn_qual ("m7", "\x8A" "7", "\xb0" "7"; "ii7", "vii\xb0" "7") */
    const char *name;       /* spelled out (the now-playing screen) */
    uint8_t minor;          /* has a minor third (KNOB 3's base family) */
    uint8_t bucket;         /* the model's input bucket: 0 M, 1 m, 2 7, 3 m7, 4 maj7, 5 dim / m7b5, 6 other */
} ct_qual_t;
static const ct_qual_t CT_QUAL[CT_Q_COUNT] = {
    {0x091u, "MAJOR",             0, 0},
    {0x089u, "MINOR",             1, 1},
    {0x491u, "DOMINANT 7",        0, 2},
    {0x489u, "MINOR 7",           1, 3},
    {0x891u, "MAJOR 7",           0, 4},
    {0x0A1u, "SUSPENDED 4",       0, 6},
    {0x049u, "DIMINISHED",        1, 5},
    {0x111u, "AUGMENTED",         0, 6},
    {0x085u, "SUSPENDED 2",       0, 6},
    {0x081u, "POWER CHORD",       0, 6},
    {0x291u, "MAJOR 6",           0, 4},
    {0x289u, "MINOR 6",           1, 3},
    {0x449u, "HALF DIMINISHED",   1, 5},
    {0x249u, "DIMINISHED 7",      1, 5},
    {0x889u, "MINOR MAJOR 7",     1, 1},
    {0x4A1u, "7 SUSPENDED 4",     0, 2},
    {0x511u, "AUGMENTED 7",       0, 2},
    {0x911u, "AUGMENTED MAJOR 7", 0, 4},
    {0x451u, "7 FLAT 5",          0, 2},
};

/* Extensions (KNOB 3 in EDIT): up to two tones above the octave, as semitones over the root. */
typedef struct { const char *name; uint8_t a, b; } ct_ext_t;
static const ct_ext_t CT_EXT[] = {
    {"NONE", 0, 0},
    {"9", 14, 0}, {CT_b "9", 13, 0}, {"#9", 15, 0}, {"11", 17, 0}, {"#11", 18, 0}, {"13", 21, 0}, {CT_b "13", 20, 0},
    {"9,11", 14, 17}, {"9,13", 14, 21}, {"9,#11", 14, 18}, {"#11,13", 18, 21},
    {CT_b "9,13", 13, 21}, {CT_b "9," CT_b "13", 13, 20}, {"#9," CT_b "13", 15, 20}, {CT_b "9,#9", 13, 15},
};
#define CT_EXT_COUNT ((uint32_t)(sizeof CT_EXT / sizeof CT_EXT[0]))
#define CT_EXT_SINGLE 8u    /* CT_EXT[1..7]: one tone (what KNOB 3's variations list and the generated suggestions add) */

static const char *const CT_PCNAME[12] = {
    "C", "D" CT_b, "D", "E" CT_b, "E", "F", "G" CT_b, "G", "A" CT_b, "A", "B" CT_b, "B"
};
#define CT_SCALE_MASK SCALE_MASK
#define CT_SCALE_NAME N_SCALE
/* a minor key: the scale holds the minor third and not the major (MIN, DOR, MPEN, HARM, PHRY, LOC, MEL, BLUES) */
#define CT_MINOR_KEY() ((CT_SCALE_MASK[ct.scale % CT_SCALE_COUNT] & 0x18u) == 0x08u)
static const char *const CT_INV_NAME[CT_INV_COUNT] = {"ROOT", "1ST", "2ND", "3RD"};

/* Per-bar 4-beat rhythm patterns (each Spine bar maps to 4 steps of trk[0], 16 * 4 = 64 = NSTEP):
   hit: beat triggers ST_NOTE; tie: beat sustains ST_TIE; else ST_REST. */
typedef struct { const char *name; uint8_t hit, tie; } ct_pat_t;
static const ct_pat_t CT_PAT[] = {
    {"WHOLE", 0x1u, 0xEu},   /* 1===  full bar sustain (default) */
    {"HALF",  0x5u, 0xAu},   /* 1=3=  beats 1 & 3, 2 beats each */
    {"4/4",   0xFu, 0x0u},   /* 1234  every beat */
    {"2&4",   0xAu, 0x0u},   /* .2.4  backbeat chops */
    {"1--4",  0x9u, 0x6u},   /* 1==4  held 3 beats + beat 4 push */
    {"1-34",  0xDu, 0x2u},   /* 1=34  2 beats + beats 3 & 4 */
    {"12-4",  0xBu, 0x4u},   /* 12=4  beats 1, 2 held, beat 4 */
    {"STAB",  0x1u, 0x0u},   /* 1...  beat 1 stab, rest 2..4 */
};
#define CT_PAT_COUNT ((uint32_t)(sizeof CT_PAT / sizeof CT_PAT[0]))
static const char *const CT_RATE_NAME[3] = {"1/2 BAR", "1 BAR", "2 BAR"};
static const uint8_t CT_RATE_SDIV[3] = {1u, 0u, 6u};   /* 1/8, 1/4, 1/2 -> 4 steps = 1/2, 1, 2 bars */
static const char *const CT_BMODE_NAME[3] = {"PLAY", "HOLD ==", "REST -"};

static uint8_t ct_pc(int32_t n)
{
    n %= 12;
    return (uint8_t)(n < 0 ? n + 12 : n);
}

static uint16_t ct_rot(uint32_t rel, uint32_t root)
{
    root %= 12u;
    return (uint16_t)(((rel << root) | (rel >> (12u - root))) & 0x0FFFu);
}

static uint16_t ct_chord_pcs(uint8_t root, uint8_t q)
{
    if (root > 11u || q >= CT_Q_COUNT) return 0;
    return ct_rot(CT_QUAL[q].rel, root);
}

static uint16_t ct_scale_pcs(void)
{
    uint8_t sc = ct.scale < CT_SCALE_COUNT ? ct.scale : CT_SCALE_CHROM;
    if (sc == CT_SCALE_CHROM) return 0x0FFFu;
    return ct_rot(CT_SCALE_MASK[sc], ct.key_root);
}

static int ct_chord_fits(uint8_t root, uint8_t q)
{
    if (root > 11u || q >= CT_Q_COUNT) return 0;
    if (ct.scale == CT_SCALE_CHROM) return 1;
    return (ct_chord_pcs(root, q) & ~ct_scale_pcs()) == 0;
}

/* The chord of quality q on `root` as the key spells it, or 0xFF: q itself when it fits the scale. The model's six
   output qualities have no diminished chord, so a minor triad / minor seventh that the key does not hold, on a root
   where the key's own chord is diminished (vii in major, ii in minor, vi in dorian, iii in mixolydian), stands for
   that diminished triad / half-diminished seventh, at the model's rank for the minor one (before this the vii was
   never offered, and a key held on it sounded B major or Bm: ct_key_table fell through to the model's best at all). */
static uint8_t ct_fit_q(uint8_t root, uint8_t q)
{
    if (ct_chord_fits(root, q)) return q;
    if (q == CT_Q_MIN && ct_chord_fits(root, CT_Q_DIM)) return CT_Q_DIM;
    if (q == CT_Q_M7 && ct_chord_fits(root, CT_Q_M7B5)) return CT_Q_M7B5;
    return 0xFFu;
}

/* do extension e's tones sit in the scale (on this root)? */
static int ct_ext_fits(uint8_t root, uint32_t e)
{
    uint16_t sm = ct_scale_pcs();
    if (e >= CT_EXT_COUNT) return 0;
    if (CT_EXT[e].a && !((sm >> ((root + CT_EXT[e].a) % 12u)) & 1u)) return 0;
    if (CT_EXT[e].b && !((sm >> ((root + CT_EXT[e].b) % 12u)) & 1u)) return 0;
    return 1;
}

/* a quality's family (canon-theory QualityFamily::from_formula): an altered 5th without a perfect
   one is tension; a minor 3rd alone minor; a major 3rd major; else (sus, power) perfect */
static uint32_t ct_qfam(uint8_t q)
{
    uint32_t r = q < CT_Q_COUNT ? CT_QUAL[q].rel : 0x091u;
    if (!((r >> 7) & 1u) && ((r >> 6) & 1u || (r >> 8) & 1u)) return CT_FAM_TENSION;
    if (((r >> 3) & 1u) && !((r >> 4) & 1u)) return CT_FAM_MINOR;
    if ((r >> 4) & 1u) return CT_FAM_MAJOR;
    return CT_FAM_PERFECT;
}

/* a chord tone's interval (semitones above the root, as ct_tones gives it) in quality q:
   its label ("R", "m3", "P5", "\xb05", "M9") and family, spelled as the chord spells it
   (8 is +5 in an augmented chord, m6 elsewhere; 9 is the \xb07 of a diminished 7th) */
static uint32_t ct_ivfam(uint8_t q, uint32_t iv, const char **label)
{
    static const char *const L[22] = {
        "R", CT_m "2", "M2", CT_m "3", "M3", "P4", "\xb0" "5", "P5", CT_m "6", "M6", CT_m "7", "M7",
        "P8", CT_m "9", "M9", "+9", "", "P11", "+11", "", CT_m "13", "M13"
    };
    static const uint8_t F[22] = {
        CT_FAM_PERFECT, CT_FAM_MINOR, CT_FAM_MAJOR, CT_FAM_MINOR, CT_FAM_MAJOR, CT_FAM_PERFECT, CT_FAM_TENSION,
        CT_FAM_PERFECT, CT_FAM_MINOR, CT_FAM_MAJOR, CT_FAM_MINOR, CT_FAM_MAJOR, CT_FAM_PERFECT, CT_FAM_MINOR,
        CT_FAM_MAJOR, CT_FAM_TENSION, CT_FAM_PERFECT, CT_FAM_PERFECT, CT_FAM_TENSION, CT_FAM_PERFECT,
        CT_FAM_MINOR, CT_FAM_MAJOR
    };
    uint32_t r = q < CT_Q_COUNT ? CT_QUAL[q].rel : 0u;
    if (iv > 21u) iv = 0u;
    if (iv == 8u && ((r >> 4) & 1u) && !((r >> 7) & 1u)) { if (label) *label = "+5"; return CT_FAM_TENSION; }
    if (iv == 9u && q == CT_Q_DIM7) { if (label) *label = "\xb0" "7"; return CT_FAM_TENSION; }
    if (label) *label = L[iv];
    return F[iv];
}

static uint8_t ct_qin(uint8_t q) { return q < CT_Q_COUNT ? CT_QUAL[q].bucket : 0u; }

static void ct_sort4(uint8_t *a, uint32_t n)
{
    uint32_t i, j;
    for (i = 0; i + 1u < n; i++)
        for (j = i + 1u; j < n; j++)
            if (a[j] < a[i]) { uint8_t t = a[i]; a[i] = a[j]; a[j] = t; }
}

/* The tones a bar sounds, as semitones above the root, ascending; at most 4 (a sequencer step
   holds 4 notes). When a chord has more, they are kept in this order: the root, the 3rd (or sus),
   the 7th / 6th, an altered 5th, the extensions (the top one first: a 13 keeps 1-3-7-13), and the
   perfect 5th last, as a pianist leaves it out first. */
static uint32_t ct_tones(const ct_bar_t *b, uint8_t iv[4])
{
    static const uint8_t PRI[] = {0u, 4u, 3u, 5u, 2u, 10u, 11u, 9u, 6u, 8u};
    uint32_t rel, n = 0, i, e;
    uint16_t have = 0;
    if (!b || b->root > 11u || b->quality >= CT_Q_COUNT) return 0;
    rel = CT_QUAL[b->quality].rel;
    for (i = 0; i < sizeof PRI && n < 4u; i++)
        if ((rel >> PRI[i]) & 1u) { iv[n++] = PRI[i]; have |= (uint16_t)(1u << PRI[i]); }
    e = b->ext < CT_EXT_COUNT ? b->ext : CT_EXT_NONE;
    if (CT_EXT[e].b && n < 4u && !((have >> (CT_EXT[e].b % 12u)) & 1u)) {
        iv[n++] = CT_EXT[e].b; have |= (uint16_t)(1u << (CT_EXT[e].b % 12u));
    }
    if (CT_EXT[e].a && n < 4u && !((have >> (CT_EXT[e].a % 12u)) & 1u)) {
        iv[n++] = CT_EXT[e].a; have |= (uint16_t)(1u << (CT_EXT[e].a % 12u));
    }
    if (((rel >> 7) & 1u) && n < 4u) iv[n++] = 7u;
    ct_sort4(iv, n);
    return n;
}

/* Voice a bar into MIDI notes: root position from C3..B3, the inversion moves the lowest r chord
   tones (below the octave) up an octave, extensions stay on top; *bass_pc: the bass's pitch class. */
static uint32_t ct_voice(const ct_bar_t *b, uint8_t out[4], uint8_t *bass_pc)
{
    uint8_t iv[4];
    uint32_t n = ct_tones(b, iv), nc = 0, r, i;
    if (bass_pc) *bass_pc = b && b->root < 12u ? b->root : 0u;
    if (!n) return 0;
    while (nc < n && iv[nc] < 12u) nc++;
    r = nc ? (uint32_t)b->inv % nc : 0u;
    for (i = 0; i < n; i++)
        out[i] = (uint8_t)(48u + b->root + iv[i] + (i < r ? 12u : 0u));
    if (bass_pc) *bass_pc = (uint8_t)((b->root + iv[r]) % 12u);
    ct_sort4(out, n);
    while (out[0] > 59u)
        for (i = 0; i < n; i++) out[i] = (uint8_t)(out[i] - 12u);
    return n;
}

/* Effective chord sounding in bar b: bar b itself when it has a root, or the nearest
   preceding chord when bar b is CT_HOLD ("=="); NULL when empty or nothing precedes a HOLD. */
static const ct_bar_t *ct_effective_bar(uint32_t b)
{
    if (b >= CT_BARS || ct.bar[b].root == CT_NO_CHORD) return 0;
    if (ct.bar[b].root < 12u) return &ct.bar[b];
    if (ct.bar[b].root == CT_HOLD) {
        while (b > 0u) {
            b--;
            if (ct.bar[b].root < 12u) return &ct.bar[b];
            if (ct.bar[b].root == CT_NO_CHORD) return 0;
        }
    }
    return 0;
}

static uint32_t ct_loop_len(void)
{
    uint32_t b, last = 3u;
    if (ct.loop_bars > 0u && ct.loop_bars <= CT_BARS) return ct.loop_bars;
    for (b = 0; b < CT_BARS; b++)
        if (ct.bar[b].root != CT_NO_CHORD && b > last) last = b;
    last = ((last / 4u) + 1u) * 4u;
    return last > CT_BARS ? CT_BARS : last;
}

static uint32_t ct_voice_bar(uint32_t b, uint8_t out[4])
{
    const ct_bar_t *eb = ct_effective_bar(b);
    return eb ? ct_voice(eb, out, 0) : 0u;
}

static uint8_t ct_bar_bass_pc(const ct_bar_t *b)
{
    uint8_t notes[4], bp = 0;
    ct_voice(b, notes, &bp);
    return bp;
}

static void ct_cat(char *o, const char *s, uint32_t cap)
{
    uint32_t i = str_len(o);
    while (*s && i + 1u < cap) o[i++] = *s++;
    if (i < cap) o[i] = 0;
}

/* "C", "Am7", "Ebmaj7(9)", "G7(b9,13)/B": root, quality, (extensions), /bass */
static void ct_bar_name(const ct_bar_t *b, char *out, uint32_t cap)
{
    if (!cap) return;
    out[0] = 0;
    if (!b || b->root == CT_HOLD) { ct_cat(out, b && b->root == CT_HOLD ? "==" : "-", cap); return; }
    if (b->root > 11u || b->quality >= CT_Q_COUNT) { ct_cat(out, "-", cap); return; }
    ct_cat(out, CT_PCNAME[b->root], cap);
    {
        uint32_t n = str_len(out);
        if (n < cap)
            (void)cn_qual(CT_QUAL[b->quality].rel, CNQ_SCR, out + n, cap - n);   /* (Canon's theory, canon_harm.c) */
    }
    if (b->ext > CT_EXT_NONE && b->ext < CT_EXT_COUNT) {
        ct_cat(out, "(", cap);
        ct_cat(out, CT_EXT[b->ext].name, cap);
        ct_cat(out, ")", cap);
    }
    if (b->inv > CT_INV_ROOT && b->inv < CT_INV_COUNT) {
        uint8_t bp = ct_bar_bass_pc(b);
        if (bp != b->root) {
            ct_cat(out, "/", cap);
            ct_cat(out, CT_PCNAME[bp], cap);
        }
    }
}

/* Trim a chord name in place until it is at most maxw pixels wide in font f.
   A dangling "(", "," or "/" left by the cut is dropped too, so "Cmaj7(9)/B" in a
   narrow cell reads "C\x8A" "7" rather than "C\x8A" "7(". */
static void ct_fit(char *s, const felucca_font_t *f, int32_t maxw)
{
    uint32_t n = 0;
    while (s[n]) n++;
    while (n && text_w(f, s) > maxw) {
        s[--n] = 0;
        while (n && (s[n - 1] == '(' || s[n - 1] == '/' || s[n - 1] == ',')) s[--n] = 0;
    }
}

/* A cell's short form for a name that does not fit: 7sus4 -> 7sus (maj7 is already the short Δ7, cn_qual). */
static void ct_short(char *s)
{
    static const char LONG[] = "7" CT_sus4, SHORT[] = "7" CT_s CT_u CT_s;
    uint32_t i, j, n;
    for (i = 0; s[i]; i++) {
        for (n = 0; LONG[n] && s[i + n] == LONG[n]; n++) {}
        if (LONG[n]) continue;
        for (j = 0; SHORT[j]; j++) s[i + j] = SHORT[j];
        for (n = i + n, i += j; (s[i] = s[n]) != 0; i++, n++) {}
        return;
    }
}

/* the roman numeral in the key, by Canon's theory (canon_harm.c cn_numeral, the one the SEL page and the header use):
   the chord with its extension, as it sounds, in the track's key and scale: "I", "vi", "ii9", "bVII", "vii\xb0",
   "vii\x89" "7", "IVmaj7", "V7", "imaj7" (the screen's lower-case slots) */
static void ct_bar_roman(const ct_bar_t *b, char *out, uint32_t cap)
{
    uint32_t rel;
    if (!cap) return;
    out[0] = 0;
    if (!b || b->root > 11u || b->quality >= CT_Q_COUNT) return;
    rel = CT_QUAL[b->quality].rel;
    if (b->ext > CT_EXT_NONE && b->ext < CT_EXT_COUNT)
        rel |= (1u << (CT_EXT[b->ext].a % 12u)) | (CT_EXT[b->ext].b ? 1u << (CT_EXT[b->ext].b % 12u) : 0u);
    cn_numeral(ct.key_root, CT_SCALE_MASK[ct.scale % CT_SCALE_COUNT], b->root, rel, 1, out, cap);
}

static void ct_sync_anchor(void)
{
    const ct_bar_t *b = &ct.bar[ct.focus];
    if (b->root > 11u) { ct.base_valid = 0; return; }
    ct.base_root = b->root;
    ct.base_kind = CT_QUAL[b->quality % CT_Q_COUNT].minor ? 1u
                 : ((b->quality == CT_Q_SUS4 || b->quality == CT_Q_SUS2 || b->quality == CT_Q_7SUS4) ? 2u : 0u);
    ct.base_valid = 1u;
}

/* Smooth voice leading across Spine bars: pin the chord's bass note (c[0]) so root/slash-bass
   identity is never broken, and pick the upper-voice inversion and octave nearest the previous
   bar's upper voices, with a soft quadratic spring outside the home valley [48..66] (ported from
   canon engine/theory/src/voiceleading.rs) so long loops stay warm and never drift. */
static void ct_voice_lead(uint8_t *c, uint32_t k, const uint8_t *prev, uint32_t pn)
{
    uint8_t best[4], cand[4];
    int32_t bcost = 0x7FFFFFFF, inv, oct, bass;
    uint32_t j, u, pu_off;
    if (k <= 1u || !pn) return;
    bass = (int32_t)c[0];
    u = k - 1u;
    pu_off = pn > 1u ? 1u : 0u;
    for (inv = 0; inv < (int32_t)u; inv++)
        for (oct = -1; oct <= 1; oct++) {
            int32_t cost = 0, ok = 1;
            cand[0] = (uint8_t)bass;
            for (j = 0; j < u; j++) {
                int32_t v = (int32_t)c[1u + j] + 12 * oct + (j < (uint32_t)inv ? 12 : 0);
                if (v <= bass || v < 43 || v > 76) ok = 0;
                cand[1u + j] = (uint8_t)(v < 0 ? 0 : v > 127 ? 127 : v);
            }
            if (!ok) continue;
            ct_sort4(cand + 1u, u);
            for (j = 0; j < u; j++) {
                uint32_t pi = pu_off + j;
                int32_t d = (int32_t)cand[1u + j] - (int32_t)prev[pi < pn ? pi : pn - 1u];
                int32_t g = (int32_t)cand[1u + j] - 57;
                if (d < 0) d = -d;
                if (g < 0) g = -g;
                g = g > 9 ? g - 9 : 0;
                cost += d * 14 + g * g;
            }
            if (cost < bcost) {
                bcost = cost;
                for (j = 0; j < k; j++) best[j] = cand[j];
            }
        }
    if (bcost != 0x7FFFFFFF)
        for (j = 0; j < k; j++) c[j] = best[j];
}

/* Push the 16-bar Harmonic Spine into Track 1's 64-step sequencer (4 beats per bar,
   so 16 * 4 = 64 = NSTEP). Rate selects 1/2 BAR, 1 BAR (default), or 2 BAR per cell. */
UI_SMALL static void ct_sync_to_seq(void)
{
    track_t *t = &trk[0];
    uint32_t b, bt, bars = ct_loop_len(), prev_n = 0;
    uint8_t prev_v[4];

    fm1_irq_off();
    t->p[P_VOICE] = V_POLY;    /* CHORD track is always polyphonic, even on mono/bass presets */
    t->p[P_SDIV] = (int16_t)CT_RATE_SDIV[ct.rate % 3u];
    t->p[P_SLEN] = (int16_t)(bars * 4u);
    t->p[P_SGATE] = 118;       /* lush sustained chords */
    for (b = 0; b < CT_BARS; b++) {
        const ct_bar_t *eb = ct_effective_bar(b);
        int is_hold = ct.bar[b].root == CT_HOLD;
        uint8_t notes[4];
        uint32_t n = eb ? ct_voice(eb, notes, 0) : 0u, i;
        const ct_pat_t *pt = &CT_PAT[ct.bar[b].pat % CT_PAT_COUNT];
        if (n && !is_hold) {
            if (prev_n)
                ct_voice_lead(notes, n, prev_v, prev_n);
            prev_n = n;
            for (i = 0; i < n; i++) prev_v[i] = notes[i];
        } else if (n && is_hold && prev_n) {
            n = prev_n;
            for (i = 0; i < n; i++) notes[i] = prev_v[i];
        } else if (!n) {
            prev_n = 0;
        }
        for (bt = 0; bt < 4u; bt++) {
            step_t *s = &t->step[b * 4u + bt];
            s->flags = 0;
            s->lvl = 0;
            s->rat = 0;
            s->vel = 96;
            if (!n) {
                s->time = ST_REST;
                s->n = 0;
            } else if (is_hold && bt == 0u) {
                s->time = ST_TIE;
                s->n = 0;
            } else if ((pt->hit >> bt) & 1u) {
                s->time = ST_NOTE;
                s->n = (uint8_t)n;
                for (i = 0; i < n; i++) s->note[i] = notes[i];
            } else if ((pt->tie >> bt) & 1u) {
                s->time = ST_TIE;
                s->n = 0;
            } else {
                s->time = ST_REST;
                s->n = 0;
            }
        }
    }
    fm1_irq_on();
}

UI_SMALL static void ct_preview_stop(void)
{
    uint32_t i;
    if (!ct.prev_n) return;
    fm1_irq_off();
    for (i = 0; i < ct.prev_n; i++) trk_note_off(&trk[0], ct.prev_notes[i]);
    fm1_irq_on();
    ct.prev_n = 0;
    ct.preview_off_ms = 0;
}

UI_SMALL static void ct_preview_focus(void)
{
    uint8_t notes[4];
    uint32_t n, i;
    if (song.playing) return;
    ct_preview_stop();
    n = ct_voice_bar(ct.focus, notes);
    if (!n) return;
    fm1_irq_off();
    for (i = 0; i < n; i++) {
        trk_note_on(&trk[0], notes[i], 96);
        ct.prev_notes[i] = notes[i];
    }
    fm1_irq_on();
    ct.prev_n = (uint8_t)n;
    ct.preview_off_ms = fm1_ms + 550u;
}

UI_SMALL static void ct_trk_init(void)
{
    uint32_t i;
    if (ct.inited) return;
    memset(&ct, 0, sizeof ct);
    for (i = 0; i < CT_BARS; i++) ct.bar[i].root = CT_NO_CHORD;
    /* Classic C - Am - F - G starter spine */
    ct.bar[0].root = 0; ct.bar[0].quality = CT_Q_MAJ;
    ct.bar[1].root = 9; ct.bar[1].quality = CT_Q_MIN;
    ct.bar[2].root = 5; ct.bar[2].quality = CT_Q_MAJ;
    ct.bar[3].root = 7; ct.bar[3].quality = CT_Q_MAJ;
    ct.key_root = 0;
    ct.scale = CT_SCALE_MAJ;
    ct.rate = 1u;               /* 1 BAR per cell */
    ct.focus = 0;
    ct.inited = 1;
    ct_sync_anchor();
    ct_sync_to_seq();
}

static uint32_t ct_suggestions(uint32_t bar, uint8_t *roots, uint8_t *quals, uint32_t cap)
{
    uint8_t hq[8], hs[8], hr[8], tiv[CT_K_MAX], tq[CT_K_MAX];
    uint32_t len = 0, b = bar, n, i, out_n = 0, origin;
    while (b > 0 && len < 8u) {
        b--;
        if (ct.bar[b].root > 11u) continue;
        hr[len] = ct.bar[b].root;
        hq[len] = ct_qin(ct.bar[b].quality);
        len++;
    }
    if (!len) {
        hq[0] = ct.bar[bar].root < 12u ? ct_qin(ct.bar[bar].quality) : CT_Q_MAJ;
        hs[0] = 12u;
        len = 1u;
        origin = ct.bar[bar].root < 12u ? ct.bar[bar].root : ct.key_root;
    } else {
        hs[0] = 12u;
        for (i = 1; i < len; i++) hs[i] = ct_pc((int32_t)hr[i - 1u] - (int32_t)hr[i]);
        origin = ct.bar[bar].root < 12u ? ct.bar[bar].root : hr[0];
    }
    n = canon_m2_topk(hq, hs, (uint8_t)len, CT_K_MAX, tiv, tq);
    for (i = 0; i < n && out_n < cap; i++) {
        uint8_t r = ct_pc((int32_t)origin + (int32_t)tiv[i]), fq = ct_fit_q(r, tq[i]);
        if (fq == 0xFFu) continue;
        roots[out_n] = r;
        quals[out_n] = fq;
        out_n++;
    }
    return out_n;
}

/* The colours a played chord may get (the audition): out[0] the plain chord, then its family's usual
   tensions that sit in the scale and are not already chord tones, up to cap in all. CT_EXT[] indices:
   1 9, 2 b9, 3 #9, 4 11, 5 #11, 6 13, 7 b13. Major: 9, #11, 13; minor: 9, 11, 13 (dorian); dominant:
   9, 13, b9, #11, b13, #9; diminished / half-diminished: 11, 9; augmented: 9, #11; sus: 9, 13; a
   power chord stays bare. Returns the count. */
static uint32_t ct_ext_options(uint8_t root, uint8_t q, uint8_t *out, uint32_t cap)
{
    uint32_t n = 0;
    static const uint8_t P_MAJ[] = {1, 5, 6, 0}, P_MIN[] = {1, 4, 6, 0}, P_DOM[] = {1, 6, 2, 5, 7, 3, 0},
                         P_DIM[] = {4, 1, 0}, P_AUG[] = {1, 5, 0}, P_SUS[] = {1, 6, 0}, P_NONE[] = {0};
    const uint8_t *p;
    uint16_t rel = q < CT_Q_COUNT ? CT_QUAL[q].rel : 0x091u;
    switch (q) {
    case CT_Q_MAJ: case CT_Q_MAJ7: case CT_Q_6: p = P_MAJ; break;
    case CT_Q_MIN: case CT_Q_M7: case CT_Q_M6: case CT_Q_MMAJ7: p = P_MIN; break;
    case CT_Q_7: case CT_Q_7SUS4: case CT_Q_7B5: p = P_DOM; break;
    case CT_Q_DIM: case CT_Q_DIM7: case CT_Q_M7B5: p = P_DIM; break;
    case CT_Q_AUG: case CT_Q_AUG7: case CT_Q_AUGMAJ7: p = P_AUG; break;
    case CT_Q_SUS4: case CT_Q_SUS2: p = P_SUS; break;
    default: p = P_NONE; break;
    }
    if (cap) out[n++] = CT_EXT_NONE;
    for (; *p && n < cap; p++)
        if (!((rel >> (CT_EXT[*p].a % 12u)) & 1u) && ct_ext_fits(root, *p))
            out[n++] = *p;
    return n;
}

/* Key audition table (seq.c ct_kq / ct_kext / ct_kiv): for every root pitch class, the chord quality Canon
   ranks highest after the bars before the focused one, preferring one that fits the scale. One
   forward pass of the model over all 72 (root, quality) outputs, redone only when that context
   (focus, scale, key, the bars before the focus) changes. */
UI_SMALL static void ct_key_table(void)
{
    static uint32_t last = 0xFFFFFFFFu;
    uint8_t hq[8], hs[8], hr[8], iv[CM_K], q[CM_K], kq[12];
    uint16_t seen = 0;
    uint32_t len = 0, b = ct.focus, i, n, pass, origin,
             sig = 0x811C9DC5u ^ (ct.focus * 131u + ct.scale * 7u + ct.key_root * 1031u);
    for (i = 0; i < ct.focus && i < CT_BARS; i++)
        sig = (sig ^ ((uint32_t)ct.bar[i].root << 8 | ct.bar[i].quality)) * 16777619u;
    if (sig == last) return;
    last = sig;

    while (b > 0 && len < 8u) {          /* the history, newest first (as ct_suggestions) */
        b--;
        if (ct.bar[b].root > 11u) continue;
        hr[len] = ct.bar[b].root;
        hq[len] = ct_qin(ct.bar[b].quality);
        len++;
    }
    hs[0] = 12u;
    if (!len) {                          /* nothing before it: hear it after the key's tonic chord */
        hq[0] = CT_MINOR_KEY() ? CT_Q_MIN : CT_Q_MAJ;
        len = 1u;
        origin = ct.key_root;
    } else {
        for (i = 1; i < len; i++) hs[i] = ct_pc((int32_t)hr[i - 1u] - (int32_t)hr[i]);
        origin = hr[0];                  /* the model's intervals are up from the newest chord */
    }
    n = canon_m2_topk(hq, hs, (uint8_t)len, CM_K, iv, q);
    for (pass = 0; pass < 2u; pass++)    /* best fitting the scale, else best at all */
        for (i = 0; i < n; i++) {
            uint8_t r = ct_pc((int32_t)origin + (int32_t)iv[i]), fq = ct_fit_q(r, q[i]);
            if ((seen >> r) & 1u) continue;
            if (pass == 0u && fq == 0xFFu) continue;
            kq[r] = pass == 0u ? fq : (q[i] < CT_QM ? q[i] : CT_Q_MAJ);
            seen |= (uint16_t)(1u << r);
        }
    for (i = 0; i < 12u; i++)
        if (!((seen >> i) & 1u)) kq[i] = CT_Q_MAJ;
    {
        uint8_t ke[12][CT_KOPT], kno[12], kn[12][CT_KOPT], kiv[12][CT_KOPT][4];
        for (i = 0; i < 12u; i++) {                   /* the colour options, and the tones as the key sounds them */
            uint32_t o;
            kno[i] = (uint8_t)ct_ext_options((uint8_t)i, kq[i], ke[i], CT_KOPT);
            for (o = 0; o < kno[i]; o++) {
                ct_bar_t t;
                t.root = (uint8_t)i; t.quality = kq[i]; t.ext = ke[i][o]; t.inv = CT_INV_ROOT;
                kn[i][o] = (uint8_t)ct_tones(&t, kiv[i][o]);
            }
        }
        fm1_irq_off();
        for (i = 0; i < 12u; i++) {
            uint32_t o, j;
            ct_kq[i] = kq[i];
            for (o = 0; o < kno[i]; o++) {
                ct_kext[i][o] = ke[i][o];
                ct_kn[i][o] = kn[i][o];
                for (j = 0; j < kn[i][o]; j++) ct_kiv[i][o][j] = kiv[i][o][j];
            }
            ct_kno[i] = kno[i];
        }
        fm1_irq_on();
    }
}

static int ct_wrap(int cur, int delta, int count)
{
    int next;
    if (count <= 0) return 0;
    if (cur < 0) return delta > 0 ? 0 : count - 1;
    next = (cur + (delta > 0 ? 1 : -1)) % count;
    return next < 0 ? next + count : next;
}

/* 1: no Canon screen, Track 1 is SLOOP's own synth track (the host tests of SLOOP's Track 1 pages;
   the device never sets it) */
static uint8_t ct_off;

CT_ENTRY UI_SMALL static int ct_trk_active(void)
{
    if (ct_off) return 0;
    int at_home = ui.home || (cur_page()->scope == SC_TRK);
    return song.sel == 0u && at_home && !ui.menu && !on_song_page() &&
           !vis_shown() && !rec_wait && !ft_on && ui.layer == LY_PLAY && !ui.hold_kind;
}

CT_ENTRY UI_SMALL static int ct_trk_was_drawn(void) { return ct.was_drawn; }
CT_ENTRY UI_SMALL static void ct_trk_clear_drawn(void) { ct.was_drawn = 0; ct.edit_mode = 0; ct.seq_mode = 0; ct.rec_mode = 0; ct.list_mode = 0; ct.list_sticky = 0; ct.list_hide_ms = 0; }

/* Hear any chord on Track 1 for a moment (stopped only: playing, the sequencer has the track) */
UI_SMALL static void ct_preview_chord(const ct_bar_t *b)
{
    uint8_t notes[4];
    uint32_t n, i;
    if (song.playing) return;
    ct_preview_stop();
    n = ct_voice(b, notes, 0);
    if (!n) return;
    fm1_irq_off();
    for (i = 0; i < n; i++) {
        trk_note_on(&trk[0], notes[i], 96);
        ct.prev_notes[i] = notes[i];
    }
    fm1_irq_on();
    ct.prev_n = (uint8_t)n;
    ct.preview_off_ms = fm1_ms + 550u;
}

/* The SEL list: every option for the focused bar after the bars before it (the same context as the key audition),
   in tiers, Safe -> Color -> Bold, each tier most probable first. Tiers are the deck picker's: a chord the deck
   picked (canon_m2_deck) keeps its band; any other takes its band from its gap to the model's best chord (the
   deck's own thresholds: <= CM_D_SAFE Safe, <= CM_D_COLOR_EXT Color, past that Bold). In a key the chords that
   fit its scale (ct_fit_q: the key's diminished chord stands for the model's minor on its root); after the model's
   own, every other chord of the editor's 19 qualities that the key holds, as Bold (the model has no word for them).
   CHROM: the model's 72, and the rest while room lasts. */
/* a chord's band, 0 Safe / 1 Color / 2 Bold: the deck's own when the deck picked it (iv, mq), else its gap d to
   the model's best (CM_D_SAFE, CM_D_COLOR_EXT) */
static uint32_t ct_band(int32_t d, uint32_t iv, uint32_t mq, const uint8_t *div, const uint8_t *dq, const uint8_t *dtr,
                        uint32_t nd)
{
    uint32_t b;
    for (b = 0; b < nd; b++)
        if (div[b] == iv && dq[b] == mq) return dtr[b];
    return d <= CM_D_SAFE ? 0u : (d <= CM_D_COLOR_EXT ? 1u : 2u);
}

/* all 0: SUGGEST (above), with Canon reharm taste (stepwise/chromatic bass bonus on Color/Bold,
   anti-ping-pong against A-B-A loops, and turnaround/bridge pull into the next bar when present).
   all 1: BROWSE, every chord the key holds, by root up from the key's tonic, each root's
   qualities in the editor's order (CHROM: the model's six and the diminished), each with the model's band for it
   as SUGGEST shows it (the diminished and half-diminished as the minor and m7 on their root, ct_fit_q; a quality
   the model has no word for: Bold). */
UI_SMALL static void ct_list_build(int all)
{
    uint8_t hq[8], hs[8], hr[8], iv[CM_K], q[CM_K], div[5], dq[5], dtr[5], tr[CT_LIST_MAX], cr[CT_LIST_MAX], cq[CT_LIST_MAX];
    int32_t lg[CM_K], cs[CT_LIST_MAX], lmax = -10000;
    uint32_t len = 0, b = ct.focus, i, j, n, nd, origin, nt = 0, t, r, next_r = CT_NO_CHORD, next_q = 0;
    while (b > 0 && len < 8u) {
        b--;
        if (ct.bar[b].root > 11u) continue;
        hr[len] = ct.bar[b].root;
        hq[len] = ct_qin(ct.bar[b].quality);
        len++;
    }
    hs[0] = 12u;
    if (!len) {
        hq[0] = CT_MINOR_KEY() ? CT_Q_MIN : CT_Q_MAJ;
        len = 1u;
        origin = ct.key_root;
    } else {
        for (i = 1; i < len; i++) hs[i] = ct_pc((int32_t)hr[i - 1u] - (int32_t)hr[i]);
        origin = hr[0];
    }
    nd = canon_m2_deck(hq, hs, (uint8_t)len, div, dq, dtr);
    canon_m2_scores(hq, hs, (uint8_t)len, lg);
    for (i = 0; i < CM_K; i++)                      /* the best chord that is not the last one again, as the deck's */
        if (!(i / CM_NQ == 0u && i % CM_NQ == hq[0] && hq[0] < CM_NQ) && lg[i] > lmax) lmax = lg[i];
    n = canon_m2_topk(hq, hs, (uint8_t)len, CM_K, iv, q);
    ct.list_n = 0;
    if (all) {
        for (r = 0; r < 12u; r++)
            for (i = 0; i < CT_Q_COUNT && ct.list_n < CT_LIST_MAX; i++) {
                uint8_t rr = ct_pc((int32_t)ct.key_root + (int32_t)r);
                uint32_t mq = i < CT_QM ? i : (i == CT_Q_DIM ? CT_Q_MIN : (i == CT_Q_M7B5 ? CT_Q_M7 : 0xFFu));
                uint32_t ri = ct_pc((int32_t)rr - (int32_t)origin);
                if (ct.scale == CT_SCALE_CHROM && i >= CT_QM && i != CT_Q_DIM) continue;
                if (!ct_chord_fits(rr, (uint8_t)i)) continue;
                ct.list_r[ct.list_n] = rr; ct.list_q[ct.list_n] = (uint8_t)i;
                ct.list_t[ct.list_n] = (uint8_t)(mq == 0xFFu ? 2u :
                                       ct_band(lmax - lg[ri * CM_NQ + mq], ri, mq, div, dq, dtr, nd));
                ct.list_n++;
            }
        return;
    }
    /* Next chord after focus (or loop wrap to bar 0) for bridge / turnaround scoring. */
    {
        uint32_t lb = ct_loop_len();
        for (b = ct.focus + 1u; b < lb; b++)
            if (ct.bar[b].root < 12u) { next_r = ct.bar[b].root; next_q = ct.bar[b].quality; break; }
        if (next_r == CT_NO_CHORD && ct.focus > 0u && ct.bar[0].root < 12u) {
            next_r = ct.bar[0].root; next_q = ct.bar[0].quality;
        }
    }
    for (i = 0; i < n && nt < CT_LIST_MAX; i++) {
        uint8_t fq, band;
        int32_t sc = lg[iv[i] * CM_NQ + q[i]];
        r = ct_pc((int32_t)origin + (int32_t)iv[i]);
        fq = ct_fit_q((uint8_t)r, q[i]);
        if (fq == 0xFFu) continue;
        band = (uint8_t)ct_band(lmax - sc, iv[i], q[i], div, dq, dtr, nd);
        if (band >= 1u) {                           /* Canon reharm.rs: stepwise/chromatic bass lift on Color/Bold */
            uint32_t bs = iv[i] <= 6u ? iv[i] : 12u - iv[i];
            sc += bs == 1u ? 5 : bs == 2u ? 4 : bs == 5u ? 2 : bs == 0u ? -2 : 0;
        }
        if (len >= 2u && r == hr[1] && ct_qin(fq) == hq[1])
            sc -= 13;                               /* anti-ping-pong (A -> B -> A) */
        if (next_r < 12u) {                         /* bridge / turnaround pull into next bar */
            uint32_t tn = (next_r + 12u - r) % 12u, ns = tn <= 6u ? tn : 12u - tn;
            if (r == next_r && fq == next_q) sc -= 10;
            else if (tn == 5u) sc += (fq == CT_Q_7 || fq == CT_Q_7SUS4) ? 9 : 6;
            else if (ns == 1u) sc += 5;
            else if (ns == 2u) sc += 3;
        }
        /* Insertion-sort by adjusted score descending (stable on ties). */
        j = nt++;
        while (j > 0u && cs[j - 1u] < sc) {
            cr[j] = cr[j - 1u]; cq[j] = cq[j - 1u]; tr[j] = tr[j - 1u]; cs[j] = cs[j - 1u];
            j--;
        }
        cr[j] = (uint8_t)r; cq[j] = fq; tr[j] = band; cs[j] = sc;
    }
    for (t = 0; t < 3u; t++)                        /* (a stable sort into the tiers, the first CT_SUG_PER of each) */
        for (i = 0, r = 0; i < nt; i++)
            if (tr[i] == t && r < CT_SUG_PER) {
                ct.list_r[ct.list_n] = cr[i]; ct.list_q[ct.list_n] = cq[i]; ct.list_t[ct.list_n] = (uint8_t)t;
                ct.list_n++;
                r++;
            }
}

/* VARIATIONS (KNOB 3): the base chord's relatives that fit the key (major: M, maj7, 7 and the relative m7; minor:
   m, m7 and the relative maj7; sus: sus4, M, 7, maj7), each plain (Safe) then with each colour tone it holds
   (Color). The base stays as it was when the list opened, so the list does not move under the knob. */
UI_SMALL static void ct_list_build_var(void)
{
    uint8_t rr[4], qq[4];
    uint32_t rn, i, e;
    if (ct.bar[ct.focus].root > 11u) {
        ct.base_root = ct.key_root;
        ct.base_kind = CT_MINOR_KEY() ? 1u : 0u;
        ct.base_valid = 1u;
    } else if (!ct.base_valid) {
        ct_sync_anchor();
    }
    for (i = 0; i < 4u; i++) rr[i] = ct.base_root;
    if (ct.base_kind == 0u) {
        qq[0] = CT_Q_MAJ; qq[1] = CT_Q_MAJ7; qq[2] = CT_Q_7; qq[3] = CT_Q_M7;
        rr[3] = (uint8_t)((ct.base_root + 9u) % 12u);
        rn = 4u;
    } else if (ct.base_kind == 1u) {
        qq[0] = CT_Q_MIN; qq[1] = CT_Q_M7; qq[2] = CT_Q_MAJ7;
        rr[2] = (uint8_t)((ct.base_root + 8u) % 12u);
        rn = 3u;
    } else {
        qq[0] = CT_Q_SUS4; qq[1] = CT_Q_MAJ; qq[2] = CT_Q_7; qq[3] = CT_Q_MAJ7;
        rn = 4u;
    }
    ct.list_n = 0;
    for (i = 0; i < rn; i++) {
        if (!ct_chord_fits(rr[i], qq[i])) continue;
        for (e = 0; e < CT_EXT_SINGLE && ct.list_n < CT_LIST_MAX; e++) {
            if (e > CT_EXT_NONE && !ct_ext_fits(rr[i], e)) continue;
            ct.list_r[ct.list_n] = rr[i]; ct.list_q[ct.list_n] = qq[i];
            ct.list_e[ct.list_n] = (uint8_t)e; ct.list_t[ct.list_n] = e ? 1u : 0u;
            ct.list_n++;
        }
    }
}

/* List kind groups: Spine (0..3), Chord Sculptor EDIT (4..7), Timing SEQ (8..11). */
static int ct_lk_sculpt(uint32_t kind) { return kind >= CT_LK_ROOT && kind <= CT_LK_INV; }
static int ct_lk_seq(uint32_t kind)    { return kind >= CT_LK_BAR && kind <= CT_LK_RATE; }
static int ct_lk_param(uint32_t kind)  { return kind >= CT_LK_ROOT; }

/* the list `kind` built for the focused bar, the highlight on the bar's own chord (VARIATIONS: with its colour
   tone), or on none (0xFF: the first turn lands on the first or the last row). Sculptor and SEQ lists highlight
   the value that knob already holds. */
UI_SMALL static void ct_list_fill(uint32_t kind)
{
    uint32_t i;
    const ct_bar_t *b = &ct.bar[ct.focus];
    ct.list_kind = (uint8_t)kind;
    ct.list_top = 0;
    if (ct_lk_param(kind)) {
        static const uint8_t N_TBL[] = {14u, CT_Q_COUNT, CT_EXT_COUNT, CT_INV_COUNT,
                                        3u, CT_PAT_COUNT, CT_BARS + 1u, 3u};
        uint32_t n = N_TBL[kind - CT_LK_ROOT], sel;
        if (n > CT_LIST_MAX) n = CT_LIST_MAX;
        for (i = 0; i < n; i++) {
            ct.list_r[i] = (uint8_t)(kind == CT_LK_ROOT && i == 12u ? CT_HOLD :
                                     kind == CT_LK_ROOT && i == 13u ? CT_NO_CHORD : i);
            ct.list_t[i] = 3u;
        }
        ct.list_n = (uint8_t)n;
        if (kind == CT_LK_ROOT) sel = b->root < 12u ? b->root : (b->root == CT_HOLD ? 12u : 13u);
        else if (kind == CT_LK_QUAL) sel = b->quality < n ? b->quality : 0u;
        else if (kind == CT_LK_EXT) sel = b->ext < n ? b->ext : 0u;
        else if (kind == CT_LK_INV) sel = b->inv < n ? b->inv : 0u;
        else if (kind == CT_LK_BAR) sel = b->root < 12u ? 0u : (b->root == CT_HOLD ? 1u : 2u);
        else if (kind == CT_LK_PAT) sel = b->pat < n ? b->pat : 0u;
        else if (kind == CT_LK_LEN) sel = ct.loop_bars < n ? ct.loop_bars : 0u;
        else sel = ct.rate < n ? ct.rate : 1u;
        ct.list_sel = (uint8_t)sel;
        return;
    }
    if (kind == CT_LK_SCALE) {                      /* KNOB 4: the scales, the highlight on the current one */
        for (i = 0; i < CT_SCALE_COUNT; i++) { ct.list_r[i] = (uint8_t)i; ct.list_t[i] = 3u; }
        ct.list_n = CT_SCALE_COUNT;
        ct.list_sel = ct.scale;
        return;
    }
    if (kind == CT_LK_VAR) ct_list_build_var();
    else ct_list_build(kind == CT_LK_ALL);
    ct.list_sel = 0xFFu;
    for (i = 0; i < ct.list_n; i++)
        if (b->root == ct.list_r[i] && b->quality == ct.list_q[i] && (kind != CT_LK_VAR || b->ext == ct.list_e[i])) {
            ct.list_sel = (uint8_t)i;
            break;
        }
}

/* a list position's tier: 0 Safe, 1 Color, 2 Bold (ct_list_build) */
static uint32_t ct_list_tier(uint32_t i) { return i < ct.list_n ? ct.list_t[i] : 2u; }

UI_SMALL static void ct_list_close(void)
{
    ct.list_mode = 0;
    ct.list_sticky = 0;
    ct.list_hide_ms = 0;
    ui.force = 1;
}

/* Reset the overlay auto-hide clock (sticky SEL lists ignore it). */
UI_SMALL static void ct_list_touch(void)
{
    if (ct.list_mode && !ct.list_sticky)
        ct.list_hide_ms = fm1_ms + CT_OPTS_HIDE_MS;
}

/* Open the list `kind` on the bar's current chord (or, in the Sculptor, on this knob's current value). sticky:
   SEL (no timeout); else a knob's overlay. A knob turned while another knob's list is up swaps the list in (the
   modal stays as it was opened). The Spine's lists and the Sculptor's lists do not open on each other's screen. */
UI_SMALL static void ct_list_open(int sticky, uint32_t kind)
{
    if (!ct.inited) ct_trk_init();
    if (ct.edit_mode) { if (!ct_lk_sculpt(kind)) return; }
    else if (ct.seq_mode) { if (!ct_lk_seq(kind)) return; }
    else if (ct_lk_param(kind)) return;
    if (ct.list_mode) {
        if (ct.list_kind != kind) { ct_list_fill(kind); ui.force = 1; }
        return;
    }
    ct_list_fill(kind);                         /* (highlight starts on the bar's own chord) */
    ct.list_mode = 1;
    ct.list_sticky = sticky ? 1u : 0;
    ct.list_hide_ms = 0;
    if (!sticky) ct_list_touch();
    ui.force = 1;
}

/* Write the highlighted option into the focused bar, now (not preview-then-confirm). Stopped, it also sounds. */
UI_SMALL static void ct_list_apply_sel(void)
{
    ct_bar_t nb;
    uint32_t i = ct.list_sel;
    if (!ct.list_mode || i >= ct.list_n) return;
    if (ct_lk_param(ct.list_kind)) {
        ct_bar_t *b = &ct.bar[ct.focus];
        uint8_t v = ct.list_r[i];
        if (ct.list_kind == CT_LK_ROOT) {
            b->root = v;                            /* C..B, CT_HOLD ("=="), or CT_NO_CHORD ("-") */
            if (b->quality >= CT_Q_COUNT) b->quality = CT_Q_MAJ;
            ct_sync_anchor();
        } else if (ct_lk_sculpt(ct.list_kind)) {
            if (b->root > 11u) {                    /* (an empty / hold bar: a chord on the key, then this knob's value) */
                b->root = ct.key_root;
                if (b->quality >= CT_Q_COUNT) b->quality = CT_Q_MAJ;
            }
            if (ct.list_kind == CT_LK_QUAL) { if (v < CT_Q_COUNT) b->quality = v; ct_sync_anchor(); }
            else if (ct.list_kind == CT_LK_EXT) { if (v < CT_EXT_COUNT) b->ext = v; }
            else if (v < CT_INV_COUNT) { b->inv = v; }
        } else if (ct.list_kind == CT_LK_BAR) {
            if (v == 0u) {
                if (b->root > 11u) b->root = ct.key_root;
                if (b->quality >= CT_Q_COUNT) b->quality = CT_Q_MAJ;
            } else {
                b->root = v == 1u ? CT_HOLD : CT_NO_CHORD;
            }
            ct_sync_anchor();
        } else if (ct.list_kind == CT_LK_PAT) {
            if (v < CT_PAT_COUNT) b->pat = v;
        } else if (ct.list_kind == CT_LK_LEN) {
            ct.loop_bars = v <= CT_BARS ? v : 0u;
        } else if (ct.list_kind == CT_LK_RATE) {
            ct.rate = v < 3u ? v : 1u;
        }
        ct_sync_to_seq();
        if (ct.list_kind != CT_LK_LEN && ct.list_kind != CT_LK_RATE) ct_preview_focus();
        ui.force = 1;
        return;
    }
    if (ct.list_kind == CT_LK_SCALE) {              /* (KNOB 4: the scale; the bars stay as they are) */
        ct.scale = ct.list_r[i];
        ui.force = 1;
        return;
    }
    nb.root = ct.list_r[i];
    nb.quality = ct.list_q[i];
    nb.ext = ct.list_kind == CT_LK_VAR ? ct.list_e[i] : CT_EXT_NONE;
    nb.inv = ct.list_kind == CT_LK_VAR ? ct.bar[ct.focus].inv : CT_INV_ROOT;   /* (a variation keeps the voicing) */
    nb.pat = ct.bar[ct.focus].pat;                  /* keep the bar's rhythm pattern */
    ct.bar[ct.focus] = nb;
    if (ct.list_kind != CT_LK_VAR) ct_sync_anchor();   /* (VARIATIONS: the base stays, the list with it) */
    ct_sync_to_seq();
    ct_preview_focus();                         /* (no-op while playing: the sequencer already has the bar) */
    ui.force = 1;
}

/* any knob / SELECT in the list: one row down (clockwise) or up, wrapping; from no highlight, the first or the last
   row. Applied live. */
UI_SMALL static void ct_list_step_all(int dir)
{
    if (!ct.list_n) return;
    ct.list_sel = (uint8_t)ct_wrap(ct.list_sel < ct.list_n ? (int)ct.list_sel : -1, dir, (int)ct.list_n);
    ct_list_apply_sel();
}

/* SEL: open a sticky list (no timeout), or dismiss immediately if it is already open (overlay or sticky). */
CT_ENTRY UI_SMALL static void ct_trk_toggle_list(void)
{
    if (!ct.inited) ct_trk_init();
    if (ct.edit_mode || ct.seq_mode) {                /* (EDIT / SEQ: SEL dismisses its list and stays there) */
        if (ct.list_mode) ct_list_close();
        return;
    }
    if (ct.list_mode) ct_list_close();
    else ct_list_open(1, CT_LK_SUG);
}

/* EDIT in the list: the highlighted chord into the focused bar (as a knob's detent does), then on to the next bar
   (its list) */
UI_SMALL static int ct_apply_list(void)
{
    if (!ct.list_mode || !ct.list_n) return 0;
    if (ct_lk_param(ct.list_kind)) return 0;          /* (already written as the knob turned: EDIT leaves the view) */
    if (ct.list_kind == CT_LK_SCALE) { ct_list_close(); return 1; }   /* (the scale is set as the knob turns) */
    if (ct.list_sel >= ct.list_n) ct.list_sel = 0;
    ct_list_apply_sel();
    ct.focus = (uint8_t)((ct.focus + 1u) % CT_BARS);
    ct_sync_anchor();
    ct_list_fill(ct.list_kind);
    ui.force = 1;
    return 1;
}

/* Hold a key (its chord sounding, the now-playing screen up) and tap EDIT: that chord, colour and
   all, goes into the focused bar, and the focus steps to the next bar (a progression, bar by bar).
   Once per press of the key (both EDIT paths may see one tap). Returns 1 if it took the tap. */
UI_SMALL static int ct_apply_held(void)
{
    static uint8_t done_seq;
    uint8_t seq;
    ct_bar_t ab;
    uint32_t held;
    fm1_irq_off();
    held = ct_aud_keys;
    seq = ct_aud_seq;
    ab.root = ct_aud_root % 12u;
    ab.quality = ct_aud_q < CT_Q_COUNT ? ct_aud_q : CT_Q_MAJ;
    ab.ext = ct_aud_ext < CT_EXT_COUNT ? ct_aud_ext : CT_EXT_NONE;
    fm1_irq_on();
    ab.inv = CT_INV_ROOT;
    ab.pat = ct.bar[ct.focus].pat;
    if (!held || ct.edit_mode || ct.seq_mode || ct.rec_mode) return 0;
    if (seq == done_seq) return 1;                    /* (this press is in already: swallow the second path) */
    done_seq = seq;
    ct.bar[ct.focus] = ab;
    ct_sync_anchor();
    ct_sync_to_seq();
    ct.focus = (uint8_t)((ct.focus + 1u) % CT_BARS);
    ct_sync_anchor();
    ui.force = 1;
    return 1;
}

/* A tap of EDIT on the Canon track (ui_input.c layer_tap). A held key's chord, or the SEL list's
   highlight, goes into the bar; else the tap opens / closes the Chord Sculptor. A second tap within
   400 ms undoes the first and returns 0: the caller then runs SLOOP's own EDIT (its sound pages). */
CT_ENTRY UI_SMALL static int ct_trk_edit_tap(void)
{
    static uint32_t last_ms;
    static uint8_t last_ok, prev_edit;
    static ct_bar_t prev_bar;
    if (!ct.inited) ct_trk_init();
    if (ct_apply_held() || ct_apply_list()) { last_ok = 0; return 1; }
    if (last_ok && fm1_ms - last_ms < 400u) {          /* double tap: put the first tap back, SLOOP's EDIT */
        last_ok = 0;
        ct.edit_mode = prev_edit;
        ct.bar[ct.focus] = prev_bar;
        ct_list_close();
        ct_sync_anchor();
        ct_sync_to_seq();
        ui.force = 1;
        return 0;
    }
    last_ok = 1;
    last_ms = fm1_ms;
    prev_edit = ct.edit_mode;
    prev_bar = ct.bar[ct.focus];
    ct.edit_mode = (uint8_t)!ct.edit_mode;
    if (ct.edit_mode) { ct.seq_mode = 0; ct.rec_mode = 0; }
    ct_list_close();
    /* (an empty bar opens empty: ROOT "-"; K1, a key or another knob gives it a chord) */
    ui.force = 1;
    return 1;
}

/* A tap of SEQ on the Canon track (ui_input.c layer_tap): opens / closes the Canon Timing & Rhythm view.
   A second tap within 400 ms undoes the first and returns 0 so SLOOP's own SEQ pages open. */
CT_ENTRY UI_SMALL static int ct_trk_seq_tap(void)
{
    static uint32_t last_ms;
    static uint8_t last_ok, prev_seq;
    if (!ct.inited) ct_trk_init();
    if (last_ok && fm1_ms - last_ms < 400u) {
        last_ok = 0;
        ct.seq_mode = prev_seq;
        ct_list_close();
        ui.force = 1;
        return 0;
    }
    last_ok = 1;
    last_ms = fm1_ms;
    prev_seq = ct.seq_mode;
    ct.seq_mode = (uint8_t)!ct.seq_mode;
    if (ct.seq_mode) ct.edit_mode = 0;
    ct_list_close();
    ui.force = 1;
    return 1;
}

/* REC on the Canon track: arm / stop chord-progression recording. The first chord played replaces the
   Spine progression (bars 0..15); stopped records bar-by-bar, playing records live on the current bar
   and automatically writes HOLD ("==") when a chord key is held across a barline. */
CT_ENTRY UI_SMALL static int ct_trk_rec_tap(void)
{
    if (!ct.inited) ct_trk_init();
    if (ct.rec_mode) {
        ct.rec_mode = 0;
        ui.force = 1;
        return 1;
    }
    ct.edit_mode = 0;
    ct.seq_mode = 0;
    ct_list_close();
    ct.rec_mode = 1u;
    ct.focus = 0;
    fm1_irq_off();
    ct.rec_last_seq = ct_aud_seq;
    fm1_irq_on();
    ct.rec_last_bar = 0xFFu;
    ui.force = 1;
    return 1;
}

CT_ENTRY UI_SMALL static int ct_trk_rec_on(void) { return ct.rec_mode != 0u; }

CT_ENTRY UI_SMALL static void ct_trk_tick(void)
{
    if (ct_off) { ct_klive = 0u; return; }
    if (!ct.inited) ct_trk_init();
    if (trk[0].p[P_VOICE] != V_POLY) trk[0].p[P_VOICE] = V_POLY;
    /* Spine view (including REC): Track 1's keys audition Canon's chord for their root (seq.c key_down) */
    if (ct_trk_active() && !ct.edit_mode && !ct.seq_mode) {
        ct_key_table();
        ct_klive = 1u;
    } else {
        ct_klive = 0u;
    }
    /* Canon progression recording: capture played chords (replace on first chord) */
    {
        static uint8_t was_play;
        if (ct.rec_mode == 2u && !was_play && song.playing) { ct.rec_mode = 0; ui.force = 1; }
        was_play = (uint8_t)(song.playing != 0u);
    }
    if (ct.rec_mode) {
        uint8_t seq;
        uint32_t held, i, pbar = (trk[0].seq_idx / 4u) % CT_BARS;
        ct_bar_t ab;
        fm1_irq_off();
        held = ct_aud_keys;
        seq = ct_aud_seq;
        ab.root = ct_aud_root % 12u;
        ab.quality = ct_aud_q < CT_Q_COUNT ? ct_aud_q : CT_Q_MAJ;
        ab.ext = ct_aud_ext < CT_EXT_COUNT ? ct_aud_ext : CT_EXT_NONE;
        fm1_irq_on();
        ab.inv = CT_INV_ROOT;
        ab.pat = 0;
        if (seq != ct.rec_last_seq && held) {
            uint32_t tb;
            ct.rec_last_seq = seq;
            if (ct.rec_mode == 1u) {
                for (i = 0; i < CT_BARS; i++) {
                    ct.bar[i].root = CT_NO_CHORD;
                    ct.bar[i].quality = CT_Q_MAJ;
                    ct.bar[i].ext = CT_EXT_NONE;
                    ct.bar[i].inv = CT_INV_ROOT;
                    ct.bar[i].pat = 0;
                }
                ct.rec_mode = 2u;
                if (!song.playing) ct.focus = 0;
            }
            tb = song.playing ? pbar : ct.focus;
            ct.bar[tb] = ab;
            ct.focus = (uint8_t)tb;
            ct_sync_anchor();
            ct_sync_to_seq();
            if (!song.playing) ct.focus = (uint8_t)((tb + 1u) % CT_BARS);
            ct.rec_last_bar = (uint8_t)pbar;
            ui.force = 1;
        } else if (song.playing && ct.rec_mode == 2u && pbar != ct.rec_last_bar) {
            ct.rec_last_bar = (uint8_t)pbar;
            if (held) {
                ct.bar[pbar].root = CT_HOLD;
                ct.bar[pbar].pat = 0;
                ct.focus = (uint8_t)pbar;
                ct_sync_to_seq();
                ui.force = 1;
            }
        }
    }
    if (ct.preview_off_ms && (int32_t)(fm1_ms - ct.preview_off_ms) >= 0)
        ct_preview_stop();
    /* OPTIONS overlay: hide after CT_OPTS_HIDE_MS of no knob / SELECT motion. Sticky SEL lists stay.
       UI-thread only (the same tick that fills the key table): playback and the clock are untouched. */
    if (ct.list_mode && !ct.list_sticky && ct.list_hide_ms &&
        (int32_t)(fm1_ms - ct.list_hide_ms) >= 0)
        ct_list_close();
}

/* Handle SELECT, KNOB 1..4, EDIT tap, and EDIT-mode keys when Track 1 Canon is active.
 * Returns 1 if it consumed the encoders/edit action. */
CT_ENTRY UI_SMALL static int ct_trk_handle_input(uint32_t *pressed_io)
{
    int32_t s;
    uint32_t k;
    (void)pressed_io;
    if (!ct_trk_active()) {
        ct.edit_mode = 0;
        ct.seq_mode = 0;
        ct.rec_mode = 0;
        if (ct.list_mode) ct_list_close();
        return 0;
    }
    if (!ct.inited) ct_trk_init();

    /* The list modal (SEL sticky, or a knob's overlay): SELECT steps the list on screen; each knob swaps in
       its own list and steps it. Each detent applies now. */
    if (ct.list_mode) {
        if ((s = panel_enc(EN_SELECT)) != 0 && ct.list_n) {
            ct_list_step_all(s);
            ct_list_touch();
        }
        goto knobs;                                   /* (a key does not retarget the bar while a list is up) */
    }

    /* (EDIT taps come through ct_trk_edit_tap: ui_input.c strips the layer buttons from pressed) */

    /* EDIT mode: tapping any of the 27 chromatic keys sets the focused bar's root */
    if (ct.edit_mode) {
        static uint32_t prev_keys;
        uint32_t now_k = fm1_in.notes, rising = now_k & ~prev_keys;
        prev_keys = now_k;
        if (rising) {
            for (k = 0; k < 27u; k++) {
                if (rising & (1u << k)) {
                    ct.bar[ct.focus].root = (uint8_t)((53u + k) % 12u);
                    if (ct.bar[ct.focus].quality >= CT_Q_COUNT) ct.bar[ct.focus].quality = CT_Q_MAJ;
                    ct_sync_anchor();
                    ct_sync_to_seq();
                    ct_preview_focus();
                    ui.force = 1;
                    break;
                }
            }
        }
    }

    /* SELECT: navigate selected chord bar (0..15) */
    if ((s = panel_enc(EN_SELECT)) != 0) {
        ct.focus = (uint8_t)ct_wrap((int)ct.focus, s, (int)CT_BARS);
        ct_sync_anchor();
        ct_preview_focus();
        ui.force = 1;
    }

    /* KNOB 1..4 */
knobs:
    for (k = 0; k < 4u; k++) {
        if ((s = panel_enc(EN_K1 + k)) == 0) continue;
        ct_list_open(0, ct.edit_mode ? CT_LK_ROOT + k : ct.seq_mode ? CT_LK_BAR + k : k);
        ct_list_step_all(s);
        ct_list_touch();
        ui.force = 1;
    }
    return 1;
}

/* Draw the 240x240 Canon CHORD track screen (in 3 bands fitting CV_MAX = 240x124). */
/* the colour of each pitch class the bar sounds: its interval's Canon family (0: not in the chord) */
static uint16_t ct_pc_cols(const ct_bar_t *b, uint16_t col[12])
{
    uint8_t iv[4];
    uint32_t n = ct_tones(b, iv), i;
    uint16_t pcs = 0;
    for (i = 0; i < 12u; i++) col[i] = 0;
    for (i = 0; i < n; i++) {
        uint32_t pc = (b->root + iv[i]) % 12u;
        col[pc] = CT_FAM_RGB(ct_ivfam(b->quality, iv[i], 0));
        pcs |= (uint16_t)(1u << pc);
    }
    return pcs;
}

/* An EDIT card's value: the large font when it fits the 108 px card, else the small one */
static void ct_card_val(int32_t x, int32_t y, const char *s, uint16_t c)
{
    char v[24];
    v[0] = 0;
    ct_cat(v, s, sizeof v);
    if (text_w(&FONT_L, v) <= 96) { cv_text(x, y, &FONT_L, v, c); return; }
    ct_fit(v, &FONT_S, 96);
    cv_text(x, y + 8, &FONT_S, v, c);
}

/* "pre" + the key ("KEY C MAJ"), "pre" + the focused bar's number ("BAR 12"): the screens' captions */
static void ct_key_str(char *buf, uint32_t sz, const char *pre)
{
    buf[0] = 0;
    ct_cat(buf, pre, sz);
    ct_cat(buf, CT_PCNAME[ct.key_root % 12u], sz);
    ct_cat(buf, " ", sz);
    ct_cat(buf, CT_SCALE_NAME[ct.scale % CT_SCALE_COUNT], sz);
}
static void ct_bar_str(char *buf, uint32_t sz, const char *pre)
{
    uint32_t bn = (uint32_t)ct.focus + 1u;
    char num[3] = {(char)(bn >= 10u ? '1' : '0' + bn), (char)(bn >= 10u ? '0' + bn - 10u : 0), 0};
    buf[0] = 0;
    ct_cat(buf, pre, sz);
    ct_cat(buf, num, sz);
}

static const char *ct_list_title(void)
{
    static const char *const T[] = {"SUGGEST", "ALL", "VARY", 0,
                                    "ROOT", "QUAL", "EXT", "INV",
                                    "BAR", "RHYTHM", "LOOP", "RATE"};
    if (ct.list_kind == CT_LK_SCALE) return CT_SCALE_NAME[ct.scale % CT_SCALE_COUNT];
    return ct.list_kind < (uint32_t)(sizeof T / sizeof T[0]) && T[ct.list_kind] ? T[ct.list_kind] : "SUGGEST";
}

/* One Sculptor or SEQ list row. *col is the row's colour. Returns 1 when the row is the current value. */
static int ct_param_label(uint32_t li, char *lab, uint32_t cap, uint16_t *col)
{
    uint8_t v = li < ct.list_n ? ct.list_r[li] : 0;
    const ct_bar_t *b = &ct.bar[ct.focus];
    lab[0] = 0;
    *col = C_WHITE;
    if (ct.list_kind == CT_LK_ROOT) {
        ct_cat(lab, v == CT_HOLD ? "==  HOLD" : v > 11u ? "-   REST" : CT_PCNAME[v], cap);
        if (v == CT_HOLD) *col = TE_COL[1];
        return b->root == v;
    }
    if (ct.list_kind == CT_LK_QUAL && v < CT_Q_COUNT) {
        char sym[12];
        sym[0] = 0;
        (void)cn_qual(CT_QUAL[v].rel, CNQ_SCR, sym, sizeof sym);
        if (!sym[0]) ct_cat(sym, "MAJ", sizeof sym);
        ct_cat(lab, sym, cap);
        ct_cat(lab, "  ", cap);
        ct_cat(lab, CT_QUAL[v].name, cap);
        *col = CT_FAM_RGB(ct_qfam(v));
        return b->quality == v;
    }
    if (ct.list_kind == CT_LK_EXT && v < CT_EXT_COUNT) {
        ct_cat(lab, CT_EXT[v].name, cap);
        if (v) *col = TE_COL[1];
        return b->ext == v;
    }
    if (ct.list_kind == CT_LK_INV && v < CT_INV_COUNT) {
        ct_cat(lab, CT_INV_NAME[v], cap);
        if (v && b->root < 12u && b->quality < CT_Q_COUNT) {
            ct_bar_t ib = *b;
            uint8_t bp;
            ib.inv = v;
            bp = ct_bar_bass_pc(&ib);
            ct_cat(lab, "/", cap);
            ct_cat(lab, CT_PCNAME[bp % 12u], cap);
        }
        if (v) *col = TE_COL[2];
        return b->inv == v;
    }
    if (ct.list_kind == CT_LK_BAR && v < 3u) {
        ct_cat(lab, CT_BMODE_NAME[v], cap);
        if (v == 1u) *col = TE_COL[1];
        else if (v == 2u) *col = C_GRAY;
        return (v == 0u && b->root < 12u) || (v == 1u && b->root == CT_HOLD) || (v == 2u && b->root == CT_NO_CHORD);
    }
    if (ct.list_kind == CT_LK_PAT && v < CT_PAT_COUNT) {
        ct_cat(lab, CT_PAT[v].name, cap);
        if (v) *col = TE_COL[1];
        return b->pat == v;
    }
    if (ct.list_kind == CT_LK_LEN) {
        if (!v) ct_cat(lab, "AUTO", cap);
        else {
            char num[3] = {(char)(v >= 10u ? '1' : '0' + v), (char)(v >= 10u ? '0' + v - 10u : 0), 0};
            ct_cat(lab, num, cap);
            ct_cat(lab, v == 1u ? " BAR" : " BARS", cap);
        }
        if (v) *col = TE_COL[0];
        return ct.loop_bars == v;
    }
    if (ct.list_kind == CT_LK_RATE && v < 3u) {
        ct_cat(lab, CT_RATE_NAME[v], cap);
        if (v != 1u) *col = TE_COL[2];
        return ct.rate == v;
    }
    return 0;
}

/* The list screen, Spine and Sculptor: every option for the focused bar in context (the chord before it, the one
   after it, the key). Spine rows are Safe -> Color -> Bold: the tier (S / C / B), the chord in its quality's
   family colour, its numeral. Sculptor rows are that knob's values. 8 rows of 22 px scroll with the highlight, a
   bar down the edge says where in the list; the bar's current value is marked NOW. */
UI_SMALL static void ct_draw_list(void)
{
    static const char *const TL[3] = {"S", "C", "B"};
    char nm[24], rn[16], buf[28];
    uint32_t band, i, cs = ct.list_sel < ct.list_n ? ct.list_sel : 0u;
    const uint32_t rows = 8u, top_y = 46u, rh = 22u;
    if (cs < ct.list_top) ct.list_top = (uint8_t)cs;
    if (cs >= ct.list_top + rows) ct.list_top = (uint8_t)(cs - rows + 1u);
    for (band = 0; band < 2u; band++) {
        int32_t oy = (int32_t)band * 120;               /* (each band draws everything, clipped to its rows) */
        cv_begin(240, 120, C_BLACK);
        cv_text(8, 6 - oy, &FONT_S, ct_list_title(), C_WHITE);
        ct_bar_str(buf, sizeof buf, "BAR ");
        cv_text(232 - text_w(&FONT_S, buf), 6 - oy, &FONT_S, buf, TE_COL[0]);
        {   /* the context: the chord before it */
            int32_t pb = -1, j;
            for (j = (int32_t)ct.focus - 1; j >= 0; j--)
                if (ct.bar[j].root != CT_NO_CHORD) { pb = j; break; }
            buf[0] = 0;
            if (pb >= 0) {
                ct_cat(buf, "AFTER ", sizeof buf);
                ct_bar_name(&ct.bar[pb], nm, sizeof nm);
                ct_cat(buf, nm, sizeof buf);
            } else {
                ct_cat(buf, "OPENING", sizeof buf);
            }
            if (ct.focus + 1u < CT_BARS && ct.bar[ct.focus + 1u].root != CT_NO_CHORD) {
                ct_cat(buf, "  NEXT ", sizeof buf);
                ct_bar_name(&ct.bar[ct.focus + 1u], nm, sizeof nm);
                ct_cat(buf, nm, sizeof buf);
            }
            cv_text(8, 24 - oy, &FONT_S, buf, C_GRAY);
            ct_key_str(buf, sizeof buf, "");
            cv_text(112, 6 - oy, &FONT_S, buf, C_GRAY);
        }
        for (i = 0; i < rows && ct.list_top + i < ct.list_n; i++) {
            uint32_t li = ct.list_top + i, t = ct_list_tier(li);
            int32_t y = (int32_t)(top_y + i * rh) - oy;
            ct_bar_t lb;
            int sel = li == ct.list_sel;
            uint16_t tc = t == 0u ? RGB(47, 211, 154) : (t == 1u ? RGB(255, 176, 32) : RGB(255, 77, 58));
            lb.root = ct.list_r[li]; lb.quality = ct.list_q[li];
            lb.ext = ct.list_kind == CT_LK_VAR ? ct.list_e[li] : CT_EXT_NONE; lb.inv = CT_INV_ROOT;
            if (sel) cv_rect(4, y, 232, (int32_t)rh - 2, RGB(44, 48, 58));
            if (ct_lk_param(ct.list_kind)) {            /* (EDIT / SEQ: this knob's values, no Safe / Color / Bold chip) */
                uint16_t lc;
                int now = ct_param_label(li, nm, sizeof nm, &lc);
                ct_fit(nm, &FONT_S, 170);
                cv_text(14, y + 2, &FONT_S, nm, lc);
                if (now) cv_text(196, y + 2, &FONT_S, "NOW", TE_COL[0]);
                continue;
            }
            if (ct.list_kind == CT_LK_SCALE) {           /* (KNOB 4: a scale per row; the highlight is the scale) */
                cv_text(32, y + 2, &FONT_S, CT_SCALE_NAME[ct.list_r[li] % CT_SCALE_COUNT], sel ? C_WHITE : C_GRAY);
                continue;
            }
            cv_rect(8, y + 2, 16, 16, tc);
            cv_text(12, y + 2, &FONT_S, TL[t], C_BLACK);
            ct_bar_name(&lb, nm, sizeof nm);
            cv_text(32, y + 2, &FONT_S, nm, CT_FAM_RGB(ct_qfam(lb.quality)));
            ct_bar_roman(&lb, rn, sizeof rn);
            cv_text(112, y + 2, &FONT_S, rn, sel ? C_WHITE : C_GRAY);
            if (ct.bar[ct.focus].root == lb.root && ct.bar[ct.focus].quality == lb.quality &&
                (ct.list_kind != CT_LK_VAR || ct.bar[ct.focus].ext == lb.ext))
                cv_text(196, y + 2, &FONT_S, "NOW", TE_COL[0]);
        }
        if (ct.list_n > rows) {                          /* where in the list: a bar down the right edge */
            int32_t th = (int32_t)(rows * rh) - 2, bh = th * (int32_t)rows / (int32_t)ct.list_n;
            cv_rect(237, (int32_t)top_y - oy, 2, th, RGB(44, 48, 58));
            cv_rect(237, (int32_t)top_y + th * (int32_t)ct.list_top / (int32_t)ct.list_n - oy, 2, bh < 4 ? 4 : bh, C_GRAY);
        }
        if (!ct.list_n) cv_text(8, (int32_t)top_y - oy, &FONT_S, "NO CHORD FITS THE SCALE", C_GRAY);
        {   /* position and keys */
            buf[0] = 0;
            ct_cat(buf, ct_lk_seq(ct.list_kind) ? "TURN  SEL:BACK  SEQ:EXIT" :
                        ct_lk_sculpt(ct.list_kind) ? "TURN  SEL:BACK  EDIT:EXIT" : "TURN:MOVE EDIT:SET SEL:BACK", sizeof buf);
            cv_text(8, 222 - oy, &FONT_S, buf, C_GRAY);
        }
        cv_blit(0, (uint32_t)oy);
    }
}

/* The now-playing screen: a Track 1 key held on the Spine view (seq.c key_down) shows the chord
   it sounds, by name, spelled out, as a numeral in the key, note by note, and on a 2-octave piano
   with the exact keys lit. The Spine comes back when no key holds a chord. */
UI_SMALL static void ct_draw_playing(const ct_bar_t *b, const uint8_t *nt, uint32_t n)
{
    char nm[24], rn[16], buf[28];
    const felucca_font_t *hf;
    uint32_t i, lo = 127u, start;
    int32_t w;

    /* Band A (y = 0..120): title, name, quality, key */
    cv_begin(240, 120, C_BLACK);
    cv_text(8, 8, &FONT_S, "NOW PLAYING", C_GRAY);
    ct_bar_roman(b, rn, sizeof rn);
    w = text_w(&FONT_S, rn) + 12;
    cv_rect(232 - w, 6, w, 20, CT_FAM_RGB(ct_qfam(b->quality)));
    cv_text(238 - w, 8, &FONT_S, rn, C_BLACK);

    ct_bar_name(b, nm, sizeof nm);
    hf = text_w(&FONT_L, nm) <= 224 ? &FONT_L : &FONT_S;
    ct_fit(nm, hf, 224);
    cv_text(120 - text_w(hf, nm) / 2, hf == &FONT_L ? 36 : 44, hf, nm, CT_FAM_RGB(ct_qfam(b->quality)));

    {
        const char *qn = b->quality < CT_Q_COUNT ? CT_QUAL[b->quality].name : "";
        cv_text(120 - text_w(&FONT_S, qn) / 2, 74, &FONT_S, qn, C_WHITE);
    }
    ct_key_str(buf, sizeof buf, "KEY ");
    cv_text(120 - text_w(&FONT_S, buf) / 2, 96, &FONT_S, buf, C_GRAY);
    cv_blit(0, 0);

    /* Band B (y = 120..240): the notes, the piano, the source */
    cv_begin(240, 120, C_BLACK);
    if (n > 4u) n = 4u;
    for (i = 0; i < n; i++) if (nt[i] < lo) lo = nt[i];
    {   /* note chips: the note ("D4") over its interval ("m3"), striped in the interval's family */
        int32_t cw = 50, gap = 6, x0 = 120 - ((int32_t)n * cw + ((int32_t)n - 1) * gap) / 2;
        uint32_t rootn = lo;
        for (i = 0; i < n; i++) if (nt[i] % 12u == b->root && nt[i] < rootn + 12u) { rootn = nt[i]; break; }
        for (i = 0; i < n; i++) {
            char nn[8];
            const char *il = "";
            int32_t x = x0 + (int32_t)i * (cw + gap);
            uint32_t iv = nt[i] >= rootn ? nt[i] - rootn : (nt[i] + 12u - rootn % 12u) % 12u;
            uint16_t fc = CT_FAM_RGB(ct_ivfam(b->quality, iv, &il));
            nn[0] = 0;
            ct_cat(nn, CT_PCNAME[nt[i] % 12u], sizeof nn);
            {
                char o[3] = {0, 0, 0};
                int32_t oc = (int32_t)nt[i] / 12 - 1;      /* MIDI 60 = C4 */
                if (oc < 0) { o[0] = '-'; o[1] = (char)('0' - oc); } else o[0] = (char)('0' + oc);
                ct_cat(nn, o, sizeof nn);
            }
            cv_rect(x, 0, cw, 40, RGB(30, 32, 38));
            cv_rect(x, 0, cw, 3, fc);
            cv_text(x + (cw - text_w(&FONT_S, nn)) / 2, 4, &FONT_S, nn, C_WHITE);
            cv_text(x + (cw - text_w(&FONT_S, il)) / 2, 21, &FONT_S, il, fc);
        }
    }
    {   /* 2 octaves from the C below the lowest note: 14 white keys on a 16 px pitch */
        static const uint8_t W_PC[7] = {0u, 2u, 4u, 5u, 7u, 9u, 11u};
        static const uint8_t B_PC[5] = {1u, 3u, 6u, 8u, 10u};
        static const uint8_t B_SLOT[5] = {0u, 1u, 3u, 4u, 5u};   /* the white key it sits after */
        uint32_t on[24 / 8 + 1] = {0}, o;
        uint16_t col[12];
        ct_pc_cols(b, col);
        start = lo < 128u ? lo - lo % 12u : 48u;
        for (i = 0; i < n; i++)
            if (nt[i] >= start && nt[i] < start + 24u) on[(nt[i] - start) / 8u] |= 1u << ((nt[i] - start) % 8u);
#define CT_ON(k) ((on[(k) / 8u] >> ((k) % 8u)) & 1u)
        for (o = 0; o < 2u; o++)
            for (i = 0; i < 7u; i++) {
                uint32_t k = o * 12u + W_PC[i];
                int32_t x = (int32_t)(8u + (o * 7u + i) * 16u);
                uint16_t c = CT_ON(k) && col[(start + k) % 12u] ? col[(start + k) % 12u] : RGB(42, 44, 50);
                cv_rect(x, 46, 15, 50, c);
            }
        for (o = 0; o < 2u; o++)
            for (i = 0; i < 5u; i++) {
                uint32_t k = o * 12u + B_PC[i];
                int32_t x = (int32_t)(8u + (o * 7u + B_SLOT[i] + 1u) * 16u) - 5;
                uint16_t c = CT_ON(k) && col[(start + k) % 12u] ? col[(start + k) % 12u] : RGB(16, 17, 20);
                cv_rect(x - 1, 46, 10, 29, C_BLACK);
                cv_rect(x, 46, 8, 28, c);
            }
#undef CT_ON
    }
    ct_bar_str(buf, sizeof buf, "EDIT: SET BAR ");
    cv_text(120 - text_w(&FONT_S, buf) / 2, 100, &FONT_S, buf, C_GRAY);
    cv_blit(0, 120);
}

CT_ENTRY UI_SMALL static void ct_trk_draw(void)
{
    uint32_t play_bar = song.playing ? ((trk[0].seq_idx / 4u) % CT_BARS) : 0xFFu;
    uint32_t play_beat = song.playing ? (trk[0].seq_idx % 4u) : 0xFFu;
    uint32_t sig = (uint32_t)ct.focus * 7u + (uint32_t)ct.scale * 131u + (uint32_t)ct.edit_mode * 997u +
                   (uint32_t)ct.seq_mode * 1543u + (uint32_t)ct.rec_mode * 2801u +
                   (uint32_t)ct.loop_bars * 461u + (uint32_t)ct.rate * 617u +
                   play_bar * 37u + play_beat * 19u + (uint32_t)ct.bar[ct.focus].root * 17u +
                   (uint32_t)ct.bar[ct.focus].quality * 53u + (uint32_t)ct.bar[ct.focus].ext * 211u +
                   (uint32_t)ct.bar[ct.focus].inv * 401u + (uint32_t)ct.bar[ct.focus].pat * 719u +
                   (uint32_t)trk[0].preset * 1009u +
                   (uint32_t)ct.list_mode * 7907u + (uint32_t)ct.list_sel * 61u + (uint32_t)ct.list_n * 2203u +
                   (uint32_t)ct.list_kind * 389u;
    char nm[20], rn[16], buf[24];
    uint32_t i;
    /* A Track 1 key held on the Spine view (seq.c key_down): the now-playing screen (not while REC) */
    ct_bar_t ab;
    uint8_t ant[4];
    uint32_t an;
    int aud;
    fm1_irq_off();
    aud = ct_aud_keys != 0u && !ct.edit_mode && !ct.seq_mode && !ct.rec_mode;
    ab.root = ct_aud_root % 12u;
    ab.quality = ct_aud_q < CT_Q_COUNT ? ct_aud_q : CT_Q_MAJ;
    ab.ext = ct_aud_ext < CT_EXT_COUNT ? ct_aud_ext : CT_EXT_NONE;
    an = ct_aud_n < 4u ? ct_aud_n : 4u;
    for (i = 0; i < an; i++) ant[i] = ct_aud_nt[i];
    fm1_irq_on();
    ab.inv = CT_INV_ROOT;
    if (aud) {
        sig = sig * 31u + 7919u + (uint32_t)ab.root * 29u + (uint32_t)ab.quality * 89u + (uint32_t)ab.ext * 443u;
        for (i = 0; i < an; i++) sig = sig * 131u + ant[i];
    }
    if (!ct.inited) ct_trk_init();
    if (!ui.force && ct.was_drawn && sig == ct.last_sig) return;
    ct.last_sig = sig;
    ct.was_drawn = 1;
    if (aud) {
        ct_draw_playing(&ab, ant, an);
        return;
    }
    if (ct.list_mode) {
        ct_draw_list();
        return;
    }

    /* Band 1: Header (y = 0..48) */
    cv_begin(240, 48, C_BLACK);
    ct_bar_name(&ct.bar[ct.focus], nm, sizeof nm);
    ct_bar_roman(&ct.bar[ct.focus], rn, sizeof rn);
    {
        /* The status badge starts at x = 166 (1 CHORD) or 178 (EDIT / SEQ / REC / PLAY). */
        int32_t bx = (ct.edit_mode || ct.seq_mode || ct.rec_mode || song.playing) ? 178 : 166;
        int32_t room = bx - 8 - 6;
        const felucca_font_t *hf = text_w(&FONT_L, nm) <= room ? &FONT_L : &FONT_S;
        int32_t rx;
        ct_fit(nm, hf, room);
        cv_text(8, hf == &FONT_L ? 6 : 12, hf, nm, C_WHITE);
        rx = 14 + text_w(hf, nm);
        ct_fit(rn, &FONT_S, bx - 4 - rx);                /* (never under the badge) */
        if (rx < 142 && rn[0])
            cv_text(rx, 14, &FONT_S, rn, CT_FAM_RGB(ct_qfam(ct.bar[ct.focus].quality)));
    }
    if (ct.rec_mode) {
        cv_rect(178, 8, 54, 20, RGB(255, 77, 58));
        cv_text(190, 10, &FONT_S, "REC", C_BLACK);
    } else if (ct.edit_mode) {
        cv_rect(178, 8, 54, 20, TE_COL[2]);
        cv_text(188, 10, &FONT_S, "EDIT", C_BLACK);
    } else if (ct.seq_mode) {
        cv_rect(178, 8, 54, 20, RGB(91, 155, 213));
        cv_text(192, 10, &FONT_S, "SEQ", C_BLACK);
    } else if (song.playing) {
        cv_rect(178, 8, 54, 20, TE_COL[1]);
        cv_text(186, 10, &FONT_S, "PLAY", C_BLACK);
    } else {
        cv_rect(166, 8, 66, 20, TE_COL[0]);
        cv_text(172, 10, &FONT_S, "1 CHORD", C_BLACK);
    }
    /* Subtitle: current Track 1 SLOOP engine preset */
    buf[0] = 0;
    {
        const engine_t *e = ENGINES[trk[0].engine % NENGINES];
        ct_cat(buf, e->name, sizeof buf);
        ct_cat(buf, " ", sizeof buf);
        if (e->presets && e->npresets) ct_cat(buf, e->presets[trk[0].preset % e->npresets].name, sizeof buf);
    }
    cv_text(8, 32, &FONT_S, buf, C_GRAY);
    cv_blit(0, 0);

    if (ct.seq_mode) {
        const ct_bar_t *b = &ct.bar[ct.focus];
        const ct_bar_t *eb = ct_effective_bar(ct.focus);
        const ct_pat_t *pt = &CT_PAT[b->pat % CT_PAT_COUNT];
        uint32_t llen = ct_loop_len();
        /* Band 2: 4 timing parameter cards (y = 48..168, h = 120) */
        cv_begin(240, 120, C_BLACK);
        cv_rect(8, 6, 108, 50, RGB(34, 36, 42));
        cv_text(14, 10, &FONT_S, "1 BAR", C_GRAY);
        ct_card_val(14, 28, b->root < 12u ? "PLAY" : b->root == CT_HOLD ? "HOLD" : "REST",
                    b->root < 12u ? C_WHITE : b->root == CT_HOLD ? TE_COL[1] : C_GRAY);

        cv_rect(124, 6, 108, 50, RGB(34, 36, 42));
        cv_text(130, 10, &FONT_S, "2 RHYTHM", C_GRAY);
        ct_card_val(130, 28, pt->name, b->root == CT_NO_CHORD ? C_GRAY : b->pat ? TE_COL[1] : C_WHITE);

        buf[0] = 0;
        if (!ct.loop_bars) ct_cat(buf, "AUTO", sizeof buf);
        else {
            char num[3] = {(char)(ct.loop_bars >= 10u ? '1' : '0' + ct.loop_bars),
                           (char)(ct.loop_bars >= 10u ? '0' + ct.loop_bars - 10u : 0), 0};
            ct_cat(buf, num, sizeof buf);
            ct_cat(buf, " BAR", sizeof buf);
        }
        cv_rect(8, 64, 108, 50, RGB(34, 36, 42));
        cv_text(14, 68, &FONT_S, "3 LOOP", C_GRAY);
        ct_card_val(14, 86, buf, ct.loop_bars ? TE_COL[0] : C_WHITE);

        cv_rect(124, 64, 108, 50, RGB(34, 36, 42));
        cv_text(130, 68, &FONT_S, "4 RATE", C_GRAY);
        ct_card_val(130, 86, CT_RATE_NAME[ct.rate % 3u], ct.rate != 1u ? TE_COL[2] : C_WHITE);
        cv_blit(0, 48);

        /* Band 3: 4-beat rhythm bar + 16-bar overview + footer (y = 168..240, h = 72) */
        cv_begin(240, 72, C_BLACK);
        {
            uint16_t fc = eb ? CT_FAM_RGB(ct_qfam(eb->quality)) : RGB(42, 44, 50);
            for (i = 0; i < 4u; i++) {
                int32_t x = (int32_t)(8u + i * 57u);
                int hit = eb && !(b->root == CT_HOLD && i == 0u) && ((pt->hit >> i) & 1u);
                int tie = eb && ((b->root == CT_HOLD && i == 0u) || (!hit && ((pt->tie >> i) & 1u)));
                uint16_t c = (play_bar == ct.focus && play_beat == i) ? TE_COL[1] :
                             hit ? fc : tie ? RGB(58, 64, 78) : RGB(24, 26, 30);
                char bl[2] = {(char)('1' + i), 0};
                cv_rect(x, 4, 53, 24, c);
                cv_text(x + 6, 8, &FONT_S, bl, (hit || (play_bar == ct.focus && play_beat == i)) ? C_BLACK : C_GRAY);
                cv_text(x + 22, 8, &FONT_S, hit ? "HIT" : tie ? "==" : ".",
                        (hit || (play_bar == ct.focus && play_beat == i)) ? C_BLACK : C_GRAY);
            }
            for (i = 0; i < CT_BARS; i++) {
                int32_t x = (int32_t)(8u + i * 14u);
                uint16_t c = (i == play_bar) ? TE_COL[1] : (i == ct.focus) ? TE_COL[0] :
                             ct.bar[i].root < 12u ? RGB(72, 78, 92) :
                             ct.bar[i].root == CT_HOLD ? RGB(52, 56, 68) : RGB(22, 24, 28);
                cv_rect(x, 34, 12, 10, c);
                if (i < llen) cv_rect(x, 45, 12, 2, TE_COL[0]);
            }
        }
        cv_text(8, 52, &FONT_S, "TURN:BAR  SEQ:EXIT  REC:CAP", C_GRAY);
        cv_blit(0, 168);
        return;
    }

    if (ct.edit_mode) {
        const ct_bar_t *b = &ct.bar[ct.focus];
        uint16_t col[12];
        uint16_t pcs = ct_pc_cols(b, col);
        uint8_t bp = ct_bar_bass_pc(b);
        /* Band 2: 4 parameter cards (y = 48..168, h = 120) */
        cv_begin(240, 120, C_BLACK);
        cv_rect(8, 6, 108, 50, RGB(34, 36, 42));
        cv_text(14, 10, &FONT_S, "1 ROOT", C_GRAY);
        cv_text(14, 28, &FONT_L, b->root < 12u ? CT_PCNAME[b->root] : b->root == CT_HOLD ? "==" : "-",
                b->root == CT_HOLD ? TE_COL[1] : C_WHITE);

        cv_rect(124, 6, 108, 50, RGB(34, 36, 42));
        cv_text(130, 10, &FONT_S, "2 QUAL", C_GRAY);
        str_cpy(buf, "-", sizeof buf);
        if (b->quality < CT_Q_COUNT)                     /* (the symbol, Canon's theory: canon_harm.c cn_qual) */
            (void)cn_qual(CT_QUAL[b->quality].rel, CNQ_SCR, buf, sizeof buf);
        if (!buf[0])
            str_cpy(buf, "MAJ", sizeof buf);
        ct_card_val(130, 28, buf, b->root < 12u ? CT_FAM_RGB(ct_qfam(b->quality)) : C_GRAY);   /* (gray: an empty bar) */

        cv_rect(8, 64, 108, 50, RGB(34, 36, 42));
        cv_text(14, 68, &FONT_S, "3 EXT", C_GRAY);
        ct_card_val(14, 86, CT_EXT[b->ext % CT_EXT_COUNT].name, b->root > 11u ? C_GRAY : b->ext ? TE_COL[1] : C_WHITE);

        buf[0] = 0;
        ct_cat(buf, CT_INV_NAME[b->inv % CT_INV_COUNT], sizeof buf);
        if (b->inv > CT_INV_ROOT && b->root < 12u) { ct_cat(buf, "/", sizeof buf); ct_cat(buf, CT_PCNAME[bp % 12u], sizeof buf); }
        cv_rect(124, 64, 108, 50, RGB(34, 36, 42));
        cv_text(130, 68, &FONT_S, "4 INV", C_GRAY);
        ct_card_val(130, 86, buf, b->root > 11u ? C_GRAY : b->inv ? TE_COL[2] : C_WHITE);
        cv_blit(0, 48);

        /* Band 3: 1-octave mini piano keyboard + footer (y = 168..240, h = 72) */
        cv_begin(240, 72, C_BLACK);
        {
            static const uint8_t W_PC[7] = {0u, 2u, 4u, 5u, 7u, 9u, 11u};
            static const char *const W_LBL[7] = {"C", "D", "E", "F", "G", "A", "B"};
            static const uint8_t B_PC[5] = {1u, 3u, 6u, 8u, 10u};
            static const uint8_t B_SLOT[5] = {0u, 1u, 3u, 4u, 5u}; /* white-key gap index */
            /* 7 white keys: 30px wide, 2px gap -> 222px total, x = 9..231 */
            for (i = 0; i < 7u; i++) {
                int32_t x = (int32_t)(9u + i * 32u);
                uint8_t pc = W_PC[i];
                int on = (pcs >> pc) & 1u;
                uint16_t c = !on ? RGB(42, 44, 50) : col[pc];        /* (the interval's Canon family) */
                cv_rect(x, 4, 30, 40, c);
                cv_text(x + 11, 27, &FONT_S, W_LBL[i], on ? C_BLACK : C_GRAY);
            }
            /* 5 raised black keys perched cleanly between white keys */
            for (i = 0; i < 5u; i++) {
                int32_t x = (int32_t)(9u + (uint32_t)B_SLOT[i] * 32u + 22u);
                uint8_t pc = B_PC[i];
                int on = (pcs >> pc) & 1u;
                uint16_t c = !on ? RGB(16, 17, 20) : col[pc];
                cv_rect(x - 1, 3, 20, 22, C_BLACK);
                cv_rect(x, 4, 18, 20, c);
            }
        }
        cv_text(10, 52, &FONT_S, b->root > 11u ? "EMPTY  K1:ROOT  EDIT:EXIT" : "KEYS:ROOT TURN:BAR EDIT:EXIT", C_GRAY);
        cv_blit(0, 168);
        return;
    }

    /* Spine grid: 4x4 cells, 54x34 on a 58x38 pitch, rows at y = 50, 88, 126, 164.
       Drawn in two bands (CV_MAX). Band 2 is 76 px tall (= 2 row pitches) so band 3
       starts at y = 124 and rows 2/3 keep the same 38 px pitch as rows 1/2. */
    for (i = 0; i < 16u; i++) {
        uint32_t r = (i / 4u) & 1u;
        int32_t x = (int32_t)(6u + (i % 4u) * 58u);
        int32_t y = (int32_t)(2u + r * 38u);
        int filled = ct.bar[i].root < 12u;
        int held_bar = ct.bar[i].root == CT_HOLD;
        uint16_t bg = (i == play_bar) ? TE_COL[1] : (i == ct.focus) ? (ct.rec_mode ? RGB(255, 77, 58) : TE_COL[0]) :
                      (filled ? RGB(36, 38, 44) : held_bar ? RGB(28, 30, 36) : RGB(18, 18, 22));
        uint16_t fg = (i == play_bar || i == ct.focus) ? C_BLACK : (filled ? C_WHITE : held_bar ? TE_COL[1] : C_GRAY);
        if (i == 0u) cv_begin(240, 76, C_BLACK);          /* Band 2: bars 1-8, y = 48..124 */
        else if (i == 8u) { cv_blit(0, 48); cv_begin(240, 116, C_BLACK); } /* Band 3: y = 124..240 */
        cv_rect(x, y, 54, 34, bg);
        if (filled) cv_rect(x, y + 31, 54, 3, CT_FAM_RGB(ct_qfam(ct.bar[i].quality)));   /* (the quality's family) */
        else if (held_bar) {
            const ct_bar_t *eb = ct_effective_bar(i);
            if (eb) cv_rect(x, y + 31, 54, 3, CT_FAM_RGB(ct_qfam(eb->quality)));
        }
        if ((filled || held_bar) && ct.bar[i].pat) {      /* custom rhythm dots along top-right */
            uint32_t bt;
            uint8_t hm = CT_PAT[ct.bar[i].pat % CT_PAT_COUNT].hit;
            for (bt = 0; bt < 4u; bt++)
                if ((hm >> bt) & 1u) cv_rect(x + 36 + (int32_t)bt * 4, y + 2, 2, 2, fg);
        }
        ct_bar_name(&ct.bar[i], nm, sizeof nm);
        if (text_w(&FONT_S, nm) <= 40) {                  /* up to 5 characters: one line, roomy */
            cv_text(x + 4, y + 8, &FONT_S, nm, fg);
        } else {                                          /* else two lines of 6 (3 px each side): the
                                                           * chord ("Em7", "Gbm7b5", "Gb7/B"), then the
                                                           * extension ("#11"), and the bass there if it
                                                           * did not fit above ("9,13/B"); never a cut
                                                           * "Em7(#1" */
            const ct_bar_t *b = &ct.bar[i];
            ct_bar_t base = *b;
            char l2[16];
            l2[0] = 0;
            base.ext = CT_EXT_NONE;
            ct_bar_name(&base, nm, sizeof nm);
            if (b->ext > CT_EXT_NONE && b->ext < CT_EXT_COUNT) ct_cat(l2, CT_EXT[b->ext].name, sizeof l2);
            if (text_w(&FONT_S, nm) > 48) ct_short(nm);   /* "DbmM7", "Db7SUS" */
            if (text_w(&FONT_S, nm) > 48) {               /* the bass moves down if it fits there; else the
                                                           * cell drops it (the header has the full name) */
                uint32_t j, n2 = 0;
                for (j = 0; nm[j] && nm[j] != '/'; j++) {}
                while (l2[n2]) n2++;
                if (nm[j]) {
                    ct_cat(l2, nm + j, sizeof l2);
                    if (text_w(&FONT_S, l2) > 48) l2[n2] = 0;
                    nm[j] = 0;
                }
            }
            ct_fit(nm, &FONT_S, 48);                      /* (a safety net: nothing reaches it) */
            ct_fit(l2, &FONT_S, 48);
            cv_text(x + 3, y + 1, &FONT_S, nm, fg);
            cv_text(x + 3, y + 15, &FONT_S, l2, fg);
        }
    }
    /* Footer (band 3 local y; absolute y = 216 as before) */
    cv_text(6, 92, &FONT_S, ct.rec_mode ? "PLAY KEYS  REC:DONE" : "SEQ:TIME  REC:CAP",
            ct.rec_mode ? RGB(255, 77, 58) : C_GRAY);
    ct_key_str(buf, sizeof buf, "");
    cv_text(164, 92, &FONT_S, buf, ct.scale == CT_SCALE_CHROM ? TE_COL[2] : TE_COL[1]);
    cv_blit(0, 124);
}

/* ---- Live Companion SysEx sync (ED_CANON_TRK = 78, editor.c): 85-byte 7-bit lossless Spine state ---- */
CT_ENTRY UI_SMALL static uint32_t ct_ed_sig(void)
{
    uint32_t i, h = 0x811C9DC5u;
    if (!ct.inited) ct_trk_init();
    h = (h ^ ct.focus) * 16777619u;
    h = (h ^ ct.key_root) * 16777619u;
    h = (h ^ ct.scale) * 16777619u;
    h = (h ^ ct.loop_bars) * 16777619u;
    h = (h ^ ct.rate) * 16777619u;
    for (i = 0; i < CT_BARS; i++) {
        h = (h ^ ct.bar[i].root) * 16777619u;
        h = (h ^ ct.bar[i].quality) * 16777619u;
        h = (h ^ ct.bar[i].ext) * 16777619u;
        h = (h ^ ct.bar[i].inv) * 16777619u;
        h = (h ^ ct.bar[i].pat) * 16777619u;
    }
    return h;
}
CT_ENTRY UI_SMALL static uint32_t ct_ed_pack(uint8_t *out)
{
    uint32_t i, n = 0;
    if (!ct.inited) ct_trk_init();
    out[n++] = ct.focus & 15u;
    out[n++] = ct.key_root % 12u;
    out[n++] = ct.scale % CT_SCALE_COUNT;
    out[n++] = ct.loop_bars <= CT_BARS ? ct.loop_bars : 0u;
    out[n++] = ct.rate % 3u;
    for (i = 0; i < CT_BARS; i++) {
        uint8_t r = ct.bar[i].root;
        out[n++] = r < 12u ? r : (r == CT_HOLD ? 12u : 13u);
        out[n++] = ct.bar[i].quality < CT_Q_COUNT ? ct.bar[i].quality : 0u;
        out[n++] = ct.bar[i].ext < CT_EXT_COUNT ? ct.bar[i].ext : 0u;
        out[n++] = ct.bar[i].inv & 3u;
        out[n++] = ct.bar[i].pat < CT_PAT_COUNT ? ct.bar[i].pat : 0u;
    }
    return n;
}
CT_ENTRY UI_SMALL static void ct_ed_apply(const uint8_t *a, uint32_t na)
{
    uint32_t i;
    if (!ct.inited) ct_trk_init();
    if (na < 1u) return;
    if (a[0] == 1u && na >= 6u + CT_BARS * 5u) {
        ct.focus = a[1] & 15u;
        ct.key_root = a[2] % 12u;
        ct.scale = a[3] % CT_SCALE_COUNT;
        ct.loop_bars = a[4] <= CT_BARS ? a[4] : 0u;
        ct.rate = a[5] % 3u;
        for (i = 0; i < CT_BARS; i++) {
            const uint8_t *p = a + 6u + i * 5u;
            ct.bar[i].root = p[0] < 12u ? p[0] : (p[0] == 12u ? CT_HOLD : CT_NO_CHORD);
            ct.bar[i].quality = p[1] < CT_Q_COUNT ? p[1] : 0u;
            ct.bar[i].ext = p[2] < CT_EXT_COUNT ? p[2] : 0u;
            ct.bar[i].inv = p[3] & 3u;
            ct.bar[i].pat = p[4] < CT_PAT_COUNT ? p[4] : 0u;
        }
        trk[0].p[P_ROOT] = (int16_t)ct.key_root;
        trk[0].p[P_SCALE] = (int16_t)ct.scale;
        ct_sync_to_seq();
        ui.force = 1;
    } else if (a[0] == 2u && na >= 7u && a[1] < CT_BARS) {
        uint32_t bi = a[1];
        ct.bar[bi].root = a[2] < 12u ? a[2] : (a[2] == 12u ? CT_HOLD : CT_NO_CHORD);
        ct.bar[bi].quality = a[3] < CT_Q_COUNT ? a[3] : 0u;
        ct.bar[bi].ext = a[4] < CT_EXT_COUNT ? a[4] : 0u;
        ct.bar[bi].inv = a[5] & 3u;
        ct.bar[bi].pat = a[6] < CT_PAT_COUNT ? a[6] : 0u;
        ct_sync_to_seq();
        ui.force = 1;
    }
}

/* ---- the entry points the rest of SLOOP calls (ui_draw.c, ui_input.c): in the app, never in the gap ---- */
UI_SMALL static uint32_t canon_trk_ed_sig(void) { return canon_live ? ct_ed_sig() : 0u; }
UI_SMALL static uint32_t canon_trk_ed_pack(uint8_t *out) { return canon_live ? ct_ed_pack(out) : 0u; }
UI_SMALL static void canon_trk_ed_apply(const uint8_t *a, uint32_t na) { if (canon_live) ct_ed_apply(a, na); }
UI_SMALL static int canon_trk_active(void) { return canon_live ? ct_trk_active() : 0; }
static uint8_t canon_trk_drawn;                       /* (in the app: the gap closed under the Spine, ED_CGAP_BEGIN, the
                                                       * screen still has to be cleared once, ui_draw.c) */
UI_SMALL static int canon_trk_was_drawn(void) { return canon_live ? ct_trk_was_drawn() : canon_trk_drawn; }
UI_SMALL static void canon_trk_clear_drawn(void)
{
    canon_trk_drawn = 0;
    if (canon_live)
        ct_trk_clear_drawn();
}
UI_SMALL static void canon_trk_toggle_list(void)
{
    if (canon_live)
        ct_trk_toggle_list();
}
UI_SMALL static int canon_trk_edit_tap(void) { return canon_live ? ct_trk_edit_tap() : 0; }
UI_SMALL static int canon_trk_seq_tap(void) { return canon_live ? ct_trk_seq_tap() : 0; }
UI_SMALL static int canon_trk_rec_tap(void) { return canon_live ? ct_trk_rec_tap() : 0; }
UI_SMALL static int canon_trk_rec_on(void) { return canon_live ? ct_trk_rec_on() : 0; }
UI_SMALL static void canon_trk_tick(void)
{
#if FELUCCA_CANON_GAP
    canon_gap_boot();                                 /* (once: the gap checked, canon_gap.c) */
#endif
    if (canon_live) {
        ct_trk_tick();
        cn_sug_prewarm();                             /* (in the gap: the next key's answers, outside the audio ISR) */
#if FELUCCA_CANON_GAP
        ct_gap_confirm();                             /* (the power-on trial's end, canon_gap.c) */
#endif
    }
}
UI_SMALL static int canon_trk_handle_input(uint32_t *pressed_io) { return canon_live ? ct_trk_handle_input(pressed_io) : 0; }
UI_SMALL static void canon_trk_draw(void)
{
    if (canon_live) {
        ct_trk_draw();
        canon_trk_drawn = 1;
    }
}

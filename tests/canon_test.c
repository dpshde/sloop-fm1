/* SPDX-License-Identifier: GPL-3.0-only
 * The CANON / CANON TOP chord modes (firmware/src/canon_harm.c), powered by the 996 B
 * ChordMixer (canon_m2_1k):
 *   first    the part's first chord, with no history to condition the model on, falls to
 *            Canon's rules: the key's own triad wins, the parallel mode's when the note is
 *            outside the key, a plain major triad as the last resort
 *   model    every chord after it is the model's: in CANON the best quality for the played
 *            root, in CANON TOP the first Safe / Color / Bold suggestion holding the played
 *            note (CANON-M2-1K.md's sample decks, exact)
 *   history  the chords played are kept as the model hears them (its quality bucket, the
 *            root motion to the newer chord), and the deck after them is the sample's
 *   voice    CANON TOP keeps the played note on top; VLEAD sits the tones under it nearest
 *            the last chord on the part
 *   mods     CHORD+ modifiers; in CANON TOP one never takes the played note out of the chord
 * Exit status: the number of failed checks. */
#define main hostsim_main
#include "hostsim.c"
#undef main
#include <assert.h>

static uint32_t chord_at(track_t *t, uint32_t note, uint32_t mods)
{
    uint8_t c[4];
    return canon_notes(t, note, mods, c, 1);
}

static void check_chord(track_t *t, uint32_t note, uint32_t mods, uint32_t n, const uint8_t *want)
{
    uint8_t c[4];
    uint32_t k = canon_notes(t, note, mods, c, 1), i;
    if (k != n)
        fprintf(stderr, "canon_test: note %u mods %u: %u notes, want %u\n", note, mods, k, n);
    assert(k == n);
    for (i = 0; want && i < n; i++) {
        if (c[i] != want[i])
            fprintf(stderr, "canon_test: note %u mods %u: [%u] is %u, want %u\n", note, mods, i, c[i], want[i]);
        assert(c[i] == want[i]);
    }
    for (i = 1; i < n; i++)
        assert(c[i - 1u] < c[i]);
}

/* the played chords' history, as the model hears it (canon_m2_1k's q and step) */
static void check_hist(uint32_t part, const uint8_t *q, const uint8_t *step, uint32_t len, uint32_t prev)
{
    uint32_t i;
    if (cn_hist_len[part] != len || !cn_prev_ok[part] || cn_prev[part] != prev)
        fprintf(stderr, "canon_test: history len %u prev %u, want len %u prev %u\n",
                cn_hist_len[part], cn_prev[part], len, prev);
    assert(cn_hist_len[part] == len);
    assert(cn_prev_ok[part] && cn_prev[part] == prev);
    for (i = 0; i < len; i++) {
        if (cn_hist_q[part][i] != q[i] || cn_hist_step[part][i] != step[i])
            fprintf(stderr, "canon_test: history [%u] q %u step %u, want q %u step %u\n", i,
                    cn_hist_q[part][i], cn_hist_step[part][i], q[i], step[i]);
        assert(cn_hist_q[part][i] == q[i]);
        assert(cn_hist_step[part][i] == step[i]);
    }
}

static void init_key(int root, int scale, int mode)
{
    memset(trk, 0, sizeof trk);
    memset(&song, 0, sizeof song);
    host_tracks_init();
    memset(cn_prev, 0, sizeof cn_prev);
    memset(cn_prev_ok, 0, sizeof cn_prev_ok);
    memset(cn_prev_pcs, 0, sizeof cn_prev_pcs);
    memset(cn_prev_play, 0, sizeof cn_prev_play);
    memset(cn_prev_base, 0, sizeof cn_prev_base);
    memset(cn_hist_q, 0, sizeof cn_hist_q);
    memset(cn_hist_step, 0, sizeof cn_hist_step);
    memset(cn_hist_len, 0, sizeof cn_hist_len);
    memset(&cn_sug, 0, sizeof cn_sug);
    cn_ver++;
    memset(vl_prev, 0, sizeof vl_prev);
    memset(vl_n, 0, sizeof vl_n);
    trk[0].p[P_ROOT] = (int16_t)root;
    trk[0].p[P_SCALE] = (int16_t)scale;
    trk[0].p[P_QUANT] = 2;
    trk[0].p[P_CHORD] = (int16_t)mode;
    trk[0].p[P_VLEAD] = 0;
    trk[0].p[P_TRANS] = 0;
    song.octave = 0;
}

/* Canon's chord theory (canon_harm.c cn_qual / cn_numeral, a port of dps-studios/canon engine/theory): every chord
 * quality the device plays or names, as a symbol and as a numeral figure, text and screen, and the numerals of every
 * degree in major, natural minor and harmonic minor keys; every pitch-class set in every key stays printable ASCII
 * as text and draws on the screen (no raw Latin-1 left in text). */
static int th_fail;
static void th_eq(const char *got, const char *want, const char *what)
{
    if (strcmp(got, want)) {
        fprintf(stderr, "canon_test: theory %s: \"%s\", want \"%s\"\n", what, got, want);
        th_fail++;
    }
}
static void theory_matrix(void)
{
    static const struct { uint16_t rel; const char *sym, *fig, *ssym, *sfig; uint8_t minor; } Q[] = {
        /* rel     symbol    figure     screen symbol           screen figure                minor */
        {0x091, "",        "",        "",                    "",                          0},   /* major */
        {0x089, "m",       "",        "\x81",                "",                          1},   /* minor */
        {0x049, "dim",     "o",       "\xb0",                "\xb0",                      1},   /* diminished */
        {0x111, "aug",     "+",       "+",                   "+",                         0},   /* augmented */
        {0x491, "7",       "7",       "7",                   "7",                         0},
        {0x891, "maj7",    "maj7",    "\x8A" "7",            "\x81\x84\x85" "7",          0},
        {0x489, "m7",      "7",       "\x81" "7",            "7",                         1},
        {0x889, "mmaj7",   "maj7",    "\x81" "\x8A" "7",    "\x81\x84\x85" "7",          1},   /* imaj7 */
        {0x449, "m7b5",    "/o7",     "\x81" "7\x80" "5",    "\x89" "7",                  1},   /* viiø7 */
        {0x249, "dim7",    "o7",      "\xb0" "7",            "\xb0" "7",                  1},   /* vii°7 */
        {0x0A1, "sus4",    "sus4",    "\x86\x87\x86" "4",    "\x86\x87\x86" "4",          0},
        {0x085, "sus2",    "sus2",    "\x86\x87\x86" "2",    "\x86\x87\x86" "2",          0},
        {0x4A1, "7sus4",   "7sus4",   "7\x86\x87\x86" "4",   "7\x86\x87\x86" "4",         0},
        {0x081, "5",       "5",       "5",                   "5",                         0},   /* power */
        {0x291, "6",       "6",       "6",                   "6",                         0},
        {0x289, "m6",      "6",       "\x81" "6",            "6",                         1},
        {0x295, "6/9",     "6/9",     "6/9",                 "6/9",                       0},
        {0x095, "add9",    "add9",    "\x84\x88\x88" "9",    "\x84\x88\x88" "9",          0},
        {0x08D, "madd9",   "add9",    "\x81" "\x84\x88\x88" "9", "\x84\x88\x88" "9",          1},
        {0x495, "9",       "9",       "9",                   "9",                         0},
        {0x48D, "m9",      "9",       "\x81" "9",            "9",                         1},
        {0x40D, "m9",      "9",       "\x81" "9",            "9",                         1},   /* SLOOP's 9TH: 1 3 7 9 */
        {0x415, "9",       "9",       "9",                   "9",                         0},   /*   (no fifth) */
        {0x895, "maj9",    "maj9",    "\x8A" "9",            "\x81\x84\x85" "9",          0},
        {0x4B5, "11",      "11",      "11",                  "11",                        0},
        {0x4AD, "m11",     "11",      "\x81" "11",           "11",                        1},
        {0x695, "13",      "13",      "13",                  "13",                        0},
        {0x493, "7b9",     "7b9",     "7\x80" "9",           "7\x80" "9",                 0},
        {0x499, "7#9",     "7#9",     "7#9",                 "7#9",                       0},
        {0x4D1, "7#11",    "7#11",    "7#11",                "7#11",                      0},
        {0x591, "7b13",    "7b13",    "7\x80" "13",          "7\x80" "13",                0},
        {0x451, "7b5",     "7b5",     "7\x80" "5",           "7\x80" "5",                 0},
        {0x511, "aug7",    "+7",      "+7",                  "+7",                        0},
        {0x911, "augmaj7", "+maj7",   "+\x8A" "7",           "+\x81\x84\x85" "7",         0},
        {0x051, "(b5)",    "(b5)",    "(\x80" "5)",          "(\x80" "5)",                0},   /* Canon's guard */
        {0x109, "m(#5)",   "(#5)",    "\x81(#5)",            "(#5)",                      1},   /* Canon: m#5 (bracketed here) */
        {0x189, "m(b13)",  "(b13)",   "\x81(\x80" "13)",     "(\x80" "13)",               1},   /* with its fifth: b13 */
    };
    /* SLOOP's CHORD track symbols, as its own table spelled them before (canon_track.c CT_QUAL): the same now */
    static const struct { uint16_t rel; const char *sym; } CT[] = {
        {0x091, ""}, {0x089, "\x81"}, {0x491, "7"}, {0x489, "\x81" "7"}, {0x891, "\x8A" "7"}, {0x0A1, "\x86\x87\x86" "4"},
        {0x049, "\xb0"}, {0x111, "+"}, {0x085, "\x86\x87\x86" "2"}, {0x081, "5"}, {0x291, "6"}, {0x289, "\x81" "6"},
        {0x449, "\x81" "7\x80" "5"}, {0x249, "\xb0" "7"}, {0x889, "\x81" "\x8A" "7"}, {0x4A1, "7\x86\x87\x86" "4"}, {0x511, "+7"},
        {0x911, "+\x8A" "7"}, {0x451, "7\x80" "5"},
    };
    /* the numerals: key root, scale (seq.c SCALE_MASK index), chord root, rel, text, screen */
    static const struct { uint8_t key, scale, root; uint16_t rel; const char *txt, *scr; } N[] = {
        {0, 1, 0, 0x091, "I", "I"},            {0, 1, 2, 0x089, "ii", "\x82\x82"},
        {0, 1, 4, 0x089, "iii", "\x82\x82\x82"}, {0, 1, 5, 0x091, "IV", "IV"},
        {0, 1, 7, 0x091, "V", "V"},            {0, 1, 9, 0x089, "vi", "\x83\x82"},
        {0, 1, 11, 0x049, "viio", "\x83\x82\x82\xb0"},
        {0, 1, 7, 0x491, "V7", "V7"},          {0, 1, 2, 0x40D, "ii9", "\x82\x82" "9"},   /* Dm9 (9TH) in C */
        {0, 1, 11, 0x449, "vii/o7", "\x83\x82\x82\x89" "7"},
        {0, 1, 11, 0x249, "viio7", "\x83\x82\x82\xb0" "7"},
        {0, 1, 0, 0x889, "imaj7", "\x82\x81\x84\x85" "7"},
        {0, 1, 5, 0x891, "IVmaj7", "IV\x81\x84\x85" "7"},
        {0, 1, 0, 0x0A1, "Isus4", "I\x86\x87\x86" "4"},
        {0, 1, 10, 0x091, "bVII", "\x80" "VII"}, {0, 1, 3, 0x091, "bIII", "\x80" "III"},
        {0, 1, 8, 0x091, "bVI", "\x80" "VI"},  {0, 1, 1, 0x091, "bII", "\x80" "II"},
        {0, 1, 6, 0x089, "#iv", "#\x82\x83"},  /* Canon: #IV in major (F#m in C is #iv) */
        {0, 1, 4, 0x111, "III+", "III+"},
        {9, 2, 9, 0x089, "i", "\x82"},         {9, 2, 11, 0x049, "iio", "\x82\x82\xb0"},
        {9, 2, 0, 0x091, "III", "III"},        {9, 2, 2, 0x089, "iv", "\x82\x83"},
        {9, 2, 4, 0x089, "v", "\x83"},         {9, 2, 4, 0x491, "V7", "V7"},
        {9, 2, 5, 0x091, "VI", "VI"},          {9, 2, 7, 0x091, "VII", "VII"},
        {9, 2, 8, 0x249, "#viio7", "#\x83\x82\x82\xb0" "7"},   /* natural minor: G# leaves it (Canon: #vii°7) */
        {9, 2, 1, 0x091, "#III", "#III"},      /* C# in A minor: Canon's #III */
        {9, 7, 8, 0x249, "viio7", "\x83\x82\x82\xb0" "7"},     /* harmonic minor: the key's own vii°7 */
        {9, 7, 4, 0x491, "V7", "V7"},          {9, 7, 0, 0x111, "III+", "III+"},
        {9, 7, 9, 0x889, "imaj7", "\x82\x81\x84\x85" "7"},
        {0, 0, 10, 0x091, "bVII", "\x80" "VII"},   /* CHR: the chords are built in minor (seq.c), counted so */
    };
    char b[24];
    uint32_t i, r, k, sc, m;
    for (i = 0; i < sizeof Q / sizeof Q[0]; i++) {
        m = cn_qual(Q[i].rel, 0, b, sizeof b);            th_eq(b, Q[i].sym, "symbol");
        if (m != Q[i].minor) { fprintf(stderr, "canon_test: theory %03x minor %u\n", Q[i].rel, m); th_fail++; }
        cn_qual(Q[i].rel, CNQ_RN, b, sizeof b);           th_eq(b, Q[i].fig, "figure");
        cn_qual(Q[i].rel, CNQ_SCR, b, sizeof b);          th_eq(b, Q[i].ssym, "screen symbol");
        cn_qual(Q[i].rel, CNQ_SCR | CNQ_RN, b, sizeof b); th_eq(b, Q[i].sfig, "screen figure");
    }
    for (i = 0; i < sizeof CT / sizeof CT[0]; i++) {
        cn_qual(CT[i].rel, CNQ_SCR, b, sizeof b);
        th_eq(b, CT[i].sym, "CHORD track symbol");
    }
    for (i = 0; i < sizeof N / sizeof N[0]; i++) {
        cn_numeral(N[i].key, SCALE_MASK[N[i].scale], N[i].root, N[i].rel, 0, b, sizeof b);
        th_eq(b, N[i].txt, "numeral");
        cn_numeral(N[i].key, SCALE_MASK[N[i].scale], N[i].root, N[i].rel, 1, b, sizeof b);
        th_eq(b, N[i].scr, "screen numeral");
    }
    for (sc = 0; sc < NSCALES; sc++)                      /* every set in every key: bounded, text ASCII, screen drawable */
        for (r = 0; r < 12u; r += 5u)
            for (k = 1; k < 4096u; k += (k < 64u ? 1u : 7u)) {
                char s[8];
                uint32_t j, f;
                for (f = 0; f < 4u; f++) {
                    memset(s, 0x55, sizeof s);
                    if (f < 2u)
                        cn_numeral(r, SCALE_MASK[sc], (r + 3u) % 12u, k | 1u, (int)f, s, sizeof s);
                    else
                        cn_qual(k | 1u, f == 3u ? CNQ_SCR : 0u, s, sizeof s);
                    if (!memchr(s, 0, sizeof s)) { fprintf(stderr, "canon_test: theory %03x unterminated\n", k); th_fail++; }
                    for (j = 0; s[j]; j++) {
                        uint32_t c = (unsigned char)s[j];
                        if ((f == 0u || f == 2u) ? (c < 32u || c > 126u) : !(c >= 32u && (c <= 0x8Au || c == 0xB0u))) {
                            fprintf(stderr, "canon_test: theory %03x mode %u byte %02x\n", k, f, c);
                            th_fail++;
                            break;
                        }
                    }
                }
            }
    if (th_fail)
        fprintf(stderr, "canon_test: theory: %d wrong\n", th_fail);
    assert(!th_fail);
    printf("canon_test: theory: %u qualities x 4 spellings, %u CHORD track symbols, %u numerals (major, minor, harmonic"
           " minor, CHR), every set in every key printable\n", (unsigned)(sizeof Q / sizeof Q[0]),
           (unsigned)(sizeof CT / sizeof CT[0]), (unsigned)(sizeof N / sizeof N[0]));
}

int main(void)
{
    static const uint8_t c_maj[] = {60, 64, 67};
    static const uint8_t a_min[] = {57, 60, 64};
    static const uint8_t b_dim[] = {59, 62, 65};
    static const uint8_t d_min[] = {62, 65, 69};
    static const uint8_t f_maj[] = {65, 69, 72};
    static const uint8_t bb_maj[] = {58, 62, 65};
    static const uint8_t cs_maj[] = {61, 65, 68};
    static const uint8_t c_min[] = {60, 63, 67};
    static const uint8_t c7[] = {60, 64, 67, 70};
    static const uint8_t cm7[] = {60, 63, 67, 70};
    static const uint8_t c_sus[] = {60, 65, 67};
    static const uint8_t c9[] = {60, 62, 64, 67};
    static const uint8_t c_inv[] = {64, 67, 72};
    static const uint8_t c_over_c[] = {52, 55, 60};
    static const uint8_t e_over_c[] = {55, 60, 64};
    static const uint8_t f_over_d[] = {57, 62, 65};   /* ii, Dm */
    static const uint8_t dm7_over_f[] = {57, 60, 62, 65};   /* ii7, F its third (not F major, the root on top) */
    static const uint8_t g_maj[] = {67, 71, 74};
    static const uint8_t g7[] = {67, 71, 74, 77};
    static const uint8_t g_sus[] = {67, 72, 74};
    static const uint8_t am_over_e[] = {57, 60, 64};  /* the model's vi under E, after C */
    static const uint8_t a_maj_over_e[] = {57, 61, 64};   /* its A major (CHORD+ minor), E kept */
    static const uint8_t a_min7[] = {57, 60, 64, 67}; /* the deck's Color, on A after C and G */

    /* CANON: the first chord is the rules' -- the played note is the root (a fresh part each) */
    init_key(0, 1, CANON_ROOT);                 /* C major */
    check_chord(&trk[0], 60, 0, 3, c_maj);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 57, 0, 3, a_min);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 59, 0, 3, b_dim);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 62, 0, 3, d_min);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 65, 0, 3, f_maj);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 58, 0, 3, bb_maj);          /* borrowed from C minor */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 61, 0, 3, cs_maj);          /* neither mode: a major triad */

    /* CANON: the key's own triad beats a secondary dominant on the same root */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 57, 0, 3, a_min);           /* A minor (vi), not A7 (V/ii) */

    /* CANON: CHORD+ modifiers, on the pitch-class set before voicing */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, CM_SEVEN, 4, c7);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, CM_SEVEN | CM_MINOR, 4, cm7);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, CM_SUS4, 3, c_sus);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, CM_NINE, 4, c9);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, CM_INV, 3, c_inv);

    /* CANON in a minor key: natural minor's chords */
    init_key(0, 2, CANON_ROOT);                 /* C minor */
    check_chord(&trk[0], 60, 0, 3, c_min);
    init_key(0, 2, CANON_ROOT);
    check_chord(&trk[0], 58, 0, 3, bb_maj);

    /* CHR: chord mode hears the minor scale, as the keys do (seq.c kb_pitch) */
    init_key(0, 0, CANON_ROOT);
    check_chord(&trk[0], 60, 0, 3, c_min);

    /* the same note again plays the same chord and is no new step: C G G G stays G, a history of 2
     * (the model would hear G -> G -> G and answer another G chord each time, the quality toggling) */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, 0, 3, c_maj);
    check_chord(&trk[0], 67, 0, 3, g_maj);
    {
        uint32_t r;
        uint8_t ver = (uint8_t)cn_ver;
        for (r = 0; r < 6u; r++)
            check_chord(&trk[0], 67, 0, 3, g_maj);
        assert(cn_hist_len[0] == 2 && (uint8_t)cn_ver == ver);
        assert(cn_note_band(&trk[0], 67) == 3u);     /* its key: no suggestion strip */
        check_chord(&trk[0], 67, CM_SEVEN, 4, NULL);   /* a modifier still applies to it */
        assert(cn_hist_len[0] == 2);
        check_chord(&trk[0], 55, 0, 3, NULL);           /* G an octave down: the same pitch class, G again */
        assert(cn_label_root == 7u && cn_hist_len[0] == 2);
    }
    init_key(0, 1, CANON_TOP);                         /* CANON TOP: the same top note, the same chord */
    {
        uint8_t a[4], b[4];
        uint32_t na, nb, r;
        na = chord_key_notes(&trk[0], 64, 0, a, 1);
        nb = chord_key_notes(&trk[0], 67, 0, a, 1);
        na = chord_key_notes(&trk[0], 67, 0, b, 1);
        assert(na == nb);
        for (r = 0; r < 4u; r++) {
            nb = chord_key_notes(&trk[0], 67, 0, a, 1);
            assert(nb == na && !memcmp(a, b, na));
        }
        assert(cn_hist_len[0] == 2);
    }

    /* the key is favoured (the model never hears it): in C minor, i iv v stays minor -- C plays Cm, not C;
     * F plays Fm; D, where none of the model's qualities fits the key, the key's own D dim (the rules') */
    {
        static const uint8_t ns[7] = {60, 67, 65, 60, 62, 67, 60};
        static const uint16_t want[7] = {0x0089, 0x0484, 0x0121, 0x0089, 0x0124, 0x0484, 0x0089};   /* Cm Gm Fm Cm Ddim Gm Cm */
        uint8_t c[4];
        uint32_t j;
        init_key(0, 2, CANON_ROOT);
        for (j = 0; j < 7u; j++) {
            (void)canon_notes(&trk[0], ns[j], 0, c, 1);
            if (cn_label_pcs != want[j])
                fprintf(stderr, "canon_test: C minor, note %u: pcs %03x, want %03x\n", ns[j], cn_label_pcs, want[j]);
            assert(cn_label_pcs == want[j]);
        }
    }
    {   /* harmonic minor: its V is major -- G, not Gm */
        uint8_t c[4];
        init_key(0, 7, CANON_ROOT);
        (void)canon_notes(&trk[0], 60, 0, c, 1);
        (void)canon_notes(&trk[0], 65, 0, c, 1);
        (void)canon_notes(&trk[0], 67, 0, c, 1);
        assert(cn_label_root == 7u && ((cn_label_pcs >> 11) & 1u) && !((cn_label_pcs >> 10) & 1u));
    }
    {   /* a scale changed mid-progression: the cached answers are rebuilt for the new key */
        uint8_t c[4];
        init_key(0, 1, CANON_ROOT);
        (void)canon_notes(&trk[0], 60, 0, c, 1);
        (void)canon_notes(&trk[0], 67, 0, c, 1);
        trk[0].p[P_SCALE] = 2;                       /* C minor now */
        (void)canon_notes(&trk[0], 60, 0, c, 1);
        assert(cn_label_root == 0u && cn_label_pcs == 0x0089);   /* Cm */
    }

    /* CANON: the model takes over with the second chord -- a deck suggestion on the played
     * root is the chord the key plays, exactly as the SEL page's strip says it (C major:
     * G, Am7, F, Dm; Am7 the deck's Color, the rest its Safe and its ranked best) */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, 0, 3, c_maj);           /* the rules' first chord */
    check_chord(&trk[0], 67, 0, 3, g_maj);
    check_chord(&trk[0], 57, 0, 4, a_min7);
    check_chord(&trk[0], 65, 0, 3, f_maj);
    check_chord(&trk[0], 62, 0, 3, d_min);
    {   /* C M, G M, Am7, F M, Dm: the buckets 0 0 3 0 1, the motions 7 2 8 9 (to the newer) */
        static const uint8_t Q[5] = {1, 0, 3, 0, 0};
        static const uint8_t S[5] = {12, 9, 8, 2, 7};
        check_hist(0, Q, S, 5, 2);
    }
    {   /* the deck after them: G and Am Safe, Am7 and C Color, Em Bold (the model, exact) */
        cn_sug_t *s = cn_sug_get(0, 0);
        uint32_t i;
        assert(s && s->deck_n == 5);
        for (i = 0; i < s->deck_n; i++) {
            uint16_t pcs = cn_pcs_of(s->deck_root[i], s->deck_q[i]);
            static const uint8_t R[5] = {7, 9, 9, 0, 4};     /* G A A C E */
            static const uint8_t QI[5] = {0, 1, 3, 0, 1};    /* M m m7 M m */
            static const uint8_t B[5] = {0, 0, 1, 1, 2};     /* Safe Safe Color Color Bold */
            assert(s->deck_root[i] == R[i] && s->deck_q[i] == QI[i] && s->deck_band[i] == B[i]);
            assert(pcs == cn_pcs_of(R[i], QI[i]));
        }
    }

    /* CANON: the modifiers work on the model's chords too */
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, 0, 3, c_maj);
    check_chord(&trk[0], 67, CM_SEVEN, 4, g7);
    init_key(0, 1, CANON_ROOT);
    check_chord(&trk[0], 60, 0, 3, c_maj);
    check_chord(&trk[0], 67, CM_SUS4, 3, g_sus);

    /* CANON TOP: the first chord is the rules'; the played note stays the top */
    init_key(0, 1, CANON_TOP);
    check_chord(&trk[0], 64, 0, 3, e_over_c);        /* E over C (I) */
    init_key(0, 1, CANON_TOP);
    check_chord(&trk[0], 65, 0, 3, f_over_d);        /* F of Dm (ii) */

    /* CANON TOP: the model takes over -- the first Safe / Color / Bold suggestion
     * holding the played note (after C, E on top takes Am, the deck's Bold) */
    init_key(0, 1, CANON_TOP);
    check_chord(&trk[0], 60, 0, 3, c_over_c);        /* play C first: history root 0 */
    assert(cn_prev_ok[0] && cn_prev[0] == 0u);
    check_chord(&trk[0], 64, 0, 3, am_over_e);       /* E: the model's Am under it */
    assert(cn_prev[0] == 9u);
    init_key(0, 1, CANON_TOP);
    check_chord(&trk[0], 60, 0, 3, c_over_c);
    check_chord(&trk[0], 65, 0, 4, dm7_over_f);      /* F: the deck's Safe is F major, its root on top --
                                                      * the role cost takes Dm7, F its third */
    {   /* the root on top is a bias, not a ban: after C, G on top keeps the model's G (the deck's first,
         * 4 ranks clear of anything else holding G) */
        uint8_t c[4];
        init_key(0, 1, CANON_TOP);
        (void)canon_notes(&trk[0], 60, 0, c, 1);
        (void)canon_notes(&trk[0], 67, 0, c, 1);
        assert(cn_label_root == 7u);
    }
    {   /* a melody harmonised from under it: C D E F G A B C over C major, the played note the chord's
         * root at most twice (the first, the key's I, pays nothing) */
        static const uint32_t up[8] = {60, 62, 64, 65, 67, 69, 71, 72};
        uint8_t c[4];
        uint32_t j, roots = 0;
        init_key(0, 1, CANON_TOP);
        for (j = 0; j < 8u; j++) {
            (void)canon_notes(&trk[0], up[j], 0, c, 1);
            roots += cn_label_root == up[j] % 12u;
        }
        assert(roots <= 2u);
    }

    /* CANON TOP: a modifier never takes the played note out of the chord */
    init_key(0, 1, CANON_TOP);
    check_chord(&trk[0], 60, 0, 3, c_over_c);
    check_chord(&trk[0], 64, CM_MINOR, 3, a_maj_over_e);     /* the model's Am, flipped: E stays */

    /* CANON TOP: the played note is always the highest */
    {
        uint8_t c[4];
        uint32_t k;
        init_key(0, 1, CANON_TOP);
        k = canon_notes(&trk[0], 67, 0, c, 1);      /* G4: the V chord under it */
        assert(k >= 2u && c[k - 1u] == 67);
    }

    /* CANON TOP + VLEAD: the tones under the top sit nearest the last chord on the part */
    init_key(0, 1, CANON_TOP);
    trk[0].p[P_VLEAD] = 1;
    check_chord(&trk[0], 64, 0, 3, e_over_c);       /* C under E4 */
    {   /* E6: the same note again, so the same chord (C) two octaves up -- its tones drop towards the last */
        static const uint8_t e6_lead[] = {67, 72, 88};
        check_chord(&trk[0], 88, 0, 3, e6_lead);
    }
    init_key(0, 1, CANON_TOP);                      /* without VLEAD they hug the top instead */
    check_chord(&trk[0], 64, 0, 3, e_over_c);
    {
        static const uint8_t e6_near[] = {79, 84, 88};
        check_chord(&trk[0], 88, 0, 3, e6_near);
    }

    /* the deck, hand-set to CANON-M2-1K.md's sample histories: exact, all four */
    {
        static const struct { uint8_t q[8], step[8], len, prev; uint16_t prev_pcs;
                              uint8_t n, root[5], qi[5], band[5]; } H[] = {
            {   /* C */
                {0,7,7,7,7,7,7,7}, {12,12,12,12,12,12,12,12}, 1, 0, 0x0091,
                5, {7, 5, 2, 10, 9}, {0, 0, 3, 0, 1}, {0, 0, 1, 1, 2},     /* G F Dm7 Bb Am */
            },
            {   /* C G Am F */
                {0,1,0,0,7,7,7,7}, {12,8,2,7,12,12,12,12}, 4, 5, 0x0221,
                5, {0, 7, 9, 2, 10}, {0, 0, 1, 1, 0}, {0, 0, 1, 1, 2},     /* C G Am Dm Bb */
            },
            {   /* Am F C G */
                {0,0,0,1,7,7,7,7}, {12,7,7,8,12,12,12,12}, 4, 7, 0x0884,
                5, {9, 0, 9, 5, 2}, {1, 0, 3, 0, 1}, {0, 0, 1, 1, 2},     /* Am C Am7 F Dm */
            },
            {   /* Dm7 G7 */
                {2,3,7,7,7,7,7,7}, {12,5,12,12,12,12,12,12}, 2, 7, 0x08A4,
                4, {0, 0, 5, 9}, {0, 4, 0, 3}, {0, 1, 1, 2},              /* C Cmaj7 F Am7 */
            },
        };
        uint32_t h, i;
        for (h = 0; h < sizeof H / sizeof H[0]; h++) {
            cn_sug_t *s;
            init_key(0, 1, CANON_ROOT);
            memcpy(cn_hist_q[0], H[h].q, 8);
            memcpy(cn_hist_step[0], H[h].step, 8);
            cn_hist_len[0] = H[h].len;
            cn_prev[0] = H[h].prev;
            cn_prev_pcs[0] = H[h].prev_pcs;
            cn_prev_ok[0] = 1;
            cn_ver++;                        /* a hand-set history: a fresh generation */
            s = cn_sug_get(0, 0);
            assert(s && s->deck_n == H[h].n);
            for (i = 0; i < s->deck_n; i++)
                assert(s->deck_root[i] == H[h].root[i] && s->deck_q[i] == H[h].qi[i] &&
                       s->deck_band[i] == H[h].band[i]);
        }
    }

    /* every key's strip names the band of what it plays (the SEL page): after C alone the
     * deck is G Safe, F Safe, Dm7 Color, Bb Color, Am Bold (CANON-M2-1K.md's first sample) */
    {
        cn_sug_t *s;
        uint32_t pc;
        init_key(0, 1, CANON_ROOT);
        check_chord(&trk[0], 60, 0, 3, c_maj);
        s = cn_sug_get(0, 0);
        assert(s && s->deck_n == 5);
        assert(s->deck_root[0] == 7 && s->deck_q[0] == 0 && s->deck_band[0] == 0);   /* G, Safe */
        assert(s->deck_root[1] == 5 && s->deck_q[1] == 0 && s->deck_band[1] == 0);   /* F, Safe */
        assert(s->deck_root[2] == 2 && s->deck_q[2] == 3 && s->deck_band[2] == 1);   /* Dm7, Color */
        assert(s->deck_root[3] == 10 && s->deck_q[3] == 0 && s->deck_band[3] == 1);  /* Bb, Color */
        assert(s->deck_root[4] == 9 && s->deck_q[4] == 1 && s->deck_band[4] == 2);   /* Am, Bold */
        for (pc = 0; pc < 12u; pc++) {
            assert(s->root[pc] == pc);               /* CANON: the played note is the chord's root */
            assert((s->pcs[pc] >> pc) & 1u);         /* and a chord holds its root */
            assert(s->band[pc] < 4u);
        }
        assert(s->q[7] == 0 && s->band[7] == 0);     /* the deck's own G: Safe */
        assert(s->q[5] == 0 && s->band[5] == 0);     /* F */
        assert(s->q[2] == 3 && s->band[2] == 1);     /* Dm7 */
        assert(s->q[10] == 0 && s->band[10] == 1);   /* Bb */
        assert(s->q[9] == 1 && s->band[9] == 2);     /* Am */
        s = cn_sug_get(0, 1);                        /* CANON TOP: the first suggestion holding it */
        for (pc = 0; pc < 12u; pc++)
            assert((s->pcs[pc] >> pc) & 1u);         /* the played note is in the chord */
        assert(s->root[4] == 9 && s->band[4] == 2);  /* E: Am, the Bold one */
    }

    /* the labels: the root's name and the quality's suffix (Canon's theory, cn_qual) */
    {
        char b[16];
        cn_chord_label(9, cn_pcs_of(9, 1), b, sizeof b);
        assert(!strcmp(b, "Am"));
        cn_chord_label(2, cn_pcs_of(2, 3), b, sizeof b);
        assert(!strcmp(b, "Dm7"));
        cn_chord_label(5, cn_pcs_of(5, 4), b, sizeof b);
        assert(!strcmp(b, "Fmaj7"));
        cn_chord_label(0, cn_pcs_of(0, 5), b, sizeof b);
        assert(!strcmp(b, "Csus4"));
        cn_chord_label(0, 0x0049, b, sizeof b);     /* a dim the rules might voice: named too */
        assert(!strcmp(b, "Cdim"));
        /* the screen's names (the lower-case m and b slots, capitals else) and the numerals, both styles, in C major */
        cn_chord_name(2, cn_pcs_of(2, 3), 1, b, sizeof b);
        assert(!strcmp(b, "D" "\x81" "7"));          /* Dm7, as the CHORD track writes it (no more "D-7") */
        cn_chord_name(5, cn_pcs_of(5, 4), 1, b, sizeof b);
        assert(!strcmp(b, "F" "\x8A" "7"));          /* FΔ7 (the header's FONT_L, and every screen symbol) */
        cn_chord_name(11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5)), 1, b, sizeof b);
        assert(!strcmp(b, "B\xb0"));                 /* B dim: the degree sign */
        trk[0].p[P_ROOT] = 0, trk[0].p[P_SCALE] = 1; /* C MAJ */
        cn_roman(&trk[0], 2, cn_pcs_of(2, 3), 0, b, sizeof b);
        assert(!strcmp(b, "ii7"));
        cn_roman(&trk[0], 2, cn_pcs_of(2, 3), 1, b, sizeof b);
        assert(!strcmp(b, "\x82\x82" "7"));         /* ii7, lower-case slots */
        cn_roman(&trk[0], 7, cn_pcs_of(7, 2), 0, b, sizeof b);
        assert(!strcmp(b, "V7"));
        cn_roman(&trk[0], 10, cn_pcs_of(10, 0), 0, b, sizeof b);
        assert(!strcmp(b, "bVII"));                  /* borrowed: the flat */
        cn_roman(&trk[0], 10, cn_pcs_of(10, 0), 1, b, sizeof b);
        assert(!strcmp(b, "\x80" "VII"));            /* the screen's lower-case b, as the CHORD track's */
        cn_roman(&trk[0], 5, cn_pcs_of(5, 4), 1, b, sizeof b);
        assert(!strcmp(b, "IV" "\x81\x84\x85" "7"));  /* IVmaj7, lower-case slots (m a j) */
        cn_roman(&trk[0], 11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5) | (1u << 9)), 0, b, sizeof b);
        assert(!strcmp(b, "vii/o7"));                /* half-diminished, text: ASCII (RomanText's /o) */
        cn_roman(&trk[0], 11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5) | (1u << 9)), 1, b, sizeof b);
        assert(!strcmp(b, "\x83\x82\x82" "\x89" "7")); /* viiø7, screen slots v i i oslash */
        trk[0].p[P_ROOT] = 9;                        /* A MAJ: C is the flat third */
        cn_roman(&trk[0], 0, cn_pcs_of(0, 0), 0, b, sizeof b);
        assert(!strcmp(b, "bIII"));
        trk[0].p[P_SCALE] = 2;                       /* A MIN: C is the key's own III (Canon counts minor keys from */
        cn_roman(&trk[0], 0, cn_pcs_of(0, 0), 0, b, sizeof b);   /* the minor scale) */
        assert(!strcmp(b, "III"));
        trk[0].p[P_ROOT] = 0, trk[0].p[P_SCALE] = 1;
    }
    theory_matrix();

    /* history follows the chosen chord's root */
    init_key(0, 1, CANON_TOP);
    assert(chord_at(&trk[0], 64, 0) == 3);
    assert(cn_prev_ok[0] && cn_prev[0] == 0u);  /* C major */

    /* the keyboard path itself: input_on plays the chosen chord at once */
    {
        track_t *t = &trk[0];
        memset(trk, 0, sizeof trk);
        memset(&song, 0, sizeof song);
        host_tracks_init();
        kb_prev = 0;
        usb.config = 1;
        mo_w = mo_r = 0;
        song.sel = 0;
        song.octave = 0;
        memset(cn_prev, 0, sizeof cn_prev);
        memset(cn_prev_ok, 0, sizeof cn_prev_ok);
        memset(cn_prev_pcs, 0, sizeof cn_prev_pcs);
        memset(cn_hist_q, 0, sizeof cn_hist_q);
        memset(cn_hist_step, 0, sizeof cn_hist_step);
        memset(cn_hist_len, 0, sizeof cn_hist_len);
        memset(&cn_sug, 0, sizeof cn_sug);
        cn_ver++;
        memset(vl_prev, 0, sizeof vl_prev);
        memset(vl_n, 0, sizeof vl_n);
        t->p[P_QUANT] = 2;
        t->p[P_SCALE] = 1;                      /* C major */
        t->p[P_ROOT] = 0;
        t->p[P_VLEAD] = 0;
        t->p[P_CHORD] = CANON_ROOT;
        fm1_in.notes = 1u << 7;                 /* key 7 = C4 */
        keyboard_block();
        assert(kb_kind[7] == KS_NOTE && kb_n[7] == 3);
        assert(kb_nt[7][0] == 60 && kb_nt[7][1] == 64 && kb_nt[7][2] == 67);
        fm1_in.notes = 0;
        keyboard_block();
        /* a fresh history for the CANON TOP run: C is the first chord here */
        memset(cn_prev_ok, 0, sizeof cn_prev_ok);
        memset(cn_hist_len, 0, sizeof cn_hist_len);
        memset(&cn_sug, 0, sizeof cn_sug);
        cn_ver++;
        memset(vl_n, 0, sizeof vl_n);
        t->p[P_CHORD] = CANON_TOP;              /* CANON TOP: C, then E over it (Am after C) */
        fm1_in.notes = 1u << 7;
        keyboard_block();
        fm1_in.notes = (1u << 7) | (1u << 11);  /* key 11 = E4 */
        keyboard_block();
        assert(kb_n[11] == 3);
        assert(kb_nt[11][0] == 57 && kb_nt[11][1] == 60 && kb_nt[11][2] == 64);
        fm1_in.notes = 0;
        keyboard_block();
    }

    /* every scale, root, note and a few modifier sets: 1..4 notes, ascending, in range, top kept */
    {
        static const uint32_t MODS[] = {0, CM_SEVEN, CM_MINOR | CM_NINE, CM_SUS4 | CM_INV};
        uint32_t sc, rt, mode, note, mi;
        for (sc = 0; sc < 16u; sc++)
            for (rt = 0; rt < 12u; rt++)
                for (mode = 0; mode < 2u; mode++) {
                    init_key((int)rt, (int)sc, mode ? CANON_TOP : CANON_ROOT);
                    for (note = 0; note < 128u; note++)
                        for (mi = 0; mi < sizeof MODS / sizeof MODS[0]; mi++) {
                            uint8_t c[4];
                            uint32_t k = canon_notes(&trk[0], note, MODS[mi], c, 1), q;
                            assert(k >= 1u && k <= 4u && c[0] <= 127u);
                            for (q = 1; q < k; q++)
                                assert(c[q - 1u] < c[q] && c[q] <= 127u);
                            if (mode)               /* CANON TOP keeps the played note on top, always */
                                assert(c[k - 1u] == note);
                        }
                }
    }

    /* Canon f205aa3: long progressions with VLEAD stay in the home register (no upward/downward drift) */
    {
        static const uint8_t FIFTHS[12] = {60, 67, 62, 69, 64, 71, 66, 61, 68, 63, 70, 65};
        uint8_t lap1_max = 0, lap4_max = 0, lap1_min = 127, lap4_min = 127;
        uint32_t lap, i;
        init_key(0, 0, CANON_ROOT);             /* chromatic: play every root in the circle of fifths */
        trk[0].p[P_VLEAD] = 1;
        for (lap = 0; lap < 4u; lap++) {
            for (i = 0; i < 12u; i++) {
                uint8_t c[4];
                uint32_t k = canon_notes(&trk[0], FIFTHS[i], 0, c, 1);
                assert(k >= 3u && c[0] >= 48u && c[k - 1u] <= 84u);
                assert(c[0] == FIFTHS[i]); /* VLEAD pins the played bass note at the bottom */
                if (lap == 0u) {
                    if (c[k - 1u] > lap1_max) lap1_max = c[k - 1u];
                    if (c[0] < lap1_min) lap1_min = c[0];
                } else if (lap == 3u) {
                    if (c[k - 1u] > lap4_max) lap4_max = c[k - 1u];
                    if (c[0] < lap4_min) lap4_min = c[0];
                }
            }
        }
        assert(lap4_max <= lap1_max + 2u);
        assert(lap4_min + 2u >= lap1_min);
    }

    puts("canon: the 996 B model's chords, deck, history, voice leading and modifiers ok");
    return 0;
}

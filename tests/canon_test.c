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

    /* the labels: the root's name and the quality's suffix */
    {
        char b[8];
        cn_chord_label(9, cn_pcs_of(9, 1), b, 8);
        assert(!strcmp(b, "Am"));
        cn_chord_label(2, cn_pcs_of(2, 3), b, 8);
        assert(!strcmp(b, "Dm7"));
        cn_chord_label(5, cn_pcs_of(5, 4), b, 8);
        assert(!strcmp(b, "Fmaj7"));
        cn_chord_label(0, cn_pcs_of(0, 5), b, 8);
        assert(!strcmp(b, "Csus4"));
        cn_chord_label(0, 0x0049, b, 8);     /* a dim the rules might voice: named too */
        assert(!strcmp(b, "Cdim"));
        /* the screen's names (capitals only) and the roman numerals, both styles, in C major */
        cn_chord_name(2, cn_pcs_of(2, 3), 1, b, 8);
        assert(!strcmp(b, "D-7"));
        cn_chord_name(5, cn_pcs_of(5, 4), 1, b, 8);
        assert(!strcmp(b, "FMA7"));
        cn_chord_name(11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5)), 1, b, 8);
        assert(!strcmp(b, "B\xb0"));                      /* B dim: the degree sign */
        cn_roman(0, 2, cn_pcs_of(2, 3), 0, b, 8);
        assert(!strcmp(b, "ii7"));
        cn_roman(0, 2, cn_pcs_of(2, 3), 1, b, 8);
        assert(!strcmp(b, "\x82\x82" "7"));         /* ii7, lower-case slots */
        cn_roman(0, 7, cn_pcs_of(7, 2), 0, b, 8);
        assert(!strcmp(b, "V7"));
        cn_roman(0, 10, cn_pcs_of(10, 0), 0, b, 8);
        assert(!strcmp(b, "bVII"));                       /* borrowed: the flat */
        cn_roman(0, 10, cn_pcs_of(10, 0), 1, b, 8);
        assert(!strcmp(b, "\x7fVII"));                    /* the screen's flat sign */
        cn_roman(0, 5, cn_pcs_of(5, 4), 0, b, 8);
        assert(!strcmp(b, "IVmaj7"));
        cn_roman(0, 5, cn_pcs_of(5, 4), 1, b, 8);
        assert(!strcmp(b, "IV" "\x81\x84\x85" "7"));  /* IVmaj7, lower-case slots (m a j) */
        cn_roman(0, 11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5) | (1u << 9)), 0, b, 8);
        assert(!strcmp(b, "vii\xf8" "7"));                /* half-diminished, text: lowercase oslash */
        cn_roman(0, 11, (uint16_t)((1u << 11) | (1u << 2) | (1u << 5) | (1u << 9)), 1, b, 8);
        assert(!strcmp(b, "\x83\x82\x82" "\x89" "7")); /* viiø7, screen slots v i i oslash */
        cn_roman(9, 0, cn_pcs_of(0, 0), 0, b, 8);
        assert(!strcmp(b, "bIII"));                       /* in A: C is the flat third */
    }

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

    puts("canon: the 996 B model's chords, deck, history, voice leading and modifiers ok");
    return 0;
}

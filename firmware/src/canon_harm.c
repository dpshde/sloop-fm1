/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* Canon-style harmony in chord mode (seq.c P_CHORD): a port of github.com/dpshde/canon's
 * chord suggestion. Every chord after the first is canon_m2_1k's model, a 996 B integer
 * ChordMixer trained on Canon's M2 distributions (ml/train_sloop_deck.py, CANON-M2-1K.md).
 * The first chord of a part, with no history to condition the model on, falls back to a port
 * of canon-suggest's rules(): the key's own triads, chords borrowed from the parallel mode,
 * and secondary dominants, weighted by root motion from the last chord played on the part.
 *
 * Two modes, both played at once from the keys (input_on), never from the audio interrupt:
 *   CANON      the played note is the chord's root: the model's best quality for it, voiced
 *              from the played note up
 *   CANON TOP  the played note is the chord's top note: the first Safe -> Color -> Bold
 *              suggestion holding it (else the best ranked one), voiced under it; with VLEAD
 *              on, the tones under the top sit nearest the last chord on the part
 *
 * Canon's letter-name spelling stays off the device: the notes are pitch classes here, as
 * everywhere in SLOOP. Integer only, no allocation; the tables are the scales already in
 * seq.c. The SEL page's keys (ui_layers.c LY_SCALE) label every key with its chord and stripe
 * the model's suggestions by band (cn_note_band). */
/* FELUCCA_CANON_GAP (the FM-1 build, CANON-GAP.md): the Canon UI and the model live in the Canon gap, flash
 * 0x93000..0x96FFF past the app slot, which the web installer writes after the update. canon_live says the gap holds
 * this build's code (canon_gap.c checks it once, from the UI); until then, and for good when it is missing or stale,
 * every path into it is closed and the FM-1 is the upstream SLOOP: CANON / CANON TOP play as TRIAD. The host builds
 * (tests, the browser FM-1) have no gap: canon_live is always 1. */
#ifndef FELUCCA_CANON_GAP
#define FELUCCA_CANON_GAP 0
#endif
#if FELUCCA_CANON_GAP
static volatile uint8_t canon_live;
static void canon_gap_boot(void);
static void ct_gap_confirm(void);
#else
#define canon_live 1
#endif
#include "canon_m2_1k.c"        /* the 996 B model and its Safe / Color / Bold deck picker */

#define CANON_ROOT 6u                       /* P_CHORD values (params.c N_CHORD) */
#define CANON_TOP  7u

#define CN_MAJ 0x0AB5u                      /* 0 2 4 5 7 9 11 semitones */
#define CN_MIN 0x05ADu                      /* 0 2 3 5 7 8 10 */

typedef struct {
    uint8_t root;                           /* pitch class */
    uint16_t pcs;                           /* 12-bit set of the chord's pitch classes */
    uint16_t w;                             /* Canon's source weight x10: diatonic 10, borrowed 4, secondary 3 */
    uint8_t tier;                           /* 0 Safe, 1 Colorful, 2 Bold (Canon's tiers, by source) */
} cn_cand_t;

static uint8_t cn_prev[NPART];              /* the last chord's root on each part */
static uint8_t cn_prev_ok[NPART];
static uint16_t cn_prev_pcs[NPART];         /* and its pitch classes (a suggestion never repeats it) */
static uint8_t cn_prev_play[NPART];         /* the pitch class that was played for it, and its chord */
static uint16_t cn_prev_base[NPART];        /* before the modifiers: the same note again plays it again */
static uint8_t cn_hist_q[NPART][8];         /* the chords played on each part, newest first, as the */
static uint8_t cn_hist_step[NPART][8];      /* model hears them: its quality bucket, and the root motion */
static uint8_t cn_hist_len[NPART];          /* to the newer chord in semitones up (slot 0 holds 12) */
static uint32_t cn_ver;                     /* bumped by every played chord: the answer cache's generation */
static uint8_t cn_label_root;               /* the last chord's root pitch class (the SEL page's key labels) */
static uint16_t cn_label_pcs;               /* and its pitch classes (the label's quality suffix) */

static uint32_t cn_pc(int32_t n) { n %= 12; return (uint32_t)(n < 0 ? n + 12 : n); }
static uint32_t cn_pop(uint32_t m) { uint32_t n = 0; while (m) { n += m & 1u; m >>= 1; } return n; }

/* the key's scale as chord mode hears it (CHR: the minor scale, as kb_pitch takes it, seq.c) */
static uint32_t cn_mask(const track_t *t) { return t->p[P_SCALE] ? scale_mask(t) : SCALE_MASK[2]; }
static uint32_t cn_tonic(const track_t *t) { return cn_pc(t->p[P_ROOT]); }
static int cn_minor(uint32_t mask) { return ((mask >> 3) & 1u) && !((mask >> 4) & 1u); }

/* the scale's notes above the tonic, off[0..12] (a degree past the octave wraps) */
static uint32_t cn_off(uint32_t mask, uint32_t *off)
{
    uint32_t i, n = 0;
    for (i = 0; i < 12u && n < 7u; i++)
        if ((mask >> i) & 1u)
            off[n++] = i;
    if (!n)
        off[n++] = 0;
    for (i = n; i < 13u; i++)
        off[i] = off[i % n] + 12u * (i / n);
    return n;
}

/* the triad (and seventh) on scale degree d, as a set of absolute pitch classes */
static uint16_t cn_triad(uint32_t mask, uint32_t tonic, uint32_t d, uint32_t seventh)
{
    uint32_t off[13];
    (void)cn_off(mask, off);
    return (uint16_t)((1u << ((tonic + off[d]) % 12u)) | (1u << ((tonic + off[d + 2u]) % 12u)) |
                      (1u << ((tonic + off[d + 4u]) % 12u)) |
                      (seventh ? (1u << ((tonic + off[d + 6u]) % 12u)) : 0u));
}

/* Canon's root-motion weight x10 (rules() motion_weight) */
static uint32_t cn_motion(uint32_t from, uint32_t to)
{
    switch ((to + 12u - from) % 12u) {
    case 5: return 16u;
    case 7: return 13u;
    case 3: case 4: case 8: case 9: return 12u;
    case 2: case 10: return 11u;
    case 1: case 11: return 7u;
    case 6: return 5u;
    default: return 2u;
    }
}

static uint32_t cn_push(cn_cand_t *o, uint32_t k, uint32_t max, uint8_t root, uint16_t pcs, uint16_t w, uint8_t tier)
{
    uint32_t i;
    for (i = 0; i < k; i++)
        if (o[i].pcs == pcs && o[i].root == root)
            return k;                       /* the first (the key's own chord) wins, as rules() dedups */
    if (k >= max || !pcs)
        return k;
    o[k].root = root;
    o[k].pcs = pcs;
    o[k].w = w;
    o[k].tier = tier;
    return k + 1u;
}

/* the candidate pool: the key's scale, borrowed from the parallel mode, and secondary dominants */
static uint32_t cn_candidates(const track_t *t, cn_cand_t *o, uint32_t max)
{
    uint32_t mask = cn_mask(t), tonic = cn_tonic(t), off[13], poff[13], pmask, d, k = 0;
    int minor = cn_minor(mask);
    (void)cn_off(mask, off);
    pmask = minor ? CN_MAJ : CN_MIN;
    (void)cn_off(pmask, poff);

    for (d = 0; d < 7u; d++) {              /* Safe: the key's triads */
        uint32_t root = (tonic + off[d]) % 12u;
        k = cn_push(o, k, max, (uint8_t)root, cn_triad(mask, tonic, d, 0), 10u, 0u);
    }
    if (minor) {                            /* the harmonic V: canon-suggest's minor scale holds both v and V */
        uint32_t root = (tonic + 7u) % 12u;
        k = cn_push(o, k, max, (uint8_t)root,
                    (uint16_t)((1u << root) | (1u << ((root + 4u) % 12u)) | (1u << ((root + 7u) % 12u))), 10u, 0u);
    }
    for (d = 0; d < 7u; d++) {              /* Colorful: the parallel mode's triads */
        uint32_t root = (tonic + poff[d]) % 12u;
        k = cn_push(o, k, max, (uint8_t)root, cn_triad(pmask, tonic, d, 0), 4u, 1u);
    }
    for (d = 1; d < 7u; d++) {              /* Bold: the secondary dominant (a 7th) of each other diatonic chord */
        uint32_t root = (tonic + off[d]) % 12u, dr;
        int dim = (off[d + 2u] - off[d]) % 12u == 3u && (off[d + 4u] - off[d]) % 12u == 6u;
        if (dim)
            continue;
        dr = (root + 7u) % 12u;
        k = cn_push(o, k, max, (uint8_t)dr,
                    (uint16_t)((1u << dr) | (1u << ((dr + 4u) % 12u)) | (1u << ((dr + 7u) % 12u)) |
                               (1u << ((dr + 10u) % 12u))),
                    3u, 2u);
    }
    return k;
}

/* ------------------------------------------------- the model (canon_m2_1k) --- */

/* the quality of a chord as the model's input hears it: the trainer's q_bucket (M 0, m 1,
 * the 7 family 2, the m7 family 3, the maj family 4, the dim family 5, anything else 6) */
static uint32_t cn_bucket(uint32_t root, uint16_t pcs)
{
    static const struct { uint16_t rel; uint8_t b; } T[] = {
        {0x0091, 0}, {0x0089, 1},                     /* M, m */
        {0x0491, 2}, {0x0495, 2},                     /* 7, 9 */
        {0x0489, 3}, {0x048D, 3}, {0x0289, 3},        /* m7, m9, m6 */
        {0x0891, 4}, {0x0895, 4}, {0x0291, 4}, {0x0095, 4},   /* maj7, maj9, 6, add9 */
        {0x0049, 5}, {0x0449, 5}, {0x0051, 5},        /* dim, m7b5, b5 */
    };
    uint32_t i, rel = 0, pc;
    for (pc = 0; pc < 12u; pc++)
        if ((pcs >> pc) & 1u)
            rel |= 1u << ((pc + 12u - root) % 12u);
    for (i = 0; i < sizeof T / sizeof T[0]; i++)
        if (T[i].rel == rel)
            return T[i].b;
    return 6u;                                /* sus, aug and the rest */
}

/* the model's six output qualities as pitch classes above the root (cm_quality) */
static const uint16_t CN_QPCS[6] = {0x0091, 0x0089, 0x0491, 0x0489, 0x0891, 0x00A1};   /* M m 7 m7 maj7 sus4 */

static uint16_t cn_pcs_of(uint32_t root, uint32_t qi)
{
    uint32_t pc, m = 0u;
    for (pc = 0; pc < 12u; pc++)
        if ((CN_QPCS[qi] >> pc) & 1u)
            m |= 1u << ((root + pc) % 12u);
    return (uint16_t)m;
}

/* ---- Canon's theory: every chord name and roman numeral on the device comes from here (canon_harm.c's SEL labels,
 * the header's chord tag, the CHORD track's Spine, canon_track.c). A port of github.com/dps-studios/canon
 * engine/theory (vocab.rs's chord types, symbols.rs, numeral.rs figure(), keyspell.rs letter_degree_in_key). The chord
 * is read from its pitch classes, never looked up: the third says major (4) / minor (3) / sus (none: 5 sus4, 2 sus2,
 * the fifth alone a power chord); a minor third on a flat fifth is diminished (with a 6th a dim7, a b7 half-
 * diminished), a major third on a sharp fifth augmented; then the seventh (b7 "7", 7 "maj7") with the highest natural
 * extension over it (9 11 13; with no seventh 6, 6/9, add9, add11), then the alterations (b5 #5 b9 #9 #11 b13). The
 * numeral's case says the third (lower case: minor, diminished), its figure the rest without the minor m:
 * Dm9 ii9, Bm7b5 viiø7, Bdim7 vii°7, Cm(maj7) imaj7 (the FM-1's spelling of Canon's i(maj7)), Eaug III+. */
enum { CNQ_SCR = 1, CNQ_RN = 2 };       /* the FM-1's screen (else ASCII text); a numeral's figure (else a chord symbol) */
#define CN_b "\x80"                     /* the screen's lower-case slots (gen_font.py 0x80..0x89; canon_track.c CT_*) */
#define CN_m "\x81"
#define CN_D "\x8A"                     /* the screen's jazz Δ (FONT_L / FONT_S, gen_font.py): "FΔ7", "CΔ9" */
static void cn_cat(char *o, const char *s, uint32_t sz)
{
    uint32_t n = str_len(o);
    if (n < sz)
        str_cpy(o + n, s, sz - n);
}
/* the chord on a root, rel its pitch classes above it (bit 0 the root): its symbol ("m7"; scr "m7" with the lower-
 * case m, "Δ7", "\xb0" "7") or with CNQ_RN its numeral's figure ("7"; half-diminished scr "\x89" "7", text "/o7",
 * diminished text "o") into o; 1 when the third is minor (the numeral in lower case). Built as tokens of CNQ_TOK. */
static const char CNQ_TOK[] = "maj\0" "13\0" "11\0" "9\0" "7\0" "6\0" "/9\0" "5\0" "add9\0" "add11\0" "sus4\0" "sus2\0"
                              "b5\0" "#5\0" "b9\0" "#9\0" "#11\0" "b13\0" "%\0" "o\0" "+\0" "(\0" ")";
enum { K_MAJ, K_13, K_11, K_9, K_7, K_6, K_SL9, K_5, K_ADD9, K_ADD11, K_SUS4, K_SUS2,
       K_B5, K_S5, K_B9, K_S9, K_S11, K_B13, K_HD, K_DIM, K_AUG, K_LP, K_RP };
/* the alterations, in order: the tone (bit above the root), when (1 with the fifth, 2 without it, 4 a major third) */
static const uint8_t CNQ_ALT[6][3] = {{6, 2, K_B5}, {8, 2, K_S5}, {1, 0, K_B9}, {3, 4, K_S9}, {6, 1, K_S11}, {8, 1, K_B13}};
static uint32_t cn_qual(uint32_t rel, uint32_t fl, char *o, uint32_t sz)
{
    uint8_t k[12];
#if FELUCCA_CANON_GAP
    fl |= CNQ_SCR;                                       /* (the FM-1 names chords on its screen only: no text path) */
#endif
    uint32_t t3 = rel & 0x10u ? 4u : rel & 8u ? 3u : 0u, p5 = rel >> 7 & 1u, b7 = rel >> 10 & 1u, m7 = rel >> 11 & 1u,
             six = rel >> 9 & 1u, s4 = !t3 && (rel & 0x20u), s2 = !t3 && !s4 && (rel & 4u), nine = (rel & 4u) && !s2,
             eleven = t3 && (rel & 0x20u), minor = t3 == 3u, n = 0, i, j, a;
    const char *s;
    if (minor && (rel & 0x40u) && !p5) {                /* diminished: half-diminished viiø7 (symbol m7b5), dim7, dim */
        if (b7) {
            if (fl & CNQ_RN)
                k[n++] = K_HD;
            k[n++] = K_7;
            if (!(fl & CNQ_RN))
                k[n++] = K_B5;
        } else {
            minor = 2u;                                  /* (the sign says it: no m) */
            k[n++] = K_DIM;
            if (m7 && !six)
                k[n++] = K_MAJ;
            if (six | m7)
                k[n++] = K_7;
        }
        rel = 0;                                         /* (no extension, no alteration after it) */
    } else if (t3 == 4u && (rel & 0x100u) && !p5) {     /* augmented: +, +7, +maj7 */
        k[n++] = K_AUG;
        if (m7 && !b7)
            k[n++] = K_MAJ;
        if (b7 | m7)
            k[n++] = K_7;
        rel = 0;
    } else if (b7 | m7) {                                /* a seventh: 7, maj7, with its highest extension 9 11 13 */
        if (!b7)
            k[n++] = K_MAJ;
        k[n++] = six ? K_13 : eleven ? K_11 : nine ? K_9 : K_7;
        nine = eleven = 0;
    } else if (six) {
        k[n++] = K_6;                                    /* 6, 6/9 */
        if (nine)
            k[n++] = K_SL9;
        nine = 0;
    } else if (!t3 && !s4 && !s2 && p5)
        k[n++] = K_5;                                    /* a power chord */
    if (rel) {
        if (nine)
            k[n++] = K_ADD9;
        if (eleven)
            k[n++] = K_ADD11;
        if (s4 | s2)
            k[n++] = s4 ? K_SUS4 : K_SUS2;
        a = n;
        if (!n)
            k[n++] = K_LP;                               /* led by an accidental: "(b5)" (Canon's guard), else undone */
        for (i = 0; i < 6u; i++) {
            j = CNQ_ALT[i][1];
            if ((rel >> CNQ_ALT[i][0] & 1u) && (!(j & 1u) || p5) && (!(j & 2u) || !p5) && (!(j & 4u) || t3 == 4u) &&
                !(i == 1u && (rel & 0x40u)))             /* (b5 and #5 both: the b5) */
                k[n++] = CNQ_ALT[i][2];
        }
        if (!a)
            n == 1u ? (void)(n = 0) : (void)(k[n++] = K_RP);
    }
    o[0] = 0;
    if (minor == 1u && !(fl & CNQ_RN))
        cn_cat(o, fl & CNQ_SCR ? CN_m : "m", sz);
    for (i = 0; i < n; i++) {
        if (k[i] == K_MAJ && (fl & CNQ_SCR) && !(fl & CNQ_RN)) {
            cn_cat(o, CN_D, sz);                         /* "Δ7", "Δ9": the header's FONT_L, every screen symbol */
            continue;
        }
        for (s = CNQ_TOK, j = k[i]; j; j--)
            while (*s++) {}
        for (; *s; s++) {
            char c = *s, b[2] = {c, 0};
            const char *t = b;
            if (c == 'o')
                t = fl & CNQ_SCR ? "\xb0" : fl & CNQ_RN ? "o" : "dim";
            else if (c == '%')
                t = fl & CNQ_SCR ? "\x89" : "/o";        /* (Terminus lower-case oslash; ASCII: RomanText's /o) */
            else if (c == '+' && !(fl & (CNQ_SCR | CNQ_RN)))
                t = "aug";
            else if (c >= 'a' && (fl & CNQ_SCR)) {      /* the screen: the font's lower-case slots (every letter a
                                                         * quality spells: m, sus, add, b), a capital only for one
                                                         * without a slot; maj7 is Δ, below */
                for (j = 0; "bmivajsud"[j] && "bmivajsud"[j] != c; j++) {}
                b[0] = (char)("bmivajsud"[j] ? 0x80u + j : (uint32_t)c - 32u);
            }
            cn_cat(o, t, sz);
        }
    }
    return minor != 0u;
}

/* a chord's roman numeral in a key (key: its root pitch class, mask: its scale above it, rel: the chord above its
 * root). The degree as Canon counts it (keyspell.rs): in a seven-note scale holding the root, its place in the scale
 * (A harmonic minor's G#: vii); else from Canon's spelling of the key's mode (minor: a minor third in the scale) --
 * major bII bIII #IV bVI bVII, minor bII #III #IV #VI #VII. scr 0: ASCII ("bVII", "viio7", "vii/o7"); 1 the screen */
static void cn_numeral(uint32_t key, uint32_t mask, uint32_t root, uint32_t rel, int scr, char *o, uint32_t sz)
{
    static const uint8_t REF[2][12] = {{0, 9, 1, 10, 2, 3, 19, 4, 13, 5, 14, 6},   /* degree, +8 flat, +16 sharp */
                                       {0, 9, 1, 2, 18, 3, 19, 4, 5, 21, 6, 22}};
    static const char RMN[] = "I\0  II\0 III\0IV\0 V\0  VI\0 VII";
    char f[24];
    uint32_t iv = (root + 12u - key % 12u) % 12u, d, lower, i;
    mask &= 0x0FFFu;
    d = cn_pop(mask) == 7u && (mask >> iv & 1u) ? cn_pop(mask & ((1u << iv) - 1u)) : REF[(mask & 0x18u) == 8u][iv];
#if FELUCCA_CANON_GAP
    scr = 1;                                             /* (as cn_qual) */
#endif
    lower = cn_qual(rel, (scr ? CNQ_SCR : 0u) | CNQ_RN, f, sizeof f);
    o[0] = 0;
    cn_cat(o, d & 8u ? (scr ? CN_b : "b") : d & 16u ? "#" : "", sz);
    for (i = (d & 7u) * 4u; RMN[i]; i++) {
        char c[2] = {RMN[i], 0};
        if (lower)
            c[0] = scr ? (char)(c[0] == 'I' ? 0x82 : 0x83) : (char)(c[0] + 32);
        cn_cat(o, c, sz);
    }
    cn_cat(o, f, sz);
}
static uint32_t cn_rel(uint32_t root, uint16_t pcs) { return (((uint32_t)pcs << 12 | pcs) >> (root % 12u)) & 0x0FFFu; }
static uint32_t cn_key_mask(const track_t *t)          /* the scale its chords are built in (seq.c chord_notes) */
{
    return t->p[P_SCALE] ? SCALE_MASK[clamp(t->p[P_SCALE], 0, NSCALES - 1)] : SCALE_MASK[2];
}

/* a chord's name: scr 0 "Am", "Dm7", "Fmaj7", "Bdim"; scr 1 (the screen) the same with its lower-case m and b,
 * "F" CN_D "7", "B\xb0" */
static void cn_chord_name(uint32_t root, uint16_t pcs, int scr, char *o, uint32_t sz)
{
    str_cpy(o, N_NOTE[root % 12u], sz);
    if (pcs) {
        uint32_t n = str_len(o);
        if (n < sz)
            (void)cn_qual(cn_rel(root, pcs), scr ? CNQ_SCR : 0u, o + n, sz - n);
    }
}
static void cn_chord_label(uint32_t root, uint16_t pcs, char *o, uint32_t sz) { cn_chord_name(root, pcs, 0, o, sz); }

/* its roman numeral in the track's key (cn_numeral): scr 0 "ii7", "V7", "bVII", "viio"; scr 1 the screen's */
static void cn_roman(const track_t *t, uint32_t root, uint16_t pcs, int scr, char *o, uint32_t sz)
{
    cn_numeral(cn_pc(t->p[P_ROOT]), cn_key_mask(t), root, pcs ? cn_rel(root, pcs) : 0x91u, scr, o, sz);
}
/* the screen's "Dm7 ii7": the name, sep, the numeral (the headers' chord tag, the SEL page, the played-chord message) */
static void cn_tag(const track_t *t, uint32_t root, uint16_t pcs, const char *sep, char *o, uint32_t sz)
{
    char rn[16];
    cn_chord_name(root, pcs, 1, o, sz);
    cn_roman(t, root, pcs, 1, rn, sizeof rn);
    cn_cat(o, sep, sz);
    cn_cat(o, rn, sz);
}

/* the model's answers for one part and mode, built once per played chord (cn_ver: two forward
 * passes) and read by both the played chord and the SEL page, so a key always sounds exactly
 * what its label says. deck: the Safe -> Color -> Bold suggestions, roots made absolute. */
typedef struct {
    uint32_t ver;                            /* what it was built from: the generation, */
    uint8_t part, top, prev, len;            /* the part, the mode, the last chord, the history's length */
    uint16_t key;                            /* and the key's pitch classes (0: CHR, no key) */
    uint8_t root[12], q[12], band[12];       /* per played pitch class: its chord (root, quality, band) */
    uint16_t pcs[12];                        /*   band 0..2 a deck suggestion, 3 the ranked answer */
    uint8_t deck_n, deck_root[5], deck_q[5], deck_band[5];
} cn_sug_t;
static cn_sug_t cn_sug;

/* CANON TOP: what the played note costs as the chord's top, by its role in the chord. The root on
 * top is the melody dragging a block chord along in parallel (G on top: G major, A: A minor...), so
 * it pays the most; the fifth is plain too; the third, the seventh, the fourth, the ninth are the
 * colour that harmonises a melody, and cost nothing. In ranks of the model's order (cn_sug_build)
 * and as a weight /10 on the rules' score (cn_choose_rules): a bias, never a ban. */
#ifndef CN_TOP_TONIC_FREE
#define CN_TOP_TONIC_FREE 1                 /* the first chord: the key's own I pays nothing (a tune on its tonic) */
#endif
#ifndef CN_TOP_ROOT_RANKS
#define CN_TOP_ROOT_RANKS 4u                /* the model's order: the root on top, 4 ranks down */
#endif
#ifndef CN_TOP_FIFTH_RANKS
#define CN_TOP_FIFTH_RANKS 1u               /*   the fifth, 1 */
#endif
#ifndef CN_TOP_ROOT_W10
#define CN_TOP_ROOT_W10 6u                  /* the rules' score (the first chord) x 6/10 for the root on top, */
#endif
#ifndef CN_TOP_FIFTH_W10
#define CN_TOP_FIFTH_W10 9u                 /*   x 9/10 for the fifth */
#endif
static uint32_t cn_top_role_ranks(uint32_t root, uint32_t pc)
{
    uint32_t i = (pc + 12u - root) % 12u;
    return i == 0u ? CN_TOP_ROOT_RANKS : i == 7u ? CN_TOP_FIFTH_RANKS : 0u;
}
static uint32_t cn_top_role_w10(uint32_t root, uint32_t pc)
{
    uint32_t i = (pc + 12u - root) % 12u;
    return i == 0u ? CN_TOP_ROOT_W10 : i == 7u ? CN_TOP_FIFTH_W10 : 10u;
}

/* the key: the scale's pitch classes on its root, absolute (bit pc); 0 on CHR -- no key was chosen. The model
 * hears only the chords played (intervals and qualities), never the key, so cn_sug_build makes each chord pay for
 * its tones outside it: per tone, CN_KEY_ROOT places among the chords on the played root (CANON), CN_KEY_TOP ranks
 * in the model's order (CANON TOP). A bias, not a ban: a borrowed chord the model is sure of still comes. */
#ifndef CN_KEY_ROOT
#define CN_KEY_ROOT 3u
#endif
#ifndef CN_KEY_TOP
#define CN_KEY_TOP 6u
#endif
static uint16_t cn_key_pcs(const track_t *t)
{
    uint32_t m = SCALE_MASK[clamp(t->p[P_SCALE], 0, NSCALES - 1)], r = cn_pc(t->p[P_ROOT]);
    if (!t->p[P_SCALE])
        return 0;
    return (uint16_t)(((m << r) | (m >> (12u - r))) & 0x0FFFu);
}
static uint32_t cn_out(uint16_t key, uint16_t pcs) { return key ? cn_pop(pcs & (uint16_t)~key & 0x0FFFu) : 0u; }

static void cn_sug_build(uint32_t part, int top)
{
    static uint8_t r72[CM_K], q72[CM_K];     /* the full ranking (scratch: one build at a time -- the audio ISR's,
                                              * or the main loop's with the ISR held off, chord_key_notes_ui) */
    uint32_t v = cn_ver;                     /* the generation it is built from, stamped last (below) */
    uint8_t q[8], step[8], dv[5], dq[5], db[5], prev = cn_prev[part], l = cn_hist_len[part];
    uint32_t i, s, pc, n;

    for (s = 0; s < 8u; s++) {
        q[s] = cn_hist_q[part][s];
        step[s] = cn_hist_step[part][s];
    }
    cn_sug.ver = v - 1u;                     /* invalid while it is filled: a reader sees no half-built answers */
    cn_sug.part = (uint8_t)part;
    cn_sug.top = (uint8_t)(top != 0);
    cn_sug.prev = prev;
    cn_sug.len = l;
    cn_sug.key = cn_key_pcs(&trk[part]);

    n = canon_m2_deck(q, step, l, dv, dq, db);
    cn_sug.deck_n = (uint8_t)n;
    for (i = 0; i < n; i++) {
        cn_sug.deck_root[i] = (uint8_t)((prev + dv[i]) % 12u);
        cn_sug.deck_q[i] = dq[i];
        cn_sug.deck_band[i] = db[i];
    }
    (void)canon_m2_topk(q, step, l, CM_K, r72, q72);

    for (pc = 0; pc < 12u; pc++) {
        cn_sug.root[pc] = (uint8_t)pc;
        cn_sug.q[pc] = 0u;
        cn_sug.pcs[pc] = cn_pcs_of(pc, 0u);
        cn_sug.band[pc] = 3u;
        if (!top) {                          /* chord mode: the chords on this root in the model's order (the deck
                                              * first: its pick is what the strip says), each paying for its tones
                                              * outside the key; ord: its place among them */
            uint32_t best = 0xFFFFFFFFu, cost, ord = 0;
            for (i = 0; i < n + CM_K && best > ord; i++) {
                uint32_t r = i < n ? cn_sug.deck_root[i] : (prev + r72[i - n]) % 12u,
                         qi = i < n ? cn_sug.deck_q[i] : q72[i - n];
                uint16_t m;
                if (r != pc)
                    continue;
                m = cn_pcs_of(r, qi);
                cost = ord++ + CN_KEY_ROOT * cn_out(cn_sug.key, m);
                if (cost < best) {
                    best = cost;
                    cn_sug.q[pc] = (uint8_t)qi;
                    cn_sug.pcs[pc] = m;
                    cn_sug.band[pc] = i < n ? cn_sug.deck_band[i] : 3u;
                }
            }
            if (cn_out(cn_sug.key, cn_sug.pcs[pc]) && ((cn_sug.key >> pc) & 1u)) {
                cn_cand_t o[48];                 /* none of the model's six qualities fits the key on this root (ii in
                                                  * minor wants a diminished chord, which the model has not): the
                                                  * key's own chord on it, from the rules (cn_candidates) */
                uint32_t no = cn_candidates(&trk[part], o, 48), j;
                for (j = 0; j < no; j++)
                    if (o[j].root == (uint8_t)pc && !cn_out(cn_sug.key, o[j].pcs)) {
                        cn_sug.pcs[pc] = o[j].pcs;
                        cn_sug.band[pc] = 3u;    /* (not a suggestion of the model's: no stripe) */
                        break;
                    }
            }
        } else {                             /* melody mode: the chords holding it, in the model's order (the */
            uint32_t best = 0xFFFFFFFFu, cost;   /* deck, then the ranking, never the same chord again), */
            for (i = 0; i < n + CM_K; i++) {     /* each paying for the played note's role on top */
                uint32_t r = i < n ? cn_sug.deck_root[i] : (prev + r72[i - n]) % 12u,
                         qi = i < n ? cn_sug.deck_q[i] : q72[i - n];
                uint16_t m = cn_pcs_of(r, qi);
                if (!((m >> pc) & 1u) || (i >= n && r == prev && m == cn_prev_pcs[part]))
                    continue;
                cost = i + cn_top_role_ranks(r, pc) + CN_KEY_TOP * cn_out(cn_sug.key, m);
                if (cost < best) {
                    best = cost;
                    cn_sug.root[pc] = (uint8_t)r;
                    cn_sug.q[pc] = (uint8_t)qi;
                    cn_sug.pcs[pc] = m;
                    cn_sug.band[pc] = i < n ? cn_sug.deck_band[i] : 3u;
                }
                if (best <= i)               /* nothing later can cost less */
                    break;
            }
        }
    }
    cn_sug.ver = v;                          /* complete: valid from now */
}

/* the cache, or 0 when the part has no history yet (the rules answer the first chord) */
static cn_sug_t *cn_sug_get(uint32_t part, int top)
{
    if (part >= NPART || !cn_prev_ok[part] || !cn_hist_len[part])
        return 0;
    if (cn_sug.ver != cn_ver || cn_sug.part != (uint8_t)part || cn_sug.top != (uint8_t)(top != 0) ||
        cn_sug.key != cn_key_pcs(&trk[part]) ||
        cn_sug.prev != cn_prev[part] || cn_sug.len != cn_hist_len[part])
        cn_sug_build(part, top);
    return &cn_sug;
}

/* (the main loop, every frame, CANON-GAP.md "The audio interrupt") the selected track's answers built ahead, with the
 * audio ISR held off, as chord_key_notes_ui builds them: the next key played on it finds them ready (cn_sug_get only
 * compares and reads) instead of running the two forward passes in the audio interrupt. The cache is the same either
 * way (built from the same history), so what a key plays does not change; the ISR still builds it itself when a key
 * comes before the next frame, or on another part (MIDI in) */
static void cn_sug_prewarm(void)
{
    track_t *t = &trk[song.sel % NTRK];
    uint32_t part = trk_index(t);
    if (part >= NPART || (uint32_t)t->p[P_CHORD] < CANON_ROOT || !cn_prev_ok[part] || !cn_hist_len[part])
        return;
    fm1_irq_off();
    (void)cn_sug_get(part, (uint32_t)t->p[P_CHORD] == CANON_TOP);
    fm1_irq_on();
}

/* the SEL page: the band of the suggestion a note plays (0 Safe, 1 Color, 2 Bold, 3 none) */
static uint8_t cn_note_band(const track_t *t, uint32_t note)
{
    uint32_t part = trk_index(t), pc = cn_pc((int32_t)note);
    cn_sug_t *s;
    if (part < NPART && cn_prev_ok[part] && cn_prev_play[part] == pc)
        return 3u;                          /* the last chord's own key: it plays that chord again */
    s = cn_sug_get(part, (uint32_t)t->p[P_CHORD] == CANON_TOP);
    return s ? s->band[pc] : 3u;
}

static int cn_choose_rules(const track_t *t, uint32_t part, int top, uint32_t root_pc, uint32_t melody_pc,
                           uint8_t *cr, uint16_t *pcs, uint8_t *band);

/* the chord for a played note: the model's answer once the part has a history, Canon's rules
 * for the first chord (nothing to condition the model on yet). band out as cn_sug_build's. */
static int cn_choose(const track_t *t, uint32_t part, int top, uint32_t root_pc, uint32_t melody_pc,
                     uint8_t *cr, uint16_t *pcs, uint8_t *band)
{
    cn_sug_t *s;
    uint32_t pc = top ? melody_pc : root_pc;
    *band = 3u;
    if (part < NPART && (s = cn_sug_get(part, top)) != 0) {
        *cr = s->root[pc];
        *pcs = s->pcs[pc];
        *band = s->band[pc];
        return 1;
    }
    return cn_choose_rules(t, part, top, root_pc, melody_pc, cr, pcs, band);
}

/* the rules (the first chord): the best candidate on the played root (CANON) or holding the
 * played note (CANON TOP) */
static int cn_choose_rules(const track_t *t, uint32_t part, int top, uint32_t root_pc, uint32_t melody_pc,
                           uint8_t *cr, uint16_t *pcs, uint8_t *band)
{
    cn_cand_t o[48];
    uint32_t n = cn_candidates(t, o, 48), i, best = 0, bs = 0;
    int found = 0;
    for (i = 0; i < n; i++) {
        uint32_t s;
        if (top ? !(o[i].pcs & (1u << melody_pc)) : o[i].root != (uint8_t)root_pc)
            continue;
        s = o[i].w * (part < NPART && cn_prev_ok[part] ? cn_motion(cn_prev[part], o[i].root) : 10u);
        if (top && !(CN_TOP_TONIC_FREE && o[i].root == cn_pc(t->p[P_ROOT])))
            s = s * cn_top_role_w10(o[i].root, melody_pc) / 10u;   /* the role on top (the key's I: free) */
        if (!found || s > bs || (s == bs && o[i].tier < o[best].tier)) {   /* a tie: Safe first (Canon's tiers) */
            found = 1;
            bs = s;
            best = i;
        }
    }
    if (!found)
        return 0;
    *cr = o[best].root;
    *pcs = o[best].pcs;
    *band = o[best].tier;                   /* Canon's own tiers: diatonic Safe, borrowed Color, secondary Bold */
    return 1;
}

/* CHORD+ modifiers on a pitch-class set (seq.c CM_*) */
static void cn_mods(uint16_t *pcs, uint32_t root, uint32_t mods)
{
    uint32_t p = *pcs, third = 0xFFFFFFFFu, maj = (root + 4u) % 12u, min = (root + 3u) % 12u;
    if ((p >> maj) & 1u)
        third = maj;
    else if ((p >> min) & 1u)
        third = min;
    if (mods & CM_SUS4) {
        if (third != 0xFFFFFFFFu) {
            p &= ~(1u << third);
            p |= 1u << ((root + 5u) % 12u);
        }
    } else if (mods & CM_MINOR) {
        if (third == maj) {
            p &= ~(1u << maj);
            p |= 1u << min;
        } else if (third == min) {
            p &= ~(1u << min);
            p |= 1u << maj;
        }
    }
    if (mods & CM_SEVEN) {
        uint32_t sev = (root + 10u) % 12u;
        if (!((p >> sev) & 1u)) {
            if (cn_pop(p) >= 4u)
                p &= ~(1u << ((root + 7u) % 12u));
            p |= 1u << sev;
        }
    }
    if (mods & CM_NINE) {
        uint32_t nine = (root + 2u) % 12u;
        if (!((p >> nine) & 1u)) {
            if (cn_pop(p) >= 4u)
                p &= ~(1u << ((root + 7u) % 12u));
            p |= 1u << nine;
        }
    }
    *pcs = (uint16_t)p;
}

/* CANON: the played note is the root at the bottom, the other tones above it, in one octave */
static uint32_t cn_voice_root(uint32_t n, uint32_t root_pc, uint16_t pcs, uint8_t *c)
{
    uint32_t pc, k = 0;
    n = (uint32_t)clamp((int32_t)n, 0, 127);
    c[k++] = (uint8_t)n;
    for (pc = 0; pc < 12u; pc++) {
        uint32_t m;
        if (pc == root_pc || !((pcs >> pc) & 1u))
            continue;
        m = n + ((pc + 12u - root_pc) % 12u);
        if (m < 128u && k < 4u)
            c[k++] = (uint8_t)m;
    }
    sort_notes(c, k);
    return k;
}

/* CANON TOP: the played note stays the top; the chord's other tones go under it, one per pitch class */
static uint32_t cn_voice_top(uint32_t n, uint32_t melody_pc, uint16_t pcs, uint8_t *c)
{
    uint32_t pc, k = 0;
    n = (uint32_t)clamp((int32_t)n, 0, 127);
    c[k++] = (uint8_t)n;                    /* the played note: the top, whatever the register */
    for (pc = 0; pc < 12u; pc++) {
        int32_t m;
        if (pc == melody_pc || !((pcs >> pc) & 1u))
            continue;
        m = (int32_t)n - (int32_t)((melody_pc + 12u - pc) % 12u);
        if (m >= 0 && m < (int32_t)n && k < 4u)
            c[k++] = (uint8_t)m;
    }
    sort_notes(c, k);
    return k;
}

/* VLEAD (CANON root mode): pin the played bass note (c[0]) at the bottom so root identity is
 * never broken, and pick the upper-voice inversion and octave nearest the last chord's upper
 * voices, balanced by a soft quadratic spring outside the home octave [c[0]+1..c[0]+13]
 * (ported from canon engine/theory/src/voiceleading.rs) so long progressions stay in register. */
static void cn_voice_lead(uint32_t part, uint8_t *c, uint32_t k)
{
    uint8_t best[4], cand[4];
    int32_t bcost = 0x7FFFFFFF, inv, oct, bass = (int32_t)c[0], anchor = bass + 6;
    uint32_t j, u, pu_off;
    if (k <= 1u) return;
    u = k - 1u;
    pu_off = vl_n[part] > 1u ? 1u : 0u;
    for (inv = 0; inv < (int32_t)u; inv++)
        for (oct = -1; oct <= 1; oct++) {
            int32_t cost = 0, ok = 1;
            cand[0] = (uint8_t)bass;
            for (j = 0; j < u; j++) {
                int32_t v = (int32_t)c[1u + j] + 12 * oct + (j < (uint32_t)inv ? 12 : 0);
                if (v <= bass || v < 24 || v > 108)
                    ok = 0;
                cand[1u + j] = (uint8_t)(v < 0 ? 0 : v > 127 ? 127 : v);
            }
            if (!ok)
                continue;
            sort_notes(cand + 1u, u);
            for (j = 0; j < u; j++) {
                uint32_t pi = pu_off + j;
                int32_t d = (int32_t)cand[1u + j] - vl_prev[part][pi < vl_n[part] ? pi : vl_n[part] - 1u];
                int32_t g = (int32_t)cand[1u + j] - anchor;
                if (d < 0) d = -d;
                if (g < 0) g = -g;
                g = g > 5 ? g - 5 : 0;
                cost += d * 14 + g * g * 4;
            }
            if (cost < bcost) {
                bcost = cost;
                memcpy(best, cand, k);
            }
        }
    if (bcost != 0x7FFFFFFF)
        memcpy(c, best, k);
}

/* VLEAD in CANON TOP: the played note stays the top; every tone under it may sit an octave
 * lower, and the combination nearest the last chord on the part wins */
static void cn_voice_lead_top(uint32_t part, uint8_t *c, uint32_t k)
{
    uint8_t best[4], cand[4];
    int32_t bcost = 0x7FFFFFFF;
    uint32_t comb, ncomb = 1u << (k - 1u), j;
    for (comb = 0; comb < ncomb; comb++) {
        int32_t cost = 0, ok = 1;
        for (j = 0; j < k; j++) {
            int32_t v = (int32_t)c[j] - ((j + 1u < k && ((comb >> j) & 1u)) ? 12 : 0);
            if (v < 0)
                ok = 0;
            cand[j] = (uint8_t)v;
        }
        if (!ok)
            continue;
        sort_notes(cand, k);
        for (j = 0; j < k; j++) {
            int32_t d = (int32_t)cand[j] - (int32_t)vl_prev[part][j < vl_n[part] ? j : vl_n[part] - 1u];
            cost += d < 0 ? -d : d;
        }
        if (cost < bcost) {
            bcost = cost;
            memcpy(best, cand, k);
        }
    }
    if (bcost != 0x7FFFFFFF)
        memcpy(c, best, k);
}

/* the chord a CANON mode key plays: its notes into c[] (<= 4), hist: this is a newly played chord */
static uint32_t canon_notes(track_t *t, uint32_t n, uint32_t mods, uint8_t *c, int hist)
{
    uint32_t part = trk_index(t), played = cn_pc((int32_t)n), k;
    uint8_t cr = (uint8_t)played, band;
    uint16_t pcs = 0, before;
    int top = (uint32_t)t->p[P_CHORD] == CANON_TOP, display = hist == 2,
        again = part < NPART && cn_prev_ok[part] && cn_prev_play[part] == played;

    if (again) {                            /* the same note again: the same chord, not a new step (the */
        cr = cn_prev[part];                 /* model would answer C -> C with another C chord each time) */
        pcs = cn_prev_base[part];
    } else if (!cn_choose(t, part, top, played, played, &cr, &pcs, &band)) {
        if (top) {                          /* nothing holds it (not reachable from the scale-mapped keys) */
            c[0] = (uint8_t)clamp((int32_t)n, 0, 127);
            cn_label_root = (uint8_t)played;
            cn_label_pcs = 0;
            return 1;
        }
        cr = played;                        /* an out-of-key root: a plain major triad, as a last resort */
        pcs = (uint16_t)((1u << cr) | (1u << ((cr + 4u) % 12u)) | (1u << ((cr + 7u) % 12u)));
    }
    before = pcs;
    cn_mods(&pcs, cr, mods);
    if (top && !((pcs >> played) & 1u))     /* a modifier must not take the played note out of the chord */
        pcs = before;

    k = top ? cn_voice_top(n, played, pcs, c) : cn_voice_root(n, cr, pcs, c);
    if (!top && !display && t->p[P_VLEAD] && part < NPART && vl_n[part] && k) {
        cn_voice_lead(part, c, k);
        if ((mods & CM_INV) && k >= 2u && c[0] + 12u < 128u) {
            c[0] = (uint8_t)(c[0] + 12u);
            sort_notes(c, k);
        }
    } else if (top && !display && t->p[P_VLEAD] && part < NPART && vl_n[part] && k >= 2u) {
        cn_voice_lead_top(part, c, k);      /* the played note stays the top, the tones under it lead */
    } else if (!top && (mods & CM_INV) && k >= 2u && c[0] + 12u < 128u) {
        c[0] = (uint8_t)(c[0] + 12u);
        sort_notes(c, k);
    }
    if (part < NPART && k && !display) {
        memcpy(vl_prev[part], c, k);
        vl_n[part] = (uint8_t)k;
        if (hist && !again) {               /* the progression: the model's context for the next chord */
            uint32_t l = cn_prev_ok[part] ? cn_hist_len[part] : 0u, s,   /* a fresh part: no history */
                     st = l ? ((uint32_t)cr + 12u - cn_prev[part]) % 12u : 0u;
            for (s = l < 8u ? l : 7u; s > 0u; s--) {
                cn_hist_q[part][s] = cn_hist_q[part][s - 1u];
                cn_hist_step[part][s] = cn_hist_step[part][s - 1u];
            }
            cn_hist_q[part][0] = (uint8_t)cn_bucket(cr, pcs);
            cn_hist_step[part][0] = 12u;
            if (l)
                cn_hist_step[part][1] = (uint8_t)st;    /* the root motion from the chord before */
            cn_hist_len[part] = (uint8_t)(l < 8u ? l + 1u : 8u);
            cn_prev[part] = (uint8_t)cr;
            cn_prev_pcs[part] = pcs;
            cn_prev_play[part] = (uint8_t)played;
            cn_prev_base[part] = before;
            cn_prev_ok[part] = 1;
            cn_ver++;
        }
    }
    cn_label_root = (uint8_t)cr;
    cn_label_pcs = pcs;
    return k;
}

/* the chord a key plays, whatever the chord mode (legacy shapes in chord_play_notes);
 * hist: 1 a newly played chord (advance the progressions), 0 a sounding one (a modifier, no advance),
 * 2 the SEL page's labels and step entry: build it, touch no history or voice leading */
static uint32_t chord_key_notes(track_t *t, uint32_t n, uint32_t mods, uint8_t *c, int hist)
{
    uint32_t k;
    if ((uint32_t)t->p[P_CHORD] >= CANON_ROOT && canon_live)   /* (no gap: the shapes below, clamped to POWER) */
        return canon_notes(t, n, mods, c, hist);      /* sets cn_label_root and cn_label_pcs */
    k = hist == 2 ? chord_notes(t, n, c) : chord_play_notes(t, n, mods, c);
    cn_label_root = k ? (uint8_t)(c[0] % 12u) : 0;    /* the legacy shapes: the label carries m / 5 (ui_layers) */
    cn_label_pcs = 0;
    return k;
}

/* the main loop's way in (the SEL page's labels and stripes, step entry): on the FM-1 the keys play in the audio
 * ISR (mix_block -> keyboard_block -> key_down), which shares the answer cache, the history and cn_label_* with this.
 * Held off for the call, the ISR never finds a half-built cache (cn_sug_build stamps it first) and this never reads
 * the label of the ISR's chord: the label, root and band come back here, not through the globals. A read of the
 * cache is ~0.05 us on the host; a rebuild (once a chord) ~4 us there, ~0.1-0.4 ms on the FM-1 [estimated] */
static uint32_t chord_key_notes_ui(track_t *t, uint32_t n, uint32_t mods, uint8_t *c, uint8_t *root, uint16_t *pcs,
                                   uint8_t *band)
{
    uint32_t k;
    fm1_irq_off();
    k = chord_key_notes(t, n, mods, c, 2);
    if (root)
        *root = cn_label_root;
    if (pcs)
        *pcs = cn_label_pcs;
    if (band)
        *band = (uint32_t)t->p[P_CHORD] >= CANON_ROOT && canon_live ? cn_note_band(t, n) : 3u;
    fm1_irq_on();
    return k;
}

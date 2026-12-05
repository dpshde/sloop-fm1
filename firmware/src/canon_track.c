/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* Dedicated Canon CHORD track (Track 1 / trk[0]) inside SLOOP.
 *
 * When Track 1 is selected on HOME, the FM-1 becomes the Canon Harmonic Spine +
 * Chord Sculptor, while SLOOP provides all 13 synth engines (PRESETS), FX,
 * sample-accurate 4-track transport, Tracks 2-3 synths, Track 4 drums, Song
 * mode, Web Editor, and brick-proof OTA. */

#define CT_BARS 16u
#define CT_NO_CHORD 0xFFu
#define CT_K_MAX 12u

enum { CT_Q_MAJ, CT_Q_MIN, CT_Q_7, CT_Q_M7, CT_Q_MAJ7, CT_Q_SUS4, CT_Q_COUNT };
enum { CT_EXT_NONE = 0, CT_EXT_9, CT_EXT_6, CT_EXT_11, CT_EXT_SHARP11, CT_EXT_COUNT };
enum { CT_INV_ROOT = 0, CT_INV_1ST, CT_INV_2ND, CT_INV_3RD, CT_INV_COUNT };
enum { CT_SCALE_CHROM = 0, CT_SCALE_MAJ, CT_SCALE_MIN, CT_SCALE_DOR, CT_SCALE_MIX, CT_SCALE_COUNT };

typedef struct {
    uint8_t root;       /* 0..11 or CT_NO_CHORD */
    uint8_t quality;    /* CT_Q_* */
    uint8_t ext;        /* CT_EXT_* */
    uint8_t inv;        /* CT_INV_* */
} ct_bar_t;

typedef struct {
    ct_bar_t bar[CT_BARS];
    uint8_t focus;          /* 0..15 */
    uint8_t key_root;       /* 0..11 */
    uint8_t scale;          /* CT_SCALE_* */
    uint8_t edit_mode;      /* 0: 16-bar Spine, 1: Chord Sculptor */
    uint8_t base_root;
    uint8_t base_kind;      /* 0 maj, 1 min, 2 sus4 */
    uint8_t base_valid;
    uint8_t inited;
    uint8_t prev_n;
    uint8_t prev_notes[4];
    uint32_t preview_off_ms;
    uint32_t rng;
    uint32_t last_sig;
    uint8_t was_drawn;

    /* Reversible history tape for KNOB 2 (slot 0 = pinned OG, 1..31 = generated S/C/B,
     * turning right past the end generates infinitely while preserving history back to OG) */
    uint8_t rec_valid;
    uint8_t rec_bar;
    uint8_t rec_scale;
    uint8_t rec_n;
    uint8_t rec_pos;
    uint8_t rec_pool_n;
    uint8_t rec_pool_idx;
    ct_bar_t rec_og;
    ct_bar_t rec_hist[32];
    uint8_t rec_tier[32];   /* 0=OG, 1=S, 2=C, 3=B */
    uint8_t rec_pool_r[16];
    uint8_t rec_pool_q[16];
    uint8_t rec_pool_t[16];
} canon_trk_t;

static canon_trk_t ct;

static const uint16_t CT_QPCS[CT_Q_COUNT] = {
    0x0091u, 0x0089u, 0x0491u, 0x0489u, 0x0891u, 0x00A1u
};
static const char *const CT_QSYM[CT_Q_COUNT] = {"", "m", "7", "m7", "maj7", "sus4"};
static const char *const CT_PCNAME[12] = {
    "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"
};
static const uint16_t CT_SCALE_MASK[CT_SCALE_COUNT] = {
    0x0FFFu, 0x0AB5u, 0x05ADu, 0x06ADu, 0x06B5u
};
static const char *const CT_SCALE_NAME[CT_SCALE_COUNT] = {
    "CHROM", "MAJ", "MIN", "DOR", "MIX"
};
static const char *const CT_EXT_NAME[CT_EXT_COUNT] = {"NONE", "9", "6", "11", "#11"};
static const uint8_t CT_EXT_SEMI[CT_EXT_COUNT] = {0u, 2u, 9u, 5u, 6u};
static const char *const CT_INV_NAME[CT_INV_COUNT] = {"ROOT", "1ST", "2ND", "3RD"};

static uint8_t ct_pc(int32_t n)
{
    n %= 12;
    return (uint8_t)(n < 0 ? n + 12 : n);
}

static uint16_t ct_chord_pcs(uint8_t root, uint8_t q)
{
    uint32_t m;
    if (root > 11u || q >= CT_Q_COUNT) return 0;
    m = CT_QPCS[q];
    return (uint16_t)(((m << root) | (m >> (12u - root))) & 0x0FFFu);
}

static uint16_t ct_scale_pcs(void)
{
    uint8_t sc = ct.scale < CT_SCALE_COUNT ? ct.scale : CT_SCALE_CHROM;
    uint32_t m = CT_SCALE_MASK[sc], r = ct.key_root % 12u;
    if (sc == CT_SCALE_CHROM) return 0x0FFFu;
    return (uint16_t)(((m << r) | (m >> (12u - r))) & 0x0FFFu);
}

static int ct_chord_fits(uint8_t root, uint8_t q)
{
    if (root > 11u || q >= CT_Q_COUNT) return 0;
    if (ct.scale == CT_SCALE_CHROM) return 1;
    return (ct_chord_pcs(root, q) & ~ct_scale_pcs()) == 0;
}

static uint16_t ct_bar_pcs(uint32_t b)
{
    uint16_t m;
    if (b >= CT_BARS || ct.bar[b].root == CT_NO_CHORD) return 0;
    m = ct_chord_pcs(ct.bar[b].root, ct.bar[b].quality);
    if (ct.bar[b].ext > CT_EXT_NONE && ct.bar[b].ext < CT_EXT_COUNT)
        m |= (uint16_t)(1u << ((ct.bar[b].root + CT_EXT_SEMI[ct.bar[b].ext]) % 12u));
    return m;
}

static uint8_t ct_bar_bass_pc(const ct_bar_t *b)
{
    uint8_t tones[4], n = 0, i;
    uint16_t qm;
    if (!b || b->root > 11u || b->quality >= CT_Q_COUNT) return 0;
    if (b->inv == CT_INV_ROOT) return b->root;
    qm = CT_QPCS[b->quality];
    for (i = 0; i < 12u && n < 4u; i++)
        if ((qm >> i) & 1u) tones[n++] = (uint8_t)((b->root + i) % 12u);
    return n ? tones[b->inv % n] : b->root;
}

static void ct_cat(char *o, const char *s, uint32_t cap)
{
    uint32_t i = str_len(o);
    while (*s && i + 1u < cap) o[i++] = *s++;
    if (i < cap) o[i] = 0;
}

static void ct_bar_name(const ct_bar_t *b, char *out, uint32_t cap)
{
    if (!cap) return;
    out[0] = 0;
    if (!b || b->root > 11u || b->quality >= CT_Q_COUNT) { ct_cat(out, "-", cap); return; }
    ct_cat(out, CT_PCNAME[b->root], cap);
    ct_cat(out, CT_QSYM[b->quality], cap);
    if (b->ext > CT_EXT_NONE && b->ext < CT_EXT_COUNT) {
        ct_cat(out, "(", cap);
        ct_cat(out, CT_EXT_NAME[b->ext], cap);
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

static void ct_bar_roman(const ct_bar_t *b, char *out, uint32_t cap)
{
    static const char *const RM[12] = {
        "I", "bII", "II", "bIII", "III", "IV", "bV", "V", "bVI", "VI", "bVII", "VII"
    };
    uint8_t iv;
    uint32_t i;
    if (!cap) return;
    out[0] = 0;
    if (!b || b->root > 11u) return;
    iv = ct_pc((int32_t)b->root - (int32_t)ct.key_root);
    ct_cat(out, RM[iv], cap);
    if (b->quality == CT_Q_MIN || b->quality == CT_Q_M7) {
        for (i = 0; out[i]; i++)
            if (out[i] >= 'A' && out[i] <= 'Z') out[i] = (char)(out[i] + 32);
    }
    if (b->quality == CT_Q_7 || b->quality == CT_Q_M7) ct_cat(out, "7", cap);
    else if (b->quality == CT_Q_MAJ7) ct_cat(out, "maj7", cap);
    else if (b->quality == CT_Q_SUS4) ct_cat(out, "sus4", cap);
}

static void ct_sort4(uint8_t *a, uint32_t n)
{
    uint32_t i, j;
    for (i = 0; i + 1u < n; i++)
        for (j = i + 1u; j < n; j++)
            if (a[j] < a[i]) { uint8_t t = a[i]; a[i] = a[j]; a[j] = t; }
}

/* Voice bar `b` into up to 4 MIDI notes (bass + upper voices, respecting inv & ext). */
static uint32_t ct_voice_bar(uint32_t b, uint8_t out[4])
{
    static const uint8_t EXT_S[CT_EXT_COUNT] = {0u, 14u, 9u, 17u, 18u};
    const ct_bar_t *cb;
    uint8_t tones[4], tn = 0, i;
    uint16_t qm;
    if (b >= CT_BARS || ct.bar[b].root == CT_NO_CHORD) return 0;
    cb = &ct.bar[b];
    qm = CT_QPCS[cb->quality];
    for (i = 0; i < 12u && tn < 4u; i++)
        if ((qm >> i) & 1u) tones[tn++] = (uint8_t)(48u + ((cb->root + i) % 12u));
    if (!tn) return 0;
    ct_sort4(tones, tn);
    /* Inversion: rotate bottom tone(s) up an octave and anchor bass */
    if (cb->inv > CT_INV_ROOT) {
        uint32_t rot = cb->inv % tn, k;
        for (k = 0; k < rot; k++) {
            tones[0] = (uint8_t)(tones[0] + 12u);
            ct_sort4(tones, tn);
        }
    }
    /* Extension: add or replace the 5th */
    if (cb->ext > CT_EXT_NONE && cb->ext < CT_EXT_COUNT) {
        int en = 48 + (int)cb->root + (int)EXT_S[cb->ext];
        while (en > 76) en -= 12;
        while (en < 52) en += 12;
        if (tn < 4u) {
            tones[tn++] = (uint8_t)en;
        } else {
            uint8_t fpc = (uint8_t)((cb->root + 7u) % 12u);
            uint32_t idx = tn - 1u;
            for (i = 0; i < tn; i++)
                if (tones[i] % 12u == fpc) { idx = i; break; }
            tones[idx] = (uint8_t)en;
        }
        ct_sort4(tones, tn);
    }
    /* Keep bottom voice in a warm register (C3..B3) */
    while (tones[0] > 60u) {
        for (i = 0; i < tn; i++) tones[i] = (uint8_t)(tones[i] - 12u);
    }
    for (i = 0; i < tn; i++) out[i] = tones[i];
    return tn;
}

static void ct_sync_anchor(void)
{
    const ct_bar_t *b = &ct.bar[ct.focus];
    if (b->root == CT_NO_CHORD) { ct.base_valid = 0; return; }
    ct.base_root = b->root;
    ct.base_kind = (b->quality == CT_Q_MIN || b->quality == CT_Q_M7) ? 1u
                 : (b->quality == CT_Q_SUS4 ? 2u : 0u);
    ct.base_valid = 1u;
}

/* Push the 16-bar Harmonic Spine directly into Track 1's native 1BAR sequencer. */
UI_SMALL static void ct_sync_to_seq(void)
{
    track_t *t = &trk[0];
    uint32_t b, last = 3u;
    for (b = 0; b < CT_BARS; b++)
        if (ct.bar[b].root != CT_NO_CHORD && b > last) last = b;
    /* Snap loop length to 4, 8, 12, or 16 bars */
    last = ((last / 4u) + 1u) * 4u;
    if (last > CT_BARS) last = CT_BARS;

    fm1_irq_off();
    t->p[P_VOICE] = V_POLY;    /* CHORD track is always polyphonic, even on mono/bass presets */
    t->p[P_SDIV] = 7;          /* 1BAR per step */
    t->p[P_SLEN] = (int16_t)last;
    t->p[P_SGATE] = 118;       /* lush sustained chords */
    for (b = 0; b < CT_BARS; b++) {
        step_t *s = &t->step[b];
        uint8_t notes[4];
        uint32_t n = ct_voice_bar(b, notes), i;
        s->flags = 0;
        s->lvl = 0;
        s->rat = 0;
        s->vel = 96;
        if (n) {
            s->time = ST_NOTE;
            s->n = (uint8_t)n;
            for (i = 0; i < n; i++) s->note[i] = notes[i];
        } else {
            s->time = ST_REST;
            s->n = 0;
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

UI_SMALL static void canon_trk_init(void)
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
    ct.focus = 0;
    ct.rng = 0xC4A01F11u;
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
        if (ct.bar[b].root == CT_NO_CHORD) continue;
        hr[len] = ct.bar[b].root;
        hq[len] = ct.bar[b].quality;
        len++;
    }
    if (!len) {
        hq[0] = ct.bar[bar].root != CT_NO_CHORD ? ct.bar[bar].quality : CT_Q_MAJ;
        hs[0] = 12u;
        len = 1u;
        origin = ct.bar[bar].root != CT_NO_CHORD ? ct.bar[bar].root : ct.key_root;
    } else {
        hs[0] = 12u;
        for (i = 1; i < len; i++) hs[i] = ct_pc((int32_t)hr[i - 1u] - (int32_t)hr[i]);
        origin = ct.bar[bar].root != CT_NO_CHORD ? ct.bar[bar].root : hr[0];
    }
    n = canon_m2_topk(hq, hs, (uint8_t)len, CT_K_MAX, tiv, tq);
    for (i = 0; i < n && out_n < cap; i++) {
        uint8_t r = ct_pc((int32_t)origin + (int32_t)tiv[i]);
        if (!ct_chord_fits(r, tq[i])) continue;
        roots[out_n] = r;
        quals[out_n] = tq[i];
        out_n++;
    }
    return out_n;
}

static int ct_wrap(int cur, int delta, int count)
{
    int next;
    if (count <= 0) return 0;
    if (cur < 0) return delta > 0 ? 0 : count - 1;
    next = (cur + (delta > 0 ? 1 : -1)) % count;
    return next < 0 ? next + count : next;
}

/* Build the ChordMixer candidate pool for `bar` and initialize the reversible tape
 * with slot 0 pinned to OG. Turning right past the end generates infinitely. */
UI_SMALL static void ct_rec_build(uint32_t bar)
{
    uint8_t hq[8], hs[8], hr[8];
    uint8_t div[5], dq[5], dtr[5];
    uint8_t tiv[CT_K_MAX], tq[CT_K_MAX];
    uint32_t len = 0, b = bar, n, i, j, origin;
    ct.rec_valid = 1u;
    ct.rec_bar = (uint8_t)bar;
    ct.rec_scale = ct.scale;
    ct.rec_og = ct.bar[bar];
    ct.rec_hist[0] = ct.rec_og;
    ct.rec_tier[0] = 0u;    /* OG */
    ct.rec_n = 1u;
    ct.rec_pos = 0u;
    ct.rec_pool_n = 0u;
    ct.rec_pool_idx = 0u;

    while (b > 0 && len < 8u) {
        b--;
        if (ct.bar[b].root == CT_NO_CHORD) continue;
        hr[len] = ct.bar[b].root;
        hq[len] = ct.bar[b].quality;
        len++;
    }
    if (!len) {
        hq[0] = ct.rec_og.root != CT_NO_CHORD ? ct.rec_og.quality : CT_Q_MAJ;
        hs[0] = 12u;
        len = 1u;
        origin = ct.rec_og.root != CT_NO_CHORD ? ct.rec_og.root : ct.key_root;
    } else {
        hs[0] = 12u;
        for (i = 1; i < len; i++) hs[i] = ct_pc((int32_t)hr[i - 1u] - (int32_t)hr[i]);
        origin = ct.rec_og.root != CT_NO_CHORD ? ct.rec_og.root : hr[0];
    }

    /* Primary Safe / Color / Bold deck */
    n = canon_m2_deck(hq, hs, (uint8_t)len, div, dq, dtr);
    for (i = 0; i < n && ct.rec_pool_n < 16u; i++) {
        uint8_t r = ct_pc((int32_t)origin + (int32_t)div[i]);
        int dup = 0;
        if (!ct_chord_fits(r, dq[i])) continue;
        if (ct.rec_og.root == r && ct.rec_og.quality == dq[i]) continue;
        for (j = 0; j < ct.rec_pool_n; j++)
            if (ct.rec_pool_r[j] == r && ct.rec_pool_q[j] == dq[i]) { dup = 1; break; }
        if (dup) continue;
        ct.rec_pool_r[ct.rec_pool_n] = r;
        ct.rec_pool_q[ct.rec_pool_n] = dq[i];
        ct.rec_pool_t[ct.rec_pool_n] = (uint8_t)(dtr[i] + 1u); /* 1=S, 2=C, 3=B */
        ct.rec_pool_n++;
    }

    /* Remaining ranked top-K suggestions (deduplicated) */
    n = canon_m2_topk(hq, hs, (uint8_t)len, CT_K_MAX, tiv, tq);
    for (i = 0; i < n && ct.rec_pool_n < 16u; i++) {
        uint8_t r = ct_pc((int32_t)origin + (int32_t)tiv[i]);
        int dup = 0;
        if (!ct_chord_fits(r, tq[i])) continue;
        if (ct.rec_og.root == r && ct.rec_og.quality == tq[i]) continue;
        for (j = 0; j < ct.rec_pool_n; j++)
            if (ct.rec_pool_r[j] == r && ct.rec_pool_q[j] == tq[i]) { dup = 1; break; }
        if (dup) continue;
        ct.rec_pool_r[ct.rec_pool_n] = r;
        ct.rec_pool_q[ct.rec_pool_n] = tq[i];
        ct.rec_pool_t[ct.rec_pool_n] = (i < 3u) ? 1u : (i < 7u ? 2u : 3u);
        ct.rec_pool_n++;
    }
}

UI_SMALL static uint32_t ct_rand(void)
{
    ct.rng ^= fm1_ms + 0x9E3779B9u;
    ct.rng ^= ct.rng << 13; ct.rng ^= ct.rng >> 17; ct.rng ^= ct.rng << 5;
    return ct.rng;
}

/* Generate one new chord at the tail of the tape (first walks the ranked S/C/B pool,
 * then infinitely samples random pool chords + scale-fitting extensions/inversions). */
UI_SMALL static void ct_rec_gen_next(void)
{
    ct_bar_t cand;
    uint8_t tier = 1u;
    uint32_t i;
    if (!ct.rec_pool_n) return;
    cand.ext = CT_EXT_NONE;
    cand.inv = CT_INV_ROOT;
    if (ct.rec_pool_idx < ct.rec_pool_n) {
        uint32_t idx = ct.rec_pool_idx++;
        cand.root = ct.rec_pool_r[idx];
        cand.quality = ct.rec_pool_q[idx];
        tier = ct.rec_pool_t[idx];
    } else {
        /* Infinite random generation: pick a different pool chord + optional scale-fitting color/inv */
        const ct_bar_t *prev = &ct.rec_hist[ct.rec_n - 1u];
        uint32_t pick = ct_rand() % ct.rec_pool_n;
        if (ct.rec_pool_n > 1u && ct.rec_pool_r[pick] == prev->root && ct.rec_pool_q[pick] == prev->quality)
            pick = (pick + 1u + (ct_rand() % (ct.rec_pool_n - 1u))) % ct.rec_pool_n;
        cand.root = ct.rec_pool_r[pick];
        cand.quality = ct.rec_pool_q[pick];
        tier = ct.rec_pool_t[pick];
        if ((ct_rand() & 3u) != 0u) {
            uint16_t sm = ct_scale_pcs();
            uint8_t e = (uint8_t)(1u + (ct_rand() % (CT_EXT_COUNT - 1u)));
            if (ct.scale == CT_SCALE_CHROM || ((sm >> ((cand.root + CT_EXT_SEMI[e]) % 12u)) & 1u))
                cand.ext = e;
        }
        if ((ct_rand() & 3u) == 0u)
            cand.inv = (uint8_t)(1u + (ct_rand() % (CT_INV_COUNT - 1u)));
    }
    if (ct.rec_n < 32u) {
        ct.rec_hist[ct.rec_n] = cand;
        ct.rec_tier[ct.rec_n] = tier;
        ct.rec_pos = ct.rec_n;
        ct.rec_n++;
    } else {
        /* Keep slot 0 = OG pinned; shift 1..30 down so infinite right-turns never lose OG */
        for (i = 1u; i < 31u; i++) {
            ct.rec_hist[i] = ct.rec_hist[i + 1u];
            ct.rec_tier[i] = ct.rec_tier[i + 1u];
        }
        ct.rec_hist[31] = cand;
        ct.rec_tier[31] = tier;
        ct.rec_pos = 31u;
    }
}

UI_SMALL static void ct_rec_step(int delta)
{
    if (!ct.rec_valid || ct.rec_bar != ct.focus || ct.rec_scale != ct.scale)
        ct_rec_build(ct.focus);
    if (!ct.rec_pool_n) return;
    if (delta > 0) {
        if (ct.rec_pos + 1u < ct.rec_n) {
            ct.rec_pos++;                           /* replay preserved history forward */
        } else {
            ct_rec_gen_next();                      /* generate a fresh chord at the tail */
        }
    } else {
        if (ct.rec_pos == 0u) return;               /* stop cleanly at OG */
        ct.rec_pos--;                               /* walk back through exact history to OG */
    }
    ct.bar[ct.focus] = ct.rec_hist[ct.rec_pos];
    ct_sync_anchor();
    ct_sync_to_seq();
    ct_preview_focus();
}

UI_SMALL static int canon_trk_active(void)
{
    int at_home = ui.home || (cur_page()->scope == SC_TRK);
    return song.sel == 0u && at_home && !ui.menu && !on_song_page() &&
           !vis_shown() && !rec_wait && !ft_on && ui.layer == LY_PLAY && !ui.hold_kind;
}

UI_SMALL static int canon_trk_was_drawn(void) { return ct.was_drawn; }
UI_SMALL static void canon_trk_clear_drawn(void) { ct.was_drawn = 0; ct.edit_mode = 0; }

UI_SMALL static void canon_trk_toggle_edit(void)
{
    if (!ct.inited) canon_trk_init();
    ct.edit_mode = (uint8_t)!ct.edit_mode;
    if (ct.edit_mode && ct.bar[ct.focus].root == CT_NO_CHORD) {
        ct.bar[ct.focus].root = ct.key_root;
        ct.bar[ct.focus].quality = CT_Q_MAJ;
        ct_sync_anchor();
        ct_sync_to_seq();
    }
    ui.force = 1;
}

UI_SMALL static void canon_trk_tick(void)
{
    if (!ct.inited) canon_trk_init();
    if (trk[0].p[P_VOICE] != V_POLY) trk[0].p[P_VOICE] = V_POLY;
    if (ct.preview_off_ms && (int32_t)(fm1_ms - ct.preview_off_ms) >= 0)
        ct_preview_stop();
}

/* Handle SELECT, KNOB 1..4, EDIT tap, and EDIT-mode keys when Track 1 Canon is active.
 * Returns 1 if it consumed the encoders/edit action. */
UI_SMALL static int canon_trk_handle_input(uint32_t *pressed_io)
{
    int32_t s;
    uint32_t k, edit_bit = 1u << panel.btn[B_EDIT];
    if (!canon_trk_active()) {
        ct.edit_mode = 0;
        return 0;
    }
    if (!ct.inited) canon_trk_init();

    /* Tap EDIT: toggle Chord Sculptor */
    if (*pressed_io & edit_bit) {
        *pressed_io &= ~edit_bit;
        ct.edit_mode = (uint8_t)!ct.edit_mode;
        if (ct.edit_mode && ct.bar[ct.focus].root == CT_NO_CHORD) {
            ct.bar[ct.focus].root = ct.key_root;
            ct.bar[ct.focus].quality = CT_Q_MAJ;
            ct_sync_anchor();
            ct_sync_to_seq();
        }
        ui.force = 1;
    }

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
        ct.rec_valid = 0;
        ct_sync_anchor();
        ct_preview_focus();
        ui.force = 1;
    }

    /* KNOB 1..4 */
    for (k = 0; k < 4u; k++) {
        if ((s = panel_enc(EN_K1 + k)) == 0) continue;
        if (ct.edit_mode) {
            ct_bar_t *b = &ct.bar[ct.focus];
            if (b->root == CT_NO_CHORD) { b->root = ct.key_root; b->quality = CT_Q_MAJ; }
            if (k == 0u) { b->root = (uint8_t)ct_wrap((int)b->root, s, 12); ct_sync_anchor(); }
            else if (k == 1u) { b->quality = (uint8_t)ct_wrap((int)b->quality, s, CT_Q_COUNT); ct_sync_anchor(); }
            else if (k == 2u) { b->ext = (uint8_t)ct_wrap((int)b->ext, s, CT_EXT_COUNT); }
            else { b->inv = (uint8_t)ct_wrap((int)b->inv, s, CT_INV_COUNT); }
            ct_sync_to_seq();
            ct_preview_focus();
        } else if (k == 0u) {
            /* KNOB 1: step root to adjacent scale root (semitone in Chromatic) */
            uint16_t sm = ct_scale_pcs();
            uint8_t cur_r = ct.bar[ct.focus].root != CT_NO_CHORD ? ct.bar[ct.focus].root : ct.key_root;
            uint8_t cur_q = ct.bar[ct.focus].root != CT_NO_CHORD ? ct.bar[ct.focus].quality : CT_Q_MAJ;
            int step = s > 0 ? 1 : -1;
            uint32_t tries;
            uint8_t nr = cur_r, nq = cur_q;
            for (tries = 0; tries < 12u; tries++) {
                nr = ct_pc((int32_t)nr + step);
                if ((sm >> nr) & 1u) break;
            }
            if (!ct_chord_fits(nr, nq)) {
                static const uint8_t PREF_Q[CT_Q_COUNT] = {
                    CT_Q_MAJ, CT_Q_MIN, CT_Q_M7, CT_Q_7, CT_Q_MAJ7, CT_Q_SUS4
                };
                uint32_t qi;
                for (qi = 0; qi < CT_Q_COUNT; qi++) {
                    if (ct_chord_fits(nr, PREF_Q[qi])) { nq = PREF_Q[qi]; break; }
                }
            }
            ct.bar[ct.focus].root = nr;
            ct.bar[ct.focus].quality = nq;
            ct.bar[ct.focus].ext = CT_EXT_NONE;
            ct.bar[ct.focus].inv = CT_INV_ROOT;
            ct.rec_valid = 0;
            ct_sync_anchor();
            ct_sync_to_seq();
            ct_preview_focus();
        } else if (k == 1u) {
            /* KNOB 2: ordered recommendations (OG -> Safe -> Color -> Bold, reversible!) */
            ct_rec_step(s);
        } else if (k == 2u) {
            /* KNOB 3: shuffle extensions / voicings keeping the same base chord */
            uint8_t rr[4], qq[4];
            uint8_t cr[20], cq[20], ce[20];
            uint32_t rn = 0, cn = 0, i, e, pick;
            uint16_t sm = ct_scale_pcs();
            if (ct.bar[ct.focus].root == CT_NO_CHORD) {
                ct.base_root = ct.key_root;
                ct.base_kind = (ct.scale == CT_SCALE_MIN || ct.scale == CT_SCALE_DOR) ? 1u : 0u;
                ct.base_valid = 1u;
            } else if (!ct.base_valid) {
                ct_sync_anchor();
            }
            if (ct.base_kind == 0u) {
                rr[0] = ct.base_root; qq[0] = CT_Q_MAJ;
                rr[1] = ct.base_root; qq[1] = CT_Q_MAJ7;
                rr[2] = ct.base_root; qq[2] = CT_Q_7;
                rr[3] = (uint8_t)((ct.base_root + 9u) % 12u); qq[3] = CT_Q_M7;
                rn = 4u;
            } else if (ct.base_kind == 1u) {
                rr[0] = ct.base_root; qq[0] = CT_Q_MIN;
                rr[1] = ct.base_root; qq[1] = CT_Q_M7;
                rr[2] = (uint8_t)((ct.base_root + 8u) % 12u); qq[2] = CT_Q_MAJ7;
                rn = 3u;
            } else {
                rr[0] = ct.base_root; qq[0] = CT_Q_SUS4;
                rr[1] = ct.base_root; qq[1] = CT_Q_MAJ;
                rr[2] = ct.base_root; qq[2] = CT_Q_7;
                rr[3] = ct.base_root; qq[3] = CT_Q_MAJ7;
                rn = 4u;
            }
            for (i = 0; i < rn; i++) {
                if (!ct_chord_fits(rr[i], qq[i])) continue;
                for (e = 0; e < CT_EXT_COUNT && cn < 20u; e++) {
                    if (e > CT_EXT_NONE && ct.scale != CT_SCALE_CHROM) {
                        uint8_t epc = (uint8_t)((rr[i] + CT_EXT_SEMI[e]) % 12u);
                        if (!((sm >> epc) & 1u)) continue;
                    }
                    if (ct.bar[ct.focus].root == rr[i] &&
                        ct.bar[ct.focus].quality == qq[i] &&
                        ct.bar[ct.focus].ext == (uint8_t)e)
                        continue;
                    cr[cn] = rr[i]; cq[cn] = qq[i]; ce[cn] = (uint8_t)e;
                    cn++;
                }
            }
            if (cn) {
                ct.rng ^= fm1_ms + 0x9E3779B9u;
                ct.rng ^= ct.rng << 13; ct.rng ^= ct.rng >> 17; ct.rng ^= ct.rng << 5;
                pick = ct.rng % cn;
                ct.bar[ct.focus].root = cr[pick];
                ct.bar[ct.focus].quality = cq[pick];
                ct.bar[ct.focus].ext = ce[pick];
                ct_sync_to_seq();
                ct_preview_focus();
            }
        } else {
            /* KNOB 4: toggle scale (CHROMATIC includes all chords) */
            ct.scale = (uint8_t)ct_wrap((int)ct.scale, s, CT_SCALE_COUNT);
            ct.rec_valid = 0;
        }
        ui.force = 1;
    }
    return 1;
}

/* Draw the 240x240 Canon CHORD track screen (in 3 bands fitting CV_MAX = 240x124). */
UI_SMALL static void canon_trk_draw(void)
{
    uint32_t play_bar = song.playing ? (trk[0].seq_idx % CT_BARS) : 0xFFu;
    uint32_t sig = (uint32_t)ct.focus * 7u + (uint32_t)ct.scale * 131u + (uint32_t)ct.edit_mode * 997u +
                   play_bar * 37u + (uint32_t)ct.bar[ct.focus].root * 17u +
                   (uint32_t)ct.bar[ct.focus].quality * 53u + (uint32_t)ct.bar[ct.focus].ext * 211u +
                   (uint32_t)ct.bar[ct.focus].inv * 401u + (uint32_t)trk[0].preset * 1009u +
                   (uint32_t)ct.rec_valid * 311u + (uint32_t)ct.rec_pos * 73u;
    char nm[20], rn[16], buf[24];
    uint32_t i;
    if (!ct.inited) canon_trk_init();
    if (!ui.force && ct.was_drawn && sig == ct.last_sig) return;
    ct.last_sig = sig;
    ct.was_drawn = 1;

    /* Band 1: Header (y = 0..48) */
    cv_begin(240, 48, C_BLACK);
    ct_bar_name(&ct.bar[ct.focus], nm, sizeof nm);
    ct_bar_roman(&ct.bar[ct.focus], rn, sizeof rn);
    cv_text(8, 6, &FONT_L, nm, C_WHITE);
    {
        int32_t rx = 14 + text_w(&FONT_L, nm);
        if (rx < 142) {
            cv_text(rx, 14, &FONT_S, rn, C_GRAY);
            rx += text_w(&FONT_S, rn) + 6;
        }
        /* S / C / B / OG badge when stepping through KNOB 2 recommendations */
        if (!ct.edit_mode && ct.rec_valid && ct.rec_bar == ct.focus && ct.rec_pos < ct.rec_n && rx < 152) {
            static const char *const T_LBL[4] = {"OG", "S", "C", "B"};
            uint8_t tr = ct.rec_tier[ct.rec_pos] & 3u;
            uint16_t tc = tr == 0u ? RGB(64, 68, 76) : (tr == 1u ? TE_COL[1] : (tr == 2u ? TE_COL[2] : TE_COL[3]));
            int32_t bw = tr == 0u ? 22 : 14;
            cv_rect(rx, 10, bw, 16, tc);
            cv_text(rx + 3, 10, &FONT_S, T_LBL[tr], tr == 0u ? C_WHITE : C_BLACK);
        }
    }
    if (ct.edit_mode) {
        cv_rect(178, 8, 54, 20, TE_COL[2]);
        cv_text(188, 10, &FONT_S, "EDIT", C_BLACK);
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

    if (ct.edit_mode) {
        const ct_bar_t *b = &ct.bar[ct.focus];
        uint16_t pcs = ct_bar_pcs(ct.focus);
        uint8_t bp = ct_bar_bass_pc(b);
        /* Band 2: 4 parameter cards (y = 48..168, h = 120) */
        cv_begin(240, 120, C_BLACK);
        cv_rect(8, 6, 108, 50, RGB(34, 36, 42));
        cv_text(14, 10, &FONT_S, "1 ROOT", C_GRAY);
        cv_text(14, 28, &FONT_L, b->root < 12u ? CT_PCNAME[b->root] : "-", C_WHITE);

        cv_rect(124, 6, 108, 50, RGB(34, 36, 42));
        cv_text(130, 10, &FONT_S, "2 QUAL", C_GRAY);
        cv_text(130, 28, &FONT_L, b->quality < CT_Q_COUNT ? (CT_QSYM[b->quality][0] ? CT_QSYM[b->quality] : "MAJ") : "-", C_WHITE);

        cv_rect(8, 64, 108, 50, RGB(34, 36, 42));
        cv_text(14, 68, &FONT_S, "3 EXT", C_GRAY);
        cv_text(14, 86, &FONT_L, CT_EXT_NAME[b->ext % CT_EXT_COUNT], b->ext ? TE_COL[1] : C_WHITE);

        buf[0] = 0;
        ct_cat(buf, CT_INV_NAME[b->inv % CT_INV_COUNT], sizeof buf);
        if (b->inv > CT_INV_ROOT) { ct_cat(buf, "/", sizeof buf); ct_cat(buf, CT_PCNAME[bp % 12u], sizeof buf); }
        cv_rect(124, 64, 108, 50, RGB(34, 36, 42));
        cv_text(130, 68, &FONT_S, "4 INV", C_GRAY);
        cv_text(130, 86, &FONT_L, buf, b->inv ? TE_COL[2] : C_WHITE);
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
                uint16_t c = !on ? RGB(42, 44, 50) : (pc == b->root ? TE_COL[2] : (pc == bp ? TE_COL[3] : TE_COL[1]));
                cv_rect(x, 4, 30, 40, c);
                cv_text(x + 11, 27, &FONT_S, W_LBL[i], on ? C_BLACK : C_GRAY);
            }
            /* 5 raised black keys perched cleanly between white keys */
            for (i = 0; i < 5u; i++) {
                int32_t x = (int32_t)(9u + (uint32_t)B_SLOT[i] * 32u + 22u);
                uint8_t pc = B_PC[i];
                int on = (pcs >> pc) & 1u;
                uint16_t c = !on ? RGB(16, 17, 20) : (pc == b->root ? TE_COL[2] : (pc == bp ? TE_COL[3] : TE_COL[1]));
                cv_rect(x - 1, 3, 20, 22, C_BLACK);
                cv_rect(x, 4, 18, 20, c);
            }
        }
        cv_text(10, 52, &FONT_S, "KEYS:ROOT  SEL:BAR  EDIT:EXIT", C_GRAY);
        cv_blit(0, 168);
        return;
    }

    /* Spine view Band 2: Rows 0-1 (bars 1-8, y = 48..128, h = 80) */
    cv_begin(240, 80, C_BLACK);
    for (i = 0; i < 8u; i++) {
        int32_t x = (int32_t)(6u + (i % 4u) * 58u);
        int32_t y = (int32_t)(2u + (i / 4u) * 38u);
        int filled = ct.bar[i].root != CT_NO_CHORD;
        uint16_t bg = (i == play_bar) ? TE_COL[1] : (i == ct.focus) ? TE_COL[0] : (filled ? RGB(36, 38, 44) : RGB(18, 18, 22));
        uint16_t fg = (i == play_bar || i == ct.focus) ? C_BLACK : (filled ? C_WHITE : C_GRAY);
        cv_rect(x, y, 54, 34, bg);
        ct_bar_name(&ct.bar[i], nm, sizeof nm);
        cv_text(x + 4, y + 8, &FONT_S, nm, fg);
    }
    cv_blit(0, 48);

    /* Spine view Band 3: Rows 2-3 (bars 9-16) + footer (y = 128..240, h = 112) */
    cv_begin(240, 112, C_BLACK);
    for (i = 8u; i < 16u; i++) {
        int32_t x = (int32_t)(6u + (i % 4u) * 58u);
        int32_t y = (int32_t)(2u + ((i - 8u) / 4u) * 38u);
        int filled = ct.bar[i].root != CT_NO_CHORD;
        uint16_t bg = (i == play_bar) ? TE_COL[1] : (i == ct.focus) ? TE_COL[0] : (filled ? RGB(36, 38, 44) : RGB(18, 18, 22));
        uint16_t fg = (i == play_bar || i == ct.focus) ? C_BLACK : (filled ? C_WHITE : C_GRAY);
        cv_rect(x, y, 54, 34, bg);
        ct_bar_name(&ct.bar[i], nm, sizeof nm);
        cv_text(x + 4, y + 8, &FONT_S, nm, fg);
    }
    cv_text(6, 88, &FONT_S, "1:RT 2:REC 3:EXT", C_GRAY);
    buf[0] = 0;
    ct_cat(buf, CT_PCNAME[ct.key_root % 12u], sizeof buf);
    ct_cat(buf, " ", sizeof buf);
    ct_cat(buf, CT_SCALE_NAME[ct.scale % CT_SCALE_COUNT], sizeof buf);
    cv_text(164, 88, &FONT_S, buf, ct.scale == CT_SCALE_CHROM ? TE_COL[2] : TE_COL[1]);
    cv_blit(0, 128);
}

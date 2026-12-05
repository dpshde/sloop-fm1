/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* A calibrated <1 KB next-chord neural model + Safe/Color/Bold deck picker.
 *
 * Model data (canon_m2_1k.h): 996 bytes (954 B packed int4 weights + 42 B int8
 * biases, 0 codebook bytes). Factored 12x6 ChordMixer covering 72 chords
 * (12 root intervals x {M, m, 7, m7, maj7, sus4}) over all 8 history slots.
 *
 * Trained with pure KL divergence (no top-1 sharpening) so Q4 logits
 * (16 units = 1.0 nat) stay calibrated down into the Color and Bold tail.
 * canon_m2_deck() slices those logits by integer log-probability gap into
 * Safe -> Color -> Bold with root-diversity deduplication (no float, no exp,
 * no heap allocation). Wired into the CANON / CANON TOP chord modes by
 * canon_harm.c (included from seq.c); see CANON-M2-1K.md and CANON-GUIDE.md. */
#if FELUCCA_CANON_GAP           /* the FM-1: the model's 996 B with its code in the Canon gap (canon_gap.ld) */
#include <stdint.h>
#define CM_GAP_RO __attribute__((section(".canon_gap.rodata")))
static const uint8_t cm_weights[954] CM_GAP_RO;
static const int8_t cm_b1[22] CM_GAP_RO, cm_biv[12] CM_GAP_RO, cm_bu[8] CM_GAP_RO;
#endif
#include "canon_m2_1k.h"

#define CM_BAND_SAFE  0u
#define CM_BAND_COLOR 1u
#define CM_BAND_BOLD  2u

/* Map a Canon quality string to one of 7 input buckets (0..6; 7 = PAD). */
uint8_t canon_m2_qbucket(const char *q)
{
    if (!q || !q[0])
        return 7u;
    if (q[0] == 'M' && (q[1] == '\0' || q[1] == '/'))
        return 0u;
    if (q[0] == 'm') {
        if (q[1] == '\0' || q[1] == '/')
            return 1u;
        if (q[1] == 'a' && q[2] == 'j')
            return 4u;
        if (q[1] == '7' && q[2] == 'b' && q[3] == '5')
            return 5u;
        if (q[1] == '7' || q[1] == '9' || q[1] == '1' || q[1] == '6')
            return 3u;
        return 6u;
    }
    if (q[0] == '7' || q[0] == '9' || q[0] == '1')
        return 2u;
    if (q[0] == '6' || (q[0] == 'a' && q[1] == 'd' && q[2] == 'd'))
        return 4u;
    if ((q[0] == 'd' && q[1] == 'i' && q[2] == 'm') || (q[0] == 'b' && q[1] == '5'))
        return 5u;
    return 6u;
}

static int32_t cm_w4(uint32_t idx)
{
    uint32_t v = (uint32_t)((cm_weights[idx >> 1] >> ((idx & 1u) << 2)) & 0xFu);
    return (v & 8u) ? (int32_t)v - 16 : (int32_t)v;
}

/* Portable floor right-shift by s bits (matches Python/NumPy int32 >> s, UB-free). */
static int32_t cm_ashr(int32_t x, uint32_t s)
{
    if (s == 0u)
        return x;
    if (x >= 0)
        return x >> s;
    return -(((-x) + ((1 << s) - 1)) >> s);
}

static int32_t cm_clip127(int32_t x)
{
    if (x < 0)
        return 0;
    if (x > 127)
        return 127;
    return x;
}

static void cm_forward(const uint8_t q[8], const uint8_t step[8], uint8_t len, int32_t logits[CM_K])
{
    uint8_t rl[8];
    int32_t x[8][CM_D];
    int32_t xm[CM_D * CM_T];
    int32_t h[CM_H];
    int32_t iv_q4[12];
    int32_t u[CM_RQ];
    uint32_t s, c, t, j, iv, r, qi;
    int32_t cur_rel = 0;

    if (len > 8u)
        len = 8u;
    for (s = 0; s < 8u; s++) {
        if (s >= len) {
            rl[s] = 12u;
        } else if (s == 0u) {
            rl[s] = 0u;
        } else {
            int32_t st = (int32_t)(step[s] % 12u);
            cur_rel = (cur_rel - st + 12) % 12;
            rl[s] = (uint8_t)cur_rel;
        }
    }

    for (s = 0; s < 8u; s++) {
        uint32_t qv = (s < len && q[s] < 8u) ? q[s] : 7u;
        uint32_t rlv = rl[s];
        uint32_t stv = (s < len && step[s] <= 12u) ? step[s] : 12u;
        for (c = 0; c < CM_D; c++) {
            x[s][c] = cm_w4(CM_OFF_EQ + qv * CM_D + c)
                    + cm_w4(CM_OFF_ERL + rlv * CM_D + c)
                    + cm_w4(CM_OFF_EST + stv * CM_D + c);
        }
    }

    for (c = 0; c < CM_D; c++) {
        for (t = 0; t < CM_T; t++) {
            int32_t acc = 0;
            uint32_t row = CM_OFF_TM + t * 8u;
            for (s = 0; s < 8u; s++)
                acc += x[s][c] * cm_w4(row + s);
            xm[c * CM_T + t] = acc;
        }
    }

    for (j = 0; j < CM_H; j++) {
        int32_t acc = 0;
        uint32_t row = CM_OFF_W1 + j * (CM_D * CM_T);
        for (c = 0; c < CM_D * CM_T; c++)
            acc += xm[c] * cm_w4(row + c);
        h[j] = cm_clip127(cm_ashr(acc, CM_SH1) + (int32_t)cm_b1[j]);
    }

    for (iv = 0; iv < 12u; iv++) {
        int32_t acc = 0;
        uint32_t row = CM_OFF_WIV + iv * CM_H;
        for (j = 0; j < CM_H; j++)
            acc += h[j] * cm_w4(row + j);
        iv_q4[iv] = cm_ashr(acc * CM_MUL_IV, 8u) + (int32_t)cm_biv[iv];
    }

    for (r = 0; r < CM_RQ; r++) {
        int32_t acc = 0;
        uint32_t row = CM_OFF_UQ + r * CM_H;
        for (j = 0; j < CM_H; j++)
            acc += h[j] * cm_w4(row + j);
        u[r] = cm_ashr(acc, CM_SH_U) + (int32_t)cm_bu[r];
    }

    for (iv = 0; iv < 12u; iv++) {
        int32_t g[CM_RQ];
        for (r = 0; r < CM_RQ; r++) {
            int32_t eiv = cm_ashr(cm_w4(CM_OFF_EIVQ + iv * CM_RQ + r) * CM_M_EIV, 4u);
            g[r] = cm_clip127(u[r] + eiv);
        }
        for (qi = 0; qi < CM_NQ; qi++) {
            int32_t acc = 0;
            uint32_t row = CM_OFF_VQ + qi * CM_RQ;
            int32_t biq = cm_ashr(cm_w4(CM_OFF_BIQ + iv * CM_NQ + qi) * CM_MUL_BIQ, 4u);
            for (r = 0; r < CM_RQ; r++)
                acc += g[r] * cm_w4(row + r);
            logits[iv * CM_NQ + qi] = iv_q4[iv] + cm_ashr(acc * CM_MUL_Q, 8u) + biq;
        }
    }
}

/* Stable descending sort of 0..CM_K-1 by logits[]. */
static void cm_sort(const int32_t logits[CM_K], uint8_t order[CM_K])
{
    uint32_t i, j;
    for (i = 0; i < CM_K; i++)
        order[i] = (uint8_t)i;
    for (i = 1; i < CM_K; i++) {
        uint8_t key = order[i];
        int32_t kv = logits[key];
        j = i;
        while (j > 0u && logits[order[j - 1u]] < kv) {
            order[j] = order[j - 1u];
            j--;
        }
        order[j] = key;
    }
}

/* Novelty-aware Safe / Color / Bold deck picker (up to 5 chords, Safe -> Color -> Bold):
 *   - Never suggests an exact static self-repeat (iv == 0 && qi == cur_q).
 *   - Safe  (0..2): within CM_D_SAFE of top non-repeat, distinct root intervals.
 *   - Color (0..2): slot 1 prefers a color quality (7/m7/maj7/sus4) or mode-change
 *                   on iv == 0 within CM_D_COLOR_EXT; slot 2 fills an unused root
 *                   within CM_D_COLOR.
 *   - Bold  (0..1): highest-prob chord within CM_D_BOLD whose root is fresh (not
 *                   in Safe/Color AND not in the last 4 chords of history).
 * Returns number of chords written (1..5). */
uint32_t canon_m2_deck(const uint8_t q[8], const uint8_t step[8], uint8_t len,
                       uint8_t out_iv[5], uint8_t out_q[5], uint8_t out_band[5])
{
    int32_t logits[CM_K];
    uint8_t order[CM_K];
    uint8_t used_chord[CM_K];
    uint16_t safe_roots = 0u, used_roots = 0u, recent_roots = 0u;
    uint32_t i, s, n = 0u, n_safe = 0u, n_color = 0u, n_bold = 0u, pass;
    uint32_t cur_q = q[0];
    int32_t cur_rel = 0, lmax = -10000;

    if (len > 8u)
        len = 8u;
    for (s = 0; s < len && s < 4u; s++) {
        if (s == 0u) {
            recent_roots |= 1u;
        } else {
            int32_t st = (int32_t)(step[s] % 12u);
            cur_rel = (cur_rel - st + 12) % 12;
            recent_roots |= (uint16_t)(1u << (uint32_t)cur_rel);
        }
    }

    cm_forward(q, step, len, logits);
    cm_sort(logits, order);
    for (i = 0; i < CM_K; i++)
        used_chord[i] = 0u;

    for (i = 0; i < CM_K; i++) {
        uint32_t c = order[i];
        if (!(c / CM_NQ == 0u && c % CM_NQ == cur_q)) {
            lmax = logits[c];
            break;
        }
    }

    /* 1. Safe */
    for (i = 0; i < CM_K && n_safe < 2u; i++) {
        uint32_t c = order[i];
        uint32_t iv = c / CM_NQ, qi = c % CM_NQ;
        if (iv == 0u && qi == cur_q)
            continue;
        if (lmax - logits[c] > CM_D_SAFE)
            break;
        if (safe_roots & (uint16_t)(1u << iv))
            continue;
        out_iv[n] = (uint8_t)iv;
        out_q[n] = (uint8_t)qi;
        out_band[n] = CM_BAND_SAFE;
        n++; n_safe++;
        safe_roots |= (uint16_t)(1u << iv);
        used_roots |= (uint16_t)(1u << iv);
        used_chord[c] = 1u;
    }

    /* 2a. Color slot 1: color-quality (7/m7/maj7/sus4) or mode-change on iv == 0 */
    for (i = 0; i < CM_K; i++) {
        uint32_t c = order[i];
        uint32_t iv = c / CM_NQ, qi = c % CM_NQ;
        if (used_chord[c] || (iv == 0u && qi == cur_q))
            continue;
        if (lmax - logits[c] > CM_D_COLOR_EXT)
            break;
        if (qi >= 2u || (iv == 0u && qi != cur_q)) {
            out_iv[n] = (uint8_t)iv;
            out_q[n] = (uint8_t)qi;
            out_band[n] = CM_BAND_COLOR;
            n++; n_color++;
            used_roots |= (uint16_t)(1u << iv);
            used_chord[c] = 1u;
            break;
        }
    }

    /* 2b. Color slot 2 (and fill to 2): highest-prob unused-root move */
    for (i = 0; i < CM_K && n_color < 2u; i++) {
        uint32_t c = order[i];
        uint32_t iv = c / CM_NQ, qi = c % CM_NQ;
        if (used_chord[c] || (iv == 0u && qi == cur_q))
            continue;
        if (lmax - logits[c] > CM_D_COLOR)
            break;
        if (used_roots & (uint16_t)(1u << iv))
            continue;
        out_iv[n] = (uint8_t)iv;
        out_q[n] = (uint8_t)qi;
        out_band[n] = CM_BAND_COLOR;
        n++; n_color++;
        used_roots |= (uint16_t)(1u << iv);
        used_chord[c] = 1u;
    }

    /* 3. Bold: highest-prob fresh root (not in Safe/Color AND not in last 4 chords) */
    for (pass = 0; pass < 2u && n_bold < 1u; pass++) {
        for (i = 0; i < CM_K && n_bold < 1u; i++) {
            uint32_t c = order[i];
            uint32_t iv = c / CM_NQ, qi = c % CM_NQ;
            if (used_chord[c] || (iv == 0u && qi == cur_q))
                continue;
            if (lmax - logits[c] > CM_D_BOLD)
                break;
            if (used_roots & (uint16_t)(1u << iv))
                continue;
            if (pass == 0u && (recent_roots & (uint16_t)(1u << iv)))
                continue;
            out_iv[n] = (uint8_t)iv;
            out_q[n] = (uint8_t)qi;
            out_band[n] = CM_BAND_BOLD;
            n++; n_bold++;
            used_roots |= (uint16_t)(1u << iv);
            used_chord[c] = 1u;
        }
    }
    return n;
}

/* Raw ranked top-k next chords (descending calibrated log-probability). */
uint32_t canon_m2_topk(const uint8_t q[8], const uint8_t step[8], uint8_t len,
                       uint32_t k, uint8_t *out_iv, uint8_t *out_q)
{
    int32_t logits[CM_K];
    uint8_t order[CM_K];
    uint32_t i;
    if (k > CM_K)
        k = CM_K;
    cm_forward(q, step, len, logits);
    cm_sort(logits, order);
    for (i = 0; i < k; i++) {
        out_iv[i] = (uint8_t)(order[i] / CM_NQ);
        out_q[i] = (uint8_t)(order[i] % CM_NQ);
    }
    return k;
}

/* The calibrated Q4 logit of every chord (16 = 1.0 nat), at iv * CM_NQ + quality: what canon_m2_topk ranks by. The
 * SUGGESTIONS list slices them into Safe / Color / Bold with the deck's own gaps (CM_D_SAFE, CM_D_COLOR_EXT). */
void canon_m2_scores(const uint8_t q[8], const uint8_t step[8], uint8_t len, int32_t out[CM_K])
{
    cm_forward(q, step, len, out);
}

/* Convenience wrapper for top-1 next chord. Returns 1. */
uint32_t canon_m2_next(const uint8_t q[8], const uint8_t step[8], uint8_t len,
                       uint8_t *out_iv, uint8_t *out_q)
{
    return canon_m2_topk(q, step, len, 1u, out_iv, out_q);
}

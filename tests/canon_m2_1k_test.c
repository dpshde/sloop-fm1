/* SPDX-License-Identifier: GPL-3.0-only */
/* Verifies the <1 KB calibrated Factored ChordMixer + Safe/Color/Bold deck
 * picker (firmware/src/canon_m2_1k.c): model data < 1,000 B, bit-exact parity
 * across 256 held-out decks (chords, qualities, and bands), and monotonic
 * Safe -> Color -> Bold ordering. */
#include <assert.h>
#include <stdio.h>
#include "../firmware/src/canon_m2_1k.c"
#include "canon_m2_1k_vec.h"

int main(void)
{
    uint32_t i, j, total_bytes;
    total_bytes = (uint32_t)(sizeof cm_weights + sizeof cm_b1 + sizeof cm_biv + sizeof cm_bu);
    assert(total_bytes < 1000u);

    for (i = 0; i < sizeof CM_VEC / sizeof CM_VEC[0]; i++) {
        uint8_t iv[5], oq[5], band[5];
        uint8_t top1_iv, top1_q;
        uint32_t n = canon_m2_deck(CM_VEC[i].q, CM_VEC[i].step, CM_VEC[i].len, iv, oq, band);
        if (n != CM_VEC[i].n) {
            fprintf(stderr, "vector %u: deck len %u != %u\n", i, n, CM_VEC[i].n);
            assert(0);
        }
        assert(n >= 1u && n <= 5u);
        for (j = 0; j < n; j++) {
            if (iv[j] != CM_VEC[i].iv[j] || oq[j] != CM_VEC[i].oq[j] || band[j] != CM_VEC[i].band[j]) {
                fprintf(stderr, "vector %u slot %u: got (%u,%u,b%u), want (%u,%u,b%u)\n",
                        i, j, iv[j], oq[j], band[j],
                        CM_VEC[i].iv[j], CM_VEC[i].oq[j], CM_VEC[i].band[j]);
                assert(0);
            }
            if (j > 0u)
                assert(band[j] >= band[j - 1u]); /* Safe -> Color -> Bold order */
        }
        assert(canon_m2_next(CM_VEC[i].q, CM_VEC[i].step, CM_VEC[i].len, &top1_iv, &top1_q) == 1u);
        /* Top-1 equals deck[0] unless raw top-1 was an exact static self-repeat */
        if (!(top1_iv == 0u && top1_q == CM_VEC[i].q[0]))
            assert(top1_iv == iv[0] && top1_q == oq[0]);
    }

    assert(canon_m2_qbucket("M") == 0u);
    assert(canon_m2_qbucket("m") == 1u);
    assert(canon_m2_qbucket("7") == 2u);
    assert(canon_m2_qbucket("m7") == 3u);
    assert(canon_m2_qbucket("maj7") == 4u);
    assert(canon_m2_qbucket("dim") == 5u);
    assert(canon_m2_qbucket("sus4") == 6u);
    assert(canon_m2_qbucket(NULL) == 7u);

    printf("canon m2 1k (Factored ChordMixer + Deck): %u decks, %u bytes of model (w %u + b %u)\n",
           (uint32_t)(sizeof CM_VEC / sizeof CM_VEC[0]), total_bytes,
           (uint32_t)sizeof cm_weights,
           (uint32_t)(sizeof cm_b1 + sizeof cm_biv + sizeof cm_bu));
    return 0;
}

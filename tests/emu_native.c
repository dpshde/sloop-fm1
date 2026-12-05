/* SPDX-License-Identifier: GPL-3.0-only */
/* The browser FM-1 (firmware/host/emu.c) built natively: runs tests/emu_script.txt and prints a hash of the screen
 * and of all the audio so far at each "snap", for tests/emu_test.mjs to compare with the WebAssembly build's.
 * Then checks what the script did, from the inside: CANON on track 2, the chord named and kept, POLY voices. */
#include "../firmware/host/emu.c"
#undef __attribute__
#include <stdio.h>
#include <string.h>
#include <assert.h>
static uint32_t ah = 2166136261u;                /* FNV-1a over every 24-bit sample rendered */
static void run_ms(uint32_t ms)
{
    uint32_t n = ms * 44u;
    while (n) {
        uint32_t k = n > 128u ? 128u : n, i;
        web_render(k);
        for (i = 0; i < k; i++) {
            int32_t l = (int32_t)(out_l[i] * 8388608.0f), r = (int32_t)(out_r[i] * 8388608.0f);
            ah = (ah ^ (uint32_t)l) * 16777619u;
            ah = (ah ^ (uint32_t)r) * 16777619u;
        }
        n -= k;
    }
}
static uint32_t fb_hash(void)
{
    uint32_t h = 2166136261u, i;
    for (i = 0; i < 240u * 240u; i++)
        h = (h ^ web_fb[i]) * 16777619u;
    return h;
}
int main(int argc, char **argv)
{
    char line[128], tag[24];
    FILE *f = fopen(argc > 1 ? argv[1] : "tests/emu_script.txt", "r");
    assert(f);
    web_master(700);
    web_boot();
    while (fgets(line, sizeof line, f)) {
        unsigned a = 0, b = 0, c = 0;
        char name[64];
        if (line[0] == '#' || line[0] == '\n') continue;
        if (sscanf(line, "ms %u", &a) == 1) run_ms(a);
        else if (sscanf(line, "btn %u", &a) == 1) web_buttons(a);
        else if (sscanf(line, "keys %u", &a) == 1) web_keys(a);
        else if (sscanf(line, "enc %u %d", &a, (int *)&b) == 2) web_enc(a, (int32_t)b);
        else if (sscanf(line, "midi %u %u %u", &a, &b, &c) == 3) web_midi(a, b, c);
        else if (sscanf(line, "snap %63s", name) == 1) printf("%s %08x %08x\n", name, fb_hash(), ah);
    }
    fclose(f);
    /* the script's meaning, checked inside (stderr: the parity output stays pure) */
    assert(song.sel == 1 && trk[1].p[P_CHORD] == CANON_ROOT && trk[1].p[P_SCALE] == 1);
    assert(ch_last_tag(tag, sizeof tag) && !strcmp(tag, "A-7 \x83\x82" "7"));   /* C, D, A in C major: the model's A-7,
                                                                             * vi7 (standard roman, lower-case slots) */
    /* 0091513: Track 1 is the dedicated CHORD track (always POLY, canon_track.c); Track 2 powers on as the 808 BOOM
     * bass, a mono preset, so its voice is LEGATO (ui.c) even with CANON chords on it */
    assert(trk[0].p[P_VOICE] == V_POLY);
    assert(trk[1].p[P_VOICE] == V_LEGATO);
    fprintf(stderr, "emu native: CANON on track 2, the last chord kept (\"%s\")\n", tag);
    return 0;
}

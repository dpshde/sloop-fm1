/* SPDX-License-Identifier: GPL-3.0-only
 * Headless stdio bridge for SLOOP + Canon: drives the real firmware DSP,
 * sequencer, 996 B Canon ChordMixer, and SysEx editor protocol on the host.
 *
 * Build:
 *   cc -O2 -w -DFELUCCA_CANON=1 -Ibuild/gen -Ifirmware/src -Ifirmware/hal \
 *      -o build/host/sloop-ctl-host tools/sloop_ctl_host.c -lm
 *
 * Line protocol (stdin -> stdout):
 *   DUMP_META                         -> JSON of engines, presets, params, kits, lanes
 *   SYSEX <hex>                       -> inject SysEx frame (body or F0..F7); prints "OK <reply-hex>"
 *   SUGGEST <root:qual> [...]         -> chronological chord history (1..8); prints JSON deck
 *   SECTION_SAVE <0..3>               -> capture current 4-track state into section A..D
 *   SECTION_LOAD <0..3>               -> load section A..D into active state
 *   ARRANGEMENT [<sec:bars> ...]      -> configure song arrangement (empty disables)
 *   DUMP_SEQ                          -> JSON of resolved sequencer steps for all 4 tracks
 *   RENDER <wav> <bars> <tail_ms>     -> render 44.1 kHz stereo WAV + JSON audio telemetry
 *   RESET                             -> reset synth/sequencer/flash state to clean defaults
 *   QUIT                              -> exit 0
 */
#define FELUCCA_CANON 1
#include "../tests/editor_host.c"
#include <ctype.h>

static void json_str(const char *s)
{
    putchar('"');
    if (s) {
        for (; *s; s++) {
            unsigned char c = (unsigned char)*s;
            if (c == '"' || c == '\\') { putchar('\\'); putchar(c); }
            else if (c >= 0x20 && c < 0x7f) putchar(c);
        }
    }
    putchar('"');
}

static void settle_engines(void)
{
    uint32_t i;
    for (i = 0; i < NPART; i++)
        if (trk[i].engine != trk[i].eng_req)
            trk[i].engine = trk[i].eng_req;
}

static int hex_val(int c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return -1;
}

static void cmd_dump_meta(void)
{
    uint32_t i, j;
    printf("{\"version\":");
    json_str("FELUCCA " FELUCCA_VERSION);
    printf(",\"fs\":%u,\"nstep\":%u,\"ntrk\":%u,\"p_e0\":%u,\"engines\":[",
           (unsigned)FS, (unsigned)NSTEP, (unsigned)NTRK, (unsigned)P_E0);
    for (i = 0; i < NENGINES; i++) {
        if (i) putchar(',');
        printf("{\"id\":%u,\"name\":", i);
        json_str(ENGINES[i]->name);
        printf(",\"presets\":[");
        for (j = 0; j < ENGINES[i]->npresets; j++) {
            if (j) putchar(',');
            json_str(ENGINES[i]->presets[j].name);
        }
        printf("],\"edit\":[");
        for (j = 0; j < 8u; j++) {
            const param_desc_t *d = &ENGINES[i]->edit[j];
            if (j) putchar(',');
            printf("{\"id\":%u,\"label\":", (unsigned)(P_E0 + j));
            json_str(d->label);
            printf(",\"min\":%d,\"max\":%d,\"def\":%d}", d->min, d->max, d->def);
        }
        printf("]}");
    }
    printf("],\"drum_kits\":[");
    for (i = 0; i <= (uint32_t)DRUM_KIT_DESC.max; i++) {
        if (i) putchar(',');
        json_str(DRUM_KIT_NAMES[i]);
    }
    printf("],\"drum_lanes\":[");
    for (i = 0; i < DRUM_LANES; i++) {
        if (i) putchar(',');
        printf("{\"lane\":%u,\"note\":%u,\"name\":", i, (unsigned)LANE_NOTE[i]);
        json_str(LANE_NAME[i]);
        printf(",\"short\":");
        json_str(LANE_SHORT[i]);
        putchar('}');
    }
    printf("],\"track_params\":[");
    for (i = 0; i < P_COUNT; i++) {
        const param_desc_t *d = &TP[i];
        if (i) putchar(',');
        printf("{\"id\":%u,\"label\":", i);
        json_str(d->label);
        printf(",\"min\":%d,\"max\":%d,\"def\":%d", d->min, d->max, d->def);
        if (d->fmt == F_ENUM && d->names) {
            printf(",\"values\":[");
            for (j = 0; j <= (uint32_t)d->max; j++) {
                if (j) putchar(',');
                json_str(d->names[j]);
            }
            putchar(']');
        }
        putchar('}');
    }
    printf("],\"global_params\":[");
    for (i = 0; i < G_COUNT; i++) {
        const param_desc_t *d = &GP[i];
        if (i) putchar(',');
        printf("{\"id\":%u,\"label\":", i);
        json_str(d->label);
        printf(",\"min\":%d,\"max\":%d,\"def\":%d", d->min, d->max, d->def);
        if (d->fmt == F_ENUM && d->names) {
            printf(",\"values\":[");
            for (j = 0; j <= (uint32_t)d->max; j++) {
                if (j) putchar(',');
                json_str(d->names[j]);
            }
            putchar(']');
        }
        putchar('}');
    }
    printf("],\"canon_qualities\":[");
    for (i = 0; i < CT_Q_COUNT; i++) {
        if (i) putchar(',');
        json_str(CT_QUAL[i].name);
    }
    printf("],\"canon_patterns\":[");
    for (i = 0; i < CT_PAT_COUNT; i++) {
        if (i) putchar(',');
        json_str(CT_PAT[i].name);
    }
    printf("]}\n");
}

static void cmd_sysex(const char *arg)
{
    uint8_t buf[1024];
    uint32_t n = 0, i;
    while (*arg) {
        int hi, lo;
        while (*arg && isspace((unsigned char)*arg)) arg++;
        if (!*arg) break;
        hi = hex_val(arg[0]);
        lo = arg[1] ? hex_val(arg[1]) : -1;
        if (hi < 0 || lo < 0 || n >= sizeof buf) {
            printf("ERR bad_hex\n");
            return;
        }
        buf[n++] = (uint8_t)((hi << 4) | lo);
        arg += 2;
    }
    /* Accept either body (7D 46 4C ...) or full F0 ... F7 frame */
    const uint8_t *body = buf;
    uint32_t blen = n;
    if (blen >= 2u && body[0] == 0xF0u && body[blen - 1u] == 0xF7u) {
        body++;
        blen -= 2u;
    }
    ed_inject(body, blen);
    settle_engines();
    printf("OK");
    if (rx_n) {
        uint32_t s = 0, e = rx_n;
        if (e >= 2u && rx_last[0] == 0xF0u && rx_last[e - 1u] == 0xF7u) { s = 1u; e--; }
        if (s < e) {
            putchar(' ');
            for (i = s; i < e; i++) printf("%02X", rx_last[i]);
        }
    }
    putchar('\n');
}

static void cmd_suggest(const char *arg)
{
    uint8_t roots[8], qs[8];
    uint32_t len = 0, i;
    const char *p = arg;
    while (*p && len < 8u) {
        unsigned r = 0;
        char qbuf[16];
        int nq = 0;
        while (*p && isspace((unsigned char)*p)) p++;
        if (!*p) break;
        if (sscanf(p, "%u:", &r) != 1 || r >= 12u) { printf("ERR bad_chord\n"); return; }
        while (*p && *p != ':') p++;
        if (*p == ':') p++;
        while (*p && !isspace((unsigned char)*p) && nq < 15) qbuf[nq++] = *p++;
        qbuf[nq] = 0;
        roots[len] = (uint8_t)r;
        qs[len] = canon_m2_qbucket(qbuf);
        len++;
    }
    if (!len) { printf("ERR empty_history\n"); return; }

    /* Encode newest-first as canon_harm.c / canon_m2_1k.c expect */
    uint8_t hq[8], hstep[8];
    for (i = 0; i < 8u; i++) { hq[i] = 7u; hstep[i] = 12u; }
    for (i = 0; i < len; i++) {
        uint32_t idx = len - 1u - i;
        hq[i] = qs[idx];
        if (i == 0u) hstep[i] = 12u;
        else hstep[i] = (uint8_t)((roots[idx + 1u] + 12u - roots[idx]) % 12u);
    }

    uint8_t iv[5], oq[5], band[5];
    uint32_t n = canon_m2_deck(hq, hstep, (uint8_t)len, iv, oq, band);
    uint8_t last_root = roots[len - 1u];
    static const char *const BNAME[3] = {"safe", "color", "bold"};
    static const char *const QNAME[6] = {"M", "m", "7", "m7", "maj7", "sus4"};
    printf("[");
    for (i = 0; i < n; i++) {
        uint8_t nr = (uint8_t)((last_root + iv[i]) % 12u);
        if (i) putchar(',');
        printf("{\"band\":");
        json_str(BNAME[band[i] % 3u]);
        printf(",\"root_pc\":%u,\"quality\":", (unsigned)nr);
        json_str(QNAME[oq[i] % 6u]);
        printf(",\"interval\":%u}", (unsigned)iv[i]);
    }
    printf("]\n");
}

static void cmd_dump_seq(void)
{
    uint32_t ti, si, ni;
    printf("{\"bpm\":%d,\"tracks\":[", (int)song.g[G_BPM]);
    for (ti = 0; ti < NTRK; ti++) {
        const track_t *t = &trk[ti];
        if (ti) putchar(',');
        printf("{\"track\":%u,\"is_drum\":%u,\"engine\":%u,\"preset\":%u,\"slen\":%d,\"sdiv\":%d,\"steps\":[",
               ti, (unsigned)is_drum(t), (unsigned)t->engine, (unsigned)t->preset,
               (int)t->p[P_SLEN], (int)t->p[P_SDIV]);
        for (si = 0; si < (uint32_t)t->p[P_SLEN] && si < NSTEP; si++) {
            if (si) putchar(',');
            if (is_drum(t)) {
                const dstep_t *d = &t->dstep[si];
                uint32_t mask = dstep_mask(d), l;
                int first = 1;
                printf("{\"step\":%u,\"lanes\":[", si);
                for (l = 0; l < DRUM_LANES; l++) {
                    if ((mask >> l) & 1u) {
                        if (!first) putchar(',');
                        first = 0;
                        printf("{\"lane\":%u,\"note\":%u,\"lvl\":%u,\"rat\":%u}",
                               l, (unsigned)LANE_NOTE[l], (unsigned)dstep_lvl(d, l), (unsigned)dstep_rat(d, l));
                    }
                }
                printf("],\"nudge\":%d}", (int)t->micro[si]);
            } else {
                const step_t *s = &t->step[si];
                printf("{\"step\":%u,\"time\":%u,\"vel\":%u,\"flags\":%u,\"nudge\":%d,\"notes\":[",
                       si, (unsigned)s->time, (unsigned)s->vel, (unsigned)s->flags, (int)t->micro[si]);
                for (ni = 0; ni < s->n && ni < 4u; ni++) {
                    if (ni) putchar(',');
                    printf("%u", (unsigned)s->note[ni]);
                }
                printf("]}");
            }
        }
        printf("]}");
    }
    printf("]}\n");
}

static void cmd_render(const char *arg)
{
    char path[512];
    double bars = 4.0;
    unsigned tail_ms = 500u;
    int got = sscanf(arg, "%511s %lf %u", path, &bars, &tail_ms);
    if (got < 1) { printf("ERR bad_args\n"); return; }

    settle_engines();
    uint32_t bpm = (uint32_t)(song.g[G_BPM] > 0 ? song.g[G_BPM] : 90);
    double bar_frames_f = 4.0 * 60.0 * (double)FS / (double)bpm;
    uint32_t play_frames;
    if (arrangement_enabled && bars <= 0.0) {
        uint32_t total_bars = 0, i;
        for (i = 0; i < arrangement.count; i++) total_bars += arrangement.entry[i].bars;
        if (!total_bars) total_bars = 4u;
        play_frames = (uint32_t)(bar_frames_f * (double)total_bars + 0.5);
    } else {
        if (bars <= 0.0) bars = 4.0;
        play_frames = (uint32_t)(bar_frames_f * bars + 0.5);
    }
    play_frames = ((play_frames + CTL - 1u) / CTL) * CTL;
    uint32_t tail_frames = ((uint32_t)((uint64_t)tail_ms * FS / 1000u) / CTL) * CTL;
    uint32_t total_frames = play_frames + tail_frames;

    FILE *f = fopen(path, "wb");
    if (!f) { printf("ERR open_failed\n"); return; }
    wav_hdr(f, total_frames);

    /* Ensure clean start from step 0 */
    if (song.playing) {
        transport_req = 2;
        int32_t tmp[CTL * 2];
        mix_block(tmp, CTL);
    }
    transport_req = 1;

    int32_t out[CTL * 2];
    uint32_t frame, i, k, active_mask = 0, clipped = 0;
    int32_t peak = 0;
    double sum_sq = 0.0;

    for (frame = 0; frame < total_frames; frame += CTL) {
        if (frame == play_frames && song.playing)
            transport_req = 2;
        mix_block(out, CTL);
        for (i = 0; i < NPART; i++)
            for (k = 0; k < NVOICE; k++)
                if (trk[i].v[k].active) active_mask |= (1u << i);
        for (k = 0; k < NDRUM; k++)
            if (drums.v[k].active) active_mask |= (1u << 3);
        for (k = 0; k < CTL; k++) {
            int32_t l = out[2 * k], r = out[2 * k + 1];
            int32_t al = l < 0 ? -l : l, ar = r < 0 ? -r : r;
            if (al > peak) peak = al;
            if (ar > peak) peak = ar;
            if (al > 32767 || ar > 32767) clipped++;
            sum_sq += (double)l * (double)l + (double)r * (double)r;
            wav_put(f, l, r);
        }
    }
    fclose(f);
    if (song.playing) {
        transport_req = 2;
        mix_block(out, CTL);
    }

    double rms = sqrt(sum_sq / (2.0 * (double)total_frames));
    double peak_db = peak > 0 ? 20.0 * log10((double)peak / 32767.0) : -120.0;
    double rms_db = rms > 1e-6 ? 20.0 * log10(rms / 32767.0) : -120.0;
    printf("{\"wav\":");
    json_str(path);
    printf(",\"frames\":%u,\"duration_s\":%.3f,\"bpm\":%u,\"peak\":%d,\"peak_db\":%.2f,\"rms_db\":%.2f,\"clipped\":%u,\"active_tracks\":[",
           total_frames, (double)total_frames / (double)FS, bpm, peak, peak_db, rms_db, clipped);
    int first = 1;
    for (i = 0; i < NTRK; i++) {
        if ((active_mask >> i) & 1u) {
            if (!first) putchar(',');
            first = 0;
            printf("%u", i + 1u);
        }
    }
    printf("]}\n");
}

int main(void)
{
    static char line[4096];
    setvbuf(stdout, NULL, _IOLBF, 0);
    harness_init();
    while (fgets(line, sizeof line, stdin)) {
        size_t n = strlen(line);
        while (n && (line[n - 1] == '\n' || line[n - 1] == '\r')) line[--n] = 0;
        if (!n || line[0] == '#') continue;
        if (!strcmp(line, "QUIT")) break;
        else if (!strcmp(line, "DUMP_META")) cmd_dump_meta();
        else if (!strcmp(line, "DUMP_SEQ")) cmd_dump_seq();
        else if (!strcmp(line, "RESET")) { harness_init(); printf("OK\n"); }
        else if (!strncmp(line, "SYSEX ", 6)) cmd_sysex(line + 6);
        else if (!strncmp(line, "SUGGEST ", 8)) cmd_suggest(line + 8);
        else if (!strncmp(line, "RENDER ", 7)) cmd_render(line + 7);
        else if (!strncmp(line, "SECTION_SAVE ", 13)) {
            unsigned s = (unsigned)atoi(line + 13);
            if (s < 4u) { settle_engines(); proj_capture(&proj_slot[s]); printf("OK\n"); }
            else printf("ERR bad_section\n");
        } else if (!strncmp(line, "SECTION_LOAD ", 13)) {
            unsigned s = (unsigned)atoi(line + 13);
            if (s < 4u && proj_ok(&proj_slot[s])) { proj_apply(&proj_slot[s], 1); settle_engines(); printf("OK\n"); }
            else printf("ERR bad_section\n");
        } else if (!strncmp(line, "ARRANGEMENT", 11)) {
            const char *p = line + 11;
            arr_defaults(&arrangement);
            arrangement.count = 0;
            while (*p) {
                unsigned s = 0, b = 0;
                while (*p && isspace((unsigned char)*p)) p++;
                if (!*p) break;
                if (sscanf(p, "%u:%u", &s, &b) == 2 && s < 4u && b > 0 && arrangement.count < ARR_STEPS) {
                    arrangement.entry[arrangement.count++] = (arr_entry_t){(uint8_t)s, (uint8_t)b};
                }
                while (*p && !isspace((unsigned char)*p)) p++;
            }
            arrangement_enabled = arrangement.count > 0 ? 1 : 0;
            printf("OK %u\n", (unsigned)arrangement.count);
        } else {
            printf("ERR unknown_cmd\n");
        }
    }
    return 0;
}

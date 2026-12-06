/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* The Canon gap (firmware/src/canon_gap.c, CANON-GAP.md) on the editor harness's simulated flash: the boot check
 * keeps every path into the gap closed until it holds this build's code; the upload commands (96..99) erase and
 * write only 0x93000..0x96FFF, refuse writes before BEGIN, out of range or misaligned; a wrong byte closes it again;
 * the projects (0x97000) and the app slot (below 0x93000) are never touched. Exit status: failed checks. */
#define FELUCCA_CANON 1
#define FELUCCA_CANON_GAP 1
#define CANON_GAP_WANT_CONST
#define FL_XIP(off) ((uintptr_t)nor + (off))
#include "../firmware/src/canon_flash.h"   /* the firmware's own FL_RANGE_OK (felucca.c), not a copy */
#include "editor_host.c"

static int fails;
static void check(int c, const char *what) { printf("canon_gap: %-72s %s\n", what, c ? "ok" : "FAIL"); fails += !c; }

static uint8_t *reply(uint32_t cmd, const uint8_t *args, uint32_t na)
{
    uint8_t f[600];
    f[0] = ED_HDR0, f[1] = ED_HDR1, f[2] = ED_HDR2, f[3] = (uint8_t)cmd;
    if (na)
        memcpy(f + 4, args, na);
    ed_inject(f, 4u + na);
    return rx_n >= 6u && rx_last[4] == cmd ? rx_last + 5 : 0;
}
static uint32_t pack7(const uint8_t *b, uint32_t n, uint8_t *o)
{
    uint32_t i, j, m = 0;
    for (i = 0; i < n; i += 7u) {
        uint32_t g = n - i < 7u ? n - i : 7u, top = 0;
        for (j = 0; j < g; j++)
            top |= (uint32_t)(b[i + j] >> 7) << j;
        o[m++] = (uint8_t)top;
        for (j = 0; j < g; j++)
            o[m++] = b[i + j] & 0x7Fu;
    }
    return m;
}
static uint32_t write_at(uint32_t off, const uint8_t *b, uint32_t n)
{
    uint8_t a[400], *r;
    a[0] = off & 0x7Fu, a[1] = (off >> 7) & 0x7Fu, a[2] = (off >> 14) & 0x7Fu;
    r = reply(ED_CGAP_WRITE, a, 3u + pack7(b, n, a + 3));
    return r ? r[3] : 99u;
}
static uint8_t gap[CGAP_SIZE];
static uint32_t make_gap(uint32_t len)
{
    uint32_t i, crc;
    memset(gap, 0xFF, sizeof gap);
    for (i = 0; i < len; i++)
        gap[CGAP_HDR + i] = (uint8_t)(i * 37u + 11u);
    crc = st_crc32(gap + CGAP_HDR, len);
    memcpy(gap, "CNGP", 4);
    gap[4] = 1, gap[5] = 0, gap[6] = CGAP_HDR, gap[7] = 0;
    for (i = 0; i < 4u; i++) {
        gap[8 + i] = (uint8_t)(CGAP_LOAD >> (8u * i));  /* where its code is linked (build.py) */
        gap[12 + i] = (uint8_t)(len >> (8u * i));
        gap[16 + i] = (uint8_t)(crc >> (8u * i));
    }
    canon_gap_want[2] = len, canon_gap_want[3] = crc;   /* what build.py writes into felucca.bin */
    return CGAP_HDR + len;
}
static int upload(uint32_t total)
{
    uint8_t *r = reply(ED_CGAP_BEGIN, 0, 0);
    uint32_t off, bad = 0;
    if (!r || r[0])
        return 0;
    for (off = 0; off < total; off += 256u)
        bad += write_at(off, gap + off, total - off < 256u ? total - off : 256u) != 0u;
    r = reply(ED_CGAP_END, 0, 0);
    return !bad && r && r[0] == CGAP_OK && r[1] == 0u;   /* (END checks it, never opens it: power-on does) */
}
/* switching the FM-1 off and on: RAM state gone, the flash kept, the gap checked again (canon_gap_boot) */
static void power_on(void)
{
    canon_gap_state = CGAP_UNCHECKED, canon_live = 0, canon_gap_trial = 0, fm1_ms = 0;
    canon_gap_boot();
}

int main(void)
{
    uint8_t *r;
    uint8_t before_lo, before_hi;
    uint32_t total, e0, bad0;
    harness_init();
    flash_ok = 1;
    nor[0x92FFFu] = 0x5Au, nor[0x97000u] = 0xA5u;            /* the app slot's last byte, the first project's */
    before_lo = nor[0x92FFFu], before_hi = nor[0x97000u];

    total = make_gap(9000u);
    canon_gap_state = CGAP_UNCHECKED;                          /* (harness_init's defaults asked before flash_ok: ui.c
                                                                * canon_trk_def; the device reads the flash id first) */
    canon_gap_boot();
    check(canon_gap_state == CGAP_NO_HEADER && !canon_live, "boot, the gap blank: closed (no header)");
    check(!canon_trk_active() && !canon_trk_handle_input(&(uint32_t){0}), "closed: the CHORD track entry points do nothing");
    trk[0].p[P_CHORD] = CANON_ROOT;
    {
        uint8_t c[4];
        uint32_t m = chord_key_notes(&trk[0], 60, 0, c, 0);
        check(m >= 1u && m <= 4u, "closed: CANON plays the upstream shapes (no model call)");
    }
    r = reply(ED_CGAP_INFO, 0, 0);
    check(r && r[0] == CGAP_NO_HEADER && r[1] == 0 &&
          (r[2] | r[3] << 7 | (uint32_t)r[4] << 14) == 9000u, "INFO: state, closed, the length this build wants");
    check(write_at(0, gap, 256) == 4u, "WRITE before BEGIN: refused (4)");

    e0 = fl_erases, bad0 = fl_bad;
    check(upload(total), "BEGIN, WRITE x36, END: the gap checked (CGAP_OK) and still closed");
    check(fl_erases - e0 == 4u && fl_bad == bad0, "BEGIN erased exactly the four gap sectors, nothing refused");
    check(!memcmp(nor + CGAP_OFF, gap, total), "the flash holds the gap as sent");
    check(nor[0x92FFFu] == before_lo && nor[0x97000u] == before_hi, "the app slot and the projects untouched");
    check(!canon_live, "END never opens the gap under a running session (the 2026-12-05 crash)");

    /* the power-on trial (CANON-GAP.md "Safety"): TRIED at the first power-on, GOOD after 30 s of running */
    power_on();
    check(canon_gap_state == CGAP_OK && canon_live && canon_gap_trial, "first power-on: open, on trial");
    check(nor[CGAP_OFF + CGAP_TRIED] == 0u && nor[CGAP_OFF + CGAP_GOOD] == 0xFFu, "TRIED written before any gap code runs");
    check(canon_trk_active() >= 0, "open: the CHORD track runs");
    while (fm1_ms < CGAP_GOOD_MS - 1000u)
        ui_frame();
    check(nor[CGAP_OFF + CGAP_GOOD] == 0xFFu, "29 s: not confirmed yet");
    while (fm1_ms < CGAP_GOOD_MS + 1000u)
        ui_frame();
    check(nor[CGAP_OFF + CGAP_GOOD] == 0u && !canon_gap_trial, "30 s of UI frames with the gap live: confirmed (GOOD)");
    check(!memcmp(nor + CGAP_OFF + CGAP_HDR, gap + CGAP_HDR, total - CGAP_HDR), "the trial marks touch only the header");
    power_on();
    check(canon_gap_state == CGAP_OK && canon_live && !canon_gap_trial, "confirmed: every later power-on opens it");

    check(upload(total) && nor[CGAP_OFF + CGAP_TRIED] == 0xFFu, "a new upload erases the marks: a new trial");
    power_on();
    check(canon_live && canon_gap_trial, "power-on: on trial again");
    power_on();                                                /* the gap crashed the FM-1 before 30 s (or it was
                                                                * switched off): TRIED without GOOD */
    check(canon_gap_state == CGAP_UNSAFE && !canon_live, "never confirmed: the next power-on stays upstream SLOOP");
    r = reply(ED_CGAP_INFO, 0, 0);
    check(r && r[0] == CGAP_UNSAFE && r[1] == 0, "INFO says unsafe, closed");
    trk[0].p[P_CHORD] = CANON_ROOT;
    {
        uint8_t c[4];
        uint32_t m = chord_key_notes(&trk[0], 60, 0, c, 0);
        check(m >= 1u && m <= 4u, "unsafe: CANON plays the upstream shapes (no model call)");
    }
    check(upload(total), "uploaded again after an unsafe run: checked");
    power_on();
    check(canon_live && canon_gap_trial, "and on trial again");

    reply(ED_CGAP_BEGIN, 0, 0);
    check(write_at(0x80, gap, 16) == 1u, "WRITE misaligned: refused (1)");
    check(write_at(CGAP_SIZE, gap, 16) == 1u, "WRITE past the gap: refused (1)");
    check(write_at(CGAP_SIZE - 128u, gap, 256) == 1u, "WRITE running past the gap: refused (1)");
    check(!canon_live, "BEGIN closes it at once");
    r = reply(ED_CGAP_END, 0, 0);
    check(r && r[0] == CGAP_NO_HEADER && !canon_live, "END on an erased gap: closed");

    {   /* short and long WRITEs: refused, never cut or run as another command (ed_unpack7) */
        uint8_t a[400], *q;
        reply(ED_CGAP_BEGIN, 0, 0);
        a[0] = a[1] = a[2] = 0;
        q = reply(ED_CGAP_WRITE, a, 3u);
        check(q && q[3] == 1u, "WRITE with no data (under 4 bytes): refused (1)");
        q = reply(ED_CGAP_WRITE, a, 2u);
        check(q && q[3] == 1u, "WRITE of 2 bytes (no offset): refused (1)");
        check(write_at(0, gap, 257) == 1u, "WRITE of 257 bytes: refused (1), not cut to 256");
        check(write_at(0, gap, 256) == 0u, "WRITE of 256 bytes: written");
    }
    {   /* the header's version, size and load address checked (CGAP_NO_HEADER) */
        static const uint32_t AT[3] = {4, 6, 8};
        uint32_t j;
        for (j = 0; j < 3u; j++) {
            gap[AT[j]] ^= 1u;
            upload(total);
            check(canon_gap_state == CGAP_NO_HEADER && !canon_live,
                  j == 0 ? "a gap of another header version: closed (no header)" :
                  j == 1 ? "a gap with another header size: closed (no header)" :
                           "a gap linked elsewhere (load address): closed (no header)");
            gap[AT[j]] ^= 1u;
        }
    }
    check(upload(total), "uploaded again: checked");
    ct_klive = 1, ct_aud_keys = 1;
    reply(ED_CGAP_BEGIN, 0, 0);
    check(!canon_live && !ct_klive && !ct_aud_keys, "BEGIN: closed, the CHORD track's live keys cleared (no stale chord)");
    check(upload(total), "uploaded again: checked");
    gap[CGAP_HDR + 100] ^= 1u;                                 /* one wrong bit in what was sent */
    reply(ED_CGAP_BEGIN, 0, 0);
    {
        uint32_t off;
        for (off = 0; off < total; off += 256u)
            write_at(off, gap + off, total - off < 256u ? total - off : 256u);
    }
    r = reply(ED_CGAP_END, 0, 0);
    check(r && r[0] == CGAP_CRC && !canon_live, "a wrong byte: closed (CRC)");

    make_gap(9000u);                                           /* the next firmware: a gap of another build */
    upload(total);
    canon_gap_want[3] ^= 0x10u;
    canon_gap_state = CGAP_UNCHECKED, canon_live = 0;          /* power-on with that firmware */
    canon_gap_boot();
    check(canon_gap_state == CGAP_CRC && !canon_live, "power-on after an update, the gap of the build before: closed");
    canon_gap_want[2] = 0xFFFFFFFFu;
    canon_gap_state = CGAP_UNCHECKED;
    canon_gap_boot();
    check(canon_gap_state == CGAP_UNPATCHED && !canon_live, "an unpatched build (no length): closed");
    printf("canon_gap: %s\n", fails ? "FAILED" : "all ok");
    return fails;
}

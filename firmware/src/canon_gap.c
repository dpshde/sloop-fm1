/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* The Canon gap (FELUCCA_CANON, CANON-GAP.md). SLOOP's app slot holds the upstream firmware with its eight sample
 * sets and its logo; the Canon fork's own code that does not fit beside them (the CHORD track UI, the model) is
 * linked at flash 0x93000..0x96FFF (firmware/canon_gap.ld): free flash after the app slot that the updater never
 * writes, inside the plain XIP window (fm1_flash.h fl_plain_window_init), before the projects (0x97000). build.py
 * writes it as build/canon_gap.bin, a 64-byte header then the code, and puts its length and CRC into this build
 * (canon_gap_want, patched in felucca.bin). The web installer sends it after the update with the commands below.
 *
 * canon_gap_boot() checks the gap once, from the UI (canon_track.c canon_trk_tick): only when it holds exactly this
 * build's code does canon_live open the paths into it; else the FM-1 stays the upstream SLOOP. Editor commands
 * (web/EDITOR_PROTOCOL.md, "Canon gap"):
 *   96 CGAP_INFO              -> state, live, length (3 x 7 bit), CRC (5 x 7 bit) this build wants
 *   97 CGAP_BEGIN             -> rc: closes the gap (canon_live 0), erases its four sectors
 *   98 CGAP_WRITE off, pack7  -> off (3 x 7 bit), rc: 1..256 bytes at gap offset off (256-aligned); rc 1 for a short
 *                                 command, a misaligned or out-of-range offset or more than 256 bytes, 4 before BEGIN
 *   99 CGAP_END               -> state, live: checks the gap again
 * Nothing here touches flash outside 0x93000..0x96FFF (canon_flash.h's FL_RANGE_OK, felucca.c and the tests). The
 * boot check reads the header too: "CNGP", version 1, header size 64, load address 0x0208F040, then length and CRC. */
enum { ED_CGAP_INFO = 96, ED_CGAP_BEGIN, ED_CGAP_WRITE, ED_CGAP_END };
#define CGAP_OFF  0x93000u
#define CGAP_SIZE 0x4000u
#define CGAP_HDR  64u
#define CGAP_LOAD ((uint32_t)FL_XIP(CGAP_OFF + CGAP_HDR))  /* where the gap's code is linked (canon_gap.ld) */
enum { CGAP_UNCHECKED, CGAP_OK, CGAP_NO_FLASH, CGAP_NO_HEADER, CGAP_LENGTH, CGAP_CRC, CGAP_UNPATCHED, CGAP_OPEN };

/* "CNGP" "WANT", then the gap's length and CRC: build.py finds the marker in felucca.bin and writes the two words
 * after it (volatile: read from the flash, never folded) */
#ifndef CANON_GAP_WANT_CONST
#define CANON_GAP_WANT_CONST const               /* (tests/canon_gap_test.c: writable, as build.py patches it) */
#endif
static CANON_GAP_WANT_CONST volatile uint32_t canon_gap_want[4] = {0x50474E43u, 0x544E4157u, 0xFFFFFFFFu, 0xFFFFFFFFu};
static uint8_t canon_gap_state, canon_gap_open;

#if FELUCCA_CANON_GAP
static uint32_t cgap_rd32(const uint8_t *p) { return p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
UI_SMALL static uint32_t canon_gap_verify(void)
{
    const uint8_t *p = (const uint8_t *)FL_XIP(CGAP_OFF);   /* (plain: above 0x93000, persist_boot) */
    uint32_t len = canon_gap_want[2], crc = canon_gap_want[3];
    if (!flash_ok)
        return CGAP_NO_FLASH;
    if (len == 0xFFFFFFFFu || len > CGAP_SIZE - CGAP_HDR)
        return CGAP_UNPATCHED;
    if (cgap_rd32(p) != 0x50474E43u || cgap_rd32(p + 4) != (1u | CGAP_HDR << 16) || cgap_rd32(p + 8) != CGAP_LOAD)
        return CGAP_NO_HEADER;                            /* "CNGP", version 1, a 64-byte header, linked at 0x0208F040 */
    if (cgap_rd32(p + 12) != len)
        return CGAP_LENGTH;
    if (cgap_rd32(p + 16) != crc || st_crc32(p + CGAP_HDR, len) != crc)
        return CGAP_CRC;
    return CGAP_OK;
}
UI_SMALL static void canon_gap_boot(void)
{
    if (canon_gap_state != CGAP_UNCHECKED)
        return;
    canon_gap_state = (uint8_t)canon_gap_verify();
    canon_live = canon_gap_state == CGAP_OK;
}
#endif

UI_SMALL static int ed_cgap_handle(uint32_t cmd, const uint8_t *a, uint32_t na)
{
    uint32_t i, rc = 0;
    if (cmd < ED_CGAP_INFO || cmd > ED_CGAP_END)
        return 0;
    switch (cmd) {
    case ED_CGAP_INFO:
        ed_b(canon_gap_state);
        ed_b(canon_live);
        for (i = 0; i < 21u; i += 7u)
            ed_b(canon_gap_want[2] >> i);
        for (i = 0; i < 35u; i += 7u)
            ed_b(canon_gap_want[3] >> i);
        break;
#if FELUCCA_CANON_GAP
    case ED_CGAP_BEGIN: {
        uint32_t took;
        fm1_irq_off();
        canon_live = 0;                                   /* nothing runs from the gap from now on, and the audio ISR */
        ct_klive = 0;                                     /* stops playing the CHORD track's key table (seq.c key_down) */
        ct_aud_keys = 0;
        fm1_irq_on();
        canon_gap_state = CGAP_OPEN;
        ui.force = 1;
        for (i = 0; i < CGAP_SIZE && !rc; i += 0x1000u) {
            if (!flash_ok || fl_erase4k_quiet(CGAP_OFF + i, &took))
                rc = 2;
            fm1_wdt_feed();                               /* (as ed_smp_erase: four sectors in a row) */
        }
        canon_gap_open = !rc;
        ed_b(rc);
        break;
    }
    case ED_CGAP_WRITE: {
        uint32_t off = 0, len = 0;
        if (na >= 4u) {                                   /* (shorter: refused below, never SLOOP's own commands) */
            off = (uint32_t)a[0] | (uint32_t)a[1] << 7 | (uint32_t)a[2] << 14;
            len = ed_unpack7(a + 3, na - 3u, ed_smp_buf, 257u);   /* (257: more than one page is refused, not cut) */
        }
        if (na < 4u || (off & 0xFFu) || !len || len > 256u || off >= CGAP_SIZE || len > CGAP_SIZE - off)
            rc = 1;
        else if (!canon_gap_open)
            rc = 4;                                       /* CGAP_BEGIN first */
        else if (fl_write(CGAP_OFF + off, ed_smp_buf, len))
            rc = 3;
        ed_b(off);
        ed_b(off >> 7);
        ed_b(off >> 14);
        ed_b(rc);
        break;
    }
    case ED_CGAP_END:
        canon_gap_open = 0;
        fl_inval(CGAP_OFF, CGAP_SIZE);                    /* (the XIP cache: the gap as written, not as it was) */
        canon_gap_state = (uint8_t)canon_gap_verify();
        canon_live = canon_gap_state == CGAP_OK;
        ui.force = 1;
        ed_b(canon_gap_state);
        ed_b(canon_live);
        break;
#else
    default:                                              /* (no gap in this build: the host, the browser FM-1) */
        (void)a, (void)na, (void)canon_gap_open;
        ed_b(9);
        break;
#endif
    }
    return 1;
}

/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* The Canon gap (FELUCCA_CANON=1 only; CANON-GAP.md). build.py canon_ld merges this into a copy of app.ld
 * (build/app_canon.ld: the MEMORY lines into its MEMORY, the SECTIONS ahead of its .text); app.ld stays upstream's.
 * Flash 0x93000..0x96FFF: after the app slot (FLASH_SIZE 0x93000, the most the updater writes), before the
 * projects (0x97000), inside the plain XIP window (fm1_flash.h fl_plain_window_init). XIP 0x0208F000 = flash
 * 0x93000; a 64-byte header (build.py canon_gap) then the code. The fork's own functions go here by name, ahead of
 * app.ld's *(.text*): the CHORD track (canon_track.c ct_*), the model (canon_m2_1k.c), its suggestion deck. The
 * upstream code, its sample sets and its logo stay in the app slot, where upstream SLOOP has them. */
MEMORY
{
    CANON_GAP (rx) : ORIGIN = 0x0208F040, LENGTH = 0x3FC0
}
SECTIONS
{
    .canon_gap : {
        _cg_start = .;
        *(.text.ct_* .text.cm_* .text.canon_m2_* .text.cn_sug_* .text.cn_candidates .text.cn_key_pcs .canon_gap.rodata*)
        . = ALIGN(4);
        _cg_end = .;
    } > CANON_GAP
}

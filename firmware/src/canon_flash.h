/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade */
/* The flash the Canon build may write (FELUCCA_CANON=1; CANON-GAP.md): SLOOP's own ranges (fm1_flash.h
 * FL_STORE_OK, the update staging) and the Canon gap, flash 0x93000..0x96FFF -- nothing else, never the boot head
 * 0x0..0x3FFF nor the app slot. One definition for felucca.c and the host tests (tests/canon_gap_test.c). */
#ifndef CANON_FLASH_H
#define CANON_FLASH_H
#define CGAP_FL_LO 0x93000u
#define CGAP_FL_HI 0x97000u
#define FL_RANGE_OK(off, n) (FL_STORE_OK(off, n) || FL_IN(off, n, FL_OTA_LO, FL_OTA_HI) || \
                             FL_IN(off, n, CGAP_FL_LO, CGAP_FL_HI))
#endif

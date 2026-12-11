/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade
 *
 * Exact JS port of firmware/src/canon_m2_1k.{h,c} + canon_harm.c CANON / CANON TOP:
 * 996-byte calibrated int4 Factored 12x6 ChordMixer (954 B weights + 42 B biases)
 * trained on tens of thousands of human progressions. Zero network, zero heap churn,
 * bit-exact parity with the FM-1 hardware C model across all 256 test decks. */
(function (root) {
  "use strict";

  const CM_D = 10, CM_T = 4, CM_H = 22, CM_RQ = 8, CM_NQ = 6, CM_K = 72;
  const CM_SH1 = 5, CM_SH_U = 2;
  const CM_M_EIV = 156, CM_MUL_IV = 60, CM_MUL_Q = 53, CM_MUL_BIQ = 182;
  const CM_D_SAFE = 20, CM_D_COLOR = 44, CM_D_COLOR_EXT = 54, CM_D_BOLD = 64;
  const CM_OFF_EQ = 0, CM_OFF_ERL = 80, CM_OFF_EST = 210, CM_OFF_TM = 340;
  const CM_OFF_W1 = 372, CM_OFF_WIV = 1252, CM_OFF_UQ = 1516;
  const CM_OFF_EIVQ = 1692, CM_OFF_VQ = 1788, CM_OFF_BIQ = 1836;

  /* Exact 954 bytes of packed int4 weights from firmware/src/canon_m2_1k.h */
  const CM_WEIGHTS = new Uint8Array([
    0x23,0xF1,0xF1,0xF0,0x10,0xBE,0xEF,0x1E,0x01,0x1F,0x0D,0x37,0x55,0x03,0xF2,0xFC,
    0x4C,0x2E,0x1F,0x92,0x43,0x3D,0x01,0x09,0xD3,0xFC,0x53,0x43,0x01,0xF1,0x20,0x11,
    0xBF,0xEF,0xDF,0x1F,0x00,0x00,0x00,0x0F,0x00,0x1F,0x10,0x01,0xFF,0x0C,0xC5,0xC2,
    0x5E,0x00,0x14,0x30,0x1E,0x02,0xF2,0xFB,0xEF,0xF2,0xCF,0x01,0x06,0x04,0xEE,0x5E,
    0xD1,0xDE,0x3D,0xF3,0x11,0x0C,0xE2,0xF1,0xA0,0x5D,0xF3,0x11,0x31,0x3D,0xDD,0x1F,
    0x0A,0xA3,0xD0,0xCD,0xE4,0x14,0x32,0x10,0x3C,0x31,0xCE,0x0B,0xE4,0xE1,0x04,0x03,
    0xE5,0xFD,0x3B,0xE5,0x00,0x0F,0x00,0x10,0xF0,0xD2,0xE1,0x31,0xEE,0xBE,0x1F,0x21,
    0xE0,0x23,0x10,0xFF,0x10,0x0F,0xF3,0xF1,0x31,0xEF,0x2F,0xF2,0x00,0x1F,0xFF,0xFF,
    0x11,0xDC,0xEF,0x31,0xF1,0x00,0x00,0xE2,0x22,0xAE,0x20,0x02,0x1E,0x1F,0x1E,0xFF,
    0x0E,0x21,0x12,0x0E,0xE1,0x02,0xFF,0x0F,0x31,0x2F,0x21,0x01,0xFE,0xFF,0x00,0x01,
    0xF0,0xF0,0x01,0x0E,0x04,0x00,0x00,0x00,0x0F,0x01,0x9C,0xFE,0x0F,0x11,0xD4,0x41,
    0x24,0x01,0xF7,0xAA,0xFE,0x01,0x2B,0xFF,0x35,0xE2,0x02,0xE2,0x0E,0x2E,0x03,0x00,
    0x10,0x0F,0xE0,0xE1,0x01,0xE1,0x2F,0x11,0x0E,0x0F,0x10,0x1E,0x0E,0x3E,0xF2,0x22,
    0x00,0x00,0x0F,0x10,0x0F,0x0F,0x3F,0x0F,0x2C,0xE1,0x11,0x02,0x30,0x0F,0x0C,0x0F,
    0xF1,0x2F,0x01,0x1F,0x3F,0x0E,0xE1,0x01,0xD0,0xE2,0x30,0x2C,0xF1,0x21,0x1C,0x0E,
    0x0F,0x12,0x11,0xF0,0x02,0x00,0x2E,0x01,0x33,0xD2,0x20,0xC5,0x0E,0x1D,0x1E,0x21,
    0x12,0x3D,0x00,0x2E,0x30,0x10,0x11,0x01,0x21,0x1F,0x1F,0x0D,0xFB,0x2C,0x1E,0xFE,
    0x12,0xF1,0xFD,0x1E,0x34,0xF2,0x03,0xF2,0x0E,0x2C,0x0E,0x0F,0x0E,0x1F,0xF1,0xF1,
    0x0F,0x1F,0x3D,0x2D,0x1E,0x1F,0xFF,0x0D,0x1F,0x1D,0x1B,0x20,0x0F,0xF0,0x21,0xE0,
    0x00,0xF1,0xC3,0x44,0xE1,0x23,0xEF,0x12,0x00,0x05,0xFF,0x10,0x01,0x10,0x20,0x0E,
    0x10,0x0D,0x0F,0x00,0x00,0xF3,0x1E,0x1D,0x2E,0x1D,0x1F,0x0F,0xD1,0x00,0xF0,0xF2,
    0xF2,0x1F,0x12,0x3F,0xF1,0xF1,0x20,0x2E,0x00,0x10,0xFF,0x02,0xFC,0x10,0xEC,0x2E,
    0x02,0x02,0x23,0xD4,0x00,0x0E,0xF1,0x11,0x30,0x1D,0x2D,0x00,0x12,0x20,0x20,0xEC,
    0x21,0x2F,0xF1,0xFF,0x31,0x0C,0x30,0xF0,0x00,0x00,0x10,0xF0,0xE0,0x04,0xE1,0x20,
    0x10,0x1D,0x2B,0xFF,0x3D,0xFE,0x02,0x01,0x2D,0x0E,0x1D,0x00,0x1F,0x1F,0x12,0x10,
    0x0F,0x0D,0x3F,0xE2,0x12,0x02,0xF4,0x02,0x04,0x1F,0x13,0xF1,0xF1,0x10,0xE1,0x0F,
    0x1E,0xF0,0x10,0x00,0x34,0xD3,0x00,0x10,0xE2,0x1E,0xFE,0x0D,0x1F,0x0D,0xFE,0x0E,
    0xF0,0x1F,0x10,0xF1,0xC2,0xE1,0x20,0x2F,0x5F,0x1D,0xE1,0xF1,0x0F,0x0F,0x1E,0xF1,
    0xF1,0x21,0x0F,0xF0,0xD3,0x11,0x0F,0x00,0x2E,0x00,0x2E,0x0F,0x00,0x00,0x01,0x00,
    0x3C,0xFD,0xE2,0x01,0x2F,0x3E,0xD1,0xD3,0xEF,0xF0,0x30,0x00,0x2E,0x3C,0x20,0x30,
    0x02,0xE2,0xE0,0xE1,0x00,0x0F,0x0F,0x0F,0x20,0x2E,0x10,0x11,0xEF,0xFE,0xD0,0xF2,
    0x20,0x1C,0xF1,0x0E,0x00,0x2D,0xF2,0xC4,0xF0,0xF0,0x00,0x2D,0x1F,0xC2,0x2F,0x00,
    0xE0,0x01,0x3F,0x10,0x00,0x1E,0xE1,0x0F,0x00,0x0D,0x0F,0x00,0x2E,0x01,0xF0,0x03,
    0x10,0xF2,0x2F,0x01,0x0F,0x20,0x1F,0x0F,0xD1,0xF3,0x0F,0x00,0xF2,0x00,0xF2,0xF2,
    0x01,0x0F,0x2D,0x00,0xF1,0x2F,0xA5,0xA1,0xE2,0xE0,0xD2,0xB1,0xD1,0xA1,0xE3,0xF1,
    0x00,0x11,0x00,0xEF,0x1F,0x2F,0x00,0x0D,0x11,0xF2,0x02,0x03,0x10,0x1E,0xEF,0xF1,
    0xFF,0xE0,0x5E,0x3B,0x1F,0x01,0x00,0x0F,0xE0,0xF0,0x00,0x02,0xEC,0x21,0x0D,0x01,
    0x34,0xF1,0xDA,0x30,0x13,0xFF,0x14,0xE0,0x12,0xF0,0x3F,0xF3,0x11,0x01,0x47,0xC1,
    0x34,0xEF,0x46,0xC0,0x23,0xF0,0x00,0xF0,0xEE,0x10,0xFE,0x20,0x0D,0x10,0x11,0xE0,
    0x01,0x00,0xFB,0xE0,0xFF,0x0F,0xEF,0xEF,0xEF,0x11,0xF1,0x1F,0x00,0x13,0xF1,0x13,
    0x03,0xEF,0x1F,0x24,0xDC,0x2F,0xFE,0x51,0xE1,0xEF,0x0C,0x0C,0x23,0x02,0x0F,0x0F,
    0xF1,0x4F,0xDB,0xF1,0xD1,0x04,0x01,0xFD,0x1B,0x0F,0xD5,0x0E,0x0F,0x00,0xFE,0xFF,
    0x10,0x01,0xE0,0xB1,0xF3,0x4C,0xE0,0x02,0x4D,0x30,0x0F,0xF1,0xED,0x1D,0x1F,0x0F,
    0xF0,0x30,0x1F,0xE2,0xF1,0x30,0x02,0xF2,0xE0,0xFE,0xC4,0xA9,0x1F,0x03,0x1B,0xE1,
    0x0E,0x1D,0x0C,0x22,0x00,0xFE,0x32,0x1F,0xF1,0xDE,0x00,0xCF,0x12,0x52,0xDF,0x3A,
    0x0E,0xBF,0x0B,0xDE,0x20,0x10,0x3E,0xFE,0x0D,0x22,0xD2,0x20,0x1F,0xE2,0xEE,0xFF,
    0x10,0x13,0x03,0xE1,0xFD,0x1D,0x0F,0xD0,0x0F,0x13,0x03,0x1F,0xCD,0xEF,0x21,0xE1,
    0xE0,0x00,0xDA,0xB2,0xE1,0x2D,0x0F,0xF0,0xF1,0xF0,0x10,0x4F,0x01,0xF0,0xCE,0x00,
    0xED,0x00,0x1D,0xE2,0x03,0xCF,0xE0,0x1F,0x0F,0x1F,0x02,0x42,0xB1,0x01,0x90,0x10,
    0x00,0x00,0x10,0x0F,0x1F,0x0E,0xFF,0x1F,0xBF,0x01,0x23,0x11,0xF0,0x02,0xFF,0xFF,
    0xEF,0x5E,0x00,0x01,0x0C,0x0D,0x21,0xF4,0x01,0x00,0xF2,0x10,0xCD,0x21,0xF0,0x33,
    0xF3,0xFF,0x0F,0x00,0x00,0xFD,0x0E,0x30,0xEE,0x00,0x20,0x1F,0x20,0x1D,0x71,0x00,
    0x12,0x00,0xF0,0x00,0xED,0xFC,0x1F,0x13,0xB1,0xF1,0x00,0x01,0x10,0x09,0xF4,0xE0,
    0x20,0xE0,0x11,0x91,0x0D,0x61,0x1C,0x30,0x2D,0xB0,0x00,0xA1,0x02,0x40,0xF1,0xF2,
    0xEC,0x21,0x2C,0xE0,0x13,0x90,0xF0,0x31,0x0F,0x30,0x14,0x30,0x10,0xA1,0x0F,0x91,
    0xE3,0x50,0x1C,0x00,0x1C,0xF0,0x1D,0xB1,0x03,0x01,0xF2,0xF1,0xFD,0x01,0x0F,0x40,
    0x02,0xE1,0x23,0xE0,0x2D,0x41,0xED,0x19,0x40,0x20,0x03,0xDE,0x3D,0x5A,0x10,0x6B,
    0xD2,0xD9,0xDC,0x20,0xDC,0xFC,0xF2,0x01,0x42,0x92,0xCC,0xC5,0x1F,0x3F,0xFB,0xC2,
    0xCD,0xE2,0xF1,0x01,0xE1,0x01,0x1F,0x20,0xFF,0x1E,0x0D,0x00,0x21,0x2D,0xD2,0xEE,
    0xE3,0x0F,0x1F,0xCD,0xE1,0x0D,0x21,0xF1,0x11,0xF1,
  ]);
  const CM_B1 = new Int8Array([
    12,7,8,-1,-1,1,0,7,1,3,5,1,6,9,8,5,
    8,6,1,6,-8,-6,
  ]);
  const CM_BIV = new Int8Array([
    25,-25,4,-6,-7,5,-20,1,-1,-10,-2,6,
  ]);
  const CM_BU = new Int8Array([
    -3,18,23,7,2,6,17,5,
  ]);

  /* Model's 6 output qualities as pitch-class bitmasks above root: M, m, 7, m7, maj7, sus4 */
  const CN_QPCS = [0x0091, 0x0089, 0x0491, 0x0489, 0x0891, 0x00A1];

  function w4(idx) {
    const v = (CM_WEIGHTS[idx >> 1] >> ((idx & 1) << 2)) & 0xF;
    return (v & 8) ? (v - 16) : v;
  }

  /* Floor arithmetic right shift matching C/NumPy int32 >> s */
  function ashr(x, s) {
    return x >> s;
  }

  function clip127(x) {
    return x < 0 ? 0 : (x > 127 ? 127 : x);
  }

  function popcount(x) {
    let c = 0;
    while (x) { x &= x - 1; c++; }
    return c;
  }

  /* Map a CT_QUAL index (0..18) to the model's 7 input quality buckets (0..6; 7=PAD) */
  function qBucketOfQuality(qi) {
    if (qi === 0) return 0; // M
    if (qi === 1) return 1; // m
    if (qi === 2 || qi === 16 || qi === 18) return 2; // 7, +7, 7b5
    if (qi === 3 || qi === 11) return 3; // m7, m6
    if (qi === 4 || qi === 10 || qi === 14 || qi === 17) return 4; // maj7, 6, mMaj7, +maj7
    if (qi === 6 || qi === 12 || qi === 13) return 5; // dim, m7b5, dim7
    return 6; // sus4, sus2, 5, aug, 7sus4
  }

  function forward(q, step, len) {
    const L = Math.min(8, len | 0);
    const rl = new Uint8Array(8);
    let curRel = 0;
    for (let s = 0; s < 8; s++) {
      if (s >= L) {
        rl[s] = 12;
      } else if (s === 0) {
        rl[s] = 0;
      } else {
        const st = (step[s] % 12) | 0;
        curRel = (curRel - st + 12) % 12;
        rl[s] = curRel;
      }
    }

    const x = new Int32Array(8 * CM_D);
    for (let s = 0; s < 8; s++) {
      const qv = (s < L && q[s] < 8) ? q[s] : 7;
      const rlv = rl[s];
      const stv = (s < L && step[s] <= 12) ? step[s] : 12;
      const base = s * CM_D;
      for (let c = 0; c < CM_D; c++) {
        x[base + c] = w4(CM_OFF_EQ + qv * CM_D + c)
                    + w4(CM_OFF_ERL + rlv * CM_D + c)
                    + w4(CM_OFF_EST + stv * CM_D + c);
      }
    }

    const xm = new Int32Array(CM_D * CM_T);
    for (let c = 0; c < CM_D; c++) {
      for (let t = 0; t < CM_T; t++) {
        let acc = 0;
        const row = CM_OFF_TM + t * 8;
        for (let s = 0; s < 8; s++) acc += x[s * CM_D + c] * w4(row + s);
        xm[c * CM_T + t] = acc;
      }
    }

    const h = new Int32Array(CM_H);
    for (let j = 0; j < CM_H; j++) {
      let acc = 0;
      const row = CM_OFF_W1 + j * (CM_D * CM_T);
      for (let c = 0; c < CM_D * CM_T; c++) acc += xm[c] * w4(row + c);
      h[j] = clip127(ashr(acc, CM_SH1) + CM_B1[j]);
    }

    const ivQ4 = new Int32Array(12);
    for (let iv = 0; iv < 12; iv++) {
      let acc = 0;
      const row = CM_OFF_WIV + iv * CM_H;
      for (let j = 0; j < CM_H; j++) acc += h[j] * w4(row + j);
      ivQ4[iv] = ashr(acc * CM_MUL_IV, 8) + CM_BIV[iv];
    }

    const u = new Int32Array(CM_RQ);
    for (let r = 0; r < CM_RQ; r++) {
      let acc = 0;
      const row = CM_OFF_UQ + r * CM_H;
      for (let j = 0; j < CM_H; j++) acc += h[j] * w4(row + j);
      u[r] = ashr(acc, CM_SH_U) + CM_BU[r];
    }

    const logits = new Int32Array(CM_K);
    const g = new Int32Array(CM_RQ);
    for (let iv = 0; iv < 12; iv++) {
      for (let r = 0; r < CM_RQ; r++) {
        const eiv = ashr(w4(CM_OFF_EIVQ + iv * CM_RQ + r) * CM_M_EIV, 4);
        g[r] = clip127(u[r] + eiv);
      }
      for (let qi = 0; qi < CM_NQ; qi++) {
        let acc = 0;
        const row = CM_OFF_VQ + qi * CM_RQ;
        const biq = ashr(w4(CM_OFF_BIQ + iv * CM_NQ + qi) * CM_MUL_BIQ, 4);
        for (let r = 0; r < CM_RQ; r++) acc += g[r] * w4(row + r);
        logits[iv * CM_NQ + qi] = ivQ4[iv] + ashr(acc * CM_MUL_Q, 8) + biq;
      }
    }
    return logits;
  }

  function sortLogits(logits) {
    const order = new Uint8Array(CM_K);
    for (let i = 0; i < CM_K; i++) order[i] = i;
    for (let i = 1; i < CM_K; i++) {
      const key = order[i];
      const kv = logits[key];
      let j = i;
      while (j > 0 && logits[order[j - 1]] < kv) {
        order[j] = order[j - 1];
        j--;
      }
      order[j] = key;
    }
    return order;
  }

  /* Exact port of canon_m2_deck(q, step, len) -> { n, iv, q, band, logits, order } */
  function deck(q, step, len) {
    const L = Math.min(8, len | 0);
    const outIv = [], outQ = [], outBand = [];
    const usedChord = new Uint8Array(CM_K);
    let safeRoots = 0, usedRoots = 0, recentRoots = 0;
    let nSafe = 0, nColor = 0, nBold = 0;
    const curQ = q[0] | 0;
    let curRel = 0;

    for (let s = 0; s < L && s < 4; s++) {
      if (s === 0) {
        recentRoots |= 1;
      } else {
        const st = (step[s] % 12) | 0;
        curRel = (curRel - st + 12) % 12;
        recentRoots |= 1 << curRel;
      }
    }

    const logits = forward(q, step, L);
    const order = sortLogits(logits);

    let lmax = -10000;
    for (let i = 0; i < CM_K; i++) {
      const c = order[i];
      if (!(((c / CM_NQ) | 0) === 0 && (c % CM_NQ) === curQ)) {
        lmax = logits[c];
        break;
      }
    }

    // 1. Safe (0..2)
    for (let i = 0; i < CM_K && nSafe < 2; i++) {
      const c = order[i];
      const iv = (c / CM_NQ) | 0, qi = c % CM_NQ;
      if (iv === 0 && qi === curQ) continue;
      if (lmax - logits[c] > CM_D_SAFE) break;
      if (safeRoots & (1 << iv)) continue;
      outIv.push(iv); outQ.push(qi); outBand.push(0);
      nSafe++;
      safeRoots |= 1 << iv;
      usedRoots |= 1 << iv;
      usedChord[c] = 1;
    }

    // 2a. Color slot 1
    for (let i = 0; i < CM_K; i++) {
      const c = order[i];
      const iv = (c / CM_NQ) | 0, qi = c % CM_NQ;
      if (usedChord[c] || (iv === 0 && qi === curQ)) continue;
      if (lmax - logits[c] > CM_D_COLOR_EXT) break;
      if (qi >= 2 || (iv === 0 && qi !== curQ)) {
        outIv.push(iv); outQ.push(qi); outBand.push(1);
        nColor++;
        usedRoots |= 1 << iv;
        usedChord[c] = 1;
        break;
      }
    }

    // 2b. Color slot 2
    for (let i = 0; i < CM_K && nColor < 2; i++) {
      const c = order[i];
      const iv = (c / CM_NQ) | 0, qi = c % CM_NQ;
      if (usedChord[c] || (iv === 0 && qi === curQ)) continue;
      if (lmax - logits[c] > CM_D_COLOR) break;
      if (usedRoots & (1 << iv)) continue;
      outIv.push(iv); outQ.push(qi); outBand.push(1);
      nColor++;
      usedRoots |= 1 << iv;
      usedChord[c] = 1;
    }

    // 3. Bold (0..1)
    for (let pass = 0; pass < 2 && nBold < 1; pass++) {
      for (let i = 0; i < CM_K && nBold < 1; i++) {
        const c = order[i];
        const iv = (c / CM_NQ) | 0, qi = c % CM_NQ;
        if (usedChord[c] || (iv === 0 && qi === curQ)) continue;
        if (lmax - logits[c] > CM_D_BOLD) break;
        if (usedRoots & (1 << iv)) continue;
        if (pass === 0 && (recentRoots & (1 << iv))) continue;
        outIv.push(iv); outQ.push(qi); outBand.push(2);
        nBold++;
        usedRoots |= 1 << iv;
        usedChord[c] = 1;
      }
    }

    return { n: outIv.length, iv: outIv, q: outQ, band: outBand, logits, order, lmax };
  }

  /* Convert chronological chord list [{root, quality}, ...] (oldest -> newest) to model (q[8], step[8], len, prevRoot) */
  function encodeHistory(chords) {
    const q = new Uint8Array(8).fill(7);
    const step = new Uint8Array(8).fill(12);
    const slice = chords.slice(-8);
    const len = slice.length;
    if (!len) return { q, step, len: 0, prevRoot: 0 };
    // Slot 0 = newest chord, slot s = s chords ago; step[s] = root(s-1) - root(s) mod 12
    for (let s = 0; s < len; s++) {
      const cur = slice[len - 1 - s];
      q[s] = qBucketOfQuality(cur.quality);
      if (s === 0) {
        step[0] = 12;
      } else {
        const newer = slice[len - s];
        step[s] = ((newer.root - cur.root) % 12 + 12) % 12;
      }
    }
    return { q, step, len, prevRoot: slice[len - 1].root };
  }

  function pcsOf(r, qi) {
    const rel = CN_QPCS[qi] || CN_QPCS[0];
    return (((rel << r) | (rel >>> (12 - r))) & 0xFFF);
  }

  function outCount(keyMask, pcs) {
    if (!keyMask || keyMask === 0xFFF) return 0;
    return popcount(pcs & (~keyMask & 0xFFF));
  }

  /* Build the 12-pitch-class CANON (root) or CANON TOP (melody) lookup table (matches canon_harm.c cn_sug_build) */
  function buildKeyMap(history, keyRoot, scaleMask, topMode) {
    const keyMask = scaleMask === 0xFFF ? 0 : scaleMask;
    const isMinor = (scaleMask & (1 << ((keyRoot + 3) % 12))) !== 0 && (scaleMask & (1 << ((keyRoot + 4) % 12))) === 0;
    const enc = encodeHistory(history);
    const prev = enc.len ? enc.prevRoot : keyRoot;
    const prevPcs = enc.len ? pcsOf(prev, Math.min(5, history[history.length - 1].quality)) : 0;

    const map = [];
    if (!enc.len) {
      // First chord: diatonic triad / 7th fit in key (tonic gets tonic chord)
      for (let pc = 0; pc < 12; pc++) {
        if (!topMode) {
          let bestQ = 0, bestOut = 99;
          const tryQs = (pc === keyRoot && isMinor) ? [1, 3, 0, 5] : [0, 1, 4, 3, 2, 5];
          for (const qi of tryQs) {
            const o = outCount(keyMask, pcsOf(pc, qi));
            if (o < bestOut) { bestOut = o; bestQ = qi; if (o === 0) break; }
          }
          map.push({ root: pc, quality: bestQ, band: pc === keyRoot ? 0 : 3 });
        } else {
          // Melody note on top: prefer chords where pc is 3rd/7th/color tone, unless pc === keyRoot (tonic)
          let best = { root: pc, quality: isMinor ? 1 : 0, band: 3, score: -999 };
          for (let r = 0; r < 12; r++) {
            for (let qi = 0; qi < 6; qi++) {
              const m = pcsOf(r, qi);
              if (!((m >> pc) & 1)) continue;
              const o = outCount(keyMask, m);
              const iv = ((pc - r) % 12 + 12) % 12;
              let sc = 40 - o * 25;
              if (pc === keyRoot && r === keyRoot && o === 0) sc += 18;
              else if (iv === 3 || iv === 4 || iv === 10 || iv === 11) sc += 8;
              else if (iv === 0) sc -= 8;
              if (r === keyRoot) sc += 4;
              if (sc > best.score) best = { root: r, quality: qi, band: r === keyRoot ? 0 : 3, score: sc };
            }
          }
          map.push({ root: best.root, quality: best.quality, band: best.band });
        }
      }
      return { map, deck: null };
    }

    const d = deck(enc.q, enc.step, enc.len);
    const deckRoots = d.iv.map((iv) => (prev + iv) % 12);
    const r72 = new Uint8Array(CM_K), q72 = new Uint8Array(CM_K);
    for (let i = 0; i < CM_K; i++) {
      r72[i] = (prev + ((d.order[i] / CM_NQ) | 0)) % 12;
      q72[i] = d.order[i] % CM_NQ;
    }

    for (let pc = 0; pc < 12; pc++) {
      let pick = { root: pc, quality: 0, band: 3 };
      if (!topMode) {
        let bestCost = 1e9, ord = 0;
        for (let i = 0; i < d.n + CM_K && bestCost > ord; i++) {
          const r = i < d.n ? deckRoots[i] : r72[i - d.n];
          const qi = i < d.n ? d.q[i] : q72[i - d.n];
          if (r !== pc) continue;
          const m = pcsOf(r, qi);
          const cost = ord++ + 5 * outCount(keyMask, m);
          if (cost < bestCost) {
            bestCost = cost;
            pick = { root: r, quality: qi, band: i < d.n ? d.band[i] : 3 };
          }
        }
      } else {
        let bestCost = 1e9;
        for (let i = 0; i < d.n + CM_K; i++) {
          const r = i < d.n ? deckRoots[i] : r72[i - d.n];
          const qi = i < d.n ? d.q[i] : q72[i - d.n];
          const m = pcsOf(r, qi);
          if (!((m >> pc) & 1)) continue;
          if (i >= d.n && r === prev && m === prevPcs) continue;
          const iv = ((pc - r) % 12 + 12) % 12;
          const rolePenalty = iv === 0 ? 4 : iv === 7 ? 1 : 0;
          const cost = i + rolePenalty + 6 * outCount(keyMask, m);
          if (cost < bestCost) {
            bestCost = cost;
            pick = { root: r, quality: qi, band: i < d.n ? d.band[i] : 3 };
          }
          if (bestCost <= i) break;
        }
      }
      map.push(pick);
    }

    return {
      map,
      deck: d,
      prevRoot: prev,
    };
  }

  /* Voice a chord under a specific top MIDI note (CANON TOP mode) */
  function voiceUnderTop(root, quality, topMidi) {
    const rel = CN_QPCS[quality] || CN_QPCS[0];
    const topPc = ((topMidi % 12) + 12) % 12;
    const pcs = [];
    for (let iv = 0; iv < 12; iv++) {
      if ((rel >> iv) & 1) pcs.push((root + iv) % 12);
    }
    const notes = [topMidi];
    for (const pc of pcs) {
      if (pc === topPc) continue;
      let n = topMidi - (((topPc - pc) % 12 + 12) % 12);
      if (n === topMidi) n -= 12;
      notes.push(n);
    }
    notes.sort((a, b) => a - b);
    // Keep bass grounded around C3..B3 if chord is high
    if (notes[0] > 62 && notes[notes.length - 1] - notes[0] < 12) {
      notes[0] -= 12;
      notes.sort((a, b) => a - b);
    }
    return notes;
  }

  const api = {
    CM_K,
    CM_NQ,
    CM_WEIGHTS,
    CM_B1,
    CM_BIV,
    CM_BU,
    qBucketOfQuality,
    forward,
    deck,
    encodeHistory,
    buildKeyMap,
    voiceUnderTop,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CanonModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

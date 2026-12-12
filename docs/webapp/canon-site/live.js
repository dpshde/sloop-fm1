/* SPDX-License-Identifier: GPL-3.0-only
 * FM-1 Canon SLOOP Companion Webapp
 * Tactile OP-Z-inspired modular grid UI + full Canon Chord Track customizations + SLOOP WebMIDI SysEx. */
(() => {
  "use strict";

  /* ---- Canon Theory & SLOOP Tables (exact ports of canon_track.c, params.c, seq.c) ---- */
  const PC_FLAT  = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
  const PC_SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const CT_HOLD = 0xFE;
  const CT_NO_CHORD = 0xFF;

  /* All 16 SLOOP scales (seq.c SCALE_MASK + params.c N_SCALE) */
  const SCALES = [
    { name: "CHR",   mask: 0xFFF },
    { name: "MAJ",   mask: (1<<0)|(1<<2)|(1<<4)|(1<<5)|(1<<7)|(1<<9)|(1<<11) },
    { name: "MIN",   mask: (1<<0)|(1<<2)|(1<<3)|(1<<5)|(1<<7)|(1<<8)|(1<<10) },
    { name: "DOR",   mask: (1<<0)|(1<<2)|(1<<3)|(1<<5)|(1<<7)|(1<<9)|(1<<10) },
    { name: "MIX",   mask: (1<<0)|(1<<2)|(1<<4)|(1<<5)|(1<<7)|(1<<9)|(1<<10) },
    { name: "PEN",   mask: (1<<0)|(1<<2)|(1<<4)|(1<<7)|(1<<9) },
    { name: "MPEN",  mask: (1<<0)|(1<<3)|(1<<5)|(1<<7)|(1<<10) },
    { name: "HARM",  mask: (1<<0)|(1<<2)|(1<<3)|(1<<5)|(1<<7)|(1<<8)|(1<<11) },
    { name: "PHRY",  mask: (1<<0)|(1<<1)|(1<<3)|(1<<5)|(1<<7)|(1<<8)|(1<<10) },
    { name: "LYD",   mask: (1<<0)|(1<<2)|(1<<4)|(1<<6)|(1<<7)|(1<<9)|(1<<11) },
    { name: "LOC",   mask: (1<<0)|(1<<1)|(1<<3)|(1<<5)|(1<<6)|(1<<8)|(1<<10) },
    { name: "MEL",   mask: (1<<0)|(1<<2)|(1<<3)|(1<<5)|(1<<7)|(1<<9)|(1<<11) },
    { name: "BLUES", mask: (1<<0)|(1<<3)|(1<<5)|(1<<6)|(1<<7)|(1<<10) },
    { name: "WHOLE", mask: (1<<0)|(1<<2)|(1<<4)|(1<<6)|(1<<8)|(1<<10) },
    { name: "DIMHW", mask: (1<<0)|(1<<1)|(1<<3)|(1<<4)|(1<<6)|(1<<7)|(1<<9)|(1<<10) },
    { name: "DIMWH", mask: (1<<0)|(1<<2)|(1<<3)|(1<<5)|(1<<6)|(1<<8)|(1<<9)|(1<<11) },
  ];

  /* All 19 Canon chord qualities (canon_track.c CT_QUAL) */
  const CT_QUAL = [
    { rel: 0x091, sym: "",     short: "MAJ",   name: "MAJOR",             minor: 0, fam: "major"   },
    { rel: 0x089, sym: "m",    short: "MIN",   name: "MINOR",             minor: 1, fam: "minor"   },
    { rel: 0x491, sym: "7",    short: "7",     name: "DOMINANT 7",        minor: 0, fam: "major"   },
    { rel: 0x489, sym: "m7",   short: "m7",    name: "MINOR 7",           minor: 1, fam: "minor"   },
    { rel: 0x891, sym: "Δ7",   short: "MAJ7",  name: "MAJOR 7",           minor: 0, fam: "major"   },
    { rel: 0x0A1, sym: "sus4", short: "SUS4",  name: "SUSPENDED 4",       minor: 0, fam: "perfect" },
    { rel: 0x049, sym: "°",    short: "DIM",   name: "DIMINISHED",        minor: 1, fam: "tension" },
    { rel: 0x111, sym: "+",    short: "AUG",   name: "AUGMENTED",         minor: 0, fam: "tension" },
    { rel: 0x085, sym: "sus2", short: "SUS2",  name: "SUSPENDED 2",       minor: 0, fam: "perfect" },
    { rel: 0x081, sym: "5",    short: "5",     name: "POWER CHORD",       minor: 0, fam: "perfect" },
    { rel: 0x291, sym: "6",    short: "6",     name: "MAJOR 6",           minor: 0, fam: "major"   },
    { rel: 0x289, sym: "m6",   short: "m6",    name: "MINOR 6",           minor: 1, fam: "minor"   },
    { rel: 0x449, sym: "ø7",   short: "m7♭5",  name: "HALF DIMINISHED",   minor: 1, fam: "tension" },
    { rel: 0x249, sym: "°7",   short: "DIM7",  name: "DIMINISHED 7",      minor: 1, fam: "tension" },
    { rel: 0x889, sym: "mΔ7",  short: "mΔ7",   name: "MINOR MAJOR 7",     minor: 1, fam: "minor"   },
    { rel: 0x4A1, sym: "7sus4",short: "7SUS4", name: "7 SUSPENDED 4",     minor: 0, fam: "perfect" },
    { rel: 0x511, sym: "+7",   short: "AUG7",  name: "AUGMENTED 7",       minor: 0, fam: "tension" },
    { rel: 0x911, sym: "+Δ7",  short: "AUGΔ7", name: "AUGMENTED MAJOR 7", minor: 0, fam: "tension" },
    { rel: 0x451, sym: "7♭5",  short: "7♭5",   name: "7 FLAT 5",          minor: 0, fam: "tension" },
  ];

  /* All 16 Canon extensions (canon_track.c CT_EXT) */
  const CT_EXT = [
    { name: "NONE",   a: 0,  b: 0  },
    { name: "9",      a: 14, b: 0  },
    { name: "♭9",     a: 13, b: 0  },
    { name: "#9",     a: 15, b: 0  },
    { name: "11",     a: 17, b: 0  },
    { name: "#11",    a: 18, b: 0  },
    { name: "13",     a: 21, b: 0  },
    { name: "♭13",    a: 20, b: 0  },
    { name: "9,11",   a: 14, b: 17 },
    { name: "9,13",   a: 14, b: 21 },
    { name: "9,#11",  a: 14, b: 18 },
    { name: "#11,13", a: 18, b: 21 },
    { name: "♭9,13",  a: 13, b: 21 },
    { name: "♭9,♭13", a: 13, b: 20 },
    { name: "#9,♭13", a: 15, b: 20 },
    { name: "♭9,#9",  a: 13, b: 15 },
  ];

  const CT_INV = ["ROOT", "1ST", "2ND", "3RD"];

  /* Four-beat rhythm patterns (canon_track.c CT_PAT + offbeat syncopations) */
  const CT_PAT = [
    { name: "WHOLE", hit: 0x1, tie: 0xE },
    { name: "HALF",  hit: 0x5, tie: 0xA },
    { name: "4/4",   hit: 0xF, tie: 0x0 },
    { name: "2&4",   hit: 0xA, tie: 0x0 },
    { name: "1--4",  hit: 0x9, tie: 0x6 },
    { name: "1-34",  hit: 0xD, tie: 0x2 },
    { name: "12-4",  hit: 0xB, tie: 0x4 },
    { name: "--34",  hit: 0xC, tie: 0x0 },
    { name: "-234",  hit: 0xE, tie: 0x0 },
    { name: "STAB",  hit: 0x1, tie: 0x0 },
  ];

  const CT_RATES = [
    { name: "1/2 BAR", num: "1/2", sdiv: 1, beatsPerBar: 2 },
    { name: "1 BAR",   num: "1",   sdiv: 0, beatsPerBar: 4 },
    { name: "2 BAR",   num: "2",   sdiv: 6, beatsPerBar: 8 },
  ];

  const CHORD_MODES = ["OFF", "TRIAD", "7TH", "9TH", "SUS4", "POWER", "CANON", "CN TOP"];
  const QUANT_MODES = ["OFF", "SNAP", "WHITE"];
  const VOICE_MODES = ["POLY", "MONO", "LEG", "UNI"];
  const LFO_WAVES   = ["SIN", "TRI", "SAW", "SQR", "S&H"];
  const LFO_DESTS   = ["PIT", "FLT", "SHP", "AMP"];
  const ENGINES     = ["ANALOG", "DIGITAL", "FM6", "DRAWBAR", "FORMANT", "GRAIN", "LOFI", "NOISE", "PHASE", "PHYS", "SAMPLE", "SLICE", "TRIO"];

  const IV_FAM = ["perfect", "minor", "major", "minor", "major", "perfect", "tension", "perfect", "minor", "major", "minor", "major"];
  const ROMAN_MAJ = ["I", "♭II", "II", "♭III", "III", "IV", "♯IV", "V", "♭VI", "VI", "♭VII", "VII"];
  const ROMAN_MIN = ["i", "♭ii", "ii", "♭iii", "iii", "iv", "♯iv", "v", "♭vi", "vi", "♭vii", "vii"];

  /* SLOOP Parameter IDs (firmware/src/core.h) */
  const P = {
    LEVEL: 0, ATK: 1, DEC: 2, SUS: 3, REL: 4,
    ED_FLT: 5, ED_PIT: 6, ED_SHP: 7, ED_FX: 8,
    LRATE: 9, LWAVE: 10, LD_PIT: 13, LD_FLT: 14, LD_SHP: 15, LD_AMP: 16,
    ROOT: 25, SCALE: 26, QUANT: 27, TRANS: 28,
    SLEN: 29, SDIV: 30, SSWING: 31, SGATE: 32,
    DIST: 33, CHOR: 34, DLY: 35, REV: 36,
    VOICE: 37, GLIDE: 38, PAN: 39, MUTE: 40,
    CHORD: 49, TFLT: 50, STRUM: 51, VLEAD: 52,
  };

  /* ---- Canon Theory Helpers ---- */
  const mod12 = (n) => ((n % 12) + 12) % 12;
  const rot12 = (mask, r) => (((mask << mod12(r)) | (mask >>> (12 - mod12(r)))) & 0xFFF);
  const popcount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

  function scaleMaskOf(keyRoot, scaleIdx) {
    const sc = SCALES[scaleIdx] || SCALES[1];
    return scaleIdx === 0 ? 0xFFF : rot12(sc.mask, keyRoot);
  }

  function isMinorKey(scaleIdx) {
    const m = (SCALES[scaleIdx] || SCALES[1]).mask;
    return (m & 0x18) === 0x08;
  }

  function chordFits(root, qIdx, keyRoot, scaleIdx) {
    if (root > 11 || qIdx < 0 || qIdx >= CT_QUAL.length) return false;
    if (scaleIdx === 0) return true;
    const pcs = rot12(CT_QUAL[qIdx].rel, root);
    return (pcs & ~scaleMaskOf(keyRoot, scaleIdx)) === 0;
  }

  function extFits(root, extIdx, keyRoot, scaleIdx) {
    if (extIdx === 0 || scaleIdx === 0) return true;
    const e = CT_EXT[extIdx];
    const sm = scaleMaskOf(keyRoot, scaleIdx);
    if (e.a && !((sm >> mod12(root + e.a)) & 1)) return false;
    if (e.b && !((sm >> mod12(root + e.b)) & 1)) return false;
    return true;
  }

  /* Exact port of canon_track.c ct_tones() */
  function ctTones(bar) {
    if (!bar || bar.root > 11 || bar.quality >= CT_QUAL.length) return [];
    const PRI = [0, 4, 3, 5, 2, 10, 11, 9, 6, 8];
    const rel = CT_QUAL[bar.quality].rel;
    const iv = [];
    let have = 0;
    for (const p of PRI) {
      if (iv.length >= 4) break;
      if ((rel >> p) & 1) { iv.push(p); have |= 1 << p; }
    }
    const e = CT_EXT[bar.ext] || CT_EXT[0];
    if (e.b && iv.length < 4 && !((have >> (e.b % 12)) & 1)) {
      iv.push(e.b); have |= 1 << (e.b % 12);
    }
    if (e.a && iv.length < 4 && !((have >> (e.a % 12)) & 1)) {
      iv.push(e.a); have |= 1 << (e.a % 12);
    }
    if (((rel >> 7) & 1) && iv.length < 4) iv.push(7);
    iv.sort((a, b) => a - b);
    return iv;
  }

  /* Exact port of canon_track.c ct_voice() + per-bar octave shift (-2..+2) + exact customNotes override */
  function ctVoice(bar) {
    if (!bar || bar.root > 11) return { notes: [], bassPc: 0 };
    if (Array.isArray(bar.customNotes) && bar.customNotes.length) {
      const notes = [...bar.customNotes].sort((a, b) => a - b);
      return { notes, bassPc: mod12(notes[0]) };
    }
    const iv = ctTones(bar);
    if (!iv.length) return { notes: [], bassPc: 0 };
    let nc = 0;
    while (nc < iv.length && iv[nc] < 12) nc++;
    const r = nc ? (bar.inv % nc) : 0;
    const notes = iv.map((v, i) => 48 + bar.root + v + (i < r ? 12 : 0));
    const bassPc = mod12(bar.root + iv[r]);
    notes.sort((a, b) => a - b);
    while (notes[0] > 59) {
      for (let i = 0; i < notes.length; i++) notes[i] -= 12;
    }
    const oct = Math.max(-2, Math.min(2, Number(bar.oct) || 0));
    if (oct !== 0) {
      for (let i = 0; i < notes.length; i++) {
        notes[i] = Math.max(24, Math.min(108, notes[i] + oct * 12));
      }
    }
    return { notes, bassPc };
  }

  function formatBarName(bar) {
    if (!bar || bar.root === CT_NO_CHORD) return "—";
    if (bar.root === CT_HOLD) return "==";
    const q = CT_QUAL[bar.quality] || CT_QUAL[0];
    const e = CT_EXT[bar.ext] || CT_EXT[0];
    const extStr = e.a ? `(${e.name})` : "";
    const { bassPc } = ctVoice(bar);
    const slash = bar.inv > 0 && bassPc !== bar.root ? `/${pcName(bassPc)}` : "";
    return `${pcName(bar.root)}${q.sym}${extStr}${slash}`;
  }

  function formatRoman(bar, keyRoot) {
    if (!bar || bar.root > 11) return "";
    const q = CT_QUAL[bar.quality] || CT_QUAL[0];
    const deg = mod12(bar.root - keyRoot);
    const base = q.minor ? ROMAN_MIN[deg] : ROMAN_MAJ[deg];
    let fig = q.sym;
    if (fig === "m") fig = "";
    else if (fig.startsWith("m")) fig = fig.slice(1);
    if (fig === "Δ7") fig = "maj7";
    return base + fig;
  }

  /* Live MIDI chord detector (matches canon_harm.c) */
  function detectChordFromNotes(notes) {
    if (!notes.length) return null;
    const sorted = [...notes].sort((a, b) => a - b);
    const bassPc = sorted[0] % 12;
    let mask = 0;
    for (const n of sorted) mask |= 1 << (n % 12);
    if (popcount(mask) === 1) return { root: bassPc, quality: 0, ext: 0, inv: 0, pat: 0 };
    let best = null;
    for (let r = 0; r < 12; r++) {
      if (!((mask >> r) & 1)) continue;
      const rel = ((mask >> r) | (mask << (12 - r))) & 0xFFF;
      for (let qi = 0; qi < CT_QUAL.length; qi++) {
        const q = CT_QUAL[qi];
        if ((rel & q.rel) !== q.rel) continue;
        const extra = rel & ~q.rel;
        const extraN = popcount(extra);
        if (extraN > 2) continue;
        const score = popcount(q.rel) * 10 - extraN * 4 + (r === bassPc ? 3 : 0);
        if (!best || score > best.score) {
          let extIdx = 0;
          if (extra) {
            for (let ei = 1; ei < CT_EXT.length; ei++) {
              const em = (CT_EXT[ei].a ? (1 << (CT_EXT[ei].a % 12)) : 0) | (CT_EXT[ei].b ? (1 << (CT_EXT[ei].b % 12)) : 0);
              if (em === extra) { extIdx = ei; break; }
            }
          }
          const inv = r === bassPc ? 0 : 1;
          best = { score, root: r, quality: qi, ext: extIdx, inv, pat: 0 };
        }
      }
    }
    return best || { root: bassPc, quality: 0, ext: 0, inv: 0, pat: 0 };
  }

  /* ---- Canon Harmonic Suggestions (Real 996B ChordMixer Model: Safe / Color / Bold), Browse, Variations ---- */
  function buildSuggestions(bars, focus, keyRoot, scaleIdx) {
    // Collect up to 8 preceding chords on the Spine for the real 996-byte Canon ChordMixer model
    const hist = [];
    for (let i = 0; i < focus; i++) {
      if (bars[i] && bars[i].root < 12) hist.push(bars[i]);
    }
    const prev = hist.length ? hist[hist.length - 1] : null;
    const prevRoot = prev ? prev.root : keyRoot;
    const prevPcs = prev ? rot12(CT_QUAL[prev.quality].rel, prev.root) : scaleMaskOf(keyRoot, scaleIdx);
    const keyMask = scaleIdx === 0 ? 0 : scaleMaskOf(keyRoot, scaleIdx);
    const cands = [];
    const seen = new Set();

    const CM = typeof CanonModel !== "undefined" ? CanonModel : null;
    if (CM && hist.length > 0) {
      const enc = CM.encodeHistory(hist);
      const d = CM.deck(enc.q, enc.step, enc.len);
      // 1. Seed directly from the 996B model's calibrated Safe / Color / Bold deck
      const tierNames = ["safe", "color", "bold"];
      for (let i = 0; i < d.n; i++) {
        const rr = mod12(enc.prevRoot + d.iv[i]);
        const qi = d.q[i];
        const inKey = chordFits(rr, qi, keyRoot, scaleIdx);
        const tier = tierNames[d.band[i]] || "color";
        const score = 200 - i * 4 + (inKey ? 18 : 0);
        cands.push({ root: rr, quality: qi, ext: 0, tier, score, model: true });
        if (inKey && (qi === 2 || qi === 3 || qi === 4) && extFits(rr, 1, keyRoot, scaleIdx)) {
          cands.push({ root: rr, quality: qi, ext: 1, tier: "color", score: score - 3, model: true });
        }
      }
      // 2. Rank all 72 model outputs by calibrated Q4 logits + key-scale fit (matching canon_harm.c)
      for (let i = 0; i < CM.CM_K; i++) {
        const c = d.order[i];
        const iv = (c / CM.CM_NQ) | 0;
        const qi = c % CM.CM_NQ;
        const rr = mod12(enc.prevRoot + iv);
        if (prev && rr === prev.root && qi === prev.quality) continue;
        const pcs = rot12(CT_QUAL[qi].rel, rr);
        const out = keyMask ? popcount(pcs & (~keyMask & 0xFFF)) : 0;
        const inKey = out === 0;
        const gap = d.lmax - d.logits[c];
        const score = 140 - gap - out * 24;
        let tier = "bold";
        if (inKey && gap <= 26) tier = "safe";
        else if (inKey || gap <= 46) tier = "color";
        cands.push({ root: rr, quality: qi, ext: 0, tier, score, model: true });
        if (inKey && (qi === 2 || qi === 3 || qi === 4) && extFits(rr, 1, keyRoot, scaleIdx)) {
          cands.push({ root: rr, quality: qi, ext: 1, tier: "color", score: score - 2, model: true });
        }
      }
    }

    // 3. Fill remaining rich diatonic qualities (dim, sus2, 6, m6, m7b5, 7sus4) & bar-0 opener
    const strongMoves = new Set([5, 7, 2, 9, 10, 3, 4]);
    const qualPool = [0, 1, 2, 3, 4, 5, 6, 8, 10, 11, 12, 15];
    for (let r = 0; r < 12; r++) {
      const rr = mod12(keyRoot + r);
      const motion = mod12(rr - prevRoot);
      for (const qi of qualPool) {
        const inKey = chordFits(rr, qi, keyRoot, scaleIdx);
        if (!inKey && qi > 5) continue;
        if (prev && rr === prev.root && qi === prev.quality) continue;
        const pcs = rot12(CT_QUAL[qi].rel, rr);
        const commonTones = popcount(pcs & prevPcs);
        let score = (inKey ? 24 : 9) + commonTones * 3 + (strongMoves.has(motion) ? 7 : 0);
        if (motion === 5 || motion === 7) score += 5;
        if (qi === 3 || qi === 4 || qi === 2) score += 3;
        if (!prev && rr === keyRoot && inKey) score += 16;
        let tier = "bold";
        if (inKey && score >= 32) tier = "safe";
        else if (inKey || score >= 21) tier = "color";
        cands.push({ root: rr, quality: qi, ext: 0, tier, score });
        if (inKey && (qi === 2 || qi === 3 || qi === 4) && extFits(rr, 1, keyRoot, scaleIdx)) {
          cands.push({ root: rr, quality: qi, ext: 1, tier: "color", score: score - 1 });
        }
      }
    }

    cands.sort((a, b) => b.score - a.score);
    const out = [];
    const counts = { safe: 0, color: 0, bold: 0 };
    for (const tier of ["safe", "color", "bold"]) {
      for (const c of cands) {
        if (c.tier !== tier || counts[tier] >= 12) continue;
        const k = `${c.root}:${c.quality}:${c.ext}`;
        if (seen.has(k)) continue;
        seen.add(k);
        counts[tier]++;
        out.push(c);
      }
    }
    return out;
  }

  function buildBrowse(keyRoot, scaleIdx) {
    const out = [];
    for (let r = 0; r < 12; r++) {
      const rr = mod12(keyRoot + r);
      for (let qi = 0; qi < CT_QUAL.length; qi++) {
        if (scaleIdx === 0 && qi >= 6 && qi !== 6) continue;
        if (!chordFits(rr, qi, keyRoot, scaleIdx)) continue;
        const tier = qi <= 1 ? "safe" : qi <= 5 ? "color" : "bold";
        out.push({ root: rr, quality: qi, ext: 0, tier });
      }
    }
    return out;
  }

  /* Exact port of canon_track.c ct_list_build_var() */
  function buildVariations(bar, keyRoot, scaleIdx) {
    const baseRoot = bar && bar.root < 12 ? bar.root : keyRoot;
    const q = bar && bar.root < 12 ? bar.quality : (isMinorKey(scaleIdx) ? 1 : 0);
    const kind = (q === 5 || q === 8 || q === 15) ? 2 : (CT_QUAL[q].minor ? 1 : 0);
    const pairs = kind === 0
      ? [[baseRoot, 0], [baseRoot, 4], [baseRoot, 2], [mod12(baseRoot + 9), 3]]
      : kind === 1
      ? [[baseRoot, 1], [baseRoot, 3], [mod12(baseRoot + 8), 4]]
      : [[baseRoot, 5], [baseRoot, 0], [baseRoot, 2], [baseRoot, 4]];
    const out = [];
    for (const [rr, qq] of pairs) {
      if (!chordFits(rr, qq, keyRoot, scaleIdx)) continue;
      for (let e = 0; e < 8; e++) {
        if (e > 0 && !extFits(rr, e, keyRoot, scaleIdx)) continue;
        out.push({ root: rr, quality: qq, ext: e, tier: e ? "color" : "safe" });
      }
    }
    return out;
  }

  /* ---- Curated Musical Vibe Starters (chords + tempo + 4-track groove + swing) ---- */
  const PROG_PRESETS = {
    jazz: {
      label: "Neo-Soul",
      key: 0, scale: 1, bpm: 92, groove: "neosoul", swing: 30,
      bars: [
        { root: 0, quality: 4, ext: 1, inv: 0, pat: 0 }, // CΔ7(9)
        { root: 9, quality: 3, ext: 0, inv: 1, pat: 0 }, // Am7
        { root: 2, quality: 3, ext: 1, inv: 0, pat: 4 }, // Dm7(9)
        { root: 7, quality: 2, ext: 6, inv: 1, pat: 5 }, // G7(13)
        { root: 4, quality: 3, ext: 0, inv: 0, pat: 0 }, // Em7
        { root: 9, quality: 2, ext: 2, inv: 1, pat: 1 }, // A7(♭9)
        { root: 2, quality: 3, ext: 0, inv: 0, pat: 0 }, // Dm7
        { root: 7, quality: 15, ext: 0, inv: 0, pat: 6 }, // G7sus4
      ],
    },
    lofi: {
      label: "Lo-Fi Chill",
      key: 5, scale: 1, bpm: 78, groove: "lofi", swing: 24,
      bars: [
        { root: 7, quality: 3, ext: 1, inv: 0, pat: 0 }, // Gm7(9)
        { root: 0, quality: 2, ext: 6, inv: 1, pat: 4 }, // C7(13)
        { root: 5, quality: 4, ext: 1, inv: 0, pat: 0 }, // FΔ7(9)
        { root: 2, quality: 3, ext: 0, inv: 1, pat: 1 }, // Dm7
      ],
    },
    city: {
      label: "City Pop",
      key: 5, scale: 1, bpm: 112, groove: "boombap", swing: 14,
      bars: [
        { root: 10, quality: 4, ext: 1, inv: 0, pat: 5 },
        { root: 0,  quality: 2, ext: 6, inv: 1, pat: 4 },
        { root: 9,  quality: 3, ext: 0, inv: 0, pat: 1 },
        { root: 2,  quality: 3, ext: 1, inv: 1, pat: 6 },
      ],
    },
    gospel: {
      label: "Gospel Passing",
      key: 3, scale: 1, bpm: 84, groove: "neosoul", swing: 28,
      bars: [
        { root: 3,  quality: 4, ext: 1, inv: 0, pat: 0 }, // E♭Δ7(9)
        { root: 7,  quality: 2, ext: 2, inv: 1, pat: 1 }, // G7(♭9)
        { root: 0,  quality: 3, ext: 1, inv: 0, pat: 4 }, // Cm7(9)
        { root: 10, quality: 3, ext: 0, inv: 0, pat: 1 }, // B♭m7
        { root: 8,  quality: 4, ext: 1, inv: 0, pat: 0 }, // A♭Δ7(9)
        { root: 7,  quality: 3, ext: 0, inv: 1, pat: 0 }, // Gm7
        { root: 5,  quality: 3, ext: 1, inv: 0, pat: 4 }, // Fm7(9)
        { root: 10, quality: 15, ext: 0, inv: 0, pat: 5 }, // B♭7sus4
      ],
    },
    house: {
      label: "Deep House",
      key: 9, scale: 2, bpm: 122, groove: "house", swing: 12,
      bars: [
        { root: 9, quality: 3, ext: 1, inv: 0, pat: 6 }, // Am7(9)
        { root: 5, quality: 4, ext: 1, inv: 1, pat: 4 }, // FΔ7(9)
        { root: 2, quality: 3, ext: 1, inv: 0, pat: 5 }, // Dm7(9)
        { root: 4, quality: 3, ext: 0, inv: 1, pat: 6 }, // Em7
      ],
    },
    bossa: {
      label: "Bossa Sunset",
      key: 5, scale: 1, bpm: 126, groove: "bossa", swing: 4,
      bars: [
        { root: 5, quality: 4, ext: 1, inv: 0, pat: 4 }, // FΔ7(9)
        { root: 7, quality: 2, ext: 6, inv: 1, pat: 5 }, // G7(13)
        { root: 7, quality: 3, ext: 0, inv: 0, pat: 4 }, // Gm7
        { root: 0, quality: 2, ext: 2, inv: 1, pat: 5 }, // C7(♭9)
      ],
    },
    modal: {
      label: "Dorian Funk",
      key: 2, scale: 3, bpm: 104, groove: "boombap", swing: 22,
      bars: [
        { root: 2, quality: 3, ext: 1, inv: 0, pat: 4 },
        { root: 7, quality: 2, ext: 6, inv: 1, pat: 1 },
        { root: 2, quality: 3, ext: 4, inv: 0, pat: 0 },
        { root: 0, quality: 4, ext: 1, inv: 1, pat: 5 },
      ],
    },
    indie: {
      label: "Indie Dream",
      key: 4, scale: 1, bpm: 108, groove: "lofi", swing: 10,
      bars: [
        { root: 4, quality: 4, ext: 0, inv: 0, pat: 0 }, // EΔ7
        { root: 1, quality: 3, ext: 0, inv: 1, pat: 0 }, // C♯m7
        { root: 9, quality: 4, ext: 1, inv: 0, pat: 1 }, // AΔ7(9)
        { root: 11, quality: 5, ext: 0, inv: 0, pat: 4 }, // Bsus4
      ],
    },
    film: {
      label: "Film Score",
      key: 2, scale: 2, bpm: 76, groove: "off", swing: 0,
      bars: [
        { root: 2, quality: 1, ext: 1, inv: 0, pat: 0 }, // Dm(9)
        { root: 10, quality: 4, ext: 0, inv: 1, pat: 0 }, // B♭Δ7
        { root: 5, quality: 0, ext: 0, inv: 2, pat: 0 }, // F/C
        { root: 0, quality: 5, ext: 0, inv: 0, pat: 0 }, // Csus4
      ],
    },
    canon: {
      label: "Canon Classic",
      key: 0, scale: 1, bpm: 96, groove: "off", swing: 0,
      bars: [
        { root: 0, quality: 0, ext: 0, inv: 0, pat: 0 },
        { root: 7, quality: 0, ext: 0, inv: 1, pat: 0 },
        { root: 9, quality: 1, ext: 0, inv: 0, pat: 0 },
        { root: 4, quality: 1, ext: 0, inv: 1, pat: 0 },
        { root: 5, quality: 0, ext: 0, inv: 0, pat: 0 },
        { root: 0, quality: 0, ext: 0, inv: 2, pat: 0 },
        { root: 5, quality: 4, ext: 0, inv: 0, pat: 1 },
        { root: 7, quality: 2, ext: 0, inv: 0, pat: 4 },
      ],
    },
  };

  /* ---- Built-in 4-Track Web Audio Studio Synth (Felt · 13-Engine Synth · Sine · Saw · FM-1 HW) ---- */
  const VOICE_MODES_PREVIEW = [
    { id: "felt",  label: "FELT"  },
    { id: "synth", label: "SYNTH" },
    { id: "sine",  label: "SINE"  },
    { id: "saw",   label: "SAW"   },
    { id: "fm1",   label: "FM-1"  },
  ];

  const GROOVE_ORDER = ["neosoul", "lofi", "house", "boombap", "bossa", "trap", "off"];

  class PreviewSynth {
    constructor() {
      this.ctx = null;
      this.graph = null;
      this.analyser = null;
      this.outBus = null;
      this.liveFilter = null;
      this.enabled = true;
      this.voice = localStorage.getItem("sloop-voice-mode") || "felt";
      this.wasmMod = null;
      this.feltBufs = new Map();
      this.scopeStarted = false;
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        if (typeof StudioAudio !== "undefined") {
          this.graph = StudioAudio.createAudioGraph(this.ctx, state?.bpm || 116);
          this.analyser = this.graph.analyser;
          this.outBus = this.graph.dryBus;
          this.liveFilter = this.graph.liveFilter;
        } else {
          this.analyser = this.ctx.createAnalyser();
          this.analyser.fftSize = 256;
          this.analyser.smoothingTimeConstant = 0.72;
          this.outBus = this.ctx.createGain();
          this.liveFilter = this.ctx.createBiquadFilter();
          this.liveFilter.type = "lowpass";
          this.liveFilter.frequency.value = 18000;
          this.outBus.connect(this.liveFilter);
          this.liveFilter.connect(this.analyser);
          this.analyser.connect(this.ctx.destination);
        }
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
      if (!this.scopeStarted) this.startScope();
      return this.ctx;
    }
    setTempo(bpm) {
      this.graph?.setTempo?.(bpm);
    }
    setLiveFilter(flt, res) {
      if (!this.liveFilter || !this.ctx) return;
      const now = this.ctx.currentTime;
      const cutoff = 240 + Math.pow(Math.max(0, Math.min(127, flt)) / 127, 2) * 14000;
      const q = 0.5 + (Math.max(0, Math.min(127, res)) / 127) * 9;
      this.liveFilter.frequency.setTargetAtTime(cutoff, now, 0.015);
      this.liveFilter.Q.setTargetAtTime(q, now, 0.015);
    }
    prewarmFelt() {
      if (this.wasmMod) return;
      if (typeof getCanonWasm === "function") {
        getCanonWasm().then((m) => { this.wasmMod = m; }).catch(() => {});
      }
    }
    getFeltBuffer(ctx, midi) {
      // Cache per AudioContext (offline contexts need their own buffer allocation)
      const isLive = ctx === this.ctx;
      if (isLive && this.feltBufs.has(midi)) return this.feltBufs.get(midi);
      const mod = this.wasmMod;
      if (!mod || typeof mod.renderFeltStereo !== "function") return null;
      const sr = 24000;
      const pcm = mod.renderFeltStereo(
        new Uint8Array([midi]),
        new Float32Array([0]),
        new Float32Array([1.5]),
        new Float32Array([0.78]),
        sr,
        (midi * 31) & 0xffff
      );
      if (!pcm || pcm.length < 4) return null;
      const half = pcm.length >>> 1;
      const buf = ctx.createBuffer(2, half, sr);
      buf.getChannelData(0).set(pcm.subarray(0, half));
      buf.getChannelData(1).set(pcm.subarray(half, half * 2));
      if (isLive) this.feltBufs.set(midi, buf);
      return buf;
    }
    startScope() {
      const canvas = $("scope-canvas");
      if (!canvas) return;
      this.scopeStarted = true;
      const g = canvas.getContext("2d");
      const w = canvas.width;
      const h = canvas.height;
      const buf = new Uint8Array(128);
      const draw = () => {
        g.clearRect(0, 0, w, h);
        let hasSignal = false;
        if (this.analyser && this.ctx && this.ctx.state === "running") {
          this.analyser.getByteTimeDomainData(buf);
          for (let i = 0; i < buf.length; i++) {
            if (Math.abs(buf[i] - 128) > 1) { hasSignal = true; break; }
          }
        }
        g.beginPath();
        g.lineWidth = 2;
        g.strokeStyle = hasSignal ? "#e8be5a" : "#7a6f62";
        if (hasSignal) {
          for (let i = 0; i < buf.length; i++) {
            const x = (i / (buf.length - 1)) * w;
            const v = (buf[i] - 128) / 128;
            const y = h * 0.5 + Math.max(-1, Math.min(1, v * 2.6)) * (h * 0.42);
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
        } else {
          for (let i = 0; i <= 32; i++) {
            const u = i / 32;
            const x = u * w;
            const y = h * 0.5 + Math.sin(u * Math.PI * 2) * (h * 0.24);
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
        }
        g.stroke();
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
    }
    playChord(notes, params, durationSec = 0.75, opts = {}) {
      if (!this.enabled || !notes.length) return;
      const mode = opts.voiceMode || this.voice;
      if (mode === "fm1") return;
      const ctx = this.ensure();
      if (!ctx || !this.graph) return;
      StudioAudio.scheduleNotesOnGraph(this.graph, notes, params, {
        time: opts.time ?? ctx.currentTime,
        durationSec,
        voiceMode: mode,
        velocity: opts.velocity ?? 1.0,
        allowStrum: opts.allowStrum !== false,
        getFeltBuffer: (c, m) => this.getFeltBuffer(c, m),
      });
    }
    playDrum(lane, velocity, params, time, kit) {
      if (!this.enabled || this.voice === "fm1") return;
      const ctx = this.ensure();
      if (!ctx || !this.graph) return;
      StudioAudio.scheduleDrumHit(this.graph, lane, velocity, params, time ?? ctx.currentTime, kit);
    }
    playClick(accent, time) {
      if (!this.enabled) return;
      const ctx = this.ensure();
      if (!ctx || !this.graph) return;
      StudioAudio.scheduleClick(this.graph, accent, time ?? ctx.currentTime);
    }
  }

  /* ---- SLOOP WebMIDI SysEx Transport (v13: Full Synth Sync + Live Canon Chords Sync) ---- */
  const G_BPM = 0;
  const G_ENGSEL = 20;
  const ED_CANON_TRK = 78;

  class SloopMidi {
    constructor(onStatus, onNote, onParamPush, onCanonSync, onTrackSelect) {
      this.access = null;
      this.input = null;
      this.output = null;
      this.channel = 0; // 0 = all / track 1
      this.onStatus = onStatus;
      this.onNote = onNote;
      this.onParamPush = onParamPush;
      this.onCanonSync = onCanonSync;
      this.onTrackSelect = onTrackSelect;
      this.pending = null;
      this.queue = Promise.resolve();
      this.connected = false;
      this.pingTimer = null;
    }

    async connect() {
      if (!navigator.requestMIDIAccess) {
        this.onStatus(false, "NO WEBMIDI");
        return false;
      }
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: true });
      } catch {
        try {
          this.access = await navigator.requestMIDIAccess({ sysex: false });
        } catch {
          this.onStatus(false, "MIDI DENIED");
          return false;
        }
      }
      this.access.onstatechange = () => this.refreshPorts();
      this.refreshPorts();
      return true;
    }

    refreshPorts(selIn, selOut) {
      if (!this.access) return { inputs: [], outputs: [] };
      const inputs = Array.from(this.access.inputs.values());
      const outputs = Array.from(this.access.outputs.values());
      const fmIn = inputs.find((i) => /felucca|fm-1|sloop/i.test(i.name)) || inputs[0] || null;
      const fmOut = outputs.find((o) => /felucca|fm-1|sloop/i.test(o.name)) || outputs[0] || null;
      this.bindInput(selIn ? inputs.find((i) => i.id === selIn) : fmIn);
      this.bindOutput(selOut ? outputs.find((o) => o.id === selOut) : fmOut);
      return { inputs, outputs };
    }

    bindInput(inp) {
      if (this.input) this.input.onmidimessage = null;
      this.input = inp || null;
      if (this.input) {
        this.input.onmidimessage = (ev) => this.handleMessage(ev.data);
      }
      this.updateStatus();
    }

    bindOutput(out) {
      this.output = out || null;
      this.updateStatus();
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      if (this.output && this.input) {
        this.sendSysEx(22, [3]).catch(() => {}); // WATCH on (v4: CHANGED + RELOAD + TRACK_CHANGED + CANON_TRK)
        this.syncInitial();
        // Keep WATCH alive (FM-1 drops WATCH after 3000ms without a request)
        this.pingTimer = setInterval(() => {
          if (this.output && this.input) this.sendSysEx(25, []).catch(() => {});
        }, 1500);
      }
    }

    async dumpTrack(trkIdx) {
      const d = await this.sendSysEx(29, [trkIdx & 3]); // ED_TRACK_DUMP: track, engine, preset, P_COUNT x v14
      if (!d || d.length < 5) return;
      const t = d[0] & 3;
      const eng = d[1];
      const count = Math.floor((d.length - 3) / 2);
      if (this.onParamPush) {
        this.onParamPush(t, -1, eng, false);
        for (let id = 0; id < Math.min(71, count); id++) {
          const val = SloopMidi.decV14(d[3 + id * 2], d[4 + id * 2]);
          this.onParamPush(t, id, val, false);
        }
      }
    }

    async syncInitial() {
      // 0. Check firmware version + Canon gap compatibility against ./version.json (cmd 1 INFO + cmd 96 GAP_INFO)
      await this.checkFirmwareCompat();
      // 1. Get active track + all 4 tracks' engines/levels
      const tr = await this.sendSysEx(27, []); // ED_TRACK
      if (tr && tr.length >= 2 && this.onTrackSelect) {
        this.onTrackSelect(tr[0] & 3);
      }
      // 2. Pull full synth parameters for all 4 tracks
      for (let t = 0; t < 4; t++) await this.dumpTrack(t);
      // 3. Pull global BPM via ED_DUMP
      const dump = await this.sendSysEx(4, []);
      if (dump && dump.length >= 2 + 72 * 2 && this.onParamPush) {
        const bpm = SloopMidi.decV14(dump[2 + 71 * 2], dump[3 + 71 * 2]);
        if (bpm >= 40 && bpm <= 240) this.onParamPush(null, -2, bpm, false);
      }
      // 4. Pull live Canon Chords Spine (ED_CANON_TRK = 78, op 0)
      const ct = await this.sendSysEx(ED_CANON_TRK, [0]);
      if (ct && ct.length >= 86 && ct[0] === 0 && this.onCanonSync) {
        this.onCanonSync(ct.slice(1));
      } else {
        render();
      }
    }

    async checkFirmwareCompat() {
      const pill = $("fw-compat-pill");
      if (!pill) return;
      try {
        let latest = null;
        try {
          const r = await fetch(new URL("version.json", document.baseURI || window.location.href).href, { cache: "no-cache" });
          if (r.ok) latest = await r.json();
        } catch {}
        const minProto = Number(latest?.min_proto) || 5;

        // cmd 1 INFO: null-terminated version string, NENGINES, P_COUNT, G_COUNT, NSTEP, P_E0, NENGINES strings, [NTRK], [proto]
        const info = await this.sendSysEx(1, []);
        let devVer = "";
        let proto = 0;
        if (info && info.length >= 6) {
          const z = info.indexOf(0);
          if (z > 0) {
            devVer = String.fromCharCode(...info.slice(0, z));
            const nEng = info[z + 1] || 0;
            let p = z + 6;
            for (let i = 0; i < nEng && p < info.length; i++) {
              const nz = info.indexOf(0, p);
              if (nz < 0) { p = info.length; break; }
              p = nz + 1;
            }
            if (p + 1 < info.length) proto = info[p + 1];
          }
        }

        // cmd 96 CANON_GAP INFO: state, live, len (3x7b), crc (5x7b)
        const gap = await this.sendSysEx(96, []);
        const hasGap = Boolean(gap && gap.length >= 10);
        const gapState = hasGap ? gap[0] : -1;
        const gapLive = hasGap ? gap[1] : 0;
        const gapLen = hasGap ? (gap[2] | (gap[3] << 7) | (gap[4] << 14)) : 0;
        const gapCrc = hasGap
          ? ((gap[5] | (gap[6] << 7) | (gap[7] << 14) | (gap[8] << 21) | ((gap[9] & 15) * (2 ** 28))) >>> 0)
          : 0;

        const wantCrc = typeof latest?.gap_crc32 === "number" ? (latest.gap_crc32 >>> 0) : null;
        const wantLen = typeof latest?.gap_len === "number" ? latest.gap_len : null;
        const wantVer = latest?.version || "2.8.5-canon";

        let status = "ok";
        let text = "";
        let tip = `FM-1 ${devVer || "SLOOP"} (proto v${proto})`;
        if (proto && proto < minProto) {
          status = "upgrade";
          text = "UPGRADE FW →";
          tip = `FM-1 protocol v${proto} is older than companion requirement v${minProto}. Click to upgrade to ${wantVer}.`;
        } else if (wantCrc !== null && (!hasGap || !gapLive || gapState !== 1)) {
          status = "upgrade";
          text = "UPGRADE FW →";
          tip = `FM-1 (${devVer || "unknown"}) does not have an active Canon firmware gap. Click to install ${wantVer}.`;
        } else if (!hasGap && devVer && !/canon/i.test(devVer)) {
          status = "upgrade";
          text = "UPGRADE FW →";
          tip = `FM-1 (${devVer}) is not running Canon SLOOP. Click to install ${wantVer}.`;
        } else if (wantCrc !== null && (gapCrc !== wantCrc || (wantLen !== null && gapLen !== wantLen))) {
          status = "update";
          text = "FW UPDATE →";
          tip = `Connected FM-1 (${devVer || "canon"}, gap 0x${gapCrc.toString(16).padStart(8, "0")}) differs from latest ${wantVer} (0x${wantCrc.toString(16).padStart(8, "0")}). Click to update.`;
        } else if (latest?.version && devVer && devVer !== latest.version) {
          status = "update";
          text = "FW UPDATE →";
          tip = `Connected FM-1 ${devVer}; latest is ${latest.version}. Click to update.`;
        }

        pill.title = tip;
        if (status === "ok") {
          pill.classList.add("hidden");
          pill.textContent = "";
        } else {
          pill.textContent = text;
          pill.style.borderColor = status === "upgrade" ? "#b8332a" : "#c88d20";
          pill.style.color = status === "upgrade" ? "#b8332a" : "#9e6b00";
          pill.classList.remove("hidden");
        }
      } catch {}
    }

    updateStatus() {
      this.connected = Boolean(this.input || this.output);
      if (!this.connected) $("fw-compat-pill")?.classList.add("hidden");
      const name = (this.output?.name || this.input?.name || "MIDI").slice(0, 12).toUpperCase();
      this.onStatus(this.connected, this.connected ? name : "MIDI");
    }

    static encV14(v) {
      const u = Math.max(0, Math.min(16383, Math.round(v) + 8192));
      return [u & 0x7F, (u >> 7) & 0x7F];
    }

    static decV14(lo, hi) {
      return ((lo & 0x7F) | ((hi & 0x7F) << 7)) - 8192;
    }

    sendSysEx(cmd, args = []) {
      if (!this.output) return Promise.resolve(null);
      const frame = new Uint8Array([0xF0, 0x7D, 0x46, 0x4C, cmd & 0x7F, ...args.map((b) => b & 0x7F), 0xF7]);
      this.queue = this.queue.then(() => new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (this.pending && this.pending.cmd === cmd) this.pending = null;
          resolve(null);
        }, 160);
        this.pending = { cmd, resolve: (data) => { clearTimeout(timer); resolve(data); } };
        try { this.output.send(frame); } catch { clearTimeout(timer); this.pending = null; resolve(null); }
      }));
      return this.queue;
    }

    sendTrackParam(trk, id, val) {
      if (!this.output) return;
      const [lo, hi] = SloopMidi.encV14(val);
      this.sendSysEx(31, [trk & 3, id & 0x7F, lo, hi]);
    }

    sendGlobalParam(id, val) {
      if (!this.output) return;
      const [lo, hi] = SloopMidi.encV14(val);
      this.sendSysEx(3, [1, id & 0x7F, lo, hi]); // ED_SET scope=1 (global)
    }

    sendCanonSpine(st) {
      if (!this.output) return;
      const args = [
        1, // op 1 = SET FULL
        st.focus & 15,
        mod12(st.keyRoot),
        st.scale & 0x7F,
        Math.max(0, Math.min(16, st.loopBars || 0)),
        st.rate & 3,
      ];
      for (let i = 0; i < 16; i++) {
        const b = st.bars[i] || { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, pat: 0 };
        const r = b.root < 12 ? b.root : (b.root === CT_HOLD ? 12 : 13);
        args.push(r, b.quality & 0x7F, b.ext & 0x7F, b.inv & 3, b.pat & 7);
      }
      return this.sendSysEx(ED_CANON_TRK, args).catch(() => null);
    }

    sendNotes(notes, on, vel = 96, ch = 0) {
      if (!this.output) return;
      const st = (on ? 0x90 : 0x80) | (ch & 0x0F);
      for (const n of notes) {
        try { this.output.send([st, n & 0x7F, on ? vel : 0]); } catch {}
      }
    }

    handleMessage(data) {
      if (!data || !data.length) return;
      if (data[0] === 0xF0 && data.length >= 6 && data[1] === 0x7D && data[2] === 0x46 && data[3] === 0x4C) {
        const cmd = data[4];
        const payload = data.slice(5, data.length - 1);
        if (this.pending && this.pending.cmd === cmd) {
          const cb = this.pending.resolve;
          this.pending = null;
          cb(payload);
          return;
        }
        if (cmd === 23 && payload.length >= 4) { // ED_CHANGED push
          const scope = payload[0], id = payload[1], val = SloopMidi.decV14(payload[2], payload[3]);
          if (scope === 0 && this.onParamPush) this.onParamPush(null, id, val, true);
          else if (scope === 1 && id === G_BPM && this.onParamPush) this.onParamPush(null, -2, val, true);
        } else if (cmd === 24 && payload.length >= 3) { // ED_RELOAD push (engine, preset, or track changed on FM-1)
          const eng = payload[0], sel = payload[2] & 3;
          if (this.onTrackSelect) this.onTrackSelect(sel);
          if (this.onParamPush) this.onParamPush(sel, -1, eng, false);
          this.dumpTrack(sel).then(() => render());
        } else if (cmd === 32 && payload.length >= 4) { // ED_TRACK_CHANGED push
          const trk = payload[0], id = payload[1], val = SloopMidi.decV14(payload[2], payload[3]);
          if (this.onParamPush) this.onParamPush(trk, id, val, true);
        } else if (cmd === ED_CANON_TRK && payload.length >= 86 && payload[0] === 0) { // Live Canon Chords push from FM-1
          if (this.onCanonSync) this.onCanonSync(payload.slice(1));
        }
        return;
      }
      const type = data[0] & 0xF0;
      const ch = (data[0] & 0x0F) + 1;
      if (this.channel && ch !== this.channel) return;
      if (type === 0x90 && data[2] > 0) this.onNote(data[1], true, data[2]);
      else if (type === 0x80 || (type === 0x90 && data[2] === 0)) this.onNote(data[1], false, 0);
    }
  }

  /* ---- Application State ---- */
  const DRUM_LANES = [
    { id: "k", name: "KICK",   short: "K", gm: 36, xmlStep: "F", xmlOct: 4 },
    { id: "s", name: "SNARE",  short: "S", gm: 38, xmlStep: "C", xmlOct: 5 },
    { id: "h", name: "CL HAT", short: "H", gm: 42, xmlStep: "G", xmlOct: 5 },
    { id: "o", name: "OP HAT", short: "O", gm: 46, xmlStep: "A", xmlOct: 5 },
    { id: "p", name: "PERC",   short: "P", gm: 39, xmlStep: "E", xmlOct: 5 },
  ];

  function makeEmptyDrumLanes() {
    return {
      k: Array(16).fill(0),
      s: Array(16).fill(0),
      h: Array(16).fill(0),
      o: Array(16).fill(0),
      p: Array(16).fill(0),
    };
  }

  function cloneBarNotes(bn) {
    const out = {};
    if (!bn || typeof bn !== "object") return out;
    for (const [k, arr] of Object.entries(bn)) {
      if (!Array.isArray(arr) || arr.length !== 16) continue;
      out[k] = arr.map((ev) => (ev && typeof ev.m === "number" ? { m: Math.max(0, Math.min(127, Math.round(ev.m))), d: Math.max(1, Math.min(16, Math.round(ev.d || 2))) } : null));
    }
    return out;
  }

  function makeTrackState(i) {
    return {
      engine: i === 0 ? 6 : i === 1 ? 12 : i === 2 ? 2 : 0, // T1: LOFI/Felt, T2: TRIO bass, T3: FM6 lead, T4: Drums
      p1: i === 1 ? 42 : 59, p2: i === 1 ? 28 : 12,
      flt: i === 1 ? 56 : i === 2 ? 96 : 88, res: i === 1 ? 18 : 26,
      atk: i === 1 ? 2 : 4, dec: i === 1 ? 44 : 52, sus: i === 1 ? 74 : 88, rel: i === 1 ? 28 : 64,
      atkCurve: 0, decCurve: -0.4, relCurve: -0.5,
      lfoDepth: 0, lfoRate: 29, lfoDest: 0, lfoWave: 1,
      fx1: i === 2 ? 42 : i === 0 ? 22 : 6, fx2: i === 0 ? 38 : i === 2 ? 44 : i === 3 ? 16 : 8,
      pan: i === 2 ? 14 : 0, level: i === 1 ? 86 : i === 2 ? 70 : i === 3 ? 88 : 96,
      mute: 0,
      voice: 0, quant: 1, glide: 0, swing: 0,
      chordMode: i === 0 ? 6 : 0, // Track 1 defaults to CANON
      strum: 18, vlead: 1,
      steps: Array.from({ length: 16 }, () => 0),
      ...(i === 1 || i === 2 ? { barNotes: {} } : {}),
      ...(i === 3 ? { lanes: makeEmptyDrumLanes() } : {}),
    };
  }

  function syncDrumStepsUnion(t3) {
    if (!t3 || !t3.lanes) return;
    for (let st = 0; st < 16; st++) {
      t3.steps[st] = (t3.lanes.k[st] || t3.lanes.s[st] || t3.lanes.h[st] || t3.lanes.o[st] || t3.lanes.p[st]) ? 1 : 0;
    }
  }

  function applyGrooveToTracks(grooveId) {
    const grv = (typeof StudioAudio !== "undefined" && StudioAudio.GROOVES[grooveId]) || null;
    if (!grv) return;
    if (state.tracks[1]) state.tracks[1].steps = grv.bass.map((v) => (v > 0 ? 1 : 0));
    if (state.tracks[2]) state.tracks[2].steps = grv.arp.map((v) => (v > 0 ? 1 : 0));
    if (state.tracks[3]) {
      state.tracks[3].lanes = {
        k: [...grv.k], s: [...grv.s], h: [...grv.h], o: [...grv.o], p: [...grv.p],
      };
      syncDrumStepsUnion(state.tracks[3]);
    }
  }

  const state = {
    view: "chord", // "chord" | "synth" | "score" | "midi"
    track: 0,
    keyRoot: 0,
    scale: 1, // MAJ
    useSharps: false,
    transposeFollow: true,
    focus: 0,
    multiMode: false,
    selectedBars: new Set([0]),
    selectedRollNotes: new Set(), // "bar:midi" keys for multi-note piano roll edits
    loopBars: 8, // explicit 1..16 bar spine length
    scorePerSys: 4, // 4 or 8 bars per engraved system
    rate: 1,     // 0=1/2 BAR, 1=1 BAR, 2=2 BAR
    rhythmOpen: false,
    playmode: false,
    playLens: "quiet", // "quiet" | "score" | "midi"
    sugMode: "suggest", // "suggest" | "browse" | "vary"
    selectedDial: "d0",
    bpm: 92,
    groove: "neosoul",
    swing: 24,
    vibe: "jazz",
    keysOpen: false,
    keysMode: "pads", // "pads" | "canon" | "top"
    keysOct: 0, // -1..+1 octave shift for Track 2/3 Lead & Bass Play Keys
    recStep: 0, // 0..15 step-record cursor when stopped on Track 2/3
    playHistory: [],
    playing: false,
    playBar: -1,
    playBeat: 0,
    playStep16: -1,
    recArmed: false,
    tracks: [0, 1, 2, 3].map(makeTrackState),
    bars: Array.from({ length: 16 }, () => ({ root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 })),
  };

  function pcName(pc) {
    const arr = state.useSharps ? PC_SHARP : PC_FLAT;
    return arr[mod12(pc)];
  }

  function targetBarIndices() {
    if (state.selectedBars.size === 0) state.selectedBars.add(state.focus);
    return Array.from(state.selectedBars).sort((a, b) => a - b);
  }

  function selectBar(idx, ev = null) {
    const isShift = Boolean(ev?.shiftKey);
    const isToggle = Boolean(ev?.metaKey || ev?.ctrlKey || state.multiMode);
    if (isShift) {
      const lo = Math.min(state.focus, idx);
      const hi = Math.max(state.focus, idx);
      for (let i = lo; i <= hi; i++) state.selectedBars.add(i);
      state.focus = idx;
    } else if (isToggle) {
      if (state.selectedBars.has(idx) && state.selectedBars.size > 1) {
        state.selectedBars.delete(idx);
        if (state.focus === idx) state.focus = Array.from(state.selectedBars)[0];
      } else {
        state.selectedBars.add(idx);
        state.focus = idx;
      }
    } else {
      state.selectedBars.clear();
      state.selectedBars.add(idx);
      state.focus = idx;
    }
  }

  function loadProgressionPreset(key) {
    const p = PROG_PRESETS[key] || PROG_PRESETS.jazz;
    state.vibe = PROG_PRESETS[key] ? key : "jazz";
    state.keyRoot = p.key;
    state.scale = p.scale;
    if (typeof p.bpm === "number") {
      state.bpm = p.bpm;
      const bpmEl = document.getElementById("inp-bpm");
      if (bpmEl) bpmEl.value = String(state.bpm);
      try { if (typeof synth !== "undefined") synth.setTempo(state.bpm); } catch {}
    }
    if (typeof p.groove === "string") {
      state.groove = p.groove;
      applyGrooveToTracks(p.groove);
    }
    if (typeof p.swing === "number") state.swing = p.swing;
    state.bars = Array.from({ length: 16 }, (_, i) => {
      const src = p.bars[i];
      return src ? { oct: 0, customNotes: null, ...src } : { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, customNotes: null, pat: 0 };
    });
    state.loopBars = Math.max(1, Math.min(16, p.bars.length));
    if (state.tracks[1]) state.tracks[1].barNotes = {};
    if (state.tracks[2]) state.tracks[2].barNotes = {};
    state.focus = 0;
    state.recStep = 0;
    state.selectedBars = new Set([0]);
    state.selectedRollNotes.clear();
  }
  loadProgressionPreset("jazz");

  function effectiveBar(b) {
    if (b < 0 || b >= 16 || state.bars[b].root === CT_NO_CHORD) return null;
    if (state.bars[b].root < 12) return state.bars[b];
    if (state.bars[b].root === CT_HOLD) {
      for (let i = b - 1; i >= 0; i--) {
        if (state.bars[i].root < 12) return state.bars[i];
        if (state.bars[i].root === CT_NO_CHORD) return null;
      }
    }
    return null;
  }

  function loopLen() {
    if (state.loopBars > 0 && state.loopBars <= 16) return state.loopBars;
    let last = 3;
    for (let b = 0; b < 16; b++) {
      if (state.bars[b].root !== CT_NO_CHORD && b > last) last = b;
    }
    return Math.min(16, (Math.floor(last / 4) + 1) * 4);
  }

  /* ---- DOM References & Renderers ---- */
  const $ = (id) => document.getElementById(id);
  function setHtmlIfChanged(el, html) {
    if (!el) return;
    if (el._lastHtml === html) return;
    if (el.innerHTML === html) { el._lastHtml = html; return; }
    el.innerHTML = html;
    el._lastHtml = html;
  }
  const synth = new PreviewSynth();
  const activeMidiNotes = new Set();
  let playTimer = null;
  let suppressFm1CanonPush = false;
  let lastPushedCanonSig = "";
  let canonPushTimer = null;

  function canonSpineSig() {
    return `${state.focus}|${state.keyRoot}|${state.scale}|${state.loopBars}|${state.rate}|` +
      state.bars.map((b) => `${b.root},${b.quality},${b.ext},${b.inv},${b.pat}`).join(";");
  }

  function scheduleCanonSync() {
    if (suppressFm1CanonPush || !midi.connected || !midi.output) return;
    const sig = canonSpineSig();
    if (sig === lastPushedCanonSig) return;
    lastPushedCanonSig = sig;
    if (canonPushTimer) clearTimeout(canonPushTimer);
    canonPushTimer = setTimeout(() => {
      canonPushTimer = null;
      if (midi.connected && midi.output) midi.sendCanonSpine(state);
    }, 28);
  }

  const midi = new SloopMidi(
    (connected, label) => {
      const btn = $("btn-midi");
      const txt = $("midi-status");
      if (txt) txt.textContent = label;
      btn?.classList.toggle("on", connected);
      $("hw-sync-group")?.classList.toggle("hw-hidden", !connected);
      const isFm1 = connected && /felucca|fm-1|sloop/i.test(label);
      if (isFm1 && synth.voice !== "fm1") {
        synth.voice = "fm1";
        if ($("voice-mode-lbl")) $("voice-mode-lbl").textContent = "FM-1";
      } else if (!connected && synth.voice === "fm1") {
        synth.voice = "felt";
        if ($("voice-mode-lbl")) $("voice-mode-lbl").textContent = "FELT";
      }
    },
    (note, isOn) => {
      if (isOn) {
        if (state.track === 1 || state.track === 2) {
          triggerTrackNote(state.track, note);
          return;
        }
        if (state.track === 3) {
          const gmMap = { 35: "k", 36: "k", 38: "s", 40: "s", 42: "h", 44: "h", 46: "o", 37: "p", 39: "p" };
          const lane = gmMap[note] || "k";
          const grv = StudioAudio?.GROOVES?.[state.groove] || StudioAudio?.GROOVES?.lofi;
          synth.playDrum(lane, 0.9, state.tracks[3], null, grv?.kit || "lofi");
          return;
        }
        activeMidiNotes.add(note);
        // If user is in CANON or CANON TOP mode and presses a single note on any MIDI keyboard, harmonize live!
        if (activeMidiNotes.size === 1 && (state.keysMode === "canon" || state.keysMode === "top")) {
          triggerPlaySurfaceNote(note, state.keysMode === "top");
          return;
        }
        const det = detectChordFromNotes(Array.from(activeMidiNotes));
        if (det) {
          synth.playChord(Array.from(activeMidiNotes), state.tracks[0], 0.75);
          if (state.recArmed) {
            recordPlayedChord(det, Array.from(activeMidiNotes));
          } else {
            renderHeaderChord(det);
            renderPitchStrip(det);
          }
        }
      } else {
        activeMidiNotes.delete(note);
      }
    },
    (trk, id, val, doRender = true) => {
      if (id === -2) {
        state.bpm = Math.max(40, Math.min(240, val));
        if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
        if (doRender) render();
        return;
      }
      const t = state.tracks[trk ?? state.track];
      if (!t) return;
      if (id === -1) t.engine = Math.max(0, Math.min(ENGINES.length - 1, val));
      else if (id === P.LEVEL) t.level = Math.max(0, Math.min(127, val));
      else if (id === P.PAN) t.pan = Math.max(-64, Math.min(63, val));
      else if (id === P.DLY) t.fx1 = Math.max(0, Math.min(127, val));
      else if (id === P.REV) t.fx2 = Math.max(0, Math.min(127, val));
      else if (id === P.ATK) t.atk = Math.max(0, Math.min(127, val));
      else if (id === P.DEC) t.dec = Math.max(0, Math.min(127, val));
      else if (id === P.SUS) t.sus = Math.max(0, Math.min(127, val));
      else if (id === P.REL) t.rel = Math.max(0, Math.min(127, val));
      else if (id === P.ED_FLT) t.flt = Math.max(0, Math.min(127, val));
      else if (id === P.ED_PIT) t.p2 = Math.max(0, Math.min(127, val));
      else if (id === P.ED_SHP) t.p1 = Math.max(0, Math.min(127, val));
      else if (id === P.DIST) t.res = Math.max(0, Math.min(127, val));
      else if (id === P.GLIDE) t.glide = Math.max(0, Math.min(127, val));
      else if (id === P.LRATE) t.lfoRate = Math.max(0, Math.min(127, val));
      else if (id === P.LWAVE) t.lfoWave = Math.max(0, Math.min(LFO_WAVES.length - 1, val));
      else if (id === P.LD_FLT) t.lfoDepth = Math.max(0, Math.min(127, val));
      else if (id === P.VOICE) t.voice = Math.max(0, Math.min(3, val));
      else if (id === P.QUANT) t.quant = Math.max(0, Math.min(2, val));
      else if (id === P.ROOT) state.keyRoot = mod12(val);
      else if (id === P.SCALE) state.scale = Math.max(0, Math.min(SCALES.length - 1, val));
      else if (id === P.CHORD) t.chordMode = Math.max(0, Math.min(7, val));
      else if (id === P.STRUM) t.strum = Math.max(-64, Math.min(63, val));
      else if (id === P.VLEAD) t.vlead = val ? 1 : 0;
      if (doRender) render();
    },
    (buf) => {
      if (!buf || buf.length < 85) return;
      suppressFm1CanonPush = true;
      state.focus = buf[0] & 15;
      state.selectedBars = new Set([state.focus]);
      state.keyRoot = mod12(buf[1]);
      state.scale = Math.max(0, Math.min(SCALES.length - 1, buf[2]));
      state.loopBars = buf[3] <= 16 ? buf[3] : 0;
      state.rate = buf[4] % 3;
      for (let i = 0; i < 16; i++) {
        const off = 5 + i * 5;
        const r = buf[off] < 12 ? buf[off] : (buf[off] === 12 ? CT_HOLD : CT_NO_CHORD);
        const q = Math.min(CT_QUAL.length - 1, buf[off + 1]);
        const ex = Math.min(CT_EXT.length - 1, buf[off + 2]);
        const inv = buf[off + 3] & 3;
        const pat = Math.min(CT_PAT.length - 1, buf[off + 4]);
        const prev = state.bars[i];
        const sameChord = prev && prev.root === r && prev.quality === q && prev.ext === ex && prev.inv === inv;
        state.bars[i] = { root: r, quality: q, ext: ex, inv, oct: sameChord ? (prev.oct || 0) : 0, pat, customNotes: null };
      }
      lastPushedCanonSig = canonSpineSig();
      render();
      suppressFm1CanonPush = false;
    },
    (selTrk) => {
      state.track = selTrk & 3;
    }
  );

  function polarPt(cx, cy, r, deg) {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  }

  function arcPath(cx, cy, r, startDeg, endDeg) {
    if (Math.abs(endDeg - startDeg) < 0.5) return "";
    const a0 = Math.min(startDeg, endDeg);
    const a1 = Math.max(startDeg, endDeg);
    const [x0, y0] = polarPt(cx, cy, r, a0);
    const [x1, y1] = polarPt(cx, cy, r, a1);
    const large = a1 - a0 > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  function setDialAngle(wrapEl, norm01, bipolar = false) {
    const svg = wrapEl?.querySelector(".dial-svg");
    if (!svg) return;
    const clamped = Math.max(0, Math.min(1, norm01));
    const deg = -135 + clamped * 270;

    // Lazily inject precision 270° track arc, active value arc & end-stop ticks once per dial SVG
    if (!svg.dataset.enhanced) {
      svg.dataset.enhanced = "1";
      const ns = "http://www.w3.org/2000/svg";
      const track = document.createElementNS(ns, "path");
      track.setAttribute("class", "dial-track");
      track.setAttribute("d", arcPath(24, 24, 18.5, -135, 135));
      const arc = document.createElementNS(ns, "path");
      arc.setAttribute("class", "dial-arc");
      svg.insertBefore(arc, svg.firstChild);
      svg.insertBefore(track, arc);
      for (const td of [-135, 0, 135]) {
        const [x1, y1] = polarPt(24, 24, 20.5, td);
        const [x2, y2] = polarPt(24, 24, 22.8, td);
        const tick = document.createElementNS(ns, "line");
        tick.setAttribute("class", "dial-tick");
        if (td === 0) tick.dataset.centerTick = "1";
        tick.setAttribute("x1", x1.toFixed(2)); tick.setAttribute("y1", y1.toFixed(2));
        tick.setAttribute("x2", x2.toFixed(2)); tick.setAttribute("y2", y2.toFixed(2));
        svg.insertBefore(tick, track);
      }
    }

    const arc = svg.querySelector(".dial-arc");
    const cTick = svg.querySelector("[data-center-tick]");
    if (cTick) cTick.style.opacity = bipolar ? "0.95" : "0.28";
    if (arc) {
      const d = bipolar ? arcPath(24, 24, 18.5, 0, deg) : arcPath(24, 24, 18.5, -135, deg);
      arc.setAttribute("d", d);
    }

    const needle = svg.querySelector(".dial-needle");
    if (needle) needle.setAttribute("transform", `rotate(${deg.toFixed(1)} 24 24)`);
    svg.querySelectorAll(".dial-plus").forEach((el) => {
      el.setAttribute("transform", `rotate(${(deg * 0.5).toFixed(1)} 24 24)`);
    });
  }

  function renderHeaderChord(bar) {
    const titleEl = $("hdr-title");
    const engEl = $("hdr-engine");
    const romanEl = $("hdr-roman");
    if (state.view !== "synth") {
      titleEl.textContent = formatBarName(bar);
      titleEl.classList.remove("hidden");
      engEl?.classList.add("hidden");
      const rn = formatRoman(bar, state.keyRoot);
      const q = bar && bar.root < 12 ? CT_QUAL[bar.quality] : null;
      romanEl.textContent = rn || (bar?.root === CT_HOLD ? "HOLD" : "REST");
      romanEl.className = `hdr-roman${q ? ` f-${q.fam}` : ""}`;
      romanEl.classList.remove("hidden");
    } else {
      const t = state.tracks[state.track];
      titleEl.classList.add("hidden");
      if (engEl) {
        engEl.value = String(t.engine);
        engEl.classList.remove("hidden");
      }
      romanEl.classList.add("hidden");
    }
  }

  function renderPitchStrip(bar) {
    const strip = $("pc-strip");
    if (!strip) return;
    const sm = scaleMaskOf(state.keyRoot, state.scale);
    const activeMap = new Map();
    if (bar && bar.root < 12) {
      const { notes } = ctVoice(bar);
      for (const n of notes) {
        const pc = n % 12;
        activeMap.set(pc, IV_FAM[mod12(pc - bar.root)]);
      }
    }
    strip.innerHTML = Array.from({ length: 12 }, (_, pc) => {
      const name = pcName(pc);
      const inSc = ((sm >> pc) & 1) ? " in-scale" : "";
      const fam = activeMap.get(pc);
      const onCls = fam ? ` on-${fam}` : "";
      const rootCls = bar && bar.root === pc ? " on-root" : "";
      return `<button class="pc-key${inSc}${onCls}${rootCls}" type="button" data-pc="${pc}" title="Set bar root to ${name}"><i></i><span>${name}</span></button>`;
    }).join("");
  }

  function renderSuggestions() {
    const grid = $("sug-grid");
    const meta = $("sug-meta");
    if (!grid) return;
    const bar = state.bars[state.focus];
    let items = [];
    const selN = state.selectedBars.size;
    const scopeTxt = selN > 1 ? `${selN} BARS` : `BAR ${state.focus + 1}`;
    const eff = effectiveBar(state.focus);
    const voicedStr = eff ? ctVoice(eff).notes.map((n) => spellMidi(n).name).join(" ") : "REST";
    if (state.sugMode === "suggest") {
      items = buildSuggestions(state.bars, state.focus, state.keyRoot, state.scale);
      if (meta) meta.textContent = `${scopeTxt} · ${voicedStr} · ${items.length} CHORDS`;
    } else if (state.sugMode === "browse") {
      items = buildBrowse(state.keyRoot, state.scale);
      if (meta) meta.textContent = `${scopeTxt} · ${voicedStr} · ${items.length} IN-KEY`;
    } else {
      items = buildVariations(bar, state.keyRoot, state.scale);
      if (meta) meta.textContent = `${scopeTxt} · ${voicedStr} · ${items.length} VARY`;
    }
    const renderCard = (c, idx) => {
      const tmp = { root: c.root, quality: c.quality, ext: c.ext || 0, inv: 0, oct: 0, pat: 0 };
      const label = formatBarName(tmp);
      const rn = formatRoman(tmp, state.keyRoot);
      const sel = bar.root === c.root && bar.quality === c.quality && bar.ext === (c.ext || 0) ? " selected" : "";
      return `<button class="sug-pill${sel}" type="button" data-sug-idx="${idx}">` +
        `<span class="sug-ch">${label}</span>` +
        `<span class="sug-rn">${rn}</span>` +
        `</button>`;
    };

    let nextHtml = "";
    if (state.sugMode === "suggest") {
      const lanes = [
        ["safe", "SAFE"],
        ["color", "COLOR"],
        ["bold", "BOLD"],
      ];
      nextHtml = lanes.map(([tier, lbl]) => {
        const cards = items
          .map((c, idx) => (c.tier === tier ? renderCard(c, idx) : ""))
          .filter(Boolean)
          .join("");
        if (!cards) return "";
        return `<div class="sug-lane"><div class="sug-lane-lbl t-${tier}">${lbl}</div><div class="sug-lane-cards">${cards}</div></div>`;
      }).join("");
    } else {
      nextHtml = `<div class="sug-flat-cards">${items.map((c, idx) => renderCard(c, idx)).join("")}</div>`;
    }
    setHtmlIfChanged(grid, nextHtml);
    grid._items = items;
  }

  function renderEnvelope() {
    const t = state.tracks[state.track];
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const ax = 16 + (t.atk / 127) * 90;
    const dx = ax + 24 + (t.dec / 127) * 95;
    const sy = 126 - (t.sus / 127) * 102;
    const sx = dx + 28;
    const rx = Math.min(344, dx + 26 + (t.rel / 127) * 110);

    const atkC = clamp(Number(t.atkCurve) || 0, -1, 1);
    const decC = clamp(Number(t.decCurve) || 0, -1, 1);
    const relC = clamp(Number(t.relCurve) || 0, -1, 1);

    const mxA = (16 + ax) / 2;
    const cyA = clamp(75 - atkC * 51, 10, 140);
    const mxD = (ax + dx) / 2;
    const cyD = clamp((24 + sy) / 2 - decC * Math.max(18, Math.abs(sy - 24)) * 0.85, 10, 140);
    const mxR = (sx + rx) / 2;
    const cyR = clamp((sy + 126) / 2 - relC * Math.max(18, Math.abs(126 - sy)) * 0.85, 10, 140);

    const d = `M 16 126 Q ${mxA.toFixed(1)} ${cyA.toFixed(1)} ${ax.toFixed(1)} 24 ` +
      `Q ${mxD.toFixed(1)} ${cyD.toFixed(1)} ${dx.toFixed(1)} ${sy.toFixed(1)} ` +
      `L ${sx.toFixed(1)} ${sy.toFixed(1)} ` +
      `Q ${mxR.toFixed(1)} ${cyR.toFixed(1)} ${rx.toFixed(1)} 126`;
    $("env-path")?.setAttribute("d", d);
    $("env-fill")?.setAttribute("d", `${d} Z`);
    $("env-guide")?.setAttribute("x1", dx.toFixed(1));
    $("env-guide")?.setAttribute("x2", dx.toFixed(1));
    $("env-guide")?.setAttribute("y1", sy.toFixed(1));

    const moveNode = (id, x, y) => {
      const g = $(id);
      if (!g) return;
      g.querySelector("circle").setAttribute("cx", x);
      g.querySelector("circle").setAttribute("cy", y);
      const lines = g.querySelectorAll("line");
      lines[0].setAttribute("x1", x - 4.5); lines[0].setAttribute("x2", x + 4.5);
      lines[0].setAttribute("y1", y);       lines[0].setAttribute("y2", y);
      lines[1].setAttribute("x1", x);       lines[1].setAttribute("x2", x);
      lines[1].setAttribute("y1", y - 4.5); lines[1].setAttribute("y2", y + 4.5);
    };
    const moveCurve = (id, x, y) => {
      const c = $(id)?.querySelector("circle");
      if (!c) return;
      c.setAttribute("cx", x.toFixed(1));
      c.setAttribute("cy", y.toFixed(1));
    };
    moveNode("env-n0", ax, 24);
    moveNode("env-n1", dx, sy);
    moveNode("env-n2", rx, 126);
    moveCurve("env-c0", mxA, 0.25 * 126 + 0.5 * cyA + 0.25 * 24);
    moveCurve("env-c1", mxD, 0.25 * 24 + 0.5 * cyD + 0.25 * sy);
    moveCurve("env-c2", mxR, 0.25 * sy + 0.5 * cyR + 0.25 * 126);

    $("val-atk").textContent = t.atk;
    $("val-dec").textContent = t.dec;
    $("val-sus").textContent = t.sus;
    $("val-rel").textContent = t.rel;
  }

  function renderRhythmStrip() {
    const strip = $("rhythm-strip");
    if (!strip) return;
    const curPat = state.bars[state.focus].pat;
    const len = loopLen();
    const isScore = state.view === "score";
    const mkBars = (p) => {
      let s = "";
      for (let bt = 0; bt < 4; bt++) {
        const cls = ((p.hit >> bt) & 1) ? "hit" : (((p.tie >> bt) & 1) ? "tie" : "");
        s += `<i class="${cls}"></i>`;
      }
      return s;
    };

    // Mount persistent dock + tray layers once so CSS clip-path & height transitions animate smoothly
    let dockLayer = strip.querySelector(".rhy-dock-layer");
    let trayLayer = strip.querySelector(".rhy-tray");
    if (!dockLayer || !trayLayer) {
      strip.innerHTML = `<div class="rhy-dock-layer"></div><div class="rhy-tray"></div>`;
      dockLayer = strip.querySelector(".rhy-dock-layer");
      trayLayer = strip.querySelector(".rhy-tray");
    }

    const colIdx = Math.max(0, Math.min(len - 1, state.focus));
    const leftPct = isScore ? 42 : (colIdx / len) * 100;
    const rightPct = isScore ? 42 : ((len - 1 - colIdx) / len) * 100;
    strip.style.setProperty("--rhy-l", `${leftPct.toFixed(2)}%`);
    strip.style.setProperty("--rhy-r", `${rightPct.toFixed(2)}%`);
    strip.classList.toggle("score-dock", isScore);
    strip.classList.toggle("expanded", state.rhythmOpen);

    // Horizontal expand/collapse chevrons: › expands outward, ‹ collapses back into the bar
    const chevRight = `<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.25 2.5 7.75 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const chevLeft  = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.75 2.5 4.25 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    const p = CT_PAT[curPat] || CT_PAT[0];
    const selN = state.selectedBars.size;
    const scopePre = isScore
      ? `<span class="rhy-name" style="opacity:0.75">${selN > 1 ? `${selN} BARS` : `BAR ${state.focus + 1}`} ·</span>`
      : (selN > 1 ? `<span class="rhy-name" style="opacity:0.75">×${selN}</span>` : "");

    if (isScore) {
      if (dockLayer.style.gridTemplateColumns) dockLayer.style.gridTemplateColumns = "";
      setHtmlIfChanged(dockLayer, `<button class="rhy-dock-btn" type="button" data-rhy-toggle title="Expand rhythm picker (or press R to cycle)">` +
        `${scopePre}<span class="rhy-bars">${mkBars(p)}</span><span class="rhy-name">${p.name}</span><span class="rhy-chev">${chevRight}</span>` +
        `</button>`);
    } else {
      const nextCols = `repeat(${len}, minmax(0, 1fr))`;
      if (dockLayer.style.gridTemplateColumns !== nextCols) dockLayer.style.gridTemplateColumns = nextCols;
      setHtmlIfChanged(dockLayer, `<button class="rhy-dock-btn" type="button" data-rhy-toggle style="grid-column:${colIdx + 1}" title="Expand rhythm picker for Bar ${state.focus + 1} (or press R to cycle)">` +
        `<span class="rhy-bars">${mkBars(p)}</span><span class="rhy-name">${p.name}</span>${scopePre}<span class="rhy-chev">${chevRight}</span>` +
        `</button>`);
    }

    setHtmlIfChanged(trayLayer, CT_PAT.map((pat, idx) => {
      const act = idx === curPat ? " active" : "";
      return `<button class="rhy-btn${act}" type="button" data-pat="${idx}" title="Set rhythm to ${pat.name}">` +
        `<span class="rhy-bars">${mkBars(pat)}</span>` +
        `<span class="rhy-name">${pat.name}</span>` +
        `</button>`;
    }).join("") +
      `<button class="rhy-close-btn" type="button" data-rhy-toggle title="Collapse rhythm picker (Esc)" aria-label="Collapse rhythm picker">${chevLeft}</button>`);
  }

  function renderRhythmIcon() {
    const svg = $("svg-b3");
    if (!svg) return;
    const w = state.tracks[state.track].lfoWave;
    const paths = [
      "M2,12 Q11,2 20,12 T38,12",
      "M2,20 L14,4 L26,20 L38,4",
      "M2,20 L20,4 L20,20 L38,4",
      "M2,20 L2,4 L20,4 L20,20 L38,20 L38,4",
      "M2,14 L10,14 L10,6 L20,6 L20,18 L30,18 L30,9 L38,9",
    ];
    svg.innerHTML = `<path d="${paths[w] || paths[0]}"></path>`;
  }

  /* ---- Lossless Conversions: Canonical Timeline, Score SVG, DAW Piano Roll, .mid, .musicxml, .abc, .json ---- */
  const PPQN = 480;
  // Key signature fifths for major (positive = sharps, negative = flats)
  const MAJ_FIFTHS = [0, -5, 2, -3, 4, -1, -6, 1, -4, 3, -2, 5];
  const NOTE_STEP_FLAT  = [
    { step: "C", alter: 0 }, { step: "D", alter: -1 }, { step: "D", alter: 0 }, { step: "E", alter: -1 },
    { step: "E", alter: 0 }, { step: "F", alter: 0 },  { step: "G", alter: -1 }, { step: "G", alter: 0 },
    { step: "A", alter: -1 }, { step: "A", alter: 0 }, { step: "B", alter: -1 }, { step: "B", alter: 0 },
  ];
  const NOTE_STEP_SHARP = [
    { step: "C", alter: 0 }, { step: "C", alter: 1 }, { step: "D", alter: 0 }, { step: "D", alter: 1 },
    { step: "E", alter: 0 }, { step: "F", alter: 0 }, { step: "F", alter: 1 }, { step: "G", alter: 0 },
    { step: "G", alter: 1 }, { step: "A", alter: 0 }, { step: "A", alter: 1 }, { step: "B", alter: 0 },
  ];
  const STEP_IDX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

  function keyFifths() {
    const minor = isMinorKey(state.scale);
    const relMaj = minor ? mod12(state.keyRoot + 3) : state.keyRoot;
    return MAJ_FIFTHS[relMaj] || 0;
  }

  function spellMidi(midi) {
    const pc = mod12(midi);
    const oct = Math.floor(midi / 12) - 1;
    const info = state.useSharps ? NOTE_STEP_SHARP[pc] : NOTE_STEP_FLAT[pc];
    const diatonic = oct * 7 + STEP_IDX[info.step];
    const acc = info.alter === -1 ? "♭" : info.alter === 1 ? "♯" : "";
    return { step: info.step, alter: info.alter, oct, diatonic, name: `${info.step}${acc}${oct}` };
  }

  /* Voice leading (matches canon-theory voiceleading.rs + firmware): pins the chord's bass note
     at the bottom so root/slash-bass identity is never broken, and chooses the closest upper-voice
     inversion/octave to prevNotes (skipped if bar has manual customNotes). */
  function voiceLedNotes(bar, prevNotes) {
    const base = ctVoice(bar);
    if (base.notes.length <= 1) return base;
    if (!state.tracks[0].vlead || !prevNotes || !prevNotes.length || (Array.isArray(bar.customNotes) && bar.customNotes.length)) {
      return base;
    }
    const bass = base.notes[0];
    const upper = base.notes.slice(1);
    const prevUpper = prevNotes.length > 1 ? prevNotes.slice(1) : prevNotes;
    const prevMean = prevUpper.reduce((a, b) => a + b, 0) / prevUpper.length;
    const homeCenter = bass + 12;
    let bestUpper = upper;
    let bestCost = Infinity;

    // Test upper-voice inversions (rotating lowest upper tone up an octave) + octave shifts (-1, 0, +1)
    for (let octShift = -1; octShift <= 1; octShift++) {
      let cur = upper.map((n) => n + octShift * 12);
      for (let inv = 0; inv < upper.length; inv++) {
        const cand = [...cur].sort((a, b) => a - b);
        if (cand[0] > bass && cand[cand.length - 1] <= 84) {
          const mean = cand.reduce((a, b) => a + b, 0) / cand.length;
          // Nearest-neighbor motion from previous upper voices + soft gravity toward home register
          let cost = Math.abs(mean - prevMean) * 1.5;
          for (const cn of cand) {
            let dMin = 99;
            for (const pn of prevUpper) dMin = Math.min(dMin, Math.abs(cn - pn));
            const g = Math.max(0, Math.abs(cn - homeCenter) - 7);
            cost += dMin + g * g * 0.1;
          }
          if (cost < bestCost) {
            bestCost = cost;
            bestUpper = cand;
          }
        }
        // Rotate lowest upper note up an octave for next inversion candidate
        cur = [...cand.slice(1), cand[0] + 12];
      }
    }
    return { notes: [bass, ...bestUpper], bassPc: base.bassPc };
  }

  function voiceSpineBar(barIdx) {
    let prev = null;
    for (let b = 0; b <= barIdx; b++) {
      const eff = effectiveBar(b);
      if (!eff) continue;
      const v = voiceLedNotes(eff, prev);
      if (b === barIdx) return v;
      if (v.notes.length) prev = v.notes;
    }
    return { notes: [], bassPc: 0 };
  }

  function buildTimeline() {
    const len = loopLen();
    const scaleBeat = state.rate === 0 ? 0.5 : state.rate === 2 ? 2 : 1;
    const events = [];
    let prevVoiced = null;
    for (let b = 0; b < len; b++) {
      const raw = state.bars[b];
      const eff = effectiveBar(b);
      const isHold = raw.root === CT_HOLD;
      const pt = CT_PAT[raw.pat] || CT_PAT[0];
      const voiced = eff ? (isHold && prevVoiced ? { notes: prevVoiced, bassPc: mod12(prevVoiced[0]) } : voiceLedNotes(eff, prevVoiced)) : { notes: [], bassPc: 0 };
      if (voiced.notes.length && !isHold) prevVoiced = voiced.notes;
      const q = eff ? CT_QUAL[eff.quality] : null;
      const fam = q ? q.fam : "perfect";
      const label = formatBarName(raw);
      const roman = eff ? formatRoman(eff, state.keyRoot) : "";

      if (!eff || !voiced.notes.length) {
        events.push({
          bar: b, beat: 0, durBeats: 4, notes: [], root: CT_NO_CHORD, fam, label: "—", roman: "",
          isRest: true, isHold: false, tieStart: false, tieStop: false,
          startTick: Math.round(b * 4 * scaleBeat * PPQN),
          durTick: Math.round(4 * scaleBeat * PPQN),
        });
        continue;
      }

      let bt = 0;
      while (bt < 4) {
        const hit = (pt.hit >> bt) & 1;
        const holdEntry = isHold && bt === 0;
        if (hit || holdEntry) {
          let dur = 1;
          while (bt + dur < 4 && !((pt.hit >> (bt + dur)) & 1) && ((pt.tie >> (bt + dur)) & 1)) dur++;
          const nextBarHold = (bt + dur === 4) && (b + 1 < len) && (state.bars[b + 1].root === CT_HOLD);
          events.push({
            bar: b, beat: bt, durBeats: dur, notes: voiced.notes, root: eff.root, bassPc: voiced.bassPc,
            fam, label: bt === 0 ? label : "", roman: bt === 0 ? roman : "",
            isRest: false, isHold: holdEntry, tieStart: nextBarHold, tieStop: holdEntry,
            startTick: Math.round((b * 4 + bt) * scaleBeat * PPQN),
            durTick: Math.round(dur * scaleBeat * PPQN),
          });
          bt += dur;
        } else {
          let dur = 1;
          while (bt + dur < 4 && !((pt.hit >> (bt + dur)) & 1)) dur++;
          events.push({
            bar: b, beat: bt, durBeats: dur, notes: [], root: CT_NO_CHORD, fam, label: "", roman: "",
            isRest: true, isHold: false, tieStart: false, tieStop: false,
            startTick: Math.round((b * 4 + bt) * scaleBeat * PPQN),
            durTick: Math.round(dur * scaleBeat * PPQN),
          });
          bt += dur;
        }
      }
    }
    return events;
  }

  let canonWasmPromise = null;
  let lastEngravedSvgs = [];
  let lastEngraveKey = "";
  let lastEngraveReport = null;

  async function getCanonWasm() {
    if (!canonWasmPromise) {
      canonWasmPromise = (async () => {
        const base = document.baseURI || window.location.href;
        const jsUrl = new URL("wasm/canon_wasm.js?v=c8ddf108", base).href;
        const wasmUrl = new URL("wasm/canon_wasm_bg.wasm?v=c8ddf108", base).href;
        const mod = await import(jsUrl);
        const resp = await fetch(wasmUrl);
        if (!resp.ok) throw new Error(`wasm HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        await mod.default({ module_or_path: buf });
        return mod;
      })().catch((err) => {
        canonWasmPromise = null;
        throw err;
      });
    }
    return canonWasmPromise;
  }

  async function getCanonEngraver() {
    const mod = await getCanonWasm();
    return mod.engrave;
  }

  function parseFrac(s) {
    if (typeof s === "number") return s;
    const str = String(s || "0");
    const i = str.indexOf("/");
    return i < 0 ? Number(str) || 0 : (Number(str.slice(0, i)) || 0) / (Number(str.slice(i + 1)) || 1);
  }

  /* Lightweight live overlay on top of Canon's engraved SVG: playing notes + focus/multi-select + Roman numerals */
  function updateScoreOverlay() {
    const pagesEl = $("score-pages");
    if (!pagesEl || !lastEngraveReport) return;
    const svgs = pagesEl.querySelectorAll("svg");
    if (!svgs.length) return;
    const { systems = [], measures = [], events = [] } = lastEngraveReport;
    const isDarkSheet = $("score-sheet")?.getAttribute("data-score-theme") === "dark";
    const famColors = isDarkSheet
      ? { perfect: "#6ab0de", major: "#e8be5a", minor: "#56c989", tension: "#ee7167" }
      : { perfect: "#2d5e82", major: "#9e6b00", minor: "#2c6e49", tension: "#b8332a" };
    const ns = "http://www.w3.org/2000/svg";

    // Color the currently sounding engraved notes directly (no full-bar green box)
    const playingEvs = new Set();
    if (state.playing && state.playBar >= 0) {
      const curBeat = state.playBeat % 4;
      for (const ev of events) {
        if (ev.rest || ev.measure !== state.playBar) continue;
        const off = parseFrac(ev.offset);
        const dur = parseFrac(ev.duration);
        if (curBeat >= off && curBeat < off + dur) playingEvs.add(String(ev.id));
      }
    }

    svgs.forEach((svg, pageIdx) => {
      svg.querySelectorAll("g.ev[data-ev]").forEach((g) => {
        g.classList.toggle("ev-playing", playingEvs.has(g.getAttribute("data-ev")));
      });
      let ov = svg.querySelector("g.score-overlay");
      if (!ov) {
        ov = document.createElementNS(ns, "g");
        ov.setAttribute("class", "score-overlay");
        svg.insertBefore(ov, svg.firstChild);
      }
      const parts = [];
      for (const m of measures) {
        if (m.page !== pageIdx) continue;
        const sys = systems[m.system];
        if (!sys) continue;
        const bi = m.index;
        const x = m.x;
        const w = m.width;
        const yTop = sys.staffTops[0] - 1.6;
        const yBot = sys.staffTops[sys.staffTops.length - 1] + 5.2;
        const h = yBot - yTop;

        const isFocus = !state.playmode && state.focus === bi;
        const isMulti = !state.playmode && state.selectedBars.size > 1 && state.selectedBars.has(bi);
        const focusInk = isDarkSheet ? "#efe9de" : "#241d14";
        const multiInk = isDarkSheet ? "#6ab0de" : "#2d5e82";

        parts.push(`<rect class="score-m-hit" data-score-bar="${bi}" x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="transparent"></rect>`);
        if (isFocus) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="0.3" fill="${focusInk}" pointer-events="none"></rect>`);
          parts.push(`<rect x="${x.toFixed(2)}" y="${(yBot - 0.16).toFixed(2)}" width="${w.toFixed(2)}" height="0.16" fill="${focusInk}" opacity="0.45" pointer-events="none"></rect>`);
        } else if (isMulti) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="0.3" fill="${multiInk}" pointer-events="none"></rect>`);
        }

        // Roman numeral harmonic analysis aligned cleanly with the chord symbol (Track 1 only)
        const eff = effectiveBar(bi);
        if (state.track === 0 && eff && state.bars[bi].root < 12) {
          const rn = formatRoman(eff, state.keyRoot);
          const fam = CT_QUAL[eff.quality]?.fam || "perfect";
          if (rn) {
            const pt = CT_PAT[state.bars[bi]?.pat] || CT_PAT[0];
            let firstBeat = 0;
            if (state.bars[bi]?.root !== CT_HOLD) {
              while (firstBeat < 4 && !((pt.hit >> firstBeat) & 1)) firstBeat++;
              if (firstBeat >= 4) firstBeat = 0;
            }
            const rnX = (typeof m.chords?.[0]?.x === "number")
              ? m.chords[0].x
              : (x + 1.0 + (firstBeat / 4) * Math.max(0, w - 1.2));
            parts.push(`<text x="${rnX.toFixed(2)}" y="${(yBot + 2.35).toFixed(2)}" font-size="1.45" font-weight="700" font-family="Amaron,Georgia,serif" fill="${famColors[fam] || "currentColor"}" pointer-events="none">${rn}</text>`);
          }
        }
      }
      ov.innerHTML = parts.join("");
    });
  }

  const TRACK_TITLES = ["Track 1 · Chords", "Track 2 · Bass", "Track 3 · Lead", "Track 4 · Drums"];

  function computeTrackStepNote(trkIdx, barIdx, step16) {
    const eff = effectiveBar(barIdx);
    if (!eff) return null;
    const { notes } = voiceSpineBar(barIdx);
    if (!notes.length) return null;
    if (trkIdx === 1) {
      let bassMidi = notes[0];
      while (bassMidi > 48) bassMidi -= 12;
      while (bassMidi < 34) bassMidi += 12;
      return bassMidi;
    }
    if (trkIdx === 2) {
      let leadMidi = notes[(step16 + barIdx) % notes.length] + 12;
      if (leadMidi > 84) leadMidi -= 12;
      return leadMidi;
    }
    return null;
  }

  function scalePitchClasses() {
    const mask = SCALES[state.scale]?.mask || 0xFFF;
    const set = new Set();
    for (let i = 0; i < 12; i++) {
      if ((mask >> i) & 1) set.add(mod12(state.keyRoot + i));
    }
    return set;
  }

  function trackMidiBounds(trkIdx) {
    return trkIdx === 1 ? { lo: 24, hi: 60 } : { lo: 48, hi: ROLL_HI };
  }

  function trackHasCustomNotes(trkIdx) {
    const bn = state.tracks[trkIdx]?.barNotes;
    if (!bn || typeof bn !== "object") return false;
    const len = loopLen();
    for (let b = 0; b < len; b++) {
      if (Array.isArray(bn[b])) return true;
    }
    return false;
  }

  function getTrackStepEvent(trkIdx, barIdx, step16) {
    if (trkIdx !== 1 && trkIdx !== 2) return null;
    const t = state.tracks[trkIdx];
    if (!t) return null;
    const customBar = t.barNotes && t.barNotes[barIdx];
    if (Array.isArray(customBar)) {
      const ev = customBar[step16];
      if (!ev || typeof ev.m !== "number") return null;
      return {
        midi: ev.m,
        durSteps: Math.max(1, Math.min(16 - step16, Math.round(ev.d || 2))),
        isCustom: true,
      };
    }
    if (!t.steps[step16]) return null;
    const midi = computeTrackStepNote(trkIdx, barIdx, step16);
    if (midi == null) return null;
    let dur = 2;
    if (step16 + 1 >= 16 || t.steps[step16 + 1]) dur = 1;
    return { midi, durSteps: dur, isCustom: false };
  }

  function trackHasAnyNotes(trkIdx) {
    if (trkIdx !== 1 && trkIdx !== 2) return false;
    const len = loopLen();
    for (let b = 0; b < len; b++) {
      for (let st = 0; st < 16; st++) {
        if (getTrackStepEvent(trkIdx, b, st)) return true;
      }
    }
    return false;
  }

  function materializeTrackBar(trkIdx, barIdx) {
    const t = state.tracks[trkIdx];
    if (!t) return Array(16).fill(null);
    if (!t.barNotes || typeof t.barNotes !== "object") t.barNotes = {};
    if (Array.isArray(t.barNotes[barIdx])) return t.barNotes[barIdx];
    const arr = Array(16).fill(null);
    for (let st = 0; st < 16; st++) {
      const ev = getTrackStepEvent(trkIdx, barIdx, st);
      if (ev) arr[st] = { m: ev.midi, d: ev.durSteps };
    }
    t.barNotes[barIdx] = arr;
    return arr;
  }

  function putTrackNote(trkIdx, barIdx, step16, midi, durSteps = 2, overwrite = false) {
    const arr = materializeTrackBar(trkIdx, barIdx);
    const st = Math.max(0, Math.min(15, Math.round(step16)));
    const { lo, hi } = trackMidiBounds(trkIdx);
    const m = Math.max(lo, Math.min(hi, Math.round(midi)));
    let d = Math.max(1, Math.min(16 - st, Math.round(durSteps || 2)));
    // Trim any earlier note that would overlap this onset
    for (let i = 0; i < st; i++) {
      if (arr[i] && i + arr[i].d > st) arr[i] = { m: arr[i].m, d: Math.max(1, st - i) };
    }
    if (overwrite) {
      // Clear notes covered by stretched duration
      for (let i = st + 1; i < st + d && i < 16; i++) arr[i] = null;
    } else {
      // Stop cleanly before the next existing note
      for (let i = st + 1; i < st + d && i < 16; i++) {
        if (arr[i]) { d = i - st; break; }
      }
    }
    arr[st] = { m, d };
    return arr[st];
  }

  function deleteTrackNote(trkIdx, barIdx, step16) {
    const arr = materializeTrackBar(trkIdx, barIdx);
    const st = Math.max(0, Math.min(15, Math.round(step16)));
    arr[st] = null;
  }

  function resetTrackToAuto(trkIdx) {
    if (trkIdx !== 1 && trkIdx !== 2) return;
    const t = state.tracks[trkIdx];
    t.barNotes = {};
    if (!t.steps.some(Boolean)) {
      const grv = StudioAudio?.GROOVES?.[state.groove] || StudioAudio?.GROOVES?.neosoul;
      const src = trkIdx === 1 ? grv?.bass : grv?.arp;
      t.steps = src && src.some((v) => v > 0)
        ? src.map((v) => (v > 0 ? 1 : 0))
        : (trkIdx === 1 ? [1,0,0,0, 0,0,1,0, 0,0,1,0, 0,0,1,0] : [0,0,1,0, 0,0,1,0, 0,1,0,0, 0,0,1,0]);
    }
  }

  function renderScore() {
    const pagesEl = $("score-pages");
    if (!pagesEl) return;
    const trkIdx = state.playmode ? 0 : state.track;
    const trkLabel = TRACK_TITLES[trkIdx] || TRACK_TITLES[0];
    if ($("score-sheet-title")) $("score-sheet-title").textContent = `${trkLabel} — ${pcName(state.keyRoot)} ${SCALES[state.scale].name}`;
    if ($("score-sheet-meta")) {
      const extra = trkIdx === 0
        ? (state.tracks[0].vlead ? "VOICE-LED" : "ROOT VOICING")
        : (trkIdx === 1 || trkIdx === 2) && trackHasCustomNotes(trkIdx)
          ? (trkIdx === 2 ? "CUSTOM MELODY" : "CUSTOM BASS")
          : `AUTO · ${StudioAudio?.GROOVES?.[state.groove]?.name || "CUSTOM"}`;
      $("score-sheet-meta").textContent = `${loopLen()} BARS · 4/4 · ♩ = ${state.bpm} · ${extra}`;
    }

    const xml = buildMusicXml(trkIdx);
    const scrollEl = $("score-scroll");
    const targetW = Math.max(640, Math.min(1020, Math.round((scrollEl?.clientWidth || 920) - 84)));
    const cacheKey = `${trkIdx}|${targetW}|${state.scorePerSys}|${xml}`;

    if (cacheKey === lastEngraveKey && lastEngravedSvgs.length && pagesEl.querySelector("svg")) {
      updateScoreOverlay();
      return;
    }

    getCanonEngraver().then((engraveFn) => {
      if (state.view !== "score" && !(state.playmode && state.playLens === "score")) return;
      const res = engraveFn(xml, "reflow", targetW, null, null, state.scorePerSys, 8, false);
      const svgs = Array.isArray(res?.svgs) ? res.svgs : [];
      lastEngravedSvgs = svgs;
      lastEngraveReport = res?.report || null;
      lastEngraveKey = cacheKey;
      pagesEl.innerHTML = svgs.length
        ? svgs.join("")
        : `<p style="font-family:var(--mono);font-size:12px;color:var(--label)">No notes to engrave.</p>`;
      // Expand SVG viewBox slightly at bottom so Roman numeral harmonic analysis never clips
      pagesEl.querySelectorAll("svg").forEach((svg) => {
        const vb = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
        if (vb.length === 4) {
          vb[3] += 3.6;
          svg.setAttribute("viewBox", vb.join(" "));
          const h = Number(svg.getAttribute("height") || 0);
          if (h > 0) svg.setAttribute("height", String(Math.round(h + 28)));
        }
      });
      updateScoreOverlay();
    }).catch((err) => {
      const msg = err?.message || String(err);
      pagesEl.innerHTML = `<p style="font-family:var(--mono);font-size:12px;color:var(--label)">Canon engraver WASM error: ${msg}</p>`;
    });
  }

  function exportSvgFile() {
    if (!lastEngravedSvgs.length) return;
    const keySlug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
    downloadFile(`fm1-canon-${keySlug}.svg`, lastEngravedSvgs[0], "image/svg+xml");
  }

  const ROLL_HI = 84; // C6
  const ROLL_LO = 36; // C2
  let rollRowH = 14;
  let rollBeatW = 42;

  function applyNotesToBar(barIdx, notes) {
    const clean = Array.from(new Set(notes.map((n) => Math.max(24, Math.min(108, Math.round(n)))))).sort((a, b) => a - b);
    if (!clean.length) {
      state.bars[barIdx].root = CT_NO_CHORD;
      state.bars[barIdx].customNotes = null;
      return;
    }
    const det = detectChordFromNotes(clean);
    const oct = Math.max(-2, Math.min(2, Math.floor((clean[0] - 48) / 12)));
    state.bars[barIdx] = { ...state.bars[barIdx], ...det, oct, customNotes: clean };
  }

  function renderDrumGrid() {
    const grid = $("drum-grid");
    if (!grid) return;
    const t3 = state.tracks[3];
    if (!t3.lanes) applyGrooveToTracks(state.groove);
    const lanes = t3.lanes;
    const grvName = StudioAudio?.GROOVES?.[state.groove]?.name || "CUSTOM";
    if ($("drum-title")) {
      $("drum-title").innerHTML = `<strong>TRACK 4 · DRUMS (${grvName})</strong> — Click any cell to toggle hit · Click lane label to audition`;
    }
    let html = `<div class="drum-corner">LANE</div>`;
    for (let st = 0; st < 16; st++) {
      const beatStart = (st % 4 === 0) ? " beat-start" : "";
      const ply = state.playing && state.playStep16 === st ? " playing" : "";
      const lbl = (st % 4 === 0) ? `${(st >> 2) + 1}` : "·";
      html += `<div class="drum-col-hdr${beatStart}${ply}" title="Step ${st + 1}">${lbl}</div>`;
    }
    for (const lane of DRUM_LANES) {
      html += `<button class="drum-lane-lbl" type="button" data-drum-aud="${lane.id}">${lane.name}<span>${lane.short}</span></button>`;
      for (let st = 0; st < 16; st++) {
        const on = lanes[lane.id]?.[st] > 0 ? " on" : "";
        const beatStart = (st % 4 === 0) ? " beat-start" : "";
        const ply = state.playing && state.playStep16 === st ? " playing" : "";
        html += `<button class="drum-cell${on}${beatStart}${ply}" type="button" data-lane="${lane.id}" data-drum-step="${st}" aria-label="${lane.name} step ${st + 1}"></button>`;
      }
    }
    grid.innerHTML = html;
  }

  function renderPianoRoll() {
    const trkIdx = state.playmode ? 0 : state.track;
    if (trkIdx === 3) {
      renderDrumGrid();
      return;
    }
    const keysEl = $("roll-keys");
    const rulerEl = $("roll-ruler");
    const canvasEl = $("roll-canvas");
    if (!keysEl || !rulerEl || !canvasEl) return;

    const hiMidi = trkIdx === 1 ? 60 : ROLL_HI;
    const loMidi = trkIdx === 1 ? 24 : (trkIdx === 2 ? 48 : ROLL_LO);
    const len = loopLen();
    const wrapEl = $("roll-wrap");
    const gridAreaEl = $("roll-grid-area");
    const availW = Math.max(320, (gridAreaEl?.clientWidth || (wrapEl?.clientWidth ? wrapEl.clientWidth - 46 : 800)));
    const availH = Math.max(240, (wrapEl?.clientHeight || 480) - 24);
    const numRows = hiMidi - loMidi + 1;
    const rowH = Math.max(14, Math.floor(availH / numRows));
    const beatW = Math.max(42, Math.floor(availW / (len * 4)));
    rollRowH = rowH;
    rollBeatW = beatW;
    if (wrapEl) wrapEl.style.setProperty("--roll-row-h", `${rowH}px`);
    const barW = beatW * 4;
    const totalW = len * barW;
    const blackSet = new Set([1, 3, 6, 8, 10]);
    const scalePcs = trkIdx > 0 ? scalePitchClasses() : null;

    // Left vertical piano keyboard (clickable to audition!)
    let keysHtml = `<div class="roll-corner"></div>`;
    let rowsHtml = "";
    for (let m = hiMidi; m >= loMidi; m--) {
      const pc = mod12(m);
      const isBlk = blackSet.has(pc);
      const isC = pc === 0;
      const oct = Math.floor(m / 12) - 1;
      const inScale = scalePcs ? (scalePcs.has(pc) ? " in-scale" : " out-scale") : "";
      const isTonic = scalePcs && pc === state.keyRoot ? " is-tonic" : "";
      const cls = `${isBlk ? " blk" : ""}${isC ? " c-note" : ""}`;
      keysHtml += `<div class="roll-key${cls}${isTonic}" data-roll-key="${m}" title="${spellMidi(m).name}">${isC ? `C${oct}` : ""}</div>`;
      rowsHtml += `<div class="roll-row${cls}${inScale}"></div>`;
    }
    keysEl.innerHTML = keysHtml;

    // Top bar ruler
    let rulerHtml = "";
    for (let b = 0; b < len; b++) {
      const foc = !state.playmode && b === state.focus ? " focus" : "";
      const lbl = formatBarName(state.bars[b]);
      rulerHtml += `<div class="roll-bar-hdr${foc}" data-roll-bar="${b}" style="width:${barW}px"><span>${b + 1}</span><strong>${lbl}</strong></div>`;
    }
    rulerEl.style.width = `${totalW}px`;
    rulerEl.innerHTML = rulerHtml;

    // Grid lines + interactive MIDI note blocks
    let gridLines = "";
    const stepW = beatW / 4;
    for (let b = 0; b < len; b++) {
      gridLines += `<div class="roll-bar-line" style="left:${b * barW}px"></div>`;
      for (let bt = 1; bt < 4; bt++) {
        gridLines += `<div class="roll-beat-line" style="left:${b * barW + bt * beatW}px"></div>`;
      }
      if (trkIdx > 0 && stepW >= 12) {
        for (let st = 1; st < 16; st++) {
          if (st % 4 === 0) continue;
          gridLines += `<div class="roll-sub-line" style="left:${b * barW + st * stepW}px"></div>`;
        }
      }
    }

    let notesHtml = "";
    if (trkIdx === 0) {
      const events = buildTimeline();
      for (const ev of events) {
        if (ev.isRest || !ev.notes.length) continue;
        const x = (ev.bar * 4 + ev.beat) * beatW + 1;
        const w = Math.max(14, ev.durBeats * beatW - 2);
        for (const m of ev.notes) {
          if (m < loMidi || m > hiMidi) continue;
          const y = (hiMidi - m) * rowH;
          const isRoot = mod12(m) === ev.root ? " is-root" : "";
          const isSel = !state.playmode && state.selectedRollNotes.has(`${ev.bar}:${m}`) ? " note-sel" : "";
          const sp = spellMidi(m);
          notesHtml += `<div class="roll-note f-${ev.fam}${isRoot}${isSel}" data-roll-bar="${ev.bar}" data-roll-midi="${m}" style="left:${x}px;top:${y}px;width:${w}px" title="Drag ↑↓ to move note · Shift/Cmd-click to multi-select · Dbl/Right-click to delete (${sp.name})">${w >= 26 ? sp.name : ""}</div>`;
        }
      }
    } else {
      // Track 2 (Bass) or Track 3 (Lead): editable per-bar pitched notes with auto-chord fallback
      const fam = trkIdx === 1 ? "major" : "minor";
      for (let b = 0; b < len; b++) {
        for (let st = 0; st < 16; st++) {
          const ev = getTrackStepEvent(trkIdx, b, st);
          if (!ev || ev.midi < loMidi || ev.midi > hiMidi) continue;
          const x = b * barW + st * stepW + 1;
          const w = Math.max(12, ev.durSteps * stepW - 2);
          const y = (hiMidi - ev.midi) * rowH;
          const sp = spellMidi(ev.midi);
          const autoCls = ev.isCustom ? "" : " is-auto";
          const selCls = !state.playmode && state.selectedRollNotes.has(`t${trkIdx}:${b}:${st}`) ? " note-sel" : "";
          const modeHint = ev.isCustom ? "Custom" : "Auto";
          notesHtml += `<div class="roll-note f-${fam} is-root${autoCls}${selCls}" data-roll-trk-bar="${b}" data-roll-trk-step="${st}" data-roll-trk-midi="${ev.midi}" data-roll-trk-dur="${ev.durSteps}" style="left:${x}px;top:${y}px;width:${w}px" title="${TRACK_TITLES[trkIdx]} · Bar ${b + 1} Step ${st + 1}: ${sp.name} (${modeHint}) · Drag to move · Drag right edge for length · Dbl/Right-click to delete">${w >= 24 ? sp.name : ""}<span class="roll-resize" data-roll-resize="1" title="Drag right edge to change note length"></span></div>`;
        }
      }
    }

    let playheadHtml = "";
    if (state.playing && state.playBar >= 0) {
      const subBeat = trkIdx === 0 ? state.playBeat : ((state.playStep16 >= 0 ? state.playStep16 : 0) / 4);
      const px = (state.playBar * 4 + subBeat) * beatW;
      playheadHtml = `<div class="roll-playhead" style="left:${px}px"></div>`;
    }

    canvasEl.style.width = `${totalW}px`;
    canvasEl.innerHTML = rowsHtml + gridLines + notesHtml + playheadHtml;
  }

  /* ---- Binary Standard MIDI File (.mid) Lossless Exporter ---- */
  function vlq(n) {
    const out = [n & 0x7F];
    let v = n >>> 7;
    while (v > 0) { out.push((v & 0x7F) | 0x80); v >>>= 7; }
    return out.reverse();
  }

  function downloadFile(name, data, mime) {
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildMidiTrackChunk(rawEvents) {
    rawEvents.sort((a, b) => a.tick - b.tick);
    const bytes = [];
    let lastTick = 0;
    for (const item of rawEvents) {
      const dt = Math.max(0, item.tick - lastTick);
      lastTick = item.tick;
      bytes.push(...vlq(dt), ...item.bytes);
    }
    bytes.push(0x00, 0xFF, 0x2F, 0x00);
    return [
      0x4D, 0x54, 0x72, 0x6B,
      (bytes.length >>> 24) & 0xFF, (bytes.length >>> 16) & 0xFF,
      (bytes.length >>> 8) & 0xFF, bytes.length & 0xFF,
      ...bytes,
    ];
  }

  function exportMidiFile() {
    const events = buildTimeline();
    const len = loopLen();
    const scaleBeat = state.rate === 0 ? 0.5 : state.rate === 2 ? 2 : 1;
    const stepTicks = Math.round((scaleBeat * PPQN) / 4);
    const strumMs = state.tracks[0].strum || 0;
    const strumTicks = Math.round((Math.abs(strumMs) / 1000) * (state.bpm / 60) * PPQN);
    const usPerBeat = Math.round(60000000 / state.bpm);

    // Track 1 (Ch 1): Chords + Tempo/Key/Markers
    const t1 = [
      { tick: 0, bytes: [0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF] },
      { tick: 0, bytes: [0xFF, 0x58, 0x04, 4, 2, 24, 8] },
      { tick: 0, bytes: [0xFF, 0x59, 0x02, keyFifths() & 0xFF, isMinorKey(state.scale) ? 1 : 0] },
      { tick: 0, bytes: [0xFF, 0x03, ...vlq(13), ...new TextEncoder().encode("Canon Chords ")] },
    ];
    for (const ev of events) {
      if (ev.label && ev.label !== "—" && ev.label !== "==") {
        const mk = new TextEncoder().encode(ev.label);
        t1.push({ tick: ev.startTick, bytes: [0xFF, 0x06, ...vlq(mk.length), ...mk] });
      }
      if (ev.isRest || !ev.notes.length || ev.tieStop) continue;
      let totalDur = ev.durTick;
      if (ev.tieStart) {
        let nb = ev.bar + 1;
        while (nb < len && state.bars[nb].root === CT_HOLD) {
          const nextEv = events.find((x) => x.bar === nb && x.beat === 0);
          if (nextEv) totalDur += nextEv.durTick;
          nb++;
        }
      }
      const ordered = strumMs < 0 ? [...ev.notes].reverse() : ev.notes;
      ordered.forEach((n, idx) => {
        const tOn = ev.startTick + idx * strumTicks;
        const tOff = Math.max(tOn + 24, ev.startTick + totalDur - 12);
        t1.push({ tick: tOn,  bytes: [0x90, n & 0x7F, 96] });
        t1.push({ tick: tOff, bytes: [0x80, n & 0x7F, 0] });
      });
    }
    const chunks = [buildMidiTrackChunk(t1)];

    // Track 2 (Ch 2): Bass
    if (!state.tracks[1].mute && trackHasAnyNotes(1)) {
      const nm = new TextEncoder().encode("SLOOP Bass");
      const t2 = [{ tick: 0, bytes: [0xFF, 0x03, ...vlq(nm.length), ...nm] }];
      for (let b = 0; b < len; b++) {
        for (let st = 0; st < 16; st++) {
          const ev = getTrackStepEvent(1, b, st);
          if (!ev) continue;
          const tOn = (b * 16 + st) * stepTicks;
          const durT = Math.max(12, Math.round(stepTicks * (ev.isCustom ? ev.durSteps * 0.92 : 1.6)));
          t2.push({ tick: tOn, bytes: [0x91, ev.midi & 0x7F, 92] });
          t2.push({ tick: tOn + durT, bytes: [0x81, ev.midi & 0x7F, 0] });
        }
      }
      chunks.push(buildMidiTrackChunk(t2));
    }

    // Track 3 (Ch 3): Lead / Melody
    if (!state.tracks[2].mute && trackHasAnyNotes(2)) {
      const nm = new TextEncoder().encode("SLOOP Lead");
      const t3 = [{ tick: 0, bytes: [0xFF, 0x03, ...vlq(nm.length), ...nm] }];
      for (let b = 0; b < len; b++) {
        for (let st = 0; st < 16; st++) {
          const ev = getTrackStepEvent(2, b, st);
          if (!ev) continue;
          const tOn = (b * 16 + st) * stepTicks;
          const durT = Math.max(12, Math.round(stepTicks * (ev.isCustom ? ev.durSteps * 0.92 : 1.3)));
          t3.push({ tick: tOn, bytes: [0x92, ev.midi & 0x7F, 88] });
          t3.push({ tick: tOn + durT, bytes: [0x82, ev.midi & 0x7F, 0] });
        }
      }
      chunks.push(buildMidiTrackChunk(t3));
    }

    // Track 4 (Ch 10 / 0x99): GM Drums
    const lanes = state.tracks[3].lanes;
    if (!state.tracks[3].mute && lanes && state.tracks[3].steps.some(Boolean)) {
      const nm = new TextEncoder().encode("SLOOP Drums");
      const t4 = [{ tick: 0, bytes: [0xFF, 0x03, ...vlq(nm.length), ...nm] }];
      for (let b = 0; b < len; b++) {
        for (let st = 0; st < 16; st++) {
          const tOn = (b * 16 + st) * stepTicks;
          for (const lane of DRUM_LANES) {
            const v = lanes[lane.id]?.[st] || 0;
            if (v > 0) {
              const vel = Math.max(24, Math.min(127, Math.round(v * 115)));
              t4.push({ tick: tOn, bytes: [0x99, lane.gm, vel] });
              t4.push({ tick: tOn + Math.max(12, Math.round(stepTicks * 0.5)), bytes: [0x89, lane.gm, 0] });
            }
          }
        }
      }
      chunks.push(buildMidiTrackChunk(t4));
    }

    const fmt = chunks.length > 1 ? 1 : 0;
    const header = [
      0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, fmt, 0, chunks.length, (PPQN >> 8) & 0xFF, PPQN & 0xFF,
    ];
    const allBytes = new Uint8Array(header.length + chunks.reduce((s, c) => s + c.length, 0));
    allBytes.set(header, 0);
    let off = header.length;
    for (const c of chunks) { allBytes.set(c, off); off += c.length; }
    downloadFile(`canon-sloop-${PC_FLAT[state.keyRoot].replace("♭", "b")}-${SCALES[state.scale].name.toLowerCase()}.mid`, allBytes, "audio/midi");
  }

  /* ---- MusicXML 3.1 Lossless Generator (feeds Canon's Rust engraver & .musicxml export) ---- */
  const XML_KIND = [
    "major", "minor", "dominant", "minor-seventh", "major-seventh", "suspended-fourth",
    "diminished", "augmented", "suspended-second", "power", "major-sixth", "minor-sixth",
    "half-diminished", "diminished-seventh", "major-minor", "dominant", "augmented-seventh",
    "major-seventh", "dominant",
  ];

  function buildMusicXml(trackIdx = 0) {
    const len = loopLen();
    const fifths = keyFifths();
    const mode = isMinorKey(state.scale) ? "minor" : "major";

    // Track 2 (Bass), Track 3 (Arp), Track 4 (Drums): 16th-note single-staff engraving
    if (trackIdx > 0) {
      const clefSign = trackIdx === 1 ? "F" : "G";
      const clefLine = trackIdx === 1 ? "4" : "2";
      const partName = TRACK_TITLES[trackIdx] || "Track";
      const t = state.tracks[trackIdx];
      const measures = [];
      const durType = (d) => {
        if (d === 16) return `<type>whole</type>`;
        if (d === 12) return `<type>half</type><dot/>`;
        if (d === 8)  return `<type>half</type>`;
        if (d === 6)  return `<type>quarter</type><dot/>`;
        if (d === 4)  return `<type>quarter</type>`;
        if (d === 3)  return `<type>eighth</type><dot/>`;
        if (d === 2)  return `<type>eighth</type>`;
        return `<type>16th</type>`;
      };
      const emitChunks = (isRest, pitches, startSt, totalDur) => {
        let out = "";
        let rem = totalDur;
        let cur = startSt;
        let firstChunk = true;
        while (rem > 0) {
          // Keep chunks cleanly split on beat boundaries when needed
          const beatRem = 4 - (cur % 4);
          let take = rem;
          if (!isRest && cur % 4 === 0 && rem >= 8) take = rem >= 16 ? 16 : rem >= 12 ? 12 : 8;
          else if (cur % 4 === 0 && rem >= 4) take = Math.min(rem, rem >= 8 && isRest ? 8 : 4);
          else take = Math.min(rem, beatRem);
          if (![1, 2, 3, 4, 6, 8, 12, 16].includes(take)) {
            take = take > 8 ? 8 : take > 4 ? 4 : take > 2 ? 2 : 1;
          }
          const more = rem - take > 0;
          if (isRest) {
            out += `      <note><rest/><duration>${take}</duration><voice>1</voice>${durType(take)}</note>\n`;
          } else {
            const tieTag = (!firstChunk ? `<tie type="stop"/>` : "") + (more ? `<tie type="start"/>` : "");
            pitches.forEach((p, idx) => {
              const chordTag = idx > 0 ? "<chord/>" : "";
              const alt = p.alter ? `<alter>${p.alter}</alter>` : "";
              out += `      <note>${chordTag}<pitch><step>${p.step}</step>${alt}<octave>${p.oct}</octave></pitch><duration>${take}</duration>${tieTag}<voice>1</voice>${durType(take)}</note>\n`;
            });
          }
          firstChunk = false;
          cur += take;
          rem -= take;
        }
        return out;
      };

      for (let b = 0; b < len; b++) {
        const eff = effectiveBar(b);
        let m = `    <measure number="${b + 1}">\n`;
        if (b === 0) {
          m += `      <attributes><divisions>4</divisions><key><fifths>${trackIdx === 3 ? 0 : fifths}</fifths><mode>${mode}</mode></key>` +
               `<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${clefSign}</sign><line>${clefLine}</line></clef></attributes>\n`;
          m += `      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${state.bpm}</per-minute></metronome></direction-type><sound tempo="${state.bpm}"/></direction>\n`;
        }
        if (eff && state.bars[b].root < 12) {
          const spR = spellMidi(60 + eff.root);
          const altXml = spR.alter ? `<root-alter>${spR.alter}</root-alter>` : "";
          const kindStr = XML_KIND[eff.quality] || "major";
          const q = CT_QUAL[eff.quality] || CT_QUAL[0];
          const e = CT_EXT[eff.ext] || CT_EXT[0];
          const suffix = `${q.sym}${e.a ? `(${e.name})` : ""}`.replace(/&/g, "&amp;").replace(/</g, "&lt;");
          m += `      <harmony><root><root-step>${spR.step}</root-step>${altXml}</root><kind text="${suffix}">${kindStr}</kind></harmony>\n`;
        }
        if (trackIdx === 3) {
          const stepPitches = Array.from({ length: 16 }, (_, st) => {
            const lanes = t.lanes;
            if (!lanes) return [];
            const hits = [];
            for (const ln of DRUM_LANES) {
              if (lanes[ln.id]?.[st] > 0) hits.push({ step: ln.xmlStep, alter: 0, oct: ln.xmlOct });
            }
            return hits;
          });
          let st = 0;
          while (st < 16) {
            if (!stepPitches[st].length) {
              let end = st + 1;
              while (end < 16 && !stepPitches[end].length) end++;
              m += emitChunks(true, [], st, end - st);
              st = end;
            } else {
              let end = st + 1;
              while (end < 16 && !stepPitches[end].length && (end - st) < 2) end++;
              m += emitChunks(false, stepPitches[st], st, end - st);
              st = end;
            }
          }
        } else {
          // Track 2 (Bass) & Track 3 (Lead): honors exact custom note durations & ties
          let st = 0;
          while (st < 16) {
            const ev = getTrackStepEvent(trackIdx, b, st);
            if (!ev) {
              let end = st + 1;
              while (end < 16 && !getTrackStepEvent(trackIdx, b, end)) end++;
              m += emitChunks(true, [], st, end - st);
              st = end;
            } else {
              let dur = ev.durSteps;
              if (!ev.isCustom) {
                let end = st + 1;
                while (end < 16 && !getTrackStepEvent(trackIdx, b, end) && (end - st) < 4 && (end % 4 !== 0 || (end - st) <= 2)) end++;
                dur = end - st;
              } else {
                // Ensure we never run past another onset in this bar
                for (let k = st + 1; k < st + dur && k < 16; k++) {
                  if (getTrackStepEvent(trackIdx, b, k)) { dur = k - st; break; }
                }
              }
              m += emitChunks(false, [spellMidi(ev.midi)], st, dur);
              st += dur;
            }
          }
        }
        m += `    </measure>`;
        measures.push(m);
      }
      return `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
        `<score-partwise version="3.1">\n` +
        `  <work><work-title>${partName} (${pcName(state.keyRoot)} ${SCALES[state.scale].name})</work-title></work>\n` +
        `  <part-list><score-part id="P1"><part-name>${partName}</part-name></score-part></part-list>\n` +
        `  <part id="P1">\n${measures.join("\n")}\n  </part>\n</score-partwise>\n`;
    }

    const events = buildTimeline();
    const typeFor = (d) => d >= 4 ? "whole" : d >= 2 ? "half" : "quarter";

    const measures = [];
    for (let b = 0; b < len; b++) {
      const barEvs = events.filter((e) => e.bar === b);
      const eff = effectiveBar(b);
      let m = `    <measure number="${b + 1}">\n`;
      if (b === 0) {
        m += `      <attributes><divisions>1</divisions><key><fifths>${fifths}</fifths><mode>${mode}</mode></key>` +
             `<time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>` +
             `<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>\n`;
        m += `      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${state.bpm}</per-minute></metronome></direction-type><sound tempo="${state.bpm}"/></direction>\n`;
      }
      if (eff && state.bars[b].root < 12) {
        const spR = spellMidi(60 + eff.root);
        const altXml = spR.alter ? `<root-alter>${spR.alter}</root-alter>` : "";
        const kindStr = XML_KIND[eff.quality] || "major";
        const q = CT_QUAL[eff.quality] || CT_QUAL[0];
        const e = CT_EXT[eff.ext] || CT_EXT[0];
        const suffix = `${q.sym}${e.a ? `(${e.name})` : ""}`.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const { bassPc } = ctVoice(state.bars[b]);
        let bassXml = "";
        if (state.bars[b].inv > 0 && bassPc !== eff.root) {
          const spB = spellMidi(60 + bassPc);
          const bAlt = spB.alter ? `<bass-alter>${spB.alter}</bass-alter>` : "";
          bassXml = `<bass><bass-step>${spB.step}</bass-step>${bAlt}</bass>`;
        }
        const firstHit = barEvs.find((ev) => !ev.isRest);
        const offXml = firstHit && firstHit.beat > 0 ? `<offset>${firstHit.beat}</offset>` : "";
        m += `      <harmony><root><root-step>${spR.step}</root-step>${altXml}</root><kind text="${suffix}">${kindStr}</kind>${bassXml}${offXml}</harmony>\n`;
      }

      // Voice 1 (Treble, MIDI >= 60)
      for (const ev of barEvs) {
        const typ = typeFor(ev.durBeats);
        const dot = ev.durBeats === 3 ? "<dot/>" : "";
        const hi = ev.isRest ? [] : ev.notes.filter((n) => n >= 60);
        if (!hi.length) {
          m += `      <note><rest/><duration>${ev.durBeats}</duration><voice>1</voice><type>${typ}</type>${dot}<staff>1</staff></note>\n`;
        } else {
          hi.forEach((midi, idx) => {
            const sp = spellMidi(midi);
            const alt = sp.alter ? `<alter>${sp.alter}</alter>` : "";
            const chordTag = idx > 0 ? "<chord/>" : "";
            const tieTag = (ev.tieStop ? `<tie type="stop"/>` : "") + (ev.tieStart ? `<tie type="start"/>` : "");
            m += `      <note>${chordTag}<pitch><step>${sp.step}</step>${alt}<octave>${sp.oct}</octave></pitch><duration>${ev.durBeats}</duration>${tieTag}<voice>1</voice><type>${typ}</type>${dot}<staff>1</staff></note>\n`;
          });
        }
      }

      // Backup 4 beats to write Voice 2 (Bass, MIDI < 60)
      m += `      <backup><duration>4</duration></backup>\n`;
      for (const ev of barEvs) {
        const typ = typeFor(ev.durBeats);
        const dot = ev.durBeats === 3 ? "<dot/>" : "";
        const lo = ev.isRest ? [] : ev.notes.filter((n) => n < 60);
        if (!lo.length) {
          m += `      <note><rest/><duration>${ev.durBeats}</duration><voice>2</voice><type>${typ}</type>${dot}<staff>2</staff></note>\n`;
        } else {
          lo.forEach((midi, idx) => {
            const sp = spellMidi(midi);
            const alt = sp.alter ? `<alter>${sp.alter}</alter>` : "";
            const chordTag = idx > 0 ? "<chord/>" : "";
            const tieTag = (ev.tieStop ? `<tie type="stop"/>` : "") + (ev.tieStart ? `<tie type="start"/>` : "");
            m += `      <note>${chordTag}<pitch><step>${sp.step}</step>${alt}<octave>${sp.oct}</octave></pitch><duration>${ev.durBeats}</duration>${tieTag}<voice>2</voice><type>${typ}</type>${dot}<staff>2</staff></note>\n`;
          });
        }
      }
      m += `    </measure>`;
      measures.push(m);
    }

    return `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
      `<score-partwise version="3.1">\n` +
      `  <work><work-title>FM-1 Canon Spine (${pcName(state.keyRoot)} ${SCALES[state.scale].name})</work-title></work>\n` +
      `  <part-list><score-part id="P1"><part-name>FM-1</part-name></score-part></part-list>\n` +
      `  <part id="P1">\n${measures.join("\n")}\n  </part>\n</score-partwise>\n`;
  }

  function exportMusicXml() {
    const keySlug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
    downloadFile(`fm1-canon-${keySlug}.musicxml`, buildMusicXml(), "application/vnd.recordare.musicxml+xml");
  }

  /* ---- ABC 2.1 Lossless Exporter ---- */
  function midiToAbc(midi) {
    const sp = spellMidi(midi);
    const acc = sp.alter < 0 ? "_" : sp.alter > 0 ? "^" : "";
    let letter = sp.step;
    if (sp.oct >= 5) {
      letter = letter.toLowerCase() + "'".repeat(sp.oct - 5);
    } else if (sp.oct <= 3) {
      letter = letter + ",".repeat(4 - sp.oct);
    }
    return acc + letter;
  }

  function exportAbc() {
    const len = loopLen();
    const events = buildTimeline();
    const keyStr = PC_FLAT[state.keyRoot].replace("♭", "b") + (isMinorKey(state.scale) ? "m" : "");
    const lines = [
      "X:1",
      `T:FM-1 Canon Spine (${PC_FLAT[state.keyRoot]} ${SCALES[state.scale].name})`,
      "M:4/4",
      "L:1/4",
      `Q:1/4=${state.bpm}`,
      `K:${keyStr}`,
    ];
    let row = [];
    for (let b = 0; b < len; b++) {
      const barEvs = events.filter((e) => e.bar === b);
      const tokens = barEvs.map((ev) => {
        const ch = ev.label && ev.label !== "—" && ev.label !== "==" ? `"${ev.label}"` : "";
        if (ev.isRest) return `z${ev.durBeats === 1 ? "" : ev.durBeats}`;
        const stack = `[${ev.notes.map(midiToAbc).join("")}]${ev.durBeats === 1 ? "" : ev.durBeats}${ev.tieStart ? "-" : ""}`;
        return ch + stack;
      });
      row.push(tokens.join(" "));
      if (row.length === 4 || b === len - 1) {
        lines.push(`| ${row.join(" | ")} |`);
        row = [];
      }
    }
    downloadFile(`fm1-canon-${keyStr.toLowerCase()}.abc`, lines.join("\n") + "\n", "text/vnd.abc");
  }

  /* ---- Chord Chart Exporters (Plain Text, ChordPro .cho, iReal Pro .html) ---- */
  function asciiChordName(bar) {
    if (!bar || bar.root === CT_NO_CHORD) return "N.C.";
    if (bar.root === CT_HOLD) return "%";
    return formatBarName(bar)
      .replace(/♭/g, "b")
      .replace(/♯/g, "#")
      .replace(/Δ/g, "maj")
      .replace(/ø/g, "m7b5")
      .replace(/°/g, "dim");
  }

  function irealChordName(bar) {
    if (!bar || bar.root === CT_NO_CHORD) return "n";
    if (bar.root === CT_HOLD) return "x";
    const root = pcName(bar.root).replace(/♭/g, "b").replace(/♯/g, "#");
    const qMap = ["", "-", "7", "-7", "^7", "sus", "o", "+", "sus2", "5", "6", "-6", "h7", "o7", "-^7", "7sus", "7+", "^7#5", "7b5"];
    let sym = root + (qMap[bar.quality] ?? "");
    const e = CT_EXT[bar.ext];
    if (e && e.a && bar.ext > 0) {
      const en = e.name.replace(/♭/g, "b").replace(/♯/g, "#").split(",")[0];
      if (/^(9|11|13|b9|#9|#11|b13)$/.test(en) && !sym.endsWith(en)) sym += en;
    }
    if (bar.inv > 0) {
      const { bassPc } = ctVoice(bar);
      if (bassPc !== bar.root) sym += "/" + pcName(bassPc).replace(/♭/g, "b").replace(/♯/g, "#");
    }
    return sym;
  }

  function buildTextChart() {
    const len = loopLen();
    const keyStr = `${pcName(state.keyRoot).replace(/♭/g, "b").replace(/♯/g, "#")} ${SCALES[state.scale].name}`;
    const lines = [`FM-1 Canon Spine — ${keyStr} (${state.bpm} BPM · 4/4)`, ""];
    for (let r = 0; r < len; r += 4) {
      const cells = [];
      for (let c = 0; c < 4 && r + c < len; c++) {
        cells.push(asciiChordName(state.bars[r + c]).padEnd(10, " "));
      }
      lines.push(`| ${cells.join(" | ")} |`);
    }
    return lines.join("\n") + "\n";
  }

  function buildChordPro() {
    const len = loopLen();
    const keyStr = pcName(state.keyRoot).replace(/♭/g, "b").replace(/♯/g, "#") + (isMinorKey(state.scale) ? "m" : "");
    const lines = [
      `{title: FM-1 Canon Spine}`,
      `{subtitle: ${SCALES[state.scale].name} · ${len} bars}`,
      `{key: ${keyStr}}`,
      `{tempo: ${state.bpm}}`,
      `{time: 4/4}`,
      "",
    ];
    for (let r = 0; r < len; r += 4) {
      const cells = [];
      for (let c = 0; c < 4 && r + c < len; c++) {
        cells.push(`[${asciiChordName(state.bars[r + c])}]`);
      }
      lines.push(cells.join("   |   ") + "   |");
    }
    return lines.join("\n") + "\n";
  }

  function buildIrealHtml() {
    const len = loopLen();
    const keyStr = pcName(state.keyRoot).replace(/♭/g, "b").replace(/♯/g, "#") + (isMinorKey(state.scale) ? "-" : "");
    const measures = [];
    for (let i = 0; i < len; i++) measures.push(irealChordName(state.bars[i]) + " ");
    const body = `T44*A{${measures.join("|")}Z`;
    const title = `FM-1 Canon Spine (${keyStr})`;
    const uri = `irealb://${encodeURIComponent(title)}=FM-1=Medium%20Swing=${encodeURIComponent(keyStr)}=n=${encodeURIComponent(body)}`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
      `<body><p><a href="${uri}">${title} — Open in iReal Pro</a></p></body></html>\n`;
  }

  /* ---- Full-State Patch Serialization, Local Auto-Save, Export & Import ---- */
  const PATCH_STORAGE_KEY = "sloop-companion-patch-v2";
  let persistTimer = null;

  function serializeFullPatch() {
    return {
      format: "fm1-canon-patch-v2",
      savedAt: new Date().toISOString(),
      keyRoot: state.keyRoot,
      scale: state.scale,
      useSharps: state.useSharps,
      transposeFollow: state.transposeFollow,
      bpm: state.bpm,
      rate: state.rate,
      loopBars: state.loopBars,
      groove: state.groove,
      swing: state.swing,
      vibe: state.vibe,
      track: state.track,
      previewVoice: synth.voice,
      bars: state.bars.map((b) => ({
        root: b.root, quality: b.quality, ext: b.ext, inv: b.inv, oct: b.oct || 0, pat: b.pat || 0,
        ...(Array.isArray(b.customNotes) ? { customNotes: [...b.customNotes] } : {}),
      })),
      tracks: state.tracks.map((t, i) => ({
        ...t,
        steps: [...t.steps],
        ...(i === 1 || i === 2 ? { barNotes: cloneBarNotes(t.barNotes) } : {}),
        ...(i === 3 && t.lanes ? { lanes: { k: [...t.lanes.k], s: [...t.lanes.s], h: [...t.lanes.h], o: [...t.lanes.o], p: [...t.lanes.p] } } : {}),
      })),
    };
  }

  function applyFullPatch(data, opts = {}) {
    if (!data || !Array.isArray(data.bars) || data.bars.length !== 16) return false;
    state.keyRoot = mod12(Number(data.keyRoot) || 0);
    state.scale = Math.max(0, Math.min(SCALES.length - 1, Number(data.scale) || 0));
    if (typeof data.useSharps === "boolean") state.useSharps = data.useSharps;
    if (typeof data.transposeFollow === "boolean") state.transposeFollow = data.transposeFollow;
    state.bpm = Math.max(40, Math.min(240, Number(data.bpm) || 116));
    state.rate = Math.max(0, Math.min(2, Number(data.rate) || 1));
    state.loopBars = Math.max(0, Math.min(16, Number(data.loopBars) || 8));
    if (typeof data.groove === "string" && StudioAudio?.GROOVES?.[data.groove]) state.groove = data.groove;
    if (typeof data.swing === "number") state.swing = Math.max(0, Math.min(60, data.swing));
    if (typeof data.vibe === "string" && PROG_PRESETS[data.vibe]) state.vibe = data.vibe;
    if (typeof synth !== "undefined") synth.setTempo(state.bpm);
    if (typeof data.track === "number") state.track = Math.max(0, Math.min(3, data.track));
    if (typeof data.previewVoice === "string" && VOICE_MODES_PREVIEW.some((v) => v.id === data.previewVoice)) {
      synth.voice = data.previewVoice;
      const m = VOICE_MODES_PREVIEW.find((v) => v.id === synth.voice);
      if ($("voice-mode-lbl") && m) $("voice-mode-lbl").textContent = m.label;
    }
    if (Array.isArray(data.tracks) && data.tracks.length === 4) {
      state.tracks = data.tracks.map((tr, i) => ({
        ...makeTrackState(i),
        ...tr,
        steps: Array.isArray(tr.steps) && tr.steps.length === 16 ? [...tr.steps] : makeTrackState(i).steps,
        ...(i === 1 || i === 2 ? { barNotes: cloneBarNotes(tr.barNotes) } : {}),
        ...(i === 3 ? { lanes: tr.lanes ? {
          k: [...(tr.lanes.k || Array(16).fill(0))],
          s: [...(tr.lanes.s || Array(16).fill(0))],
          h: [...(tr.lanes.h || Array(16).fill(0))],
          o: [...(tr.lanes.o || Array(16).fill(0))],
          p: [...(tr.lanes.p || Array(16).fill(0))],
        } : makeEmptyDrumLanes() } : {}),
      }));
      if (!data.tracks[3]?.lanes && state.groove) applyGrooveToTracks(state.groove);
      else syncDrumStepsUnion(state.tracks[3]);
    } else {
      // Backwards-compatible v1 spine-only fields
      if (typeof data.chordMode === "number") state.tracks[0].chordMode = Math.max(0, Math.min(7, data.chordMode));
      if (typeof data.strum === "number") state.tracks[0].strum = Math.max(-64, Math.min(63, data.strum));
      if (typeof data.vlead === "number") state.tracks[0].vlead = data.vlead ? 1 : 0;
    }
    state.bars = data.bars.map((b) => ({
      root: typeof b.root === "number" ? b.root : CT_NO_CHORD,
      quality: Math.max(0, Math.min(CT_QUAL.length - 1, Number(b.quality) || 0)),
      ext: Math.max(0, Math.min(CT_EXT.length - 1, Number(b.ext) || 0)),
      inv: Math.max(0, Math.min(3, Number(b.inv) || 0)),
      oct: Math.max(-2, Math.min(2, Number(b.oct) || 0)),
      pat: Math.max(0, Math.min(CT_PAT.length - 1, Number(b.pat) || 0)),
      customNotes: Array.isArray(b.customNotes) ? b.customNotes.map(Number) : null,
    }));
    state.focus = 0;
    state.selectedBars = new Set([0]);
    if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
    if (opts.render !== false) render();
    if (opts.audition) auditionFocus();
    return true;
  }

  function schedulePersistPatch() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      try { localStorage.setItem(PATCH_STORAGE_KEY, JSON.stringify(serializeFullPatch())); } catch {}
    }, 250);
  }

  function restorePersistedPatch() {
    try {
      const raw = localStorage.getItem(PATCH_STORAGE_KEY);
      if (!raw) return false;
      return applyFullPatch(JSON.parse(raw), { render: false, audition: false });
    } catch { return false; }
  }

  function exportCanonJson() {
    const keySlug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
    downloadFile(`fm1-canon-${keySlug}.sloop.json`, JSON.stringify(serializeFullPatch(), null, 2) + "\n", "application/json");
  }

  function importCanonJson(text) {
    try {
      const data = JSON.parse(text);
      pushUndo("Before Load Patch");
      applyFullPatch(data, { render: true, audition: true });
    } catch {}
  }

  /* ---- Universal Song Import (ChordPro, Praise Sheets, MusicXML, MuseScore, MIDI -> A-D Sections + Song Chain) ---- */
  let importedSong = null;
  let activeImportedSlot = 0;

  function mapCanonQualityToFm1(q) {
    // Map canon-theory type_name() -> { quality: 0..18, ext: 0..15 }
    const s = String(q || "M");
    const table = {
      M: [0, 0], "": [0, 0], maj: [0, 0],
      m: [1, 0], min: [1, 0],
      "7": [2, 0], dom7: [2, 0],
      m7: [3, 0], min7: [3, 0],
      maj7: [4, 0], M7: [4, 0],
      sus4: [5, 0], sus: [5, 0],
      dim: [6, 0],
      aug: [7, 0], "+": [7, 0],
      sus2: [8, 0],
      "5": [9, 0],
      "6": [10, 0],
      m6: [11, 0],
      m7b5: [12, 0],
      dim7: [13, 0],
      mmaj7: [14, 0], mM7: [14, 0],
      "7sus4": [15, 0], "9sus4": [15, 1], "13sus4": [15, 6],
      aug7: [16, 0], "7#5": [16, 0],
      augmaj7: [17, 0], "maj7#5": [17, 0],
      "7b5": [18, 0],
      add9: [0, 1], madd9: [1, 1], "6/9": [10, 1],
      "9": [2, 1], m9: [3, 1], maj9: [4, 1],
      "7b9": [2, 2], "7#9": [2, 3],
      "11": [2, 4], m11: [3, 4],
      "7#11": [2, 5], "maj7#11": [4, 5],
      "13": [2, 6], m13: [3, 6], maj13: [4, 6],
      "7b13": [2, 7],
      "7b9b13": [2, 13], "7#9b13": [2, 14],
    };
    const hit = table[s];
    if (hit) return { quality: hit[0], ext: hit[1] };
    if (s.startsWith("m7b5")) return { quality: 12, ext: 0 };
    if (s.startsWith("dim7")) return { quality: 13, ext: 0 };
    if (s.startsWith("dim")) return { quality: 6, ext: 0 };
    if (s.startsWith("aug")) return { quality: 7, ext: 0 };
    if (s.startsWith("maj")) return { quality: 4, ext: s.includes("9") ? 1 : s.includes("13") ? 6 : 0 };
    if (s.startsWith("m")) return { quality: s.includes("7") || s.includes("9") || s.includes("11") ? 3 : 1, ext: s.includes("9") ? 1 : 0 };
    if (s.includes("sus4")) return { quality: s.includes("7") ? 15 : 5, ext: 0 };
    if (s.includes("sus2")) return { quality: 8, ext: 0 };
    if (s.includes("7") || s.includes("9") || s.includes("13")) return { quality: 2, ext: s.includes("b9") ? 2 : s.includes("#9") ? 3 : s.includes("13") ? 6 : s.includes("9") ? 1 : 0 };
    return { quality: 0, ext: 0 };
  }

  function mapArrangedBarToFm1(ab) {
    if (!ab || ab.rest || typeof ab.rootPc !== "number") {
      if (ab?.hold) return { root: CT_HOLD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 };
      return { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 };
    }
    const root = mod12(ab.rootPc);
    const { quality, ext } = mapCanonQualityToFm1(ab.quality);
    let inv = 0;
    if (typeof ab.bassPc === "number" && mod12(ab.bassPc) !== root) {
      const targetBass = mod12(ab.bassPc);
      for (let candInv = 1; candInv <= 3; candInv++) {
        const v = ctVoice({ root, quality, ext, inv: candInv, oct: 0, pat: 0 });
        if (v.bassPc === targetBass) { inv = candInv; break; }
      }
    }
    return { root, quality, ext, inv, oct: 0, pat: 0 };
  }

  function showSongImportView(mode) {
    const showResults = mode === "results" && Boolean(importedSong);
    if ($("song-imp-drop")) $("song-imp-drop").style.display = showResults ? "none" : "flex";
    if ($("song-imp-paste-wrap")) $("song-imp-paste-wrap").style.display = showResults ? "none" : "flex";
    if ($("song-imp-results")) $("song-imp-results").style.display = showResults ? "flex" : "none";
    if (!showResults && $("song-imp-title")) $("song-imp-title").textContent = "IMPORT SONG → FM-1 SECTIONS A–D";
  }

  function openSongImportDrawer(mode = "picker") {
    showSongImportView(mode);
    if (mode === "results" && importedSong) renderSongImportDrawer();
    $("song-import-drawer")?.classList.add("open");
    $("drawer-backdrop")?.classList.add("open");
  }

  function closeSongImportDrawer() {
    $("song-import-drawer")?.classList.remove("open");
    if (!$("setup-drawer")?.classList.contains("open")) {
      $("drawer-backdrop")?.classList.remove("open");
    }
  }

  function renderImportedSectionsBar() {
    const barEl = $("imported-sections-bar");
    if (!barEl) return;
    if (!importedSong || !importedSong.slotSections.some((s) => s !== null)) {
      barEl.classList.add("hidden");
      barEl.innerHTML = "";
      return;
    }
    barEl.classList.remove("hidden");
    const slotNames = ["A", "B", "C", "D"];
    const pills = importedSong.slotSections.map((secIdx, slot) => {
      if (secIdx === null || !importedSong.sections[secIdx]) return "";
      const sec = importedSong.sections[secIdx];
      const on = slot === activeImportedSlot ? " primary" : "";
      return `<button type="button" class="exp-btn${on}" data-imp-slot="${slot}" title="${sec.bars.map((b) => b.symbol).join(" ")}">${slotNames[slot]}: ${sec.label} (${sec.bars.length})</button>`;
    }).join("");
    const chainTxt = importedSong.arrangement
      .map((st) => {
        const sl = importedSong.slotSections.indexOf(st.section);
        return sl >= 0 ? slotNames[sl] : st.label;
      })
      .join(" → ");
    barEl.innerHTML = `<span style="color:var(--label);font-weight:700;">${importedSong.title}</span>${pills}<span style="color:var(--label);margin-left:auto;">CHAIN: ${chainTxt}</span><button type="button" class="exp-btn" id="btn-reopen-imp">SECTIONS</button>`;
    barEl.querySelectorAll("[data-imp-slot]").forEach((btn) => {
      btn.addEventListener("click", () => loadImportedSlot(Number(btn.dataset.impSlot)));
    });
    $("btn-reopen-imp")?.addEventListener("click", () => openSongImportDrawer("results"));
  }

  function loadImportedSlot(slotIdx) {
    if (!importedSong) return;
    const secIdx = importedSong.slotSections[slotIdx];
    if (secIdx === null || !importedSong.sections[secIdx]) return;
    const sec = importedSong.sections[secIdx];
    activeImportedSlot = slotIdx;
    state.keyRoot = mod12(importedSong.keyTonicPc || 0);
    state.scale = importedSong.keyMinor ? 2 : 1; // 1 = MAJOR, 2 = NAT MINOR
    state.bpm = Math.max(40, Math.min(240, Number(importedSong.bpm) || 116));
    state.rate = sec.halfBar ? 0 : 1;
    const bars = Array.from({ length: 16 }, (_, i) =>
      i < sec.bars.length
        ? mapArrangedBarToFm1(sec.bars[i])
        : { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 }
    );
    state.bars = bars;
    state.loopBars = Math.max(1, Math.min(16, sec.bars.length));
    state.focus = 0;
    if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
    renderImportedSectionsBar();
    render();
    auditionFocus();
  }

  function renderSongImportDrawer() {
    if (!importedSong) return;
    const slotNames = ["A", "B", "C", "D"];
    $("song-imp-title").textContent = `IMPORT: ${importedSong.title.toUpperCase()}`;
    $("song-imp-meta").textContent = `KEY: ${importedSong.keyLabel} · ${importedSong.bpm} BPM · ${importedSong.sections.length} UNIQUE SECTION${importedSong.sections.length === 1 ? "" : "S"} · ${importedSong.arrangement.length} SONG STEPS`;
    const warnEl = $("song-imp-warn");
    if (importedSong.warnings?.length) {
      warnEl.style.display = "block";
      warnEl.textContent = importedSong.warnings.join(" · ");
    } else {
      warnEl.style.display = "none";
    }
    const slotsEl = $("song-imp-slots");
    slotsEl.innerHTML = [0, 1, 2, 3].map((slot) => {
      const curIdx = importedSong.slotSections[slot];
      const curSec = curIdx !== null ? importedSong.sections[curIdx] : null;
      const opts = `<option value="-1"${curIdx === null ? " selected" : ""}>— Empty —</option>` +
        importedSong.sections.map((s, idx) =>
          `<option value="${idx}"${curIdx === idx ? " selected" : ""}>${s.label} (${s.bars.length} bars · ×${s.occurrences})</option>`
        ).join("");
      const preview = curSec ? curSec.bars.map((b) => b.symbol).join(" · ") : "No section assigned";
      return `<div style="border:1px solid var(--line);padding:8px;display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <strong style="font-family:var(--mono);min-width:22px;">${slotNames[slot]}</strong>
          <select data-slot-pick="${slot}" style="flex:1;font-family:var(--mono);font-size:11px;padding:3px 6px;">${opts}</select>
          <button type="button" class="exp-btn" data-slot-load="${slot}"${curSec ? "" : " disabled"}>LOAD ${slotNames[slot]}</button>
        </div>
        <div style="font-family:var(--mono);font-size:11px;color:var(--label);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${preview}</div>
      </div>`;
    }).join("");
    slotsEl.querySelectorAll("[data-slot-pick]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const slot = Number(sel.dataset.slotPick);
        const val = Number(sel.value);
        importedSong.slotSections[slot] = val >= 0 ? val : null;
        renderSongImportDrawer();
        renderImportedSectionsBar();
      });
    });
    slotsEl.querySelectorAll("[data-slot-load]").forEach((btn) => {
      btn.addEventListener("click", () => {
        loadImportedSlot(Number(btn.dataset.slotLoad));
        closeSongImportDrawer();
      });
    });
    const chainStr = importedSong.arrangement
      .map((st) => {
        const sl = importedSong.slotSections.indexOf(st.section);
        return sl >= 0 ? `${slotNames[sl]} (${st.label})` : st.label;
      })
      .join(" → ");
    $("song-imp-chain").textContent = `SONG MODE CHAIN: ${chainStr || "—"}`;
  }

  async function importSongBytes(bytes, filename) {
    try {
      const mod = await getCanonWasm();
      if (typeof mod.importSongArrangement !== "function") {
        alert("Canon WASM does not include importSongArrangement yet. Hard-refresh to load the new WASM.");
        return;
      }
      const arr = mod.importSongArrangement(bytes, filename, 4, 16);
      if (!arr || !Array.isArray(arr.sections) || !arr.sections.length) {
        alert(`No chords found in ${filename}.`);
        return;
      }
      const slotSections = [null, null, null, null];
      arr.sections.forEach((s, idx) => {
        if (typeof s.slot === "number" && s.slot >= 0 && s.slot < 4) {
          slotSections[s.slot] = idx;
        }
      });
      importedSong = { ...arr, slotSections };
      renderImportedSectionsBar();
      openSongImportDrawer("results");
    } catch (err) {
      alert(`Could not import ${filename}: ${err?.message || err}`);
    }
  }

  async function importSongFile(file) {
    if (file.name.toLowerCase().endsWith(".json")) {
      importCanonJson(await file.text());
      closeSongImportDrawer();
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await importSongBytes(bytes, file.name);
  }

  function renderSequencer() {
    const grid = $("seq-grid");
    if (!grid) return;
    const len = loopLen();
    const showSpine = state.track === 0;
    const count = showSpine ? len : 16;
    const nextCols = `repeat(${count}, minmax(0, 1fr))`;
    if (grid.style.gridTemplateColumns !== nextCols) grid.style.gridTemplateColumns = nextCols;
    const t = state.tracks[state.track];
    let html = "";
    const stepDiceSvg = `<svg class="dice-ico" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="1.75" y="1.75" width="12.5" height="12.5" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.45"></rect><circle cx="5.2" cy="5.2" r="1.15" fill="currentColor"></circle><circle cx="10.8" cy="5.2" r="1.15" fill="currentColor"></circle><circle cx="8" cy="8" r="1.15" fill="currentColor"></circle><circle cx="5.2" cy="10.8" r="1.15" fill="currentColor"></circle><circle cx="10.8" cy="10.8" r="1.15" fill="currentColor"></circle></svg>`;
    const refBar = state.playing && state.playBar >= 0 ? (state.playBar % len) : (state.focus % len);
    for (let i = 0; i < count; i++) {
      const bar = state.bars[i];
      const foc = showSpine ? (i === state.focus ? " focus" : "") : (i === state.recStep ? " focus" : "");
      const msel = showSpine && state.selectedBars.size > 1 && state.selectedBars.has(i) ? " multi-sel" : "";
      const ply = showSpine
        ? (state.playing && i === state.playBar ? " playing" : "")
        : (state.playing && i === state.playStep16 ? " playing" : "");
      if (showSpine) {
        const has = bar.root < 12 ? " has-note" : (bar.root === CT_HOLD ? " is-hold" : "");
        const ch = formatBarName(bar);
        const rn = bar.root < 12 ? formatRoman(bar, state.keyRoot) : (bar.root === CT_HOLD ? "hold" : "");
        const pt = CT_PAT[bar.pat] || CT_PAT[0];
        let pips = "";
        for (let bt = 0; bt < 4; bt++) {
          const cls = ((pt.hit >> bt) & 1) ? "hit" : (((pt.tie >> bt) & 1) ? "tie" : "");
          pips += `<i class="${cls}"></i>`;
        }
        html += `<div class="step-cell${foc}${msel}${ply}${has}" data-step="${i}">` +
          `<div class="step-num">${i + 1}</div>` +
          `<button class="step-dice dice-btn" type="button" data-step-shuffle="${i}" title="Shuffle Bar ${i + 1} chord (Cmd+Z to undo)" aria-label="Shuffle Bar ${i + 1} chord">${stepDiceSvg}</button>` +
          `<div class="step-ch">${ch}</div>` +
          `<div class="step-rn">${rn}</div>` +
          `<div class="step-foot"><span class="step-dot"></span><span class="step-pips">${pips}</span></div>` +
          `</div>`;
      } else {
        let lbl = "—";
        let active = false;
        if (state.track === 3) {
          const lanes = t.lanes;
          const tags = [];
          if (lanes) {
            for (const ln of DRUM_LANES) if (lanes[ln.id]?.[i] > 0) tags.push(ln.short);
          }
          active = tags.length > 0;
          lbl = active ? tags.slice(0, 3).join("·") : "—";
        } else {
          const ev = getTrackStepEvent(state.track, refBar, i);
          if (ev) {
            active = true;
            lbl = spellMidi(ev.midi).name;
          } else {
            // Check if this step is held by a custom tie from an earlier step in refBar
            const customBar = t.barNotes && t.barNotes[refBar];
            if (Array.isArray(customBar)) {
              for (let p = i - 1; p >= 0; p--) {
                if (customBar[p] && p + (customBar[p].d || 2) > i) { lbl = "··"; break; }
              }
            }
          }
        }
        const has = active ? " has-note" : "";
        html += `<div class="step-cell${foc}${ply}${has}" data-step="${i}" title="${TRACK_TITLES[state.track]} Step ${i + 1} (click to toggle)">` +
          `<div class="step-num">${i + 1}</div>` +
          `<div class="step-trk-lbl">${lbl}</div>` +
          `<div class="step-foot"><span class="step-dot"></span></div>` +
          `</div>`;
      }
    }
    setHtmlIfChanged(grid, html);
    const barsInp = $("val-bars-ctl");
    if (barsInp && document.activeElement !== barsInp) barsInp.value = String(len);
    if ($("btn-rate-cycle")) $("btn-rate-cycle").textContent = CT_RATES[state.rate].name;
  }

  function render() {
    const t = state.tracks[state.track];
    const bar = state.bars[state.focus];
    const eff = effectiveBar(state.focus);
    const isChord = state.view === "chord";
    const activeLens = state.playmode ? state.playLens : state.view;
    const isConv = state.playmode || state.view === "score" || state.view === "midi";

    // Playmode frame & HUD
    $("app-root")?.classList.toggle("playmode", state.playmode);
    $("pm-hud")?.classList.toggle("hidden", !state.playmode);
    if (state.playmode) {
      document.querySelectorAll("[data-pm-lens]").forEach((b) => {
        b.classList.toggle("active", b.dataset.pmLens === state.playLens);
      });
      if ($("pm-play")) {
        $("pm-play").textContent = state.playing ? "STOP" : "PLAY";
        $("pm-play").classList.toggle("play-on", state.playing);
      }
    }

    // Guard: non-chord tracks (2 BASS, 3 ARP, 4 DRUM) hide the CHORD tab and never stay in CHORD view
    if (state.track !== 0 && state.view === "chord") state.view = "midi";
    $("tab-chord")?.classList.toggle("hidden", state.track !== 0);
    document.querySelector('[data-mob-view="chord"]')?.classList.toggle("hidden", state.track !== 0);

    // Header & view tabs
    $("tab-chord").classList.toggle("active", state.view === "chord");
    $("tab-synth").classList.toggle("active", state.view === "synth");
    $("tab-score").classList.toggle("active", state.view === "score");
    $("tab-midi").classList.toggle("active", state.view === "midi");
    $("tab-chord").setAttribute("aria-selected", String(state.view === "chord"));
    $("tab-synth").setAttribute("aria-selected", String(state.view === "synth"));
    $("tab-score").setAttribute("aria-selected", String(state.view === "score"));
    $("tab-midi").setAttribute("aria-selected", String(state.view === "midi"));
    $("upper-controls").classList.toggle("hidden", isConv);
    $("upper-controls").classList.toggle("with-rail", state.view === "synth");
    $("rail-col")?.classList.toggle("hidden", state.view !== "synth");
    $("conv-stage").classList.toggle("hidden", !isConv);
    if (isConv) {
      const showDrumMatrix = activeLens === "midi" && !state.playmode && state.track === 3;
      $("score-scroll").classList.toggle("hidden", activeLens !== "score");
      $("roll-wrap").classList.toggle("hidden", activeLens !== "midi" || showDrumMatrix);
      $("drum-wrap")?.classList.toggle("hidden", !showDrumMatrix);
      $("play-vis")?.classList.toggle("hidden", activeLens !== "quiet");
      document.querySelectorAll("[data-only]").forEach((el) => {
        const only = el.dataset.only;
        const hideNonChordSteppers = only === "midi" && state.track !== 0 && el.classList.contains("scope-bar");
        el.classList.toggle("hidden", only !== activeLens || hideNonChordSteppers);
      });
      const showTrkCell = activeLens === "midi" && !state.playmode && state.track !== 0;
      $("conv-trk-cell")?.classList.toggle("hidden", !showTrkCell);
      if (showTrkCell && $("conv-trk-lbl")) {
        const isMel = state.track === 1 || state.track === 2;
        const customOn = isMel && trackHasCustomNotes(state.track);
        const modeTag = isMel ? (customOn ? " · CUSTOM" : " · AUTO") : "";
        $("conv-trk-lbl").textContent = `${TRACK_TITLES[state.track]?.toUpperCase() || "TRACK PATTERN"}${modeTag}`;
        const autoBtn = $("btn-conv-auto-trk");
        if (autoBtn) {
          autoBtn.classList.toggle("hidden", !isMel);
          autoBtn.classList.toggle("on", isMel && !customOn);
          autoBtn.textContent = customOn ? "RESET TO AUTO" : "AUTO CHORD";
        }
      }
      if ($("btn-score-sys")) $("btn-score-sys").textContent = `${state.scorePerSys} / SYS`;
      // Update inline chord control strip in Score / MIDI views
      const octVal = Math.max(-2, Math.min(2, Number(bar.oct) || 0));
      $("conv-vlead").textContent = t.vlead ? "VLEAD" : "VLEAD OFF";
      $("conv-vlead").classList.toggle("on", Boolean(t.vlead));
      $("conv-acc").textContent = state.useSharps ? "♯" : "♭";
      $("conv-acc").classList.toggle("on", state.useSharps);
      $("cv-root").textContent = bar.root < 12 ? pcName(bar.root) : (bar.root === CT_HOLD ? "==" : "—");
      $("cv-qual").textContent = bar.root < 12 ? CT_QUAL[bar.quality].short : "—";
      $("cv-ext").textContent = bar.root < 12 ? CT_EXT[bar.ext].name : "—";
      $("cv-inv").textContent = bar.root < 12 ? CT_INV[bar.inv] : "—";
      $("cv-oct").textContent = bar.root < 12 ? (octVal > 0 ? `+${octVal}` : String(octVal)) : "—";
      if (activeLens === "score") renderScore();
      else if (activeLens === "midi") renderPianoRoll();
      else renderPlayVis();
    }
    renderHeaderChord(eff || bar);

    // Top row: Sound/Key Transpose + 5 dials
    const selCount = state.selectedBars.size;
    $("app-root")?.classList.toggle("is-multi", isChord && selCount > 1);
    const shuffleLbl = selCount > 1 ? `SHUFFLE ${selCount} BARS` : "SHUFFLE ALL";
    document.querySelectorAll(".shuffle-all-lbl").forEach((el) => { el.textContent = shuffleLbl; });
    updateUndoBtn();
    const barScopeLabel = isChord ? (selCount > 1 ? `${selCount} BARS` : `BAR ${state.focus + 1}`) : "TRK";
    document.querySelectorAll("[data-scope-bar]").forEach((el) => { el.textContent = barScopeLabel; });
    const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
    const setAttr = (el, k, v) => { if (el && el.getAttribute(k) !== v) el.setAttribute(k, v); };
    const setClass = (el, c, on) => { if (el && el.classList.contains(c) !== Boolean(on)) el.classList.toggle(c, Boolean(on)); };
    ["cell-d0", "cell-d1", "cell-d2", "cell-d3", "cell-d4", "cell-b3", "row-seg0"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      setClass(el, "scope-global", !isChord);
      setClass(el, "scope-bar", isChord);
    });

    $("cell-sound")?.classList.toggle("hidden", !isChord);
    if (isChord) {
      $("lbl-sound").textContent = "KEY · SONG";
      $("val-sound").textContent = `${pcName(state.keyRoot)} ${SCALES[state.scale].name}`;
      $("sel-scale").value = String(state.scale);
      $("sel-scale").classList.remove("hidden");
      $("key-toggles").classList.remove("hidden");
      $("key-dial-row").querySelector("[data-dial-drag='key']").classList.remove("hidden");
      $("btn-acc").textContent = state.useSharps ? "♯" : "♭";
      $("btn-acc").classList.toggle("on", state.useSharps);
      $("btn-follow").textContent = state.transposeFollow ? "FOLLOW" : "STAY";
      $("btn-follow").classList.toggle("on", state.transposeFollow);
      setDialAngle($("cell-sound"), state.keyRoot / 11);

      $("lbl-d0").textContent = "ROOT";
      $("lbl-d1").textContent = "QUAL";
      $("lbl-d2").textContent = "EXT";
      $("lbl-d3").textContent = "INV";
      $("lbl-d4").textContent = "OCT";

      // Show Old-Growth discrete controls in CHORD view; hide analog knobs
      for (let i = 0; i < 5; i++) {
        $(`disc-d${i}`)?.classList.remove("hidden");
        $(`knob-d${i}`)?.classList.add("hidden");
      }

      // Refresh root picker labels only when empty or accidental spelling (♭/♯) changed
      const pickRoot = $("pick-root");
      if (pickRoot) {
        const curRootVal = String(bar.root);
        const rootModeKey = state.useSharps ? "sharp" : "flat";
        if (pickRoot.options.length !== 14 || (pickRoot.dataset.accMode && pickRoot.dataset.accMode !== rootModeKey)) {
          pickRoot.innerHTML = Array.from({ length: 12 }, (_, pc) => `<option value="${pc}">${pcName(pc)}</option>`).join("") +
            `<option value="${CT_HOLD}">== HOLD</option><option value="${CT_NO_CHORD}">— REST</option>`;
        }
        pickRoot.dataset.accMode = rootModeKey;
        if (pickRoot.value !== curRootVal) pickRoot.value = curRootVal;
      }
      if ($("pick-qual")) $("pick-qual").value = String(bar.quality);
      if ($("pick-ext")) $("pick-ext").value = String(bar.ext);

      const octVal = Math.max(-2, Math.min(2, Number(bar.oct) || 0));
      $("seg-inv")?.querySelectorAll("[data-inv]").forEach((b) => {
        b.classList.toggle("active", bar.root < 12 && Number(b.dataset.inv) === bar.inv);
      });
      $("seg-oct")?.querySelectorAll("[data-oct]").forEach((b) => {
        b.classList.toggle("active", bar.root < 12 && Number(b.dataset.oct) === octVal);
      });
    } else {
      $("lbl-sound").textContent = "SOUND · TRK";
      $("val-sound").textContent = ENGINES[t.engine] || "ANALOG";
      $("sel-scale").classList.add("hidden");
      $("key-toggles").classList.add("hidden");
      $("key-dial-row").querySelector("[data-dial-drag='key']").classList.add("hidden");

      // Show continuous analog rotary knobs in SYNTH view; hide discrete chord pickers
      for (let i = 0; i < 5; i++) {
        $(`disc-d${i}`)?.classList.add("hidden");
        $(`knob-d${i}`)?.classList.remove("hidden");
      }

      $("lbl-d0").textContent = "P1";
      $("lbl-d1").textContent = "P2";
      $("lbl-d2").textContent = "FILTER";
      $("lbl-d3").textContent = "RES";
      $("lbl-d4").textContent = "GLIDE";

      $("val-d0").textContent = t.p1;
      $("val-d1").textContent = t.p2;
      $("val-d2").textContent = t.flt;
      $("val-d3").textContent = t.res;
      $("val-d4").textContent = t.glide;

      setDialAngle($("cell-d0"), t.p1 / 127);
      setDialAngle($("cell-d1"), t.p2 / 127);
      setDialAngle($("cell-d2"), t.flt / 127);
      setDialAngle($("cell-d3"), t.res / 127);
      setDialAngle($("cell-d4"), t.glide / 127);
    }

    // Active highlight only on rotary knob cells (not discrete chord picker cells)
    document.querySelectorAll("[data-dial]").forEach((el) => {
      const isDiscChordCell = isChord && ["d0", "d1", "d2", "d3", "d4"].includes(el.dataset.dial);
      el.classList.toggle("active-red", !isDiscChordCell && el.dataset.dial === state.selectedDial);
    });

    // Middle row & shared 10-pattern Rhythm Strip (shown only on Track 1 CHORD/SCORE/MIDI; hidden on SYNTH or Tracks 2-4)
    const showRhythm = state.track === 0 && state.view !== "synth";
    $("panel-chord").classList.toggle("hidden", !isChord);
    $("panel-env").classList.toggle("hidden", isChord);
    $("rhythm-strip")?.classList.toggle("hidden", !showRhythm);
    $("seq-section")?.classList.toggle("hidden", state.view === "score" || (state.view === "midi" && state.track === 3));
    $("row-lfo")?.classList.toggle("hidden", state.view !== "synth");
    if (showRhythm) renderRhythmStrip();
    if (isChord) {
      if ($("btn-chord-vlead")) {
        $("btn-chord-vlead").textContent = t.vlead ? "VLEAD ON" : "VLEAD OFF";
        $("btn-chord-vlead").classList.toggle("active", Boolean(t.vlead));
      }
      renderSuggestions();
    } else if (state.view === "synth") {
      renderEnvelope();
      $("val-b0").textContent = t.lfoDepth;
      $("val-b1").textContent = t.lfoRate;
      $("val-b2").textContent = LFO_DESTS[t.lfoDest];
      $("dot-b2").classList.toggle("on", t.lfoDepth > 0);
      $("val-b3").textContent = LFO_WAVES[t.lfoWave];
      setDialAngle($("cell-b0"), t.lfoDepth / 127);
      setDialAngle($("cell-b1"), t.lfoRate / 127);
      renderRhythmIcon();
    }

    // Compact yellow-framed MIX dials (DLY, REV, PAN, LEVEL)
    $("val-fx1").textContent = t.fx1;
    $("val-fx2").textContent = t.fx2;
    $("val-pan").textContent = t.pan === 0 ? "C" : (t.pan < 0 ? `L${-t.pan}` : `R${t.pan}`);
    $("val-level").textContent = t.level;
    setDialAngle($("cell-fx1"), t.fx1 / 127);
    setDialAngle($("cell-fx2"), t.fx2 / 127);
    setDialAngle($("cell-pan"), (t.pan + 64) / 127, true);
    setDialAngle($("cell-level"), t.level / 127);

    // Sync XY pad resting crosshair X to current track Filter cutoff
    const fltPct = Math.max(5, Math.min(95, Math.round(((t.flt - 20) / 107) * 100)));
    if ($("touch-reticle") && !$("touch-pad")?.classList.contains("active")) {
      $("touch-reticle").style.left = `${fltPct}%`;
      if ($("touch-axis-y")) $("touch-axis-y").style.left = `${fltPct}%`;
    }
    if ($("sel-engine")) $("sel-engine").value = String(t.engine);
    if ($("sel-voice"))  $("sel-voice").value  = String(t.voice);
    if ($("sel-quant"))  $("sel-quant").value  = String(t.quant);

    // Sequencer + footer
    renderSequencer();

    // Bottom hardware bar
    setText($("bpm-status"), `${state.bpm} BPM`);
    setDialAngle($("cell-bpm"), (state.bpm - 40) / 200);
    $("btn-play").classList.toggle("play-on", state.playing);
    setText($("btn-play"), state.playing ? "STOP" : "PLAY");
    $("btn-rec").classList.toggle("rec-on", state.recArmed);
    $("btn-keys-toggle")?.classList.toggle("live", state.keysOpen);
    $("play-keys-dock")?.classList.toggle("hidden", !state.keysOpen || state.playmode);
    $("pk-rec-badge")?.classList.toggle("hidden", !state.recArmed);
    if (state.keysOpen && !state.playmode) renderPlayKeys();
    const grvObj = StudioAudio?.GROOVES?.[state.groove];
    const grvLbl = grvObj ? `GROOVE: ${grvObj.name}` : "GROOVE: OFF";
    if ($("btn-groove")) {
      $("btn-groove").textContent = grvLbl;
      $("btn-groove").classList.toggle("on", state.groove !== "off");
    }
    if ($("btn-conv-groove")) {
      $("btn-conv-groove").textContent = grvLbl;
      $("btn-conv-groove").classList.toggle("on", state.groove !== "off");
    }
    if ($("sel-vibe")) $("sel-vibe").value = state.vibe;
    if ($("sel-prog")) $("sel-prog").value = state.vibe;
    if ($("sel-groove")) $("sel-groove").value = state.groove;
    if ($("inp-swing")) $("inp-swing").value = String(state.swing);
    document.querySelectorAll(".trk-btn").forEach((b) => {
      const idx = Number(b.dataset.trk);
      b.classList.toggle("active", idx === state.track);
      b.classList.toggle("muted", Boolean(state.tracks[idx]?.mute));
    });
    syncMobileUI();
    scheduleCanonSync();
    schedulePersistPatch();
  }

  function syncMobileUI() {
    document.body.dataset.view = state.view;
    const isChord = state.view === "chord";
    const sculptBtn = $("mob-btn-sculpt");
    if (sculptBtn) {
      sculptBtn.classList.toggle("hidden", !isChord);
      sculptBtn.classList.toggle("active", document.body.classList.contains("mob-sculpt-open"));
    }
    if (!isChord) document.body.classList.remove("mob-sculpt-open");
    const sculptTitle = $("mob-sculpt-title");
    if (sculptTitle) sculptTitle.textContent = `SCULPT BAR ${state.focus + 1} · ${pcName(state.keyRoot)} ${SCALES[state.scale]?.name || ""}`;
    const mobUndo = $("mob-btn-undo");
    if (mobUndo) mobUndo.disabled = undoStack.length === 0;
    const mobPlay = $("mob-btn-play");
    if (mobPlay) mobPlay.classList.toggle("play-on", state.playing);
    const mobPlayIco = $("mob-play-ico");
    if (mobPlayIco) {
      mobPlayIco.innerHTML = state.playing
        ? `<rect x="2.5" y="2.5" width="9" height="9" fill="currentColor"/>`
        : `<polygon points="3,2 12,7 3,12" fill="currentColor"/>`;
    }
    const mobPlayLbl = $("mob-play-lbl");
    if (mobPlayLbl) mobPlayLbl.textContent = state.playing ? "STOP" : "PLAY";
    const mobBpmLbl = $("mob-bpm-lbl");
    if (mobBpmLbl) mobBpmLbl.textContent = `${state.bpm} BPM`;
    const mobVoiceLbl = $("mob-voice-lbl");
    if (mobVoiceLbl && $("voice-mode-lbl")) mobVoiceLbl.textContent = $("voice-mode-lbl").textContent;
    const mobModeLbl = $("mob-mode-lbl");
    if (mobModeLbl) mobModeLbl.textContent = state.view.toUpperCase();
    const mobModeBtn = $("mob-btn-mode");
    if (mobModeBtn) mobModeBtn.classList.toggle("active", Boolean($("mob-mode-sheet")?.classList.contains("open")));
    const mobRhyLbl = $("mob-rhy-lbl");
    if (mobRhyLbl) mobRhyLbl.textContent = (CT_PAT[state.bars[state.focus]?.pat] || CT_PAT[0]).name;
    const mobRhyBtn = $("mob-btn-rhythm");
    if (mobRhyBtn) mobRhyBtn.classList.toggle("active", Boolean(state.rhythmOpen));
    const mobGrvBtn = $("mob-btn-groove");
    if (mobGrvBtn) {
      const g = StudioAudio?.GROOVES?.[state.groove];
      mobGrvBtn.textContent = g ? `GROOVE: ${g.name}` : "GROOVE: OFF";
      mobGrvBtn.classList.toggle("active", state.groove !== "off");
    }
    const mobKeysBtn = $("mob-btn-keys");
    if (mobKeysBtn) mobKeysBtn.classList.toggle("active", state.keysOpen);
    const mobShufLbl = $("mob-shuffle-lbl");
    if (mobShufLbl) mobShufLbl.textContent = state.selectedBars.size > 1 ? `SHUFFLE (${state.selectedBars.size})` : "SHUFFLE";
    const mobPad = $("mob-btn-pad");
    if (mobPad) mobPad.classList.toggle("active", Boolean($("rail-col")?.classList.contains("mobile-open")));
    document.querySelectorAll("[data-mob-view]").forEach((tab) => {
      const on = tab.dataset.mobView === state.view;
      tab.classList.toggle("active", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll(".mob-q-trk").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.mobTrk) === state.track);
    });
    const qBars = $("mob-q-bars-val");
    if (qBars) qBars.textContent = `${loopLen()} BARS`;
    const qRate = $("mob-q-rate");
    if (qRate) qRate.textContent = CT_RATES[state.rate].name;
    const qRec = $("mob-q-rec");
    if (qRec) qRec.classList.toggle("active", state.recArmed);
    const qTheme = $("mob-q-theme");
    if (qTheme) {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      qTheme.textContent = isDark ? "LIGHT THEME" : "DARK THEME";
    }
    const qMidi = $("mob-q-midi");
    if (qMidi && $("midi-status")) {
      qMidi.textContent = $("midi-status").textContent || "CONNECT";
      qMidi.classList.toggle("accent", Boolean($("btn-midi")?.classList.contains("connected")));
    }
  }

  /* ---- 50-Step Undo / Redo Stack with Version Preview (Cmd/Ctrl+Z · Cmd/Ctrl+Shift+Z) ---- */
  const UNDO_MAX = 50;
  const undoStack = [];
  const redoStack = [];
  let undoPopOpen = false;

  function formatProgressionPreview(bars, len) {
    const n = Math.max(1, Math.min(len || 8, bars.length));
    const names = [];
    for (let i = 0; i < Math.min(n, 6); i++) names.push(formatBarName(bars[i]));
    return names.join(" · ") + (n > 6 ? " …" : "");
  }

  function takeSnapshot() {
    return JSON.stringify({
      keyRoot: state.keyRoot,
      scale: state.scale,
      loopBars: state.loopBars,
      focus: state.focus,
      bars: state.bars.map((b) => ({
        root: b.root, quality: b.quality, ext: b.ext, inv: b.inv, oct: b.oct, pat: b.pat,
        customNotes: Array.isArray(b.customNotes) ? [...b.customNotes] : null,
      })),
      trkSteps: [1, 2, 3].map((i) => [...state.tracks[i].steps]),
      trkBarNotes: [1, 2].map((i) => cloneBarNotes(state.tracks[i].barNotes)),
      drumLanes: state.tracks[3]?.lanes ? {
        k: [...state.tracks[3].lanes.k], s: [...state.tracks[3].lanes.s],
        h: [...state.tracks[3].lanes.h], o: [...state.tracks[3].lanes.o], p: [...state.tracks[3].lanes.p],
      } : null,
    });
  }

  function applySnapshot(raw) {
    try {
      const s = JSON.parse(raw);
      state.keyRoot = s.keyRoot;
      state.scale = s.scale;
      state.loopBars = s.loopBars;
      state.focus = Math.max(0, Math.min(15, s.focus || 0));
      state.selectedBars = new Set([state.focus]);
      state.bars = s.bars;
      if (Array.isArray(s.trkSteps) && s.trkSteps.length === 3) {
        [1, 2, 3].forEach((ti, idx) => { if (Array.isArray(s.trkSteps[idx])) state.tracks[ti].steps = [...s.trkSteps[idx]]; });
      }
      if (Array.isArray(s.trkBarNotes) && s.trkBarNotes.length === 2) {
        state.tracks[1].barNotes = cloneBarNotes(s.trkBarNotes[0]);
        state.tracks[2].barNotes = cloneBarNotes(s.trkBarNotes[1]);
      }
      if (s.drumLanes && state.tracks[3]) {
        state.tracks[3].lanes = s.drumLanes;
        syncDrumStepsUnion(state.tracks[3]);
      }
      auditionFocus();
      render();
    } catch {}
  }

  function renderUndoPopover() {
    const pop = $("undo-popover");
    const list = $("undo-pop-list");
    const redoBtn = $("btn-redo-pop");
    const histBtn = $("btn-undo-hist");
    if (!pop || !list) return;
    pop.classList.toggle("hidden", !undoPopOpen);
    histBtn?.setAttribute("aria-expanded", String(undoPopOpen));
    if (redoBtn) redoBtn.classList.toggle("hidden", redoStack.length === 0);
    if (!undoPopOpen) return;

    const curPreview = formatProgressionPreview(state.bars, loopLen());
    const rows = [
      `<div class="undo-item current">` +
        `<div class="undo-item-top"><span>CURRENT</span><span class="undo-item-tag">${pcName(state.keyRoot)} ${SCALES[state.scale].name}</span></div>` +
        `<div class="undo-item-chords">${curPreview}</div>` +
      `</div>`,
    ];
    for (let i = undoStack.length - 1; i >= 0; i--) {
      const entry = undoStack[i];
      const agoSec = Math.max(0, Math.round((Date.now() - entry.time) / 1000));
      const agoTxt = agoSec < 10 ? "now" : (agoSec < 60 ? `${agoSec}s` : `${Math.round(agoSec / 60)}m`);
      rows.push(
        `<button class="undo-item" type="button" data-undo-idx="${i}">` +
          `<div class="undo-item-top"><span>${entry.label}</span><span class="undo-item-tag">${agoTxt}</span></div>` +
          `<div class="undo-item-chords">${entry.preview}</div>` +
        `</button>`
      );
    }
    list.innerHTML = rows.join("");
  }

  function updateUndoBtn() {
    const hasUndo = undoStack.length > 0;
    const hasAny = hasUndo || redoStack.length > 0;
    if ($("btn-undo")) $("btn-undo").disabled = !hasUndo;
    if ($("btn-undo-hist")) $("btn-undo-hist").disabled = !hasAny;
    if (!hasAny) undoPopOpen = false;
    if (undoPopOpen) renderUndoPopover();
  }

  function pushUndo(label = "Edit") {
    const snap = takeSnapshot();
    if (undoStack.length && undoStack[undoStack.length - 1].snap === snap) return;
    undoStack.push({
      snap,
      label,
      preview: formatProgressionPreview(state.bars, loopLen()),
      time: Date.now(),
    });
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0;
    updateUndoBtn();
  }

  function undo() {
    if (!undoStack.length) return;
    const prev = undoStack.pop();
    redoStack.push({
      snap: takeSnapshot(),
      label: prev.label,
      preview: formatProgressionPreview(state.bars, loopLen()),
      time: Date.now(),
    });
    applySnapshot(prev.snap);
  }

  function redo() {
    if (!redoStack.length) return;
    const next = redoStack.pop();
    undoStack.push({
      snap: takeSnapshot(),
      label: next.label,
      preview: formatProgressionPreview(state.bars, loopLen()),
      time: Date.now(),
    });
    applySnapshot(next.snap);
  }

  function jumpToUndo(targetIdx) {
    if (targetIdx < 0 || targetIdx >= undoStack.length) return;
    redoStack.push({
      snap: takeSnapshot(),
      label: "Before Jump",
      preview: formatProgressionPreview(state.bars, loopLen()),
      time: Date.now(),
    });
    const entry = undoStack[targetIdx];
    undoStack.length = targetIdx;
    undoPopOpen = false;
    applySnapshot(entry.snap);
  }

  /* ---- Magic Canon Chord Shuffle (single bar, multi-selection, or full Spine) ---- */
  function animateDice(btn) {
    if (!btn) return;
    btn.classList.remove("rolling");
    void btn.offsetWidth;
    btn.classList.add("rolling");
    setTimeout(() => btn.classList.remove("rolling"), 380);
  }

  function pickWeightedSuggestion(cands, isBarZero) {
    if (!cands.length) return null;
    if (isBarZero) {
      const anchors = cands.filter((c) => c.tier !== "bold" && (c.root === state.keyRoot || c.tier === "safe"));
      if (anchors.length) return anchors[Math.floor(Math.random() * Math.min(6, anchors.length))];
    }
    const safe  = cands.filter((c) => c.tier === "safe");
    const color = cands.filter((c) => c.tier === "color");
    const bold  = cands.filter((c) => c.tier === "bold");
    const r = Math.random();
    const pool = (r < 0.55 && safe.length) ? safe
      : (r < 0.88 && color.length) ? color
      : (bold.length ? bold : (color.length ? color : safe));
    const topN = Math.max(1, Math.min(pool.length, 8));
    return pool[Math.floor(Math.random() * topN)];
  }

  function shuffleBars(indices, btnEl) {
    const lbl = indices.length === 1
      ? `Before Shuffle Bar ${indices[0] + 1}`
      : (indices.length === loopLen() ? `Before Shuffle All (${indices.length} bars)` : `Before Shuffle ${indices.length} Bars`);
    pushUndo(lbl);
    animateDice(btnEl);
    const sorted = [...indices].sort((a, b) => a - b);
    const fullSpine = sorted.length > 1;
    for (const bi of sorted) {
      const prev = bi > 0 ? effectiveBar(bi - 1) : null;
      const cur = state.bars[bi];
      const raw = buildSuggestions(state.bars, bi, state.keyRoot, state.scale);
      let cands = raw.filter((c) => !(c.root === cur.root && c.quality === cur.quality && (c.ext || 0) === (cur.ext || 0)));
      if (prev && cands.length > 3) {
        const noDup = cands.filter((c) => !(c.root === prev.root && c.quality === prev.quality));
        if (noDup.length) cands = noDup;
      }
      const pick = pickWeightedSuggestion(cands.length ? cands : raw, fullSpine && bi === 0);
      if (pick) {
        state.bars[bi] = {
          ...state.bars[bi],
          root: pick.root,
          quality: pick.quality,
          ext: pick.ext || 0,
          inv: 0,
          customNotes: null,
        };
      }
    }
    auditionFocus();
    render();
  }

  function shuffleSpineOrSelection(btnEl) {
    const indices = state.selectedBars.size > 1
      ? targetBarIndices()
      : Array.from({ length: loopLen() }, (_, i) => i);
    shuffleBars(indices, btnEl);
  }

  /* ---- Playmode (Full-Screen Score · Full-Screen MIDI · Quiet Visualizer + Auto-Hiding HUD) ---- */
  let pmHudTimer = null;
  let visRaf = 0;

  function wakePlayHud() {
    const hud = $("pm-hud");
    if (!hud || !state.playmode) return;
    hud.classList.remove("idle");
    if (pmHudTimer) clearTimeout(pmHudTimer);
    pmHudTimer = setTimeout(() => {
      if (state.playmode) hud.classList.add("idle");
    }, 2200);
  }

  function renderPlayVis() {
    if (!$("play-vis")) return;
    const len = loopLen();
    const bi = (state.playing && state.playBar >= 0) ? (state.playBar % len) : Math.min(state.focus, len - 1);
    const nextBi = (bi + 1) % len;
    const raw = state.bars[bi];
    const eff = effectiveBar(bi);
    const nextRaw = state.bars[nextBi];
    const q = eff && eff.root < 12 ? CT_QUAL[eff.quality] : null;
    const rn = eff && eff.root < 12 ? formatRoman(eff, state.keyRoot) : (raw?.root === CT_HOLD ? "HOLD" : "REST");
    const voiced = voiceSpineBar(bi).notes;

    $("vis-meta").textContent = `${pcName(state.keyRoot)} ${SCALES[state.scale].name} · ${state.bpm} BPM · BAR ${bi + 1} / ${len}`;
    $("vis-chord").textContent = formatBarName(eff || raw);
    const rnEl = $("vis-roman");
    rnEl.textContent = rn;
    rnEl.className = `vis-roman${q ? ` f-${q.fam}` : ""}`;
    $("vis-notes").textContent = voiced.length ? voiced.map((n) => spellMidi(n).name).join(" · ") : "—";
    $("vis-next").innerHTML = `NEXT <strong>${formatBarName(effectiveBar(nextBi) || nextRaw)}</strong>`;

    const barsEl = $("vis-bars");
    barsEl.innerHTML = Array.from({ length: len }, (_, i) => {
      const cls = (state.playing && i === bi) ? " playing" : (i === bi ? " focus" : "");
      return `<div class="vis-bar-seg${cls}" data-vis-bar="${i}" title="Bar ${i + 1}: ${formatBarName(state.bars[i])}"></div>`;
    }).join("");
  }

  function startVisWave() {
    if (visRaf) return;
    const canvas = $("vis-canvas");
    if (!canvas) return;
    const g = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const buf = new Uint8Array(256);
    let phase = 0;

    const frame = () => {
      if (!state.playmode || state.playLens !== "quiet") {
        visRaf = 0;
        return;
      }
      g.clearRect(0, 0, w, h);
      let hasSig = false;
      if (synth.analyser && synth.ctx && synth.ctx.state === "running") {
        synth.analyser.getByteTimeDomainData(buf);
        for (let i = 0; i < buf.length; i++) {
          if (Math.abs(buf[i] - 128) > 1) { hasSig = true; break; }
        }
      }
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      g.beginPath();
      g.lineWidth = hasSig ? 2.6 : 1.8;
      g.strokeStyle = hasSig
        ? (isDark ? "#e8be5a" : "#8a5c00")
        : (isDark ? "rgba(239, 233, 222, 0.28)" : "rgba(36, 29, 20, 0.24)");
      if (hasSig) {
        for (let i = 0; i < buf.length; i++) {
          const u = i / (buf.length - 1);
          const env = Math.sin(u * Math.PI); // soft tapered ends
          const v = ((buf[i] - 128) / 128) * 2.4;
          const x = u * w;
          const y = h * 0.5 + Math.max(-1, Math.min(1, v)) * (h * 0.42) * env;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
      } else {
        phase += state.playing ? 0.045 : 0.015;
        const amp = state.playing ? h * 0.16 : h * 0.08;
        for (let i = 0; i <= 120; i++) {
          const u = i / 120;
          const env = Math.sin(u * Math.PI);
          const x = u * w;
          const y = h * 0.5 + (Math.sin(u * Math.PI * 4 + phase) * 0.65 + Math.sin(u * Math.PI * 2 - phase * 0.6) * 0.35) * amp * env;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
      }
      g.stroke();
      visRaf = requestAnimationFrame(frame);
    };
    visRaf = requestAnimationFrame(frame);
  }

  let pmPrevScoreTheme = null;

  function enterPlaymode(lens) {
    state.playmode = true;
    state.playLens = lens || (state.view === "score" ? "score" : state.view === "midi" ? "midi" : "quiet");
    // Default sheet music to crisp light paper in Playmode
    const sheet = $("score-sheet");
    if (sheet) {
      pmPrevScoreTheme = sheet.getAttribute("data-score-theme") || "light";
      sheet.setAttribute("data-score-theme", "light");
    }
    render();
    if (state.playLens === "quiet") startVisWave();
    wakePlayHud();
  }

  function exitPlaymode() {
    state.playmode = false;
    if (pmHudTimer) { clearTimeout(pmHudTimer); pmHudTimer = null; }
    const sheet = $("score-sheet");
    if (sheet && pmPrevScoreTheme) {
      sheet.setAttribute("data-score-theme", pmPrevScoreTheme);
      pmPrevScoreTheme = null;
    }
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    render();
  }

  /* ---- Canon WASM Live Chord Parser (symbols + Roman numerals, replace or append) ---- */
  function noteNameToPc(name) {
    const m = /^([A-Ga-g])([#b♯♭]*)/.exec(String(name || "").trim());
    if (!m) return -1;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
    let acc = 0;
    for (const ch of m[2]) {
      if (ch === "#" || ch === "♯") acc++;
      else if (ch === "b" || ch === "♭") acc--;
    }
    return mod12(base + acc);
  }

  async function parseTypedChordToken(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (s === "-" || /^rest$/i.test(s) || /^n\.?c\.?$/i.test(s)) {
      return { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, customNotes: null };
    }
    if (s === "==" || s === "=" || s === "." || /^hold$/i.test(s)) {
      return { root: CT_HOLD, quality: 0, ext: 0, inv: 0, customNotes: null };
    }
    const mod = synth.wasmMod || await getCanonWasm().catch(() => null);
    let sym = s.replace(/♭/g, "b").replace(/♯/g, "#").replace(/Δ/g, "maj");
    // Try Roman numeral resolution first if input looks like a Roman numeral
    if (mod && typeof mod.romanNumeralToChord === "function" && /^[b#]?[ivIV]+/.test(sym) && !/^[A-Ga-g]/.test(sym)) {
      try {
        const tonic = PC_FLAT[state.keyRoot].replace("♭", "b");
        const resolved = mod.romanNumeralToChord(sym, tonic, isMinorKey(state.scale));
        if (resolved && typeof resolved === "string") sym = resolved;
      } catch {}
    }
    if (!mod || typeof mod.chordToNotes !== "function") return null;
    try {
      const noteNames = mod.chordToNotes(sym);
      if (!Array.isArray(noteNames) || !noteNames.length) return null;
      const pcs = noteNames.map(noteNameToPc).filter((p) => p >= 0);
      if (!pcs.length) return null;
      // Convert pitch classes into ascending MIDI notes around C3..C5 for exact chord detection
      const midi = [];
      let cur = 48 + pcs[0];
      midi.push(cur);
      for (let i = 1; i < pcs.length; i++) {
        let n = 48 + pcs[i];
        while (n <= cur) n += 12;
        midi.push(n);
        cur = n;
      }
      // If slash chord (e.g. Am7/C), detect quality from upper chord then match bass inversion
      const slashIdx = sym.indexOf("/");
      if (slashIdx > 0) {
        const upperSym = sym.slice(0, slashIdx);
        const bassPc = noteNameToPc(sym.slice(slashIdx + 1));
        try {
          const upperNames = mod.chordToNotes(upperSym);
          const upPcs = Array.isArray(upperNames) ? upperNames.map(noteNameToPc).filter((p) => p >= 0) : [];
          if (upPcs.length) {
            const upMidi = [];
            let c2 = 48 + upPcs[0];
            upMidi.push(c2);
            for (let i = 1; i < upPcs.length; i++) {
              let n = 48 + upPcs[i];
              while (n <= c2) n += 12;
              upMidi.push(n);
              c2 = n;
            }
            const det = detectChordFromNotes(upMidi);
            if (det && bassPc >= 0) {
              const invIdx = upPcs.indexOf(bassPc);
              det.inv = invIdx > 0 && invIdx < 4 ? invIdx : 0;
              return { ...det, customNotes: null };
            }
          }
        } catch {}
      }
      const det = detectChordFromNotes(midi);
      return det ? { ...det, customNotes: null } : null;
    } catch {
      return null;
    }
  }

  async function applyTypedChords(rawText, append = false) {
    let text = String(rawText || "").trim();
    if (!text) return false;
    if (text.startsWith("+")) {
      append = true;
      text = text.slice(1).trim();
    }
    const tokens = text.split(/[\s,|]+/).filter(Boolean);
    if (!tokens.length) return false;
    const parsed = [];
    for (const tok of tokens) {
      const ch = await parseTypedChordToken(tok);
      if (ch) parsed.push(ch);
    }
    if (!parsed.length) return false;
    pushUndo(append ? `Before Append "${text}"` : `Before Type "${text}"`);
    if (append) {
      let curLen = loopLen();
      for (const ch of parsed) {
        if (curLen >= 16) break;
        state.bars[curLen] = { ...state.bars[curLen], ...ch };
        curLen++;
      }
      state.loopBars = curLen;
      state.focus = Math.max(0, curLen - 1);
      state.selectedBars = new Set([state.focus]);
    } else if (parsed.length === 1) {
      for (const bi of targetBarIndices()) {
        state.bars[bi] = { ...state.bars[bi], ...parsed[0] };
      }
    } else {
      let idx = state.focus;
      for (const ch of parsed) {
        if (idx >= 16) break;
        state.bars[idx] = { ...state.bars[idx], ...ch };
        idx++;
      }
      if (idx > loopLen()) state.loopBars = Math.min(16, idx);
      state.focus = Math.min(15, idx - 1);
      state.selectedBars = new Set([state.focus]);
    }
    auditionFocus();
    render();
    return true;
  }

  /* ---- Audition, Playable Keys/Pads (PADS · CANON · CANON TOP), Share Link, WAV Export & 4-Track Lookahead Clock ---- */
  function auditionFocus() {
    const { notes } = voiceSpineBar(state.focus);
    if (!notes.length) return;
    synth.playChord(notes, state.tracks[0], 0.8);
    midi.sendNotes(notes, true, 96, 0);
    setTimeout(() => midi.sendNotes(notes, false, 0, 0), 420);
  }

  function auditionTrackStep(trkIdx, stepIdx, barIdx = null) {
    const b = barIdx != null ? barIdx : state.focus;
    if (trkIdx === 1 || trkIdx === 2) {
      const ev = getTrackStepEvent(trkIdx, b, stepIdx);
      const fallback = computeTrackStepNote(trkIdx, b, stepIdx) ?? (trkIdx === 1 ? 48 : 64);
      const m = ev ? ev.midi : fallback;
      const dur = trkIdx === 1 ? 0.35 : 0.32;
      const vel = trkIdx === 1 ? 0.9 : 0.78;
      synth.playChord([m], state.tracks[trkIdx], dur, { voiceMode: "synth", velocity: vel, allowStrum: false });
    } else if (trkIdx === 3) {
      const grv = StudioAudio?.GROOVES?.[state.groove] || StudioAudio?.GROOVES?.lofi;
      const lane = (stepIdx % 4 === 0) ? "k" : (stepIdx % 4 === 2) ? "s" : "h";
      synth.playDrum(lane, 0.9, state.tracks[3], null, grv?.kit || "lofi");
    }
  }

  function recordPlayedChord(chord, customNotes = null) {
    pushUndo("Before Play Capture");
    const len = loopLen();
    const targetBar = state.playing && state.playBar >= 0 ? (state.playBar % len) : state.focus;
    state.bars[targetBar] = {
      ...state.bars[targetBar],
      root: chord.root,
      quality: chord.quality,
      ext: chord.ext || 0,
      inv: chord.inv || 0,
      oct: 0,
      customNotes: customNotes && customNotes.length ? [...customNotes] : null,
    };
    if (!state.playing) {
      state.focus = (targetBar + 1) % len;
      state.selectedBars = new Set([state.focus]);
    }
    render();
  }

  function pushPlayHistory(root, quality) {
    state.playHistory.push({ root: mod12(root), quality });
    if (state.playHistory.length > 8) state.playHistory.shift();
  }

  function getPlayPads() {
    // 8 tactile pads: 4 highest-ranked Safe/Color/Bold suggestions from 996B model + key diatonic degrees
    const histBars = state.playHistory.length ? state.playHistory : state.bars.slice(0, state.focus + 1);
    const sug = buildSuggestions(histBars, histBars.length, state.keyRoot, state.scale);
    const pads = [];
    const seen = new Set();
    const add = (item, band) => {
      const k = `${item.root}:${item.quality}`;
      if (seen.has(k) || pads.length >= 8) return;
      seen.add(k);
      pads.push({ root: item.root, quality: item.quality, ext: item.ext || 0, band });
    };
    // Ensure tonic chord is always pad 1 (A) for instant musical grounding
    const tonicQ = isMinorKey(state.scale) ? 3 : 4;
    add({ root: state.keyRoot, quality: chordFits(state.keyRoot, tonicQ, state.keyRoot, state.scale) ? tonicQ : (isMinorKey(state.scale) ? 1 : 0), ext: 0 }, 0);
    for (const c of sug) {
      const band = c.tier === "safe" ? 0 : c.tier === "color" ? 1 : 2;
      add(c, band);
    }
    const browse = buildBrowse(state.keyRoot, state.scale);
    for (const c of browse) add(c, 3);
    return pads.slice(0, 8);
  }

  const PAD_KEYS = ["A", "S", "D", "F", "G", "H", "J", "K"];
  const PIANO_KEYS = [
    { semi: 0,  kbd: "A", blk: false },
    { semi: 1,  kbd: "W", blk: true  },
    { semi: 2,  kbd: "S", blk: false },
    { semi: 3,  kbd: "E", blk: true  },
    { semi: 4,  kbd: "D", blk: false },
    { semi: 5,  kbd: "F", blk: false },
    { semi: 6,  kbd: "T", blk: true  },
    { semi: 7,  kbd: "G", blk: false },
    { semi: 8,  kbd: "Y", blk: true  },
    { semi: 9,  kbd: "H", blk: false },
    { semi: 10, kbd: "U", blk: true  },
    { semi: 11, kbd: "J", blk: false },
    { semi: 12, kbd: "K", blk: false },
  ];

  function triggerPlayPad(padIdx) {
    const pads = $("pk-surface")?._pads || getPlayPads();
    const p = pads[padIdx];
    if (!p) return;
    const barObj = { root: p.root, quality: p.quality, ext: p.ext || 0, inv: 0, oct: 0, pat: 0 };
    const prevNotes = state.playHistory.length ? ctVoice(state.playHistory[state.playHistory.length - 1]).notes : null;
    const notes = state.tracks[0].vlead ? voiceLedNotes(barObj, prevNotes) : ctVoice(barObj).notes;
    synth.playChord(notes, state.tracks[0], 0.85);
    midi.sendNotes(notes, true, 96, 0);
    setTimeout(() => midi.sendNotes(notes, false, 0, 0), 480);
    pushPlayHistory(p.root, p.quality);
    const name = formatBarName(barObj);
    const rn = formatRoman(barObj, state.keyRoot);
    if ($("pk-live-info")) $("pk-live-info").innerHTML = `PLAYING <strong>${name}</strong> ${rn}`;
    if (state.recArmed) {
      recordPlayedChord(barObj);
    } else {
      renderHeaderChord(barObj);
      renderPlayKeys();
    }
  }

  function triggerPlaySurfaceNote(midiNote, topMode) {
    const pc = mod12(midiNote);
    const CM = typeof CanonModel !== "undefined" ? CanonModel : null;
    const km = CM ? CM.buildKeyMap(state.playHistory, state.keyRoot, scaleMaskOf(state.keyRoot, state.scale), topMode) : null;
    const pick = km ? km.map[pc] : { root: pc, quality: isMinorKey(state.scale) ? 1 : 0, band: 3 };
    const barObj = { root: pick.root, quality: pick.quality, ext: 0, inv: 0, oct: 0, pat: 0 };
    const prevNotes = state.playHistory.length ? ctVoice(state.playHistory[state.playHistory.length - 1]).notes : null;
    const notes = (topMode && CM)
      ? CM.voiceUnderTop(pick.root, pick.quality, midiNote)
      : (state.tracks[0].vlead ? voiceLedNotes(barObj, prevNotes) : ctVoice(barObj).notes);
    synth.playChord(notes, state.tracks[0], 0.85);
    midi.sendNotes(notes, true, 96, 0);
    setTimeout(() => midi.sendNotes(notes, false, 0, 0), 480);
    pushPlayHistory(pick.root, pick.quality);
    const name = formatBarName(barObj);
    const rn = formatRoman(barObj, state.keyRoot);
    const tag = topMode ? `TOP ${pcName(pc)} → ` : "";
    if ($("pk-live-info")) $("pk-live-info").innerHTML = `${tag}<strong>${name}</strong> ${rn}`;
    if (state.recArmed) {
      recordPlayedChord(barObj, topMode ? notes : null);
    } else {
      renderHeaderChord(barObj);
      renderPlayKeys();
    }
  }

  function getScalePads(trkIdx) {
    const mask = SCALES[state.scale]?.mask || 0xFFF;
    const semis = [];
    for (let i = 0; i < 12; i++) if ((mask >> i) & 1) semis.push(i);
    if (!semis.length) semis.push(0, 2, 4, 5, 7, 9, 11);
    const { lo, hi } = trackMidiBounds(trkIdx);
    const octBase = (trkIdx === 1 ? 36 : 60) + state.keysOct * 12;
    let baseMidi = octBase + mod12(state.keyRoot);
    while (baseMidi > hi - 12) baseMidi -= 12;
    while (baseMidi < lo) baseMidi += 12;
    const refBar = state.playing && state.playBar >= 0 ? (state.playBar % loopLen()) : (state.focus % loopLen());
    const chordPcs = new Set(voiceSpineBar(refBar).notes.map(mod12));
    const pads = [];
    for (let i = 0; i < 8; i++) {
      const octAdd = Math.floor(i / semis.length) * 12;
      const semi = semis[i % semis.length];
      const midiNote = Math.max(lo, Math.min(hi, baseMidi + octAdd + semi));
      const pc = mod12(midiNote);
      pads.push({
        midi: midiNote,
        deg: i + 1,
        band: chordPcs.has(pc) ? 0 : 1,
      });
    }
    return pads;
  }

  function recordPlayedTrackNote(trkIdx, midiNote) {
    pushUndo(trkIdx === 2 ? "Before Lead Capture" : "Before Bass Capture");
    const len = loopLen();
    if (state.playing && state.playBar >= 0) {
      const targetBar = state.playBar % len;
      const targetStep = Math.max(0, Math.min(15, state.playStep16 >= 0 ? state.playStep16 : 0));
      putTrackNote(trkIdx, targetBar, targetStep, midiNote, 2, false);
      state.focus = targetBar;
      state.recStep = targetStep;
    } else {
      const targetBar = state.focus % len;
      const targetStep = state.recStep & 15;
      putTrackNote(trkIdx, targetBar, targetStep, midiNote, 2, false);
      const nextSt = targetStep + 2;
      if (nextSt >= 16) {
        state.recStep = 0;
        state.focus = (targetBar + 1) % len;
        state.selectedBars = new Set([state.focus]);
      } else {
        state.recStep = nextSt;
      }
    }
    render();
  }

  function triggerTrackNote(trkIdx, midiNote) {
    const { lo, hi } = trackMidiBounds(trkIdx);
    const m = Math.max(lo, Math.min(hi, Math.round(midiNote)));
    const vel = trkIdx === 1 ? 0.9 : 0.82;
    const dur = trkIdx === 1 ? 0.42 : 0.38;
    synth.playChord([m], state.tracks[trkIdx], dur, { voiceMode: "synth", velocity: vel, allowStrum: false });
    midi.sendNotes([m], true, 96, trkIdx);
    setTimeout(() => midi.sendNotes([m], false, 0, trkIdx), 320);
    const sp = spellMidi(m);
    const tag = trkIdx === 2 ? "LEAD" : "BASS";
    if ($("pk-live-info")) {
      $("pk-live-info").innerHTML = `${tag} <strong>${sp.name}</strong> · Bar ${(state.focus % loopLen()) + 1} Step ${(state.recStep & 15) + 1} · Z/X oct`;
    }
    if (state.recArmed) recordPlayedTrackNote(trkIdx, m);
  }

  function renderPlayKeys() {
    const surf = $("pk-surface");
    if (!surf) return;
    const isMelodic = state.track === 1 || state.track === 2;
    document.querySelectorAll("[data-pk-mode]").forEach((b) => {
      const mode = b.dataset.pkMode;
      if (isMelodic) {
        if (mode === "pads") b.textContent = "SCALE PADS";
        else if (mode === "canon") b.textContent = "KEYS";
        b.classList.toggle("hidden", mode === "top");
        const activeMode = state.keysMode === "top" ? "canon" : state.keysMode;
        b.classList.toggle("active", mode === activeMode);
      } else {
        if (mode === "pads") b.textContent = "PADS";
        else if (mode === "canon") b.textContent = "CANON";
        b.classList.remove("hidden");
        b.classList.toggle("active", mode === state.keysMode);
      }
    });

    if (isMelodic) {
      const trkIdx = state.track;
      const trkName = trkIdx === 2 ? "LEAD" : "BASS";
      if (state.keysMode === "pads") {
        const pads = getScalePads(trkIdx);
        surf._trkPads = pads;
        surf.className = "pk-pads";
        surf.innerHTML = pads.map((p, i) => {
          const sp = spellMidi(p.midi);
          return `<button class="pk-pad" type="button" data-pk-trk-midi="${p.midi}" data-band="${p.band}">` +
            `<span class="pk-pad-strip"></span>` +
            `<span class="pk-kbd">${PAD_KEYS[i] || ""}</span>` +
            `<span class="pk-ch">${sp.name}</span>` +
            `<span class="pk-rn">deg ${p.deg}</span>` +
          `</button>`;
        }).join("");
        if ($("pk-live-info") && !$("pk-live-info").textContent.startsWith(trkName)) {
          $("pk-live-info").innerHTML = `${trkName} scale pads (<strong>A–K</strong>) · <strong>Z/X</strong> oct · Arm REC to capture`;
        }
        return;
      }
      const { lo, hi } = trackMidiBounds(trkIdx);
      const baseMidi = Math.max(lo, Math.min(hi - 12, (trkIdx === 1 ? 36 : 60) + state.keysOct * 12));
      const scalePcs = scalePitchClasses();
      const refBar = state.playing && state.playBar >= 0 ? (state.playBar % loopLen()) : (state.focus % loopLen());
      const chordPcs = new Set(voiceSpineBar(refBar).notes.map(mod12));
      surf.className = "pk-piano";
      surf.innerHTML = PIANO_KEYS.map((k) => {
        const midiNote = baseMidi + k.semi;
        const pc = mod12(midiNote);
        const sp = spellMidi(midiNote);
        const band = chordPcs.has(pc) ? 0 : (scalePcs.has(pc) ? 1 : 3);
        return `<button class="pk-key${k.blk ? " blk" : ""}" type="button" data-pk-trk-midi="${midiNote}" data-band="${band}">` +
          `<span class="pk-pad-strip"></span>` +
          `<span class="pk-kbd">${k.kbd}</span>` +
          `<span class="pk-note-lbl">${sp.name}</span>` +
          `<span class="pk-chord-lbl">${chordPcs.has(pc) ? "chord" : (scalePcs.has(pc) ? "scale" : "·")}</span>` +
        `</button>`;
      }).join("");
      if ($("pk-live-info") && !$("pk-live-info").textContent.startsWith(trkName)) {
        $("pk-live-info").innerHTML = `${trkName} keys (<strong>A–K</strong>) · <strong>Z/X</strong> oct · Arm REC to capture`;
      }
      return;
    }

    if (state.keysMode === "pads") {
      const pads = getPlayPads();
      surf._pads = pads;
      surf.className = "pk-pads";
      surf.innerHTML = pads.map((p, i) => {
        const barObj = { root: p.root, quality: p.quality, ext: p.ext || 0, inv: 0, oct: 0 };
        return `<button class="pk-pad" type="button" data-pk-pad="${i}" data-band="${p.band}">` +
          `<span class="pk-pad-strip"></span>` +
          `<span class="pk-kbd">${PAD_KEYS[i] || ""}</span>` +
          `<span class="pk-ch">${formatBarName(barObj)}</span>` +
          `<span class="pk-rn">${formatRoman(barObj, state.keyRoot)}</span>` +
        `</button>`;
      }).join("");
      return;
    }

    const topMode = state.keysMode === "top";
    const CM = typeof CanonModel !== "undefined" ? CanonModel : null;
    const km = CM ? CM.buildKeyMap(state.playHistory, state.keyRoot, scaleMaskOf(state.keyRoot, state.scale), topMode) : null;
    const baseMidi = topMode ? 60 : 48; // CANON TOP plays C4..C5 melody; CANON plays C3..C4 roots
    surf.className = "pk-piano";
    surf.innerHTML = PIANO_KEYS.map((k) => {
      const midiNote = baseMidi + k.semi;
      const pc = mod12(midiNote);
      const pick = km ? km.map[pc] : { root: pc, quality: 0, band: 3 };
      const chName = formatBarName({ root: pick.root, quality: pick.quality, ext: 0, inv: 0, oct: 0 });
      return `<button class="pk-key${k.blk ? " blk" : ""}" type="button" data-pk-midi="${midiNote}" data-band="${pick.band}">` +
        `<span class="pk-pad-strip"></span>` +
        `<span class="pk-kbd">${k.kbd}</span>` +
        `<span class="pk-note-lbl">${pcName(pc)}</span>` +
        `<span class="pk-chord-lbl">${chName}</span>` +
      `</button>`;
    }).join("");
  }

  /* ---- 1-Click Shareable Song Link (#song=...) ---- */
  async function encodeSongHashPayload() {
    const len = loopLen();
    const bn = {};
    for (const ti of [1, 2]) {
      const src = state.tracks[ti]?.barNotes;
      if (!src) continue;
      const barsArr = [];
      for (let b = 0; b < len; b++) {
        if (!Array.isArray(src[b])) continue;
        const evs = [];
        for (let st = 0; st < 16; st++) {
          if (src[b][st]) evs.push([st, src[b][st].m, src[b][st].d || 2]);
        }
        barsArr.push([b, evs]);
      }
      if (barsArr.length) bn[ti] = barsArr;
    }
    const compact = {
      v: 2,
      k: state.keyRoot,
      s: state.scale,
      sh: state.useSharps ? 1 : 0,
      b: state.bpm,
      r: state.rate,
      l: len,
      g: state.groove,
      sw: state.swing,
      vc: synth.voice,
      bars: state.bars.slice(0, len).map((x) => [x.root, x.quality, x.ext, x.inv, x.oct || 0, x.pat || 0]),
      ...(Object.keys(bn).length ? { bn } : {}),
    };
    const raw = new TextEncoder().encode(JSON.stringify(compact));
    const toB64Url = (bytes) => {
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    if (typeof CompressionStream !== "undefined") {
      const cs = new CompressionStream("gzip");
      const outPromise = new Response(cs.readable).arrayBuffer();
      const w = cs.writable.getWriter();
      await w.write(raw);
      await w.close();
      return toB64Url(new Uint8Array(await outPromise));
    }
    return `u:${toB64Url(raw)}`;
  }

  async function decodeHashBytes(payload) {
    const fromB64Url = (str) => {
      const pad = "=".repeat((4 - (str.length % 4)) % 4);
      const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    if (payload.startsWith("u:")) {
      return fromB64Url(payload.slice(2));
    }
    if (typeof DecompressionStream !== "undefined") {
      const raw = fromB64Url(payload);
      const ds = new DecompressionStream("gzip");
      const outPromise = new Response(ds.readable).arrayBuffer();
      const w = ds.writable.getWriter();
      await w.write(raw);
      await w.close();
      return new Uint8Array(await outPromise);
    }
    return null;
  }

  async function decodeSongHashPayload(payload) {
    const bytes = await decodeHashBytes(payload);
    if (!bytes) return null;
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function shareSongLink(triggerBtn) {
    try {
      const payload = await encodeSongHashPayload();
      const url = `${window.location.origin}${window.location.pathname}#song=${payload}`;
      try { history.replaceState(null, "", `#song=${payload}`); } catch {}
      try { await navigator.clipboard.writeText(url); } catch {}
      if (triggerBtn) {
        const orig = triggerBtn.textContent;
        triggerBtn.textContent = "COPIED ✓";
        triggerBtn.classList.add("live");
        setTimeout(() => { triggerBtn.textContent = orig; triggerBtn.classList.remove("live"); }, 1600);
      }
    } catch {}
  }

  async function restoreFromUrlHash() {
    const hash = window.location.hash || "";
    const clean = hash.startsWith("#") ? hash.slice(1) : hash;
    if (clean.includes("open=")) {
      try {
        const params = new URLSearchParams(clean);
        const openPayload = params.get("open");
        if (openPayload) {
          const bytes = await decodeHashBytes(openPayload);
          if (bytes && bytes.length > 0) {
            const name = params.get("name")?.trim() || "imported.cho";
            try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch {}
            await importSongBytes(bytes, name);
            return true;
          }
        }
      } catch (err) {
        console.warn("[SLOOP] Could not import #open= handoff:", err);
      }
    }
    const m = hash.match(/song=([^&]+)/);
    if (!m) return false;
    try {
      const d = await decodeSongHashPayload(m[1]);
      if (!d || !Array.isArray(d.bars) || !d.bars.length) return false;
      state.keyRoot = mod12(Number(d.k) || 0);
      state.scale = Math.max(0, Math.min(SCALES.length - 1, Number(d.s) || 0));
      state.useSharps = Boolean(d.sh);
      state.bpm = Math.max(40, Math.min(240, Number(d.b) || 116));
      state.rate = Math.max(0, Math.min(2, Number(d.r) || 1));
      state.loopBars = Math.max(1, Math.min(16, Number(d.l) || d.bars.length));
      if (typeof d.g === "string" && StudioAudio?.GROOVES?.[d.g]) {
        state.groove = d.g;
        applyGrooveToTracks(d.g);
      }
      if (typeof d.sw === "number") state.swing = Math.max(0, Math.min(60, d.sw));
      if (typeof d.vc === "string" && VOICE_MODES_PREVIEW.some((v) => v.id === d.vc)) synth.voice = d.vc;
      state.bars = Array.from({ length: 16 }, (_, i) => {
        const row = d.bars[i];
        return row
          ? { root: row[0], quality: row[1] || 0, ext: row[2] || 0, inv: row[3] || 0, oct: row[4] || 0, pat: row[5] || 0, customNotes: null }
          : { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0, customNotes: null };
      });
      if (state.tracks[1]) state.tracks[1].barNotes = {};
      if (state.tracks[2]) state.tracks[2].barNotes = {};
      if (d.bn && typeof d.bn === "object") {
        for (const ti of [1, 2]) {
          const rows = d.bn[ti] || d.bn[String(ti)];
          if (!Array.isArray(rows) || !state.tracks[ti]) continue;
          for (const entry of rows) {
            const bIdx = Number(entry?.[0]);
            const evs = entry?.[1];
            if (!Number.isInteger(bIdx) || bIdx < 0 || bIdx >= 16 || !Array.isArray(evs)) continue;
            const arr = Array(16).fill(null);
            for (const item of evs) {
              const st = Number(item?.[0]), m = Number(item?.[1]), dur = Number(item?.[2]) || 2;
              if (st >= 0 && st < 16 && m >= 0 && m <= 127) arr[st] = { m, d: Math.max(1, Math.min(16 - st, dur)) };
            }
            state.tracks[ti].barNotes[bIdx] = arr;
          }
        }
      }
      state.focus = 0;
      state.selectedBars = new Set([0]);
      if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
      return true;
    } catch { return false; }
  }

  /* ---- 1-Click Offline 16-bit Stereo .WAV Export ---- */
  async function exportWavFile(triggerBtn) {
    if (typeof StudioAudio === "undefined") return;
    const orig = triggerBtn ? triggerBtn.textContent : "";
    if (triggerBtn) { triggerBtn.textContent = "RENDER…"; triggerBtn.disabled = true; }
    try {
      synth.prewarmFelt();
      if (synth.voice === "felt" && !synth.wasmMod && typeof getCanonWasm === "function") {
        try { synth.wasmMod = await getCanonWasm(); } catch {}
      }
      const len = loopLen();
      const blob = await StudioAudio.renderArrangementToWav({
        bpm: state.bpm,
        rate: state.rate,
        loopLen: len,
        grooveId: state.groove,
        swing: state.swing,
        voiceMode: synth.voice,
        tracks: state.tracks,
        loops: 2,
        getBarData: (b) => {
          const eff = effectiveBar(b);
          if (!eff) return null;
          return {
            notes: voiceSpineBar(b).notes,
            isHold: state.bars[b].root === CT_HOLD,
            pat: CT_PAT[state.bars[b].pat] || CT_PAT[0],
          };
        },
        getFeltBuffer: (c, m) => synth.getFeltBuffer(c, m),
      });
      const slug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `canon-sloop-${slug}-${state.bpm}bpm.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      alert(`WAV export failed: ${err?.message || err}`);
    } finally {
      if (triggerBtn) { triggerBtn.textContent = orig || ".WAV"; triggerBtn.disabled = false; }
    }
  }

  /* ---- Sample-Accurate Web Audio Lookahead Clock (4 Tracks: Chords + Bass + Arp + Drums + Swing + Count-in) ---- */
  let visualTimers = [];

  function clearVisualTimers() {
    for (const id of visualTimers) clearTimeout(id);
    visualTimers = [];
  }

  function startTransport() {
    stopTransport();
    const ctx = synth.ensure();
    if (!ctx) return;
    synth.setTempo(state.bpm);
    state.playing = true;
    state.playBar = 0;
    state.playBeat = 0;
    state.playStep16 = 0;

    let countInBeats = state.recArmed ? 4 : 0;
    let curBar = 0;
    let curStep16 = 0;
    let nextStepTime = ctx.currentTime + 0.04;
    const LOOKAHEAD_SEC = 0.11;

    const scheduleVisual = (audioTime, b, bt, st16) => {
      const delayMs = Math.max(0, (audioTime - ctx.currentTime) * 1000);
      const tid = setTimeout(() => {
        if (!state.playing) return;
        const barChanged = state.playBar !== b || state.playBeat !== bt;
        state.playBar = b;
        state.playBeat = bt;
        state.playStep16 = st16;
        if (state.track > 0 || barChanged) renderSequencer();
        const liveLens = state.playmode ? state.playLens : state.view;
        if (liveLens === "score" && barChanged) updateScoreOverlay();
        else if (liveLens === "midi") {
          if (state.track === 3 && !state.playmode) renderDrumGrid();
          else if (state.track > 0 || barChanged) renderPianoRoll();
        } else if (state.playmode && liveLens === "quiet" && barChanged) renderPlayVis();
      }, delayMs);
      visualTimers.push(tid);
      if (visualTimers.length > 96) visualTimers.shift();
    };

    const scheduleStep = () => {
      if (!state.playing) return;
      while (nextStepTime < ctx.currentTime + LOOKAHEAD_SEC) {
        const beatSec = (60 / state.bpm) * (state.rate === 0 ? 0.5 : state.rate === 2 ? 2 : 1);
        const stepSec = beatSec / 4;

        // 4-beat woodblock count-in when REC is armed
        if (countInBeats > 0) {
          synth.playClick(countInBeats === 4, nextStepTime);
          countInBeats--;
          nextStepTime += beatSec;
          continue;
        }

        const len = loopLen();
        const b = curBar % len;
        const st = curStep16;
        const swingFrac = Math.max(0, Math.min(0.6, (state.swing || 0) / 100)) * 0.5;
        const t0 = nextStepTime + ((st & 1) ? stepSec * swingFrac : 0);

        const eff = effectiveBar(b);
        const notes = eff ? voiceSpineBar(b).notes : [];
        const grv = StudioAudio?.GROOVES?.[state.groove] || StudioAudio?.GROOVES?.off;

        scheduleVisual(t0, b, st >> 2, st);

        // Track 1: Chords on quarter-beat boundaries (st % 4 === 0)
        if ((st & 3) === 0) {
          const bt = st >> 2;
          const isHold = state.bars[b].root === CT_HOLD;
          const pt = CT_PAT[state.bars[b].pat] || CT_PAT[0];
          if (eff && notes.length && !(isHold && bt === 0) && ((pt.hit >> bt) & 1)) {
            let durBeats = 1;
            for (let k = bt + 1; k < 4; k++) {
              if ((pt.tie >> k) & 1) durBeats++; else break;
            }
            const durSec = beatSec * durBeats * 0.92;
            synth.playChord(notes, state.tracks[0], durSec, { time: t0 });
            if (midi.output) {
              const delayMs = Math.max(0, (t0 - ctx.currentTime) * 1000);
              setTimeout(() => {
                if (!state.playing) return;
                midi.sendNotes(notes, true, 96, 0);
                setTimeout(() => midi.sendNotes(notes, false, 0, 0), durSec * 900);
              }, delayMs);
            }
          }
        }

        // Track 2: Bass (custom barNotes when edited, else auto-follows chord root/bass)
        if (!state.tracks[1].mute) {
          const bEv = getTrackStepEvent(1, b, st);
          if (bEv) {
            const bVel = bEv.isCustom ? 0.88 : (((grv && grv.bass[st] > 0) ? grv.bass[st] : 0.85) * 0.85);
            const durSec = bEv.isCustom ? (stepSec * bEv.durSteps * 0.92) : (stepSec * 1.85);
            synth.playChord([bEv.midi], state.tracks[1], durSec, {
              time: t0, voiceMode: "synth", velocity: bVel, allowStrum: false,
            });
            if (midi.output) {
              const delayMs = Math.max(0, (t0 - ctx.currentTime) * 1000);
              setTimeout(() => {
                if (!state.playing) return;
                midi.sendNotes([bEv.midi], true, 92, 1);
                setTimeout(() => midi.sendNotes([bEv.midi], false, 0, 1), durSec * 900);
              }, delayMs);
            }
          }
        }

        // Track 3: Lead / Melody (custom barNotes when edited, else auto-arp chord tones)
        if (!state.tracks[2].mute) {
          const lEv = getTrackStepEvent(2, b, st);
          if (lEv) {
            const lVel = lEv.isCustom ? 0.74 : (((grv && grv.arp[st] > 0) ? grv.arp[st] : 0.65) * 0.58);
            const durSec = lEv.isCustom ? (stepSec * lEv.durSteps * 0.92) : (stepSec * 1.45);
            synth.playChord([lEv.midi], state.tracks[2], durSec, {
              time: t0, voiceMode: "synth", velocity: lVel, allowStrum: false,
            });
            if (midi.output) {
              const delayMs = Math.max(0, (t0 - ctx.currentTime) * 1000);
              setTimeout(() => {
                if (!state.playing) return;
                midi.sendNotes([lEv.midi], true, 88, 2);
                setTimeout(() => midi.sendNotes([lEv.midi], false, 0, 2), durSec * 900);
              }, delayMs);
            }
          }
        }

        // Track 4: Multi-lane Synthesized Drums (honors editable tracks[3].lanes directly)
        if (!state.tracks[3].mute && state.tracks[3].lanes) {
          const lanes = state.tracks[3].lanes;
          const kit = grv?.kit || "lofi";
          if (lanes.k[st]) synth.playDrum("k", lanes.k[st], state.tracks[3], t0, kit);
          if (lanes.s[st]) synth.playDrum("s", lanes.s[st], state.tracks[3], t0, kit);
          if (lanes.h[st]) synth.playDrum("h", lanes.h[st], state.tracks[3], t0, kit);
          if (lanes.o[st]) synth.playDrum("o", lanes.o[st], state.tracks[3], t0, kit);
          if (lanes.p[st]) synth.playDrum("p", lanes.p[st], state.tracks[3], t0, kit);
        }

        nextStepTime += stepSec;
        curStep16 = (curStep16 + 1) & 15;
        if (curStep16 === 0) curBar = (b + 1) % len;
      }
    };

    scheduleStep();
    playTimer = setInterval(scheduleStep, 25);
    render();
  }

  function stopTransport() {
    state.playing = false;
    state.playBar = -1;
    state.playStep16 = -1;
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    clearVisualTimers();
    render();
  }

  /* ---- FM-1 Push / Pull (64 steps on Track 1 via SLOOP SysEx) ---- */
  async function pushSpineToFm1() {
    if (!midi.output) {
      await midi.connect();
      if (!midi.output) return;
    }
    // 1. Push full Canon Chords Spine via ED_CANON_TRK (cmd 78, v13 firmware: updates FM-1 CHORDS screen + Track 1 seq)
    const ctAck = await midi.sendCanonSpine(state);
    const t = state.tracks[0];
    const len = loopLen();
    midi.sendTrackParam(0, P.VOICE, 0); // POLY
    midi.sendTrackParam(0, P.SDIV, CT_RATES[state.rate].sdiv);
    midi.sendTrackParam(0, P.SLEN, len * 4);
    midi.sendTrackParam(0, P.SGATE, 118);
    midi.sendTrackParam(0, P.ROOT, state.keyRoot);
    midi.sendTrackParam(0, P.SCALE, state.scale);
    midi.sendTrackParam(0, P.CHORD, t.chordMode);
    midi.sendTrackParam(0, P.STRUM, t.strum);
    midi.sendTrackParam(0, P.VLEAD, t.vlead);

    // 2. If firmware didn't ACK ED_CANON_TRK (pre-v13), fall back to writing Track 1's 64 steps directly
    if (!ctAck) {
      for (let b = 0; b < 16; b++) {
        const eff = effectiveBar(b);
        const isHold = state.bars[b].root === CT_HOLD;
        const notes = eff ? voiceSpineBar(b).notes : [];
        const pt = CT_PAT[state.bars[b].pat] || CT_PAT[0];
        for (let bt = 0; bt < 4; bt++) {
          const idx = b * 4 + bt;
          let time = 2, n = 0;
          const nt = [0, 0, 0, 0];
          if (!notes.length) {
            time = 2; // REST
          } else if (isHold && bt === 0) {
            time = 1; // TIE
          } else if ((pt.hit >> bt) & 1) {
            time = 0; // NOTE
            n = Math.min(4, notes.length);
            for (let i = 0; i < n; i++) nt[i] = notes[i];
          } else if ((pt.tie >> bt) & 1) {
            time = 1; // TIE
          }
          await midi.sendSysEx(30, [0, idx, n, nt[0], nt[1], nt[2], nt[3], time, 0, 96]);
        }
      }
    }
    // 3. Push Track 2 (Bass) & Track 3 (Lead) 64-step patterns (4 bars × 16 steps) via ED_TRACK_STEP (cmd 30) when customized
    const stepBars = Math.min(4, len);
    for (const ti of [1, 2]) {
      if (!trackHasCustomNotes(ti)) continue;
      midi.sendTrackParam(ti, P.SLEN, stepBars * 16);
      for (let b = 0; b < stepBars; b++) {
        // Build 16-step ST_NOTE / ST_TIE / ST_REST map for bar b
        const stepSlots = Array.from({ length: 16 }, () => ({ time: 2, n: 0, note: 0 }));
        for (let st = 0; st < 16; st++) {
          const ev = getTrackStepEvent(ti, b, st);
          if (!ev) continue;
          stepSlots[st] = { time: 0, n: 1, note: ev.midi & 0x7F };
          for (let k = st + 1; k < st + ev.durSteps && k < 16; k++) {
            stepSlots[k] = { time: 1, n: 0, note: 0 };
          }
        }
        for (let st = 0; st < 16; st++) {
          const idx = b * 16 + st;
          const sl = stepSlots[st];
          await midi.sendSysEx(30, [ti, idx, sl.n, sl.note, 0, 0, 0, sl.time, 0, ti === 1 ? 92 : 88]);
        }
      }
    }

    const btn = $("btn-sync-push");
    if (btn) {
      btn.textContent = ctAck ? "PUSHED ✓" : "SEQ ONLY";
      btn.classList.add("live");
      setTimeout(() => { btn.textContent = "PUSH"; btn.classList.remove("live"); }, 1600);
    }
  }

  async function pullSpineFromFm1() {
    if (!midi.output || !midi.input) {
      await midi.connect();
      if (!midi.output || !midi.input) return;
    }
    // 1. Try instant lossless pull from FM-1 CHORDS screen (ED_CANON_TRK = 78, op 0)
    const ct = await midi.sendSysEx(ED_CANON_TRK, [0]);
    if (ct && ct.length >= 86 && ct[0] === 0 && midi.onCanonSync) {
      midi.onCanonSync(ct.slice(1));
      // Also pull Track 2 (Bass) & Track 3 (Lead) 64-step melodies from FM-1 via ED_TRACK_STEP (cmd 30)
      for (const ti of [1, 2]) {
        const pulled = {};
        let foundAny = false;
        for (let b = 0; b < 4; b++) {
          const arr = Array(16).fill(null);
          let lastSt = -1;
          for (let st = 0; st < 16; st++) {
            const rep = await midi.sendSysEx(30, [ti, b * 16 + st]);
            if (!rep || rep.length < 10) continue;
            const n = rep[2], note0 = rep[3], time = rep[7];
            if (time === 0 && n > 0) {
              arr[st] = { m: note0 & 0x7F, d: 1 };
              lastSt = st;
              foundAny = true;
            } else if (time === 1 && lastSt >= 0 && arr[lastSt]) {
              arr[lastSt].d = Math.min(16 - lastSt, (st - lastSt) + 1);
            } else {
              lastSt = -1;
            }
          }
          pulled[b] = arr;
        }
        if (foundAny && state.tracks[ti]) state.tracks[ti].barNotes = pulled;
      }
      auditionFocus();
      render();
      return;
    }
    // 2. Fallback for older firmware: reconstruct from Track 1's 64 steps
    for (let b = 0; b < 16; b++) {
      let hit = 0, tie = 0, firstNotes = null, firstTie = false;
      for (let bt = 0; bt < 4; bt++) {
        const rep = await midi.sendSysEx(30, [0, b * 4 + bt]);
        if (!rep || rep.length < 10) continue;
        const n = rep[2], time = rep[7];
        if (time === 0 && n > 0) {
          hit |= 1 << bt;
          if (!firstNotes) firstNotes = Array.from(rep.slice(3, 3 + Math.min(4, n)));
        } else if (time === 1) {
          tie |= 1 << bt;
          if (bt === 0) firstTie = true;
        }
      }
      if (firstNotes) {
        const det = detectChordFromNotes(firstNotes);
        let patIdx = CT_PAT.findIndex((p) => p.hit === hit && p.tie === tie);
        if (patIdx < 0) patIdx = 0;
        const lowest = Math.min(...firstNotes);
        const oct = Math.max(-2, Math.min(2, Math.floor((lowest - 48) / 12)));
        state.bars[b] = { ...det, oct, pat: patIdx };
      } else if (firstTie) {
        state.bars[b] = { root: CT_HOLD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 };
      } else {
        state.bars[b] = { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, pat: 0 };
      }
    }
    render();
  }

  /* ---- Interactive Dial & Fader Dragging ---- */
  function adjustDial(key, delta) {
    const t = state.tracks[state.track];
    const bar = state.bars[state.focus];
    const isChord = state.view === "chord";
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    if (key === "bpm") {
      state.bpm = clamp(state.bpm + delta, 40, 240);
      if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
      synth.setTempo(state.bpm);
      midi.sendGlobalParam(G_BPM, state.bpm);
    } else if (key === "key") {
      if (delta !== 0) {
        pushUndo("Before Transpose");
        state.useSharps = delta > 0;
      }
      state.keyRoot = mod12(state.keyRoot + delta);
      if (state.transposeFollow) {
        for (const b of state.bars) {
          if (b.root < 12) {
            b.root = mod12(b.root + delta);
            if (Array.isArray(b.customNotes)) {
              b.customNotes = b.customNotes.map((n) => Math.max(24, Math.min(108, n + delta)));
            }
          }
        }
      }
      midi.sendTrackParam(state.track, P.ROOT, state.keyRoot);
      auditionFocus();
    } else if (key === "fx1") { t.fx1 = clamp(t.fx1 + delta, 0, 127); midi.sendTrackParam(state.track, P.DLY, t.fx1); }
    else if (key === "fx2") { t.fx2 = clamp(t.fx2 + delta, 0, 127); midi.sendTrackParam(state.track, P.REV, t.fx2); }
    else if (key === "pan") { t.pan = clamp(t.pan + delta, -64, 63); midi.sendTrackParam(state.track, P.PAN, t.pan); }
    else if (key === "level") { t.level = clamp(t.level + delta, 0, 127); midi.sendTrackParam(state.track, P.LEVEL, t.level); }
    else if (isChord || state.view === "score" || state.view === "midi") {
      pushUndo();
      const targets = targetBarIndices();
      const multi = targets.length > 1;
      if (key === "d0") {
        if (multi) {
          for (const bi of targets) {
            if (state.bars[bi].root < 12) {
              state.bars[bi].root = mod12(state.bars[bi].root + delta);
              state.bars[bi].customNotes = null;
            }
          }
        } else {
          const cur = bar.root < 12 ? bar.root : (bar.root === CT_HOLD ? 12 : 13);
          const nxt = (cur + delta + 14) % 14;
          bar.root = nxt < 12 ? nxt : (nxt === 12 ? CT_HOLD : CT_NO_CHORD);
          bar.customNotes = null;
        }
        auditionFocus();
      } else if (key === "d1") {
        const nextQ = (bar.quality + delta + CT_QUAL.length) % CT_QUAL.length;
        for (const bi of targets) {
          if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
          state.bars[bi].quality = nextQ;
          state.bars[bi].customNotes = null;
        }
        auditionFocus();
      } else if (key === "d2") {
        const nextE = (bar.ext + delta + CT_EXT.length) % CT_EXT.length;
        for (const bi of targets) {
          if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
          state.bars[bi].ext = nextE;
          state.bars[bi].customNotes = null;
        }
        auditionFocus();
      } else if (key === "d3") {
        const nextInv = (bar.inv + delta + 4) % 4;
        for (const bi of targets) {
          if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
          state.bars[bi].inv = nextInv;
          state.bars[bi].customNotes = null;
        }
        auditionFocus();
      } else if (key === "d4") {
        for (const bi of targets) {
          if (state.bars[bi].root < 12) {
            state.bars[bi].oct = clamp((Number(state.bars[bi].oct) || 0) + delta, -2, 2);
            if (Array.isArray(state.bars[bi].customNotes)) {
              state.bars[bi].customNotes = state.bars[bi].customNotes.map((n) => clamp(n + delta * 12, 24, 108));
            }
          }
        }
        auditionFocus();
      } else if (key === "b0") {
        t.chordMode = clamp(t.chordMode + delta, 0, CHORD_MODES.length - 1);
        midi.sendTrackParam(state.track, P.CHORD, t.chordMode);
      } else if (key === "b1") {
        t.strum = clamp(t.strum + delta, -64, 63);
        midi.sendTrackParam(state.track, P.STRUM, t.strum);
      }
    } else {
      if (key === "d0") { t.p1 = clamp(t.p1 + delta, 0, 127); midi.sendTrackParam(state.track, P.ED_SHP, t.p1); }
      else if (key === "d1") { t.p2 = clamp(t.p2 + delta, 0, 127); midi.sendTrackParam(state.track, P.ED_PIT, t.p2); }
      else if (key === "d2") { t.flt = clamp(t.flt + delta, 0, 127); midi.sendTrackParam(state.track, P.ED_FLT, t.flt); synth.setLiveFilter(t.flt, t.res); }
      else if (key === "d3") { t.res = clamp(t.res + delta, 0, 127); midi.sendTrackParam(state.track, P.DIST, t.res); synth.setLiveFilter(t.flt, t.res); }
      else if (key === "d4") { t.glide = clamp(t.glide + delta, 0, 127); midi.sendTrackParam(state.track, P.GLIDE, t.glide); }
      else if (key === "b0") { t.lfoDepth = clamp(t.lfoDepth + delta, 0, 127); midi.sendTrackParam(state.track, P.LD_FLT, t.lfoDepth); }
      else if (key === "b1") { t.lfoRate = clamp(t.lfoRate + delta, 0, 127); midi.sendTrackParam(state.track, P.LRATE, t.lfoRate); }
    }
    render();
  }

  function bindEvents() {
    // Populate dropdowns (idempotent: preserves pre-hydrated <option> DOM for zero-flash load)
    const setOptsIfEmpty = (el, html) => { if (el && el.options.length === 0) el.innerHTML = html; };
    setOptsIfEmpty($("sel-scale"), SCALES.map((s, i) => `<option value="${i}">${s.name}</option>`).join(""));
    const engOpts = ENGINES.map((e, i) => `<option value="${i}">${e}</option>`).join("");
    setOptsIfEmpty($("sel-engine"), engOpts);
    setOptsIfEmpty($("hdr-engine"), engOpts);
    const vibeOpts = Object.entries(PROG_PRESETS).map(([k, p]) => `<option value="${k}">${p.label || k}</option>`).join("");
    setOptsIfEmpty($("sel-vibe"), vibeOpts);
    setOptsIfEmpty($("sel-prog"), vibeOpts);
    setOptsIfEmpty($("midi-ch"), `<option value="0">ALL</option>` + Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">CH ${i + 1}</option>`).join(""));
    setOptsIfEmpty($("pick-qual"), CT_QUAL.map((q, i) => `<option value="${i}">${q.short}</option>`).join(""));
    setOptsIfEmpty($("pick-ext"), CT_EXT.map((e, i) => `<option value="${i}">${e.name}</option>`).join(""));

    // Old-Growth discrete chord pickers (ROOT / QUAL / EXT / INV / OCT)
    $("pick-root")?.addEventListener("change", (e) => {
      pushUndo();
      const val = Number(e.target.value);
      for (const bi of targetBarIndices()) {
        state.bars[bi].root = val;
        state.bars[bi].customNotes = null;
      }
      if (val < 12) auditionFocus();
      render();
    });
    $("pick-qual")?.addEventListener("change", (e) => {
      pushUndo();
      const q = Number(e.target.value);
      for (const bi of targetBarIndices()) {
        if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
        state.bars[bi].quality = q;
        state.bars[bi].customNotes = null;
      }
      auditionFocus();
      render();
    });
    $("pick-ext")?.addEventListener("change", (e) => {
      pushUndo();
      const ex = Number(e.target.value);
      for (const bi of targetBarIndices()) {
        if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
        state.bars[bi].ext = ex;
        state.bars[bi].customNotes = null;
      }
      auditionFocus();
      render();
    });
    document.querySelectorAll("[data-disc-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [k, d] = btn.dataset.discStep.split(":");
        adjustDial(k, Number(d));
      });
    });
    $("seg-inv")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-inv]");
      if (!btn) return;
      pushUndo();
      const inv = Number(btn.dataset.inv);
      for (const bi of targetBarIndices()) {
        if (state.bars[bi].root > 11) state.bars[bi].root = state.keyRoot;
        state.bars[bi].inv = inv;
        state.bars[bi].customNotes = null;
      }
      auditionFocus();
      render();
    });
    $("seg-oct")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-oct]");
      if (!btn) return;
      const oct = Number(btn.dataset.oct);
      for (const bi of targetBarIndices()) {
        if (state.bars[bi].root < 12) {
          const prevOct = Number(state.bars[bi].oct) || 0;
          state.bars[bi].oct = oct;
          if (Array.isArray(state.bars[bi].customNotes)) {
            const diff = (oct - prevOct) * 12;
            state.bars[bi].customNotes = state.bars[bi].customNotes.map((n) => Math.max(24, Math.min(108, n + diff)));
          }
        }
      }
      auditionFocus();
      render();
    });

    // Separate Score sheet light/dark toggle (always defaults to crisp light paper; independently toggleable)
    const applyScoreTheme = (st) => {
      $("score-sheet")?.setAttribute("data-score-theme", st);
      if ($("btn-score-theme")) $("btn-score-theme").textContent = st === "dark" ? "SHEET: DARK" : "SHEET: LIGHT";
      updateScoreOverlay();
    };
    applyScoreTheme("light");
    $("btn-score-theme")?.addEventListener("click", () => {
      const cur = $("score-sheet")?.getAttribute("data-score-theme") || "light";
      applyScoreTheme(cur === "dark" ? "light" : "dark");
    });

    // Dark / Light Theme toggle (persisted + respects system preference; score stays light unless toggled)
    const applyTheme = (theme) => {
      if (document.documentElement.getAttribute("data-theme") !== theme) {
        document.documentElement.setAttribute("data-theme", theme);
      }
      const lbl = theme === "dark" ? "LIGHT" : "DARK";
      const btn = $("btn-theme");
      if (btn && btn.textContent !== lbl) btn.textContent = lbl;
      try { localStorage.setItem("fm1-theme", theme); } catch {}
    };
    let initTheme = "light";
    try {
      const saved = localStorage.getItem("fm1-theme");
      if (saved === "dark" || saved === "light") initTheme = saved;
      else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) initTheme = "dark";
    } catch {}
    applyTheme(initTheme);
    $("btn-theme")?.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "dark" ? "light" : "dark");
    });

    // Accidental (♭/♯) and Transpose Follow/Stay toggles
    $("btn-acc").addEventListener("click", () => { state.useSharps = !state.useSharps; render(); });
    $("btn-follow").addEventListener("click", () => { state.transposeFollow = !state.transposeFollow; render(); });

    // View mode tabs
    $("tab-chord").addEventListener("click", () => { state.view = "chord"; render(); });
    $("tab-synth").addEventListener("click", () => { state.view = "synth"; render(); });
    $("tab-score").addEventListener("click", () => { state.view = "score"; render(); });
    $("tab-midi").addEventListener("click", () => {
      state.view = "midi";
      render();
      // Auto-center piano roll vertically around Middle C (C4 = MIDI 60)
      const rw = $("roll-wrap");
      if (rw) rw.scrollTop = Math.max(0, (ROLL_HI - 64) * rollRowH - rw.clientHeight / 3);
    });

    // Score-specific controls (bars per system, print/PDF, clickable engraved measures)
    $("btn-score-sys")?.addEventListener("click", () => {
      state.scorePerSys = state.scorePerSys === 4 ? 8 : 4;
      renderScore();
      if ($("btn-score-sys")) $("btn-score-sys").textContent = `${state.scorePerSys} / SYS`;
    });
    $("btn-score-print")?.addEventListener("click", () => window.print());
    $("score-pages")?.addEventListener("click", (e) => {
      const hit = e.target.closest("[data-score-bar]");
      if (!hit) return;
      selectBar(Number(hit.dataset.scoreBar), e);
      auditionFocus();
      render();
    });

    // Inline chord controls in Score & MIDI Roll toolbar
    $("conv-vlead").addEventListener("click", () => {
      const t = state.tracks[0];
      t.vlead = t.vlead ? 0 : 1;
      midi.sendTrackParam(0, P.VLEAD, t.vlead);
      render();
      auditionFocus();
    });
    $("conv-acc").addEventListener("click", () => { state.useSharps = !state.useSharps; render(); });
    document.querySelectorAll("[data-conv-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [k, d] = btn.dataset.convStep.split(":");
        adjustDial(k, Number(d));
      });
    });

    // Lossless conversion exports & imports
    $("exp-mid").addEventListener("click", exportMidiFile);
    $("exp-wav")?.addEventListener("click", (e) => exportWavFile(e.currentTarget));
    $("exp-svg").addEventListener("click", exportSvgFile);
    $("exp-xml").addEventListener("click", exportMusicXml);
    $("exp-abc").addEventListener("click", exportAbc);
    $("exp-json").addEventListener("click", exportCanonJson);

    // Header Play Keys toggle & 1-click Share Link + Vibe Starter & Band Groove cycler
    $("btn-keys-toggle")?.addEventListener("click", () => {
      state.keysOpen = !state.keysOpen;
      render();
    });
    $("btn-pk-close")?.addEventListener("click", () => {
      state.keysOpen = false;
      render();
    });
    $("btn-share-link")?.addEventListener("click", (e) => shareSongLink(e.currentTarget));
    $("sel-vibe")?.addEventListener("change", (e) => {
      pushUndo("Before Vibe Change");
      loadProgressionPreset(e.target.value);
      auditionFocus();
      render();
    });
    $("btn-groove")?.addEventListener("click", () => {
      const idx = GROOVE_ORDER.indexOf(state.groove);
      state.groove = GROOVE_ORDER[(idx + 1) % GROOVE_ORDER.length];
      applyGrooveToTracks(state.groove);
      const g = StudioAudio?.GROOVES?.[state.groove];
      if (g) state.swing = g.swing;
      render();
    });
    $("sel-groove")?.addEventListener("change", (e) => {
      state.groove = e.target.value;
      applyGrooveToTracks(state.groove);
      const g = StudioAudio?.GROOVES?.[state.groove];
      if (g) state.swing = g.swing;
      render();
    });
    $("drum-grid")?.addEventListener("click", (e) => {
      const aud = e.target.closest("[data-drum-aud]");
      if (aud) {
        const kit = StudioAudio?.GROOVES?.[state.groove]?.kit || "lofi";
        synth.playDrum(aud.dataset.drumAud, 0.9, state.tracks[3], null, kit);
        return;
      }
      const cell = e.target.closest("[data-drum-step]");
      if (!cell) return;
      const lane = cell.dataset.lane;
      const st = Number(cell.dataset.drumStep);
      const t3 = state.tracks[3];
      if (!t3.lanes) applyGrooveToTracks(state.groove);
      pushUndo("Before Drum Step Edit");
      const next = t3.lanes[lane][st] > 0 ? 0 : 0.9;
      t3.lanes[lane][st] = next;
      syncDrumStepsUnion(t3);
      if (next > 0) {
        const kit = StudioAudio?.GROOVES?.[state.groove]?.kit || "lofi";
        synth.playDrum(lane, next, t3, null, kit);
      }
      render();
    });
    $("btn-drum-clear")?.addEventListener("click", () => {
      pushUndo("Before Clear Drums");
      state.tracks[3].lanes = makeEmptyDrumLanes();
      syncDrumStepsUnion(state.tracks[3]);
      render();
    });
    $("btn-conv-groove")?.addEventListener("click", () => $("btn-groove")?.click());
    $("btn-conv-auto-trk")?.addEventListener("click", () => {
      if (state.track !== 1 && state.track !== 2) return;
      pushUndo("Before Reset Track to Auto");
      resetTrackToAuto(state.track);
      state.selectedRollNotes.clear();
      render();
    });
    $("btn-conv-clear-trk")?.addEventListener("click", () => {
      if (state.track === 3) {
        $("btn-drum-clear")?.click();
      } else if (state.track === 1 || state.track === 2) {
        pushUndo("Before Clear Track");
        state.tracks[state.track].steps = Array(16).fill(0);
        state.tracks[state.track].barNotes = {};
        state.selectedRollNotes.clear();
        render();
      }
    });
    let rollResizeRaf = 0;
    window.addEventListener("resize", () => {
      const liveLens = state.playmode ? state.playLens : state.view;
      if (liveLens !== "midi" || (state.track === 3 && !state.playmode)) return;
      if (rollResizeRaf) cancelAnimationFrame(rollResizeRaf);
      rollResizeRaf = requestAnimationFrame(() => {
        rollResizeRaf = 0;
        renderPianoRoll();
      });
    });
    $("inp-swing")?.addEventListener("input", (e) => {
      state.swing = Math.max(0, Math.min(60, Number(e.target.value) || 0));
      schedulePersistPatch();
    });
    document.querySelectorAll("[data-pk-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.keysMode = btn.dataset.pkMode;
        renderPlayKeys();
      });
    });
    $("pk-surface")?.addEventListener("pointerdown", (e) => {
      const trkEl = e.target.closest("[data-pk-trk-midi]");
      if (trkEl && (state.track === 1 || state.track === 2)) {
        trkEl.classList.add("pressed");
        setTimeout(() => trkEl.classList.remove("pressed"), 180);
        triggerTrackNote(state.track, Number(trkEl.dataset.pkTrkMidi));
        return;
      }
      const pad = e.target.closest("[data-pk-pad]");
      if (pad) {
        pad.classList.add("pressed");
        setTimeout(() => pad.classList.remove("pressed"), 180);
        triggerPlayPad(Number(pad.dataset.pkPad));
        return;
      }
      const key = e.target.closest("[data-pk-midi]");
      if (key) {
        key.classList.add("pressed");
        setTimeout(() => key.classList.remove("pressed"), 180);
        triggerPlaySurfaceNote(Number(key.dataset.pkMidi), state.keysMode === "top");
      }
    });

    // Chord Chart export menu (Copy Text, .txt, ChordPro .cho, iReal Pro .html)
    const setChartMenuOpen = (open) => {
      const pop = $("chart-pop");
      const btn = $("btn-chart-menu");
      if (!pop) return;
      if (open && btn) {
        const r = btn.getBoundingClientRect();
        pop.style.top = `${Math.round(r.bottom + 4)}px`;
        pop.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
      }
      pop.classList.toggle("hidden", !open);
      btn?.setAttribute("aria-expanded", String(open));
    };
    $("btn-chart-menu")?.addEventListener("click", (e) => {
      e.stopPropagation();
      setChartMenuOpen($("chart-pop")?.classList.contains("hidden"));
    });
    $("exp-chart-copy")?.addEventListener("click", async () => {
      setChartMenuOpen(false);
      const txt = buildTextChart();
      try { await navigator.clipboard.writeText(txt); } catch {}
      const btn = $("btn-chart-menu");
      if (btn) { btn.textContent = "COPIED ✓"; setTimeout(() => { btn.textContent = "CHART ▾"; }, 1400); }
    });
    $("exp-chart-txt")?.addEventListener("click", () => {
      setChartMenuOpen(false);
      const slug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
      downloadFile(`fm1-canon-${slug}.txt`, buildTextChart(), "text/plain");
    });
    $("exp-chart-cho")?.addEventListener("click", () => {
      setChartMenuOpen(false);
      const slug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
      downloadFile(`fm1-canon-${slug}.cho`, buildChordPro(), "text/plain");
    });
    $("exp-chart-ireal")?.addEventListener("click", () => {
      setChartMenuOpen(false);
      const slug = pcName(state.keyRoot).replace("♭", "b").replace("♯", "s");
      downloadFile(`fm1-canon-${slug}.ireal.html`, buildIrealHtml(), "text/html");
    });
    async function openInCanonConvert({ newTab = true } = {}) {
      // Open synchronously inside the click gesture so Safari (desktop & iOS) and Chrome never block it
      const win = newTab ? window.open("", "_blank") : null;
      try {
        const xml = buildMusicXml();
        const raw = new TextEncoder().encode(xml);
        let payload;
        const toB64Url = (bytes) => {
          let bin = "";
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        };
        if (typeof CompressionStream !== "undefined") {
          const cs = new CompressionStream("gzip");
          const outPromise = new Response(cs.readable).arrayBuffer();
          const w = cs.writable.getWriter();
          await w.write(raw);
          await w.close();
          payload = toB64Url(new Uint8Array(await outPromise));
        } else {
          payload = `u:${toB64Url(raw)}`;
        }
        const params = new URLSearchParams();
        params.set("open", payload);
        params.set("name", `fm1-canon-${pcName(state.keyRoot).replace(/♭/g, "b").replace(/♯/g, "s").toLowerCase()}.musicxml`);
        params.set("view", "score");
        const targetUrl = `https://canonchords.com/convert#${params.toString()}`;
        if (win) {
          try { win.opener = null; } catch {}
          win.location.href = targetUrl;
        } else {
          window.location.href = targetUrl;
        }
      } catch (err) {
        if (win) { try { win.close(); } catch {} }
        alert(`Could not open in Canon Convert: ${err?.message || err}`);
      }
    }
    $("btn-open-canon")?.addEventListener("click", () => {
      void openInCanonConvert({ newTab: true });
    });
    for (const id of ["nav-canon-convert", "mob-nav-canon-convert"]) {
      $(id)?.addEventListener("click", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        void openInCanonConvert({ newTab: Boolean(e.metaKey || e.ctrlKey || e.shiftKey) });
      });
    }
    $("imp-json").addEventListener("click", () => openSongImportDrawer("picker"));
    $("btn-song-imp-browse")?.addEventListener("click", (e) => { e.stopPropagation(); $("imp-json-file").click(); });
    $("song-imp-drop")?.addEventListener("click", () => $("imp-json-file").click());
    $("song-imp-drop")?.addEventListener("dragover", (e) => { e.preventDefault(); e.currentTarget.style.borderColor = "var(--accent)"; });
    $("song-imp-drop")?.addEventListener("dragleave", (e) => { e.currentTarget.style.borderColor = ""; });
    $("song-imp-drop")?.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.currentTarget.style.borderColor = "";
      const f = e.dataTransfer?.files?.[0];
      if (f) await importSongFile(f);
    });
    $("btn-song-imp-paste")?.addEventListener("click", async () => {
      const txt = $("song-imp-paste")?.value?.trim() || "";
      if (!txt) return;
      const bytes = new TextEncoder().encode(txt);
      await importSongBytes(bytes, "pasted-song.txt");
    });
    $("btn-song-imp-other")?.addEventListener("click", () => showSongImportView("picker"));
    $("imp-json-file").addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (f) await importSongFile(f);
      e.target.value = "";
    });
    $("btn-song-imp-close")?.addEventListener("click", closeSongImportDrawer);
    $("btn-song-imp-apply")?.addEventListener("click", () => {
      if (!importedSong) return;
      loadImportedSlot(0);
      closeSongImportDrawer();
    });

    // Interactive DAW Piano Roll:
    // - Track 1 (Chords): click to add chord tone, drag ↑↓ to move, Shift/Cmd-click to multi-select, dbl/right-click to delete
    // - Track 2 (Bass) & Track 3 (Lead): click any cell to draw note, drag ↑↓/←→ to move pitch/step, drag right edge for length, dbl/right-click to delete
    $("roll-keys").addEventListener("pointerdown", (e) => {
      const keyEl = e.target.closest("[data-roll-key]");
      if (!keyEl) return;
      const midiNote = Number(keyEl.dataset.rollKey);
      const trk = state.track === 1 || state.track === 2 ? state.track : 0;
      synth.playChord([midiNote], state.tracks[trk], 0.45, trk > 0 ? { voiceMode: "synth", velocity: 0.85, allowStrum: false } : {});
      midi.sendNotes([midiNote], true, 96, trk);
      setTimeout(() => midi.sendNotes([midiNote], false, 0, trk), 280);
    });

    $("roll-ruler").addEventListener("click", (e) => {
      const hdr = e.target.closest("[data-roll-bar]");
      if (!hdr) return;
      selectBar(Number(hdr.dataset.rollBar), e);
      auditionFocus();
      render();
    });

    let rollDrag = null;
    const rollCanvas = $("roll-canvas");
    rollCanvas.addEventListener("pointerdown", (e) => {
      // Track 2 (Bass) & Track 3 (Lead): full interactive melody/bass piano roll
      if (state.track === 1 || state.track === 2) {
        const trkIdx = state.track;
        const { lo: loMidi, hi: hiMidi } = trackMidiBounds(trkIdx);
        const stepW = rollBeatW / 4;
        const trkNoteEl = e.target.closest("[data-roll-trk-step]");
        if (trkNoteEl) {
          const origBar = Number(trkNoteEl.dataset.rollTrkBar);
          const origStep = Number(trkNoteEl.dataset.rollTrkStep);
          const origMidi = Number(trkNoteEl.dataset.rollTrkMidi);
          const origDur = Number(trkNoteEl.dataset.rollTrkDur) || 2;
          state.focus = origBar;
          state.recStep = origStep;
          if (e.altKey) {
            pushUndo("Before Delete Note");
            deleteTrackNote(trkIdx, origBar, origStep);
            state.selectedRollNotes.clear();
            render();
            return;
          }
          const isResize = Boolean(e.target.closest("[data-roll-resize]"));
          state.selectedRollNotes = new Set([`t${trkIdx}:${origBar}:${origStep}`]);
          rollDrag = {
            mode: isResize ? "trk-resize" : "trk-move",
            trkIdx,
            origBar, origStep, origMidi, origDur,
            curBar: origBar, curStep: origStep, curMidi: origMidi, curDur: origDur,
            startX: e.clientX, startY: e.clientY,
            stepW, loMidi, hiMidi,
            moved: false, pushed: false,
          };
          rollCanvas.setPointerCapture(e.pointerId);
          renderPianoRoll();
          return;
        }
        // Clicked empty grid cell -> place pitched melody/bass note at exact (bar, step16, midi)
        const rect = rollCanvas.getBoundingClientRect();
        const x = Math.max(0, e.clientX - rect.left);
        const y = Math.max(0, e.clientY - rect.top);
        const barIdx = Math.max(0, Math.min(loopLen() - 1, Math.floor(x / (rollBeatW * 4))));
        const step16 = Math.max(0, Math.min(15, Math.floor((x - barIdx * rollBeatW * 4) / stepW)));
        const pitch = Math.max(loMidi, Math.min(hiMidi, hiMidi - Math.floor(y / rollRowH)));
        pushUndo("Before Add Melody Note");
        putTrackNote(trkIdx, barIdx, step16, pitch, 2, false);
        state.focus = barIdx;
        state.recStep = step16;
        state.selectedRollNotes = new Set([`t${trkIdx}:${barIdx}:${step16}`]);
        synth.playChord([pitch], state.tracks[trkIdx], 0.35, { voiceMode: "synth", velocity: 0.82, allowStrum: false });
        render();
        return;
      }
      const noteEl = e.target.closest("[data-roll-midi]");
      if (noteEl) {
        const barIdx = Number(noteEl.dataset.rollBar);
        const origMidi = Number(noteEl.dataset.rollMidi);
        const noteKey = `${barIdx}:${origMidi}`;
        if (e.altKey) {
          const cur = voiceSpineBar(barIdx).notes.filter((n) => n !== origMidi);
          applyNotesToBar(barIdx, cur);
          state.selectedRollNotes.delete(noteKey);
          auditionFocus();
          render();
          return;
        }
        const multiAttempt = Boolean(e.shiftKey || e.metaKey || e.ctrlKey);
        if (multiAttempt) {
          if (state.selectedRollNotes.has(noteKey)) state.selectedRollNotes.delete(noteKey);
          else state.selectedRollNotes.add(noteKey);
        } else if (!state.selectedRollNotes.has(noteKey)) {
          // Default: select and move ONLY this single note
          state.selectedRollNotes.clear();
          state.selectedRollNotes.add(noteKey);
        }
        // Snapshot the starting notes of every bar involved in this drag
        const targets = Array.from(state.selectedRollNotes).map((k) => {
          const [b, m] = k.split(":").map(Number);
          return { barIdx: b, origMidi: m };
        });
        const barSnapshots = new Map();
        for (const t of targets) {
          if (!barSnapshots.has(t.barIdx)) {
            barSnapshots.set(t.barIdx, [...voiceSpineBar(t.barIdx).notes]);
          }
        }
        state.focus = barIdx;
        state.selectedBars = new Set([barIdx]);
        rollDrag = { mode: "chord", targets, barSnapshots, startY: e.clientY, lastDelta: 0, moved: false };
        rollCanvas.setPointerCapture(e.pointerId);
        renderPianoRoll();
        return;
      }
      // Clicked empty grid cell -> clear note multi-selection & add exact pitch to that bar
      state.selectedRollNotes.clear();
      const rect = rollCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const barIdx = Math.max(0, Math.min(loopLen() - 1, Math.floor(x / (rollBeatW * 4))));
      const pitch = Math.max(ROLL_LO, Math.min(ROLL_HI, ROLL_HI - Math.floor(y / rollRowH)));
      selectBar(barIdx);
      const cur = voiceSpineBar(barIdx).notes;
      if (!cur.includes(pitch)) {
        applyNotesToBar(barIdx, [...cur, pitch]);
        state.selectedRollNotes.add(`${barIdx}:${pitch}`);
        synth.playChord([pitch], state.tracks[0], 0.4);
        render();
      }
    });
    rollCanvas.addEventListener("pointermove", (e) => {
      if (!rollDrag || !rollCanvas.hasPointerCapture(e.pointerId)) return;
      if (rollDrag.mode === "trk-resize") {
        const dSteps = Math.round((e.clientX - rollDrag.startX) / rollDrag.stepW);
        const newDur = Math.max(1, Math.min(16 - rollDrag.origStep, rollDrag.origDur + dSteps));
        if (newDur === rollDrag.curDur) return;
        if (!rollDrag.pushed) { pushUndo("Before Resize Note"); rollDrag.pushed = true; }
        rollDrag.curDur = newDur;
        rollDrag.moved = true;
        putTrackNote(rollDrag.trkIdx, rollDrag.origBar, rollDrag.origStep, rollDrag.origMidi, newDur, true);
        render();
        return;
      }
      if (rollDrag.mode === "trk-move") {
        const dSemi = Math.round((rollDrag.startY - e.clientY) / rollRowH);
        const dSteps = Math.round((e.clientX - rollDrag.startX) / rollDrag.stepW);
        const totalSteps = loopLen() * 16;
        const absStep = Math.max(0, Math.min(totalSteps - 1, rollDrag.origBar * 16 + rollDrag.origStep + dSteps));
        const newBar = Math.floor(absStep / 16);
        const newStep = absStep % 16;
        const newMidi = Math.max(rollDrag.loMidi, Math.min(rollDrag.hiMidi, rollDrag.origMidi + dSemi));
        if (newBar === rollDrag.curBar && newStep === rollDrag.curStep && newMidi === rollDrag.curMidi) return;
        if (!rollDrag.pushed) { pushUndo("Before Move Note"); rollDrag.pushed = true; }
        deleteTrackNote(rollDrag.trkIdx, rollDrag.curBar, rollDrag.curStep);
        const pitchChanged = newMidi !== rollDrag.curMidi;
        rollDrag.curBar = newBar;
        rollDrag.curStep = newStep;
        rollDrag.curMidi = newMidi;
        rollDrag.moved = true;
        putTrackNote(rollDrag.trkIdx, newBar, newStep, newMidi, rollDrag.origDur, false);
        state.focus = newBar;
        state.recStep = newStep;
        state.selectedRollNotes = new Set([`t${rollDrag.trkIdx}:${newBar}:${newStep}`]);
        if (pitchChanged) {
          synth.playChord([newMidi], state.tracks[rollDrag.trkIdx], 0.3, { voiceMode: "synth", velocity: 0.8, allowStrum: false });
        }
        render();
        return;
      }
      const dSemi = Math.round((rollDrag.startY - e.clientY) / rollRowH);
      if (dSemi === rollDrag.lastDelta) return;
      rollDrag.lastDelta = dSemi;
      rollDrag.moved = true;

      // Group moved targets by bar so untouched notes stay 100% frozen in place
      const byBar = new Map();
      for (const t of rollDrag.targets) {
        if (!byBar.has(t.barIdx)) byBar.set(t.barIdx, new Set());
        byBar.get(t.barIdx).add(t.origMidi);
      }
      const nextSel = new Set();
      const previewNotes = [];
      for (const [bIdx, movedSet] of byBar.entries()) {
        const snap = rollDrag.barSnapshots.get(bIdx) || [];
        const updated = snap.map((n) => {
          if (!movedSet.has(n)) return n;
          const shifted = Math.max(ROLL_LO, Math.min(ROLL_HI, n + dSemi));
          nextSel.add(`${bIdx}:${shifted}`);
          previewNotes.push(shifted);
          return shifted;
        });
        applyNotesToBar(bIdx, updated);
      }
      state.selectedRollNotes = nextSel;
      if (previewNotes.length) synth.playChord(previewNotes, state.tracks[0], 0.35);
      render();
    });
    rollCanvas.addEventListener("pointerup", () => {
      if (rollDrag && !rollDrag.moved) {
        if (rollDrag.mode === "trk-move" || rollDrag.mode === "trk-resize") {
          synth.playChord([rollDrag.origMidi], state.tracks[rollDrag.trkIdx], 0.32, { voiceMode: "synth", velocity: 0.82, allowStrum: false });
        } else {
          auditionFocus();
        }
      }
      rollDrag = null;
    });
    rollCanvas.addEventListener("dblclick", (e) => {
      const trkEl = e.target.closest("[data-roll-trk-step]");
      if (trkEl && (state.track === 1 || state.track === 2)) {
        pushUndo("Before Delete Note");
        deleteTrackNote(state.track, Number(trkEl.dataset.rollTrkBar), Number(trkEl.dataset.rollTrkStep));
        state.selectedRollNotes.clear();
        render();
        return;
      }
      const noteEl = e.target.closest("[data-roll-midi]");
      if (!noteEl) return;
      const barIdx = Number(noteEl.dataset.rollBar);
      const midiNote = Number(noteEl.dataset.rollMidi);
      const cur = voiceSpineBar(barIdx).notes.filter((n) => n !== midiNote);
      applyNotesToBar(barIdx, cur);
      state.selectedRollNotes.delete(`${barIdx}:${midiNote}`);
      auditionFocus();
      render();
    });
    rollCanvas.addEventListener("contextmenu", (e) => {
      const trkEl = e.target.closest("[data-roll-trk-step]");
      if (trkEl && (state.track === 1 || state.track === 2)) {
        e.preventDefault();
        pushUndo("Before Delete Note");
        deleteTrackNote(state.track, Number(trkEl.dataset.rollTrkBar), Number(trkEl.dataset.rollTrkStep));
        state.selectedRollNotes.clear();
        render();
        return;
      }
      const noteEl = e.target.closest("[data-roll-midi]");
      if (!noteEl) return;
      e.preventDefault();
      const barIdx = Number(noteEl.dataset.rollBar);
      const midiNote = Number(noteEl.dataset.rollMidi);
      const cur = voiceSpineBar(barIdx).notes.filter((n) => n !== midiNote);
      applyNotesToBar(barIdx, cur);
      state.selectedRollNotes.delete(`${barIdx}:${midiNote}`);
      auditionFocus();
      render();
    });

    // Scale selector
    $("sel-scale").addEventListener("change", (e) => {
      state.scale = Number(e.target.value);
      midi.sendTrackParam(state.track, P.SCALE, state.scale);
      render();
    });

    // Dial vertical drag & wheel
    document.querySelectorAll("[data-dial-drag]").forEach((el) => {
      const key = el.dataset.dialDrag;
      const isStepped = () => key === "key" || (state.view === "chord" && ["d0", "d1", "d2", "d3", "d4", "b0"].includes(key));
      let startY = 0, acc = 0;

      el.addEventListener("pointerdown", (e) => {
        if (["d0", "d1", "d2", "d3", "d4", "b0", "b1", "fx1", "fx2", "pan", "level"].includes(key)) state.selectedDial = key;
        startY = e.clientY; acc = 0;
        el.setPointerCapture(e.pointerId);
        render();
      });
      el.addEventListener("pointermove", (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        const dy = startY - e.clientY;
        startY = e.clientY;
        acc += dy;
        const stepPx = isStepped() ? 16 : 2.2;
        if (Math.abs(acc) >= stepPx) {
          const steps = Math.trunc(acc / stepPx);
          acc -= steps * stepPx;
          adjustDial(key, steps);
        }
      });
      el.addEventListener("wheel", (e) => {
        e.preventDefault();
        const dir = e.deltaY < 0 ? 1 : -1;
        adjustDial(key, isStepped() ? dir : dir * 3);
      }, { passive: false });
    });

    // Bottom left cells b2 & b3 (VLEAD/DEST & RHYTHM/SHAPE)
    $("cell-b2").addEventListener("click", () => {
      const t = state.tracks[state.track];
      if (state.view === "chord") {
        t.vlead = t.vlead ? 0 : 1;
        midi.sendTrackParam(state.track, P.VLEAD, t.vlead);
      } else {
        t.lfoDest = (t.lfoDest + 1) % LFO_DESTS.length;
      }
      render();
    });
    $("cell-b3").addEventListener("click", () => {
      if (state.view === "chord") {
        const nextPat = (state.bars[state.focus].pat + 1) % CT_PAT.length;
        for (const bi of targetBarIndices()) state.bars[bi].pat = nextPat;
      } else {
        const t = state.tracks[state.track];
        t.lfoWave = (t.lfoWave + 1) % LFO_WAVES.length;
        midi.sendTrackParam(state.track, P.LWAVE, t.lfoWave);
      }
      render();
    });

    // Inline Chord Typing: Header click-to-type + CHORD toolbar quick-type input
    const openHdrChordInput = () => {
      if (state.view === "synth") return;
      const titleEl = $("hdr-title");
      const inp = $("hdr-chord-inp");
      if (!titleEl || !inp) return;
      titleEl.classList.add("hidden");
      inp.value = formatBarName(state.bars[state.focus]);
      inp.classList.remove("hidden");
      inp.focus();
      inp.select();
    };
    const closeHdrChordInput = () => {
      $("hdr-chord-inp")?.classList.add("hidden");
      if (state.view !== "synth") $("hdr-title")?.classList.remove("hidden");
    };
    $("hdr-title")?.addEventListener("click", openHdrChordInput);
    $("hdr-chord-inp")?.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const ok = await applyTypedChords(e.target.value, e.shiftKey);
        if (ok) closeHdrChordInput();
        else e.target.select();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeHdrChordInput();
      }
    });
    $("hdr-chord-inp")?.addEventListener("blur", closeHdrChordInput);

    const typeInp = $("inp-type-chord");
    typeInp?.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const ok = await applyTypedChords(typeInp.value, e.shiftKey);
        if (ok) { typeInp.value = ""; typeInp.blur(); }
      } else if (e.key === "Escape") {
        typeInp.value = "";
        typeInp.blur();
      }
    });
    $("btn-type-append")?.addEventListener("click", async () => {
      if (!typeInp) return;
      if (!typeInp.value.trim()) { typeInp.focus(); return; }
      const ok = await applyTypedChords(typeInp.value, true);
      if (ok) typeInp.value = "";
    });

    // Playmode controls (header button, floating HUD, lens switcher, fullscreen, idle auto-hide)
    $("btn-playmode")?.addEventListener("click", () => enterPlaymode());
    $("pm-play")?.addEventListener("click", () => (state.playing ? stopTransport() : startTransport()));
    $("pm-exit")?.addEventListener("click", exitPlaymode);
    $("pm-fs")?.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    });
    document.querySelectorAll("[data-pm-lens]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.playLens = btn.dataset.pmLens;
        render();
        if (state.playLens === "quiet") startVisWave();
        else if (state.playLens === "midi") {
          const rw = $("roll-wrap");
          if (rw) rw.scrollTop = Math.max(0, (ROLL_HI - 64) * rollRowH - rw.clientHeight / 3);
        }
        wakePlayHud();
      });
    });
    $("vis-bars")?.addEventListener("click", (e) => {
      const seg = e.target.closest("[data-vis-bar]");
      if (!seg) return;
      state.focus = Number(seg.dataset.visBar);
      state.selectedBars = new Set([state.focus]);
      auditionFocus();
      renderPlayVis();
    });
    document.addEventListener("pointermove", () => { if (state.playmode) wakePlayHud(); });

    // Magic Canon Dice Shuffle buttons & Undo / History Popover
    $("btn-undo")?.addEventListener("click", undo);
    $("btn-undo-hist")?.addEventListener("click", (e) => {
      e.stopPropagation();
      undoPopOpen = !undoPopOpen;
      renderUndoPopover();
    });
    $("btn-redo-pop")?.addEventListener("click", () => { redo(); renderUndoPopover(); });
    $("undo-pop-list")?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-undo-idx]");
      if (row) jumpToUndo(Number(row.dataset.undoIdx));
    });
    $("btn-shuffle-spine")?.addEventListener("click", (e) => shuffleSpineOrSelection(e.currentTarget));
    $("btn-conv-shuffle")?.addEventListener("click", (e) => shuffleSpineOrSelection(e.currentTarget));

    // Header engine selector (SYNTH view) — syncs engine live to FM-1 and re-dumps its sound
    const selectEngine = (eng) => {
      state.tracks[state.track].engine = eng;
      if (midi.connected) {
        midi.sendSysEx(27, [state.track]).then(() => {
          midi.sendGlobalParam(G_ENGSEL, eng);
          setTimeout(() => midi.dumpTrack(state.track).then(() => render()), 80);
        });
      }
      render();
    };
    $("hdr-engine")?.addEventListener("change", (e) => selectEngine(Number(e.target.value)));

    // Direct SVG Envelope node dragging (+ nodes on the ADSR curve)
    const envSvg = $("env-svg");
    const svgPt = (e) => {
      const ctm = envSvg?.getScreenCTM();
      if (!ctm) return { x: 0, y: 0 };
      const p = envSvg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      return p.matrixTransform(ctm.inverse());
    };
    const bindEnvNode = (id, onDrag) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        onDrag(svgPt(e));
      });
      el.addEventListener("pointermove", (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        onDrag(svgPt(e));
      });
    };
    bindEnvNode("env-n0", (pt) => {
      const t = state.tracks[state.track];
      t.atk = Math.max(0, Math.min(127, Math.round(((pt.x - 16) / 90) * 127)));
      midi.sendTrackParam(state.track, P.ATK, t.atk);
      renderEnvelope();
    });
    bindEnvNode("env-n1", (pt) => {
      const t = state.tracks[state.track];
      const ax = 16 + (t.atk / 127) * 90;
      t.dec = Math.max(0, Math.min(127, Math.round(((pt.x - ax - 24) / 95) * 127)));
      t.sus = Math.max(0, Math.min(127, Math.round(((126 - pt.y) / 102) * 127)));
      midi.sendTrackParam(state.track, P.DEC, t.dec);
      midi.sendTrackParam(state.track, P.SUS, t.sus);
      renderEnvelope();
    });
    bindEnvNode("env-n2", (pt) => {
      const t = state.tracks[state.track];
      const ax = 16 + (t.atk / 127) * 90;
      const dx = ax + 24 + (t.dec / 127) * 95;
      t.rel = Math.max(0, Math.min(127, Math.round(((pt.x - dx - 26) / 110) * 127)));
      midi.sendTrackParam(state.track, P.REL, t.rel);
      renderEnvelope();
    });
    const bindEnvCurve = (id, key) => {
      const el = $(id);
      if (!el) return;
      let startY = 0, startVal = 0;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        startY = e.clientY;
        startVal = Number(state.tracks[state.track][key]) || 0;
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener("pointermove", (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        const dy = startY - e.clientY;
        state.tracks[state.track][key] = Math.max(-1, Math.min(1, startVal + dy / 55));
        renderEnvelope();
      });
      el.addEventListener("dblclick", () => {
        state.tracks[state.track][key] = 0;
        renderEnvelope();
      });
    };
    bindEnvCurve("env-c0", "atkCurve");
    bindEnvCurve("env-c1", "decCurve");
    bindEnvCurve("env-c2", "relCurve");

    // Envelope numeric readout dragging
    document.querySelectorAll("[data-env-drag]").forEach((el) => {
      const param = el.dataset.envDrag;
      let startY = 0;
      el.addEventListener("pointerdown", (e) => { startY = e.clientY; el.setPointerCapture(e.pointerId); });
      el.addEventListener("pointermove", (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        const dy = Math.round((startY - e.clientY) / 2);
        if (!dy) return;
        startY = e.clientY;
        const t = state.tracks[state.track];
        t[param] = Math.max(0, Math.min(127, t[param] + dy));
        midi.sendTrackParam(state.track, P[param.toUpperCase()], t[param]);
        render();
      });
    });

    // Suggestion tabs & pills
    document.querySelectorAll("[data-sug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sugMode = btn.dataset.sug;
        document.querySelectorAll("[data-sug]").forEach((b) => b.classList.toggle("active", b === btn));
        renderSuggestions();
      });
    });
    $("sug-grid").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-sug-idx]");
      if (!pill) return;
      const item = $("sug-grid")._items?.[Number(pill.dataset.sugIdx)];
      if (!item) return;
      pushUndo("Before Suggestion Pick");
      for (const bi of targetBarIndices()) {
        state.bars[bi] = { ...state.bars[bi], root: item.root, quality: item.quality, ext: item.ext || 0, customNotes: null };
      }
      auditionFocus();
      render();
    });

    // Sequencer grid pointer drag-to-select (mouse & touch) + per-bar shuffle die + Shift/Cmd/MULTI click
    const seqGrid = $("seq-grid");
    let seqDrag = null;
    let touchSeq = null;
    const stepIdxFromPoint = (clientX, clientY) => {
      const el = document.elementFromPoint(clientX, clientY)?.closest("[data-step]");
      return el ? Number(el.dataset.step) : null;
    };
    const updateRangeSelection = (startIdx, curIdx) => {
      const lo = Math.min(startIdx, curIdx);
      const hi = Math.max(startIdx, curIdx);
      state.selectedBars = new Set();
      for (let i = lo; i <= hi; i++) state.selectedBars.add(i);
      state.focus = curIdx;
      render();
    };

    // Native iOS/Android touch handling on mobile Spine:
    // - Tap: select & audition bar
    // - Quick swipe: smooth native horizontal scroll of the Spine
    // - Hold (~200ms) + drag: range multi-select bars (with edge auto-scroll & non-passive preventDefault)
    seqGrid.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      if (e.target.closest("[data-step-shuffle]")) return;
      const cell = e.target.closest("[data-step]");
      if (!cell) return;
      const idx = Number(cell.dataset.step);
      const t0 = e.touches[0];
      const st = {
        start: idx,
        cur: idx,
        startX: t0.clientX,
        startY: t0.clientY,
        mode: "pending",
        timer: null,
      };
      if (state.track === 0 || state.view !== "synth") {
        st.timer = setTimeout(() => {
          if (touchSeq !== st || st.mode !== "pending") return;
          st.mode = "select";
          seqGrid.classList.add("mob-selecting");
          try { navigator.vibrate?.(12); } catch {}
          state.selectedBars = new Set([idx]);
          state.focus = idx;
          render();
        }, 200);
      }
      touchSeq = st;
    }, { passive: true });

    seqGrid.addEventListener("touchmove", (e) => {
      if (!touchSeq || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      if (touchSeq.mode === "pending") {
        if (Math.hypot(t0.clientX - touchSeq.startX, t0.clientY - touchSeq.startY) > 8) {
          clearTimeout(touchSeq.timer);
          touchSeq.mode = "scroll";
        }
        return;
      }
      if (touchSeq.mode === "select") {
        e.preventDefault();
        const rect = seqGrid.getBoundingClientRect();
        if (t0.clientX < rect.left + 38) seqGrid.scrollLeft -= 10;
        else if (t0.clientX > rect.right - 38) seqGrid.scrollLeft += 10;
        const idx = stepIdxFromPoint(t0.clientX, Math.max(rect.top + 8, Math.min(rect.bottom - 8, t0.clientY)));
        if (idx !== null && idx !== touchSeq.cur) {
          touchSeq.cur = idx;
          updateRangeSelection(touchSeq.start, idx);
        }
      }
    }, { passive: false });

    const finishTouchSeq = (cancelled) => {
      if (!touchSeq) return;
      clearTimeout(touchSeq.timer);
      const st = touchSeq;
      touchSeq = null;
      seqGrid.classList.remove("mob-selecting");
      if (cancelled) return;
      if (st.mode === "pending") {
        if (state.track === 0) {
          state.selectedBars = new Set([st.start]);
          state.focus = st.start;
          auditionFocus();
          render();
        } else if (state.track === 3) {
          const t3 = state.tracks[3];
          if (!t3.lanes) applyGrooveToTracks(state.groove);
          const hadAny = t3.steps[st.start];
          if (hadAny) {
            for (const ln of DRUM_LANES) t3.lanes[ln.id][st.start] = 0;
          } else {
            const lane = (st.start % 4 === 0) ? "k" : (st.start % 4 === 2) ? "s" : "h";
            t3.lanes[lane][st.start] = 0.9;
          }
          syncDrumStepsUnion(t3);
          state.focus = st.start;
          if (!hadAny) auditionTrackStep(3, st.start);
          render();
        } else {
          const t = state.tracks[state.track];
          const refBar = state.playing && state.playBar >= 0 ? (state.playBar % loopLen()) : (state.focus % loopLen());
          pushUndo("Before Track Step Toggle");
          if (t.barNotes && Array.isArray(t.barNotes[refBar])) {
            if (t.barNotes[refBar][st.start]) deleteTrackNote(state.track, refBar, st.start);
            else {
              const m = computeTrackStepNote(state.track, refBar, st.start) ?? (state.track === 1 ? 48 : 64);
              putTrackNote(state.track, refBar, st.start, m, 2, false);
              auditionTrackStep(state.track, st.start, refBar);
            }
          } else {
            t.steps[st.start] = t.steps[st.start] ? 0 : 1;
            if (t.steps[st.start]) auditionTrackStep(state.track, st.start, refBar);
          }
          state.recStep = st.start;
          render();
        }
      } else if (st.mode === "select" && st.start === st.cur) {
        auditionFocus();
      }
    };
    seqGrid.addEventListener("touchend", () => finishTouchSeq(false), { passive: true });
    seqGrid.addEventListener("touchcancel", () => finishTouchSeq(true), { passive: true });

    seqGrid.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return; // handled cleanly by touchstart/move/end above
      const diceBtn = e.target.closest("[data-step-shuffle]");
      if (diceBtn) {
        e.stopPropagation();
        const bi = Number(diceBtn.dataset.stepShuffle);
        state.focus = bi;
        shuffleBars([bi], diceBtn);
        return;
      }
      const cell = e.target.closest("[data-step]");
      if (!cell) return;
      const idx = Number(cell.dataset.step);
      if (state.track === 0) {
        if (e.shiftKey || e.metaKey || e.ctrlKey || state.multiMode) {
          selectBar(idx, e);
          auditionFocus();
          render();
          return;
        }
        seqDrag = { start: idx, cur: idx, dragged: false };
        state.selectedBars = new Set([idx]);
        state.focus = idx;
        seqGrid.setPointerCapture(e.pointerId);
        render();
      } else if (state.track === 3) {
        const t3 = state.tracks[3];
        if (!t3.lanes) applyGrooveToTracks(state.groove);
        pushUndo("Before Drum Step Toggle");
        const hadAny = t3.steps[idx];
        if (hadAny) {
          for (const ln of DRUM_LANES) t3.lanes[ln.id][idx] = 0;
        } else {
          const lane = (idx % 4 === 0) ? "k" : (idx % 4 === 2) ? "s" : "h";
          t3.lanes[lane][idx] = 0.9;
        }
        syncDrumStepsUnion(t3);
        state.focus = idx;
        if (!hadAny) auditionTrackStep(3, idx);
        render();
      } else {
        const t = state.tracks[state.track];
        const refBar = state.playing && state.playBar >= 0 ? (state.playBar % loopLen()) : (state.focus % loopLen());
        pushUndo("Before Track Step Toggle");
        if (t.barNotes && Array.isArray(t.barNotes[refBar])) {
          if (t.barNotes[refBar][idx]) deleteTrackNote(state.track, refBar, idx);
          else {
            const m = computeTrackStepNote(state.track, refBar, idx) ?? (state.track === 1 ? 48 : 64);
            putTrackNote(state.track, refBar, idx, m, 2, false);
            auditionTrackStep(state.track, idx, refBar);
          }
        } else {
          t.steps[idx] = t.steps[idx] ? 0 : 1;
          if (t.steps[idx]) auditionTrackStep(state.track, idx, refBar);
        }
        state.recStep = idx;
        render();
      }
    });
    seqGrid.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      if (!seqDrag || !seqGrid.hasPointerCapture(e.pointerId)) return;
      const idx = stepIdxFromPoint(e.clientX, e.clientY);
      if (idx === null || idx === seqDrag.cur) return;
      seqDrag.cur = idx;
      seqDrag.dragged = true;
      updateRangeSelection(seqDrag.start, idx);
    });
    seqGrid.addEventListener("pointerup", (e) => {
      if (e.pointerType === "touch") return;
      if (seqDrag && !seqDrag.dragged) auditionFocus();
      seqDrag = null;
    });
    seqGrid.addEventListener("pointercancel", (e) => {
      if (e.pointerType === "touch") return;
      seqDrag = null;
    });

    const setBarsCount = (n) => {
      const clamped = Math.max(1, Math.min(16, Math.round(Number(n) || 1)));
      state.loopBars = clamped;
      if (state.focus >= clamped) {
        state.focus = clamped - 1;
        state.selectedBars = new Set([state.focus]);
      }
      render();
    };
    $("btn-bars-dec")?.addEventListener("click", () => setBarsCount(loopLen() - 1));
    $("btn-bars-inc")?.addEventListener("click", () => setBarsCount(loopLen() + 1));
    $("val-bars-ctl")?.addEventListener("change", (e) => setBarsCount(e.target.value));
    $("val-bars-ctl")?.addEventListener("focus", (e) => e.target.select());
    $("val-bars-ctl")?.addEventListener("wheel", (e) => {
      e.preventDefault();
      setBarsCount(loopLen() + (e.deltaY < 0 ? 1 : -1));
    }, { passive: false });
    $("btn-sel-all")?.addEventListener("click", () => {
      const len = loopLen();
      if (state.selectedBars.size === len) state.selectedBars = new Set([state.focus]);
      else state.selectedBars = new Set(Array.from({ length: len }, (_, i) => i));
      render();
    });

    // Collapsible Docked Rhythm Strip (click docked tab to expand; click any pattern to apply & collapse)
    $("rhythm-strip")?.addEventListener("click", (e) => {
      if (e.target.closest("[data-rhy-toggle]")) {
        state.rhythmOpen = !state.rhythmOpen;
        renderRhythmStrip();
        return;
      }
      const btn = e.target.closest("[data-pat]");
      if (!btn) return;
      const idx = Number(btn.dataset.pat);
      pushUndo(`Before Rhythm → ${CT_PAT[idx]?.name || ""}`);
      for (const bi of targetBarIndices()) state.bars[bi].pat = idx;
      state.rhythmOpen = false;
      render();
    });
    document.addEventListener("pointerdown", (e) => {
      if (state.rhythmOpen && !e.target.closest("#rhythm-strip")) {
        state.rhythmOpen = false;
        renderRhythmStrip();
      }
      if (undoPopOpen && !e.target.closest("#undo-wrap")) {
        undoPopOpen = false;
        renderUndoPopover();
      }
      if (!$("chart-pop")?.classList.contains("hidden") && !e.target.closest("#chart-pop") && !e.target.closest("#btn-chart-menu")) {
        setChartMenuOpen(false);
      }
    });

    // CHORD view VLEAD toggle & Sequencer bar-rate cycle
    $("btn-chord-vlead")?.addEventListener("click", () => {
      const t = state.tracks[0];
      t.vlead = t.vlead ? 0 : 1;
      midi.sendTrackParam(0, P.VLEAD, t.vlead);
      render();
      auditionFocus();
    });
    $("btn-rate-cycle")?.addEventListener("click", () => {
      state.rate = (state.rate + 1) % CT_RATES.length;
      render();
    });

    // Sequencer buttons
    $("btn-play").addEventListener("click", () => (state.playing ? stopTransport() : startTransport()));
    $("btn-rec").addEventListener("click", () => { state.recArmed = !state.recArmed; render(); });
    $("btn-clear-bar").addEventListener("click", () => {
      pushUndo("Before REST");
      for (const bi of targetBarIndices()) state.bars[bi].root = CT_NO_CHORD;
      render();
    });
    $("btn-sync-push").addEventListener("click", pushSpineToFm1);
    $("btn-sync-pull").addEventListener("click", pullSpineFromFm1);

    // Interactive diagonal-hatched XY Touch Pad (strum notes + filter sweep)
    const pad = $("touch-pad");
    const reticle = $("touch-reticle");
    const axisX = $("touch-axis-x");
    const axisY = $("touch-axis-y");
    let lastStrumIdx = -1;
    const handlePad = (e, isDown) => {
      const rect = pad.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      reticle.style.left = `${x * 100}%`;
      reticle.style.top = `${y * 100}%`;
      if (axisY) axisY.style.left = `${x * 100}%`;
      if (axisX) axisX.style.top = `${y * 100}%`;
      const t = state.tracks[state.track];
      t.flt = Math.round(20 + x * 107);
      midi.sendTrackParam(state.track, P.ED_FLT, t.flt);

      if (state.playing) {
        // While chords are playing, sweep live Filter (X) & Resonance (Y) on the playing progression — no extra strum notes
        t.res = Math.round((1 - y) * 127);
        midi.sendTrackParam(state.track, P.DIST, t.res);
        synth.setLiveFilter(t.flt, t.res);
        if (state.view === "synth") {
          $("val-d2").textContent = t.flt;
          $("val-d3").textContent = t.res;
          setDialAngle($("cell-d2"), t.flt / 127);
          setDialAngle($("cell-d3"), t.res / 127);
        }
        return;
      }

      synth.setLiveFilter(t.flt, t.res);
      const eff = effectiveBar(state.focus);
      const notes = eff ? ctVoice(eff).notes : [60, 64, 67, 71];
      if (notes.length) {
        const idx = Math.min(notes.length - 1, Math.floor((1 - y) * notes.length));
        if (isDown || idx !== lastStrumIdx) {
          lastStrumIdx = idx;
          synth.playChord([notes[idx]], t, 0.55);
          midi.sendNotes([notes[idx]], true, 92, state.track);
          setTimeout(() => midi.sendNotes([notes[idx]], false, 0, state.track), 260);
        }
      }
      if (state.view === "synth") {
        $("val-d2").textContent = t.flt;
        setDialAngle($("cell-d2"), t.flt / 127);
      }
    };
    pad.addEventListener("pointerdown", (e) => {
      pad.setPointerCapture(e.pointerId);
      pad.classList.add("active");
      lastStrumIdx = -1;
      handlePad(e, true);
    });
    pad.addEventListener("pointermove", (e) => {
      if (pad.hasPointerCapture(e.pointerId)) handlePad(e, false);
    });
    pad.addEventListener("pointerup", () => { pad.classList.remove("active"); lastStrumIdx = -1; });
    pad.addEventListener("pointercancel", () => { pad.classList.remove("active"); lastStrumIdx = -1; });

    // Bottom status bar controls
    $("btn-midi").addEventListener("click", async () => {
      await midi.connect();
      const { inputs, outputs } = midi.refreshPorts();
      $("midi-in").innerHTML = inputs.length ? inputs.map((i) => `<option value="${i.id}">${i.name}</option>`).join("") : `<option value="">No MIDI IN</option>`;
      $("midi-out").innerHTML = outputs.length ? outputs.map((o) => `<option value="${o.id}">${o.name}</option>`).join("") : `<option value="">No MIDI OUT</option>`;
    });
    $("btn-audio")?.addEventListener("click", () => {
      synth.enabled = !synth.enabled;
      $("btn-audio").classList.toggle("on", synth.enabled);
      $("audio-status").textContent = synth.enabled ? "AUDIO ON" : "AUDIO OFF";
    });
    $("cell-bpm")?.addEventListener("dblclick", () => {
      state.bpm = 116;
      if ($("inp-bpm")) $("inp-bpm").value = "116";
      render();
    });
    const syncVoiceModeLbl = () => {
      const m = VOICE_MODES_PREVIEW.find((v) => v.id === synth.voice) || VOICE_MODES_PREVIEW[0];
      if ($("voice-mode-lbl")) $("voice-mode-lbl").textContent = m.label;
    };
    syncVoiceModeLbl();
    $("btn-voice-mode")?.addEventListener("click", () => {
      const curIdx = VOICE_MODES_PREVIEW.findIndex((v) => v.id === synth.voice);
      const next = VOICE_MODES_PREVIEW[(curIdx + 1) % VOICE_MODES_PREVIEW.length];
      synth.voice = next.id;
      localStorage.setItem("sloop-voice-mode", next.id);
      syncVoiceModeLbl();
      auditionFocus();
    });
    document.querySelectorAll(".trk-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const idx = Number(btn.dataset.trk);
        if (e.altKey) {
          state.tracks[idx].mute = state.tracks[idx].mute ? 0 : 1;
          midi.sendTrackParam(idx, P.MUTE, state.tracks[idx].mute);
          render();
          return;
        }
        const prevTrk = state.track;
        state.track = idx;
        if (idx !== 0 && state.view === "chord") state.view = "midi";
        if (idx === 0 && prevTrk !== 0 && state.view === "midi") state.view = "chord";
        midi.sendSysEx(27, [state.track]);
        render();
        if (state.view === "midi" && idx !== 3) {
          const rw = $("roll-wrap");
          const hi = idx === 1 ? 60 : ROLL_HI;
          const mid = idx === 1 ? 42 : (idx === 2 ? 66 : 64);
          if (rw) rw.scrollTop = Math.max(0, (hi - mid) * rollRowH - rw.clientHeight / 3);
        }
      });
      btn.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const idx = Number(btn.dataset.trk);
        state.tracks[idx].mute = state.tracks[idx].mute ? 0 : 1;
        midi.sendTrackParam(idx, P.MUTE, state.tracks[idx].mute);
        render();
      });
    });

    // Setup drawer (MIDI, Audio, Engine, Spine Presets, Docs)

    const drawer = $("setup-drawer");
    const backdrop = $("drawer-backdrop");
    const rail = $("rail-col");
    const setSetupOpen = (open) => {
      drawer.classList.toggle("open", open);
      backdrop?.classList.toggle("open", open);
      if (open) rail?.classList.remove("mobile-open");
    };
    $("btn-mix-drawer").addEventListener("click", () => {
      setSetupOpen(false);
      rail?.classList.toggle("mobile-open");
    });
    $("btn-setup").addEventListener("click", () => setSetupOpen(!drawer.classList.contains("open")));
    $("btn-setup-close").addEventListener("click", () => setSetupOpen(false));
    backdrop?.addEventListener("click", () => { setSetupOpen(false); closeSongImportDrawer(); });
    $("midi-in").addEventListener("change", (e) => midi.refreshPorts(e.target.value, $("midi-out").value));
    $("midi-out").addEventListener("change", (e) => midi.refreshPorts($("midi-in").value, e.target.value));
    $("midi-ch").addEventListener("change", (e) => { midi.channel = Number(e.target.value); });
    $("inp-bpm").addEventListener("change", (e) => {
      state.bpm = Math.max(40, Math.min(240, Number(e.target.value) || 116));
      midi.sendGlobalParam(G_BPM, state.bpm);
      render();
    });
    $("sel-engine").addEventListener("change", (e) => selectEngine(Number(e.target.value)));
    $("sel-voice")?.addEventListener("change", (e) => {
      const v = Number(e.target.value);
      state.tracks[state.track].voice = v;
      midi.sendTrackParam(state.track, P.VOICE, v);
      render();
    });
    $("sel-quant")?.addEventListener("change", (e) => {
      const q = Number(e.target.value);
      state.tracks[state.track].quant = q;
      midi.sendTrackParam(state.track, P.QUANT, q);
      render();
    });
    $("sel-prog").addEventListener("change", (e) => { pushUndo("Before Preset Load"); loadProgressionPreset(e.target.value); auditionFocus(); render(); });
    $("btn-patch-save")?.addEventListener("click", exportCanonJson);
    $("btn-patch-load")?.addEventListener("click", () => $("imp-patch-file")?.click());
    $("imp-patch-file")?.addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      importCanonJson(await f.text());
      e.target.value = "";
      setSetupOpen(false);
    });
    $("btn-patch-reset")?.addEventListener("click", () => {
      pushUndo("Before Reset");
      try { localStorage.removeItem(PATCH_STORAGE_KEY); } catch {}
      state.keyRoot = 0;
      state.scale = 1;
      state.useSharps = false;
      state.transposeFollow = true;
      state.bpm = 116;
      state.rate = 1;
      state.loopBars = 8;
      state.track = 0;
      state.tracks = [0, 1, 2, 3].map(makeTrackState);
      loadProgressionPreset("jazz");
      if ($("inp-bpm")) $("inp-bpm").value = "116";
      setSetupOpen(false);
      auditionFocus();
      render();
    });

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;
      if (e.repeat) return;
      // When Play Keys strip is open, QWERTY keys play active track (Track 1: Chords/Canon, Track 2/3: Scale Pads or Chromatic Lead/Bass)
      if (state.keysOpen && !state.playmode && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const ch = e.key.toUpperCase();
        if (state.track === 1 || state.track === 2) {
          if (ch === "Z" || ch === "X") {
            e.preventDefault();
            state.keysOct = Math.max(-1, Math.min(1, state.keysOct + (ch === "X" ? 1 : -1)));
            renderPlayKeys();
            return;
          }
          if (state.keysMode === "pads") {
            const pi = PAD_KEYS.indexOf(ch);
            if (pi >= 0) {
              const pads = $("pk-surface")?._trkPads || getScalePads(state.track);
              if (pads[pi]) {
                e.preventDefault();
                const el = document.querySelector(`[data-pk-trk-midi="${pads[pi].midi}"]`);
                if (el) { el.classList.add("pressed"); setTimeout(() => el.classList.remove("pressed"), 180); }
                triggerTrackNote(state.track, pads[pi].midi);
                return;
              }
            }
          } else {
            const pk = PIANO_KEYS.find((k) => k.kbd === ch);
            if (pk) {
              e.preventDefault();
              const { lo, hi } = trackMidiBounds(state.track);
              const baseMidi = Math.max(lo, Math.min(hi - 12, (state.track === 1 ? 36 : 60) + state.keysOct * 12));
              const midiNote = baseMidi + pk.semi;
              const el = document.querySelector(`[data-pk-trk-midi="${midiNote}"]`);
              if (el) { el.classList.add("pressed"); setTimeout(() => el.classList.remove("pressed"), 180); }
              triggerTrackNote(state.track, midiNote);
              return;
            }
          }
        } else if (state.keysMode === "pads") {
          const pi = PAD_KEYS.indexOf(ch);
          if (pi >= 0) {
            e.preventDefault();
            const el = document.querySelector(`[data-pk-pad="${pi}"]`);
            if (el) { el.classList.add("pressed"); setTimeout(() => el.classList.remove("pressed"), 180); }
            triggerPlayPad(pi);
            return;
          }
        } else {
          const pk = PIANO_KEYS.find((k) => k.kbd === ch);
          if (pk) {
            e.preventDefault();
            const baseMidi = state.keysMode === "top" ? 60 : 48;
            const midiNote = baseMidi + pk.semi;
            const el = document.querySelector(`[data-pk-midi="${midiNote}"]`);
            if (el) { el.classList.add("pressed"); setTimeout(() => el.classList.remove("pressed"), 180); }
            triggerPlaySurfaceNote(midiNote, state.keysMode === "top");
            return;
          }
        }
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        state.keysOpen = !state.keysOpen;
        render();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        state.selectedBars = new Set(Array.from({ length: loopLen() }, (_, i) => i));
        render();
      } else if ((e.key === "Backspace" || e.key === "Delete") && state.view === "midi" && state.selectedRollNotes.size) {
        e.preventDefault();
        if (state.track === 1 || state.track === 2) {
          pushUndo("Before Delete Note");
          for (const k of state.selectedRollNotes) {
            const m = String(k).match(/^t([12]):(\d+):(\d+)$/);
            if (m) deleteTrackNote(Number(m[1]), Number(m[2]), Number(m[3]));
          }
          state.selectedRollNotes.clear();
          render();
          return;
        }
        const byBar = new Map();
        for (const k of state.selectedRollNotes) {
          const [b, m] = k.split(":").map(Number);
          if (!byBar.has(b)) byBar.set(b, new Set());
          byBar.get(b).add(m);
        }
        for (const [bIdx, delSet] of byBar.entries()) {
          const eff = effectiveBar(bIdx);
          const cur = eff ? ctVoice(eff).notes.filter((n) => !delSet.has(n)) : [];
          applyNotesToBar(bIdx, cur);
        }
        state.selectedRollNotes.clear();
        render();
      } else if (e.key === "Escape") {
        if (state.playmode) { exitPlaymode(); return; }
        setSetupOpen(false);
        state.rhythmOpen = false;
        undoPopOpen = false;
        renderUndoPopover();
        state.multiMode = false;
        state.selectedBars = new Set([state.focus]);
        state.selectedRollNotes.clear();
        render();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        if (state.playmode) exitPlaymode(); else enterPlaymode();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "v" || e.key === "V")) {
        e.preventDefault();
        if (state.playmode && state.playLens === "quiet") exitPlaymode();
        else if (state.playmode) { state.playLens = "quiet"; render(); startVisWave(); wakePlayHud(); }
        else enterPlaymode("quiet");
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4")) {
        if (state.playmode) {
          const lenses = ["quiet", "score", "midi"];
          const pick = lenses[Number(e.key) - 1];
          if (pick) {
            state.playLens = pick;
            render();
            if (pick === "quiet") startVisWave();
            wakePlayHud();
          }
          return;
        }
        const views = state.track === 0 ? ["chord", "synth", "score", "midi"] : ["synth", "synth", "score", "midi"];
        state.view = views[Number(e.key) - 1];
        render();
        if (state.view === "midi") {
          const rw = $("roll-wrap");
          if (rw) rw.scrollTop = Math.max(0, (ROLL_HI - 64) * rollRowH - rw.clientHeight / 3);
        }
      } else if (e.code === "Space") { e.preventDefault(); state.playing ? stopTransport() : startTransport(); }
      else if (e.key === "ArrowRight") { selectBar((state.focus + 1) % 16, e); render(); }
      else if (e.key === "ArrowLeft") { selectBar((state.focus + 15) % 16, e); render(); }
      else if (e.key === "ArrowUp" || e.key === "]") { e.preventDefault(); adjustDial("d4", 1); }
      else if (e.key === "ArrowDown" || e.key === "[") { e.preventDefault(); adjustDial("d4", -1); }
      else if (e.key === "r" || e.key === "R") {
        const nextPat = (state.bars[state.focus].pat + 1) % CT_PAT.length;
        for (const bi of targetBarIndices()) state.bars[bi].pat = nextPat;
        render();
      }
      else if (e.key === "/") {
        e.preventDefault();
        if (state.view === "chord" && $("inp-type-chord")) $("inp-type-chord").focus();
        else if (state.view !== "synth") openHdrChordInput();
      }
      else if (e.key === "d" || e.key === "D") { shuffleBars(targetBarIndices(), document.querySelector(`.step-cell.focus .step-dice`)); }
      else if (e.key === "g" || e.key === "G") { shuffleSpineOrSelection($("btn-shuffle-spine") || $("btn-conv-shuffle")); }
      else if (e.key === "Enter") { auditionFocus(); }
    });

    bindMobileUI();
  }

  function bindMobileUI() {
    const closeAllSheets = () => {
      document.body.classList.remove("mob-sculpt-open");
      $("rail-col")?.classList.remove("mobile-open");
      $("setup-drawer")?.classList.remove("open");
      $("mob-mode-sheet")?.classList.remove("open");
      $("drawer-backdrop")?.classList.remove("open");
      syncMobileUI();
    };
    const toggleSculpt = (force) => {
      const next = typeof force === "boolean" ? force : !document.body.classList.contains("mob-sculpt-open");
      if (next) {
        $("rail-col")?.classList.remove("mobile-open");
        $("setup-drawer")?.classList.remove("open");
        $("mob-mode-sheet")?.classList.remove("open");
        $("drawer-backdrop")?.classList.remove("open");
      }
      document.body.classList.toggle("mob-sculpt-open", next);
      syncMobileUI();
    };
    $("mob-btn-sculpt")?.addEventListener("click", () => toggleSculpt());
    $("mob-btn-sculpt-close")?.addEventListener("click", () => toggleSculpt(false));
    $("mob-sculpt-backdrop")?.addEventListener("click", () => toggleSculpt(false));
    $("mob-btn-copy")?.addEventListener("click", async () => {
      const txt = buildTextChart();
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(txt);
          copied = true;
        }
      } catch {}
      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = txt;
          ta.setAttribute("readonly", "");
          ta.style.cssText = "position:fixed;top:-9999px;opacity:0;";
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand("copy");
          document.body.removeChild(ta);
        } catch {}
      }
      const ico = $("mob-copy-ico");
      const btn = $("mob-btn-copy");
      if (ico && btn) {
        const orig = ico.innerHTML;
        ico.innerHTML = `<path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
        btn.classList.add("active");
        setTimeout(() => {
          ico.innerHTML = orig;
          btn.classList.remove("active");
        }, 1400);
      }
    });
    $("mob-btn-undo")?.addEventListener("click", () => { $("btn-undo")?.click(); syncMobileUI(); });
    $("mob-btn-setup")?.addEventListener("click", () => {
      document.body.classList.remove("mob-sculpt-open");
      $("mob-mode-sheet")?.classList.remove("open");
      $("btn-setup")?.click();
      syncMobileUI();
    });
    $("mob-btn-play")?.addEventListener("click", () => { $("btn-play")?.click(); syncMobileUI(); });
    $("mob-btn-shuffle")?.addEventListener("click", (e) => {
      shuffleSpineOrSelection(e.currentTarget);
      syncMobileUI();
    });
    $("mob-btn-mode")?.addEventListener("click", () => {
      const open = !$("mob-mode-sheet")?.classList.contains("open");
      closeAllSheets();
      if (open) {
        $("mob-mode-sheet")?.classList.add("open");
        $("drawer-backdrop")?.classList.add("open");
      }
      syncMobileUI();
    });
    $("mob-btn-mode-close")?.addEventListener("click", closeAllSheets);
    $("mob-btn-rhythm")?.addEventListener("click", () => {
      closeAllSheets();
      state.rhythmOpen = !state.rhythmOpen;
      renderRhythmStrip();
      syncMobileUI();
    });
    $("mob-btn-groove")?.addEventListener("click", () => {
      $("btn-groove")?.click();
      syncMobileUI();
    });
    $("mob-btn-keys")?.addEventListener("click", () => {
      closeAllSheets();
      state.keysOpen = !state.keysOpen;
      render();
    });
    $("mob-btn-share")?.addEventListener("click", (e) => shareSongLink(e.currentTarget));
    $("mob-btn-wav")?.addEventListener("click", (e) => exportWavFile(e.currentTarget));
    $("mob-bpm-dec")?.addEventListener("click", () => {
      state.bpm = Math.max(40, state.bpm - 2);
      if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
      midi.sendGlobalParam(G_BPM, state.bpm);
      render();
    });
    $("mob-bpm-inc")?.addEventListener("click", () => {
      state.bpm = Math.min(240, state.bpm + 2);
      if ($("inp-bpm")) $("inp-bpm").value = String(state.bpm);
      midi.sendGlobalParam(G_BPM, state.bpm);
      render();
    });
    $("mob-btn-voice")?.addEventListener("click", () => { $("btn-voice-mode")?.click(); syncMobileUI(); });
    $("mob-btn-pad")?.addEventListener("click", () => {
      const open = !$("rail-col")?.classList.contains("mobile-open");
      closeAllSheets();
      if (open) {
        $("rail-col")?.classList.add("mobile-open");
        $("drawer-backdrop")?.classList.add("open");
      }
      syncMobileUI();
    });
    $("mob-btn-mix-close")?.addEventListener("click", closeAllSheets);
    $("drawer-backdrop")?.addEventListener("click", closeAllSheets);
    document.querySelectorAll("[data-mob-view]").forEach((tab) => {
      tab.addEventListener("click", () => {
        closeAllSheets();
        const v = tab.dataset.mobView;
        $(`tab-${v}`)?.click();
      });
    });
    $("mob-q-midi")?.addEventListener("click", () => { $("btn-midi")?.click(); setTimeout(syncMobileUI, 120); });
    $("mob-q-push")?.addEventListener("click", () => { $("btn-sync-push")?.click(); });
    $("mob-q-pull")?.addEventListener("click", () => { $("btn-sync-pull")?.click(); });
    document.querySelectorAll(".mob-q-trk").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.dataset.mobTrk;
        document.querySelector(`.trk-btn[data-trk="${idx}"]`)?.click();
      });
    });
    const setMobBars = (delta) => {
      const inp = $("val-bars-ctl");
      if (!inp) return;
      const next = Math.max(1, Math.min(16, loopLen() + delta));
      inp.value = String(next);
      inp.dispatchEvent(new Event("change", { bubbles: true }));
    };
    $("mob-q-bars-dec")?.addEventListener("click", () => setMobBars(-1));
    $("mob-q-bars-inc")?.addEventListener("click", () => setMobBars(1));
    $("mob-q-rate")?.addEventListener("click", () => { $("btn-rate-cycle")?.click(); });
    $("mob-q-rec")?.addEventListener("click", () => { $("btn-rec")?.click(); });
    $("mob-q-rest")?.addEventListener("click", () => { $("btn-clear-bar")?.click(); closeAllSheets(); });
    $("mob-q-theme")?.addEventListener("click", () => { $("btn-theme")?.click(); syncMobileUI(); });
    $("mob-q-playmode")?.addEventListener("click", () => { closeAllSheets(); $("btn-playmode")?.click(); });
  }

  function init() {
    // Fast synchronous hydration when no #song= or #open= link is in the URL (zero microtask delay)
    const rawHash = window.location.hash || "";
    const hasHash = rawHash.includes("song=") || rawHash.includes("open=");
    if (hasHash) {
      restoreFromUrlHash().then((ok) => {
        if (!ok) restorePersistedPatch();
        bindEvents();
        render();
        synth.startScope();
        synth.prewarmFelt();
      });
      return;
    }
    restorePersistedPatch();
    bindEvents();
    render();
    synth.startScope();
    synth.prewarmFelt();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

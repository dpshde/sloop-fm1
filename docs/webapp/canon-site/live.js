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

  /* All 8 four-beat rhythm patterns (canon_track.c CT_PAT) */
  const CT_PAT = [
    { name: "WHOLE", hit: 0x1, tie: 0xE },
    { name: "HALF",  hit: 0x5, tie: 0xA },
    { name: "4/4",   hit: 0xF, tie: 0x0 },
    { name: "2&4",   hit: 0xA, tie: 0x0 },
    { name: "1--4",  hit: 0x9, tie: 0x6 },
    { name: "1-34",  hit: 0xD, tie: 0x2 },
    { name: "12-4",  hit: 0xB, tie: 0x4 },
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

  /* ---- Canon Harmonic Suggestions (Safe / Color / Bold — 36 rich ranked chords), Browse, Variations ---- */
  function buildSuggestions(bars, focus, keyRoot, scaleIdx) {
    let prev = null;
    for (let i = focus - 1; i >= 0; i--) {
      if (bars[i].root < 12) { prev = bars[i]; break; }
    }
    const prevRoot = prev ? prev.root : keyRoot;
    const prevPcs = prev ? rot12(CT_QUAL[prev.quality].rel, prev.root) : scaleMaskOf(keyRoot, scaleIdx);
    const strongMoves = new Set([5, 7, 2, 9, 10, 3, 4]); // P4, P5, M2, M6, m7, m3, M3
    const cands = [];
    const qualPool = [0, 1, 2, 3, 4, 5, 6, 8, 10, 11, 12, 15]; // maj, min, 7, m7, maj7, sus4, dim, sus2, 6, m6, m7b5, 7sus4
    for (let r = 0; r < 12; r++) {
      const rr = mod12(keyRoot + r);
      const motion = mod12(rr - prevRoot);
      for (const qi of qualPool) {
        const inKey = chordFits(rr, qi, keyRoot, scaleIdx);
        if (!inKey && qi > 5) continue; // borrowed chords stick to core 6 qualities
        if (prev && rr === prev.root && qi === prev.quality) continue;
        const pcs = rot12(CT_QUAL[qi].rel, rr);
        const commonTones = popcount(pcs & prevPcs);
        let score = (inKey ? 24 : 9) + commonTones * 3 + (strongMoves.has(motion) ? 7 : 0);
        if (motion === 5 || motion === 7) score += 5;
        if (qi === 3 || qi === 4 || qi === 2) score += 3;
        let tier = "bold";
        if (inKey && score >= 32) tier = "safe";
        else if (inKey || score >= 21) tier = "color";
        cands.push({ root: rr, quality: qi, ext: 0, tier, score });
        // Also offer tastefully extended Color/Bold 9th/13th variants for 7th chords in key
        if (inKey && (qi === 2 || qi === 3 || qi === 4) && extFits(rr, 1, keyRoot, scaleIdx)) {
          cands.push({ root: rr, quality: qi, ext: 1, tier: "color", score: score - 1 });
        }
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const out = [];
    const counts = { safe: 0, color: 0, bold: 0 };
    const seen = new Set();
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

  /* ---- Preset Progressions ---- */
  const PROG_PRESETS = {
    jazz: {
      key: 0, scale: 1,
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
    canon: {
      key: 0, scale: 1,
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
    modal: {
      key: 2, scale: 3, // D DOR
      bars: [
        { root: 2, quality: 3, ext: 1, inv: 0, pat: 4 },
        { root: 7, quality: 2, ext: 6, inv: 1, pat: 1 },
        { root: 2, quality: 3, ext: 4, inv: 0, pat: 0 },
        { root: 0, quality: 4, ext: 1, inv: 1, pat: 5 },
      ],
    },
    city: {
      key: 5, scale: 1, // F MAJ
      bars: [
        { root: 10, quality: 4, ext: 1, inv: 0, pat: 5 },
        { root: 0,  quality: 2, ext: 6, inv: 1, pat: 4 },
        { root: 9,  quality: 3, ext: 0, inv: 0, pat: 1 },
        { root: 2,  quality: 3, ext: 1, inv: 1, pat: 6 },
      ],
    },
  };

  /* ---- Built-in Web Audio Polyphonic Preview Synth ---- */
  class PreviewSynth {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
      return this.ctx;
    }
    playChord(notes, params, durationSec = 0.75) {
      if (!this.enabled || !notes.length) return;
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const atk = 0.008 + (params.atk / 127) * 0.28;
      const rel = 0.12 + (params.rel / 127) * 0.9;
      const cutoff = 260 + Math.pow(params.flt / 127, 2) * 5800;
      const res = 0.5 + (params.res / 127) * 8;
      const gainLvl = (params.level / 127) * 0.22 / Math.max(1, Math.sqrt(notes.length));
      const panVal = (params.pan / 64);
      const strumSec = (params.strum || 0) / 1000;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cutoff, now);
      filter.Q.setValueAtTime(res, now);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(gainLvl, now + atk);
      master.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainLvl * (0.25 + (params.sus / 127) * 0.75)), now + atk + 0.15);
      master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + rel);

      if (ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panVal)), now);
        filter.connect(master);
        master.connect(panner);
        panner.connect(ctx.destination);
      } else {
        filter.connect(master);
        master.connect(ctx.destination);
      }

      const ordered = strumSec < 0 ? [...notes].reverse() : notes;
      const absStrum = Math.abs(strumSec);
      ordered.forEach((midi, idx) => {
        const t0 = now + idx * absStrum;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc.type = "sawtooth";
        osc2.type = "triangle";
        osc.frequency.setValueAtTime(freq, t0);
        osc2.frequency.setValueAtTime(freq * 1.003, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.55, t0);
        osc.connect(g);
        osc2.connect(g);
        g.connect(filter);
        osc.start(t0);
        osc2.start(t0);
        osc.stop(now + durationSec + rel + 0.05);
        osc2.stop(now + durationSec + rel + 0.05);
      });
    }
  }

  /* ---- SLOOP WebMIDI SysEx Transport ---- */
  class SloopMidi {
    constructor(onStatus, onNote, onParamPush) {
      this.access = null;
      this.input = null;
      this.output = null;
      this.channel = 0; // 0 = all / track 1
      this.onStatus = onStatus;
      this.onNote = onNote;
      this.onParamPush = onParamPush;
      this.pending = null;
      this.queue = Promise.resolve();
      this.connected = false;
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
      if (this.output && this.input) {
        this.sendSysEx(22, [3]).catch(() => {}); // WATCH on (v4)
        this.syncInitial();
      }
    }

    async syncInitial() {
      const dump = await this.sendSysEx(4, []); // DUMP selected track + globals
      if (!dump || dump.length < 4) return;
      const eng = dump[0];
      const count = Math.floor((dump.length - 2) / 2);
      if (this.onParamPush) {
        this.onParamPush(null, -1, eng); // -1 = engine
        for (let id = 0; id < Math.min(54, count); id++) {
          const val = SloopMidi.decV14(dump[2 + id * 2], dump[3 + id * 2]);
          this.onParamPush(null, id, val);
        }
      }
    }

    updateStatus() {
      this.connected = Boolean(this.input || this.output);
      const name = (this.output?.name || this.input?.name || "OFFLINE").slice(0, 12).toUpperCase();
      this.onStatus(this.connected, this.connected ? name : "CONNECT FM-1");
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
        }, 120);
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
        if (cmd === 23 && payload.length >= 4) { // CHANGED push
          const scope = payload[0], id = payload[1], val = SloopMidi.decV14(payload[2], payload[3]);
          if (scope === 0) this.onParamPush(null, id, val);
        } else if (cmd === 32 && payload.length >= 4) { // TRACK_CHANGED push
          const trk = payload[0], id = payload[1], val = SloopMidi.decV14(payload[2], payload[3]);
          this.onParamPush(trk, id, val);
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
  function makeTrackState(i) {
    return {
      engine: i === 0 ? 0 : i === 1 ? 2 : i === 2 ? 12 : 0,
      p1: 59, p2: 12, flt: 88, res: 26,
      atk: 4, dec: 52, sus: 88, rel: 64,
      lfoDepth: 0, lfoRate: 29, lfoDest: 0, lfoWave: 1,
      fx1: 26, fx2: 45, pan: 0, level: 96,
      voice: 0, quant: 1, glide: 0, swing: 0,
      chordMode: i === 0 ? 6 : 0, // Track 1 defaults to CANON
      strum: 18, vlead: 1,
      steps: Array.from({ length: 16 }, (_, idx) => (idx % 2 === 0 ? 1 : 0)),
    };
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
    sugMode: "suggest", // "suggest" | "browse" | "vary"
    selectedDial: "d0",
    bpm: 116,
    playing: false,
    playBar: -1,
    playBeat: 0,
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
    state.keyRoot = p.key;
    state.scale = p.scale;
    state.bars = Array.from({ length: 16 }, (_, i) => {
      const src = p.bars[i];
      return src ? { oct: 0, customNotes: null, ...src } : { root: CT_NO_CHORD, quality: 0, ext: 0, inv: 0, oct: 0, customNotes: null, pat: 0 };
    });
    state.loopBars = Math.max(1, Math.min(16, p.bars.length));
    state.focus = 0;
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
  const synth = new PreviewSynth();
  const activeMidiNotes = new Set();
  let playTimer = null;

  const midi = new SloopMidi(
    (connected, label) => {
      const btn = $("btn-midi");
      const txt = $("midi-status");
      if (txt) txt.textContent = label;
      btn?.classList.toggle("on", connected);
    },
    (note, isOn) => {
      if (isOn) {
        activeMidiNotes.add(note);
        const det = detectChordFromNotes(Array.from(activeMidiNotes));
        if (det && state.recArmed) {
          state.bars[state.focus] = { ...state.bars[state.focus], ...det };
          state.focus = (state.focus + 1) % loopLen();
          render();
        } else if (det) {
          renderHeaderChord(det);
          renderPitchStrip(det);
        }
      } else {
        activeMidiNotes.delete(note);
      }
    },
    (trk, id, val) => {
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
      else if (id === P.VOICE) t.voice = Math.max(0, Math.min(3, val));
      else if (id === P.QUANT) t.quant = Math.max(0, Math.min(2, val));
      else if (id === P.ROOT) state.keyRoot = mod12(val);
      else if (id === P.SCALE) state.scale = Math.max(0, Math.min(SCALES.length - 1, val));
      else if (id === P.CHORD) t.chordMode = Math.max(0, Math.min(7, val));
      else if (id === P.STRUM) t.strum = Math.max(-64, Math.min(63, val));
      else if (id === P.VLEAD) t.vlead = val ? 1 : 0;
      render();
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
    const romanEl = $("hdr-roman");
    const trkNames = ["CHORD 1", "SYNTH 2", "SYNTH 3", "DRUMS 4"];
    if (state.view !== "synth" && state.track === 0) {
      const name = formatBarName(bar);
      titleEl.textContent = `${trkNames[0]} — ${name}`;
      const rn = formatRoman(bar, state.keyRoot);
      const q = bar && bar.root < 12 ? CT_QUAL[bar.quality] : null;
      romanEl.textContent = rn || (bar?.root === CT_HOLD ? "HOLD" : "REST");
      romanEl.className = `hdr-roman${q ? ` f-${q.fam}` : ""}`;
      romanEl.classList.remove("hidden");
    } else {
      const t = state.tracks[state.track];
      titleEl.textContent = `${trkNames[state.track]} — ${ENGINES[t.engine] || "SYNTH"}`;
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
    grid.innerHTML = items.map((c, idx) => {
      const tmp = { root: c.root, quality: c.quality, ext: c.ext || 0, inv: 0, oct: 0, pat: 0 };
      const label = formatBarName(tmp);
      const rn = formatRoman(tmp, state.keyRoot);
      const sel = bar.root === c.root && bar.quality === c.quality && bar.ext === (c.ext || 0) ? " selected" : "";
      const tierLbl = c.tier === "safe" ? "SAFE" : c.tier === "color" ? "COLOR" : "BOLD";
      return `<button class="sug-pill t-${c.tier}${sel}" type="button" data-sug-idx="${idx}">` +
        `<span class="sug-ch">${label}</span>` +
        `<span class="sug-foot"><span class="sug-rn">${rn}</span><span class="sug-tier">${tierLbl}</span></span>` +
        `</button>`;
    }).join("");
    grid._items = items;
  }

  function renderEnvelope() {
    const t = state.tracks[state.track];
    const ax = 16 + (t.atk / 127) * 90;
    const dx = ax + 24 + (t.dec / 127) * 95;
    const sy = 126 - (t.sus / 127) * 102;
    const rx = Math.min(344, dx + 26 + (t.rel / 127) * 110);
    $("env-path")?.setAttribute("d", `M 16 126 L ${ax.toFixed(1)} 24 L ${dx.toFixed(1)} ${sy.toFixed(1)} L ${(dx + 28).toFixed(1)} ${sy.toFixed(1)} Q ${((dx + 28 + rx) / 2).toFixed(1)} ${sy.toFixed(1)} ${rx.toFixed(1)} 126`);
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
    moveNode("env-n0", ax, 24);
    moveNode("env-n1", dx, sy);
    moveNode("env-n2", rx, 126);

    $("val-atk").textContent = t.atk;
    $("val-dec").textContent = t.dec;
    $("val-sus").textContent = t.sus;
    $("val-rel").textContent = t.rel;
  }

  function renderRhythmStrip() {
    const strip = $("rhythm-strip");
    if (!strip) return;
    const curPat = state.bars[state.focus].pat;
    strip.innerHTML = CT_PAT.map((p, idx) => {
      let barsHtml = "";
      for (let bt = 0; bt < 4; bt++) {
        const cls = ((p.hit >> bt) & 1) ? "hit" : (((p.tie >> bt) & 1) ? "tie" : "");
        barsHtml += `<i class="${cls}"></i>`;
      }
      const act = idx === curPat ? " active" : "";
      return `<button class="rhy-btn${act}" type="button" data-pat="${idx}" title="Set rhythm to ${p.name} (click active to cycle)">` +
        `<span class="rhy-bars">${barsHtml}</span>` +
        `<span class="rhy-name">${p.name}</span>` +
        `</button>`;
    }).join("");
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

  /* Voice leading (matches seq.c VLEAD): chooses the closest inversion/octave to prevNotes
     while keeping every pitch class of the chord intact (skipped if bar has manual customNotes). */
  function voiceLedNotes(bar, prevNotes) {
    const base = ctVoice(bar);
    if (!base.notes.length) return base;
    if (!state.tracks[0].vlead || !prevNotes || !prevNotes.length || (Array.isArray(bar.customNotes) && bar.customNotes.length)) {
      return base;
    }
    const prevMean = prevNotes.reduce((a, b) => a + b, 0) / prevNotes.length;
    const baseNotes = base.notes;
    let bestNotes = baseNotes;
    let bestCost = Infinity;

    // Test inversions (rotating lowest tone up an octave) + octave shifts (-1, 0, +1)
    for (let octShift = -1; octShift <= 1; octShift++) {
      let cur = baseNotes.map((n) => n + octShift * 12);
      for (let inv = 0; inv < baseNotes.length; inv++) {
        const cand = [...cur].sort((a, b) => a - b);
        if (cand[0] >= 36 && cand[cand.length - 1] <= 84) {
          const mean = cand.reduce((a, b) => a + b, 0) / cand.length;
          // Sum of nearest-neighbor distances from prevNotes + gentle center pull
          let cost = Math.abs(mean - prevMean) * 1.5;
          for (const cn of cand) {
            let dMin = 99;
            for (const pn of prevNotes) dMin = Math.min(dMin, Math.abs(cn - pn));
            cost += dMin;
          }
          if (cost < bestCost) {
            bestCost = cost;
            bestNotes = cand;
          }
        }
        // Rotate lowest note up an octave for next inversion candidate
        cur = [...cand.slice(1), cand[0] + 12];
      }
    }
    return { notes: bestNotes, bassPc: mod12(bestNotes[0]) };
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

  let canonEngraverPromise = null;
  let lastEngravedSvgs = [];
  let lastEngraveKey = "";
  let lastEngraveReport = null;

  async function getCanonEngraver() {
    if (!canonEngraverPromise) {
      canonEngraverPromise = (async () => {
        const base = document.baseURI || window.location.href;
        const jsUrl = new URL("wasm/canon_wasm.js?v=a10d4f83", base).href;
        const wasmUrl = new URL("wasm/canon_wasm_bg.wasm?v=a10d4f83", base).href;
        const mod = await import(jsUrl);
        const resp = await fetch(wasmUrl);
        if (!resp.ok) throw new Error(`wasm HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        await mod.default({ module_or_path: buf });
        return mod.engrave;
      })().catch((err) => {
        canonEngraverPromise = null;
        throw err;
      });
    }
    return canonEngraverPromise;
  }

  /* Lightweight live overlay on top of Canon's engraved SVG: playing bar + playhead + focus/multi-select + Roman numerals */
  function updateScoreOverlay() {
    const pagesEl = $("score-pages");
    if (!pagesEl || !lastEngraveReport) return;
    const svgs = pagesEl.querySelectorAll("svg");
    if (!svgs.length) return;
    const { systems = [], measures = [] } = lastEngraveReport;
    const isDarkSheet = $("score-sheet")?.getAttribute("data-score-theme") === "dark";
    const famColors = isDarkSheet
      ? { perfect: "#6ab0de", major: "#e8be5a", minor: "#56c989", tension: "#ee7167" }
      : { perfect: "#2d5e82", major: "#9e6b00", minor: "#2c6e49", tension: "#b8332a" };
    const ns = "http://www.w3.org/2000/svg";

    svgs.forEach((svg, pageIdx) => {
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

        const isPlaying = state.playing && state.playBar === bi;
        const isFocus = state.focus === bi;
        const isMulti = state.selectedBars.size > 1 && state.selectedBars.has(bi);

        let fill = "transparent";
        if (isPlaying) fill = "rgba(44, 110, 73, 0.16)";
        else if (isMulti) fill = "rgba(45, 94, 130, 0.13)";
        else if (isFocus) fill = "rgba(200, 141, 32, 0.13)";

        parts.push(`<rect class="score-m-hit" data-score-bar="${bi}" x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${fill}"></rect>`);
        if (isPlaying) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="0.32" fill="#2c6e49" pointer-events="none"></rect>`);
          const px = x + ((state.playBeat % 4) / 4) * w;
          parts.push(`<line x1="${px.toFixed(2)}" y1="${yTop.toFixed(2)}" x2="${px.toFixed(2)}" y2="${yBot.toFixed(2)}" stroke="#2c6e49" stroke-width="0.22" pointer-events="none"></line>`);
        } else if (isFocus) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="0.28" fill="#c88d20" pointer-events="none"></rect>`);
        } else if (isMulti) {
          parts.push(`<rect x="${x.toFixed(2)}" y="${yTop.toFixed(2)}" width="${w.toFixed(2)}" height="0.28" fill="#2d5e82" pointer-events="none"></rect>`);
        }

        // Roman numeral harmonic analysis cleanly engraved under each measure
        const eff = effectiveBar(bi);
        if (eff && state.bars[bi].root < 12) {
          const rn = formatRoman(eff, state.keyRoot);
          const fam = CT_QUAL[eff.quality]?.fam || "perfect";
          if (rn) {
            parts.push(`<text x="${(x + 0.6).toFixed(2)}" y="${(yBot + 1.15).toFixed(2)}" font-size="1.45" font-weight="700" font-family="Amaron,Georgia,serif" fill="${famColors[fam] || "currentColor"}" pointer-events="none">${rn}</text>`);
          }
        }
      }
      ov.innerHTML = parts.join("");
    });
  }

  function renderScore() {
    const pagesEl = $("score-pages");
    if (!pagesEl) return;
    if ($("score-sheet-title")) $("score-sheet-title").textContent = `FM-1 Canon Spine — ${pcName(state.keyRoot)} ${SCALES[state.scale].name}`;
    if ($("score-sheet-meta")) $("score-sheet-meta").textContent = `${loopLen()} BARS · 4/4 · ♩ = ${state.bpm} · ${state.tracks[0].vlead ? "VOICE-LED" : "ROOT VOICING"}`;

    const xml = buildMusicXml();
    const scrollEl = $("score-scroll");
    const targetW = Math.max(640, Math.min(1020, Math.round((scrollEl?.clientWidth || 920) - 84)));
    const cacheKey = `${targetW}|${state.scorePerSys}|${xml}`;

    if (cacheKey === lastEngraveKey && lastEngravedSvgs.length && pagesEl.querySelector("svg")) {
      updateScoreOverlay();
      return;
    }

    getCanonEngraver().then((engraveFn) => {
      if (state.view !== "score") return;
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
          vb[3] += 2.4;
          svg.setAttribute("viewBox", vb.join(" "));
          const h = Number(svg.getAttribute("height") || 0);
          if (h > 0) svg.setAttribute("height", String(Math.round(h + 20)));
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
  const ROLL_ROW_H = 14;
  const ROLL_BEAT_W = 42;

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

  function renderPianoRoll() {
    const keysEl = $("roll-keys");
    const rulerEl = $("roll-ruler");
    const canvasEl = $("roll-canvas");
    if (!keysEl || !rulerEl || !canvasEl) return;

    const hiMidi = ROLL_HI;
    const loMidi = ROLL_LO;
    const rowH = ROLL_ROW_H;
    const len = loopLen();
    const beatW = ROLL_BEAT_W;
    const barW = beatW * 4;
    const totalW = len * barW;
    const blackSet = new Set([1, 3, 6, 8, 10]);

    // Left vertical piano keyboard (clickable to audition!)
    let keysHtml = `<div class="roll-corner"></div>`;
    let rowsHtml = "";
    for (let m = hiMidi; m >= loMidi; m--) {
      const pc = mod12(m);
      const isBlk = blackSet.has(pc);
      const isC = pc === 0;
      const oct = Math.floor(m / 12) - 1;
      const cls = `${isBlk ? " blk" : ""}${isC ? " c-note" : ""}`;
      keysHtml += `<div class="roll-key${cls}" data-roll-key="${m}" title="${spellMidi(m).name}">${isC ? `C${oct}` : ""}</div>`;
      rowsHtml += `<div class="roll-row${cls}"></div>`;
    }
    keysEl.innerHTML = keysHtml;

    // Top bar ruler
    let rulerHtml = "";
    for (let b = 0; b < len; b++) {
      const foc = b === state.focus ? " focus" : "";
      const lbl = formatBarName(state.bars[b]);
      rulerHtml += `<div class="roll-bar-hdr${foc}" data-roll-bar="${b}" style="width:${barW}px"><span>${b + 1}</span><strong>${lbl}</strong></div>`;
    }
    rulerEl.style.width = `${totalW}px`;
    rulerEl.innerHTML = rulerHtml;

    // Grid lines + interactive MIDI note blocks
    let gridLines = "";
    for (let b = 0; b < len; b++) {
      gridLines += `<div class="roll-bar-line" style="left:${b * barW}px"></div>`;
      for (let bt = 1; bt < 4; bt++) {
        gridLines += `<div class="roll-beat-line" style="left:${b * barW + bt * beatW}px"></div>`;
      }
    }

    const events = buildTimeline();
    let notesHtml = "";
    for (const ev of events) {
      if (ev.isRest || !ev.notes.length) continue;
      const x = (ev.bar * 4 + ev.beat) * beatW + 1;
      const w = Math.max(14, ev.durBeats * beatW - 2);
      for (const m of ev.notes) {
        if (m < loMidi || m > hiMidi) continue;
        const y = (hiMidi - m) * rowH;
        const isRoot = mod12(m) === ev.root ? " is-root" : "";
        const isSel = state.selectedRollNotes.has(`${ev.bar}:${m}`) ? " note-sel" : "";
        const sp = spellMidi(m);
        notesHtml += `<div class="roll-note f-${ev.fam}${isRoot}${isSel}" data-roll-bar="${ev.bar}" data-roll-midi="${m}" style="left:${x}px;top:${y}px;width:${w}px" title="Drag ↑↓ to move note · Shift/Cmd-click to multi-select · Dbl/Right-click to delete (${sp.name})">${w >= 26 ? sp.name : ""}</div>`;
      }
    }

    let playheadHtml = "";
    if (state.playing && state.playBar >= 0) {
      const px = (state.playBar * 4 + state.playBeat) * beatW;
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

  function exportMidiFile() {
    const events = buildTimeline();
    const strumMs = state.tracks[0].strum || 0;
    const strumTicks = Math.round((Math.abs(strumMs) / 1000) * (state.bpm / 60) * PPQN);
    const raw = [];
    const usPerBeat = Math.round(60000000 / state.bpm);
    raw.push({ tick: 0, bytes: [0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF] });
    raw.push({ tick: 0, bytes: [0xFF, 0x58, 0x04, 4, 2, 24, 8] }); // 4/4
    raw.push({ tick: 0, bytes: [0xFF, 0x59, 0x02, keyFifths() & 0xFF, isMinorKey(state.scale) ? 1 : 0] });

    const trkName = new TextEncoder().encode(`FM-1 Canon (${PC_FLAT[state.keyRoot]} ${SCALES[state.scale].name})`);
    raw.push({ tick: 0, bytes: [0xFF, 0x03, ...vlq(trkName.length), ...trkName] });

    for (const ev of events) {
      if (ev.label && ev.label !== "—" && ev.label !== "==") {
        const mk = new TextEncoder().encode(ev.label);
        raw.push({ tick: ev.startTick, bytes: [0xFF, 0x06, ...vlq(mk.length), ...mk] });
      }
      if (ev.isRest || !ev.notes.length) continue;
      if (ev.tieStop) continue; // already sounding from previous tied bar
      // Extend duration if chained into HOLD bar(s)
      let totalDur = ev.durTick;
      if (ev.tieStart) {
        let nb = ev.bar + 1;
        while (nb < loopLen() && state.bars[nb].root === CT_HOLD) {
          const nextEv = events.find((x) => x.bar === nb && x.beat === 0);
          if (nextEv) totalDur += nextEv.durTick;
          nb++;
        }
      }
      const ordered = strumMs < 0 ? [...ev.notes].reverse() : ev.notes;
      ordered.forEach((n, idx) => {
        const tOn = ev.startTick + idx * strumTicks;
        const tOff = Math.max(tOn + 24, ev.startTick + totalDur - 12);
        raw.push({ tick: tOn,  bytes: [0x90, n & 0x7F, 96] });
        raw.push({ tick: tOff, bytes: [0x80, n & 0x7F, 0] });
      });
    }

    raw.sort((a, b) => a.tick - b.tick);
    const trackBytes = [];
    let lastTick = 0;
    for (const item of raw) {
      const dt = Math.max(0, item.tick - lastTick);
      lastTick = item.tick;
      trackBytes.push(...vlq(dt), ...item.bytes);
    }
    trackBytes.push(0x00, 0xFF, 0x2F, 0x00); // End of track

    const header = [
      0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQN >> 8) & 0xFF, PPQN & 0xFF,
      0x4D, 0x54, 0x72, 0x6B,
      (trackBytes.length >>> 24) & 0xFF, (trackBytes.length >>> 16) & 0xFF,
      (trackBytes.length >>> 8) & 0xFF, trackBytes.length & 0xFF,
    ];
    downloadFile(`fm1-canon-${PC_FLAT[state.keyRoot].replace("♭", "b")}-${SCALES[state.scale].name.toLowerCase()}.mid`, new Uint8Array([...header, ...trackBytes]), "audio/midi");
  }

  /* ---- MusicXML 3.1 Lossless Generator (feeds Canon's Rust engraver & .musicxml export) ---- */
  const XML_KIND = [
    "major", "minor", "dominant", "minor-seventh", "major-seventh", "suspended-fourth",
    "diminished", "augmented", "suspended-second", "power", "major-sixth", "minor-sixth",
    "half-diminished", "diminished-seventh", "major-minor", "dominant", "augmented-seventh",
    "major-seventh", "dominant",
  ];

  function buildMusicXml() {
    const len = loopLen();
    const events = buildTimeline();
    const fifths = keyFifths();
    const mode = isMinorKey(state.scale) ? "minor" : "major";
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
        m += `      <harmony><root><root-step>${spR.step}</root-step>${altXml}</root><kind text="${suffix}">${kindStr}</kind>${bassXml}</harmony>\n`;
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

  /* ---- Lossless Canon Spine JSON Export & Import ---- */
  function exportCanonJson() {
    const payload = {
      format: "fm1-canon-spine-v1",
      keyRoot: state.keyRoot,
      scale: state.scale,
      bpm: state.bpm,
      rate: state.rate,
      loopBars: state.loopBars,
      chordMode: state.tracks[0].chordMode,
      strum: state.tracks[0].strum,
      vlead: state.tracks[0].vlead,
      bars: state.bars,
    };
    downloadFile(`fm1-canon-spine.canon.json`, JSON.stringify(payload, null, 2) + "\n", "application/json");
  }

  function importCanonJson(text) {
    try {
      const data = JSON.parse(text);
      if (!Array.isArray(data.bars) || data.bars.length !== 16) return;
      state.keyRoot = mod12(Number(data.keyRoot) || 0);
      state.scale = Math.max(0, Math.min(SCALES.length - 1, Number(data.scale) || 0));
      state.bpm = Math.max(40, Math.min(240, Number(data.bpm) || 116));
      state.rate = Math.max(0, Math.min(2, Number(data.rate) || 1));
      state.loopBars = Math.max(0, Math.min(16, Number(data.loopBars) || 0));
      if (typeof data.chordMode === "number") state.tracks[0].chordMode = Math.max(0, Math.min(7, data.chordMode));
      if (typeof data.strum === "number") state.tracks[0].strum = Math.max(-64, Math.min(63, data.strum));
      if (typeof data.vlead === "number") state.tracks[0].vlead = data.vlead ? 1 : 0;
      state.bars = data.bars.map((b) => ({
        root: typeof b.root === "number" ? b.root : CT_NO_CHORD,
        quality: Math.max(0, Math.min(CT_QUAL.length - 1, Number(b.quality) || 0)),
        ext: Math.max(0, Math.min(CT_EXT.length - 1, Number(b.ext) || 0)),
        inv: Math.max(0, Math.min(3, Number(b.inv) || 0)),
        oct: Math.max(-2, Math.min(2, Number(b.oct) || 0)),
        pat: Math.max(0, Math.min(CT_PAT.length - 1, Number(b.pat) || 0)),
      }));
      state.focus = 0;
      $("inp-bpm").value = String(state.bpm);
      render();
      auditionFocus();
    } catch {}
  }

  function renderSequencer() {
    const grid = $("seq-grid");
    if (!grid) return;
    const len = loopLen();
    const showSpine = state.track === 0 || state.view !== "synth";
    const t = state.tracks[state.track];
    let html = "";
    for (let i = 0; i < 16; i++) {
      const bar = state.bars[i];
      const out = i >= len ? " out-loop" : "";
      const foc = i === state.focus ? " focus" : "";
      const msel = showSpine && state.selectedBars.size > 1 && state.selectedBars.has(i) ? " multi-sel" : "";
      const ply = i === state.playBar ? " playing" : "";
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
        html += `<div class="step-cell${out}${foc}${msel}${ply}${has}" data-step="${i}">` +
          `<div class="step-num">${i + 1}</div>` +
          `<div class="step-ch">${ch}</div>` +
          `<div class="step-rn">${rn}</div>` +
          `<div class="step-foot"><span class="step-dot"></span><span class="step-pips">${pips}</span></div>` +
          `</div>`;
      } else {
        const has = t.steps[i] ? " has-note" : "";
        html += `<div class="step-cell${out}${foc}${ply}${has}" data-step="${i}">` +
          `<div class="step-num">${i + 1}</div>` +
          `<div class="step-ch"></div>` +
          `<div class="step-foot"><span class="step-dot"></span></div>` +
          `</div>`;
      }
    }
    grid.innerHTML = html;
    if ($("val-bars-ctl")) $("val-bars-ctl").textContent = `${len} BAR${len === 1 ? "" : "S"}`;
    if ($("btn-rate-cycle")) $("btn-rate-cycle").textContent = CT_RATES[state.rate].name;
  }

  function render() {
    const t = state.tracks[state.track];
    const bar = state.bars[state.focus];
    const eff = effectiveBar(state.focus);
    const isChord = state.view === "chord";
    const isConv = state.view === "score" || state.view === "midi";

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
      $("score-scroll").classList.toggle("hidden", state.view !== "score");
      $("roll-wrap").classList.toggle("hidden", state.view !== "midi");
      document.querySelectorAll("[data-only]").forEach((el) => {
        el.classList.toggle("hidden", el.dataset.only !== state.view);
      });
      $("conv-info").innerHTML = state.view === "score"
        ? `<strong>CANON SCORE</strong> · ${pcName(state.keyRoot)} ${SCALES[state.scale].name} · ${loopLen()} BARS · ♩=${state.bpm}`
        : `<strong>DAW MIDI ROLL</strong> · ${loopLen()} BARS · 480 PPQN · STRUM ${t.strum}ms`;
      if ($("btn-score-sys")) $("btn-score-sys").textContent = `${state.scorePerSys} / SYS`;
      // Update inline chord control strip in Score / MIDI views
      const octVal = Math.max(-2, Math.min(2, Number(bar.oct) || 0));
      $("conv-vlead").textContent = t.vlead ? "VLEAD ON" : "VLEAD OFF";
      $("conv-vlead").classList.toggle("on", Boolean(t.vlead));
      $("conv-acc").textContent = state.useSharps ? "♯" : "♭";
      $("conv-acc").classList.toggle("on", state.useSharps);
      $("cv-root").textContent = bar.root < 12 ? pcName(bar.root) : (bar.root === CT_HOLD ? "==" : "—");
      $("cv-qual").textContent = bar.root < 12 ? CT_QUAL[bar.quality].short : "—";
      $("cv-ext").textContent = bar.root < 12 ? CT_EXT[bar.ext].name : "—";
      $("cv-inv").textContent = bar.root < 12 ? CT_INV[bar.inv] : "—";
      $("cv-oct").textContent = bar.root < 12 ? (octVal > 0 ? `+${octVal}` : String(octVal)) : "—";
      $("conv-rhythm").textContent = `RHY: ${CT_PAT[bar.pat].name}`;
      if (state.view === "score") renderScore();
      else renderPianoRoll();
    }
    renderHeaderChord(eff || bar);

    // Top row: Sound/Key Transpose + 5 dials
    const selCount = state.selectedBars.size;
    $("app-root")?.classList.toggle("is-multi", isChord && selCount > 1);
    const barScopeLabel = isChord ? (selCount > 1 ? `${selCount} BARS` : `BAR ${state.focus + 1}`) : "TRK";
    document.querySelectorAll("[data-scope-bar]").forEach((el) => { el.textContent = barScopeLabel; });
    ["cell-d0", "cell-d1", "cell-d2", "cell-d3", "cell-d4", "cell-b3", "row-seg0"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.classList.toggle("scope-bar", isChord);
      el.classList.toggle("scope-global", !isChord);
    });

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

      // Refresh root picker labels for active accidental spelling (♭/♯)
      const pickRoot = $("pick-root");
      if (pickRoot) {
        const curRootVal = String(bar.root);
        pickRoot.innerHTML = Array.from({ length: 12 }, (_, pc) => `<option value="${pc}">${pcName(pc)}</option>`).join("") +
          `<option value="${CT_HOLD}">== HOLD</option><option value="${CT_NO_CHORD}">— REST</option>`;
        pickRoot.value = curRootVal;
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

    // Middle row
    $("panel-chord").classList.toggle("hidden", !isChord);
    $("panel-env").classList.toggle("hidden", isChord);
    $("rhythm-strip")?.classList.toggle("hidden", !isChord);
    $("row-lfo")?.classList.toggle("hidden", isChord);
    if (isChord) {
      if ($("btn-chord-vlead")) {
        $("btn-chord-vlead").textContent = t.vlead ? "VLEAD ON" : "VLEAD OFF";
        $("btn-chord-vlead").classList.toggle("active", Boolean(t.vlead));
      }
      renderSuggestions();
      renderRhythmStrip();
    } else {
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

    // Explicit segmented controls (BAR MODE / VOICE, BAR RATE, QUANTIZE)
    const segMode = $("seg-mode");
    if (isChord) {
      $("lbl-seg0").textContent = "BAR MODE";
      const curMode = bar.root < 12 ? "play" : (bar.root === CT_HOLD ? "hold" : "rest");
      segMode.innerHTML = [
        ["play", "PLAY"], ["hold", "HOLD"], ["rest", "REST"]
      ].map(([v, lbl]) => `<button class="seg-btn${curMode === v ? " active" : ""}" type="button" data-bmode="${v}">${lbl}</button>`).join("");
      $("lbl-seq").textContent = state.selectedBars.size > 1
        ? `SEQUENCER · ${state.selectedBars.size} BARS SELECTED`
        : "SEQUENCER · 16-BAR HARMONIC SPINE";
      $("touch-hint").textContent = "STRUM / FILTER";
    } else {
      $("lbl-seg0").textContent = "VOICE";
      segMode.innerHTML = [
        [0, "POLY"], [1, "MONO"], [2, "LEG"]
      ].map(([v, lbl]) => `<button class="seg-btn${t.voice === v ? " active" : ""}" type="button" data-voice="${v}">${lbl}</button>`).join("");
      $("lbl-seq").textContent = `SEQUENCER · TRACK ${state.track + 1}`;
      $("touch-hint").textContent = "FILTER / PITCH";
    }
    $("btn-multi")?.classList.toggle("multi-on", state.multiMode || state.selectedBars.size > 1);
    $("seg-rate").querySelectorAll("[data-rate]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.rate) === state.rate);
    });
    $("seg-quant").querySelectorAll("[data-quant]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.quant) === t.quant);
    });

    // Sequencer + footer
    renderSequencer();

    // Bottom hardware bar
    $("bpm-status").textContent = `${state.bpm} BPM`;
    $("btn-play").classList.toggle("play-on", state.playing);
    $("btn-play").textContent = state.playing ? "STOP" : "PLAY";
    $("btn-rec").classList.toggle("rec-on", state.recArmed);
    document.querySelectorAll(".trk-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.trk) === state.track);
    });
  }

  /* ---- Audition & Transport ---- */
  function auditionFocus() {
    const { notes } = voiceSpineBar(state.focus);
    if (!notes.length) return;
    synth.playChord(notes, state.tracks[0], 0.8);
    midi.sendNotes(notes, true, 96, 0);
    setTimeout(() => midi.sendNotes(notes, false, 0, 0), 420);
  }

  function startTransport() {
    stopTransport();
    state.playing = true;
    state.playBar = 0;
    state.playBeat = 0;
    const tick = () => {
      if (!state.playing) return;
      const len = loopLen();
      const b = state.playBar % len;
      const bt = state.playBeat;
      const eff = effectiveBar(b);
      const isHold = state.bars[b].root === CT_HOLD;
      const pt = CT_PAT[state.bars[b].pat] || CT_PAT[0];
      const beatMs = (60000 / state.bpm) * (state.rate === 0 ? 0.5 : state.rate === 2 ? 2 : 1);
      if (eff && !(isHold && bt === 0) && ((pt.hit >> bt) & 1)) {
        let durBeats = 1;
        for (let k = bt + 1; k < 4; k++) {
          if ((pt.tie >> k) & 1) durBeats++;
          else break;
        }
        const { notes } = voiceSpineBar(b);
        synth.playChord(notes, state.tracks[0], (beatMs * durBeats) / 1000 * 0.92);
        midi.sendNotes(notes, true, 96, 0);
        setTimeout(() => midi.sendNotes(notes, false, 0, 0), beatMs * durBeats * 0.85);
      }
      renderSequencer();
      if (state.view === "score") updateScoreOverlay();
      else if (state.view === "midi") renderPianoRoll();
      state.playBeat = (bt + 1) % 4;
      if (state.playBeat === 0) state.playBar = (b + 1) % len;
      playTimer = setTimeout(tick, beatMs);
    };
    tick();
    render();
  }

  function stopTransport() {
    state.playing = false;
    state.playBar = -1;
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    render();
  }

  /* ---- FM-1 Push / Pull (64 steps on Track 1 via SLOOP SysEx) ---- */
  async function pushSpineToFm1() {
    if (!midi.output) {
      await midi.connect();
      if (!midi.output) return;
    }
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
    const btn = $("btn-sync-push");
    if (btn) {
      btn.textContent = "PUSHED ✓";
      btn.classList.add("live");
      setTimeout(() => { btn.textContent = "PUSH FM-1"; btn.classList.remove("live"); }, 1400);
    }
  }

  async function pullSpineFromFm1() {
    if (!midi.output || !midi.input) {
      await midi.connect();
      if (!midi.output || !midi.input) return;
    }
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

    if (key === "key") {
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
      else if (key === "d2") { t.flt = clamp(t.flt + delta, 0, 127); midi.sendTrackParam(state.track, P.ED_FLT, t.flt); }
      else if (key === "d3") { t.res = clamp(t.res + delta, 0, 127); midi.sendTrackParam(state.track, P.DIST, t.res); }
      else if (key === "d4") { t.glide = clamp(t.glide + delta, 0, 127); midi.sendTrackParam(state.track, P.GLIDE, t.glide); }
      else if (key === "b0") { t.lfoDepth = clamp(t.lfoDepth + delta, 0, 127); midi.sendTrackParam(state.track, P.LD_FLT, t.lfoDepth); }
      else if (key === "b1") { t.lfoRate = clamp(t.lfoRate + delta, 0, 127); midi.sendTrackParam(state.track, P.LRATE, t.lfoRate); }
    }
    render();
  }

  function bindEvents() {
    // Populate dropdowns
    $("sel-scale").innerHTML = SCALES.map((s, i) => `<option value="${i}">${s.name}</option>`).join("");
    $("sel-engine").innerHTML = ENGINES.map((e, i) => `<option value="${i}">${e}</option>`).join("");
    $("midi-ch").innerHTML = `<option value="0">ALL</option>` + Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">CH ${i + 1}</option>`).join("");
    if ($("pick-qual")) $("pick-qual").innerHTML = CT_QUAL.map((q, i) => `<option value="${i}">${q.short}</option>`).join("");
    if ($("pick-ext"))  $("pick-ext").innerHTML  = CT_EXT.map((e, i) => `<option value="${i}">${e.name}</option>`).join("");

    // Old-Growth discrete chord pickers (ROOT / QUAL / EXT / INV / OCT)
    $("pick-root")?.addEventListener("change", (e) => {
      const val = Number(e.target.value);
      for (const bi of targetBarIndices()) {
        state.bars[bi].root = val;
        state.bars[bi].customNotes = null;
      }
      if (val < 12) auditionFocus();
      render();
    });
    $("pick-qual")?.addEventListener("change", (e) => {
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

    // Separate Score sheet light/dark toggle (defaults to app theme, independently toggleable)
    const applyScoreTheme = (st) => {
      $("score-sheet")?.setAttribute("data-score-theme", st);
      if ($("btn-score-theme")) $("btn-score-theme").textContent = st === "dark" ? "SHEET: DARK" : "SHEET: LIGHT";
      updateScoreOverlay();
    };
    $("btn-score-theme")?.addEventListener("click", () => {
      const cur = $("score-sheet")?.getAttribute("data-score-theme") || "light";
      applyScoreTheme(cur === "dark" ? "light" : "dark");
    });

    // Dark / Light Theme toggle (persisted + respects system preference)
    const applyTheme = (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      if ($("btn-theme")) $("btn-theme").textContent = theme === "dark" ? "LIGHT" : "DARK";
      applyScoreTheme(theme);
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
      if (rw) rw.scrollTop = Math.max(0, (ROLL_HI - 64) * ROLL_ROW_H - rw.clientHeight / 3);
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
    $("conv-rhythm").addEventListener("click", () => {
      const nextPat = (state.bars[state.focus].pat + 1) % CT_PAT.length;
      for (const bi of targetBarIndices()) state.bars[bi].pat = nextPat;
      render();
    });
    document.querySelectorAll("[data-conv-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [k, d] = btn.dataset.convStep.split(":");
        adjustDial(k, Number(d));
      });
    });

    // Lossless conversion exports & imports
    $("exp-mid").addEventListener("click", exportMidiFile);
    $("exp-svg").addEventListener("click", exportSvgFile);
    $("exp-xml").addEventListener("click", exportMusicXml);
    $("exp-abc").addEventListener("click", exportAbc);
    $("exp-json").addEventListener("click", exportCanonJson);
    $("imp-json").addEventListener("click", () => $("imp-json-file").click());
    $("imp-json-file").addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (f) importCanonJson(await f.text());
      e.target.value = "";
    });

    // Interactive DAW Piano Roll:
    // - Assumes moving ONE note on drag unless the user explicitly multi-selects notes (Shift/Cmd-click)
    // - Never re-voices other notes in the bar (uses bar.customNotes)
    $("roll-keys").addEventListener("pointerdown", (e) => {
      const keyEl = e.target.closest("[data-roll-key]");
      if (!keyEl) return;
      const midiNote = Number(keyEl.dataset.rollKey);
      synth.playChord([midiNote], state.tracks[0], 0.5);
      midi.sendNotes([midiNote], true, 96, 0);
      setTimeout(() => midi.sendNotes([midiNote], false, 0, 0), 280);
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
        rollDrag = { targets, barSnapshots, startY: e.clientY, lastDelta: 0, moved: false };
        rollCanvas.setPointerCapture(e.pointerId);
        renderPianoRoll();
        return;
      }
      // Clicked empty grid cell -> clear note multi-selection & add exact pitch to that bar
      state.selectedRollNotes.clear();
      const rect = rollCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const barIdx = Math.max(0, Math.min(loopLen() - 1, Math.floor(x / (ROLL_BEAT_W * 4))));
      const pitch = Math.max(ROLL_LO, Math.min(ROLL_HI, ROLL_HI - Math.floor(y / ROLL_ROW_H)));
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
      const dSemi = Math.round((rollDrag.startY - e.clientY) / ROLL_ROW_H);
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
      if (rollDrag && !rollDrag.moved) auditionFocus();
      rollDrag = null;
    });
    rollCanvas.addEventListener("dblclick", (e) => {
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

    // Explicit segmented buttons (BAR MODE / VOICE, BAR RATE, QUANTIZE)
    $("seg-mode").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.bmode) {
        for (const bi of targetBarIndices()) {
          const bar = state.bars[bi];
          if (btn.dataset.bmode === "play") {
            if (bar.root > 11) bar.root = state.keyRoot;
          } else if (btn.dataset.bmode === "hold") {
            bar.root = CT_HOLD;
          } else {
            bar.root = CT_NO_CHORD;
          }
        }
        if (btn.dataset.bmode === "play") auditionFocus();
      } else if (btn.dataset.voice !== undefined) {
        const v = Number(btn.dataset.voice);
        state.tracks[state.track].voice = v;
        midi.sendTrackParam(state.track, P.VOICE, v);
      }
      render();
    });
    $("seg-rate").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rate]");
      if (!btn) return;
      state.rate = Number(btn.dataset.rate);
      render();
    });
    $("seg-quant").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quant]");
      if (!btn) return;
      const q = Number(btn.dataset.quant);
      state.tracks[state.track].quant = q;
      midi.sendTrackParam(state.track, P.QUANT, q);
      render();
    });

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
      for (const bi of targetBarIndices()) {
        state.bars[bi] = { ...state.bars[bi], root: item.root, quality: item.quality, ext: item.ext || 0, customNotes: null };
      }
      auditionFocus();
      render();
    });

    // Sequencer grid clicks (supports single click, Shift-range, Cmd/Ctrl-toggle, and MULTI mode)
    $("seq-grid").addEventListener("click", (e) => {
      const cell = e.target.closest("[data-step]");
      if (!cell) return;
      const idx = Number(cell.dataset.step);
      if (state.track === 0 || state.view !== "synth") {
        selectBar(idx, e);
        auditionFocus();
      } else {
        const t = state.tracks[state.track];
        t.steps[idx] = t.steps[idx] ? 0 : 1;
        state.focus = idx;
      }
      render();
    });

    $("btn-bars-dec").addEventListener("click", () => {
      const cur = loopLen();
      state.loopBars = Math.max(1, cur - 1);
      if (state.focus >= state.loopBars) {
        state.focus = state.loopBars - 1;
        state.selectedBars = new Set([state.focus]);
      }
      render();
    });
    $("btn-bars-inc").addEventListener("click", () => {
      const cur = loopLen();
      state.loopBars = Math.min(16, cur + 1);
      render();
    });
    $("btn-multi").addEventListener("click", () => {
      if (state.multiMode || state.selectedBars.size > 1) {
        state.multiMode = false;
        state.selectedBars = new Set([state.focus]);
      } else {
        state.multiMode = true;
      }
      render();
    });
    $("btn-sel-all").addEventListener("click", () => {
      const len = loopLen();
      state.selectedBars = new Set(Array.from({ length: len }, (_, i) => i));
      render();
    });

    // 1-Click 8-pattern Rhythm Strip (click any pattern directly; click active to cycle)
    $("rhythm-strip")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pat]");
      if (!btn) return;
      const idx = Number(btn.dataset.pat);
      const nextPat = idx === state.bars[state.focus].pat ? (idx + 1) % CT_PAT.length : idx;
      for (const bi of targetBarIndices()) state.bars[bi].pat = nextPat;
      render();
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
      for (const bi of targetBarIndices()) state.bars[bi].root = CT_NO_CHORD;
      render();
    });
    $("btn-sync-push").addEventListener("click", pushSpineToFm1);
    $("btn-sync-pull").addEventListener("click", pullSpineFromFm1);

    // Interactive diagonal-hatched Touch Pad (strum notes + filter sweep)
    const pad = $("touch-pad");
    const reticle = $("touch-reticle");
    let lastStrumIdx = -1;
    const handlePad = (e, isDown) => {
      const rect = pad.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      reticle.style.left = `${x * 100}%`;
      reticle.style.top = `${y * 100}%`;
      const t = state.tracks[state.track];
      t.flt = Math.round(20 + x * 107);
      midi.sendTrackParam(state.track, P.ED_FLT, t.flt);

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
      if (state.view === "synth") $("val-d2").textContent = t.flt;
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
    $("btn-audio").addEventListener("click", () => {
      synth.enabled = !synth.enabled;
      $("btn-audio").classList.toggle("on", synth.enabled);
      $("audio-status").textContent = synth.enabled ? "AUDIO ON" : "AUDIO OFF";
    });
    $("btn-bpm").addEventListener("click", () => {
      const tempos = [88, 100, 116, 124, 132];
      state.bpm = tempos[(tempos.indexOf(state.bpm) + 1) % tempos.length];
      $("inp-bpm").value = String(state.bpm);
      render();
    });
    document.querySelectorAll(".trk-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.track = Number(btn.dataset.trk);
        state.view = state.track === 0 ? "chord" : "synth";
        midi.sendSysEx(27, [state.track]);
        render();
      });
    });

    // Quick progression cycle & setup drawer
    const progKeys = Object.keys(PROG_PRESETS);
    let progIdx = 0;
    $("btn-preset").addEventListener("click", () => {
      progIdx = (progIdx + 1) % progKeys.length;
      loadProgressionPreset(progKeys[progIdx]);
      $("sel-prog").value = progKeys[progIdx];
      auditionFocus();
      render();
    });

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
    backdrop?.addEventListener("click", () => setSetupOpen(false));
    $("midi-in").addEventListener("change", (e) => midi.refreshPorts(e.target.value, $("midi-out").value));
    $("midi-out").addEventListener("change", (e) => midi.refreshPorts($("midi-in").value, e.target.value));
    $("midi-ch").addEventListener("change", (e) => { midi.channel = Number(e.target.value); });
    $("inp-bpm").addEventListener("change", (e) => { state.bpm = Math.max(40, Math.min(240, Number(e.target.value) || 116)); render(); });
    $("sel-engine").addEventListener("change", (e) => { state.tracks[state.track].engine = Number(e.target.value); render(); });
    $("sel-prog").addEventListener("change", (e) => { loadProgressionPreset(e.target.value); auditionFocus(); render(); });

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        state.selectedBars = new Set(Array.from({ length: loopLen() }, (_, i) => i));
        render();
      } else if ((e.key === "Backspace" || e.key === "Delete") && state.view === "midi" && state.selectedRollNotes.size) {
        e.preventDefault();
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
        setSetupOpen(false);
        state.multiMode = false;
        state.selectedBars = new Set([state.focus]);
        state.selectedRollNotes.clear();
        render();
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
      else if (e.key === "Enter") { auditionFocus(); }
    });
  }

  function init() {
    bindEvents();
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

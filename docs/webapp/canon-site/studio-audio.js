/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Dylan Shade
 *
 * Canon SLOOP Standalone Browser Studio Audio Engine:
 *   - 4-Track Polyphonic Web Audio Engine (Track 1 Chords, Track 2 Bass, Track 3 Arp/Lead, Track 4 Drums)
 *   - All 13 SLOOP engine timbres (ANALOG..TRIO) + Canon WASM Stereo Felt Piano + optional sloop-preview.wasm DSP
 *   - Real tempo-synced Stereo Ping-Pong Delay (fx1), Algorithmic Convolver Reverb (fx2), LFO, & Master Limiter
 *   - Synthesized multi-lane Drum Kits (Lo-Fi, House, Boom-Bap, Bossa, Neo-Soul, Trap)
 *   - Sample-accurate Web Audio lookahead clock (swing, strum, count-in) + OfflineAudioContext 16-bit WAV export */
(function (root) {
  "use strict";

  const LFO_TYPES = ["sine", "triangle", "sawtooth", "square", "square"];

  /* 6 curated 16-step Groove kits for Tracks 2 (Bass), 3 (Arp/Lead), and 4 (Drums).
   * Drum lanes: k=kick, s=snare/rim, h=closed hat, o=open hat, p=perc/clap (0..1 velocity) */
  const GROOVES = {
    off: {
      name: "CHORDS ONLY",
      kit: "lofi",
      swing: 0,
      bass: [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      arp:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      k:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      s:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      h:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      o:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      p:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    lofi: {
      name: "LO-FI",
      kit: "lofi",
      swing: 22,
      bass: [1,0,0,0, 0,0,0.7,0, 0,0,0.9,0, 0,0,0.6,0],
      arp:  [0,0,0.6,0, 0,0.7,0,0, 0,0,0.6,0, 0,0.7,0,0.5],
      k:    [1,0,0,0, 0,0,0,0.65, 0,0,0.9,0, 0,0,0,0],
      s:    [0,0,0,0, 0.9,0,0,0, 0,0,0,0, 0.95,0,0,0.3],
      h:    [0.6,0,0.45,0, 0.65,0,0.45,0.25, 0.6,0,0.45,0, 0.65,0,0.4,0],
      o:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0.5,0],
      p:    [0,0,0,0, 0,0,0,0, 0,0,0,0.35, 0,0,0,0],
    },
    neosoul: {
      name: "NEO-SOUL",
      kit: "neosoul",
      swing: 32,
      bass: [1,0,0,0.6, 0,0,0.8,0, 0,0,0.85,0, 0,0.65,0,0],
      arp:  [0,0,0.55,0, 0,0,0.65,0, 0,0.55,0,0, 0,0,0.7,0],
      k:    [1,0,0,0.55, 0,0,0,0, 0,0,0.85,0, 0,0,0.4,0],
      s:    [0,0,0,0, 0.95,0,0,0.25, 0,0.25,0,0, 0.95,0,0,0],
      h:    [0.65,0.25,0.5,0.2, 0.65,0.25,0.5,0.2, 0.65,0.25,0.5,0.2, 0.65,0.25,0.5,0.3],
      o:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0.45,0],
      p:    [0,0,0,0, 0.35,0,0,0, 0,0,0,0, 0.35,0,0,0],
    },
    house: {
      name: "HOUSE",
      kit: "house",
      swing: 12,
      bass: [0,0,0.85,0, 0,0,0.85,0, 0,0,0.85,0, 0,0.7,0.85,0],
      arp:  [0.7,0,0.6,0, 0.7,0,0.6,0.5, 0.7,0,0.6,0, 0.7,0,0.6,0.5],
      k:    [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
      s:    [0,0,0,0, 0.9,0,0,0, 0,0,0,0, 0.9,0,0,0],
      h:    [0.3,0,0.2,0, 0.3,0,0.2,0, 0.3,0,0.2,0, 0.3,0,0.2,0],
      o:    [0,0,0.75,0, 0,0,0.75,0, 0,0,0.75,0, 0,0,0.75,0],
      p:    [0,0,0,0, 0.75,0,0,0.35, 0,0,0.3,0, 0.75,0,0,0],
    },
    boombap: {
      name: "BOOM-BAP",
      kit: "boombap",
      swing: 26,
      bass: [1,0,0,0, 0,0,0,0.8, 0.9,0,0,0, 0,0,0.7,0],
      arp:  [0.65,0,0,0, 0,0,0.55,0, 0,0,0.6,0, 0,0,0,0.5],
      k:    [1,0,0,0, 0,0,0,0.7, 0.95,0,0.6,0, 0,0,0,0],
      s:    [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0.3],
      h:    [0.7,0,0.55,0, 0.75,0,0.55,0, 0.7,0,0.55,0, 0.75,0,0.55,0.35],
      o:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0.5,0],
      p:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    bossa: {
      name: "BOSSA",
      kit: "bossa",
      swing: 4,
      bass: [1,0,0,0.75, 0,0,0.85,0, 1,0,0,0.75, 0,0,0.85,0],
      arp:  [0.65,0,0,0.6, 0,0,0.6,0, 0,0,0.6,0, 0.6,0,0,0.5],
      k:    [0.9,0,0,0.65, 0.85,0,0,0.65, 0.9,0,0,0.65, 0.85,0,0,0.65],
      s:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      h:    [0.45,0.3,0.45,0.3, 0.45,0.3,0.45,0.3, 0.45,0.3,0.45,0.3, 0.45,0.3,0.45,0.3],
      o:    [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
      p:    [0.8,0,0,0.75, 0,0,0.8,0, 0,0,0.75,0, 0.75,0,0,0],
    },
    trap: {
      name: "TRAP",
      kit: "trap",
      swing: 6,
      bass: [1,0,0,0, 0,0,0.85,0, 0,0,0.9,0, 0,0,0,0.7],
      arp:  [0.7,0,0.55,0, 0.65,0,0.55,0, 0.7,0,0.55,0.5, 0.65,0,0.55,0],
      k:    [1,0,0,0, 0,0,0.8,0, 0,0,0.9,0, 0,0,0,0],
      s:    [0,0,0,0, 0,0,0,0, 0.95,0,0,0, 0,0,0,0],
      h:    [0.65,0.4,0.6,0.4, 0.65,0.4,0.6,0.55, 0.65,0.4,0.6,0.4, 0.65,0.55,0.65,0.55],
      o:    [0,0,0,0, 0,0,0.6,0, 0,0,0,0, 0,0,0.6,0],
      p:    [0,0,0,0, 0.45,0,0,0, 0.85,0,0,0, 0,0,0,0.4],
    },
  };

  function makeNoiseBuffer(ctx, sec = 0.6) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * sec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 0x1337BEEF;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 0xFFFFFFFF) * 2 - 1;
    }
    return buf;
  }

  function makeReverbImpulse(ctx, seconds = 2.1, decay = 2.6) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    let seed = 0x51A09C31;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const w = (seed / 0xFFFFFFFF) * 2 - 1;
        // Soft high-frequency damping for lush studio plate/hall feel
        lp = lp * 0.62 + w * 0.38;
        const env = Math.pow(1 - i / len, decay);
        d[i] = lp * env * 0.72;
      }
    }
    return buf;
  }

  /* Create Master Bus + Stereo Ping-Pong Delay + Convolver Reverb + Limiter on any AudioContext or OfflineAudioContext */
  function createAudioGraph(ctx, bpm = 116) {
    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;

    const liveFilter = ctx.createBiquadFilter();
    liveFilter.type = "lowpass";
    liveFilter.frequency.value = 18000;
    liveFilter.Q.value = 0.7;

    // Stereo Ping-Pong Delay send bus
    const delayIn = ctx.createGain();
    delayIn.gain.value = 1.0;
    const dTime = Math.max(0.08, Math.min(0.85, (60 / bpm) * 0.75)); // dotted 8th
    const delayL = ctx.createDelay(1.2);
    const delayR = ctx.createDelay(1.2);
    delayL.delayTime.value = dTime;
    delayR.delayTime.value = dTime * 0.5;
    const delayFbL = ctx.createGain();
    const delayFbR = ctx.createGain();
    delayFbL.gain.value = 0.36;
    delayFbR.gain.value = 0.36;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = "lowpass";
    delayTone.frequency.value = 3400;
    const delayOut = ctx.createGain();
    delayOut.gain.value = 0.55;
    const merger = ctx.createChannelMerger(2);
    delayIn.connect(delayTone);
    delayTone.connect(delayL);
    delayL.connect(delayFbL);
    delayFbL.connect(delayR);
    delayR.connect(delayFbR);
    delayFbR.connect(delayL);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(delayOut);

    // Algorithmic Stereo Convolver Reverb send bus
    const reverbIn = ctx.createGain();
    reverbIn.gain.value = 1.0;
    const convolver = ctx.createConvolver();
    convolver.buffer = makeReverbImpulse(ctx, 2.0, 2.5);
    const reverbTone = ctx.createBiquadFilter();
    reverbTone.type = "lowpass";
    reverbTone.frequency.value = 5200;
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.58;
    reverbIn.connect(convolver);
    convolver.connect(reverbTone);
    reverbTone.connect(reverbOut);

    // Soft Master Dynamics Compressor / Limiter
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    let analyser = null;
    if (typeof ctx.createAnalyser === "function") {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
    }

    dryBus.connect(liveFilter);
    liveFilter.connect(comp);
    delayOut.connect(comp);
    reverbOut.connect(comp);
    if (analyser) {
      comp.connect(analyser);
      analyser.connect(ctx.destination);
    } else {
      comp.connect(ctx.destination);
    }

    const noiseBuf = makeNoiseBuffer(ctx, 0.7);
    return {
      ctx, dryBus, liveFilter, delayIn, delayL, delayR, reverbIn, comp, analyser, noiseBuf,
      setTempo(nextBpm) {
        const dt = Math.max(0.08, Math.min(0.85, (60 / Math.max(40, nextBpm)) * 0.75));
        const now = ctx.currentTime;
        delayL.delayTime.setTargetAtTime(dt, now, 0.04);
        delayR.delayTime.setTargetAtTime(dt * 0.5, now, 0.04);
      },
    };
  }

  function applyAdsrCurve(gainParam, v0, v1, t0, dur, curve) {
    const d = Math.max(0.004, dur);
    const c = Math.max(-1, Math.min(1, Number(curve) || 0));
    if (Math.abs(c) < 0.02) {
      gainParam.linearRampToValueAtTime(v1, t0 + d);
      return;
    }
    const n = 24;
    const arr = new Float32Array(n);
    const mid = (v0 + v1) * 0.5;
    const ctrl = Math.max(0.0001, mid + c * Math.abs(v1 - v0) * 0.5);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const inv = 1 - u;
      arr[i] = Math.max(0.0001, inv * inv * v0 + 2 * inv * u * ctrl + u * u * v1);
    }
    gainParam.setValueCurveAtTime(arr, t0, d);
  }

  /* Route a voice output node to dry + pan + delay (fx1) + reverb (fx2) sends */
  function routeTrackOut(graph, node, params, t0) {
    const ctx = graph.ctx;
    let out = node;
    const panVal = Math.max(-1, Math.min(1, (params.pan || 0) / 64));
    if (typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panVal, t0);
      node.connect(p);
      out = p;
    }
    out.connect(graph.dryBus);
    const dly = Math.max(0, Math.min(1, (params.fx1 || 0) / 127)) * 0.55;
    const rev = Math.max(0, Math.min(1, (params.fx2 || 0) / 127)) * 0.7;
    if (dly > 0.01) {
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(dly, t0);
      out.connect(dg);
      dg.connect(graph.delayIn);
    }
    if (rev > 0.01) {
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(rev, t0);
      out.connect(rg);
      rg.connect(graph.reverbIn);
    }
  }

  /* Schedule a polyphonic chord or note on any graph (live or offline) with full 13-engine + Felt + LFO + FX support */
  function scheduleNotesOnGraph(graph, notes, params, opts = {}) {
    if (!notes || !notes.length) return;
    if (params.mute) return;
    const ctx = graph.ctx;
    const now = opts.time != null ? opts.time : ctx.currentTime;
    const durationSec = Math.max(0.04, opts.durationSec || 0.75);
    const voiceMode = opts.voiceMode || "felt"; // "felt" | "synth" | "sine" | "saw" | "sloop"
    const vel = Math.max(0.05, Math.min(1.2, opts.velocity ?? 1.0));
    const feltGetter = opts.getFeltBuffer || null;
    const engine = Number(params.engine) || 0; // 0..12 SLOOP ENGINES

    const atk = 0.006 + ((params.atk ?? 4) / 127) * 0.35;
    const dec = 0.04 + ((params.dec ?? 52) / 127) * 0.5;
    const rel = 0.09 + ((params.rel ?? 64) / 127) * 1.1;
    const p1 = (params.p1 ?? 59) / 127;
    const p2 = (params.p2 ?? 12) / 127;
    const cutoff = 200 + Math.pow((params.flt ?? 88) / 127, 2) * 8600;
    const res = 0.5 + ((params.res ?? 26) / 127) * 9.5;
    const lvl = ((params.level ?? 96) / 127) * vel;
    const strumSec = (opts.allowStrum !== false ? (params.strum || 0) : 0) / 1000;
    const ordered = strumSec < 0 ? [...notes].reverse() : notes;
    const absStrum = Math.abs(strumSec);

    // Canon WASM Stereo Felt Piano (used when voiceMode === "felt", or in "synth" mode when engine === 10 SAMPLE)
    const useFelt = (voiceMode === "felt" || (voiceMode === "synth" && engine === 10)) && feltGetter;
    if (useFelt) {
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(Math.max(500, cutoff * 1.6), now);
      flt.Q.setValueAtTime(Math.min(4, res * 0.4), now);

      const master = ctx.createGain();
      const feltGain = lvl * 0.62 / Math.max(1, Math.sqrt(notes.length) * 0.78);
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(feltGain, now + Math.min(0.08, atk));
      master.gain.setValueAtTime(feltGain, now + durationSec);
      master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + Math.max(0.24, rel));

      flt.connect(master);
      routeTrackOut(graph, master, params, now);

      let playedAny = false;
      ordered.forEach((midi, idx) => {
        const buf = feltGetter(ctx, midi);
        if (!buf) return;
        playedAny = true;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(flt);
        const t0 = now + idx * absStrum;
        src.start(t0);
        src.stop(now + durationSec + Math.max(0.28, rel) + 0.08);
      });
      if (playedAny) return;
    }

    // Subtractive / FM / Organ / Formant / Plucked / Trio Web Audio Synthesizer (all 13 SLOOP engines + SINE + SAW)
    const filter = ctx.createBiquadFilter();
    const isFormant = voiceMode === "synth" && engine === 4;
    filter.type = isFormant ? "bandpass" : "lowpass";
    const effCutoff = voiceMode === "sine" ? 4800 : (isFormant ? 420 + p1 * 1800 : cutoff);
    filter.frequency.setValueAtTime(effCutoff, now);
    filter.Q.setValueAtTime(voiceMode === "sine" ? 0.5 : (isFormant ? 3.5 + res * 0.4 : res), now);

    // Filter envelope bite on plucky engines (PHYS, SLICE, FM6, ANALOG)
    if (voiceMode === "synth" && (engine === 0 || engine === 2 || engine === 9 || engine === 11)) {
      const peakF = Math.min(14000, effCutoff * (1.4 + p2 * 2.2));
      filter.frequency.setValueAtTime(peakF, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, effCutoff), now + Math.max(0.04, dec * 0.65));
    }

    const master = ctx.createGain();
    const gainLvl = lvl * 0.23 / Math.max(1, Math.sqrt(notes.length));
    const susLvl = Math.max(0.0001, gainLvl * (0.08 + ((params.sus ?? 88) / 127) * 0.92));
    const tAtkEnd = now + atk;
    const tDecEnd = Math.min(now + durationSec, tAtkEnd + dec);
    const tRelStart = Math.max(tDecEnd, now + durationSec);
    master.gain.setValueAtTime(0.0001, now);
    applyAdsrCurve(master.gain, 0.0001, gainLvl, now, atk, params.atkCurve);
    applyAdsrCurve(master.gain, gainLvl, susLvl, tAtkEnd, Math.max(0.01, tDecEnd - tAtkEnd), params.decCurve);
    if (tRelStart > tDecEnd) master.gain.setValueAtTime(susLvl, tRelStart);
    applyAdsrCurve(master.gain, susLvl, 0.0001, tRelStart, rel, params.relCurve);

    filter.connect(master);
    routeTrackOut(graph, master, params, now);

    // Per-voice LFO (honors lfoDepth, lfoRate, lfoWave, lfoDest: 0=PIT, 1=FLT, 2=SHP, 3=AMP)
    const lfoAmt = (params.lfoDepth || 0) / 127;
    let lfo = null, lfoGain = null;
    const lfoDest = Number(params.lfoDest) || 0;
    if (lfoAmt > 0.01) {
      lfo = ctx.createOscillator();
      lfo.type = LFO_TYPES[Number(params.lfoWave) || 0] || "triangle";
      lfo.frequency.setValueAtTime(0.25 + ((params.lfoRate ?? 29) / 127) * 11, now);
      lfoGain = ctx.createGain();
      if (lfoDest === 1) { // FLT
        lfoGain.gain.setValueAtTime(lfoAmt * effCutoff * 0.65, now);
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
      } else if (lfoDest === 3) { // AMP
        lfoGain.gain.setValueAtTime(lfoAmt * gainLvl * 0.45, now);
        lfo.connect(lfoGain);
        lfoGain.connect(master.gain);
      } else { // PIT or SHP (vibrato / shimmer)
        lfoGain.gain.setValueAtTime(lfoAmt * (lfoDest === 0 ? 35 : 18), now);
        lfo.connect(lfoGain);
      }
      lfo.start(now);
      lfo.stop(now + durationSec + rel + 0.06);
    }

    const stopAt = now + durationSec + rel + 0.06;
    const detuneSpread = 2 + p1 * 18;

    ordered.forEach((midi, idx) => {
      const t0 = now + idx * absStrum;
      const freq = 440 * Math.pow(2, (midi - 69) / 12);

      if (voiceMode === "sine") {
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
        const g1 = ctx.createGain(), g2 = ctx.createGain();
        o1.type = "sine"; o2.type = "sine";
        o1.frequency.setValueAtTime(freq, t0);
        o2.frequency.setValueAtTime(freq * 2, t0);
        g1.gain.setValueAtTime(0.85, t0); g2.gain.setValueAtTime(0.08, t0);
        if (lfoGain && (lfoDest === 0 || lfoDest === 2)) lfoGain.connect(o1.detune);
        o1.connect(g1); o2.connect(g2); g1.connect(filter); g2.connect(filter);
        o1.start(t0); o2.start(t0); o1.stop(stopAt); o2.stop(stopAt);
        return;
      }

      if (voiceMode === "saw" || (voiceMode === "synth" && engine === 0)) { // ANALOG
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
        const g1 = ctx.createGain(), g2 = ctx.createGain();
        o1.type = "sawtooth"; o2.type = p2 > 0.5 ? "square" : "sawtooth";
        o1.frequency.setValueAtTime(freq, t0);
        o2.frequency.setValueAtTime(freq, t0);
        o1.detune.setValueAtTime(-detuneSpread, t0);
        o2.detune.setValueAtTime(detuneSpread, t0);
        g1.gain.setValueAtTime(0.55, t0); g2.gain.setValueAtTime(0.52, t0);
        if (lfoGain && (lfoDest === 0 || lfoDest === 2)) { lfoGain.connect(o1.detune); lfoGain.connect(o2.detune); }
        o1.connect(g1); o2.connect(g2); g1.connect(filter); g2.connect(filter);
        o1.start(t0); o2.start(t0); o1.stop(stopAt); o2.stop(stopAt);
        return;
      }

      if (engine === 2 || engine === 1) { // FM6 (Rhodes EP) / DIGITAL (Glassy FM Bell)
        const car = ctx.createOscillator(), mod = ctx.createOscillator();
        const modGain = ctx.createGain(), carGain = ctx.createGain();
        car.type = "sine"; mod.type = "sine";
        const ratio = engine === 2 ? (p2 > 0.5 ? 2 : 1) : 3.5;
        car.frequency.setValueAtTime(freq, t0);
        mod.frequency.setValueAtTime(freq * ratio, t0);
        const modIdx = freq * (0.4 + p1 * (engine === 2 ? 2.4 : 4.2));
        modGain.gain.setValueAtTime(modIdx, t0);
        modGain.gain.exponentialRampToValueAtTime(Math.max(1, modIdx * 0.12), t0 + Math.max(0.08, dec));
        carGain.gain.setValueAtTime(0.9, t0);
        if (lfoGain && (lfoDest === 0 || lfoDest === 2)) lfoGain.connect(car.detune);
        mod.connect(modGain); modGain.connect(car.frequency);
        car.connect(carGain); carGain.connect(filter);
        car.start(t0); mod.start(t0); car.stop(stopAt); mod.stop(stopAt);
        return;
      }

      if (engine === 3) { // DRAWBAR (Organ harmonics 8' + 4' + 2-2/3')
        const ratios = [1, 2, 3, 0.5];
        const amps = [0.55, 0.28 + p1 * 0.25, 0.14 + p2 * 0.2, 0.22];
        ratios.forEach((r, hi) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = "sine";
          o.frequency.setValueAtTime(freq * r, t0);
          g.gain.setValueAtTime(amps[hi], t0);
          if (lfoGain && lfoDest === 0) lfoGain.connect(o.detune);
          o.connect(g); g.connect(filter);
          o.start(t0); o.stop(stopAt);
        });
        return;
      }

      if (engine === 6) { // LOFI (Warm tape Rhodes/triangle + gentle pitch drift)
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
        const g1 = ctx.createGain(), g2 = ctx.createGain();
        o1.type = "triangle"; o2.type = "sine";
        o1.frequency.setValueAtTime(freq, t0);
        o2.frequency.setValueAtTime(freq * 2, t0);
        o1.detune.setValueAtTime((Math.sin(midi * 7.1) * 6), t0);
        g1.gain.setValueAtTime(0.75, t0); g2.gain.setValueAtTime(0.18 + p1 * 0.15, t0);
        if (lfoGain && (lfoDest === 0 || lfoDest === 2)) lfoGain.connect(o1.detune);
        o1.connect(g1); o2.connect(g2); g1.connect(filter); g2.connect(filter);
        o1.start(t0); o2.start(t0); o1.stop(stopAt); o2.stop(stopAt);
        return;
      }

      if (engine === 7) { // NOISE (Airy pad + pitched tone)
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = "triangle"; o.frequency.setValueAtTime(freq, t0); og.gain.setValueAtTime(0.45, t0);
        const ns = ctx.createBufferSource(), ng = ctx.createGain(), nb = ctx.createBiquadFilter();
        ns.buffer = graph.noiseBuf; ns.loop = true;
        nb.type = "bandpass"; nb.frequency.setValueAtTime(freq * 2, t0); nb.Q.setValueAtTime(4 + p1 * 8, t0);
        ng.gain.setValueAtTime(0.28 + p2 * 0.25, t0);
        o.connect(og); og.connect(filter);
        ns.connect(nb); nb.connect(ng); ng.connect(filter);
        o.start(t0); ns.start(t0); o.stop(stopAt); ns.stop(stopAt);
        return;
      }

      if (engine === 9 || engine === 11) { // PHYS (Plucked string/harp) / SLICE (Mallet/Clav)
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
        const g1 = ctx.createGain(), g2 = ctx.createGain();
        o1.type = engine === 9 ? "triangle" : "sawtooth";
        o2.type = "sine";
        o1.frequency.setValueAtTime(freq, t0);
        o2.frequency.setValueAtTime(freq * (engine === 9 ? 2 : 3), t0);
        g1.gain.setValueAtTime(0.75, t0);
        g2.gain.setValueAtTime(0.45, t0);
        g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12 + p1 * 0.15);
        o1.connect(g1); o2.connect(g2); g1.connect(filter); g2.connect(filter);
        o1.start(t0); o2.start(t0); o1.stop(stopAt); o2.stop(stopAt);
        return;
      }

      if (engine === 12) { // TRIO (Fat 3-osc sub + detuned bass/lead)
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), sub = ctx.createOscillator();
        const g1 = ctx.createGain(), g2 = ctx.createGain(), gs = ctx.createGain();
        o1.type = "sawtooth"; o2.type = "square"; sub.type = "sine";
        o1.frequency.setValueAtTime(freq, t0);
        o2.frequency.setValueAtTime(freq, t0);
        sub.frequency.setValueAtTime(freq * 0.5, t0);
        o1.detune.setValueAtTime(-detuneSpread * 0.7, t0);
        o2.detune.setValueAtTime(detuneSpread * 0.7, t0);
        g1.gain.setValueAtTime(0.42, t0); g2.gain.setValueAtTime(0.28, t0); gs.gain.setValueAtTime(0.42, t0);
        if (lfoGain && (lfoDest === 0 || lfoDest === 2)) { lfoGain.connect(o1.detune); lfoGain.connect(o2.detune); }
        o1.connect(g1); o2.connect(g2); sub.connect(gs);
        g1.connect(filter); g2.connect(filter); gs.connect(filter);
        o1.start(t0); o2.start(t0); sub.start(t0);
        o1.stop(stopAt); o2.stop(stopAt); sub.stop(stopAt);
        return;
      }

      // Default / FORMANT (4) / GRAIN (5) / PHASE (8): lush 3-voice shimmer detuned pad/lead
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
      const g1 = ctx.createGain(), g2 = ctx.createGain(), g3 = ctx.createGain();
      o1.type = engine === 5 ? "triangle" : "sawtooth";
      o2.type = "triangle";
      o3.type = "sine";
      o1.frequency.setValueAtTime(freq, t0);
      o2.frequency.setValueAtTime(freq, t0);
      o3.frequency.setValueAtTime(freq * (engine === 5 ? 2 : 1), t0);
      o1.detune.setValueAtTime(-detuneSpread, t0);
      o2.detune.setValueAtTime(detuneSpread, t0);
      g1.gain.setValueAtTime(0.42, t0); g2.gain.setValueAtTime(0.42, t0); g3.gain.setValueAtTime(0.22 + p2 * 0.2, t0);
      if (lfoGain && (lfoDest === 0 || lfoDest === 2)) { lfoGain.connect(o1.detune); lfoGain.connect(o2.detune); }
      o1.connect(g1); o2.connect(g2); o3.connect(g3);
      g1.connect(filter); g2.connect(filter); g3.connect(filter);
      o1.start(t0); o2.start(t0); o3.start(t0);
      o1.stop(stopAt); o2.stop(stopAt); o3.stop(stopAt);
    });
  }

  /* Synthesized Drum Kit Hits on Track 4 (k, s, h, o, p) */
  function scheduleDrumHit(graph, lane, velocity, params, time, kit = "lofi") {
    if (!velocity || params.mute) return;
    const ctx = graph.ctx;
    const t0 = time != null ? time : ctx.currentTime;
    const lvl = ((params.level ?? 96) / 127) * velocity;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(lvl * 0.55, t0);

    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.setValueAtTime(800 + Math.pow((params.flt ?? 88) / 127, 2) * 15000, t0);
    bus.connect(tone);
    routeTrackOut(graph, tone, { ...params, fx1: (params.fx1 || 0) * 0.25, fx2: (params.fx2 || 0) * 0.4 }, t0);

    if (lane === "k") {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine";
      const startF = kit === "house" ? 155 : kit === "trap" ? 135 : kit === "bossa" ? 115 : 140;
      const endF = kit === "trap" ? 38 : kit === "lofi" ? 48 : 44;
      const dur = kit === "trap" ? 0.38 : kit === "house" ? 0.24 : 0.28;
      osc.frequency.setValueAtTime(startF, t0);
      osc.frequency.exponentialRampToValueAtTime(endF, t0 + 0.065);
      g.gain.setValueAtTime(1.0, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(g); g.connect(bus);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
    } else if (lane === "s") {
      const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
      ns.buffer = graph.noiseBuf;
      nf.type = "bandpass";
      nf.frequency.setValueAtTime(kit === "lofi" ? 1600 : 2400, t0);
      nf.Q.setValueAtTime(0.9, t0);
      const dur = kit === "lofi" ? 0.14 : 0.19;
      ng.gain.setValueAtTime(0.75, t0);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      ns.connect(nf); nf.connect(ng); ng.connect(bus);
      ns.start(t0); ns.stop(t0 + dur + 0.02);

      const body = ctx.createOscillator(), bg = ctx.createGain();
      body.type = "triangle";
      body.frequency.setValueAtTime(kit === "trap" ? 210 : 185, t0);
      body.frequency.exponentialRampToValueAtTime(110, t0 + 0.07);
      bg.gain.setValueAtTime(0.45, t0);
      bg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      body.connect(bg); bg.connect(bus);
      body.start(t0); body.stop(t0 + 0.11);
    } else if (lane === "h" || lane === "o") {
      const ns = ctx.createBufferSource(), hf = ctx.createBiquadFilter(), hg = ctx.createGain();
      ns.buffer = graph.noiseBuf;
      hf.type = "highpass";
      hf.frequency.setValueAtTime(kit === "lofi" ? 5600 : 7400, t0);
      const dur = lane === "o" ? 0.24 : 0.055;
      hg.gain.setValueAtTime(lane === "o" ? 0.42 : 0.36, t0);
      hg.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      ns.connect(hf); hf.connect(hg); hg.connect(bus);
      ns.start(t0); ns.stop(t0 + dur + 0.02);
    } else if (lane === "p") {
      // Rimshot / Clave / Clap
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = kit === "bossa" ? "sine" : "triangle";
      osc.frequency.setValueAtTime(kit === "bossa" ? 1320 : 880, t0);
      osc.frequency.exponentialRampToValueAtTime(kit === "bossa" ? 1180 : 420, t0 + 0.045);
      g.gain.setValueAtTime(0.5, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
      osc.connect(g); g.connect(bus);
      osc.start(t0); osc.stop(t0 + 0.08);
    }
  }

  /* Crisp woodblock metronome click for REC count-in */
  function scheduleClick(graph, accent, time) {
    const ctx = graph.ctx;
    const t0 = time != null ? time : ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(accent ? 1280 : 880, t0);
    g.gain.setValueAtTime(accent ? 0.28 : 0.18, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);
    o.connect(g); g.connect(graph.dryBus);
    o.start(t0); o.stop(t0 + 0.055);
  }

  /* Encode an AudioBuffer into a standard 16-bit PCM stereo WAV Blob */
  function audioBufferToWavBlob(buffer) {
    const numCh = Math.min(2, buffer.numberOfChannels);
    const sr = buffer.sampleRate;
    const len = buffer.length;
    const dataBytes = len * numCh * 2;
    const ab = new ArrayBuffer(44 + dataBytes);
    const v = new DataView(ab);
    const ws = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    ws(0, "RIFF");
    v.setUint32(4, 36 + dataBytes, true);
    ws(8, "WAVE");
    ws(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, numCh, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * numCh * 2, true);
    v.setUint16(32, numCh * 2, true);
    v.setUint16(34, 16, true);
    ws(36, "data");
    v.setUint32(40, dataBytes, true);
    const ch0 = buffer.getChannelData(0);
    const ch1 = numCh > 1 ? buffer.getChannelData(1) : ch0;
    let off = 44;
    for (let i = 0; i < len; i++) {
      const s0 = Math.max(-1, Math.min(1, ch0[i]));
      v.setInt16(off, s0 < 0 ? s0 * 0x8000 : s0 * 0x7FFF, true);
      off += 2;
      if (numCh > 1) {
        const s1 = Math.max(-1, Math.min(1, ch1[i]));
        v.setInt16(off, s1 < 0 ? s1 * 0x8000 : s1 * 0x7FFF, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  /* Render N loops of the 4-track arrangement offline into a stereo WAV Blob */
  async function renderArrangementToWav(opts) {
    const {
      bpm, rate, loopLen, grooveId, swing, voiceMode, tracks,
      getBarData, getFeltBuffer, loops = 2,
    } = opts;
    const sr = 44100;
    const beatSec = (60 / bpm) * (rate === 0 ? 0.5 : rate === 2 ? 2 : 1);
    const stepSec = beatSec / 4; // 16th note
    const totalSteps = loopLen * 16 * loops;
    const totalSec = totalSteps * stepSec + 1.8; // + reverb tail
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error("OfflineAudioContext is not supported in this browser.");
    const offCtx = new OAC(2, Math.ceil(totalSec * sr), sr);
    const graph = createAudioGraph(offCtx, bpm);
    const grv = GROOVES[grooveId] || GROOVES.off;
    const swingFrac = Math.max(0, Math.min(0.65, (swing || 0) / 100)) * 0.5;
    const chordVoice = voiceMode === "fm1" ? "felt" : voiceMode;

    for (let loop = 0; loop < loops; loop++) {
      for (let b = 0; b < loopLen; b++) {
        const info = getBarData(b);
        for (let st = 0; st < 16; st++) {
          const globalStep = (loop * loopLen + b) * 16 + st;
          const swingOffset = (st & 1) ? stepSec * swingFrac : 0;
          const t0 = 0.02 + globalStep * stepSec + swingOffset;

          // Track 1: Chords on beat boundaries (st % 4 === 0)
          if ((st & 3) === 0 && info && info.notes.length) {
            const bt = st >> 2;
            if (!(info.isHold && bt === 0) && ((info.pat.hit >> bt) & 1)) {
              let durBeats = 1;
              for (let k = bt + 1; k < 4; k++) {
                if ((info.pat.tie >> k) & 1) durBeats++; else break;
              }
              scheduleNotesOnGraph(graph, info.notes, tracks[0], {
                time: t0,
                durationSec: beatSec * durBeats * 0.92,
                voiceMode: chordVoice,
                getFeltBuffer,
              });
            }
          }

          // Track 2: Bass (custom barNotes when edited, else auto-follows chord root/bass)
          if (!tracks[1].mute) {
            const customB = tracks[1].barNotes && tracks[1].barNotes[b];
            if (Array.isArray(customB)) {
              const ev = customB[st];
              if (ev && typeof ev.m === "number") {
                const dur = Math.max(1, Math.min(16 - st, ev.d || 2));
                scheduleNotesOnGraph(graph, [ev.m], tracks[1], {
                  time: t0,
                  durationSec: stepSec * dur * 0.92,
                  voiceMode: "synth",
                  velocity: 0.85,
                  allowStrum: false,
                });
              }
            } else if (info && info.notes.length && tracks[1].steps[st]) {
              const bVel = grv.bass[st] > 0 ? grv.bass[st] : 0.85;
              let bassMidi = info.notes[0];
              while (bassMidi > 48) bassMidi -= 12;
              while (bassMidi < 34) bassMidi += 12;
              scheduleNotesOnGraph(graph, [bassMidi], tracks[1], {
                time: t0,
                durationSec: stepSec * 1.85,
                voiceMode: "synth",
                velocity: bVel * 0.85,
                allowStrum: false,
              });
            }
          }

          // Track 3: Lead / Melody (custom barNotes when edited, else auto-arp chord tones)
          if (!tracks[2].mute) {
            const customL = tracks[2].barNotes && tracks[2].barNotes[b];
            if (Array.isArray(customL)) {
              const ev = customL[st];
              if (ev && typeof ev.m === "number") {
                const dur = Math.max(1, Math.min(16 - st, ev.d || 2));
                scheduleNotesOnGraph(graph, [ev.m], tracks[2], {
                  time: t0,
                  durationSec: stepSec * dur * 0.92,
                  voiceMode: "synth",
                  velocity: 0.72,
                  allowStrum: false,
                });
              }
            } else if (info && info.notes.length && tracks[2].steps[st]) {
              const aVel = grv.arp[st] > 0 ? grv.arp[st] : 0.65;
              const idx = (st + b) % info.notes.length;
              let leadMidi = info.notes[idx] + 12;
              if (leadMidi > 84) leadMidi -= 12;
              scheduleNotesOnGraph(graph, [leadMidi], tracks[2], {
                time: t0,
                durationSec: stepSec * 1.45,
                voiceMode: "synth",
                velocity: aVel * 0.58,
                allowStrum: false,
              });
            }
          }

          // Track 4: Drums (uses editable tracks[3].lanes when present, else groove preset)
          if (!tracks[3].mute) {
            const lanes = tracks[3].lanes;
            if (lanes) {
              if (lanes.k?.[st]) scheduleDrumHit(graph, "k", lanes.k[st], tracks[3], t0, grv.kit);
              if (lanes.s?.[st]) scheduleDrumHit(graph, "s", lanes.s[st], tracks[3], t0, grv.kit);
              if (lanes.h?.[st]) scheduleDrumHit(graph, "h", lanes.h[st], tracks[3], t0, grv.kit);
              if (lanes.o?.[st]) scheduleDrumHit(graph, "o", lanes.o[st], tracks[3], t0, grv.kit);
              if (lanes.p?.[st]) scheduleDrumHit(graph, "p", lanes.p[st], tracks[3], t0, grv.kit);
            } else if (grooveId !== "off" && tracks[3].steps[st]) {
              if (grv.k[st]) scheduleDrumHit(graph, "k", grv.k[st], tracks[3], t0, grv.kit);
              if (grv.s[st]) scheduleDrumHit(graph, "s", grv.s[st], tracks[3], t0, grv.kit);
              if (grv.h[st]) scheduleDrumHit(graph, "h", grv.h[st], tracks[3], t0, grv.kit);
              if (grv.o[st]) scheduleDrumHit(graph, "o", grv.o[st], tracks[3], t0, grv.kit);
              if (grv.p[st]) scheduleDrumHit(graph, "p", grv.p[st], tracks[3], t0, grv.kit);
            }
          }
        }
      }
    }

    const rendered = await offCtx.startRendering();
    return audioBufferToWavBlob(rendered);
  }

  const api = {
    GROOVES,
    createAudioGraph,
    scheduleNotesOnGraph,
    scheduleDrumHit,
    scheduleClick,
    audioBufferToWavBlob,
    renderArrangementToWav,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.StudioAudio = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

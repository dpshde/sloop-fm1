// SPDX-License-Identifier: GPL-3.0-only
// Browser-only firmware audio. Explicit start is required by autoplay policies.
export class LocalPreview {
  constructor(getState, onError, onLevel = () => {}, onTransport = () => {}) {
    this.getState = getState;
    this.onError = onError;
    this.onLevel = onLevel;
    this.onTransport = onTransport;
    this.onChord = () => {};                 /* (chord: { track, n, notes, label }) the last chord a track played */
    this.context = null;
    this.node = null;
    this.loading = null;
    this.volume = 0.5;
    this.limit = false;                      /* true: a limiter after the gain (volumes above 1) */
  }
  async start() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio || !window.AudioWorkletNode) throw new Error('AudioWorklet is not supported in this browser.');
      this.context = new Audio({ sampleRate: 44100, latencyHint: 'interactive' });
      if (this.context.sampleRate !== 44100) {
        await this.context.close(); this.context = null;
        throw new Error('SLOOP preview requires audio at 44.1 kHz.');
      }
    }
    // Resume immediately inside the click/key gesture, before the network awaits.
    await this.context.resume();
    if (!this.node && !this.loading) {
      this.loading = this.load().finally(() => { this.loading = null; });
    }
    if (this.loading) await this.loading;
    this.sync(true);
  }
  async load() {
    try {
      const v = new URL(import.meta.url).search;    /* a versioned import (?v=...) versions its engine too */
      const response = await fetch(new URL('./sloop-preview.wasm' + v, import.meta.url));
      if (!response.ok) throw new Error('Build the audio preview first: python3 tools/build_preview.py');
      const module = await WebAssembly.compile(await response.arrayBuffer());
      await this.context.audioWorklet.addModule(new URL('./preview-worklet.js' + v, import.meta.url));
      this.node = new AudioWorkletNode(this.context, 'sloop-preview', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { module },
      });
      this.node.port.onmessage = ({ data }) => {
        if (data.error) this.onError(new Error(data.error));
        else {
          if (data.peak != null) this.onLevel(data.peak);
          if (data.transport) this.onTransport(data.transport);
          if (data.chord) this.onChord(data.chord);
        }
      };
      this.node.onprocessorerror = () => this.onError(new Error('The audio engine stopped. Disable audio and try again.'));
      this.gain = this.context.createGain();
      this.gain.gain.value = this.volume;
      if (this.limit) {                             /* (the simulator) gain above 1 without clipping */
        const lim = this.context.createDynamicsCompressor();
        lim.threshold.value = -6; lim.knee.value = 6; lim.ratio.value = 20;
        lim.attack.value = 0.002; lim.release.value = 0.15;
        this.node.connect(this.gain).connect(lim).connect(this.context.destination);
      } else this.node.connect(this.gain).connect(this.context.destination);
    } catch (error) {
      await this.context.close(); this.context = null; this.node = null;
      throw error;
    }
  }
  sync(includeSamples = false) {
    const state = this.getState(includeSamples);
    if (this.node && state) this.node.port.postMessage({ type: 'state', state });   /* null: the engine keeps its defaults (the simulator) */
  }
  play(on) { this.node?.port.postMessage({ type: 'play', on }); }
  note(track, note, on) { this.node?.port.postMessage({ type: 'note', track, note, on }); }
  param(track, id, value) { this.node?.port.postMessage({ type: 'param', track, id, value }); }
  hit(kit, lane, velocity) { this.node?.port.postMessage({ type: 'hit', kit, lane, velocity }); }
  panic() { this.node?.port.postMessage({ type: 'panic' }); }
  setVolume(value) {
    this.volume = value;
    if (this.gain) this.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.01);
  }
  async close() {
    this.panic();
    if (this.loading) await this.loading.catch(() => {});
    this.node?.disconnect();
    if (this.context) await this.context.close();
    this.node = this.context = null;
  }
}

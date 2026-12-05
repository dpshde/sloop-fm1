// SPDX-License-Identifier: GPL-3.0-only
// The browser FM-1 (build/emu/sloop-emu.wasm) against its native build (tests/emu_native.c): the same script
// (tests/emu_script.txt) must give the same screen and the same audio, hash for hash.
//   node tests/emu_test.mjs build/emu/sloop-emu.wasm <native output>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [wasmPath, nativePath] = process.argv.slice(2);
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const ex = instance.exports;
ex._initialize?.();
ex.web_master(700);
ex.web_boot();
const mem = () => ex.memory.buffer;
let ah = 2166136261;
const fnv = (h, v) => Math.imul((h ^ v) >>> 0, 16777619) >>> 0;
function run(ms) {
  for (let n = ms * 44; n > 0;) {
    const k = Math.min(128, n);
    ex.web_render(k);
    const l = new Float32Array(mem(), ex.web_out_l(), k), r = new Float32Array(mem(), ex.web_out_r(), k);
    for (let i = 0; i < k; i++) {
      ah = fnv(ah, Math.trunc(l[i] * 8388608) | 0);
      ah = fnv(ah, Math.trunc(r[i] * 8388608) | 0);
    }
    n -= k;
  }
}
function fbHash() {
  const fb = new Uint16Array(mem(), ex.web_screen(), 240 * 240);
  let h = 2166136261;
  for (let i = 0; i < fb.length; i++) h = fnv(h, fb[i]);
  return h;
}
const hex = (v) => v.toString(16).padStart(8, '0');
const out = [];
for (const raw of readFileSync(new URL('./emu_script.txt', import.meta.url), 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line[0] === '#') continue;
  const [cmd, ...a] = line.split(/\s+/);
  if (cmd === 'ms') run(+a[0]);
  else if (cmd === 'btn') ex.web_buttons(+a[0]);
  else if (cmd === 'keys') ex.web_keys(+a[0]);
  else if (cmd === 'enc') ex.web_enc(+a[0], +a[1]);
  else if (cmd === 'midi') ex.web_midi(+a[0], +a[1], +a[2]);
  else if (cmd === 'snap') out.push(`${a[0]} ${hex(fbHash())} ${hex(ah)}`);
}
const native = readFileSync(nativePath, 'utf8').trim().split('\n');
assert.equal(out.length, native.length, 'as many snapshots');
out.forEach((l, i) => {
  assert.equal(l, native[i], `snapshot ${i}: browser FM-1 (left) vs native (right)`);
  console.log(`emu: ${l.split(' ')[0].padEnd(13)} screen + audio identical (wasm = native)`);
});
const sounded = native.some((l, i) => i > 0 && l.split(' ')[2] !== native[i - 1].split(' ')[2]);
assert(sounded, 'the script made sound');
console.log('browser FM-1 tests passed');

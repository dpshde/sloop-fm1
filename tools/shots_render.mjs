// SPDX-License-Identifier: GPL-3.0-only
// Drive sloop-emu.wasm (firmware/host/emu.c) with an emu_script-style list of
// panel steps and write one upscaled PNG of the 240×240 RGB565 LCD.
// Usage: bun tools/shots_render.mjs --wasm PATH --script PATH --png PATH [--scale N]
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i < 0 || i + 1 >= process.argv.length) return fallback;
  return process.argv[i + 1];
}

const wasmPath = arg('--wasm');
const scriptPath = arg('--script');
const pngPath = arg('--png');
const scale = Math.max(1, Math.min(8, +(arg('--scale', '4') || 4)));
if (!wasmPath || !scriptPath || !pngPath) {
  console.error('usage: bun tools/shots_render.mjs --wasm PATH --script PATH --png PATH [--scale N]');
  process.exit(2);
}

const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const ex = instance.exports;
ex._initialize?.();
ex.web_master(700);
ex.web_boot();
const mem = () => ex.memory.buffer;

function run(ms) {
  for (let n = ms * 44; n > 0; ) {
    const k = Math.min(128, n);
    ex.web_render(k);
    n -= k;
  }
}

function framebuffer() {
  return new Uint16Array(mem(), ex.web_screen(), 240 * 240);
}

function toRGBA(fb, s) {
  const w = 240 * s, h = 240 * s;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 240; x++) {
      const v = fb[y * 240 + x];
      const p = ((v >> 8) | (v << 8)) & 0xffff; // panel byte order → RGB565 (web/emu/index.html)
      const r = Math.round(((p >> 11) & 31) * 255 / 31);
      const g = Math.round(((p >> 5) & 63) * 255 / 63);
      const b = Math.round((p & 31) * 255 / 31);
      for (let dy = 0; dy < s; dy++) {
        for (let dx = 0; dx < s; dx++) {
          const i = ((y * s + dy) * w + (x * s + dx)) * 4;
          out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255;
        }
      }
    }
  }
  return { data: out, w, h };
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const crc = crc32(Buffer.concat([t, data]));
  return Buffer.concat([u32(data.length), t, data, u32(crc)]);
}

function writePNG(path, rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, png);
}

for (const raw of readFileSync(scriptPath, 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line[0] === '#') continue;
  const [cmd, ...a] = line.split(/\s+/);
  if (cmd === 'ms') run(+a[0]);
  else if (cmd === 'btn') ex.web_buttons(+a[0]);
  else if (cmd === 'keys') ex.web_keys(+a[0]);
  else if (cmd === 'enc') ex.web_enc(+a[0], +a[1]);
  else if (cmd === 'midi') ex.web_midi(+a[0], +a[1], +a[2]);
  else if (cmd === 'snap') { /* one PNG at the end */ }
  else throw new Error(`unknown step: ${line}`);
}

const { data, w, h } = toRGBA(framebuffer(), scale);
writePNG(pngPath, data, w, h);
console.log(`shot ${pngPath} (${w}×${h}, ×${scale})`);

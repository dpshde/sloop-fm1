// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Dylan Shade
/* web/canon_gap.js against a simulated FM-1 (firmware/src/canon_gap.c's four commands on a 1 MiB flash), and the
   installer step tools/canon_installer.py adds: the gap lands at 0x93000 exactly, nothing else is written, a firmware
   without the commands or a gap for another build is refused, a gap already there is not written again. */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { canonGapWrite, cgapPack7, cgapFind } from "../web/canon_gap.js";

let failed = 0;
const ok = (c, what) => { console.log(`${what.padEnd(70)} ${c ? "ok" : "FAIL"}`); if (!c) failed++; };
const crc32 = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
const unpack7 = (a) => { const o = []; for (let i = 0; i < a.length;) { const top = a[i++]; for (let j = 0; j < 7 && i < a.length; j++) o.push(a[i++] | ((top >> j) & 1) << 7); } return o; };

function makeGap(n, seed = 7) {
  const g = new Uint8Array(64 + n).fill(0xFF), v = new DataView(g.buffer);
  for (let i = 0; i < n; i++) g[64 + i] = (i * seed + 3) & 0xFF;
  g.set([0x43, 0x4E, 0x47, 0x50], 0);
  v.setUint16(4, 1, true); v.setUint16(6, 64, true); v.setUint32(8, 0x0208F040, true);
  v.setUint32(12, n, true); v.setUint32(16, crc32(g.subarray(64)), true);
  return g;
}
/* the FM-1: canon_gap.c on a flash; `want` = the length / CRC the firmware was patched with */
function device({ want, canon = true, name = "SLOOP FM-1", state }) {
  const nor = new Uint8Array(0x100000).fill(0xEE), st = { live: 0, open: 0, state: 0, writes: [], erases: [] };
  const input = { name, state, onmidimessage: null, opened: 0, async open() { await new Promise((r) => setTimeout(r, 5)); this.opened = 1; } };
  const verify = () => {
    const g = nor.subarray(0x93000), v = new DataView(g.buffer, g.byteOffset);
    if (v.getUint32(0, true) !== 0x50474E43) return 3;
    if (v.getUint32(12, true) !== want.len) return 4;
    if (v.getUint32(16, true) !== want.crc || crc32(g.subarray(64, 64 + want.len)) !== want.crc) return 5;
    return 1;
  };
  const answer = (cmd, p) => setTimeout(() => input.onmidimessage && input.onmidimessage({ data: Uint8Array.from([0xF0, 0x7D, 0x46, 0x4C, cmd, ...p, 0xF7]) }), 1);
  const output = { name, state, opened: 0, async open() { await new Promise((r) => setTimeout(r, 5)); this.opened = 1; }, send(d) {
    const cmd = d[4], a = d.slice(5, -1);
    if (!this.opened || !input.opened) return;           /* (WebMIDI: a port not yet open drops the frame) */
    if (!canon || cmd < 96 || cmd > 99) return;          /* (upstream SLOOP: no answer) */
    if (cmd === 96) { const c = want.crc; answer(96, [st.state, st.live, want.len & 127, (want.len >> 7) & 127, (want.len >> 14) & 127,
      c & 127, (c >>> 7) & 127, (c >>> 14) & 127, (c >>> 21) & 127, (c >>> 28) & 127]); }
    if (cmd === 97) { st.live = 0; st.state = 7; for (let o = 0x93000; o < 0x97000; o += 0x1000) { nor.fill(0xFF, o, o + 0x1000); st.erases.push(o); } st.open = 1; answer(97, [0]); }
    if (cmd === 98) {
      const off = a[0] | a[1] << 7 | a[2] << 14, b = unpack7(a.slice(3));
      let rc = 0;
      if (off & 0xFF || !b.length || off >= 0x4000 || b.length > 0x4000 - off) rc = 1; else if (!st.open) rc = 4;
      else { for (let i = 0; i < b.length; i++) nor[0x93000 + off + i] &= b[i]; st.writes.push([0x93000 + off, b.length]); }
      answer(98, [off & 127, (off >> 7) & 127, (off >> 14) & 127, rc]);
    }
    if (cmd === 99) { st.open = 0; st.state = verify(); answer(99, [st.state, st.live]); }   /* (checks, never opens: power-on does) */
  } };
  return { midi: { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]) }, nor, st };
}

const gap = makeGap(16224);
const want = { len: 16224, crc: new DataView(gap.buffer).getUint32(16, true) };

{
  const d = device({ want }), steps = [];
  const r = await canonGapWrite(d.midi, gap, (k) => steps.push(k), { timeout: 200 });
  ok(r.written && d.st.live === 0 && d.st.state === 1, "the gap written and checked, opened only at the next power-on");
  ok(d.nor.subarray(0x93000, 0x93000 + gap.length).every((x, i) => x === gap[i]), "flash 0x93000.. holds canon_gap.bin");
  ok(d.st.writes.every(([o, n]) => o >= 0x93000 && o + n <= 0x97000) && d.st.erases.length === 4, "only 0x93000..0x96FFF erased / written");
  ok(d.nor[0x92FFF] === 0xEE && d.nor[0x97000] === 0xEE, "the app slot and the projects untouched");
  ok(steps[0] === "gapcheck" && steps.includes("gaperase") && steps.at(-1) === "gapdone", "steps: check, erase, write, done");
  const again = await canonGapWrite(d.midi, gap, () => {}, { timeout: 200 });
  ok(!again.written && d.st.erases.length === 4, "already there: not written again");
}
{
  const d = device({ want, canon: false });
  let e = null; try { await canonGapWrite(d.midi, gap, () => {}, { timeout: 50, wait: 120, poll: 20 }); } catch (x) { e = x; }
  ok(e && e.code === "noreply" && !d.st.erases.length, "upstream SLOOP on the FM-1 (no answer): refused, nothing written");
}
{
  const d = device({ want: { len: want.len, crc: want.crc ^ 1 } });
  let e = null; try { await canonGapWrite(d.midi, gap, () => {}, { timeout: 200 }); } catch (x) { e = x; }
  ok(e && e.code === "mismatch" && !d.st.erases.length, "a gap for another build: refused before erasing");
}
{
  const d = device({ want, name: "ota-FM-1_900" });
  let e = null; try { await canonGapWrite(d.midi, gap, () => {}, { timeout: 50, wait: 120, poll: 20 }); } catch (x) { e = x; }
  ok(e && e.code === "noport", "the update loader's port is never used");
}
{ /* found by handshake (INFO, cmd 96), not by name: a renamed port, a silent other synth, a disconnected port */
  const d = device({ want, name: "USB MIDI Device" });
  const other = { name: "Other Synth", onmidimessage: null, sent: 0, send() { this.sent++; } };
  const gone = { name: "SLOOP FM-1", state: "disconnected", onmidimessage: null, sent: 0, send() { this.sent++; } };
  const midi = { inputs: new Map([["x", other], ["g", gone], ["i", d.midi.inputs.get("i")]]),
                 outputs: new Map([["x", other], ["g", gone], ["o", d.midi.outputs.get("o")]]) };
  const r = await canonGapWrite(midi, gap, () => {}, { timeout: 200, probe: 40, wait: 2000, poll: 20 });
  ok(r.written && d.st.state === 1, "a renamed FM-1 port: found by handshake, the gap written");
  ok(gone.sent === 0, "a disconnected port: never asked");
  ok(d.midi.inputs.get("i").opened && d.midi.outputs.get("o").opened, "the ports opened (awaited) before the handshake");
  ok(other.onmidimessage === null && d.midi.inputs.get("i").onmidimessage === null, "every port's handler put back");
}
{ /* the FM-1 back only after a while (the restart after an update): polled until it answers */
  const d = device({ want });
  const midi = { inputs: new Map(), outputs: new Map() };
  setTimeout(() => { midi.inputs.set("i", d.midi.inputs.get("i")); midi.outputs.set("o", d.midi.outputs.get("o")); }, 150);
  const t0 = Date.now();
  const f = await cgapFind(midi, { probe: 40, wait: 3000, poll: 20 });
  ok(f.info[0] === 0 && Date.now() - t0 >= 140, "a port that appears late (the reboot): waited for, then found");
}
{ /* nothing answers in time: noport, after the wait */
  const midi = { inputs: new Map(), outputs: new Map() };
  const t0 = Date.now();
  let e = null; try { await cgapFind(midi, { probe: 20, wait: 100, poll: 20 }); } catch (x) { e = x; }
  ok(e && e.code === "noport" && Date.now() - t0 >= 90, "no FM-1 within the wait: noport");
}
ok(JSON.stringify(unpack7(cgapPack7(Uint8Array.from([0, 127, 128, 255, 1, 2, 3, 200, 9])))) === JSON.stringify([0, 127, 128, 255, 1, 2, 3, 200, 9]), "pack7 round trip");

{ /* the installer page with the step (tools/canon_installer.py on the upstream page) parses and keeps the update */
  const page = execFileSync("python3", ["-c", `
import sys; sys.path.insert(0, "tools")
import canon_installer as C
print(C.inject(open("docs/webapp/installer/index.html").read(), bytes(range(256)) * 4), end="")`], { encoding: "utf8" });
  const js = page.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  let parsed = true; try { new Function(js.replace(/^\s*import .*$/gm, "")); } catch (e) { parsed = String(e); }
  ok(parsed === true, "installer page + the Canon gap step: its script parses");
  ok(/await up\.install\(image, meta\.product, step\);\n\s*await canonGap\(midi\);/.test(page) && /"gap": "\.\/canon_gap\.bin"/.test(page),
    "installer: the gap step runs after Install, meta names canon_gap.bin");
  ok(page.includes("0xE0000000") && page.includes("0xF0000000"), "installer: the update protocol itself unchanged");
  ok(/if \(resumed\) await canonGap\(midi\);/.test(page) && /\{ wait: 60000 \}/.test(page) && !/setTimeout\(res, 1500\)/.test(page),
    "installer: a resumed install runs the gap step too, which waits (polls) for the FM-1 to come back");
}
console.log(failed ? `canon gap web: ${failed} FAILED` : "canon gap web: all ok");
process.exit(failed ? 1 : 0);

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Dylan Shade
/* The Canon gap upload (CANON-GAP.md; firmware/src/canon_gap.c). The Canon build of SLOOP keeps upstream's app slot
   (its sample sets, its logo) and links the fork's own code at flash 0x93000..0x96FFF, past the app slot, where the
   updater never writes. After the update the installer sends build/canon_gap.bin there with four editor commands
   (web/EDITOR_PROTOCOL.md, "Canon gap"); until it is there and matches the firmware, the FM-1 runs as upstream SLOOP.
     96 INFO  -> state, live, length (3 x 7 bit), CRC (5 x 7 bit) the firmware wants
     97 BEGIN -> rc            erase the gap
     98 WRITE off(3 x 7 bit), pack7 data (<= 256 B) -> off, rc
     99 END   -> state, live   check it */
const CGAP_HDR = [0x7D, 0x46, 0x4C];
export const CGAP = { INFO: 96, BEGIN: 97, WRITE: 98, END: 99 };
export const CGAP_STATE = ["not checked", "ok", "no flash", "no gap", "wrong length", "wrong CRC", "unpatched build", "open",
  "unsafe (tried, never confirmed)"];
export const CGAP_PORT = /fm-1|felucca|sloop/i;

export function cgapPack7(b) {                        /* groups of up to 7 bytes, each after a byte of their top bits */
  const out = [];
  for (let i = 0; i < b.length; i += 7) {
    const g = b.subarray(i, i + 7);
    let top = 0;
    g.forEach((x, j) => { top |= (x >> 7) << j; });
    out.push(top, ...Array.from(g, (x) => x & 0x7F));
  }
  return out;
}
const cgapU32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
const cgapFail = (code, msg) => Object.assign(new Error(msg), { code });

/* a request / reply channel on one input / output pair (the editor's frames: F0 7D 46 4C cmd ... F7) */
function cgapLink(input, output, ms) {
  let waiter = null;
  const prev = input.onmidimessage;
  input.onmidimessage = (e) => {
    const d = e.data;
    if (waiter && d[0] === 0xF0 && d[1] === CGAP_HDR[0] && d[2] === CGAP_HDR[1] && d[3] === CGAP_HDR[2] && d[4] === waiter.cmd) {
      const w = waiter;
      waiter = null;
      clearTimeout(w.t);
      w.res(Array.from(d.slice(5, d.length - 1)));
    }
  };
  const rq = (cmd, args = [], wait = ms) => new Promise((res, rej) => {
    waiter = { cmd, res, t: setTimeout(() => { waiter = null; rej(cgapFail("noreply", `no reply to command ${cmd}`)); }, wait) };
    output.send([0xF0, ...CGAP_HDR, cmd, ...args, 0xF7]);
  });
  rq.close = () => {
    if (waiter) clearTimeout(waiter.t);
    waiter = null;
    input.onmidimessage = prev;
  };
  return rq;
}

/* the FM-1 by handshake: every connected input / output pair (never the update loader's "ota-" port) is asked INFO
   (cmd 96); the first to answer is the FM-1. Pairs whose names match (opt.port, CGAP_PORT) are asked first (the fast
   path); a renamed port (another OS, a hub) is still found. Polled until opt.wait ms: after an update the FM-1
   restarts, its port comes back (or comes back renamed) a few seconds later. */
const cgapUsable = (p) => p && (p.state === undefined || p.state === "connected") && !/ota-/i.test(p.name || "");
export async function cgapFind(midi, opt = {}) {
  const re = opt.port || CGAP_PORT, probe = opt.probe ?? Math.min(opt.timeout ?? 1000, 1000);
  const end = Date.now() + (opt.wait ?? 30000), poll = opt.poll ?? 500;
  let named = false;
  for (;;) {
    const ins = [...midi.inputs.values()].filter(cgapUsable), outs = [...midi.outputs.values()].filter(cgapUsable);
    const pairs = [];
    for (const i of ins) for (const o of outs) {
      const n = re.test(i.name || "") && re.test(o.name || "");
      named ||= n;
      pairs.push({ i, o, rank: (n ? 2 : 0) + ((i.name || "") === (o.name || "") ? 1 : 0) });
    }
    pairs.sort((a, b) => b.rank - a.rank);
    for (const { i, o } of pairs.slice(0, opt.maxPairs ?? 16)) {
      try {
        if (i.open) await i.open();
        if (o.open) await o.open();
      } catch { continue; }
      const rq = cgapLink(i, o, probe);
      try {
        const info = await rq(CGAP.INFO, [], probe);
        rq.close();
        return { input: i, output: o, info };
      } catch { rq.close(); }
    }
    if (Date.now() >= end) {
      throw named ? cgapFail("noreply", "the FM-1 does not run the Canon build")
                  : cgapFail("noport", "no FM-1 MIDI port (none answered the Canon gap's INFO)");
    }
    await new Promise((r) => setTimeout(r, poll));
  }
}

/* gap: canon_gap.bin (64-byte header + code). onStep(k, a): "gapcheck", "gapok" (already there), "gaperase",
   "gapwrite" (a: 0..1), "gapdone". Throws (e.code): noport, noreply (not the Canon build), mismatch (the gap is for
   another build), erase, write, check. opt: port (name regex, the fast path), timeout (ms per command), wait (ms to
   look for the FM-1, cgapFind), probe, poll, force. */
export async function canonGapWrite(midi, gap, onStep = () => {}, opt = {}) {
  const ms = opt.timeout ?? 3000;
  if (gap.length < 64 || cgapU32(gap, 0) !== 0x50474E43 || gap.length !== 64 + cgapU32(gap, 12)) throw cgapFail("badgap", "canon_gap.bin is damaged");
  onStep("gapcheck");
  const { input, output, info } = await cgapFind(midi, opt);
  const rq = cgapLink(input, output, ms);
  try {
    const len = info[2] | info[3] << 7 | info[4] << 14;
    const crc = (info[5] | info[6] << 7 | info[7] << 14 | info[8] << 21 | (info[9] & 15) * 2 ** 28) >>> 0;
    if (len !== cgapU32(gap, 12) || crc !== cgapU32(gap, 16)) throw cgapFail("mismatch", "this canon_gap.bin is not for the firmware on the FM-1");
    if (info[0] === 1 && !opt.force) { onStep("gapok"); return { written: false }; }   /* (checked: live, or at the next power-on) */
    onStep("gaperase");
    let r = await rq(CGAP.BEGIN, [], 8000);
    if (r[0]) throw cgapFail("erase", `erase failed (${r[0]})`);
    for (let off = 0; off < gap.length; off += 256) {
      r = await rq(CGAP.WRITE, [off & 0x7F, (off >> 7) & 0x7F, (off >> 14) & 0x7F, ...cgapPack7(gap.subarray(off, off + 256))]);
      if (r[3]) throw cgapFail("write", `write at ${off} failed (${r[3]})`);
      onStep("gapwrite", Math.min(1, (off + 256) / gap.length));
    }
    r = await rq(CGAP.END);
    if (r[0] !== 1) throw cgapFail("check", `the gap did not check: ${CGAP_STATE[r[0]] || r[0]}`);   /* (END never opens it: power-on does) */
    onStep("gapdone");
    return { written: true };
  } finally {
    rq.close();
  }
}

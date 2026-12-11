/* SPDX-License-Identifier: GPL-3.0-only
 * Canon SLOOP Book: Command Bar search (BM25 + prefix + Damerau-Levenshtein fuzzy +
 * hardware/musical synonyms), Contents Drawer, Back/Forward history, and Rail Scroll-Spy. */
(() => {
  "use strict";

  const SYN = {
    k1: ["knob", "1", "knob1"], k2: ["knob", "2", "knob2"],
    k3: ["knob", "3", "knob3"], k4: ["knob", "4", "knob4"],
    knob1: ["k1", "knob", "1"], knob2: ["k2", "knob", "2"],
    knob3: ["k3", "knob", "3"], knob4: ["k4", "knob", "4"],
    hold: ["tie", "sustain", "legato", "extend", "across", "barline"],
    tie: ["hold", "sustain", "legato", "notes"],
    sustain: ["hold", "tie", "whole", "adsr"],
    rest: ["empty", "clear", "silence", "mute", "blank", "delete"],
    empty: ["rest", "clear", "blank"],
    clear: ["rest", "empty", "erase", "delete", "reset"],
    bpm: ["tempo", "speed", "clock", "global"],
    tempo: ["bpm", "speed", "tap", "global"],
    arp: ["arpeggiator", "arpeggio", "roll"],
    arpeggiator: ["arp", "arpeggio"],
    fx: ["effects", "punch", "filter", "delay", "reverb", "chorus", "insert", "slicer"],
    punch: ["fx", "effects", "freeze", "fade", "throw"],
    rec: ["record", "recording", "capture", "replace", "overdub"],
    record: ["rec", "capture", "replace"],
    seq: ["sequencer", "timing", "rhythm", "pattern", "steps", "notes", "beats", "loop", "rate"],
    rhythm: ["seq", "pattern", "beats", "groove", "whole", "half", "stab"],
    timing: ["seq", "rhythm", "rate", "loop", "nudge", "swing", "division"],
    edit: ["sculptor", "sculpt", "sound", "engine", "voice", "root", "qual", "ext", "inv"],
    sculptor: ["edit", "chord", "root", "qual", "ext", "inv"],
    qual: ["quality", "major", "minor", "dim", "aug", "sus4", "maj7", "m7", "dominant"],
    quality: ["qual", "major", "minor", "dim", "aug", "sus4"],
    ext: ["extension", "tension", "color", "9", "11", "13", "b9", "add9"],
    extension: ["ext", "tension", "9", "11", "13"],
    inv: ["inversion", "slash", "bass", "voicing", "1st", "2nd", "3rd"],
    inversion: ["inv", "slash", "bass", "voicing"],
    sel: ["scale", "key", "suggest", "chord", "quantize", "transpose"],
    scale: ["sel", "key", "mode", "major", "minor", "dorian", "lydian", "phrygian", "blues"],
    suggest: ["deck", "safe", "color", "bold", "recommend", "model", "ai"],
    browse: ["all", "in-key", "chords"],
    vary: ["variations", "relative", "color", "tensions"],
    variations: ["vary", "relative"],
    dim: ["diminished", "m7b5", "half-diminished"],
    maj7: ["major7", "delta", "d7"],
    vol: ["level", "volume", "mix", "mixer", "gain"],
    volume: ["level", "mix", "mixer"],
    mix: ["mixer", "glo", "level", "mute", "solo", "pan"],
    drums: ["drum", "kit", "perc", "ratchet", "grid", "track4"],
    midi: ["cc", "learn", "clock", "channel", "usb", "sync", "remote"],
    save: ["section", "project", "preset", "user", "load", "erase", "song"],
    undo: ["redo", "revert"],
    algo: ["algorithm", "track", "switch"],
    ratchet: ["repeat", "roll", "stutter", "subdivide"],
    nudge: ["micro", "microtiming", "shift", "offset"],
    duck: ["sidechain", "pump", "master"],
    dust: ["lofi", "grit", "vinyl", "texture"],
    lfo: ["mod", "modulation", "vibrato", "tremolo", "wobble"],
    env: ["envelope", "adsr", "attack", "decay", "sustain", "release"],
  };

  function norm(s) {
    return (s || "")
      .toLowerCase()
      .replace(/♭/g, "b")
      .replace(/♯/g, "#")
      .replace(/Δ/g, "maj")
      .replace(/ø/g, "m7b5")
      .replace(/°/g, "dim")
      .replace(/×/g, "x")
      .replace(/[—–]/g, " ");
  }

  function tokenize(s) {
    const out = [];
    const n = norm(s);
    const re = /[a-z0-9#/+]+|==/g;
    let m;
    while ((m = re.exec(n))) {
      const tok = m[0];
      if (tok.length > 0) out.push(tok);
      if (tok.includes("/") || tok.includes("+")) {
        for (const p of tok.split(/[\/+]/)) if (p) out.push(p);
      }
      const km = /^k([1-4])$/.exec(tok);
      if (km) { out.push("knob"); out.push(km[1]); }
    }
    return out;
  }

  function damerau(a, b, maxD) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > maxD) return maxD + 1;
    const prev2 = new Int16Array(lb + 1);
    const prev1 = new Int16Array(lb + 1);
    const curr = new Int16Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev1[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = i;
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(prev1[j] + 1, curr[j - 1] + 1, prev1[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          v = Math.min(v, prev2[j - 2] + 1);
        }
        curr[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > maxD) return maxD + 1;
      for (let j = 0; j <= lb; j++) { prev2[j] = prev1[j]; prev1[j] = curr[j]; }
    }
    return prev1[lb];
  }

  const docs = [];
  const postings = new Map();
  const vocab = [];
  const fieldWeights = { title: 4.5, ctrl: 3.8, tags: 2.6, body: 1.0 };

  function addField(text, weight, tc) {
    for (const tok of tokenize(text)) {
      const prev = tc.get(tok);
      if (!prev) tc.set(tok, { tf: 1, w: weight });
      else { prev.tf += 1; if (weight > prev.w) prev.w = weight; }
    }
  }

  let avgdl = 1;
  function buildIndex() {
    document.querySelectorAll("[data-search]").forEach((el, idx) => {
      const title = el.getAttribute("data-title") || (el.querySelector("h2,h3,strong")?.textContent || "").trim();
      const ctrl = el.getAttribute("data-ctrl") || "";
      const cat = el.getAttribute("data-cat") || "general";
      const tags = el.getAttribute("data-tags") || "";
      const body = (el.getAttribute("data-body") || el.textContent || "").replace(/\s+/g, " ").trim();
      const id = el.id || `doc-${idx}`;
      if (!el.id) el.id = id;

      const tc = new Map();
      addField(title, fieldWeights.title, tc);
      addField(ctrl, fieldWeights.ctrl, tc);
      addField(tags, fieldWeights.tags, tc);
      addField(body, fieldWeights.body, tc);

      let dl = 0;
      for (const [term, info] of tc) {
        dl += info.tf;
        let list = postings.get(term);
        if (!list) { list = []; postings.set(term, list); vocab.push(term); }
        list.push({ id: idx, tf: info.tf, w: info.w });
      }
      docs.push({ id: idx, elId: id, el, title, ctrl, cat, body, dl });
    });
    let sum = 0;
    for (const d of docs) sum += d.dl;
    avgdl = docs.length ? sum / docs.length : 1;
  }

  function search(query, catFilter) {
    const rawTokens = tokenize(query);
    if (!rawTokens.length && (!catFilter || catFilter === "all")) return { results: [], terms: [] };

    const N = docs.length || 1;
    const k1 = 1.2, b = 0.75;
    const scores = new Float64Array(docs.length);
    const matchedTerms = new Set();

    if (!rawTokens.length) {
      return { results: docs.filter((d) => d.cat === catFilter).slice(0, 40).map((d) => ({ doc: d, score: 1 })), terms: [] };
    }

    for (const qtok of rawTokens) {
      const candidates = new Map();
      if (postings.has(qtok)) candidates.set(qtok, 1.0);
      const syns = SYN[qtok];
      if (syns) {
        for (const s of syns) {
          if (postings.has(s) && (candidates.get(s) || 0) < 0.78) candidates.set(s, 0.78);
        }
      }
      if (qtok.length >= 2) {
        const maxD = qtok.length >= 6 ? 2 : qtok.length >= 4 ? 1 : 0;
        for (const v of vocab) {
          if (v === qtok) continue;
          if (v.startsWith(qtok)) {
            const q = 0.85 * (qtok.length / v.length) + 0.12;
            if ((candidates.get(v) || 0) < q) candidates.set(v, q);
          } else if (maxD > 0 && Math.abs(v.length - qtok.length) <= maxD && v[0] === qtok[0]) {
            const dist = damerau(qtok, v, maxD);
            if (dist <= maxD) {
              const q = dist === 1 ? 0.65 : 0.45;
              if ((candidates.get(v) || 0) < q) candidates.set(v, q);
            }
          }
        }
      }
      const docBest = new Map();
      for (const [term, mult] of candidates) {
        const list = postings.get(term);
        if (!list) continue;
        matchedTerms.add(term);
        const df = list.length;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        for (const p of list) {
          const d = docs[p.id];
          if (catFilter && catFilter !== "all" && d.cat !== catFilter) continue;
          const bm25 = idf * ((p.tf * (k1 + 1)) / (p.tf + k1 * (1 - b + b * (d.dl / avgdl))));
          const sc = bm25 * p.w * mult;
          if (sc > (docBest.get(p.id) || 0)) docBest.set(p.id, sc);
        }
      }
      for (const [docId, sc] of docBest) scores[docId] += sc;
    }

    const qNorm = norm(query).trim();
    const results = [];
    for (let i = 0; i < docs.length; i++) {
      let sc = scores[i];
      if (sc <= 0) continue;
      const d = docs[i];
      if (qNorm.length >= 2) {
        if (norm(d.title).includes(qNorm)) sc *= 1.45;
        else if (norm(d.ctrl).includes(qNorm)) sc *= 1.35;
        else if (norm(d.body).includes(qNorm)) sc *= 1.15;
      }
      results.push({ doc: d, score: sc });
    }
    results.sort((a, b) => b.score - a.score);
    return { results: results.slice(0, 24), terms: Array.from(matchedTerms) };
  }

  function escHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function highlight(text, terms) {
    const safe = escHtml(text);
    if (!terms || !terms.length) return safe;
    const sorted = [...new Set(terms.filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length).slice(0, 12);
    if (!sorted.length) return safe;
    const pat = sorted.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    return safe.replace(new RegExp(`(${pat})`, "gi"), "<mark>$1</mark>");
  }

  function snippet(body, terms) {
    const clean = body.trim();
    if (clean.length <= 150) return clean;
    const low = norm(clean);
    let pos = -1;
    for (const t of terms || []) {
      const i = low.indexOf(t);
      if (i >= 0 && (pos < 0 || i < pos)) pos = i;
    }
    if (pos < 36) return clean.slice(0, 146) + "…";
    const start = Math.max(0, pos - 40);
    return (start > 0 ? "…" : "") + clean.slice(start, start + 146) + (start + 146 < clean.length ? "…" : "");
  }

  function init() {
    buildIndex();

    const cmd = document.getElementById("command");
    const cmdScrim = document.getElementById("cmd-scrim");
    const cmdClose = document.getElementById("cmd-close");
    const input = document.getElementById("q");
    const list = document.getElementById("q-results");
    const meta = document.getElementById("q-meta");
    const chips = document.querySelectorAll(".cmd-tab[data-cat]");
    const railSearch = document.getElementById("rail-search");
    const drawer = document.getElementById("drawer");
    const drawerScrim = document.getElementById("drawer-scrim");
    const openDrawerBtn = document.getElementById("open-drawer");
    const closeDrawerBtn = document.getElementById("close-drawer");
    const backBtn = document.getElementById("hist-back");
    const fwdBtn = document.getElementById("hist-fwd");

    let activeCat = "all";
    let curItems = [];
    let activeIdx = -1;
    const trail = ["quickstart"];
    let trailIdx = 0;

    function updateHistoryBtns() {
      const backDis = trailIdx <= 0;
      const fwdDis = trailIdx >= trail.length - 1;
      if (backBtn && backBtn.disabled !== backDis) backBtn.disabled = backDis;
      if (fwdBtn && fwdBtn.disabled !== fwdDis) fwdBtn.disabled = fwdDis;
    }

    function jumpToEl(el, record = true) {
      if (!el) return;
      let p = el;
      while (p && p !== document.body) {
        if (p.tagName === "DETAILS") p.open = true;
        p = p.parentElement;
      }
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.remove("search-hit");
      void el.offsetWidth;
      el.classList.add("search-hit");
      setTimeout(() => el.classList.remove("search-hit"), 1600);
      if (record && el.id && trail[trailIdx] !== el.id) {
        trail.splice(trailIdx + 1);
        trail.push(el.id);
        trailIdx = trail.length - 1;
        updateHistoryBtns();
      }
    }

    function openCommand(prefill) {
      if (!cmd) return;
      cmd.hidden = false;
      document.body.classList.add("search-open");
      if (typeof prefill === "string" && prefill) input.value = prefill;
      renderSearch();
      requestAnimationFrame(() => { input.focus(); input.select(); });
    }

    function closeCommand() {
      if (!cmd) return;
      cmd.hidden = true;
      document.body.classList.remove("search-open");
    }

    function openDrawer() {
      if (!drawer) return;
      drawer.hidden = false;
      document.body.classList.add("search-open");
    }

    function closeDrawer() {
      if (!drawer) return;
      drawer.hidden = true;
      document.body.classList.remove("search-open");
    }

    function renderSearch() {
      const q = input.value.trim();
      if (!q && activeCat === "all") {
        meta.textContent = `${docs.length} screens, knobs and controls indexed.`;
        list.innerHTML = `<p class="command-hint">Try <em>knob 1</em>, <em>hold</em>, <em>rhythm</em>, <em>rec</em>, <em>ratchet</em>, <em>freeze</em>, or <em>midi</em>.</p>`;
        curItems = [];
        activeIdx = -1;
        return;
      }
      const { results: rows, terms } = search(q, activeCat);
      curItems = rows;
      activeIdx = rows.length ? 0 : -1;

      if (!rows.length) {
        meta.textContent = `No matches for "${q}"`;
        list.innerHTML = `<p class="command-hint">Nothing matched. Try a knob number (<code>k1</code>–<code>k4</code>), a mode (<code>edit</code>, <code>seq</code>, <code>rec</code>), or an effect name.</p>`;
        return;
      }
      meta.textContent = `${rows.length} match${rows.length === 1 ? "" : "es"}` + (activeCat !== "all" ? ` in ${activeCat}` : "");
      list.innerHTML = rows.map((r, i) => {
        const d = r.doc;
        return `<a class="page-hit${i === 0 ? " active" : ""}" href="#${escHtml(d.elId)}" data-idx="${i}">
          <div class="hit-head">
            <span class="hit-title">${highlight(d.title, terms)}</span>
            ${d.ctrl ? `<span class="hit-ctrl">${highlight(d.ctrl, terms)}</span>` : ""}
          </div>
          <div class="hit-body">${highlight(snippet(d.body, terms), terms)}</div>
        </a>`;
      }).join("");
    }

    function setActive(next) {
      if (!curItems.length) return;
      activeIdx = (next + curItems.length) % curItems.length;
      list.querySelectorAll(".page-hit").forEach((el, i) => el.classList.toggle("active", i === activeIdx));
      list.querySelector(".page-hit.active")?.scrollIntoView({ block: "nearest" });
    }

    // Command bar bindings
    railSearch?.addEventListener("focus", () => { railSearch.blur(); openCommand(); });
    railSearch?.addEventListener("click", () => openCommand());
    cmdScrim?.addEventListener("click", closeCommand);
    cmdClose?.addEventListener("click", closeCommand);
    input?.addEventListener("input", renderSearch);
    chips.forEach((c) => c.addEventListener("click", () => {
      activeCat = c.dataset.cat;
      chips.forEach((x) => x.classList.toggle("active", x === c));
      renderSearch();
      input.focus();
    }));
    list?.addEventListener("click", (e) => {
      const a = e.target.closest(".page-hit");
      if (!a) return;
      e.preventDefault();
      const idx = Number(a.dataset.idx);
      if (curItems[idx]) {
        closeCommand();
        jumpToEl(curItems[idx].doc.el, true);
      }
    });
    input?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(activeIdx + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(activeIdx - 1); }
      else if (e.key === "Enter" && activeIdx >= 0 && curItems[activeIdx]) {
        e.preventDefault();
        const target = curItems[activeIdx].doc.el;
        closeCommand();
        jumpToEl(target, true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeCommand();
      }
    });

    // Global shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!cmd.hidden) closeCommand();
        if (!drawer.hidden) closeDrawer();
        return;
      }
      if ((e.key === "/" && cmd.hidden && drawer.hidden) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        openCommand();
      }
    });

    // Drawer & rail tree links
    openDrawerBtn?.addEventListener("click", openDrawer);
    closeDrawerBtn?.addEventListener("click", closeDrawer);
    drawerScrim?.addEventListener("click", closeDrawer);
    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const id = btn.getAttribute("data-jump");
        closeDrawer();
        jumpToEl(document.getElementById(id), true);
      });
    });

    // History back / forward
    backBtn?.addEventListener("click", () => {
      if (trailIdx > 0) {
        trailIdx--;
        updateHistoryBtns();
        jumpToEl(document.getElementById(trail[trailIdx]), false);
      }
    });
    fwdBtn?.addEventListener("click", () => {
      if (trailIdx < trail.length - 1) {
        trailIdx++;
        updateHistoryBtns();
        jumpToEl(document.getElementById(trail[trailIdx]), false);
      }
    });
    updateHistoryBtns();

    // Scroll-spy: keep the left rail's active section highlighted
    const sections = Array.from(document.querySelectorAll("section[data-rail]"));
    const railBtns = document.querySelectorAll(".sections button[data-jump]");
    const chNum = document.getElementById("rail-ch-num");
    const chTitle = document.getElementById("rail-ch-title");
    function syncRail() {
      let cur = sections[0];
      for (const s of sections) {
        if (s.getBoundingClientRect().top <= 140) cur = s;
      }
      if (!cur) return;
      const part = cur.getAttribute("data-part") || "Handbook";
      const label = cur.getAttribute("data-rail") || "Canon SLOOP";
      if (chNum && chNum.textContent !== part) chNum.textContent = part;
      if (chTitle && chTitle.textContent !== label) chTitle.textContent = label;
      railBtns.forEach((b) => {
        const on = b.getAttribute("data-jump") === cur.id;
        if (b.classList.contains("current") !== on) b.classList.toggle("current", on);
      });
    }
    window.addEventListener("scroll", syncRail, { passive: true });
    syncRail();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

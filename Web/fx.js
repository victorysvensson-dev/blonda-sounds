// BLONDA SOUNDS – ENHANCE: modulerna, färdiga inställningar och arbetaren som räknar i bakgrunden.
const FX = (() => {
  // p: [namn, min, max, start, enhet, logaritmisk]. t = modulens nummer i BLONDA MASTER:s kärna, i = vilka av dess rattar som visas.
  const M = [
    { id: "noise", n: "Noise clean", d: "Learns the noise from the quietest part of the sound", p: [["Amount", 0, 100, 50, "%"]] },
    { id: "punch", n: "Punch", d: "More or less attack, more or less body", p: [["Attack", -100, 100, 40, "%"], ["Sustain", -100, 100, 0, "%"]] },
    { id: "reso", n: "Resonance", d: "Finds and calms harsh frequencies", t: 8, i: [0, 1, 3], p: [["Depth", 0, 100, 45, "%"], ["Sharpness", 0, 100, 50, "%"], ["Speed", 0, 100, 50, "%"]] },
    { id: "eq", n: "EQ", d: "Drag the points in the graph", t: 1, p: [["Low cut", 10, 300, 10, "Hz", 1], ["Low freq", 30, 400, 100, "Hz", 1], ["Low", -12, 12, 0, "dB"], ["Freq 1", 40, 1000, 250, "Hz", 1], ["Gain 1", -12, 12, 0, "dB"], ["Q 1", .3, 8, 1, "", 1], ["Freq 2", 200, 5000, 1000, "Hz", 1], ["Gain 2", -12, 12, 0, "dB"], ["Q 2", .3, 8, 1, "", 1], ["Freq 3", 1000, 16000, 4000, "Hz", 1], ["Gain 3", -12, 12, 0, "dB"], ["Q 3", .3, 8, 1, "", 1], ["High freq", 2000, 16000, 8000, "Hz", 1], ["High", -12, 12, 0, "dB"], ["Output", -12, 12, 0, "dB"]] },
    { id: "ess", n: "De-esser", d: "Softens sharp s sounds in vocals", t: 10, p: [["Freq", 3000, 12000, 6500, "Hz", 1], ["Threshold", -60, 0, -34, "dB"], ["Range", 0, 18, 8, "dB"]] },
    { id: "comp", n: "Compressor", d: "Evens out and adds weight", t: 2, i: [0, 1, 2, 3, 5, 6], p: [["Threshold", -40, 0, -18, "dB"], ["Ratio", 1, 10, 3, ":1", 1], ["Attack", .1, 100, 15, "ms", 1], ["Release", 20, 1500, 120, "ms", 1], ["Makeup", 0, 18, 3, "dB"], ["Mix", 0, 100, 100, "%"]] },
    { id: "multi", n: "Multiband", d: "Low, mid and high on their own", t: 6, i: [2, 3, 4, 5, 8, 9, 10, 11], p: [["Low thr", -40, 0, -20, "dB"], ["Mid thr", -40, 0, -20, "dB"], ["High thr", -40, 0, -24, "dB"], ["Ratio", 1, 6, 2, ":1", 1], ["Low", -6, 6, 0, "dB"], ["Mid", -6, 6, 0, "dB"], ["High", -6, 6, 0, "dB"], ["Mix", 0, 100, 100, "%"]] },
    { id: "warm", n: "Saturator", d: "Warmth and overtones", t: 7, p: [["Drive", 0, 24, 8, "dB"], ["Mix", 0, 100, 60, "%"], ["Output", -12, 6, 0, "dB"]] },
    { id: "width", n: "Width", d: "Stereo image, with the low end kept in the middle", t: 3, p: [["Width", 0, 200, 135, "%"], ["Mono below", 20, 300, 120, "Hz", 1]] },
    { id: "tape", n: "Tape", d: "Worn tape: wobble, drive and noise", p: [["Wear", 0, 100, 40, "%"], ["Wobble", 0, 100, 30, "%"], ["Drive", 0, 100, 35, "%"], ["Noise", 0, 100, 10, "%"]] },
    { id: "room", n: "Room", d: "Space around the sound. Loops stay the same length", p: [["Amount", 0, 100, 25, "%"], ["Size", 0, 100, 45, "%"], ["Decay", 0, 100, 35, "%"], ["Damping", 0, 100, 45, "%"], ["Low cut", 0, 100, 35, "%"]] },
    { id: "clip", n: "Clipper", d: "Louder drums without losing the attack", t: 5, p: [["Drive", 0, 12, 4, "dB"], ["Ceiling", -6, 0, -1, "dB"], ["Soft", 0, 100, 50, "%"]] },
    { id: "limit", n: "Limiter", d: "Louder, and never over the ceiling", t: 4, p: [["Gain", 0, 18, 4, "dB"], ["Ceiling", -3, 0, -1, "dB"], ["Release", 10, 1000, 100, "ms", 1]] }];
  const by = Object.fromEntries(M.map((m) => [m.id, m])), std = (id, ch = {}) => ({ on: true, p: by[id].p.map((q) => ch[q[0]] ?? q[3]) });
  const make = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, std(k, v)]));
  // Trösklar läggs i förhållande till ljudets topp (P, dB), så att samma inställning fungerar på svaga och starka ljud.
  const PRE = {
    Clean: (P) => ({ noise: { Amount: 55 }, reso: { Depth: 35 }, eq: { "Low cut": 40 } }),
    Punchy: (P) => ({ punch: { Attack: 60, Sustain: -10 }, comp: { Threshold: P - 14, Ratio: 3, Attack: 25, Release: 90, Makeup: 2 }, clip: { Drive: 3 } }),
    Warm: (P) => ({ eq: { Low: 1.5, "High": -1.5, "High freq": 9000 }, warm: { Drive: 10, Mix: 60 }, comp: { Threshold: P - 12, Ratio: 2, Makeup: 1 } }),
    Bright: (P) => ({ eq: { "Low cut": 35, High: 4, "High freq": 9000, "Gain 3": 1.5 }, reso: { Depth: 30 } }),
    Wide: (P) => ({ width: { Width: 150, "Mono below": 140 }, room: { Amount: 14, Size: 40, Decay: 25 } }),
    "Lo-fi": (P) => ({ eq: { "Low cut": 70, High: -7, "High freq": 5500 }, tape: { Wear: 60, Wobble: 45, Drive: 50, Noise: 18 }, warm: { Drive: 8, Mix: 50 } }),
    Loud: (P) => ({ multi: { "Low thr": P - 16, "Mid thr": P - 18, "High thr": P - 24, Ratio: 2 }, clip: { Drive: 3 }, limit: { Gain: 5 } }),
    Space: (P) => ({ room: { Amount: 45, Size: 75, Decay: 65, "Low cut": 45 } }) };
  // AUTO: försiktig kedja efter vad det är för ljud
  function auto(type, P, kind) {
    if (type === "Kick") return make({ punch: { Attack: 30 }, warm: { Drive: 5, Mix: 40 }, clip: { Drive: 2 } });
    if (["Snare", "Clap", "Tom", "Perc"].includes(type)) return make({ eq: { "Low cut": type === "Tom" ? 40 : 90 }, punch: { Attack: 30 }, warm: { Drive: 5, Mix: 40 }, clip: { Drive: 2 } });
    if (type === "Hat" || type === "Cymbal") return make({ eq: { "Low cut": 260 }, reso: { Depth: 40 } });
    if (type === "Drums") return make({ punch: { Attack: 20 }, comp: { Threshold: P - 12, Ratio: 2, Attack: 25, Release: 100, Makeup: 1.5 }, warm: { Drive: 4, Mix: 40 }, clip: { Drive: 2 } });
    if (type === "Bass") return make({ eq: { "Low cut": 28 }, comp: { Threshold: P - 12, Ratio: 2.5, Makeup: 1.5 }, warm: { Drive: 8, Mix: 45 } });
    if (type === "Vocal") return make({ noise: { Amount: 40 }, eq: { "Low cut": 85, High: 1.5 }, reso: { Depth: 40 }, ess: { Threshold: P - 32, Range: 6 }, comp: { Threshold: P - 16, Ratio: 3, Attack: 8, Makeup: 2.5 } });
    return make({ eq: { "Low cut": type === "FX" ? 30 : 45 }, reso: { Depth: 35 }, warm: { Drive: 4, Mix: 35 }, width: { Width: 115, "Mono below": 120 } });
  }

  function worker() {
    let x, rdy; const FS = 48000, mem = () => new Float32Array(x.memory.buffer), par = (v) => new Float64Array(x.memory.buffer, x.fx_par(), 16).set(v);
    const init = async (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); const m = await WebAssembly.compile(u), im = {}; for (const i of WebAssembly.Module.imports(m)) (im[i.module] ||= {})[i.name] = () => 0; x = (await WebAssembly.instantiate(m, im)).exports; x._initialize?.(); };
    onmessage = async (ev) => {
      const q = ev.data; if (q.wasm) { rdy = init(q.wasm); return rdy.catch((e) => postMessage({ dead: String(e) })); }
      try {
        await rdy; const f = q.fx, on = (k) => f[k] && f[k].on, v = (k) => f[k].p, body = q.l.length, tail = on("room") ? Math.round((.6 + 5 * v("room")[2] / 100) * FS) : 0, n = body + tail, T = q.t, I = q.i;
        const a = x.fx_alloc(n), b = x.fx_alloc(n), c = x.fx_alloc(n), d = x.fx_alloc(n); if (!a || !b || !c || !d) throw Error("memory");
        const put = (p, s) => { const m = mem(); m.fill(0, p >> 2, (p >> 2) + n); m.set(s, p >> 2); }; put(a, q.l); put(b, q.r || q.l);
        const stat = () => { const r = new Float64Array(x.memory.buffer, x.fx_res(), 2); return { sp: Array.from(new Float32Array(x.memory.buffer, x.fx_snitt(), x.fx_band())), lufs: r[0], peak: r[1] }; };
        const pass = (ids) => { x.fx_start(); ids.filter(on).forEach((k, s) => { const w = f[k].p, m = new Array(16).fill(0); q.d[T[k]].forEach((z, i) => { m[i] = z; }); (I[k] || w.map((_, i) => i)).forEach((i, j) => { m[i] = w[j]; }); par(m); x.fx_plugg(s, T[k]); }); x.fx_kor(a, b, n, c, d); };
        let quiet = true; const back = () => { mem().copyWithin(a >> 2, c >> 2, (c >> 2) + n); mem().copyWithin(b >> 2, d >> 2, (d >> 2) + n); };
        // leden i kedjan, i ordning
        const st = {
          noise: () => { if (on("noise") && v("noise")[0] > 0) quiet = !!x.fx_brus(a, b, body, v("noise")[0] / 100); },
          punch: () => { if (on("punch")) x.fx_punch(a, b, body, v("punch")[0] / 100, v("punch")[1] / 100); },
          one: (l) => { if (l.some(on)) { pass(l); back(); } },
          tape: () => { if (on("tape")) { const w = v("tape").map((z) => z / 100); par([0, w[0], w[1], w[2], w[3]]); x.fx_band_sliten(a, b, n, q.bpm); } },
          fade: () => { const m = mem(), fi = Math.min(body, Math.round(q.fi * FS)), fo = Math.min(body, Math.round(q.fo * FS)); for (const p of [a >> 2, b >> 2]) { for (let i = 0; i < fi; i++) m[p + i] *= i / fi; for (let i = 0; i < fo; i++) m[p + body - 1 - i] *= i / fo; m.fill(0, p + body, p + n); } },
          room: () => { if (on("room")) { const w = v("room").map((z) => z / 100); par([w[1], w[2], w[3], w[4], w[0]]); x.fx_rum(a, b, n); if (q.loop) { const m = mem(); for (const p of [a >> 2, b >> 2]) { for (let i = body; i < n; i++) m[p + i % body] += m[p + i]; m.fill(0, p + body, p + n); } } } } };
        const one = ["reso", "eq", "ess", "comp", "multi", "warm", "width"];
        if (q.tap) {   // ljudet precis före och precis efter en modul, till de levande bilderna
          const O = ["noise", "punch", ...one, "tape", "room", "clip", "limit"], k = O.indexOf(q.tap), len = q.loop ? body : n, snap = () => { const m = mem(); return [m.slice(a >> 2, (a >> 2) + len), q.r || k > O.indexOf("width") || q.tap === "width" || on("room") ? m.slice(b >> 2, (b >> 2) + len) : null]; };
          if (k > 0) st.noise(); if (k > 1) st.punch(); st.one(one.filter((z) => O.indexOf(z) < k)); if (k > O.indexOf("tape")) st.tape(); if (k >= O.indexOf("room")) st.fade(); if (k > O.indexOf("room")) st.room(); if (q.tap === "limit") st.one(["clip"]);
          const i = snap(); st[q.tap] ? st[q.tap]() : st.one([q.tap]); const o = snap(); for (const p of [a, b, c, d]) x.fx_free(p); return postMessage({ id: q.id, tap: q.tap, i, o }, [...i, ...o].filter(Boolean).map((z) => z.buffer));
        }
        x.fx_start(); x.fx_kor(a, b, body, c, d); const before = stat();
        st.noise(); st.punch(); st.one(one); st.tape(); st.fade(); st.room();
        pass(["clip", "limit"]); const after = stat(), m = mem(); let len = q.loop ? body : n, pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(m[(c >> 2) + i]), Math.abs(m[(d >> 2) + i])); if (!q.loop) while (len > body && Math.abs(m[(c >> 2) + len - 1]) < pk * 7e-4 && Math.abs(m[(d >> 2) + len - 1]) < pk * 7e-4) len--;
        const l = m.slice(c >> 2, (c >> 2) + len), r = m.slice(d >> 2, (d >> 2) + len); if (len > body) for (let i = 0, z = Math.min(2400, len - body); i < z; i++) { l[len - 1 - i] *= i / z; r[len - 1 - i] *= i / z; }
        let mono = !q.r; for (let i = 0; mono && i < len; i += 7) if (Math.abs(l[i] - r[i]) > 1e-6) mono = false;
        for (const p of [a, b, c, d]) x.fx_free(p); postMessage({ id: q.id, l, r: mono ? null : r, body, before, after, quiet }, mono ? [l.buffer] : [l.buffer, r.buffer]);
      } catch (e) { postMessage({ id: q.id, err: String(e) }); }
    };
  }
  let w = null, cur = null, next = null, nid = 0; const T = {}, I = {}; M.forEach((m) => { if (m.t) { T[m.id] = m.t; if (m.i) I[m.id] = m.i; } });
  // standardvärden för de rattar i kärnan som inte visas
  const D = { 1: [10, 100, 0, 250, 0, 1, 1000, 0, 1, 4000, 0, 1, 8000, 0, 0], 2: [-12, 2, 10, 150, 6, 0, 100, 20], 3: [100, 20], 4: [0, -1, 100], 5: [0, -.3, 50], 6: [150, 3000, 0, 0, 0, 2, 20, 150, 0, 0, 0, 100], 7: [0, 100, 0], 8: [0, 50, 4, 50, 200, 16000, 100, 0], 10: [6500, 0, 8] };
  function boot() { w = new Worker(URL.createObjectURL(new Blob([`(${worker})()`], { type: "text/javascript" }))); w.postMessage({ wasm: FX_CORE }); w.onmessage = (e) => { if (tc && e.data.id === tc.m.id) { const j = tc; tc = null; j.ok(e.data.err ? null : e.data); return pump(); } const j = cur; if (!j) return; cur = null; e.data.err || e.data.dead ? j.no(Error(e.data.err || e.data.dead)) : j.ok(e.data); pump(); }; w.onerror = (e) => { const j = cur; cur = null; j?.no(Error(e.message)); }; }
  // uttag för bilderna: bara när inget ljud väntar på att räknas, och bara det senaste
  let tc = null, tw = null; const pump = () => { if (cur || tc) return; if (next) { const n = next; next = null; send(n); } else if (tw) { tc = tw; tw = null; w.postMessage(tc.m); } };
  function tap(o) { if (!w) boot(); return new Promise((ok) => { tw?.ok(null); tw = { ok, m: { ...o, id: ++nid, t: T, i: I, d: D } }; pump(); }); }
  const send = (j) => { cur = j; w.postMessage(j.m); };
  // Bara den senaste beställningen räknas; en som hunnit bli gammal ger null.
  function run(o) { if (!w) boot(); return new Promise((ok, no) => { const j = { ok, no, m: { ...o, id: ++nid, t: T, i: I, d: D } }; if (cur || tc) { next?.ok(null); next = j; } else send(j); }); }
  return { M, by, std, PRE, make, auto, run, tap, any: (f) => Object.values(f).some((x) => x.on) };
})();

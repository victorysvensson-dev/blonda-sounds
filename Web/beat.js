// BLONDA SOUNDS – Beat: en stegsekvenser där det öppna kitets 16 pads är raderna.
// Ett beat hör ihop med ett kit och ligger i en egen fil (_Library/beats/<kitets id>.json), så att äldre versioner och SEQ.3, som inte känner till beats, aldrig kan skriva över det.
// pat = fyra mönster (A–D) med 1, 2 eller 4 takter. r[pad][steg] = [anslag 1–127, tonhöjd i halvtoner, chans i %, förskjutning i % av ett steg, antal slag i steget 2–4 (saknas = ett)]. snd[pad] = ljudets Decay (ms, 0 = hela), Filter (Hz) och Punch (%).
// Tune, Pan och Level är kitets egna värden, så att de hörs likadant överallt.
function BEAT(X) {
  const { $, S, H, nat, toast, esc } = X, K = X.kits, P = $("#bt"), HD = $("#bh"), RL = $("#bl"), ORD = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3], ABC = "ABCD", LANES = ["Velocity", "Pitch", "Chance", "Nudge"], TYPES = ["Kick", "Snare", "Snare", "Clap", "Hat", "Hat", "Perc", "Perc", "Tom", "Cymbal", "Bass", "Bass", "FX", "Vocal", "Synth", "Keys"];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), OPEN = 20000, STD = 100;
  const U = { on: false, view: "pads", zoom: true, two: false, sel: 0, cur: 0, page: 0, lane: 0, swap: false, roll: false, rec: false, from: null, mine: false };
  try { const o = JSON.parse(localStorage.getItem("beat")) || {}; for (const k of ["view", "zoom", "two"]) if (k in o) U[k] = o[k]; } catch {}
  const mind = () => { try { localStorage.setItem("beat", JSON.stringify({ view: U.view, zoom: U.zoom, two: U.two, kit: S.kit })); } catch {} };

  // ---- beatet
  const empty = (id) => ({ id, u: 0, bpm: 90, sw: 50, pat: Array.from({ length: 4 }, () => ({ bars: 1, r: Array.from({ length: 16 }, () => ({})) })), snd: {}, mute: [] });
  function tidy(b) {
    if (!b || !/^[a-z0-9]+$/i.test(b.id) || !Array.isArray(b.pat)) return null; const n = (v, a, z, d) => Number.isFinite(+v) && v !== null ? clamp(+v, a, z) : d, o = empty(b.id); o.u = +b.u || 0; o.bpm = n(b.bpm, 40, 240, 90); o.sw = n(b.sw, 50, 75, 50);
    o.pat.forEach((p, i) => { const q = b.pat[i]; if (!q) return; p.bars = [1, 2, 4].includes(q.bars) ? q.bars : 1; p.r.forEach((r, j) => { for (const [k, s] of Object.entries(q.r?.[j] || {})) if (/^\d+$/.test(k) && k < 64 && Array.isArray(s)) r[k] = [Math.round(n(s[0], 1, 127, STD)), Math.round(n(s[1], -24, 24, 0)), Math.round(n(s[2], 0, 100, 100)), Math.round(n(s[3], -50, 50, 0)), ...(s[4] > 1 ? [Math.round(n(s[4], 2, 4, 2))] : [])]; }); });
    for (const [k, s] of Object.entries(b.snd || {})) if (/^\d+$/.test(k) && k < 16 && s) o.snd[k] = { dec: n(s.dec, 0, 3000, 0), cut: n(s.cut, 60, OPEN, OPEN), pun: n(s.pun, 0, 100, 0) };
    o.mute = [...new Set((Array.isArray(b.mute) ? b.mute : []).map(Number).filter((i) => i >= 0 && i < 16))]; return o;
  }
  let blank = null; const now = () => { if (!S.kit) return null; const b = S.beats.find((x) => x.id === S.kit); if (b) return b; if (blank?.id !== S.kit) blank = empty(S.kit); return blank; };
  const kit = () => K.now(), pad = (i) => kit()?.pads[i], snd = (i) => { const p = pad(i); return p && S.all.find((m) => m.id === p.s); }, pat = (i = U.cur) => now()?.pat[i], len = (p = pat()) => p.bars * 16, tone = (i) => now().snd[i] || { dec: 0, cut: OPEN, pun: 0 }, muted = (i) => now().mute.includes(i), any = (p) => p.r.some((r) => Object.keys(r).some((k) => k < len(p)));
  const wait = new Map();
  function save(o) { const b = o || now(); if (!b) return; if (!o) b.u = Date.now(); if (!S.beats.includes(b)) S.beats.push(b); if (wait.has(b.id)) clearTimeout(wait.get(b.id)); else X.hold(1); wait.set(b.id, setTimeout(async () => { wait.delete(b.id); try { if (H) await nat("beat", { json: JSON.stringify(b) }); else await X.put({ id: "_beats", beats: S.beats }); } catch (e) { toast("The beat was not saved: " + (e.message || e)); } X.hold(-1); }, 300)); }
  const flush = async () => { while (wait.size) await new Promise((r) => setTimeout(r, 60)); };
  let past = []; const snap = () => { const j = JSON.stringify(now().pat); if (past[past.length - 1] !== j) past.push(j); if (past.length > 60) past.shift(); };
  function undo() { const j = past.pop(); if (!j) return; now().pat = JSON.parse(j); save(); draw(); }
  const copied = (a, b) => { const s = S.beats.find((x) => x.id === a); if (!s) return; const c = tidy(JSON.parse(JSON.stringify({ ...s, id: b }))); c.u = Date.now(); S.beats = S.beats.filter((x) => x.id !== b); save(c); };

  // ---- ljudet. Samma röst används när man trycker, när beatet går och när det räknas ut till en fil
  const HEAD = .5, bufs = new Map(); let out = null;   // HEAD: plats för att många ljud slår samtidigt
  const key = (i) => { const m = snd(i); return m ? m.id + ":" + (m.v || 0) : ""; };
  async function load(i) { const p = pad(i), k = key(i); if (!k) return null; if (bufs.has(k)) return bufs.get(k); const b = await K.load(p); if (b) { bufs.set(k, b); if (bufs.size > 64) bufs.delete(bufs.keys().next().value); } return b; }
  const all = () => Promise.all(Array.from({ length: 16 }, (_, i) => load(i)));
  const quiet = (v, at) => { if (at >= v.end) return; v.end = at; v.e.gain.cancelScheduledValues(at); v.e.gain.setTargetAtTime(0, at, .002); try { v.s.stop(at + .03); } catch {} };
  function voice(c, to, live, i, st, at, buf, choke) {
    const p = pad(i), t = tone(i), s = c.createBufferSource(), g = c.createGain(), e = c.createGain(), n = c.createStereoPanner(), L = Math.pow(10, p.vol / 20) * Math.pow(st[0] / 127, 1.5), rate = Math.pow(2, (p.pit + st[1]) / 12);
    s.buffer = buf; s.playbackRate.value = rate; let x = s; if (t.cut < OPEN * .99) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = t.cut; f.Q.value = .7; x = x.connect(f); }
    const u = t.pun / 100; g.gain.setValueAtTime(L * (1 + .9 * u), at); if (u) g.gain.setTargetAtTime(L * (1 - .35 * u), at + .004, .018);
    e.gain.setValueAtTime(1, at); let d = buf.duration / rate; if (t.dec) { e.gain.setTargetAtTime(0, at, t.dec / 3000); d = Math.min(d, t.dec / 1000 * 2.4); } n.pan.value = p.pan / 100;
    x.connect(g).connect(e).connect(n).connect(to); s.start(at); s.stop(at + d + .02); const v = { i, s, e, at, end: at + d, choke };
    for (let k = live.length - 1; k >= 0; k--) { const o = live[k]; if (o.end < at - 3) { live.splice(k, 1); continue; } if (o.i !== i && !(choke && o.choke === choke)) continue; if (o.at <= at) quiet(o, at); else quiet(v, o.at); }
    live.push(v); return v;
  }
  let live = []; const down = new Map();   // pads som hålls just nu
  function fire(i, st, at) { const b = bufs.get(key(i)), c = X.ctx(); if (!b || !pad(i)) return null; if (!out) { out = c.createGain(); out.gain.value = HEAD; out.connect(c.destination); } return voice(c, out, live, i, st, Math.max(at ?? 0, c.currentTime + .002), b, pad(i).choke); }

  // ---- klockan: stegen läggs ut en liten stund i förväg med ljudkortets egen tid, så att det aldrig svajar
  let G = null, log = [], timer = 0, raf = 0, seen = null;
  const step = () => 60 / now().bpm / 4, look = () => document.hidden ? 1.6 : Math.max(.2, step() * .75), size = (n) => step() * (n % 2 ? 2 - now().sw / 50 : now().sw / 50), hits = (n, st) => Array.from({ length: st[4] || 1 }, (_, k) => late(n, st) + k * size(n) / (st[4] || 1)), late = (n, st) => (n % 2 ? (now().sw / 50 - 1) * step() : 0) + st[3] / 100 * step();
  async function play() {
    if (G) return stop(); if (!kit()) return; X.stop(); const c = X.ctx(), me = G = { p: U.cur, n: 0, t: 0, wait: true }; heads(); await all(); if (G !== me) return; me.wait = false; me.t = c.currentTime + .08; log = []; seen = null; clearInterval(timer); timer = setInterval(pump, 25); pump(); cancelAnimationFrame(raf); raf = requestAnimationFrame(watch);
  }
  function stop() { if (!G) return; G = null; clearInterval(timer); cancelAnimationFrame(raf); if (out) for (const v of live) quiet(v, X.ctx().currentTime + .004); live = []; log = []; U.rec = false; mark(null); heads(); }
  function pump() {
    if (!G || G.wait) return; const b = now(), c = X.ctx(); if (!b || !kit()) return stop(); const sd = step(), t = c.currentTime;
    if (G.t < t - .05) { const k = Math.ceil((t - G.t) / sd); G.n += k; G.t += k * sd; }   // datorn har varit upptagen eller sovit: hoppa fram i takt
    while (G.t - sd / 2 < t + look()) {
      if (G.n >= len(b.pat[G.p])) { G.n %= len(b.pat[G.p]); if (G.p !== U.cur) { G.p = U.cur; G.n = 0; } }
      const p = b.pat[G.p], n = G.n; for (let i = 0; i < 16; i++) { let s = p.r[i][n]; const roll = U.roll && down.has(i); if (roll && !s) { s = [down.get(i), 0, 100, 0]; if (U.rec) { p.r[i][n] = s; save(); paint(i); } } if (!s || muted(i) || (s[2] < 100 && Math.random() * 100 >= s[2])) continue; for (const d of hits(n, s)) fire(i, s, G.t + d); }
      log.push({ n, t: G.t, p: G.p }); G.n++; G.t += sd;
    }
  }
  function watch() { if (!G) return; const h = X.heard(); let e = null; while (log.length && log[0].t <= h) { e = log.shift(); (watch.old ||= []).push(e); if (watch.old.length > 4) watch.old.shift(); } if (e) mark(e); raf = requestAnimationFrame(watch); }
  // steget man hör lyser
  function mark(e) {
    P.querySelectorAll(".now").forEach((x) => x.classList.remove("now")); seen = e; const pos = e ? `${Math.floor(e.n / 16) + 1}.${Math.floor(e.n / 4) % 4 + 1}.${e.n % 4 + 1}` : "1.1.1"; document.querySelectorAll(".bpos").forEach((x) => { x.textContent = pos; });
    if (!e) return; if (e.p === U.cur) { P.querySelectorAll(`[data-c="${e.n}"],[data-n="${e.n}"]`).forEach((x) => x.classList.add("now")); P.querySelector(`[data-pg="${Math.floor(e.n / shown())}"]`)?.classList.add("now"); }
    P.querySelectorAll("[data-pt]").forEach((x) => { const i = +x.dataset.pt, q = i === e.p && i !== U.cur; x.classList.toggle("now", q); }); const r = now()?.pat[e.p]?.r; if (r) P.querySelectorAll("#bk4 [data-p]").forEach((x) => { const i = +x.dataset.p; if (r[i][e.n] && !muted(i)) flash(x); });
  }
  const flash = (x) => { x.classList.add("hit"); clearTimeout(x.t); x.t = setTimeout(() => x.classList.remove("hit"), 110); };
  // spela en pad. När Rec är på skrivs slaget på det steg som är närmast det man hör
  async function tap(i, v = STD) {
    X.ctx(); X.stop(); down.set(i, v); pick(i); if (!pad(i)) return; const x = P.querySelector(`#bk4 [data-p="${i}"]`); if (x) flash(x); if (U.roll && G) return;
    const h = G && !G.wait ? X.heard() : 0; if (!bufs.has(key(i))) await load(i); if (!U.on) return; const w = fire(i, [v, 0, 100, 0]); if (w && pad(i).mode === "hold") { if (down.has(i)) w.hold = true; else quiet(w, X.ctx().currentTime + .06); }
    if (!G || G.wait || !U.rec) return; const l = [...(watch.old || []), ...log].filter((e) => e.p === U.cur); let b = null; for (const e of l) if (!b || Math.abs(e.t - h) < Math.abs(b.t - h)) b = e; if (b) { pat().r[i][b.n] = [v, 0, 100, 0]; save(); paint(i); }
  }
  const up = (i) => { down.delete(i); if (pad(i)?.mode === "hold") for (const v of live) if (v.i === i && v.hold) quiet(v, X.ctx().currentTime + .005); };

  // ---- ut: en färdig loop, en WAV eller en MIDI-fil som pluggen spelar med samma kit
  const events = (p, passes) => { const b = now(), sd = step(), L = len(p) * sd, o = []; for (let k = 0; k < passes; k++) for (let i = 0; i < 16; i++) if (!muted(i) && pad(i)) for (const [n, s] of Object.entries(p.r[i])) if (n < len(p) && (s[2] >= 100 || Math.random() * 100 < s[2])) for (const d of hits(+n, s)) o.push({ i, s, n: +n, t: Math.max(0, k * L + n * sd + d) }); return o.sort((a, b) => a.t - b.t); };
  async function bounce() {   // två varv räknas ut och det andra används, så att det som klingar ut hamnar i början av loopen
    const p = pat(), sr = DSP.SR, N = Math.round(len(p) * step() * sr); await all(); const c = new OfflineAudioContext(2, N * 2, sr), g = c.createGain(), l = []; g.gain.value = HEAD; g.connect(c.destination);
    for (const e of events(p, 3)) { const b = bufs.get(key(e.i)); if (b && e.t < N * 2 / sr) voice(c, g, l, e.i, e.s, e.t, b, pad(e.i).choke); } const r = await c.startRendering(), o = new AudioBuffer({ length: N, sampleRate: sr, numberOfChannels: 2 }); let m = 0; for (let k = 0; k < 2; k++) for (const v of r.getChannelData(k).subarray(N)) m = Math.max(m, Math.abs(v)); if (m < 1e-5) return null;
    for (let k = 0; k < 2; k++) o.copyToChannel(r.getChannelData(k).subarray(N).map((v) => v * .891 / m), k); return o;
  }
  const title = () => { const n = `${kit().name} ${ABC[U.cur]} ${Math.round(now().bpm)}bpm`; let t = n, i = 2; while (S.all.some((m) => m.name === t)) t = n + " " + i++; return t; };
  function midi() {
    const p = pat(), T = 480, q = T / 4, vl = (n) => { const o = [n & 127]; while (n >>= 7) o.unshift((n & 127) | 128); return o; }, ev = []; for (let i = 0; i < 16; i++) if (!muted(i) && pad(i)) for (const [n, s] of Object.entries(p.r[i])) if (n < len(p)) for (const d of hits(+n, s)) { const t = Math.max(0, Math.round((+n + d / step()) * q)); ev.push([t, 1, 0x90, 36 + i, s[0]], [t + Math.round(size(+n) / step() * q / (s[4] || 1)) - 8, 0, 0x80, 36 + i, 0]); } if (!ev.length) return null;
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const us = Math.round(6e7 / now().bpm), d = [0, 0xff, 0x51, 3, us >> 16 & 255, us >> 8 & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8]; let t = 0; for (const e of ev) { d.push(...vl(e[0] - t), e[2], e[3], e[4]); t = e[0]; } d.push(...vl(Math.max(0, len(p) * q - t)), 0xff, 0x2f, 0);
    const n = d.length; return new Blob([new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, T >> 8, T & 255, 0x4d, 0x54, 0x72, 0x6b, n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255, ...d])], { type: "audio/midi" });
  }
  const give = async (n, b) => window.claude ? X.saveFile(X.clean(n.replace(/\.\w+$/, "")) + ".zip", await ZIP.make([{ name: n, blob: b }])) : X.saveFile(n, b);
  async function send(how) {
    if (!any(pat())) return toast(`Pattern ${ABC[U.cur]} is empty`); const n = title(); if (how === "mid") { const m = midi(); if (!m) return toast("Nothing to export: the pads are empty or muted"); if (await give(X.clean(n) + ".mid", m)) toast("Drop the MIDI file on a track with the BLONDA: SOUNDS plugin and open the same kit there", null, 9000); return; }
    toast("Working on the loop", null, 30000); let b = null; try { b = await bounce(); } catch {} if (!b) return toast("Nothing to export: the pads are empty or muted"); if (how === "wav") { $("#ts").hidden = true; return give(X.clean(n) + ".wav", DSP.wav(b)); }
    const m = await X.addEdited(n, b, { type: "Drums", tags: ["Beat"], cols: [] }, { kind: "loop", bpm: Math.round(now().bpm * 10) / 10 }); leave(); X.found(m); toast(n + " is in your library. Drag it out from here.", null, 9000); return m;
  }

  // ---- rita
  const wide = () => P.clientWidth > 1000, shown = () => wide() && U.two && len() > 16 ? 32 : 16, first = () => U.page * shown(), flat = () => wide() || U.view === "grid", zooming = () => !wide() && U.view === "grid" && U.zoom;
  const lay = () => { const z = zooming(); const r = P.querySelector("#bg"); if (r) r.style.gridTemplateRows = Array.from({ length: 16 }, (_, i) => z && i === U.sel ? "minmax(0,4.2fr)" : "minmax(0,1fr)").join(" "); };
  function geo(l, s) { const v = l === 0 ? s[0] / 127 : l === 1 ? s[1] / 12 : l === 2 ? s[2] / 100 : s[3] / 50, mid = l === 1 || l === 3, q = clamp(v, -1, 1); return { h: mid ? Math.max(4, Math.abs(q) * 50) : Math.max(5, q * 100), b: mid ? (q >= 0 ? 50 : 50 + q * 50) : 0, t: l === 0 ? s[0] : l === 1 ? (s[1] > 0 ? "+" : "") + s[1] : l === 2 ? s[2] + "%" : (s[3] > 0 ? "+" : "") + Math.round(s[3] / 100 * step() * 1000) }; }
  function cell(x, r) { const s = r[x.dataset.c], b = x.firstElementChild; x.classList.toggle("on", !!s); x.setAttribute("aria-pressed", !!s); if (s?.[4] > 1) { b.dataset.x = s[4]; b.style.setProperty("--r", s[4]); } else delete b.dataset.x; if (s) { const g = geo(+x.dataset.l < 0 ? U.lane : 0, s); b.style.setProperty("--h", g.h / 100); b.style.setProperty("--y", g.b / 100); if (b.nextElementSibling) b.nextElementSibling.textContent = g.t; } else { b.style.setProperty("--h", 0); if (b.nextElementSibling) b.nextElementSibling.textContent = ""; } }
  const ticks = (r) => { let o = ""; for (let j = first(); j < first() + 16; j++) o += `<u data-c="${j}" class="${r[j] ? "on" : ""}"></u>`; return o; };
  function paint(i) { const r = pat().r[i]; P.querySelectorAll(`[data-r="${i}"] [data-c]`).forEach((x) => cell(x, r)); const t = P.querySelector(`#bk4 [data-p="${i}"] s`); if (t) t.innerHTML = ticks(r); P.querySelectorAll("[data-pt]").forEach((x) => x.classList.toggle("has", any(now().pat[x.dataset.pt]))); const u = P.querySelector("[data-b=undo]"); if (u) u.disabled = !past.length; }
  const cells = (i, l, n, txt) => Array.from({ length: n }, (_, k) => { const j = first() + k; return `<button tabindex="-1" class="c${j % 4 ? "" : " q"}${Math.floor(j / 4) % 2 ? " e" : ""}" data-c="${j}" data-l="${l}" aria-label="${esc(snd(i)?.name || "Pad " + (i + 1))}, step ${j + 1}"><b></b>${txt ? "<em></em>" : ""}${txt === 2 ? `<i>${j % 16 + 1}</i>` : ""}</button>`; }).join("");
  const opt = (l, v) => l.map(([a, t]) => `<option value="${a}"${a === v ? " selected" : ""}>${t}</option>`).join(""), seg = (d, l, v) => `<div class="seg">${l.map(([a, t, c = ""]) => `<button class="k${a === v ? " on" : ""}${c}" data-${d}="${a}">${t}</button>`).join("")}</div>`;
  function heads() {   // rad ett: spela, spela in, tempo. På Duo ligger knapparna i kanten
    const b = now(), pl = !!G; if (!HD.firstElementChild) { const t = `<button class="bpl" data-b="play" aria-label="Play or stop" title="Play or stop (space)">${X.ic("play")}</button><button class="brc" data-b="rec" aria-label="Record what you play on the pads" title="Record what you play on the pads">${X.ic("rec")}</button>`; HD.innerHTML = `<span class="tr">${t}<span class="bpos">1.1.1</span></span><label><span class="lb">Bpm</span><input id="bt-bpm" class="in num" inputmode="decimal" aria-label="Tempo in bpm"></label><label><span class="lb">Swing</span><input id="bt-sw" class="in num" inputmode="numeric" aria-label="Swing, 50 is straight"></label><select class="in" id="bt-out" aria-label="Export"><option value="">Export</option><option value="lib">Loop to library</option><option value="wav">WAV file</option><option value="mid">MIDI file</option></select>`; RL.innerHTML = `<span class="bpos">1.1.1</span>${t}<span class="sp"></span><button data-b="prev" aria-label="Previous pad">${X.ic("up")}</button><button data-b="next" aria-label="Next pad">${X.ic("down")}</button><button data-b="roll"><span class="lb">Roll</span></button><button data-b="mute"><span class="lb">Mute</span></button>`; }
    for (const x of [HD, RL, P]) { x.querySelectorAll("[data-b=play]").forEach((e) => { e.classList.toggle("on", pl); e.querySelector("use").setAttribute("href", pl ? "#s-stop" : "#s-play"); }); for (const [k, v] of [["rec", U.rec], ["roll", U.roll], ["mute", !!b && muted(U.sel)]]) x.querySelectorAll(`[data-b=${k}]`).forEach((e) => { e.classList.toggle("on", v); e.setAttribute("aria-pressed", v); }); }
    if (b) for (const [i, v] of [["#bt-bpm", Math.round(b.bpm * 10) / 10], ["#bt-sw", Math.round(b.sw)]]) if (document.activeElement !== $(i)) $(i).value = v; for (const e of HD.querySelectorAll("input,select,button")) e.disabled = !b;
  }
  function draw() {
    if (!U.on) return; rep = null; const k = kit(), b = now(), sc = P.querySelector("#bsw")?.scrollTop || 0; heads();
    if (!k) { P.className = "none"; P.innerHTML = `<div id="bno"><h1>Make a beat</h1><p>Beat plays the 16 pads of a kit. Start with a new kit, or make one from a loop with Chop.</p><button class="k f" data-b="new">New kit</button></div>`; return; }
    const p = pat(), W = wide(), n = Math.min(shown(), len()); U.page = clamp(U.page, 0, Math.ceil(len() / shown()) - 1); const pages = Math.ceil(len() / shown()), none = !k.pads.some(Boolean), rail = !!document.documentElement.dataset.rand;
    P.className = (W ? "w" : "s") + (flat() ? " grid" : " pads") + (zooming() ? " zm" : "") + (n > 16 ? " two" : "") + (P.clientHeight > P.clientWidth ? " tall" : "");
    const more = `<select class="in" id="bt-more" aria-label="More"><option value="">More</option>${[0, 1, 2, 3].filter((i) => i !== U.cur).map((i) => `<option value="c${i}">Copy ${ABC[U.cur]} to ${ABC[i]}</option>`).join("")}<option value="clr">Clear pattern ${ABC[U.cur]}</option><option value="row">Clear the row</option>${k.pads.every(Boolean) ? "" : `<option value="fill">Fill empty pads</option>`}</select>`;
    P.innerHTML = `<div class="bb"><select class="in" id="bt-kit" aria-label="Kit">${opt([...S.kits].sort((x, y) => x.t - y.t).map((x) => [x.id, esc(x.name)]), S.kit)}<option value="+">New kit</option></select>${seg("pt", [0, 1, 2, 3].map((i) => [i, ABC[i], any(b.pat[i]) ? " has" : ""]), U.cur)}<select class="in" id="bt-bars" aria-label="Length of the pattern">${opt([[1, "1 bar"], [2, "2 bars"], [4, "4 bars"]], p.bars)}</select>${pages > 1 ? seg("pg", Array.from({ length: pages }, (_, i) => [i, W && U.two ? `${i * 2 + 1}-${i * 2 + 2}` : i + 1]), U.page) : ""}${W ? len() > 16 ? seg("two", [[0, "16"], [1, "32"]], +U.two) : "" : seg("vw", [["pads", "Pads"], ["grid", "Grid"]], U.view) + (U.view === "grid" ? `<button class="k${U.zoom ? " hi" : ""}" data-b="zoom" aria-pressed="${U.zoom}" title="Make the row you are on bigger">${X.ic("row")}Zoom</button>` : "")}<span class="sp"></span>${none ? `<button class="k f" data-b="fill">Fill with my sounds</button>` : ""}${rail ? "" : `<button class="k" data-b="roll" title="Hold a pad while the beat plays to repeat it on every step">Roll</button><button class="k" data-b="mute" title="Mute the selected pad">Mute</button>`}<button class="k" data-b="undo"${past.length ? "" : " disabled"}>Undo</button>${more}</div>`
      + (flat() ? `<div class="bn" style="--n:${n}"><span></span>${Array.from({ length: n }, (_, j) => `<i data-n="${first() + j}" class="${j % 4 ? "" : "q"}">${j % 16 + 1}</i>`).join("")}</div><div id="bg" style="--n:${n}">${k.pads.map((q, i) => { const m = snd(i); return `<div class="br${i === U.sel ? " sel" : ""}${m ? "" : " no"}${muted(i) ? " mu" : ""}" data-r="${i}"><button class="bl" data-p="${i}"><i>${i + 1}</i><span>${m ? esc(m.name) : q ? "Missing sound" : "Empty"}</span>${m ? X.spark(m) : ""}</button><div class="bs">${cells(i, 0, n, 0)}</div></div>`; }).join("")}</div>`
        : `<div id="bk4">${ORD.map((i) => { const m = snd(i); return `<button data-p="${i}" class="${i === U.sel ? "sel" : ""}${m ? "" : " no"}${muted(i) ? " mu" : ""}"><i>${m ? `<b>${esc(m.name)}</b>` : pad(i) ? "<b>Missing sound</b>" : "<b></b>"}${i + 1}</i>${m ? X.spark(m) : ""}<s>${ticks(p.r[i])}</s></button>`; }).join("")}</div>`)
      + (W ? `<div class="bln" id="bln" style="--n:${n}"></div><aside id="bsd"></aside>` : flat() ? `<div id="bkn"></div>` : `<div id="b16"></div>`) + (U.swap && !W ? `<div id="bov"></div>` : "");
    lay(); for (let i = 0; i < 16; i++) paint(i); part(); const s = P.querySelector("#bsw"); if (s) s.scrollTop = sc; if (seen) mark(seen); heads();
  }
  const KN = [["pit", "Tune", -24, 24, 1, 0], ["dec", "Decay", 0, 1, .001, 1], ["pun", "Punch", 0, 100, 1, 0], ["cut", "Filter", 0, 1, .001, 1], ["pan", "Pan", -100, 100, 1, 0], ["vol", "Level", -36, 12, .5, 0]];
  const D = { of: (v) => v ? Math.log(v / 20) / Math.log(150) : 1, to: (x) => x > .995 ? 0 : Math.round(20 * Math.pow(150, x)) }, F = { of: (v) => Math.log(v / 60) / Math.log(OPEN / 60), to: (x) => x > .995 ? OPEN : Math.round(60 * Math.pow(OPEN / 60, x)) };
  const show = { pit: (v) => (v > 0 ? "+" : "") + v + " st", dec: (v) => v ? v + " ms" : "Full", pun: (v) => v + " %", cut: (v) => v >= OPEN * .99 ? "Open" : v >= 1000 ? (v / 1000).toFixed(1) + " kHz" : Math.round(v) + " Hz", pan: (v) => v ? Math.abs(v) + (v < 0 ? " L" : " R") : "C", vol: (v) => (v > 0 ? "+" : "") + v.toFixed(1) + " dB" };
  const knobs = () => `<div class="bks${pad(U.sel) ? "" : " off"}">${KN.map(([k, t, a, z, s, d]) => X.kb("b-" + k, "bo-" + k, t, a, z, s, d)).join("")}</div>`;
  function vals() { const p = pad(U.sel) || { pit: 0, pan: 0, vol: 0 }, t = tone(U.sel); for (const [k] of KN) { const e = $("#b-" + k); if (!e) return; const v = k in t ? t[k] : p[k]; e.value = k === "dec" ? D.of(v) : k === "cut" ? F.of(v) : v; e.disabled = !pad(U.sel); X.bar(e, { vol: .75, pit: .5, pan: .5 }[k] ?? 0); const o = $("#bo-" + k); if (!o.firstElementChild) o.textContent = show[k](v); } }
  // liknande ljud: utgår från det ljud som låg på padden när man valde den, så att listan står still medan man provar
  function alike() {
    const i = U.sel; if (!U.from || U.from.i !== i || U.from.kit !== S.kit) U.from = { i, kit: S.kit, id: snd(i)?.id }; const a = S.all.find((m) => m.id === U.from.id); if (a) return [a, ...S.all.filter((m) => m !== a && m.kind === a.kind).map((m) => [DSP.like(a, m), m]).sort((x, y) => y[0] - x[0]).slice(0, 40).map((x) => x[1])];
    const sh = S.all.filter((m) => m.kind !== "loop").sort((x, y) => y.t - x.t); return [...sh.filter((m) => m.type === TYPES[i]), ...sh.filter((m) => m.type !== TYPES[i])].slice(0, 60);
  }
  const swaps = () => { const c = pad(U.sel)?.s, a = S.all.find((m) => m.id === (alike(), U.from.id)); return `<div id="bsw">${alike().map((m) => `<button data-s="${m.id}" class="${m.id === c ? "on" : ""}"><span>${esc(m.name)}<small>${m === a ? "Started here" : a ? Math.max(1, DSP.like(a, m)) + " % alike" : esc(m.type)}</small></span>${X.spark(m)}</button>`).join("") || "<p>Add sounds to your library first.</p>"}</div>`; };
  // delarna som hör till den valda padden
  function part() {
    const i = U.sel, m = snd(i), nm = m ? esc(m.name) : pad(i) ? "Missing sound" : "Empty pad", ed = `<button class="k" data-b="edit"${m ? "" : " disabled"}>Edit</button>`, ln = `<select class="in" id="bt-lane" aria-label="What a drag on a step changes">${opt(LANES.map((t, l) => [l, t]), U.lane)}</select>`, n = Math.min(shown(), len());
    const l = P.querySelector("#bln"); if (l) { l.innerHTML = `<div class="lt">${LANES.map((t, k) => `<button class="${k === U.lane ? "on" : ""}" data-ln="${k}">${t}</button>`).join("")}</div><div class="bs" data-r="${i}">${cells(i, -1, n, 1)}</div>`; }
    const s = P.querySelector("#bsd"); if (s) s.innerHTML = `<div class="bar"><h3>Pad ${i + 1}</h3><span class="sp"></span>${ed}<button class="ib" data-b="sup" aria-label="Previous similar sound">${X.ic("up")}</button><button class="ib" data-b="sdn" aria-label="Next similar sound">${X.ic("down")}</button></div><div class="bnm"><b title="${nm}">${nm}</b><small>${m ? esc(X.about(m)) : "Pick a sound below"}</small></div><div class="bwv">${m ? X.spark(m) : ""}</div>${knobs()}<div class="bar"><h3>${m ? "Similar" : "Sounds"}</h3><p>${m ? "Tap to try it on the pad" : "Tap to put it on the pad"}</p></div>${swaps()}`;
    const q = P.querySelector("#b16"); if (q) q.innerHTML = `<div class="bar"><b>${nm}</b><span class="sp"></span>${ln}<button class="k${U.swap ? " hi" : ""}" data-b="swap" aria-pressed="${U.swap}">${pad(i) ? "Swap" : "Pick"}</button>${ed}</div><div class="b4" data-r="${i}">${cells(i, -1, 16, 2)}</div>${knobs()}`;
    const g = P.querySelector("#bkn"); if (g) g.innerHTML = `<div class="bst"><button class="k${U.swap ? " hi" : ""}" data-b="swap" aria-pressed="${U.swap}">${pad(i) ? "Swap" : "Pick"}</button>${ed}</div>${knobs()}`;
    const v = P.querySelector("#bov"); if (v) v.innerHTML = `<div class="bar"><h3>Pad ${i + 1}</h3><p>${m ? "Similar sounds. Tap to try one" : "Tap a sound to put it on the pad"}</p><span class="sp"></span><button class="k" data-b="swap">Done</button></div>${swaps()}`;
    paint(i); vals(); heads(); if (seen) mark(seen);
  }
  // välja en rad bygger aldrig om det man håller fingret på: annars tappar iPad och iPhone bort beröringen
  function pick(i) { if (i === U.sel || !U.on) return; U.sel = i; P.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel")); P.querySelector(`.br[data-r="${i}"]`)?.classList.add("sel"); P.querySelector(`#bk4 [data-p="${i}"]`)?.classList.add("sel"); lay(); part(); }

  // ---- fingret på stegen. Tryck sätter eller tar bort, drag i sidled målar, drag uppåt eller nedåt ändrar värdet
  let ges = null, rep = null;
  // håll inne ett steg (eller högerklicka): 1, 2, 3 eller 4 slag i steget. Man kan dra till valet och släppa, eller släppa och trycka
  function ask(i, j, c) {
    shut(); const s = pat().r[i][j]; if (!s) return; $("#ts").hidden = true; const o = P.getBoundingClientRect(), r = c.getBoundingClientRect(), W = 194, y = r.top - o.top - 56; rep = { i, j, el: document.createElement("div") }; rep.el.id = "brp"; rep.el.setAttribute("role", "group"); rep.el.setAttribute("aria-label", "Hits in this step");
    rep.el.innerHTML = [1, 2, 3, 4].map((n) => `<button data-rp="${n}" class="${(s[4] || 1) === n ? "at" : ""}" aria-label="${n === 1 ? "One hit" : n + " hits"}">${"<i></i>".repeat(n)}</button>`).join(""); rep.el.style.left = clamp(r.left - o.left + r.width / 2 - W / 2, 6, o.width - W - 6) + "px"; rep.el.style.top = (y < 4 ? r.bottom - o.top + 8 : y) + "px"; P.append(rep.el);
  }
  function shut() { rep?.el.remove(); rep = null; }
  function times(n) { const { i, j } = rep, s = pat().r[i][j]; shut(); if (!s) return; if (n > 1) s[4] = n; else s.length = 4; paint(i); save(); if (!G) { const t = X.ctx().currentTime + .02; load(i).then(() => hits(0, [s[0], s[1], 100, 0, s[4]]).forEach((d) => fire(i, s, t + d))); } }
  const held = new Map(), RNG = [[1, 127], [-12, 12], [0, 100], [-50, 50]];
  function put(i, j, on) { const r = pat().r[i]; if (on === !!r[j]) return false; if (on) r[j] = [STD, 0, 100, 0]; else delete r[j]; paint(i); return true; }
  P.addEventListener("pointerdown", (e) => {
    if (e.button) return; if (rep) { e.preventDefault(); const n = +e.target.closest("[data-rp]")?.dataset.rp; return n ? times(n) : shut(); } const c = e.target.closest("[data-c]"), p = e.target.closest("[data-p]"); if (p) { e.preventDefault(); document.activeElement?.blur?.(); held.set(e.pointerId, +p.dataset.p); return void tap(+p.dataset.p); } if (!c || c.tagName === "U" || ges) return; e.preventDefault(); X.ctx();
    const i = +c.closest("[data-r]").dataset.r, j = +c.dataset.c, l = +c.dataset.l < 0 ? U.lane : 0; if (zooming() && i !== U.sel) return pick(i); pick(i); const had = !!pat().r[i][j], ln = !!c.closest("#bln"); if (ln && !had) return; snap(); ges = { id: e.pointerId, i, j, l, had, ln, x: e.clientX, y: e.clientY, h: Math.max(90, c.clientHeight), box: c.getBoundingClientRect(), mode: ln ? "abs" : "" };
    if (!had) { put(i, j, true); if (!G) load(i).then(() => fire(i, [STD, 0, 100, 0])); } ges.v = pat().r[i][j][l]; if (ln) return move(e); const g = ges; g.t = setTimeout(() => { if (ges === g && !g.mode) { g.mode = "hold"; ask(i, j, c); } }, 360);
  });
  P.addEventListener("contextmenu", (e) => { const c = e.target.closest(".c"); if (!c) return; e.preventDefault(); if (ges) return; const i = +c.closest("[data-r]").dataset.r, j = +c.dataset.c; pick(i); snap(); if (!pat().r[i][j]) { put(i, j, true); save(); } ask(i, j, P.querySelector(`#bg [data-r="${i}"] [data-c="${j}"],.b4 [data-c="${j}"]`)); });
  function move(e) {
    if (!ges || e.pointerId !== ges.id) return; const g = ges, dx = e.clientX - g.x, dy = e.clientY - g.y, r = pat().r[g.i], [a, z] = RNG[g.l]; if (g.mode === "hold") { const o = rep && [...rep.el.children].find((x) => { const q = x.getBoundingClientRect(); return e.clientX >= q.left && e.clientX < q.right && e.clientY >= q.top - 10 && e.clientY <= q.bottom + 6; }); g.rp = o ? +o.dataset.rp : 0; rep?.el.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === o)); return; } if (!g.mode) { if (Math.hypot(dx, dy) < 7) return; g.mode = Math.abs(dy) > Math.abs(dx) ? "val" : "paint"; }
    if (g.mode === "val") { r[g.j][g.l] = Math.round(clamp(g.v - dy / g.h * (z - a) * .9, a, z)); return paint(g.i); }
    const o = document.elementFromPoint(e.clientX, g.mode === "abs" ? g.box.top + g.box.height / 2 : e.clientY)?.closest?.("[data-c]"); if (!o || o.tagName === "U" || +o.closest("[data-r]")?.dataset.r !== g.i) return; const j = +o.dataset.c;
    if (g.mode === "abs") { if (r[j]) { r[j][g.l] = Math.round(clamp(a + (1 - (e.clientY - g.box.top) / g.box.height) * (z - a), a, z)); paint(g.i); } } else { if (!g.did) { g.did = true; if (g.had) put(g.i, g.j, false); } put(g.i, j, !g.had); }
  }
  addEventListener("pointermove", move);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, (e) => { if (held.has(e.pointerId)) { up(held.get(e.pointerId)); held.delete(e.pointerId); } if (!ges || e.pointerId !== ges.id) return; const g = ges; ges = null; clearTimeout(g.t); if (g.mode === "hold" && g.rp && rep) return times(g.rp); if (!g.mode && g.had && t === "pointerup") put(g.i, g.j, false); save(); });

  // ---- knappar
  async function swap(m) { if (!m) return; const i = U.sel; K.set(i, m, true); await load(i); if (!G || !pat().r[i] || !Object.keys(pat().r[i]).length) fire(i, [STD, 0, 100, 0]); }
  const along = (d) => { const l = alike(), i = l.findIndex((m) => m.id === pad(U.sel)?.s); swap(l[clamp(i + d, 0, l.length - 1)]); };
  function act(b) {
    if (b === "play") return play(); if (b === "new") return K.make(); if (!now()) return;
    if (b === "rec") { U.rec = !U.rec; if (U.rec) { snap(); if (!G) play(); } return heads(); } if (b === "roll") { U.roll = !U.roll; return heads(); } if (b === "undo") return undo(); if (b === "fill") return K.fill();
    if (b === "mute") { const m = now().mute, i = m.indexOf(U.sel); i < 0 ? m.push(U.sel) : m.splice(i, 1); if (i < 0) for (const v of live) if (v.i === U.sel) quiet(v, X.ctx().currentTime + .004); save(); P.querySelectorAll(`.br[data-r="${U.sel}"],#bk4 [data-p="${U.sel}"]`).forEach((x) => x.classList.toggle("mu", i < 0)); return heads(); }
    if (b === "zoom") { U.zoom = !U.zoom; mind(); return draw(); } if (b === "swap") { U.swap = !U.swap; return draw(); } if (b === "prev") return pick(Math.max(0, U.sel - 1)); if (b === "next") return pick(Math.min(15, U.sel + 1)); if (b === "sup") return along(-1); if (b === "sdn") return along(1);
    if (b === "edit") { const m = snd(U.sel); if (!m) return; U.mine = false; leave(); X.edit(m); }
  }
  for (const x of [P, HD, RL]) x.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset; if (d.b) return act(d.b); if (d.s) return swap(S.all.find((m) => m.id === d.s)); if (d.pt) { U.cur = +d.pt; U.page = 0; if (G && !log.length) G.p = U.cur; return draw(); } if (d.pg) { U.page = +d.pg; return draw(); } if (d.two) { U.two = d.two === "1"; U.page = 0; mind(); return draw(); } if (d.vw) { U.view = d.vw; mind(); return draw(); } if (d.ln) { U.lane = +d.ln; part(); } });
  const typed = (el, n) => { el.value = el.id === "b-dec" ? D.of(clamp(n, 20, 3000)) : el.id === "b-cut" ? F.of(clamp(n, 60, OPEN)) : n; };
  X.knobs(P, () => !!pad(U.sel), () => {}, typed); P.addEventListener("focusout", (e) => { if (e.target.className === "ty") setTimeout(vals); });
  P.addEventListener("input", (e) => { const k = e.target.id.slice(2), p = pad(U.sel); if (!p || !e.target.id.startsWith("b-")) return; const v = +e.target.value; if (k in show && k in p) { p[k] = v; K.save(kit()); } else if (k in show) { now().snd[U.sel] = { ...tone(U.sel), [k]: k === "dec" ? D.to(v) : k === "cut" ? F.to(v) : v }; save(); } vals(); });
  function change(e) {
    const v = e.target.value, i = e.target.id, b = now(); if (i === "bt-kit") { stop(); if (v === "+") K.make(); else K.show(v); return; } if (!b) return;
    if (i === "bt-bpm" || i === "bt-sw") { const n = parseFloat(v.replace(",", ".")); if (isFinite(n)) { if (i === "bt-bpm") b.bpm = clamp(Math.round(n * 10) / 10, 40, 240); else b.sw = clamp(Math.round(n), 50, 75); save(); } e.target.blur(); return heads(); }
    if (i === "bt-bars") { snap(); const p = pat(), o = p.bars; p.bars = +v; if (p.bars > o && !p.r.some((r) => Object.keys(r).some((k) => k >= o * 16))) for (const r of p.r) for (let n = o * 16; n < p.bars * 16; n++) if (r[n % (o * 16)]) r[n] = [...r[n % (o * 16)]]; save(); return draw(); }   // längre: det som redan finns upprepas
    if (i === "bt-lane") { U.lane = +v; return part(); } if (i === "bt-out") { e.target.value = ""; return v && send(v); }
    if (i === "bt-more") { e.target.value = ""; if (v === "fill") return K.fill(); snap(); if (v[0] === "c" && v !== "clr") { b.pat[+v[1]] = JSON.parse(JSON.stringify(pat())); toast(`${ABC[U.cur]} is copied to ${ABC[+v[1]]}`); } if (v === "clr") { pat().r = pat().r.map(() => ({})); toast(`Pattern ${ABC[U.cur]} is empty`, undo); } if (v === "row") pat().r[U.sel] = {}; save(); draw(); }
  }
  P.addEventListener("change", change); HD.addEventListener("change", change); HD.addEventListener("keydown", (e) => { if (e.target.tagName !== "INPUT") return; e.stopPropagation(); if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ""; e.target.blur(); } if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); e.target.value = parseFloat(e.target.value) + (e.key === "ArrowUp" ? 1 : -1); const b = now(), n = +e.target.value; if (e.target.id === "bt-bpm") b.bpm = clamp(n, 40, 240); else b.sw = clamp(n, 50, 75); e.target.value = e.target.id === "bt-bpm" ? b.bpm : b.sw; save(); } });
  function press(e) {   // mellanslag spelar, pilarna väljer pad; bokstäverna spelar paddarna (kit.js)
    if (!U.on) return false; if ((e.metaKey || e.ctrlKey) && e.key === "z") { e.preventDefault(); undo(); return true; } if (e.metaKey || e.ctrlKey || e.altKey) return true; if (e.key === " ") { e.preventDefault(); if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur(); if (!e.repeat) play(); return true; } if (e.target.type === "range") return false;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); pick(clamp(U.sel + (e.key === "ArrowUp" ? -1 : 1), 0, 15)); return true; } if (e.key === "Escape" && rep) { shut(); return true; } if (e.key === "Escape" && U.swap) { U.swap = false; draw(); return true; } return false;
  }

  // ---- in och ut ur Beat
  function enter() { if (U.on) return; X.shut(); U.on = true; U.mine = !S.kit; $("#app").classList.add("bt"); P.hidden = false; X.tabs(); if (!S.kit && S.kits.length) { let id = null; try { id = JSON.parse(localStorage.getItem("beat"))?.kit; } catch {} K.show(S.kits.some((k) => k.id === id) ? id : S.kits[0].id); } else refresh(); }
  function leave() { if (!U.on) return; stop(); U.on = false; U.swap = U.roll = false; mind(); down.clear(); $("#app").classList.remove("bt"); P.hidden = true; P.innerHTML = ""; X.tabs(); if (U.mine && S.kit) K.show(null); else X.draw(); }
  let last = null; function refresh() { if (!U.on) return; if (last !== S.kit) { last = S.kit; past = []; U.page = 0; U.sel = 0; U.from = null; mind(); } if (ges || rep) return; draw(); all(); }
  const hit = (i, v) => { if (!U.on) return false; tap(i, clamp(Math.round(127 * Math.pow(v, 1 / 1.5) * (v === 1 ? STD / 127 : 1)), 1, 127)); return true; }, let_ = (i) => { if (!U.on) return false; up(i); return true; };
  let sz = ""; new ResizeObserver(() => { const s = P.clientWidth + "x" + P.clientHeight; if (U.on && s !== sz) { sz = s; draw(); } }).observe(P);
  return { enter, leave, refresh, tidy, flush, key: press, hit, up: let_, copied, play, stop, bounce, midi, send, tap, pick, now, U, save, get playing() { return !!G; }, get live() { return live; }, get seen() { return seen; } };
}

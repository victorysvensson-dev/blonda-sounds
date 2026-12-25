// BLONDA SOUNDS som plugg (Sources/Plug) och MIDI in i appen.
// PLUGAUDIO ser ut som den lilla del av Web Audio som sidan använder, men skickar ljudet till pluggens motor, så att allt hörs på spåret i Logic.
// PLUG är raden längst ner: vad MIDI spelar. KEYS = ett ljud över hela klaviaturen, PADS = ett kit på C1 till D#2.
function PLUGAUDIO(nat, send) {
  let n = 0, pk = 0; const live = new Map(), sent = new WeakMap();
  const param = (v, ch) => { const p = { get value() { return v; }, set value(x) { v = x; ch(); }, setTargetAtTime: (x) => { if (x === 0) p.quiet = true; }, cancelScheduledValues() {} }; return p; };
  // ett ljud ur biblioteket läser pluggen själv; ett redigerat ljud skickas över en gång
  async function key(b) {
    if (b.lib) return b.lib; if (sent.has(b)) return sent.get(b);
    const k = "pcm" + ++pk, p = (async () => { const ch = Math.min(2, b.numberOfChannels), t = await send(new Blob([...Array(ch).keys()].map((i) => b.getChannelData(i)))); await nat("pcm", { k, t, ch }); return k; })(); sent.set(b, p); return p;
  }
  const chain = (s) => { let g = 1, p = 0; for (let x = s.to; x && x.kind; x = x.to) { if (x.kind === "g") g *= x.gain.value; if (x.kind === "p") p = x.pan.value; } return { gain: g, pan: p, rate: s.playbackRate.value, loop: s.loop }; };
  const node = (o) => { o.connect = (x) => { o.to = x; return x; }; return o; }, all = () => live.forEach((s) => s.push());
  addEventListener("pagehide", () => live.forEach((s) => nat("stop", { v: s.v })));
  window.soundsEnd = (l) => l.forEach((v) => { const s = live.get(v); if (s) { live.delete(v); s.onended?.(); } });
  return {
    state: "running", resume() {}, get currentTime() { return performance.now() / 1000; }, outputLatency: 0, baseLatency: 0, destination: {},
    createGain: () => node({ kind: "g", gain: param(1, all) }), createStereoPanner: () => node({ kind: "p", pan: param(0, all) }),
    createBufferSource() {
      let loop = false, gone = false, on = false; const s = node({ buffer: null, onended: null, v: ++n, get loop() { return loop; }, set loop(x) { loop = x; s.push(); }, push() { if (on && !gone) nat("set", { v: s.v, ...chain(s) }); } }); s.playbackRate = param(1, () => s.push());
      s.start = async (at, from = 0, dur = 0) => { live.set(s.v, s); try { const k = await key(s.buffer); if (gone) return; on = true; await nat("play", { v: s.v, k, from, dur, ...chain(s) }); } catch { soundsEnd([s.v]); } };
      s.stop = (t = 0) => { gone = true; nat("stop", { v: s.v, s: Math.max(.004, Math.min(.05, t - performance.now() / 1000)) }); setTimeout(() => soundsEnd([s.v]), 60); };
      return s;
    },
  };
}
function PLUG(X) {
  const { S, H, nat, toast, esc, uid } = X, ON = !!window.__plugin, nn = DSP.nn;   // C3 = 60, som Logic och Live visar det
  const MODES = { shot: "One-shot", hold: "Hold", loop: "Loop" }; let P = { mode: "keys", follow: true, key: null, kit: null }, par = [0, 0, 60, 0], el = null, sent = "", quiet = false, miss = 0, on = [];
  const own = (m) => m.note && (!DSP.DRUM.has(m.type)) ? m.note.midi + (Math.abs(m.note.cents) > 4 ? m.note.cents / 100 : 0) : null;   // ljudets egen ton: C på klaviaturen blir C
  const asKey = (m) => ({ s: m.id, name: m.name, own: own(m), root: own(m) ?? 60, mode: m.kind === "loop" ? "loop" : m.dur > 1.2 && !DSP.DRUM.has(m.type) ? "hold" : "shot", mono: false });
  let t = 0; const push = () => { draw(); clearTimeout(t); t = setTimeout(() => { const j = JSON.stringify(P); if (j !== sent) { sent = j; nat("prog", { json: j }); } }, 60); };
  // det man väljer i biblioteket spelas direkt av MIDI, om inte Lock är på
  const sound = (m) => { if (!ON || quiet || !P.follow || S.kit || P.key?.s === m.id && P.mode === "keys") return; P.key = asKey(m); P.mode = "keys"; push(); };
  const kit = (k) => { if (!ON || quiet || !k || (!P.follow && P.kit?.id !== k.id)) return; P.kit = { id: k.id, name: k.name, pads: k.pads.map((p) => p && { ...p }) }; if (P.follow) P.mode = "pads"; push(); };
  const saved = (k) => { if (ON && P.kit?.id === k.id) kit(k); };
  const LBL = [["Volume", -60, 12, .5, (v) => (v > 0 ? "+" : "") + v.toFixed(1) + " dB"], ["Attack", 0, 2000, 1, (v) => Math.round(v) + " ms"], ["Release", 2, 5000, 1, (v) => Math.round(v) + " ms"], ["Tune", -24, 24, 1, (v) => (v > 0 ? "+" : "") + Math.round(v * 100) / 100 + " st"]];
  const sl = { to: (i, x) => i === 1 || i === 2 ? LBL[i][1] + (LBL[i][2] - LBL[i][1]) * x ** 3 : LBL[i][1] + (LBL[i][2] - LBL[i][1]) * x, of: (i, v) => { const x = (v - LBL[i][1]) / (LBL[i][2] - LBL[i][1]); return i === 1 || i === 2 ? Math.cbrt(x) : x; } };
  function draw() {
    if (!el) return; const k = P.key, pads = P.mode === "pads", name = pads ? P.kit?.name : k?.name;
    el.querySelectorAll("[data-pm]").forEach((b) => b.classList.toggle("on", b.dataset.pm === P.mode)); const nm = el.querySelector("b"); nm.textContent = name || (pads ? "Open a kit" : "Pick a sound"); nm.title = name || "";
    el.querySelector("i").textContent = miss ? miss === 1 ? "1 sound is loading or missing" : miss + " sounds are loading or missing" : !name ? "" : pads ? "C1 to D#2" : k.root === 60 ? "Root C3" : "Root " + nn(Math.round(k.root));
    el.querySelectorAll("[data-k]").forEach((x) => { x.hidden = pads || !k; }); if (k) { const r = el.querySelector("#p-root"), o = k.own ?? null; r.innerHTML = (o === null ? "" : `<option value="own">Its own note, ${nn(Math.round(o))}</option>`) + Array.from({ length: 61 }, (_, i) => `<option value="${i + 36}">${nn(i + 36)}</option>`).join(""); r.value = o !== null && k.root === o ? "own" : String(Math.round(k.root)); el.querySelector("#p-mode").value = k.mode; const m = el.querySelector("#p-mono"); m.classList.toggle("on", !!k.mono); m.setAttribute("aria-pressed", !!k.mono); }
    const l = el.querySelector("#p-lock"); l.classList.toggle("on", !P.follow); l.setAttribute("aria-pressed", !P.follow); vals();
  }
  const vals = () => { if (el) LBL.forEach((x, i) => { const e = el.querySelector("#p-" + i); if (document.activeElement !== e || !e.matches(":active")) e.value = sl.of(i, par[i]); e.nextElementSibling.textContent = x[4](par[i]); e.style.setProperty("--p", sl.of(i, par[i]) * 100 + "%"); }); };
  function build() {
    el = document.createElement("section"); el.id = "pl"; el.setAttribute("aria-label", "What MIDI plays");
    el.innerHTML = `<div class="seg"><button class="k" data-pm="keys" title="MIDI plays the sound across the keyboard">Keys</button><button class="k" data-pm="pads" title="MIDI plays the pads, C1 to D#2">Pads</button></div><div class="pn"><b></b><i></i></div>
<select class="in" id="p-root" data-k aria-label="Root note" title="The key that plays the sound as it is"></select><select class="in" id="p-mode" data-k aria-label="How a note plays" title="One-shot plays to the end. Hold and Loop stop when the key is let go">${Object.entries(MODES).map(([v, x]) => `<option value="${v}">${x}</option>`).join("")}</select><button class="k" id="p-mono" data-k title="One note at a time">Mono</button><span class="sp"></span>
${LBL.map((x, i) => `<label class="pr"><span class="lb">${x[0]}</span><input type="range" id="p-${i}" min="0" max="1" step="0.001" aria-label="${x[0]}" title="Double-click to reset"><output></output></label>`).join("")}<button class="k" id="p-lock" title="Lock what MIDI plays, so you can browse without changing it">Lock</button>`;
    document.body.classList.add("pg"); document.body.insertBefore(el, X.$("#gh"));
    el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.pm) { if (b.dataset.pm === "pads" && !P.kit) { const k = X.kits().now() || S.kits[0]; if (!k) return toast("Make a kit first, under Kits"); P.kit = { id: k.id, name: k.name, pads: k.pads.map((p) => p && { ...p }) }; } if (b.dataset.pm === "keys" && !P.key && S.sel) P.key = asKey(S.sel); P.mode = b.dataset.pm; push(); } if (b.id === "p-mono") { P.key.mono = !P.key.mono; push(); } if (b.id === "p-lock") { P.follow = !P.follow; push(); } });
    el.addEventListener("change", (e) => { const v = e.target.value; if (e.target.id === "p-root") { P.key.root = v === "own" ? P.key.own : +v; push(); } if (e.target.id === "p-mode") { P.key.mode = v; push(); } });
    el.addEventListener("input", (e) => { if (e.target.type !== "range") return; const i = +e.target.id.slice(2); let v = sl.to(i, +e.target.value); v = Math.round(v / LBL[i][3]) * LBL[i][3]; par[i] = v; vals(); nat("param", { i, x: v }); });
    el.addEventListener("dblclick", (e) => { if (e.target.type !== "range") return; const i = +e.target.id.slice(2); par[i] = [0, 0, 60, 0][i]; e.target.blur(); vals(); nat("param", { i, x: par[i] }); });
    draw();
  }
  // projektet öppnas: visa det som är sparat, utan att ändra något
  function take(j) { let o = null; try { o = JSON.parse(j); } catch {} if (!o || !(o.key || o.kit)) return; sent = j; P = { mode: o.mode === "pads" ? "pads" : "keys", follow: o.follow !== false, key: o.key || null, kit: o.kit || null }; quiet = true; if (P.mode === "pads") { if (S.kits.some((k) => k.id === P.kit?.id)) X.kits().show(P.kit.id); } else { const m = S.all.find((x) => x.id === P.key?.s); if (m && S.sel !== m) X.select(m); } quiet = false; draw(); }
  window.soundsProg = take; window.soundsParams = (l) => { par = l; vals(); }; window.soundsMissing = (n) => { miss = n; draw(); };
  const ready = async () => { let r; try { r = await nat("getprog"); } catch { return; } par = r.params; take(r.json); draw(); nat("page", { s: `${document.querySelector("#ver").textContent} ${P.mode} ${P.key?.s || P.kit?.id || ""}` }); }; if (ON) window.soundsReady = ready;
  // toner som låter just nu tänds på paddarna
  const light = () => { if (P.mode !== "pads" || S.kit !== P.kit?.id) return; for (let i = 0; i < 16; i++) document.querySelector(`#pd [data-p="${i}"]`)?.classList.toggle("hit", on.includes(36 + i) || X.kits().live.has(i)); };
  window.soundsNotes = (l) => { on = l; light(); el?.classList.toggle("sig", l.length > 0); };

  // ---- appen: anslutna klaviaturer och pads spelar det öppna kitet, annars det valda ljudet
  const keys = new Map();
  window.soundsMidi = async (st, d1, d2) => {
    const c = st & 0xf0, down = c === 0x90 && d2 > 0, up = c === 0x80 || (c === 0x90 && !d2); if (ON) return; if (c === 0xb0 && (d1 === 123 || d1 === 120)) { for (const v of keys.values()) off(v); keys.clear(); return; }
    if (S.kit) { const i = d1 - 36; if (i < 0 || i > 15) return; if (down) X.kits().hit(i, Math.pow(d2 / 127, 1.5)); if (up) X.kits().up(i); return; }
    if (up) { const v = keys.get(d1); if (v) { keys.delete(d1); if (v.hold) off(v); } return; } if (!down || !S.sel) return;
    const m = S.sel, k = asKey(m), v = { hold: k.mode !== "shot" }; const old = keys.get(d1); if (old) off(old); keys.set(d1, v); let b; try { b = await X.buffer(m); } catch { return; } if (keys.get(d1) !== v && v.hold) return;
    X.stop(); const a = X.ctx(), s = a.createBufferSource(), g = a.createGain(); s.buffer = b; s.loop = k.mode === "loop"; s.playbackRate.value = Math.pow(2, (d1 - k.root) / 12); g.gain.value = Math.pow(d2 / 127, 1.5); s.connect(g).connect(a.destination); s.start(); v.s = s; v.g = g; v.a = a;
  };
  const off = (v) => { if (!v.s) return; v.g.gain.setTargetAtTime(0, v.a.currentTime, .02); v.s.stop(v.a.currentTime + .15); };
  return { ON, build, ready, sound, kit, saved, light, asKey, get P() { return P; } };
}

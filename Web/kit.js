// BLONDA SOUNDS – kits: 16 pads som pekar på ljud i biblioteket. Sparas av sig själva, en fil per kit (_Library/kits/<id>.json).
// Pad 1 ligger nere till vänster, som på en MPC. Tangenterna ZXCV, ASDF, QWER och 1234 spelar dem.
function KITS(X) {
  const { $, S, H, nat, toast, esc, uid } = X, P = $("#kt"), ORD = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3], KEYS = "ZXCVASDFQWER1234", MODES = { shot: "One-shot", hold: "Hold", loop: "Loop" };
  const now = () => S.kits.find((k) => k.id === S.kit), snd = (p) => p && S.all.find((m) => m.id === p.s), pad = (s) => ({ s, vol: 0, pit: 0, pan: 0, mode: "shot", choke: 0 });
  let at = 0, put = false; const bufs = new Map(), live = new Map();
  // ---- spara: strax efter sista ändringen; under tiden får en omläsning av mappen inte skriva över
  const wait = new Map();
  function save(k) { k.u = Date.now(); X.nav(); if (wait.has(k.id)) clearTimeout(wait.get(k.id)); else X.hold(1); wait.set(k.id, setTimeout(async () => { wait.delete(k.id); try { if (H) { if (S.kits.includes(k)) await nat("kit", { json: JSON.stringify(k) }); } else await X.put({ id: "_kits", kits: S.kits }); } catch (e) { toast("The kit was not saved: " + (e.message || e)); } X.hold(-1); }, 250)); }
  const flush = async () => { while (wait.size) await new Promise((r) => setTimeout(r, 60)); };
  function make(name, ids = []) { let i = 1; while (!name && S.kits.some((k) => k.name === "Kit " + i)) i++; const k = { id: uid(), name: name || "Kit " + i, t: Date.now(), pads: Array.from({ length: 16 }, (_, j) => ids[j] ? pad(ids[j]) : null) }; S.kits.push(k); save(k); show(k.id); return k; }
  async function drop(k) { S.kits = S.kits.filter((x) => x !== k); if (S.kit === k.id) show(null); if (H) await nat("kitdel", { id: k.id }); else await X.put({ id: "_kits", kits: S.kits }); X.draw(); toast("Deleted " + k.name, () => { S.kits.push(k); save(k); show(k.id); }); }
  function show(id) { hush(); S.kit = id && S.kits.some((k) => k.id === id) ? id : null; at = 0; put = false; bufs.clear(); $("main").classList.toggle("kt", !!S.kit); P.hidden = !S.kit; X.draw(); now()?.pads.forEach((p) => p && load(p)); }
  // ---- spela
  async function load(p) { const m = snd(p); if (!m) return null; const key = m.id + ":" + (m.v || 0); if (!bufs.has(key)) bufs.set(key, X.buffer(m).catch(() => { bufs.delete(key); return null; })); return bufs.get(key); }
  const cell = (i) => P.querySelector(`[data-p="${i}"]`), off = (i, t = .008) => { const v = live.get(i); if (!v) return; live.delete(i); v.g.gain.cancelScheduledValues(v.c.currentTime); v.g.gain.setTargetAtTime(0, v.c.currentTime, t); v.s.stop(v.c.currentTime + t * 8); cell(i)?.classList.remove("hit"); }, hush = () => [...live.keys()].forEach((i) => off(i));
  const down = new Set();
  async function hit(i) {
    let p = now()?.pads[i]; if (!p) return; const c = X.ctx(), id = S.kit, snd0 = p.s; X.stop(); down.add(i); if (p.mode === "loop" && live.has(i)) return off(i);
    const b = await load(p); p = now()?.pads[i];   // en omläsning av biblioteket kan ha bytt ut kitet mot en ny kopia: samma ljud på samma pad ska ändå spela
    if (!b || S.kit !== id || p?.s !== snd0 || (p.mode === "hold" && !down.has(i))) return;
    for (const j of [...live.keys()]) if (j === i || (p.choke && now().pads[j]?.choke === p.choke)) off(j, .003);
    const s = c.createBufferSource(), g = c.createGain(), n = c.createStereoPanner(); s.buffer = b; s.loop = p.mode === "loop"; s.playbackRate.value = Math.pow(2, p.pit / 12); g.gain.value = Math.pow(10, p.vol / 20); n.pan.value = p.pan / 100; s.connect(g).connect(n).connect(c.destination); s.start();
    const v = { s, g, n, c }; live.set(i, v); cell(i)?.classList.add("hit"); s.onended = () => { if (live.get(i) === v) { live.delete(i); cell(i)?.classList.remove("hit"); } };
  }
  const up = (i) => { down.delete(i); if (now()?.pads[i]?.mode === "hold") off(i); };
  // ---- lägga ljud på pads
  function set(i, m, quiet) { const k = now(); if (!k || !m) return; const o = k.pads[i]; off(i); k.pads[i] = o ? { ...o, s: m.id } : pad(m.id); at = i; save(k); draw(); if (!quiet) { X.stop(); hit(i); down.delete(i); } }
  function fill() {
    const k = now(), was = JSON.stringify(k.pads), used = new Set(k.pads.filter(Boolean).map((p) => p.s)), shots = S.all.filter((m) => m.kind !== "loop"), L = ["Kick", "Kick", "Snare", "Clap", "Hat", "Hat", "Perc", "Perc", "Tom", "Cymbal", "Bass", "Bass", "FX", "Vocal", "Synth", "Keys"], pick = (l) => { l = l.filter((m) => !used.has(m.id)); const m = l[Math.floor(Math.random() * l.length)]; if (m) used.add(m.id); return m; }; let n = 0;
    k.pads = k.pads.map((p, i) => { if (p) return p; const m = pick(shots.filter((x) => x.type === L[i])); return m ? (n++, pad(m.id)) : null; }).map((p) => { if (p) return p; const m = pick(shots); return m ? (n++, pad(m.id)) : null; });
    if (!n) return toast("No more one-shots to fill with"); save(k); draw(); k.pads.forEach((p) => p && load(p)); toast(n + " pads filled", () => { k.pads = JSON.parse(was); save(k); draw(); });
  }
  async function wavs(k) {
    const l = k.pads.map((p, i) => [p, i]).filter(([p]) => snd(p)); if (!l.length) return toast("The kit is empty"); toast("Packing", null, 60000);
    async function* f() { for (const [p, i] of l) { const b = await load(p); if (!b) continue; const r = DSP.render(b, { ...X.NEW(), pitch: p.pit, keep: false, gain: p.vol }); yield { name: `${X.clean(k.name)}/${String(i + 1).padStart(2, "0")} ${X.clean(snd(p).name)}.wav`, blob: DSP.wav(r) }; } }
    try { const z = await ZIP.make(f()); if (await X.saveFile(X.clean(k.name) + ".zip", z)) toast(l.length + " sounds exported, one WAV per pad"); else $("#ts").hidden = true; } catch { toast("Could not export the kit"); }
  }
  // ---- rita
  function draw() {
    const k = now(); if (!k) { if (S.kit) show(null); return; } const p = k.pads[at], F = document.activeElement, typing = F?.id === "kn2" ? [F.value, F.selectionStart] : null;
    P.innerHTML = `<div class="bar"><input id="kn2" value="${esc(k.name)}" maxlength="40" aria-label="Name of the kit" spellcheck="false"><button class="k${put ? " hi" : ""}" data-k="put" aria-pressed="${put}" title="Replace what is on a pad with the selected sound">Assign</button><button class="k" data-k="rec" title="Record straight to the selected pad">Rec</button><select class="in" id="km" aria-label="More"><option value="">More</option><option value="fill">Fill empty pads</option><option value="copy">Duplicate</option><option value="wav">Export WAVs</option><option value="del">Delete kit</option></select><button class="ib" data-k="x" aria-label="Close the kit" title="Close the kit">${X.ic("x")}</button></div>
<div id="pd">${ORD.map((i) => { const q = k.pads[i], m = snd(q); return `<button data-p="${i}" class="${i === at ? "on" : ""}${m ? "" : " no"}${live.has(i) ? " hit" : ""}" aria-label="Pad ${i + 1}${m ? ", " + esc(m.name) : ", empty"}"><i>${i + 1}<em>${KEYS[i]}</em></i>${m ? X.spark(m) + `<b>${esc(m.name)}</b>` : q ? "<b>Missing sound</b>" : put ? X.ic("add") : ""}</button>`; }).join("")}</div>
<div class="rt${p ? "" : " off"}"><div class="gp"><div class="lb">${p ? `Pad ${at + 1}` : `Pad ${at + 1}, empty`}</div><div class="gk">${X.kb("k-vol", "ko-vol", "Volume", -36, 12, .5, 0)}${X.kb("k-pit", "ko-pit", "Pitch", -24, 24, 1, 0)}${X.kb("k-pan", "ko-pan", "Pan", -100, 100, 1, 0)}<div class="st"><select class="in" id="k-mode" aria-label="How the pad plays">${Object.entries(MODES).map(([v, t]) => `<option value="${v}"${p?.mode === v ? " selected" : ""}>${t}</option>`).join("")}</select><select class="in" id="k-choke" aria-label="Choke group" title="Pads in the same group cut each other off">${["Choke off", "Choke A", "Choke B", "Choke C", "Choke D"].map((t, v) => `<option value="${v}"${p?.choke === v ? " selected" : ""}>${t}</option>`).join("")}</select></div><div class="st">${p ? `<button class="k" data-k="edit">Edit</button><button class="k" data-k="clr">Clear</button>` : `<button class="k" data-k="add" title="Put the selected sound on this pad">Add sound</button>`}</div></div></div></div>`;
    if (!p) P.querySelectorAll(".rt input,.rt select").forEach((e) => { e.disabled = true; }); vals(); sync(); if (typing) { const e = $("#kn2"); e.value = typing[0]; e.focus(); e.setSelectionRange(typing[1], typing[1]); }
  }
  // Edit öppnar och stänger med samma knapp
  const editing = () => { const m = snd(now()?.pads[at]); return !!m && S.tab === "edit" && S.sel === m; }, sync = () => { const b = P.querySelector("[data-k=edit]"); if (b) { const on = editing(); b.textContent = on ? "Close edit" : "Edit"; b.classList.toggle("hi", on); b.setAttribute("aria-pressed", on); } };
  const T = { vol: (v) => (v > 0 ? "+" : "") + v.toFixed(1) + " dB", pit: (v) => (v > 0 ? "+" : "") + v + " st", pan: (v) => v ? Math.abs(v) + (v < 0 ? " L" : " R") : "C" };
  function vals() { const p = now()?.pads[at] || pad(""); for (const k in T) { const e = $("#k-" + k); e.value = p[k]; X.bar(e, k === "vol" ? 36 / 48 : .5); const o = $("#ko-" + k); if (!o.firstElementChild) o.textContent = T[k](p[k]); } }
  const pick = (i) => { if (at === i) return; at = i; draw(); };
  P.addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-p]"); if (!b || e.button) return; e.preventDefault(); X.ctx(); const i = +b.dataset.p, k = now(); if (S.sel && put) return set(i, S.sel);   // bara när Assign är på: att nudda en tom pad markerar den, inget mer
    if (k.pads[i]) hit(i); pick(i); });
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { for (const i of [...down]) up(i); });
  P.addEventListener("input", (e) => { const n = e.target.id.slice(2), k = now(), p = k?.pads[at]; if (e.target.id === "kn2") { k.name = e.target.value.trim() || k.name; save(k); X.nav(); } else if (p && e.target.id.startsWith("k-") && n in T) { p[n] = +e.target.value; const v = live.get(at); if (v) { v.g.gain.value = Math.pow(10, p.vol / 20); v.n.pan.value = p.pan / 100; v.s.playbackRate.value = Math.pow(2, p.pit / 12); } save(k); vals(); } });
  P.addEventListener("change", (e) => { const k = now(), p = k?.pads[at], v = e.target.value; if (e.target.id === "k-mode" && p) { off(at); p.mode = v; save(k); } if (e.target.id === "k-choke" && p) { p.choke = +v; save(k); } if (e.target.id === "km") { e.target.value = ""; if (v === "fill") fill(); if (v === "copy") { const c = make(k.name + " copy"); c.pads = JSON.parse(JSON.stringify(k.pads)); save(c); draw(); c.pads.forEach((q) => q && load(q)); } if (v === "wav") wavs(k); if (v === "del") drop(k); } });
  P.addEventListener("click", (e) => { const d = e.target.closest("[data-k]")?.dataset.k, k = now(), p = k?.pads[at]; if (!d) return; if (d === "x") { put = false; return show(null); } if (d === "add") return S.sel ? set(at, S.sel) : toast("Pick a sound in the list first"); if (d === "put") { put = !put; if (put && !S.sel) toast("Pick a sound in the list, then tap a pad"); return draw(); } if (d === "rec") return X.rec(at); if (d === "clr" && p) { const i = at; off(i); k.pads[i] = null; save(k); draw(); return toast(`Pad ${i + 1} is empty`, () => { k.pads[i] = p; save(k); draw(); }); } if (d === "edit" && snd(p)) { X.edit(editing() ? null : snd(p)); sync(); } });
  P.addEventListener("keydown", (e) => { if (e.target.id === "kn2") { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") e.target.blur(); } else if (e.target.dataset.p && e.key === "Enter") { e.preventDefault(); const i = +e.target.dataset.p; put && S.sel ? set(i, S.sel) : now().pads[i] ? hit(i) : pick(i); } });
  // dra ett ljud från listan till en pad
  const over = (e) => X.own() && e.target.closest?.("[data-p]"), mark = (b) => P.querySelectorAll(".dr").forEach((x) => x !== b && x.classList.remove("dr"));
  P.addEventListener("dragover", (e) => { const b = over(e); mark(b); if (b) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; b.classList.add("dr"); } }); P.addEventListener("dragleave", (e) => { if (!P.contains(e.relatedTarget)) mark(null); });
  P.addEventListener("drop", (e) => { const b = over(e), m = S.all.find((x) => x.id === (S.drag || e.dataTransfer.getData("text/blonda"))); mark(null); if (!b || !m) return; e.preventDefault(); set(+b.dataset.p, m); });
  // tangentbordet spelar när ett kit är öppet; svarar true om tangenten togs
  function key(e, isDown) { if (!S.kit || e.metaKey || e.ctrlKey || e.altKey) return false; const i = KEYS.indexOf(e.code.replace(/^(Key|Digit)/, "")); if (i < 0 || !/^(Key|Digit)/.test(e.code)) return false; if (!isDown) { up(i); return true; } if (!e.repeat) { hit(i); if (now().pads[i]) pick(i); } return true; }
  X.knobs(P, () => !!now()?.pads[at], () => {}, (el, n) => { el.value = n; });
  // kits ur en fil eller från en annan maskin: bara det som är rimligt släpps in
  const tidy = (k, map = {}) => { if (!k || !/^[a-z0-9]+$/i.test(k.id) || !Array.isArray(k.pads)) return null; const n = (v, a, b) => Math.max(a, Math.min(b, +v || 0)); return { id: k.id, name: String(k.name || "Kit").slice(0, 40), t: +k.t || 0, u: +k.u || 0, pads: Array.from({ length: 16 }, (_, i) => { const p = k.pads[i]; return p && p.s ? { s: String(map[p.s] || p.s), vol: n(p.vol, -36, 12), pit: n(p.pit, -24, 24), pan: n(p.pan, -100, 100), mode: MODES[p.mode] ? p.mode : "shot", choke: n(p.choke, 0, 4) } : null; }) }; };
  return { make, show, draw, sync, set, hit, up, fill, key, tidy, save, flush, drop, now, live, sel: () => at };
}

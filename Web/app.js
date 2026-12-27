{
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const ic = (n) => `<svg class="i"><use href="#s-${n}"/></svg>`, VER = "0.17.1";
const S = { all: [], cols: [], kits: [], beats: [], kit: null, nav: "all", kind: "", view: "list", sim: null, sel: null, tab: "", loop: true, show: 150, e: null, undo: [], cuts: [], buf: null, v: { a: 0, b: 1 }, mod: "eq", nd: 2, cmp: false };
const NEW = () => ({ a: 0, b: 1, fi: 0, fo: 0, gain: 0, pitch: 0, keep: true, rev: false, norm: false, time: 1, fx: {}, crop: null }), isEd = () => S.tab === "edit" || S.tab === "fx", dirty = () => JSON.stringify(S.e) !== JSON.stringify(NEW());
const len = (t) => t < 10 ? t.toFixed(2) + " s" : Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0"), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---- i appen: ljuden ligger som vanliga filer i bibliotekets mapp, och Swift läser och skriver dem (Sources/Shared)
const H = window.webkit?.messageHandlers?.sounds, WR = new Set(["put", "orig", "del", "cols", "coldel", "kit", "kitdel", "beat"]); let wr = 0, wn = 0;
const nat = async (c, o = {}) => { if (!WR.has(c)) return H.postMessage({ c, ...o }); wr++; wn++; try { return await H.postMessage({ c, ...o }); } finally { wn--; } }; let APP = null;
const send = async (blob) => { const t = uid(); for (let i = 0; i < Math.max(1, blob.size); i += 3e6) { const d = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob.slice(i, i + 3e6)); }); await nat("chunk", { t, d }); } return t; };
const natPut = async (m, blob) => { wr++; wn++; try { return await natPut1(m, blob); } finally { wn--; } };   // hela vägen räknas som "sparas", även medan filen skickas i bitar
const natPut1 = async (m, blob) => { if (m.id === "_cols") return nat("cols", { json: JSON.stringify(m.cols) }); const { like, ...a } = m, ext = blob ? extOf(blob) : (m.file || "").match(/\.[^.\/]+$/)?.[0] || ".wav", o = { id: m.id, want: `${m.type}/${clean(m.name)}${ext}`, json: JSON.stringify(a) }; if (blob) o.t = await send(blob); m.file = await nat("put", o); };
const natFile = async (k) => { const o = k.endsWith(":o"), id = o ? k.slice(0, -2) : k, r = await fetch(`/__${o ? "orig" : "lib"}/${id}`); if (!r.ok) return undefined; const b = await r.blob(); if (S.far && !S.pull) far(3000); const e = (S.all.find((m) => m.id === id)?.file || ".wav").match(/\.[^.\/]+$/)?.[0] || ".wav"; return new File([b], id + (o ? "." + ({ "audio/aiff": "aif", "audio/x-aiff": "aif", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/flac": "flac", "audio/x-flac": "flac" }[b.type] || "wav") : e), { type: b.type }); };

// ---- lagring: allt ligger i webbläsaren (IndexedDB). Går den inte att öppna fungerar allt, men bara tills sidan stängs.
let db = null; const mem = new Map();
const open = H ? Promise.resolve() : new Promise((ok) => { try { const r = indexedDB.open("blonda-sounds", 1); r.onupgradeneeded = () => { r.result.createObjectStore("meta", { keyPath: "id" }); r.result.createObjectStore("file"); }; r.onsuccess = () => { db = r.result; ok(); }; r.onerror = r.onblocked = () => ok(); } catch { ok(); } });
const tx = (st, mode, f) => new Promise((ok, no) => { const t = db.transaction(st, mode), r = f(t); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); });
async function put(m, blob, asIs) { if (!asIs) m.u = Date.now(); if (H) { try { return await natPut(m, blob); } catch (e) { toast("Not saved: " + (e.message || e)); throw e; } } if (blob) mem.set(m.id, blob); if (!db) return; try { await tx(["meta", "file"], "readwrite", (t) => { t.objectStore("meta").put(m); if (blob) t.objectStore("file").put(blob, m.id); }); if (blob) mem.delete(m.id); } catch { toast("Not saved: this browser is out of space"); } }
const file = async (id) => H ? natFile(id) : mem.get(id) || (db && await tx(["file"], "readonly", (t) => t.objectStore("file").get(id)));
const putFile = async (k, blob) => { if (H) { if (k.endsWith(":o")) await nat("orig", { id: k.slice(0, -2), ...(blob ? { ext: extOf(blob).slice(1), t: await send(blob) } : {}) }); return; } mem.set(k, blob); if (db) { await tx(["file"], "readwrite", (t) => blob ? t.objectStore("file").put(blob, k) : t.objectStore("file").delete(k)); mem.delete(k); } else if (!blob) mem.delete(k); };
const wipe = (ids) => { if (H) return nat("del", { ids }); ids = ids.flatMap((i) => [i, i + ":o"]); ids.forEach((i) => mem.delete(i)); return db && tx(["meta", "file"], "readwrite", (t) => ids.forEach((i) => { t.objectStore("meta").delete(i); t.objectStore("file").delete(i); })); };
const saveCols = () => put({ id: "_cols", cols: S.cols });

// ---- ljud
let ac = null, now = null; const cache = new Map();
const ctx = () => { if (!ac && window.__plugin) ac = PLUGAUDIO(nat, send); if (!ac) ac = new AudioContext({ sampleRate: DSP.SR }); if (ac.state !== "running") ac.resume(); return ac; };
async function buffer(m) { if (cache.has(m.id)) { const b = cache.get(m.id); cache.delete(m.id); cache.set(m.id, b); return b; } const f = await file(m.id); if (!f) throw 0; const b = await DSP.decode(f, new OfflineAudioContext(1, 1, DSP.SR)); b.lib = m.id + ":" + (m.v || 0); cache.set(m.id, b); if (cache.size > 24) cache.delete(cache.keys().next().value); return b; }
function stop() { if (!now) return; const n = now; now = null; n.g.gain.setTargetAtTime(0, ac.currentTime, .004); n.s.onended = null; n.s.stop(ac.currentTime + .03); marks(); }
// Det man hör just nu. currentTime är det som räknas fram, och ligger före med hela ljudkortets (eller hörlurarnas) fördröjning och hoppar i block.
let lag = null; const heard = () => { const n = ac.currentTime; let t = NaN; try { const o = ac.getOutputTimestamp?.(); if (o && o.contextTime > 0 && o.performanceTime > 0) t = o.contextTime + (performance.now() - o.performanceTime) / 1000; } catch {} const L = Math.min(.8, ac.outputLatency || 0); if (!(t <= n + .03 && t > n - .8)) return n - (L || ac.baseLatency || 0); lag = lag === null ? n - t : lag + (n - t - lag) * .05; return t - Math.max(0, L - Math.max(0, lag)); };   // det som ljudkortet lägger till utöver tidsstämpeln räknas med
const pos = () => Math.max(now.from, heard() - now.t);
function start(b, id, loop, from = 0, dur) { from = Math.max(0, Math.min(from, b.duration - .001)); const c = ctx(); stop(); const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = loop; s.connect(g).connect(c.destination); const at = c.currentTime + .005; dur ? s.start(at, from, dur) : s.start(at, from); const me = now = { s, g, id, from, t: at - from, d: b.duration, loop, part: !!dur, end: dur ? from + dur : b.duration }; s.onended = () => { if (now === me) { now = null; marks(); } }; marks(); tick(); }
let asked = 0;
async function play(m) { ctx(); const k = ++asked; try { const b = await buffer(m); if (k !== asked) return; const o = S.sel === m && S.buf ? isEd() ? await out() : S.buf : b; if (k !== asked || !o) return; start(o, m.id, S.loop && m.kind === "loop"); } catch { toast("Could not play this sound"); } }
function toggle(m) { if (now && now.id === m.id) stop(); else play(m); }
function marks() { $$(".r").forEach((r) => { const p = !!now && now.id === r.dataset.id; if (p !== r.classList.contains("pl")) { r.classList.toggle("pl", p); r.querySelector("use").setAttribute("href", p ? "#s-stop" : "#s-play"); } }); const p = !!now && !!S.sel && now.id === S.sel.id; $("#pb").classList.toggle("on", p); $("#pb use").setAttribute("href", p ? "#s-stop" : "#s-play"); rail(); wave(); if (S.view === "map") map(); }
let raf = 0; const tick = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (now || pn) { wave(); if (S.tab === "fx") vloop(); tick(); } }); };

// ---- prickar
const css = (n) => { const e = tick.p || (tick.p = document.body.appendChild(Object.assign(document.createElement("i"), { hidden: true }))); e.style.color = `var(${n})`; return getComputedStyle(e).color; };
function cv(c) { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1, w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height); return [g, r.width, r.height]; }
const G = { B: "11110100011000111110100011000111110", L: "10000100001000010000100001000011111", O: "01110100011000110001100011000101110", N: "10001110011010110011100011000110001", D: "11100100101000110001100011001011100", A: "01110100011000111111100011000110001", S: "01111100001000001110000010000111110", U: "10001100011000110001100011000101110", " ": "0".repeat(35), 0: "01110100011000110001100011000101110", 1: "00100011000010000100001000010001110", 2: "01110100010000100010001000100011111", 3: "11111000100010000010000011000101110", 4: "00010001100101010010111110001000010", 5: "11111100001111000001000011000101110", 6: "00110010001000011110100011000101110", 7: "11111000010001000100010000100001000", 8: "01110100011000101110100011000101110", 9: "01110100011000101111000010001001100", ".": "00000000000000000000000000110001100" };
function logo() { const [g, w, h] = cv($("#logo")), t = "SOUNDS " + $("#ver").textContent, s = Math.min(h / 7, w / (t.length * 6 - 1)); g.fillStyle = css("--ink"); [...t].forEach((c, i) => [...G[c]].forEach((b, k) => { g.globalAlpha = b === "1" ? 1 : .1; g.beginPath(); g.arc((i * 6 + k % 5 + .5) * s, h / 2 + (Math.floor(k / 5) - 3) * s, s * .38, 0, 7); g.fill(); })); }
function empty() { const c = $("#em canvas"); if ($("#em").hidden) return; const [g, w, hh] = cv(c), h = hh; let r = 5; const R = () => (r = r * 16807 % 2147483647) / 2147483647; g.fillStyle = css("--a"); for (let x = 0; x < w; x += 1) { const u = x / w, b = (u * 16) % 1, v = (.12 + .88 * Math.exp(-b * 4.2)) * (.45 + .55 * Math.abs(Math.sin(u * 41))) * Math.pow(Math.sin(Math.PI * u), .5) * h * .44, a = v * (.5 + .5 * R()), z = v * (.5 + .5 * R()); g.globalAlpha = .5; g.fillRect(x, h / 2 - a, 1, a + z); g.globalAlpha = 1; g.fillRect(x, h / 2 - v * .34, 1, v * .68); } }
const spark = (m) => { const hi = m.hi || m.pk || [0], lo = m.lo || hi.map((v) => -v), n = hi.length, y = (v) => (18 - v * 17).toFixed(1); return `<svg class="w" viewBox="0 0 ${n} 36" preserveAspectRatio="none" aria-hidden="true"><path d="M0 18${hi.map((v, i) => `L${i} ${y(Math.max(.02, v))}`).join("")}L${n} 18${lo.map((v, i) => `L${i} ${y(Math.min(-.02, v))}`).reverse().join("")}Z"/></svg>`; };

// ---- urval
const list = () => {
  const w = $("#q").value.toLowerCase().split(/\s+/).filter(Boolean), k = $("#fk").value, lo = +$("#b0").value || 0, hi = +$("#b1").value || (lo ? 999 : 0), n = S.nav;
  let l = S.all.filter((m) => (n === "all" || (n === "fav" ? m.fav : n[0] === "t" ? m.type === n.slice(2) : m.cols.includes(n.slice(2)))) && (!S.kind || m.kind === S.kind) && (!k || (m.key ? m.key === k : m.chord ? m.chord === k : m.note ? m.note.name.replace(/-?\d+$/, "") === k : false)) && (!hi || (m.bpm >= lo && m.bpm <= hi)) && (!w.length || w.every((x) => hay(m).includes(x))));
  if (S.sim) { const p = S.sim; return l.filter((m) => m !== p).map((m) => (m.like = Math.max(1, DSP.like(p, m)), m)).sort((a, b) => b.like - a.like); }
  const s = $("#so").value; return l.sort(s === "name" ? (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) : s === "bpm" ? (a, b) => (a.bpm || 999) - (b.bpm || 999) : s === "dur" ? (a, b) => a.dur - b.dur : s === "type" ? (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name) : s === "key" ? (a, b) => (tone(a) || "~").localeCompare(tone(b) || "~") : (a, b) => b.t - a.t);
};
const nn = (m) => m.note ? DSP.nn(m.note.midi) : "";   // C3 = mitten på pianot, som i Logic och Live
const hay = (m) => [m.name, m.type, m.key, m.chord, nn(m), m.bpm ? Math.round(m.bpm) + "bpm " + Math.round(m.bpm) : "", m.kind === "loop" ? "loop" : "one-shot", ...m.tags].join(" ").toLowerCase();
const tone = (m) => m.key || m.chord || nn(m);
const about = (m) => [m.type, tone(m), m.bpm && Math.round(m.bpm) + " bpm", len(m.dur)].filter(Boolean).join("  ");

// ---- rita
const shut = new Set(); try { (JSON.parse(localStorage.getItem("shut")) || []).forEach((x) => shut.add(x)); } catch {}
const fold = (s) => { shut.has(s) ? shut.delete(s) : shut.add(s); try { localStorage.setItem("shut", JSON.stringify([...shut])); } catch {} nav(); $(`[data-sec=${s}]`)?.focus(); };
const sec = (s, k, on, body) => { const z = shut.has(s); return `<h2 class="sc"><button data-sec="${s}" aria-expanded="${!z}" class="${z && on ? "has" : ""}"><span>${s}</span><i>${z ? k : ""}</i>${ic("down")}</button></h2><div class="sb${z ? " z" : ""}">${body}</div>`; };
let cur = []; const EMP = $("#em p").textContent;
function draw() { nav(); rows(); }
function nav() {
  const c = {}; S.all.forEach((m) => { c[m.type] = (c[m.type] || 0) + 1; });
  const n = (id, t, k) => `<button class="n${S.nav === id ? " on" : ""}" data-n="${esc(id)}"><span>${esc(t)}</span><i>${k}</i></button>`;
  const typing = document.activeElement && document.activeElement.id === "nc" ? $("#nc").value : null;
  $("#nv").innerHTML = "<h2>Library</h2>" + n("all", "All sounds", S.all.length) + n("fav", "Favourites", S.all.filter((m) => m.fav).length) + sec("Folders", S.cols.length, S.nav.startsWith("c:"), S.cols.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((x) => n("c:" + x.id, x.name, S.all.filter((m) => m.cols.includes(x.id)).length)).join("") + `<input id="nc" class="in" placeholder="New folder" aria-label="New folder" maxlength="40">`) + sec("Kits", S.kits.length, !!S.kit, S.kits.sort((a, b) => a.t - b.t).map((k) => `<button class="n${S.kit === k.id ? " on" : ""}" data-kit="${k.id}"><span>${esc(k.name)}</span><i>${k.pads.filter(Boolean).length}</i></button>`).join("") + `<button class="n" data-kit=""><span>New kit</span>${ic("add")}</button>`) + (S.all.length ? sec("Types", Object.keys(c).length, S.nav.startsWith("t:"), DSP.TYPES.filter((t) => c[t]).map((t) => n("t:" + t, t, c[t])).join("")) : "") + (S.all.some((m) => m.demo) ? `<h2>Test</h2><button class="n" data-x="demo"><span>Remove demo sounds</span></button>` : "");
  if (typing !== null) { $("#nc").value = typing; $("#nc").focus(); }
}
function rows() {
  cur = list(); const has = S.all.length > 0, pk0 = picked();
  $("#em").hidden = has; $("#em h1").textContent = S.wait ? "Getting your sounds" : "Your sounds go here"; $("#em p").textContent = S.wait ? "Your library is being opened" + (S.wait > 0 ? ` from iCloud, ${S.wait} left.` : ".") + " The first time can take a while." : EMP; $("#em .bs").hidden = !!S.wait; if (plug.ON && !S.wait) { const f = APP?.standard; $("#em h1").textContent = f ? "Open your library" : "No sounds here yet"; $("#em p").textContent = f ? "Choose the BLONDA SOUNDS folder, the same one as in the app. You only do this once." : "Add sounds in the BLONDA SOUNDS app, or here."; $("#em .bs").hidden = !f; $("#ea").textContent = "Choose folder"; } $("#fl").hidden = !has; $("#ls").hidden = !has || S.view !== "list"; $("#map").hidden = $("#mt").hidden = !has || S.view !== "map";
  $("#fo").hidden = S.nav[0] !== "c"; $("#sim").hidden = !S.sim; if (S.sim) $("#sim b").textContent = S.sim.name;
  $$("[data-kind]").forEach((b) => b.classList.toggle("on", b.dataset.kind === S.kind)); $$("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
  const so = $("#so").value, h = (k, t, c = "") => `<button class="${c}${so === k ? " on" : ""}" data-so="${k}">${t}</button>`;
  $("#ls").innerHTML = (cur.length ? `<div id="lh"><span></span>${h("name", "Name")}${h("new", "Newest first")}${h("type", "Type", "t")}${h("key", "Key")}${h("bpm", "Bpm")}${h("dur", "Length", "l")}</div>` : "") + cur.slice(0, S.show).map((m) => `<div class="r${pk0 === m ? " on" : ""}" data-id="${m.id}"${APP && APP.platform !== "mac" ? "" : ` draggable="true"`}><button class="ib" data-a="play" aria-label="Play ${esc(m.name)}">${ic("play")}</button><div><div class="nm">${esc(m.name)}</div><div class="su">${S.sim ? m.like + " % alike " : ""}<span class="ab">${esc(about(m))} </span>${esc(m.tags.join(", "))}</div></div>${spark(m)}<span class="m t">${esc(m.type)}</span><span class="m">${esc(tone(m))}</span><span class="m">${m.bpm ? Math.round(m.bpm) : ""}</span><span class="m l">${len(m.dur)}</span><button class="ib" data-a="sim" aria-label="Find similar" title="Find similar">${ic("sim")}</button><button class="ib fv${m.fav ? " on" : ""}" data-a="fav" aria-label="Favourite" aria-pressed="${!!m.fav}" title="Favourite">${ic("fav")}</button></div>`).join("") + (cur.length > S.show ? `<div style="padding:12px 16px"><button class="k" data-a="more">Show more (${cur.length - S.show})</button></div>` : "") + (has && !cur.length ? `<p style="padding:20px 16px;margin:0;color:var(--mute)">No sounds match. <button data-a="clr" style="text-decoration:underline">Clear filters</button></p>` : "");
  marks(); dock(); rail(); kits.draw(); if (!S.kit) beat.refresh(); if (S.view === "map") map(); empty();
}
function dock() { const m = S.sel; $("#dk").hidden = !m; if (!m) return; $("#dn b").textContent = m.name; $("#dn span").textContent = about(m); $("#lp").style.color = S.loop ? "var(--a)" : ""; $("#lp").setAttribute("aria-pressed", S.loop); $$("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab)); const big = isEd() || S.tab === "chop"; $("#wb").classList.toggle("big", big); $("#dk").classList.toggle("fx", S.tab === "fx"); $("#dk").classList.toggle("open", !!S.tab); if (!big) S.v = { a: 0, b: 1 }; kits.sync(); wave(); }
// vågen: båda kanalerna, topp (ljus) och medelnivå (hel), tidslinje, slag, fades. Bilden ritas om bara när något ändrats; spelhuvudet läggs ovanpå.
const TOP = 18, BAR = 9; let pk = null, pic = null;
const span = () => S.v.b - S.v.a, factor = () => S.e.time * (S.e.keep ? 1 : Math.pow(2, -S.e.pitch / 12)), fades = () => { const k = 1 / (S.buf.duration * factor()), l = S.e.fi * k, r = S.e.fo * k; return S.e.rev ? [r, l] : [l, r]; };
function gainNow() { const e = S.e; if (!e.norm) return Math.pow(10, e.gain / 20); const d = S.buf.duration * DSP.SR; let m = 1e-9; for (const k of pk.k) m = Math.max(m, Math.abs(DSP.column(k, e.a * d, e.b * d)[0]), Math.abs(DSP.column(k, e.a * d, e.b * d)[1])); return .891 / m; }
function wave() {
  if ($("#dk").hidden || !S.sel) return; const c = $("#wv"), r = c.getBoundingClientRect(), dp = devicePixelRatio || 1, W = Math.max(1, Math.round(r.width * dp)), H = Math.max(1, Math.round(r.height * dp)), b = S.buf, w = r.width, h = r.height;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext("2d");
  if (b && (!pk || pk.b !== b)) pk = { b, k: DSP.blocks(b) };
  const key = JSON.stringify([S.sel.id, !!b, W, H, S.tab, S.v, isEd() && [S.e, S.cmp, rend && rend.n], S.tab === "chop" && [S.cuts, au?.map((q) => q.slot)], S.sel.bpm, S.sel.kind, css("--ink"), document.fonts?.status]);
  if (!pic || pic.key !== key) { const o = pic?.o || document.createElement("canvas"); o.width = W; o.height = H; const q = o.getContext("2d"); q.scale(dp, dp); if (b) still(q, w, h, dp); pic = { key, o }; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.drawImage(pic.o, 0, 0); g.scale(dp, dp);
  let tid = 0;
  if (now && b && now.id === S.sel.id) { let t = pos(); t = now.loop ? t % now.d : Math.min(t, now.end); tid = t; let f = t / now.d; if (isEd()) { f = Math.min(1, t / (rend?.body || now.d)); f = S.e.a + (S.e.rev ? 1 - f : f) * (S.e.b - S.e.a); } const x = (f - S.v.a) / span() * w; if (x >= 0 && x <= w) { g.fillStyle = css("--a"); g.fillRect(x - .75, 0, 1.5, h); g.beginPath(); g.moveTo(x - 5, 0); g.lineTo(x + 5, 0); g.lineTo(x, 6); g.fill(); } }
  else if (!now && pn && b && pn.id === S.sel.id && !S.e.crop) { tid = padPos(); const x = (tid / pn.v.s.buffer.duration - S.v.a) / span() * w; if (x >= 0 && x <= w) { g.fillStyle = css("--a"); g.fillRect(x - .75, 0, 1.5, h); g.beginPath(); g.moveTo(x - 5, 0); g.lineTo(x + 5, 0); g.lineTo(x, 6); g.fill(); } }
  const e = S.e, d = isEd() && b ? rend && rend.s === S.sel ? rend.b.duration : (e.b - e.a) * b.duration * factor() : b ? b.duration : S.sel.dur, mm = (v, q) => Math.floor(v / 60) + ":" + (v % 60).toFixed(q).padStart(q + 3 - !q, "0"), tx = mm(tid, 1) + " / " + mm(d, 1); if (wave.t !== tx) { wave.t = tx; $("#tm").innerHTML = tx.replace("/", "<i>/") + "</i>"; }
}
function still(g, w, h, dp) {
  const b = S.buf, e = S.e, ed = isEd(), R = ed && shown(), big = !!S.tab && S.tab !== "info", N = b.length, X = (u) => (u - S.v.a) / span() * w, ink = css("--ink"), mute = css("--mute"), a = css("--a"), red = css("--clip"), top = big ? TOP : 0, bot = h - (big ? BAR : 0), nc = pk.k.length, lh = (bot - top) / nc, d = b.duration;
  if (ed) { g.fillStyle = css("--sf"); g.fillRect(X(e.a), top, X(e.b) - X(e.a), bot - top); }
  if (big) {   // tidslinje; loopar med tempo får även slag och takter
    const beat = S.sel.kind === "loop" && S.sel.bpm ? 60 / S.sel.bpm : 0, vis = d * span(), min = vis / w * 70, line = (t, al) => { g.globalAlpha = al; g.fillStyle = ink; g.fillRect(X(t / d), top, 1, bot - top); };
    g.font = "9px 'BLONDA Mono',monospace"; g.textBaseline = "middle"; let st, lab;
    if (beat) { st = beat; while (st < min) st *= 2; while (st / 2 >= min && st > beat / 4) st /= 2; lab = (t) => { const q = Math.round(t / beat * 4) / 4; return Math.floor(q / 4) + 1 + "." + (Math.floor(q % 4) + 1) + (q % 1 ? "." + (q % 1 * 4 + 1) : ""); }; if (beat / vis * w > 9) for (let t = Math.ceil(S.v.a * d / beat) * beat; t < S.v.b * d; t += beat) line(t, Math.round(t / beat) % 4 ? .08 : .22); }
    else { const p = Math.pow(10, Math.floor(Math.log10(min))); st = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= min); lab = (t) => st < .1 ? (t * 1000).toFixed(st < .001 ? 1 : 0) + " ms" : t >= 60 ? Math.floor(t / 60) + ":" + String(Math.round(t % 60)).padStart(2, "0") : t.toFixed(st < 1 ? 1 : 0) + " s"; }
    for (let i = Math.ceil(S.v.a * d / st - 1e-6); i * st < S.v.b * d; i++) { const x = X(i * st / d); if (!beat) line(i * st, .08); g.globalAlpha = 1; g.fillStyle = mute; g.fillRect(x, 0, 1, top - 4); g.fillText(lab(i * st), x + 5, 8); }
    g.globalAlpha = .3; g.fillStyle = ink; g.fillRect(0, top - 1, w, 1);
  }
  const G = ed && !R ? gainNow() : 1, [fl, fr] = ed ? fades() : [0, 0], at = (u) => { const f = (u - e.a) / (e.b - e.a); return (e.rev ? 1 - f : f) * R.body * DSP.SR; }, n = Math.round(w * dp), spp = N * span() / n;
  pk.k.forEach((k, ci) => {
    const cy = top + lh * (ci + .5), am = lh / 2 - 3; g.globalAlpha = .28; g.fillStyle = ink; g.fillRect(0, cy - .5, w, 1); if (ci) { g.globalAlpha = .18; g.fillRect(0, top + lh * ci, w, 1); }
    if (big) { g.globalAlpha = .1; const q = am * .5012; g.fillRect(0, cy - q, w, 1); g.fillRect(0, cy + q, w, 1); }
    const amp = (u) => { if (!ed || u < e.a || u > e.b) return 1; return G * Math.min(1, fl ? (u - e.a) / fl : 1, fr ? (e.b - u) / fr : 1); }, cl = (v) => Math.max(-1, Math.min(1, v));
    if (spp < 1.5) {   // så nära att varje prov syns: rita själva kurvan
      g.globalAlpha = 1; g.strokeStyle = ink; g.lineWidth = 1.4; g.beginPath(); const val = (i) => { const u = i / N; return R && u >= e.a && u < e.b ? R.k[Math.min(ci, R.k.length - 1)].x[Math.round(at(u))] || 0 : k.x[i] * amp(u); }, s0 = Math.max(0, Math.floor(S.v.a * N) - 1), s1 = Math.min(N - 1, Math.ceil(S.v.b * N) + 1); for (let i = s0; i <= s1; i++) { const u = i / N, y = cy - cl(val(i)) * am; i === s0 ? g.moveTo(X(u), y) : g.lineTo(X(u), y); } g.stroke();
      if (spp < .14 / dp * dp) { g.fillStyle = ink; for (let i = s0; i <= s1; i++) { g.beginPath(); g.arc(X(i / N), cy - cl(val(i)) * am, 2.2, 0, 7); g.fill(); } }
      return;
    }
    for (let i = 0; i < n; i++) {
      const u = S.v.a + (i + .5) / n * span(), s = S.v.a * N + i * spp, inn = !ed || (u >= e.a && u <= e.b), use = R && inn, p0 = use ? at(u - .5 / n * span()) : s, p1 = use ? at(u + .5 / n * span()) : s + spp, [hi, lo, rm] = DSP.column(use ? R.k[Math.min(ci, R.k.length - 1)] : k, Math.min(p0, p1), Math.max(p0, p1)), q = use ? 1 : amp(u), y0 = cy - cl(hi * q) * am, y1 = cy - cl(lo * q) * am, x = i / dp, px = 1 / dp;
      g.fillStyle = ink; g.globalAlpha = inn ? .5 : .16; g.fillRect(x, y0, px, Math.max(px, y1 - y0));
      const m = Math.min(1, rm * q) * am; g.globalAlpha = inn ? 1 : .2; g.fillRect(x, Math.max(y0, cy - m), px, Math.max(px, Math.min(y1, cy + m) - Math.max(y0, cy - m)));
      if (inn && Math.max(hi, -lo) * q > 1.0001) { g.globalAlpha = 1; g.fillStyle = red; g.fillRect(x, cy - am, px, 3); g.fillRect(x, cy + am - 3, px, 3); }
    }
  });
  g.globalAlpha = 1;
  if (ed) {
    const xa = X(e.a), xb = X(e.b), xl = X(e.a + fl), xr = X(e.b - fr); g.strokeStyle = a; g.lineWidth = 1.5;
    if (fl) { g.beginPath(); g.moveTo(xa, bot); g.lineTo(xl, top); g.stroke(); } if (fr) { g.beginPath(); g.moveTo(xr, top); g.lineTo(xb, bot); g.stroke(); }
    g.fillStyle = a; g.fillRect(xa, top, 2, bot - top); g.fillRect(xb - 2, top, 2, bot - top);
    for (const [x, s] of [[xa, 1], [xb, -1]]) { const y = (top + bot) / 2 - 11; g.fillStyle = a; g.fillRect(s > 0 ? x : x - 8, y, 8, 22); g.fillStyle = "#101010"; g.fillRect(x + s * 3 - .5, y + 7, 1, 8); g.fillRect(x + s * 5.5 - .5, y + 7, 1, 8); }
    for (const x of [Math.max(xl, xa + 7), Math.min(xr, xb - 7)]) { g.fillStyle = a; g.fillRect(x - 4, top, 8, 8); }
  }
  if (S.tab === "chop") S.cuts.forEach((c, i) => { const x = X(c), q = au?.find((z) => z.i === i); g.fillStyle = a; if (au && !q) { g.globalAlpha = .4; g.fillRect(x, top, 1, bot - top); g.globalAlpha = 1; return; } if (q) { g.globalAlpha = .16; g.fillRect(x, top, X(q.b) - x, bot - top); g.globalAlpha = 1; } g.fillRect(x, top, 1.5, bot - top); const t = String(q ? q.slot + 1 : i + 1), tw = 7 + t.length * 6; g.fillRect(x, top, tw, 13); g.fillStyle = "#101010"; g.font = "9px 'BLONDA Mono',monospace"; g.textBaseline = "middle"; g.fillText(t, x + 4, top + 7); });
  if (big && span() < .9999) { g.fillStyle = ink; g.globalAlpha = .1; g.fillRect(0, h - 5, w, 5); g.globalAlpha = .6; g.fillRect(S.v.a * w, h - 5, Math.max(12, span() * w), 5); g.globalAlpha = 1; }
}
function zoom(k, at = .5) { if (!S.buf) return; const c = S.v.a + at * span(), s = Math.min(1, Math.max(24 / S.buf.length, span() * k)); let a = c - at * s; a = Math.max(0, Math.min(1 - s, a)); S.v = { a, b: a + s }; wave(); }
function pan(d) { const s = span(), a = Math.max(0, Math.min(1 - s, S.v.a + d)); S.v = { a, b: a + s }; wave(); }

// karta: vänster mörkt, höger ljust, upp långt
let pts = [];
function map() {
  const [g, w, h] = cv($("#map")), ink = css("--ink"), a = css("--a"), P = 14, taken = new Set(); g.fillStyle = ink; g.globalAlpha = .1;
  for (let x = P; x < w; x += P) for (let y = P; y < h; y += P) { g.beginPath(); g.arc(x, y, 1.1, 0, 7); g.fill(); }
  const l = S.sim ? [S.sim, ...cur] : cur, W = Math.floor(w / P) - 4, H = Math.floor(h / P) - 5;
  pts = l.slice(0, 1500).map((m) => { let x = 2 + Math.round(Math.min(1, Math.max(0, Math.log2(m.bright / 50) / 8.4)) * W), y = 2 + Math.round((1 - Math.min(1, Math.max(0, Math.log2(m.dur / .1) / 7))) * H); for (let r = 0, t = 0; taken.has(x + "," + y) && t < 400; t++) { r += .35; const q = t * 2.4; const nx = x + Math.round(Math.cos(q) * r / 3), ny = y + Math.round(Math.sin(q) * r / 3); if (nx > 0 && ny > 0 && nx < W + 4 && ny < H + 4) { x = nx; y = ny; } } taken.add(x + "," + y); return { m, x: x * P, y: y * P }; });
  if (S.sim && pts[0]) { g.strokeStyle = a; g.globalAlpha = .8; pts.slice(1, 7).forEach((p) => { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); g.lineTo(p.x, p.y); g.stroke(); }); }
  g.globalAlpha = 1; g.font = "10.5px 'BLONDA Mono',monospace"; let lab = null;
  for (const p of pts) { const on = now && now.id === p.m.id, s = S.sel === p.m; g.fillStyle = on || s ? a : ink; g.beginPath(); g.arc(p.x, p.y, on ? 8 : p.m.kind === "loop" ? 5.5 : 4, 0, 7); g.fill(); if (on || (s && !lab)) lab = p; }
  if (lab) { const t = lab.m.name.slice(0, 40), tw = g.measureText(t).width; const x = Math.min(w - tw - 12, Math.max(6, lab.x + 14)); g.fillStyle = css("--bg"); g.fillRect(x - 5, lab.y - 24, tw + 10, 20); g.fillStyle = ink; g.fillText(t, x, lab.y - 9); }
}
const near = (ev) => { const r = $("#map").getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; let b = null, d = 484; for (const p of pts) { const q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < d) { d = q; b = p; } } return b && b.m; };
let gl = null, dn = false;
$("#map").onpointerdown = (e) => { dn = true; $("#map").setPointerCapture(e.pointerId); const m = near(e); gl = m; if (m) { select(m); play(m); } else stop(); };
$("#map").onpointermove = (e) => { if (!dn) return; const m = near(e); if (m && m !== gl) { gl = m; select(m); play(m); } }; $("#map").onpointerup = $("#map").onpointercancel = () => { dn = false; };

// ---- välja, redigera
const stash = new Map();   // osparade ändringar följer med ljudet när man bläddrar vidare och tillbaka
// Ett ljud som spelas på en pad visas längst ner (pad = true), men listans gula rad står kvar: den säger vad Assign och Add sound lägger på en pad.
const picked = () => S.all.find((m) => m.id === S.from) || S.sel, glow = () => $$(".r").forEach((r) => r.classList.toggle("on", r.dataset.id === picked()?.id));
let pn = null;   // padden som låter: { id, v, h, p } där p är hur långt den har kommit i ljudet. Farten läses hela tiden, för Pitch går att vrida på medan den låter
function padShow(m, v) { if (S.tab === "chop") return; pn = { id: m.id, v, h: v.c.currentTime, p: 0 }; select(m, true); tick(); }
function padEnd(v) { if (pn?.v === v) { pn = null; wave(); } }
function padPos() { const h = heard(), s = pn.v.s; if (h > pn.h) { pn.p += (h - pn.h) * s.playbackRate.value; pn.h = h; } const d = s.buffer.duration; return s.loop ? pn.p % d : Math.min(pn.p, d); }
async function select(m, pad) {
  if (!pad) { S.from = m.id; glow(); } plug.sound(m); if (S.sel === m) return; if (S.sel && dirty()) stash.set(S.sel.id, { e: S.e, undo: S.undo, v: S.sel.v }); const old = stash.get(m.id); stash.delete(m.id);
  S.sel = m; S.cmp = false; S.e = NEW(); S.undo = []; if (old && old.v === m.v) { S.e = old.e; S.undo = old.undo; } S.cuts = []; au = null; S.buf = null; S.v = { a: 0, b: 1 }; pk = null; rend = null;
  glow(); dock(); panel();
  try { const b = await buffer(m); if (S.sel !== m) return; S.full = S.buf = b; if (S.e.crop) cropped(); if (S.tab === "chop") cut("auto"); if (isEd()) { out(); vals(); } wave(); } catch { toast("Could not read this sound"); }
}
// Det färdiga ljudet räknas fram en gång per inställning. Utan ENHANCE sker det direkt; med ENHANCE i bakgrunden, och null betyder att inställningen hann ändras.
let rend = null, job = null, rn = 0, last = null; const okey = () => JSON.stringify([S.sel?.id, S.sel?.v, S.e, S.tab === "fx"]), region = (e) => JSON.stringify([e.a, e.b, e.rev, e.pitch, e.time, e.keep]);
const shown = () => (S.cmp || !rend || rend.s !== S.sel || rend.buf !== S.buf || rend.r !== region(S.e) ? null : rend);
function out() {
  const k = okey(); if (rend && rend.key === k && rend.buf === S.buf) return Promise.resolve(S.cmp ? flat() : rend.b); if (job && job.k === k) return job.p;
  const s = S.sel, buf = S.buf, e = JSON.parse(JSON.stringify(S.e)), need = FX.any(e.fx) || S.tab === "fx", done = (b, body, x, src) => { if (S.sel !== s || S.buf !== buf || okey() !== k) return null; rend = { key: k, s, buf, r: region(e), b, body, k: DSP.blocks(b), n: ++rn, x, src }; busyFx(false); wave(); graph(); return S.cmp ? flat() : b; };
  if (!need) { const b = DSP.render(buf, e); job = null; return Promise.resolve(done(b, b.duration)); }
  busyFx(true); const d = DSP.render(buf, { ...e, fi: 0, fo: 0, gain: 0, norm: false }), ch = (i) => d.getChannelData(i).slice(), T = e.time * (e.keep ? 1 : Math.pow(2, -e.pitch / 12));
  const src = { l: ch(0), r: d.numberOfChannels > 1 ? ch(1) : null, fx: e.fx, fi: e.fi, fo: e.fo, loop: s.kind === "loop", bpm: (s.bpm || 120) / T }, p = FX.run(src).then((r) => {
    if (!r) return null; const o = new AudioBuffer({ length: r.l.length, sampleRate: DSP.SR, numberOfChannels: r.r ? 2 : 1 }); o.copyToChannel(r.l, 0); if (r.r) o.copyToChannel(r.r, 1); return done(DSP.finish(o, e), r.body / DSP.SR, r, src);
  }).catch((x) => { busyFx(false); toast("Enhance could not run here: " + x.message, null, 9000); return null; }).finally(() => { if (job?.k === k) job = null; });
  job = { k, p }; return p;
}
// före: samma utsnitt utan effekter, lika starkt som efter, så att man hör skillnaden och inte bara nivån
function flat() { if (rend.f) return rend.f; const b = DSP.render(S.buf, { ...S.e, gain: 0, norm: false }); return (rend.f = DSP.scale(b, DSP.rms(rend.b) / DSP.rms(b))); }
const busyFx = (on) => { $("#dk").classList.toggle("wk", on); };
function setE(e) { const was = JSON.stringify(S.e.crop); S.e = e; if (JSON.stringify(e.crop) !== was) cropped(); }
function cropped() { const c = S.e.crop; S.buf = c ? DSP.slice(S.full, c[0], c[1]) : S.full; S.v = { a: 0, b: 1 }; S.cuts = []; au = null; }
function truncate() { const { a, b, crop } = S.e; if (a <= 0 && b >= 1) return toast("Drag in the waveform to mark the part you want to keep"); const [x, y] = crop || [0, 1]; keep(); setE({ ...S.e, a: 0, b: 1, crop: [x + (y - x) * a, x + (y - x) * b] }); edited(); toast("Truncated. Save to keep it, or Undo."); }
const keep = () => { const k = JSON.stringify(S.e); if (S.undo[S.undo.length - 1] !== k) S.undo.push(k); };
let et = 0; const edited = () => { wave(); vals(); clearTimeout(et); et = setTimeout(async () => { const b = isEd() && S.buf && await out(); if (!b) return; if (now && S.sel && now.id === S.sel.id && isEd()) { const t = ac.currentTime - now.t, f = (now.loop ? t % now.d : Math.min(t, now.d)) / now.d, l = now.loop; start(b, S.sel.id, l, Math.min(f, .98) * b.duration); } }, 130); };
const base = () => S.sel.bpm || 0, F = { gain: (v) => (v > 0 ? "+" : "") + v.toFixed(1) + " dB", pitch: (v) => (v > 0 ? "+" : "") + (Number.isInteger(v) ? v : v.toFixed(2)) + " st", fi: (v) => v.toFixed(2) + " s", fo: (v) => v.toFixed(2) + " s", time: (v) => base() ? (base() / v).toFixed(1) + " bpm" : Math.round(v * 100) + " %" };
// ratt som i MASTER: 270 grader, ritas från noll. Under den ligger ett vanligt (dolt) reglage, så att tangentbord och skärmläsare fungerar.
const A0 = -225, pt = (a, r) => [Math.cos(a * Math.PI / 180) * r, Math.sin(a * Math.PI / 180) * r].map((v) => v.toFixed(2)), arc = (a, b) => { if (b < a) [a, b] = [b, a]; return `M${pt(a, 15).join(" ")}A15 15 0 ${b - a > 180 ? 1 : 0} 1 ${pt(b, 15).join(" ")}`; };
const kb = (id, out, t, a, b, st, std, full = t) => `<div class="kb" data-s="${std}"><input type="range" id="${id}" min="${a}" max="${b}" step="${st}" aria-label="${full}"><svg viewBox="-20 -20 40 40" aria-hidden="true"><title>${full}: drag up or down, Shift for fine. Double-click to reset. Double-click the value to type.</title><path d="M-20-20h40v40h-40z" fill="transparent"/><path class="sp" d="${arc(A0, 45)}"/><path class="vr"/><line class="vs"/><circle class="vp" r="2.2"/></svg><output id="${out}"></output><span class="lb">${t}</span></div>`;
const bar = (el, z = 0) => { const k = el.parentNode, n = (v) => (v - el.min) / (el.max - el.min), a = A0 + n(el.value) * 270, f = A0 + z * 270, q = (c) => k.querySelector(c), [x, y] = pt(a, 6), [u, v] = pt(a, 11.5), [cx, cy] = pt(a, 15), set = (e, o) => { for (const i in o) e.setAttribute(i, o[i]); }; set(q(".vr"), { d: Math.abs(a - f) < .5 ? "" : arc(f, a) }); set(q(".vs"), { x1: x, y1: y, x2: u, y2: v }); set(q(".vp"), { cx, cy }); k.classList.toggle("ch", Math.abs(n(el.value) - n(k.dataset.s)) > .002); };
const sl = (id, t, a, b, s, full) => kb("e-" + id, "o-" + id, t, a, b, s, 0, full);
function vals() { if (!isEd()) return; $("[data-e=undo]").disabled = !S.undo.length; for (const k of ["reset", "over", "save"]) $(`[data-e=${k}]`).disabled = !dirty(); if (S.tab === "fx") return fxVals(); for (const k in F) { const v = S.e[k]; { const el = $("#e-" + k); el.value = k === "time" ? -Math.log2(v) : v; bar(el, k === "gain" ? 24 / 36 : k === "pitch" || k === "time" ? .5 : 0); } { const o = $("#o-" + k); if (!o.firstElementChild) o.textContent = F[k](v); } } if (S.buf) { const d = S.buf.duration, e = S.e; $("#rg").textContent = e.a > 0 || e.b < 1 ? `${len((e.b - e.a) * d)} of ${len(d)} marked` : `${len(d)}${e.crop ? ", truncated" : ", drag in the waveform to mark a part"}`; $("[data-e=cut]").classList.toggle("hi", e.a > 0 || e.b < 1); } for (const k of ["rev", "norm", "keep"]) $(`[data-e=${k}]`).classList.toggle("on", S.e[k]);}
const FOOT = `<div class="ft"><button class="k" data-e="undo">Undo</button><button class="k" data-e="reset">Reset</button><button class="k" data-e="save">Save as new</button><button class="k f" data-e="over">Save</button></div>`;
// ---- ENHANCE
const nrm = (q, v) => q[5] ? Math.log(v / q[1]) / Math.log(q[2] / q[1]) : (v - q[1]) / (q[2] - q[1]), abs = (q, x) => { const v = q[5] ? q[1] * Math.pow(q[2] / q[1], x) : q[1] + x * (q[2] - q[1]); return Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100; };
const show = (q, v) => q[4] === "Hz" ? (q[0] === "Low cut" && v <= 10.5 ? "Off" : v >= 1000 ? (v / 1000).toFixed(1) + " kHz" : Math.round(v) + " Hz") : q[4] === "dB" ? (v > 0 ? "+" : "") + v.toFixed(1) + " dB" : q[4] === "%" ? Math.round(v) + " %" : q[4] === ":1" ? v.toFixed(1) + ":1" : q[4] === "ms" ? (v < 10 ? v.toFixed(1) : Math.round(v)) + " ms" : v.toFixed(2);
const peakDb = () => 20 * Math.log10(Math.max(1e-5, DSP.peak(S.buf, S.e.a, S.e.b))), modOf = () => FX.by[S.mod], valOf = () => S.e.fx[S.mod]?.p || modOf().p.map((q) => q[3]);
// rattarna i grupper: [rubrik, vilka rattar, korta namn]
const GR = { eq: [["Low cut", [0], ["Freq"]], ["Low shelf", [1, 2], ["Freq", "Gain"]], ["Band 1", [3, 4, 5], ["Freq", "Gain", "Q"]], ["Band 2", [6, 7, 8], ["Freq", "Gain", "Q"]], ["Band 3", [9, 10, 11], ["Freq", "Gain", "Q"]], ["High shelf", [12, 13], ["Freq", "Gain"]], ["Out", [14], ["Gain"]]],
  comp: [["Detection", [0, 1]], ["Time", [2, 3]], ["Out", [4, 5]]], multi: [["Threshold", [0, 1, 2], ["Low", "Mid", "High"]], ["Amount", [3]], ["Level", [4, 5, 6]], ["Out", [7]]], ess: [["Detection", [0, 1]], ["Amount", [2]]], warm: [["Amount", [0]], ["Out", [1, 2]]], reso: [["Amount", [0]], ["Detection", [1, 2]]], tape: [["Tape", [0, 1]], ["Tone", [2, 3]]], room: [["Amount", [0]], ["Space", [1, 2]], ["Tone", [3, 4]]], clip: [["Amount", [0]], ["Shape", [1, 2]]], limit: [["Amount", [0]], ["Out", [1, 2]]] };
const rt = () => { const m = modOf(), g = GR[m.id] || [[m.n, m.p.map((_, i) => i)]]; return `<div class="rt${m.id === "eq" ? " many" : ""}${g.length < 2 ? " one" : ""}${S.e.fx[m.id]?.on ? "" : " off"}">${g.map(([t, l, n]) => `<div class="gp"><div class="lb">${t}</div><div class="gk">${l.map((i, k) => { const q = m.p[i]; return kb("x-" + i, "xo-" + i, n ? n[k] : q[0], 0, 1, .001, nrm(q, q[3]), m.n + " " + q[0]); }).join("")}</div></div>`).join("")}</div>`; };
function fxPanel() {
  return `<div class="bar"><h3>Enhance</h3><button class="k" data-f="auto" title="Listen to the sound and set a careful chain">Auto</button><select id="fp" class="in" aria-label="Preset"><option value="">Preset</option>${Object.keys(FX.PRE).map((k) => `<option>${k}</option>`).join("")}</select><button class="k${S.cmp ? " on" : ""}" data-f="cmp" aria-pressed="${S.cmp}" title="Hear the sound before the changes, equally loud">Before</button><p id="st"></p></div>` + FOOT + `
<div id="ms">${FX.M.map((x, i) => `<div class="sl${S.mod === x.id ? " on" : ""}${S.e.fx[x.id]?.on ? " lit" : ""}"><button data-m="${x.id}" title="${x.n}: ${x.d}"><i>${i + 1}</i><b>${x.n}</b></button><button data-w="${x.id}" aria-label="${x.n} on or off" aria-pressed="${!!S.e.fx[x.id]?.on}">${ic("pow")}</button></div>`).join("")}</div>
<div id="gw"><canvas id="gr" aria-label="Spectrum"></canvas><p id="gd">${modOf().d}</p></div>` + rt();
}
function fxVals() { const m = modOf(), v = valOf(); m.p.forEach((q, i) => { const el = $("#x-" + i); el.value = nrm(q, v[i]); bar(el, q[1] < 0 && q[2] > 0 ? nrm(q, 0) : q[0] === "Width" ? .5 : 0); const o = $("#xo-" + i); if (!o.firstElementChild) o.textContent = show(q, v[i]); }); graph(); }
// EQ-punkterna: dubbelklick nollställer, hjulet gör bandet smalare eller bredare
const eqAt = (e) => { if (e.target.id !== "gr" || S.mod !== "eq" || !S.buf) return -1; const r = e.target.getBoundingClientRect(), p = valOf(), l = EQP.map(([f, g]) => Math.hypot(gx(p[f]) - e.clientX + r.left, gy(p[g]) - e.clientY + r.top)), i = l.indexOf(Math.min(...l)); return l[i] < 22 ? i : -1; };
const eqSet = (i, v) => { const p = valOf().slice(); p[i] = v; S.e.fx.eq = { on: true, p }; litNow(); edited(); };
$("#pn").addEventListener("dblclick", (e) => { const i = eqAt(e); if (i < 0) return; keep(); S.nd = i; eqSet(EQP[i][1], 0); });
$("#pn").addEventListener("wheel", (e) => { const i = eqAt(e); if (i < 1 || i > 3) return; e.preventDefault(); if (e.timeStamp - wt > 600) keep(); wt = e.timeStamp; S.nd = i; const k = EQP[i][1] + 1, q = modOf().p[k]; eqSet(k, abs(q, Math.max(0, Math.min(1, nrm(q, valOf()[k]) - Math.sign(e.deltaY) * .03)))); }, { passive: false });
const litNow = () => { const b = $(`[data-w=${S.mod}]`); b.parentNode.classList.add("lit"); b.setAttribute("aria-pressed", true); $(".rt").classList.remove("off"); };
// spektrum före (tunt) och efter (fyllt), med EQ-kurvan och dess punkter ovanpå
const EQP = [[1, 2], [3, 4], [6, 7], [9, 10], [12, 13]]; let gsz = [1, 1];
const gx = (f) => Math.log(f / 20) / Math.log(1000) * gsz[0], gy = (d) => gsz[1] / 2 - d / 15 * gsz[1] / 2;
// Bilden ritas om medan ljudet spelar och tills allt har lagt sig till ro efter en ändring.
let vr = 0, vt = 0; const vloop = () => { cancelAnimationFrame(vr); vr = requestAnimationFrame(() => { const more = scene(); if (more || performance.now() < vt) vloop(); }); };
const okTap = () => rend && rend.s === S.sel && rend.src && rend.key === okey();
let asking = ""; function askTap() {   // hämtar ljudet före och efter modulen man tittar på
  if (S.tab !== "fx" || !okTap()) return; const k = rend.key + S.mod, r = rend, m = S.mod; if (VIZ.has(m, k) || asking === k) return; if (r.src.l.length > 75 * DSP.SR) { VIZ.set(null); return; } asking = k;
  FX.tap({ ...r.src, tap: m }).then((t) => { if (asking === k) asking = ""; if (!t) return; if (rend !== r || S.mod !== m || S.tab !== "fx") return askTap(); VIZ.set({ mod: m, key: k, snd: r.s.id, i: t.i, o: t.o, loop: r.src.loop }); note(r.x); vt = performance.now() + 700; vloop(); });
}
function note(x) {
  const db = (v) => v > -120 ? v.toFixed(1) : "–"; if (x) { const pk = 20 * Math.log10(Math.max(1e-6, rend.pk ??= DSP.peak(rend.b, 0, 1))); $("#st").textContent = `Peak ${db(x.before.peak)} → ${db(pk)} dB` + (x.before.lufs > -69 && x.after.lufs > -69 ? ` · ${db(x.before.lufs)} → ${db(x.after.lufs + (S.e.norm || S.e.gain ? pk - x.after.peak : 0))} LUFS` : ""); $("#gd").textContent = !x.quiet && S.mod === "noise" && S.e.fx.noise?.on ? "Found no quiet part to learn the noise from, so it does nothing here" : S.e.fx[S.mod]?.on && VIZ.mod() === S.mod ? "" : modOf().d + (S.e.fx[S.mod]?.on ? "" : ". Off: turn a knob or press the power button"); }
}
function graph() {
  if (!$("#gr") || S.tab !== "fx") return; const x = rend && rend.s === S.sel ? rend.x : null; vt = performance.now() + 500; askTap(); vloop();
  note(x);
}
function scene() {
  const c = $("#gr"); if (!c || S.tab !== "fx") return false; let [g, w, h] = cv(c); const m = modOf(), pl = !!now && !!S.sel && now.id === S.sel.id, col = { ink: css("--ink"), a: css("--a"), mute: css("--mute"), bg: css("--bg"), red: css("--clip") }, vz = VIZ.draw(g, w, h, { mod: S.mod, p: valOf(), on: !!S.e.fx[S.mod]?.on, t: pl ? (now.loop ? pos() % now.d : Math.min(pos(), now.d)) : null, c: col }), has = VIZ.mod() === S.mod; if (has || S.mod === "eq") w = vz[0]; gsz = [w, h]; const ink = css("--ink"), a = css("--a"), mute = css("--mute"), bg = css("--bg"), x = rend && rend.s === S.sel ? rend.x : null, eq = S.mod === "eq";
  if (!has && !eq) { g.font = "8px 'BLONDA Mono',monospace"; g.textBaseline = "top"; for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const X = Math.round(gx(f)); g.globalAlpha = .1; g.fillStyle = ink; g.fillRect(X, 0, 1, h); g.globalAlpha = 1; g.fillStyle = mute; g.fillText(f >= 1000 ? f / 1000 + "k" : f, X + 4, 5); } }
  if (eq) for (const d of [12, 6, 0, -6, -12]) { const Y = Math.round(gy(d)); g.globalAlpha = d ? .1 : .2; g.fillStyle = ink; g.fillRect(0, Y, w, 1); if (d && d > -12) { g.globalAlpha = 1; g.fillStyle = mute; g.fillText((d > 0 ? "+" : "") + d, 5, Y + 3); } }
  g.globalAlpha = 1; if (x && !has) { const top = Math.max(...x.after.sp, ...x.before.sp), Y = (v) => Math.min(h, Math.max(0, 16 + (top - v) / 66 * (h - 16))), line = (sp) => { g.beginPath(); sp.forEach((v, i) => { const X = i / (sp.length - 1) * w; i ? g.lineTo(X, Y(v)) : g.moveTo(X, Y(v)); }); }; line(x.after.sp); g.lineTo(w, h); g.lineTo(0, h); g.globalAlpha = eq ? .1 : .16; g.fillStyle = ink; g.fill(); g.lineWidth = 1; if (!eq) { g.globalAlpha = .9; line(x.after.sp); g.strokeStyle = ink; g.stroke(); } g.globalAlpha = .7; line(x.before.sp); g.strokeStyle = mute; g.setLineDash([2, 3]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
  if (eq) { const p = valOf(), on = S.e.fx.eq?.on, al = on ? 1 : .45, path = () => { g.beginPath(); for (let X = 0; X <= w + 2; X += 2) { const y = gy(Math.max(-15, Math.min(15, DSP.eqDb(p, 20 * Math.pow(1000, X / w))))); X ? g.lineTo(X, y) : g.moveTo(X, y); } }; g.globalAlpha = .28 * al; path(); g.lineTo(w, gy(0)); g.lineTo(0, gy(0)); g.fillStyle = a; g.fill(); g.globalAlpha = al; path(); g.strokeStyle = ink; g.lineWidth = 1.6; g.stroke();
    g.globalAlpha = 1; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "500 9px 'BLONDA Mono',monospace"; EQP.forEach(([f, d], i) => { const X = gx(p[f]), Y = gy(p[d]), s = i === S.nd && on; g.beginPath(); g.arc(X, Y, 9, 0, 7); g.fillStyle = s ? a : bg; g.fill(); g.strokeStyle = on ? ink : mute; g.lineWidth = 1.4; g.stroke(); g.fillStyle = s ? "#101010" : on ? ink : mute; g.fillText("L123H"[i], X + .3, Y + .5); }); g.textAlign = "left"; }
  return has && vz[3];
}
function fxClick(d) {
  if (d.m) { const x = $("#ms").scrollLeft; S.mod = d.m; panel(); $("#ms").scrollLeft = x; return; }
  if (d.f === "cmp") { S.cmp = !S.cmp; panel(); return edited(); }
  keep(); if (d.f === "auto") { S.e.fx = FX.auto(S.sel.type, peakDb(), S.sel.kind); S.e.norm = true; const f = Object.keys(S.e.fx); if (!f.includes(S.mod)) S.mod = f[0]; toast("Auto set " + f.map((k) => FX.by[k].n).join(", ") + ". Change anything you like."); }
  if (d.w) { S.mod = d.w; const x = S.e.fx[S.mod]; if (x) x.on = !x.on; else S.e.fx[S.mod] = FX.std(S.mod, { Threshold: S.mod === "comp" ? Math.max(-40, peakDb() - 14) : S.mod === "ess" ? Math.max(-60, peakDb() - 32) : undefined }); }
  const sx = $("#ms").scrollLeft; S.cmp = false; panel(); $("#ms").scrollLeft = sx; edited();
}
let node = null; const gdown = (e) => { if (e.target.id !== "gr" || S.mod !== "eq") return; const r = e.target.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, p = valOf(); let b = null, d = 26; EQP.forEach(([f, g], i) => { const q = Math.hypot(gx(p[f]) - x, gy(p[g]) - y); if (q < d) { d = q; b = i; } }); if (b === null) return; e.preventDefault(); keep(); node = b; e.target.setPointerCapture(e.pointerId); S.nd = b; vals(); };
const gmove = (e) => { if (node === null || e.target.id !== "gr") return; const r = e.target.getBoundingClientRect(), [f, g] = EQP[node], P = FX.by.eq.p, cl = (q, v) => Math.min(q[2], Math.max(q[1], v)), p = valOf().slice(); p[f] = Math.round(cl(P[f], 20 * Math.pow(1000, (e.clientX - r.left) / gsz[0]))); p[g] = Math.round(cl(P[g], (gsz[1] / 2 - (e.clientY - r.top)) / (gsz[1] / 2) * 15) * 10) / 10; const was = S.e.fx.eq?.on; S.e.fx.eq = { on: true, p }; if (!was) litNow(); edited(); };
function panel() {
  const p = $("#pn"), m = S.sel, og = $("#gr"); if (og) og.width = og.height = 0;   // släpp den gamla ritytan direkt
  p.hidden = !S.tab || !m; if (p.hidden) { p.innerHTML = ""; return; }
  const bar = (t, x) => `<div class="bar"><h3>${t}</h3>${x}</div>`, gp = (t, x, w = "") => `<div class="gp${w}"><div class="lb">${t}</div><div class="gk">${x}</div></div>`, st = (...x) => `<div class="st">${x.join("")}</div>`, bt = (k, t, h = "") => `<button class="k" data-e="${k}" title="${h}">${t}</button>`;
  if (S.tab === "edit") { const mx = Math.min(5, Math.max(.05, m.dur)).toFixed(2); p.innerHTML = `<div class="bar one"><h3>Edit</h3><p id="rg"></p></div>` + FOOT + `<div class="rt">` + gp("Part to keep", st(bt("cut", "Truncate", "Cut away everything outside the marked part (T)"), bt("sil", "Trim silence", "Move the markers past the silence"))) + gp("Level", sl("gain", "Gain", -24, 12, .5) + st(bt("norm", "Normalize"), bt("rev", "Reverse")))
    + gp("Pitch and time", sl("pitch", "Pitch", -24, 24, 1) + sl("time", "Tempo", -1, 1, .005) + st(bt("keep", "Keep length", "Pitch without changing the length"), m.note || m.key ? `<select id="e-tune" class="in" aria-label="Tune to"><option value="">Tune ${esc(nn(m) || m.key)}</option>${DSP.NOTES.map((n, i) => `<option value="${i}">to ${n}${m.note ? "" : m.key.endsWith("m") ? "m" : ""}</option>`).join("")}</select>` : ""), " wd") + gp("Fades", sl("fi", "In", 0, mx, .01, "Fade in") + sl("fo", "Out", 0, mx, .01, "Fade out"), " wd") + "</div>"; vals(); }
  else if (S.tab === "fx") { p.innerHTML = fxPanel(); vals(); }
  else if (S.tab === "chop") p.innerHTML = bar("Chop", `<div class="seg">${[["auto", "Auto"], ["hits", "Hits"], [4, "4"], [8, "8"], [16, "16"]].map(([k, t]) => `<button class="k${S.cm == k ? " on" : ""}" data-c="${k}">${t}</button>`).join("")}</div><p>${au ? `Picked ${au.length} of ${au.all} hits${au.drum ? ", without the ones that sound the same" : ""}` : "Drag a line to move it, double-tap to add or remove"}</p>`) + `<div class="ft"><button class="k" data-c="kit" title="Save the parts and put them on 16 pads">To kit</button><button class="k f" data-c="save">Save ${parts().length} parts</button></div><div id="pads">${au ? [...au].sort((x, y) => x.slot - y.slot).map((q) => `<button data-p="${q.i}">${q.slot + 1}${q.type ? " " + q.type : ""}</button>`).join("") : S.cuts.map((_, i) => `<button data-p="${i}">${i + 1}</button>`).join("")}</div>`;
  else p.innerHTML = bar("Info", `<button class="k" data-an>Analyse again</button>`) + `<div class="ft">${m.o ? `<button class="k" data-back>Restore original</button>` : ""}<button class="k" data-del>Delete sound</button></div><div id="an">${[["Note", nn(m) || "–", m.note ? `${m.note.hz} Hz, ${m.note.cents > 0 ? "+" : ""}${m.note.cents} cents, ${m.note.sure} % sure` : ""], ["Key", m.key || "–", !m.key ? "" : [`Camelot ${DSP.camelot(m.key)}`, m.guess.key && m.est?.key === m.key ? `${m.est.sure} % sure` : "", m.guess.key && m.est?.alt?.length ? `could be ${m.est.alt.join(" or ")}` : ""].filter(Boolean).join(", ")], ["Chords", m.chords?.some(Boolean) ? m.chords.map((c) => c || "·").join("  ") : m.chord || "–", m.chords?.some(Boolean) ? "one per bar" : ""], ["Tempo", m.bpm ? Math.round(m.bpm * 10) / 10 + " bpm" : "–", m.bpm && m.guess.bpm ? "listened out" : ""], ["Length", len(m.dur), m.kind === "loop" && m.bpm ? Math.round(m.dur * m.bpm / 60 * 10) / 10 + " beats" : ""]].map(([a, b, c]) => `<div><span class="lb">${a}</span><b title="${esc(b)}">${esc(b)}</b><small title="${esc(c)}">${esc(c)}&nbsp;</small></div>`).join("")}</div>
<div id="fd2">${[["Name", `<input id="i-name" class="in" value="${esc(m.name)}">`], ["Type", `<select id="i-type" class="in">${DSP.TYPES.map((t) => `<option${t === m.type ? " selected" : ""}>${t}</option>`).join("")}</select>`], ["Kind", `<select id="i-kind" class="in"><option value="shot">One-shot</option><option value="loop"${m.kind === "loop" ? " selected" : ""}>Loop</option></select>`], ["Key", `<select id="i-key" class="in">${keys("None", m.key)}</select>`, m.guess.key], ["Tempo", `<input id="i-bpm" class="in" inputmode="decimal" value="${m.bpm || ""}">`, m.guess.bpm], ["Tags, with commas", `<input id="i-tags" class="in" value="${esc(m.tags.join(", "))}">`]].map(([t, x, g]) => `<label class="c"><span class="lb">${t}${g ? "<span>guessed</span>" : ""}</span>${x}</label>`).join("")}</div>${S.cols.length ? `<div id="cs">${S.cols.map((c) => `<button class="k${m.cols.includes(c.id) ? " on" : ""}" data-col="${c.id}">${esc(c.name)}</button>`).join("")}</div>` : ""}`;
}
const keys = (t, v) => `<option value="">${t}</option>` + ["", "m"].map((s) => DSP.NOTES.map((n) => `<option${n + s === v ? " selected" : ""}>${n + s}</option>`).join("")).join("");
// AUTO: de valda delarna, var och en med snittets nummer (i), a, b, typ och plats på 16 pads
let au = null; const drumish = (m) => m.type === "Drums" || DSP.DRUM.has(m.type) || /drum|perc|beat|break/i.test(m.name), autoOf = (m, b, at) => { const drum = drumish(m), r = DSP.chop(b, drum, at), l = r.parts; l.all = r.cuts.length; l.drum = drum; l.cuts = r.cuts; return l; };
const recut = () => { if (S.cm === "auto") { au = autoOf(S.sel, S.buf, S.cuts); panel(); wave(); } };
const parts = () => au ? au : S.cuts.map((_, i) => ({ i, a: S.cuts[i], b: S.cuts[i + 1] ?? 1, type: "", slot: i }));
// sparar delarna som egna ljud. De hör inte hemma i loopens mapp, men får taggen Chop
async function saveParts(m, bf, l) { const o = []; let k = {}; for (const q of l) { const b = DSP.render(bf, { ...NEW(), a: q.a, b: q.b, fi: .0005, fo: Math.min(.012, (q.b - q.a) * bf.duration / 4) }), t = q.type || (DSP.DRUM.has(m.type) ? DSP.analyse(b, "one-shot").type : ""), n = q.type ? `${q.type} ${k[q.type] = (k[q.type] || 0) + 1}` : String(o.length + 1).padStart(2, "0"); o.push(await addEdited(q.type ? `${n} ${m.name}` : `${m.name} ${n}`, b, m, { kind: "shot", cols: [], tags: [...new Set([...m.tags, "Chop"])], ...(t ? { type: t, guess: { type: true } } : {}) })); } return o; }
const undoParts = (l, f) => async () => { f?.(); await remove(l); };
// i ett öppet kit: loopen man har markerat delas och läggs på de tomma paddarna
async function chopTo(m) {
  const k = kits.now(); if (!k || !m) return; const free = k.pads.map((p, i) => p ? -1 : i).filter((i) => i >= 0); if (!free.length) return toast("All pads are taken. Clear some first"); toast("Listening to " + m.name, null, 60000);
  try { const b = await buffer(m), l = autoOf(m, b), was = [...k.pads], out = []; for (const q of l) { if (!free.length) break; const j = Math.max(0, free.indexOf(q.slot)); out.push({ ...q, slot: free.splice(j, 1)[0] }); }
    const s = await saveParts(m, b, out); s.forEach((x, i) => { k.pads[out[i].slot] = kits.pad(x.id); }); kits.save(k); draw(); toast(`${s.length} parts on the pads`, undoParts(s, () => { k.pads = was; kits.save(k); }), 9000); } catch { toast("Could not chop this sound"); }
}
function cut(k) { S.cm = k; au = null; if (!S.buf) return; if (k === "auto") { au = autoOf(S.sel, S.buf); S.cuts = au.cuts; } else if (k === "hits") { const h = DSP.hits(DSP.mono(S.buf)).at.map((x) => x / S.buf.length).slice(0, 32); S.cuts = h.length && h[0] < .02 ? [0, ...h.slice(1)] : [0, ...h]; } else S.cuts = Array.from({ length: +k }, (_, i) => i / k); panel(); wave(); }
const part = (i) => { const q = au?.find((x) => x.i === i); return q ? [q.a, q.b] : [S.cuts[i], S.cuts[i + 1] ?? 1]; };
async function addEdited(name, b, src, extra) { const blob = DSP.wav(b), a = DSP.analyse(b, ""), m = { ...a, type: src.type, key: "", bpm: 0, id: uid(), name, t: Date.now(), fav: false, tags: [...src.tags], cols: [...src.cols], from: src.id, demo: src.demo, guess: {}, ...extra }; listen(m, b); await put(m, blob); S.all.push(m); return m; }
const shift = (k, st) => { if (!k) return ""; st = Math.round(st); const mi = k.endsWith("m"), n = DSP.NOTES.indexOf(mi ? k.slice(0, -1) : k); return DSP.NOTES[((n + st) % 12 + 12) % 12] + (mi ? "m" : ""); };

$("#pn").addEventListener("pointerdown", (e) => { if (e.target.type === "range") keep(); const p = e.target.dataset.p; if (p !== undefined && S.buf) { const [a, b] = part(+p), d = S.buf.duration; start(S.buf, S.sel.id, false, a * d, (b - a) * d); } });
$("#pn").addEventListener("keydown", (e) => { if (e.target.type === "range" && e.key.startsWith("Arrow")) keep(); if (e.target.dataset.p && e.key === "Enter") { const [a, b] = part(+e.target.dataset.p), d = S.buf.duration; start(S.buf, S.sel.id, false, a * d, (b - a) * d); } });
$("#pn").addEventListener("pointerdown", gdown); $("#pn").addEventListener("pointermove", gmove); for (const t of ["pointerup", "pointercancel"]) $("#pn").addEventListener(t, () => { node = null; });
$("#pn").addEventListener("input", (e) => { const k = e.target.id; if (k.startsWith("x-")) { const i = +k.slice(2), was = S.e.fx[S.mod], p = valOf().slice(); p[i] = abs(modOf().p[i], +e.target.value); S.e.fx[S.mod] = { on: true, p }; if (!was?.on) litNow(); return edited(); } if (k.startsWith("e-")) { const n = k.slice(2), v = +e.target.value; S.e[n] = n === "time" ? Math.pow(2, -v) : v; edited(); } });
// ratten: dra uppåt eller nedåt, dubbelklick nollställer, dubbelklick på siffran skriver, hjulet finjusterar
let kd = null, wt = 0; const turn = (el, x) => { el.value = +el.min + Math.max(0, Math.min(1, x)) * (el.max - el.min); el.dispatchEvent(new Event("input", { bubbles: true })); }, at01 = (el) => (el.value - el.min) / (el.max - el.min);
function knobs(PN, ok, keep, typed) {
PN.addEventListener("pointerdown", (e) => { const v = e.target.closest(".kb svg"); if (!v || !ok()) return; e.preventDefault(); keep(); const el = v.parentNode.querySelector("input"); v.setPointerCapture(e.pointerId); kd = { el, y: e.clientY, x: at01(el) }; });
PN.addEventListener("pointermove", (e) => { if (!kd) return; kd.x += (kd.y - e.clientY) / 170 * (e.shiftKey ? .2 : 1); kd.x = Math.max(0, Math.min(1, kd.x)); kd.y = e.clientY; turn(kd.el, kd.x); });
for (const t of ["pointerup", "pointercancel"]) PN.addEventListener(t, () => { kd = null; });
PN.addEventListener("wheel", (e) => { const v = e.target.closest(".kb svg"); if (!v || !ok()) return; e.preventDefault(); if (e.timeStamp - wt > 600) keep(); wt = e.timeStamp; const el = v.parentNode.querySelector("input"); turn(el, at01(el) - Math.sign(e.deltaY) * Math.max(.01, el.step / (el.max - el.min))); }, { passive: false });
PN.addEventListener("dblclick", (e) => {
  const k = e.target.closest(".kb"); if (!k || !ok()) return; const el = k.querySelector("input"), o = k.querySelector("output"); if (e.target.closest("svg")) { keep(); el.value = k.dataset.s; el.dispatchEvent(new Event("input", { bubbles: true })); return; } if (!e.target.closest("output") || o.firstElementChild) return;
  const i = Object.assign(document.createElement("input"), { className: "ty", value: o.textContent.replace(/[^\d.,k+-]/gi, "").replace(/^\+/, "") }); i.setAttribute("aria-label", el.getAttribute("aria-label")); o.textContent = ""; o.append(i); i.focus(); i.select(); let done = false;
  const end = (yes) => { if (done) return; done = true; const t = i.value.trim().toLowerCase().replace(",", "."), n = parseFloat(t) * (/k/.test(t) ? 1000 : 1); i.remove(); if (yes && isFinite(n)) { keep(); typed(el, n); el.dispatchEvent(new Event("input", { bubbles: true })); } vals(); };
  i.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Enter") end(true); if (ev.key === "Escape") end(false); }; i.onblur = () => end(true);
});
}
knobs($("#pn"), () => !!S.buf, () => keep(), (el, n) => { const id = el.id; el.value = id[0] === "x" ? nrm(modOf().p[+id.slice(2)], Math.max(modOf().p[+id.slice(2)][1], n)) : id === "e-time" ? n > 0 ? Math.log2(base() ? n / base() : 100 / n) : 0 : n; });
$("#pn").addEventListener("change", (e) => { const k = e.target.id, m = S.sel, v = e.target.value.trim(); if (k === "e-tune" && v !== "") { keep(); const now = m.note ? m.note.midi + m.note.cents / 100 : DSP.NOTES.indexOf(m.key.replace(/m$/, "")); let d = +v - now; d = ((d % 12) + 18) % 12 - 6; S.e.pitch = Math.round(d * 100) / 100; edited(); return toast(`Pitch ${F.pitch(S.e.pitch)} takes it to ${DSP.NOTES[+v]}`); }
  if (k === "fp" && v) { keep(); S.e.fx = FX.make(FX.PRE[v](peakDb())); S.cmp = false; S.mod = Object.keys(S.e.fx)[0]; panel(); $("#fp").value = v; edited(); return toast(v + " is set. Change anything you like."); } if (!k.startsWith("i-")) return; if (k === "i-name") { if (v) m.name = v; } else if (k === "i-tags") m.tags = [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))]; else if (k === "i-bpm") { m.bpm = Math.max(0, Math.min(400, parseFloat(v.replace(",", ".")) || 0)); m.guess.bpm = false; } else { m[k.slice(2)] = v; m.guess[k.slice(2)] = false; } put(m); draw(); });
$("#pn").addEventListener("click", async (e) => {
  const b = e.target.closest("button"), m = S.sel; if (!b || !m) return; const d = b.dataset;
  if ((d.m || d.f || d.w) && S.buf) return fxClick(d);
  if (d.e && S.buf) {
    if (d.e === "undo") { setE(JSON.parse(S.undo.pop())); if (S.tab === "fx") panel(); return edited(); }
    if (d.e === "cut") return truncate();
    if (d.e === "reset") { keep(); setE(NEW()); S.cmp = false; if (S.tab === "fx") panel(); return edited(); }
    if (d.e === "sil") { const [a, z] = DSP.silence(S.buf); keep(); S.e.a = a; S.e.b = z; return edited(); }
    if (d.e === "over") return overwrite(m);
    if (d.e === "save") { S.cmp = false; const b = await out(), x = S.e; if (!b || S.sel !== m) return; const name = m.name.replace(/ edit( \d+)?$/, ""), n = S.all.filter((y) => y.name.startsWith(name + " edit")).length; const nm = await addEdited(name + " edit" + (n ? " " + (n + 1) : ""), b, m, { kind: m.kind, ...after(m, x) }); S.e = NEW(); draw(); select(nm); return toast("Saved as a new sound"); }
    keep(); S.e[d.e] = !S.e[d.e]; edited();
  } else if ((d.c === "save" || d.c === "kit") && S.buf) {
    const l = parts(), bf = S.buf; b.disabled = true; stop(); const o = await saveParts(m, bf, l); let k = null; if (d.c === "kit") { S.tab = ""; const ids = []; o.forEach((x, i) => { if (l[i].slot < 16) ids[l[i].slot] = x.id; }); k = kits.make(m.name, ids); }
    draw(); panel(); toast(o.length + " parts saved" + (k ? o.length > 16 ? ", the first 16 are on the pads" : " and on the pads" : " in the library"), undoParts(o, () => { if (k) kits.drop(k); }), 9000); }
  else if (d.c) cut(d.c);
  else if (d.col) { m.cols = m.cols.includes(d.col) ? m.cols.filter((x) => x !== d.col) : [...m.cols, d.col]; put(m); draw(); panel(); }
  else if ("an" in d && S.buf) { listen(m, S.buf, true); await put(m); draw(); panel(); toast("Listened again: " + (about(m))); }
  else if ("del" in d) remove([m]); else if ("back" in d) restore(m);
});
const after = (m, x) => ({ key: shift(m.key, x.pitch), bpm: m.bpm ? Math.round(m.bpm / x.time / (x.keep ? 1 : Math.pow(2, -x.pitch / 12)) * 10) / 10 : 0 });
// ersätter ljudet i en rad med nytt ljud; namn, typ, taggar och samlingar är kvar
async function swap(m, blob, b, ch) { const { type, key, bpm, kind, guess, note, chord, chords, est, ...a } = DSP.analyse(b, ""); if (!H) await putFile(m.id, blob); Object.assign(m, a, ch, { v: (m.v || 0) + 1 }); { const k = m.key, g = m.guess.key; m.guess.key = false; listen(m, b); if (k || !m.key) { m.key = k; m.guess.key = g; } } await put(m, H ? blob : undefined); cache.delete(m.id); const o = ready.get(m.id); if (o) { URL.revokeObjectURL(o.url); ready.delete(m.id); } if (S.sel === m) { S.sel = null; select(m, picked() !== m); } draw(); }
async function overwrite(m) {
  S.cmp = false; const b = await out(), x = S.e; if (!b || S.sel !== m) return; stop();
  try { const old = await file(m.id), had = m.o, was = { key: m.key, bpm: m.bpm, o: had }; if (!had) { await putFile(m.id + ":o", old); } await swap(m, DSP.wav(b), b, { ...after(m, x), o: had || { key: m.key, bpm: m.bpm } });
    toast("Saved. The original is kept as a backup under Info.", async () => { if (!S.all.includes(m)) return; await swap(m, old, await DSP.decode(old, new OfflineAudioContext(1, 1, DSP.SR)), was); if (!had) await putFile(m.id + ":o", null); panel(); }, 8000); } catch { toast("Not saved: this browser is out of space"); }
}
async function restore(m) { const f = await file(m.id + ":o"); if (!f) return toast("There is no backup for this sound"); stop(); await swap(m, f, await DSP.decode(f, new OfflineAudioContext(1, 1, DSP.SR)), { key: m.o.key, bpm: m.o.bpm, o: undefined }); await putFile(m.id + ":o", null); panel(); toast("The original is back"); }
async function remove(ms) { stop(); toast("Removing " + (ms.length === 1 ? ms[0].name : ms.length + " sounds"), null, 60000); const fs = await Promise.all(ms.map(async (m) => [m, await file(m.id), m.o && await file(m.id + ":o")])), ids = new Set(ms.map((m) => m.id)); S.all = S.all.filter((m) => !ids.has(m.id)); if (ids.has(S.sel?.id)) S.sel = null; if (ids.has(S.sim?.id)) S.sim = null; await wipe([...ids]); draw(); panel(); toast(ms.length === 1 ? "Deleted " + ms[0].name : ms.length + " sounds removed", async () => { for (const [m, f, o] of fs) { S.all.push(m); await put(m, f); if (o) await putFile(m.id + ":o", o); } draw(); }); }

// vågen: dra trim, fades eller snitt; klicka för att spela därifrån; rulla eller nyp för att zooma
let grab = null; const fing = new Map(), WV = $("#wv"), fx = (e) => { const r = WV.getBoundingClientRect(); return (e.clientX - r.left) / r.width; }, wx = (e) => Math.min(1, Math.max(0, S.v.a + fx(e) * span())), px = (u) => Math.abs(u) / span() * WV.clientWidth;
const playAt = async (x) => { clearTimeout(et); if (isEd()) { const e = S.e, b = await out(); if (!b) return; let f = (x - e.a) / (e.b - e.a); if (f < 0 || f >= 1) f = 0; else if (e.rev) f = 1 - f; start(b, S.sel.id, S.loop && S.sel.kind === "loop", f * (rend?.body || b.duration)); } else if (S.tab === "chop") { const i = Math.max(0, S.cuts.filter((c) => c <= x).length - 1), [a, z] = part(i); start(S.buf, S.sel.id, false, a * S.buf.duration, (z - a) * S.buf.duration); } else start(S.buf, S.sel.id, S.loop && S.sel.kind === "loop", Math.min(.999, x) * S.buf.duration); };
function under(e) {
  const x = wx(e), r = WV.getBoundingClientRect(), y = e.clientY - r.top, tol = e.pointerType === "touch" ? 24 : 12; if (!S.tab || S.tab === "info") return null;
  if (span() < .9999 && y > r.height - 14) return "bar";
  if (isEd()) { const [l, q] = fades(), E = S.e, m = 7 / WV.clientWidth * span(), c = [["a", E.a], ["b", E.b]], f = [["l", Math.max(E.a + l, E.a + m)], ["r", Math.min(E.b - q, E.b - m)]]; let best = null, d = tol; for (const [n, u] of y < TOP + 18 ? f : c) if (px(u - x) < d) { d = px(u - x); best = n; } return best; }
  let b = null, d = tol; S.cuts.forEach((c, i) => { if (i && px(c - x) < d) { d = px(c - x); b = i; } }); return b;
}
WV.onpointerdown = (e) => {
  if (!S.buf) return; ctx(); fing.set(e.pointerId, fx(e)); WV.setPointerCapture(e.pointerId); if (fing.size === 2) { grab = "pinch"; return; }
  grab = under(e); if (isEd() && /^[ablr]$/.test(grab)) keep(); if (grab === null) { grab = { x: fx(e), u: wx(e), moved: false }; }
};
WV.onpointermove = (e) => {
  if (!fing.has(e.pointerId)) { const u = S.buf && under(e); WV.style.cursor = u === "bar" ? "grab" : u !== null && u !== undefined ? "ew-resize" : "default"; return; }
  const old = fing.get(e.pointerId), nw = fx(e), x = wx(e), E = S.e; if (grab === "pinch") { const o = [...fing.entries()].find(([i]) => i !== e.pointerId); if (o) { const d0 = Math.abs(old - o[1]), d1 = Math.abs(nw - o[1]); pan(-(nw - old) / 2 * span()); if (d0 > .01 && d1 > .01) zoom(d0 / d1, (nw + o[1]) / 2); } fing.set(e.pointerId, nw); return; }
  fing.set(e.pointerId, nw);
  if (grab === "bar") return pan(nw - old); if (grab === null) return;
  if (typeof grab === "object") { if (!grab.moved && Math.abs(nw - grab.x) * WV.clientWidth > 6) { grab.moved = true; if (S.tab === "edit") keep(); } if (!grab.moved) return; if (S.tab === "edit") { E.a = Math.min(grab.u, x); E.b = Math.max(E.a + .0005, grab.u, x); edited(); } else if (S.tab) pan(-(nw - old) * span()); return; }
  if (grab === "a") E.a = Math.min(x, E.b - .0005); else if (grab === "b") E.b = Math.max(x, E.a + .0005);
  else if (grab === "l" || grab === "r") { const s = Math.max(0, grab === "l" ? x - E.a : E.b - x), k = (grab === "l") !== E.rev ? "fi" : "fo"; E[k] = Math.round(Math.min(s, E.b - E.a) * S.buf.duration * factor() * 1000) / 1000; }
  else if (typeof grab === "number") { S.cuts[grab] = Math.min((S.cuts[grab + 1] ?? 1) - .001, Math.max(S.cuts[grab - 1] + .001, x)); return wave(); }
  edited();
};
WV.onpointerup = (e) => { const g = grab; fing.delete(e.pointerId); if (g === "pinch") { if (!fing.size) grab = null; return; } grab = null; if (g === "a" || g === "b") { S.e[g] = DSP.zero(S.buf, S.e[g]); edited(); } else if (typeof g === "number") { S.cuts[g] = DSP.zero(S.buf, S.cuts[g]); wave(); recut(); } else if (g && typeof g === "object" && S.buf) { if (!g.moved) playAt(wx(e)); else if (S.tab === "edit") { S.e.a = DSP.zero(S.buf, S.e.a); S.e.b = DSP.zero(S.buf, S.e.b); edited(); } } };
WV.onpointercancel = (e) => { fing.delete(e.pointerId); if (!fing.size) grab = null; };
WV.addEventListener("wheel", (e) => { if (!S.buf || !S.tab || S.tab === "info") return; e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan(e.deltaX / WV.clientWidth * span()); else zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? .012 : .005)), fx(e)); }, { passive: false });
WV.ondblclick = (e) => { if (S.tab === "edit" && under(e) === null && (S.e.a > 0 || S.e.b < 1)) { keep(); S.e.a = 0; S.e.b = 1; return edited(); } if (S.tab !== "chop") return; const x = wx(e), i = S.cuts.findIndex((c, k) => k && px(c - x) < 14); if (i > 0) S.cuts.splice(i, 1); else if (S.cuts.length < (au ? 200 : 32)) S.cuts = [...S.cuts, DSP.zero(S.buf, x)].sort((a, b) => a - b); if (au) return recut(); S.cm = ""; panel(); wave(); };
$("#zz").onclick = (e) => { const z = e.target.closest("button")?.dataset.z; if (z === "fit") { S.v = { a: 0, b: 1 }; wave(); } else if (z) zoom(z === "in" ? .5 : 2, .5); };

// ---- lägga till
const AUD = /\.(wav|wave|aiff?|aifc|mp3|m4a|flac|ogg|caf)$/i; let busy = false;
// egna mappar: läggs en mapp in får varje ljud ligga i en mapp med samma namn som på datorn
const folder = (name) => { let c = S.cols.find((x) => x.name.toLowerCase() === name.toLowerCase()); if (!c) S.cols.push(c = { id: uid(), name: name.slice(0, 40) }); return c; };
async function add(files, demo, drop) {
  const to = drop ?? (S.nav[0] === "c" ? S.nav : "");
  if (busy) return toast("Still reading the last files");
  for (const z of files.filter((f) => /\.zip$/i.test(f.blob.name || ""))) { files = files.filter((f) => f !== z); try { const l = (await ZIP.open(z.blob)).filter((x) => !/(^|\/)(__MACOSX\/|\._)/.test(x.name)), j = l.find((x) => /(^|\/)library\.json$/.test(x.name)); if (j) { await merge(l, j); if (!files.length) return; } else { toast("Opening " + z.name, null, 60000); for (const x of l.filter((x) => AUD.test(x.name))) { const nm = x.name.split("/").pop(); files.push({ name: nm, blob: new File([await x.get()], nm), tag: x.name.split("/").slice(-2, -1)[0] || "", dir: x.name.split("/").slice(-2, -1)[0] || "" }); } } } catch (e) { return toast(/big/.test(e.message) ? "That zip is over 4 GB. Unpack it and add the folder." : "Could not open " + z.name); } }
   busy = true; let ok = 0, bad = 0, dup = 0; const fs = files.filter((f) => demo || AUD.test(f.blob.name));
  if (!fs.length) { busy = false; return toast("No audio files in what you dropped"); }
  try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch {}
  const own = (f) => !drop && f.dir ? folder(f.dir) : null, cn = S.cols.length; fs.forEach(own); if (S.cols.length !== cn) await saveCols(); let put2 = 0; const used = new Set();
  for (const f of fs) {
    const name = f.name.replace(/\.[^.]+$/, ""); toast(`Listening to ${ok + bad + dup + 1} of ${fs.length}`, null, 60000);
    const dir = own(f), old = S.all.find((m) => m.name === name && m.size === f.blob.size); if (dir) used.add(dir.id);
    if (old) { dup++; if (dir) { const t = DSP.fromName(f.dir).type; let ch = false; if (!old.cols.includes(dir.id)) { old.cols.push(dir.id); ch = true; } if (f.tag && !old.tags.includes(f.tag)) { old.tags.push(f.tag); ch = true; } if (t && old.guess.type && old.type !== t) { old.type = t; old.guess.type = false; ch = true; } if (ch) { try { await put(old); put2++; } catch {} if (put2 % 40 === 0) draw(); } } continue; }
    try { const b = await DSP.decode(f.blob, new OfflineAudioContext(1, 1, DSP.SR)); if (b.length < 64) throw 0; const m = { ...DSP.analyse(b, name, f.dir), id: uid(), name, size: f.blob.size, t: Date.now() + ok / 1000, fav: false, tags: f.tag ? [f.tag] : [], cols: dir ? [dir.id] : to[0] === "c" ? [to.slice(2)] : [], demo: !!demo }; if (to === "fav") m.fav = true; if (to[0] === "t") { m.type = to.slice(2); m.guess.type = false; } await put(m, f.blob); S.all.push(m); ok++; if (ok % 12 === 0) draw(); } catch { bad++; }
    await new Promise((r) => setTimeout(r));
  }
  busy = false; draw(); toast([ok + (ok === 1 ? " sound added" : " sounds added"), dup && dup + " already here", put2 && put2 + " put in folders", bad && bad + " could not be read"].filter(Boolean).join(", ") + (ok && !db && !H ? ". This window can't keep them: save the library file before you close it." : ""), null, ok && !db && !H ? 12000 : 5000);
}
const wrap = (l) => [...l].map((f) => ({ name: f.name, blob: f, tag: (f.webkitRelativePath || "").split("/").slice(-2, -1)[0] || "", dir: (f.webkitRelativePath || "").split("/").slice(-2, -1)[0] || "" }));
for (const i of ["#fi", "#fd"]) $(i).onchange = (e) => { const l = wrap(e.target.files); e.target.value = ""; add(l); };
$("#ad").onclick = $("#ea").onclick = (e) => plug.ON && APP?.standard ? $("#lf").click() : $("#fi").click(); $("#af").onclick = $("#ef").onclick = () => $("#fd").click(); $("#ed").onclick = async () => { ctx(); toast("Making demo sounds", null, 60000); await new Promise((r) => setTimeout(r, 30)); await add(DSP.demos().map(([name, blob]) => ({ name, blob })), true); if (!S.sel && S.all[0]) select(S.all.find((m) => m.kind === "loop") || S.all[0]); };
// Släppta filer läses direkt. Bara mappar går via webbläsarens mappläsare, som är avstängd i låsta rutor; då sägs det i klartext.
async function walk(en, tag, o) { if (en.isFile) { const f = await new Promise((r) => en.file(r, () => r(null))); if (f) o.push({ name: f.name, blob: f, tag, dir: tag }); else o.shut = true; } else { const rd = en.createReader(); for (;;) { const l = await new Promise((r) => rd.readEntries(r, () => { o.shut = true; r([]); })); if (!l.length) break; for (const x of l) await walk(x, en.name, o); } } }
let dd = 0, own = false; const ext = (e) => !own && [...(e.dataTransfer?.types || [])].includes("Files"), lit = (b) => { $$(".n.dr").forEach((x) => x !== b && x.classList.remove("dr")); b?.classList.add("dr"); };
const dt = (e) => { const b = e.target.closest?.("[data-n]"); return b && /^(c:|t:|fav)/.test(b.dataset.n) ? b : null; }, over = (on) => { $("#dz").hidden = !on; $("#nv").classList.toggle("tg", on || own); if (!on) lit(null); };
addEventListener("dragenter", (e) => { if (ext(e)) { dd++; over(true); } }); addEventListener("dragleave", (e) => { if (ext(e) && --dd <= 0) { dd = 0; over(false); } });
addEventListener("dragover", (e) => { if (!ext(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; const b = dt(e); lit(b); $("#dz").textContent = b ? "Drop in " + b.querySelector("span").textContent : "Drop to add"; });
addEventListener("drop", async (e) => {
  if (!ext(e)) return; e.preventDefault(); const to = dt(e)?.dataset.n, o = [], dirs = []; dd = 0; over(false);
  for (const i of e.dataTransfer.items) { if (i.kind !== "file") continue; const en = i.webkitGetAsEntry?.(); if (en?.isDirectory) dirs.push(en); else { const f = i.getAsFile(); if (f) o.push(...wrap([f])); } }
  for (const d of dirs) await walk(d, "", o);
  if (!o.length && o.shut) return toast("Folders can't be dropped in this window. Use the folder button at the top, or drop the files.", null, 9000); add(o, false, to);
});

// ---- biblioteksfilen: allt i en fil, för flytt mellan maskiner och som säkerhetskopia
const clean = (t) => t.replace(/[/\\:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "") || "sound", extOf = (f) => ((f.name || "").match(/\.[a-z0-9]+$/i)?.[0] || ".wav").toLowerCase();
async function pack(l, title) {
  const used = new Set(), sounds = [], uniq = (dir, n, x) => { let t = dir + n + x, i = 2; while (used.has(t.toLowerCase())) t = `${dir}${n} ${i++}${x}`; used.add(t.toLowerCase()); return t; };
  async function* files() { for (const m of l) { const f = await file(m.id); if (!f) continue; const { like, ...a } = m, name = uniq(m.type + "/", clean(m.name), extOf(f)); let orig; if (m.o) { const o = await file(m.id + ":o"); if (o) { orig = uniq(".originals/", clean(m.name), extOf(o)); yield { name: orig, blob: o }; } } sounds.push({ ...a, file: name, orig }); yield { name, blob: f }; }
    const cs = new Set(sounds.flatMap((m) => m.cols)); yield { name: "library.json", blob: new Blob([JSON.stringify({ app: "BLONDA SOUNDS", format: 1, saved: new Date().toISOString(), cols: S.cols.filter((c) => l.length === S.all.length || cs.has(c.id)), kits: S.kits.filter((k) => l.length === S.all.length || k.pads.every((p) => !p || l.some((m) => m.id === p.s))), beats: S.beats.filter((b) => l.length === S.all.length || S.kits.some((k) => k.id === b.id && k.pads.every((p) => !p || l.some((m) => m.id === p.s)))), sounds })]) }; }
  const z = await ZIP.make(files(), (n) => { if (n % 10 === 0) toast(`Packing ${n}`, null, 60000); }); return { data: z, filename: `${clean(title)} ${new Date().toLocaleDateString("sv")}.zip`, n: sounds.length };
}
const mb = (n) => n > 1e9 ? (n / 1e9).toFixed(1) + " GB" : n > 1e6 ? Math.round(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
async function saveFile(filename, data) { if (H) { try { return !!(await nat("save", { t: await send(data), name: filename })); } catch (e) { toast("Could not save the file"); return false; } } if (window.claude) { const dl = await claude.use("downloads"); if (!dl) { toast("Files can't be saved from this window. Open the page in your browser."); return false; } try { await dl.save({ filename, data }); return true; } catch (e) { toast(e?.code === "declined" ? "Nothing was saved" : e?.code === "too_large" ? "Too big to save here. Save one folder at a time." : "Could not save the file here"); return false; } } const a = document.createElement("a"); a.href = URL.createObjectURL(data); a.download = filename; a.click(); return true; }
async function saveLib(l, title) { if (!l.length) return toast("There are no sounds to save yet"); if (busy) return toast("Still reading the last files"); busy = true; try { toast("Packing", null, 60000); const z = await pack(l, title); if (await saveFile(z.filename, z.data)) toast(`${z.n} sounds in one file, ${mb(z.data.size)}. Add it in BLONDA SOUNDS on the other machine.`, null, 10000); } catch (e) { toast(e.big ? "Over 4 GB in one file. Pick a folder or a type on the left and save that part." : "Could not pack the library", null, 9000); } busy = false; }
// Läser in en biblioteksfil: nya ljud läggs till, samma ljud byts bara om filens version är nyare. Inget tas bort.
async function merge(l, j) {
  busy = true; let ok = 0, up = 0, same = 0, bad = 0; try {
    const root = j.name.slice(0, -12), d = JSON.parse(await (await j.get()).text()), at = new Map(l.map((x) => [x.name.normalize("NFC"), x])), map = {}, smap = {}; if (!Array.isArray(d.sounds)) throw Error("format");
    for (const c of d.cols || []) { const h = S.cols.find((x) => x.id === c.id) || S.cols.find((x) => x.name.toLowerCase() === String(c.name).toLowerCase()); if (h) map[c.id] = h.id; else { const n = { id: String(c.id), name: String(c.name) }; S.cols.push(n); map[c.id] = n.id; } } await saveCols();
    for (const x of d.sounds) {
      toast(`Reading ${ok + up + same + bad + 1} of ${d.sounds.length}`, null, 60000);
      try {
        const { file: f, orig, ...m } = x, h = S.all.find((y) => y.id === m.id); if (!/^[a-z0-9]+$/i.test(m.id) || !DSP.TYPES.includes(m.type) || !Array.isArray(m.vec)) throw 0; if (h ? (h.u || 0) >= (m.u || 0) : S.all.some((y) => y.name === m.name && y.size && y.size === m.size && (smap[m.id] = y.id))) { same++; continue; }
        const get = async (n) => { const e = at.get((root + n).normalize("NFC")); return e && new File([await e.get()], n.split("/").pop()); }, b = await get(f); if (!b) throw 0; const o = orig && await get(orig); if (!o) delete m.o; m.name = String(m.name); m.tags = (m.tags || []).map(String); m.cols = (m.cols || []).map((c) => map[c]).filter(Boolean); m.kind = m.kind === "loop" ? "loop" : "shot"; m.key = DSP.NOTES.includes(String(m.key).replace(/m$/, "")) ? m.key : ""; m.bpm = +m.bpm || 0; m.dur = +m.dur || 0; m.guess ||= {}; for (const k of ["hi", "lo"]) m[k] = (m[k] || []).map(Number);
        if (h) { S.all.splice(S.all.indexOf(h), 1); cache.delete(m.id); const r = ready.get(m.id); if (r) { URL.revokeObjectURL(r.url); ready.delete(m.id); } if (S.sel === h) S.sel = null; if (S.sim === h) S.sim = null; up++; } else ok++;
        await put(m, b, true); S.all.push(m); await putFile(m.id + ":o", o || null);
      } catch { bad++; }
    }
    for (const x of d.kits || []) { const k = kits.tidy(x, smap), h = k && S.kits.find((y) => y.id === k.id); if (!k || (h && (h.u || 0) >= k.u)) continue; if (h) S.kits.splice(S.kits.indexOf(h), 1); S.kits.push(k); kits.save(k); }
    for (const x of d.beats || []) { const b = beat.tidy(x), h = b && S.beats.find((y) => y.id === b.id); if (!b || (h && (h.u || 0) >= b.u)) continue; S.beats = S.beats.filter((y) => y !== h); S.beats.push(b); beat.save(b); }
    draw(); panel(); toast([ok + " sounds added", up && up + " updated", same && same + " already here", bad && bad + " could not be read"].filter(Boolean).join(", "), null, 8000);
  } catch { toast("That library file could not be read"); } busy = false;
}
async function libInfo() {
  if (H) { APP = await nat("info"); $("#li").textContent = `${S.all.length} ${S.all.length === 1 ? "sound" : "sounds"} in ${APP.folder}.` + (APP.icloud ? " Synced by iCloud." : "") + (S.far ? ` ${S.far} not downloaded to ${HERE()} yet: press Sync.` : ""); $("#lf").hidden = $("#lr").hidden = false; $("#lt").textContent = APP.icloud ? "Your library is in iCloud Drive. Choose the same folder on your other machines and they stay in sync by themselves." : plug.ON ? "Choose the BLONDA SOUNDS folder, the same one as in the app." : "To sync your machines, choose a folder in iCloud Drive here, and the same folder on the others. Your sounds are copied there. The old folder is left as it is."; }
  const n = S.all.length, nav = $(".n.on span")?.textContent; let use = 0; try { use = (await navigator.storage.estimate()).usage || 0; } catch {}
  if (!H) $("#li").textContent = db ? `${n} ${n === 1 ? "sound" : "sounds"} saved in this browser${use > 1e5 && n ? ", " + mb(use) : ""}.` : "This window can't keep sounds after you close it. Open the page in your browser, or save the library file."; const v = S.nav !== "all" && cur.length && !S.sim; $("#l2").hidden = !v; if (v) $("#l2").textContent = `Save only ${nav}`;
}
$("#bk").onclick = () => $(`[data-tab=${S.tab}]`)?.click();
$("#sy").onclick = () => { libInfo(); $("#dg").showModal(); };
$("#lr").onclick = () => nat("reveal"); $("#lf").onclick = async () => { try { stop(); const r = await nat("folder"); if (!r.ok) return; S.sel = S.sim = null; await reload(true); libInfo(); $("#dg").close(); toast(r.moved ? `${r.moved} sounds copied to the new folder` : "The library in that folder is open", null, 8000); } catch (e) { toast("Could not use that folder: " + (e.message || e), null, 9000); } };
$("#l1").onclick = () => { $("#dg").close(); saveLib(S.all, "BLONDA SOUNDS"); }; $("#l2").onclick = () => { $("#dg").close(); saveLib(S.all.filter((m) => S.nav === "fav" ? m.fav : S.nav[0] === "t" ? m.type === S.nav.slice(2) : m.cols.includes(S.nav.slice(2))), "BLONDA SOUNDS " + $(".n.on span").textContent); }; $("#l3").onclick = () => { $("#dg").close(); $("#fi").click(); };

// ---- dra ut: en rad ger originalfilen, namnet i spelaren ger ljudet som det låter just nu (med redigeringen)
const ready = new Map(), offer = (m, blob, name) => { const old = ready.get(m.id); if (old) URL.revokeObjectURL(old.url); ready.set(m.id, { blob, url: URL.createObjectURL(blob), name: name.replace(/[/\\:*?"<>|]/g, " ").trim(), type: blob.type || "audio/wav" }); if (ready.size > 40) { const [k, v] = ready.entries().next().value; URL.revokeObjectURL(v.url); ready.delete(k); } };
const prep = async (m) => { if (H || !m || ready.has(m.id)) return; const f = await file(m.id); if (f && !ready.has(m.id)) offer(m, f, m.name + ((f.name || "").match(/\.[a-z0-9]+$/i)?.[0] || ".wav")); };
window.soundsDragEnd = () => { own = false; over(false); }; window.soundsDragBegan = () => { own = true; stop(); $("#nv").classList.add("tg"); };
function lift(e, m, r) { S.drag = m.id; if (H) { e.preventDefault(); own = true; $("#nv").classList.add("tg"); const c = r?.blob ? send(r.blob).then((t) => nat("drag", { t, name: r.name })) : nat("drag", { id: m.id, name: m.name }); c.catch(() => { soundsDragEnd(); toast("Could not drag this sound"); }); return; } own = true; e.dataTransfer.setData("text/blonda", m.id); if (r) e.dataTransfer.setData("DownloadURL", `${r.type}:${r.name}:${r.url}`); e.dataTransfer.effectAllowed = "copy"; const t = $("#gh"); t.textContent = m.name; e.dataTransfer.setDragImage(t, 14, 18); $("#nv").classList.add("tg"); }
addEventListener("dragend", () => { own = false; over(false); });
$("#ls").addEventListener("pointerover", (e) => { const r = e.target.closest(".r"); if (r) prep(S.all.find((m) => m.id === r.dataset.id)); });
$("#dn").addEventListener("dragstart", (e) => { const m = S.sel; if (!m || !S.buf) return e.preventDefault(); const ed = isEd() && dirty(); if (ed) { S.cmp = false; out(); } if (ed && (!rend || rend.key !== okey())) { e.preventDefault(); return toast("Still working on the sound, try again in a moment"); } offer(m, DSP.wav(ed ? rend.b : S.buf), m.name + (ed ? " edit" : "") + ".wav"); lift(e, m, ready.get(m.id)); ready.delete(m.id); });

// ---- lista och sidofält
$("#ls").onclick = (e) => { const o = e.target.closest("[data-so]")?.dataset.so; if (o) { $("#so").value = $("#so").value === o ? "new" : o; return draw(); } const a = e.target.closest("[data-a]")?.dataset.a, r = e.target.closest(".r"); if (a === "more") { S.show += 300; return draw(); } if (a === "clr") { $("#q").value = $("#b0").value = $("#b1").value = $("#fk").value = ""; S.kind = ""; S.nav = "all"; return draw(); } const m = r && S.all.find((x) => x.id === r.dataset.id); if (!m) return; if (a === "fav") { m.fav = !m.fav; put(m); return draw(); } if (a === "sim") return similar(m); const same = S.sel === m; select(m); same || a === "play" ? toggle(m) : play(m); };
function similar(m) { S.sim = m; S.nav = "all"; select(m); draw(); $("#ls").scrollTop = 0; }
$("#sim .k").onclick = () => { S.sim = null; draw(); };
$("#ls").addEventListener("dragstart", (e) => { const m = S.all.find((x) => x.id === e.target.closest(".r").dataset.id); lift(e, m, H ? null : ready.get(m.id)); });
// iPad och iPhone: långtryck lyfter ljudet under fingret; appen behöver veta vilket innan lyftet börjar
addEventListener("pointerdown", (e) => { if (!APP || APP.platform === "mac") return; const r = e.target.closest?.(".r"), m = r && S.all.find((x) => x.id === r.dataset.id), d = e.target.closest?.("#dn"); if (m) { S.drag = m.id; nat("drag", { id: m.id, name: m.name }); } else if (d && S.sel && S.buf) { S.drag = S.sel.id; const ed = isEd() && dirty() && rend && rend.key === okey(); if (ed) send(DSP.wav(rend.b)).then((t) => nat("drag", { t, name: clean(S.sel.name) + " edit.wav" })); else nat("drag", { id: S.sel.id, name: S.sel.name }); } else nat("drag", { id: "" }).catch(() => {}); }, true);
addEventListener("drop", (e) => { if (own) e.preventDefault(); });
const nv = $("#nv");
nv.addEventListener("dragover", (e) => { if (!own) return; const b = dt(e); lit(b); if (b) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }); nv.addEventListener("dragleave", (e) => { if (own && !nv.contains(e.relatedTarget)) lit(null); });
nv.addEventListener("drop", (e) => { const b = dt(e), m = S.all.find((x) => x.id === (S.drag || e.dataTransfer.getData("text/blonda"))); if (!own || !b || !m) return; e.preventDefault(); const n = b.dataset.n, v = n.slice(2); if (n === "fav") m.fav = true; else if (n[0] === "t") { m.type = v; m.guess.type = false; } else if (!m.cols.includes(v)) m.cols.push(v); put(m); draw(); panel(); toast(`${m.name} is now in ${b.querySelector("span").textContent}`); });
nv.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.sec) return fold(b.dataset.sec); if ("kit" in b.dataset) return b.dataset.kit ? kits.show(S.kit === b.dataset.kit ? null : b.dataset.kit) : kits.make(); if (b.dataset.x) return remove(S.all.filter((m) => m.demo)); S.nav = b.dataset.n; S.sim = null; S.show = 150; draw(); };
nv.addEventListener("keydown", (e) => { if (e.target.id === "nc" && e.key === "Enter") { const v = e.target.value.trim(); if (!v) return; S.cols.push({ id: uid(), name: v }); e.target.value = ""; saveCols(); draw(); panel(); } });
$("#fl").onclick = (e) => { const d = e.target.closest("button")?.dataset; if (!d) return; if (d.kind !== undefined) S.kind = d.kind; if (d.view) S.view = d.view; draw(); };
$("#fo").onchange = async (e) => { const v = e.target.value, c = S.cols.find((x) => "c:" + x.id === S.nav); e.target.value = ""; if (!c) return; if (v === "name") { const i = $("#fn"); i.value = c.name; i.hidden = false; i.focus(); i.select(); } if (v === "del") { const l = S.all.filter((m) => m.cols.includes(c.id)); S.cols = S.cols.filter((x) => x !== c); S.nav = "all"; l.forEach((m) => { m.cols = m.cols.filter((x) => x !== c.id); }); draw(); panel(); toast(`Folder ${c.name} removed. The sounds are still in the library.`, async () => { S.cols.push(c); l.forEach((m) => m.cols.push(c.id)); S.nav = "c:" + c.id; draw(); panel(); await saveCols(); for (const m of l) await put(m); }, 9000); if (H) await nat("coldel", { id: c.id }); else await saveCols(); for (const m of l) await put(m); } };
$("#fn").onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ""; e.target.blur(); } };
$("#fn").onblur = (e) => { const v = e.target.value.trim(), c = S.cols.find((x) => "c:" + x.id === S.nav); e.target.hidden = true; if (v && c && v !== c.name) { c.name = v; saveCols(); draw(); panel(); } };
$("#fk").innerHTML = keys("Any key"); for (const i of ["#q", "#fk", "#b0", "#b1", "#so"]) $(i).addEventListener("input", () => { S.show = 150; draw(); });
$("#pb").onclick = () => S.sel && toggle(S.sel); $("#lp").onclick = () => { S.loop = !S.loop; if (now) { now.s.loop = now.loop = S.loop && !now.part && S.sel?.kind === "loop"; } dock(); };
$$("[data-tab]").forEach((b) => b.onclick = () => { const was = isEd(); S.tab = S.tab === b.dataset.tab ? "" : b.dataset.tab; if (!(was && isEd())) stop(); if (S.tab !== "fx") S.cmp = false; if (isEd() && S.buf) out(); if (S.tab === "chop" && !S.cuts.length) cut("auto"); dock(); panel(); requestAnimationFrame(wave); });
$("#th").onclick = () => { const r = document.documentElement, d = getComputedStyle(r).colorScheme === "dark" || (!r.dataset.theme && matchMedia("(prefers-color-scheme:dark)").matches); r.dataset.theme = d ? "light" : "dark"; };
$("#ex").onclick = async () => { const m = S.sel; if (!S.buf) return; S.cmp = false; const o = isEd() ? await out() : S.buf; if (!o) return; const data = DSP.wav(o), filename = clean(m.name) + ".wav"; if (!window.claude) return saveFile(filename, data);
  // Claude släpper inte igenom .wav, så där ligger filen i en zip
  if (await saveFile(clean(m.name) + ".zip", await ZIP.make([{ name: filename, blob: data }]))) toast("Saved as a zip with the WAV inside. Dragging the name out gives the WAV directly.", null, 8000); };
addEventListener("keyup", (e) => kits.key(e, false));
addEventListener("keydown", (e) => { if (/INPUT|SELECT/.test(e.target.tagName) && e.target.type !== "range") { if (e.key === "Escape") e.target.blur(); return; } if (document.querySelector("dialog[open]")) return; if (beat.key(e)) return; if (kits.key(e, true)) return e.preventDefault(); if (beat.U.on) return; if ((e.metaKey || e.ctrlKey) && e.key === "z" && isEd() && S.undo.length) { e.preventDefault(); return $("[data-e=undo]").click(); } if (e.metaKey || e.ctrlKey ) return; if (e.key === "t" && S.tab === "edit" && S.buf) return truncate(); if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); S.sel && toggle(S.sel); } else if (e.target.type === "range") return; else if (e.key === "ArrowDown") { e.preventDefault(); step(1); } else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); } else if (e.key === "/") { e.preventDefault(); $("#q").focus(); } else if (e.key === "f" && S.sel) { S.sel.fav = !S.sel.fav; put(S.sel); draw(); } else if (e.key === "s" && S.sel) similar(S.sel); else if (e.key === "r") rnd(); });

// ---- kits (kit.js) och inspelning (rec.js)
const plug = PLUG({ $, S, H, nat, toast, esc, uid, ctx, stop, buffer, select, kits: () => kits });
const kits = KITS({ beat: () => beat, opened: (k) => plug.kit(k), saved: (k) => plug.saved(k), drawn: () => { plug.light(); beat?.refresh(); }, chop: () => chopTo(picked()), picked, padShow, padEnd, closed: () => { pn = null; if (S.sel) { S.from = S.sel.id; glow(); rail(); } }, $, S, H, nat, toast, esc, uid, ctx, stop, buffer, put, draw, nav, ic, kb, bar, spark, knobs, clean, saveFile, NEW, own: () => own, hold: (n) => { wr++; wn += n; }, rec: (i) => rec.open(i), edit: (m) => { if (m) { select(m, true); S.tab = "edit"; } else { S.tab = ""; stop(); } dock(); panel(); } });
// ---- Beat (beat.js). I pluggen finns det inte än: där ska det följa Logics klocka i ljudmotorn
let beat = null;
const tabs = () => $$("[data-tb]").forEach((b) => { const on = (b.dataset.tb === "beat") === !!beat?.U.on; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
beat = BEAT({ $, S, H, nat, toast, esc, uid, ctx, stop, heard, put, ic, kb, bar, spark, knobs, clean, saveFile, about, addEdited, draw, tabs, kits, hold: (n) => { wr++; wn += n; }, shut: () => { stop(); if (S.tab) { S.tab = ""; dock(); panel(); } }, edit: (m) => { select(m, true); S.tab = "edit"; draw(); dock(); panel(); }, found: (m) => { S.nav = "all"; S.kind = ""; S.sim = null; $("#q").value = ""; draw(); select(m); draw(); see(); } });
$$("[data-tb]").forEach((b) => { b.onclick = () => b.dataset.tb === "beat" ? beat.enter() : beat.leave(); }); $("#tb").hidden = plug.ON; tabs();
const rec = REC({ $, S, H, nat, toast, len, cv, css, ctx, stop, saved: async (name, blob, pad) => { await add([{ name, blob: new File([blob], name + ".wav"), tag: "Recording" }], false, pad === null ? undefined : ""); const m = S.all.find((x) => x.name === name); if (!m) return; select(m); if (pad !== null && kits.now()) { kits.set(pad, m); return toast(name + " is on pad " + (pad + 1)); } S.tab = "edit"; draw(); panel(); see(); } });
$("#rc").onclick = $("#r2").onclick = () => rec.open();

// ---- bläddra: pilarna på tangentbordet och remsan på iPhone Duo
const see = () => S.sel && $(`.r[data-id="${S.sel.id}"]`)?.scrollIntoView({ block: "nearest" });
function go(m, quiet) { if (!m) return; const i = cur.indexOf(m); if (i >= S.show) { S.show = i + 150; draw(); } select(m); if (!quiet) play(m); see(); rail(); }
function step(d, quiet) { const i = cur.indexOf(picked()); go(cur[i < 0 ? 0 : Math.max(0, i + d)], quiet); }
function rnd() { const l = cur.filter((m) => m !== S.sel); go(l[Math.floor(Math.random() * l.length)]); }
function rail() { const i = cur.indexOf(picked()); $("#rn").textContent = cur.length ? `${i < 0 ? "–" : i + 1} / ${cur.length}` : "0"; $("#ru").disabled = i === 0 || !cur.length; $("#rd").disabled = i === cur.length - 1; $("#rr").disabled = cur.length < 2; $("#rf").disabled = $("#rs").disabled = $("#rp").disabled = !S.sel; $("#rf").classList.toggle("on", !!S.sel?.fav); const p = !!now && now.id === S.sel?.id; $("#rp").classList.toggle("on", p); $("#rp use").setAttribute("href", p ? "#s-stop" : "#s-play"); }
for (const [id, d] of [["#ru", -1], ["#rd", 1]]) {   // håll inne för att springa genom listan; ljudet hörs när man släpper
  const b = $(id); let t = 0, ran = false, dn = false; const run = () => { ran = true; step(d, true); t = setTimeout(run, 110); }, end = (ok) => { if (!dn) return; dn = false; clearTimeout(t); if (ran) { if (ok && S.sel) play(S.sel); } else if (ok) step(d); };
  b.onpointerdown = (e) => { ctx(); dn = true; ran = false; b.setPointerCapture(e.pointerId); stop(); t = setTimeout(run, 380); }; b.onpointerup = () => end(true); b.onpointercancel = b.onlostpointercapture = () => end(false); b.onclick = (e) => { if (!e.detail) step(d); };
}
$("#rp").onclick = () => S.sel && toggle(S.sel); $("#rf").onclick = () => { S.sel.fav = !S.sel.fav; put(S.sel); draw(); }; $("#rs").onclick = () => similar(S.sel); $("#rr").onclick = rnd;
function edge() {
  const r = document.documentElement, d = document.body.appendChild(Object.assign(document.createElement("div"), { style: "position:fixed;visibility:hidden;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)" })), c = getComputedStyle(d); let h = parseFloat(c.paddingRight) || 0, v = parseFloat(c.paddingLeft) || 0; d.remove(); if (r.dataset.test) { h = +r.dataset.test; v = 0; }
  const kant = h >= 60 && h >= v ? "h" : v >= 60 ? "v" : "", w = innerWidth, side = w > 1100 ? "" : kant || (matchMedia("(pointer:coarse)").matches && w > 700 && w > innerHeight ? "h" : "");
  if (side) { r.dataset.rand = side; r.style.setProperty("--rw", (kant ? Math.max(h, v) : 76) + "px"); } else delete r.dataset.rand; if (kant && side && innerHeight > 430) r.dataset.kant = ""; else delete r.dataset.kant; $("#rl").hidden = !side; wave(); graph(); rail();
}
addEventListener("resize", edge); for (const t of [0, 300, 1200, 3000]) setTimeout(edge, t);   // marginalerna kommer på plats en stund efter starten
new ResizeObserver(see).observe($("#ls"));
let tt = 0; function toast(t, undo, ms = 5000) { const x = $("#ts"), b = x.querySelector("button"); x.hidden = false; x.querySelector("span").textContent = t; b.hidden = !undo; b.onclick = () => { x.hidden = true; undo(); }; clearTimeout(tt); tt = setTimeout(() => { x.hidden = true; }, ms); }
const redraw = () => { graph(); logo(); empty(); wave(); if (S.view === "map") map(); };
const rz = new ResizeObserver(redraw); rz.observe($("#mid")); rz.observe($("#wv")); new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); matchMedia("(prefers-color-scheme:dark)").addEventListener("change", redraw); document.fonts?.ready.then(redraw);
window.claude?.hot?.snapshot(() => ({ nav: S.nav, view: S.view, kind: S.kind, q: $("#q").value, sel: S.sel?.id, tab: S.tab, e: S.e, cuts: S.cuts }));
const boot = async (d = {}) => { draw(); logo(); await open; if (H) { document.documentElement.classList.add("app"); if (navigator.maxTouchPoints > 0) document.documentElement.classList.add("touch"); $("meta[name=viewport]").content += ",maximum-scale=1"; S.wait = -1; draw(); nat("info", { quick: true }).then((i) => { $("#ver").textContent = i.version; logo(); }); APP = await nat("info"); await reload(true); if (S.wait < 0) { S.wait = 0; draw(); } if (plug.ON) { plug.build(); plug.ready(); } if (APP.lost) toast("Your folder could not be opened. Choose it again under Library.", null, 15000); } if (db) try { const l = await tx(["meta"], "readonly", (t) => t.objectStore("meta").getAll()); S.cols = l.find((m) => m.id === "_cols")?.cols || []; S.kits = (l.find((m) => m.id === "_kits")?.kits || []).map((k) => kits.tidy(k)).filter(Boolean); S.beats = (l.find((m) => m.id === "_beats")?.beats || []).map((b) => beat.tidy(b)).filter(Boolean); S.all = [...l.filter((m) => m.id[0] !== "_"), ...S.all]; } catch {} S.nav = d.nav || "all"; S.view = d.view || "list"; S.kind = d.kind || ""; $("#q").value = d.q || ""; S.tab = d.tab || ""; draw(); const m = S.all.find((x) => x.id === d.sel); if (m) { await select(m); if (d.e) setE({ ...NEW(), ...d.e }); if (d.cuts?.length) S.cuts = d.cuts; panel(); wave(); } upgrade(); };
// läser om biblioteket från disken: vid start, vid byte av mapp och när en annan maskin har ändrat något
// Sparas något medan mappen läses är läsningen redan gammal och får inte skriva över det nya: då läses den om.
async function fresh() { for (let i = 0; i < 60; i++) { if (!wn) { const k = wr, r = await nat("index"); if (k === wr && !wn) return r; } await new Promise((r) => setTimeout(r, 80)); } return null; }
async function reload(all) {
  const r = await fresh(); if (!r) return; S.wait = r.waiting || 0; const l = JSON.parse(r.sounds), at = new Map(S.all.map((m) => [m.id, m])); S.cols = JSON.parse(r.cols); S.kits = JSON.parse(r.kits || "[]").map((k) => kits.tidy(k)).filter(Boolean); S.beats = JSON.parse(r.beats || "[]").map((b) => beat.tidy(b)).filter(Boolean); let again = null;
  S.all = l.filter((m) => Array.isArray(m.vec) && m.name).map((m) => { const h = all ? null : at.get(m.id); if (!h) return m; if ((h.v || 0) !== (m.v || 0)) { cache.delete(m.id); if (S.sel === h) again = h; } for (const k of Object.keys(h)) if (!(k in m)) delete h[k]; return Object.assign(h, m); });
  if (all) cache.clear(); if (S.sel && !S.all.includes(S.sel)) { stop(); S.sel = null; } if (S.sim && !S.all.includes(S.sim)) S.sim = null; if (again && !dirty()) { S.sel = null; select(again); } draw(); if (!isEd()) panel(); syncing(); far();
}
// ---- Sync: hämtar hem alla ljud från iCloud, så att de spelas direkt. Library.swift gör jobbet och berättar hur det går.
const HERE = () => ({ mac: "this Mac", ipad: "this iPad", iphone: "this iPhone" })[APP?.platform] || "this device", sn = (n) => `${n} ${n === 1 ? "sound" : "sounds"}`;
let farT = 0; const far = (ms = 700) => { if (!H) return; clearTimeout(farT); farT = setTimeout(async () => { try { S.far = await nat("far"); } catch {} dl(); }, ms); };
function dl() { const b = $("#dl"), p = S.pull; b.hidden = !H; b.classList.toggle("on", !!p); b.classList.toggle("far", S.far > 0); const n = p ? p.total ? Math.floor((p.done + p.failed) / p.total * 100) : 0 : 0; b.style.setProperty("--p", n + "%"); b.querySelector("span").textContent = p ? n + "%" : S.far ? "Sync " + S.far : "Sync"; b.title = p ? `${p.done} of ${p.total} downloaded, ${mb(p.left)} left. Press to stop.` : S.far ? `${sn(S.far)} only in iCloud. Press to download.` : "Get everything from iCloud"; b.setAttribute("aria-label", b.title); }
let told = false; window.soundsPull = (p) => {
  const all = S.all.length; if (p.on) { S.pull = p; dl(); if (!told && p.total) { told = true; toast(`Downloading ${sn(p.total)}, ${mb(p.left)}. Keep the app open. Press the button again to stop.`, null, 9000); } return; }
  S.pull = null; dl(); far(0); const bad = p.failed ? `${sn(p.failed)} could not be downloaded. Press Sync to try again.` : "", gone = p.missing ? ` ${sn(p.missing)} not uploaded from your other machine yet.` : "";
  toast(p.why === "stop" ? `Stopped. ${sn(p.done)} downloaded.` : p.why === "net" ? "The sounds could not be downloaded. Check the internet connection and press Sync again." : p.why === "space" ? `Not enough space: the sounds need ${mb(p.need)} and ${mb(p.free)} is free.` : bad ? bad + gone : gone ? `${sn(Math.max(0, all - p.missing))} on ${HERE()}.` + gone : `All ${sn(all)} are on ${HERE()}.` + (APP?.icloud || p.total ? "" : " To sync your machines, choose a folder in iCloud Drive under Library."), null, 9000);
};
$("#dl").onclick = async () => { if (S.pull) return nat("pull", { on: false }); told = false; S.pull = { total: 0, done: 0, failed: 0, left: 0 }; dl(); try { await nat("pull", { on: true }); } catch (e) { S.pull = null; dl(); toast("Could not sync: " + (e.message || e)); } };
// ljuden kommer efter hand när mappen ligger i iCloud
function syncing() { const x = $("#ts"), t = x.querySelector("span"), mine = t.textContent.startsWith("Getting sounds"); if (S.wait > 0 && S.all.length && (x.hidden || mine)) toast(`Getting sounds from iCloud, ${S.wait} left`, null, 20000); else if (!S.wait && mine) x.hidden = true; }
let late = 0; window.soundsChanged = () => { clearTimeout(late); if (busy) { late = setTimeout(soundsChanged, 400); return; } reload(); };   // mitt i något: strax efter i stället, aldrig glömt
if (H) window.__sounds = { S, add, select, out, overwrite, restore, remove, put, file, reload, pack, nat, DSP, FX, ZIP, saveCols, draw, setE, truncate, step, edge, kits, beat, plug, REC: rec, heard, ctx, VIZ, graph, chopTo };

// not, ackord och tonart på ljud från äldre versioner, eller på nytt; det man själv har satt ändras aldrig
function listen(m, b, all) { const { est, ...t } = DSP.tones(b, m.type, m.kind, m.bpm); Object.assign(m, t, { est, av: 2 }); if (est && (!m.key || m.guess.key)) { m.key = est.key; m.guess.key = true; } else if (!est && m.guess.key) { m.key = ""; m.guess.key = false; } }
const relisten = async () => { const l = S.all.filter((m) => m.av !== 2); for (const m of l) { try { listen(m, await buffer(m)); await put(m); } catch {} await new Promise((r) => setTimeout(r, 5)); } if (l.length) { draw(); if (!isEd()) panel(); } };
// ljud som lades in i V0.1 får den täta vågformen i efterhand
const upgrade = async () => { const l = S.all.filter((m) => !m.hi); for (const m of l) { try { Object.assign(m, DSP.outline(await buffer(m))); delete m.pk; await put(m); } catch {} } if (l.length) draw(); await relisten(); };
if (H) nat("info", { quick: true }).then((i) => { if (i.selftest) document.head.append(Object.assign(document.createElement("script"), { src: "selftest.js" })); });
window.claude?.hot?.ready ? claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
window.__up = true;
}

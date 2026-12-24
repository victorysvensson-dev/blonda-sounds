// BLONDA SOUNDS – de levande bilderna i ENHANCE. Allt ritas ur ljudet precis före och precis efter modulen (FX.tap),
// på den plats som hörs just nu. Inget är påhittat rörelse: står ljudet still visas dess starkaste ställe eller dess medelvärde.
const VIZ = (() => {
  const FS = 48000, BL = 48, N = 4096, NB = 150, F0 = 20, DEC = 3, db = (v) => 20 * Math.log10(Math.max(1e-6, v)), cl = (v, a, b) => Math.min(b, Math.max(a, v)), lin = (d) => Math.pow(10, d / 20);
  // ---- spektrum
  const win = new Float32Array(N).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)), cs = new Float32Array(N / 2).map((_, i) => Math.cos(2 * Math.PI * i / N)), sn = new Float32Array(N / 2).map((_, i) => -Math.sin(2 * Math.PI * i / N)), re = new Float32Array(N), im = new Float32Array(N);
  function fft() {
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= N; len <<= 1) { const h = len >> 1, st = N / len; for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) { const c = cs[k * st], s = sn[k * st], a = i + k, b = a + h, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
  }
  const fq = (i) => F0 * Math.pow(10, DEC * i / (NB - 1)), at = Array.from({ length: NB }, (_, i) => { const w = Math.pow(10, DEC / (NB - 1) / 2); return [fq(i) / w / FS * N, fq(i) * w / FS * N]; });
  // två verkliga signaler i en transform; ger effekt per band i dB, lutat 3 dB per oktav så att en vanlig mix ligger jämnt
  function two(a, b, mid, oa, ob, loop, len) {
    for (let i = 0; i < N; i++) { let p = mid - N / 2 + i; if (loop) p = (p % len + len) % len; const w = p >= 0 && p < len ? win[i] : 0; re[i] = w ? a[p] * w : 0; im[i] = w ? b[p] * w : 0; } fft();
    const P = two.P ||= new Float32Array(N / 2), Q = two.Q ||= new Float32Array(N / 2); P[0] = Q[0] = 0;
    for (let k = 1; k < N / 2; k++) { const j = N - k, ar = (re[k] + re[j]) / 2, ai = (im[k] - im[j]) / 2, br = (im[k] + im[j]) / 2, bi = (re[j] - re[k]) / 2; P[k] = ar * ar + ai * ai; Q[k] = br * br + bi * bi; }
    for (let i = 0; i < NB; i++) for (const [S, o] of [[P, oa], [Q, ob]]) { const [x, y] = at[i]; let v = 0; if (y - x < 2) { const m = (x + y) / 2, q = Math.floor(m), f = m - q; v = S[q] * (1 - f) + S[q + 1] * f; } else for (let k = Math.ceil(x); k <= Math.min(y, N / 2 - 1); k++) v = Math.max(v, S[k]); o[i] = 10 * Math.log10(v / (N * N / 16) + 1e-12) + 3 * Math.log2(fq(i) / 1000); }
  }
  // ---- uttaget: ljudet före (i) och efter (o) modulen
  let T = null; const fl = (v = -120) => new Float32Array(NB).fill(v), cur = { a: fl(), b: fl(), c: fl(), d: fl() }, tg = { a: fl(), b: fl(), c: fl(), d: fl() };
  const mix = (l, r, s) => { if (!r) return s < 0 ? new Float32Array(l.length) : l; const m = new Float32Array(l.length); for (let i = 0; i < m.length; i++) m[i] = (l[i] + s * r[i]) / 2; return m; };
  const peaks = (l, r) => { const o = new Float32Array(Math.ceil(l.length / BL)); for (let b = 0; b < o.length; b++) { let m = 0; for (let i = b * BL, e = Math.min(l.length, i + BL); i < e; i++) { const v = Math.max(Math.abs(l[i]), r ? Math.abs(r[i]) : 0); if (v > m) m = v; } o[b] = m; } return o; };
  const level = (p, up = .5, dn = .035) => { const o = new Float32Array(p.length); let v = 0; for (let i = 0; i < p.length; i++) { v += (p[i] - v) * (p[i] > v ? up : dn); o[i] = v; } return o; };
  function set(t) {
    if (!t) { T = null; return; } const same = T && T.mod === t.mod && T.snd === t.snd; T = t; T.n = t.i[0].length; T.st = false; if (t.o[1]) for (let i = 0; i < T.n && !T.st; i += 3) if (Math.abs(t.o[0][i] - t.o[1][i]) > 1e-4) T.st = true;
    T.im = mix(t.i[0], t.i[1], 1); T.om = mix(t.o[0], t.o[1], 1); if (t.mod === "width") { T.is = mix(t.i[0], t.i[1], -1); T.os = mix(t.o[0], t.o[1], -1); }
    T.ip = peaks(t.i[0], t.i[1]); T.op = peaks(t.o[0], t.o[1]); T.il = level(T.ip); T.ol = level(T.op);
    let m = 0; T.pk = 0; T.ip.forEach((v, i) => { if (v > m * 1.02) { m = v; T.pk = i; } }); T.top = m; T.otop = T.op.reduce((a, b) => Math.max(a, b), 0);
    if (t.mod === "room") { const w = new Float32Array(T.n); for (let i = 0; i < T.n; i++) w[i] = T.om[i] - T.im[i]; T.wl = level(peaks(w), .5, .06); T.wt = T.wl.reduce((a, b) => Math.max(a, b), 1e-6); }
    // medelvärdet, för när inget spelar
    T.av = [fl(-240), fl(-240), fl(-240), fl(-240)]; const K = Math.min(28, Math.max(1, Math.floor(T.n / 1200))), A = fl(), B = fl(), add = (o, x) => { for (let i = 0; i < NB; i++) o[i] = Math.max(o[i] - 0, x[i]); };
    for (let k = 0; k < K; k++) { const p = Math.floor((k + .5) / K * T.n); two(T.im, T.om, p, A, B, t.loop, T.n); add(T.av[0], A); add(T.av[1], B); if (T.is) { two(T.is, T.os, p, A, B, t.loop, T.n); add(T.av[2], A); add(T.av[3], B); } }
    T.hi = Math.max(...T.av[0], ...T.av[1], -90); if (!same) for (const k in cur) cur[k].fill(-120);
  }
  // ---- en bildruta. Ger true så länge något fortfarande rör sig.
  const mt = { i: 0, o: 0, g: 0, ih: 0, oh: 0 }; let was = 0, C, moving = false;
  const glide = (c, t, k) => { const d = t - c; if (Math.abs(d) > .05) moving = true; return c + d * k; };
  function draw(g, W, H, o) {
    const t0 = performance.now(), dt = cl((t0 - was) / 1000, .001, .06); was = t0; moving = false; C = o.c; if (!T || T.mod !== o.mod) { if (o.mod === "eq") return [W - 60, H, grid(g, W - 60, H), false]; return [W, H, null, false]; }
    const live = o.t !== null, s = Math.round((live ? o.t : T.pk * BL / FS) * FS), ix = cl(Math.floor(s / BL), 0, T.ip.length - 1), M = W < 480 ? 52 : 62, w = W - M, spec = o.mod;
    if (["noise", "reso", "eq", "ess", "multi", "warm", "width"].includes(spec)) {
      if (live) { two(T.im, T.om, s, tg.a, tg.b, T.loop, T.n); if (T.is) two(T.is, T.os, s, tg.c, tg.d, T.loop, T.n); } else [tg.a, tg.b, tg.c, tg.d] = T.av;
      for (const k of T.is ? "abcd" : "ab") for (let i = 0; i < NB; i++) { const d = tg[k][i] - cur[k][i]; cur[k][i] += !live ? d * .16 : d > 0 ? d * .6 : Math.max(d, -52 * dt); if (Math.abs(d) > .4) moving = true; } if (!live) { tg.a = fl(); tg.b = fl(); tg.c = fl(); tg.d = fl(); }
    }
    const I = T.ip[ix], O = T.op[ix], off = live ? 1 : .22, fall = Math.exp(-dt * 6); mt.i = live ? Math.max(I, mt.i * fall) : glide(mt.i, I, off); mt.o = live ? Math.max(O, mt.o * fall) : glide(mt.o, O, off); mt.ih = Math.max(mt.i, mt.ih - dt * .25); mt.oh = Math.max(mt.o, mt.oh - dt * .25);
    g.save(); g.beginPath(); g.rect(0, 0, w, H); g.clip(); const r = V[spec](g, w, H, { ...o, s, ix, live, dt }); g.restore(); meters(g, w, M, H, r?.gr);
    return [w, H, r?.pts ?? null, live || moving];
  }
  const line = (g, k, w, al = 1) => { g.globalAlpha = al; g.strokeStyle = k; g.lineWidth = w; g.stroke(); g.globalAlpha = 1; }, box = (g, x, y, w, h, k, al = 1) => { g.globalAlpha = al; g.fillStyle = k; g.fillRect(x, y, w, h); g.globalAlpha = 1; };
  const text = (g, t, x, y, k = C.mute, al = "left", sz = 8) => { g.fillStyle = k; g.font = `${sz}px 'BLONDA Mono',monospace`; g.textAlign = al; g.textBaseline = "top"; g.fillText(t, x, y); g.textAlign = "left"; };
  function meters(g, x, m, h, gr) {   // in, ut och (där det finns) hur mycket som dras ner
    box(g, x, 0, 1, h, C.ink, .16); const t = 18, b = h - 8, cols = [[m < 60 ? "I" : "IN", mt.i, mt.ih, C.mute], [m < 60 ? "O" : "OUT", mt.o, mt.oh, C.ink]], n = gr === undefined ? 2 : 3, cw = (m - 6) / n, y = (v) => b - (b - t) * cl((db(v) + 54) / 54, 0, 1), bw = Math.min(9, cw - 6);
    cols.forEach(([l, v, p, k], i) => { const X = x + 3 + cw * i + (cw - bw) / 2; text(g, l, X + bw / 2, 5, C.mute, "center", 7); box(g, X, t, bw, b - t, C.ink, .08); box(g, X, y(v), bw, b - y(v), v > 1 ? C.red : k); if (p > .002) box(g, X, y(p), bw, 1.5, C.ink, .8); });
    if (n === 3) { const X = x + 3 + cw * 2 + (cw - bw) / 2; mt.g += (gr - mt.g) * (gr < mt.g ? .7 : .14); if (Math.abs(gr - mt.g) > .05) moving = true; text(g, "GR", X + bw / 2, 5, C.mute, "center", 7); box(g, X, t, bw, b - t, C.ink, .08); box(g, X, t, bw, (b - t) * cl(-mt.g / 18, 0, 1), C.a); }
  }
  // ---- frekvensbilder
  const X = (f, w) => Math.log10(f / F0) / DEC * w, bx = (i, w) => i / (NB - 1) * w;
  function grid(g, w, h) { for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const x = Math.round(X(f, w)); box(g, x, 0, 1, h, C.ink, .09); if (w > 420 || [100, 1000, 10000].includes(f)) text(g, f >= 1000 ? f / 1000 + "k" : f, x + 4, 5); } }
  const Y = (v, h) => cl(20 + (T.hi - v) / 60 * (h - 20), 4, h + 2), path = (g, a, w, h) => { g.beginPath(); for (let i = 0; i < NB; i++) { const x = bx(i, w), y = Y(a[i], h); if (!i) g.moveTo(x, y); else { const px = bx(i - 1, w), py = Y(a[i - 1], h); g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); } } g.lineTo(w, Y(a[NB - 1], h)); }, area = (g, a, w, h, k, al) => { path(g, a, w, h); g.lineTo(w, h + 4); g.lineTo(0, h + 4); g.globalAlpha = al; g.fillStyle = k; g.fill(); g.globalAlpha = 1; };
  const between = (g, a, b, w, h, up, al = .85) => { g.beginPath(); for (let i = 0; i < NB; i++) { const hi = up ? b : a, lo = up ? a : b, y = Y(Math.max(hi[i], lo[i]), h); i ? g.lineTo(bx(i, w), y) : g.moveTo(0, y); } for (let i = NB - 1; i >= 0; i--) g.lineTo(bx(i, w), Y((up ? a : b)[i], h)); g.globalAlpha = al; g.fillStyle = C.a; g.fill(); g.globalAlpha = 1; };   // skillnaden: det som tagits bort eller lagts till
  const red = (i, f) => (cur.a[i] < T.hi - 58 ? 0 : cur.b[i] - cur.a[i]) * (f ?? 1);
  const spect = (g, w, h, up) => { grid(g, w, h); area(g, cur.b, w, h, C.ink, .13); if (up !== undefined) between(g, cur.a, cur.b, w, h, up); path(g, cur.a, w, h); line(g, C.mute, 1, .8); path(g, cur.b, w, h); line(g, C.ink, 1.5); };
  // hur mycket varje frekvens sänks, hängande uppifrån
  const cuts = (g, w, h, i0 = 0, i1 = NB - 1, sc = 5) => { g.beginPath(); g.moveTo(bx(i0, w), 0); for (let i = i0; i <= i1; i++) g.lineTo(bx(i, w), cl(-red(i), 0, 24) * sc); g.lineTo(bx(i1, w), 0); g.globalAlpha = .9; g.fillStyle = C.a; g.fill(); g.globalAlpha = 1; };
  // ---- tidsbilder: ett fönster som följer ljudet; korta ljud visas hela
  function time(g, x0, w, h, o, f) {
    const L = T.ip.length, sec = L * BL / FS, fix = sec <= 2.4, vis = fix ? L : 2000, D = devicePixelRatio || 1, cw = Math.max(1, Math.round(D)) / D, st = vis / w * cw, n = Math.ceil(w / cw), head = fix ? o.ix / st : n * .62, from = fix ? 0 : Math.floor((o.s / BL - head * st) / st), sh = fix ? 0 : (o.s / BL - head * st) / st - from;
    const lay = new Map(), put = (z, x, y, w, h, k, al = 1) => { if (h <= 0 || al <= 0) return; al = Math.round(al * 50) / 50; const id = z + k + al; let l = lay.get(id); if (!l) lay.set(id, l = { z, k, al, p: [] }); l.p.push(x, y, w, h); };
    for (let c = 0; c <= n; c++) { let a = Math.floor((from + c) * st), b = Math.max(a + 1, Math.floor((from + c + 1) * st)), i = 0, u = 0, q = a; for (let k = a; k < b; k++) { let z = k; if (T.loop) z = (z % L + L) % L; if (z < 0 || z >= L) continue; if (T.ip[z] > i) i = T.ip[z]; if (T.op[z] > u) u = T.op[z]; q = z; } f(Math.round((x0 + (c - sh) * cw) * D) / D, i, u, T.loop ? (q % L + L) % L : cl(q, 0, L - 1), c < head || !o.live, cw, put); }
    for (const l of [...lay.values()].sort((a, b) => a.z - b.z)) { g.globalAlpha = l.al; g.fillStyle = l.k; for (let i = 0; i < l.p.length; i += 4) g.fillRect(l.p[i], l.p[i + 1], l.p[i + 2], l.p[i + 3]); } g.globalAlpha = 1;
    if (o.live) box(g, x0 + head * cw, 0, 1.5, h, C.a);
  }
  const split = (w, h) => { const q = Math.round(Math.min(h, w * .42)); return [q, w - q]; };
  const wall = (g, x, h) => box(g, x, 0, 1, h, C.ink, .16);
  const grOf = (ix, mk = 0) => T.il[ix] < Math.max(.0016, T.top * .003) ? 0 : cl(db(T.ol[ix]) - db(T.il[ix]) - mk, -40, 24);
  // kurvan in -> ut, ritad av de verkliga proverna runt platsen som hörs
  function scope(g, q, h, o, lim) {
    const s = Math.min(q, h) - 26, x0 = (q - s) / 2, y0 = (h - s) / 2, m = Math.max(.05, lim), PX = (v) => x0 + s / 2 + cl(v / m, -1, 1) * s / 2, PY = (v) => y0 + s / 2 - cl(v / Math.max(.05, Math.min(m, T.otop * 1.15)), -1, 1) * s / 2;
    box(g, x0, y0 + s / 2, s, 1, C.ink, .16); box(g, x0 + s / 2, y0, 1, s, C.ink, .16); g.beginPath(); g.moveTo(x0, y0 + s); g.lineTo(x0 + s, y0); g.setLineDash([2, 4]); line(g, C.mute, 1, .8); g.setLineDash([]);
    // medelkurvan över hela ljudet (räknas en gång)
    if (!T.cu) { const K = 65, A = new Float32Array(K), B = new Float32Array(K); for (let i = 0, d = Math.max(1, Math.floor(T.n / 120000)); i < T.n; i += d) { const k = Math.round((cl(T.i[0][i] / m, -1, 1) + 1) / 2 * (K - 1)); A[k] += T.o[0][i]; B[k]++; } T.cu = [...A].map((v, i) => B[i] > 2 ? [(i / (K - 1) * 2 - 1) * m, v / B[i]] : null).filter(Boolean); }
    g.beginPath(); T.cu.forEach(([a, b], i) => i ? g.lineTo(PX(a), PY(b)) : g.moveTo(PX(a), PY(b))); line(g, C.ink, 1.6, .9);
    const n = 700; g.beginPath(); for (let i = 0; i < n; i++) { const p = o.s - n + i; if (p < 0 || p >= T.n) continue; const x = PX(T.i[0][p]), y = PY(T.o[0][p]); g.lineTo(x, y); } line(g, C.a, 1.3, .9);
    text(g, "in", x0 + s, y0 + s / 2 + 5, C.mute, "right"); text(g, "out", x0 + s / 2 + 5, y0);
  }
  const V = {
    noise(g, w, h) { spect(g, w, h, false); },
    reso(g, w, h) { spect(g, w, h, false); cuts(g, w, h); let m = 0; for (let i = 0; i < NB; i++) m = Math.min(m, red(i)); return { gr: m }; },
    eq(g, w, h) { grid(g, w, h); area(g, cur.b, w, h, C.ink, .13); path(g, cur.a, w, h); line(g, C.mute, 1, .8); path(g, cur.b, w, h); line(g, C.ink, 1, .55); return { pts: true }; },
    ess(g, w, h, o) { const f = o.p[0], x = X(f, w); let m = 0; const i0 = Math.floor(X(f / 1.5, NB - 1)); for (let i = i0; i < NB; i++) m = Math.min(m, red(i)); const k = o.on ? cl(-m / 8, 0, 1) : 0; box(g, X(f / 1.6, w), 0, w, h, C.a, .05 + .22 * k); spect(g, w, h, false); cuts(g, w, h, i0); box(g, x, 0, 1.5, h, C.a); text(g, "S", x + 6, h - 14, C.a); return { gr: m }; },
    multi(g, w, h, o) {
      const e = [0, X(150, NB - 1), X(3000, NB - 1), NB - 1].map(Math.round), ed = [0, X(150, w), X(3000, w), w]; let mm = 0;
      const r = [0, 1, 2].map((b) => { let s = 0, n = 0; for (let i = e[b]; i < e[b + 1]; i++) { const q = Math.pow(10, cur.a[i] / 10); s += q * red(i); n += q; } return n ? s / n - o.p[4 + b] : 0; });
      r.forEach((v, b) => { const x = ed[b], bw = ed[b + 1] - x; v = Math.min(0, v); mm = Math.min(mm, v); box(g, x, 0, bw, cl(-v, 0, 18) * h / 26, C.a, .3); box(g, x, cl(-v, 0, 18) * h / 26, bw, 2, C.a); });
      spect(g, w, h); ["LOW", "MID", "HIGH"].forEach((t, b) => { if (b) box(g, ed[b], 0, 1.5, h, C.ink, .5); text(g, t, ed[b] + 8, h - 28, C.ink); text(g, `${Math.min(0, r[b]).toFixed(1)} dB`, ed[b] + 8 + t.length * 6 + 6, h - 28); }); return { gr: mm }; },
    warm(g, w, h, o) { const [q, r] = split(w, h); scope(g, q, h, o, T.top); wall(g, q, h); g.save(); g.translate(q, 0); g.beginPath(); g.rect(0, 0, r, h); g.clip(); spect(g, r, h, true); text(g, "added overtones", r - 8, h - 14, C.a, "right"); g.restore(); },
    width(g, w, h, o) {
      const [q, r] = split(w, h), cx = q / 2, cy = h / 2, R = Math.min(q, h) / 2 - 12, k = R / Math.max(.05, Math.max(T.top, T.otop) * 1.05); if (!T.st) { text(g, "This sound is mono, so there is no width to change", w / 2, h / 2 - 5, C.mute, "center", 9); return; }
      for (const s of [1, -1]) { g.beginPath(); g.moveTo(cx - s * R * .71, cy - R * .71); g.lineTo(cx + s * R * .71, cy + R * .71); line(g, C.ink, 1, .14); } g.beginPath(); g.arc(cx, cy, R, 0, 7); line(g, C.ink, 1, .16); text(g, "L", cx - R * .71 - 9, cy - R * .71 - 6); text(g, "R", cx + R * .71 + 4, cy - R * .71 - 6);
      for (const [a, b, c, z] of [[T.i[0], T.i[1] || T.i[0], C.mute, .7], [T.o[0], T.o[1] || T.o[0], C.a, 1]]) { g.beginPath(); for (let i = 0; i < 1100; i++) { const p = o.s - 1100 + i; if (p < 0 || p >= T.n) continue; g.lineTo(cx + (b[p] - a[p]) * .71 * k, cy - (a[p] + b[p]) * .71 * k); } line(g, c, 1.1, z); }
      wall(g, q, h); const mx = q + r / 2, half = r / 2 - 26, yy = (i) => h - 6 - i / (NB - 1) * (h - 12), sp = (s, m, i) => { let a = 0, b = 0; for (let j = Math.max(0, i - 7); j <= Math.min(NB - 1, i + 7); j++) { const z = .5 + .5 * Math.cos((j - i) / 8 * Math.PI); a += z * Math.pow(10, s[j] / 10); b += z * Math.pow(10, m[j] / 10); } const v = cl((10 * Math.log10(a + b + 1e-12) - T.hi + 50) / 12, 0, 1); return cl(Math.sqrt(a / (b + 1e-12)), 0, 2) / 2 * half * 1.4 * v; };
      const f = (s, m) => { g.beginPath(); for (let i = 0; i < NB; i++) g.lineTo(mx + Math.min(half, sp(s, m, i)), yy(i)); for (let i = NB - 1; i >= 0; i--) g.lineTo(mx - Math.min(half, sp(s, m, i)), yy(i)); g.closePath(); }; f(cur.d, cur.b); g.globalAlpha = .85; g.fillStyle = C.a; g.fill(); g.globalAlpha = 1; f(cur.c, cur.a); line(g, C.ink, 1.2, .9);
      box(g, mx, 0, 1, h, C.ink, .3); for (const u of [100, 1000, 10000]) { const y = yy(X(u, NB - 1)); box(g, q, y, r, 1, C.ink, .09); text(g, u >= 1000 ? u / 1000 + "k" : u, q + 6, y - 10); } const y = yy(X(o.p[1], NB - 1)); g.beginPath(); g.moveTo(q, y); g.lineTo(q + r, y); g.setLineDash([3, 3]); line(g, C.ink, 1, .7); g.setLineDash([]); text(g, "mono below", q + r - 6, y + 4, C.mute, "right"); },
    punch(g, w, h, o) { const m = Math.max(T.top, T.otop, .02) * 1.06, c = h / 2, a = h / 2 - 8; box(g, 0, c, w, 1, C.ink, .2);
      time(g, 0, w, h, o, (x, i, u, q, past, cw, put) => { const yi = i / m * a, yo = u / m * a, al = past ? 1 : .42; if (yi > yo) put(1, x, c - yi, cw, yi * 2, C.ink, .16 * al + .06); put(2, x, c - Math.min(yi, yo), cw, Math.max(1, Math.min(yi, yo) * 2), C.ink, .85 * al); if (yo > yi + .4) { put(3, x, c - yo, cw, yo - yi, C.a, al); put(4, x, c + yi, cw, yo - yi, C.a, al); } });
      const v = grOf(o.ix); if (o.live && Math.abs(v) > .3) text(g, (v > 0 ? "+" : "") + v.toFixed(1) + " dB", w - 10, 8, v > 0 ? C.a : C.ink, "right", 11); },
    comp(g, w, h, o) {
      const [q, r] = split(w, h), [th, ra, , , mk] = o.p, lo = -48, s = q - 26, y0 = h - 13, sh = h - 26, U = (d) => 13 + cl((d - lo) / -lo, 0, 1) * s, W = (d) => y0 - cl((d - lo) / -lo, 0, 1.05) * sh, cv = (d) => { const k = 6, e = d - th; return (e <= -k / 2 ? d : e >= k / 2 ? th + e / ra : d + (1 / ra - 1) * (e + k / 2) ** 2 / (2 * k)) + mk; };
      for (const d of [-36, -24, -12]) { box(g, U(d), 13, 1, sh, C.ink, .08); box(g, 13, W(d), s, 1, C.ink, .08); } g.beginPath(); g.moveTo(U(lo), W(lo)); g.lineTo(U(0), W(0)); g.setLineDash([2, 4]); line(g, C.mute, 1, .8); g.setLineDash([]);
      g.beginPath(); for (let d = lo; d <= 0; d += .5) g.lineTo(U(d), W(o.on ? cv(d) : d)); line(g, C.ink, 1.8); if (o.on) box(g, U(th), 13, 1, sh, C.a, .8);
      const di = db(T.il[o.ix]), dn = db(T.ol[o.ix]); g.beginPath(); g.moveTo(U(di), W(lo)); g.lineTo(U(di), W(dn)); line(g, C.a, 1, .6); g.beginPath(); g.arc(U(di), W(dn), 5, 0, 7); g.fillStyle = C.a; g.fill();
      wall(g, q, h); const gz = o.on ? mk * o.p[5] / 100 : 0;
      let pb = null; time(g, q + 1, r - 1, h, o, (x, i, u, k, past, cw, put) => { const a = W(db(T.il[k])), b = W(db(T.ol[k])), al = past ? 1 : .45, p0 = pb ?? b; pb = b; put(1, x, a, cw, h - a, C.ink, .13 * al + .03); if (Math.min(b, p0) < y0 - 1) put(2, x, Math.min(b, p0), cw, Math.max(2, Math.abs(b - p0)), C.ink, al); const v = Math.min(0, grOf(k, gz)); if (v < -.1) put(3, x, 0, cw, -v * h / 30, C.a, .9 * al); }); if (o.on) { g.beginPath(); g.moveTo(q, W(th)); g.lineTo(w, W(th)); g.setLineDash([3, 3]); line(g, C.a, 1, .9); g.setLineDash([]); text(g, "threshold", w - 6, W(th) + 4, C.a, "right"); } return { gr: Math.min(0, grOf(o.ix, gz)) }; },
    tape(g, w, h, o) {
      const [, wo] = o.p.map((v) => v / 100), sc = o.on ? 1 : 0, R = Math.min(h * .34, w * .13), cy = h * .44, L = R + 18, Q = w - R - 18, t = o.s / FS, u = t / (T.n / FS), fl = Math.sin(t * 8.2) * .035 * wo * sc + Math.sin(t * 41) * .008 * wo * sc;
      const reel = (x, full) => { const rr = R * (.52 + .44 * full), a = t * 2.6 / (.5 + full * .5) + fl * 9; g.beginPath(); g.arc(x, cy, R, 0, 7); line(g, C.ink, 1.4, .9); g.beginPath(); g.arc(x, cy, rr, 0, 7); g.arc(x, cy, R * .3, 0, 7, true); g.globalAlpha = .14; g.fillStyle = C.ink; g.fill("evenodd"); g.globalAlpha = 1; g.beginPath(); g.arc(x, cy, rr, 0, 7); line(g, C.ink, 1, .4); for (let k = 0; k < 3; k++) { const b = a + k * 2.0944; g.beginPath(); g.moveTo(x + Math.cos(b) * R * .1, cy + Math.sin(b) * R * .1); g.lineTo(x + Math.cos(b) * R * .3, cy + Math.sin(b) * R * .3); line(g, C.ink, 3); } g.beginPath(); g.arc(x, cy, R * .3, 0, 7); line(g, C.ink, 1.4); };
      reel(L, 1 - u); reel(Q, u); const by = h - 22; g.beginPath(); g.moveTo(L - R, cy); g.lineTo(L - R * .4, by); g.lineTo(Q + R * .4, by); g.lineTo(Q + R, cy); line(g, C.ink, 1, .35);
      // bandet: det verkliga ljudet åker förbi, gungar med Wobble; gult är det som bandet lagt till
      const m = Math.max(T.top, T.otop, .02), mid = h * .44, am = Math.max(12, h * .3), i0 = L + R + 16, iw = Q - R - 16 - i0; box(g, i0, mid, iw, 1, C.ink, .2);
      if (iw > 60) { g.save(); g.beginPath(); g.rect(i0, 0, iw, h); g.clip(); time(g, i0, iw, h, { ...o, live: false }, (x, i, u, k, past, cw, put) => { const y = mid + Math.sin(t * 5.2 + (x - i0) * .03) * wo * 7 * sc, yi = i / m * am, yo = u / m * am, z = Math.min(yi, yo); put(1, x, y - z, cw, Math.max(1, z * 2), C.ink, .85); if (yo > yi + .3) { put(2, x, y - yo, cw, yo - yi, C.a); put(3, x, y + yi, cw, yo - yi, C.a); } }); if (o.live) { const L2 = T.ip.length * BL / FS <= 2.4 ? o.ix / T.ip.length : .62; box(g, i0 + iw * L2, mid - am - 8, 1.5, am * 2 + 16, C.a); } g.restore(); }
      box(g, w / 2 - 11, by - 8, 22, 16, C.a); },
    room(g, w, h, o) {
      const [q, r] = split(w, h), [am, sz, de] = o.p.map((v) => v / 100), K = 9, cx = q / 2, cy = h * .47, dp = .8 - .22 * sz, dl = Math.round(8 + 34 * sz); let pw = q - 24, ph = h - 24; const F = [];
      for (let k = 0; k < K; k++) { F.push([cx - pw / 2, cy + (h / 2 - cy) * Math.pow(dp, k) - ph / 2, pw, ph]); pw *= dp; ph *= dp; }
      const [a, b] = [F[0], F[K - 1]]; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { g.beginPath(); g.moveTo(a[0] + a[2] * x, a[1] + a[3] * y); g.lineTo(b[0] + b[2] * x, b[1] + b[3] * y); line(g, C.ink, 1, .3); }
      F.forEach((f, k) => { let j = o.ix - k * dl; if (T.loop) j = (j % T.wl.length + T.wl.length) % T.wl.length; const v = o.on && j >= 0 && j < T.wl.length ? Math.pow(T.wl[j] / T.wt, .6) : 0; g.beginPath(); g.rect(...f); line(g, C.ink, 1, .16); if (v > .02) { g.beginPath(); g.rect(...f); line(g, C.a, 1 + 2.4 * v, cl(v * 1.15, 0, 1)); } }); const s = 3 + 8 * cl(T.il[o.ix] / T.top, 0, 1); g.beginPath(); g.arc(cx, cy, s, 0, 7); g.fillStyle = C.ink; g.fill();
      wall(g, q, h); const m = Math.max(T.top, T.otop, .02) * 1.05, c = h / 2, hh = h / 2 - 8; void am; void de; time(g, q + 1, r - 1, h, o, (x, i, u, k, past, cw, put) => { const wt = Math.sqrt(T.wl[k] / m) * hh * .9, d = i / m * hh, al = past ? 1 : .45; if (o.on) put(1, x, c - wt, cw, wt * 2, C.a, .55 * al); put(2, x, c - d, cw, Math.max(1, d * 2), C.ink, .95 * al); }); text(g, "the room", w - 6, 8, C.a, "right"); },
    clip(g, w, h, o) { return cap(g, w, h, o, lin(o.p[0]), lin(o.p[1]), true); },
    limit(g, w, h, o) { return cap(g, w, h, o, lin(o.p[0]), lin(o.p[1]), false); } };
  // clipper och limiter: gult är det som skulle ha stuckit upp över taket
  function cap(g, w, h, o, dr, ce, sc) {
    const [q, r] = sc ? split(w, h) : [0, w], k = o.on ? dr : 1, m = Math.max(T.top * k, ce, T.otop) * 1.05, c = h / 2, a = h / 2 - 6, yc = ce / m * a; if (sc) { scope(g, q, h, o, T.top); wall(g, q, h); }
    time(g, q + (sc ? 1 : 0), r - 1, h, o, (x, i, u, z, past, cw, put) => { const G = i * k / m * a, y = Math.min(a, u / m * a), al = past ? 1 : .42; if (o.on && G > y + .4) { put(1, x, c - G, cw, G - y, C.a, .9 * al); put(2, x, c + y, cw, G - y, C.a, .9 * al); } put(3, x, c - y, cw, Math.max(1, y * 2), C.ink, .85 * al); });
    if (o.on) for (const y of [c - yc, c + yc]) box(g, q, y - .5, r, 1, C.ink, .75); if (o.on) text(g, "ceiling", q + 8, c - yc - 11 < 2 ? c - yc + 5 : c - yc - 11, C.ink); const v = T.ip[o.ix] * k > .003 ? Math.min(0, db(T.op[o.ix]) - db(T.ip[o.ix] * k)) : 0; return { gr: o.on ? v : 0 };
  }
  return { set, draw, has: (m, k) => !!T && T.mod === m && T.key === k, mod: () => T?.mod, T: () => T };
})();

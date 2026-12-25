// BLONDA SOUNDS – ljuddelen: läsa, analysera, likhet, redigera. Inget här rör gränssnittet.
const DSP = (() => {
  const SR = 48000, NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  // Chrome läser inte AIFF själv, så PCM-varianterna läses här. Ger {ch:[Float32Array], sr} eller null.
  function aiff(ab) {
    const d = new DataView(ab), id = (o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
    if (ab.byteLength < 54 || id(0) !== "FORM" || !/AIF[FC]/.test(id(8))) return null;
    let o = 12, nc = 0, bits = 0, sr = 0, enc = "NONE", at = 0, len = 0;
    while (o + 8 <= ab.byteLength) {
      const t = id(o), n = d.getUint32(o + 4);
      if (t === "COMM") {
        nc = d.getUint16(o + 8); bits = d.getUint16(o + 14);
        sr = d.getUint32(o + 18) * Math.pow(2, (d.getUint16(o + 16) & 0x7fff) - 16383 - 31);
        if (id(8) === "AIFC") enc = id(o + 26);
      } else if (t === "SSND") { at = o + 16 + d.getUint32(o + 8); len = Math.min(n - 8, ab.byteLength - at); }
      o += 8 + n + (n & 1);
    }
    const le = enc === "sowt", fl = /fl32/i.test(enc);
    if (!nc || !at || !(le || fl || enc === "NONE" || enc === "twos")) return null;
    const by = bits + 7 >> 3, fr = Math.floor(len / by / nc), ch = Array.from({ length: nc }, () => new Float32Array(fr));
    for (let i = 0, p = at; i < fr; i++) for (let c = 0; c < nc; c++, p += by)
      ch[c][i] = fl ? d.getFloat32(p) : by === 1 ? d.getInt8(p) / 128 : by === 2 ? d.getInt16(p, le) / 32768
        : by === 3 ? (le ? (d.getInt8(p + 2) << 16 | d.getUint16(p, true)) : (d.getInt8(p) << 16 | d.getUint16(p + 1))) / 8388608 : d.getInt32(p, le) / 2147483648;
    return { ch, sr };
  }
  async function decode(blob, ac) {
    const ab = await blob.arrayBuffer(), a = aiff(ab);
    if (!a) return ac.decodeAudioData(ab);
    const b = new AudioBuffer({ length: a.ch[0].length, sampleRate: a.sr, numberOfChannels: Math.min(2, a.ch.length) });
    for (let c = 0; c < b.numberOfChannels; c++) b.copyToChannel(a.ch[c], c);
    if (a.sr === SR) return b;
    const oc = new OfflineAudioContext(b.numberOfChannels, Math.ceil(b.duration * SR), SR), s = oc.createBufferSource();
    s.buffer = b; s.connect(oc.destination); s.start(); return oc.startRendering();
  }

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let l = 2; l <= n; l <<= 1) {
      const a = -2 * Math.PI / l, wr = Math.cos(a), wi = Math.sin(a), h = l >> 1;
      for (let i = 0; i < n; i += l) {
        let cr = 1, ci = 0;
        for (let k = i; k < i + h; k++) {
          const xr = re[k + h] * cr - im[k + h] * ci, xi = re[k + h] * ci + im[k + h] * cr;
          re[k + h] = re[k] - xr; im[k + h] = im[k] - xi; re[k] += xr; im[k] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  function mono(b) {
    const a = b.getChannelData(0), o = new Float32Array(a.length), r = b.numberOfChannels > 1 ? b.getChannelData(1) : a;
    for (let i = 0; i < a.length; i++) o[i] = (a[i] + r[i]) / 2;
    return o;
  }
  function peaks(b, n, from = 0, to = b.length) {
    const o = new Array(n).fill(0), cs = [...Array(b.numberOfChannels).keys()].map((c) => b.getChannelData(c)), w = (to - from) / n;
    for (let i = 0; i < n; i++) {
      const s = Math.floor(from + i * w), e = Math.max(s + 1, Math.floor(from + (i + 1) * w)), st = Math.max(1, (e - s) >> 9);
      for (const c of cs) for (let k = s; k < e; k += st) { const v = Math.abs(c[k] || 0); if (v > o[i]) o[i] = v; }
    }
    return o;
  }

  // tät kontur till listan: högsta och lägsta värde per kolumn, skalat till ljudets topp
  function outline(b, n = 220) {
    const cs = [...Array(b.numberOfChannels).keys()].map((c) => b.getChannelData(c)), w = b.length / n, hi = [], lo = []; let mx = 1e-6;
    for (let i = 0; i < n; i++) { let h = 0, l = 0; const z = Math.min(b.length, Math.max(Math.floor(i * w) + 1, Math.floor((i + 1) * w))); for (const c of cs) for (let k = Math.floor(i * w); k < z; k++) { const v = c[k]; if (v > h) h = v; else if (v < l) l = v; } hi.push(h); lo.push(l); mx = Math.max(mx, h, -l); }
    const r = (v) => Math.round(v / mx * 100) / 100; return { hi: hi.map(r), lo: lo.map(r) };
  }
  // block om 64 prov (min, max, energi) per kanal, så att vågen kan ritas exakt och snabbt i alla zoomlägen
  function blocks(b) {
    return [...Array(b.numberOfChannels).keys()].map((c) => { const x = b.getChannelData(c), n = Math.ceil(x.length / 64), hi = new Float32Array(n), lo = new Float32Array(n), sq = new Float32Array(n); for (let i = 0; i < n; i++) { let h = -9, l = 9, q = 0; const z = Math.min(x.length, i * 64 + 64); for (let k = i * 64; k < z; k++) { const v = x[k]; if (v > h) h = v; if (v < l) l = v; q += v * v; } hi[i] = h; lo[i] = l; sq[i] = q / (z - i * 64); } return { x, hi, lo, sq }; });
  }
  function column(k, a, z) {   // provposition a..z
    let h = -9, l = 9, q = 0, n = 0;
    if (z - a >= 256) { for (let i = Math.max(0, Math.floor(a / 64)), e = Math.min(k.hi.length, Math.ceil(z / 64)); i < e; i++) { if (k.hi[i] > h) h = k.hi[i]; if (k.lo[i] < l) l = k.lo[i]; q += k.sq[i]; n++; } }
    else for (let i = Math.max(0, Math.floor(a)), e = Math.min(k.x.length, Math.max(Math.floor(a) + 1, Math.ceil(z))); i < e; i++) { const v = k.x[i]; if (v > h) h = v; if (v < l) l = v; q += v * v; n++; }
    return n ? [h, l, Math.sqrt(q / n)] : [0, 0, 0];
  }
  function zero(b, u, ms = 4) {   // närmaste nollgenomgång, så att klippet inte knäpper
    const x = b.getChannelData(0), c = Math.round(u * b.length), R = Math.round(ms * SR / 1000); if (c <= 0 || c >= b.length) return u;
    for (let d = 0; d < R; d++) for (const i of [c - d, c + d]) if (i > 0 && i < x.length && (x[i - 1] <= 0) !== (x[i] <= 0)) return i / b.length;
    return u;
  }

  // slag: energiökning per 5 ms-ruta, i de ljusa och mörka delarna tillsammans
  function hits(m, sens = 1) {
    const H = 240, n = Math.floor(m.length / H), e = new Float32Array(n), f = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0, p = i ? m[i * H - 1] : 0; for (let k = i * H; k < (i + 1) * H; k++) { const d = m[k] - p; p = m[k]; s += m[k] * m[k] * .3 + d * d * 2; } e[i] = Math.log10(1e-7 + s / H); }
    for (let i = 1; i < n; i++) f[i] = Math.max(0, e[i] - Math.max(e[i - 1], i > 1 ? e[i - 2] : -7));
    const out = [];
    let last = -99;
    for (let i = 0; i < n; i++) {
      if (f[i] > .55 / sens && f[i] >= (f[i - 1] || 0) && f[i] >= (f[i + 1] || 0) && e[i] > -5 && i - last > 14) { out.push(Math.max(0, i * H - 96)); last = i; }
    }
    return { at: out, f };
  }
  // AUTO CHOP: hittar slagen, känner igen dem, hoppar över dem som låter likadant och väljer det renaste av varje.
  // at = egna snitt (0..1) om man har flyttat på dem. Ger alla snitt och de valda delarna, viktigast först, med var de hör hemma på 16 pads.
  const SLOT = { Kick: [0, 1, 12, 13], Snare: [2, 3, 14, 15], Hat: [4, 5, 6, 7], Perc: [8, 9, 10, 11] };
  function chop(b, drum = true, at = null, max = 16) {
    const m = mono(b), n = m.length, ms = SR / 1000, E = Math.round(ms), ne = Math.floor(n / E), env = new Float32Array(ne); let top = 1e-6;
    for (let i = 0; i < ne; i++) { let v = 0; for (let k = i * E; k < (i + 1) * E; k++) v = Math.max(v, Math.abs(m[k])); env[i] = v; top = Math.max(top, v); }
    // slagen: var ny energi dyker upp, band för band. Står två nära varandra vinner det starkaste, och slaget börjar där ljudet reser sig
    const onsets = () => {
      const N = 512, H = 240, F = Math.floor(n / H), B = 22, re = new Float64Array(N), im = new Float64Array(N), ed = Array.from({ length: B + 1 }, (_, k) => Math.max(1, Math.round(60 * Math.pow(260, k / B) / (SR / N)))), L = new Float32Array(F * B), f = new Float32Array(F);
      for (let t = 0; t < F; t++) { for (let k = 0; k < N; k++) { const q = t * H + k - 128; re[k] = q >= 0 && q < n ? m[q] / top * (.5 - .5 * Math.cos(2 * Math.PI * k / N)) : 0; im[k] = 0; } fft(re, im); for (let b = 0; b < B; b++) { let v = 0; const z = Math.max(ed[b] + 1, ed[b + 1]); for (let k = ed[b]; k < z; k++) v += re[k] * re[k] + im[k] * im[k]; L[t * B + b] = Math.log10(v / (z - ed[b]) + .02); } }
      for (let t = 0; t < F; t++) { let v = 0; for (let b = 0; b < B; b++) { const o = Math.max(t > 1 ? L[(t - 2) * B + b] : -1.7, t > 2 ? L[(t - 3) * B + b] : -1.7); v += Math.max(0, L[t * B + b] - o); } f[t] = v / B; }
      const c = []; for (let t = 0; t < F; t++) { const w = f.slice(Math.max(0, t - 40), t + 40).sort(), md = w[w.length >> 1]; if (f[t] > md * 1.5 + .1 && f[t] >= Math.max(...f.subarray(Math.max(0, t - 5), t + 6))) c.push(t); }
      const keep = []; for (const t of c.sort((x, y) => f[y] - f[x])) if (keep.every((k) => Math.abs(k - t) > 10)) keep.push(t);
      const wide = env.map((_, k) => { let v = 0; for (let q = k; q < Math.min(ne, k + 12); q++) v = Math.max(v, env[q]); return v; });   // en djup bas går genom noll mellan svängningarna: det är inte tyst där
      const pkOf = (a, z) => { let v = 0; for (let q = Math.max(0, a); q < Math.min(ne, z); q++) v = Math.max(v, env[q]); return v; };
      const l = keep.sort((x, y) => x - y).map((t) => { const e = Math.round(t * H / E), pk = pkOf(e - 6, e + 16), from = Math.max(0, e - 24); let base = 9, lo = Math.min(ne - 1, e + 4); for (let q = from; q <= lo; q++) base = Math.min(base, wide[q]); const th = base + (pk - base) * .15; while (lo > from && wide[lo - 1] > th) lo--; while (lo < e + 14 && env[lo] < th) lo++; return Math.max(0, lo - .7); });
      const out = []; for (const v of l) { const p = out[out.length - 1]; if (p !== undefined && (v - p < 45 || (v - p < 95 && Math.min(...wide.subarray(Math.round(p) + 4, Math.max(Math.round(p) + 5, Math.round(v) - 2))) > pkOf(Math.round(v), Math.round(v) + 40) * .4))) continue; out.push(v); }   // basen som kommer strax efter klicket hör till samma slag
      return out.map((v) => Math.round(v * E));
    };
    let st = at ? at.map((u) => Math.round(u * n)) : onsets(); if (!at) { st = st.filter((v, i, l) => !i || v - l[i - 1] > 40 * ms); if (!st.length || st[0] > 30 * ms) st.unshift(0); else st[0] = 0; }
    const N = 4096, hz = SR / N, re = new Float64Array(N), im = new Float64Array(N), power = (from, back, lo, hi) => { for (let k = 0; k < N; k++) { const q = back ? from - 1 - k : from + k; re[k] = q >= lo && q < hi ? m[q] * (.5 + .5 * Math.cos(Math.PI * k / N)) : 0; im[k] = 0; } fft(re, im); const p = new Float64Array(N / 2); for (let k = 1; k < N / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k]; return p; };
    const P = st.map((a, i) => {
      const z = st[i + 1] ?? n, len = z - a, e0 = Math.floor(a / E), e1 = Math.max(e0 + 1, Math.floor(z / E)); let pk = 0, pi = e0; for (let k = e0; k < Math.min(e1, e0 + 60, ne); k++) if (env[k] > pk) { pk = env[k]; pi = k; }
      let end = e1; while (end > pi + 12 && env[end - 1] < pk * .006) end--; let half = pi; while (half < e1 && env[half] > pk * .25) half++;
      // det nya i slaget är det som avgör vad det är; det som redan lät är bara smuts från slaget innan
      const pw = power(a, false, a, z), pb = power(a, true, 0, a), nw = pw.map((v, k) => Math.max(0, v - pb[k] * .8)), sum = (p, x, y) => { let v = 1e-12; for (let k = Math.max(1, Math.round(x / hz)); k < Math.min(N / 2, y / hz); k++) v += p[k]; return v; };
      const was = sum(pw, 20, 20000), all = sum(nw, 20, 20000), low = sum(nw, 20, 160) / all, body = sum(nw, 160, 900) / all, mid = sum(nw, 900, 5000) / all, hi = sum(nw, 5000, 20000) / all, dirt = Math.max(0, 1 - all / was), lv = db20(pk / top) + 10 * Math.log10(all / was), dec = half - pi;
      const vec = []; for (let k = 0; k < 18; k++) vec.push(Math.max(-42, 10 * Math.log10(sum(pw, 40 * Math.pow(400, k / 18), 40 * Math.pow(400, (k + 1) / 18)) / was)));
      const type = low > .5 || (lv > -7 && low > .24 && mid + hi < .12) ? "Kick" : hi > .45 && low + body < .25 ? "Hat" : lv > -15 && mid + hi > .22 && body + mid > .28 ? "Snare" : hi + mid * .5 > .6 && low + body < .3 ? "Hat" : "Perc";
      return { i, a: a / n, b: Math.min(z, Math.max(a + 30 * ms, end * E)) / n, type, vec, lv, dec, low, body, mid, hi, dirt, len: len / ms, q: lv * .5 + Math.min(1, len / (260 * ms)) * 9 - dirt * 20 };
    }).filter((x) => x.len > 45 && x.lv > (!drum ? -34 : x.type === "Hat" ? -36 : -22) && (!drum || x.dirt < .6));
    const cuts = st.map((v) => v / n), far = (x, y) => { let s = 0; for (let k = 0; k < 18; k++) s += (x.vec[k] - y.vec[k]) ** 2; return Math.sqrt(s / 18) + Math.abs(x.lv - y.lv) * .12; };
    if (!drum) {   // toner och slingor: i tidsordning, de tydligaste om de är fler än paddarna
      const l = P.length > max ? [...P].sort((x, y) => y.lv + Math.min(6, y.len / 60) - x.lv - Math.min(6, x.len / 60)).slice(0, max).sort((x, y) => x.i - y.i) : P; return { cuts, parts: l.map((x, k) => ({ i: x.i, a: x.a, b: x.b, type: "", slot: k, x })), all: P };
    }
    const by = {}; for (const x of [...P].sort((x, y) => y.q - x.q)) { const l = by[x.type] ||= []; if (l.length < 4 && l.every((y) => far(x, y) > (x.type === "Hat" ? 4.2 : 4.8))) l.push(x); }
    const got = [], used = new Set(), order = ["Kick", "Snare", "Hat", "Perc"]; for (let r = 0; r < 4; r++) for (const t of order) { const x = by[t]?.[r]; if (x && got.length < max) got.push(x); }
    return { cuts, all: P, parts: got.map((x) => { let k = SLOT[x.type].find((v) => !used.has(v)) ?? Array.from({ length: 16 }, (_, v) => v).find((v) => !used.has(v)); used.add(k); return { i: x.i, a: x.a, b: x.b, type: x.type, slot: k, x }; }) };
  }
  const db20 = (v) => 20 * Math.log10(Math.max(1e-7, v));
  function tempo(f, dur) {   // f i 200 Hz
    let mean = 0; for (const v of f) mean += v; mean /= f.length || 1;
    let best = 0, bpm = 0;
    for (let b = 66; b <= 180; b += .25) {
      let s = 0;
      for (const mul of [1, 2, 4]) {
        const lag = 200 * 60 / b * mul, L = Math.floor(lag), fr = lag - L; if (lag > f.length * .75) continue;
        let q = 0; for (let i = 0; i + L + 1 < f.length; i++) q += (f[i] - mean) * ((f[i + L] - mean) * (1 - fr) + (f[i + L + 1] - mean) * fr);
        s += q / (f.length - L);
      }
      s *= Math.exp(-.5 * Math.pow(Math.log2(b / 118) / .55, 2));
      if (s > best) { best = s; bpm = b; }
    }
    if (!bpm) return 0;
    const n = Math.round(dur * bpm / 60 / 4) * 4, exact = n ? n * 60 / dur : 0;   // en loop är nästan alltid hela takter
    return Math.abs(exact - bpm) < bpm * .035 ? Math.round(exact * 10) / 10 : Math.round(bpm);
  }
  // ---- toner. Not: grundtonen i ett ljud (YIN, många korta fönster som får rösta). Tonart och ackord: tonklassernas styrka.
  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function noteOf(m) {
    const D = 4, R = SR / D, n = Math.min(Math.floor(m.length / D), 8 * R), x = new Float32Array(n);   // 12 kHz räcker för grundtonen
    { const a = 1 - Math.exp(-2 * Math.PI * 2500 / SR); let y = 0, z = 0; for (let i = 0; i < n * D; i++) { y += (m[i] - y) * a; z += (y - z) * a; if (i % D === 0) x[i / D] = z; } }
    const L = Math.ceil(R / 25), W = Math.min(2 * L, n - L - 1); if (W < R * .03) return null;
    const fr = [], hop = Math.max(120, Math.floor((n - W - L) / 60)); let mx = 0;
    for (let p = 0; p + W + L < n; p += hop) { let e = 0; for (let i = 0; i < W; i += 2) e += x[p + i] * x[p + i]; e /= W / 2; fr.push([p, e]); if (e > mx) mx = e; }
    if (mx < 1e-9) return null; const d = new Float32Array(L + 1), v = [];
    for (const [p, e] of fr) {
      if (e < mx * .003 || (p < R * .03 && fr.length > 6)) continue; let run = 0, best = 0, cl = 0; d[0] = 1;
      for (let t = 1; t <= L; t++) { let q = 0; for (let i = 0; i < W; i += 2) { const u = x[p + i] - x[p + i + t]; q += u * u; } run += q; d[t] = run ? q * t / run : 1; }
      const t0 = Math.floor(R / 1800); let lo = 1; for (let t = t0; t < L; t++) if (d[t] < lo) lo = d[t];
      for (let t = t0; t < L; t++) if (d[t] < Math.max(.08, lo + .06) && d[t] <= d[t + 1] && d[t] <= d[t - 1]) { best = t; cl = 1 - d[t]; break; }
      if (!best || cl < .75) { v.push([null, Math.sqrt(e)]); continue; }
      const a = d[best - 1], c = d[best + 1], o = (a - c) / (2 * (a - 2 * d[best] + c) || 1); v.push([69 + 12 * Math.log2(R / (best + Math.max(-.5, Math.min(.5, o))) / 440), Math.sqrt(e) * cl]);
    }
    const tot = v.reduce((q, w) => q + w[1], 0), ok = v.filter((w) => w[0] !== null); if (!ok.length) return null;
    let top = null, bw = 0; for (const [c] of ok) { let w = 0; for (const [q, g] of ok) if (Math.abs(q - c) < .5) w += g; if (w > bw) { bw = w; top = c; } }
    const near = ok.filter((w) => Math.abs(w[0] - top) < .5), midi = near.reduce((q, w) => q + w[0] * w[1], 0) / near.reduce((q, w) => q + w[1], 0), k = Math.round(midi);
    return { midi: k, name: NOTES[((k % 12) + 12) % 12] + (Math.floor(k / 12) - 1), cents: Math.round((midi - k) * 100), hz: Math.round(440 * Math.pow(2, (midi - 69) / 12) * 10) / 10, sure: Math.round(100 * bw / tot) };
  }
  // tonklassernas styrka i ett stycke: långa fönster (3 Hz upplösning), bara riktiga toppar, svagare vikt för övertoner
  function chroma(m, a, z) {
    const N = 16384, ch = new Array(12).fill(0), bass = new Array(12).fill(0), re = new Float64Array(N), im = new Float64Array(N), use = z - a, k = Math.max(1, Math.min(12, Math.ceil(use / N * 1.5))), hz = SR / N;
    for (let f = 0; f < k; f++) {
      const p = a + (k > 1 ? Math.floor(f * Math.max(0, use - N) / (k - 1)) : 0); for (let i = 0; i < N; i++) { const q = p + i; re[i] = (q < z ? m[q] || 0 : 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
      fft(re, im); const g = new Float64Array(1000); for (let i = 1; i < 1000; i++) g[i] = Math.hypot(re[i], im[i]); let mx = 0; for (const v of g) if (v > mx) mx = v; if (mx < 1e-4) continue;
      const pk = []; for (let i = 10; i < 999; i++) if (g[i] > g[i - 1] && g[i] >= g[i + 1] && g[i] > mx * .02) { const A = Math.log(g[i - 1] + 1e-9), B = Math.log(g[i]), C = Math.log(g[i + 1] + 1e-9); pk.push([(i + .5 * (A - C) / (A - 2 * B + C || 1)) * hz, g[i]]); }
      for (const [fq, gg] of pk) { let w = Math.sqrt(gg); for (const h of [2, 3, 4, 5, 6]) { const u = pk.find(([q, r]) => Math.abs(q * h / fq - 1) < .012 && r > gg * .6); if (u) { w *= h === 3 || h >= 5 ? .25 : .6; break; } } const t = 69 + 12 * Math.log2(fq / 440), c = ((Math.round(t) % 12) + 12) % 12, off = Math.abs(t - Math.round(t)); w *= 1 - off; ch[c] += w; if (fq < 200) bass[c] += w; }
    }
    return { ch, bass };
  }
  // first: basens tonklass i första takten. Dur och dess parallella moll har samma toner; oftast är det första ackordet som är hemma.
  function keyOf({ ch, bass }, first = -1) {
    const cor = (p, r) => { let mx = 0, my = 0, a = 0, b = 0, c = 0; for (let i = 0; i < 12; i++) { mx += ch[i] / 12; my += p[i] / 12; } for (let i = 0; i < 12; i++) { const x = ch[(i + r) % 12] - mx, y = p[i] - my; a += x * y; b += x * x; c += y * y; } return a / Math.sqrt(b * c || 1); }, bs = bass.reduce((a, b) => a + b, 0) || 1, l = [];
    for (let r = 0; r < 12; r++) for (const [p, s] of [[MAJ, ""], [MIN, "m"]]) l.push([NOTES[r] + s, cor(p, r) + .12 * bass[r] / bs + (r === first ? .12 : 0)]);
    l.sort((a, b) => b[1] - a[1]); if (l[0][1] < .5) return null; const e = l.slice(0, 5).map((x) => Math.exp((x[1] - l[0][1]) * 14)), t = e.reduce((a, b) => a + b, 0);
    return { key: l[0][0], sure: Math.round(100 / t), alt: l.slice(1, 3).map((x) => x[0]) };
  }
  const CH = [["", [0, 4, 7]], ["m", [0, 3, 7]], ["7", [0, 4, 7, 10]], ["m7", [0, 3, 7, 10]], ["maj7", [0, 4, 7, 11]], ["sus4", [0, 5, 7]], ["sus2", [0, 2, 7]], ["dim", [0, 3, 6]], ["5", [0, 7]]];
  function chordOf({ ch, bass }) {
    const s = Math.sqrt(ch.reduce((a, b) => a + b * b, 0)) || 1, bs = Math.max(...bass) || 1; let best = -1, nm = "";
    for (let r = 0; r < 12; r++) for (const [t, iv] of CH) { let q = 0; for (const i of iv) q += ch[(r + i) % 12]; q = q / Math.sqrt(iv.length) / s + .06 * bass[r] / bs - (iv.length > 3 ? .025 : iv.length < 3 ? .01 : 0) - (/sus|dim/.test(t) ? .03 : 0); if (q > best) { best = q; nm = NOTES[r] + t; } }
    return best > .72 ? nm : "";
  }
  // hör tonen hemma i ett enda ljud? I ett durackord hittar man lätt en "grundton" två oktaver under som inte finns: då saknas dess egna första deltoner
  function real(m, hz) {
    const N = 16384, re = new Float64Array(N), im = new Float64Array(N), a = Math.floor(Math.min(m.length * .05, 2400)); for (let i = 0; i < N; i++) re[i] = (m[a + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); fft(re, im);
    let mx = 0, lo = 0; const w = Math.max(2, Math.ceil(hz * .06 / (SR / N))); for (let i = 5; i < 3000; i++) { const v = Math.hypot(re[i], im[i]); if (v > mx) mx = v; for (const h of [1, 2, 3]) if (Math.abs(i - hz * h / (SR / N)) <= w && v > lo) lo = v; } return lo > mx * .2;
  }
  // allt om tonerna i ett ljud: note för enskilda toner, chord för ackordslag, key och chords (ett per takt) för loopar och längre ljud
  function tones(b, type, kind, bpm) {
    const m = mono(b), o = { note: null, chord: "", chords: [], est: null }, drum = DRUM.has(type) && type !== "Kick" && type !== "Tom";
    if (type === "Drums" || type === "Hat" || type === "Cymbal" || type === "FX") return o;
    if (kind !== "loop") { const n = noteOf(m); if (n && n.sure >= (drum ? 70 : 45) && (DRUM.has(type) || type === "Bass" || real(m, n.hz))) o.note = n; if (DRUM.has(type)) return o; if (!o.note || o.note.sure < 70) { const c = chordOf(chroma(m, Math.floor(m.length * .02), Math.min(m.length, 3 * SR))); if (c) o.chord = c; } }
    if (kind === "loop" || b.duration > 4) { const L = Math.min(m.length, 60 * SR); { const f = chroma(m, 0, Math.min(L, bpm ? Math.round(240 / bpm * SR) : 2 * SR)).bass, t = Math.max(...f); o.est = keyOf(chroma(m, 0, L), t > 0 ? f.indexOf(t) : -1); } if (bpm && kind === "loop") { const bar = 240 / bpm * SR, k = Math.min(16, Math.round(L / bar)); if (k >= 1 && type !== "Bass" && type !== "Vocal") o.chords = Array.from({ length: k }, (_, i) => chordOf(chroma(m, Math.floor(i * bar), Math.min(L, Math.floor((i + 1) * bar))))); } }
    else if (o.chord) { const c = o.chord.match(/^([A-G]#?)(m(?!aj))?/); o.est = { key: c[1] + (c[2] || ""), sure: 50, alt: [] }; }
    else if (o.note) o.est = null;
    return o;
  }
  const CAM = { C: 8, G: 9, D: 10, A: 11, E: 12, B: 1, "F#": 2, "C#": 3, "G#": 4, "D#": 5, "A#": 6, F: 7 };
  const camelot = (k) => { if (!k) return ""; const mi = k.endsWith("m"), r = mi ? k.slice(0, -1) : k; return mi ? CAM[NOTES[(NOTES.indexOf(r) + 3) % 12]] + "A" : CAM[r] + "B"; };

  const WORDS = [["Kick", /kick|\bbd\b|\bkik/], ["Snare", /snare|\bsd\b|\bsnr/], ["Clap", /clap|snap/], ["Hat", /hi-?hat|\bhats?\b|\bhh\b|\bch\b|\boh\b/], ["Cymbal", /cymbal|crash|\bride\b/], ["Tom", /\btoms?\b/],
    ["Perc", /perc|conga|bongo|shaker|\brim|tamb|cowbell|clave|wood/], ["Bass", /bass|808|\bsub\b|reese/], ["Vocal", /vocal|\bvox\b|voice|choir|chant|acap/], ["Keys", /piano|keys|rhodes|organ|\bep\b|wurli|bell|mallet|kalimba|marimba/],
    ["Guitar", /guitar|\bgtr\b/], ["Strings", /string|violin|cello/], ["Pad", /\bpads?\b|drone|atmos|ambien|texture/], ["Synth", /synth|lead|pluck|arp|chord|stab|melod/], ["FX", /\bfx\b|riser|impact|sweep|noise|down-?lifter|up-?lifter|foley|\bhit\b/], ["Drums", /drum|break|beat|groove|\btop/]];
  const TYPES = ["Kick", "Snare", "Clap", "Hat", "Cymbal", "Tom", "Perc", "Drums", "Bass", "Keys", "Synth", "Pad", "Guitar", "Strings", "Vocal", "FX", "Other"], DRUM = new Set(TYPES.slice(0, 8));

  function fromName(name) {
    const s = " " + name.toLowerCase().replace(/([a-z])(?=\d)|_/g, (x) => (x === "_" ? " " : x)) + " ", r = {};
    const loop = /loop|break|groove/.test(s);
    for (const [t, re] of WORDS) if (re.test(s)) { r.type = t; break; }
    if (loop && /drum|full|break|beat|top/.test(s)) r.type = "Drums";
    let m = s.match(/(\d{2,3}(?:\.\d+)?)\s*bpm/) || s.match(/(?:^|[ \-])(\d{2,3})(?=[ \-])/);
    if (m && +m[1] >= 60 && +m[1] <= 200) r.bpm = +m[1];
    m = name.match(/(?:^|[ _\-(])([A-G])(#|b|♯|♭)?[ _]?(maj(?:or)?|min(?:or)?|m)?(?=$|[ _\-).])/);
    if (m && (m[2] || m[3] || m[1] !== "A")) { let i = NOTES.indexOf(m[1]); if (/b|♭/.test(m[2] || "")) i += 11; else if (m[2]) i++; r.key = NOTES[i % 12] + (/^m(?!aj)/.test(m[3] || "") ? "m" : ""); }
    if (loop) r.kind = "loop"; else if (/one.?shot|\bshot\b|\bhit\b/.test(s)) r.kind = "shot";
    return r;
  }

  function analyse(b, name, dir = "") {   // dir = mappen ljudet låg i: den avgör när namnet inte säger något
    const m = mono(b), dur = b.duration, N = 4096, use = Math.min(m.length, 30 * SR), hop = Math.max(1024, Math.floor(use / 160));
    let mx = 0; for (let i = 0; i < m.length; i++) { const v = Math.abs(m[i]); if (v > mx) mx = v; }
    const pw = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
    let nf = 0;
    for (let p = 0; p < use; p += hop) {
      let en = 0;
      for (let i = 0; i < N; i++) { const v = p + i < m.length ? m[p + i] : 0; en += v * v; re[i] = v * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
      if (en / N < mx * mx * 1e-5) continue;
      fft(re, im); nf++;
      for (let i = 1; i < N / 2; i++) pw[i] += re[i] * re[i] + im[i] * im[i];
    }
    const hz = SR / N; let sum = 1e-12, cen = 0, lg = 0, cnt = 0, low = 0;
    for (let i = 1; i < N / 2; i++) { const f = i * hz, p = pw[i]; sum += p; cen += Math.log2(f) * p; if (f < 160) low += p; if (f > 60 && f < 9000) { lg += Math.log(p + 1e-12); cnt++; } }
    let am = 0; for (let i = 1; i < N / 2; i++) { const f = i * hz; if (f > 60 && f < 9000) am += pw[i]; }
    const flat = Math.exp(lg / cnt) / (am / cnt + 1e-12), bright = Math.pow(2, cen / sum), bands = [];
    for (let k = 0; k < 20; k++) { const a = 40 * Math.pow(400, k / 20), z = 40 * Math.pow(400, (k + 1) / 20); let s = 0; for (let i = Math.max(1, Math.floor(a / hz)); i <= Math.min(N / 2 - 1, Math.ceil(z / hz)); i++) s += pw[i]; bands.push(Math.max(-60, 10 * Math.log10(s / sum + 1e-9))); }
    const env = peaks(b, 8).map((v) => v / (mx || 1)), h = hits(m), hint = dir ? fromName(dir) : {}, g = { ...hint, ...fromName(name), key: fromName(name).key, bpm: fromName(name).bpm }, low01 = low / sum;
    const kind = g.kind || (dur > 1.6 && !/Pad|FX|Keys/.test(g.type || "") && (g.bpm || h.at.length > 4) ? "loop" : "shot");
    const type = g.type || (kind === "loop" ? (flat > .02 || low01 > .75 ? "Drums" : "Synth")
      : dur < 1.2 && low01 > .6 ? "Kick" : dur < .9 && bright > 5000 ? "Hat" : dur < .9 && flat > .05 ? "Snare" : low01 > .6 ? "Bass" : flat > .12 ? "FX" : dur > 3 ? "Pad" : dur < .4 ? "Perc" : "Synth");
    const bpm = g.bpm || (kind === "loop" ? tempo(h.f.subarray(0, 6000), dur) : 0), { est, ...tn } = tones(b, type, kind, bpm), key = g.key || est?.key || "";
    return { dur, kind, type, key, bpm, ...tn, est, av: 2, guess: { type: !g.type, key: !!key && !g.key, bpm: !!bpm && !g.bpm }, peak: mx, bright, ...outline(b),
      vec: [...bands.map((v) => v / 12), ...env.map((v) => v * 1.6), Math.log2(dur + .05) * .8, Math.log2(bright) * .8] };
  }
  const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]); return Math.sqrt(s); };
  const like = (a, b) => Math.round(100 * Math.exp(-dist(a.vec, b.vec) / 9) + (a.type === b.type ? 0 : -6));

  // tidsändring utan tonändring (WSOLA)
  function stretch(chs, k) {
    if (Math.abs(k - 1) < 1e-4) return chs;
    const W = 2048, H = W / 2, S = 480, n = chs[0].length, on = Math.round(n * k), out = chs.map(() => new Float32Array(on + W)), a = chs[0], win = new Float32Array(W);
    for (let i = 0; i < W; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / W);
    let prev = 0;
    for (let o = 0, f = 0; o < on; o += H, f++) {
      let p = Math.round(o / k);
      if (f) {
        const t = prev + H; let best = -Infinity, bp = p;
        for (let d = -S; d <= S; d += 4) { const q = p + d; if (q < 0) continue; let c = 0, e = 1e-6; for (let i = 0; i < H; i += 8) { const x = a[q + i] || 0; c += x * (a[t + i] || 0); e += x * x; } c /= Math.sqrt(e); if (c > best) { best = c; bp = q; } }
        p = bp;
      }
      for (let c = 0; c < chs.length; c++) for (let i = 0; i < W; i++) out[c][o + i] += (chs[c][p + i] || 0) * (!f && i < H ? 1 : win[i]);
      prev = p;
    }
    return out.map((x) => x.subarray(0, on));
  }
  function resample(chs, r) {
    if (Math.abs(r - 1) < 1e-6) return chs;
    const n = Math.max(1, Math.floor(chs[0].length / r));
    return chs.map((x) => { const o = new Float32Array(n), at = (i) => x[i < 0 ? 0 : i] || 0; for (let i = 0; i < n; i++) { const p = i * r, j = Math.floor(p), t = p - j, a = at(j - 1), b = at(j), c = at(j + 1), d = at(j + 2); o[i] = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); } return o; });
  }
  // e: a,b (0..1) fi,fo (s) gain (dB) pitch (halvtoner) keep rev norm time (längdfaktor)
  function render(b, e) {
    const s = Math.floor(e.a * b.length), z = Math.max(s + 32, Math.floor(e.b * b.length));
    let c = [...Array(b.numberOfChannels).keys()].map((i) => b.getChannelData(i).slice(s, z));
    if (e.rev) c.forEach((x) => x.reverse());
    const r = Math.pow(2, e.pitch / 12);
    c = resample(stretch(c, e.time * (e.keep ? r : 1)), r).map((x) => Float32Array.from(x));
    const n = c[0].length, fi = Math.min(n, Math.round(e.fi * SR)), fo = Math.min(n, Math.round(e.fo * SR));
    for (const x of c) { for (let i = 0; i < fi; i++) x[i] *= i / fi; for (let i = 0; i < fo; i++) x[n - 1 - i] *= i / fo; }
    const o = new AudioBuffer({ length: n, sampleRate: SR, numberOfChannels: c.length }); c.forEach((x, i) => o.copyToChannel(x, i)); return finish(o, e);
  }
  const chans = (b) => [...Array(b.numberOfChannels).keys()].map((i) => b.getChannelData(i));
  function peak(b, a = 0, z = 1) { let m = 0; for (const x of chans(b)) for (let i = Math.floor(a * b.length), e = Math.floor(z * b.length); i < e; i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; }
  function rms(b) { let s = 0; for (const x of chans(b)) for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / b.length / b.numberOfChannels) + 1e-9; }
  function scale(b, g) { for (const x of chans(b)) for (let i = 0; i < x.length; i++) x[i] *= g; return b; }
  function slice(b, a, z) { const s = Math.round(a * b.length), n = Math.max(32, Math.round(z * b.length) - s), o = new AudioBuffer({ length: n, sampleRate: b.sampleRate, numberOfChannels: b.numberOfChannels }); chans(b).forEach((x, i) => o.copyToChannel(x.subarray(s, s + n), i)); return o; }
  const finish = (b, e) => { const g = Math.pow(10, e.gain / 20) * (e.norm ? .891 / Math.max(1e-9, peak(b)) : 1); return g === 1 ? b : scale(b, g); };
  // var ljudet börjar och slutar: över -50 dB under toppen, med lite luft på var sida
  function silence(b) { const t = peak(b) * .00316, cs = chans(b); let a = 0, z = b.length - 1; const q = (i) => cs.every((x) => Math.abs(x[i]) < t); while (a < z && q(a)) a++; while (z > a && q(z)) z--; return a >= z ? [0, 1] : [Math.max(0, a - 48) / b.length, Math.min(b.length, z + 960) / b.length]; }
  // EQ-kurvan i dB, samma filter som TON i BLONDA MASTER (låg hylla, tre klockor, hög hylla, lågt snitt)
  function eqDb(p, f) {
    const w = 2 * Math.PI * f / SR, mag = (b, a) => { const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w), m = (q) => (q[0] + q[1] * c1 + q[2] * c2) ** 2 + (q[1] * s1 + q[2] * s2) ** 2; return 10 * Math.log10(m(b) / m(a) + 1e-12); };
    const bell = (f0, g, q) => { const A = Math.pow(10, g / 40), o = 2 * Math.PI * f0 / SR, al = Math.sin(o) / 2 / q, c = Math.cos(o); return mag([1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A]); };
    const shelf = (f0, g, hi) => { const A = Math.pow(10, g / 40), o = 2 * Math.PI * f0 / SR, c = Math.cos(o) * (hi ? -1 : 1), al = Math.sin(o) / 2 * Math.SQRT2, r = 2 * Math.sqrt(A) * al, k = hi ? -1 : 1; return mag([A * (A + 1 - (A - 1) * c + r), k * 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - r)], [A + 1 + (A - 1) * c + r, k * -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - r]); };
    let d = shelf(p[1], p[2], false) + bell(p[3], p[4], p[5]) + bell(p[6], p[7], p[8]) + bell(p[9], p[10], p[11]) + shelf(p[12], p[13], true) + p[14];
    if (p[0] > 10.5) { const o = 2 * Math.PI * p[0] / SR, c = Math.cos(o), al = Math.sin(o) / Math.SQRT2; d += mag([(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]); } return d;
  }
  function wav(b) {   // 24 bit
    const n = b.length, c = b.numberOfChannels, ab = new ArrayBuffer(44 + n * c * 3), d = new DataView(ab), t = (o, s) => [...s].forEach((x, i) => d.setUint8(o + i, x.charCodeAt(0)));
    t(0, "RIFF"); d.setUint32(4, 36 + n * c * 3, true); t(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, c, true); d.setUint32(24, b.sampleRate, true); d.setUint32(28, b.sampleRate * c * 3, true); d.setUint16(32, c * 3, true); d.setUint16(34, 24, true); t(36, "data"); d.setUint32(40, n * c * 3, true);
    const ch = [...Array(c).keys()].map((i) => b.getChannelData(i));
    for (let i = 0, o = 44; i < n; i++) for (let k = 0; k < c; k++, o += 3) { const v = Math.max(-8388608, Math.min(8388607, Math.round(ch[k][i] * 8388608))); d.setUint16(o, v & 65535, true); d.setInt8(o + 2, v >> 16); }
    return new Blob([ab], { type: "audio/wav" });
  }

  // demoljud: räknas fram här, inga färdiga filer
  function demos() {
    const T = 2 * Math.PI, rnd = (() => { let s = 7; return () => (s = s * 16807 % 2147483647) / 1073741823.5 - 1; })();
    const mk = (d, f) => { const o = new Float32Array(Math.round(d * SR)); let m = 0; f(o); for (const v of o) m = Math.max(m, Math.abs(v)); const e = Math.min(240, o.length); for (let i = 0; i < o.length; i++) o[i] *= .85 / (m || 1) * (i > o.length - e ? (o.length - i) / e : 1); return o; };
    const kick = (lo, hi, dec) => (o, at = 0, g = 1) => { let p = 0; for (let i = 0; at + i < o.length && i < dec * 6 * SR; i++) { const t = i / SR; p += T * (lo + hi * Math.exp(-t * 38)) / SR; o[at + i] += g * Math.sin(p) * Math.exp(-t / dec); } };
    const noise = (dec, hp, tone = 0) => (o, at = 0, g = 1) => { let l = 0; for (let i = 0; at + i < o.length && i < dec * 7 * SR; i++) { const t = i / SR, n = rnd(); l += (n - l) * hp; o[at + i] += g * ((n - l) * Math.exp(-t / dec) + tone * Math.sin(T * 190 * t) * Math.exp(-t / .06)); } };
    const ton = (fs, dec, h, det = 0) => (o, at = 0, g = 1, len = 9) => { for (const f0 of fs) for (const dt of det ? [-det, det] : [0]) { const f = f0 * (1 + dt), ph = rnd() * 3; for (let i = 0; at + i < o.length && i < len * SR; i++) { const t = i / SR; let s = 0; for (let k = 1; k <= h; k++) s += Math.sin(T * f * k * t + ph) / k * Math.exp(-t * k * .8 / dec); o[at + i] += g * s * Math.exp(-t / dec) * Math.min(1, t * 400); } } };
    const K = kick(48, 190, .16), S = noise(.09, .35, .9), H = noise(.022, .8), O = noise(.14, .8), C = (o, a = 0, g = 1) => [0, .011, .023].forEach((x, i) => noise(i < 2 ? .008 : .1, .45)(o, a + Math.round(x * SR), g)), st = (b, n) => Math.round(n * 15 / b * SR);
    const pat = (b, bars, f) => mk(bars * 240 / b, (o) => f(o, (n) => st(b, n)));
    return [["Kick deep", mk(.8, K)], ["Kick short", mk(.35, kick(62, 260, .06))], ["Snare dry", mk(.4, S)], ["Snare long", mk(.9, noise(.2, .3, .7))], ["Clap room", mk(.5, C)], ["Hat closed", mk(.14, H)], ["Hat open", mk(.7, O)], ["Rim perc", mk(.12, ton([1720, 480], .018, 2))], ["Shaker perc", mk(.2, noise(.04, .7))],
      ["Sub bass F", mk(1.6, ton([43.65], .9, 2))], ["808 bass G", mk(1.8, (o) => { kick(49, 90, .7)(o); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * 2.4); })], ["Pluck synth Am", mk(1.4, ton([220, 261.6, 329.6], .28, 6))], ["Bell keys Em", mk(2.6, ton([659.3, 987.8, 1318.5, 1975.5], .7, 2))],
      ["Pad slow Dm", mk(6, (o) => { ton([146.8, 174.6, 220, 293.7], 5, 5, .003)(o); for (let i = 0; i < o.length; i++) o[i] *= Math.sin(Math.PI * i / o.length); })], ["Riser fx", mk(3, (o) => { let l = 0; for (let i = 0; i < o.length; i++) { const x = i / o.length; l += (rnd() - l) * (.02 + .7 * x * x); o[i] = l * x * x; } })],
      ["Drum loop straight 124bpm", pat(124, 2, (o, s) => { for (let i = 0; i < 32; i++) { if (i % 4 === 0) K(o, s(i), 1); if (i % 8 === 4) C(o, s(i), .5); H(o, s(i), i % 4 === 2 ? .35 : .14); } })],
      ["Drum loop broken 88bpm", pat(88, 2, (o, s) => { [0, 7, 10, 16, 19, 26].forEach((i) => K(o, s(i))); [4, 12, 20, 28].forEach((i) => S(o, s(i), .6)); for (let i = 0; i < 32; i += 2) H(o, s(i + (i % 4 ? .3 : 0)), .25); })],
      ["Bass loop Fm 124bpm", pat(124, 2, (o, s) => [2, 6, 10, 13, 18, 22, 26, 29].forEach((i, n) => ton([[43.65, 43.65, 51.9, 65.4][n % 4]], .3, 7)(o, s(i), 1, .22)))]
    ].map(([n, d]) => { const b = new AudioBuffer({ length: d.length, sampleRate: SR, numberOfChannels: 1 }); b.copyToChannel(d, 0); return [n, wav(b)]; });
  }
  const nn = (k) => NOTES[((k % 12) + 12) % 12] + (Math.floor(k / 12) - 2);
  return { nn, tones, camelot, noteOf, SR, NOTES, TYPES, DRUM, decode, analyse, outline, blocks, column, zero, hits, chop, SLOT, mono, like, render, slice, finish, peak, rms, scale, silence, eqDb, wav, demos, fromName };
})();

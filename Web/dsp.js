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
  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function keyOf(ch) {
    const cor = (p, r) => { let mx = 0, my = 0, a = 0, b = 0, c = 0; for (let i = 0; i < 12; i++) { mx += ch[i] / 12; my += p[i] / 12; } for (let i = 0; i < 12; i++) { const x = ch[(i + r) % 12] - mx, y = p[i] - my; a += x * y; b += x * x; c += y * y; } return a / Math.sqrt(b * c || 1); };
    let best = -1, k = "";
    for (let r = 0; r < 12; r++) for (const [p, s] of [[MAJ, ""], [MIN, "m"]]) { const c = cor(p, r); if (c > best) { best = c; k = NOTES[r] + s; } }
    return best > .6 ? k : "";
  }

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

  function analyse(b, name) {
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
    const ch = new Array(12).fill(0);
    for (let i = Math.ceil(55 / hz); i < 2200 / hz; i++) if (pw[i] > pw[i - 1] && pw[i] >= pw[i + 1]) {
      const a = Math.log(pw[i - 1] + 1e-12), c = Math.log(pw[i] + 1e-12), z = Math.log(pw[i + 1] + 1e-12), f = (i + .5 * (a - z) / (a - 2 * c + z || 1)) * hz;
      ch[((Math.round(12 * Math.log2(f / 440)) + 9) % 12 + 12) % 12] += Math.sqrt(pw[i]);
    }
    const env = peaks(b, 8).map((v) => v / (mx || 1)), h = hits(m), g = fromName(name), low01 = low / sum;
    const kind = g.kind || (dur > 1.6 && !/Pad|FX|Keys/.test(g.type || "") && (g.bpm || h.at.length > 4) ? "loop" : "shot");
    const type = g.type || (kind === "loop" ? (flat > .02 || low01 > .75 ? "Drums" : "Synth")
      : dur < 1.2 && low01 > .6 ? "Kick" : dur < .9 && bright > 5000 ? "Hat" : dur < .9 && flat > .05 ? "Snare" : low01 > .6 ? "Bass" : flat > .12 ? "FX" : dur > 3 ? "Pad" : dur < .4 ? "Perc" : "Synth");
    const key = g.key || (DRUM.has(type) || flat > .05 ? "" : keyOf(ch)), bpm = g.bpm || (kind === "loop" ? tempo(h.f.subarray(0, 6000), dur) : 0);
    return { dur, kind, type, key, bpm, guess: { type: !g.type, key: !!key && !g.key, bpm: !!bpm && !g.bpm }, peak: mx, bright, ...outline(b),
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
  return { SR, NOTES, TYPES, DRUM, decode, analyse, outline, blocks, column, zero, hits, mono, like, render, finish, peak, rms, scale, silence, eqDb, wav, demos, fromName };
})();

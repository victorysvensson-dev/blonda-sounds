// BLONDA SOUNDS – biblioteksfilen: en vanlig zip med alla ljud i mappar efter typ, plus library.json med allt appen vet om dem.
// Packas den upp är det en färdig ljudmapp. Ljuden packas inte ihop, så de är bit för bit desamma.
const ZIP = (() => {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; }), enc = new TextEncoder(), dec = new TextDecoder();
  const crc = (u) => { let c = -1; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const MAX = 4e9;
  // files: async-generator eller lista med {name, blob}
  async function make(files, step) {
    const out = [], dir = []; let at = 0, n = 0; const now = new Date(), dt = ((now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate()) * 65536 + (now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1);
    for await (const f of files) {
      const nm = enc.encode(f.name), u = new Uint8Array(await f.blob.arrayBuffer()), c = crc(u), core = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 4, 0, true); d.setUint32(o + 6, dt >>> 0, true); d.setUint32(o + 10, c, true); d.setUint32(o + 14, u.length, true); d.setUint32(o + 18, u.length, true); d.setUint16(o + 22, nm.length, true); };
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); core(h, 4); const e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); core(e, 6); e.setUint32(42, at, true);
      out.push(h.buffer, nm, new Blob([f.blob])); dir.push(e.buffer, nm); at += 30 + nm.length + u.length; n++; if (at > MAX || n > 65000) throw Object.assign(Error("big"), { big: true }); step?.(n);
    }
    const cd = new Blob(dir), z = new DataView(new ArrayBuffer(22)); z.setUint32(0, 0x06054b50, true); z.setUint16(8, n, true); z.setUint16(10, n, true); z.setUint32(12, cd.size, true); z.setUint32(16, at, true);
    return new Blob([...out, cd, z.buffer], { type: "application/zip" });
  }
  async function open(blob) {
    const base = Math.max(0, blob.size - 65557), t = new DataView(await blob.slice(base).arrayBuffer()); let p = t.byteLength - 22; while (p >= 0 && t.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw Error("not a zip");
    const n = t.getUint16(p + 10, true), off = t.getUint32(p + 16, true); if (off === 0xffffffff || n === 0xffff) throw Error("too big zip");
    const d = new DataView(await blob.slice(off, off + t.getUint32(p + 12, true)).arrayBuffer()), l = []; let o = 0;
    for (let i = 0; i < n; i++) {
      const m = d.getUint16(o + 10, true), cs = d.getUint32(o + 20, true), us = d.getUint32(o + 24, true), nl = d.getUint16(o + 28, true), xl = d.getUint16(o + 30, true), cl = d.getUint16(o + 32, true), at = d.getUint32(o + 42, true), name = dec.decode(new Uint8Array(d.buffer, o + 46, nl)); o += 46 + nl + xl + cl;
      if (name.endsWith("/")) continue;
      l.push({ name, size: us, get: async () => { const h = new DataView(await blob.slice(at, at + 30).arrayBuffer()), s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = blob.slice(s, s + cs); if (m === 0) return new Blob([await raw.arrayBuffer()]); if (m !== 8) throw Error("unknown packing"); return new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob(); } });
    }
    return l;
  }
  return { make, open };
})();

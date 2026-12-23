// BLONDA SOUNDS – inspelning. I apparna spelar Swift in (Sources/Shared/Recorder.swift); i webbläsaren används dess egen mikrofon.
function REC(X) {
  const { $, H, nat, toast, len } = X, D = $("#rec"); let on = false, t0 = 0, pk = [], raf = 0, web = null, target = null, chans = 0, starting = false;
  const names = () => { let i = 1; const has = new Set(X.S.all.map((m) => m.name)); while (has.has("Rec " + String(i).padStart(2, "0"))) i++; return "Rec " + String(i).padStart(2, "0"); };
  const level = (v) => { if (on) pk.push(v); }; window.soundsRec = level;
  function draw() {
    const [g, w, h] = X.cv($("#rw")), n = Math.floor(w / 3), l = pk.slice(-n), c = h / 2; g.fillStyle = X.css("--ink"); g.globalAlpha = .25; g.fillRect(0, c - .5, w, 1); g.globalAlpha = 1;
    l.forEach((v, i) => { const y = Math.max(.5, Math.min(1, v) * (c - 2)); g.fillStyle = X.css(v > .985 ? "--clip" : on ? "--a" : "--ink"); g.fillRect(w - (l.length - i) * 3, c - y, 2, y * 2); });
    const s = on ? (performance.now() - t0) / 1000 : 0; $("#rt").textContent = Math.floor(s / 60) + ":" + (s % 60).toFixed(1).padStart(4, "0"); if (on) { if (s > 600) { stop(); return; } raf = requestAnimationFrame(draw); }
  }
  function show() { $("#rb").classList.toggle("on", on); $("#rb use").setAttribute("href", on ? "#s-stop" : "#s-rec"); $("#rb").setAttribute("aria-label", on ? "Stop" : "Record"); $("#ro").textContent = on ? "Recording" : target !== null ? `Goes to pad ${target + 1}` : "Press to record"; $("#rx").textContent = on ? "Cancel" : "Close"; }
  function open(pad = null) { if (D.open) return; target = pad; pk = []; X.stop(); D.showModal(); show(); draw(); }
  async function start() {
    if (on || starting) return; starting = true; X.stop(); pk = [];
    try {
      if (H) { const r = await nat("rec", { on: true, first: +$("#ri").value || 0 }); inputs(r.channels); }
      else {
        const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), c = X.ctx(), src = c.createMediaStreamSource(st), n = Math.min(2, st.getAudioTracks()[0].getSettings?.().channelCount || 1), p = c.createScriptProcessor(2048, n, 1), z = c.createGain(), parts = []; z.gain.value = 0;
        p.onaudioprocess = (e) => { if (!on) return; const l = []; let m = 0; for (let i = 0; i < n; i++) { const d = e.inputBuffer.getChannelData(i).slice(); l.push(d); for (const v of d) m = Math.max(m, Math.abs(v)); } parts.push(l); level(m); };
        src.connect(p).connect(z).connect(c.destination); web = { st, src, p, z, n, parts };
      }
      if (!D.open) { starting = false; return end(); } on = true; t0 = performance.now(); show(); draw();
    } catch (e) { toast(/NotAllowed|denied/i.test(e.name + e.message) ? "The microphone is not allowed here" : /NotFound/.test(e.name) ? "No microphone found" : e.message || "Could not start the microphone", null, 9000); }
    starting = false;
  }
  async function end() { on = false; cancelAnimationFrame(raf); if (H) await nat("rec", { on: false }); else if (web) { web.p.disconnect(); web.src.disconnect(); web.z.disconnect(); web.st.getTracks().forEach((t) => t.stop()); } }
  async function stop() {
    if (!on) return; const pad = target; await end(); show(); $("#ro").textContent = "Saving";
    try {
      let b; if (H) { const r = await fetch("/__rec/take"); if (!r.ok) throw 0; b = await DSP.decode(await r.blob(), new OfflineAudioContext(1, 1, DSP.SR)); }
      else { const { parts, n } = web, N = parts.reduce((a, p) => a + p[0].length, 0); if (!N) throw 0; b = new AudioBuffer({ length: N, sampleRate: DSP.SR, numberOfChannels: n }); let o = 0; for (const p of parts) { p.forEach((d, i) => b.copyToChannel(d, i, o)); o += p[0].length; } }
      if (DSP.peak(b, 0, 1) < 1e-4) { D.close(); return toast("Nothing was heard. Check which input is chosen in the system's sound settings.", null, 9000); }
      if ($("#rs2").classList.contains("on")) { const [a, z] = DSP.silence(b); b = DSP.slice(b, a, z); }
      D.close(); await X.saved(names(), DSP.wav(b), pad);
    } catch { D.close(); toast("The recording could not be read"); } web = null;
  }
  function inputs(n) { if (n === chans) return; chans = n; const s = $("#ri"); s.hidden = n < 3; s.innerHTML = Array.from({ length: Math.ceil(n / 2) }, (_, i) => `<option value="${i * 2}">Input ${i * 2 + 1}${i * 2 + 1 < n ? "+" + (i * 2 + 2) : ""}</option>`).join(""); }
  $("#rb").onclick = () => on ? stop() : start(); $("#rx").onclick = () => D.close(); $("#rs2").onclick = (e) => { const b = e.currentTarget; b.setAttribute("aria-pressed", b.classList.toggle("on")); };
  D.addEventListener("close", () => { if (on) { end(); web = null; } });   // Cancel och Esc: inget sparas
  D.addEventListener("keydown", (e) => { if (e.key === " " && e.target.id !== "rb") { e.preventDefault(); $("#rb").click(); } e.stopPropagation(); });
  return { open, start, stop };
}

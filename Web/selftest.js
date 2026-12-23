// Självtestet: körs bara när appen startas med -selftest (bygget gör det på Mac och i simulatorerna).
// Går igenom hela vägen: lägga in, spara på disk, läsa om från disken, redigera, spara över, återställa, byta namn, ta bort, biblioteksfil, ljud.
(async () => {
  const X = window.__sounds, { S, DSP, FX } = X, R = { ok: [], fel: [] }, t0 = performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const T = (n, v, info = "") => (v ? R.ok : R.fel).push(n + (info !== "" ? " (" + info + ")" : "")), sum = async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let h = 0; for (const x of u) h = (h * 31 + x) >>> 0; return u.length + ":" + h; };
  const step = async (n, f) => { try { await f(); } catch (e) { R.fel.push(n + ": " + (e?.message || e)); } };
  try {
    const demo = DSP.demos(), pick = (n) => S.all.find((m) => m.name === n);
    await step("lägga in", async () => { await X.add(demo.map(([name, blob]) => ({ name, blob: new File([blob], name + ".wav") }))); T("18 ljud inlagda", S.all.length === 18, S.all.length); T("filer sorterade efter typ", pick("Kick deep")?.file === "Kick/Kick deep.wav", pick("Kick deep")?.file); });
    await step("toner", async () => { T("noten hörs", pick("Sub bass F")?.note?.name === "F1", pick("Sub bass F")?.note?.name); T("ackord hörs", pick("Pluck synth Am")?.chord === "Am", pick("Pluck synth Am")?.chord); });
    await step("bit för bit", async () => { T("filen på disken är exakt den man lade in", await sum(await X.file(pick("Snare dry").id)) === await sum(demo.find((d) => d[0] === "Snare dry")[1])); });
    await step("stor fil", async () => { const b = new AudioBuffer({ length: 48000 * 40, sampleRate: 48000, numberOfChannels: 2 }); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i * .02 * (c + 1)) * .4; } const w = DSP.wav(b), t = performance.now(); await X.add([{ name: "Lång pad åäö", blob: new File([w], "x.wav") }]); const m = pick("Lång pad åäö"); T("11 MB över bryggan", m && await sum(await X.file(m.id)) === await sum(w), Math.round(performance.now() - t) + " ms"); });
    await step("läsa om", async () => { const n = S.all.length, f = pick("Kick deep"); f.fav = true; f.tags = ["mörk"]; await X.put(f); S.cols.push({ id: "testset", name: "Åäö set" }); await X.saveCols(); await X.reload(true); T("allt kvar efter omläsning", S.all.length === n && pick("Kick deep").fav && pick("Kick deep").tags[0] === "mörk" && S.cols.length === 1, S.all.length); });
    await step("namnbyte", async () => { const m = pick("Kick short"); m.name = "Kick kort/ny"; m.type = "Perc"; await X.put(m); T("filen flyttas med namnet", m.file === "Perc/Kick kort ny.wav" && (await X.file(m.id)).size > 1000, m.file); const a = pick("Hat open"), b = pick("Hat closed"); b.name = "Hat open"; await X.put(b); T("samma namn krockar inte", a.file !== b.file, b.file); });
    await step("förbättra och spara över", async () => {
      const m = pick("Drum loop broken 88bpm"), before = await sum(await X.file(m.id)); await X.select(m); S.tab = "fx"; S.e.fx = FX.auto("Drums", -1, "loop"); S.e.norm = true; const t = performance.now(), b = await X.out(); T("ljudkärnan räknar", b && Math.abs(DSP.peak(b) - .891) < .01, Math.round(performance.now() - t) + " ms");
      await X.overwrite(m); T("ljudet ersatt", await sum(await X.file(m.id)) !== before); T("originalet undanlagt", await sum(await X.file(m.id + ":o")) === before); await X.reload(true); const k = pick("Drum loop broken 88bpm"); T("originalet kvar efter omläsning", !!k.o); await X.restore(k); T("originalet tillbaka", await sum(await X.file(k.id)) === before); S.tab = "";
    });
    await step("biblioteksfil", async () => { const z = await X.pack(S.all, "BLONDA SOUNDS"), l = await X.ZIP.open(z.data); T("biblioteksfil", l.length === S.all.length + 1, l.length + " filer"); });
    await step("ta bort", async () => { const m = pick("Riser fx"), n = S.all.length; await X.remove([m]); await X.reload(true); T("borttagning", S.all.length === n - 1 && !(await X.file(m.id))); });
    await step("ljud", async () => { const c = new AudioContext({ sampleRate: 48000 }); const s = c.createBufferSource(); s.buffer = await DSP.decode(await X.file(S.all[0].id), new OfflineAudioContext(1, 1, 48000)); s.connect(c.destination); s.start(); await wait(1500); T("ljudmotorn går", c.state === "running" && c.currentTime > .3, c.state + " " + c.currentTime.toFixed(2)); });
    X.select(pick("Drum loop straight 124bpm")); document.querySelector("[data-tab=fx]").click(); await wait(800);
    const w = document.documentElement; T("inget sticker ut i sidled", w.scrollWidth <= w.clientWidth, w.scrollWidth + "/" + w.clientWidth); R.stil = getComputedStyle(document.body).backgroundColor;
  } catch (e) { R.fel.push("självtestet: " + (e?.stack || e)); }
  R.info = await X.nat("info"); R.ms = Math.round(performance.now() - t0); X.nat("report", { json: JSON.stringify(R, null, 1) });
})();

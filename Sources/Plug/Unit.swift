import AVFoundation
import AudioToolbox
import CoreAudioKit

/// Pluggen: vad tonerna spelar (sparas i Logic-projektet), ljuden som ligger i minnet, och det som sidan provlyssnar på.
/// Allt som rör motorn och ljuden går på `control`. Ljudtråden rör bara C++-motorn.
final class PlugUnit: SoundsAU {
    struct Heard { var n: Int32; var frames: Int; var used: Date }
    let lib = Library.shared
    private let control = DispatchQueue(label: "se.blonda.sounds.plug", qos: .userInitiated)
    private let reading = DispatchQueue(label: "se.blonda.sounds.plug.reading", qos: .userInitiated, attributes: .concurrent)
    private var program: [String: Any] = [:]          // det sidan har bestämt, som JSON (se Web/plug.js)
    private var want: [String: String] = [:]          // ljudets id -> nyckeln i minnet ("id:version")
    private var memory: [String: Heard] = [:], busy = Set<String>(), waiting: [String: [() -> Void]] = [:], bad = Set<String>()
    private var held = Set<String>(), stopped = Set<Int32>(), memoryRate = 48000.0
    private var timer: DispatchSourceTimer?, notes = [UInt8](repeating: 0, count: 128), lastParams: [Float] = []
    private let lock = NSLock(); private var saved = "{}"
    /// händelser till sidan: (funktion, JSON). Anropas på huvudtråden.
    var tell: ((String, Any) -> Void)?
    var page = ""   // självtestet: vad sidan svarat

    override init(componentDescription d: AudioComponentDescription, options: AudioComponentInstantiationOptions = []) throws {
        try super.init(componentDescription: d, options: options)
        lib.watch(self, change: { [weak self] in self?.control.async { self?.bad = []; self?.resolve() } }, pull: { _ in })
        lib.q.async { self.lib.open(); self.control.async { [weak self] in self?.resolve() } }
        let t = DispatchSource.makeTimerSource(queue: control); t.schedule(deadline: .now() + 0.1, repeating: 0.033, leeway: .milliseconds(8))
        t.setEventHandler { [weak self] in self?.look() }; t.resume(); timer = t
    }
    deinit { timer?.cancel() }

    // MARK: projektet
    override var fullState: [String: Any]? {
        get { var s = super.fullState ?? [:]; lock.lock(); s["blonda"] = saved; if saved.contains("\"_tone\"") { s["blondaPage"] = page }; lock.unlock(); return s }
        set {
            super.fullState = newValue
            guard let t = newValue?["blonda"] as? String else { return }
            set(t); DispatchQueue.main.async { self.tell?("soundsProg", t) }
        }
    }
    override var fullStateForDocument: [String: Any]? { get { fullState } set { fullState = newValue } }
    func current() -> String { lock.lock(); defer { lock.unlock() }; return saved }
    func set(_ json: String) {
        guard let o = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] else { return }
        lock.lock(); saved = json; lock.unlock()
        control.async { self.program = o; self.bad = []; self.resolve() }
    }
    override func allocateRenderResources() throws {
        try super.allocateRenderResources()
        let r = rate; control.async { if r != self.memoryRate { self.memoryRate = r; self.forget(); self.resolve() } }   // ny samplingsfrekvens: läs in ljuden på nytt
    }
    override func supportedViewConfigurations(_ l: [AUAudioUnitViewConfiguration]) -> IndexSet { IndexSet(l.indices) }   // sidan anpassar sig till alla storlekar
    private func forget() { for (_, m) in memory { bs_drop(engine, m.n) }; memory = [:]; busy = []; waiting = [:]; held = []; build() }

    // MARK: vad tonerna spelar
    private var pads: [[String: Any]?] { ((program["kit"] as? [String: Any])?["pads"] as? [Any] ?? []).map { $0 as? [String: Any] } }
    private var onPads: Bool { program["mode"] as? String == "pads" }
    private var key: [String: Any]? { program["key"] as? [String: Any] }
    private func num(_ v: Any?, _ d: Double = 0) -> Double { (v as? NSNumber)?.doubleValue ?? d }
    private func ids() -> Set<String> { Set(onPads ? pads.compactMap { $0?["s"] as? String } : [key?["s"] as? String].compactMap { $0 }) }

    /// Slår upp ljuden i biblioteket (den version som gäller nu) och hämtar det som inte redan ligger i minnet.
    private func resolve() {
        let l = ids()
        lib.q.async {
            var at: [String: (String, URL)] = [:]
            for i in l { if let u = self.lib.url(i) { at[i] = ("\(i):\((self.lib.sounds[i]?["v"] as? NSNumber)?.intValue ?? 0)", u) } }
            self.control.async {
                if l.contains("_tone") { self.want["_tone"] = "_tone"; if self.memory["_tone"] == nil { self.keep("_tone", self.tone()) } }
                for (i, (k, u)) in at { self.want[i] = k; self.load(k, u) { self.build() } }
                self.build()
            }
        }
    }
    private func build() {
        var b = [BSSlot](repeating: BSSlot(sample: 0, gain: 1, pan: 0, ratio: 1, mode: 0, choke: 0), count: 128), use = Set<String>()
        let find = { (id: String?) -> Int32 in guard let id, let k = self.want[id], let m = self.memory[k] else { return 0 }; use.insert(k); return m.n }
        let mode = { (s: Any?) -> Int32 in ["hold": 1, "loop": 2][s as? String ?? ""] ?? 0 }
        if onPads {
            for (i, p) in pads.enumerated() where i < 16 {
                guard let p else { continue }
                b[36 + i] = BSSlot(sample: find(p["s"] as? String), gain: Float(pow(10, num(p["vol"]) / 20)), pan: Float(num(p["pan"]) / 100), ratio: Float(pow(2, num(p["pit"]) / 12)), mode: mode(p["mode"]), choke: Int32(num(p["choke"])))
            }
        } else if let k = key {
            let s = find(k["s"] as? String), root = num(k["root"], 60)
            for n in 0..<128 { b[n] = BSSlot(sample: s, gain: 1, pan: 0, ratio: Float(pow(2, (Double(n) - root) / 12)), mode: mode(k["mode"]), choke: 0) }
        }
        held = use; bs_program(engine, b, !onPads && key?["mono"] as? Bool == true ? 1 : 0); prune()
        let missing = ids().filter { i in want[i].map { memory[$0] == nil } ?? true }.count
        DispatchQueue.main.async { self.tell?("soundsMissing", missing) }
    }

    // MARK: ljuden i minnet
    private func tone() -> [[Float]] { let r = memoryRate; return [(0..<Int(r * 2)).map { Float(sin(2 * .pi * 440 * Double($0) / r) * 0.5) }] }
    private func keep(_ k: String, _ ch: [[Float]]) {
        guard let l = ch.first, !l.isEmpty else { return }
        if let old = memory[k] { bs_drop(engine, old.n) }
        let n = l.withUnsafeBufferPointer { a in ch.count > 1 ? ch[1].withUnsafeBufferPointer { b in bs_add(engine, a.baseAddress!, b.baseAddress!, Int32(l.count)) } : bs_add(engine, a.baseAddress!, nil, Int32(l.count)) }
        memory[k] = Heard(n: n, frames: l.count, used: Date())
    }
    private func load(_ k: String, _ u: URL, _ done: @escaping () -> Void) {
        if memory[k] != nil { memory[k]!.used = Date(); return done() }
        if bad.contains(k) { return }
        waiting[k, default: []].append(done)
        guard busy.insert(k).inserted else { return }
        let r = memoryRate
        reading.async {   // kan vänta på iCloud
            let ch = try? self.lib.with(u) { try PlugUnit.decode($0, r) }
            self.control.async {
                guard r == self.memoryRate else { return }
                self.busy.remove(k); let w = self.waiting.removeValue(forKey: k) ?? []
                if let ch { self.keep(k, ch); w.forEach { $0() }; self.prune() } else { self.bad.insert(k) }
            }
        }
    }
    /// Det som inte ligger på någon tangent får försvinna, det äldsta först.
    private func prune() {
        var free = memory.filter { !held.contains($0.key) }.sorted { $0.value.used < $1.value.used }, sum = free.reduce(0) { $0 + $1.value.frames }
        while let f = free.first, free.count > 24 || sum > 24_000_000 { bs_drop(engine, f.value.n); memory[f.key] = nil; sum -= f.value.frames; free.removeFirst() }
    }
    static func decode(_ u: URL, _ rate: Double) throws -> [[Float]] {
        let f = try AVAudioFile(forReading: u), from = f.processingFormat, n = AVAudioFrameCount(min(f.length, AVAudioFramePosition(from.sampleRate * 900)))
        guard n > 0, let b = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: n) else { throw CocoaError(.fileReadCorruptFile) }
        try f.read(into: b, frameCount: n); return try convert(b, rate)
    }
    static func convert(_ b: AVAudioPCMBuffer, _ rate: Double) throws -> [[Float]] {
        var b = b
        if b.format.sampleRate != rate {
            guard let to = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: b.format.channelCount, interleaved: false), let c = AVAudioConverter(from: b.format, to: to),
                  let o = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: AVAudioFrameCount(Double(b.frameLength) * rate / b.format.sampleRate) + 4096) else { throw CocoaError(.fileReadCorruptFile) }
            c.sampleRateConverterAlgorithm = AVSampleRateConverterAlgorithm_Mastering; c.sampleRateConverterQuality = AVAudioQuality.max.rawValue
            let src = b; var fed = false, e: NSError?
            c.convert(to: o, error: &e) { _, st in if fed { st.pointee = .endOfStream; return nil }; fed = true; st.pointee = .haveData; return src }
            if let e { throw e }; b = o
        }
        guard let d = b.floatChannelData else { throw CocoaError(.fileReadCorruptFile) }
        return (0..<min(2, Int(b.format.channelCount))).map { Array(UnsafeBufferPointer(start: d[$0], count: Int(b.frameLength))) }
    }

    // MARK: sidan (Web/plug.js)
    func command(_ c: String, _ m: [String: Any], _ data: (String) -> Data?, _ reply: @escaping (Any?, String?) -> Void) -> Bool {
        let voice = Int32(num(m["v"])), k = m["k"] as? String ?? "", f = { (n: String, d: Double) in Float(self.num(m[n], d)) }
        switch c {
        case "prog": set(m["json"] as? String ?? "{}"); reply(nil, nil)
        case "getprog": reply(["json": current(), "params": (0..<4).map { Double(bs_param_get(engine, $0)) }] as [String: Any], nil)
        case "param": if let p = parameterTree?.parameter(withAddress: AUParameterAddress(num(m["i"]))) { p.setValue(f("x", 0), originator: nil) }; reply(nil, nil)
        case "page": page = m["s"] as? String ?? ""; reply(nil, nil)
        case "pcm":   // ett ljud som bara finns i sidan (redigerat eller med effekter): 32-bitars flyttal, kanal för kanal, i 48 kHz
            guard let d = data(m["t"] as? String ?? "") else { reply(nil, "no data"); return true }
            let ch = max(1, min(2, Int(num(m["ch"], 1))))
            control.async {
                let n = d.count / 4 / ch, r = self.memoryRate
                guard n > 0, let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: AVAudioChannelCount(ch), interleaved: false), let b = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(n)) else { return DispatchQueue.main.async { reply(nil, "bad data") } }
                b.frameLength = AVAudioFrameCount(n)
                d.withUnsafeBytes { p in for c in 0..<ch { memcpy(b.floatChannelData![c], p.baseAddress! + c * n * 4, n * 4) } }
                if let x = try? PlugUnit.convert(b, r) { self.keep(k, x); self.prune() }
                DispatchQueue.main.async { reply(nil, nil) }
            }
        case "play":
            let go = {
                guard !self.stopped.contains(voice), let s = self.memory[k] else { return }
                self.memory[k]!.used = Date(); let r = self.memoryRate
                if bs_play(self.engine, voice, s.n, m["loop"] as? Bool == true ? 1 : 0, self.num(m["from"]) * r, self.num(m["dur"]) * r, f("rate", 1), f("gain", 1), f("pan", 0)) == 0 { self.end(voice) }
            }
            control.async {
                if self.memory[k] != nil { go() }
                else if k.hasPrefix("pcm") { self.end(voice) }
                else { let id = String(k.split(separator: ":").first ?? ""); self.lib.q.async { let u = self.lib.url(id); self.control.async { if let u { self.load(k, u, go) } else { self.end(voice) } } } }
            }
            reply(nil, nil)
        case "set": control.async { bs_set(self.engine, voice, f("rate", 1), f("gain", 1), f("pan", 0), m["loop"] as? Bool == true ? 1 : 0) }; reply(nil, nil)
        case "stop": control.async { if self.stopped.count > 400 { self.stopped = [] }; self.stopped.insert(voice); bs_stop(self.engine, voice, f("s", 0.01)) }; reply(nil, nil)
        default: return false
        }
        return true
    }
    private func end(_ v: Int32) { DispatchQueue.main.async { self.tell?("soundsEnd", [v]) } }
    /// Trettio gånger i sekunden: vad som tagit slut, vilka toner som låter och om värden har vridit på något.
    private func look() {
        var done: [Int32] = []; while true { let v = bs_ended(engine); if v == 0 { break }; done.append(v) }
        var a = [UInt8](repeating: 0, count: 128); bs_active(engine, &a); let p = (0..<4).map { bs_param_get(engine, Int32($0)) }
        let news = a != notes, turned = p != lastParams; notes = a; lastParams = p
        guard !done.isEmpty || news || turned else { return }
        let on = a.enumerated().filter { $0.element != 0 }.map { $0.offset }
        DispatchQueue.main.async { guard let t = self.tell else { return }; if !done.isEmpty { t("soundsEnd", done) }; if news { t("soundsNotes", on) }; if turned { t("soundsParams", p.map(Double.init)) } }
    }
}

import Foundation

/// Ljudbiblioteket på disken. En vanlig mapp som också andra appar (SEQ.3, Finder, Logic) kan läsa:
///   <mapp>/<Typ>/<namn>.wav            ljuden, sorterade efter typ
///   <mapp>/_Library/sounds/<id>.json   allt appen vet om ett ljud, en fil per ljud (så att två maskiner aldrig skriver i samma fil)
///   <mapp>/_Library/collections/<id>.json
///   <mapp>/_Library/kits/<id>.json     16 pads som pekar på ljudens id
///   <mapp>/_Library/beats/<id>.json    beatet som hör till kitet med samma id (Web/beat.js)
///   <mapp>/_Library/originals/<id>.<ändelse>.orig   första versionen av ett ljud man sparat över (ingen ljudändelse, så att andra appar inte listar den)
/// Ligger mappen i iCloud Drive sköter iCloud synken. All filtrafik går på en egen kö.
final class Library: NSObject, NSFilePresenter {
    static let shared = Library()
    let q = DispatchQueue(label: "se.blonda.sounds.library", qos: .userInitiated)
    private(set) var root: URL
    private(set) var sounds: [String: [String: Any]] = [:]
    private(set) var collections: [String: [String: Any]] = [:]
    private(set) var kits: [String: [String: Any]] = [:]
    private(set) var beats: [String: [String: Any]] = [:]
    /// I pluggen delar flera fönster på biblioteket: alla som tittar på det får veta när något ändras. Bara på huvudtråden.
    private struct Watcher { weak var who: AnyObject?; let change: () -> Void, pull: ([String: Any]) -> Void }
    private var watchers: [Watcher] = []
    func watch(_ who: AnyObject, change: @escaping () -> Void, pull: @escaping ([String: Any]) -> Void) {
        let w = Watcher(who: who, change: change, pull: pull); if Thread.isMainThread { watchers.append(w) } else { DispatchQueue.main.async { self.watchers.append(w) } }
    }
    func changed(except: AnyObject? = nil) { watchers.removeAll { $0.who == nil }; for w in watchers where w.who !== except { w.change() } }
    private func pulled(_ o: [String: Any]) { for w in watchers where w.who != nil { w.pull(o) } }
    #if PLUGIN
    static let isPlugin = true
    #else
    static let isPlugin = false
    #endif
    private let fm = FileManager.default
    private var scoped = false, rescanWork: DispatchWorkItem?

    // MARK: mappen
    static var defaultRoot: URL {
        #if PLUGIN
        // pluggen har inget eget bibliotek: den öppnar samma mapp som appen, som man väljer en gång
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("No library", isDirectory: true)
        #else
        #if os(macOS)
        // ~/Music (sandlådan ger tillgång dit): en plats som Logic och Live får läsa utan frågor
        let music = FileManager.default.urls(for: .musicDirectory, in: .userDomainMask)[0].resolvingSymlinksInPath()
        return music.appendingPathComponent("BLONDA SOUNDS", isDirectory: true)
        #else
        return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("BLONDA SOUNDS", isDirectory: true)
        #endif
        #endif
    }
    private static let key = "library.bookmark"

    override init() {
        root = Library.defaultRoot
        super.init()
        if ProcessInfo.processInfo.arguments.contains("-selftest") {
            root = FileManager.default.temporaryDirectory.appendingPathComponent("selftest library", isDirectory: true)
            try? fm.removeItem(at: root)
        }
    }
    /// Körs en gång på bibliotekets kö. Aldrig på huvudtråden: att öppna en mapp i iCloud kan ta tid, och då ska appen redan synas.
    func open() {
        guard !opened else { return }; opened = true
        if !testing {
            if let u = Library.saved() { root = u; scoped = u.startAccessingSecurityScopedResource() }
            else { lost = !isDefault }
        }
        prepare(); NSFileCoordinator.addFilePresenter(self); load()
    }
    private let testing = ProcessInfo.processInfo.arguments.contains("-selftest")
    private var opened = false
    private(set) var lost = false   // den valda mappen gick inte att öppna
    private static func saved() -> URL? {
        guard let d = UserDefaults.standard.data(forKey: key) else { return nil }
        var stale = false
        #if os(macOS)
        let u = try? URL(resolvingBookmarkData: d, options: [.withSecurityScope], relativeTo: nil, bookmarkDataIsStale: &stale)
        #else
        let u = try? URL(resolvingBookmarkData: d, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
        #endif
        if let u, stale { remember(u) }
        return u
    }
    private static func remember(_ u: URL) {
        #if os(macOS)
        let d = try? u.bookmarkData(options: [.withSecurityScope], includingResourceValuesForKeys: nil, relativeTo: nil)
        #else
        let d = try? u.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        #endif
        if let d { UserDefaults.standard.set(d, forKey: key) }
    }
    var isDefault: Bool { UserDefaults.standard.data(forKey: Library.key) == nil }
    var inCloud: Bool { root.path.contains("/Mobile Documents/") || fm.isUbiquitousItem(at: root) }
    private func dir(_ s: String) -> URL { root.appendingPathComponent("_Library/" + s, isDirectory: true) }
    private func prepare() { for d in ["sounds", "collections", "kits", "beats", "originals"] { try? fm.createDirectory(at: dir(d), withIntermediateDirectories: true) } }

    /// Byter mapp. Finns redan ett bibliotek där läggs ljuden härifrån till; annars följer allt med. Den gamla mappen lämnas orörd.
    struct Wrong: LocalizedError { let errorDescription: String? = "there is no BLONDA SOUNDS library in it. Choose the same folder as in the app." }
    func use(folder picked: URL) throws -> Int {
        let ok = picked.startAccessingSecurityScopedResource()
        var target = picked
        let has = fm.fileExists(atPath: picked.appendingPathComponent("_Library").path)
        let content = ((try? fm.contentsOfDirectory(atPath: picked.path)) ?? []).filter { !$0.hasPrefix(".") }
        if Library.isPlugin && !has {
            guard fm.fileExists(atPath: picked.appendingPathComponent("BLONDA SOUNDS/_Library").path) else { if ok { picked.stopAccessingSecurityScopedResource() }; throw Wrong() }
            target = picked.appendingPathComponent("BLONDA SOUNDS", isDirectory: true)
        } else if !has && !content.isEmpty { target = picked.appendingPathComponent("BLONDA SOUNDS", isDirectory: true) }
        if target.standardizedFileURL == root.standardizedFileURL { if ok { picked.stopAccessingSecurityScopedResource() }; return 0 }
        stopPull()
        let oldRoot = root, oldScoped = scoped, old = sounds, oldCols = collections, oldKits = kits, oldBeats = beats
        do {
            try fm.createDirectory(at: target, withIntermediateDirectories: true)
            NSFileCoordinator.removeFilePresenter(self)
            root = target; prepare(); load()
            var n = 0
            // det som finns i mappen men inte har hunnit hämtas från molnet än räknas som att det finns
            let there = { (d: String, id: String) in self.waitingFor.contains(self.dir(d).appendingPathComponent(id + ".json").path) }
            for (_, c) in oldCols { if let id = c["id"] as? String, collections[id] == nil, !there("collections", id) { try writeJSON(c, dir("collections").appendingPathComponent(id + ".json")); collections[id] = c } }
            for (id, k) in oldKits { if there("kits", id) { continue }; if let have = kits[id], num(have["u"]) >= num(k["u"]) { continue }; try setKit(k) }
            for (id, b) in oldBeats { if there("beats", id) { continue }; if let have = beats[id], num(have["u"]) >= num(b["u"]) { continue }; try setBeat(b) }
            for (id, m) in old {
                if there("sounds", id) { continue }
                if let have = sounds[id], num(have["u"]) >= num(m["u"]) { continue }
                guard let rel = m["file"] as? String else { continue }
                let data = try read(oldRoot.appendingPathComponent(rel))
                _ = try store(id: id, meta: m, want: rel, audio: data)
                if let o = original(id, in: oldRoot) { try write(try read(o), to: dir("originals").appendingPathComponent(o.lastPathComponent)) }
                n += 1
            }
            // bokmärket görs för mappen man valde (det är den man gett tillgång till); en undermapp får ett eget
            Library.remember(target)
            scoped = ok; lost = false
            if oldScoped { oldRoot.stopAccessingSecurityScopedResource() }
            NSFileCoordinator.addFilePresenter(self)
            return n
        } catch {
            root = oldRoot; recalled = ""; sounds = old; collections = oldCols; kits = oldKits; beats = oldBeats
            NSFileCoordinator.addFilePresenter(self)
            if ok { picked.stopAccessingSecurityScopedResource() }
            throw error
        }
    }

    // MARK: läsa och skriva med filkoordinering (krävs för iCloud; hämtar också filer som bara finns i molnet)
    func read(_ u: URL) throws -> Data {
        var out: Result<Data, Error> = .failure(CocoaError(.fileReadUnknown)), ce: NSError?
        NSFileCoordinator(filePresenter: self).coordinate(readingItemAt: u, options: [.withoutChanges], error: &ce) { x in out = Result { try Data(contentsOf: x) } }
        if let ce { throw ce }
        return try out.get()
    }
    /// Läser en fil på plats (pluggen avkodar direkt ur den)
    func with<T>(_ u: URL, _ f: (URL) throws -> T) throws -> T {
        var out: Result<T, Error> = .failure(CocoaError(.fileReadUnknown)), ce: NSError?
        NSFileCoordinator(filePresenter: self).coordinate(readingItemAt: u, options: [.withoutChanges], error: &ce) { x in out = Result { try f(x) } }
        if let ce { throw ce }
        return try out.get()
    }
    private func write(_ d: Data, to u: URL) throws {
        var err: Error?, ce: NSError?
        try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        NSFileCoordinator(filePresenter: self).coordinate(writingItemAt: u, options: [.forReplacing], error: &ce) { x in do { try d.write(to: x, options: .atomic) } catch { err = error } }
        if let e = err ?? ce { throw e }
    }
    private func remove(_ u: URL) {
        var ce: NSError?
        NSFileCoordinator(filePresenter: self).coordinate(writingItemAt: u, options: [.forDeleting], error: &ce) { x in try? self.fm.removeItem(at: x) }
    }
    private func move(_ a: URL, _ b: URL) throws {
        var err: Error?, ce: NSError?
        try fm.createDirectory(at: b.deletingLastPathComponent(), withIntermediateDirectories: true)
        NSFileCoordinator(filePresenter: self).coordinate(writingItemAt: a, options: [.forMoving], writingItemAt: b, options: [.forReplacing], error: &ce) { x, y in do { try self.fm.moveItem(at: x, to: y) } catch { err = error } }
        if let e = err ?? ce { throw e }
    }
    private func writeJSON(_ o: [String: Any], _ u: URL) throws { try write(try JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), to: u) }
    private func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? 0 }

    // MARK: läsa in
    private func scan(_ d: URL) -> [String: [String: Any]] {
        var out: [String: [String: Any]] = [:]
        for u in (try? fm.contentsOfDirectory(at: d, includingPropertiesForKeys: nil)) ?? [] {
            let n = u.lastPathComponent
            let hidden = n.hasPrefix(".") && n.hasSuffix(".icloud"), f = hidden ? d.appendingPathComponent(String(n.dropFirst().dropLast(7))) : u
            guard f.pathExtension == "json" else { continue }
            let time = Library.changed(u); var o: [String: Any]?
            if let k = known[f.path], !hidden, k.time == time { o = k.o }
            else if hidden || away(u) { fetch(f); o = known[f.path]?.o }   // ligger bara i molnet än: hämtas vid sidan av, under tiden gäller det vi läste sist
            else if let raw = try? Data(contentsOf: u) { o = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any]; if let o { known[f.path] = (time, o); dirty = true } }
            guard let o, let id = o["id"] as? String, Library.good(id) else { continue }
            // iCloud kan göra en kopia ("<id> 2.json") om två maskiner sparat samtidigt: den senast ändrade gäller
            if let have = out[id], num(have["u"]) >= num(o["u"]) { continue }
            out[id] = o
        }
        return out
    }
    func load() {
        recall(); sounds = scan(dir("sounds")); collections = scan(dir("collections")); kits = scan(dir("kits")); beats = scan(dir("beats")); keep()
    }

    // MARK: filer som bara finns i iCloud. Att läsa en sådan fil väntar på nätet, så det får aldrig ske på bibliotekets kö.
    private var known: [String: (time: Double, o: [String: Any])] = [:], dirty = false, recalled = "", later: [String: Date] = [:]
    private(set) var waitingFor = Set<String>()
    private var tell: DispatchWorkItem?, misses = 0
    private let net: OperationQueue = { let o = OperationQueue(); o.maxConcurrentOperationCount = 8; o.qualityOfService = .userInitiated; return o }()
    private var pretend = false   // självtestet: låtsas att allt ligger i molnet
    private static func changed(_ u: URL) -> Double { var s = stat(); return lstat(u.path, &s) == 0 ? Double(s.st_mtimespec.tv_sec) + Double(s.st_mtimespec.tv_nsec) / 1e9 : 0 }
    private func away(_ u: URL) -> Bool {
        if pretend { return true }
        var s = stat(); if lstat(u.path, &s) == 0, s.st_flags & 0x4000_0000 != 0 { return true }   // SF_DATALESS
        return (try? u.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]))?.ubiquitousItemDownloadingStatus == .notDownloaded
    }
    private func fetch(_ u: URL) {
        if let t = later[u.path], t > Date() { return }
        guard waitingFor.insert(u.path).inserted else { return }
        let home = root, slow = pretend
        net.addOperation {
            if slow { Thread.sleep(forTimeInterval: 0.4) }
            let d = try? self.read(u), o = d.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }, time = Library.changed(u)
            self.q.async {
                guard self.root == home else { return }
                self.waitingFor.remove(u.path)
                if let o { self.known[u.path] = (time, o); self.dirty = true } else { self.misses += 1; self.later[u.path] = Date().addingTimeInterval(14) }   // utan nät: inte om och om igen
                if self.waitingFor.isEmpty {
                    self.tell?.cancel(); self.tell = nil; self.pretend = false
                    if self.misses > 0 { self.misses = 0; self.rescanSoon(15) }   // t.ex. utan nät: försök igen
                    self.load(); DispatchQueue.main.async { self.changed() }
                } else if self.tell == nil {   // visa det som kommit, med jämna mellanrum
                    let w = DispatchWorkItem { self.tell = nil; self.load(); DispatchQueue.main.async { self.changed() } }
                    self.tell = w; self.q.asyncAfter(deadline: .now() + 1.5, execute: w)
                }
            }
        }
    }
    func pretendCloud() { guard testing else { return }; known = [:]; sounds = [:]; collections = [:]; kits = [:]; beats = [:]; pretend = true; load() }
    /// Det vi läste sist, sparat på enheten, så att biblioteket syns direkt nästa gång.
    private var memory: URL { fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(testing ? "library-test.json" : "library.json") }
    private func recall() {
        guard recalled != root.path else { return }
        recalled = root.path; known = [:]; waitingFor = []; misses = 0; later = [:]
        guard !testing, let d = try? Data(contentsOf: memory), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], j["root"] as? String == root.path, let l = j["files"] as? [String: [String: Any]] else { return }
        for (p, x) in l { if let o = x["o"] as? [String: Any] { known[root.path + p] = (num(x["t"]), o) } }
    }
    private func keep() {
        guard dirty, waitingFor.isEmpty else { return }; dirty = false
        var l: [String: Any] = [:]
        for (p, k) in known where p.hasPrefix(root.path) { l[String(p.dropFirst(root.path.count))] = ["t": k.time, "o": k.o] as [String: Any] }
        if let d = try? JSONSerialization.data(withJSONObject: ["root": root.path, "files": l] as [String: Any]) { try? d.write(to: memory, options: .atomic) }
    }

    // MARK: Sync: hämta hem alla ljud från iCloud, så att de spelas direkt och utan nät
    private final class Pull {
        var tried = Set<String>(), total = 0, done = 0, failed = 0, missing = 0, row = 0, left: Int64 = 0, sent = Date.distantPast
        let lock = NSLock(); private var live: [NSFileCoordinator] = [], over = false
        var stopped: Bool { lock.lock(); defer { lock.unlock() }; return over }
        func enter(_ c: NSFileCoordinator) -> Bool { lock.lock(); defer { lock.unlock() }; if over { return false }; live.append(c); return true }
        func leave(_ c: NSFileCoordinator) { lock.lock(); live.removeAll { $0 === c }; lock.unlock() }
        func stop() { lock.lock(); over = true; let l = live; lock.unlock(); l.forEach { $0.cancel() } }
    }
    private enum Place { case here, away, missing }
    private var pull: Pull?
    private let looking = DispatchQueue(label: "se.blonda.sounds.looking", qos: .userInitiated)   // att fråga efter en fil kan också vänta på nätet
    private let lane: OperationQueue = { let o = OperationQueue(); o.maxConcurrentOperationCount = 6; o.qualityOfService = .userInitiated; return o }()
    private let cloudLock = NSLock(); private var cloudy = Set<String>()   // självtestet: ljud som låtsas ligga i molnet
    private func isCloudy(_ u: URL) -> Bool { guard testing else { return false }; cloudLock.lock(); defer { cloudLock.unlock() }; return cloudy.contains(u.path) }
    func pretendAway() { guard testing else { return }; let l = Set(sounds.keys.compactMap { url($0)?.path }); cloudLock.lock(); cloudy = l; cloudLock.unlock() }

    private func place(_ u: URL) -> Place {
        if isCloudy(u) || away(u) { return .away }
        if fm.fileExists(atPath: u.path) { return .here }
        return fm.fileExists(atPath: u.deletingLastPathComponent().appendingPathComponent("." + u.lastPathComponent + ".icloud").path) ? .away : .missing
    }
    /// Hur många ljud som bara finns i iCloud. Anropas på bibliotekets kö, svarar på en annan.
    func far(_ answer: @escaping (Int) -> Void) {
        let l = sounds.keys.compactMap { url($0) }
        looking.async { answer(l.reduce(0) { $0 + (self.place($1) == .away ? 1 : 0) }) }
    }
    func startPull() {
        guard pull == nil else { return }
        later = [:]; load()   // det som är nytt från de andra maskinerna ska också med
        let p = Pull(); pull = p; round(p)
    }
    func stopPull() { if let p = pull { finish(p, "stop") } }
    private func round(_ p: Pull) {
        guard pull === p else { return }
        let l = Set(sounds.keys.compactMap { url($0) }).filter { !p.tried.contains($0.path) }
        looking.async {
            var away: [(URL, Int64)] = [], missing = 0
            for u in l where !p.stopped {
                switch self.place(u) {
                case .here: break
                case .missing: missing += 1
                case .away: var s = stat(); away.append((u, lstat(u.path, &s) == 0 ? Int64(s.st_size) : 0))
                }
            }
            let need = away.reduce(0) { $0 + $1.1 }, home = URL(fileURLWithPath: NSHomeDirectory())
            let free = (try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? 0
            self.q.async {
                guard self.pull === p else { return }
                p.missing = missing
                if away.isEmpty {
                    if self.waitingFor.isEmpty { self.finish(p, "done") } else { self.q.asyncAfter(deadline: .now() + 1) { self.round(p) } }   // listan är inte hel än
                    return
                }
                if free > 0, need > free - 200_000_000 { return self.finish(p, "space", ["need": need, "free": free]) }
                p.total += away.count; p.left += need; self.say(p, true)
                for (u, size) in away.sorted(by: { $0.1 < $1.1 }) { p.tried.insert(u.path); self.lane.addOperation { self.bring(u, size, p) } }   // de korta först: då går flest att spela snabbt
            }
        }
    }
    private func bring(_ u: URL, _ size: Int64, _ p: Pull) {
        var ok = false
        for i in 0..<2 where !ok && !p.stopped {
            if i > 0 { Thread.sleep(forTimeInterval: 1.5) }
            if isCloudy(u) { Thread.sleep(forTimeInterval: 0.15); if !p.stopped { cloudLock.lock(); cloudy.remove(u.path); cloudLock.unlock() } }
            let c = NSFileCoordinator(filePresenter: self); guard p.enter(c) else { return }
            var e: NSError?
            c.coordinate(readingItemAt: u, options: [.withoutChanges], error: &e) { x in autoreleasepool { ok = (try? Data(contentsOf: x)) != nil } }
            p.leave(c)
        }
        q.async {
            guard self.pull === p else { return }
            p.left -= size
            if ok { p.done += 1; p.row = 0 } else { p.failed += 1; p.row += 1 }
            if p.row >= 12 { return self.finish(p, "net") }   // inget kommer fram: troligen inget nät
            if p.done + p.failed >= p.total { self.say(p, true); self.round(p) } else { self.say(p) }
        }
    }
    private func say(_ p: Pull, _ now: Bool = false, _ more: [String: Any] = [:]) {
        guard now || Date().timeIntervalSince(p.sent) > 0.15 else { return }; p.sent = Date()
        let o: [String: Any] = ["on": pull === p, "total": p.total, "done": p.done, "failed": p.failed, "missing": p.missing, "left": p.left].merging(more) { $1 }
        DispatchQueue.main.async { self.pulled(o) }
    }
    private func finish(_ p: Pull, _ why: String, _ more: [String: Any] = [:]) {
        pull = nil; p.stop(); lane.cancelAllOperations(); say(p, true, more.merging(["why": why]) { $1 })
    }

    static func good(_ id: String) -> Bool { !id.isEmpty && id.count < 64 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) } }

    // MARK: ljuden
    func url(_ id: String) -> URL? { (sounds[id]?["file"] as? String).flatMap(inside) }
    private func inside(_ rel: String) -> URL? {
        guard !rel.isEmpty, !rel.split(separator: "/").contains("..") else { return nil }
        return root.appendingPathComponent(rel)
    }
    private func original(_ id: String, in r: URL) -> URL? {
        let d = r.appendingPathComponent("_Library/originals")
        for n in (try? fm.contentsOfDirectory(atPath: d.path)) ?? [] {
            let m = n.hasPrefix(".") && n.hasSuffix(".icloud") ? String(n.dropFirst().dropLast(7)) : n
            if m.hasPrefix(id + ".") { return d.appendingPathComponent(m) }
        }
        return nil
    }
    func originalURL(_ id: String) -> URL? { original(id, in: root) }

    /// Sparar det appen vet om ett ljud, och ljudet självt om `audio` finns. Filen heter och ligger som ljudet heter och är sorterat.
    func store(id: String, meta: [String: Any], want: String, audio: Data?) throws -> String {
        guard Library.good(id), let wanted = inside(want) else { throw CocoaError(.fileWriteInvalidFileName) }
        let now = url(id)
        var target = wanted
        let taken = Set(sounds.filter { $0.key != id }.compactMap { ($0.value["file"] as? String)?.lowercased() })
        let ext = wanted.pathExtension, stem = String(want.dropLast(ext.isEmpty ? 0 : ext.count + 1))
        var rel = want, i = 2
        while taken.contains(rel.lowercased()) || (fm.fileExists(atPath: target.path) && target.standardizedFileURL != now?.standardizedFileURL) {
            rel = "\(stem) \(i)" + (ext.isEmpty ? "" : "." + ext); i += 1
            target = root.appendingPathComponent(rel)
        }
        if let audio {
            try write(audio, to: target)
            if let now, now.standardizedFileURL != target.standardizedFileURL { remove(now) }
        } else if let now, now.standardizedFileURL != target.standardizedFileURL { try move(now, target) }
        else if now == nil { throw CocoaError(.fileNoSuchFile) }
        var m = meta; m["file"] = rel
        try writeJSON(m, dir("sounds").appendingPathComponent(id + ".json"))
        sounds[id] = m
        return rel
    }
    func setOriginal(_ id: String, ext: String, _ d: Data?) throws {
        guard Library.good(id) else { return }
        if let o = originalURL(id) { remove(o) }
        if let d { try write(d, to: dir("originals").appendingPathComponent("\(id).\(ext.isEmpty ? "wav" : ext).orig")) }
    }
    func delete(_ ids: [String]) {
        for id in ids where Library.good(id) {
            if let u = url(id) { remove(u) }
            if let o = originalURL(id) { remove(o) }
            remove(dir("sounds").appendingPathComponent(id + ".json")); sounds[id] = nil
        }
    }
    func setCollections(_ l: [[String: Any]]) throws {
        for c in l { if let id = c["id"] as? String, Library.good(id), !(collections[id].map { NSDictionary(dictionary: $0).isEqual(to: c) } ?? false) { try writeJSON(c, dir("collections").appendingPathComponent(id + ".json")); collections[id] = c } }
    }
    func deleteCollection(_ id: String) { guard Library.good(id) else { return }; remove(dir("collections").appendingPathComponent(id + ".json")); collections[id] = nil }
    func setKit(_ k: [String: Any]) throws {
        guard let id = k["id"] as? String, Library.good(id) else { throw CocoaError(.fileWriteInvalidFileName) }
        try writeJSON(k, dir("kits").appendingPathComponent(id + ".json")); kits[id] = k
    }
    func setBeat(_ b: [String: Any]) throws {
        guard let id = b["id"] as? String, Library.good(id) else { throw CocoaError(.fileWriteInvalidFileName) }
        try writeJSON(b, dir("beats").appendingPathComponent(id + ".json")); beats[id] = b
    }
    func deleteKit(_ id: String) { guard Library.good(id) else { return }; remove(dir("kits").appendingPathComponent(id + ".json")); kits[id] = nil }
    /// Ljud man drar ut med ändringar som inte är sparade: de får ligga kvar, eftersom Live kan spela dem från den plats de drogs från.
    func export(_ d: Data, name: String) throws -> URL {
        let folder = root.appendingPathComponent("_Library/dragged", isDirectory: true), n = (name as NSString).deletingPathExtension, e = (name as NSString).pathExtension
        var u = folder.appendingPathComponent(name), i = 2
        while fm.fileExists(atPath: u.path) { if (try? Data(contentsOf: u)) == d { return u }; u = folder.appendingPathComponent("\(n) \(i).\(e)"); i += 1 }
        try write(d, to: u); return u
    }

    // MARK: ändringar utifrån (iCloud, en annan maskin, Finder)
    var presentedItemURL: URL? { root }
    lazy var presentedItemOperationQueue: OperationQueue = { let o = OperationQueue(); o.maxConcurrentOperationCount = 1; return o }()
    func presentedSubitemDidChange(at url: URL) { if url.path.contains("_Library") { rescanSoon() } }
    func presentedSubitemDidAppear(at url: URL) { if url.path.contains("_Library") { rescanSoon() } }
    func rescanSoon(_ delay: Double = 1.2) {
        q.async {
            self.rescanWork?.cancel()
            let w = DispatchWorkItem { [weak self] in
                guard let self else { return }
                let a = self.sounds, b = self.collections, c = self.kits, d = self.beats; self.load()
                if !NSDictionary(dictionary: a).isEqual(to: self.sounds) || !NSDictionary(dictionary: b).isEqual(to: self.collections) || !NSDictionary(dictionary: c).isEqual(to: self.kits) || !NSDictionary(dictionary: d).isEqual(to: self.beats) { DispatchQueue.main.async { self.changed() } }
            }
            self.rescanWork = w; self.q.asyncAfter(deadline: .now() + delay, execute: w)
        }
    }
}

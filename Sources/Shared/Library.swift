import Foundation

/// Ljudbiblioteket på disken. En vanlig mapp som också andra appar (SEQ.3, Finder, Logic) kan läsa:
///   <mapp>/<Typ>/<namn>.wav            ljuden, sorterade efter typ
///   <mapp>/_Library/sounds/<id>.json   allt appen vet om ett ljud, en fil per ljud (så att två maskiner aldrig skriver i samma fil)
///   <mapp>/_Library/collections/<id>.json
///   <mapp>/_Library/kits/<id>.json     16 pads som pekar på ljudens id
///   <mapp>/_Library/originals/<id>.<ändelse>.orig   första versionen av ett ljud man sparat över (ingen ljudändelse, så att andra appar inte listar den)
/// Ligger mappen i iCloud Drive sköter iCloud synken. All filtrafik går på en egen kö.
final class Library: NSObject, NSFilePresenter {
    static let shared = Library()
    let q = DispatchQueue(label: "se.blonda.sounds.library", qos: .userInitiated)
    private(set) var root: URL
    private(set) var sounds: [String: [String: Any]] = [:]
    private(set) var collections: [String: [String: Any]] = [:]
    private(set) var kits: [String: [String: Any]] = [:]
    var onChange: (() -> Void)?
    private let fm = FileManager.default
    private var scoped = false, rescanWork: DispatchWorkItem?

    // MARK: mappen
    static var defaultRoot: URL {
        #if os(macOS)
        // ~/Music (sandlådan ger tillgång dit): en plats som Logic och Live får läsa utan frågor
        let music = FileManager.default.urls(for: .musicDirectory, in: .userDomainMask)[0].resolvingSymlinksInPath()
        return music.appendingPathComponent("BLONDA SOUNDS", isDirectory: true)
        #else
        return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("BLONDA SOUNDS", isDirectory: true)
        #endif
    }
    private static let key = "library.bookmark"

    override init() {
        root = Library.defaultRoot
        super.init()
        if ProcessInfo.processInfo.arguments.contains("-selftest") {
            root = FileManager.default.temporaryDirectory.appendingPathComponent("selftest library", isDirectory: true)
            try? fm.removeItem(at: root)
        } else if let u = Library.saved() { root = u; scoped = u.startAccessingSecurityScopedResource() }
        prepare()
        NSFileCoordinator.addFilePresenter(self)
    }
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
    private func prepare() { for d in ["sounds", "collections", "kits", "originals"] { try? fm.createDirectory(at: dir(d), withIntermediateDirectories: true) } }

    /// Byter mapp. Finns redan ett bibliotek där läggs ljuden härifrån till; annars följer allt med. Den gamla mappen lämnas orörd.
    func use(folder picked: URL) throws -> Int {
        let ok = picked.startAccessingSecurityScopedResource()
        var target = picked
        let has = fm.fileExists(atPath: picked.appendingPathComponent("_Library").path)
        let content = ((try? fm.contentsOfDirectory(atPath: picked.path)) ?? []).filter { !$0.hasPrefix(".") }
        if !has && !content.isEmpty { target = picked.appendingPathComponent("BLONDA SOUNDS", isDirectory: true) }
        if target.standardizedFileURL == root.standardizedFileURL { if ok { picked.stopAccessingSecurityScopedResource() }; return 0 }
        let oldRoot = root, oldScoped = scoped, old = sounds, oldCols = collections, oldKits = kits
        do {
            try fm.createDirectory(at: target, withIntermediateDirectories: true)
            NSFileCoordinator.removeFilePresenter(self)
            root = target; prepare(); load()
            var n = 0
            for (_, c) in oldCols { if let id = c["id"] as? String, collections[id] == nil { try writeJSON(c, dir("collections").appendingPathComponent(id + ".json")); collections[id] = c } }
            for (id, k) in oldKits { if let have = kits[id], num(have["u"]) >= num(k["u"]) { continue }; try setKit(k) }
            for (id, m) in old {
                if let have = sounds[id], num(have["u"]) >= num(m["u"]) { continue }
                guard let rel = m["file"] as? String else { continue }
                let data = try read(oldRoot.appendingPathComponent(rel))
                _ = try store(id: id, meta: m, want: rel, audio: data)
                if let o = original(id, in: oldRoot) { try write(try read(o), to: dir("originals").appendingPathComponent(o.lastPathComponent)) }
                n += 1
            }
            // bokmärket görs för mappen man valde (det är den man gett tillgång till); en undermapp får ett eget
            Library.remember(target)
            scoped = ok
            if oldScoped { oldRoot.stopAccessingSecurityScopedResource() }
            NSFileCoordinator.addFilePresenter(self)
            return n
        } catch {
            root = oldRoot; sounds = old; collections = oldCols; kits = oldKits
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
            if n.hasPrefix("."), n.hasSuffix(".icloud") {   // ligger bara i molnet än: be om den, den kommer med nästa läsning
                try? fm.startDownloadingUbiquitousItem(at: d.appendingPathComponent(String(n.dropFirst().dropLast(7)))); continue
            }
            guard n.hasSuffix(".json"), let raw = try? Data(contentsOf: u), let o = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any], let id = o["id"] as? String, Library.good(id) else { continue }
            // iCloud kan göra en kopia ("<id> 2.json") om två maskiner sparat samtidigt: den senast ändrade gäller
            if let have = out[id], num(have["u"]) >= num(o["u"]) { continue }
            out[id] = o
        }
        return out
    }
    func load() { sounds = scan(dir("sounds")); collections = scan(dir("collections")); kits = scan(dir("kits")) }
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
                let a = self.sounds, b = self.collections, c = self.kits; self.load()
                if !NSDictionary(dictionary: a).isEqual(to: self.sounds) || !NSDictionary(dictionary: b).isEqual(to: self.collections) || !NSDictionary(dictionary: c).isEqual(to: self.kits) { DispatchQueue.main.async { self.onChange?() } }
            }
            self.rescanWork = w; self.q.asyncAfter(deadline: .now() + delay, execute: w)
        }
    }
}

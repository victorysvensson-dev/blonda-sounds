import Foundation
import WebKit
import UniformTypeIdentifiers

/// Det som skiljer Mac och iPad/iPhone åt, bakom samma sida.
protocol Platform: AnyObject {
    var name: String { get }
    func save(_ file: URL, done: @escaping (Bool) -> Void)          // spara som / dela
    func pickLibrary(done: @escaping (URL?) -> Void)                // välj mapp för biblioteket
    func startDrag(_ file: URL?, title: String)                     // Mac: börja dra nu. iPad: det som dras vid nästa långtryck
    func reveal(_ folder: URL)
    func awake(_ on: Bool)                                          // håll igång medan ljuden hämtas
}

/// Sidan (Web/) i en webbvy, serverad från appen som sounds://app/, och bryggan mellan sidan och disken.
final class Host: NSObject, WKURLSchemeHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    static let scheme = "sounds"
    weak var platform: Platform?
    weak var web: WKWebView?
    let lib = Library.shared, recorder = Recorder()
    let selfTest = ProcessInfo.processInfo.arguments.contains("-selftest")
    var onReport: ((String) -> Void)?
    /// Pluggens egna kommandon (ljudet och projektet): kommando, innehåll, hämta uppskickad data, svar. Svarar true om det var ett av dem.
    var extra: ((String, [String: Any], (String) -> Data?, @escaping (Any?, String?) -> Void) -> Bool)?
    private var uploads: [String: Data] = [:]
    private let pages = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true).standardizedFileURL
    private var live = Set<ObjectIdentifier>()
    private let reading = DispatchQueue(label: "se.blonda.sounds.reading", qos: .userInitiated, attributes: .concurrent)
    private let temp = FileManager.default.temporaryDirectory.appendingPathComponent("out", isDirectory: true)

    func configuration() -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(self, forURLScheme: Host.scheme)
        c.mediaTypesRequiringUserActionForPlayback = []
        #if os(iOS)
        c.allowsInlineMediaPlayback = true
        #endif
        #if PLUGIN
        c.userContentController.addUserScript(WKUserScript(source: "window.__plugin=true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "sounds")
        return c
    }
    func start(_ w: WKWebView) {
        web = w; w.navigationDelegate = self; w.isInspectable = true
        try? FileManager.default.removeItem(at: temp)
        lib.watch(self, change: { [weak self] in self?.js("window.soundsChanged&&soundsChanged()") }, pull: { [weak self] o in
            guard let self, let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) else { return }
            self.platform?.awake(o["on"] as? Bool ?? false); self.js("window.soundsPull&&soundsPull(\(s))")
        })
        lib.q.async { self.lib.open() }   // sidan väntar aldrig på biblioteket: det kan ligga i iCloud och behöva hämtas
        w.load(URLRequest(url: URL(string: "sounds://app/index.html")!))
    }
    func js(_ s: String) { web?.evaluateJavaScript(s, completionHandler: nil) }

    // bara appens egen sida; länkar och släppta filer får aldrig ta över fönstret
    func webView(_ webView: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let s = a.request.url?.scheme; decisionHandler(s == Host.scheme || s == "about" ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // MARK: filer till sidan
    func webView(_ webView: WKWebView, start t: any WKURLSchemeTask) {
        guard let url = t.request.url else { return t.didFailWithError(URLError(.badURL)) }
        let path = url.path, id = ObjectIdentifier(t); live.insert(id)
        let answer: (Data?, String) -> Void = { d, ext in
            guard self.live.remove(id) != nil else { return }
            let type = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "woff2": "font/woff2", "json": "application/json"][ext] ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
            t.didReceive(HTTPURLResponse(url: url, statusCode: d == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": d == nil ? "text/plain" : type, "Content-Length": String(d?.count ?? 0), "Cache-Control": "no-store"])!)
            t.didReceive(d ?? Data()); t.didFinish()
        }
        if path.hasPrefix("/__lib/") || path.hasPrefix("/__orig/") {
            let sid = url.lastPathComponent, orig = path.hasPrefix("/__orig/")
            lib.q.async {
                let u = orig ? self.lib.originalURL(sid) : self.lib.url(sid)
                self.reading.async {   // kan vänta på iCloud: får inte stoppa resten av biblioteket
                    let d = u.flatMap { try? self.lib.read($0) }, ext = (orig ? u?.deletingPathExtension().pathExtension : u?.pathExtension) ?? "wav"
                    DispatchQueue.main.async { answer(d, ext.lowercased()) }
                }
            }
            return
        }
        if path.hasPrefix("/__rec/") { let u = recorder.url; lib.q.async { let d = try? Data(contentsOf: u); DispatchQueue.main.async { answer(d, "wav") } }; return }
        let f = pages.appendingPathComponent(path == "/" ? "index.html" : String(path.dropFirst())).standardizedFileURL
        answer(f.path.hasPrefix(pages.path + "/") ? try? Data(contentsOf: f) : nil, f.pathExtension.lowercased())
    }
    func webView(_ webView: WKWebView, stop t: any WKURLSchemeTask) { live.remove(ObjectIdentifier(t)) }

    // MARK: bryggan. Sidan skickar {c: kommando, …} och får ett svar (eller ett fel) tillbaka.
    func userContentController(_ u: WKUserContentController, didReceive msg: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard msg.frameInfo.isMainFrame, let m = msg.body as? [String: Any], let c = m["c"] as? String else { return replyHandler(nil, "bad message") }
        let str = { (k: String) in m[k] as? String ?? "" }
        /// på bibliotekets kö, med svar på huvudtråden
        func work(_ f: @escaping () throws -> Any?) {
            lib.q.async { let r = Result { try f() }; DispatchQueue.main.async { if ["put", "del", "cols", "coldel", "kit", "kitdel", "beat", "folder"].contains(c) { self.lib.changed(except: self) }; switch r { case .success(let v): replyHandler(v ?? NSNull(), nil); case .failure(let e): replyHandler(nil, e.localizedDescription) } } }
        }
        func take(_ k: String = "t") throws -> Data? { guard let t = m[k] as? String else { return nil }; guard let d = DispatchQueue.main.sync(execute: { self.uploads.removeValue(forKey: t) }) else { throw CocoaError(.fileReadUnknown) }; return d }
        if let extra, extra(c, m, { self.uploads.removeValue(forKey: $0) }, replyHandler) { return }
        switch c {
        case "info":
            let i = Bundle.main.infoDictionary ?? [:]
            let name = platform?.name ?? ""
            if m["quick"] as? Bool == true { return replyHandler(["platform": name, "version": i["CFBundleShortVersionString"] ?? "", "selftest": selfTest], nil) }
            work { ["platform": name, "version": i["CFBundleShortVersionString"] ?? "", "build": i["CFBundleVersion"] ?? "", "folder": self.folderText(name), "icloud": self.lib.inCloud, "standard": self.lib.isDefault, "lost": self.lib.lost, "plugin": Library.isPlugin, "selftest": self.selfTest] as [String: Any] }
        case "pretend": work { self.lib.pretendCloud(); return nil }
        #if !PLUGIN
        case "autest": guard selfTest else { return replyHandler(nil, "only in the test") }; PlugTest.run { replyHandler($0, nil) }
        #endif
        case "pretendaway": work { self.lib.pretendAway(); return nil }
        case "far": lib.q.async { self.lib.far { n in DispatchQueue.main.async { replyHandler(n, nil) } } }
        case "pull": work { if m["on"] as? Bool == true { self.lib.startPull() } else { self.lib.stopPull() }; return nil }
        case "index":
            work { let j = { (l: [[String: Any]]) in String(data: try JSONSerialization.data(withJSONObject: l), encoding: .utf8)! }; return ["waiting": self.lib.waitingFor.count, "sounds": try j(Array(self.lib.sounds.values)), "kits": try j(Array(self.lib.kits.values)), "beats": try j(Array(self.lib.beats.values)), "cols": try j(self.lib.collections.values.sorted { ($0["name"] as? String ?? "") < ($1["name"] as? String ?? "") })] }
        case "chunk":   // en bit av en fil som är på väg in: base64
            guard let d = Data(base64Encoded: str("d")) else { return replyHandler(nil, "bad data") }
            uploads[str("t"), default: Data()].append(d); replyHandler(nil, nil)
        case "put":
            guard let meta = (try? JSONSerialization.jsonObject(with: Data(str("json").utf8))) as? [String: Any] else { return replyHandler(nil, "bad json") }
            work { try self.lib.store(id: str("id"), meta: meta, want: str("want"), audio: try take()) }
        case "orig": work { try self.lib.setOriginal(str("id"), ext: str("ext"), try take()); return nil }
        case "del": work { self.lib.delete(m["ids"] as? [String] ?? []); return nil }
        case "cols": work { try self.lib.setCollections((try JSONSerialization.jsonObject(with: Data(str("json").utf8))) as? [[String: Any]] ?? []); return nil }
        case "kit": work { try self.lib.setKit((try JSONSerialization.jsonObject(with: Data(str("json").utf8))) as? [String: Any] ?? [:]); return nil }
        case "beat": work { try self.lib.setBeat((try JSONSerialization.jsonObject(with: Data(str("json").utf8))) as? [String: Any] ?? [:]); return nil }
        case "coldel": work { self.lib.deleteCollection(str("id")); return nil }
        case "kitdel": work { self.lib.deleteKit(str("id")); return nil }
        case "rec":
            guard m["on"] as? Bool == true else { recorder.stop(); return replyHandler(nil, nil) }
            recorder.start(first: m["first"] as? Int ?? 0, level: { [weak self] v in self?.js("window.soundsRec&&soundsRec(\(v.isFinite ? v : 0))") }) { r in
                switch r { case .success(let v): replyHandler(v, nil); case .failure(let e): replyHandler(nil, e.localizedDescription) }
            }
        case "save":
            guard let d = uploads.removeValue(forKey: str("t")) else { return replyHandler(nil, "no data") }
            do { let f = try out(d, str("name")); platform?.save(f) { replyHandler($0, nil) } } catch { replyHandler(nil, error.localizedDescription) }
        case "drag":
            let title = str("name")
            if m["t"] != nil { work { let d = try take() ?? Data(), f = try self.lib.export(d, name: Host.clean(title)); DispatchQueue.main.async { self.platform?.startDrag(f, title: title) }; return nil } }
            else { work { let f = self.lib.url(str("id")); DispatchQueue.main.async { self.platform?.startDrag(f, title: title) }; return nil } }
        case "folder":
            platform?.pickLibrary { u in
                guard let u else { return replyHandler(["ok": false], nil) }
                work { ["ok": true, "moved": try self.lib.use(folder: u)] }
            }
        case "reveal": platform?.reveal(lib.root); replyHandler(nil, nil)
        case "log": if selfTest { print("LOGG " + str("s")); fflush(stdout) }; replyHandler(nil, nil)
        case "report": onReport?(str("json")); replyHandler(nil, nil)
        default: replyHandler(nil, "unknown \(c)")
        }
    }
    static func clean(_ s: String) -> String { let t = s.components(separatedBy: CharacterSet(charactersIn: "/\\:\0")).joined(separator: " "); return t.hasPrefix(".") ? "_" + t : t }
    private func out(_ d: Data, _ name: String) throws -> URL {
        let dir = temp.appendingPathComponent(UUID().uuidString); try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = dir.appendingPathComponent(Host.clean(name)); try d.write(to: f); return f
    }
    private func folderText(_ name: String) -> String {
        let p = lib.root.path
        if let r = p.range(of: "/com~apple~CloudDocs/") { return "iCloud Drive/" + p[r.upperBound...] }
        #if os(macOS)
        if let r = p.range(of: "/Music/") { return "Music/" + p[r.upperBound...] }
        return p
        #else
        return lib.isDefault ? "Files, On My \(name == "ipad" ? "iPad" : "iPhone"), BLONDA SOUNDS" : lib.root.lastPathComponent
        #endif
    }
}

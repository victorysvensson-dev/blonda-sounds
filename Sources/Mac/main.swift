import AppKit
import WebKit

/// Webbvyn, som också minns musens senaste händelse: den behövs för att börja en riktig Mac-dragning med en fil.
final class PageView: WKWebView {
    var last: NSEvent?
    override func mouseDown(with e: NSEvent) { last = e; super.mouseDown(with: e) }
    override func mouseDragged(with e: NSEvent) { last = e; super.mouseDragged(with: e) }
    override func mouseUp(with e: NSEvent) { last = nil; super.mouseUp(with: e) }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, NSDraggingSource, Platform {
    let name = "mac", host = Host()
    var window: NSWindow!, web: PageView!

    func applicationDidFinishLaunching(_ n: Notification) {
        menu()
        host.platform = self
        web = PageView(frame: .zero, configuration: host.configuration()); web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "BLONDA SOUNDS"; window.minSize = NSSize(width: 720, height: 560); window.contentView = web; window.delegate = self
        window.titlebarAppearsTransparent = true; window.titleVisibility = .hidden; window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 18/255, green: 18/255, blue: 18/255, alpha: 1) : NSColor(srgbRed: 216/255, green: 216/255, blue: 211/255, alpha: 1) }
        window.center(); window.setFrameAutosaveName("main"); window.makeKeyAndOrderFront(nil); window.makeFirstResponder(web)
        NSApp.activate(ignoringOtherApps: true)
        host.onReport = { s in print("SELFTEST-BEGIN\n\(s)\nSELFTEST-END"); fflush(stdout) }
        host.start(web)
    }
    func applicationDidBecomeActive(_ n: Notification) { host.lib.rescanSoon(0.2) }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }

    private func menu() {
        let bar = NSMenu()
        func add(_ t: String, _ items: [NSMenuItem]) { let i = NSMenuItem(), m = NSMenu(title: t); items.forEach(m.addItem); i.submenu = m; bar.addItem(i) }
        func it(_ t: String, _ a: Selector, _ k: String, _ mod: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mod; return i }
        add("BLONDA SOUNDS", [it("About BLONDA SOUNDS", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(), it("Hide BLONDA SOUNDS", #selector(NSApplication.hide(_:)), "h"), .separator(), it("Quit BLONDA SOUNDS", #selector(NSApplication.terminate(_:)), "q")])
        add("Edit", [it("Cut", #selector(NSText.cut(_:)), "x"), it("Copy", #selector(NSText.copy(_:)), "c"), it("Paste", #selector(NSText.paste(_:)), "v"), it("Select All", #selector(NSText.selectAll(_:)), "a")])
        let w = [it("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), it("Close", #selector(NSWindow.performClose(_:)), "w"), it("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])]
        add("Window", w); NSApp.mainMenu = bar
    }

    // filväljaren bakom Add och mappknappen
    func webView(_ v: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = p.allowsDirectories; o.canChooseFiles = !p.allowsDirectories
        o.beginSheetModal(for: window) { done($0 == .OK ? o.urls : nil) }
    }
    func save(_ file: URL, done: @escaping (Bool) -> Void) {
        let p = NSSavePanel(); p.nameFieldStringValue = file.lastPathComponent
        p.beginSheetModal(for: window) { r in
            guard r == .OK, let to = p.url else { return done(false) }
            do { if FileManager.default.fileExists(atPath: to.path) { try FileManager.default.removeItem(at: to) }; try FileManager.default.copyItem(at: file, to: to); done(true) } catch { done(false) }
        }
    }
    func pickLibrary(done: @escaping (URL?) -> Void) {
        let o = NSOpenPanel(); o.canChooseDirectories = true; o.canChooseFiles = false; o.canCreateDirectories = true
        o.message = "Choose the folder for your library. Pick the same folder in iCloud Drive on every machine to keep them in sync."; o.prompt = "Use this folder"
        o.beginSheetModal(for: window) { done($0 == .OK ? o.url : nil) }
    }
    func reveal(_ folder: URL) { NSWorkspace.shared.activateFileViewerSelecting([folder]) }

    private var busy: NSObjectProtocol?
    func awake(_ on: Bool) {   // datorn somnar inte och appen saktas inte ner medan ljuden hämtas
        if on, busy == nil { busy = ProcessInfo.processInfo.beginActivity(options: [.userInitiated], reason: "Downloading sounds") } else if !on, let b = busy { ProcessInfo.processInfo.endActivity(b); busy = nil }
    }

    // MARK: dra ut: filen själv, så att Finder, Logic och Live tar emot den som vilken ljudfil som helst
    func startDrag(_ file: URL?, title: String) {
        guard let e = web.last, let file else { host.js("window.soundsDragEnd&&soundsDragEnd()"); return }
        let item = NSDraggingItem(pasteboardWriter: file as NSURL), img = chip(title), p = web.convert(e.locationInWindow, from: nil)
        item.setDraggingFrame(NSRect(x: p.x - 14, y: p.y - img.size.height / 2, width: img.size.width, height: img.size.height), contents: img)
        web.beginDraggingSession(with: [item], event: e, source: self).animatesToStartingPositionsOnCancelOrFail = true
    }
    private func chip(_ t: String) -> NSImage {
        let a: [NSAttributedString.Key: Any] = [.font: NSFont.monospacedSystemFont(ofSize: 12, weight: .regular), .foregroundColor: NSColor.black], s = NSAttributedString(string: String(t.prefix(48)), attributes: a), z = s.size()
        return NSImage(size: NSSize(width: ceil(z.width) + 28, height: 32), flipped: false) { r in NSColor(srgbRed: 1, green: 212/255, blue: 0, alpha: 1).setFill(); NSBezierPath(roundedRect: r, xRadius: 16, yRadius: 16).fill(); s.draw(at: NSPoint(x: 14, y: (32 - z.height) / 2)); return true }
    }
    func draggingSession(_ s: NSDraggingSession, sourceOperationMaskFor c: NSDraggingContext) -> NSDragOperation { .copy }
    func draggingSession(_ s: NSDraggingSession, endedAt p: NSPoint, operation: NSDragOperation) { web.last = nil; host.js("window.soundsDragEnd&&soundsDragEnd()") }
}

let app = NSApplication.shared, delegate = AppDelegate()
app.setActivationPolicy(.regular); app.delegate = delegate; app.run()

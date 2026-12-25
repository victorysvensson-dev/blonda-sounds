import AppKit
import WebKit

/// Webbvyn, som också minns musens senaste händelse: den behövs för att börja en riktig Mac-dragning med en fil.
final class PageView: WKWebView {
    var last: NSEvent?
    override func mouseDown(with e: NSEvent) { last = e; super.mouseDown(with: e) }
    override func mouseDragged(with e: NSEvent) { last = e; super.mouseDragged(with: e) }
    override func mouseUp(with e: NSEvent) { last = nil; super.mouseUp(with: e) }
}

/// Sidan på Mac, med allt som är datorns: filväljare, spara som och riktiga dragningar. Används av både appen och pluggen.
final class MacPage: NSViewController, WKUIDelegate, NSDraggingSource, Platform {
    let name = "mac", host = Host()
    private(set) var web: PageView!
    override func loadView() {
        host.platform = self
        web = PageView(frame: NSRect(x: 0, y: 0, width: 1080, height: 700), configuration: host.configuration()); web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground"); view = web
        host.start(web)
    }
    private func show(_ p: NSSavePanel, _ done: @escaping (NSApplication.ModalResponse) -> Void) {   // pluggens fönster ägs av värden och kan inte bära ett blad
        if !Library.isPlugin, let w = view.window { p.beginSheetModal(for: w, completionHandler: done) } else { p.begin(completionHandler: done) }
    }

    // filväljaren bakom Add och mappknappen
    func webView(_ v: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = p.allowsDirectories; o.canChooseFiles = !p.allowsDirectories
        show(o) { done($0 == .OK ? o.urls : nil) }
    }
    func save(_ file: URL, done: @escaping (Bool) -> Void) {
        let p = NSSavePanel(); p.nameFieldStringValue = file.lastPathComponent
        show(p) { r in
            guard r == .OK, let to = p.url else { return done(false) }
            do { if FileManager.default.fileExists(atPath: to.path) { try FileManager.default.removeItem(at: to) }; try FileManager.default.copyItem(at: file, to: to); done(true) } catch { done(false) }
        }
    }
    func pickLibrary(done: @escaping (URL?) -> Void) {
        let o = NSOpenPanel(); o.canChooseDirectories = true; o.canChooseFiles = false; o.canCreateDirectories = true
        o.message = "Choose the folder for your library. Pick the same folder in iCloud Drive on every machine to keep them in sync."; o.prompt = "Use this folder"
        show(o) { done($0 == .OK ? o.url : nil) }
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

import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    var window: NSWindow!
    let page = MacPage()

    func applicationDidFinishLaunching(_ n: Notification) {
        menu()
        page.host.onReport = { s in print("SELFTEST-BEGIN\n\(s)\nSELFTEST-END"); fflush(stdout) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "BLONDA SOUNDS"; window.minSize = NSSize(width: 720, height: 560); window.contentViewController = page; window.setContentSize(NSSize(width: 1280, height: 820)); window.delegate = self
        window.titlebarAppearsTransparent = true; window.titleVisibility = .hidden; window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 18/255, green: 18/255, blue: 18/255, alpha: 1) : NSColor(srgbRed: 216/255, green: 216/255, blue: 211/255, alpha: 1) }
        window.center(); window.setFrameAutosaveName("main"); window.makeKeyAndOrderFront(nil); window.makeFirstResponder(page.web)
        NSApp.activate(ignoringOtherApps: true)
        midi.start { [weak self] st, a, b in self?.page.host.js("window.soundsMidi&&soundsMidi(\(st),\(a),\(b))") }
    }
    private let midi = MidiIn()
    func applicationDidBecomeActive(_ n: Notification) { Library.shared.rescanSoon(0.2) }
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
}

let app = NSApplication.shared, delegate = AppDelegate()
app.setActivationPolicy(.regular); app.delegate = delegate; app.run()

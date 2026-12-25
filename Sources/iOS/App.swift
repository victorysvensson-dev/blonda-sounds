import UIKit
import WebKit
import AVFoundation
import UniformTypeIdentifiers

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        try? AVAudioSession.sharedInstance().setCategory(.playback)   // hörs även med ljudlös-knappen på
        return true
    }
    func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: s.role); c.delegateClass = SceneDelegate.self; return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ s: UIScene, willConnectTo x: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = s as? UIWindowScene else { return }
        window = UIWindow(windowScene: ws); window?.rootViewController = PageController(); window?.makeKeyAndVisible()
    }
    func sceneDidBecomeActive(_ s: UIScene) { Library.shared.rescanSoon(0.2) }
}

final class PageController: UIViewController, Platform, UIDocumentPickerDelegate, UIDragInteractionDelegate {
    let host = Host()
    private var web: WKWebView!, picked: ((URL?) -> Void)?, ready: (url: URL, title: String)?
    var name: String { UIDevice.current.userInterfaceIdiom == .pad ? "ipad" : "iphone" }

    override func loadView() {
        host.platform = self
        web = WKWebView(frame: .zero, configuration: host.configuration())
        let bg = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 18/255, green: 18/255, blue: 18/255, alpha: 1) : UIColor(red: 216/255, green: 216/255, blue: 211/255, alpha: 1) }
        web.isOpaque = false; web.backgroundColor = bg; web.scrollView.backgroundColor = bg
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false; web.scrollView.isScrollEnabled = false
        web.allowsLinkPreview = false
        let d = UIDragInteraction(delegate: self); d.isEnabled = true   // avstängt som standard på iPhone
        web.addInteraction(d)
        view = web
        host.onReport = { s in
            try? s.write(to: FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("selftest.json"), atomically: true, encoding: .utf8)
        }
    }
    override func viewDidLoad() { super.viewDidLoad(); host.start(web) }

    func save(_ file: URL, done: @escaping (Bool) -> Void) {
        let s = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        s.completionWithItemsHandler = { _, ok, _, _ in done(ok) }
        s.popoverPresentationController?.sourceView = view
        s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        s.popoverPresentationController?.permittedArrowDirections = []
        present(s, animated: true)
    }
    func pickLibrary(done: @escaping (URL?) -> Void) {
        picked?(nil); picked = done
        let p = UIDocumentPickerViewController(forOpeningContentTypes: [.folder]); p.delegate = self; present(p, animated: true)
    }
    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt u: [URL]) { picked?(u.first); picked = nil }
    func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { picked?(nil); picked = nil }
    func reveal(_ folder: URL) {   // öppnar mappen i Filer
        var c = URLComponents(url: folder, resolvingAgainstBaseURL: false); c?.scheme = "shareddocuments"
        if let u = c?.url { UIApplication.shared.open(u) }
    }

    private var task = UIBackgroundTaskIdentifier.invalid
    func awake(_ on: Bool) {   // skärmen släcks inte medan ljuden hämtas, och lämnar man appen får den en stund till
        UIApplication.shared.isIdleTimerDisabled = on
        if on, task == .invalid { task = UIApplication.shared.beginBackgroundTask { [weak self] in self?.rest() } } else if !on { rest() }
    }
    private func rest() { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }

    // MARK: dra ut: sidan säger vilket ljud fingret ligger på, och långtrycket lyfter just den filen
    func startDrag(_ file: URL?, title: String) { ready = file.map { ($0, title) } }
    func dragInteraction(_ i: UIDragInteraction, itemsForBeginning s: any UIDragSession) -> [UIDragItem] {
        guard let r = ready else { return [] }
        let p = NSItemProvider(), type = UTType(filenameExtension: r.url.pathExtension) ?? .audio
        p.suggestedName = r.url.deletingPathExtension().lastPathComponent
        p.registerFileRepresentation(forTypeIdentifier: type.identifier, fileOptions: [], visibility: .all) { done in
            Library.shared.q.async {
                do {   // en kopia, så att mottagaren aldrig kan ändra biblioteket
                    let d = FileManager.default.temporaryDirectory.appendingPathComponent("drag/" + UUID().uuidString); try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
                    let f = d.appendingPathComponent(r.url.lastPathComponent); try Library.shared.read(r.url).write(to: f); done(f, false, nil)
                } catch { done(nil, false, error) }
            }
            return nil
        }
        let it = UIDragItem(itemProvider: p); it.localObject = r.title; return [it]
    }
    func dragInteraction(_ i: UIDragInteraction, previewForLifting item: UIDragItem, session: any UIDragSession) -> UITargetedDragPreview? {
        let l = UILabel(); l.text = "  " + (item.localObject as? String ?? "") + "  "; l.font = .monospacedSystemFont(ofSize: 14, weight: .regular); l.textColor = .black
        l.backgroundColor = UIColor(red: 1, green: 212/255, blue: 0, alpha: 1); l.sizeToFit(); l.frame.size = CGSize(width: min(320, l.frame.width + 12), height: 38); l.textAlignment = .center; l.layer.cornerRadius = 19; l.clipsToBounds = true
        let g = UIDragPreviewParameters(); g.backgroundColor = .clear; g.visiblePath = UIBezierPath(roundedRect: l.bounds, cornerRadius: 19)
        return UITargetedDragPreview(view: l, parameters: g, target: UIDragPreviewTarget(container: web, center: session.location(in: web)))
    }
    func dragInteraction(_ i: UIDragInteraction, sessionWillBegin s: any UIDragSession) { host.js("window.soundsDragBegan&&soundsDragBegan()") }
    func dragInteraction(_ i: UIDragInteraction, session s: any UIDragSession, didEndWith o: UIDropOperation) { ready = nil; host.js("window.soundsDragEnd&&soundsDragEnd()") }
    func dragInteraction(_ i: UIDragInteraction, sessionAllowsMoveOperation s: any UIDragSession) -> Bool { false }
}

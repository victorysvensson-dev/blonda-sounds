import CoreAudioKit
import WebKit

/// Pluggens fönster: samma sida som i appen, med ljudet och tillståndet i PlugUnit.
final class PlugView: AUViewController, AUAudioUnitFactory {
    private var unit: PlugUnit?
    #if os(macOS)
    private let page = MacPage()
    #else
    private let page = PageController()
    #endif

    func createAudioUnit(with d: AudioComponentDescription) throws -> AUAudioUnit {
        let u = try PlugUnit(componentDescription: d, options: [])
        DispatchQueue.main.async { self.unit = u; self.connect() }
        return u
    }
    private func connect() {   // fönstret och ljudenheten kan komma i vilken ordning som helst
        guard isViewLoaded, let u = unit else { return }
        let h = page.host
        h.extra = { [weak u] c, m, take, reply in u?.command(c, m, take, reply) ?? false }
        u.tell = { [weak h] f, x in
            guard let d = try? JSONSerialization.data(withJSONObject: [x]), let s = String(data: d, encoding: .utf8) else { return }
            h?.js("window.\(f)&&\(f)(...\(s))")
        }
        h.js("window.soundsReady&&soundsReady()")
    }
    override func loadView() {
        #if os(macOS)
        let v = NSView(frame: NSRect(x: 0, y: 0, width: 1080, height: 700))
        #else
        let v = UIView(frame: CGRect(x: 0, y: 0, width: 1024, height: 700))
        #endif
        view = v; preferredContentSize = CGSize(width: 1080, height: 700)
    }
    override func viewDidLoad() {
        super.viewDidLoad(); addChild(page); guard let p = page.view as Optional else { return }; p.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(p)
        NSLayoutConstraint.activate([p.leadingAnchor.constraint(equalTo: view.leadingAnchor), p.trailingAnchor.constraint(equalTo: view.trailingAnchor), p.topAnchor.constraint(equalTo: view.topAnchor), p.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        #if os(iOS)
        page.didMove(toParent: self)
        #endif
        connect()
    }
}

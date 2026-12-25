import UIKit
import AVFoundation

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
    private let page = PageController(), midi = MidiIn()
    var window: UIWindow?
    func scene(_ s: UIScene, willConnectTo x: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = s as? UIWindowScene else { return }
        window = UIWindow(windowScene: ws); window?.rootViewController = page; window?.makeKeyAndVisible()
        midi.start { [weak self] st, a, b in self?.page.host.js("window.soundsMidi&&soundsMidi(\(st),\(a),\(b))") }
    }
    func sceneDidBecomeActive(_ s: UIScene) { Library.shared.rescanSoon(0.2) }
}

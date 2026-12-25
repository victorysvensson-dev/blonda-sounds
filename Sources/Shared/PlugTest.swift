#if !PLUGIN
import AVFoundation
import CoreAudioKit

/// Självtestet: öppnar pluggen på samma sätt som Logic gör, i en egen process, spelar en ton med MIDI och öppnar dess fönster.
enum PlugTest {
    static let kind = AudioComponentDescription(componentType: kAudioUnitType_MusicDevice, componentSubType: 0x536e6473, componentManufacturer: 0x426c6e64, componentFlags: 0, componentFlagsMask: 0)   // Snds, Blnd
    private static var kept: [Any] = []
    static func run(_ done: @escaping ([String: Any]) -> Void) {
        var out: [String: Any] = ["found": AVAudioUnitComponentManager.shared().components(matching: kind).map { $0.name + " " + $0.versionString }]
        func fail(_ s: String) { out["error"] = s; DispatchQueue.main.async { done(out) } }
        AVAudioUnit.instantiate(with: kind, options: .loadOutOfProcess) { unit, e in
            guard let unit else { return fail("open: " + (e?.localizedDescription ?? "?")) }
            DispatchQueue.main.async {
                do {
                    let eng = AVAudioEngine(), f = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!, au = unit.auAudioUnit; kept = [eng, unit]
                    eng.attach(unit); eng.connect(unit, to: eng.mainMixerNode, format: f)
                    try eng.enableManualRenderingMode(.offline, format: f, maximumFrameCount: 512); try eng.start()
                    var s = au.fullState ?? [:]; s["blonda"] = "{\"mode\":\"keys\",\"key\":{\"s\":\"_tone\",\"root\":60,\"mode\":\"hold\"}}"; au.fullState = s
                    out["kept"] = (au.fullState?["blonda"] as? String)?.contains("_tone") ?? false
                    out["params"] = au.parameterTree?.allParameters.map { $0.displayName } ?? []
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                        let b = AVAudioPCMBuffer(pcmFormat: eng.manualRenderingFormat, frameCapacity: 512)!
                        func level(_ blocks: Int) -> (Double, Double) {
                            var x: [Float] = []; for _ in 0..<blocks { if (try? eng.renderOffline(512, to: b)) == .success { x += UnsafeBufferPointer(start: b.floatChannelData![0], count: Int(b.frameLength)) } }
                            x = Array(x.suffix(x.count / 2)); let r = (x.reduce(0) { $0 + Double($1 * $1) } / Double(max(1, x.count))).squareRoot()
                            var c = 0; for i in 1..<max(2, x.count) where i < x.count && x[i - 1] < 0 && x[i] >= 0 { c += 1 }
                            return (r, Double(c) * 44100 / Double(max(1, x.count)))
                        }
                        out["quiet"] = level(8).0
                        au.scheduleMIDIEventBlock?(AUEventSampleTimeImmediate, 0, 3, [0x90, 72, 127]); let on = level(40); out["level"] = on.0; out["hz"] = on.1
                        au.scheduleMIDIEventBlock?(AUEventSampleTimeImmediate, 0, 3, [0x80, 72, 0]); out["after"] = level(40).0
                        au.requestViewController { v in DispatchQueue.main.async {
                            guard let v else { return fail("no window") }
                            kept.append(v); _ = v.view; out["window"] = "\(v.view.bounds.size)"; var n = 0
                            func wait() { n += 1; let p = au.fullState?["blondaPage"] as? String ?? ""; if p.isEmpty && n < 40 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: wait) } else { out["page"] = p; eng.stop(); done(out) } }
                            wait()
                        } }
                    }
                } catch { fail("play: " + error.localizedDescription) }
            }
        }
    }
}
#endif

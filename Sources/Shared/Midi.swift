#if !PLUGIN
import CoreMIDI
import Foundation

/// Alla MIDI-klaviaturer och pads som är anslutna till enheten, i appen. (I pluggen kommer MIDI från Logic i stället.)
final class MidiIn {
    private var client = MIDIClientRef(), port = MIDIPortRef(), linked = Set<MIDIEndpointRef>()
    func start(_ got: @escaping (UInt8, UInt8, UInt8) -> Void) {
        MIDIClientCreateWithBlock("BLONDA SOUNDS" as CFString, &client) { [weak self] n in if n.pointee.messageID == .msgSetupChanged { DispatchQueue.main.async { self?.link() } } }
        MIDIInputPortCreateWithProtocol(client, "In" as CFString, ._1_0, &port) { list, _ in
            for p in list.unsafeSequence() { for w in p.sequence() where w >> 28 == 2 {
                let st = UInt8(w >> 16 & 255), a = UInt8(w >> 8 & 127), b = UInt8(w & 127)
                if [0x80, 0x90, 0xb0].contains(st & 0xf0) { DispatchQueue.main.async { got(st, a, b) } }
            } }
        }
        link()
    }
    private func link() {
        let now = Set((0..<MIDIGetNumberOfSources()).map { MIDIGetSource($0) })
        for s in now.subtracting(linked) { MIDIPortConnectSource(port, s, nil) }
        linked = now
    }
}
#endif

import AVFoundation

/// Spelar in från systemets valda ingång till en 24-bitars WAV i en tillfällig fil. Sidan hämtar den sedan på /__rec/ och lägger in den som vilket ljud som helst.
final class Recorder {
    struct Failure: LocalizedError { let errorDescription: String?; init(_ s: String) { errorDescription = s } }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("take.wav")
    private var engine: AVAudioEngine?, file: AVAudioFile?
    private let q = DispatchQueue(label: "se.blonda.sounds.rec", qos: .userInitiated)

    /// first: första ingången (0, 2, 4 …) på ett ljudkort med många ingångar. level får toppnivån några tiotal gånger i sekunden.
    func start(first: Int, level: @escaping (Float) -> Void, done: @escaping (Result<[String: Any], Error>) -> Void) {
        AVCaptureDevice.requestAccess(for: .audio) { ok in
            DispatchQueue.main.async {
                guard ok else { return done(.failure(Failure("The microphone is off for BLONDA SOUNDS. Turn it on in Settings, Privacy, Microphone."))) }
                done(Result { try self.begin(first, level) })
            }
        }
    }
    private func begin(_ first: Int, _ level: @escaping (Float) -> Void) throws -> [String: Any] {
        stop()
        #if os(iOS)
        let s = AVAudioSession.sharedInstance()
        try s.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP, .mixWithOthers])
        try s.setActive(true)
        guard s.isInputAvailable else { stop(); throw Failure("No microphone found") }
        #endif
        let e = AVAudioEngine(), n = e.inputNode, f = n.outputFormat(forBus: 0), all = Int(f.channelCount)
        guard f.sampleRate > 0, all > 0 else { stop(); throw Failure("No microphone found") }
        let a = max(0, min(first, all - 1)), count = a + 1 < all ? 2 : 1
        try? FileManager.default.removeItem(at: url)
        let out = try AVAudioFile(forWriting: url, settings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: f.sampleRate, AVNumberOfChannelsKey: count, AVLinearPCMBitDepthKey: 24, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false], commonFormat: .pcmFormatFloat32, interleaved: false)
        file = out; engine = e
        n.installTap(onBus: 0, bufferSize: 1024, format: f) { [weak self] b, _ in
            guard let self, let from = b.floatChannelData, let c = AVAudioPCMBuffer(pcmFormat: out.processingFormat, frameCapacity: b.frameLength), let to = c.floatChannelData else { return }
            c.frameLength = b.frameLength; var top: Float = 0
            for k in 0..<count { for i in 0..<Int(b.frameLength) { let v = from[a + k][i]; to[k][i] = v; top = max(top, abs(v)) } }
            self.q.async { try? self.file?.write(from: c) }
            DispatchQueue.main.async { level(top) }
        }
        e.prepare()
        do { try e.start() } catch { stop(); throw error }
        return ["channels": all, "rate": f.sampleRate]
    }
    func stop() {
        if let e = engine { e.inputNode.removeTap(onBus: 0); e.stop(); engine = nil }
        q.sync { file = nil }   // stänger filen, så att huvudet i den stämmer
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        #endif
    }
}

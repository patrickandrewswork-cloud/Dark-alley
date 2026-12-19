
// ===== Dark Alley native code (added by scripts/setup-ios.sh) =====
// DAListener: continuous on-device speech-to-text that mixes with music and keeps
// running in the background (needs UIBackgroundModes "audio"). Sends:
//   "result" {text, final}   transcript of the current listening session
//   "level"  {rms, f0}       loudness and voice pitch about 10 times a second (for voice tone)

@objc(DAListenerPlugin)
public class DAListenerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DAListenerPlugin"
    public let jsName = "DAListener"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private let engine = AVAudioEngine()
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var running = false
    private var generation = 0
    private var restartTimer: Timer?
    private var lastLevel = Date.distantPast

    @objc func authorize(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { status in
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                call.resolve(["speech": status == .authorized, "mic": granted])
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            do {
                let session = AVAudioSession.sharedInstance()
                // mixWithOthers keeps the user's music playing while we listen
                try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetooth])
                try session.setActive(true)
                self.running = true
                try self.begin()
                call.resolve()
            } catch {
                self.running = false
                call.reject("Could not start listening: \(error.localizedDescription)")
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.running = false
            self.generation += 1
            self.restartTimer?.invalidate()
            self.request?.endAudio()
            self.task?.cancel()
            self.engine.inputNode.removeTap(onBus: 0)
            self.engine.stop()
            call.resolve()
        }
    }

    private func begin() throws {
        generation += 1
        let gen = generation
        task?.cancel()
        request?.endAudio()

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if recognizer?.supportsOnDeviceRecognition == true { req.requiresOnDeviceRecognition = true }
        request = req

        let input = engine.inputNode
        input.removeTap(onBus: 0)
        let format = input.outputFormat(forBus: 0)
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.request?.append(buffer)
            self.sendLevel(buffer, sampleRate: format.sampleRate)
        }
        if !engine.isRunning {
            engine.prepare()
            try engine.start()
        }

        task = recognizer?.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let r = result {
                self.notifyListeners("result", data: ["text": r.bestTranscription.formattedString, "final": r.isFinal])
            }
            if error != nil || (result?.isFinal ?? false) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.restart(gen) }
            }
        }

        // Apple limits one recognition request to about a minute, so start a fresh one every 50 s.
        restartTimer?.invalidate()
        restartTimer = Timer.scheduledTimer(withTimeInterval: 50, repeats: false) { [weak self] _ in
            self?.restart(gen)
        }
    }

    private func restart(_ gen: Int) {
        guard running, gen == generation else { return }
        do { try begin() } catch {
            notifyListeners("error", data: ["message": error.localizedDescription])
        }
    }

    // Loudness and a simple autocorrelation pitch estimate, ~10 per second.
    private func sendLevel(_ buffer: AVAudioPCMBuffer, sampleRate: Double) {
        let now = Date()
        guard now.timeIntervalSince(lastLevel) >= 0.1, let ch = buffer.floatChannelData?[0] else { return }
        lastLevel = now
        let n = Int(buffer.frameLength)
        if n < 256 { return }
        var e: Float = 0
        for i in 0..<n { e += ch[i] * ch[i] }
        let rms = sqrt(e / Float(n))
        var f0: Double = 0
        if rms > 0.01 {
            let m = n / 2
            let fs = sampleRate / 2
            var x = [Float](repeating: 0, count: m)
            for i in 0..<m { x[i] = ch[i * 2] }
            var ex: Float = 0
            for v in x { ex += v * v }
            let minL = Int(fs / 450), maxL = min(m - 1, Int(fs / 75))
            var best: Float = 0, lag = 0
            if minL < maxL {
                for l in minL...maxL {
                    var c: Float = 0
                    for i in 0..<(m - l) { c += x[i] * x[i + l] }
                    if c > best { best = c; lag = l }
                }
            }
            if ex > 0, lag > 0, best / ex > 0.45 { f0 = fs / Double(lag) }
        }
        notifyListeners("level", data: ["rms": rms, "f0": f0])
    }
}

// Registers DAListener with Capacitor. Main.storyboard points at this class.
class DAViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(DAListenerPlugin())
    }
}
// ===== end Dark Alley native code =====

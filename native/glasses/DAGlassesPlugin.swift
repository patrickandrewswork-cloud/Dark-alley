// ===== Dark Alley smart glasses plugin (added by scripts/add-glasses.sh) =====
// DAGlasses: brings the camera of Meta glasses (Ray-Ban Meta, Oakley Meta, Meta Ray-Ban Display)
// into the app's one camera slot, using Meta's Wearables Device Access Toolkit (MWDAT).
// The web app (app.js, openSource('glasses')) receives JPEG frames and paints them into the same
// video pipeline as the phone camera, so recording, video AI and the incident video all work.
//   status()  -> {available, registered, name}
//   connect() -> sends the user to the Meta AI app to allow Dark Alley
//   start()   -> starts a session and the camera stream, then emits:
//     "frame" {jpeg (base64), w, h}   about 12 times a second
//     "state" {text}                  session and stream changes, errors
//   stop()
// UNTESTED: written against MWDAT 1.2 docs and the CameraAccess sample without a Mac or glasses.

import MWDATCore
import MWDATCamera

@objc(DAGlassesPlugin)
public class DAGlassesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DAGlassesPlugin"
    public let jsName = "DAGlasses"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private var configured = false
    private var session: DeviceSession?
    private var camera: MWDATCamera.Camera?
    private let sessionTokens = ListenerTokenBag()
    private let streamTokens = ListenerTokenBag()
    private let sendQueue = DispatchQueue(label: "darkalley.glasses.frames")
    private var lastSent = Date.distantPast
    private let minGap = 1.0 / 12.0

    override public func load() {
        do { try Wearables.configure(); configured = true } catch { print("DAGlasses: configure failed \(error)") }
        // Meta AI calls the app back on its URL scheme after the user allows access.
        NotificationCenter.default.addObserver(self, selector: #selector(openURL(_:)), name: .capacitorOpenURL, object: nil)
    }

    @objc private func openURL(_ note: Notification) {
        guard let info = note.object as? [String: Any], let url = info["url"] as? URL,
              URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains(where: { $0.name == "metaWearablesAction" }) == true
        else { return }
        Task { _ = try? await Wearables.shared.handleUrl(url) }
    }

    private func say(_ text: String) { notifyListeners("state", data: ["text": text]) }

    @objc func status(_ call: CAPPluginCall) {
        guard configured else { call.resolve(["available": false, "registered": false, "name": ""]); return }
        let registered = Wearables.shared.registrationState == .registered
        call.resolve(["available": registered, "registered": registered, "name": "Meta glasses"])
    }

    @objc func connect(_ call: CAPPluginCall) {
        Task { @MainActor in
            do { try await Wearables.shared.startRegistration(); call.resolve() }
            catch { call.reject("Could not open the Meta AI app: \(error.localizedDescription)") }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard self.configured else { call.reject("Glasses support did not start"); return }
            let wearables = Wearables.shared
            if wearables.registrationState != .registered {
                try? await wearables.startRegistration()
                call.reject("Allow Dark Alley in the Meta AI app, then pick Smart glasses again")
                return
            }
            do {
                let session = try wearables.createSession(deviceSelector: AutoDeviceSelector(wearables: wearables))
                self.session = session
                let states = session.stateStream()
                session.errorPublisher.listen { [weak self] err in self?.say("connection problem: \(err.localizedDescription)") }.store(in: self.sessionTokens)
                try session.start()
                for await state in states {
                    if state == .started { break }
                    if state == .stopped { throw NSError(domain: "DAGlasses", code: 1, userInfo: [NSLocalizedDescriptionKey: "glasses are not connected"]) }
                }
                if try await wearables.checkPermissionStatus(.camera) != .granted {
                    guard try await wearables.requestPermission(.camera) == .granted else {
                        self.stopAll(); call.reject("Camera access was not allowed in the Meta AI app"); return
                    }
                }
                let config = StreamConfiguration(videoCodec: .raw, resolution: .low, frameRate: 24)
                guard let cam = try session.addCamera(config: config) else {
                    self.stopAll(); call.reject("Could not open the glasses camera"); return
                }
                self.camera = cam
                cam.stream.statePublisher.listen { [weak self] st in self?.say("camera \(st)") }.store(in: self.streamTokens)
                cam.stream.errorPublisher.listen { [weak self] err in self?.say("camera problem: \(err.localizedDescription)") }.store(in: self.streamTokens)
                cam.stream.videoFramePublisher.listen { [weak self] frame in
                    guard let self else { return }
                    self.sendQueue.async {
                        let now = Date()
                        guard now.timeIntervalSince(self.lastSent) >= self.minGap,
                              let img = frame.makeUIImage(), let jpg = img.jpegData(compressionQuality: 0.6) else { return }
                        self.lastSent = now
                        self.notifyListeners("frame", data: ["jpeg": jpg.base64EncodedString(), "w": Int(img.size.width * img.scale), "h": Int(img.size.height * img.scale)])
                    }
                }.store(in: self.streamTokens)
                cam.stream.start()
                self.say("streaming")
                call.resolve()
            } catch {
                self.stopAll()
                call.reject("Glasses camera could not start: \(error.localizedDescription)")
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.stopAll(); call.resolve() }
    }

    private func stopAll() {
        camera?.stop(); camera = nil
        session?.stop(); session = nil
        streamTokens.clear(); sessionTokens.clear()
    }
}
// ===== end Dark Alley smart glasses plugin =====

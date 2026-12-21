# Dark Alley (prototype)

Personal safety web app. Without an alert server, alerts, texts, dispatch and cloud backup are simulated. With the alert server in `server/` (pasted into Settings › Real alerts), trusted contacts get real texts with a live location map, and level 3 opens a Noonlight alarm. Noonlight runs on its practice (sandbox) server unless live dispatch is deliberately switched on: see `server/README.md`.

Files: `index.html` (screens and styles), `app.js` (threat engine, speech, rolling recorder, check-ins), `sw.js` + `manifest.webmanifest` (Add to Home Screen).

Run locally: `python3 -m http.server` then open http://localhost:8000. Camera and microphone need https or localhost.

## iPhone app (TestFlight)

The same web app runs inside a Capacitor iPhone app with a native listener (`native/DarkAlleyNative.swift`) that keeps speech-to-text running in the background and lets music keep playing.

On a Mac with Xcode:

```
npm run ios:setup        # creates/refreshes ios/ and patches Info.plist, storyboard, icon
open ios/App/App.xcodeproj
```

Bundle id: `com.patrickandrews.darkalley`. Set your team under Signing & Capabilities, then Product › Archive › Distribute App › TestFlight.

## Cameras: phone, outside cameras, smart glasses

Camera mode has one camera slot (`openSource()` in `app.js`). Pick under Camera: the phone camera, any other camera the phone can see (USB or clip-on), smart glasses (iPhone app with glasses support), or "Glasses demo", which sends the phone camera through the same frame path real glasses use. Sound always comes from the phone mic. If an outside camera drops, the app switches to the phone camera without stopping the recording.

Meta glasses support is opt-in and not part of the TestFlight build: see `native/glasses/README.md` (`npm run ios:glasses`).

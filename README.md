# Dark Alley (prototype)

Personal safety web app. Test mode only: alerts, texts, dispatch and cloud backup are simulated. It never contacts 911, Noonlight or anyone else.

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

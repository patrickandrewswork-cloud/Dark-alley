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

## Cameras: phone, outside cameras, smart glasses

Camera mode has one camera slot (`openSource()` in `app.js`). Pick under Camera: the phone camera, any other camera the phone can see (USB or clip-on), smart glasses (iPhone app with glasses support), or "Glasses demo", which sends the phone camera through the same frame path real glasses use. Sound always comes from the phone mic. If an outside camera drops, the app switches to the phone camera without stopping the recording.

Meta glasses support is opt-in and not part of the TestFlight build: see `native/glasses/README.md` (`npm run ios:glasses`).

## Talk mode (voice companion)

`companion.js` adds an optional voice that keeps you company on a walk or ride and gives short, direct instructions when the threat level rises ("Get somewhere bright and busy", "Call 911 now"). Turn it on from the Talk mode card on the Monitor screen; options are under Settings › Talk mode.

- It follows the level the screen shows, so it never gives away a silent code phrase or duress PIN.
- When someone is threatening you face to face (robbery or weapon) it goes silent by default.
- Its own words are kept from setting off phrase detection: anything it said in the last few seconds is ignored by the detector, and voice tone isn't read while it talks.
- Two voices: the built-in phone voice (free, offline, pre-written lines) or Gemini Live (real conversation). Gemini hears the mic in a browser and can call `flag_danger`, which adds to the threat score but can never reach dispatch on its own. In the iPhone app Gemini gets your words as text, because the native listener owns the mic. If Gemini is slow or offline, the built-in line plays.
- Gemini needs either a token link (a server endpoint that returns a short-lived Live API token as `{ "token": "…" }`, so the API key stays off the phone) or an API key pasted in Settings for testing.

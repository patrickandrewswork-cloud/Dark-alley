# Dark Alley (prototype)

Personal safety web app. Test mode only: alerts, texts, dispatch and cloud backup are simulated. It never contacts 911, Noonlight or anyone else.

Files: `index.html` (screens and styles), `app.js` (threat engine, speech, rolling recorder, check-ins), `sw.js` + `manifest.webmanifest` (Add to Home Screen).

Run locally: `python3 -m http.server` then open http://localhost:8000. Camera and microphone need https or localhost.

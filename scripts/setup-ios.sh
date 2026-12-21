#!/bin/bash
# Builds the iPhone project in ios/ from the web app. Run on a Mac with Xcode: npm run ios:setup
set -euo pipefail
cd "$(dirname "$0")/.."
npm install
npm run www
[ -d ios ] || npx cap add ios --packagemanager SPM
npx cap sync ios

APP=ios/App/App
P=$APP/Info.plist
pb() { /usr/libexec/PlistBuddy -c "$1" "$P" >/dev/null 2>&1 || true; }
setstr() { pb "Delete :$1"; /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$P"; }
setstr NSMicrophoneUsageDescription "Dark Alley listens for your code phrases and for threats so it can get you help."
setstr NSSpeechRecognitionUsageDescription "Dark Alley turns speech into text on your phone to spot code phrases and threats."
setstr NSCameraUsageDescription "Dark Alley records video in Camera mode as evidence if something goes wrong."
setstr NSLocationWhenInUseUsageDescription "Dark Alley adds your location to alerts and recordings."
setstr CFBundleDisplayName "Dark Alley"
pb "Delete :UIBackgroundModes"
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes array" "$P"
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes:0 string audio" "$P"
pb "Delete :ITSAppUsesNonExemptEncryption"
/usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$P"

# Native listener lives in AppDelegate.swift so it is part of the app target without editing the Xcode project.
if ! grep -q "DAListenerPlugin" "$APP/AppDelegate.swift"; then
  sed -i '' 's/^import Capacitor$/import Capacitor\
import Speech\
import AVFoundation/' "$APP/AppDelegate.swift"
  cat native/DarkAlleyNative.swift >> "$APP/AppDelegate.swift"
fi
# Point the main screen at our view controller, which registers the plugin.
# Older templates use Main.storyboard; Capacitor 9 creates the bridge in SwiftUI (CapacitorView.swift).
SB="$APP/Base.lproj/Main.storyboard"
CV=$(find "$APP" -name CapacitorView.swift | head -1)
if [ -f "$SB" ]; then
  sed -i '' 's/customClass="CAPBridgeViewController" customModule="Capacitor"/customClass="DAViewController" customModule="App" customModuleProvider="target"/' "$SB"
fi
if [ -n "$CV" ]; then
  sed -i '' 's/CAPBridgeViewController()/DAViewController()/g' "$CV"
fi
grep -q 'DAViewController' "$SB" 2>/dev/null || grep -q 'DAViewController()' "$CV" 2>/dev/null || { echo "Could not hook DAViewController (no storyboard or CapacitorView.swift match)"; exit 1; }

# App icon from icon-512.png (1024 px required)
ICON_DIR=$APP/Assets.xcassets/AppIcon.appiconset
if [ -d "$ICON_DIR" ]; then
  sips -z 1024 1024 icon-512.png --out "$ICON_DIR/AppIcon-512@2x.png" >/dev/null
fi
echo "iOS project ready: ios/App/App.xcodeproj"

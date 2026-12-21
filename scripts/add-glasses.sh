#!/bin/bash
# Opt-in: adds Meta smart glasses support to the iPhone project. Run after npm run ios:setup.
# Not part of the normal TestFlight build. See native/glasses/README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
APP=ios/App/App
[ -d "$APP" ] || { echo "Run npm run ios:setup first"; exit 1; }
P=$APP/Info.plist
pb() { /usr/libexec/PlistBuddy -c "$1" "$P" >/dev/null 2>&1 || true; }

if ! grep -q "DAGlassesPlugin" "$APP/AppDelegate.swift"; then
  cat native/glasses/DAGlassesPlugin.swift >> "$APP/AppDelegate.swift"
  # MWDAT imports must sit at the top of the file
  sed -i '' '/^import MWDATCore$/d;/^import MWDATCamera$/d' "$APP/AppDelegate.swift"
  sed -i '' 's/^import Capacitor$/import Capacitor\
import MWDATCore\
import MWDATCamera/' "$APP/AppDelegate.swift"
  sed -i '' 's/bridge?.registerPluginInstance(DAListenerPlugin())/bridge?.registerPluginInstance(DAListenerPlugin())\
        bridge?.registerPluginInstance(DAGlassesPlugin())/' "$APP/AppDelegate.swift"
fi
grep -q "registerPluginInstance(DAGlassesPlugin())" "$APP/AppDelegate.swift" || { echo "Could not register DAGlassesPlugin"; exit 1; }

S=darkalley
pb "Delete :CFBundleURLTypes"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$P"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$P"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string com.patrickandrews.darkalley" "$P"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$P"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string $S" "$P"
pb "Delete :MWDAT"
/usr/libexec/PlistBuddy -c "Add :MWDAT dict" "$P"
/usr/libexec/PlistBuddy -c "Add :MWDAT:AppLinkURLScheme string $S://" "$P"
/usr/libexec/PlistBuddy -c "Add :MWDAT:MetaAppID string 0" "$P"
/usr/libexec/PlistBuddy -c "Add :MWDAT:Analytics dict" "$P"
/usr/libexec/PlistBuddy -c "Add :MWDAT:Analytics:OptOut bool true" "$P"
pb "Delete :NSBluetoothAlwaysUsageDescription"
/usr/libexec/PlistBuddy -c "Add :NSBluetoothAlwaysUsageDescription string Dark Alley connects to your smart glasses so they can record what you see." "$P"
pb "Delete :NSLocalNetworkUsageDescription"
/usr/libexec/PlistBuddy -c "Add :NSLocalNetworkUsageDescription string This lets your phone get video from your glasses over Wi-Fi." "$P"
pb "Delete :NSBonjourServices"
/usr/libexec/PlistBuddy -c "Add :NSBonjourServices array" "$P"
/usr/libexec/PlistBuddy -c "Add :NSBonjourServices:0 string _bonjour._tcp" "$P"
for m in bluetooth-central processing; do
  /usr/libexec/PlistBuddy -c "Print :UIBackgroundModes" "$P" | grep -q "$m" || /usr/libexec/PlistBuddy -c "Add :UIBackgroundModes: string $m" "$P"
done
echo "Glasses support added. Next: add the meta-wearables-dat-ios package and the two Wi-Fi capabilities in Xcode (native/glasses/README.md)."

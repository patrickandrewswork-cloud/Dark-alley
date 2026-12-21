# Smart glasses support (opt-in)

This folder adds Meta glasses (Ray-Ban Meta, Oakley Meta, Meta Ray-Ban Display) as a camera for Dark Alley. It is **not** part of the normal iPhone build: `npm run ios:setup` ignores it, so the TestFlight build stays exactly as it was.

The web app already has the camera slot and a "Glasses demo" source that sends the phone camera through the same path, so the glasses pipeline can be tried today without glasses.

## Turn it on (Mac with Xcode, after `npm run ios:setup`)

1. `npm run ios:glasses` — copies the plugin into the app, registers it, and adds the Bluetooth, Wi-Fi and Meta settings to Info.plist.
2. In Xcode: File › Add Package Dependencies… › `https://github.com/meta/meta-wearables-dat-ios` › add `MWDATCore` and `MWDATCamera` to the App target.
3. Signing & Capabilities: add **Hotspot Configuration** and **Access Wi-Fi Information** (the glasses stream video over their own Wi-Fi).
4. On the phone: Meta AI app › your glasses › Developer Mode on. Then in Dark Alley pick Camera › Smart glasses.

For release builds, register the app in the Wearables Developer Center (https://wearables.developer.meta.com/) and put its MetaAppID and ClientToken into Info.plist (`MWDAT` dictionary). Meta reviews apps before people without Developer Mode can use them.

## Limits to know

- Video only for now. Sound still comes from the phone mic (the glasses mic is 8 kHz call quality).
- iPhone keeps the camera only while Dark Alley is on screen, same as the phone camera today.
- Untested: written from Meta's docs and sample app without a Mac or glasses. Expect small fixes on first build.

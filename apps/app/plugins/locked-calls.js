/**
 * Calls in the phone apps (registers/calls.v1.json incoming; modules/yuh-calls): where YuhShi's server is, for the few
 * things the phone asks while YuhShi is closed; the iPhone's leave to be woken for a call; and what carries picture and
 * sound (LiveKit's WebRTC, Apache-2.0 and MIT), which has to be made ready before the app's own code.
 */
const { withAndroidManifest, withAppDelegate, withInfoPlist, withMainApplication, AndroidConfig, withPodfile } = require('expo/config-plugins');

const SERVER = process.env.EXPO_PUBLIC_API_ORIGIN || 'https://app.yuhshi.com';
const once = (s, find, put, what) => {
  if (s.includes(put.replace('$0', '').trim())) return s;
  const n = s.replace(find, (m) => put.replace('$0', m));
  if (n === s) throw new Error(`locked-calls.js: the template changed; look at ${what}.`);
  return n;
};

module.exports = (config) => {
  let c = withAndroidManifest(config, (m) => {
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(AndroidConfig.Manifest.getMainApplicationOrThrow(m.modResults), 'com.yuhshi.server', SERVER);
    return m;
  });
  c = withMainApplication(c, (m) => {
    let s = m.modResults.contents;
    s = once(s, /^import .*\n/m, 'import com.livekit.reactnative.LiveKitReactNative\n$0', 'MainApplication.kt');
    s = once(s, /super\.onCreate\(\)\n/, '$0    LiveKitReactNative.setup(this)\n', 'MainApplication.kt');
    m.modResults.contents = s;
    return m;
  });
  c = withInfoPlist(c, (m) => {
    m.modResults.YuhShiServer = SERVER;
    m.modResults.UIBackgroundModes = [...new Set([...(m.modResults.UIBackgroundModes ?? []), 'voip'])];
    return m;
  });
  c = withPodfile(c, (m) => {
    const lines = ["source 'https://github.com/livekit/podspecs.git'", "source 'https://cdn.cocoapods.org/'"];
    if (!m.modResults.contents.includes(lines[0])) m.modResults.contents = `${lines.join('\n')}\n${m.modResults.contents}`;
    return m;
  });
  return withAppDelegate(c, (m) => {
    let s = m.modResults.contents;
    s = once(s, /^import .*\n/m, 'import livekit_react_native\n$0', 'AppDelegate.swift');
    s = once(s, /didFinishLaunchingWithOptions[^{]*\{\n/, '$0    LivekitReactNative.setup()\n', 'AppDelegate.swift');
    m.modResults.contents = s;
    return m;
  });
};

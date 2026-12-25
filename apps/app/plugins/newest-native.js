/**
 * React Native is kept at its newest version (rule 15) and can be ahead of Expo's templates. From 0.89 on:
 *   Android  `DefaultReactActivityDelegate` no longer takes `fabricEnabled`, and the word itself is gone
 *   iPhone   `sourceURL(for:)` is gone; `bundleURL()` is the one way to say where the app's code is
 * Once the templates have caught up there is nothing to change, and this file can go.
 *
 * It also keeps writing to storage to Android 9 and older (registers/permissions.v1.json, Save to phone).
 */
const { withAndroidManifest, withAppDelegate, withMainActivity } = require('expo/config-plugins');

const kotlin = (s) =>
  s.replace(/^import com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\s*\n/m, '').replace(/,\s*fabricEnabled\s*(?=\))/g, '');
const swift = (s) => s.replace(/\n {2}override func sourceURL\(for bridge: RCTBridge\) -> URL\? \{[\s\S]*?\n {2}\}\n/, '\n');

const WRITE = 'android.permission.WRITE_EXTERNAL_STORAGE';

module.exports = (config) => {
  let c = withMainActivity(config, (m) => {
    m.modResults.contents = kotlin(m.modResults.contents);
    // Outside comments the word may not be left.
    if (/^(?!\s*\*).*\bfabricEnabled\b/m.test(m.modResults.contents)) throw new Error('newest-native.js: the Android template changed; look at MainActivity.kt.');
    return m;
  });
  c = withAppDelegate(c, (m) => {
    m.modResults.contents = swift(m.modResults.contents);
    if (/sourceURL\(for/.test(m.modResults.contents) || !/override func bundleURL\(\)/.test(m.modResults.contents)) throw new Error('newest-native.js: the iPhone template changed; look at AppDelegate.swift.');
    return m;
  });
  return withAndroidManifest(c, (m) => {
    const root = m.modResults.manifest;
    root.$ = { ...root.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    root['uses-permission'] = (root['uses-permission'] ?? []).filter((p) => p.$['android:name'] !== WRITE);
    root['uses-permission'].push({ $: { 'android:name': WRITE, 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' } });
    return m;
  });
};

/**
 * React Native is kept at its newest version (rule 15) and can be ahead of Expo's Android template: from 0.89 on
 * `DefaultReactActivityDelegate` no longer takes `fabricEnabled`, and the word itself is gone. Once the template has
 * caught up there is nothing to change, and this file can go.
 */
const { withMainActivity } = require('expo/config-plugins');

const newest = (kotlin) =>
  kotlin
    .replace(/^import com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\s*\n/m, '')
    .replace(/,\s*fabricEnabled\s*(?=\))/g, '');

module.exports = (config) =>
  withMainActivity(config, (c) => {
    c.modResults.contents = newest(c.modResults.contents);
    if (/^(?!\s*\*).*\bfabricEnabled\b/m.test(c.modResults.contents)) throw new Error('android-newest.js: the Android template changed; look at MainActivity.kt.');
    return c;
  });

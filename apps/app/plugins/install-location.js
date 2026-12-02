/**
 * Lets Android keep Yuhshi on a memory card (Cookies Framework: Lite memory-card option). "auto" installs on
 * the phone and allows the person to move it; Android keeps the secure store and sign-in on the phone.
 */
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withInstallLocation(config) {
  return withAndroidManifest(config, (c) => {
    c.modResults.manifest.$['android:installLocation'] = 'auto';
    return c;
  });
};

/**
 * YuhShi works in the background on an iPhone only for what is on registers/permissions.v1.json: sound that goes on, and
 * an alert that was opened on another device. expo-task-manager also asks for "fetch", which YuhShi doesn't use.
 */
const { withInfoPlist } = require('expo/config-plugins');

module.exports = function withBackgroundModes(config) {
  return withInfoPlist(config, (c) => {
    c.modResults.UIBackgroundModes = (c.modResults.UIBackgroundModes ?? []).filter((m) => m !== 'fetch');
    return c;
  });
};

/**
 * Addresses of app.yuhshi.com open in the app when it is installed (Address Framework §9). Only the app's own screens
 * and shared videos, people and lists, read from the navigation register: signing in for another company (/continue), the server, the staff Console and
 * yuhshi.com's public pages stay in the browser.
 */
const { withAndroidManifest, withEntitlementsPlist, AndroidConfig } = require('expo/config-plugins');
const { screens } = require('../../../registers/navigation.v1.json');

const HOST = 'app.yuhshi.com';
const { items } = require('../../../registers/addresses.v1.json');
// Videos, people and lists people share have their own short addresses (src/shared-link.ts).
const STAYS = ['continue'];
const sections = [...new Set(screens.filter((s) => s.path).map((s) => s.path.split('/')[1]))].filter((s) => s && !STAYS.includes(s)).concat(items.appLinks.shared).sort();

module.exports = function withAppLinks(config) {
  const ios = withEntitlementsPlist(config, (c) => {
    c.modResults['com.apple.developer.associated-domains'] = [`applinks:${HOST}`];
    return c;
  });
  return withAndroidManifest(ios, (c) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    activity['intent-filter'] = (activity['intent-filter'] ?? []).filter((f) => f.$?.['android:autoVerify'] !== 'true');
    activity['intent-filter'].push({
      $: { 'android:autoVerify': 'true' },
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      category: ['DEFAULT', 'BROWSABLE'].map((n) => ({ $: { 'android:name': `android.intent.category.${n}` } })),
      data: [{ $: { 'android:scheme': 'https' } }, { $: { 'android:host': HOST } }, ...sections.map((s) => ({ $: { 'android:pathPrefix': `/${s}` } }))],
    });
    return c;
  });
};
module.exports.sections = sections;

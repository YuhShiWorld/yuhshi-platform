/**
 * What the app needs from the device, phone and Lite version (Android, iOS). Same shape as platform.ts.
 * yuh_session and nothing else secret lives in the secure store; yuhshi.db is SQLite (storage register, L15).
 */
import { I18nManager, Linking } from 'react-native';
import { reloadAppAsync } from 'expo';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import * as Localization from 'expo-localization';
import * as Device from 'expo-device';
import * as Crypto from 'expo-crypto';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import type { ConnectionMode } from '@yuhshi/contracts';
import { SqliteStore } from '@yuhshi/sync';
import { phone } from './address-now.native';
import type { Platform } from './platform';

export type { Platform, PrefName } from './platform';

// Fresh random numbers for sealing locked work (AES-GCM nonces) where the engine has no Web Crypto.
const g = globalThis as { crypto?: { getRandomValues?: <T extends ArrayBufferView>(a: T) => T } };
if (!g.crypto) g.crypto = {};
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = (a) => Crypto.getRandomValues(a as unknown as Uint8Array) as unknown as typeof a;

const SESSION = 'yuh_session';
/** Lite (L9): phones with 1.5 GB of memory or less. */
const LOW_MEMORY_BYTES = 1.5 * 1024 * 1024 * 1024;

let net: NetInfoState | null = null;
const listeners = new Set<() => void>();
NetInfo.addEventListener((s) => {
  net = s;
  for (const cb of listeners) cb();
});

function modeOf(s: NetInfoState | null): ConnectionMode {
  if (!s) return 'online';
  if (s.isConnected === false || s.isInternetReachable === false) return 'offline';
  if (s.type === 'cellular' && s.details?.cellularGeneration === '2g') return 'weak';
  return 'online';
}

export const platform: Platform = {
  kind: 'native',
  prefs: {
    get: (name) => Storage.getItemSync(name),
    set: (name, value) => Storage.setItemSync(name, value),
    remove: (name) => {
      Storage.removeItemSync(name);
    },
  },
  session: {
    get: () => SecureStore.getItemAsync(SESSION),
    set: (token) => SecureStore.setItemAsync(SESSION, token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    clear: () => SecureStore.deleteItemAsync(SESSION),
  },
  async openStore() {
    return SqliteStore.open(await SQLite.openDatabaseAsync('yuhshi.db'));
  },
  apiBase: process.env.EXPO_PUBLIC_API_ORIGIN ?? 'https://app.yuhshi.com',
  fetch: (...args) => fetch(...args),
  preferredLanguages: () => Localization.getLocales().map((l) => l.languageTag),
  region: () => Localization.getLocales()[0]?.regionCode ?? null,
  lowMemory: () => (Device.totalMemory ?? Number.POSITIVE_INFINITY) <= LOW_MEMORY_BYTES,
  connection: () => modeOf(net),
  onWifi: () => (net?.type === 'wifi' ? true : net?.type === 'cellular' ? false : null),
  meteredData: () => net?.type === 'cellular' || net?.details?.isConnectionExpensive === true,
  // The phone's own Low Data Mode or Data Saver makes the connection expensive; then videos wait for Play.
  reducedData: () => net?.details?.isConnectionExpensive === true,
  onConnectionChange(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  deviceName: () => Device.deviceName ?? Device.modelName ?? (Device.osName ? `${Device.osName} phone` : 'Phone'),
  applyLanguage(_lang, dir) {
    I18nManager.allowRTL(true);
    const rtl = dir === 'rtl';
    if (I18nManager.isRTL === rtl) return false;
    I18nManager.forceRTL(rtl);
    return true;
  },
  restart: () => {
    void reloadAppAsync('Reading direction changed');
  },
  passkeysSupported: () => false,
  location: {
    path: phone.path,
    search: phone.search,
    push: phone.push,
    replace: phone.replace,
    onPop: phone.onPop,
    takeHash: phone.takeHash,
    takeQuery: phone.takeQuery,
    // YuhShi's own public pages (YuhBlog, Help) open in the phone's browser.
    open: (url) => void Linking.openURL(url).catch(() => undefined),
  },
  noindex: () => {},
  setTitle: () => {},
};

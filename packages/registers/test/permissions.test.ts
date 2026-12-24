import { describe, expect, it } from 'vitest';
import { androidAllowed, browserOf, computerOf, iosReasons, nextStep, pagePolicy, permission, permissions, storeLabels } from '../src/permissions';

const day = 864e5;
describe('permissions register', () => {
  it('never asks for location, contacts, tracking or a calendar', () => {
    for (const id of ['location', 'contacts', 'tracking', 'calendar'] as const) expect(permission(id)).toMatchObject({ ask: 'never', android: [], ios: {}, web: [] });
    expect([...androidAllowed(), ...Object.keys(iosReasons())].join(' ')).not.toMatch(/LOCATION|CONTACT|CALENDAR|AD_ID|Tracking|Location|Contacts|Calendars/);
    expect(permissions.stores).toMatchObject({ tracking: false, location: false, contacts: false });
  });
  it('always has a way without, and never allows and takes out the same thing', () => {
    for (const p of permissions.permissions) if (p.ask !== 'never') expect(p.without, p.id).toBeTruthy();
    for (const name of permissions.takenOut.android) expect(androidAllowed()).not.toContain(name);
  });
  it('explains first, stops after a no, and asks again at most once in 30 days', () => {
    const at = 1_000 * day;
    const q = { system: 'ask' as const, said: null, again: false, now: at };
    expect(nextStep(q)).toBe('explain');
    // Another person on the same device: the browser already allows it, and YuhShi still says why first.
    expect(nextStep({ ...q, system: 'granted' })).toBe('explain');
    expect(nextStep({ ...q, said: { answer: 'yes', at: 0 } })).toBe('go');
    expect(nextStep({ ...q, said: { answer: 'no', at: at - 29 * day } })).toBe('without');
    expect(nextStep({ ...q, said: { answer: 'sound', at: at - 29 * day }, again: true })).toBe('explain');
    expect(nextStep({ ...q, said: { answer: 'no', at: at - 30 * day } })).toBe('explain');
    expect(nextStep({ ...q, system: 'blocked', again: true })).toBe('blocked');
  });
  it('shuts everything a page does not need', () => {
    expect(pagePolicy('site')).toContain('camera=()');
    expect(pagePolicy('app')).toContain('camera=(self)');
    for (const page of ['app', 'site', 'console'] as const) expect(pagePolicy(page)).toContain('geolocation=()');
  });
  it('gives the stores one line for each kind of data', () => {
    expect(storeLabels('google').map((l) => l.data)).toEqual(['Photos and videos', 'Audio', 'Device or other IDs']);
    expect(storeLabels('apple').map((l) => l.data)).toEqual(['Photos or Videos', 'Audio Data', 'Device ID']);
  });
  it('knows the browser and the computer', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
    expect([browserOf(chrome), computerOf(chrome)]).toEqual(['chromium', 'windows']);
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect([browserOf(mac), computerOf(mac)]).toEqual(['safari-mac', 'mac']);
    expect([browserOf(mac, 5), computerOf(mac, 5)]).toEqual(['safari-ios', null]);
    expect(browserOf('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('firefox');
  });
});

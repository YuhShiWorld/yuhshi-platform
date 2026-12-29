/** Settings › This device (NOTICE 124 and 125): everything kept on a device has one place on the page, or a reason why not. */
import { describe, expect, it } from 'vitest';
import { storage } from '../src/index';
import { copyMayGo, draftMayGo, HELD_KINDS, KEPT_PREFS, STAYS, thisDevice } from '../src/this-device';

describe('This device', () => {
  it('has a place for every item of the storage register, and names nothing that is not on it', () => {
    const placed = [...HELD_KINDS.flatMap((k) => k.items), ...STAYS.flatMap((s) => s.items), ...thisDevice.alerts, ...Object.keys(thisDevice.byItself), ...Object.keys(thisDevice.notYet)];
    const names = storage.items.map((i) => i.name);
    for (const n of names) expect(placed, `${n} needs a kind, or a reason to stay, in registers/this-device.v1.json`).toContain(n);
    for (const p of placed) expect(names, p).toContain(p);
  });
  it('never offers to remove what keeps someone signed in or what waits to be sent', () => {
    const can = HELD_KINDS.flatMap((k) => k.items);
    for (const s of STAYS.flatMap((x) => x.items)) expect(can, s).not.toContain(s);
    expect(STAYS.find((s) => s.id === 'sign-in')!.items).toEqual(expect.arrayContaining(['__Host-yuh_session', 'yuh_session', 'yuh_device_key']));
    for (const n of ['safety:waiting', 'learn-progress', 'cart']) expect(copyMayGo(n), n).toBe(false);
    expect(copyMayGo('passport')).toBe(true);
    expect(draftMayGo('chat-out')).toBe(false);
    expect(draftMayGo('camera')).toBe(true);
    expect(KEPT_PREFS).toEqual(expect.arrayContaining(['discreet', 'alerts', 'commentDrafts']));
  });
  it('says in the storage register, and so on the cookies page, which can be removed by themselves', () => {
    const can = new Set(HELD_KINDS.flatMap((k) => k.items));
    for (const i of storage.items) expect((i.clearedWhen as string[]).includes('one-kind'), i.name).toBe(can.has(i.name));
  });
  it('has a different name for each', () => {
    const all = [...HELD_KINDS, ...STAYS];
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length);
  });
});

// Flags show at once (owner, 2026-12-11): the app loads the one flag file quietly after its first screen, by the
// prefetch rule on the web (registers/navigation.v1.json prefetch.app: Wi-Fi or data saver off).
import { describe, expect, it, vi } from 'vitest';
import { flagsReady } from '@yuhshi/icons/src/flags/index';
import type { ConnectionMode } from '@yuhshi/contracts';
import { mayLoadFlagsEarly, startFlags } from '../src/flags';

describe('mayLoadFlagsEarly', () => {
  it('always on phones: the flags are inside the app', () => {
    expect(mayLoadFlagsEarly('ios', { saveData: true, type: 'cellular' }, false)).toBe(true);
    expect(mayLoadFlagsEarly('android', undefined, true)).toBe(true);
  });
  it('on the web: on Wi-Fi or with data saver off, and only online', () => {
    expect(mayLoadFlagsEarly('web', undefined, true)).toBe(true);
    expect(mayLoadFlagsEarly('web', { saveData: false, type: 'cellular' }, true)).toBe(true);
    expect(mayLoadFlagsEarly('web', { saveData: true, type: 'wifi' }, true)).toBe(true);
    expect(mayLoadFlagsEarly('web', { saveData: true, type: 'cellular' }, true)).toBe(false);
    expect(mayLoadFlagsEarly('web', { saveData: true }, true)).toBe(false);
    expect(mayLoadFlagsEarly('web', undefined, false)).toBe(false);
  });
  it('the prefetch rule it follows is still the register\'s', async () => {
    const { navigation } = await import('@yuhshi/registers');
    expect(JSON.stringify(navigation)).toContain('network prefetch only on Wi-Fi or with data saver off');
  });
});

describe('startFlags', () => {
  it('waits while offline and while data saver holds it, then loads once the connection allows', async () => {
    vi.useFakeTimers();
    let mode: ConnectionMode = 'offline';
    let conn: { saveData?: boolean; type?: string } = { saveData: true, type: 'cellular' };
    const listeners = new Set<() => void>();
    const platform = { connection: () => mode, onConnectionChange: (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb)) };
    const stop = startFlags(platform, 'web', () => conn);
    vi.runAllTimers();
    vi.useRealTimers();
    expect(flagsReady()).toBe(false);
    mode = 'online';
    for (const cb of listeners) cb();
    await Promise.resolve();
    expect(flagsReady()).toBe(false);
    conn = { saveData: true, type: 'wifi' };
    for (const cb of listeners) cb();
    await vi.waitFor(() => expect(flagsReady()).toBe(true));
    stop();
    expect(listeners.size).toBe(0);
  });
});

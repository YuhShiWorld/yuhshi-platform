// The door to YuhDrop (claude/build-split-m1-m5.md): the card takes only the drop's id, never shows a withdrawn or
// unavailable drop's picture or words, works offline from what the phone kept, and opens the drop in YuhVids.
import { describe, expect, it } from 'vitest';
import { cleanCountries, dropLabel, loadDrop, onDropRequest, openDrop, viewOf, type DropSummary } from '../src/drops';
import type { AppSession } from '../src/session';

const drop: DropSummary = {
  id: 'drp_1',
  code: 'K7M2QX9A',
  kind: 'yuhhop',
  countries: ['gh', 'JP', 'GH', 'nowhere'],
  title: 'Cooking jollof together',
  starter: { userId: 'usr_ama', displayName: 'Ama Mensah', username: 'ama.mensah' },
  still: 'vid_1',
  seconds: 312,
  parts: 4,
  available: true,
};

function fake(me: string, answer: unknown, kept: unknown = null) {
  const store = new Map<string, unknown>();
  return {
    store,
    session: {
      getSnapshot: () => ({ me: { userId: me } }),
      api: { get: async () => answer },
      keep: async (k: string, v: unknown) => void store.set(k, v),
      kept: async () => kept,
    } as unknown as AppSession,
  };
}

describe('the drop card door', () => {
  it('shows a drop with its countries once each, in order', () => {
    const v = viewOf(drop);
    expect(v.state).toBe('ready');
    if (v.state === 'ready') expect(v.drop.countries).toEqual(['GH', 'JP']);
    expect(cleanCountries(['xk', 'XK', '12'])).toEqual(['XK']);
  });
  it('never shows a withdrawn or hidden drop', () => {
    expect(viewOf({ ...drop, reason: 'withdrawn', available: false })).toEqual({ state: 'gone', reason: 'withdrawn' });
    expect(viewOf({ ...drop, available: false, reason: 'not-visible' })).toEqual({ state: 'gone', reason: 'unavailable' });
    expect(viewOf({ ...drop, kind: 'tv' as never })).toEqual({ state: 'gone', reason: 'unavailable' });
    expect(viewOf(null)).toEqual({ state: 'gone', reason: 'unavailable' });
  });
  it('loads from YuhShi and keeps a copy for offline', async () => {
    const f = fake('usr_one', { ok: true, status: 200, data: drop });
    const v = await loadDrop(f.session, 'drp_1', true);
    expect(v.state).toBe('ready');
    expect(f.store.get('drop:drp_1')).toMatchObject({ id: 'drp_1' });
  });
  it('says gone for 404 and withdrawn for 410, and forgets the copy', async () => {
    const a = fake('usr_two', { ok: false, status: 404, kind: 'refused', message: null });
    expect(await loadDrop(a.session, 'drp_2', true)).toEqual({ state: 'gone', reason: 'unavailable' });
    expect(a.store.get('drop:drp_2')).toBeNull();
    const b = fake('usr_two', { ok: false, status: 410, kind: 'refused', message: null });
    expect(await loadDrop(b.session, 'drp_3', true)).toEqual({ state: 'gone', reason: 'withdrawn' });
  });
  it('works offline from the kept copy, or says it is offline', async () => {
    const off = { ok: false, status: 0, kind: 'offline', message: null };
    expect((await loadDrop(fake('usr_three', off, drop).session, 'drp_4', true)).state).toBe('ready');
    expect(await loadDrop(fake('usr_three', off, null).session, 'drp_5', true)).toEqual({ state: 'problem', offline: true });
  });
  it('never reuses another account\'s card', async () => {
    await loadDrop(fake('usr_a', { ok: true, status: 200, data: drop }).session, 'drp_6', true);
    const v = await loadDrop(fake('usr_b', { ok: false, status: 404, kind: 'refused', message: null }).session, 'drp_6');
    expect(v.state).toBe('gone');
  });
  it('reads the kind, the countries and the title to a screen reader', () => {
    const names: Record<string, string> = { GH: 'Ghana', JP: 'Japan' };
    expect(dropLabel({ ...drop, countries: ['GH', 'JP'] }, 'From a YuhHop', (c) => names[c] ?? c, 'Someone')).toBe('From a YuhHop. Ghana, Japan. Cooking jollof together');
    expect(dropLabel({ ...drop, title: null, starter: null, countries: [] }, 'From a YuhGo', (c) => c, 'Someone')).toBe('From a YuhGo. Someone');
  });
  it('opens a drop asked for before YuhVids is ready', () => {
    openDrop('drp_7');
    const got: string[] = [];
    const off = onDropRequest((id) => got.push(id));
    expect(got).toEqual(['drp_7']);
    openDrop('drp_8');
    expect(got).toEqual(['drp_7', 'drp_8']);
    off();
  });
});

/** A mini app shown to everyone in a G-YuhGo (session M3; registers/store.v1.json together), with two phones in one call. */
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppTogetherNote } from '../src/components/AppTogetherNote';
import { CallAppsSheet } from '../src/components/CallApps';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { useAppTogether, type AppLink } from '../src/together';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const slow = { timeout: 8000 };
const install = { allowed: [], toAsk: [], openedAt: '2026-12-22T10:00:00.000Z', ended: false, endsAt: null, trialUntil: null, mayUse: true, paidUntil: null, orderId: null, fromFamily: false, shared: false, team: null };
const app = (has: boolean) => ({ id: 'app_1', name: 'PhraseQuest', line: 'A phrase game', kind: 'mini-app', category: 'learning', uses: ['languages'], together: 'everyone', running: true, offReason: null, price: null, stars: null, reviews: null, has, mine: false, icon: null, lite: true, install: has ? install : null });

/** The server's part as apps/api/src/store/together.ts answers it, and a call that carries messages between its people. */
function call() {
  let shown: { id: string; by: string; seats: Map<string, number> } | null = null;
  const phones = new Map<string, Set<(raw: string, from: string) => void>>();
  const sent: string[] = [];
  const linkOf = (me: string): AppLink => ({
    send: (raw) => { sent.push(raw); for (const [who, fns] of phones) if (who !== me) fns.forEach((f) => f(raw, me)); },
    listen: (fn) => { const s = phones.get(me) ?? new Set(); s.add(fn); phones.set(me, s); return () => void s.delete(fn); },
  });
  const view = (me: string) => shown && { id: shown.id, app: { id: 'app_1', name: 'PhraseQuest' }, by: shown.by, mayStop: me === shown.by, needsApp: false, seat: shown.seats.get(me) ?? null, people: shown.seats.has(me) ? [...shown.seats].map(([userId, seat]) => ({ userId, seat })) : [] };
  const server = (me: string, what: string): unknown => {
    if (what === 'POST ') shown = { id: 'shn_1', by: me, seats: new Map([[me, 1]]) };
    if (what === 'POST /join') shown!.seats.set(me, shown!.seats.size + 1);
    if (what === 'POST /leave' && shown) { shown.seats.delete(me); if (!shown.seats.size) shown = null; }
    if (what === 'POST /stop') shown = null;
    return { shown: view(me) };
  };
  return { linkOf, server, sent };
}
async function phone(c: ReturnType<typeof call>, me: string, has: boolean) {
  const api = fakeApi();
  api.signedIn = true;
  const plain = api.handle.bind(api);
  const asked: string[] = [];
  api.handle = async (url, init) => {
    const path = new URL(url).pathname;
    const key = `${init?.method ?? 'GET'} ${path}`;
    asked.push(key);
    const answer = path.startsWith('/v1/store/together/rom_1') ? c.server(me, `${init?.method ?? 'GET'} ${path.slice('/v1/store/together/rom_1'.length)}`)
      : key === 'GET /v1/store/mine' ? { items: has ? [app(true)] : [] } : key === 'GET /v1/store/apps/app_1' ? { app: app(has) } : key.startsWith('POST /v1/store/apps/app_1/') ? {} : null;
    return answer ? new Response(JSON.stringify({ ok: true, ...answer }), { status: 200, headers: { 'content-type': 'application/json' } }) : plain(url, init);
  };
  const platform = fakeDevice(api, { prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(platform, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  const link = c.linkOf(me);
  function Call() {
    const apps = useAppTogether('rom_1', link);
    const [open, setOpen] = useState(false);
    return (
      <>
        <button data-testid="mini-apps" onClick={() => setOpen(true)} />
        <AppTogetherNote apps={apps} nameOf={(id) => (id === 'usr_ama' ? 'Ama' : 'Kofi')} hidden={open} onJoined={() => setOpen(true)} />
        <CallAppsSheet open={open} onClose={() => setOpen(false)} together={apps} nameOf={(id) => (id === 'usr_ama' ? 'Ama' : 'Kofi')} />
      </>
    );
  }
  const box = document.createElement('div');
  document.body.append(box);
  render(<SafeAreaProvider><AppProvider platform={platform} session={session} initial={readSettings(platform)}><ThemeProvider preference="light" direction="ltr"><Call /></ThemeProvider></AppProvider></SafeAreaProvider>, { container: box });
  return { asked, own: within(box) };
}
/** What the app in a frame hears, and asking as that app. */
function appIn(frame: HTMLIFrameElement) {
  const heard: Record<string, unknown>[] = [];
  frame.contentWindow!.postMessage = ((m: Record<string, unknown>) => void heard.push(m)) as typeof window.postMessage;
  const say = (m: object) => window.dispatchEvent(new MessageEvent('message', { data: { yuhshi: 1, ...m }, source: frame.contentWindow }));
  say({ here: 1 });
  return { heard, say, state: () => [...heard].reverse().map((m) => m.together as { state?: unknown } | undefined).find((t) => t?.state)?.state };
}
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('[data-testid="store-frame"]')];
const one = (id: string) => waitFor(() => { const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`); if (!e) throw new Error(`no ${id}`); return e; }, slow);

describe('a mini app shown to everyone', () => {
  it('goes from one phone to the other: the line, Join, the same thing on both, and nothing saved for someone without it', async () => {
    const c = call();
    const ama = await phone(c, 'usr_ama', true);
    const kofi = await phone(c, 'usr_kofi', false);
    fireEvent.click(ama.own.getByTestId('mini-apps'));
    fireEvent.click(await one('store-app-app_1'));
    fireEvent.click(await one('call-app-together'));
    expect((await one('call-app-together-how')).textContent).toContain('only as Person 1, 2 and 3');
    const mine = appIn(frames()[0]!);
    expect(mine.heard.some((m) => 'together' in m)).toBe(false);
    fireEvent.click(await one('call-app-show'));
    // Kofi's phone reads it at once: the message only says "look", the server says what.
    expect((await kofi.own.findByTestId('app-together-join', {}, slow)).getAttribute('aria-label')).toContain('is showing'); // a narrow screen: one row, the whole line read out
    await waitFor(() => expect(mine.heard.some((m) => (m.hello as { together?: boolean } | undefined)?.together)).toBe(true), slow);
    mine.say({ id: 7, use: 'together', write: { set: ['round', 3] } });
    fireEvent.click(kofi.own.getByTestId('app-together-join'));
    await waitFor(() => expect(frames()).toHaveLength(2), slow);
    const his = appIn(frames()[1]!);
    await waitFor(() => expect(his.state()).toEqual({ round: 3 }), slow);
    his.say({ id: 1, use: 'together', write: { set: ['round', 4] } });
    await waitFor(() => expect(mine.state()).toEqual({ round: 4 }), slow);
    // Without the app nothing is asked of the server for it, and it is told no.
    his.say({ id: 2, use: 'save', write: { a: 1 } });
    await waitFor(() => expect(his.heard).toContainEqual({ yuhshi: 1, id: 2, ok: false, why: 'not-allowed' }), slow);
    expect(kofi.asked.some((k) => k.endsWith('/use') || k.endsWith('/opened'))).toBe(false);
    // Nothing either app hears, or that travels, names a person.
    expect(JSON.stringify([mine.heard, his.heard, c.sent])).not.toMatch(/usr_|Ama|Kofi/);
  }, 40000);

  it('Not now hides the line for this person only, keeps it in Mini apps, and tells nobody', async () => {
    const c = call();
    c.server('usr_ama', 'POST ');
    const kofi = await phone(c, 'usr_kofi', false);
    fireEvent.click(await kofi.own.findByTestId('app-together-not-now', {}, slow));
    expect(kofi.own.queryByTestId('app-together')).toBeNull();
    expect(kofi.asked.filter((k) => k.startsWith('POST'))).toEqual([]);
    expect(c.sent).toEqual([]);
    fireEvent.click(kofi.own.getByTestId('mini-apps'));
    expect((await one('call-apps-shown')).textContent).toContain('PhraseQuest');
  }, 20000);

  it('stopped for everyone closes every copy, and says so in one line', async () => {
    const c = call();
    c.server('usr_ama', 'POST ');
    const kofi = await phone(c, 'usr_kofi', false);
    fireEvent.click(await kofi.own.findByTestId('app-together-join', {}, slow));
    await one('store-frame');
    fireEvent.click(await one('call-app-together'));
    await one('call-app-together-how');
    expect(document.querySelector('[data-testid="call-app-stop"]')).toBeNull();
    c.server('usr_ama', 'POST /stop');
    c.linkOf('usr_ama').send(JSON.stringify({ v: 1, id: '', k: 'look' }));
    await waitFor(() => expect(frames()).toHaveLength(0), slow);
    await waitFor(() => expect(document.body.textContent).toContain('is no longer shown'), slow);
  }, 20000);
});

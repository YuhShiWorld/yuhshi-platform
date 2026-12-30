/** Someone's profile, first messages and one's own modes (registers/profile-modes.v1.json; owner, 2026-12-29). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../src/App';
import { openPerson } from '../src/person';
import { chooseFromAddress } from '../src/thing-address';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const ID = 'usr_ama1';
const PROFILE = { person: { userId: ID, displayName: 'Ama Mensah', username: 'ama', country: 'GH' }, self: false, private: false, closed: false, state: 'here', away: null, keepsUp: false, withYou: false, asked: false, asksYou: false, write: 'no', call: false, languages: ['en'], lists: false, collections: false, videos: false };
const MODE = { state: 'here', reach: [], asks: [], mode: { private: false, state: 'here', until: null, reason: null, week: null, reach: [], parts: { country: 'everyone', languages: 'everyone', lists: 'everyone', collections: 'everyone' } } };
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    if (key in answers) return new Response(JSON.stringify(answers[key] ? { ok: true, ...(answers[key] as object) } : { ok: false, code: 'notFound', message: 'Not here' }), { status: answers[key] ? 200 : 404, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } });
  render(<App platform={device} />);
  return { asked, device };
}
const at = `GET /v1/profiles/${ID}`;
const slow = { timeout: 20000 };

describe('someone’s profile', () => {
  it('opens from its address and from anywhere, and offers only what works', async () => {
    chooseFromAddress('discover.person', `?id=${ID}`);
    start('/person', { [at]: PROFILE });
    expect((await screen.findByTestId('person-how', {}, slow)).textContent).toContain('once Ama keeps up with you');
    expect(screen.queryByTestId('person-write')).toBeNull();
    expect(screen.queryByTestId('person-call')).toBeNull();
    expect(screen.getByTestId('person-keep-up').textContent).toBe('Keep up');
    cleanup();
    start('/home', { [at]: { ...PROFILE, keepsUp: true, withYou: true, write: 'yes', call: true } });
    await screen.findByTestId('home-top', {}, slow).catch(() => undefined);
    act(() => openPerson({ userId: ID }));
    expect(await screen.findByTestId('person-call', {}, slow)).toBeTruthy();
    expect(screen.getByTestId('person-relation').textContent).toBe('You keep up with each other');
    expect(screen.getByTestId('person-write').textContent).toBe('Message');
  });
  it('asks a private profile, takes it back, and shows nothing more until a yes', async () => {
    chooseFromAddress('discover.person', `?id=${ID}`);
    const { asked } = start('/person', { [at]: { ...PROFILE, private: true, closed: true } });
    expect((await screen.findByTestId('person-closed', {}, slow)).textContent).toContain('This profile is private');
    const button = screen.getByTestId('person-keep-up');
    expect(button.textContent).toBe('Ask to keep up');
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('person-keep-up').textContent).toBe('Asked'));
    fireEvent.click(screen.getByTestId('person-keep-up'));
    await waitFor(() => expect(screen.getByTestId('person-keep-up').textContent).toBe('Ask to keep up'));
    await waitFor(() => expect(asked.filter((a) => a.key === 'POST /v1/ops').flatMap((a) => (a.body.ops as { type: string }[]).map((o) => o.type))).toEqual(expect.arrayContaining(['keep_up.started'])), slow);
  });
  it('answers someone who asks, and one that isn’t there says so without telling why', async () => {
    chooseFromAddress('discover.person', `?id=${ID}`);
    const { asked } = start('/person', { [at]: { ...PROFILE, asksYou: true }, [`POST /v1/me/keep-asks/${ID}`]: MODE });
    fireEvent.click(await screen.findByTestId('person-ask-no', {}, slow));
    await waitFor(() => expect(asked.find((a) => a.key === `POST /v1/me/keep-asks/${ID}`)?.body).toEqual({ yes: false }));
    expect((await screen.findByTestId('person-note')).textContent).toContain('isn’t told');
    cleanup();
    chooseFromAddress('discover.person', `?id=${ID}`);
    start('/person', { [at]: null });
    expect((await screen.findByTestId('person-missing', {}, slow)).textContent).not.toMatch(/block|hidden|private/i);
  });
});

describe('profile and availability', () => {
  it('needs a length before someone is unavailable, and says it', async () => {
    const { asked } = start('/settings/profile-and-availability', { 'GET /v1/me/profile-mode': MODE, 'PUT /v1/me/profile-mode': { ...MODE, state: 'away', mode: { ...MODE.mode, state: 'away' } } });
    fireEvent.click(await screen.findByTestId('pmode-state-away', {}, slow));
    fireEvent.click(screen.getByTestId('pmode-apply'));
    expect((await screen.findByTestId('pmode-length-error')).textContent).toContain('for how long');
    expect(asked.some((a) => a.key.startsWith('PUT'))).toBe(false);
  });
  it('says what changes before a profile becomes private, and does it after a yes', async () => {
    const { asked } = start('/settings/profile-and-availability', { 'GET /v1/me/profile-mode': MODE, 'PUT /v1/me/profile-mode': { ...MODE, mode: { ...MODE.mode, private: true } } });
    fireEvent.click(await screen.findByTestId('pmode-who-private', {}, slow));
    fireEvent.click(screen.getByTestId('pmode-apply'));
    expect((await screen.findByTestId('pmode-apply-needs-attention')).textContent).toContain('only for people who keep up with you');
    expect(asked.some((a) => a.key.startsWith('PUT'))).toBe(false);
    fireEvent.click(screen.getByTestId('pmode-apply-needs-seen'));
    fireEvent.click(screen.getByTestId('pmode-apply'));
    await waitFor(() => expect(asked.find((a) => a.key === 'PUT /v1/me/profile-mode')?.body).toEqual({ private: true }));
    expect(await screen.findByTestId('pmode-saved')).toBeTruthy();
    expect(screen.getByTestId('pmode-now-who').textContent).toContain('private');
  });
  it('names what goes on before someone hides', async () => {
    const going = { items: [{ kind: 'work', id: 'wjb_1', title: 'A logo for a bakery', with: 'Ben Okoro', at: null }, { kind: 'lesson', id: 'tls_1', title: null, with: 'Chi Eze', at: '2027-01-08T17:00:00.000Z' }], more: true };
    start('/settings/profile-and-availability', { 'GET /v1/me/profile-mode': MODE, 'GET /v1/me/profile-mode/goes-on': going });
    fireEvent.click(await screen.findByTestId('pmode-state-hidden', {}, slow));
    const list = await screen.findByTestId('pmode-goes-on');
    expect(list.textContent).toContain('A logo for a bakery');
    expect(list.textContent).toContain('Work with Ben Okoro');
    expect(list.textContent).toContain('Lesson with Chi Eze');
    expect(list.textContent).toContain('And more like these.');
    fireEvent.click(screen.getByTestId('pmode-state-away'));
    expect(screen.queryByTestId('pmode-goes-on')).toBeNull();
  });
});

/** A person's picture that opens nothing needs its reason here (rule "profiles"). */
const NO_DOOR: Record<string, string> = {
  'components/ProfileHeader.tsx': 'your own', 'components/ChatBar.tsx': 'your own', 'components/SignsSheet.tsx': 'an example', 'screens/Picture.tsx': 'your own',
  'components/YarnReplies.tsx': 'a row that opens the chat with that person', 'components/SearchResults.tsx': 'the row opens the profile', 'screens/Person.tsx': 'the profile itself', 'screens/ProfileModes.tsx': 'the row opens the profile',
  'calls/IncomingParts.tsx': 'a ringing call', 'calls/IncomingFull.tsx': 'a ringing call', 'calls/LockedCall.tsx': 'over a locked phone', 'screens/Yuhshi.tsx': 'a first meeting: who someone is comes with the YuhShi', 'components/PersonDoor.tsx': 'the door',
};
it('every picture of a person opens their profile, or says why not', () => {
  const root = join(__dirname, '../src');
  const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith('.tsx') ? [join(dir, f.name)] : []));
  const bad = files('.').filter((f) => /<Avatar\s/.test(readFileSync(join(root, f), 'utf8')) && !/PersonDoor/.test(readFileSync(join(root, f), 'utf8')) && !NO_DOOR[f]);
  expect(bad).toEqual([]);
});

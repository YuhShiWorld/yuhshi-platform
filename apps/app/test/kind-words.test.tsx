/** Kind Words in YuhChat (registers/kind-words.v1.json; owner, 2026-12-29): the warning, the pause, the cover. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { words } from '@yuhshi/i18n';
import type { WordKey } from '@yuhshi/i18n';
import { kindWords as K } from '@yuhshi/registers/kind-words';
import { App } from '../src/App';
import { coverFor } from '../src/kind-words';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
// Each chat has its own person: what waits to be sent stays on the phone between tests.
let n = 10;
const person = () => ({ userId: `usr_01HZZZZZZZZZZZZZZZZZZZZZ${++n}`, username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH' });
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const slow = { timeout: 20000 };

async function chat(messages: object[], kind: object = {}) {
  const KOFI = person();
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  const json = (x: object) => new Response(JSON.stringify({ ok: true, ...x }), { status: 200, headers: { 'content-type': 'application/json' } });
  const asked: Array<{ path: string; body: unknown }> = [];
  api.handle = async (url, init) => {
    const path = new URL(url).pathname;
    if (!path.startsWith('/v1/chat')) return plain(url, init);
    asked.push({ path: `${init?.method ?? 'GET'} ${path}`, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/v1/chat/list') return json({ unread: false, chats: [{ person: KOFI, unread: false, last: { id: 'msg_1', mine: false, at: at(5), removed: false, words: 'You idiot', what: 'words' } }] });
    if (path.endsWith('/kind')) return json({ fine: false, theirs: false, warned: null, ...kind });
    if (path === `/v1/chat/with/${KOFI.userId}`) return json({ person: KOFI, canWrite: true, translates: false, more: false, messages });
    return json({ people: [KOFI], doing: null, newest: null, sign: null });
  };
  render(<App platform={fakeDevice(api, { path: '/chat', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  const row = await screen.findByTestId(`chat-row-${KOFI.userId}`, {}, slow);
  return { asked, row };
}
const write = (x: string) => {
  fireEvent.focus(screen.getByTestId('chat-words'));
  fireEvent.change(screen.getByTestId('chat-words'), { target: { value: x } });
  fireEvent.click(screen.getByTestId('chat-send'));
};

describe('the person who writes', () => {
  it('is told the rule and what happens next, and writing pauses when it goes on; nothing about it is sent', async () => {
    const { asked, row } = await chat([]);
    fireEvent.click(row);
    await screen.findByTestId('chat-words', {}, slow);
    await waitFor(() => expect(asked.some((a) => a.path.endsWith('/kind'))).toBe(true));
    write('You idiot');
    expect((await screen.findByTestId('chat-kind-sheet')).textContent).toMatch(/Bullying and insults.*arrives covered.*Kofi can report it/);
    // Change it: nothing goes, and the words are still there.
    fireEvent.click(screen.getByTestId('chat-kind-edit'));
    expect((screen.getByTestId('chat-words') as HTMLTextAreaElement).value).toBe('You idiot');
    for (const next of [/arrives covered/, /The next one pauses writing to Kofi for 10 minutes/, /writing to Kofi pauses for 10 minutes/]) {
      write('You idiot');
      expect((await screen.findByTestId('chat-kind-next')).textContent).toMatch(next);
      fireEvent.click(screen.getByTestId('chat-kind-send'));
    }
    expect((await screen.findByTestId('chat-paused')).textContent).toMatch(/Writing to Kofi is paused until/);
    expect(screen.queryByTestId('chat-words')).toBeNull();
    // Taking the last one back ends the pause.
    fireEvent.click(screen.getAllByTestId(/^chat-undo-/).at(-1)!);
    await screen.findByTestId('chat-words');
    expect(asked.filter((a) => JSON.stringify(a.body ?? '').includes('idiot') && !a.path.endsWith('/messages'))).toEqual([]);
  }, 20_000);
  it('can take calmer words and get their own back', async () => {
    const { row } = await chat([]);
    fireEvent.click(row);
    await screen.findByTestId('chat-words', {}, slow);
    write('You idiot');
    fireEvent.click(await screen.findByTestId('chat-kind-calm'));
    expect((screen.getByTestId('chat-words') as HTMLTextAreaElement).value).toBe('That hurt me.');
    fireEvent.click(screen.getByTestId('chat-kind-back'));
    expect((screen.getByTestId('chat-words') as HTMLTextAreaElement).value).toBe('You idiot');
  }, 20_000);
  it('can’t send them anyway while a Warning runs, and isn’t asked when the other one said it is fine', async () => {
    const one = await chat([], { warned: '2099-01-05T10:00:00.000Z' });
    fireEvent.click(one.row);
    await screen.findByTestId('chat-words', {}, slow);
    await waitFor(() => {
      write('You idiot');
      expect(screen.getByTestId('chat-kind-next').textContent).toMatch(/gave you a warning/);
    }, slow);
    expect(screen.queryByTestId('chat-kind-send')).toBeNull();
    cleanup();
    window.history.replaceState(null, '', '/');
    const two = await chat([], { theirs: true });
    fireEvent.click(two.row);
    await screen.findByTestId('chat-words', {}, slow);
    await waitFor(() => expect(two.asked.some((a) => a.path.endsWith('/kind'))).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    write('You idiot');
    expect(screen.queryByTestId('chat-kind')).toBeNull();
    write('I will kill you');
    expect((await screen.findByTestId('chat-kind-sheet')).textContent).toMatch(/Threats/);
  }, 30_000);
});

describe('the person who reads', () => {
  it('sees the rule first, in the list too, and chooses; several in a day bring a way out', async () => {
    const theirs = (n: number, x: string) => ({ id: `msg_${n}`, mine: false, at: at(10 - n), words: x });
    const { row } = await chat([theirs(1, 'You idiot'), theirs(2, 'You are pathetic'), theirs(3, 'I will kill you'), theirs(4, 'See you on Friday')]);
    expect(row.textContent).toContain('Covered message');
    expect(row.textContent).not.toContain('idiot');
    fireEvent.click(row);
    const first = await screen.findByTestId('chat-covered-msg_1', {}, slow);
    expect(screen.getByTestId('chat-messages').textContent).not.toMatch(/idiot|pathetic|kill/);
    expect(screen.getByTestId('chat-messages').textContent).toContain('See you on Friday');
    expect(screen.getByTestId('chat-covered-msg_3-help')).toBeTruthy();
    expect(screen.getByTestId('chat-care')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chat-covered-msg_1-show'));
    expect(first.isConnected).toBe(false);
    expect(screen.getByTestId('chat-messages').textContent).toContain('You idiot');
    // Report starts with the reason the rule leads to.
    fireEvent.click(screen.getByTestId('chat-covered-msg_3-report'));
    expect((await screen.findByTestId('chat-report-reason-threat')).getAttribute('aria-checked')).toBe('true');
  }, 20_000);
  it('decides what is covered', () => {
    expect(coverFor('You idiot', {})?.rule).toBe('B1');
    expect(coverFor('You idiot', { fine: true })).toBeNull();
    expect(coverFor('I will kill you', { fine: true })?.rule).toBe('T1');
    expect(coverFor('You idiot', { cover: false })).toBeNull();
    expect(coverFor('oh shit, the bus', {})).toBeNull();
    expect(coverFor('oh shit, the bus', { mask: true })?.rule).toBe('L1');
  });
});

it('every rule and every step has its words, in both languages', () => {
  for (const lang of ['en', 'ar']) {
    const w = words(lang);
    for (const r of K.rules) expect(w.t(`kw.rule.${r.id}` as WordKey)).not.toMatch(/^kw\./);
    for (const s of K.people.lines) expect(w.t(`kw.people.${s}` as WordKey)).not.toMatch(/^kw\./);
  }
  for (const r of K.rules) expect(words('en').t(`kw.rule.${r.id}` as WordKey)).toBe(r.words.en);
});

/** Broken rules and what follows, as the person sees them (registers/violations.v1.json; owner, 2026-12-29). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { forgetStatus } from '../src/account-status';
import { setUnread } from '../src/dots';
import { TabShown, useWritingBar, useWritingBarShown } from '../src/typing';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  forgetStatus();
});
const slow = { timeout: 8000 };
const until = new Date(Date.now() + 7 * 864e5).toISOString();
const GOOD = { standing: 'good', decisions: [], off: [], counts: {}, limit: null };
const WARNED = {
  id: 'dcs_1', outcome: 'warning', words: '', rule: 'no-harassment', decidedAt: new Date().toISOString(), until, appealUntil: new Date(Date.now() + 30 * 864e5).toISOString(), track: 'community', number: 1, counting: true,
  what: 'comment', its: 'You’re an idiot', taken: true, seen: false, lesson: true, next: { outcome: 'limit', days: 1, limits: ['comments'], closing: false },
};
function start(path: string, first: object) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const now = { status: first };
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    if (key === 'GET /v1/me/decisions') return new Response(JSON.stringify({ ok: true, ...now.status }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (key.startsWith('POST /v1/me/decisions/')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } })} />);
  return { asked, now };
}

describe('a broken rule', () => {
  it('comes up by itself while YuhShi is open: what it was, the rule, what follows and what comes next', async () => {
    const { asked, now } = start('/home', GOOD);
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/me/decisions')).toBe(true), slow);
    expect(screen.queryByTestId('violation-window')).toBeNull();
    now.status = { ...GOOD, standing: 'warned', counts: { community: 1 }, decisions: [WARNED] };
    act(() => setUnread(0));
    act(() => setUnread(3));
    const words = (await screen.findByTestId('violation-window', {}, slow)).textContent!;
    expect(words).toContain('You’re an idiot');
    expect(words).toContain('No harassment or bullying');
    expect(words).toContain('A warning');
    expect(words).toContain('off for 1 day');
    fireEvent.click(screen.getByTestId('violation-ok'));
    await waitFor(() => expect(asked.some((a) => a.key === 'POST /v1/me/decisions/dcs_1/seen')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('violation-ok')).toBeNull(), slow);
  });
  it('takes an appeal from the window itself', async () => {
    const { asked } = start('/home', { ...GOOD, standing: 'warned', decisions: [WARNED] });
    fireEvent.click(await screen.findByTestId('violation-disagree', {}, slow));
    fireEvent.click(await screen.findByTestId('appeal-send-dcs_1'));
    await waitFor(() => expect(asked.filter((a) => a.key === 'POST /v1/ops').flatMap((a) => (a.body.ops as { type: string }[]).map((o) => o.type))).toContain('appeal.filed'), slow);
  });
  it('says how the account stands, and the lesson takes only the right answer', async () => {
    const { asked } = start('/settings/safety/decisions', { ...GOOD, standing: 'warned', counts: { community: 1 }, decisions: [{ ...WARNED, seen: true }] });
    fireEvent.click(await screen.findByTestId('decision-dcs_1', {}, slow));
    fireEvent.click(await screen.findByTestId('decision-lesson'));
    fireEvent.click(await screen.findByTestId('lesson-send'));
    expect(asked.some((a) => a.key.endsWith('/learned'))).toBe(false);
    fireEvent.click(screen.getByTestId('lesson-answer-ok'));
    fireEvent.click(screen.getByTestId('lesson-send'));
    expect(await screen.findByTestId('lesson-problem')).toBeTruthy();
    expect(asked.some((a) => a.key.endsWith('/learned'))).toBe(false);
    fireEvent.click(screen.getByTestId('lesson-answer-breaks'));
    fireEvent.click(screen.getByTestId('lesson-send'));
    await waitFor(() => expect(asked.find((a) => a.key.endsWith('/learned'))?.body).toEqual({ answer: 'breaks' }));
  });
});

describe('a writing bar in a tab behind', () => {
  it('never keeps the bottom bar away or an alert waiting on the tab in front', () => {
    const Bar = () => (useWritingBar(), null);
    const Foot = () => <p data-testid="foot">{useWritingBarShown() ? 'away' : 'there'}</p>;
    const at = (shown: boolean) => <><Foot /><TabShown.Provider value={shown}><Bar /></TabShown.Provider></>;
    const { rerender } = render(at(true));
    expect(screen.getByTestId('foot').textContent).toBe('away');
    rerender(at(false));
    expect(screen.getByTestId('foot').textContent).toBe('there');
    rerender(at(true));
    expect(screen.getByTestId('foot').textContent).toBe('away');
  });
});

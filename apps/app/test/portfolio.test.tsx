/** A portfolio in the app: a piece is written and saved, words typed without a connection come back, and someone else's opens in its own service. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import '../src/lanes/m5';
import { chooseFromAddress } from '../src/thing-address';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const typeIn = (el: HTMLElement, value: string) => fireEvent.change(el.matches('input, textarea') ? el : el.querySelector('input, textarea')!, { target: { value } });
const MINE = { ageChecked: true, portfolio: { line: '', about: '', kinds: [], audience: 'me', onSite: false, wordsOff: null, link: null }, pieces: [] as unknown[] };
const PIECE = { id: 'pfp_1', title: 'Labels for a honey maker', about: '', part: 'The drawings', year: 2025, off: null, shown: false, pictures: [], thing: null };
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    if (key in answers) return new Response(JSON.stringify(answers[key] ? { ok: true, ...(answers[key] as object) } : { ok: false }), { status: answers[key] ? 200 : 503, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } });
  render(<App platform={device} />);
  return { asked, device };
}

describe('your portfolio', () => {
  it('starts seen by nobody else, and saves a piece with what was typed', async () => {
    const { asked } = start('/profile/portfolio', { 'GET /v1/portfolios/mine': MINE, 'POST /v1/portfolios/pieces': { ...MINE, pieces: [PIECE], added: 'pfp_1' } });
    fireEvent.click(await screen.findByTestId('pf-add'));
    typeIn(await screen.findByTestId('piece-title'), PIECE.title);
    typeIn(screen.getByTestId('piece-part-field'), PIECE.part);
    fireEvent.click(screen.getByTestId('piece-year-menu'));
    fireEvent.click(screen.getByTestId('piece-year-y-2025'));
    fireEvent.click(screen.getByTestId('piece-save'));
    await waitFor(() => expect(asked.find((a) => a.key === 'POST /v1/portfolios/pieces')?.body).toEqual({ title: PIECE.title, part: PIECE.part, year: '2025', about: '' }));
  });
  it('says why a piece isn’t shown, and changes who can see it in one tap', async () => {
    const { asked } = start('/profile/portfolio', { 'GET /v1/portfolios/mine': { ...MINE, pieces: [PIECE, { ...PIECE, id: 'pfp_2', off: 'not-theirs' }] }, 'PUT /v1/portfolios/mine': { ...MINE, portfolio: { ...MINE.portfolio, audience: 'connected' }, pieces: [PIECE] } });
    expect((await screen.findByTestId('pf-state-pfp_1')).textContent).toContain('Add a picture');
    expect(screen.getByTestId('pf-state-pfp_2').textContent).toContain('someone else’s work');
    expect(screen.queryByTestId('pf-site')).toBeNull();
    fireEvent.click(screen.getByTestId('pf-audience-connected'));
    await waitFor(() => expect(asked.find((a) => a.key === 'PUT /v1/portfolios/mine')?.body).toEqual({ audience: 'connected' }));
  });
  it('keeps what was typed until it is saved, and can start with no answer from the server', async () => {
    start('/profile/portfolio', { 'GET /v1/portfolios/mine': MINE });
    fireEvent.click(await screen.findByTestId('pf-add'));
    typeIn(await screen.findByTestId('piece-title'), 'A chair I mended');
    fireEvent.click(screen.getAllByRole('button', { name: /back/i })[0]!);
    fireEvent.click(await screen.findByTestId('pf-add'));
    expect(await screen.findByTestId('piece-draft')).toBeTruthy();
    const field = screen.getByTestId('piece-title');
    expect((field.matches('input, textarea') ? field : field.querySelector('input, textarea')!) as HTMLInputElement).toHaveProperty('value', 'A chair I mended');
  });
});

describe('someone’s portfolio', () => {
  it('opens a piece, and what is on YuhWork in YuhWork', async () => {
    chooseFromAddress('discover.portfolio', '?id=usr_9');
    const { asked } = start('/portfolio', { 'GET /v1/portfolios/usr_9': { portfolio: { userId: 'usr_9', by: { userId: 'usr_9', username: 'ama', displayName: 'Ama', country: 'GH' }, mine: false, line: 'I draw labels', about: '', kinds: ['design'], pieces: [{ ...PIECE, thing: { kind: 'service', id: 'wsv_1' } }] } } });
    fireEvent.click(await screen.findByTestId('piece-pfp_1'));
    fireEvent.click(await screen.findByTestId('piece-open'));
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/work/services/wsv_1')).toBe(true));
  });
});

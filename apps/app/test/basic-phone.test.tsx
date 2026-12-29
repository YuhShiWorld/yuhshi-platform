/** Settings › Basic phone (registers/basic-phone.v1.json; rule "basic-phone"; owner approved, 2026-12-25). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const slow = { timeout: 20000 };
const PATH = '/v1/me/basic-phone';
const none = { country: 'NG', ways: { dial: { number: '*384*98#', cost: 'free' }, text: null, call: null }, languages: [{ code: 'en', name: 'English' }], phone: null };
const phone = (over: object = {}) => ({ ...none, phone: { last2: '46', country: 'NG', linkedAt: '2026-12-12T10:00:00.000Z', lang: 'en', wants: ['messages', 'events'], stopped: false, locked: false, ...over } });
async function open(answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    const said = answers[`${init?.method ?? 'GET'} ${at}`];
    if (said === undefined) return plain(url, init);
    api.calls.push({ method: init?.method ?? 'GET', path: at, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const { status = 200, ...body } = said as { status?: number };
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  render(<App platform={fakeDevice(api, { path: '/settings/basic-phone', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return api;
}
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe('Settings › Basic phone', () => {
  it('shows the code to dial, then links a phone with the texted code and a phone code of its own', async () => {
    const answers: Record<string, unknown> = { [`GET ${PATH}`]: none, [`POST ${PATH}/start`]: { status: 202, codeId: 'cod_1', last2: '46' }, [`POST ${PATH}/finish`]: { status: 422, code: 'invalid', field: 'phoneCode', message: 'That is easy to guess. Choose 6 other digits.' } };
    const api = await open(answers);
    expect((await screen.findByTestId('basic-way-dial', {}, slow)).textContent).toContain('*384*98#');
    type('basic-number', '+234 803 123 4546');
    fireEvent.click(screen.getByTestId('basic-send'));
    await screen.findByTestId('basic-code', {}, slow);
    type('basic-code', '771204');
    type('basic-phone-code', '123456');
    fireEvent.click(screen.getByTestId('basic-finish'));
    await screen.findByText(/easy to guess/, {}, slow);
    answers[`POST ${PATH}/finish`] = phone();
    type('basic-phone-code', '402917');
    fireEvent.click(screen.getByTestId('basic-finish'));
    expect((await screen.findByTestId('basic-linked', {}, slow)).textContent).toContain('46');
    expect(api.calls.filter((c) => c.path.endsWith('/finish')).at(-1)?.body).toEqual({ codeId: 'cod_1', code: '771204', phoneCode: '402917', lang: 'en' });
  }, 20000);

  it('names are off until switched on, and after STOP one switch starts texts again', async () => {
    const answers: Record<string, unknown> = { [`GET ${PATH}`]: phone(), [`PUT ${PATH}`]: phone({ wants: ['messages', 'events', 'names'] }), [`DELETE ${PATH}`]: none };
    const api = await open(answers);
    const names = await screen.findByTestId('basic-want-names', {}, slow);
    expect(names.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(names);
    await waitFor(() => expect(api.calls.find((c) => c.method === 'PUT')?.body).toEqual({ wants: ['messages', 'events', 'names'] }), slow);
    fireEvent.click(screen.getByTestId('basic-unlink'));
    fireEvent.click(await screen.findByTestId('basic-unlink-yes', {}, slow));
    await screen.findByTestId('basic-link', {}, slow);
    cleanup();
    const again = await open({ [`GET ${PATH}`]: phone({ stopped: true, wants: ['phrase', 'messages'] }), [`PUT ${PATH}`]: phone({ wants: ['messages'] }) });
    await screen.findByTestId('basic-stopped', {}, slow);
    expect(screen.getByTestId('basic-want-phrase').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByTestId('basic-want-messages'));
    await waitFor(() => expect(again.calls.find((c) => c.method === 'PUT')?.body).toEqual({ wants: ['messages'], start: true }), slow);
    await waitFor(() => expect(screen.queryByTestId('basic-stopped')).toBeNull(), slow);
  }, 20000);
});

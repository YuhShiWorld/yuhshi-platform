/** YuhWork in the app (approved layout, 2026-12-08; registers/work.v1.json). */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { openWork } from '../src/work';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const AMA = { userId: 'usr_1', username: 'ama.designs', displayName: 'Ama Mensah', country: 'GH' };
const card = (over: object = {}) => ({ id: 'wsv_1', code: 'k7m2p9q4', category: 'translation', title: 'Twi and English, both ways', line: 'I translate letters, menus and subtitles.', from: 2000, days: 3, currency: 'USD', languages: ['en', 'ak'], picture: null, person: AMA, verified: true, mine: false, ...over });
const stage = (over: object = {}) => ({ id: 'wst_1', n: 1, title: 'First ideas', what: 'Three sketches', amount: 5000, days: 4, revisions: 1, revisionsLeft: 1, orderId: null, number: null, step: null, money: null, dueAt: null, late: false, newDueAt: null, cancelAsked: null, reviewUntil: null, payable: false, deliveries: [], ...over });
const job = (over: object = {}) => ({ id: 'wjb_1', serviceId: 'wsv_1', title: 'Logos with a story', category: 'design', brief: 'A logo for my bakery in Kigali, warm colours.', wantedDays: 14, budget: 15000, currency: 'USD', state: 'quoted', closedWhy: null, role: 'buyer', other: AMA, quoteNote: 'I can start on Monday.', quoteUntil: '2027-01-02T10:00:00.000Z', at: '2026-12-20T10:00:00.000Z', briefFiles: [], drafts: [], closedToWords: false, stages: [stage({ payable: true }), stage({ id: 'wst_2', n: 2, title: 'Final files', amount: 7000 })], notes: [{ id: 'n1', mine: true, by: 'buyer', event: 'asked', words: '', at: '2026-12-20T10:00:00.000Z' }, { id: 'n2', mine: false, by: 'seller', event: null, words: 'A round loaf in it?', at: '2026-12-20T11:00:00.000Z' }], ...over });
const seller = { ageChecked: true, rulesRead: true, asked: true, identity: true, payout: true, approved: true, paused: null, keepsPercent: 87 };

async function open(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    const said = answers[`${init?.method ?? 'GET'} ${at}`];
    if (said === undefined) return plain(url, init);
    api.calls.push({ method: init?.method ?? 'GET', path: at + new URL(url).search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const { status = 200, ...body } = said as { status?: number };
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return api;
}
const slow = { timeout: 5000 };
const HOME = { 'GET /v1/work': { items: [card(), card({ id: 'wsv_2', mine: true, verified: false })], more: false, yours: true, offers: false } };
async function openJob(over: object, more: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = { 'GET /v1/work/jobs': { jobs: [{ id: 'wjb_1', title: 'Logos with a story', category: 'design', state: 'agreed', closedWhy: null, step: 'delivered', late: false, role: 'buyer', other: AMA, movedAt: '2026-12-20T10:00:00.000Z', isNew: true }] }, 'GET /v1/work/jobs/wjb_1': { job: job(over) }, ...more };
  const api = await open('/work/mine', answers);
  fireEvent.click(await screen.findByTestId('work-job-wjb_1', {}, slow));
  await screen.findByTestId('work-state', {}, slow);
  return { api, answers };
}

describe('YuhWork', () => {
  it('matches the approved layout: the question, Offer a service, the kinds in order, and cards with two buttons', async () => {
    const api = await open('/work', HOME);
    const first = await screen.findByTestId('work-card-wsv_1', {}, slow);
    expect(screen.getByLabelText('What do you need done?')).toBeTruthy();
    expect(screen.getByTestId('work-offer').textContent).toContain('Offer a service');
    const kinds = ['Translation', 'Design', 'Tutoring', 'Writing', 'Music', 'Video'];
    const row = screen.getByTestId('work-kind').textContent!;
    expect(kinds.map((k) => row.indexOf(k))).toEqual([...kinds.map((k) => row.indexOf(k))].sort((a, b) => a - b));
    expect(api.calls.some((c) => c.path === '/v1/work?category=translation')).toBe(true);
    expect(first.textContent).toContain('Ama Mensah');
    expect(first.textContent).toContain('Translation · Ghana · Verified');
    expect(first.textContent).toContain('Ask for a quote');
    expect(first.textContent).not.toMatch(/rating|review|orders/i);
    // Nobody asks themselves.
    expect(screen.queryByTestId('work-ask-wsv_2')).toBeNull();
    // A search looks everywhere, not only in the chosen kind.
    fireEvent.change(screen.getByTestId('work-query'), { target: { value: 'logo' } });
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/work?q=logo')).toBe(true), slow);
  });

  it('asks with a brief, a time and an optional budget, and opens the work', async () => {
    const answers = { ...HOME, 'GET /v1/work/services/wsv_1': { service: { ...card(), about: 'Letters, menus and subtitles.', shown: true, pictures: [], openJob: null } }, 'POST /v1/work/services/wsv_1/ask': { jobId: 'wjb_1' }, 'GET /v1/work/jobs/wjb_1': { job: job({ state: 'asked', stages: [] }) } };
    const api = await open('/work', answers);
    fireEvent.click(await screen.findByTestId('work-ask-wsv_1', {}, slow));
    const brief = await screen.findByTestId('work-ask-brief', {}, slow);
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(screen.getByTestId('work-ask-send'));
    expect(await screen.findByTestId('work-ask-send-needs')).toBeTruthy();
    fireEvent.change(brief, { target: { value: 'Two menus from English to Twi, about one page each.' } });
    fireEvent.change(screen.getByTestId('work-ask-budget'), { target: { value: 'fifty' } });
    fireEvent.click(screen.getByTestId('work-ask-send'));
    expect(api.calls.some((c) => c.path.endsWith('/ask'))).toBe(false);
    fireEvent.change(screen.getByTestId('work-ask-budget'), { target: { value: '45.50' } });
    fireEvent.click(screen.getByTestId('work-ask-send'));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/ask'))?.body).toEqual({ brief: 'Two menus from English to Twi, about one page each.', wantedDays: null, budget: 4550 }), slow);
    expect((await screen.findByTestId('work-state', {}, slow)).textContent).toContain('Waiting for a quote');
  });

  it('a buyer sees the quote with its total, and pays the first stage through the one checkout', async () => {
    const { api } = await openJob({});
    expect(screen.getByTestId('work-stages').textContent).toContain('$50.00');
    expect(screen.getByTestId('work-total').textContent).toContain('$120.00');
    // The pay kind `work` is in the billing register (claude/patches/m3-work-pay.patch), so the button shows and nothing says "soon".
    expect(screen.getAllByTestId('work-pay')).toHaveLength(1);
    expect(screen.queryByTestId('work-pay-soon')).toBeNull();
    expect(screen.getByTestId('work-stages').textContent).not.toContain('You get');
    expect(screen.queryByTestId('work-quote-change')).toBeNull();
    // Saying no is asked about once more first.
    fireEvent.click(screen.getByTestId('work-stop'));
    expect(await screen.findByTestId('work-act-yes', {}, slow)).toBeTruthy();
    expect(api.calls.some((c) => c.path.endsWith('/stop'))).toBe(false);
  });

  it('after a delivery the buyer has everything, asks for changes, or reports a problem', async () => {
    const delivered = stage({ step: 'delivered', orderId: 'ord_1', money: 'held', reviewUntil: '2027-01-05T10:00:00.000Z', deliveries: [{ id: 'wdl_1', n: 1, words: 'Three ideas.', changes: null, at: '2026-12-22T10:00:00.000Z', files: [{ id: 'fil_1', name: 'Ideas.pdf', bytes: 120000, ext: 'pdf' }] }] });
    const after = { job: job({ state: 'agreed', stages: [{ ...delivered, step: 'in-progress', revisionsLeft: 0 }] }) };
    const { api } = await openJob({ state: 'agreed', quoteUntil: null, stages: [delivered] }, { 'POST /v1/work/stages/wst_1/changes': after });
    for (const t of ['work-received', 'work-changes', 'work-problem', 'work-file-get-fil_1']) expect(screen.getByTestId(t)).toBeTruthy();
    fireEvent.click(screen.getByTestId('work-changes'));
    fireEvent.change(await screen.findByTestId('work-act-words', {}, slow), { target: { value: 'A rounder loaf, please.' } });
    fireEvent.click(screen.getByTestId('work-act-yes'));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/changes'))?.body).toEqual({ words: 'A rounder loaf, please.' }), slow);
    await waitFor(() => expect(screen.queryByTestId('work-received')).toBeNull(), slow);
  });

  it('a seller starts, delivers and never sees the buyer’s buttons; giving money back is asked about first', async () => {
    const { api } = await openJob({ role: 'seller', state: 'agreed', stages: [stage({ step: 'in-progress', orderId: 'ord_1', dueAt: '2026-12-24T10:00:00.000Z', youGet: 4350, cancelAsked: 'The bakery opens later.' })] });
    expect(screen.getByTestId('work-stages').textContent).toContain('You get $43.50');
    expect(screen.queryByTestId('work-received')).toBeNull();
    fireEvent.click(screen.getByTestId('work-cancel-agree'));
    expect(await screen.findByTestId('work-act-yes', {}, slow)).toBeTruthy();
    expect(api.calls.some((c) => c.path.endsWith('/cancel'))).toBe(false);
    cleanup();
    await openJob({ role: 'seller', state: 'agreed', stages: [stage({ step: 'in-progress', orderId: 'ord_1', dueAt: '2026-12-24T10:00:00.000Z' })] });
    fireEvent.click(screen.getByTestId('work-deliver'));
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(await screen.findByTestId('work-act-yes', {}, slow));
    expect(await screen.findByTestId('work-act-yes-needs')).toBeTruthy();
  });

  it('a refused message comes back to be changed', async () => {
    await openJob({}, { 'POST /v1/work/jobs/wjb_1/words': { status: 422, code: 'invalid', field: 'words', message: 'Messages here can’t share links.' } });
    const box = screen.getByTestId('work-talk-bar') as HTMLTextAreaElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'See my-site.example' } });
    fireEvent.click(await screen.findByTestId('work-talk-send', {}, slow));
    await waitFor(() => expect((screen.getByTestId('work-talk-bar') as HTMLTextAreaElement).value).toBe('See my-site.example'), slow);
    expect(document.body.textContent).toContain('can’t share links');
  });

  it('a quote says what the seller keeps, and names each stage once there are several', async () => {
    const { api } = await openJob({ role: 'seller', state: 'asked', stages: [], quoteNote: null }, { 'GET /v1/work/offers': { seller, services: [] }, 'POST /v1/work/jobs/wjb_1/quote': { status: 422, code: 'invalid', field: 'stages.1.title', message: 'Give each stage a short name.' } });
    fireEvent.click(screen.getByTestId('work-quote-go'));
    fireEvent.change(await screen.findByTestId('work-q-0-price', {}, slow), { target: { value: '50' } });
    await waitFor(() => expect(screen.getByTestId('work-q-0').textContent).toContain('$43.50'), slow);
    expect(screen.queryByTestId('work-q-0-title')).toBeNull();
    fireEvent.click(screen.getByTestId('work-q-send'));
    expect(screen.getByTestId('work-q-0').textContent).toContain('Write a number');
    fireEvent.change(screen.getByTestId('work-q-0-days'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('work-q-add'));
    for (const [k, v] of [['0-title', 'First ideas'], ['1-price', '70'], ['1-days', '3']]) fireEvent.change(screen.getByTestId(`work-q-${k}`), { target: { value: v } });
    expect(screen.getByTestId('work-q-total').textContent).toContain('$120.00');
    fireEvent.click(screen.getByTestId('work-q-send'));
    await waitFor(() => expect(screen.getByTestId('work-q-1').textContent).toContain('Give each stage a short name'), slow);
    expect((api.calls.find((c) => c.path.endsWith('/quote'))!.body as { stages: object[] }).stages).toEqual([{ title: 'First ideas', what: '', amount: 5000, days: 4, revisions: 1 }, { title: '', what: '', amount: 7000, days: 3, revisions: 1 }]);
  });

  it('nobody offers a service before reading the rules, and the form says what is missing', async () => {
    const answers: Record<string, unknown> = { 'GET /v1/work/offers': { seller: { ...seller, rulesRead: false, approved: false, asked: false }, services: [] }, 'POST /v1/work/offers/rules': {} };
    const api = await open('/work/services', answers);
    fireEvent.click(await screen.findByTestId('work-rules-go', {}, slow));
    expect(api.calls.some((c) => c.path.endsWith('/rules'))).toBe(false);
    answers['GET /v1/work/offers'] = { seller, services: [{ id: 'wsv_9', code: 'x', category: 'design', title: 'Logos', about: '', languages: [], from: null, days: null, state: 'declined', reason: 'Say what people get.', takenDown: false, paused: false, hasLive: false, missing: ['about', 'languages'], pictures: [] }] };
    fireEvent.click(screen.getByTestId('work-rules-read'));
    fireEvent.click(screen.getByTestId('work-rules-go'));
    fireEvent.click(await screen.findByTestId('work-mine-wsv_9', {}, slow));
    expect((await screen.findByTestId('work-edit-missing', {}, slow)).textContent).toContain('a language');
    expect(screen.getByTestId('work-edit-reason').textContent).toContain('Say what people get');
  });

  it('keeps the work open by its id for notices and orders', () => {
    const went: string[] = [];
    openWork({ open: (id: string) => went.push(id) } as never, 'wst_1');
    expect(went).toEqual(['discover.work-job']);
  });
});

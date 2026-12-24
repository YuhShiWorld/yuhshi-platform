/** YuhInsights and YuhSurvey in the app: the owner's numbers and their table, a team member sees only what was shared, a survey is paid through the one checkout, and answering says everything first and refuses nothing silently. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const NUMBERS = { visitors: null, orders: 7, repeat: 0, countries: 6, series: Array.from({ length: 30 }, (_, i) => ({ from: `2026-12-${String((i % 30) + 1).padStart(2, '0')}`, to: `2026-12-${String((i % 30) + 1).padStart(2, '0')}`, orders: i === 3 ? 5 : i === 4 ? 2 : 0 })), byCountry: [{ country: 'GH', orders: 5 }], others: 2 };
const HOME = { orgId: 'org_1', name: 'Adom Foods', kind: 'company', role: 'owner', days: 30, from: '2026-12-01', to: '2026-12-30', first: '2026-07-04', today: '2026-12-30', numbers: NUMBERS, list: [], team: [], trends: { until: null, included: false } };
const ORGS = { orgs: [{ id: 'org_1', name: 'Adom Foods', role: 'owner', asked: false, owner: { userId: 'usr_1' } }] };
const ASK = [{ ask: 'What do you cook with?', kind: 'one', options: ['Gas', 'Wood'], skip: false }, { ask: 'How easy is it?', kind: 'scale', options: [], skip: false }, { ask: 'What would help?', kind: 'words', options: [], skip: true }];
const CARD = { id: 'svy_1', business: 'Adom Foods', title: 'How you cook', purpose: 'We make pots and want to know what you cook with.', lang: 'en', minutes: 5, payCents: 100, questions: 3, closesAt: '2027-01-07T10:00:00.000Z' };
const TAKE = { id: 'svt_1', surveyId: 'svy_1', title: 'How you cook', business: 'Adom Foods', state: 'started', payCents: 100, sentAt: null, until: '2027-01-01T10:00:00.000Z', paysBy: null, reason: null, appealBy: null, kept: false };
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; url: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const url = new URL(input, 'https://api.test');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    asked.push({ key, url: url.search, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = typeof answers[key] === 'function' ? (answers[key] as () => object)() : answers[key];
    return hit ? new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } })} />);
  return { asked };
}

describe('YuhInsights', () => {
  it('shows the owner four numbers, never a small one about people, and the chart as a table too', async () => {
    const { asked } = start('/profile/business/insights', { 'GET /v1/orgs': ORGS, 'GET /v1/insights': HOME });
    const n = await screen.findByTestId('ins-numbers');
    expect(n.textContent).toContain('Fewer than 5');
    expect(n.textContent).toContain('Your business, last 30 days');
    expect(screen.getByTestId('ins-bars').getAttribute('aria-label')).toContain('7 orders');
    fireEvent.click(screen.getByTestId('ins-chart-turn'));
    expect((await screen.findByTestId('ins-chart-table')).textContent).toContain('5');
    expect(screen.getByTestId('ins-countries').textContent).toContain('Other countries');
    fireEvent.click(screen.getByTestId('ins-days-90'));
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/insights' && a.url.includes('days=90'))).toBe(true));
  });
  it('shows someone in the team only what was shared with them', async () => {
    start('/profile/business/insights', { 'GET /v1/orgs': { orgs: [{ ...ORGS.orgs[0], role: 'member' }] }, 'GET /v1/insights': { ...HOME, role: 'member', numbers: null, trends: null, list: [{ id: 'irp_1', kind: 'report', name: 'December', at: '2026-12-24T09:00:00.000Z', state: null, sharedWith: null }] } });
    expect(await screen.findByTestId('ins-not-owner')).toBeTruthy();
    expect(screen.getByTestId('ins-row-irp_1')).toBeTruthy();
    for (const id of ['ins-numbers', 'ins-days', 'ins-keep', 'ins-new-survey', 'ins-trends']) expect(screen.queryByTestId(id), id).toBeNull();
  });
  it('opens a checked survey only through the one checkout', async () => {
    const draft = { id: 'svy_1', orgId: 'org_1', title: 'How you cook', purpose: CARD.purpose, lang: 'en', countries: [], questions: ASK, minutes: 5, hourCents: 1200, people: 100, openDays: 14, registered: '', state: 'ready', reason: null, note: null, payCents: 100, feeCents: 35, totalCents: 13500, lowFee: false, missing: [], closesAt: null };
    const { asked } = start('/profile/business/insights', { 'GET /v1/orgs': ORGS, 'GET /v1/insights': { ...HOME, list: [{ id: 'svy_1', kind: 'survey', name: 'How you cook', at: '2026-12-24T09:00:00.000Z', state: 'ready', sharedWith: [] }] }, 'GET /v1/surveys/svy_1/edit': { survey: draft } });
    fireEvent.click(await screen.findByTestId('ins-row-svy_1'));
    const pay = await screen.findByTestId('survey-pay');
    expect(pay.textContent).toContain('$135');
    fireEvent.click(pay);
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/pay/price' && a.url.includes('kind=survey'))).toBe(true));
  });
  it('leads from the writing page of an open survey to its answers, with nothing left to change', async () => {
    const open = { id: 'svy_1', orgId: 'org_1', title: 'How you cook', purpose: CARD.purpose, lang: 'en', countries: [], questions: ASK, minutes: 5, hourCents: 1200, people: 100, openDays: 14, registered: '', state: 'open', reason: null, note: null, payCents: 100, feeCents: 35, totalCents: 13500, lowFee: false, missing: [], closesAt: null };
    start('/profile/business/insights', { 'GET /v1/orgs': ORGS, 'GET /v1/insights': { ...HOME, list: [{ id: 'svy_1', kind: 'survey', name: 'How you cook', at: '2026-12-24T09:00:00.000Z', state: 'ready', sharedWith: [] }] }, 'GET /v1/surveys/svy_1/edit': { survey: open } });
    fireEvent.click(await screen.findByTestId('ins-row-svy_1'));
    expect(await screen.findByTestId('survey-results')).toBeTruthy();
    expect(screen.queryByTestId('survey-title')).toBeNull();
  });
});

describe('YuhSurvey', () => {
  it('says who asks, the pay and what is kept, starts only after a yes, and names the question that still needs an answer', async () => {
    let state: 'before' | 'started' | 'sent' = 'before';
    const { asked } = start('/profile/surveys', {
      'GET /v1/surveys': { items: [CARD] }, 'GET /v1/surveys/mine': { items: [] },
      'GET /v1/surveys/svy_1': () => ({ survey: { ...CARD, words: true, cannot: null, take: state === 'before' ? null : { ...TAKE, state, ...(state === 'sent' ? { sentAt: '2026-12-24T09:00:00.000Z', paysBy: '2026-12-27T09:00:00.000Z', kept: true } : {}) }, ...(state === 'started' ? { ask: ASK } : {}) } }),
      'POST /v1/surveys/svy_1/start': () => ((state = 'started'), { take: TAKE, ask: ASK }),
      'POST /v1/surveys/takes/svt_1/send': () => ((state = 'sent'), { take: { ...TAKE, state } }),
    });
    fireEvent.click(await screen.findByTestId('survey-see-svy_1'));
    const facts = await screen.findByTestId('survey-pairs');
    for (const words of ['Adom Foods', '$1', 'never your name', 'stop at any time']) expect(facts.textContent).toContain(words);
    fireEvent.click(screen.getByTestId('survey-start'));
    expect(asked.some((a) => a.key.endsWith('/start'))).toBe(false);
    fireEvent.click(screen.getByTestId('survey-agree'));
    fireEvent.click(screen.getByTestId('survey-start'));
    fireEvent.click(await screen.findByTestId('ask-0-one-1'));
    fireEvent.click(screen.getByTestId('survey-one-send'));
    expect((await screen.findByTestId('ask-1-problem')).textContent).toContain('Question 2');
    expect(asked.some((a) => a.key.endsWith('/send'))).toBe(false);
    fireEvent.click(screen.getByTestId('ask-1-scale-4'));
    fireEvent.click(screen.getByTestId('survey-one-send'));
    expect(await screen.findByTestId('survey-now-sent')).toBeTruthy();
    expect(asked.find((a) => a.key.endsWith('/send'))?.body).toEqual({ answers: [1, 4, null] });
  });
});

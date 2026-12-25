/** Finding talent and user tests in the app: someone answers a project with a service of theirs, a business asks for a quote, and a user test opens its page through YuhCheck and keeps how each task went. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { onLeaving } from '../src/outside';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const P = { id: 'tpr_1', business: 'Adom Foods', title: 'Labels for six pepper sauces', brief: 'Six labels in Twi and English.', lang: 'en', category: 'design', languages: ['en'], people: 2, budget: 12000, wantedDays: 14, closesAt: '2027-01-04T10:00:00.000Z' };
const WORDS = 'I would start with the hottest one and go from there.';
const typeIn = (el: HTMLElement, value: string) => fireEvent.change(el.matches('input, textarea') ? el : el.querySelector('input, textarea')!, { target: { value } });
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = answers[key];
    return hit ? new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } })} />);
  return { asked };
}

describe('finding talent', () => {
  it('someone answers a project with a service of theirs, in their own words', async () => {
    const { asked } = start('/work/projects', { 'GET /v1/talent/projects': { items: [P], more: false, answers: [], offers: true }, 'GET /v1/talent/projects/tpr_1': { project: { ...P, answer: null, cannot: null, services: [{ id: 'wsv_1', title: 'Labels people read', category: 'design' }] } }, 'POST /v1/talent/projects/tpr_1/answer': { answer: {} } });
    fireEvent.click(await screen.findByTestId('project-see-tpr_1'));
    expect((await screen.findByTestId('project-facts')).textContent).toContain('$120');
    typeIn(screen.getByTestId('project-words'), WORDS);
    fireEvent.click(screen.getByTestId('project-answer-send'));
    await waitFor(() => expect(asked.find((a) => a.key === 'POST /v1/talent/projects/tpr_1/answer')?.body).toEqual({ service: 'wsv_1', words: WORDS }));
  });
  it('a business reads who answered and asks for a quote, which opens in YuhWork', async () => {
    const project = { ...P, orgId: 'org_1', openDays: 14, state: 'open', reason: null, note: null, missing: [], isNew: true };
    const { asked } = start('/profile/business/talent', { 'GET /v1/orgs': { orgs: [{ id: 'org_0', name: 'Not mine', role: 'member', asked: false }, { id: 'org_1', name: 'Adom Foods', role: 'admin', asked: false }] }, 'GET /v1/talent': { orgId: 'org_1', name: 'Adom Foods', projects: [project], tests: [] }, 'GET /v1/talent/projects/tpr_1/answers': { project, answers: [{ id: 'tan_1', state: 'sent', person: { userId: 'usr_2', username: 'ama', displayName: 'Ama', country: 'GH' }, words: WORDS, isNew: true, serviceId: 'wsv_1', service: 'Labels people read', from: 4000, jobId: null }] }, 'POST /v1/talent/answers/tan_1/ask': { jobId: 'wjb_1' } });
    fireEvent.click(await screen.findByTestId('talent-project-tpr_1'));
    expect((await screen.findByTestId('answer-tan_1')).textContent).toContain(WORDS);
    fireEvent.click(screen.getByTestId('answer-ask-tan_1'));
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/work/jobs/wjb_1')).toBe(true));
  });
});

describe('a user test', () => {
  it('opens its page through YuhCheck, and sends how each task went', async () => {
    const card = { id: 'svy_5', kind: 'test', business: 'Adom Foods', title: 'Order a sauce', purpose: 'To see where people get stuck.', lang: 'en', minutes: 5, payCents: 100, site: 'try.adom.example', pictures: 0, tasks: 1, questions: 1, closesAt: '2027-01-07T10:00:00.000Z' };
    const take = { id: 'svt_1', kind: 'test', surveyId: 'svy_5', title: card.title, business: 'Adom Foods', state: 'started', payCents: 100, sentAt: null, until: '2027-01-04T10:30:00.000Z', paysBy: null, reason: null, appealBy: null, kept: false };
    const { asked } = start('/profile/surveys', { 'GET /v1/surveys': { items: [] }, 'GET /v1/surveys/mine': { items: [take] }, 'GET /v1/surveys/svy_5': { survey: { ...card, words: true, take, cannot: null, ask: [{ ask: 'Find the hottest sauce', kind: 'task', options: [], skip: false }, { ask: 'What held you up?', kind: 'words', options: [], skip: true }], try: { address: 'https://try.adom.example/new', pictures: [] } } }, 'POST /v1/surveys/takes/svt_1/send': { take: { ...take, state: 'sent' } } });
    fireEvent.click(await screen.findByTestId('survey-mine-svy_5'));
    const open = await screen.findByTestId('survey-open-page');
    const left: unknown[] = [];
    const off = onLeaving((l) => void left.push(l));
    fireEvent.click(open);
    off();
    expect(left).toEqual([{ url: 'https://try.adom.example/new', from: 'person' }]);
    fireEvent.click(screen.getByTestId('survey-one-send'));
    expect(await screen.findByTestId('ask-0-problem')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ask-0-task-1'));
    fireEvent.click(screen.getByTestId('survey-one-send'));
    await waitFor(() => expect(asked.find((a) => a.key.endsWith('/send'))?.body).toEqual({ answers: [1, null] }));
  });
});

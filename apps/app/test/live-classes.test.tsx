/** Live classes in YuhShi Courses, in the app (build session M4; registers/learn.v1.json classes). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { classTimeAllowed, everyWeek } from '@yuhshi/registers/learn';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const kofi = { userId: 'usr_k', username: 'kofi.boateng', displayName: 'Kofi Boateng', country: 'GH' };
const course = (extra: Record<string, unknown> = {}) => ({ id: 'crs_1', title: 'Twi in a week', about: null, subject: 'languages', level: 'any', language: 'en', outcomes: [], audience: 'everyone', priceCents: null, link: 'https://yuhshi.com/courses/twi-k7fq2m9x', teacher: kofi, youTeach: false, status: 'open', reason: null, previewId: null, lessonCount: 0, seconds: 0, still: null, joined: true, finished: false, share: 0, rating: null, learners: null, lessons: [], ratings: { average: null, yours: null }, next: null, ...extra });
const one = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: 'Bargaining at the market', about: 'Bring three prices.', minutes: 60, startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), live: false, canOpen: false, cancelled: false, removed: false, ...extra });

async function openTheCourse(c: Record<string, unknown>, classes: () => Record<string, unknown>[], inCourse = true) {
  const calls: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.m4;
  api.m4 = (m, p, b) => {
    const path = p.split('?')[0]!;
    if (m !== 'GET' && path.startsWith('/v1/learn/')) calls.push({ method: m, path, body: (b ?? {}) as Record<string, unknown> });
    if (path === '/v1/learn/courses/crs_1/classes' || path.endsWith('/cancel')) return [200, { classes: classes(), inCourse, reminds: true }];
    if (path === '/v1/learn/classes') return [200, { classes: classes().map((k) => ({ ...k, course: { id: 'crs_1', title: 'Twi in a week' }, youTeach: false, teacher: kofi })) }];
    if (path === '/v1/learn/courses') return [200, { courses: [c] }];
    if (path === '/v1/learn/courses/crs_1') return [200, { course: c }];
    return plain(m, p, b);
  };
  render(<App platform={fakeDevice(api, { path: '/home/lessons', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  fireEvent.click(await screen.findByTestId('learn-view-courses'));
  await screen.findByTestId('course-crs_1');
  await new Promise((r) => setTimeout(r, 400));
  return calls;
}
const open = async () => {
  fireEvent.click(await screen.findByTestId('course-crs_1'));
  await screen.findByTestId('course-title');
};

/** Tomorrow in the open calendar, on the next page when the month ends today. */
async function tomorrow(id: string) {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  const cell = `${id}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  fireEvent.click(screen.getByTestId(`${id}-menu`));
  if (!screen.queryByTestId(cell)) fireEvent.click(screen.getByTestId(`${id}-next`));
  fireEvent.click(await screen.findByTestId(cell));
}

describe('live classes', () => {
  it('shows when they are, with no counts, and Join only once the teacher has opened the room', async () => {
    await openTheCourse(course(), () => [one('lcl_1'), one('lcl_2', { cancelled: true })]);
    await open();
    const row = await screen.findByTestId('class-lcl_1');
    expect(row.textContent).toContain('Bargaining at the market');
    expect(screen.getByTestId('class-lcl_2').textContent).toContain('Cancelled by the teacher');
    expect(screen.queryByTestId('class-now-lcl_1')).toBeNull();
    fireEvent.click(row);
    expect((await screen.findByTestId('class-how')).textContent).toContain('before you say yes');
    expect(screen.queryByTestId('class-enter')).toBeNull();
    // Only the teacher plans.
    expect(screen.queryByTestId('class-plan')).toBeNull();
  });
  it('Join is the main thing to do while one is on; someone not in the course is told how to come', async () => {
    await openTheCourse(course({ joined: false }), () => [one('lcl_1', { live: true })], false);
    await open();
    fireEvent.click(await screen.findByTestId('class-lcl_1'));
    expect((await screen.findByTestId('class-join-first')).textContent).toContain('Join this course');
    expect(screen.queryByTestId('class-now-lcl_1')).toBeNull();
    cleanup();
    await openTheCourse(course(), () => [one('lcl_1', { live: true })]);
    await open();
    expect((await screen.findByTestId('class-now-lcl_1')).textContent).toContain('Join now');
  });
  it('the teacher plans three weeks at once, and can cancel one', async () => {
    let list: Record<string, unknown>[] = [];
    const calls = await openTheCourse(course({ youTeach: true, joined: false }), () => list);
    await open();
    fireEvent.click(await screen.findByTestId('class-plan'));
    fireEvent.change(await screen.findByTestId('class-field-title'), { target: { value: 'Bargaining at the market' } });
    const pick = async (menu: string, k: number) => {
      fireEvent.click(await screen.findByTestId(`${menu}-menu`));
      const all = await waitFor(() => {
        const found = [...document.querySelectorAll(`[data-testid^="${menu}-"]`)].filter((e) => !/-(menu|search|list|label)$/.test(e.getAttribute('data-testid')!));
        expect(found.length).toBeGreaterThan(k);
        return found;
      });
      fireEvent.click(all[k]!);
    };
    await tomorrow('when-day');
    fireEvent.click(screen.getByTestId('when-time-menu'));
    fireEvent.click(screen.getByTestId('when-time-h-10'));
    fireEvent.click(screen.getByTestId('when-time-10:00'));
    await pick('class-weeks', 2);
    list = [one('lcl_1')];
    fireEvent.click(screen.getByTestId('class-save'));
    await waitFor(() => expect(calls).toHaveLength(1));
    const times = calls[0]!.body.startsAt as string[];
    expect(times).toHaveLength(3);
    expect(new Date(times[1]!).getHours()).toBe(new Date(times[0]!).getHours());
    fireEvent.click(await screen.findByTestId('class-lcl_1'));
    fireEvent.click(await screen.findByTestId('class-cancel'));
    fireEvent.click(await screen.findByTestId('class-cancel-yes'));
    await waitFor(() => expect(calls.at(-1)!.path).toBe('/v1/learn/classes/lcl_1/cancel'));
  });
  it('the next one is on YuhLearn’s own page', async () => {
    await openTheCourse(course(), () => [one('lcl_1')]);
    fireEvent.click(screen.getByTestId('learn-view-started'));
    expect((await screen.findByTestId('next-class-lcl_1')).textContent).toContain('Twi in a week');
  });
  it('every week keeps the hour on the teacher’s own clock, and never plans too far ahead', () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(everyWeek('2026-12-05T18:00:00.000Z', 40, now)).toHaveLength(12);
    expect(everyWeek('2027-02-20T18:00:00.000Z', 4, now)).toHaveLength(2);
    expect(classTimeAllowed(new Date('2026-12-01T10:20:00.000Z'), now)).toBe(false);
    expect(classTimeAllowed(new Date('2026-12-01T10:31:00.000Z'), now)).toBe(true);
  });
});

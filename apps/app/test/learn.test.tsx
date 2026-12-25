/** YuhLearn in the app (registers/learn.v1.json): lessons, YuhSteps, questions, ratings, courses, and learning offline. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { video } from '@yuhshi/registers/video';
import { App } from '../src/App';
import { clock } from '../src/components/LessonPlayer';
import { saveProgress, sendWaiting } from '../src/learn-bus';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const kofi = { userId: 'usr_k', username: 'kofi.boateng', displayName: 'Kofi Boateng', country: 'GH' };
const card = (extra: Record<string, unknown> = {}) => ({ id: 'vid_l1', title: 'Greetings in Twi', language: 'en', seconds: 800, steps: 2, subject: 'languages', level: 'beginner', aspect: 16 / 9, still: false, tint: null, captions: [], signed: false, teacher: kofi, rating: null, youTeach: false, status: null, progress: null, ...extra });
const lesson = (extra: Record<string, unknown> = {}) => ({
  ...card(), about: 'Say hello the Ghanaian way.', outcomes: ['Greet an elder'], chapters: [{ title: 'Morning', at: 65 }], stepList: [{ title: 'Morning and evening', from: 0, to: 400 }, { title: null, from: 400, to: 800 }], access: 'free',
  copies: { main: { bytes: 1000, height: 720 }, small: null }, captionTracks: null, loudness: null, visibility: null, link: 'https://yuhshi.com/lessons/greetings-in-twi-k7fq2m9x', keepingUp: false, listed: false, ratings: { average: null, yours: null }, courses: [], finishedBy: null, ...extra,
});
const course = (extra: Record<string, unknown> = {}) => ({ id: 'crs_1', title: 'Twi in a week', about: null, subject: 'languages', level: 'any', language: 'en', outcomes: [], audience: 'everyone', priceCents: null, link: 'https://yuhshi.com/courses/twi-k7fq2m9x', teacher: kofi, youTeach: false, status: 'open', reason: null, previewId: null, lessonCount: 3, seconds: 2400, still: null, joined: false, finished: false, share: 0, rating: null, learners: null, lessons: [card({ open: true, preview: false }), card({ id: 'vid_l2', title: 'Market words', open: false, preview: false }), card({ id: 'vid_l3', title: 'Numbers', open: false, preview: false })], ratings: { average: null, yours: null }, next: 'vid_l1', ...extra });
type Said = [number, Record<string, unknown>] | null;
const asked: { method: string; path: string; body: unknown }[] = [];

async function learn(say: (method: string, path: string, body: unknown) => Said, path = '/home/lessons', ageChecked = true) {
  asked.length = 0;
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = ageChecked;
  const plain = api.m4;
  api.m4 = (m, p, b) => {
    asked.push({ method: m, path: p, body: b });
    return say(m, p, b) ?? plain(m, p, b);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('learn-view', {}, { timeout: 5000 });
  return api;
}
const lessonSays = (l: Record<string, unknown>) => (m: string, p: string): Said => (p.split('?')[0] === '/v1/learn/lessons' ? [200, { lessons: [card()] }] : m === 'GET' && p === '/v1/learn/lessons/vid_l1' ? [200, { lesson: l }] : null);

describe('YuhLearn', () => {
  it('lists lessons with no counts, narrows them by subject, and says honestly that posting opens soon', async () => {
    await learn((_m, p) => (p.split('?')[0] === '/v1/learn/lessons' ? [200, { lessons: p.includes('subject=music') ? [] : [card({ rating: 4.6 })] }] : null));
    const row = await screen.findByTestId('lesson-vid_l1');
    expect(row.textContent).toContain('Greetings in Twi');
    expect(row.textContent).toContain('Kofi Boateng');
    // Each fact keeps its own direction (isolates), so they are taken out to compare.
    expect(row.textContent?.replace(/[\u2068\u2069]/g, '')).toContain('2 YuhSteps · Languages · Beginner · English');
    expect(row.textContent).toContain('★ 4.6');
    expect(row.textContent).not.toMatch(/views|learners/i);
    fireEvent.click(screen.getByTestId('learn-filter'));
    fireEvent.click(await screen.findByTestId('learn-subject-menu'));
    fireEvent.click(await screen.findByTestId('learn-subject-music'));
    expect((await screen.findByTestId('learn-none')).textContent).toContain('Nothing matches yet');
    fireEvent.click(screen.getByTestId('learn-view-teaching'));
    // Honest while the video register keeps the format closed; the button the moment it opens.
    const open = (video.posting.formatsOpen as string[]).includes('lessons');
    expect(await screen.findByTestId(open ? 'learn-make-lesson' : 'learn-posting-soon')).toBeTruthy();
    expect(screen.queryByTestId(open ? 'learn-posting-soon' : 'learn-make-lesson')).toBeNull();
    expect(screen.getByTestId('learn-make-course')).toBeTruthy();
  });

  it('a lesson shows its YuhSteps, what you will learn and chapters; rating waits until it is finished', async () => {
    await learn((m, p, b) => {
      if (p.startsWith('/v1/learn/ratings')) return [200, { average: null, yours: null, canRate: false, reviews: [] }];
      return lessonSays(lesson({ progress: { at: 420, finishedSteps: [0], finished: false } }))(m, p) ?? (b ? null : null);
    });
    fireEvent.click(await screen.findByTestId('lesson-vid_l1'));
    expect((await screen.findByTestId('lesson-title')).textContent).toBe('Greetings in Twi');
    expect(screen.getByTestId('lesson-player')).toBeTruthy();
    expect(screen.getByTestId('lesson-step-1').textContent).toContain('Morning and evening');
    expect(screen.getByTestId('lesson-step-1').textContent).toContain('Finished');
    // Carries on in the YuhStep where the person stopped.
    expect(screen.getByTestId('lesson-step-2').textContent).toContain('Playing now');
    expect(screen.getByTestId('learn-outcomes').textContent).toContain('Greet an elder');
    expect(screen.getByTestId('lesson-chapter-1').textContent).toContain('1:05');
    expect(screen.queryByTestId('lesson-finished-by')).toBeNull();
    fireEvent.click(screen.getByTestId('lesson-ratings'));
    expect(await screen.findByTestId('ratings-finish-first')).toBeTruthy();
    expect(screen.queryByTestId('rate-stars')).toBeNull();
  });

  it('someone who finished rates with stars and words', async () => {
    await learn((m, p, b) => {
      if (m === 'PUT' && p === '/v1/learn/ratings') return [200, { average: 4.8, yours: b as object }];
      if (p.startsWith('/v1/learn/ratings')) return [200, { average: null, yours: null, canRate: true, reviews: [{ userId: 'usr_a', name: 'Ana', username: 'ana.souza', stars: 5, words: 'Clear and kind.', at: '2026-12-01T10:00:00.000Z', editedAt: null, isYou: false }] }];
      return lessonSays(lesson({ progress: { at: 800, finishedSteps: [0, 1], finished: true } }))(m, p);
    });
    fireEvent.click(await screen.findByTestId('lesson-vid_l1'));
    fireEvent.click(await screen.findByTestId('lesson-ratings'));
    expect((await screen.findByTestId('review-usr_a')).textContent).toContain('Clear and kind.');
    fireEvent.click(screen.getByTestId('rate-stars-4'));
    fireEvent.click(screen.getByTestId('rate-send'));
    await screen.findByTestId('rate-saved');
    expect(asked.find((a) => a.method === 'PUT')?.body).toMatchObject({ kind: 'lesson', id: 'vid_l1', stars: 4 });
    expect(screen.getByTestId('lesson-average').textContent).toBe('★ 4.8');
  });

  it('a learner asks about the YuhStep they are on, and words that did not send stay in the box', async () => {
    let fail = true;
    const q = { id: 'lqn_1', step: 0, words: 'How do I greet a chief?', at: new Date().toISOString(), edited: false, by: { userId: 'usr_x1', name: 'Ama', username: 'ama.mensah' }, isYou: true, canEdit: true, answer: { words: 'Bow slightly first.', at: new Date().toISOString(), by: { userId: 'usr_k', name: 'Kofi Boateng', username: 'kofi.boateng' } } };
    await learn((m, p) => {
      if (p === '/v1/learn/lessons/vid_l1/questions') {
        if (m === 'GET') return [200, { questions: [] }];
        if (fail) { fail = false; return [400, { code: 'invalid', message: 'This can’t share phone numbers.' }]; }
        return [200, { questions: [q] }];
      }
      return lessonSays(lesson())(m, p);
    });
    fireEvent.click(await screen.findByTestId('lesson-vid_l1', {}, { timeout: 4000 }));
    fireEvent.click(await screen.findByTestId('lesson-questions', {}, { timeout: 4000 }));
    await screen.findByTestId('questions-none', {}, { timeout: 4000 });
    const box = screen.getByTestId('questions-bar').querySelector('textarea, input') ?? screen.getByTestId('questions-bar');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'How do I greet a chief?' } });
    fireEvent.click(await screen.findByTestId('questions-send', {}, { timeout: 4000 }));
    await screen.findByText('This can’t share phone numbers.', {}, { timeout: 4000 });
    expect((box as HTMLTextAreaElement).value).toBe('How do I greet a chief?');
    fireEvent.click(screen.getByTestId('questions-send'));
    expect((await screen.findByTestId('question-lqn_1-answered', {}, { timeout: 4000 })).textContent).toContain('Bow slightly first.');
    expect(asked.filter((a) => a.method === 'POST' && a.path.endsWith('/questions')).at(-1)?.body).toMatchObject({ words: 'How do I greet a chief?', step: 0 });
  });

  it('a free YuhCourse is joined in one tap; a paid one has Buy, Add to YuhCart and its free preview', async () => {
    let c = course();
    const says = (m: string, p: string): Said => {
      if (p.split('?')[0] === '/v1/learn/courses') return [200, { courses: [c] }];
      if (m === 'POST' && p.endsWith('/join')) { c = course({ joined: true, lessons: c.lessons.map((x) => ({ ...x, open: true })) }); return [200, { course: c }]; }
      if (p === '/v1/learn/courses/crs_1') return [200, { course: c }];
      return null;
    };
    await learn(says);
    fireEvent.click(screen.getByTestId('learn-view-courses'));
    fireEvent.click(await screen.findByTestId('course-crs_1'));
    fireEvent.click(await screen.findByTestId('course-join'));
    expect((await screen.findByTestId('course-go')).textContent).toContain('Start learning');
    cleanup();
    window.history.replaceState(null, '', '/');
    c = course({ priceCents: 1200, previewId: 'vid_l1', lessons: course().lessons.map((x, k) => ({ ...x, preview: k === 0 })) });
    await learn(says);
    fireEvent.click(await screen.findByTestId('learn-view-courses'));
    fireEvent.click(await screen.findByTestId('course-crs_1'));
    expect((await screen.findByTestId('course-price')).textContent).toContain('$12.00');
    expect(screen.getByTestId('course-preview')).toBeTruthy();
    expect(screen.getByTestId('course-cart').textContent).toContain('Add to YuhCart');
    // Locked lessons say who they are for and don't open.
    expect(screen.getByTestId('lesson-vid_l2').textContent).toContain('For people who have this YuhCourse');
    expect(screen.getByTestId('lesson-vid_l2').getAttribute('aria-disabled')).toBe('true');
    // Buy opens the one checkout.
    fireEvent.click(screen.getByTestId('course-buy'));
    expect(await screen.findByTestId('checkout')).toBeTruthy();
    cleanup();
    window.history.replaceState(null, '', '/');
    // Bought: it can't be left by accident, and its order is one tap away.
    c = course({ priceCents: 1200, joined: true, bought: true, orderId: 'ord_1' });
    await learn(says);
    fireEvent.click(await screen.findByTestId('learn-view-courses'));
    fireEvent.click(await screen.findByTestId('course-crs_1'));
    expect(await screen.findByTestId('course-order')).toBeTruthy();
    expect(screen.queryByTestId('course-leave')).toBeNull();
    expect(screen.queryByTestId('course-buy')).toBeNull();
  });

  it('makes a YuhCourse: short lessons can’t go in, the order is the teacher’s, and the price goes in cents', async () => {
    const mine = [card({ youTeach: true }), card({ id: 'vid_l2', title: 'Market words', youTeach: true }), card({ id: 'vid_s', title: 'One word', seconds: 90, youTeach: true })];
    await learn((m, p) => {
      if (p.split('?')[0] === '/v1/learn/lessons') return [200, { lessons: mine }];
      if (m === 'POST' && p === '/v1/learn/courses') return [200, { course: course({ youTeach: true, status: 'draft' }) }];
      if (p === '/v1/learn/courses/crs_1') return [200, { course: course({ youTeach: true, status: 'draft' }) }];
      return null;
    });
    fireEvent.click(screen.getByTestId('learn-view-teaching'));
    fireEvent.click(await screen.findByTestId('learn-make-course'));
    fireEvent.change(await screen.findByTestId('course-title-field'), { target: { value: 'Twi in a week' } });
    fireEvent.click(screen.getByTestId('course-subject-menu'));
    fireEvent.click(await screen.findByTestId('course-subject-languages'));
    expect((await screen.findByTestId('course-add-vid_s')).textContent).toContain('Needs at least 5 minutes');
    fireEvent.click(screen.getByTestId('course-add-vid_l1'));
    fireEvent.click(screen.getByTestId('course-add-vid_l2'));
    fireEvent.click(within(screen.getByTestId('course-lesson-2')).getByTestId('course-up-2'));
    fireEvent.click(screen.getByTestId('course-paid-paid'));
    fireEvent.change(await screen.findByTestId('course-price-field'), { target: { value: '12.50' } });
    fireEvent.click(screen.getByTestId('course-save'));
    await waitFor(() => expect(asked.find((a) => a.method === 'POST')?.body).toMatchObject({ title: 'Twi in a week', lessons: ['vid_l2', 'vid_l1'], priceCents: 1250 }));
    expect(await screen.findByTestId('course-open')).toBeTruthy();
  });

  it('what is watched offline waits on the phone, joined up, and goes when the connection is back', async () => {
    let online = false;
    const sent: unknown[] = [];
    const box = new Map<string, unknown>();
    const session = {
      api: { post: async (path: string, body: unknown) => { if (!online) return { ok: false, kind: 'offline' }; sent.push([path, body]); return { ok: true, data: { finishedSteps: [], finished: false, finishedNow: false, coursesFinished: [] } }; } },
      keep: async (k: string, v: unknown) => void box.set(k, structuredClone(v)),
      kept: async (k: string) => (box.get(k) as never) ?? null,
    } as unknown as Parameters<typeof saveProgress>[0];
    expect(await saveProgress(session, 'vid_l1', 10, [[0, 10]])).toBeNull();
    await saveProgress(session, 'vid_l1', 20, [[10, 20]]);
    expect(box.get('learn-progress')).toEqual({ vid_l1: { at: 20, watched: [[0, 20]] } });
    await sendWaiting(session);
    expect(sent).toEqual([]);
    online = true;
    await sendWaiting(session);
    expect(sent).toEqual([['/v1/learn/lessons/vid_l1/progress', { at: 20, watched: [[0, 20]] }]]);
    expect(box.get('learn-progress')).toEqual({});
  });

  it('writes times as people read them', () => {
    expect([clock(5), clock(605), clock(3725)]).toEqual(['0:05', '10:05', '1:02:05']);
  });
});

/** YuhLessons and YuhCourses on yuhshi.com (registers/learn.v1.json publicPages). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GET } from '../app/lessons/route';
import { stepFor } from '../lib/addresses';
import { clock, duration, inApp, jsonLd } from '../lib/learn';
import { itemMetadata } from '../lib/learn-meta';

const item = { ok: true as const, kind: 'lesson', code: 'k7fq2m9x', private: false, title: 'Greetings in Twi', canonical: '/lessons/greetings-in-twi-k7fq2m9x' };

describe('YuhLearn’s public pages', () => {
  it('reads a lesson, a course and a lesson inside a course from their addresses; the lists open in the reader’s language', () => {
    expect(stepFor('/en/lessons/greetings-in-twi-k7fq2m9x', '')).toMatchObject({ item: { kind: 'lesson', code: 'k7fq2m9x' } });
    expect(stepFor('/en/courses/twi-w5nk9tdq', '')).toMatchObject({ item: { kind: 'course', code: 'w5nk9tdq' } });
    expect(stepFor('/en/courses/twi-w5nk9tdq/greetings-k7fq2m9x', '')).toMatchObject({ item: { kind: 'course-lesson', code: 'k7fq2m9x' } });
    expect(stepFor('/en/lessons', '')).toBeNull();
    const r = GET(new Request('https://yuhshi.com/lessons?subject=music', { headers: { 'accept-language': 'en-GB' } }));
    expect([r.status, r.headers.get('location')]).toEqual([302, '/en/lessons?subject=music']);
  });
  it('is out of search until its teacher turns it on, and a private one says nothing of itself', () => {
    const of = (x: object) => itemMetadata({ lang: 'en', what: 'YuhLesson', item: { ...item, ...x }, about: null, by: null, picture: null });
    expect(of({}).robots).toMatchObject({ index: false });
    expect(of({ index: true }).robots).toMatchObject({ index: true });
    expect(of({ index: true }).alternates?.canonical).toBe('https://yuhshi.com/en/lessons/greetings-in-twi-k7fq2m9x');
    expect(of({ private: true, index: true })).toMatchObject({ title: 'A YuhLesson · YuhShi', robots: { index: false } });
  });
  it('writes times and data safely', () => {
    expect([clock(740), duration(740)]).toEqual(['12:20', 'PT12M20S']);
    expect(inApp('lesson', 'vid_1')).toBe('https://app.yuhshi.com/home/lessons/lesson?id=vid_1');
    expect(jsonLd({ name: '</script>' }).__html).not.toContain('</script>');
  });
  it('never shows a count of people', () => {
    for (const f of ['components/Learn.tsx', 'app/[lang]/item/lesson/[code]/page.tsx', 'app/[lang]/item/course/[code]/page.tsx']) expect(readFileSync(resolve(__dirname, '..', f), 'utf8')).not.toMatch(/learners|finishedBy|people (watched|joined|finished)/);
  });
});

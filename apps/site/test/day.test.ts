import { describe, expect, it } from 'vitest';
import { GET } from '../app/yuhshi-day.ics/route';

describe('YuhShi Day on yuhshi.com', () => {
  it('gives the next day as an all-day calendar file', async () => {
    const r = GET();
    expect(r.headers.get('content-type')).toContain('text/calendar');
    const text = await r.text();
    expect(text).toMatch(/DTSTART;VALUE=DATE:20\d\d10(0[89]|1[0-4])/);
    expect(text).toContain('SUMMARY:YuhShi Day');
  });
});

/** The home page (owner, 2026-12-30: "more elegant and enticing", with movement and a slider). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_PLACES } from '@yuhshi/registers/passport';
import { GET } from '../app/api/stamp/[code]/route';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const ask = (code: string) => GET(new Request('http://x/'), { params: Promise.resolve({ code }) });

describe('home page', () => {
  it('has a stamp of its own for every place, in the passport’s inks', async () => {
    const all = await Promise.all(MAP_PLACES.map(async (c) => (await ask(c)).text()));
    // The page says that no two are the same.
    expect(new Set(all).size).toBe(MAP_PLACES.length);
    for (const s of all) expect(s).toMatch(/var\(--ink-[0-4]\)/);
    expect((await ask('XX')).status).toBe(404);
    expect((await ask('../GH')).status).toBe(404);
  });
  it('never makes the passport a goal', () => {
    for (const p of ['app/[lang]/page.tsx', 'components/HomeStory.tsx', 'components/YourStamp.tsx']) expect(read(p), p).not.toMatch(/collect (all|them)|how many|complete your/i);
  });
  it('moves by itself only where movement is welcome', () => {
    const css = read('components/home.module.css');
    const free = css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)')).replace(/transition: transform[^;]*;/, '');
    expect(free).not.toMatch(/animation|transition/);
    expect(read('components/Greetings.tsx')).toContain('Pause the greetings');
  });
});

/** Every "Open in YuhShi" on yuhshi.com leads to a screen the app really has (registers/navigation.v1.json), or to a shared address it opens. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import addresses from '../../../registers/addresses.v1.json';
import navigation from '../../../registers/navigation.v1.json';
import { inApp as event } from '../lib/events';
import { inApp as learn } from '../lib/learn';
import { inApp as shop } from '../lib/shop';

const screens = new Set(navigation.screens.flatMap((s) => ('path' in s && s.path ? [s.path] : [])));
const shared = addresses.items.appLinks.shared;
const opens = (address: string) => {
  const path = new URL(address).pathname.replace(/(.)\/$/, '$1');
  const first = path.split('/')[1]!;
  return path === '/' || screens.has(path) || shared.some((s) => (s === '@' ? first.startsWith('@') : first === s));
};
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));

describe('doors from yuhshi.com into the app', () => {
  it('things open at the screen that shows them', () => {
    for (const a of [event({ id: 'yev_1' }), learn('lesson', 'vid_1'), learn('course', 'crs_1'), learn('lesson'), shop('market', 'lst_1'), shop('app', 'app_1'), shop('work', 'wsv_1'), shop('app'), shop('work')]) expect(opens(a), a).toBe(true);
    expect(event({ id: 'yev_1' })).toBe('https://app.yuhshi.com/world/events/event?id=yev_1');
  });
  it('every address written on a page is one the app opens', () => {
    const root = join(import.meta.dirname, '..');
    let found = 0;
    for (const f of ['app', 'components', 'lib'].flatMap((d) => files(join(root, d))))
      for (const m of readFileSync(f, 'utf8').matchAll(/https:\/\/app\.(?:yuhshi\.com|\$\{new URL\(ORIGIN\)\.host(?:name)?\})([^`"'\s<)]*)/g)) {
        const path = m[1]!.replace(/\/\$\{kind\}\/\$\{code\}/, '/glint/abcd2345').replace(/\$\{[^}]*\}+/g, 'x');
        if (path === 'x' || path === 'xx' || path.startsWith('x')) continue;
        found += 1;
        expect(opens(`https://app.yuhshi.com${path || '/'}`), `${f}: ${m[0]}`).toBe(true);
      }
    expect(found).toBeGreaterThan(8);
  });
});

describe('doors inside yuhshi.com', () => {
  it('no page is linked by name before it is open', () => {
    const root = join(import.meta.dirname, '..');
    const live = new Set(addresses.pages.filter((p) => p.status === 'live').map((p) => p.id));
    for (const f of ['app', 'components', 'lib'].flatMap((d) => files(join(root, d)))) {
      // A page that isn't open yet may point to itself.
      const own = /generateMetadata[\s\S]*metadataFor\('([\w-]+)'/.exec(readFileSync(f, 'utf8'))?.[1];
      for (const m of readFileSync(f, 'utf8').matchAll(/\bhref\('([\w-]+)'/g)) if (m[1] !== own) expect(live.has(m[1]!), `${f} links ${m[1]}`).toBe(true);
    }
  });
});

describe('ways on from a page', () => {
  it('a link drawn as a button has the look of one', () => {
    const root = join(import.meta.dirname, '..');
    // "button" on its own has no look on yuhshi.com: it is always "button primary", or "primary" or "secondary".
    for (const f of ['app', 'components'].flatMap((d) => files(join(root, d)))) expect(readFileSync(f, 'utf8').includes('className="button"'), f).toBe(false);
  });
});

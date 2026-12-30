/** The picture of a shared link (owner, 2026-12-30): lib/card.ts, card-link.ts, card-read.ts and /api/card. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { drawCard, write } from '../lib/card';
import { cardOf, SAID } from '../lib/card-link';
import { metaIn } from '../lib/card-read';
import { GET } from '../app/api/card/[...of]/route';

const ask = (path: string) => GET(new Request('http://x/'), { params: Promise.resolve({ of: path.split('/') }) });
afterEach(() => vi.unstubAllGlobals());

describe('the picture of a shared link', () => {
  it('is 1200 by 630 for a page, a wide video, an upright one, right to left, and words in any script', async () => {
    const bytes = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#7a5' } }).jpeg().toBuffer();
    for (const c of [
      { title: 'What YuhShi costs where you live', about: 'Free to be here.', address: 'yuhshi.com/pricing' },
      { title: 'كم يكلّف YuhShi حيث تعيش', about: 'مجاني.', rtl: true },
      { title: 'Rain & <sun>', kind: 'YuhYarn', by: 'ama.mensah', flag: 'GH' },
      { title: 'सुबह', kind: 'YuhSaga', by: 'amara.okafor', flag: 'NG', still: { bytes, wide: true } },
      { title: 'My face when the alarm rings', kind: 'YuhGlint', by: 'amara.okafor', paid: 'Kente House', still: { bytes, wide: false } },
    ]) {
      const m = await sharp(await drawCard(c)).metadata();
      expect([m.width, m.height], c.title).toEqual([1200, 630]);
    }
  }, 30_000);

  it('keeps long words inside their room, and shortens after a whole word', async () => {
    const long = await write('Everything that happened on the first day of the long holiday in our street '.repeat(6), { size: 58, least: 40, weight: 700, width: 640, lines: 2 });
    expect(long!.width).toBeLessThanOrEqual(640);
    expect(long!.height).toBeLessThanOrEqual(2 * 40 * 1.42);
    expect(await write('  ', { size: 30, width: 100 })).toBeNull();
  });

  it('says what the page itself says', async () => {
    const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta property="og:title" content="Tea &amp; talk · YuhShi"/><meta property="og:description" content="It&#x27;s live"/><meta name="yuhshi:flag" content="BR"/></head>';
    expect(metaIn(html)).toEqual({ title: 'Tea & talk · YuhShi', about: "It's live", flag: 'BR', rtl: true });
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => (asked.push(String(u)), new Response(html, { status: String(u).endsWith('/gone') ? 410 : 200, headers: { 'content-type': 'text/html; charset=utf-8' } })));
    const r = await ask('events/tea-abcd2345.png');
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await ask('gone.png')).status).toBe(404);
    // Only ever this machine's own pages, whatever is asked for.
    expect(asked.every((u) => u.startsWith('http://127.0.0.1:'))).toBe(true);
    const n = asked.length;
    for (const bad of ['pricing', 'api/card/index.png', 'a/../b.png', '/evil.example/x.png', 'x?y.png', '_next/x.png', 'said/constructor.png']) expect((await ask(bad)).status, bad).toBe(404);
    expect(asked.length).toBe(n);
  });

  it('is on every page, and a page behind a secret address never puts that address in it', () => {
    expect(cardOf('https://yuhshi.com')[0]!.url).toBe('https://yuhshi.com/api/card/index.png');
    expect(cardOf('/@ama.mensah')[0]!.url).toBe('https://yuhshi.com/api/card/@ama.mensah.png');
    const app = join(__dirname, '..', 'app', '[lang]');
    const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('page.tsx'));
    for (const f of pages) {
      const s = readFileSync(join(app, f), 'utf8');
      if (/openGraph: \{/.test(s)) expect(/images[:,]/.test(s), f).toBe(true);
      expect(s, f).not.toContain('yuhshi-logo-light.svg\', alt: company.name }]');
      for (const k of Object.keys(SAID)) if (f.startsWith(`${k}/`)) expect(s, f).toContain(`saidCard('${k}')`);
    }
  });
});

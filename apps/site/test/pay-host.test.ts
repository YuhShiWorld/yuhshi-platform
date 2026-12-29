/** pay.yuhshi.com: only receipts a buyer shows someone, never in search, never kept; everything else is on yuhshi.com. */
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '../proxy';

const ask = (host: string, path: string) => proxy(new NextRequest(`http://127.0.0.1:3000${path}`, { headers: { 'x-forwarded-host': host } }));
describe('pay.yuhshi.com', () => {
  it('shows a receipt at its short address in any case, out of search and without a referrer', async () => {
    const r = await ask('pay.yuhshi.com', '/r/K7FQ2M9XABCDEFGH');
    expect(r.headers.get('x-middleware-rewrite')).toMatch(/^http:\/\/[^/]+\/en\/receipt\/k7fq2m9xabcdefgh$/);
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await (await ask('pay.yuhshi.com', '/robots.txt')).text()).toContain('Disallow: /');
  });
  it('sends everything else to yuhshi.com, and the same on the test address', async () => {
    expect((await ask('pay.yuhshi.com', '/')).headers.get('location')).toBe('https://yuhshi.com/pay');
    expect((await ask('pay.staging.yuhshi.com', '/market')).headers.get('location')).toBe('https://staging.yuhshi.com/market');
    expect((await ask('pay.yuhshi.com', '/fonts/figtree.woff2')).headers.get('location')).toBeNull();
  });
  it('has no second address on yuhshi.com', async () => {
    for (const p of ['/receipt/k7fq2m9xabcdefgh', '/ar/receipt/k7fq2m9xabcdefgh', '/en/receipt/k7fq2m9xabcdefgh']) expect((await ask('yuhshi.com', p)).status).toBe(404);
  });
});

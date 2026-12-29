/** YuhShi closed for maintenance at its two addresses (registers/maintenance.v1.json). */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Maintenance } from '@yuhshi/registers/maintenance';
import { closedPage, closedWatch } from '../src/closed';
import { edge, type EdgeOptions } from '../src/server';

const open: Server[] = [];
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, '127.0.0.1', () => (open.push(s), r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`))));
const DOOR = 'abcdefghijklmnopqrstuvwx';
let m: Maintenance | null = null;
let api = '';
let next = '';
beforeAll(async () => {
  api = await listen(createServer((q, r) => (r.setHeader('content-type', 'application/json'), r.end(q.url!.startsWith('/v1/public/maintenance') ? JSON.stringify({ ok: true, maintenance: m, inside: q.url!.includes(DOOR) }) : '{"ok":true,"from":"api"}'))));
  next = await listen(createServer((q, r) => r.end(`next ${q.url}`)));
});
beforeEach(() => void (m = { on: true, scope: 'all', reason: 'better', words: null, startsAt: new Date(Date.now() - 600_000).toISOString(), backAt: new Date(Date.now() + 1_800_000).toISOString() }));
afterAll(() => open.forEach((s) => s.close()));
const start = (o: Partial<EdgeOptions> = {}) => listen(edge({ serve: 'site', api, console: next, site: next, files: import.meta.dirname, ...o }) as Server);

it('yuhshi.com shows the page with 503, and search engines are asked to come back', async () => {
  const at = await start();
  const r = await fetch(`${at}/pricing`);
  expect(r.status).toBe(503);
  expect(Number(r.headers.get('retry-after'))).toBeGreaterThanOrEqual(300);
  expect(r.headers.get('cache-control')).toBe('no-store');
  const page = await r.text();
  expect(page).toContain('YuhShi will be right back');
  expect(page).toContain('making YuhShi better');
  // It loads nothing: no address but links to YuhShi's own pages.
  expect(page).not.toMatch(/<(link|img|script)[^>]+(src|href)=/);
  expect([...page.matchAll(/href="([^"]+)"/g)].map((x) => x[1])).toEqual(['https://yuhshi.com/safety', 'https://yuhshi.com/support', 'https://yuhshi.com/status']);
});
it('help, YuhSupport and the status page stay, and everything is back once it opens', async () => {
  const at = await start();
  for (const p of ['/status', '/safety', '/support/case', '/robots.txt']) expect(await (await fetch(at + p)).text(), p).toBe(`next ${p}`);
  expect(await (await fetch(`${at}/maintenance.json`)).json()).toMatchObject({ closed: true });
  m = null;
  const again = await start();
  expect(await (await fetch(`${again}/pricing`)).text()).toBe('next /pricing');
  expect(await (await fetch(`${again}/maintenance.json`)).json()).toEqual({ closed: false });
});
it('staff look inside with their key; a guessed one stays outside', async () => {
  const at = await start();
  expect((await fetch(`${at}/pricing?yuh-inside=${'x'.repeat(24)}`)).status).toBe(503);
  const r = await fetch(`${at}/pricing?a=1&yuh-inside=${DOOR}`, { redirect: 'manual' });
  expect([r.status, r.headers.get('location')]).toEqual([303, '/pricing?a=1']);
  const cookie = r.headers.get('set-cookie')!;
  expect(cookie).toMatch(/HttpOnly; SameSite=Lax/);
  expect(await (await fetch(`${at}/pricing`, { headers: { cookie: cookie.split(';')[0]! } })).text()).toBe('next /pricing');
});
it('only the app closed leaves yuhshi.com open; the app and the Console always load', async () => {
  m = { ...m!, scope: 'app' };
  expect((await fetch(`${await start()}/pricing`)).status).toBe(200);
  const app = await start({ serve: 'app' });
  expect(await (await fetch(`${app}/staff`)).text()).toBe('next /staff');
  expect(await (await fetch(`${app}/v1/me`)).json()).toMatchObject({ from: 'api' });
});
it('everything behind it off: the address closes itself', async () => {
  const at = await start({ closed: true, api: 'http://127.0.0.1:1' });
  expect((await fetch(at)).status).toBe(503);
  const app = await start({ serve: 'app', closed: true });
  expect((await fetch(`${app}/home`)).status).toBe(503);
  expect(await (await fetch(`${app}/staff`)).text()).toBe('next /staff');
});
it('closes on the minute, asks rarely, and an API that goes silent changes nothing', async () => {
  let at = Date.parse('2026-12-30T09:59:55Z');
  let asked = 0;
  let up = true;
  const w = closedWatch('http://api', false, async () => (asked++, up ? { maintenance: { ...m!, on: false, startsAt: '2026-12-30T10:00:00.000Z' } } : null), () => at);
  expect((await w.state())!.on).toBe(false);
  at += 6000;
  expect((await w.state())!.on).toBe(true);
  expect(asked).toBe(1);
  up = false;
  at += 60_000;
  await w.state();
  await new Promise((r) => setTimeout(r, 5));
  expect((await w.state())!.on).toBe(true);
});
it('says it takes longer once the time has passed, never a time that is over, and writes staff’s words safely', () => {
  const late = closedPage({ ...m!, backAt: '2026-01-01T00:00:00Z', words: '<b>Bigger</b> rooms' }, 'en');
  expect(late).toContain('taking a little longer');
  expect(late).not.toContain('<time');
  expect(late).toContain('&lt;b&gt;Bigger&lt;/b&gt; rooms');
});

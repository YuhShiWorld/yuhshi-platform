/** What stands at YuhShi's two addresses: files, the way to the API and the Console, the private door, sizes. */
import { createServer, request, type Server } from 'node:http';
import { connect } from 'node:http2';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { edge, type EdgeOptions } from '../src/server';
import { forgetTries } from '../src/gate';

const open: Server[] = [];
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, '127.0.0.1', () => (open.push(s), r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`))));
const files = mkdtempSync(join(tmpdir(), 'edge-'));
const HASHED = 'app-0123456789abcdef0123456789abcdef.js';
let api = '';
let next = '';
beforeAll(async () => {
  mkdirSync(join(files, 'static'));
  writeFileSync(join(files, 'index.html'), '<title>YuhShi</title>');
  writeFileSync(join(files, 'static', HASHED), 'run()'.repeat(400));
  writeFileSync(join(files, 'static', `${HASHED}.gz`), gzipSync('run()'.repeat(400)));
  writeFileSync(join(files, '..', 'edge-outside.txt'), 'never');
  api = await listen(createServer((req, res) => {
    let n = 0;
    req.on('data', (b: Buffer) => (n += b.length));
    req.on('end', () => {
      res.writeHead(req.url === '/v1/no' ? 404 : 200, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'], connection: 'close' });
      res.end(JSON.stringify({ path: req.url, method: req.method, bytes: n, cookie: req.headers.cookie, host: req.headers.host, via: req.headers['x-forwarded-host'] }));
    });
  }));
  next = await listen(createServer((req, res) => res.end(`next ${req.url}`)));
});
beforeEach(forgetTries);
afterAll(() => open.forEach((s) => s.close()));
const start = (o: Partial<EdgeOptions> = {}) => listen(edge({ serve: 'app', api, console: next, site: next, files, ...o }) as Server);
/** An address exactly as written: fetch would tidy it first. */
const raw = (at: string, path: string) => new Promise<{ status: number; body: string }>((r) => request({ host: '127.0.0.1', port: new URL(at).port, path }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => r({ status: x.statusCode!, body: b })); }).end());

describe('app.yuhshi.com', () => {
  it('gives the app for every address inside it, its files, and never one outside them', async () => {
    const at = await start();
    for (const p of ['/', '/home', '/settings/yuhcheck', '/@ama.mensah']) expect(await (await fetch(at + p)).text(), p).toContain('YuhShi');
    expect((await fetch(`${at}/static/gone.js`)).status).toBe(404);
    for (const p of ['/../edge-outside.txt', '/%2e%2e/edge-outside.txt', '/static/..%2f..%2fedge-outside.txt', '/%00']) expect((await raw(at, p)).body, p).not.toContain('never');
    expect((await fetch(at, { method: 'POST' })).status).toBe(405);
  });
  it('keeps hashed files for a year and asks again for the rest, sends them small, and in parts for sound and video', async () => {
    const at = await start();
    const js = await fetch(`${at}/static/${HASHED}`, { headers: { 'accept-encoding': 'gzip' } });
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect([js.headers.get('content-encoding'), await js.text()]).toEqual(['gzip', 'run()'.repeat(400)]);
    expect((await fetch(at)).headers.get('cache-control')).toBe('no-cache');
    const part = await fetch(`${at}/static/${HASHED}`, { headers: { range: 'bytes=5-9' } });
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 5-9/2000', 'run()']);
  });
  it('says what the app may use at all, and that no other page may show it', async () => {
    const h = (await fetch(await start())).headers;
    expect(h.get('permissions-policy')).toMatch(/camera=\(self\).*geolocation=\(\)/);
    expect(h.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(h.get('strict-transport-security')).toContain('includeSubDomains');
  });
  it('hands on every address the API answers at, so none opens the app instead', async () => {
    const src = join(import.meta.dirname, '..', '..', 'api', 'src');
    const paths = new Set<string>();
    for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts')))
      for (const [, path] of readFileSync(join(src, f), 'utf8').matchAll(/\bapp\.(?:get|post|put|patch|delete|all)(?:<[^(]*>)?\(\s*'(\/[^']+)'/g)) paths.add(path!);
    expect(paths.size).toBeGreaterThan(300);
    const at = await start();
    for (const path of [...paths].filter((x) => x !== '/health' && !/^\/(v1|internal)\//.test(x))) expect(await (await fetch(at + path)).json(), path).toMatchObject({ path });
  });
  it('hands the API and the Console on as they came, and says so when they can’t be reached', async () => {
    const at = await start();
    const r = await fetch(`${at}/v1/me/chat?x=1`, { method: 'POST', body: new Uint8Array(3_000_000), headers: { cookie: 's=1' } });
    expect(await r.json()).toMatchObject({ path: '/v1/me/chat?x=1', method: 'POST', bytes: 3_000_000, cookie: 's=1', via: at.slice(7) });
    expect(r.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
    expect((await fetch(`${at}/v1/no`)).status).toBe(404);
    expect(await (await fetch(`${at}/staff/x`)).text()).toBe('next /staff/x');
    const gone = await fetch(`${await start({ api: 'http://127.0.0.1:1' })}/v1/me`);
    expect([gone.status, (await gone.json()).code]).toEqual([502, 'unavailable']);
  });
  it('takes more than 32 MiB in one request over HTTP/2', async () => {
    const at = await start({ h2c: true });
    const s = connect(at);
    const up = s.request({ ':method': 'POST', ':path': '/v1/videos', 'content-type': 'video/mp4' });
    let body = '';
    up.setEncoding('utf8').on('data', (b: string) => (body += b));
    up.end(Buffer.alloc(40 * 1024 * 1024));
    await new Promise((r) => up.on('end', r));
    s.close();
    expect(JSON.parse(body).bytes).toBe(40 * 1024 * 1024);
  }, 30_000);
});
it('proves to phones that the address belongs to the app, once the store accounts are known, and never answers with the app itself', async () => {
  const bare = await start();
  for (const f of ['apple-app-site-association', 'assetlinks.json', 'other']) expect((await fetch(`${bare}/.well-known/${f}`)).status, f).toBe(404);
  const at = await start({ links: { appleTeam: 'AB12CD34EF', androidCerts: ['14:6D:E9'] } });
  const ios = await (await fetch(`${at}/.well-known/apple-app-site-association`)).json();
  expect(ios.applinks.details[0].appIDs).toEqual(['AB12CD34EF.com.yuhshi.app']);
  expect(JSON.stringify(ios)).toContain('"/settings/*"');
  expect(JSON.stringify(ios)).not.toContain('/continue');
  expect((await (await fetch(`${at}/.well-known/assetlinks.json`)).json())[0].target).toMatchObject({ package_name: 'com.yuhshi.app', sha256_cert_fingerprints: ['14:6D:E9'] });
  // YuhShi Lite for Android is named beside it, each with its own key.
  const both = await start({ links: { androidCerts: ['14:6D:E9'], liteCerts: ['AA:BB'] } });
  expect((await (await fetch(`${both}/.well-known/assetlinks.json`)).json()).map((x: { target: { package_name: string; sha256_cert_fingerprints: string[] } }) => [x.target.package_name, ...x.target.sha256_cert_fingerprints])).toEqual([['com.yuhshi.app', '14:6D:E9'], ['com.yuhshi.lite', 'AA:BB']]);
});
it('yuhshi.com is the public site alone', async () => {
  const at = await start({ serve: 'site' });
  for (const p of ['/pricing', '/v1/me']) expect(await (await fetch(at + p)).text()).toBe(`next ${p}`);
  expect(await (await fetch(`${at}/health`)).json()).toEqual({ ok: true });
  const named = (host: string) => new Promise<string | undefined>((r) => request({ host: '127.0.0.1', port: new URL(at).port, headers: { host } }, (x) => (x.resume(), r(x.headers.location))).end());
  expect([await named('status.yuhshi.com'), await named('partners.staging.yuhshi.com'), await named('yuhshi.com')]).toEqual(['https://yuhshi.com/status', 'https://staging.yuhshi.com/partners', undefined]);
});
describe('the test address’s private door', () => {
  const post = (at: string, password: string) => fetch(`${at}/private-door`, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
  it('shows nothing without the password, not even the API, and asks once for 30 days', async () => {
    const at = await start({ password: 'jollof on friday' });
    for (const p of ['/', '/v1/me', '/staff']) {
      const r = await fetch(at + p);
      expect([r.status, (await r.text()).includes('type="password"'), r.headers.get('x-robots-tag')]).toEqual([401, true, 'noindex, nofollow']);
    }
    expect((await post(at, 'jollof')).status).toBe(403);
    const ok = await post(at, 'jollof on friday');
    const cookie = ok.headers.get('set-cookie')!;
    expect([ok.status, cookie.includes('HttpOnly') && cookie.includes('Secure'), cookie.includes('jollof')]).toEqual([303, true, false]);
    const mark = cookie.split(';')[0]!;
    expect((await fetch(at, { headers: { cookie: mark } })).status).toBe(200);
    // Someone else's mark, or one with its days changed, opens nothing.
    expect((await fetch(at, { headers: { cookie: mark.replace(/=\d+/, '=9999999999999') } })).status).toBe(401);
    const other = await start({ password: 'another one entirely' });
    expect((await fetch(other, { headers: { cookie: mark } })).status).toBe(401);
  });
  it('stops guessing after ten tries in a minute, and lets a phone fetch its Home Screen picture', async () => {
    const at = await start({ password: 'jollof on friday' });
    for (let i = 0; i < 10; i++) await post(at, String(i));
    expect((await post(at, 'jollof on friday')).status).toBe(429);
    expect((await fetch(`${at}/alerts/icon-192.png`)).status).toBe(404);
  });
});

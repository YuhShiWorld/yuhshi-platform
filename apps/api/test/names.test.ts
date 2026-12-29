import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';

type R = { id: string; type: string; name: string; content: string; proxied?: boolean };
/** Cloudflare's API as names.py meets it. */
async function run(records: R[], token = 'good') {
  const changed: string[] = [];
  const api = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer good') return res.writeHead(403).end('{}');
      const say = (result: unknown) => res.end(JSON.stringify({ result }));
      if (url.pathname === '/zones') return say([{ id: 'z1' }]);
      if (req.method === 'GET') return say(records.filter((r) => r.name === url.searchParams.get('name')));
      changed.push(`${req.method} ${url.pathname.split('/').slice(4).join('/')}`);
      const b = JSON.parse(body) as R;
      if (req.method === 'POST') records.push({ ...b, id: `n${records.length}` });
      else Object.assign(records.find((r) => url.pathname.endsWith(r.id))!, b);
      return say({});
    });
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  const env = { PATH: process.env.PATH!, CLOUDFLARE_API: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, CLOUDFLARE_TOKEN: token, DOMAIN: 'staging.yuhshi.com', IP: '203.0.113.7', no_proxy: '*' };
  const out = await new Promise<{ code: number; said: string }>((ok) => execFile('python3', [new URL('../../../infra/anywhere/names.py', import.meta.url).pathname], { env }, (e, a, b) => ok({ code: e ? 1 : 0, said: a + b })));
  api.close();
  return { ...out, changed, records };
}
const mail: R = { id: 'm', type: 'MX', name: 'staging.yuhshi.com', content: 'mail' };

it('adds the eight names straight to the server, once, and touches nothing else', async () => {
  const first = await run([mail]);
  expect(first.code, first.said).toBe(0);
  const ours = first.records.filter((r) => r.type === 'A');
  expect(ours.map((r) => r.name)).toEqual(['', 'app.', 'api.', 'status.', 'partners.', 'pay.', 'rooms.', 'relay.'].map((n) => `${n}staging.yuhshi.com`));
  expect(ours.every((r) => r.content === '203.0.113.7' && r.proxied === false)).toBe(true);
  expect(first.records[0]).toEqual(mail);
  expect((await run(first.records)).changed).toEqual([]);
});
it('moves a name to a new server, and stops before changing anything where a name leads elsewhere', async () => {
  const moved = await run([{ id: 'a1', type: 'A', name: 'app.staging.yuhshi.com', content: '198.51.100.1' }]);
  expect(moved.changed).toContain('PATCH a1');
  const other = await run([{ id: 'c1', type: 'CNAME', name: 'relay.staging.yuhshi.com', content: 'elsewhere.example' }]);
  expect([other.code, other.changed]).toEqual([1, []]);
  expect(other.said).toContain('Nothing was changed');
  expect((await run([], 'bad')).said).toContain('refused this token');
});

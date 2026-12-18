/** Google Cloud vault and file store (rule 47): checked against a stand-in Google, so they work once connected. */
import { describe, expect, it } from 'vitest';
import { CloudStorageFileStore, metadataToken, secretId, SecretManagerVault } from '../src/google';

function fakeGoogle() {
  const secrets = new Map<string, string[]>();
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  const calls: string[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${url}`);
    if (url.startsWith('http://metadata.google.internal')) return json(200, { access_token: 'tok', expires_in: 3600 });
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    const sm = url.match(/secretmanager\.googleapis\.com\/v1\/projects\/yuhshi-live\/secrets(?:\?secretId=([^&]+)|\/([^/:?]+)(?:\/versions\/latest:access|:addVersion)?)$/);
    if (sm) {
      const id = (sm[1] ?? sm[2])!;
      if (sm[1]) {
        if (secrets.has(id)) return json(409, {});
        secrets.set(id, []);
        return json(200, {});
      }
      if (url.endsWith(':addVersion')) {
        secrets.get(id)!.push(JSON.parse(String(init.body)).payload.data);
        return json(200, {});
      }
      if (method === 'DELETE') return secrets.delete(id) ? json(200, {}) : json(404, {});
      const v = secrets.get(id);
      return v?.length ? json(200, { payload: { data: v[v.length - 1] } }) : json(404, {});
    }
    const up = url.match(/upload\/storage\/v1\/b\/media\/o\?uploadType=media&name=(.+)$/);
    if (up) {
      objects.set(decodeURIComponent(up[1]!), { bytes: new Uint8Array(init.body as Uint8Array), type: (init.headers as Record<string, string>)['content-type']! });
      return json(200, {});
    }
    const ob = url.match(/storage\/v1\/b\/media\/o\/([^?]+)(\?alt=media)?$/);
    if (ob) {
      const key = decodeURIComponent(ob[1]!);
      const o = objects.get(key);
      if (method === 'DELETE') return objects.delete(key) ? new Response(null, { status: 204 }) : json(404, {});
      if (!o) return json(404, {});
      return ob[2] ? new Response(o.bytes as unknown as BodyInit, { status: 200 }) : json(200, { contentType: o.type });
    }
    return json(500, {});
  };
  return { fetch, secrets, objects, calls };
}

describe('Google Cloud vault and file store', () => {
  it('turns vault names into Secret Manager ids and refuses odd ones', () => {
    expect(secretId('rooms/live/key')).toBe('yuhshi__rooms__live__key');
    expect(secretId('connections/klipy/live/api.key')).toBe('yuhshi__connections__klipy__live__api-_key');
    expect(() => secretId('a b')).toThrow();
    expect(() => secretId('a__b')).toThrow();
  });
  it('keeps, reads, replaces and removes secrets', async () => {
    const g = fakeGoogle();
    const v = new SecretManagerVault({ projectId: 'yuhshi-live', fetch: g.fetch });
    expect(await v.get('rooms/live/key')).toBeUndefined();
    await v.put('rooms/live/key', 'first');
    await v.put('rooms/live/key', 'second');
    expect(await v.get('rooms/live/key')).toBe('second');
    await v.put('connections/x/live/note', 'Kofi ✓ كوفي');
    expect(await v.get('connections/x/live/note')).toBe('Kofi ✓ كوفي');
    expect(await v.has('rooms/live/key')).toBe(true);
    await v.remove('rooms/live/key');
    expect(await v.has('rooms/live/key')).toBe(false);
    // One token from the metadata server for all of it.
    expect(g.calls.filter((c) => c.includes('metadata')).length).toBe(1);
  });
  it('keeps, reads and removes media in Cloud Storage', async () => {
    const g = fakeGoogle();
    const f = new CloudStorageFileStore({ bucket: 'media', fetch: g.fetch });
    await f.put('safety/now/r1/0', new Uint8Array([1, 2, 3]), 'image/jpeg');
    expect(await f.has('safety/now/r1/0')).toBe(true);
    expect(await f.get('safety/now/r1/0')).toEqual({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg' });
    await f.remove('safety/now/r1/0');
    expect(await f.get('safety/now/r1/0')).toBeNull();
  });
  it('asks the metadata server again only when the token is nearly over', async () => {
    let t = 0;
    let asked = 0;
    const token = metadataToken(async () => {
      asked += 1;
      return new Response(JSON.stringify({ access_token: `t${asked}`, expires_in: 120 }));
    }, () => t);
    expect(await token()).toBe('t1');
    t = 50_000;
    expect(await token()).toBe('t1');
    t = 70_000;
    expect(await token()).toBe('t2');
  });
});

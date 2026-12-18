/** Hosting on any provider (owner, 2026-12-18: "I can also use a different service ... not only google cloud"). */
import { describe, expect, it } from 'vitest';
import { migrate, pgliteDb } from '@yuhshi/db';
import { S3FileStore, signV4 } from '../src/s3-files';
import { sealedVault } from '../src/sealed-vault';

describe('any hosting provider', () => {
  it('signs S3 requests exactly as AWS documents (Signature Version 4, GET object example)', () => {
    const h = signV4({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      body: '',
      headers: { range: 'bytes=0-9' },
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(h.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });

  it('keeps, reads and removes media on an S3-compatible service', async () => {
    const kept = new Map<string, { body: Uint8Array; type: string }>();
    const fetch = async (url: string, init: RequestInit = {}) => {
      expect((init.headers as Record<string, string>).authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=key\//);
      const k = new URL(url).pathname;
      const m = init.method ?? 'GET';
      if (m === 'PUT') kept.set(k, { body: new Uint8Array(init.body as Uint8Array), type: (init.headers as Record<string, string>)['content-type']! });
      if (m === 'DELETE') kept.delete(k);
      const o = kept.get(k);
      if (m === 'PUT' || m === 'DELETE') return new Response(null, { status: 204 });
      if (!o) return new Response(null, { status: 404 });
      return new Response(m === 'HEAD' ? null : (o.body as unknown as BodyInit), { status: 200, headers: { 'content-type': o.type } });
    };
    const s = new S3FileStore({ endpoint: 'https://acc.r2.cloudflarestorage.com', region: 'auto', bucket: 'yuhshi-media', accessKeyId: 'key', secretAccessKey: 'secret', fetch });
    await s.put('safety/now/r 1/0', new Uint8Array([7, 8]), 'image/webp');
    expect([...kept.keys()]).toEqual(['/yuhshi-media/safety/now/r%201/0']);
    expect(await s.has('safety/now/r 1/0')).toBe(true);
    expect(await s.get('safety/now/r 1/0')).toEqual({ bytes: new Uint8Array([7, 8]), contentType: 'image/webp' });
    await s.remove('safety/now/r 1/0');
    expect(await s.get('safety/now/r 1/0')).toBeNull();
  });

  it('seals keys in the database under a master key it never keeps', async () => {
    const db = await pgliteDb();
    await migrate(db);
    const key = Buffer.alloc(32, 7).toString('base64');
    const v = sealedVault(db, key);
    await v.put('rooms/live/secret', 'Kofi ✓ كوفي');
    expect(await v.get('rooms/live/secret')).toBe('Kofi ✓ كوفي');
    const row = (await db.query<{ sealed: string }>('SELECT sealed FROM sealed_vault'))[0]!;
    expect(row.sealed).not.toContain('Kofi');
    // A sealed value moved to another name, or read with another master key, does not open.
    await db.query("INSERT INTO sealed_vault (name, sealed) VALUES ('rooms/live/key', $1)", [row.sealed]);
    await expect(v.get('rooms/live/key')).rejects.toThrow();
    await expect(sealedVault(db, Buffer.alloc(32, 8).toString('base64')).get('rooms/live/secret')).rejects.toThrow();
    await v.remove('rooms/live/secret');
    expect(await v.has('rooms/live/secret')).toBe(false);
    expect(() => sealedVault(db, 'short')).toThrow(/32 bytes/);
    await db.close();
  });
});

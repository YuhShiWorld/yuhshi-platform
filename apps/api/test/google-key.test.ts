import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { migrate, pgliteDb } from '@yuhshi/db';
import { googleKey, googleToken, MemoryVault, testConnection, vaultName } from '@yuhshi/providers';
import { connectedTranslator } from '../src/google';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const file = JSON.stringify({ type: 'service_account', project_id: 'yuhshi', client_email: 'yuhshi@yuhshi.iam.gserviceaccount.com', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) });

describe("Google's key file (owner, 2026-12-29: Google for everything but hosting)", () => {
  it('reads only a real key file', () => {
    expect(googleKey(file)?.project_id).toBe('yuhshi');
    for (const bad of [undefined, '', 'hello', '{}', 'null', '{"project_id":"x"}']) expect(googleKey(bad)).toBeNull();
  });
  it('signs in with a note Google can check, keeps the pass until it is nearly over, and never sends the key', async () => {
    let now = 1_800_000_000_000;
    const sent: string[] = [];
    const token = googleToken(googleKey(file)!, 'scope-a', async (_u, i) => (sent.push(i!.body!), { ok: true, status: 200, json: async () => ({ access_token: `t${sent.length}`, expires_in: 3600 }) }), () => now);
    expect([await token(), await token()]).toEqual(['t1', 't1']);
    now += 3590_000;
    expect(await token()).toBe('t2');
    const [head, claims, mark] = new URLSearchParams(sent[0]).get('assertion')!.split('.') as [string, string, string];
    expect(createVerify('sha256').update(`${head}.${claims}`).verify(pair.publicKey, Buffer.from(mark, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({ iss: 'yuhshi@yuhshi.iam.gserviceaccount.com', scope: 'scope-a', exp: 1_800_003_600 });
    expect(sent.join()).not.toContain('PRIVATE');
  });
  it('Test connection says what is wrong in plain words', async () => {
    const google = (translation: number, pass = true) => async (u: string) => ({ ok: u.includes('oauth2') || translation < 300, status: u.includes('oauth2') ? 200 : translation, json: async () => (pass ? { access_token: 't', expires_in: 3600 } : { error: 'invalid_grant' }) });
    const test = (f: ReturnType<typeof google>, key = file) => testConnection('google-translation', { serviceAccount: key }, f);
    expect((await test(google(200))).ok).toBe(true);
    expect((await test(google(200), 'my key')).message).toContain('not a key file');
    expect((await test(google(200, false))).message).toContain('refused this key');
    expect((await test(google(403))).message).toContain('Cloud Translation API');
  });
  it('translation starts when the key is pasted and stops with its switch, without a restart', async () => {
    const db = await pgliteDb();
    await migrate(db);
    const vault = new MemoryVault();
    const asked: string[] = [];
    const t = connectedTranslator({ db, vault, environment: 'test', fetch: async (u) => (asked.push(u), { ok: true, status: 200, json: async () => (u.includes('oauth2') ? { access_token: 't', expires_in: 3600 } : { translations: [{ translatedText: 'Hello' }] }) }) });
    const at = vaultName('google-cloud', 'test', 'serviceAccount');
    await t.look();
    expect(t.engine).toBeUndefined();
    await vault.put(at, 'not a key');
    await t.look();
    expect(t.engine).toBeUndefined();
    await vault.put(at, file);
    await t.look();
    expect(await t.engine!.translate('Bonjour', 'fr', 'en')).toBe('Hello');
    expect(asked).toEqual(['https://oauth2.googleapis.com/token', 'https://translation.googleapis.com/v3/projects/yuhshi/locations/global:translateText']);
    await db.query('INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ($1, $2, false, now())', ['partner:google-cloud', '*']);
    await t.look();
    expect(t.engine).toBeUndefined();
    await db.close();
  });
});

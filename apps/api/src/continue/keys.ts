/**
 * Continue with YuhShi: YuhShi's own signing keys (ES256) and the tokens signed with them. Keys are made by YuhShi's
 * server and kept sealed (seal.ts); a new one every keyRotateDays, the old one published keyKeepDays more so tokens
 * signed with it still check (registers/continue.v1.json signing).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair, importJWK, type JWK } from 'jose';
import { limits } from '@yuhshi/registers/continue';
import { seal, unseal } from '../seal';
import type { AppContext } from '../server';

const DAY = 86_400_000;
type Row = { kid: string; public_jwk: JWK; sealed: string; created_at: string | Date; retired_at: string | Date | null };

export const hashOf = (s: string) => createHash('sha256').update(s).digest('base64url');
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const randomId = (prefix: string, bytes = 16) => `${prefix}_${randomBytes(bytes).toString('base64url')}`;
/** A sign-in ID for one company only: two companies can never match people up (pairwise). */
export const subFor = (sectorKey: string, userId: string) => createHmac('sha256', sectorKey).update(`sub:${userId}`).digest('base64url').slice(0, 32);
/** A short-lived signed name for something, checked with the same key (pictures, relay replies). */
export const signed = (key: string, what: string) => createHmac('sha256', key).update(what).digest('base64url').slice(0, 24);

/** The key that signs now, made when there is none or the newest is older than keyRotateDays. */
export async function currentKey(ctx: AppContext): Promise<{ kid: string; key: CryptoKey | Uint8Array }> {
  const now = ctx.now();
  let row = (await ctx.db.query<Row>('SELECT * FROM continue_signing WHERE retired_at IS NULL ORDER BY created_at DESC LIMIT 1'))[0];
  if (!row || now.getTime() - new Date(row.created_at).getTime() > limits.keyRotateDays * DAY) {
    const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
    const kid = randomBytes(9).toString('base64url');
    const pub = { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' };
    const sealed = await seal(ctx.vault, JSON.stringify(await exportJWK(privateKey)));
    await ctx.db.transaction(async (tx) => {
      await tx.query('UPDATE continue_signing SET retired_at = $1 WHERE retired_at IS NULL', [now.toISOString()]);
      await tx.query('INSERT INTO continue_signing (kid, public_jwk, sealed, created_at) VALUES ($1, $2, $3, $4)', [kid, JSON.stringify(pub), sealed, now.toISOString()]);
    });
    row = (await ctx.db.query<Row>('SELECT * FROM continue_signing WHERE kid = $1', [kid]))[0]!;
  }
  const plain = await unseal(ctx.vault, row.sealed);
  if (!plain) throw new Error('The signing key could not be unsealed.');
  return { kid: row.kid, key: await importJWK(JSON.parse(plain) as JWK, 'ES256') };
}

/** Published keys: the current one and those retired less than keyKeepDays ago. Old ones are deleted. */
export async function publishedKeys(ctx: AppContext): Promise<JWK[]> {
  await currentKey(ctx);
  const cut = new Date(ctx.now().getTime() - limits.keyKeepDays * DAY).toISOString();
  await ctx.db.query('DELETE FROM continue_signing WHERE retired_at IS NOT NULL AND retired_at < $1', [cut]);
  const rows = await ctx.db.query<Row>('SELECT * FROM continue_signing ORDER BY created_at DESC');
  return rows.map((r) => (typeof r.public_jwk === 'string' ? JSON.parse(r.public_jwk) : r.public_jwk) as JWK);
}

export async function signToken(ctx: AppContext, claims: Record<string, unknown>, o: { issuer: string; audience: string; subject?: string; minutes: number; type?: string }): Promise<string> {
  const { kid, key } = await currentKey(ctx);
  const now = Math.floor(ctx.now().getTime() / 1000);
  let jwt = new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid, typ: o.type ?? 'JWT' }).setIssuer(o.issuer).setAudience(o.audience).setIssuedAt(now).setExpirationTime(now + o.minutes * 60).setJti(randomBytes(12).toString('base64url'));
  if (o.subject) jwt = jwt.setSubject(o.subject);
  return jwt.sign(key);
}

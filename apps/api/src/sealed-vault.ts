/**
 * A vault for any hosting provider (owner, 2026-12-18: "I can also use a different service for this and not only google
 * cloud"; registers/hosting.v1.json providers). Each key is sealed with AES-256-GCM under a master key the server gets
 * from its environment (YUHSHI_VAULT_KEY, 32 bytes as base64) and kept in the database, so a stolen database alone gives
 * nothing. On Google Cloud, Secret Manager is used instead.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Db } from '@yuhshi/db';
import type { SecretVault } from '@yuhshi/providers';

export function sealedVault(db: Pick<Db, 'query'>, masterKey: string): SecretVault {
  const key = Buffer.from(masterKey, 'base64');
  if (key.length !== 32) throw new Error('YUHSHI_VAULT_KEY must be 32 bytes as base64 (openssl rand -base64 32)');
  const seal = (name: string, value: string) => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(name, 'utf8'));
    const body = Buffer.concat([c.update(value, 'utf8'), c.final()]);
    return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`;
  };
  const open = (name: string, sealed: string) => {
    const [v, iv, tag, body] = sealed.split('.');
    if (v !== 'v1' || !iv || !tag || body === undefined) throw new Error(`Sealed value for ${name} is not readable`);
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAAD(Buffer.from(name, 'utf8'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
  };
  return {
    async put(name, value) {
      await db.query('INSERT INTO sealed_vault (name, sealed, updated_at) VALUES ($1, $2, now()) ON CONFLICT (name) DO UPDATE SET sealed = $2, updated_at = now()', [name, seal(name, value)]);
    },
    async get(name) {
      const row = (await db.query<{ sealed: string }>('SELECT sealed FROM sealed_vault WHERE name = $1', [name]))[0];
      return row ? open(name, row.sealed) : undefined;
    },
    async has(name) {
      return (await db.query('SELECT 1 FROM sealed_vault WHERE name = $1', [name])).length > 0;
    },
    async remove(name) {
      await db.query('DELETE FROM sealed_vault WHERE name = $1', [name]);
    },
  };
}

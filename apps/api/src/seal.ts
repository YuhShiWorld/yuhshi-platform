import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { SecretVault } from '@yuhshi/providers';

/** Where the sealing key lives: only in the vault (G5), never in code or the database. */
export const SEAL_KEY_NAME = 'platform/seal-key';

async function key(vault: SecretVault): Promise<Buffer> {
  let k = await vault.get(SEAL_KEY_NAME);
  if (!k) {
    k = randomBytes(32).toString('base64url');
    await vault.put(SEAL_KEY_NAME, k);
  }
  return Buffer.from(k, 'base64url');
}

/**
 * Seals a small secret (AES-256-GCM) before it is written to the database, e.g. Apple's token that is kept
 * only so it can be revoked, or a name offered once to prefill the real-name field.
 */
export async function seal(vault: SecretVault, plain: string): Promise<string> {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', await key(vault), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), body.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

export async function unseal(vault: SecretVault, sealed: string): Promise<string | null> {
  const [v, iv, body, tag] = sealed.split('.');
  if (v !== 'v1' || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', await key(vault), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

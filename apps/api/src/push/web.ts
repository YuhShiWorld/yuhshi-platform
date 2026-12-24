import { createCipheriv, createHmac, createPrivateKey, createSign, ECDH, createECDH, randomBytes } from 'node:crypto';
import type { SecretVault } from '@yuhshi/providers';

/**
 * Web push by the standards alone (RFC 8291 for the sealed words, RFC 8292 for who sends them), so no library and no
 * account is needed. Only the person's own browser can open an alert; its push service sees that one was sent.
 */
const KEYS = 'push/web';
export interface WebKeys { publicKey: string; privateKey: string }

/** The pair as browsers' own standard writes it. A private key can come a byte short (1 in 256): it is filled to 32 bytes. */
export function pair(e: ECDH): WebKeys {
  const d = e.getPrivateKey();
  return { publicKey: e.getPublicKey('base64url'), privateKey: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString('base64url') };
}

/** YuhShi's own key pair, made once and kept only in the vault. */
export async function webKeys(vault: SecretVault): Promise<WebKeys> {
  const kept = await vault.get(KEYS);
  if (kept) return JSON.parse(kept) as WebKeys;
  const e = createECDH('prime256v1');
  e.generateKeys();
  const made = pair(e);
  await vault.put(KEYS, JSON.stringify(made));
  return made;
}

const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();
/** The words sealed for one browser. `with` fixes the salt and the sender's key in the test of the standard's own example. */
export function sealed(words: string, to: { p256dh: string; auth: string }, with_: { salt?: Buffer; privateKey?: Buffer } = {}): Buffer {
  const theirs = Buffer.from(to.p256dh, 'base64url');
  const e: ECDH = createECDH('prime256v1');
  if (with_.privateKey) e.setPrivateKey(with_.privateKey);
  else e.generateKeys();
  const ours = e.getPublicKey();
  const salt = with_.salt ?? randomBytes(16);
  const ikm = hmac(hmac(Buffer.from(to.auth, 'base64url'), e.computeSecret(theirs)), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const key = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const c = createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(words, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, body]);
}

const part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
/** A signed note of who is speaking: ES256 for browsers and Apple. */
export function es256(header: object, claims: object, key: Parameters<typeof createPrivateKey>[0]): string {
  const head = `${part({ alg: 'ES256', ...header })}.${part(claims)}`;
  return `${head}.${createSign('sha256').update(head).sign({ key: createPrivateKey(key), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
export function vapid(endpoint: string, keys: WebKeys, contact: string, now: Date): string {
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url'), d: keys.privateKey };
  const token = es256({ typ: 'JWT' }, { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: contact }, { key: jwk, format: 'jwk' } as never);
  return `vapid t=${token}, k=${keys.publicKey}`;
}

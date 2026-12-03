
/**
 * Seals work kept locked on a shared phone (W3). The key comes from YuhShi only while its owner is signed
 * in (`GET /v1/me/lock-key`) and is held in memory, never written to the phone, so locked work stays
 * unreadable to anyone else who uses the phone until its owner signs in again.
 */
export interface Sealer {
  seal(plain: string): Promise<string>;
  /** The original text, or null when the key is wrong or the sealed text was changed. */
  open(sealed: string): Promise<string | null>;
  /** Files (a video downloaded for later): version byte, 12-byte nonce, then the sealed bytes. */
  sealBytes(plain: Uint8Array): Promise<Uint8Array>;
  /** The original bytes, or null when the key is wrong or the file was changed. */
  openBytes(sealed: Uint8Array): Promise<Uint8Array | null>;
}

function fromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toB64url(b: Uint8Array): string {
  let bin = '';
  for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface Gcm {
  encrypt(nonce: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  decrypt(nonce: Uint8Array, body: Uint8Array): Promise<Uint8Array>;
}

/** The platform's own AES-GCM (browsers, Node) where it exists; elsewhere (React Native) a small audited library, loaded only then. */
async function gcmFor(key: Uint8Array): Promise<Gcm> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (subtle) {
    const k = await subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return {
      encrypt: async (iv, plain) => new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, plain as BufferSource)),
      decrypt: async (iv, body) => new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, k, body as BufferSource)),
    };
  }
  const { gcm } = await import('@noble/ciphers/aes.js');
  return {
    encrypt: async (iv, plain) => gcm(key, iv).encrypt(plain),
    decrypt: async (iv, body) => gcm(key, iv).decrypt(body),
  };
}

/** AES-256-GCM with a fresh 12-byte nonce for every value. Both implementations write the same format. */
export function aesGcmSealer(keyB64url: string, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)), impl?: () => Promise<Gcm>): Sealer {
  const key = fromB64url(keyB64url);
  if (key.length !== 32) throw new Error('The lock key must be 32 bytes');
  let cipher: Promise<Gcm> | null = null;
  const get = () => (cipher ??= impl ? impl() : gcmFor(key));
  return {
    async seal(plain) {
      const nonce = random(12);
      const body = await (await get()).encrypt(nonce, new TextEncoder().encode(plain));
      return `s1.${toB64url(nonce)}.${toB64url(body)}`;
    },
    async sealBytes(plain) {
      const nonce = random(12);
      const body = await (await get()).encrypt(nonce, plain);
      const out = new Uint8Array(13 + body.length);
      out[0] = 1;
      out.set(nonce, 1);
      out.set(body, 13);
      return out;
    },
    async openBytes(sealed) {
      if (sealed.length < 29 || sealed[0] !== 1) return null;
      try {
        return await (await get()).decrypt(sealed.subarray(1, 13), sealed.subarray(13));
      } catch {
        return null;
      }
    },
    async open(sealed) {
      const [v, nonce, body] = sealed.split('.');
      if (v !== 's1' || !nonce || !body) return null;
      try {
        return new TextDecoder().decode(await (await get()).decrypt(fromB64url(nonce), fromB64url(body)));
      } catch {
        return null;
      }
    },
  };
}

/** For tests: the library path that phones use, to prove both write and read the same sealed text. */
export async function nobleGcm(key: Uint8Array): Promise<Gcm> {
  const { gcm } = await import('@noble/ciphers/aes.js');
  return { encrypt: async (iv, p) => gcm(key, iv).encrypt(p), decrypt: async (iv, b) => gcm(key, iv).decrypt(b) };
}
export { fromB64url as lockKeyBytes };

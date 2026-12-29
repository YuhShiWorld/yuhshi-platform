/**
 * One Google key for what YuhShi asks of Google (owner, 2026-12-29: Google for everything the build needs except
 * hosting): translation, and alerts to the Android app. YuhShi doesn't run on Google, so it signs in with a service
 * account's key file, pasted once in the Console (connector `google-cloud`) and kept in the vault. The file itself never
 * leaves YuhShi: Google gets a note signed with it and answers with a pass for an hour.
 */
export interface GoogleKey { client_email: string; private_key: string; project_id: string }
type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** The key file's text as a key; null when it isn't one. */
export function googleKey(text: string | null | undefined): GoogleKey | null {
  try {
    const k = JSON.parse(text ?? '') as Partial<GoogleKey> | null;
    return k && typeof k.client_email === 'string' && typeof k.project_id === 'string' && typeof k.private_key === 'string' && k.private_key.includes('PRIVATE KEY') ? (k as GoogleKey) : null;
  } catch {
    return null;
  }
}

const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const words = (x: unknown) => url64(new TextEncoder().encode(JSON.stringify(x)));

/** A pass for `scope`, kept until a minute before it ends. */
export function googleToken(key: GoogleKey, scope: string, fetch: Fetch, now: () => number = Date.now): () => Promise<string> {
  let kept: { value: string; until: number } | null = null;
  return async () => {
    if (kept && kept.until > now() + 60_000) return kept.value;
    const iat = Math.floor(now() / 1000);
    const note = `${words({ alg: 'RS256', typ: 'JWT' })}.${words({ iss: key.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
    const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
    const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const signed = await crypto.subtle.sign(rsa, await crypto.subtle.importKey('pkcs8', der, rsa, false, ['sign']), new TextEncoder().encode(note));
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${note}.${url64(new Uint8Array(signed))}`,
    });
    const j = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new Error('Google refused the key.');
    kept = { value: j.access_token, until: now() + (j.expires_in ?? 3600) * 1000 };
    return kept.value;
  };
}
export const TRANSLATION_SCOPE = 'https://www.googleapis.com/auth/cloud-translation';
export const ALERTS_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

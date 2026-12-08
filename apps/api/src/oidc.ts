import { createHash } from 'node:crypto';
import { SignJWT, createLocalJWKSet, importPKCS8, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';

/**
 * Sign in with Google, Microsoft and Apple (L17), using OpenID Connect directly: no provider script ever
 * loads in YuhShi's pages. Only openid, email and profile are asked for. People are matched by the
 * provider's permanent number for them, never by email.
 */
export type OutsideProvider = 'google' | 'microsoft' | 'apple';
export const OUTSIDE_PROVIDERS: readonly OutsideProvider[] = ['google', 'microsoft', 'apple'];

export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;

interface ProviderConfig {
  connector: string;
  authorize: string;
  token: string;
  jwks: string;
  revoke?: string;
  /** Apple answers with a form POST, so the address bar never holds the code. */
  formPost: boolean;
  pkce: boolean;
  /** Whether the provider's "email verified" can be trusted to skip YuhShi's own email confirmation. */
  trustsEmailVerified: boolean;
  issuer(claims: JWTPayload): string | null;
  subject(claims: JWTPayload): string | null;
  clientId(creds: Record<string, string>): string;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

export const PROVIDERS: Record<OutsideProvider, ProviderConfig> = {
  google: {
    connector: 'google-signin',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    jwks: 'https://www.googleapis.com/oauth2/v3/certs',
    formPost: false,
    pkce: true,
    trustsEmailVerified: true,
    issuer: (c) => (c.iss === 'accounts.google.com' ? 'accounts.google.com' : 'https://accounts.google.com'),
    subject: (c) => str(c.sub),
    clientId: (k) => k.clientId ?? '',
  },
  microsoft: {
    connector: 'microsoft-signin',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    jwks: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
    formPost: false,
    pkce: true,
    // Microsoft accounts can carry an email nobody confirmed, so YuhShi always confirms it itself.
    trustsEmailVerified: false,
    issuer: (c) => (str(c.tid) && /^[0-9a-f-]{36}$/i.test(c.tid as string) ? `https://login.microsoftonline.com/${c.tid}/v2.0` : null),
    // The same person is the same object id within the same tenant (ways-in register: oid+tid).
    subject: (c) => (str(c.oid) && str(c.tid) ? `${c.tid}:${c.oid}` : null),
    clientId: (k) => k.clientId ?? '',
  },
  apple: {
    connector: 'apple-signin',
    authorize: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token',
    jwks: 'https://appleid.apple.com/auth/keys',
    revoke: 'https://appleid.apple.com/auth/revoke',
    formPost: true,
    pkce: false,
    trustsEmailVerified: true,
    issuer: () => 'https://appleid.apple.com',
    subject: (c) => str(c.sub),
    clientId: (k) => k.servicesId ?? '',
  },
};

export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function authorizeUrl(p: OutsideProvider, creds: Record<string, string>, a: { state: string; nonce: string; verifier: string; redirectUri: string }): string {
  const cfg = PROVIDERS[p];
  const q = new URLSearchParams({
    client_id: cfg.clientId(creds),
    redirect_uri: a.redirectUri,
    response_type: 'code',
    scope: p === 'apple' ? 'openid email name' : 'openid email profile',
    state: a.state,
    nonce: a.nonce,
  });
  if (cfg.formPost) q.set('response_mode', 'form_post');
  if (cfg.pkce) {
    q.set('code_challenge', pkceChallenge(a.verifier));
    q.set('code_challenge_method', 'S256');
  }
  if (p === 'google') q.set('prompt', 'select_account');
  if (p === 'microsoft') q.set('prompt', 'select_account');
  return `${cfg.authorize}?${q.toString()}`;
}

/** Apple's client secret is a short-lived token signed with the team's key (made fresh for each call). */
async function clientSecret(p: OutsideProvider, creds: Record<string, string>, now: Date): Promise<string> {
  if (p !== 'apple') return creds.clientSecret ?? '';
  const key = await importPKCS8(creds.privateKey ?? '', 'ES256');
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: creds.keyId ?? '' })
    .setIssuer(creds.teamId ?? '')
    .setSubject(creds.servicesId ?? '')
    .setAudience('https://appleid.apple.com')
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(key);
}

export async function exchangeCode(
  p: OutsideProvider,
  creds: Record<string, string>,
  a: { code: string; verifier: string; redirectUri: string; now: Date },
  http: HttpFetch,
): Promise<{ idToken: string; refreshToken: string | null } | null> {
  const cfg = PROVIDERS[p];
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: a.code,
    redirect_uri: a.redirectUri,
    client_id: cfg.clientId(creds),
    client_secret: await clientSecret(p, creds, a.now),
  });
  if (cfg.pkce) body.set('code_verifier', a.verifier);
  try {
    const res = await http(cfg.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString() });
    if (!res.ok) return null;
    const data = (await res.json()) as { id_token?: unknown; refresh_token?: unknown };
    const idToken = str(data.id_token);
    return idToken ? { idToken, refreshToken: str(data.refresh_token) } : null;
  } catch {
    return null;
  }
}

const jwksCache = new Map<string, { at: number; set: ReturnType<typeof createLocalJWKSet>; kids: Set<string> }>();

async function keySet(url: string, kid: string | undefined, http: HttpFetch, now: number) {
  const cached = jwksCache.get(url);
  if (cached && now - cached.at < 60 * 60 * 1000 && (!kid || cached.kids.has(kid))) return cached.set;
  const res = await http(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error('keys unavailable');
  const jwks = (await res.json()) as JSONWebKeySet;
  const entry = { at: now, set: createLocalJWKSet(jwks), kids: new Set(jwks.keys.map((k) => k.kid ?? '')) };
  jwksCache.set(url, entry);
  return entry.set;
}

/** For tests: forget cached provider keys. */
export function clearKeyCache() {
  jwksCache.clear();
}

export interface OutsideIdentity {
  subject: string;
  email: string | null;
  /** True only when this provider's word on the email can be trusted (ways-in register). */
  emailTrusted: boolean;
  name: string | null;
}

/** Checks the provider's signature, issuer, audience, expiry and the one-time nonce, then reads who it is. */
export async function verifyIdToken(p: OutsideProvider, idToken: string, a: { clientId: string; nonce: string; now: Date }, http: HttpFetch): Promise<OutsideIdentity | null> {
  const cfg = PROVIDERS[p];
  try {
    const [h] = idToken.split('.');
    const header = JSON.parse(Buffer.from(h ?? '', 'base64url').toString('utf8')) as { kid?: string };
    const keys = await keySet(cfg.jwks, header.kid, http, a.now.getTime());
    const { payload } = await jwtVerify(idToken, keys, { audience: a.clientId, currentDate: a.now, clockTolerance: 60 });
    const expectedIssuer = cfg.issuer(payload);
    if (!expectedIssuer || payload.iss !== expectedIssuer) return null;
    if (payload.nonce !== a.nonce) return null;
    const subject = cfg.subject(payload);
    if (!subject) return null;
    const email = str(payload.email)?.toLowerCase() ?? null;
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    const name = str(payload.name) ?? ([str(payload.given_name), str(payload.family_name)].filter(Boolean).join(' ') || null);
    return { subject, email, emailTrusted: !!email && cfg.trustsEmailVerified && verified, name };
  } catch {
    return null;
  }
}

/** Revokes Apple's token when someone disconnects Apple (Apple requires this). Best effort; never throws. */
export async function revokeApple(creds: Record<string, string>, token: string, now: Date, http: HttpFetch): Promise<boolean> {
  try {
    const body = new URLSearchParams({ client_id: creds.servicesId ?? '', client_secret: await clientSecret('apple', creds, now), token, token_type_hint: 'refresh_token' });
    const res = await http(PROVIDERS.apple.revoke!, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    return res.ok;
  } catch {
    return false;
  }
}

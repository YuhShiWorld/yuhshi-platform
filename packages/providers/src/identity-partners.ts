/**
 * Real ID-check partners for getting back into an account (Sign-Up and Sign-In Framework, decision F; D4 partners):
 * Incode everywhere it is switched on, Smile ID for national ID records in the countries it covers. The partner checks
 * a government ID and a live selfie; YuhShi compares the name on the ID with the account's real name in memory and
 * keeps only yes or no (L19). No document, selfie, number or birth date is ever stored.
 */
import type { IdentityCheckProvider, IdentityOutcome } from './identity';

export type JsonFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class IdentityCheckError extends Error {}

/** The same person's name, written in any order, case, accents or punctuation. Short names must match whole. */
export function namesMatch(a: string, b: string): boolean {
  const words = (s: string) =>
    new Set(
      s
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 1),
    );
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return false;
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  for (const w of small) if (!big.has(w)) return false;
  // One shared word is not enough unless both names are that one word.
  return small.size >= 2 || (x.size === 1 && y.size === 1);
}

async function read(res: { ok: boolean; status: number; json(): Promise<unknown> }, partner: string): Promise<Record<string, unknown>> {
  if (res.status === 401 || res.status === 403) throw new IdentityCheckError(`${partner} refused the keys.`);
  if (!res.ok) throw new IdentityCheckError(`${partner} answered with an error (${res.status}).`);
  return ((await res.json()) ?? {}) as Record<string, unknown>;
}

/**
 * Incode Omni: a session is started on the server, the person finishes it on Incode's own page, and the score says
 * whether the ID and selfie passed. The session's token travels inside the reference, which the API keeps sealed.
 */
export function incodeIdentity(creds: { apiKey: string; baseUrl: string; flowId: string; clientId?: string }, fetch: JsonFetch): IdentityCheckProvider {
  const base = creds.baseUrl.replace(/\/$/, '');
  const headers = (token?: string) => ({ 'x-api-key': creds.apiKey, 'api-version': '1.0', 'content-type': 'application/json', accept: 'application/json', ...(token ? { 'X-Incode-Hardware-Id': token } : {}) });
  return {
    name: 'incode',
    async start(input) {
      const s = await read(
        await fetch(`${base}/omni/start`, { method: 'POST', headers: headers(), body: JSON.stringify({ countryCode: 'ALL', configurationId: creds.flowId, externalCustomerId: input.requestId, redirectionUrl: input.returnUrl }) }),
        'Incode',
      );
      const token = String(s.token ?? '');
      const interviewId = String(s.interviewId ?? '');
      if (!token || !interviewId) throw new IdentityCheckError('Incode did not start a session.');
      const q = creds.clientId ? `?clientId=${encodeURIComponent(creds.clientId)}` : '';
      const u = await read(await fetch(`${base}/0/omni/onboarding-url${q}`, { method: 'GET', headers: headers(token) }), 'Incode');
      if (typeof u.url !== 'string') throw new IdentityCheckError('Incode did not give a page to finish the check.');
      return { ref: `incode:${interviewId}:${token}`, url: u.url };
    },
    async outcome(ref, realName) {
      const [, interviewId, token] = ref.split(':');
      if (!interviewId || !token) return 'failed';
      const score = await read(await fetch(`${base}/omni/get/score?id=${encodeURIComponent(interviewId)}`, { method: 'GET', headers: headers(token) }), 'Incode');
      const status = String((score.overall as { status?: string } | undefined)?.status ?? 'UNKNOWN');
      if (status === 'FAIL' || status === 'MANUAL_FAIL') return 'no-match';
      if (status !== 'OK' && status !== 'MANUAL_OK') return 'pending';
      const ocr = await read(await fetch(`${base}/omni/get/ocr-data?id=${encodeURIComponent(interviewId)}`, { method: 'GET', headers: headers(token) }), 'Incode');
      const name =
        (ocr.name as { fullName?: string } | undefined)?.fullName ??
        (typeof ocr.fullName === 'string' ? ocr.fullName : undefined) ??
        ((score.governmentValidation as { registryData?: { fullName?: string } } | undefined)?.registryData?.fullName);
      // Without a name on the ID the account cannot be matched: no is safer than a guess.
      if (!name) return 'failed';
      return namesMatch(name, realName) ? 'match' : 'no-match';
    },
  };
}

export type SmileIdType = { country: string; id_type: string; verification_method: string };

/** Smile ID's request signature: HMAC-SHA256 of timestamp, partner ID and "sid_request", in base64 (Web Crypto). */
export async function smileSignature(apiKey: string, partnerId: string, timestamp: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(apiKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}${partnerId}sid_request`)));
  let bin = '';
  for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Compares two strings in time that does not depend on where they differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface SmileIdentity extends IdentityCheckProvider {
  /** True when a callback really came from Smile ID (its signature over its timestamp). */
  verifyCallback(body: Record<string, unknown>): Promise<boolean>;
  /** The request id a callback is about (our own id, sent as the user id). */
  callbackRef(body: Record<string, unknown>): string | null;
  /** Yes or no from a callback, compared with the account's real name; nothing else is kept. */
  callbackOutcome(body: Record<string, unknown>, realName: string): IdentityOutcome;
}

/**
 * Smile ID through a single-use Smile Link: the person checks a national ID or passport with a selfie on Smile ID's
 * page and comes back to YuhShi; the result arrives at YuhShi's callback, never through the person's browser.
 */
export function smileIdentity(
  creds: { partnerId: string; apiKey: string },
  opts: { sandbox: boolean; callbackUrl: string; privacyUrl: string; logoUrl?: string; idTypes: SmileIdType[]; passCodes: string[]; now?: () => Date },
  fetch: JsonFetch,
): SmileIdentity {
  const base = opts.sandbox ? 'https://testapi.smileidentity.com' : 'https://api.smileidentity.com';
  const now = opts.now ?? (() => new Date());
  return {
    name: 'smile-id',
    async start(input) {
      const timestamp = now().toISOString();
      const types = input.country ? opts.idTypes.filter((t) => t.country === input.country) : opts.idTypes;
      if (!types.length) throw new IdentityCheckError('Smile ID has no ID type for this country.');
      const res = await read(
        await fetch(`${base}/v1/smile_links`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            partner_id: creds.partnerId,
            signature: await smileSignature(creds.apiKey, creds.partnerId, timestamp),
            timestamp,
            name: input.purpose === 'getting-paid' ? 'YuhShi: confirm who you are, to get paid' : 'YuhShi: get back into your account',
            company_name: 'YuhShi',
            id_types: types,
            callback_url: input.purpose === 'getting-paid' ? `${opts.callbackUrl}/getting-paid` : opts.callbackUrl,
            data_privacy_policy_url: opts.privacyUrl,
            ...(opts.logoUrl ? { logo_url: opts.logoUrl } : {}),
            is_single_use: true,
            user_id: input.requestId,
            partner_params: { user_id: input.requestId, purpose: input.purpose ?? 'account-recovery' },
            expires_at: new Date(now().getTime() + 24 * 3600_000).toISOString(),
            redirect_url: input.returnUrl,
          }),
        }),
        'Smile ID',
      );
      if (typeof res.link !== 'string') throw new IdentityCheckError('Smile ID did not give a link.');
      return { ref: `smile-id:${input.requestId}`, url: res.link };
    },
    // Results come by callback; until one arrives the check is waiting.
    async outcome() {
      return 'pending';
    },
    async verifyCallback(body) {
      const sig = typeof body.signature === 'string' ? body.signature : '';
      const ts = typeof body.timestamp === 'string' ? body.timestamp : '';
      if (!sig || !ts) return false;
      return sameText(await smileSignature(creds.apiKey, creds.partnerId, ts), sig);
    },
    callbackRef(body) {
      const p = (body.PartnerParams ?? body.partner_params) as { user_id?: unknown } | undefined;
      const id = p?.user_id ?? body.user_id;
      return typeof id === 'string' && id ? id : null;
    },
    callbackOutcome(body, realName) {
      const code = String(body.ResultCode ?? '');
      if (!code) return 'failed';
      if (!opts.passCodes.includes(code)) return 'no-match';
      const name = typeof body.FullName === 'string' ? body.FullName : '';
      if (!name) return 'failed';
      return namesMatch(name, realName) ? 'match' : 'no-match';
    },
  };
}

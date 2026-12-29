/**
 * "Test connection" for each partner: one harmless read with the keys the owner pasted.
 * Never moves money or sends a message. `fetch` is passed in so tests run offline.
 */
import { googleKey, googleToken, TRANSLATION_SCOPE } from './google-key';

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number }>;

export interface ConnectionTestResult {
  ok: boolean;
  /** Plain words for the staff screen; never contains a key. */
  message: string;
}

type Creds = Record<string, string>;
type Tester = (creds: Creds, fetch: Fetch) => Promise<ConnectionTestResult>;

const basic = (user: string, pass: string) => `Basic ${btoa(`${user}:${pass}`)}`;

async function check(fetch: Fetch, url: string, headers: Record<string, string>): Promise<ConnectionTestResult> {
  try {
    const res = await fetch(url, { method: 'GET', headers });
    if (res.ok) return { ok: true, message: 'Connected. The keys work.' };
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'The partner refused these keys. Check you copied them from the right account and mode.' };
    return { ok: false, message: `The partner answered with an error (${res.status}). Try again later.` };
  } catch {
    return { ok: false, message: 'The partner could not be reached. Try again later.' };
  }
}

/** Testers by the `test` name in the connectors register. */
export const connectionTesters: Record<string, Tester> = {
  'stripe-balance': (c, f) => check(f, 'https://api.stripe.com/v1/balance', { authorization: `Bearer ${c.secretKey}` }),
  'razorpay-payments': (c, f) => check(f, 'https://api.razorpay.com/v1/payments?count=1', { authorization: basic(c.keyId!, c.keySecret!) }),
  'flutterwave-balances': (c, f) => check(f, 'https://api.flutterwave.com/v3/balances', { authorization: `Bearer ${c.secretKey}` }),
  'infobip-balance': (c, f) => check(f, `https://${(c.baseUrl ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '')}/account/1/balance`, { authorization: `App ${c.apiKey}` }),
  'paystack-balance': (c, f) => check(f, 'https://api.paystack.co/balance', { authorization: `Bearer ${c.secretKey}` }),
  'xendit-balance': (c, f) => check(f, 'https://api.xendit.co/balance', { authorization: basic(c.secretKey!, '') }),
  'twilio-account': (c, f) => check(f, `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.accountSid ?? '')}.json`, { authorization: basic(c.accountSid!, c.authToken!) }),
  'africastalking-user': (c, f) => check(f, `https://api.africastalking.com/version1/user?username=${encodeURIComponent(c.username ?? '')}`, { apiKey: c.apiKey!, accept: 'application/json' }),
};

/** MetaDefender: the key works, and the account has the private mode YuhShi needs before it sends a file. */
connectionTesters['metadefender-account'] = async (c, f) => {
  let paid: unknown;
  const r = await check(async (url, init) => {
    const res = (await f(url, init)) as Awaited<ReturnType<Fetch>> & { json?: () => Promise<unknown> };
    if (res.ok && res.json) paid = ((await res.json()) as { paid_user?: unknown }).paid_user;
    return res;
  }, 'https://api.metadefender.com/v4/apikey/', { apikey: c.apiKey! });
  return r.ok && paid !== 1 ? { ok: false, message: 'The key works, but this account has no private mode, so YuhShi sends it no files. Choose a paid plan at OPSWAT, then test again.' } : r;
};

/** Google Web Risk: the key works, and Google's own test page is found, as it must be. */
connectionTesters['web-risk-search'] = async (c, f) => {
  let found = false;
  const r = await check(async (url, init) => {
    const res = (await f(url, init)) as Awaited<ReturnType<Fetch>> & { json?: () => Promise<unknown> };
    if (res.ok && res.json) found = !!((await res.json()) as { threat?: unknown }).threat;
    return res;
  }, `https://webrisk.googleapis.com/v1/uris:search?threatTypes=MALWARE&uri=${encodeURIComponent('http://testsafebrowsing.appspot.com/s/malware.html')}`, { 'x-goog-api-key': c.apiKey! });
  return r.ok && !found ? { ok: false, message: 'The key works, but Google’s own test page was not found. Test again in a few minutes.' } : r;
};

/** Google: the key file signs in, and translation answers with it. */
connectionTesters['google-translation'] = async (c, f) => {
  const key = googleKey(c.serviceAccount);
  if (!key) return { ok: false, message: 'This is not a key file. Paste everything in the .json file Google gave you, from the first { to the last }.' };
  type Full = Parameters<typeof googleToken>[2];
  const pass = await googleToken(key, TRANSLATION_SCOPE, f as Full)().catch(() => null);
  if (!pass) return { ok: false, message: 'Google refused this key. Make a new one for the same service account, then paste it.' };
  const r = await check(f, `https://translation.googleapis.com/v3/projects/${encodeURIComponent(key.project_id)}/locations/global/supportedLanguages`, { authorization: `Bearer ${pass}` });
  return !r.ok && r.message.startsWith('The partner refused') ? { ok: false, message: 'The key works, but not for translation. In Google, switch on the Cloud Translation API and give the service account the role Cloud Translation API User.' } : r;
};

/** Runs the tester for a connector, or explains that this partner is confirmed by hand. */
export async function testConnection(test: string, creds: Creds, fetch: Fetch): Promise<ConnectionTestResult> {
  const tester = connectionTesters[test];
  if (!tester) return { ok: false, message: 'This partner has no automatic test yet. Confirm the keys in the partner dashboard, then mark it tested.' };
  return tester(creds, fetch);
}

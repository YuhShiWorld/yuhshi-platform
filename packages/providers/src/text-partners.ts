/**
 * Real text-message partners (connectors register, D4): Infobip first, Africa's Talking as the backup in the countries
 * it covers, Twilio where neither reaches. Each one sends a single message with the keys pasted on the Connections
 * page; the API chooses which one per country (`apps/api/src/partners.ts`). `fetch` is passed in so tests run offline.
 * A failure throws with plain words and never a key.
 */
import type { TextMessageProvider, TextPurpose } from './messaging';

export type PostFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class TextNotSent extends Error {
  constructor(
    readonly partner: string,
    reason: string,
  ) {
    super(`${partner}: ${reason}`);
  }
}

const MAX = 459; // three parts, as the test partner allows

function guard(partner: string, input: { to: string; text: string }) {
  if (input.text.length > MAX) throw new TextNotSent(partner, 'A text message is at most three parts (459 characters).');
  if (!/^\+[1-9]\d{6,14}$/.test(input.to)) throw new TextNotSent(partner, 'The number is not in international form.');
}

async function answer(partner: string, res: { ok: boolean; status: number; json(): Promise<unknown> }): Promise<Record<string, unknown>> {
  if (res.status === 401 || res.status === 403) throw new TextNotSent(partner, 'The partner refused the keys.');
  if (!res.ok) throw new TextNotSent(partner, `The partner answered with an error (${res.status}).`);
  try {
    return ((await res.json()) ?? {}) as Record<string, unknown>;
  } catch {
    throw new TextNotSent(partner, 'The partner sent an answer YuhShi could not read.');
  }
}

/** Infobip SMS (`/sms/2/text/advanced`); without a sender the account's approved default is used. */
export function infobipText(creds: { apiKey: string; baseUrl: string; sender?: string }, fetch: PostFetch): TextMessageProvider {
  const base = `https://${creds.baseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  return {
    name: 'infobip',
    async send(input: { to: string; text: string; purpose: TextPurpose }) {
      guard('infobip', input);
      const res = await fetch(`${base}/sms/2/text/advanced`, {
        method: 'POST',
        headers: { authorization: `App ${creds.apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ messages: [{ destinations: [{ to: input.to.slice(1) }], text: input.text, ...(creds.sender ? { from: creds.sender } : {}) }] }),
      });
      const data = await answer('infobip', res);
      const m = (data.messages as Array<{ messageId?: string; status?: { groupName?: string } }> | undefined)?.[0];
      if (!m?.messageId || m.status?.groupName === 'REJECTED') throw new TextNotSent('infobip', 'The partner did not accept the message.');
      return { ref: `infobip:${m.messageId}` };
    },
  };
}

/** Africa's Talking SMS (`/version1/messaging`); the sandbox has its own address and the username "sandbox". */
export function africasTalkingText(creds: { username: string; apiKey: string }, fetch: PostFetch): TextMessageProvider {
  const sandbox = creds.username === 'sandbox';
  const url = sandbox ? 'https://api.sandbox.africastalking.com/version1/messaging' : 'https://api.africastalking.com/version1/messaging';
  return {
    name: 'africas-talking',
    async send(input: { to: string; text: string; purpose: TextPurpose }) {
      guard('africas-talking', input);
      const res = await fetch(url, {
        method: 'POST',
        headers: { apiKey: creds.apiKey, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: creds.username, to: input.to, message: input.text }).toString(),
      });
      const data = await answer('africas-talking', res);
      const r = (data.SMSMessageData as { Recipients?: Array<{ messageId?: string; statusCode?: number }> } | undefined)?.Recipients?.[0];
      // 100 Processed, 101 Sent, 102 Queued: anything else was refused.
      if (!r?.messageId || ![100, 101, 102].includes(Number(r.statusCode))) throw new TextNotSent('africas-talking', 'The partner did not accept the message.');
      return { ref: `africas-talking:${r.messageId}` };
    },
  };
}

/** Twilio Programmable Messaging through the account's Messaging Service. */
export function twilioText(creds: { accountSid: string; authToken: string; messagingServiceSid: string }, fetch: PostFetch): TextMessageProvider {
  return {
    name: 'twilio',
    async send(input: { to: string; text: string; purpose: TextPurpose }) {
      guard('twilio', input);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(creds.accountSid)}/Messages.json`, {
        method: 'POST',
        headers: { authorization: `Basic ${btoa(`${creds.accountSid}:${creds.authToken}`)}`, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: input.to, MessagingServiceSid: creds.messagingServiceSid, Body: input.text }).toString(),
      });
      const data = await answer('twilio', res);
      if (typeof data.sid !== 'string' || data.status === 'failed') throw new TextNotSent('twilio', 'The partner did not accept the message.');
      return { ref: `twilio:${data.sid}` };
    },
  };
}

/** The adapter for a connector id, or undefined when YuhShi has none for it. */
export function textPartner(connector: string, creds: Record<string, string>, fetch: PostFetch): TextMessageProvider | undefined {
  if (connector === 'infobip') return infobipText({ apiKey: creds.apiKey!, baseUrl: creds.baseUrl!, ...(creds.sender ? { sender: creds.sender } : {}) }, fetch);
  if (connector === 'africas-talking') return africasTalkingText({ username: creds.username!, apiKey: creds.apiKey! }, fetch);
  if (connector === 'twilio') return twilioText({ accountSid: creds.accountSid!, authToken: creds.authToken!, messagingServiceSid: creds.messagingServiceSid! }, fetch);
  return undefined;
}

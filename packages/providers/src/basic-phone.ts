/**
 * YuhShi on basic phones: what Africa's Talking and Infobip send when someone dials, texts or answers a call, and what
 * each wants back. Neither signs what it sends, so the address they call carries a key of YuhShi's own (the server
 * checks it before anything here is read). `fetch` is passed in, so tests run offline.
 */
import { TextNotSent, type PostFetch } from './text-partners';

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const e164 = (v: unknown) => {
  const d = str(v).replace(/[^\d]/g, '');
  return d.length >= 7 && d.length <= 15 ? `+${d}` : '';
};

export interface Dialled { session: string; from: string; /** Everything typed since the start (Africa's Talking), or only the last (Infobip). */ typed: string; whole: boolean; over: boolean }
/** Africa's Talking: a form with sessionId, phoneNumber and `text`, which holds every answer so far joined by *. */
export function readAfricasTalkingDial(b: Body): Dialled | null {
  const session = str(b.sessionId);
  const from = e164(b.phoneNumber);
  return session && from ? { session, from, typed: str(b.text), whole: true, over: false } : null;
}
export const africasTalkingDialAnswer = (words: string, end: boolean) => ({ type: 'text/plain; charset=utf-8', body: `${end ? 'END' : 'CON'} ${words}` });
/** Infobip's USSD gateway: JSON with msisdn and text; `step` (start, response, end) is the last part of the address. */
export function readInfobipDial(session: string, step: string, b: Body): Dialled | null {
  const from = e164(b.msisdn);
  if (!session || !from) return null;
  return { session, from, typed: step === 'response' ? str(b.text) : '', whole: false, over: step === 'end' };
}
export const infobipDialAnswer = (words: string, end: boolean) => ({ type: 'application/json; charset=utf-8', body: JSON.stringify({ ussdMenu: words, shouldClose: end, responseExitCode: 200, responseMessage: '' }) });

export interface TextIn { id: string; from: string; words: string }
export function readTexts(partner: string, b: Body): TextIn[] {
  if (partner === 'africas-talking') {
    const from = e164(b.from);
    return from && str(b.id) ? [{ id: str(b.id), from, words: str(b.text) }] : [];
  }
  if (partner === 'infobip') return (Array.isArray(b.results) ? (b.results as Body[]) : []).map((r) => ({ id: str(r.messageId), from: e164(r.from), words: str(r.text) })).filter((r) => r.id && r.from);
  return [];
}

export interface OnCall { session: string; from: string; pressed: string; live: boolean }
/** A call from Africa's Talking: `direction` says whose number is the person's. */
export function readCall(b: Body): OnCall | null {
  const session = str(b.sessionId);
  const from = e164(b.callerNumber ?? b.phoneNumber);
  return session && from ? { session, from, pressed: str(b.dtmfDigits), live: str(b.isActive) === '1' } : null;
}
const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
export interface Spoken { words: string; voice?: string }
/** Reads aloud, then waits for keys ended with #; without any it says goodbye. */
export function callAnswer(say: Spoken[], next: string | null): { type: string; body: string } {
  const lines = say.map((x) => `<Say${x.voice ? ` voice="${xml(x.voice)}"` : ''}>${xml(x.words)}</Say>`).join('');
  return { type: 'application/xml; charset=utf-8', body: `<?xml version="1.0" encoding="UTF-8"?><Response>${next ? `<GetDigits timeout="15" finishOnKey="#" callbackUrl="${xml(next)}">${lines}</GetDigits>` : lines}</Response>` };
}
export interface CallProvider { readonly name: string; call(input: { to: string; from: string }): Promise<{ session: string }> }
export function africasTalkingCalls(creds: { username: string; apiKey: string }, fetch: PostFetch): CallProvider {
  const url = creds.username === 'sandbox' ? 'https://voice.sandbox.africastalking.com/call' : 'https://voice.africastalking.com/call';
  return {
    name: 'africas-talking',
    async call({ to, from }) {
      const res = await fetch(url, { method: 'POST', headers: { apiKey: creds.apiKey, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: creds.username, to, from }).toString() });
      if (!res.ok) throw new TextNotSent('africas-talking', `The partner answered with an error (${res.status}).`);
      const r = ((await res.json().catch(() => null)) as { entries?: { status?: string; sessionId?: string }[] } | null)?.entries?.[0];
      if (r?.status !== 'Queued' || !r.sessionId) throw new TextNotSent('africas-talking', 'The partner did not place the call.');
      return { session: r.sessionId };
    },
  };
}

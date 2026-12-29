import { createSign } from 'node:crypto';
import { connect } from 'node:http2';
import { actionSet, push, type AlertAction, type AlertSound } from '@yuhshi/registers/push';
import { es256 } from './web';

/**
 * Alerts for the phone apps, ready for the device builds: Android through Firebase Cloud Messaging, iPhone through
 * Apple. Each needs its key in the vault (registers/push.v1.json waitsFor); without it nothing is sent and nothing fails.
 */
export type Alert = { /** The kind of notice, for its own sound; never shown. */ kind?: string; id: string; title: string; tag: string; url: string; lang: string; live: boolean; /** Discreet mode: YuhShi's pictures stay away too. */ plain?: boolean; /** Buttons, with their words. */ actions?: { id: AlertAction; title: string }[]; /** What rings: the device's own sound, one of YuhShi's, only vibration, or the person's own kept on that phone (`own:calls`); null: without any sound. */ sound?: AlertSound | 'device' | 'vibrate' | `own:${string}` | null; /** A ringing call, or one that stopped. */ ring?: 'on' | 'off'; /** Heard again each time it is sent (an alarm). */ again?: boolean; /** No dot on the icon: the person switched it off, or it is nothing new. */ noDot?: boolean; /** Seconds it is any use; nothing late. */ keep?: number; /** Alerts opened elsewhere, to take off the screen. With no title, that is all it is for. */ gone?: string[] };
/** `gone`: the device no longer takes alerts and is forgotten. `later`: tried again soon. */
export type Sent = 'ok' | 'gone' | 'later' | 'refused';
type Http = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

const ttl = (a: Alert) => a.keep ?? (a.live ? push.keepSeconds.live : push.keepSeconds.other);
/** Android's channel and iPhone's sound for what was chosen. A phone that doesn't have it plays its own. */
const channel = (a: Alert) => `yuhshi-${(a.sound ?? 'quiet').replace(':', '-')}`;
const appleSound = (a: Alert) => (!a.sound || a.sound === 'vibrate' ? null : a.sound === 'device' ? 'default' : `yuhshi_${a.sound.replace(':', '_').replaceAll('-', '_')}.wav`);
const setOf = (a: Alert) => actionSet((a.actions ?? []).map((x) => x.id));
export const said = (status: number): Sent => (status >= 200 && status < 300 ? 'ok' : status === 404 || status === 410 ? 'gone' : status === 429 || status >= 500 ? 'later' : 'refused');

/** The service account file Google gives: client_email, private_key, project_id. */
export interface FcmKey { client_email: string; private_key: string; project_id: string }
export function fcm(key: FcmKey, http: Http, now: () => Date) {
  let token: { value: string; until: number } | null = null;
  const access = async () => {
    if (token && token.until > now().getTime() + 60_000) return token.value;
    const iat = Math.floor(now().getTime() / 1000);
    const p = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const head = `${p({ alg: 'RS256', typ: 'JWT' })}.${p({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
    const jwt = `${head}.${createSign('sha256').update(head).sign(key.private_key).toString('base64url')}`;
    const r = await http('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString() });
    const j = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new Error('Google refused the alert key.');
    token = { value: j.access_token, until: now().getTime() + (j.expires_in ?? 3600) * 1000 };
    return token.value;
  };
  return async (to: string, a: Alert): Promise<Sent> => {
    const r = await http(`https://fcm.googleapis.com/v1/projects/${key.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await access()}`, 'content-type': 'application/json' },
      // Only data, so the app shows it itself with its buttons; Android plays the sound of the channel it names.
      body: JSON.stringify({ message: { token: to, data: a.title ? { title: a.title, tag: a.tag, channelId: channel(a), body: JSON.stringify({ id: a.id, url: a.url, ...(a.ring ? { ring: a.ring } : {}) }), ...(a.actions?.length ? { categoryId: setOf(a) } : {}) } : { body: JSON.stringify({ gone: a.gone ?? [] }) }, android: { priority: a.live ? 'HIGH' : 'NORMAL', ttl: `${ttl(a)}s`, collapse_key: a.tag.slice(0, 60) } } }),
    });
    return said(r.status);
  };
}

export interface ApnsKey { keyId: string; teamId: string; key: string; test?: boolean }
type Apple = (host: string, headers: Record<string, string>, body: string) => Promise<{ status: number; reason?: string }>;
const apple: Apple = (host, headers, body) =>
  new Promise((ok, no) => {
    const c = connect(host);
    c.setTimeout(20_000, () => c.destroy(new Error('Apple did not answer.')));
    c.on('error', no);
    const r = c.request(headers);
    let status = 0;
    let text = '';
    r.setEncoding('utf8');
    r.on('response', (h) => (status = Number(h[':status'])));
    r.on('data', (d: string) => (text += d));
    r.on('error', no);
    r.on('end', () => {
      c.close();
      let reason: string | undefined;
      try {
        reason = (JSON.parse(text) as { reason?: string }).reason;
      } catch {
        // An accepted alert has no words back.
      }
      ok({ status, ...(reason ? { reason } : {}) });
    });
    r.end(body);
  });
export function apns(key: ApnsKey, now: () => Date, send: Apple = apple) {
  let token: { value: string; at: number } | null = null;
  return async (to: string, a: Alert): Promise<Sent> => {
    // Apple asks for a new note at least every hour, and not more often than every 20 minutes.
    if (!token || now().getTime() - token.at > 40 * 60_000) token = { value: es256({ kid: key.keyId }, { iss: key.teamId, iat: Math.floor(now().getTime() / 1000) }, key.key), at: now().getTime() };
    const r = await send(key.test ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com', {
      ':method': 'POST',
      ':path': `/3/device/${encodeURIComponent(to)}`,
      authorization: `bearer ${token.value}`,
      'apns-topic': push.devices.ios.topic,
      'apns-push-type': a.title ? 'alert' : 'background',
      'apns-priority': a.live ? '10' : '5',
      'apns-expiration': String(Math.floor(now().getTime() / 1000) + ttl(a)),
      'apns-collapse-id': a.tag.slice(0, 60),
    }, JSON.stringify(!a.title ? { aps: { 'content-available': 1 }, gone: a.gone ?? [] } : { aps: { alert: { title: a.title }, ...(appleSound(a) ? { sound: appleSound(a) } : {}), ...(a.actions?.length ? { category: setOf(a) } : {}), 'thread-id': a.tag.slice(0, 60) }, id: a.id, url: a.url, ...(a.ring ? { ring: a.ring } : {}) }));
    return r.reason === 'BadDeviceToken' || r.reason === 'Unregistered' ? 'gone' : said(r.status);
  };
}

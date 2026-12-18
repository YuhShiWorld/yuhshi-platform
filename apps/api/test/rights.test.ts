/** The copyright check (registers/rights.v1.json): the rights registry, its review, and matching where sound comes in. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer } from '../src/server';
import type { WebAuthn } from '../src/webauthn';

const fakeWebAuthn: WebAuthn = {
  async registrationOptions() {
    const challenge = `reg-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyRegistration({ response, expectedChallenge }) {
    const r = response as { id?: string; challenge?: string };
    return r?.challenge === expectedChallenge && r.id ? { id: r.id, publicKey: 'pk', counter: 0, transports: ['internal'] } : null;
  },
  async authenticationOptions() {
    const challenge = `auth-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyAuthentication({ response, expectedChallenge, passkey }) {
    const r = response as { id?: string; challenge?: string; counter?: number };
    return r?.challenge === expectedChallenge && r.id === passkey.id ? { newCounter: r.counter ?? passkey.counter + 1 } : null;
  },
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let images: TestImageScanner;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function member(email: string, username: string) {
  const who = await signIn(email);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${username} Real`, displayName: username } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(who.sessionToken), payload: { method: 'mobile-network' } })).json();
  age.set(age.lastRef(), 'adult');
  await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(who.sessionToken) });
  return who;
}
/** A staff member signed in with a passkey (L21). */
async function staffer(email: string, roles = '{blog}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}

const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });
const send = (t: string, url: string, body: Uint8Array, type: string) => app.inject({ method: 'POST', url, headers: { ...auth(t), 'content-type': type }, payload: Buffer.from(body) });

/** A made-up song: notes with overtones from a seeded walk, as 16-bit WAV at 44.1 kHz. */
function song(seed: number, seconds: number): Uint8Array {
  const rate = 44100;
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const n = Math.round(seconds * rate);
  const pcm = new Int16Array(n);
  const noteLen = Math.round(0.3 * rate);
  for (let start = 0; start < n; start += noteLen) {
    const f = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    const g = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    for (let i = 0; i < noteLen && start + i < n; i++) {
      const t = i / rate;
      const v = 0.3 * Math.min(1, i / 200) * Math.exp(-t * 3) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * g * t));
      pcm[start + i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    }
  }
  const out = new Uint8Array(44 + pcm.byteLength);
  const dv = new DataView(out.buffer);
  const tag = (at: number, t: string) => [...t].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  tag(0, 'RIFF'); dv.setUint32(4, 36 + pcm.byteLength, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  tag(36, 'data'); dv.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer), 44);
  return out;
}

/** A 30-second upright video whose sound is 10 s of quiet, then 15 s of `wav` from its 5th second, then quiet. */
function videoWith(wav: Uint8Array): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'rights-'));
  try {
    writeFileSync(join(dir, 'in.wav'), wav);
    execFileSync(process.env.YUHSHI_FFMPEG ?? 'ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x336699:s=720x1280:r=15:d=30', '-ss', '5', '-t', '15', '-i', join(dir, 'in.wav'),
      '-filter_complex', '[1:a]adelay=10000|10000,apad=whole_dur=30[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'mpeg4', '-c:a', 'aac', '-t', '30', '-y', join(dir, 'out.mp4'),
    ]);
    return new Uint8Array(readFileSync(join(dir, 'out.mp4')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('copyright check (registers/rights.v1.json)', () => {
  it('registers a song, counts it only once another legal reviewer approves, and lets its sender take it out', async () => {
    const ama = await member('ama@example.com', 'ama');
    const wav = song(7, 40);
    const missing = await send(ama.sessionToken, '/v1/rights/songs?title=Sunlight&artist=Ama%20K&holder=Ama%20K&contact=ama%40example.com', wav, 'application/octet-stream');
    expect(missing.statusCode).toBe(422);
    expect(missing.json().message).toMatch(/Confirm that you own/);
    const sent = await send(ama.sessionToken, '/v1/rights/songs?title=Sunlight&artist=Ama%20K&holder=Ama%20K&contact=ama%40example.com&confirm=1', wav, 'application/octet-stream');
    expect(sent.statusCode).toBe(201);
    const mine = (await get(ama.sessionToken, '/v1/rights/songs')).json().songs;
    expect(mine).toMatchObject([{ title: 'Sunlight', artist: 'Ama K', status: 'waiting' }]);
    // Not public, and not for the person who sent it to decide.
    const legal = await staffer('legal@example.com', '{legal}');
    expect((await get(ama.sessionToken, '/internal/v1/rights/waiting')).statusCode).toBe(404);
    const waiting = (await get(legal.sessionToken, '/internal/v1/rights/waiting')).json().songs;
    expect(waiting).toHaveLength(1);
    expect((await post(legal.sessionToken, `/internal/v1/rights/songs/${waiting[0].id}/decide`, { approve: false })).json().message).toMatch(/Say why/);
    expect((await post(legal.sessionToken, `/internal/v1/rights/songs/${waiting[0].id}/decide`, { approve: true })).statusCode).toBe(200);
    expect((await get(ama.sessionToken, '/v1/rights/songs')).json().songs[0].status).toBe('active');
    expect((await app.inject({ method: 'DELETE', url: `/v1/rights/songs/${waiting[0].id}`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await get(ama.sessionToken, '/v1/rights/songs')).json().songs).toEqual([]);
  });

  it('marks the matching section of a video, refuses to post it until fixed, and refuses the song as a sound file in comments', async () => {
    const ama = await member('ama@example.com', 'ama');
    const kofi = await member('kofi@example.com', 'kofi');
    const legal = await staffer('legal@example.com', '{legal}');
    const wav = song(7, 40);
    await send(ama.sessionToken, '/v1/rights/songs?title=Sunlight&artist=Ama%20K&holder=Ama%20K&contact=ama%40example.com&confirm=1', wav, 'application/octet-stream');
    const id = (await get(legal.sessionToken, '/internal/v1/rights/waiting')).json().songs[0].id;
    await post(legal.sessionToken, `/internal/v1/rights/songs/${id}/decide`, { approve: true });

    const up = await send(kofi.sessionToken, '/v1/videos/uploads?format=glints&copy=main', videoWith(wav), 'video/mp4');
    expect(up.statusCode).toBe(201);
    const sound = up.json().sound as Array<{ from: number; to: number; title: string; artist: string; kind: string }>;
    expect(sound).toHaveLength(1);
    expect(sound[0]).toMatchObject({ title: 'Sunlight', artist: 'Ama K', kind: 'registered' });
    expect(sound[0]!.from).toBeGreaterThan(9);
    expect(sound[0]!.from).toBeLessThan(11);
    expect(sound[0]!.to).toBeGreaterThan(24);
    expect(sound[0]!.to).toBeLessThan(26);

    const res = await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(kofi.sessionToken), payload: { ops: [{ opId: newId('operation'), type: 'video.submitted', subject: newId('video'), occurredAt: clock.toISOString(), payload: { format: 'glints', upload: up.json().id, visibility: 'everyone', comments: 'everyone' } }] } });
    expect(JSON.stringify(res.json())).toMatch(/match a registered song/);
    expect(Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM video_posts'))[0]!.n)).toBe(0);

    // A video with other music posts its sound unmarked.
    const other = await send(kofi.sessionToken, '/v1/videos/uploads?format=glints&copy=main', videoWith(song(11, 40)), 'video/mp4');
    expect(other.json().sound).toEqual([]);
    const subject = newId('video');
    const posted = await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(kofi.sessionToken), payload: { ops: [{ opId: newId('operation'), type: 'video.submitted', subject, occurredAt: clock.toISOString(), payload: { format: 'glints', upload: other.json().id, visibility: 'only-me', comments: 'everyone' } }] } });
    expect(posted.json().results[0].state).toBe('delivered');

    // The song itself as a sound file in a comment is refused with its name.
    const inComment = await send(kofi.sessionToken, `/v1/videos/${subject}/comment-media/audio`, wav, 'application/octet-stream');
    expect(inComment.json().message).toMatch(/matches “Sunlight” by Ama K, a registered song/);
  }, 120_000);
});

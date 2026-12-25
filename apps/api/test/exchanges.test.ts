/** W6.1 a YuhShi end to end: ask, pair, Share, Try, Switch, Connect, stamps, Mutual Yes (registers/exchanges.v1.json). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodeJpeg } from '@yuhshi/scan';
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
async function reviewer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [first.userId]);
  return { userId: first.userId, sessionToken: done.sessionToken as string, emailToken: first.sessionToken };
}
async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/ops',
    headers: auth(token),
    payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] },
  });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}


/** "Confirm it's you" for 10 minutes; the ways to confirm are tested in security.test.ts. */
const confirmed = (token: string) => app.inject({ method: 'POST', url: '/v1/auth/confirm/code/start', headers: auth(token), payload: { channel: 'email' } }).then(async (r) => {
  const code = mail.last()!.text.match(/\b(\d{6})\b/)![1]!;
  const done = await app.inject({ method: 'POST', url: '/v1/auth/confirm/code/finish', headers: auth(token), payload: { codeId: r.json().codeId, code } });
  expect(done.statusCode).toBe(200);
});
async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function mine(token: string) {
  return (await app.inject({ method: 'GET', url: '/v1/exchanges', headers: auth(token) })).json().exchanges as Array<Record<string, any>>;
}

describe('a YuhShi (W6.1)', () => {
  it('pairs two people who both asked, runs the four turns, awards each the other country once, and opens a Mutual Yes', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const a = newId('exchange');
    // No country yet: needs attention, not a refusal.
    expect(await op(ama.sessionToken, 'exchange.requested', a, { length: 'classic', matching: 'explore-unknown', prompt: 'word' })).toMatchObject({ state: 'needs-attention', code: 'countryNeeded' });
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    expect(await op(ama.sessionToken, 'exchange.requested', a, { length: 'classic', matching: 'explore-unknown', prompt: 'word' })).toMatchObject({ state: 'delivered' });
    // Alone, nothing happens: nobody is sent a YuhShi they did not ask for.
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    const b = newId('exchange');
    clock = new Date(clock.getTime() + 60_000);
    expect(await op(ana.sessionToken, 'exchange.requested', b, { length: 'quick', matching: 'surprise-me' })).toMatchObject({ state: 'delivered' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);

    const [mineA] = await mine(ama.sessionToken);
    const [mineB] = await mine(ana.sessionToken);
    // The older request leads: both see the same exchange, Ama shares first, nobody sees a real name.
    expect(mineA).toMatchObject({ id: a, status: 'active', role: 'asker', next: 'share', partner: { displayName: 'ana.souza', username: 'ana.souza', country: 'BR' } });
    expect(mineB).toMatchObject({ id: a, role: 'partner', next: null, partner: { country: 'NG' } });
    expect(JSON.stringify(mineB)).not.toContain('Real');

    // Turns wait for what they answer.
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Too early' })).toMatchObject({ state: 'failed', code: 'conflict' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Ẹ káàárọ̀ means good morning.' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken))[0]).toMatchObject({ next: 'try', turns: [{ by: 'them', step: 'share', words: 'Ẹ káàárọ̀ means good morning.' }] });
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Ẹ káàárọ̀!', card: 'slower' })).toMatchObject({ state: 'delivered' });
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Bom dia is ours.' })).toMatchObject({ state: 'delivered' });
    // Keeping in touch waits for the end.
    expect(await op(ana.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'failed', code: 'conflict' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'try', card: 'amazing' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ status: 'completed', next: null });

    // Stamps: the other person's country, server-made, once, and only when both have privately said it was good (E5).
    const stampsOf = async (t: string) => (await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(t) })).json().stamps;
    expect(await stampsOf(ama.sessionToken)).toEqual([]);
    expect(await op(ama.sessionToken, 'exchange.feedback', ama.userId, { exchangeId: a, choices: ['enjoyed'] })).toMatchObject({ state: 'delivered' });
    expect(await stampsOf(ama.sessionToken)).toEqual([]);
    expect(await op(ana.sessionToken, 'exchange.feedback', ana.userId, { exchangeId: a, choices: ['learned', 'respectful'] })).toMatchObject({ state: 'delivered' });
    const passport = (await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(ama.sessionToken) })).json();
    expect(passport.stamps).toEqual([{ country: 'BR', kind: 'cultural-exchange', awardedAt: expect.any(String) }]);
    expect((await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(ana.sessionToken) })).json().stamps[0].country).toBe('NG');

    // The permanent log records steps only, never the words.
    const log = JSON.stringify(await readStream(db, a));
    expect(log).toContain('exchange.completed');
    expect(log).not.toContain('good morning');
    // A device can't award itself a stamp.
    expect(await op(ama.sessionToken, 'stamp.awarded', ama.userId, { country: 'JP' })).toMatchObject({ state: 'failed', code: 'forbidden' });

    // Mutual Yes only when both say yes; then YuhConnect connections.
    expect(await op(ama.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'delivered' });
    expect((await app.inject({ method: 'GET', url: '/v1/friends', headers: auth(ama.sessionToken) })).json().friends).toEqual([]);
    expect(await op(ana.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'delivered' });
    expect((await app.inject({ method: 'GET', url: '/v1/friends', headers: auth(ama.sessionToken) })).json().friends).toMatchObject([{ username: 'ana.souza', country: 'BR' }]);
    expect((await mine(ana.sessionToken))[0]!.keepInTouch).toEqual({ mine: true, mutual: true });

    // YuhConnect connections: asked directly, they say yes, and it starts.
    const c = newId('exchange');
    expect(await op(ama.sessionToken, 'exchange.requested', c, { matching: 'passport-friends', to: ana.userId, length: 'mini' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken)).find((x) => x.id === c)).toMatchObject({ role: 'invited', status: 'asked' });
    expect(await op(ana.sessionToken, 'exchange.accepted', c, {})).toMatchObject({ state: 'delivered' });
    expect((await mine(ama.sessionToken)).find((x) => x.id === c)).toMatchObject({ status: 'active', next: 'share' });
  });

  it('never pairs blocked people, the same country, or the same person twice in 30 days, and ends requests gently', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ana = await member('ana@example.com', 'ana.souza');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(kofi.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await op(ana.sessionToken, 'block.added', newId('block'), { username: 'ama.mensah' });
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ status: 'matching', partner: null });
    expect((await mine(kofi.sessionToken))[0]!.partner).toMatchObject({ country: 'BR' });

    // Past the matching time: ended without blame.
    clock = new Date(clock.getTime() + 73 * 3600_000);
    expect((await app.jobs.expireExchanges()).ended).toBeGreaterThanOrEqual(1);
    expect((await mine(ama.sessionToken))[0]!.status).toBe('expired');

    // Country changes need Confirm it's you and wait 90 days (owner, 2026-12-09, edits register).
    expect((await inCountry(ama.sessionToken, 'GH')).code).toBe('confirmNeeded');
    await confirmed(ama.sessionToken);
    expect((await inCountry(ama.sessionToken, 'GH')).ok).toBe(true);
    const wait = await inCountry(ama.sessionToken, 'ZA');
    expect(wait.code).toBe('rateLimited');
    expect(wait.message).toContain('2027-03');
  });

  it('keeps turn words 90 days unless both keep them, and photos count as connected only after an exchange', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    const a = newId('exchange');
    await op(ama.sessionToken, 'exchange.requested', a, {});
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), {});
    await app.jobs.pairExchanges();
    for (const [who, step] of [[ama, 'share'], [ana, 'try'], [ana, 'share'], [ama, 'try']] as const) {
      expect(await op(who.sessionToken, 'exchange.turn', a, { step, words: `${step} words` })).toMatchObject({ state: 'delivered' });
    }
    const { areConnected } = await import('../src/modules/exchanges');
    expect(await areConnected(db, ama.userId, ana.userId)).toBe(true);
    clock = new Date(clock.getTime() + 91 * 24 * 3600_000);
    expect((await app.jobs.expireExchanges()).wordsRemoved).toBe(4);
    const turns = await db.query<{ words: string | null }>('SELECT words FROM exchange_turns WHERE exchange_id = $1', [a]);
    expect(turns.every((t) => t.words === null)).toBe(true);
  });
});

/** A real photo: a soft gradient, portrait 3:4. */
async function photo(w = 480, h = 640) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = (x * 255) / w;
    data[i + 1] = (y * 255) / h;
    data[i + 2] = 120;
    data[i + 3] = 255;
  }
  return Buffer.from(await encodeJpeg({ data, width: w, height: h })).toString('base64');
}
async function paired() {
  const ama = await member('ama@example.com', 'ama.mensah');
  const ana = await member('ana@example.com', 'ana.souza');
  await inCountry(ama.sessionToken, 'NG');
  await inCountry(ana.sessionToken, 'BR');
  const a = newId('exchange');
  await op(ama.sessionToken, 'exchange.requested', a, {});
  clock = new Date(clock.getTime() + 1000);
  await op(ana.sessionToken, 'exchange.requested', newId('exchange'), {});
  await app.jobs.pairExchanges();
  return { ama, ana, a };
}

describe('photo and sound turns, feedback and Shared language (W6.2)', () => {
  it('scans an exchange photo before the other person sees it, and only the two of them ever can', async () => {
    const { ama, ana, a } = await paired();
    const kofi = await member('kofi@example.com', 'kofi.b');
    images.set(['child']);
    const held = (await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/photos`, headers: auth(ama.sessionToken), payload: { data: await photo() } })).json();
    expect(held).toMatchObject({ ok: true, status: 'held' });
    const ok = (await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/photos`, headers: auth(ama.sessionToken), payload: { data: await photo(640, 480) } })).json();
    expect(ok).toMatchObject({ ok: true, status: 'shown' });
    // Someone else's photo, or one from another exchange, can't be used in a turn.
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', photo: ok.id })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', photo: held.id, words: 'My street' })).toMatchObject({ state: 'delivered' });
    // The held photo stays "checking" for Ana, and its file is not reachable.
    const seen = (await mine(ana.sessionToken))[0]!.turns[0];
    expect(seen.photo).toEqual({ id: held.id, status: 'checking' });
    expect((await app.inject({ url: `/v1/exchanges/${a}/photos/${held.id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    // A shown photo: both of them yes, anyone else no, and never across a block.
    expect((await app.inject({ url: `/v1/exchanges/${a}/photos/${ok.id}?w=320`, headers: auth(ana.sessionToken) })).headers['content-type']).toBe('image/webp');
    expect((await app.inject({ url: `/v1/exchanges/${a}/photos/${ok.id}`, headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
    await op(ana.sessionToken, 'block.added', newId('block'), { username: 'ama.mensah' });
    expect((await app.inject({ url: `/v1/exchanges/${a}/photos/${ok.id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    expect(JSON.stringify(await readStream(db, a))).not.toContain(ok.id);
  });

  it('lets only the sender decide whether the other person may save a turn (L27)', async () => {
    const { ama, ana, a } = await paired();
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Lagos at dawn', saveOk: true })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken))[0]!.turns[0].saveOk).toBe(true);
    expect(await op(ana.sessionToken, 'consent.withdrawn', a, { about: 'save', exchangeId: a, step: 'share' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'consent.withdrawn', a, { about: 'save', exchangeId: a, step: 'share' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken))[0]!.turns[0].saveOk).toBe(false);
  });

  it('takes no voice notes (owner, 2026-12-18: "removed completely"), and keeps sound under the 90-day media rule', async () => {
    const { ama, a } = await paired();
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(4000, 7)]).toString('base64');
    expect((await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/voice`, headers: auth(ama.sessionToken), payload: { data: webm } })).statusCode).toBe(404);
    const s = (await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/audio`, headers: { ...auth(ama.sessionToken), 'content-type': 'application/octet-stream' }, payload: readFileSync(join(__dirname, 'fixtures', 'tone.mp3')) })).json();
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', voice: s.id })).toMatchObject({ state: 'delivered' });
    clock = new Date(clock.getTime() + 91 * 24 * 3600_000);
    expect((await app.jobs.expireMedia()).removed).toBe(1);
  });

  it('takes a chosen sound file in the sound slot, made small and clean (owner, 2026-12-11)', async () => {
    const { ama, ana, a } = await paired();
    const up = (body: Buffer) => app.inject({ method: 'POST', url: `/v1/exchanges/${a}/audio`, headers: { ...auth(ama.sessionToken), 'content-type': 'application/octet-stream' }, payload: body });
    expect((await up(Buffer.from('not a sound file, just words'))).json()).toMatchObject({ ok: false, code: 'invalid' });
    const s = (await up(readFileSync(join(__dirname, 'fixtures', 'tone.mp3')))).json();
    expect(s).toMatchObject({ ok: true, id: expect.stringMatching(/^med_/), seconds: 3 });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', voice: s.id })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken))[0]!.turns[0].voice).toMatchObject({ id: s.id, file: true, seconds: 3 });
    const got = await app.inject({ url: `/v1/exchanges/${a}/audio/${s.id}`, headers: auth(ana.sessionToken) });
    expect(got.headers['content-type']).toBe('audio/mp4');
  });

  it('keeps feedback private, and never pairs two people again after "uncomfortable"', async () => {
    const { ama, ana, a } = await paired();
    for (const [who, step] of [[ama, 'share'], [ana, 'try'], [ana, 'share'], [ama, 'try']] as const) await op(who.sessionToken, 'exchange.turn', a, { step, words: step });
    expect(await op(ana.sessionToken, 'exchange.feedback', ama.userId, { exchangeId: a, choices: ['learned'] })).toMatchObject({ state: 'failed' });
    expect(await op(ana.sessionToken, 'exchange.feedback', ana.userId, { exchangeId: a, choices: ['uncomfortable', 'made-up'] })).toMatchObject({ state: 'delivered' });
    // Nothing reaches Ama: not in her exchange view, not in the exchange's log, and the choices are not in Ana's log either.
    expect(JSON.stringify(await mine(ama.sessionToken))).not.toContain('uncomfortable');
    expect(JSON.stringify(await readStream(db, a))).not.toContain('feedback');
    expect(JSON.stringify(await readStream(db, ana.userId))).not.toContain('uncomfortable');
    await db.query("UPDATE exchanges SET matched_at = matched_at - interval '31 days'");
    await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
  });

  it('pairs Shared language only when both show a language in common', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const raj = await member('raj@example.com', 'raj.k');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    await inCountry(raj.sessionToken, 'IN');
    expect((await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(ama.sessionToken), payload: { languages: ['en', 'yo', 'fr', 'ha', 'ig', 'pt'] } })).json().code).toBe('invalid');
    // Any of the 122 languages, by their register codes; nothing outside it (owner, 2026-12-10).
    expect((await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(ama.sessionToken), payload: { languages: ['zh-Hant', 'tvl'] } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(ama.sessionToken), payload: { languages: ['xx'] } })).json().code).toBe('invalid');
    await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(ama.sessionToken), payload: { languages: ['en', 'fr'] } });
    await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(ana.sessionToken), payload: { languages: ['pt'] } });
    await app.inject({ method: 'POST', url: '/v1/me/languages', headers: auth(raj.sessionToken), payload: { languages: ['hi', 'en'] } });
    expect((await app.inject({ url: '/v1/me', headers: auth(raj.sessionToken) })).json().languages).toEqual(['hi', 'en']);
    await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'shared-language' });
    clock = new Date(clock.getTime() + 1000);
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await op(raj.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(ama.sessionToken))[0]!.partner).toMatchObject({ country: 'IN' });
  });
  it('meets only someone in the chosen country, keeps the YuhTopic in sentence case and the camera-off start (＋ Create)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const raj = await member('raj@example.com', 'raj.k');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    await inCountry(raj.sessionToken, 'IN');
    expect(await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me', country: 'NG' })).toMatchObject({ code: 'invalid' });
    expect(await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me', country: 'XX' })).toMatchObject({ code: 'invalid' });
    await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me', country: 'IN', topic: 'street  FOOD', cameraOff: true });
    clock = new Date(clock.getTime() + 1000);
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await op(raj.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ country: 'IN', topic: 'Street food', cameraOff: true, partner: { country: 'IN' } });
  });
});

describe('exchange-turn rules and notifications (owner, 2026-12-09)', () => {
  it('edits a turn until it is opened, removes it for everyone within 24 hours, and never once finished', async () => {
    const { ama, ana, a } = await paired();
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Ẹ káàárọ means good morning.' })).toMatchObject({ state: 'delivered' });
    const turn = (token: string, step: string, body: Record<string, unknown>) => app.inject({ method: 'POST', url: `/v1/exchanges/${a}/turns/${step}`, headers: auth(token), payload: body });
    // Not opened yet: the words can be fixed, with no label, and Ana sees the fixed words.
    expect((await turn(ama.sessionToken, 'share', { action: 'edit', words: 'Ẹ káàárọ̀ means good morning.' })).json()).toMatchObject({ ok: true, editsLeft: 4 });
    expect((await mine(ama.sessionToken))[0]?.turns[0]).toMatchObject({ words: 'Ẹ káàárọ̀ means good morning.', opened: false, removable: true });
    // Ana gets a notification for the new turn; opening the YuhShi reads it and fixes the turn as sent.
    const n = (await app.inject({ url: '/v1/notifications', headers: auth(ana.sessionToken) })).json();
    expect(n).toMatchObject({ unread: 1, items: [{ kind: 'turn', subject: a, link: { exchangeId: a } }] });
    expect((await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/opened`, headers: auth(ana.sessionToken) })).statusCode).toBe(200);
    expect((await app.inject({ url: '/v1/notifications', headers: auth(ana.sessionToken) })).json().unread).toBe(0);
    expect((await turn(ama.sessionToken, 'share', { action: 'edit', words: 'Changed' })).json().message).toContain('opened');
    // Only the writer, and only their own step.
    expect((await turn(ana.sessionToken, 'share', { action: 'remove' })).statusCode).toBe(404);
    // Removed for everyone within 24 hours: both see "Turn removed", and the step still counts.
    expect((await turn(ama.sessionToken, 'share', { action: 'remove' })).statusCode).toBe(200);
    expect((await mine(ana.sessionToken))[0]).toMatchObject({ next: 'try', turns: [{ by: 'them', removed: true, words: null }] });
    const kept = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM word_versions WHERE kind = 'turn'");
    expect(kept[0]!.n).toBe(2);
    // Finish the exchange: a stamp notification each, and turns can no longer be removed.
    await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Ẹ káàárọ̀!' });
    await op(ana.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Bom dia is ours.' });
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Bom dia!' });
    expect((await turn(ama.sessionToken, 'try', { action: 'remove' })).json().message).toContain('finished');
    await op(ama.sessionToken, 'exchange.feedback', ama.userId, { exchangeId: a, choices: ['enjoyed'] });
    await op(ana.sessionToken, 'exchange.feedback', ana.userId, { exchangeId: a, choices: ['enjoyed'] });
    const stamps = (await app.inject({ url: '/v1/notifications', headers: auth(ama.sessionToken) })).json().items.map((i: { kind: string }) => i.kind);
    expect(stamps).toContain('stamp');
  });

  it('respects each person’s notification settings and a block clears what the blocked person caused', async () => {
    const { ama, ana, a } = await paired();
    expect((await app.inject({ method: 'POST', url: '/v1/me/notification-settings', headers: auth(ana.sessionToken), payload: { turn: false } })).json().settings).toMatchObject({ turn: false, reply: true });
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Hello' });
    expect((await app.inject({ url: '/v1/notifications', headers: auth(ana.sessionToken) })).json().items).toEqual([]);
    await app.inject({ method: 'POST', url: '/v1/me/notification-settings', headers: auth(ana.sessionToken), payload: { turn: true } });
    await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Hello!' });
    expect((await app.inject({ url: '/v1/notifications', headers: auth(ama.sessionToken) })).json().items).toHaveLength(1);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, ana.userId, clock.toISOString()]);
    expect((await app.inject({ url: '/v1/notifications', headers: auth(ama.sessionToken) })).json().items).toEqual([]);
  });
});

describe('message signs in YuhTurns (registers/chat.v1.json signs; M2)', () => {
  it('shows Sent, then Received when their device has it, then Read when they open it, only with Read shared both ways', async () => {
    const { ama, ana, a } = await paired();
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Ẹ káàárọ̀ means good morning.' });
    const signNow = async () => (await app.inject({ url: `/v1/exchanges/${a}/now`, headers: auth(ama.sessionToken) })).json().sign;
    expect((await mine(ama.sessionToken))[0]?.turns[0]).toMatchObject({ sign: 'sent' });
    expect(await signNow()).toBe('sent');
    await mine(ana.sessionToken);
    expect(await signNow()).toBe('received');
    await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/opened`, headers: auth(ana.sessionToken) });
    expect(await signNow()).toBe('read');
    expect((await mine(ama.sessionToken))[0]?.turns[0]).toMatchObject({ sign: 'read' });
    // Ana switches Read off: Ama sees Received only, and Ana would not see Ama's Read either.
    await app.inject({ method: 'PUT', url: '/v1/me/chat-signs', headers: auth(ana.sessionToken), payload: { read: false } });
    expect(await signNow()).toBe('received');
    expect((await mine(ama.sessionToken))[0]?.turns[0]).toMatchObject({ sign: 'received' });
    // Nobody else learns anything.
    const raj = await member('raj@example.com', 'raj.k');
    expect((await app.inject({ url: `/v1/exchanges/${a}/now`, headers: auth(raj.sessionToken) })).json()).toMatchObject({ doing: null, sign: null });
  });

  it('says what the other person is doing for a few seconds, never what, and only when both share it', async () => {
    const { ama, ana, a } = await paired();
    const doing = async (token: string) => (await app.inject({ url: `/v1/exchanges/${a}/now`, headers: auth(token) })).json().doing;
    const tell = (token: string, what: unknown) => app.inject({ method: 'POST', url: `/v1/exchanges/${a}/doing`, headers: auth(token), payload: { doing: what } });
    expect((await tell(ama.sessionToken, 'singing')).statusCode).toBeGreaterThanOrEqual(400);
    await tell(ama.sessionToken, 'video');
    expect(await doing(ana.sessionToken)).toBe('video');
    expect(await doing(ama.sessionToken)).toBeNull();
    // It ends by itself, and at once when told.
    clock = new Date(clock.getTime() + 9000);
    expect(await doing(ana.sessionToken)).toBeNull();
    await tell(ama.sessionToken, 'writing');
    await tell(ama.sessionToken, null);
    expect(await doing(ana.sessionToken)).toBeNull();
    // Ana switches writing signs off: she neither sees Ama's nor is seen.
    await app.inject({ method: 'PUT', url: '/v1/me/chat-signs', headers: auth(ana.sessionToken), payload: { doing: false } });
    await tell(ama.sessionToken, 'writing');
    expect(await doing(ana.sessionToken)).toBeNull();
    await tell(ana.sessionToken, 'writing');
    expect(await doing(ama.sessionToken)).toBeNull();
  });

  it('shows nothing across a block', async () => {
    const { ama, ana, a } = await paired();
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Hello' });
    await app.inject({ method: 'POST', url: `/v1/exchanges/${a}/doing`, headers: auth(ama.sessionToken), payload: { doing: 'writing' } });
    await op(ana.sessionToken, 'block.added', newId('block'), { userId: ama.userId });
    expect((await app.inject({ url: `/v1/exchanges/${a}/now`, headers: auth(ana.sessionToken) })).json()).toMatchObject({ doing: null, sign: null });
    expect((await app.inject({ url: `/v1/exchanges/${a}/now`, headers: auth(ama.sessionToken) })).json()).toMatchObject({ doing: null, sign: null });
  });
});

describe('YuhPassport (registers/passport.v1.json)', () => {
  const passport = async (t: string) => (await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(t) })).json() as Record<string, any>;
  const card = (t: string, id: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: `/v1/passport/moments/${id}/card`, headers: auth(t), payload });
  async function finished() {
    const { ama, ana, a } = await paired();
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Ẹ káàárọ̀' });
    await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Ẹ káàárọ̀!' });
    await op(ana.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Bom dia' });
    await op(ama.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Bom dia!' });
    return { ama, ana, a };
  }
  const say = (who: { sessionToken: string; userId: string }, a: string, choices: string[]) => op(who.sessionToken, 'exchange.feedback', who.userId, { exchangeId: a, choices });

  it('gives no stamp, and says nothing, when one of them was uncomfortable or has not answered', async () => {
    const { ama, ana, a } = await finished();
    await say(ama, a, ['enjoyed']);
    await say(ana, a, ['enjoyed', 'uncomfortable']);
    for (const p of [ama, ana]) expect((await passport(p.sessionToken)).stamps).toEqual([]);
    const mineNow = JSON.stringify([await passport(ama.sessionToken), await mine(ama.sessionToken)]);
    expect(mineNow).not.toContain('uncomfortable');
    // The Fusion Moment is there all the same: it was made together.
    expect((await passport(ama.sessionToken)).moments).toHaveLength(1);
  });

  it('keeps one Fusion Moment for both, each seeing their own side first; a block takes the name and the card, never the drawing', async () => {
    const { ama, ana, a } = await finished();
    const [one] = (await passport(ama.sessionToken)).moments;
    const [two] = (await passport(ana.sessionToken)).moments;
    expect(one).toMatchObject({ id: a, countries: ['NG', 'BR'], name: 'ana.souza', card: { possible: true, word: null } });
    expect(two).toMatchObject({ id: a, countries: ['BR', 'NG'], name: 'ama.mensah' });
    expect(two.hues).toEqual([...one.hues].reverse());
    await card(ama.sessionToken, a, { word: 'Bom dia' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, clock.toISOString()]);
    expect((await passport(ama.sessionToken)).moments[0]).toMatchObject({ id: a, name: null, card: { possible: false, word: null, both: false } });
    expect((await card(ama.sessionToken, a, { yes: true })).statusCode).toBe(404);
    // Taking a yes back always works.
    expect((await card(ama.sessionToken, a, { yes: false })).statusCode).toBe(200);
  });

  it('a Fusion Card needs both people’s yes to the finished card, and a new word asks again', async () => {
    const { ama, ana, a } = await finished();
    const kinds = async (t: string) => ((await app.inject({ url: '/v1/notifications', headers: auth(t) })).json().items as Array<{ kind: string }>).map((i) => i.kind);
    expect((await card(ana.sessionToken, a, { yes: true })).statusCode).toBe(422);
    expect((await card(ama.sessionToken, a, { word: '' })).json()).toMatchObject({ field: 'word' });
    expect((await card(ama.sessionToken, a, { word: 'x'.repeat(25) })).json()).toMatchObject({ field: 'word' });
    expect((await card(ama.sessionToken, a, { word: '+234 803 555 0199' })).json()).toMatchObject({ field: 'word' });
    expect((await card(ama.sessionToken, a, { word: ' Bom   dia ' })).json().moment.card).toEqual({ possible: true, word: 'Bom dia', chosenBy: 'me', mine: true, both: false });
    expect(await kinds(ana.sessionToken)).toContain('card-asked');
    expect((await card(ana.sessionToken, a, { yes: true })).json().moment.card).toMatchObject({ chosenBy: 'them', mine: true, both: true });
    expect(await kinds(ama.sessionToken)).toContain('card-agreed');
    // Ana would rather have another word: it waits for Ama now.
    expect((await card(ana.sessionToken, a, { word: 'Saudade' })).json().moment.card).toMatchObject({ word: 'Saudade', mine: true, both: false });
    expect((await card(ama.sessionToken, a, { yes: true })).json().moment.card.both).toBe(true);
    expect((await card(ana.sessionToken, a, { yes: false })).json().moment.card.both).toBe(false);
    const kofi = await member('kofi@example.com', 'kofi.b');
    expect((await card(kofi.sessionToken, a, { yes: true })).statusCode).toBe(404);
  });

  it('keeps a memory only for a place with a stamp, private and out of the log, and a cover that is yours', async () => {
    const { ama, ana, a } = await finished();
    const keep = (words: string, country = 'BR') => op(ama.sessionToken, 'passport.memory_kept', ama.userId, { country, words });
    expect(await keep('Ana taught me Bom dia.')).toMatchObject({ state: 'failed', code: 'notFound' });
    await say(ama, a, ['enjoyed']);
    await say(ana, a, ['enjoyed']);
    expect(await keep('Ana taught me Bom dia.')).toMatchObject({ state: 'delivered' });
    expect(await keep('x'.repeat(501))).toMatchObject({ state: 'failed' });
    expect((await passport(ama.sessionToken)).memories).toEqual({ BR: 'Ana taught me Bom dia.' });
    expect(JSON.stringify(await passport(ana.sessionToken))).not.toContain('taught me');
    expect(JSON.stringify(await readStream(db, ama.userId))).not.toContain('taught me');
    await keep('');
    expect((await passport(ama.sessionToken)).memories).toEqual({});
    expect(await op(ama.sessionToken, 'passport.cover_set', ama.userId, { cover: 'coral' })).toMatchObject({ state: 'delivered' });
    expect(await op(ama.sessionToken, 'passport.cover_set', ama.userId, { cover: 'dawn' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'passport.cover_set', ana.userId, { cover: 'teal' })).toMatchObject({ state: 'failed' });
    expect(await passport(ama.sessionToken)).toMatchObject({ cover: 'coral', covers: ['plain', 'teal', 'coral', 'amber', 'blue', 'violet'] });
  });
});

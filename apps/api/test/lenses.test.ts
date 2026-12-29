/** Culture lenses on the server (registers/lenses.v1.json): hidden until two advisors say yes; any change asks them again. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { decode, encodePng } from '@yuhshi/scan';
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
let images: TestImageScanner;
const files = new MemoryFileStore();

beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  images = new TestImageScanner();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images }, siteOrigin: 'https://yuhshi.com', now: () => new Date('2026-12-26T10:00:00.000Z'), webauthn: fakeWebAuthn, files });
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
async function staffer(email: string, roles = '{content,safety}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const call = async (t: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) => {
  const r = await app.inject({ method, url, headers: auth(t), ...(payload ? { payload } : {}) });
  return { status: r.statusCode, ...(r.json() as Record<string, any>) } as Record<string, any>;
};
/** A PNG of coloured dots; `clear` is the share of it that is see-through. */
async function png(clear = 0.5, width = 400, height = 300) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([200, 90, 40, i % 100 < clear * 100 ? 0 : 255], i * 4);
  return Buffer.from(await encodePng({ data, width, height })).toString('base64');
}
const FIELDS = { name: 'Harvest weave', places: ['CM'], origin: 'A test people', meaning: 'A test meaning', artist: 'A test artist', way: 'top', sacred: false, rights: true };
const open = async (t: string) => (await call(t, 'GET', '/v1/lenses')).lenses as Array<Record<string, unknown>>;
const yes = (t: string, id: string, round = 1) => call(t, 'POST', `/internal/v1/lenses/${id}/answer`, { yes: true, knows: 'I grew up with it', round });

describe('culture lenses', () => {
  it('stays hidden until two advisors have said yes, and is asked again after any change', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content,culture}');
    const [one, two] = [await staffer('one@yuhshi.com', '{culture}'), await staffer('two@yuhshi.com', '{culture}')];
    const made = await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art: await png() });
    expect(made.status).toBe(201);
    const id = made.lenses[0].id as string;
    const art = () => app.inject({ method: 'GET', url: `/v1/lenses/${id}/art` });
    expect(await open(one.sessionToken)).toEqual([]);
    expect((await art()).statusCode).toBe(404);
    // Never your own.
    expect((await yes(maker.sessionToken, id)).status).toBe(403);
    expect((await yes(one.sessionToken, id)).lenses[0]).toMatchObject({ status: 'waiting', answered: true });
    expect((await yes(one.sessionToken, id)).status).toBe(409);
    expect((await art()).statusCode).toBe(404);
    expect((await yes(two.sessionToken, id)).lenses[0]).toMatchObject({ status: 'open' });
    expect(await open(one.sessionToken)).toEqual([{ id, name: 'Harvest weave', origin: 'A test people', meaning: 'A test meaning', artist: 'A test artist', places: ['CM'], way: 'top', aspect: expect.closeTo(4 / 3, 2) }]);
    const sent = await art();
    expect(sent.statusCode).toBe(200);
    // The see-through parts are kept.
    const px = await decode(new Uint8Array(sent.rawPayload), 'image/png');
    expect(px.data[3]).toBe(0);
    expect(px.data[60 * 4 + 3]).toBe(255);
    // A changed word hides it and starts again; an answer to the old one doesn't count.
    expect((await call(maker.sessionToken, 'PUT', `/internal/v1/lenses/${id}`, { ...FIELDS, meaning: 'Another meaning' })).lenses[0]).toMatchObject({ status: 'waiting', round: 2, answers: [] });
    expect(await open(one.sessionToken)).toEqual([]);
    expect((await art()).statusCode).toBe(404);
    expect((await yes(one.sessionToken, id, 1)).status).toBe(409);
    expect((await yes(one.sessionToken, id, 2)).status).toBe(200);
  });

  it('a place’s own stamp is checked the same way, is square, for one place, and shows only in YuhPassport', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const [one, two] = [await staffer('one@yuhshi.com', '{culture}'), await staffer('two@yuhshi.com', '{culture}')];
    const add = (more: object) => call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, way: 'stamp', ...more });
    expect(await add({ art: await png() })).toMatchObject({ ok: false, field: 'art' });
    expect(await add({ art: await png(0.5, 400, 400), places: ['CM', 'GH'] })).toMatchObject({ ok: false, field: 'places' });
    expect(await add({ art: await png(0.5, 400, 400), hidden: 'x'.repeat(141) })).toMatchObject({ ok: false, field: 'hidden' });
    const id = (await add({ art: await png(0.5, 400, 400), hidden: '  A small bird in the third ring ' })).lenses[0].id as string;
    await db.query("INSERT INTO passport_stamps (user_id, country, kind, awarded_at) VALUES ($1, 'CM', 'yuhgo', now())", [one.userId]);
    const mine = async () => (await call(one.sessionToken, 'GET', '/v1/passport')).art;
    await yes(one.sessionToken, id);
    expect(await mine()).toEqual({});
    await yes(two.sessionToken, id);
    expect(await mine()).toEqual({ CM: { id, artist: 'A test artist', meaning: 'A test meaning', hidden: 'A small bird in the third ring' } });
    expect(await open(one.sessionToken)).toEqual([]);
    // A stamp never turns into a lens with the same picture.
    expect(await call(maker.sessionToken, 'PUT', `/internal/v1/lenses/${id}`, { ...FIELDS, way: 'top' })).toMatchObject({ ok: false, field: 'art' });
  });

  it('a pattern is one drawn line, on an avatar only after two yeses, and gone everywhere once it is taken down', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const [one, two] = [await staffer('one@yuhshi.com', '{culture}'), await staffer('two@yuhshi.com', '{culture}')];
    const svg = (inner: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`).toString('base64');
    const add = (art: string) => call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, way: 'pattern', art });
    for (const bad of ['<script>1</script><path d="M0 0L9 9 0 9Z"/>', '<circle cx="5" cy="5" r="5"/>', '<path d="M0 0L9"/>', '<path onload="x" d="M0 0L9 9 0 9Z"/>', '<image href="https://x.y/z.png"/>']) expect(await add(svg(bad)), bad).toMatchObject({ ok: false, field: 'art' });
    expect(await add(await png())).toMatchObject({ ok: false, field: 'art' });
    const id = (await add(svg('<g><path d="M0,0 L10,10 0,10z"/><path fill="#000" d="M20 20h10v10z"/></g>'))).lenses[0].id as string;
    const AVATAR = { head: 'spirit', background: 'soft', wings: 'leaf-pair', ring: 'none', sparks: 'few', pattern: 'none' };
    const wear = async (culture: object) => (await call(one.sessionToken, 'POST', '/v1/ops', { ops: [{ opId: newId('operation'), type: 'profile.picture_set', subject: one.userId, payload: { use: 'avatar', avatar: { ...AVATAR, culture } }, occurredAt: '2026-12-26T10:00:00.000Z' }] })) as unknown;
    const seen = async () => (await call(two.sessionToken, 'GET', `/v1/people/${one.userId}/picture`)).avatar;
    await yes(one.sessionToken, id);
    expect((await call(one.sessionToken, 'GET', '/v1/patterns')).patterns).toEqual([]);
    expect(JSON.stringify(await wear({ id }))).toContain('isn’t offered');
    await yes(two.sessionToken, id);
    const d = 'M0 0L10 10 0 10zM20 20h10v10z';
    expect((await call(one.sessionToken, 'GET', '/v1/patterns')).patterns).toMatchObject([{ id, d, places: ['CM'] }]);
    expect(await open(one.sessionToken)).toEqual([]);
    // Whatever line a device sends, the approved one is shown.
    await wear({ id, d: 'M0 0L99 99 0 99z' });
    expect(await seen()).toEqual({ ...AVATAR, culture: { id, d } });
    await call(maker.sessionToken, 'POST', `/internal/v1/lenses/${id}/down`, { as: 'content', why: 'The family asked for it' });
    expect(await seen()).toEqual(AVATAR);
  });

  it('stops at one no, which must say what is wrong', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const one = await staffer('one@yuhshi.com', '{culture}');
    const id = (await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art: await png() })).lenses[0].id;
    const no = { yes: false, knows: 'My family weaves it', round: 1 };
    expect((await call(one.sessionToken, 'POST', `/internal/v1/lenses/${id}/answer`, no)).status).toBe(422);
    expect((await call(one.sessionToken, 'POST', `/internal/v1/lenses/${id}/answer`, { ...no, note: 'It is worn at funerals' })).lenses[0]).toMatchObject({ status: 'no', answers: [{ yes: false, note: 'It is worn at funerals' }] });
    expect((await yes((await staffer('two@yuhshi.com', '{culture}')).sessionToken, id)).status).toBe(409);
  });

  it('lets only an advisor answer, not the owner or other staff', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const id = (await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art: await png() })).lenses[0].id;
    for (const roles of ['{owner}', '{content}', '{safety}']) expect((await yes((await staffer(`${roles.slice(1, -1)}2@yuhshi.com`, roles)).sessionToken, id)).status, roles).toBeGreaterThanOrEqual(403);
  });

  it('refuses a design that is sacred or not agreed by its artist, and a picture that would cover the person', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const art = await png();
    const add = (more: object) => call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art, ...more });
    for (const [field, more] of [['sacred', { sacred: true }], ['sacred', { sacred: undefined }], ['rights', { rights: false }], ['places', { places: ['ZZ'] }], ['way', { way: 'face' }], ['meaning', { meaning: '' }], ['art', { art: await png(0.02) }], ['art', { art: await png(0.5, 100, 100) }], ['art', { art: Buffer.from('<svg/>').toString('base64') }]] as const) {
      expect(await add(more), field).toMatchObject({ ok: false, field });
    }
    images.set(['hate-symbol']);
    expect(await add({})).toMatchObject({ ok: false, field: 'art' });
    images.set('down');
    expect(await add({})).toMatchObject({ ok: false, code: 'unavailable' });
    expect(await db.query('SELECT 1 FROM culture_lenses')).toHaveLength(0);
  });

  it('takes a whole picture that goes behind the person, and asks for a see-through one to bring it in front', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const whole = await png(0);
    expect(await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art: whole })).toMatchObject({ ok: false, field: 'art' });
    const id = (await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, way: 'behind', art: whole })).lenses[0].id;
    expect(await call(maker.sessionToken, 'PUT', `/internal/v1/lenses/${id}`, { ...FIELDS, way: 'top' })).toMatchObject({ ok: false, field: 'art' });
    expect((await call(maker.sessionToken, 'PUT', `/internal/v1/lenses/${id}`, { ...FIELDS, way: 'top', art: await png() })).lenses[0]).toMatchObject({ way: 'top', status: 'waiting' });
  });

  it('hears what people say is wrong, without who, and takes a lens down at once', async () => {
    const maker = await staffer('maker@yuhshi.com', '{content}');
    const [one, two] = [await staffer('one@yuhshi.com', '{culture}'), await staffer('two@yuhshi.com', '{culture}')];
    const id = (await call(maker.sessionToken, 'POST', '/internal/v1/lenses', { ...FIELDS, art: await png() })).lenses[0].id;
    await yes(one.sessionToken, id);
    await yes(two.sessionToken, id);
    const who = await signIn('ama@example.com');
    expect((await call(who.sessionToken, 'POST', `/v1/lenses/${id}/tell`, { words: 'x' })).status).toBe(422);
    await call(who.sessionToken, 'POST', `/v1/lenses/${id}/tell`, { words: 'This is upside down' });
    await call(who.sessionToken, 'POST', `/v1/lenses/${id}/tell`, { words: 'This is the wrong way up' });
    const seen = await call(one.sessionToken, 'GET', '/internal/v1/lenses?as=culture');
    expect(seen.lenses[0].notes).toEqual([{ id: expect.any(String), words: 'This is the wrong way up' }]);
    expect(JSON.stringify(seen)).not.toContain(who.userId);
    expect((await call(one.sessionToken, 'POST', `/internal/v1/lenses/notes/${seen.lenses[0].notes[0].id}/done`, { as: 'culture' })).lenses[0].notes).toEqual([]);
    expect((await call(one.sessionToken, 'POST', `/internal/v1/lenses/${id}/down`, { as: 'culture', why: 'It was the wrong way up' })).lenses[0]).toMatchObject({ status: 'down' });
    expect(await open(who.sessionToken)).toEqual([]);
    expect((await call(who.sessionToken, 'POST', `/v1/lenses/${id}/tell`, { words: 'Still wrong' })).status).toBe(404);
  });
});

import { newId } from '@yuhshi/contracts';
/** YuhDrop (open build list B8; owner, 2026-12-23: option A): files from each phone, yes, Remove Me, withdraw. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault } from '@yuhshi/providers';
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
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');
let told: { url: string; body: unknown; auth: string }[];

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  told = [];
  const vault = new MemoryVault();
  await vault.put('rooms/test/api', 'https://rooms.test');
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
    vault,
    // The group server's admin calls are recorded, never sent.
    httpFetch: async (url, init) => {
      told.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')), auth: String((init?.headers as Record<string, string>)?.authorization ?? '') });
      return new Response(String(url).endsWith('/StartRoomCompositeEgress') ? JSON.stringify({ egress_id: 'EG_1' }) : '{}', { status: 200 });
    },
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

async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function person(email: string, username: string, country: string, extra: { gender?: string; plan?: string; languages?: string[] } = {}) {
  const who = await member(email, username);
  await inCountry(who.sessionToken, country);
  if (extra.gender) await app.inject({ method: 'PUT', url: '/v1/me/gender', headers: auth(who.sessionToken), payload: { gender: extra.gender } });
  if (extra.plan) await db.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [who.userId, extra.plan]);
  if (extra.languages) await db.query('UPDATE users SET languages = $2 WHERE id = $1', [who.userId, extra.languages]);
  // Old enough accounts, unless a test says otherwise.
  await db.query("UPDATE users SET created_at = '2026-10-01' WHERE id = $1", [who.userId]);
  return who;
}
const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, clock.toISOString()]);
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });
const later = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const tick = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

function clip(size: string, sound: boolean, seconds = 4): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'drop-'));
  try {
    execFileSync(process.env.YUHSHI_FFMPEG ?? 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=0x336699:s=${size}:r=15:d=${seconds}`, ...(sound ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:a', 'aac'] : []), '-c:v', 'mpeg4', '-shortest', '-y', join(dir, 'out.mp4')]);
    return new Uint8Array(readFileSync(join(dir, 'out.mp4')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const send = (t: string, id: string, part: 'clear' | 'cover', body: Uint8Array, q = '') => app.inject({ method: 'PUT', url: `/v1/drops/${id}/files/${part}${q}`, headers: { ...auth(t), 'content-type': 'application/octet-stream' }, payload: Buffer.from(body) });
async function goCall(a: { userId: string }, b: { userId: string }, kind: 'go' | 'hop' = 'go', ended = true, recorded = true) {
  const id = `cal_${String(Math.floor(Math.random() * 1e12)).padStart(26, '0')}`;
  await db.query('INSERT INTO now_calls (id, a_id, b_id, started_at, answered_at, ended_at, kind) VALUES ($1, $2, $3, $4, $4, $5, $6)', [id, a.userId, b.userId, clock.toISOString(), ended ? later(10) : null, kind]);
  if (recorded) await db.query('INSERT INTO drop_recordings (kind, call_ref, started_at, started_by) VALUES ($1, $2, $3, $4)', [kind === 'go' ? 'yuhgo' : 'yuhhop', id, clock.toISOString(), a.userId]);
  return id;
}

describe('YuhDrop (registers/video.v1.json drops; option A)', () => {
  it('goes out at once with the starter clear and the other person blurred and silent until they say yes', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const call = await goCall(ama, kofi);
    expect((await post(kofi.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: call, audience: 'public' })).statusCode).toBe(403);
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: call, audience: 'public', title: 'Cooking together' })).json();
    expect(made.ok).toBe(true);
    // Not out before the starter's own files arrive.
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(404);
    const clear = clip('360x640', true);
    const cover = clip('120x214', false);
    expect((await send(ama.sessionToken, made.id, 'cover', clear)).statusCode).toBe(422);
    expect((await send(ama.sessionToken, made.id, 'clear', clear)).json().done).toBe(true);
    expect((await send(ama.sessionToken, made.id, 'cover', cover)).json().done).toBe(true);
    const seen = (await get(lin.sessionToken, `/v1/drops/${made.id}`)).json();
    expect(seen).toMatchObject({ kind: 'yuhgo', countries: ['GH', 'JP'], title: 'Cooking together', available: true, live: true });
    // Kofi sends his own files; until he says yes only his blurred, silent copy is ever served.
    await send(kofi.sessionToken, made.id, 'clear', clear, '?at=1500');
    await send(kofi.sessionToken, made.id, 'cover', cover);
    let plan = (await get(lin.sessionToken, `/v1/drops/${made.id}/plan`)).json();
    const k = plan.people.find((p: { userId: string }) => p.userId === kofi.userId);
    expect(k).toMatchObject({ clear: false, heard: false, offsetMs: 1500, width: null });
    const served = await get(lin.sessionToken, k.file);
    expect(served.rawPayload.length).toBeLessThan(clear.length);
    expect((await post(kofi.sessionToken, `/v1/drops/${made.id}/yes`)).statusCode).toBe(200);
    plan = (await get(lin.sessionToken, `/v1/drops/${made.id}/plan`)).json();
    expect(plan.people.find((p: { userId: string }) => p.userId === kofi.userId)).toMatchObject({ clear: true, heard: true });
  });

  it('Remove Me deletes the clear recording and hides the name and country; only the starter withdraws, everywhere at once', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'public' })).json();
    for (const t of [ama.sessionToken, kofi.sessionToken]) {
      await send(t, made.id, 'clear', clip('360x640', true));
      await send(t, made.id, 'cover', clip('120x214', false));
    }
    expect((await post(kofi.sessionToken, `/v1/drops/${made.id}/remove-me`)).statusCode).toBe(200);
    expect(files.keys().some((k: string) => k.includes(kofi.userId) && k.includes('clear'))).toBe(false);
    const plan = (await get(lin.sessionToken, `/v1/drops/${made.id}/plan`)).json();
    const hidden = plan.people.find((p: { userId: string | null }) => p.userId === null);
    expect(hidden).toMatchObject({ clear: false, heard: false, displayName: null, country: null });
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).json().countries).toEqual(['GH']);
    expect((await send(kofi.sessionToken, made.id, 'clear', clip('360x640', true))).statusCode).toBe(403);
    expect((await post(kofi.sessionToken, `/v1/drops/${made.id}/withdraw`)).statusCode).toBe(403);
    expect((await post(ama.sessionToken, `/v1/drops/${made.id}/withdraw`)).statusCode).toBe(200);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(410);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}/plan`)).statusCode).toBe(410);
    expect((await get(lin.sessionToken, '/v1/drops')).json().drops).toEqual([]);
  });

  it('a YuhHop drop waits for both to say yes, and nothing from a reported call is kept', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const hop = await goCall(ama, kofi, 'hop');
    const made = (await post(kofi.sessionToken, '/v1/drops', { kind: 'yuhhop', ref: hop, audience: 'public' })).json();
    for (const t of [ama.sessionToken, kofi.sessionToken]) {
      await send(t, made.id, 'clear', clip('360x640', true));
      await send(t, made.id, 'cover', clip('120x214', false));
    }
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(404);
    await post(ama.sessionToken, `/v1/drops/${made.id}/yes`);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).json().live).toBe(true);
    const reported = await goCall(ama, lin, 'hop');
    await db.query("INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ('rep_1', $1, '{}', $2, $2)", [reported, clock.toISOString()]);
    expect((await post(ama.sessionToken, '/v1/drops', { kind: 'yuhhop', ref: reported, audience: 'public' })).statusCode).toBe(403);
    expect((await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, lin, 'go', false), audience: 'public' })).statusCode).toBe(409);
  });

  it('Keep ups only reaches people who keep up both ways, never across a block, and asks wait in your list', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'keep-ups' })).json();
    await send(ama.sessionToken, made.id, 'clear', clip('360x640', true));
    await send(ama.sessionToken, made.id, 'cover', clip('120x214', false));
    expect((await get(kofi.sessionToken, '/v1/drops/asks')).json().drops.map((d: { id: string }) => d.id)).toEqual([made.id]);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(404);
    await keepUp(lin.userId, ama.userId);
    await keepUp(ama.userId, lin.userId);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(200);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, lin.userId, clock.toISOString()]);
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).statusCode).toBe(404);
  });

  it('a shared set says only its title and starter, opens for whoever may watch, and is gone once withdrawn', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'public', title: 'Cooking together' })).json();
    const page = async (kind = 'set') => app.inject({ url: `/v1/public/items/${kind}/${made.code}` });
    const open = (t: string, kind = 'set') => get(t, `/v1/shared/${kind}/${made.code}`);
    // Before the starter's files arrive the address says nothing about it.
    expect((await page()).json()).toEqual({ ok: true, kind: 'set', code: made.code, private: true, canonical: `/set/${made.code}` });
    expect((await open(lin.sessionToken)).statusCode).toBe(404);
    await send(ama.sessionToken, made.id, 'clear', clip('360x640', true));
    await send(ama.sessionToken, made.id, 'cover', clip('120x214', false));
    const said = (await page()).json();
    expect(said).toMatchObject({ private: false, from: 'yuhgo', title: 'Cooking together', creator: { username: 'ama.mensah' }, index: false });
    expect(JSON.stringify(said)).not.toContain('kofi');
    expect((await page('drop')).json().canonical).toBe(`/set/${made.code}`);
    expect((await open(lin.sessionToken)).json()).toMatchObject({ id: made.id, what: 'drop' });
    expect((await get(lin.sessionToken, `/v1/drops/${made.id}`)).json().link).toBe(`https://yuhshi.com/set/${made.code}`);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, lin.userId, clock.toISOString()]);
    expect((await open(lin.sessionToken)).statusCode).toBe(404);
    await post(ama.sessionToken, `/v1/drops/${made.id}/withdraw`);
    expect((await page()).statusCode).toBe(410);
    expect((await open(kofi.sessionToken)).statusCode).toBe(404);
  });

  it('reminds once after a day and clears drops never sent within 30 days', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'public' })).json();
    const { dropsSweep } = await import('../src/modules/drops');
    tick(25 * 60);
    const ctx = { db, files, now: () => clock } as never;
    // Asked in Notifications too, by name, once; a day later once more, on the same line.
    const asks = async () => (await get(kofi.sessionToken, '/v1/notifications')).json().items.filter((n: { kind: string }) => n.kind === 'drop-ask');
    const rows = async () => (await db.query("SELECT 1 FROM notifications WHERE kind = 'drop-ask'")).length;
    expect(await asks()).toMatchObject([{ subject: made.id, link: { dropId: made.id }, person: { username: 'ama.mensah' }, unread: true }]);
    expect(await rows()).toBe(1);
    expect((await dropsSweep(ctx)).reminded).toBe(1);
    expect(await rows()).toBe(2);
    expect(await asks()).toHaveLength(1);
    expect((await dropsSweep(ctx)).reminded).toBe(0);
    tick(31 * 24 * 60);
    expect((await dropsSweep(ctx)).cleared).toBe(1);
    expect((await db.query<{ status: string }>('SELECT status FROM drops WHERE id = $1', [made.id]))[0]!.status).toBe('withdrawn');
    // Withdrawn or answered, the question is gone.
    expect(await rows()).toBe(0);
  });

  it('records only while the starter says so; a YuhHop records together only once both tap; a drop needs a recording', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const go = await goCall(ama, kofi, 'go', false, false);
    const rec = (t: string, kind: string, ref: string, on: boolean) => post(t, '/v1/drops/recording', { kind, ref, on });
    expect((await get(lin.sessionToken, `/v1/drops/recording?kind=yuhgo&ref=${go}`)).statusCode).toBe(404);
    expect((await rec(kofi.sessionToken, 'yuhgo', go, true)).statusCode).toBe(403);
    const on = (await rec(ama.sessionToken, 'yuhgo', go, true)).json();
    expect(on.recording).toMatchObject({ since: clock.toISOString(), stopped: null, byYou: true });
    // The other person sees that it records.
    expect((await get(kofi.sessionToken, `/v1/drops/recording?kind=yuhgo&ref=${go}`)).json().recording.byYou).toBe(false);
    expect((await rec(kofi.sessionToken, 'yuhgo', go, false)).statusCode).toBe(403);
    tick(3);
    expect((await rec(ama.sessionToken, 'yuhgo', go, false)).json().recording.stopped).toBe(clock.toISOString());
    expect((await rec(ama.sessionToken, 'yuhgo', go, true)).statusCode).toBe(409);

    const hop = await goCall(ama, lin, 'hop', false, false);
    expect((await rec(ama.sessionToken, 'yuhhop', hop, true)).json()).toMatchObject({ recording: null, youWant: true });
    expect((await get(lin.sessionToken, `/v1/drops/recording?kind=yuhhop&ref=${hop}`)).json()).toMatchObject({ recording: null, otherWants: true });
    expect((await rec(lin.sessionToken, 'yuhhop', hop, true)).json().recording).not.toBeNull();
    // Either can stop a YuhHop recording.
    expect((await rec(lin.sessionToken, 'yuhhop', hop, false)).json().recording.stopped).not.toBeNull();

    // No recording, no drop.
    const plain = await goCall(ama, kofi, 'go', true, false);
    expect((await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: plain, audience: 'public' })).statusCode).toBe(409);
    // Nothing records in a reported call.
    const reported = await goCall(ama, kofi, 'go', false, false);
    await db.query("INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ('rep_2', $1, '{}', $2, $2)", [reported, clock.toISOString()]);
    expect((await rec(ama.sessionToken, 'yuhgo', reported, true)).statusCode).toBe(403);
  });

  it('YuhVids opens on Drops once a live drop has someone from the country in it', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    expect((await get(kofi.sessionToken, '/v1/drops/available?country=GH')).json().available).toBe(false);
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'public' })).json();
    await send(ama.sessionToken, made.id, 'clear', clip('360x640', true));
    await send(ama.sessionToken, made.id, 'cover', clip('120x214', false));
    expect((await get(kofi.sessionToken, '/v1/drops/available?country=GH')).json().available).toBe(true);
    expect((await get(kofi.sessionToken, '/v1/drops/available?country=JP')).json().available).toBe(true);
    expect((await get(kofi.sessionToken, '/v1/drops/available?country=CN')).json().available).toBe(false);
  });

  it('only someone shown clearly may cut from a live drop; the cut is labelled, and Remove me takes down cuts that show them', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'JP');
    const lin = await person('lin@example.com', 'lin.wei', 'CN');
    const made = (await post(ama.sessionToken, '/v1/drops', { kind: 'yuhgo', ref: await goCall(ama, kofi), audience: 'public' })).json();
    for (const t of [ama.sessionToken, kofi.sessionToken]) {
      await send(t, made.id, 'clear', clip('360x640', true));
      await send(t, made.id, 'cover', clip('120x214', false));
    }
    const cut = async (token: string, extra: Record<string, unknown> = {}) => {
      const up = (await app.inject({ method: 'POST', url: '/v1/videos/uploads?format=glints&copy=main', headers: { ...auth(token), 'content-type': 'video/mp4' }, payload: Buffer.from(clip('360x640', true, 6)) })).json();
      const id = newId('video');
      const res = await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(token), payload: { ops: [{ opId: newId('operation'), type: 'video.submitted', subject: id, occurredAt: clock.toISOString(), payload: { format: 'glints', upload: up.id, visibility: 'everyone', title: 'Cooking together', fromDrop: made.id, ...extra } }] } });
      return { id, r: res.json().results[0] as { state: string; message?: string } };
    };
    // Kofi has not said yes, and Lin is not in it: neither can cut.
    expect((await cut(kofi.sessionToken)).r).toMatchObject({ state: 'failed', message: 'Only people shown clearly in a YuhDrop can cut from it.' });
    expect((await cut(lin.sessionToken)).r).toMatchObject({ state: 'failed', message: 'Only people shown clearly in a YuhDrop can cut from it.' });
    await post(kofi.sessionToken, `/v1/drops/${made.id}/yes`);
    const ok = await cut(ama.sessionToken);
    expect(ok.r.state).toBe('delivered');
    const row = (await db.query<{ source: { kind: string; countries: string[]; dropCode: string }; status: string }>('SELECT source, status FROM video_posts WHERE id = $1', [ok.id]))[0]!;
    expect(row.source).toEqual({ kind: 'yuhgo', countries: ['GH', 'JP'], dropCode: made.code });
    // Kofi changes his mind: the cut that shows him clearly is taken down.
    await post(kofi.sessionToken, `/v1/drops/${made.id}/remove-me`);
    expect((await db.query<{ status: string }>('SELECT status FROM video_posts WHERE id = $1', [ok.id]))[0]!.status).toBe('removed');
  });
});

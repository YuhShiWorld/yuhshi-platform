import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { itemPath, newCode, PUBLIC_ORIGIN } from '@yuhshi/registers/links';
import { video as VIDEO } from '@yuhshi/registers/video';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { putPath, serveStored } from '../large-files';
import { intakeFile, videoType, type VideoType } from '../video';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { people } from './posts';
import { blockedEitherWay } from './safety';

/**
 * YuhDrop (open build list B8; owner, 2026-12-23: option A; registers/video.v1.json drops). A whole call kept as a drop.
 * Each person's own phone records only that person and also makes a blurred, silent copy; YuhShi's server only stores
 * the files and never encodes. The drop plays everyone's pictures together, each clear once they say yes and blurred
 * and muted until then. A person's clear recording is served to no one before they say yes, and Remove Me deletes it.
 * Only the starter withdraws a drop, everywhere at once. A YuhHop drop shows only once both have said yes, and nothing
 * from a reported call is ever kept or posted.
 */
type DropKind = 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo';
type Answer = 'starter' | 'asked' | 'yes' | 'removed';
type Drop = { id: string; code: string; kind: DropKind; starter_id: string; call_ref: string; title: string | null; audience: 'public' | 'keep-ups'; status: 'gathering' | 'live' | 'withdrawn' | 'removed'; created_at: string | Date; live_at: string | Date | null; withdrawn_at: string | Date | null; delete_after: string | Date | null };
type Person = { drop_id: string; user_id: string; country: string | null; answer: Answer; asked_at: string | Date; reminded_at: string | Date | null; answered_at: string | Date | null; clear_key: string | null; cover_key: string | null; file_type: string | null; offset_ms: number; seconds: number | null; width: number | null; height: number | null; sent_at: string | Date | null };

const D = (VIDEO as unknown as { drops: DropRules }).drops;
type DropRules = { kinds: DropKind[]; maxPeople: number; publishAtOnce: Record<DropKind, boolean>; consent: { askAgainAfterHours: number }; cover: { maxSide: number }; audiences: Array<'public' | 'keep-ups'>; upload: { maxSeconds: number; maxBytes: number }; keepUndroppedDays: number };
const PIECE_BYTES = (VIDEO as unknown as { posting: { pieces: { pieceBytes: number } } }).posting.pieces.pieceBytes;
const DAY = 86_400_000;
const COLS = 'id, code, kind, starter_id, call_ref, title, audience, status, created_at, live_at, withdrawn_at, delete_after';
const PCOLS = 'drop_id, user_id, country, answer, asked_at, reminded_at, answered_at, clear_key, cover_key, file_type, offset_ms, seconds, width, height, sent_at';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
/** A person shows clear only once they say yes (the starter always). */
export const showsClear = (a: Answer) => a === 'starter' || a === 'yes';

/** Who was in a call, from the call's own records, and whether this member may make its drop. */
export async function callPeople(db: Db, kind: DropKind, ref: string, me: string): Promise<{ ok: true; people: string[] } | { ok: false; why: 'not-found' | 'not-starter' | 'still-on' | 'reported' }> {
  if (kind === 'yuhgo' || kind === 'yuhhop') {
    const c = (await db.query<{ a_id: string; b_id: string; kind: string; answered_at: string | Date | null; on_at: string | Date | null; ended_at: string | Date | null }>('SELECT a_id, b_id, kind, answered_at, on_at, ended_at FROM now_calls WHERE id = $1', [ref]))[0];
    if (!c || c.kind !== (kind === 'yuhgo' ? 'go' : 'hop') || (kind === 'yuhgo' && !c.answered_at)) return { ok: false, why: 'not-found' };
    if (kind === 'yuhgo' ? c.a_id !== me : c.a_id !== me && c.b_id !== me) return { ok: false, why: c.a_id === me || c.b_id === me ? 'not-starter' : 'not-found' };
    if (!c.ended_at) return { ok: false, why: 'still-on' };
    const reported = await db.query('SELECT 1 FROM now_evidence WHERE call_id = $1 LIMIT 1', [ref]);
    if (reported.length) return { ok: false, why: 'reported' };
    return { ok: true, people: me === c.a_id ? [c.a_id, c.b_id] : [c.b_id, c.a_id] };
  }
  if (kind === 'g-yuhgo') {
    const r = (await db.query<{ host_id: string; ended_at: string | Date | null }>('SELECT host_id, ended_at FROM go_rooms WHERE id = $1', [ref]))[0];
    if (!r) return { ok: false, why: 'not-found' };
    if (r.host_id !== me) return { ok: false, why: 'not-starter' };
    if (!r.ended_at) return { ok: false, why: 'still-on' };
    const rows = await db.query<{ user_id: string }>("SELECT user_id FROM go_room_people WHERE room_id = $1 AND joined_at IS NOT NULL AND state <> 'removed' ORDER BY joined_at", [ref]);
    return { ok: true, people: [me, ...rows.map((x) => x.user_id).filter((x) => x !== me)] };
  }
  const s = (await db.query<{ host_id: string; ended_at: string | Date | null }>('SELECT host_id, ended_at FROM pub_streams WHERE id = $1', [ref]))[0];
  if (!s) return { ok: false, why: 'not-found' };
  if (s.host_id !== me) return { ok: false, why: 'not-starter' };
  if (!s.ended_at) return { ok: false, why: 'still-on' };
  const rows = await db.query<{ user_id: string }>('SELECT user_id FROM pub_people WHERE stream_id = $1 AND on_screen AND removed_at IS NULL ORDER BY joined_at', [ref]);
  return { ok: true, people: [me, ...rows.map((x) => x.user_id).filter((x) => x !== me)] };
}

/**
 * Who is in a call that is still on, for recording: the starter (the YuhGo caller, the G-YuhGo or YuhPub host; in a
 * YuhHop both are), and everyone else who is in it now (in a YuhPub only the people on screen, never the viewers).
 */
export async function liveCallPeople(db: Db, kind: DropKind, ref: string): Promise<{ starters: string[]; people: string[]; ended: boolean } | null> {
  if (kind === 'yuhgo' || kind === 'yuhhop') {
    const c = (await db.query<{ a_id: string; b_id: string; kind: string; answered_at: string | Date | null; ended_at: string | Date | null }>('SELECT a_id, b_id, kind, answered_at, ended_at FROM now_calls WHERE id = $1', [ref]))[0];
    if (!c || c.kind !== (kind === 'yuhgo' ? 'go' : 'hop') || (kind === 'yuhgo' && !c.answered_at)) return null;
    return { starters: kind === 'yuhgo' ? [c.a_id] : [c.a_id, c.b_id], people: [c.a_id, c.b_id], ended: Boolean(c.ended_at) };
  }
  if (kind === 'g-yuhgo') {
    const r = (await db.query<{ host_id: string; ended_at: string | Date | null }>('SELECT host_id, ended_at FROM go_rooms WHERE id = $1', [ref]))[0];
    if (!r) return null;
    const rows = await db.query<{ user_id: string }>("SELECT user_id FROM go_room_people WHERE room_id = $1 AND joined_at IS NOT NULL AND state <> 'removed'", [ref]);
    return { starters: [r.host_id], people: [r.host_id, ...rows.map((x) => x.user_id).filter((x) => x !== r.host_id)], ended: Boolean(r.ended_at) };
  }
  const st = (await db.query<{ host_id: string; ended_at: string | Date | null }>('SELECT host_id, ended_at FROM pub_streams WHERE id = $1', [ref]))[0];
  if (!st) return null;
  const rows = await db.query<{ user_id: string }>('SELECT user_id FROM pub_people WHERE stream_id = $1 AND on_screen AND removed_at IS NULL', [ref]);
  return { starters: [st.host_id], people: [st.host_id, ...rows.map((x) => x.user_id).filter((x) => x !== st.host_id)], ended: Boolean(st.ended_at) };
}

type Recording = { started_at: string | Date; started_by: string; stopped_at: string | Date | null };
async function recordingOf(db: Db, kind: DropKind, ref: string): Promise<Recording | null> {
  return (await db.query<Recording>('SELECT started_at, started_by, stopped_at FROM drop_recordings WHERE kind = $1 AND call_ref = $2', [kind, ref]))[0] ?? null;
}

/**
 * Where a cut comes from (open build list B8): only someone shown clearly in a live drop (its starter, or someone who
 * said yes) may cut from it. The cut is labelled with the call's kind, the drop's flags and its code, and remembers who
 * it shows clearly, so their Remove Me takes it down too.
 */
export async function dropSourceFor(db: Db, dropId: string, me: string): Promise<{ ok: true; source: { kind: DropKind; countries: string[]; dropCode: string }; people: string[]; dropId: string } | { ok: false; message: string }> {
  const d = await getDrop(db, dropId);
  if (!d || d.status !== 'live') return { ok: false, message: "This YuhDrop isn't available to cut from." };
  const list = await listPeople(db, d.id);
  const mine = list.find((p) => p.user_id === me);
  if (!mine || !showsClear(mine.answer)) return { ok: false, message: 'Only people shown clearly in a YuhDrop can cut from it.' };
  const clear = list.filter((p) => showsClear(p.answer) && p.clear_key).map((p) => p.user_id);
  return { ok: true, source: { kind: d.kind, countries: flagsOf(list), dropCode: d.code }, people: clear, dropId: d.id };
}

/** A cut posted from a drop: its label, and who it shows clearly. */
export async function keepCut(db: Db, videoId: string, from: { source: object; people: string[]; dropId: string }, now: Date): Promise<void> {
  await db.query('UPDATE video_posts SET source = $2 WHERE id = $1', [videoId, JSON.stringify(from.source)]);
  await db.query('INSERT INTO drop_cuts (video_id, drop_id, people, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (video_id) DO NOTHING', [videoId, from.dropId, from.people, now]);
}

/** Whether a drop is out for others to watch: YuhHop only once both said yes; the others at once with the starter's files. */
export function readyToShow(kind: DropKind, list: ReadonlyArray<Pick<Person, 'answer' | 'clear_key' | 'cover_key'>>): boolean {
  const starter = list.find((p) => p.answer === 'starter');
  if (!starter?.clear_key || !starter.cover_key) return false;
  if (D.publishAtOnce[kind]) return true;
  return list.every((p) => showsClear(p.answer) && p.clear_key && p.cover_key);
}

async function mayWatch(db: Db, d: Drop, viewer: string, list: Person[]): Promise<boolean> {
  if (d.status === 'removed') return false;
  if (list.some((p) => p.user_id === viewer)) return true;
  if (d.status !== 'live') return false;
  if (await blockedEitherWay(db, viewer, d.starter_id)) return false;
  return d.audience === 'public' || (await mutualsOf(db, d.starter_id)).includes(viewer);
}

/** A dropped YuhGo is a YuhSet and a dropped G-YuhGo a G-YuhSet (registers/names.v1.json), at /set/; the others at /drop/. */
export const dropPath = (d: Pick<Drop, 'kind' | 'code'>): string => itemPath(d.kind === 'yuhgo' || d.kind === 'g-yuhgo' ? 'set' : 'drop', { code: d.code });
const byCode = async (db: Db, code: string): Promise<Drop | null> => (await db.query<Drop>(`SELECT ${COLS} FROM drops WHERE code = $1`, [code]))[0] ?? null;
/** What a shared address opens inside YuhShi, for someone who may watch it. */
export async function dropByCode(db: Db, code: string, viewer: string): Promise<{ id: string } | 'nothing' | null> {
  const d = await byCode(db, code);
  if (!d) return null;
  return d.status === 'live' && (await mayWatch(db, d, viewer, await listPeople(db, d.id))) ? { id: d.id } : 'nothing';
}
/**
 * What its page on yuhshi.com may say: the title, the starter and which call it was. Never who else was in it, their
 * countries, or a picture. Withdrawn or removed is gone; not out yet, or only for Keep ups, says nothing about it.
 */
export async function publicDrop(ctx: AppContext, code: string): Promise<{ gone: true } | { gone: false; private: true; path: string } | { gone: false; private: false; path: string; from: DropKind; title: string | null; starter: { displayName: string | null; username: string | null } | null } | null> {
  const d = await byCode(ctx.db, code);
  if (!d) return null;
  if (d.status === 'withdrawn' || d.status === 'removed') return { gone: true };
  const path = dropPath(d);
  if (d.status !== 'live' || d.audience !== 'public') return { gone: false, private: true, path };
  const s = (await people(ctx.db, [d.starter_id], ctx.now())).get(d.starter_id);
  return { gone: false, private: false, path, from: d.kind, title: d.title, starter: s ? { displayName: s.displayName, username: s.username } : null };
}

async function getDrop(db: Db, id: string): Promise<Drop | null> {
  return (await db.query<Drop>(`SELECT ${COLS} FROM drops WHERE id = $1`, [id]))[0] ?? null;
}
async function listPeople(db: Db, id: string): Promise<Person[]> {
  return db.query<Person>(`SELECT ${PCOLS} FROM drop_people WHERE drop_id = $1 ORDER BY CASE answer WHEN 'starter' THEN 0 ELSE 1 END, asked_at`, [id]);
}
const lengthOf = (list: Person[]) => Math.max(0, ...list.map((p) => (p.seconds ?? 0) + p.offset_ms / 1000));
/** Countries shown as flags: each once, never a removed person's. */
const flagsOf = (list: Person[]) => [...new Set(list.filter((p) => p.answer !== 'removed' && p.country).map((p) => p.country!.toUpperCase()))];

async function removeFiles(ctx: AppContext, p: Pick<Person, 'clear_key' | 'cover_key' | 'drop_id' | 'user_id'>, which: 'clear' | 'both') {
  if (p.clear_key) await ctx.files.remove(p.clear_key);
  if (which === 'both' && p.cover_key) await ctx.files.remove(p.cover_key);
  for (const part of which === 'both' ? ['clear', 'cover'] : ['clear']) for (let n = 0; n < 512; n++) {
    const k = `drops/${p.drop_id}/${p.user_id}/${part}/p${n}`;
    if (!(await ctx.files.has(k))) break;
    await ctx.files.remove(k);
  }
}

async function goLiveIfReady(db: Db, d: Drop, now: Date): Promise<void> {
  if (d.status !== 'gathering') return;
  if (readyToShow(d.kind, await listPeople(db, d.id))) await db.query("UPDATE drops SET status = 'live', live_at = $2, delete_after = NULL WHERE id = $1 AND status = 'gathering'", [d.id, now]);
}

/** Withdraws a drop everywhere: every file goes at once; only that it was withdrawn remains. */
export async function withdrawDrop(ctx: AppContext, d: Drop, now: Date): Promise<void> {
  await ctx.db.query("UPDATE drops SET status = 'withdrawn', withdrawn_at = $2 WHERE id = $1 AND status IN ('gathering', 'live')", [d.id, now]);
  await askDone(ctx.db, d.id);
  for (const p of await listPeople(ctx.db, d.id)) await removeFiles(ctx, p, 'both');
  await ctx.db.query('UPDATE drop_people SET clear_key = NULL, cover_key = NULL WHERE drop_id = $1', [d.id]);
}

/** "Ama asks to show you clearly in a YuhDrop": once when it is made, once more after a day, never across a block. */
const askNotice = (db: Db, d: { id: string; starter_id: string }, userId: string, now: Date) => notify(db, { userId, kind: 'drop-ask', subject: d.id, actorId: d.starter_id, link: { dropId: d.id }, now });
/** Answered or withdrawn: the question leaves Notifications, for one person or for everyone it asked. */
const askDone = (db: Db, dropId: string, userId: string | null = null) => db.query("DELETE FROM notifications WHERE kind = 'drop-ask' AND subject = $1 AND ($2::text IS NULL OR user_id = $2)", [dropId, userId]);

/** Every hour: a reminder after a day for anyone not yet answered, and drops never sent within 30 days removed. */
export async function dropsSweep(ctx: AppContext): Promise<{ reminded: number; cleared: number }> {
  const now = ctx.now();
  const remind = await ctx.db.query<{ id: string; starter_id: string; user_id: string }>(
    "UPDATE drop_people p SET reminded_at = $1 FROM drops d WHERE d.id = p.drop_id AND d.status IN ('gathering', 'live') AND p.answer = 'asked' AND p.reminded_at IS NULL AND p.asked_at < $2 RETURNING d.id, d.starter_id, p.user_id",
    [now, new Date(now.getTime() - D.consent.askAgainAfterHours * 3_600_000)],
  );
  for (const r of remind) await askNotice(ctx.db, r, r.user_id, now);
  const old = await ctx.db.query<Drop>(`SELECT ${COLS} FROM drops WHERE status = 'gathering' AND delete_after < $1`, [now]);
  for (const d of old) await withdrawDrop(ctx, d, now);
  return { reminded: remind.length, cleared: old.length };
}

export function dropsModule(ctx: AppContext) {
  return async function (app: FastifyInstance) {
    const db = ctx.db;
    app.addContentTypeParser(['application/octet-stream', 'application/x-yuhshi-piece', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: PIECE_BYTES + 1024 }, (_req, body, done) => done(null, body));
    const who = async (req: FastifyRequest, reply: FastifyReply) => (await requireSession(db, ctx.now(), req, reply))?.userId ?? null;
    async function seeable(id: string, me: string, reply: FastifyReply): Promise<{ d: Drop; list: Person[] } | null> {
      const d = await getDrop(db, id);
      const list = d ? await listPeople(db, d.id) : [];
      if (d && d.status === 'withdrawn' && (list.some((p) => p.user_id === me) || !(await blockedEitherWay(db, me, d.starter_id)))) {
        reply.status(410).send({ ok: false, code: 'notFound', message: 'This YuhDrop was withdrawn.', retryable: false });
        return null;
      }
      if (!d || !(await mayWatch(db, d, me, list))) {
        fail(reply, 'notFound', "This YuhDrop isn't available.");
        return null;
      }
      return { d, list };
    }

    // Recording a call that is on (open build list B9). Everyone in it sees whether it records; each phone records only
    // its own person. The starter turns it on and off; in a YuhHop both must tap Record together and either can stop.
    // Once stopped it stays stopped for that call, so a drop is always one stretch of time.
    const recordingView = async (kind: DropKind, ref: string, me: string) => {
      const r = await recordingOf(db, kind, ref);
      const wants = await db.query<{ user_id: string }>('SELECT user_id FROM drop_record_wants WHERE kind = $1 AND call_ref = $2', [kind, ref]);
      return {
        recording: r ? { since: iso(r.started_at), stopped: iso(r.stopped_at), byYou: r.started_by === me } : null,
        youWant: wants.some((x) => x.user_id === me),
        otherWants: wants.some((x) => x.user_id !== me),
        now: ctx.now().toISOString(),
      };
    };
    app.get<{ Querystring: { kind?: string; ref?: string } }>('/v1/drops/recording', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const kind = req.query.kind as DropKind;
      const ref = req.query.ref ?? '';
      const call = D.kinds.includes(kind) && ref ? await liveCallPeople(db, kind, ref) : null;
      if (!call || !call.people.includes(me)) return fail(reply, 'notFound', 'That call is not available.');
      return reply.send({ ok: true, ...(await recordingView(kind, ref, me)) });
    });
    app.post<{ Body: { kind?: string; ref?: string; on?: boolean } }>('/v1/drops/recording', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const kind = req.body?.kind as DropKind;
      const ref = typeof req.body?.ref === 'string' ? req.body.ref : '';
      const on = req.body?.on === true;
      const call = D.kinds.includes(kind) && ref ? await liveCallPeople(db, kind, ref) : null;
      if (!call || !call.people.includes(me)) return fail(reply, 'notFound', 'That call is not available.');
      if (call.ended) return fail(reply, 'conflict', 'This call has ended.');
      if ((kind === 'yuhgo' || kind === 'yuhhop') && (await db.query('SELECT 1 FROM now_evidence WHERE call_id = $1 LIMIT 1', [ref])).length) return fail(reply, 'forbidden', 'Nothing from a reported call can be kept or posted.');
      const now = ctx.now();
      const r = await recordingOf(db, kind, ref);
      if (!on) {
        // In a YuhHop either can stop; elsewhere the starter. Taking back a wish to record is always allowed.
        await db.query('DELETE FROM drop_record_wants WHERE kind = $1 AND call_ref = $2 AND user_id = $3', [kind, ref, me]);
        if (r && !r.stopped_at && (kind === 'yuhhop' || call.starters.includes(me))) await db.query('UPDATE drop_recordings SET stopped_at = $3 WHERE kind = $1 AND call_ref = $2 AND stopped_at IS NULL', [kind, ref, now]);
        else if (r && !r.stopped_at) return fail(reply, 'forbidden', 'Only the person who started the call can stop recording.');
        return reply.send({ ok: true, ...(await recordingView(kind, ref, me)) });
      }
      if (r?.stopped_at) return fail(reply, 'conflict', 'Recording has already stopped for this call.');
      if (r) return reply.send({ ok: true, ...(await recordingView(kind, ref, me)) });
      if (!call.starters.includes(me)) return fail(reply, 'forbidden', 'Only the person who started the call can record it.');
      if (kind === 'yuhhop') {
        // Record together: it starts only once both have tapped it.
        await db.query('INSERT INTO drop_record_wants (kind, call_ref, user_id, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [kind, ref, me, now]);
        const wants = await db.query<{ user_id: string }>('SELECT user_id FROM drop_record_wants WHERE kind = $1 AND call_ref = $2', [kind, ref]);
        if (!call.people.every((u) => wants.some((x) => x.user_id === u))) return reply.send({ ok: true, ...(await recordingView(kind, ref, me)) });
      }
      await db.query('INSERT INTO drop_recordings (kind, call_ref, started_at, started_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [kind, ref, now, me]);
      return reply.send({ ok: true, ...(await recordingView(kind, ref, me)) });
    });

    // Make a drop from a call that has ended: only its starter, never from a reported call.
    app.post<{ Body: { kind?: string; ref?: string; title?: string | null; audience?: string } }>('/v1/drops', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const { kind, ref, audience } = req.body ?? {};
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) || null : null;
      if (!kind || !D.kinds.includes(kind as DropKind) || typeof ref !== 'string' || !ref) return fail(reply, 'invalid', 'Choose the call to drop.', { field: 'ref' });
      if (!D.audiences.includes(audience as 'public')) return fail(reply, 'invalid', 'Choose who sees it.', { field: 'audience' });
      const found = await callPeople(db, kind as DropKind, ref, me);
      if (!found.ok) {
        if (found.why === 'reported') return fail(reply, 'forbidden', 'Nothing from a reported call can be kept or posted.');
        if (found.why === 'still-on') return fail(reply, 'conflict', 'A call can be dropped once it has ended.');
        if (found.why === 'not-starter') return fail(reply, 'forbidden', 'Only the person who started the call can drop it.');
        return fail(reply, 'notFound', 'That call is not available.');
      }
      // Only a call that was recorded, with everyone in it shown "Recording" while it was (open build list B9).
      if (!(await recordingOf(db, kind as DropKind, ref))) return fail(reply, 'conflict', "This call wasn't recorded, so there is nothing to drop.");
      const existing = (await db.query<Drop>(`SELECT ${COLS} FROM drops WHERE kind = $1 AND call_ref = $2`, [kind, ref]))[0];
      if (existing) return reply.send({ ok: true, id: existing.id, code: existing.code });
      const t = ctx.now();
      const id = newId('drop', t.getTime());
      const code = newCode((n) => new Uint8Array(randomBytes(n)));
      const list = found.people.slice(0, D.maxPeople);
      const names = await people(db, list, t);
      await db.query("INSERT INTO drops (id, code, kind, starter_id, call_ref, title, audience, status, created_at, delete_after) VALUES ($1, $2, $3, $4, $5, $6, $7, 'gathering', $8, $9)", [id, code, kind, me, ref, title, audience, t, new Date(t.getTime() + D.keepUndroppedDays * DAY)]);
      for (const u of list) {
        // Someone blocked either way with the starter is kept blurred and muted, as if they had said Remove Me.
        const answer: Answer = u === me ? 'starter' : (await blockedEitherWay(db, me, u)) ? 'removed' : 'asked';
        await db.query('INSERT INTO drop_people (drop_id, user_id, country, answer, asked_at, answered_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, u, names.get(u)?.country ?? null, answer, t, answer === 'removed' ? t : null]);
        if (answer === 'asked') await askNotice(db, { id, starter_id: me }, u, t);
      }
      return reply.send({ ok: true, id, code });
    });

    // Each person sends their own two files from their own phone, in pieces: the clear recording and the blurred,
    // silent copy. `at` is when their recording started, in milliseconds from the call's start.
    // PUT, or POST (the app's upload sends POST).
    app.route<{ Params: { id: string; part: string }; Querystring: { n?: string; of?: string; at?: string }; Body: Buffer }>({ method: ['PUT', 'POST'], url: '/v1/drops/:id/files/:part', handler: async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const part = req.params.part;
      if (part !== 'clear' && part !== 'cover') return fail(reply, 'notFound', 'There is nothing here.');
      const d = await getDrop(db, req.params.id);
      const p = d ? (await listPeople(db, d.id)).find((x) => x.user_id === me) : null;
      if (!d || !p || d.status === 'withdrawn' || d.status === 'removed') return fail(reply, 'notFound', "This YuhDrop isn't available.");
      if (p.answer === 'removed' && part === 'clear') return fail(reply, 'forbidden', 'You removed yourself from this YuhDrop.');
      const n = Number(req.query.n ?? 0);
      const of = Number(req.query.of ?? 1);
      const maxPieces = Math.ceil(D.upload.maxBytes / PIECE_BYTES);
      if (!Number.isInteger(n) || !Number.isInteger(of) || of < 1 || of > maxPieces || n < 0 || n >= of || !req.body?.length) return fail(reply, 'invalid', 'That piece is not right.');
      await ctx.files.put(`drops/${d.id}/${me}/${part}/p${n}`, new Uint8Array(req.body), 'application/octet-stream');
      for (let i = 0; i < of; i++) if (!(await ctx.files.has(`drops/${d.id}/${me}/${part}/p${i}`))) return reply.send({ ok: true, done: false });
      const dir = await mkdtemp(join(tmpdir(), 'yuhshi-drop-'));
      try {
        const src = join(dir, 'in');
        const fh = await open(src, 'w', 0o600);
        let type: VideoType | null = null;
        try {
          for (let i = 0; i < of; i++) {
            const got = await ctx.files.get(`drops/${d.id}/${me}/${part}/p${i}`);
            if (!got) return fail(reply, 'conflict', 'A piece went missing. Please send it again.');
            if (i === 0) type = videoType(got.bytes);
            await fh.write(got.bytes);
          }
        } finally {
          await fh.close();
        }
        for (let i = 0; i < of; i++) await ctx.files.remove(`drops/${d.id}/${me}/${part}/p${i}`);
        if (!type) return fail(reply, 'invalid', 'That file is not a video YuhShi can play.');
        const cover = part === 'cover';
        const got = await intakeFile(src, type, { maxSeconds: D.upload.maxSeconds, minSidePx: cover ? 8 : 120, maxSidePx: cover ? D.cover.maxSide : 4096 }, dir);
        if (!got.ok) return fail(reply, 'invalid', cover ? 'The blurred copy must be small and silent.' : 'That recording could not be read.');
        if (cover && got.info.sound) return fail(reply, 'invalid', 'The blurred copy must be small and silent.');
        const key = `drops/${d.id}/${me}/${part}.${type === 'video/mp4' ? 'mp4' : 'webm'}`;
        await putPath(ctx.files, key, got.cleanPath, type);
        const at = Math.max(0, Math.round(Number(req.query.at ?? p.offset_ms) || 0));
        if (cover) await db.query('UPDATE drop_people SET cover_key = $3 WHERE drop_id = $1 AND user_id = $2', [d.id, me, key]);
        else await db.query('UPDATE drop_people SET clear_key = $3, file_type = $4, seconds = $5, width = $6, height = $7, offset_ms = $8 WHERE drop_id = $1 AND user_id = $2', [d.id, me, key, type, got.info.seconds, got.info.width, got.info.height, at]);
        await db.query('UPDATE drop_people SET sent_at = $3 WHERE drop_id = $1 AND user_id = $2 AND clear_key IS NOT NULL AND cover_key IS NOT NULL', [d.id, me, ctx.now()]);
        await goLiveIfReady(db, d, ctx.now());
        return reply.send({ ok: true, done: true });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    } });

    // Yes, Remove Me and withdraw: each applies at once, with nothing to remake.
    app.post<{ Params: { id: string } }>('/v1/drops/:id/yes', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const d = await getDrop(db, req.params.id);
      if (!d || d.status === 'withdrawn' || d.status === 'removed') return fail(reply, 'notFound', "This YuhDrop isn't available.");
      const done = await db.query("UPDATE drop_people SET answer = 'yes', answered_at = $3 WHERE drop_id = $1 AND user_id = $2 AND answer = 'asked' RETURNING user_id", [d.id, me, ctx.now()]);
      if (!done.length) return fail(reply, 'conflict', 'Your answer is already in.');
      await askDone(db, d.id, me);
      await goLiveIfReady(db, d, ctx.now());
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/v1/drops/:id/remove-me', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const d = await getDrop(db, req.params.id);
      const p = d ? (await listPeople(db, d.id)).find((x) => x.user_id === me) : null;
      if (!d || !p || d.status === 'withdrawn') return fail(reply, 'notFound', "This YuhDrop isn't available.");
      if (p.answer === 'starter') return fail(reply, 'conflict', 'You started this YuhDrop: withdraw it instead.');
      await db.query("UPDATE drop_people SET answer = 'removed', answered_at = $3, clear_key = NULL WHERE drop_id = $1 AND user_id = $2", [d.id, me, ctx.now()]);
      await removeFiles(ctx, p, 'clear');
      await askDone(db, d.id, me);
      // Every YuhGlint or YuhYarn cut from it that shows this person clearly is taken down too.
      await db.query(
        "UPDATE video_posts SET status = 'removed', rule = 'yuhdrop-remove-me', reason = 'Someone shown in it removed themselves from its YuhDrop.', removed_at = $3 WHERE id IN (SELECT video_id FROM drop_cuts WHERE drop_id = $1 AND $2 = ANY(people)) AND status <> 'removed'",
        [d.id, me, ctx.now().toISOString()],
      );
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/v1/drops/:id/withdraw', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const d = await getDrop(db, req.params.id);
      if (!d || d.status === 'withdrawn' || d.status === 'removed') return fail(reply, 'notFound', "This YuhDrop isn't available.");
      if (d.starter_id !== me) return fail(reply, 'forbidden', 'Only the person who started this YuhDrop can withdraw it.');
      await withdrawDrop(ctx, d, ctx.now());
      return reply.send({ ok: true });
    });

    // The YuhDrops that ask you to say yes or remove yourself.
    app.get('/v1/drops/asks', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const rows = await db.query<Drop>(`SELECT ${COLS.split(', ').map((c) => 'd.' + c).join(', ')} FROM drops d JOIN drop_people p ON p.drop_id = d.id WHERE p.user_id = $1 AND p.answer = 'asked' AND d.status IN ('gathering', 'live') ORDER BY d.created_at DESC LIMIT 50`, [me]);
      return reply.send({ ok: true, drops: await Promise.all(rows.map(async (d) => summary(d, await listPeople(db, d.id), me))) });
    });

    // Newest drops this member may watch (the Drops side of YuhVids).
    app.get<{ Querystring: { kind?: string; before?: string } }>('/v1/drops', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const kind = req.query.kind && D.kinds.includes(req.query.kind as DropKind) ? req.query.kind : null;
      const before = req.query.before ? new Date(req.query.before) : null;
      const rows = await db.query<Drop>(`SELECT ${COLS} FROM drops WHERE status = 'live' AND ($1::text IS NULL OR kind = $1) AND ($2::timestamptz IS NULL OR live_at < $2) ORDER BY live_at DESC LIMIT 60`, [kind, before && !Number.isNaN(before.getTime()) ? before : null]);
      const out = [];
      for (const d of rows) {
        const list = await listPeople(db, d.id);
        if (await mayWatch(db, d, me, list)) out.push(await summary(d, list, me));
        if (out.length >= 20) break;
      }
      return reply.send({ ok: true, drops: out });
    });

    // The door (apps/app/src/drops.ts): what a card shows. 410 when withdrawn, 404 when not for this member.
    // A cut's "Watch the drop" knows only the drop's code: the same rules as the drop itself (withdrawn says so).
    app.get<{ Params: { code: string } }>('/v1/drops/code/:code', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const d = (await db.query<{ id: string }>('SELECT id FROM drops WHERE code = $1', [req.params.code]))[0];
      if (!d) return fail(reply, 'notFound', "This YuhDrop isn't available.");
      const got = await seeable(d.id, me, reply);
      if (!got) return reply;
      return reply.send({ ok: true, id: got.d.id });
    });
    app.get<{ Params: { id: string } }>('/v1/drops/:id', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const got = await seeable(req.params.id, me, reply);
      if (!got) return reply;
      return reply.send({ ok: true, ...(await summary(got.d, got.list, me)) });
    });

    // How to play it: each person's picture, clear or blurred, where it starts, and whether it is heard.
    app.get<{ Params: { id: string } }>('/v1/drops/:id/plan', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const got = await seeable(req.params.id, me, reply);
      if (!got) return reply;
      const names = await people(db, got.list.map((p) => p.user_id), ctx.now());
      return reply.send({
        ok: true,
        seconds: lengthOf(got.list),
        people: got.list.filter((p) => p.clear_key || p.cover_key).map((p) => {
          const clear = showsClear(p.answer) && !!p.clear_key;
          const n = names.get(p.user_id);
          return {
            userId: p.answer === 'removed' ? null : p.user_id,
            displayName: p.answer === 'removed' ? null : n?.displayName ?? null,
            username: p.answer === 'removed' ? null : n?.username ?? null,
            country: p.answer === 'removed' ? null : p.country,
            clear,
            heard: clear,
            offsetMs: p.offset_ms,
            seconds: p.seconds,
            width: clear ? p.width : null,
            height: clear ? p.height : null,
            file: `/v1/drops/${got.d.id}/people/${p.answer === 'removed' ? 'hidden-' + got.list.indexOf(p) : p.user_id}/file`,
          };
        }),
      });
    });

    // One person's picture: their clear recording only if they said yes, otherwise only the blurred, silent copy.
    app.get<{ Params: { id: string; who: string } }>('/v1/drops/:id/people/:who/file', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const got = await seeable(req.params.id, me, reply);
      if (!got) return reply;
      const hidden = /^hidden-(\d+)$/.exec(req.params.who);
      const p = hidden ? got.list[Number(hidden[1])] : got.list.find((x) => x.user_id === req.params.who);
      if (!p || (hidden && p.answer !== 'removed')) return fail(reply, 'notFound', 'There is nothing here.');
      const key = showsClear(p.answer) && p.clear_key ? p.clear_key : p.cover_key;
      if (!key) return fail(reply, 'notFound', 'There is nothing here.');
      const served = await serveStored(req, reply, ctx.files, key, key.endsWith('.webm') ? 'video/webm' : 'video/mp4');
      return served ?? fail(reply, 'notFound', 'There is nothing here.');
    });

    async function summary(d: Drop, list: Person[], me: string) {
      const found = await people(db, [d.starter_id], ctx.now());
      const s = found.get(d.starter_id);
      const mine = list.find((p) => p.user_id === me);
      const shown = list.filter((p) => p.clear_key || p.cover_key);
      return {
        id: d.id,
        code: d.code,
        kind: d.kind,
        countries: flagsOf(list),
        title: d.title,
        starter: { userId: d.starter_id, displayName: s?.displayName ?? null, username: s?.username ?? null },
        still: null,
        seconds: lengthOf(list),
        parts: Math.max(1, shown.length),
        available: d.status === 'live' || !!mine,
        reason: null,
        live: d.status === 'live',
        // Its address, for anyone to share once it is out for everyone.
        link: d.status === 'live' && d.audience === 'public' ? `${PUBLIC_ORIGIN}${dropPath(d)}` : null,
        liveAt: iso(d.live_at),
        // Only for the people in it: which call it was (their phone keeps its recording under it) and what they sent.
        you: mine ? { answer: mine.answer, sent: !!mine.sent_at, starter: mine.answer === 'starter', call: d.call_ref, clear: !!mine.clear_key, cover: !!mine.cover_key } : null,
      };
    }
  };
}

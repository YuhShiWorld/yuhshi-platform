import { awayNow } from '../profile-mode';
import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { reportReason, safety } from '@yuhshi/registers';
import { now as NOW } from '@yuhshi/registers/now';
import { aboutOf, calls as CALLS, videoSecondsLeft } from '@yuhshi/registers/calls';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { inRoom, isRecording, isShared, moveAs, movedAs, talkTo, stopRoomRinging } from './calls-shared';
import { awardCallMinutes } from './points';
import { clearBetween } from './notifications';
import { currentCall, goVideoToday } from './now';
import { people } from './posts';
import { recentRoomGifts } from './gifts';

/**
 * G-YuhGo (owner 2026-12-16: "Own LiveKit server (Recommended)"; registers/calls.v1.json gyuhgo): a private group call
 * of up to 10 people who each keep up with the host both ways. The server keeps who is in the room and hands out
 * short passes to YuhShi's own group server (LiveKit), which carries every picture and sound: nobody sees anyone's
 * internet address. Leaving, Block and Report take a person out of the media room at once, not only out of this list.
 */
const G = CALLS.gyuhgo;
const DAY = 86_400_000;
const PAID = new Set(['plus', 'pro', 'max', 'fam', 'life', 'team', 'business', 'enterprise']);
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

type Room = { id: string; host_id: string; started_at: string | Date; ended_at: string | Date | null; ended_by: string | null; end_reason: string | null; wrap_at: string | Date | null; ending_at: string | Date | null };
type Seat = { user_id: string; state: 'ringing' | 'in' | 'declined' | 'no-answer' | 'left' | 'removed'; invited_at: string | Date; joined_at: string | Date | null; left_at: string | Date | null; on_break: boolean; session: string | null };
type Member = { id: string; session: string; plan: string; age_checked_at: string | Date | null };

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A LiveKit access pass (a JWT signed with the server's secret): who, which room, what they may do, for how long. */
export function roomPass(o: { key: string; secret: string; identity: string; name?: string | undefined; room: string; grants: Record<string, unknown>; now: Date; minutes: number }) {
  const nowS = Math.floor(o.now.getTime() / 1000);
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: o.key, sub: o.identity, jti: `${o.identity}:${nowS}`, nbf: nowS - 10, exp: nowS + o.minutes * 60, ...(o.name ? { name: o.name } : {}), video: { room: o.room, ...o.grants } }));
  const sig = b64url(createHmac('sha256', o.secret).update(`${head}.${body}`).digest());
  return { token: `${head}.${body}.${sig}`, expiresAt: new Date((nowS + o.minutes * 60) * 1000).toISOString() };
}

/** The group server's address and keys: live from the vault; tests and previews use stand-ins and only call out when told where. */
export async function roomServer(ctx: AppContext) {
  const env = ctx.environment;
  const key = (await ctx.vault.get(`rooms/${env}/key`)) ?? (env === 'live' ? undefined : 'test-rooms-key');
  const secret = (await ctx.vault.get(`rooms/${env}/secret`)) ?? (env === 'live' ? undefined : 'test-rooms-secret');
  const api = env === 'live' ? G.server.api : await ctx.vault.get(`rooms/${env}/api`);
  // Staging's own room server (rooms.staging.yuhshi.com) is named in the vault by infra/anywhere/update.sh.
  const url = env === 'live' ? G.server.url : ((await ctx.vault.get(`rooms/${env}/url`)) ?? G.server.url);
  return key && secret ? { key, secret, url, api: api ?? null } : null;
}

/** Asks the group server to take someone out (or close the room). Best effort: their pass is also no longer renewed. */
export async function tellRoomServer(ctx: AppContext, method: 'RemoveParticipant' | 'DeleteRoom' | 'UpdateParticipant', body: { room: string; identity?: string; permission?: Record<string, boolean> }) {
  const s = await roomServer(ctx);
  if (!s?.api) return;
  const grants = method === 'DeleteRoom' ? { roomCreate: true } : { roomAdmin: true };
  const { token } = roomPass({ key: s.key, secret: s.secret, identity: 'yuhshi-api', room: body.room, grants, now: ctx.now(), minutes: 1 });
  try {
    await ctx.httpFetch(`${s.api}/twirp/livekit.RoomService/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    // The room server being unreachable never stops a person leaving; the next pass is refused anyway.
  }
}

async function seats(db: Db, roomId: string): Promise<Seat[]> {
  return db.query<Seat>('SELECT user_id, state, invited_at, joined_at, left_at, on_break, session FROM go_room_people WHERE room_id = $1 ORDER BY invited_at, user_id', [roomId]);
}

/** Held by another sign-in of the same person: the call went on there, and this device has nothing to do with it. */
const movedAway = (s: Seat | undefined, session: string): boolean => s?.state === 'in' && s.session !== null && s.session !== session;

/** A decline is never told, not even to the host: it rings on to its usual end, then reads as no answer. */
const seenAs = (s: Seat, now: Date): Seat['state'] => (s.state !== 'declined' ? s.state : now.getTime() - new Date(s.invited_at).getTime() < G.ringSeconds * 1000 ? 'ringing' : 'no-answer');

/** Ends the room when fewer than 2 are in it and nobody is still being rung. */
export async function settle(ctx: AppContext, room: Room): Promise<Room> {
  if (room.ended_at) return room;
  const t = ctx.now();
  // End for everyone was pressed and its Undo time is over.
  if (room.ending_at && new Date(room.ending_at).getTime() <= t.getTime()) {
    await closeRoom(ctx, room, room.host_id, 'end');
    return (await getRoom(ctx.db, room.id))!;
  }
  await stopRoomRinging(ctx.db, t);
  const all = await seats(ctx.db, room.id);
  const inside = all.filter((s) => s.state === 'in');
  // Someone who declined keeps their place until their ring would have ended, so the end never tells it.
  const ringing = all.filter((s) => seenAs(s, t) === 'ringing');
  if (inside.length >= 2 || ringing.length > 0) return room;
  const everyone = all.some((s) => s.user_id !== room.host_id && s.joined_at);
  await closeRoom(ctx, room, null, everyone ? 'empty' : 'no-answer');
  return (await getRoom(ctx.db, room.id))!;
}

async function closeRoom(ctx: AppContext, room: Room, by: string | null, reason: string) {
  const t = ctx.now().toISOString();
  await ctx.db.query('UPDATE go_rooms SET about = NULL, ended_at = $2, ended_by = $3, end_reason = $4 WHERE id = $1 AND ended_at IS NULL', [room.id, t, by, reason]);
  await ctx.db.query(`UPDATE go_room_people SET state = 'left', left_at = $2 WHERE room_id = $1 AND state = 'in'`, [room.id, t]);
  await ctx.db.query(`UPDATE go_room_people SET state = 'no-answer', left_at = $2 WHERE room_id = $1 AND state = 'ringing'`, [room.id, t]);
  await tellRoomServer(ctx, 'DeleteRoom', { room: room.id });
  await roomPoints(ctx, room.id);
}

/** YuhPoints for time in the call (registers/points.v1.json gyuhgo-10-minutes): once per person per room, when they leave. */
async function roomPoints(ctx: AppContext, roomId: string) {
  const rows = await ctx.db.query<{ user_id: string; joined_at: string | Date; left_at: string | Date }>('SELECT user_id, joined_at, left_at FROM go_room_people WHERE room_id = $1 AND joined_at IS NOT NULL AND left_at IS NOT NULL', [roomId]);
  const joined = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM go_room_people WHERE room_id = $1 AND joined_at IS NOT NULL', [roomId]))[0]?.n ?? 0);
  if (joined < 2) return;
  for (const r of rows) await awardCallMinutes(ctx.db, 'gyuhgo-10-minutes', r.user_id, roomId, (new Date(r.left_at).getTime() - new Date(r.joined_at).getTime()) / 60_000, ctx.now());
}

async function getRoom(db: Db, id: string): Promise<Room | null> {
  return (await db.query<Room>('SELECT id, host_id, started_at, ended_at, ended_by, end_reason, wrap_at, ending_at FROM go_rooms WHERE id = $1', [id]))[0] ?? null;
}

/** What each person sees: who is ringing and who is in (the host also sees who didn't answer); never who declined. */
async function roomView(ctx: AppContext, room: Room, { id: userId, session }: Pick<Member, 'id' | 'session'>) {
  const all = await seats(ctx.db, room.id);
  const youAreHost = room.host_id === userId;
  const shown = all.map((s) => ({ ...s, state: s.user_id === userId ? s.state : seenAs(s, ctx.now()) })).filter((s) => s.state === 'ringing' || s.state === 'in' || (youAreHost && s.state === 'no-answer'));
  const found = await people(ctx.db, shown.map((s) => s.user_id), ctx.now());
  const mine = all.find((s) => s.user_id === userId);
  const firstJoin = all.filter((s) => s.user_id !== room.host_id && s.joined_at).map((s) => new Date(s.joined_at!).getTime()).sort((a, b) => a - b)[0];
  const plan = (await ctx.db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [userId]))[0]?.plan ?? 'free';
  return {
    id: room.id,
    kind: 'group' as const,
    startedAt: iso(room.started_at),
    youAreHost,
    yourState: mine?.state ?? null,
    // The call went on on another device of this person.
    movedAway: movedAway(mine, session),
    // YuhCheck counts from when the room really started (the first person to join), each person from their own join.
    answeredAt: firstJoin ? new Date(firstJoin).toISOString() : null,
    youJoinedAt: iso(mine?.joined_at ?? null),
    youBreak: mine?.on_break ?? false,
    wrapUntil: room.wrap_at ? new Date(new Date(room.wrap_at).getTime() + CALLS.yuhcheck.wrapUp.minutes * 60_000).toISOString() : null,
    // End for everyone: everyone sees it coming, and the host can take it back until then.
    endingAt: room.ended_at ? null : iso(room.ending_at),
    videoSecondsLeft: videoSecondsLeft({ paid: PAID.has(plan), usedSecondsToday: await goVideoToday(ctx.db, userId, ctx.now()) }),
    people: shown.map((s) => {
      const p = found.get(s.user_id);
      return { userId: s.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null, state: s.state, onBreak: s.on_break, isHost: s.user_id === room.host_id, isYou: s.user_id === userId };
    }),
    ended: room.ended_at ? { at: iso(room.ended_at), reason: room.end_reason } : null,
    // YuhGifts sent in the last few seconds, for the moment everyone in the call sees: the gift and who, never a value.
    gifts: room.ended_at ? [] : await recentRoomGifts(ctx.db, room.id, ctx.now()),
  };
}

/** Takes one person out of the room (Leave, Block, Report); a host who goes passes the role to whoever joined first. */
async function takeOut(ctx: AppContext, room: Room, userId: string, state: 'left' | 'removed'): Promise<Room> {
  const t = ctx.now().toISOString();
  await ctx.db.query(`UPDATE go_room_people SET state = $3, left_at = $4, on_break = false WHERE room_id = $1 AND user_id = $2 AND state IN ('in', 'ringing')`, [room.id, userId, state, t]);
  await tellRoomServer(ctx, 'RemoveParticipant', { room: room.id, identity: userId });
  await roomPoints(ctx, room.id);
  if (room.host_id === userId) {
    const next = (await ctx.db.query<{ user_id: string }>(`SELECT user_id FROM go_room_people WHERE room_id = $1 AND state = 'in' ORDER BY joined_at, user_id LIMIT 1`, [room.id]))[0];
    if (next) await ctx.db.query('UPDATE go_rooms SET host_id = $2 WHERE id = $1', [room.id, next.user_id]);
  }
  return settle(ctx, (await getRoom(ctx.db, room.id))!);
}

export function roomsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      const m = (await ctx.db.query<Omit<Member, 'session'>>('SELECT id, pass_plan AS plan, age_checked_at FROM users WHERE id = $1', [s.userId]))[0];
      return m ? { ...m, session: s.sessionId } : null;
    }

    /** The room, if this person was ever rung into it; settled first, so a dead room reads as ended. */
    async function myRoom(id: string, userId: string, reply: FastifyReply): Promise<{ room: Room; seat: Seat } | null> {
      const room = await getRoom(ctx.db, id);
      const seat = room && (await seats(ctx.db, room.id)).find((s) => s.user_id === userId);
      if (!room || !seat) {
        fail(reply, 'notFound', 'This call has ended.');
        return null;
      }
      const settled = await settle(ctx, room);
      return { room: settled, seat: (await seats(ctx.db, room.id)).find((s) => s.user_id === userId)! };
    }

    const busy = async (userId: string) => Boolean((await currentCall(ctx.db, userId, ctx.now())) || (await inRoom(ctx.db, userId, ctx.now())));

    // Start a group: the host is in at once; everyone chosen is rung for ringSeconds.
    app.post<{ Body: { people?: unknown; about?: unknown } }>('/v1/go/rooms', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Calls are for adults only.');
      const chosen = Array.isArray(req.body?.people) ? [...new Set(req.body.people.filter((x): x is string => typeof x === 'string' && x !== m.id))] : [];
      if (chosen.length === 0) return fail(reply, 'invalid', 'Choose at least one person.', { field: 'people' });
      if (chosen.length > G.maxPeople - 1) return fail(reply, 'invalid', `A group call has room for ${G.maxPeople} people, you included.`, { field: 'people' });
      const mutual = new Set(await talkTo(ctx.db, m.id));
      if (chosen.some((id) => !mutual.has(id))) return fail(reply, 'forbidden', 'You can call people who keep up with you too.', { field: 'people' });
      const checked = await ctx.db.query<{ id: string }>('SELECT id FROM users WHERE id = ANY($1) AND age_checked_at IS NOT NULL', [chosen]);
      if (checked.length !== chosen.length) return fail(reply, 'forbidden', "Someone you chose can't take calls yet.", { field: 'people' });
      // Never two people with a block between them in one room. Who blocked whom is never said.
      const apart = await ctx.db.query('SELECT 1 FROM blocks WHERE blocker_id = ANY($1) AND blocked_id = ANY($1) LIMIT 1', [chosen]);
      if (apart.length) return fail(reply, 'forbidden', "Some of the people you chose can't be in a call together. Choose again.", { field: 'people' });
      if (await busy(m.id)) return fail(reply, 'conflict', 'You are already on a call.');
      // Unavailable now (their profile says so): they are not rung, except by the people they chose.
      const away: string[] = [];
      const free: string[] = [];
      for (const id of chosen) if (await awayNow(ctx.db, id, m.id, t)) away.push(id);
      if (away.length === chosen.length) return fail(reply, 'conflict', chosen.length === 1 ? "They aren't available now. You can write in YuhChat." : "Nobody you chose is available now. You can write in YuhChat.", { field: 'people' });
      for (const id of chosen) if (!away.includes(id) && !(await busy(id))) free.push(id);
      if (free.length === 0) return fail(reply, 'conflict', chosen.length === 1 ? 'They are on another call.' : 'Everyone you chose is on another call.', { field: 'people' });
      const id = newId('room');
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO go_rooms (id, host_id, started_at, about) VALUES ($1, $2, $3, $4)', [id, m.id, t.toISOString(), aboutOf(req.body?.about)]);
        await tx.query(`INSERT INTO go_room_people (room_id, user_id, state, invited_at, joined_at, session) VALUES ($1, $2, 'in', $3, $3, $4)`, [id, m.id, t.toISOString(), m.session]);
        for (const p of free) await tx.query(`INSERT INTO go_room_people (room_id, user_id, state, invited_at) VALUES ($1, $2, 'ringing', $3)`, [id, p, t.toISOString()]);
      });
      return reply.send({ ok: true, room: await roomView(ctx, (await getRoom(ctx.db, id))!, m), busy: chosen.filter((c) => !free.includes(c) && !away.includes(c)), away });
    });

    app.get<{ Params: { id: string } }>('/v1/go/rooms/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      return reply.send({ ok: true, room: await roomView(ctx, r.room, m) });
    });

    // The person rung answers or declines, on their own; nobody is told who declined.
    for (const action of ['join', 'decline'] as const) {
      app.post<{ Params: { id: string } }>(`/v1/go/rooms/:id/${action}`, async (req, reply) => {
        const m = await who(req, reply);
        if (!m) return reply;
        const r = await myRoom(req.params.id, m.id, reply);
        if (!r) return reply;
        if (r.room.ended_at) return fail(reply, 'conflict', 'This call has ended.');
        if (r.seat.state !== 'ringing') return fail(reply, 'conflict', r.seat.state === 'in' ? 'You are already in this call.' : 'This call is no longer ringing for you.');
        const t = ctx.now().toISOString();
        if (action === 'decline') {
          await ctx.db.query(`UPDATE go_room_people SET state = 'declined', left_at = $3 WHERE room_id = $1 AND user_id = $2`, [r.room.id, m.id, t]);
          await settle(ctx, r.room);
          return reply.send({ ok: true });
        }
        const other = await inRoom(ctx.db, m.id, ctx.now());
        if ((await currentCall(ctx.db, m.id, ctx.now())) || (other && other.roomId !== r.room.id)) return fail(reply, 'conflict', 'You are already on a call.');
        // Once, on the device that was quickest.
        const joined = await ctx.db.query(`UPDATE go_room_people SET state = 'in', joined_at = $3, session = $4 WHERE room_id = $1 AND user_id = $2 AND state = 'ringing' RETURNING user_id`, [r.room.id, m.id, t, m.session]);
        if (!joined.length) return fail(reply, 'conflict', 'You are already in this call.');
        await ctx.db.query('DELETE FROM now_queue WHERE user_id = $1', [m.id]);
        return reply.send({ ok: true, room: await roomView(ctx, (await getRoom(ctx.db, r.room.id))!, m) });
      });
    }

    // A short pass to the group server: only for someone in the room right now, so a person taken out can't come back.
    app.get<{ Params: { id: string } }>('/v1/go/rooms/:id/pass', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.ended_at || r.seat.state !== 'in') return fail(reply, 'forbidden', 'You are not in this call.');
      if (movedAway(r.seat, m.session)) return fail(reply, 'conflict', 'This call goes on on your other device.');
      const s = await roomServer(ctx);
      if (!s) return fail(reply, 'unavailable', 'Group calls are not open yet. Try again soon.');
      const name = (await people(ctx.db, [m.id], ctx.now())).get(m.id)?.displayName ?? undefined;
      const pass = roomPass({ key: s.key, secret: s.secret, identity: m.id, name, room: r.room.id, grants: { roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true }, now: ctx.now(), minutes: G.server.tokenMinutes });
      return reply.send({ ok: true, url: s.url, ...pass });
    });

    // Go on on another device of the same person: offered from the one that holds the call, taken on another that is
    // signed in and not shared (registers/calls.v1.json incoming.move). The others see you stay in the room.
    app.post<{ Params: { id: string }; Body: { on?: unknown; camera?: unknown; mic?: unknown } }>('/v1/go/rooms/:id/move', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.ended_at || r.seat.state !== 'in') return fail(reply, 'conflict', 'This call has ended.');
      if (movedAway(r.seat, m.session)) return fail(reply, 'conflict', 'This call goes on on your other device.');
      if (req.body?.on !== false && (await isRecording(ctx.db, 'g-yuhgo', r.room.id))) return fail(reply, 'conflict', 'Stop recording first, then move the call.');
      const until = req.body?.on === false ? null : new Date(ctx.now().getTime() + CALLS.incoming.move.offerSeconds * 1000).toISOString();
      await ctx.db.query('UPDATE go_room_people SET move_until = $3, session = $4, move_as = $5 WHERE room_id = $1 AND user_id = $2', [r.room.id, m.id, until, m.session, moveAs(req.body)]);
      return reply.send({ ok: true, until });
    });
    app.post<{ Params: { id: string } }>('/v1/go/rooms/:id/take', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (await isShared(ctx.db, m.session)) return fail(reply, 'forbidden', "A call can't be moved to a shared device.");
      if (await isRecording(ctx.db, 'g-yuhgo', r.room.id)) return fail(reply, 'conflict', 'This call is being recorded on your other device.');
      const taken = await ctx.db.query<{ as: string | null }>(`UPDATE go_room_people SET session = $3, move_until = NULL WHERE room_id = $1 AND user_id = $2 AND state = 'in' AND move_until > $4 RETURNING move_as AS as`, [r.room.id, m.id, m.session, ctx.now().toISOString()]);
      if (!taken.length || r.room.ended_at) return fail(reply, 'conflict', 'This call is no longer waiting for another device.');
      // The other device's picture and sound stop at once, before this one connects.
      await tellRoomServer(ctx, 'RemoveParticipant', { room: r.room.id, identity: m.id });
      return reply.send({ ok: true, room: await roomView(ctx, (await getRoom(ctx.db, r.room.id))!, m), as: movedAs(taken[0]!.as) });
    });

    // Leave: only you go; the room carries on while 2 or more are in it.
    app.post<{ Params: { id: string } }>('/v1/go/rooms/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      // Pressed on the device the call has just left: the call on the other one goes on.
      if (!movedAway(r.seat, m.session)) await takeOut(ctx, r.room, m.id, 'left');
      return reply.send({ ok: true });
    });

    // End for everyone: the host only. With `soon` everyone sees it coming for undoSeconds, and `undo` takes it back.
    app.post<{ Params: { id: string }; Body: { soon?: unknown; undo?: unknown } | undefined }>('/v1/go/rooms/:id/end', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can end the call for everyone.');
      if (req.body?.soon === true || req.body?.undo === true) {
        if (r.room.ended_at) return fail(reply, 'conflict', 'This call has ended.');
        const at = req.body.undo === true ? null : new Date(ctx.now().getTime() + G.endForAll.undoSeconds * 1000).toISOString();
        // Pressed twice: the first countdown stands.
        await ctx.db.query('UPDATE go_rooms SET ending_at = CASE WHEN $2::timestamptz IS NULL THEN NULL ELSE coalesce(ending_at, $2) END WHERE id = $1 AND ended_at IS NULL', [r.room.id, at]);
        return reply.send({ ok: true, room: await roomView(ctx, (await getRoom(ctx.db, r.room.id))!, m) });
      }
      await closeRoom(ctx, r.room, m.id, 'end');
      return reply.send({ ok: true });
    });

    // Pass the host role to someone in the room; with leave, the old host then goes (YuhCheck's Pass Host & Leave).
    app.post<{ Params: { id: string }; Body: { to?: unknown; leave?: unknown } }>('/v1/go/rooms/:id/host', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      if (r.room.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can pass the host role.');
      const to = typeof req.body?.to === 'string' ? req.body.to : '';
      const there = (await seats(ctx.db, r.room.id)).find((s) => s.user_id === to && s.state === 'in');
      if (!there || to === m.id) return fail(reply, 'invalid', 'Choose someone who is in the call.', { field: 'to' });
      await ctx.db.query('UPDATE go_rooms SET host_id = $2 WHERE id = $1', [r.room.id, to]);
      let room = (await getRoom(ctx.db, r.room.id))!;
      if (req.body?.leave === true) room = await takeOut(ctx, room, m.id, 'left');
      return reply.send({ ok: true, room: req.body?.leave === true ? null : await roomView(ctx, room, m) });
    });

    // Wrap Up in 5 Minutes: the host's choice at 60 minutes and every 30 after; everyone sees the countdown.
    app.post<{ Params: { id: string } }>('/v1/go/rooms/:id/wrap', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      if (r.room.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can start wrapping up.');
      await ctx.db.query('UPDATE go_rooms SET wrap_at = $2 WHERE id = $1', [r.room.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, room: await roomView(ctx, (await getRoom(ctx.db, r.room.id))!, m) });
    });

    // A short break: your camera and microphone pause on your phone; everyone sees "on a break".
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/go/rooms/:id/break', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.room.ended_at || r.seat.state !== 'in') return fail(reply, 'conflict', 'This call has ended.');
      await ctx.db.query('UPDATE go_room_people SET on_break = $3 WHERE room_id = $1 AND user_id = $2', [r.room.id, m.id, req.body?.on === true]);
      return reply.send({ ok: true, youBreak: req.body?.on === true });
    });

    /** The person reported or blocked: someone in this room now or earlier, never yourself. */
    async function targetIn(roomId: string, userId: string, body: { target?: unknown }, reply: FastifyReply): Promise<string | null> {
      const target = typeof body?.target === 'string' ? body.target : '';
      const seat = (await seats(ctx.db, roomId)).find((s) => s.user_id === target && s.joined_at);
      if (!seat || target === userId) {
        fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
        return null;
      }
      return target;
    }

    // Report someone in the room: you leave the room at once, can block them too, and the picture evidence is kept.
    app.post<{ Params: { id: string }; Body: { target?: unknown; reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown } }>('/v1/go/rooms/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      const target = await targetIn(r.room.id, m.id, req.body ?? {}, reply);
      if (!target) return reply;
      const t = ctx.now();
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const frames = Array.isArray(req.body?.frames) ? req.body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : [];
      const reportId = newId('report');
      const keys: string[] = [];
      for (const f of frames) {
        if (typeof f !== 'string') continue;
        const bytes = Uint8Array.from(Buffer.from(f.replace(/^data:image\/(jpeg|webp);base64,/, ''), 'base64'));
        const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const webp = bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP';
        if (!(jpeg || webp) || bytes.length > 60_000) continue;
        const key = `safety/now/${reportId}/${keys.length}`;
        await ctx.files.put(key, bytes, jpeg ? 'image/jpeg' : 'image/webp');
        keys.push(key);
      }
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'call', $4, $5, $6, $7, $8)`,
          [reportId, m.id, target, r.room.id, reason.id, note || null, reason.queue, t.toISOString()],
        );
        if (keys.length) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [reportId, r.room.id, keys, t.toISOString(), new Date(t.getTime() + 90 * DAY).toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, t.toISOString()]);
          await clearBetween(tx, m.id, target);
        }
      });
      await takeOut(ctx, r.room, m.id, 'removed');
      return reply.send({ ok: true, reportId, evidence: keys.length });
    });

    // Block someone in the room: you leave it at once and are never in a call together again.
    app.post<{ Params: { id: string }; Body: { target?: unknown } }>('/v1/go/rooms/:id/block', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await myRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      const target = await targetIn(r.room.id, m.id, req.body ?? {}, reply);
      if (!target) return reply;
      await ctx.db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, ctx.now().toISOString()]);
      await clearBetween(ctx.db, m.id, target);
      await takeOut(ctx, r.room, m.id, 'removed');
      return reply.send({ ok: true });
    });
  };
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { reportReason, safety } from '@yuhshi/registers';
import { canOpen, endsBy, events as E } from '@yuhshi/registers/events';
import { now as NOW } from '@yuhshi/registers/now';
import { fail, type AppContext } from './server';
import { clearBetween } from './modules/notifications';
import { people } from './modules/posts';
import { roomPass, roomServer, tellRoomServer } from './modules/rooms';

/**
 * The one room behind everything live at a planned time that isn't a YuhEvent: a YuhExplore session, a YuhShi Course's
 * live class (build session M4) and a lesson with a tutor (M5). The app draws all of them with the YuhEvent's stage. The host opens it from 15 minutes
 * before; the others watch and listen, raise a hand, and are seen and heard only after the host asks and they say yes.
 * Report and Block are always one tap away. Each keeps its own tables with the same columns.
 */
const DAY = 86_400_000;
const PEOPLE_COLUMNS = 'user_id, joined_at, left_at, on_stage, invited_at, hand_at, removed_at';
export type Visit = { user_id: string; booked_at?: string | Date | null; joined_at: string | Date | null; left_at: string | Date | null; on_stage: boolean; invited_at: string | Date | null; hand_at: string | Date | null; removed_at: string | Date | null };
export type Meeting = { id: string; hostId: string; title: string; minutes: number; starts_at: string | Date; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null };
type Here = Meeting & { userId: string; ageChecked: boolean };

/** When it is over at the latest, whether or not anyone closed it. */
export const overAt = (m: Pick<Meeting, 'starts_at' | 'minutes'>) => endsBy({ startsAt: new Date(m.starts_at), minutes: m.minutes });
export const isOver = (m: Pick<Meeting, 'starts_at' | 'minutes' | 'ended_at'>, now: Date) => Boolean(m.ended_at) || now > overAt(m);
export const isOn = (m: Omit<Meeting, 'id' | 'hostId' | 'title'>, now: Date) => Boolean(m.started_at && !m.cancelled_at && !isOver(m, now));

export type StageRoom = {
  /** The address, such as `/v1/explore/sessions`. */
  base: string;
  /** Said when the room server isn't there: "{name} rooms are not open yet". */
  name: string;
  sessions: 'explore_sessions' | 'learn_classes' | 'tutor_lessons';
  people: 'explore_people' | 'learn_class_people' | 'tutor_lesson_people';
  key: 'session_id' | 'class_id' | 'lesson_id';
  reportKind: string;
  roomOf: (id: string) => string;
  /** The person and the meeting they may see, or null after the problem was sent. `hosting`: only its host. */
  at: (req: FastifyRequest, reply: FastifyReply, hosting?: boolean) => Promise<Here | null>;
  age: string;
  /** Why this guest may not come in, or null. */
  mayEnter: (r: Here, me: Visit | null) => Promise<string | null>;
  /** A lesson for two: both are on stage from the start, and the app says so before anyone comes in. */
  both?: boolean;
  /** Who can be reported or blocked from it although they never came into the room. */
  known?: (id: string) => Promise<string[]>;
  /** The most in the room at once; none for a group that is already limited. */
  most?: number;
  /** Once, when the host opens it. */
  opened: (r: Here) => Promise<void>;
};

export function stageRoom(app: FastifyInstance, ctx: AppContext, o: StageRoom) {
  const db: Db = ctx.db;
  const visitOf = async (id: string, userId: string) => (await db.query<Visit>(`SELECT * FROM ${o.people} WHERE ${o.key} = $1 AND user_id = $2`, [id, userId]))[0] ?? null;
  const inRoom = 'joined_at IS NOT NULL AND left_at IS NULL AND removed_at IS NULL';

  async function view(r: Here) {
    // The room as it is now: it may have been opened or closed since this request began.
    const m = { ...r, ...(await db.query<Pick<Meeting, 'started_at' | 'ended_at' | 'cancelled_at'>>(`SELECT started_at, ended_at, cancelled_at FROM ${o.sessions} WHERE id = $1`, [r.id]))[0] };
    const rows = await db.query<Visit>(`SELECT ${PEOPLE_COLUMNS} FROM ${o.people} WHERE ${o.key} = $1 AND ${inRoom}`, [r.id]);
    const own = r.hostId === r.userId;
    const stage = rows.filter((p) => p.on_stage || p.user_id === r.hostId);
    const hands = own ? rows.filter((p) => p.hand_at && !p.on_stage && p.user_id !== r.hostId).sort((a, b) => new Date(a.hand_at!).getTime() - new Date(b.hand_at!).getTime()) : [];
    const found = await people(db, [...new Set([...stage, ...hands].map((p) => p.user_id))], ctx.now());
    const say = (p: Visit) => {
      const who = found.get(p.user_id);
      return { userId: p.user_id, username: who?.username ?? null, displayName: who?.displayName ?? null, country: who?.country ?? null, isHost: p.user_id === r.hostId, isYou: p.user_id === r.userId };
    };
    const me = rows.find((p) => p.user_id === r.userId);
    return {
      eventId: r.id,
      title: r.title,
      live: isOn(m, ctx.now()),
      youAreHost: own,
      youInRoom: Boolean(me),
      youOnStage: Boolean(me && (me.on_stage || own)),
      yourHand: Boolean(me?.hand_at),
      youInvited: Boolean(me?.invited_at && !me.on_stage),
      stage: stage.sort((a, b) => Number(b.user_id === r.hostId) - Number(a.user_id === r.hostId)).map(say),
      hands: hands.map(say),
      inRoom: own ? rows.length : null,
    };
  }
  const room = async (reply: FastifyReply, r: Here) => reply.send({ ok: true, room: await view(r) });
  const speak = (id: string, identity: string, yes: boolean) => tellRoomServer(ctx, 'UpdateParticipant', { room: o.roomOf(id), identity, permission: { canPublish: yes, canSubscribe: true, canPublishData: yes } });

  async function enter(r: Here, reply: FastifyReply) {
    await db.query(
      `INSERT INTO ${o.people} (${o.key}, user_id, joined_at, on_stage) VALUES ($1, $2, $3, $4) ON CONFLICT (${o.key}, user_id) DO UPDATE SET joined_at = $3, left_at = NULL${o.both ? ', on_stage = $4' : ''}`,
      [r.id, r.userId, ctx.now().toISOString(), Boolean(o.both) || r.hostId === r.userId],
    );
    return room(reply, r);
  }
  app.post(`${o.base}/:id/start`, async (req, reply) => {
    const r = await o.at(req, reply, true);
    if (!r) return reply;
    if (r.cancelled_at || isOver(r, ctx.now())) return fail(reply, 'conflict', 'This time has finished or been cancelled.');
    if (!r.started_at) {
      if (!canOpen({ startsAt: new Date(r.starts_at), minutes: r.minutes, now: ctx.now() })) return fail(reply, 'conflict', `You can open the room from ${E.hostOpensMinutesBefore} minutes before the start.`);
      const first = await db.query(`UPDATE ${o.sessions} SET started_at = $2 WHERE id = $1 AND started_at IS NULL RETURNING id`, [r.id, ctx.now().toISOString()]);
      if (first.length) await o.opened(r);
    }
    return enter(r, reply);
  });
  app.post(`${o.base}/:id/enter`, async (req, reply) => {
    const r = await o.at(req, reply);
    if (!r) return reply;
    if (!r.ageChecked) return fail(reply, 'ageCheckNeeded', o.age);
    if (!isOn(r, ctx.now())) return fail(reply, 'conflict', r.started_at ? 'This time has finished.' : "The host hasn't opened the room yet.");
    const me = await visitOf(r.id, r.userId);
    if (me?.removed_at) return fail(reply, 'forbidden', 'The host took you out of this one.');
    if (r.hostId !== r.userId) {
      const no = await o.mayEnter(r, me);
      if (no) return fail(reply, 'forbidden', no);
      const already = Boolean(me?.joined_at && !me.left_at);
      if (o.most && !already && Number((await db.query<{ n: number | string }>(`SELECT count(*) AS n FROM ${o.people} WHERE ${o.key} = $1 AND ${inRoom}`, [r.id]))[0]?.n ?? 0) >= o.most) return fail(reply, 'conflict', 'The room is full right now. Try again in a little while.');
    }
    return enter(r, reply);
  });
  async function inside(req: FastifyRequest, reply: FastifyReply, hosting = false): Promise<(Here & { me: Visit }) | null> {
    const r = await o.at(req, reply, hosting);
    if (!r) return null;
    const me = await visitOf(r.id, r.userId);
    if (!me?.joined_at || me.left_at || me.removed_at || !isOn(r, ctx.now())) return (fail(reply, 'conflict', 'You are not in this room right now.'), null);
    return { ...r, me };
  }

  app.get(`${o.base}/:id/room`, async (req, reply) => {
    const r = await o.at(req, reply);
    return r ? room(reply, r) : reply;
  });
  // A short pass to the room server: people on stage may send picture and sound, everyone else only receives.
  app.get(`${o.base}/:id/pass`, async (req, reply) => {
    const r = await inside(req, reply);
    if (!r) return reply;
    const server = await roomServer(ctx);
    if (!server) return fail(reply, 'unavailable', `${o.name} rooms are not open yet. Try again soon.`);
    const name = (await people(db, [r.userId], ctx.now())).get(r.userId)?.displayName ?? undefined;
    const speaks = r.me.on_stage || r.hostId === r.userId;
    const pass = roomPass({ key: server.key, secret: server.secret, identity: r.userId, name, room: o.roomOf(r.id), grants: { roomJoin: true, canPublish: speaks, canSubscribe: true, canPublishData: speaks }, now: ctx.now(), minutes: NOW.calls.relayCredentialMinutes });
    return reply.send({ ok: true, url: server.url, speaks, ...pass });
  });
  app.post<{ Params: { id: string }; Body: { up?: unknown } }>(`${o.base}/:id/hand`, async (req, reply) => {
    const r = await inside(req, reply);
    if (!r) return reply;
    if (r.me.on_stage) return fail(reply, 'conflict', 'You are already on stage.');
    await db.query(`UPDATE ${o.people} SET hand_at = $3 WHERE ${o.key} = $1 AND user_id = $2`, [r.id, r.userId, req.body?.up === false ? null : ctx.now().toISOString()]);
    return room(reply, r);
  });
  /** Nobody more fits on the stage: the host counts as one of them. */
  const stageFull = async (r: Here) => Number((await db.query<{ n: number | string }>(`SELECT count(*) AS n FROM ${o.people} WHERE ${o.key} = $1 AND ${inRoom} AND on_stage AND user_id <> $2`, [r.id, r.hostId]))[0]?.n ?? 0) >= E.stageMax - 1;
  app.post<{ Params: { id: string }; Body: { userId?: unknown; action?: unknown } }>(`${o.base}/:id/stage`, async (req, reply) => {
    const r = await inside(req, reply, true);
    if (!r) return reply;
    const target = String(req.body?.userId ?? '');
    const them = target && target !== r.userId ? await visitOf(r.id, target) : null;
    if (!them?.joined_at || them.left_at || them.removed_at) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
    if (req.body?.action === 'remove') {
      await db.query(`UPDATE ${o.people} SET on_stage = false, invited_at = NULL, hand_at = NULL WHERE ${o.key} = $1 AND user_id = $2`, [r.id, target]);
      await speak(r.id, target, false);
    } else {
      if (!them.on_stage && (await stageFull(r))) return fail(reply, 'conflict', 'The stage is full. Ask someone to step down first.');
      await db.query(`UPDATE ${o.people} SET invited_at = $3 WHERE ${o.key} = $1 AND user_id = $2`, [r.id, target, ctx.now().toISOString()]);
    }
    return room(reply, r);
  });
  // Nobody is seen or heard before saying yes.
  app.post<{ Params: { id: string }; Body: { yes?: unknown } }>(`${o.base}/:id/stage/answer`, async (req, reply) => {
    const r = await inside(req, reply);
    if (!r) return reply;
    if (!r.me.invited_at) return fail(reply, 'conflict', 'Nobody has invited you on stage.');
    const yes = req.body?.yes === true;
    if (yes && !r.me.on_stage && (await stageFull(r))) return fail(reply, 'conflict', 'The stage is full right now.');
    await db.query(`UPDATE ${o.people} SET on_stage = $3, invited_at = NULL, hand_at = NULL WHERE ${o.key} = $1 AND user_id = $2`, [r.id, r.userId, yes]);
    if (yes) await speak(r.id, r.userId, true);
    return room(reply, r);
  });
  app.post<{ Params: { id: string }; Body: { userId?: unknown } }>(`${o.base}/:id/remove`, async (req, reply) => {
    const r = await inside(req, reply, true);
    if (!r) return reply;
    const target = String(req.body?.userId ?? '');
    if (!target || target === r.userId || !(await visitOf(r.id, target))) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
    await db.query(`UPDATE ${o.people} SET removed_at = $3, on_stage = false, invited_at = NULL, hand_at = NULL, left_at = coalesce(left_at, $3) WHERE ${o.key} = $1 AND user_id = $2`, [r.id, target, ctx.now().toISOString()]);
    await tellRoomServer(ctx, 'RemoveParticipant', { room: o.roomOf(r.id), identity: target });
    return room(reply, r);
  });
  async function leave(id: string, hostId: string, userId: string) {
    await db.query(`UPDATE ${o.people} SET left_at = $3, on_stage = $4, invited_at = NULL, hand_at = NULL WHERE ${o.key} = $1 AND user_id = $2`, [id, userId, ctx.now().toISOString(), hostId === userId]);
    await tellRoomServer(ctx, 'RemoveParticipant', { room: o.roomOf(id), identity: userId });
  }
  app.post(`${o.base}/:id/leave`, async (req, reply) => {
    const r = await o.at(req, reply);
    if (!r) return reply;
    await leave(r.id, r.hostId, r.userId);
    return reply.send({ ok: true });
  });
  app.post(`${o.base}/:id/end`, async (req, reply) => {
    const r = await o.at(req, reply, true);
    if (!r) return reply;
    if (!r.started_at) return fail(reply, 'conflict', 'This has not started. Cancel the time instead.');
    const now = ctx.now().toISOString();
    await db.query(`UPDATE ${o.sessions} SET ended_at = coalesce(ended_at, $2) WHERE id = $1`, [r.id, now]);
    await db.query(`UPDATE ${o.people} SET left_at = coalesce(left_at, $2), invited_at = NULL, hand_at = NULL WHERE ${o.key} = $1 AND joined_at IS NOT NULL`, [r.id, now]);
    await tellRoomServer(ctx, 'DeleteRoom', { room: o.roomOf(r.id) });
    return reply.send({ ok: true });
  });
  /** Report the host or someone on stage; in the room, you leave it at once. `id` null: from the page, about `about`. */
  async function report(r: { userId: string; hostId: string; id: string | null; about: string }, body: Record<string, unknown> | undefined, reply: FastifyReply) {
    const target = typeof body?.target === 'string' && body.target ? body.target : r.hostId;
    const onStage = target === r.hostId || Boolean(r.id && ((await visitOf(r.id, target))?.on_stage || (await o.known?.(r.id))?.includes(target)));
    if (target === r.userId || !onStage) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
    const reason = reportReason(String(body?.reason ?? ''));
    if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
    const now = ctx.now();
    const id = newId('report');
    const keys: string[] = [];
    for (const f of Array.isArray(body?.frames) && r.id ? body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : []) {
      if (typeof f !== 'string') continue;
      const bytes = Uint8Array.from(Buffer.from(f.replace(/^data:image\/(jpeg|webp);base64,/, ''), 'base64'));
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      const webp = bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP';
      if (!(jpeg || webp) || bytes.length > 60_000) continue;
      const key = `safety/now/${id}/${keys.length}`;
      await ctx.files.put(key, bytes, jpeg ? 'image/jpeg' : 'image/webp');
      keys.push(key);
    }
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, safety.noteMaxChars) : null;
    await db.transaction(async (tx) => {
      await tx.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, r.userId, target, o.reportKind, r.about, reason.id, note || null, reason.queue, now.toISOString()]);
      if (keys.length && r.id) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [id, r.id, keys, now.toISOString(), new Date(now.getTime() + 90 * DAY).toISOString()]);
      if (body?.alsoBlock === true) {
        await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [r.userId, target, now.toISOString()]);
        await clearBetween(tx, r.userId, target);
      }
    });
    const me = r.id ? await visitOf(r.id, r.userId) : null;
    if (r.id && me?.joined_at && !me.left_at) await leave(r.id, r.hostId, r.userId);
    return reply.send({ ok: true, reportId: id, evidence: keys.length });
  }
  app.post<{ Params: { id: string }; Body: Record<string, unknown> }>(`${o.base}/:id/report`, { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    const r = await o.at(req, reply);
    return r ? report({ userId: r.userId, hostId: r.hostId, id: r.id, about: r.id }, req.body, reply) : reply;
  });
  app.post<{ Params: { id: string }; Body: { target?: unknown } }>(`${o.base}/:id/block`, async (req, reply) => {
    const r = await o.at(req, reply);
    if (!r) return reply;
    const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : r.hostId;
    const known = target === r.hostId || Boolean(await visitOf(r.id, target)) || Boolean((await o.known?.(r.id))?.includes(target));
    if (target === r.userId || !known) return fail(reply, 'invalid', 'Choose who you want to block.', { field: 'target' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [r.userId, target, ctx.now().toISOString()]);
    await clearBetween(db, r.userId, target);
    await leave(r.id, r.hostId, r.userId);
    return reply.send({ ok: true });
  });
  return { report };
}

/**
 * Every live time someone hosts that is still ahead or on: YuhExplore sessions, live classes and lessons they give as a tutor. Nobody can host two at
 * once, whichever they are.
 */
export async function hostedTimes(db: Db, hostId: string, since: Date): Promise<{ id: string; of: string; startsAt: Date; minutes: number }[]> {
  const rows = await db.query<{ id: string; of: string; starts_at: string | Date; minutes: number }>(
    `SELECT s.id, s.experience_id AS of, s.starts_at, x.minutes FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE x.host_id = $1 AND s.cancelled_at IS NULL AND s.ended_at IS NULL AND s.starts_at > $2
     UNION ALL SELECT k.id, k.course_id, k.starts_at, k.minutes FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id WHERE c.teacher_id = $1 AND k.cancelled_at IS NULL AND k.ended_at IS NULL AND k.starts_at > $2
     UNION ALL SELECT id, offer_id, starts_at, minutes FROM tutor_lessons WHERE tutor_id = $1 AND booked_at IS NOT NULL AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2`,
    [hostId, since.toISOString()],
  );
  return rows.map((r) => ({ id: r.id, of: r.of, startsAt: new Date(r.starts_at), minutes: r.minutes }));
}

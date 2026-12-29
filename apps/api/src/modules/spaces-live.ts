import { coversOf, markWords, wordsRefused } from '../public-words';
import { said } from './spaces';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { signChoices } from './chat-signs';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { reportReason, safety } from '@yuhshi/registers';
import { now as NOW } from '@yuhshi/registers/now';
import { can, spaces as S, type SpaceRole } from '@yuhshi/registers/spaces';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { clearBetween } from './notifications';
import { offPlatformWords, people } from './posts';
import { roomPass, roomServer, tellRoomServer } from './rooms';
import { blockedWith, cleanText, getSpace, roleIn, type Space, SPACE_NO_CONTACT } from './spaces';

/**
 * YuhSpace part 2 (owner 2026-12-16: "Channels (Recommended)", "Drop-in live rooms (Recommended)", "Hosts and above
 * (Recommended)"; registers/spaces.v1.json `chat` and `rooms`).
 *
 * Chat: every space has General; moderators add up to 10 topic channels. Members write as they post (contributors and
 * above in read-only spaces); guests read. Newest at the bottom, fetched after a cursor; your own messages can be
 * deleted, moderators hide. Blocked people never see each other's messages. No counts; your own
 * newest message says who has read it (message signs, 2026-12-23), only among people who share Read.
 *
 * Rooms: drop-in rooms on YuhShi's own group server. Hosts and above open one; members come and go. Whoever opened it
 * and the space's moderators run it and are on stage when they come in; up to 10 on stage; everyone else only watches
 * and listens, raises a hand and goes on stage after an invitation and their own yes. Never recorded, never public.
 * The room view and calls match the event room's, so the app uses one stage for both.
 */
const C = S.chat;
const R = S.rooms;
const DAY = 86_400_000;
const roomOf = (id: string) => `space-room-${id}`;
type Member = { id: string; age_checked_at: string | Date | null };
type Channel = { id: string; space_id: string; name: string; general: boolean; created_at: string | Date };
type Msg = { id: string; author_id: string; body: string; created_at: string | Date; hidden_at: string | Date | null };
type Room = { id: string; space_id: string; title: string; opened_by: string; opened_at: string | Date; closed_at: string | Date | null };
type RoomPerson = { user_id: string; joined_at: string | Date; seen_at: string | Date; left_at: string | Date | null; on_stage: boolean; hand_at: string | Date | null; invited_at: string | Date | null; removed_at: string | Date | null };
const PERSON = 'user_id, joined_at, seen_at, left_at, on_stage, hand_at, invited_at, removed_at';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

/** Makes sure a space has its General channel (spaces made before chat existed get theirs on first look). */
async function general(db: Db, sp: Space, now: Date): Promise<void> {
  await db.query(`INSERT INTO yuh_space_channels (id, space_id, name, general, created_by, created_at) VALUES ($1, $2, $3, true, $4, $5) ON CONFLICT DO NOTHING`, [newId('channel'), sp.id, C.general, sp.founder_id, now.toISOString()]);
}

/** Closes rooms nobody has been in for a while (an app closed without Leave). */
export async function sweepQuietRooms(ctx: AppContext): Promise<number> {
  const t = ctx.now();
  const since = new Date(t.getTime() - R.quietMinutes * 60_000).toISOString();
  const quiet = await ctx.db.query<{ id: string }>(
    `SELECT r.id FROM yuh_space_rooms r WHERE r.closed_at IS NULL AND r.opened_at < $1
       AND NOT EXISTS (SELECT 1 FROM yuh_space_room_people p WHERE p.room_id = r.id AND p.left_at IS NULL AND p.removed_at IS NULL AND p.seen_at >= $1)`,
    [since],
  );
  for (const q of quiet) await closeRoom(ctx, q.id);
  return quiet.length;
}
async function closeRoom(ctx: AppContext, id: string) {
  const t = ctx.now().toISOString();
  await ctx.db.query('UPDATE yuh_space_rooms SET closed_at = coalesce(closed_at, $2) WHERE id = $1', [id, t]);
  await ctx.db.query('UPDATE yuh_space_room_people SET left_at = coalesce(left_at, $2), invited_at = NULL, hand_at = NULL WHERE room_id = $1', [id, t]);
  await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(id) });
}

export function spacesLiveModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    /** A member of the space (any role), with the space. */
    async function member(id: string, userId: string, reply: FastifyReply): Promise<{ sp: Space; role: SpaceRole } | null> {
      const sp = await getSpace(ctx.db, id);
      const role = sp ? await roleIn(ctx.db, sp.id, userId) : null;
      if (!sp || !role) {
        if (sp && S.access[sp.access].listed) fail(reply, 'forbidden', 'Join the space first.');
        else fail(reply, 'notFound', 'This space is not available.');
        return null;
      }
      return { sp, role };
    }
    async function channelIn(spaceId: string, cid: string): Promise<Channel | null> {
      return (await ctx.db.query<Channel>('SELECT id, space_id, name, general, created_at FROM yuh_space_channels WHERE id = $1 AND space_id = $2 AND deleted_at IS NULL', [cid, spaceId]))[0] ?? null;
    }

    // ── Chat ──────────────────────────────────────────────────────────────────────────────────────────────────────
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/channels', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      await general(ctx.db, r.sp, ctx.now());
      const rows = await ctx.db.query<Channel>('SELECT id, space_id, name, general, created_at FROM yuh_space_channels WHERE space_id = $1 AND deleted_at IS NULL ORDER BY general DESC, created_at, id', [r.sp.id]);
      return reply.send({ ok: true, channels: rows.map((c) => ({ id: c.id, name: c.name, general: c.general })), canWrite: can(r.role, 'chat', r.sp.access), canManage: can(r.role, 'channels', r.sp.access) });
    });

    const channelName = (v: unknown, reply: FastifyReply) => {
      const name = cleanText(v, C.channelNameMax).replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > C.channelNameMax) return (fail(reply, 'invalid', `Give the channel a name of 2 to ${C.channelNameMax} characters.`, { field: 'name' }), null);
      return name;
    };
    app.post<{ Params: { id: string }; Body: { name?: unknown } }>('/v1/spaces/:id/channels', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!can(r.role, 'channels', r.sp.access)) return fail(reply, 'forbidden', 'Moderators and above add channels.');
      const name = channelName(req.body?.name, reply);
      if (!name) return reply;
      await general(ctx.db, r.sp, ctx.now());
      const topics = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_space_channels WHERE space_id = $1 AND NOT general AND deleted_at IS NULL', [r.sp.id]))[0]?.n ?? 0);
      if (topics >= C.channelsMax) return fail(reply, 'rateLimited', `A space can have General and up to ${C.channelsMax} more channels.`);
      if ((await ctx.db.query('SELECT 1 FROM yuh_space_channels WHERE space_id = $1 AND deleted_at IS NULL AND lower(name) = lower($2)', [r.sp.id, name])).length) return fail(reply, 'conflict', 'This space already has a channel with that name.', { field: 'name' });
      const id = newId('channel');
      await ctx.db.query('INSERT INTO yuh_space_channels (id, space_id, name, created_by, created_at) VALUES ($1, $2, $3, $4, $5)', [id, r.sp.id, name, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, channel: { id, name, general: false } });
    });
    app.put<{ Params: { id: string; cid: string }; Body: { name?: unknown } }>('/v1/spaces/:id/channels/:cid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!can(r.role, 'channels', r.sp.access)) return fail(reply, 'forbidden', 'Moderators and above rename channels.');
      const c = await channelIn(r.sp.id, req.params.cid);
      if (!c) return fail(reply, 'notFound', 'This channel is not available.');
      if (c.general) return fail(reply, 'conflict', 'General keeps its name.');
      const name = channelName(req.body?.name, reply);
      if (!name) return reply;
      await ctx.db.query('UPDATE yuh_space_channels SET name = $2 WHERE id = $1', [c.id, name]);
      return reply.send({ ok: true, channel: { id: c.id, name, general: false } });
    });
    app.delete<{ Params: { id: string; cid: string } }>('/v1/spaces/:id/channels/:cid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!can(r.role, 'channels', r.sp.access)) return fail(reply, 'forbidden', 'Moderators and above remove channels.');
      const c = await channelIn(r.sp.id, req.params.cid);
      if (!c) return fail(reply, 'notFound', 'This channel is not available.');
      if (c.general) return fail(reply, 'conflict', 'General stays.');
      await ctx.db.query('UPDATE yuh_space_channels SET deleted_at = $2 WHERE id = $1', [c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    /** Who has read your newest message here: one name and whether there are others, never how many. Null when unread. */
    async function readBy(channelId: string, me: string, blocked: ReadonlySet<string>): Promise<{ message: string; name: string | null; others: boolean } | null> {
      const mine = (await ctx.db.query<{ id: string; created_at: string | Date }>('SELECT id, created_at FROM yuh_space_messages WHERE channel_id = $1 AND author_id = $2 AND deleted_at IS NULL AND hidden_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1', [channelId, me]))[0];
      if (!mine || !(await signChoices(ctx.db, [me])).get(me)!.read) return null;
      const seen = (await ctx.db.query<{ user_id: string }>('SELECT user_id FROM yuh_space_channel_seen WHERE channel_id = $1 AND user_id <> $2 AND seen_at >= $3 ORDER BY seen_at LIMIT 50', [channelId, me, iso(mine.created_at)])).map((r) => r.user_id).filter((id) => !blocked.has(id));
      if (!seen.length) return null;
      const share = await signChoices(ctx.db, seen);
      const who = seen.filter((id) => share.get(id)!.read);
      if (!who.length) return null;
      const p = (await people(ctx.db, [who[0]!], ctx.now())).get(who[0]!);
      return { message: mine.id, name: p?.displayName ?? (p?.username ? `@${p.username}` : null), others: who.length > 1 };
    }

    // Messages: the newest page, or everything after a message you have (the app asks every few seconds).
    app.get<{ Params: { id: string; cid: string }; Querystring: { after?: string } }>('/v1/spaces/:id/channels/:cid/messages', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      const c = await channelIn(r.sp.id, req.params.cid);
      if (!c) return fail(reply, 'notFound', 'This channel is not available.');
      const mod = can(r.role, 'moderate', r.sp.access);
      const after = typeof req.query.after === 'string' && req.query.after ? (await ctx.db.query<{ created_at: string | Date; id: string }>('SELECT created_at, id FROM yuh_space_messages WHERE id = $1 AND channel_id = $2', [req.query.after, c.id]))[0] : undefined;
      const rows = after
        ? await ctx.db.query<Msg>(`SELECT id, author_id, body, created_at, hidden_at FROM yuh_space_messages WHERE channel_id = $1 AND deleted_at IS NULL AND ($2 OR hidden_at IS NULL) AND (created_at, id) > ($3, $4) ORDER BY created_at, id LIMIT $5`, [c.id, mod, iso(after.created_at), after.id, C.page])
        : (await ctx.db.query<Msg>(`SELECT id, author_id, body, created_at, hidden_at FROM yuh_space_messages WHERE channel_id = $1 AND deleted_at IS NULL AND ($2 OR hidden_at IS NULL) ORDER BY created_at DESC, id DESC LIMIT $3`, [c.id, mod, C.page])).reverse();
      const blocked = await blockedWith(ctx.db, m.id);
      const list = rows.filter((x) => !blocked.has(x.author_id));
      const found = await people(ctx.db, [...new Set(list.map((x) => x.author_id))], ctx.now());
      const covers = await coversOf(ctx.db, 'space-message', list.map((x) => x.id));
      // Read by (registers/chat.v1.json signs): having the channel open is reading it. A phone asks only while looked at.
      if ((await signChoices(ctx.db, [m.id])).get(m.id)!.read) await ctx.db.query('INSERT INTO yuh_space_channel_seen (channel_id, user_id, seen_at) VALUES ($1, $2, $3) ON CONFLICT (channel_id, user_id) DO UPDATE SET seen_at = $3', [c.id, m.id, ctx.now().toISOString()]);
      return reply.send({
        ok: true,
        readBy: await readBy(c.id, m.id, blocked),
        channel: { id: c.id, name: c.name, general: c.general },
        // The cursor moves past blocked people's messages too, so they are never fetched again.
        last: rows.at(-1)?.id ?? null,
        messages: list.map((x) => {
          const p = found.get(x.author_id);
          return { id: x.id, author: { userId: x.author_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null }, ...said(covers, x.id, x.body, x.author_id === m.id), at: iso(x.created_at), hidden: Boolean(x.hidden_at), yours: x.author_id === m.id };
        }),
      });
    });
    app.post<{ Params: { id: string; cid: string }; Body: { body?: unknown } }>('/v1/spaces/:id/channels/:cid/messages', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!can(r.role, 'chat', r.sp.access)) return fail(reply, 'forbidden', 'In this space, contributors and above write in the chat.');
      const c = await channelIn(r.sp.id, req.params.cid);
      if (!c) return fail(reply, 'notFound', 'This channel is not available.');
      const body = cleanText(req.body?.body, C.messageMax);
      if (!body || body.length > C.messageMax) return fail(reply, 'invalid', `Write up to ${C.messageMax} characters.`, { field: 'body' });
      if (offPlatformWords(body)) return fail(reply, 'invalid', SPACE_NO_CONTACT, { field: 'body' });
      const unkind = await wordsRefused(ctx.db, m.id, body, ctx.now());
      if (unkind) return fail(reply, 'forbidden', unkind, { field: 'body' });
      const id = newId('chatMessage');
      await ctx.db.query('INSERT INTO yuh_space_messages (id, channel_id, space_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, c.id, r.sp.id, m.id, body, ctx.now().toISOString()]);
      await markWords(ctx.db, { kind: 'space-message', id, userId: m.id, words: body, now: ctx.now() });
      return reply.send({ ok: true, id });
    });
    app.post<{ Params: { id: string; mid: string } }>('/v1/spaces/:id/messages/:mid/delete', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      const done = await ctx.db.query('UPDATE yuh_space_messages SET deleted_at = $3 WHERE id = $1 AND space_id = $2 AND author_id = $4 AND deleted_at IS NULL RETURNING id', [req.params.mid, r.sp.id, ctx.now().toISOString(), m.id]);
      if (!done.length) return fail(reply, 'notFound', 'You can delete only your own messages.');
      return reply.send({ ok: true });
    });

    // ── Rooms ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const runs = (room: Room, role: SpaceRole, sp: Space, userId: string) => room.opened_by === userId || can(role, 'moderate', sp.access);
    async function roomIn(spaceId: string, rid: string): Promise<Room | null> {
      return (await ctx.db.query<Room>('SELECT id, space_id, title, opened_by, opened_at, closed_at FROM yuh_space_rooms WHERE id = $1 AND space_id = $2', [rid, spaceId]))[0] ?? null;
    }
    async function presentIn(roomId: string): Promise<RoomPerson[]> {
      return ctx.db.query<RoomPerson>(`SELECT ${PERSON} FROM yuh_space_room_people WHERE room_id = $1 AND left_at IS NULL AND removed_at IS NULL ORDER BY joined_at`, [roomId]);
    }
    async function personOf(roomId: string, userId: string): Promise<RoomPerson | null> {
      return (await ctx.db.query<RoomPerson>(`SELECT ${PERSON} FROM yuh_space_room_people WHERE room_id = $1 AND user_id = $2`, [roomId, userId]))[0] ?? null;
    }
    /** The room as the event room shows it: the stage for everyone; raised hands and how many are in for whoever runs it. */
    async function roomView(room: Room, sp: Space, role: SpaceRole, userId: string) {
      const rows = await presentIn(room.id);
      const blocked = await blockedWith(ctx.db, userId);
      const youRun = runs(room, role, sp, userId);
      const stage = rows.filter((r) => r.on_stage && !blocked.has(r.user_id));
      const hands = youRun ? rows.filter((r) => r.hand_at && !r.on_stage && !blocked.has(r.user_id)).sort((a, b) => new Date(a.hand_at!).getTime() - new Date(b.hand_at!).getTime()) : [];
      const found = await people(ctx.db, [...new Set([...stage, ...hands].map((r) => r.user_id))], ctx.now());
      const view = (r: RoomPerson) => {
        const p = found.get(r.user_id);
        return { userId: r.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null, isHost: r.user_id === room.opened_by, isYou: r.user_id === userId };
      };
      const me = rows.find((r) => r.user_id === userId);
      return {
        eventId: room.id,
        roomId: room.id,
        spaceId: sp.id,
        title: room.title,
        live: !room.closed_at,
        youAreHost: youRun,
        youInRoom: Boolean(me),
        youOnStage: Boolean(me?.on_stage),
        yourHand: Boolean(me?.hand_at),
        youInvited: Boolean(me?.invited_at && !me.on_stage),
        stage: stage.map(view),
        hands: hands.map(view),
        inRoom: youRun ? rows.length : null,
      };
    }

    app.get<{ Params: { id: string } }>('/v1/spaces/:id/rooms', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      const rows = await ctx.db.query<Room>('SELECT id, space_id, title, opened_by, opened_at, closed_at FROM yuh_space_rooms WHERE space_id = $1 AND closed_at IS NULL ORDER BY opened_at DESC', [r.sp.id]);
      const blocked = await blockedWith(ctx.db, m.id);
      const list = rows.filter((x) => !blocked.has(x.opened_by));
      const found = await people(ctx.db, list.map((x) => x.opened_by), ctx.now());
      return reply.send({
        ok: true,
        canOpen: can(r.role, 'rooms', r.sp.access),
        rooms: list.map((x) => {
          const p = found.get(x.opened_by);
          return { id: x.id, title: x.title, openedAt: iso(x.opened_at), openedBy: { userId: x.opened_by, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null }, yours: x.opened_by === m.id };
        }),
      });
    });

    async function enter(room: Room, sp: Space, role: SpaceRole, m: Member, reply: FastifyReply) {
      const t = ctx.now().toISOString();
      const rows = await presentIn(room.id);
      // Whoever runs the room goes on stage when there is space; everyone else comes in listening.
      const speaks = runs(room, role, sp, m.id) && rows.filter((r) => r.on_stage && r.user_id !== m.id).length < R.stageMax;
      await ctx.db.query(
        `INSERT INTO yuh_space_room_people (room_id, user_id, joined_at, seen_at, on_stage) VALUES ($1, $2, $3, $3, $4)
         ON CONFLICT (room_id, user_id) DO UPDATE SET joined_at = $3, seen_at = $3, left_at = NULL, on_stage = $4, hand_at = NULL, invited_at = NULL`,
        [room.id, m.id, t, speaks],
      );
      return reply.send({ ok: true, room: await roomView(room, sp, role, m.id) });
    }

    // Open a room: hosts and above, a few at a time per space.
    app.post<{ Params: { id: string }; Body: { title?: unknown } }>('/v1/spaces/:id/rooms', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await member(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!can(r.role, 'rooms', r.sp.access)) return fail(reply, 'forbidden', 'Hosts and above open rooms.');
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhSpace is for adults.');
      const title = cleanText(req.body?.title, R.titleMax).replace(/\s+/g, ' ');
      if (title.length < 3 || title.length > R.titleMax) return fail(reply, 'invalid', `Give the room a name of 3 to ${R.titleMax} characters.`, { field: 'title' });
      const open = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_space_rooms WHERE space_id = $1 AND closed_at IS NULL', [r.sp.id]))[0]?.n ?? 0);
      if (open >= R.openPerSpace) return fail(reply, 'rateLimited', `A space can have ${R.openPerSpace} rooms open at once.`);
      const room: Room = { id: newId('spaceRoom'), space_id: r.sp.id, title, opened_by: m.id, opened_at: ctx.now().toISOString(), closed_at: null };
      await ctx.db.query('INSERT INTO yuh_space_rooms (id, space_id, title, opened_by, opened_at) VALUES ($1, $2, $3, $4, $5)', [room.id, room.space_id, room.title, room.opened_by, room.opened_at]);
      return enter(room, r.sp, r.role, m, reply);
    });

    /** The room for a member: open, not blocked from whoever opened it. */
    async function openRoom(id: string, rid: string, m: Member, reply: FastifyReply) {
      const r = await member(id, m.id, reply);
      if (!r) return null;
      const room = await roomIn(r.sp.id, rid);
      if (!room || (await blockedWith(ctx.db, m.id)).has(room.opened_by)) return (fail(reply, 'notFound', 'This room is not available.'), null);
      return { ...r, room };
    }
    async function inRoom(id: string, rid: string, m: Member, reply: FastifyReply) {
      const r = await openRoom(id, rid, m, reply);
      if (!r) return null;
      const me = await personOf(r.room.id, m.id);
      if (r.room.closed_at || !me || me.left_at || me.removed_at) return (fail(reply, 'conflict', 'You are not in this room right now.'), null);
      return { ...r, me };
    }

    app.post<{ Params: { id: string; rid: string } }>('/v1/spaces/:id/rooms/:rid/enter', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhSpace is for adults.');
      if (r.room.closed_at) return fail(reply, 'conflict', 'This room has closed.');
      if ((await personOf(r.room.id, m.id))?.removed_at) return fail(reply, 'forbidden', 'You were taken out of this room.');
      return enter(r.room, r.sp, r.role, m, reply);
    });

    // The room now; asking also says you are still here.
    app.get<{ Params: { id: string; rid: string } }>('/v1/spaces/:id/rooms/:rid/room', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      await ctx.db.query('UPDATE yuh_space_room_people SET seen_at = $3 WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL', [r.room.id, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, room: await roomView(r.room, r.sp, r.role, m.id) });
    });

    app.get<{ Params: { id: string; rid: string } }>('/v1/spaces/:id/rooms/:rid/pass', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      const s = await roomServer(ctx);
      if (!s) return fail(reply, 'unavailable', 'Rooms are not open yet. Try again soon.');
      const name = (await people(ctx.db, [m.id], ctx.now())).get(m.id)?.displayName ?? undefined;
      const speaks = r.me.on_stage;
      const pass = roomPass({ key: s.key, secret: s.secret, identity: m.id, name, room: roomOf(r.room.id), grants: { roomJoin: true, canPublish: speaks, canSubscribe: true, canPublishData: speaks }, now: ctx.now(), minutes: NOW.calls.relayCredentialMinutes });
      return reply.send({ ok: true, url: s.url, speaks, ...pass });
    });

    app.post<{ Params: { id: string; rid: string }; Body: { up?: unknown } }>('/v1/spaces/:id/rooms/:rid/hand', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (r.me.on_stage) return fail(reply, 'conflict', 'You are already on stage.');
      await ctx.db.query('UPDATE yuh_space_room_people SET hand_at = $3 WHERE room_id = $1 AND user_id = $2', [r.room.id, m.id, req.body?.up === false ? null : ctx.now().toISOString()]);
      return reply.send({ ok: true, room: await roomView(r.room, r.sp, r.role, m.id) });
    });

    const onStageCount = async (roomId: string) => Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_space_room_people WHERE room_id = $1 AND on_stage AND left_at IS NULL AND removed_at IS NULL', [roomId]))[0]?.n ?? 0);

    // Whoever runs the room invites someone on stage (they say yes first) or moves a speaker back.
    app.post<{ Params: { id: string; rid: string }; Body: { userId?: unknown; action?: unknown } }>('/v1/spaces/:id/rooms/:rid/stage', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (!runs(r.room, r.role, r.sp, m.id)) return fail(reply, 'forbidden', 'Only whoever opened the room and the moderators can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      const them = target && target !== m.id ? await personOf(r.room.id, target) : null;
      if (!them || them.left_at || them.removed_at) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      if (req.body?.action === 'remove') {
        if (target === r.room.opened_by) return fail(reply, 'forbidden', 'Whoever opened the room stays on stage.');
        await ctx.db.query('UPDATE yuh_space_room_people SET on_stage = false, invited_at = NULL, hand_at = NULL WHERE room_id = $1 AND user_id = $2', [r.room.id, target]);
        await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(r.room.id), identity: target, permission: { canPublish: false, canSubscribe: true, canPublishData: false } });
      } else {
        if ((await onStageCount(r.room.id)) >= R.stageMax) return fail(reply, 'conflict', `The stage has room for ${R.stageMax} people.`);
        await ctx.db.query('UPDATE yuh_space_room_people SET invited_at = $3 WHERE room_id = $1 AND user_id = $2', [r.room.id, target, ctx.now().toISOString()]);
      }
      return reply.send({ ok: true, room: await roomView(r.room, r.sp, r.role, m.id) });
    });

    app.post<{ Params: { id: string; rid: string }; Body: { yes?: unknown } }>('/v1/spaces/:id/rooms/:rid/stage/answer', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (!r.me.invited_at) return fail(reply, 'conflict', 'Nobody has invited you on stage.');
      const yes = req.body?.yes === true;
      if (yes && (await onStageCount(r.room.id)) >= R.stageMax) return fail(reply, 'conflict', 'The stage is full right now.');
      await ctx.db.query('UPDATE yuh_space_room_people SET on_stage = $3, invited_at = NULL, hand_at = NULL WHERE room_id = $1 AND user_id = $2', [r.room.id, m.id, yes]);
      if (yes) await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(r.room.id), identity: m.id, permission: { canPublish: true, canSubscribe: true, canPublishData: true } });
      return reply.send({ ok: true, room: await roomView(r.room, r.sp, r.role, m.id) });
    });

    // Take someone out of this room (they can't come back into it).
    app.post<{ Params: { id: string; rid: string }; Body: { userId?: unknown } }>('/v1/spaces/:id/rooms/:rid/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (!runs(r.room, r.role, r.sp, m.id)) return fail(reply, 'forbidden', 'Only whoever opened the room and the moderators can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!target || target === m.id || target === r.room.opened_by || !(await personOf(r.room.id, target))) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      await ctx.db.query('UPDATE yuh_space_room_people SET removed_at = $3, on_stage = false, invited_at = NULL, hand_at = NULL, left_at = coalesce(left_at, $3) WHERE room_id = $1 AND user_id = $2', [r.room.id, target, ctx.now().toISOString()]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(r.room.id), identity: target });
      return reply.send({ ok: true, room: await roomView(r.room, r.sp, r.role, m.id) });
    });

    async function leaveRoom(room: Room, userId: string) {
      await ctx.db.query('UPDATE yuh_space_room_people SET left_at = $3, on_stage = false, invited_at = NULL, hand_at = NULL WHERE room_id = $1 AND user_id = $2 AND left_at IS NULL', [room.id, userId, ctx.now().toISOString()]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(room.id), identity: userId });
      // The last one out closes it.
      if (!(await presentIn(room.id)).length) await closeRoom(ctx, room.id);
    }
    app.post<{ Params: { id: string; rid: string } }>('/v1/spaces/:id/rooms/:rid/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      await leaveRoom(r.room, m.id);
      return reply.send({ ok: true });
    });

    // Close the room for everyone: whoever opened it, or a moderator.
    app.post<{ Params: { id: string; rid: string } }>('/v1/spaces/:id/rooms/:rid/end', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      if (!runs(r.room, r.role, r.sp, m.id)) return fail(reply, 'forbidden', 'Only whoever opened the room and the moderators can close it.');
      await closeRoom(ctx, r.room.id);
      return reply.send({ ok: true });
    });

    // Report someone on stage (or whoever opened the room); in the room, you leave it at once.
    app.post<{ Params: { id: string; rid: string }; Body: { target?: unknown; reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown } }>('/v1/spaces/:id/rooms/:rid/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : r.room.opened_by;
      if (target === m.id) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      if (target !== r.room.opened_by && !(await personOf(r.room.id, target))?.on_stage) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const t = ctx.now();
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const reportId = newId('report');
      const keys: string[] = [];
      for (const f of Array.isArray(req.body?.frames) ? req.body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : []) {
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
        await tx.query(`INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'space-room', $4, $5, $6, $7, $8)`, [reportId, m.id, target, r.room.id, reason.id, note || null, reason.queue, t.toISOString()]);
        if (keys.length) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [reportId, r.room.id, keys, t.toISOString(), new Date(t.getTime() + 90 * DAY).toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, t.toISOString()]);
          await clearBetween(tx, m.id, target);
        }
      });
      const me = await personOf(r.room.id, m.id);
      if (me && !me.left_at) await leaveRoom(r.room, m.id);
      return reply.send({ ok: true, reportId, evidence: keys.length });
    });

    // Block someone in the room: you leave at once and never see each other's words or rooms again.
    app.post<{ Params: { id: string; rid: string }; Body: { target?: unknown } }>('/v1/spaces/:id/rooms/:rid/block', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await openRoom(req.params.id, req.params.rid, m, reply);
      if (!r) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : r.room.opened_by;
      if (target === m.id || !(await personOf(r.room.id, target))) return fail(reply, 'invalid', 'Choose who you are blocking.', { field: 'target' });
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, ctx.now().toISOString()]);
        await clearBetween(tx, m.id, target);
      });
      const me = await personOf(r.room.id, m.id);
      if (me && !me.left_at) await leaveRoom(r.room, m.id);
      return reply.send({ ok: true });
    });
  };
}

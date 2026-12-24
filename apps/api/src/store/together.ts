/**
 * A mini app shown to everyone in a G-YuhGo (registers/store.v1.json together; owner approved, 2026-12-25). The server
 * says which app is shown, who shows it and who joined; what people do in it travels between their phones only. Every
 * look works out anew whether it may still be shown, so it ends by itself with the call, the person or the app.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { requireUser } from '../auth';
import { appOf, installOf, isRunning, mayUse, type App } from '../modules/store';
import { fail, type AppContext } from '../server';

type Shown = { id: string; room_id: string; app_id: string; by_id: string };
const inRoom = async (db: Db, room: string, user: string) => (await db.query("SELECT 1 FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id WHERE p.room_id = $1 AND p.user_id = $2 AND p.state = 'in' AND r.ended_at IS NULL", [room, user])).length > 0;
const has = async (db: Db, now: Date, a: App, user: string) => {
  const i = await installOf(db, user, a.id, now);
  return Boolean(i && !i.ended_at && mayUse(a, i, now));
};

/** What is shown in this room now, or null. What may not go on is ended here, and people who left the call lose their seat. */
async function shownNow(db: Db, now: Date, room: string): Promise<{ s: Shown; a: App } | null> {
  const s = (await db.query<Shown>('SELECT id, room_id, app_id, by_id FROM store_shown WHERE room_id = $1', [room]))[0];
  if (!s) return null;
  await db.query("DELETE FROM store_shown_people p WHERE p.shown_id = $1 AND NOT EXISTS (SELECT 1 FROM go_room_people g WHERE g.room_id = $2 AND g.user_id = p.user_id AND g.state = 'in')", [s.id, room]);
  const a = await appOf(db, s.app_id);
  const on = a?.live && a.live.together !== 'no' && a.live.together !== undefined && (await isRunning(db, a.id)) && (await inRoom(db, room, s.by_id)) && (await has(db, now, a, s.by_id)) && (await db.query('SELECT 1 FROM store_shown_people WHERE shown_id = $1 LIMIT 1', [s.id])).length > 0;
  if (on) return { s, a };
  await db.query('DELETE FROM store_shown WHERE id = $1', [s.id]);
  return null;
}
/** Someone who joined may open the shown app's page, also without having it. */
export async function mayOpenShown(db: Db, now: Date, user: string, appId: string): Promise<boolean> {
  const r = (await db.query<{ room_id: string }>('SELECT s.room_id FROM store_shown s JOIN store_shown_people p ON p.shown_id = s.id WHERE s.app_id = $1 AND p.user_id = $2', [appId, user]))[0];
  if (!r) return false;
  await shownNow(db, now, r.room_id);
  return (await db.query('SELECT 1 FROM store_shown s JOIN store_shown_people p ON p.shown_id = s.id WHERE s.app_id = $1 AND p.user_id = $2', [appId, user])).length > 0;
}
/** Rooms that ended with nobody looking. */
export const sweepShown = (db: Db) => db.query('DELETE FROM store_shown s USING go_rooms r WHERE r.id = s.room_id AND r.ended_at IS NOT NULL');

export function togetherModule(ctx: AppContext) {
  const db = ctx.db;
  return async (app: FastifyInstance) => {
    type Req = FastifyRequest<{ Params: { room: string }; Body: { app?: unknown } }>;
    const here = async (req: Req, reply: FastifyReply) => {
      const user = await requireUser(db, ctx.now(), req, reply);
      if (!user) return null;
      if (await inRoom(db, req.params.room, user)) return user;
      return fail(reply, 'notFound', 'This call has ended.'), null;
    };
    const seat = async (shown: string, user: string) => {
      // The lowest free seat; two people joining at once never get the same one (UNIQUE), the second tries again.
      for (let i = 0; i < 5; i += 1) {
        const taken = new Set((await db.query<{ seat: number }>('SELECT seat FROM store_shown_people WHERE shown_id = $1', [shown])).map((p) => p.seat));
        let n = 1;
        while (taken.has(n)) n += 1;
        await db.query('INSERT INTO store_shown_people (shown_id, user_id, seat) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [shown, user, n]);
        if ((await db.query('SELECT 1 FROM store_shown_people WHERE shown_id = $1 AND user_id = $2', [shown, user])).length) return;
      }
    };
    const view = async (room: string, user: string) => {
      const x = await shownNow(db, ctx.now(), room);
      if (!x) return { ok: true, shown: null };
      const people = await db.query<{ user_id: string; seat: number }>('SELECT user_id, seat FROM store_shown_people WHERE shown_id = $1 ORDER BY seat', [x.s.id]);
      const mine = people.find((p) => p.user_id === user);
      const host = (await db.query('SELECT 1 FROM go_rooms WHERE id = $1 AND host_id = $2', [room, user])).length > 0;
      return {
        ok: true,
        shown: {
          id: x.s.id, app: { id: x.a.id, name: x.a.live!.name }, by: x.s.by_id, mayStop: host || x.s.by_id === user, seat: mine?.seat ?? null,
          needsApp: !mine && x.a.live!.together === 'owners' && !(await has(db, ctx.now(), x.a, user)),
          // Who sits where is only for the phones of people who joined, to know whose message is whose; the app gets seats.
          people: mine ? people.map((p) => ({ userId: p.user_id, seat: p.seat })) : [],
        },
      };
    };
    app.get<{ Params: { room: string } }>('/v1/store/together/:room', async (req, reply) => {
      const user = await here(req as Req, reply);
      return user ? reply.send(await view(req.params.room, user)) : reply;
    });
    app.post<{ Params: { room: string }; Body: { app?: unknown } }>('/v1/store/together/:room', async (req, reply) => {
      const user = await here(req as Req, reply);
      if (!user) return reply;
      const a = await appOf(db, String(req.body?.app ?? ''));
      if (!a?.live || !(await isRunning(db, a.id)) || !(await has(db, ctx.now(), a, user))) return fail(reply, 'notFound', 'This app can’t be opened now.');
      if (!a.live.together || a.live.together === 'no') return fail(reply, 'forbidden', 'This app isn’t made for showing to everyone.');
      if (await shownNow(db, ctx.now(), req.params.room)) return fail(reply, 'conflict', 'Someone is already showing an app. Stop that one first.');
      const id = newId('shownApp', ctx.now().getTime());
      const made = await db.query('INSERT INTO store_shown (id, room_id, app_id, by_id, started_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (room_id) DO NOTHING RETURNING id', [id, req.params.room, a.id, user, ctx.now().toISOString()]);
      if (!made.length) return fail(reply, 'conflict', 'Someone is already showing an app. Stop that one first.');
      await seat(id, user);
      return reply.send(await view(req.params.room, user));
    });
    app.post<{ Params: { room: string } }>('/v1/store/together/:room/join', async (req, reply) => {
      const user = await here(req as Req, reply);
      if (!user) return reply;
      const x = await shownNow(db, ctx.now(), req.params.room);
      if (!x) return fail(reply, 'conflict', 'The app isn’t shown any more.');
      if (x.a.live!.together === 'owners' && !(await has(db, ctx.now(), x.a, user))) return fail(reply, 'forbidden', 'You need this app to join. You can get it in YuhStore.');
      await seat(x.s.id, user);
      return reply.send(await view(req.params.room, user));
    });
    app.post<{ Params: { room: string } }>('/v1/store/together/:room/leave', async (req, reply) => {
      const user = await here(req as Req, reply);
      if (!user) return reply;
      await db.query('DELETE FROM store_shown_people p USING store_shown s WHERE s.id = p.shown_id AND s.room_id = $1 AND p.user_id = $2', [req.params.room, user]);
      return reply.send(await view(req.params.room, user));
    });
    app.post<{ Params: { room: string } }>('/v1/store/together/:room/stop', async (req, reply) => {
      const user = await here(req as Req, reply);
      if (!user) return reply;
      const x = await shownNow(db, ctx.now(), req.params.room);
      if (!x) return reply.send({ ok: true, shown: null });
      if (x.s.by_id !== user && !(await db.query('SELECT 1 FROM go_rooms WHERE id = $1 AND host_id = $2', [req.params.room, user])).length) return fail(reply, 'forbidden', 'Only the person showing it, or the host, can stop it for everyone.');
      await db.query('DELETE FROM store_shown WHERE id = $1', [x.s.id]);
      return reply.send({ ok: true, shown: null });
    });
  };
}

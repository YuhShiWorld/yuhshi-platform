import { answeredWith } from '../profile-mode';
import type { Db } from '@yuhshi/db';
import { calls as CALLS } from '@yuhshi/registers/calls';
import type { AppContext } from '../server';
import { people } from './posts';

/**
 * What YuhGo (now.ts) and G-YuhGo (rooms.ts) both need: who may ring whom, whether someone is in a group room,
 * and how much video a person used today across both (registers/calls.v1.json).
 */
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** People who keep up with each other: the only ones who can ring each other. Blocked either way never shows. */
export async function mutualsOf(db: Db, userId: string): Promise<string[]> {
  const r = await db.query<{ id: string; at: string | Date }>(
    `SELECT a.creator_id AS id, greatest(a.at, b.at) AS at FROM keep_up a JOIN keep_up b ON b.user_id = a.creator_id AND b.creator_id = a.user_id
     WHERE a.user_id = $1 AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = a.creator_id) OR (blocker_id = a.creator_id AND blocked_id = $1))
     ORDER BY at DESC LIMIT 500`,
    [userId],
  );
  // Hidden for a while: nobody finds them, here either (profile-mode.ts).
  const hidden = new Set((await db.query<{ user_id: string }>("SELECT user_id FROM profile_modes WHERE state = 'hidden' AND user_id = ANY($1)", [r.map((x) => x.id)])).map((x) => x.user_id));
  return r.map((x) => x.id).filter((id) => !hidden.has(id));
}
/** Who someone can write to and ring: people who keep up both ways, and those whose first message was answered. */
export async function talkTo(db: Db, userId: string): Promise<string[]> {
  const both = await mutualsOf(db, userId);
  const more = (await answeredWith(db, userId)).filter((id) => !both.includes(id));
  if (!more.length) return both;
  const hidden = new Set((await db.query<{ user_id: string }>("SELECT user_id FROM profile_modes WHERE state = 'hidden' AND user_id = ANY($1)", [more])).map((x) => x.user_id));
  return [...both, ...more.filter((id) => !hidden.has(id))];
}

/** Invitations nobody answered within ringSeconds stop ringing ("didn't answer"). */
export async function stopRoomRinging(db: Db, now: Date) {
  await db.query(`UPDATE go_room_people SET state = 'no-answer', left_at = $1 WHERE state = 'ringing' AND invited_at < $2`, [
    now.toISOString(),
    new Date(now.getTime() - CALLS.gyuhgo.ringSeconds * 1000).toISOString(),
  ]);
}

/** The open G-YuhGo room this person is in or being rung into, if any. */
export async function inRoom(db: Db, userId: string, now: Date): Promise<{ roomId: string; state: 'ringing' | 'in' } | null> {
  await stopRoomRinging(db, now);
  const r = await db.query<{ room_id: string; state: 'ringing' | 'in' }>(
    `SELECT p.room_id, p.state FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id
     WHERE p.user_id = $1 AND p.state IN ('ringing', 'in') AND r.ended_at IS NULL ORDER BY (p.state = 'in') DESC, p.invited_at LIMIT 1`,
    [userId],
  );
  return r[0] ? { roomId: r[0].room_id, state: r[0].state } : null;
}

/** Seconds of G-YuhGo video used today (from each join to its leave), counted with YuhGo for Free's daily video. */
export async function roomVideoToday(db: Db, userId: string, now: Date): Promise<number> {
  const r = await db.query<{ s: number | string | null }>(
    `SELECT sum(EXTRACT(EPOCH FROM (coalesce(p.left_at, r.ended_at, $3::timestamptz) - p.joined_at))) AS s
     FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id WHERE p.user_id = $1 AND p.joined_at >= $2`,
    [userId, startOfDay(now).toISOString(), now.toISOString()],
  );
  return Number(r[0]?.s ?? 0);
}

/** How a call is offered to another device: whether its camera and microphone are on, kept as one word. */
export const moveAs = (body: { camera?: unknown; mic?: unknown } | null | undefined): string => `${body?.camera === false ? '-' : 'c'}${body?.mic === false ? '-' : 'm'}`;
export const movedAs = (as: string | null | undefined) => ({ camera: as?.[0] !== '-', mic: as?.[1] !== '-' });

export const isShared = async (db: Db, session: string): Promise<boolean> => (await db.query<{ shared: boolean }>('SELECT shared FROM sessions WHERE id = $1', [session]))[0]?.shared === true;

/** Recording for a YuhDrop now: each device records its own person, so the call stays on this one until it stops. */
export const isRecording = async (db: Db, kind: 'yuhgo' | 'g-yuhgo', ref: string): Promise<boolean> =>
  (await db.query('SELECT 1 FROM drop_recordings WHERE kind = $1 AND call_ref = $2 AND stopped_at IS NULL', [kind, ref])).length > 0;

/** This person's G-YuhGo waiting to go on on this device: who hosts it, or the first other person where they do. */
export async function roomMoving(ctx: AppContext, userId: string, session: string) {
  const r = (await ctx.db.query<{ room_id: string }>(
    `SELECT p.room_id FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id
     WHERE p.user_id = $1 AND p.state = 'in' AND r.ended_at IS NULL AND p.move_until > $2 AND p.session <> $3`,
    [userId, ctx.now().toISOString(), session],
  ))[0];
  return r && !(await isShared(ctx.db, session)) ? { roomId: r.room_id } : null;
}

/** A G-YuhGo ringing for this person: who is calling and how many others are in it. Never who declined. */
export async function roomInvite(ctx: AppContext, userId: string) {
  const at = await inRoom(ctx.db, userId, ctx.now());
  if (!at || at.state !== 'ringing') return null;
  const r = (await ctx.db.query<{ host_id: string; about: string | null; n: number | string }>(
    `SELECT r.host_id, r.about, (SELECT count(*) FROM go_room_people p WHERE p.room_id = r.id AND p.state IN ('ringing', 'in', 'declined') AND p.user_id <> $2) AS n FROM go_rooms r WHERE r.id = $1`,
    [at.roomId, userId],
  ))[0];
  if (!r) return null;
  const host = (await people(ctx.db, [r.host_id], ctx.now())).get(r.host_id);
  const languages = (await ctx.db.query<{ languages: string[] }>('SELECT languages FROM users WHERE id = $1', [r.host_id]))[0]?.languages ?? [];
  return { roomId: at.roomId, host: host ? { userId: host.userId, username: host.username, displayName: host.displayName, country: host.country, languages } : null, others: Number(r.n) - 1, about: r.about };
}

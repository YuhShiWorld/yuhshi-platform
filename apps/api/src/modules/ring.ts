import { awayNow } from '../profile-mode';
import type { Db } from '@yuhshi/db';
import { words } from '@yuhshi/i18n';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import { mayRing, notice as N, toneFor, tones } from '@yuhshi/registers/notice';
import { clockIn, isQuiet, pushPrefs, RING_ACTIONS } from '@yuhshi/registers/push';
import { notify } from './notifications';
import type { Alert } from '../push/phones';
import type { AppContext } from '../server';
import { devicesOf, sendOne, soundTo, type Device } from './push';
import { people } from './posts';
import { newTicket } from './ring-door';
import { calls as CALLS } from '@yuhshi/registers/calls';

/**
 * A YuhGo or G-YuhGo rings on every device where the person switched alerts on, also while YuhShi is closed, and stops
 * everywhere once it is answered, declined or over (NOTICE; registers/notice.v1.json ring). It reads who is being rung
 * from the calls themselves, so no call has to remember to say so. Only people who keep up with each other can ring, as
 * the call already made sure. A YuhHop never rings a closed phone. Free: the same alerts as every notice.
 */
type Ringing = { call_id: string; user_id: string; caller: string; room: boolean };
const RINGING = `SELECT id AS call_id, b_id AS user_id, a_id AS caller, false AS room FROM now_calls WHERE kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL AND started_at > $1
  UNION ALL SELECT r.id, p.user_id, r.host_id, true FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id WHERE p.state = 'ringing' AND r.ended_at IS NULL AND p.invited_at > $1`;
const nameOf = (p: { displayName?: string | null; username?: string | null } | undefined) => p?.displayName ?? (p?.username ? `@${p.username}` : null);
/** The missed call takes the ringing one's place on the screen. */
const tag = (callId: string) => `missed-call:${callId}`;

export async function answeredBy(db: Db, r: { call_id: string; user_id: string }): Promise<boolean> {
  if ((await db.query('SELECT 1 FROM now_calls WHERE id = $1 AND answered_at IS NOT NULL', [r.call_id])).length) return true;
  return (await db.query("SELECT 1 FROM go_room_people WHERE room_id = $1 AND user_id = $2 AND state = 'in'", [r.call_id, r.user_id])).length > 0;
}

/** Every second: who has begun to ring, and who has stopped. */
export async function sendRings(ctx: AppContext): Promise<{ rang: number; stopped: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const list = await db.query<Ringing>(RINGING, [new Date(now.getTime() - N.ring.keepSeconds * 1000).toISOString()]);
  let rang = 0;
  if (list.length) {
    const fresh: Ringing[] = [];
    // Written down first: one press rings once, whichever server looks.
    for (const r of list) if ((await db.query('INSERT INTO call_rings (call_id, user_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING call_id', [r.call_id, r.user_id, now.toISOString()])).length) fresh.push(r);
    if (fresh.length) {
      const devices = await devicesOf(db, fresh.map((r) => r.user_id), now);
      const who = await people(db, [...new Set(fresh.map((r) => r.caller))], now);
      for (const r of fresh) {
        const to = devices.filter((d) => d.user_id === r.user_id);
        if (!to.length) continue;
        const u = (await db.query<{ push_prefs: unknown; push_zone: string | null }>('SELECT push_prefs, push_zone FROM users WHERE id = $1', [r.user_id]))[0]!;
        const prefs = pushPrefs(u.push_prefs);
        const quiet = isQuiet(prefs, clockIn(u.push_zone, now));
        const own = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [r.user_id, r.caller]))[0]?.setting;
        if (await awayNow(db, r.user_id, r.caller, now)) continue;
        if (!mayRing({ quiet, calls: prefs.callsQuiet, chosen: own?.liveThroughQuiet === true })) continue;
        const name = nameOf(who.get(r.caller));
        await db.query('UPDATE call_rings SET sent = true WHERE call_id = $1 AND user_id = $2', [r.call_id, r.user_id]);
        // The phone apps ring like a phone call, also locked, and get what they need for it (registers/calls.v1.json incoming.locked).
        const phone = to.some((d) => d.kind !== 'web');
        const ticket = phone ? await newTicket(db, r.call_id, r.user_id) : '';
        const until = now.getTime() + CALLS.yuhgo.ringSeconds * 1000;
        const said = await Promise.all(to.map((d) => tell(ctx, d, r.call_id, {
          title: !prefs.names ? words(d.lang).t('notice.ring.someone' as never) : words(d.lang).t((r.room ? 'group.incoming' : 'go.incoming') as never, { name: name ?? words(d.lang).t('video.someone') } as never),
          sound: soundTo(d, 'calls', prefs.sounds),
          ring: 'on',
          ...(d.kind === 'web' ? {} : { call: { id: r.call_id, name: prefs.names ? (name ?? '') : '', named: prefs.names && name !== null, group: r.room, ticket, until } }),
          actions: RING_ACTIONS.map((id) => ({ id, title: words(d.lang).t(`notice.do.${id}` as never) })),
        })));
        if (said.includes('ok')) rang += 1;
      }
    }
  }
  // No longer ringing: gone from every device it rang on.
  const on = new Set(list.map((r) => `${r.call_id}:${r.user_id}`));
  const over = (await db.query<{ call_id: string; user_id: string; sent: boolean }>('SELECT call_id, user_id, sent FROM call_rings WHERE stopped_at IS NULL', [])).filter((r) => !on.has(`${r.call_id}:${r.user_id}`));
  let stopped = 0;
  for (const r of over) {
    const mine = await db.query('UPDATE call_rings SET stopped_at = $3 WHERE call_id = $1 AND user_id = $2 AND stopped_at IS NULL RETURNING call_id', [r.call_id, r.user_id, now.toISOString()]);
    if (!mine.length || !r.sent) continue;
    const answered = await answeredBy(db, r);
    for (const d of await devicesOf(db, [r.user_id], now)) await tell(ctx, d, r.call_id, { title: words(d.lang).t((answered ? 'notice.ring.answered' : 'notice.ring.over') as never), sound: null, ring: 'off' });
    stopped += 1;
  }
  return { rang, stopped };
}

async function tell(ctx: AppContext, d: Device, callId: string, a: Pick<Alert, 'title' | 'sound' | 'ring' | 'call' | 'actions'>) {
  const r = await sendOne(ctx, d, { id: `ring:${callId}`, tag: tag(callId), url: '/', lang: d.lang, live: true, keep: N.ring.keepSeconds, group: 'calls', ...a });
  if (r === 'gone') await ctx.db.query('DELETE FROM push_devices WHERE id = $1', [d.id]);
  return r;
}

/**
 * A sign-in on a device this account has not used before is told on the others, at once and also in quiet hours
 * (decision B). Its email goes as before (rule "emails"). Never on the first way in.
 */
export async function tellSignIns(ctx: AppContext): Promise<{ told: number }> {
  const now = ctx.now();
  const rows = await ctx.db.query<{ id: string; user_id: string; method: string }>(
    `SELECT s.id, s.user_id, s.method FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.created_at > $1 AND s.revoked_at IS NULL AND u.signup_completed_at < s.created_at
        AND (s.method IN ('recovery', 'home-code') OR NOT EXISTS (SELECT 1 FROM sessions o WHERE o.user_id = s.user_id AND o.created_at < s.created_at AND o.device_name IS NOT DISTINCT FROM s.device_name))
        AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = s.user_id AND n.kind IN ('new-sign-in', 'account-recovered') AND n.subject = s.id)`,
    [new Date(now.getTime() - 10 * 60_000).toISOString()],
  );
  let told = 0;
  for (const r of rows) if (await notify(ctx.db, { userId: r.user_id, kind: r.method === 'recovery' ? 'account-recovered' : 'new-sign-in', subject: r.id, now })) told += 1;
  return { told };
}

/** Rings older than a day are forgotten. */
export async function sweepRings(ctx: AppContext): Promise<{ removed: number }> {
  return { removed: (await ctx.db.query('DELETE FROM call_rings WHERE at < $1 RETURNING call_id', [new Date(ctx.now().getTime() - 86_400_000).toISOString()])).length };
}

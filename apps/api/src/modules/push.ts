import { stateNow } from '@yuhshi/registers/profile-modes';
import { modeOf, modesOf, waitsWhileAway } from '../profile-mode';
import type { FastifyInstance } from 'fastify';
import { googleKey, vaultName } from '@yuhshi/providers';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import { choiceOn, emailPrefs } from '@yuhshi/registers/emails';
import { knownTimeZone } from '@yuhshi/registers/letter';
import { groupOf, hiddenOutside, holds, levelOf, mayAlert, notice as N, NOTICE_GROUPS, stormNow, toneFor, tones, type NoticeGroup, type Tones } from '@yuhshi/registers/notice';
import { clockIn, isPersonSound, isPushAddress, isQuiet, push as P, pushPrefs, type PushDeviceKind } from '@yuhshi/registers/push';
import { requireSession } from '../auth';
import { apns, fcm, said, type Alert, type ApnsKey, type Sent } from '../push/phones';
import { sealed, vapid, webKeys } from '../push/web';
import { fail, type AppContext } from '../server';
import { actionsFor, actionWords } from './notice-actions';
import { goneFor, SEVERAL, type Link } from './notifications';
import { notAway, STILL } from '../kindly';
import { people } from './posts';

/**
 * Alerts while YuhShi is closed (registers/push.v1.json; build session M1). Every notice waits here once; it goes to
 * the devices where the person switched alerts on and is still signed in, never to a shared one. It says who and what
 * kind of thing in the device's language, never a message's words, a count or a sum. In quiet hours nothing rings and
 * nothing is saved up to ring later: the list in YuhShi has it all.
 */
export type Device = { session_id: string; tones: unknown; /** Coming dates this phone rings by itself. */ keeps?: unknown; /** Alerts here never say that they are YuhShi's. */ discreet?: boolean; id: string; user_id: string; kind: PushDeviceKind; address: string; p256dh: string | null; auth: string | null; lang: string; /** An iPhone's address for calls. */ call_address?: string | null };
type Waiting = { id: string; user_id: string; kind: string; subject: string; actor_id: string | null; link: Link; at: string | Date; read_at: string | Date | null };
const LIVE: readonly string[] = P.liveKinds;
const URGENT = NOTICE_GROUPS.filter((g) => N.groups[g].level === 'urgent').flatMap((g) => N.groups[g].kinds);
/** "A lot is new": the id of the one line of a storm. */
export const STORM = 'storm';
const DEVICES = `SELECT d.* FROM push_devices d JOIN sessions s ON s.id = d.session_id AND s.user_id = d.user_id JOIN users u ON u.id = d.user_id
  WHERE s.revoked_at IS NULL AND s.expires_at > $2 AND NOT s.shared AND u.frozen_at IS NULL`;

type Phones = { android?: (to: string, a: Alert) => Promise<Sent>; ios?: (to: string, a: Alert, asCall?: boolean) => Promise<Sent> };
const phonesOf = new WeakMap<object, Phones>();
async function phones(ctx: AppContext): Promise<Phones> {
  const kept = phonesOf.get(ctx.vault);
  if (kept) return kept;
  // Firebase's own key, or the one Google key pasted in the Console: the same project gives both.
  const [own, google, i] = await Promise.all([ctx.vault.get('push/fcm'), ctx.vault.get(vaultName('google-cloud', ctx.environment, 'serviceAccount')), ctx.vault.get('push/apns')]);
  const a = googleKey(own) ?? googleKey(google);
  const made: Phones = { ...(a ? { android: fcm(a, ctx.httpFetch, ctx.now) } : {}), ...(i ? { ios: apns(JSON.parse(i) as ApnsKey, ctx.now) } : {}) };
  // Looked for again until a key is there, so nothing needs restarting when one is added.
  if (a || i) phonesOf.set(ctx.vault, made);
  return made;
}

/** The devices of these people where alerts are on and they are still signed in. */
export const devicesOf = (db: Db, users: string[], now: Date): Promise<Device[]> => db.query<Device>(`${DEVICES} AND d.user_id = ANY($1)`, [[...new Set(users)], now.toISOString()]);
/** What rings on this device for a kind of notice: its own choice, its group's, or the device's own sound. Alerts without sound stay without. */
export function soundTo(d: Pick<Device, 'tones'>, group: NoticeGroup, sounds: boolean, kind?: string): NonNullable<Alert['sound']> | null {
  const t = toneFor(tones(d.tones), group, kind);
  return !sounds || t === 'silent' ? null : t === 'own' ? `own:${group}` : t;
}

const toldApple = new Map<string, number>();
/** Every few seconds: what was opened on one device goes from the phones, without a sound or a word. */
export async function closeElsewhere(ctx: AppContext): Promise<{ closed: number }> {
  const now = ctx.now();
  const rows = await ctx.db.query<{ user_id: string }>('UPDATE notifications SET closed = true WHERE id IN (SELECT id FROM notifications WHERE alerted_at IS NOT NULL AND NOT closed AND read_at > alerted_at ORDER BY read_at LIMIT 500 FOR UPDATE SKIP LOCKED) RETURNING user_id', []);
  const users = [...new Set(rows.map((r) => r.user_id))];
  if (!users.length) return { closed: 0 };
  // A browser woken for nothing it can show puts up a notice of its own, so it hears with its next alert.
  for (const d of (await devicesOf(ctx.db, users, now)).filter((x) => x.kind !== 'web')) {
    // Apple asks for two or three of these an hour at most. What is left out goes with the next, or when YuhShi opens.
    if (d.kind === 'ios' && now.getTime() - (toldApple.get(d.id) ?? 0) < N.everywhere.applePauseMinutes * 60_000) continue;
    if (d.kind === 'ios') toldApple.set(d.id, now.getTime());
    await sendOne(ctx, d, { id: 'gone', title: '', tag: 'gone', url: '/', lang: d.lang, live: false, keep: 3600, gone: await goneFor(ctx.db, d.user_id, now) });
  }
  return { closed: rows.length };
}

export async function sendOne(ctx: AppContext, d: Device, a: Alert & { group?: NoticeGroup }): Promise<Sent> {
  const r = await handOver(ctx, d, a);
  if (r === 'ok') await ctx.db.query('UPDATE push_devices SET reached_at = $2 WHERE id = $1', [d.id, ctx.now().toISOString()]);
  return r;
}
async function handOver(ctx: AppContext, d: Device, a: Alert & { group?: NoticeGroup }): Promise<Sent> {
  if (d.discreet && a.title) {
    // It stopped ringing: the plain line already there stays true, and a second one would say too much.
    if (a.ring === 'off') return 'ok';
    // Discreet mode: one plain line for everything, in one place, with no name, button, picture or sound of YuhShi's own.
    const { actions: _a, group: _g, kind: _k, ring: _r, call: _c, ...rest } = a;
    a = { ...rest, title: words(a.lang).t('notice.plain' as never), tag: 'new', plain: true, sound: a.sound === null || a.sound === 'vibrate' ? a.sound : 'device' };
  }
  try {
    // An iPhone that has an address for calls rings on its own call screen, and asks by itself whether it still rings.
    if (d.kind === 'ios' && d.call_address && a.ring) {
      if (a.ring === 'off') return 'ok';
      const rang = a.call ? await (await phones(ctx)).ios?.(d.call_address, a, true) : undefined;
      if (rang === 'ok') return rang;
      // That address is no longer good: the ordinary alert, so nobody misses the call.
      if (rang === 'gone') await ctx.db.query('UPDATE push_devices SET call_address = NULL WHERE id = $1', [d.id]);
    }
    if (d.kind !== 'web') return (await (await phones(ctx))[d.kind]?.(d.address, a)) ?? 'refused';
    if (!isPushAddress(d.address) || !d.p256dh || !d.auth) return 'gone';
    const keys = await webKeys(ctx.vault);
    const body = sealed(JSON.stringify({ id: a.id, title: a.title, tag: a.tag, url: a.url, lang: a.lang, dir: words(a.lang).dir, ...(a.plain ? { plain: true } : {}), ...(a.actions?.length ? { actions: a.actions, undo: words(a.lang).t('notice.undo' as never) } : {}), ...(a.sound === null ? { silent: true } : {}), ...(a.group ? { group: a.group, ...(a.kind ? { kind: a.kind } : {}) } : {}), ...(a.ring ? { ring: a.ring } : {}), ...(a.again ? { again: true } : {}), ...(a.noDot || a.ring || a.plain ? { noDot: true } : {}), ...(a.gone?.length ? { gone: a.gone } : {}) }), { p256dh: d.p256dh, auth: d.auth });
    const r = await ctx.httpFetch(d.address, {
      method: 'POST',
      headers: { authorization: vapid(d.address, keys, ctx.siteOrigin, ctx.now()), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(a.keep ?? (a.live ? P.keepSeconds.live : P.keepSeconds.other)), urgency: a.live ? 'high' : 'normal' },
      body: new Uint8Array(body),
      redirect: 'error',
    });
    return said(r.status);
  } catch {
    return 'later';
  }
}

/** The one line of an alert, in the device's language: the same words as in the list. */
export function line(lang: string, n: Pick<Waiting, 'kind' | 'link'>, name: string | null, names: boolean): string {
  const w = words(lang);
  if (!names) return w.t('push.something');
  // More than people: its own name, and a live room said as such.
  if (n.kind === 'keep-up-thing' && n.link.thing) {
    const t = n.link.thing;
    const thing = t.interest ? w.t(`interest.${t.interest}` as never) : t.target === 'place' ? w.country(t.id) : (t.name ?? w.t('video.someone'));
    return w.t((n.link.live ? 'notice.thingLive' : 'notifications.keep-up-thing') as never, { name: thing } as never);
  }
  // One cause, one line: which part, and whether it works again.
  if (n.kind === 'service-trouble') return w.t(`cause.${n.link.part}${n.link.back ? (n.link.needs ? '.needs' : '.back') : ''}` as never);
  const who = name ?? w.t('video.someone');
  if (n.kind === 'mention' && !n.link.commentId) return w.t('notifications.mentionVideo', { name: who });
  // Where a host chose to say they are (improvement 25).
  if (n.kind === 'pub-live' && n.link.country) return w.t('notice.liveFrom' as never, { name: who, place: w.country(n.link.country) } as never);
  return w.t(`notifications.${n.kind}` as never, { name: who, country: n.link.country ? w.country(n.link.country) : '' } as never);
}

/** Alerts this person has had since midnight on their own clock; calls and safety don't count. */
async function alertsToday(db: Db, userId: string, zone: string | null, now: Date): Promise<number> {
  const today = clockIn(zone, now).date;
  const rows = await db.query<{ kind: string; alerted_at: string | Date }>('SELECT kind, alerted_at FROM notifications WHERE user_id = $1 AND alerted_at > $2', [userId, new Date(now.getTime() - 86_400_000).toISOString()]);
  return rows.filter((r) => levelOf(r.kind) !== 'urgent' && clockIn(zone, new Date(r.alerted_at)).date === today).length;
}

/** Every few seconds: each waiting notice, once. */
export async function sendAlerts(ctx: AppContext): Promise<{ sent: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const list = await db.query<Waiting>("UPDATE notifications SET push = 'sent' WHERE id IN (SELECT id FROM notifications WHERE push = 'wait' ORDER BY (kind = ANY($1)) DESC, at LIMIT 200 FOR UPDATE SKIP LOCKED) RETURNING id, user_id, kind, subject, actor_id, link, at, read_at", [URGENT]);
  if (!list.length) return { sent: 0 };
  const devices = await devicesOf(db, list.map((n) => n.user_id), now);
  if (!devices.length) return { sent: 0 };
  const users = new Map((await db.query<{ id: string; push_prefs: unknown; push_zone: string | null; push_storm_at: string | Date | null }>('SELECT id, push_prefs, push_zone, push_storm_at FROM users WHERE id = ANY($1)', [devices.map((d) => d.user_id)])).map((u) => [u.id, u]));
  const who = await people(db, [...new Set(list.map((n) => n.actor_id).filter((x): x is string => !!x))], now);
  // Several about the same thing at once are one alert: the newest.
  // Calls and safety before anything else, however much there is.
  const first = (n: Waiting) => Number(levelOf(n.kind) !== 'urgent');
  const newest = new Map(list.sort((a, b) => first(a) - first(b) || +new Date(a.at) - +new Date(b.at)).map((n) => [`${n.user_id}:${n.kind}:${n.subject}`, n]));
  const may = new Map<string, Awaited<ReturnType<typeof actionsFor>>>();
  for (const u of users.keys()) may.set(u, await actionsFor(db, u, [...newest.values()].filter((n) => n.user_id === u).map((n) => ({ id: n.id, kind: n.kind, actor: n.actor_id, link: n.link }))));
  const toldSeveral = new Set<string>();
  const goneOf = new Map<string, string[]>();
  // How much came for someone in the last minutes, with what waits now: very much is one line (registers/notice.v1.json storm).
  const storm = new Map<string, { alerts: number; last: number | null }>();
  const stormFor = async (userId: string, prefs: ReturnType<typeof pushPrefs>) => {
    const had = storm.get(userId);
    if (had) return had;
    const before = (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 AND alerted_at > $2', [userId, new Date(now.getTime() - N.storm.withinMinutes * 60_000).toISOString()])).filter((r) => levelOf(r.kind) !== 'urgent').length;
    const waits = [...newest.values()].filter((n) => n.user_id === userId && levelOf(n.kind) !== 'urgent' && !prefs.calm.includes(n.kind) && mayAlert(n.kind, { mode: prefs.mode, quiet: false, today: 0 })).length;
    const at = users.get(userId)?.push_storm_at;
    const made = { alerts: before + waits, last: at ? +new Date(at) : null };
    storm.set(userId, made);
    return made;
  };
  const modes = await modesOf(db, [...users.keys()], now);
  let sent = 0;
  for (const n of newest.values()) {
    // Whoever has just signed in there knows it: the other devices are told.
    const to = devices.filter((d) => d.user_id === n.user_id && d.session_id !== n.subject && !holds(d.keeps, { kind: n.kind, subject: n.subject, at: +new Date(n.at) }));
    if (!to.length || now.getTime() - new Date(n.at).getTime() > P.olderThanMinutes * 60_000) continue;
    // Read already in YuhShi. (One made read, for someone who chose alerts only, has the same time on both.)
    if (n.read_at && +new Date(n.read_at) !== +new Date(n.at)) continue;
    const u = users.get(n.user_id)!;
    const prefs = pushPrefs(u.push_prefs);
    const own = n.kind === 'pub-live' && n.actor_id ? (await db.query<{ setting: KeepUpSetting & { sound?: unknown } }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [n.user_id, n.actor_id]))[0]?.setting : undefined;
    // "Fewer like this": it stays in the list and doesn't alert.
    if (prefs.calm.includes(n.kind)) continue;
    // Unavailable or hidden now: it waits in the list, except from the people chosen, safety, money and orders (profile-mode.ts).
    if (waitsWhileAway(modes.get(n.user_id) ?? { now: 'here', reach: [] }, n.kind, n.actor_id)) continue;
    // "Let Live through quiet hours", for the at most 5 people chosen.
    const quiet = isQuiet(prefs, clockIn(u.push_zone, now));
    if (!mayAlert(n.kind, { mode: prefs.mode, quiet, chosen: own?.liveThroughQuiet === true, today: levelOf(n.kind) === 'urgent' ? 0 : await alertsToday(db, n.user_id, u.push_zone, now) })) continue;
    if (levelOf(n.kind) !== 'urgent') {
      const s = await stormFor(n.user_id, prefs);
      const now_ = stormNow(s.alerts, s.last, now.getTime());
      if (now_ === 'say') {
        s.last = now.getTime();
        await db.query('UPDATE users SET push_storm_at = $2 WHERE id = $1', [n.user_id, now.toISOString()]);
        const said = await Promise.all(to.map((d) => sendOne(ctx, d, { id: STORM, title: words(d.lang).t('notice.storm' as never), tag: STORM, url: '/notifications', lang: d.lang, live: false, sound: soundTo(d, groupOf(n.kind), prefs.sounds), group: groupOf(n.kind), ...(prefs.dot ? {} : { noDot: true }) })));
        if (said.includes('ok')) sent += 1;
      }
      if (now_ !== 'no') continue;
    }
    // Live that has ended stays quiet.
    if (n.link.pubId && !(await db.query('SELECT 1 FROM pub_streams WHERE id = $1 AND ended_at IS NULL', [n.link.pubId])).length) continue;
    const p = n.actor_id ? who.get(n.actor_id) : null;
    const name = p?.displayName ?? (p?.username ? `@${p.username}` : null);
    // Several Keep ups Live close together are one alert, never how many: it opens who is Live now.
    let several = false;
    if (n.kind === 'pub-live' && !quiet) {
      if (toldSeveral.has(n.user_id)) continue;
      several = (await db.query("SELECT DISTINCT n.link->>'pubId' FROM notifications n JOIN pub_streams p ON p.id = n.link->>'pubId' AND p.ended_at IS NULL WHERE n.user_id = $1 AND n.kind = 'pub-live' AND n.at > $2", [n.user_id, new Date(now.getTime() - P.severalLive.withinMinutes * 60_000).toISOString()])).length > 1;
      if (several) toldSeveral.add(n.user_id);
    }
    const group = groupOf(n.kind);
    const theirs = own?.liveThroughQuiet && !several && isPersonSound(own.sound) ? own.sound : null;
    // Money, safety and YuhSupport say only that something is new, on every device: nobody can tell from here which is locked.
    const named = prefs.names && !hiddenOutside(n.kind);
    const actions = several ? [] : (may.get(n.user_id)?.get(n.id) ?? []);
    if (!goneOf.has(n.user_id)) goneOf.set(n.user_id, await goneFor(db, n.user_id, now));
    const gone = goneOf.get(n.user_id)!.filter((id) => id !== n.id && !(several && id === SEVERAL));
    const results = await Promise.all(to.map(async (d) => {
      const r = await sendOne(ctx, d, {
        id: several ? SEVERAL : n.id,
        title: several && named ? words(d.lang).t('notice.severalLive' as never) : line(d.lang, n, name, named),
        // All Live alerts share one place on the screen, so "several" takes the place of the first.
        tag: n.kind === 'pub-live' ? 'pub-live' : `${n.kind}:${n.subject}`,
        url: `/notifications?open=${encodeURIComponent(several ? SEVERAL : n.id)}`,
        lang: d.lang,
        live: LIVE.includes(n.kind),
        sound: prefs.sounds && theirs ? theirs : soundTo(d, group, prefs.sounds, n.kind),
        group,
        kind: n.kind,
        gone,
        ...(prefs.dot ? {} : { noDot: true }),
        actions: actions.map((id) => ({ id, title: actionWords(d.lang, id, prefs.names ? name : null) })),
      });
      if (r === 'gone') await db.query('DELETE FROM push_devices WHERE id = $1', [d.id]);
      return r;
    }));
    if (results.includes('ok')) {
      sent += 1;
      await db.query('UPDATE notifications SET alerted_at = $2, closed = false WHERE id = $1', [n.id, now.toISOString()]);
    }
    // No device could be reached for the moment: tried again until it is too old.
    else if (results.includes('later')) await db.query("UPDATE notifications SET push = 'wait' WHERE id = $1", [n.id]);
  }
  return { sent };
}
export function pushModule(ctx: AppContext) {
  const { db } = ctx;
  const langOf = (x: unknown) => (typeof x === 'string' && LANGUAGES.some((l) => l.code === x) ? x : 'en');
  return async (app: FastifyInstance) => {
    const view = async (userId: string, sessionId: string) => {
      const u = (await db.query<{ push_prefs: unknown; email_prefs: unknown; confirmed: boolean }>('SELECT push_prefs, email_prefs, email_confirmed_at IS NOT NULL AS confirmed FROM users WHERE id = $1', [userId]))[0];
      const s = (await db.query<{ shared: boolean }>('SELECT shared FROM sessions WHERE id = $1', [sessionId]))[0];
      const list = await db.query<Device & { device_name: string | null; session_id: string }>(`${DEVICES.replace('d.*', 'd.*, s.device_name')} AND d.user_id = $1 ORDER BY d.at DESC`, [userId, ctx.now().toISOString()]);
      return { ok: true, key: (await webKeys(ctx.vault)).publicKey, shared: s?.shared === true, prefs: pushPrefs(u?.push_prefs), letter: !u?.confirmed ? 'no-email' : choiceOn(emailPrefs(u.email_prefs), 'keep-ups') ? 'on' : 'off', devices: list.map((d) => ({ id: d.id, kind: d.kind, name: d.device_name, here: d.session_id === sessionId })) };
    };
    app.get('/v1/me/push', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? reply.send(await view(s.userId, s.sessionId)) : reply;
    });

    // YuhShi was opened: the person's clock follows them when they travel, and this device's language stays right.
    app.post<{ Body: { zone?: unknown; lang?: unknown; saver?: unknown } }>('/v1/me/push/here', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const zone = knownTimeZone(req.body?.zone) ? (req.body!.zone as string) : null;
      await db.query('UPDATE users SET push_seen_at = $2, push_zone = COALESCE($3, push_zone) WHERE id = $1', [s.userId, ctx.now().toISOString(), zone]);
      if (typeof req.body?.saver === 'boolean') await db.query('UPDATE users SET push_saver = $2 WHERE id = $1', [s.userId, req.body.saver]);
      if (req.body?.lang !== undefined) await db.query('UPDATE users SET email_lang = $2 WHERE id = $1', [s.userId, langOf(req.body.lang)]);
      if (req.body?.lang !== undefined) await db.query('UPDATE push_devices SET lang = $2 WHERE session_id = $1', [s.sessionId, langOf(req.body.lang)]);
      return reply.send({ ok: true });
    });

    app.post<{ Body: Record<string, unknown> }>('/v1/me/push/devices', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const b = req.body ?? {};
      const kind = (['web', 'android', 'ios'] as const).find((k) => k === b.kind);
      const key = (x: unknown, bytes: number) => typeof x === 'string' && /^[A-Za-z0-9_-]+$/.test(x) && Buffer.from(x, 'base64url').length === bytes;
      const good = kind === 'web' ? isPushAddress(b.address) && key(b.p256dh, 65) && key(b.auth, 16) : !!kind && typeof b.address === 'string' && /^[A-Za-z0-9_:.-]{20,500}$/.test(b.address);
      const forCalls = kind === 'ios' && typeof b.callAddress === 'string' && /^[0-9a-f]{64,200}$/.test(b.callAddress) ? b.callAddress : null;
      if (!kind || !good) return fail(reply, 'invalid', 'This device can’t get alerts.');
      if ((await db.query<{ shared: boolean }>('SELECT shared FROM sessions WHERE id = $1', [s.sessionId]))[0]?.shared) return fail(reply, 'forbidden', 'Alerts stay off on a shared device, so nobody else sees them.');
      await db.transaction(async (tx) => {
        // One device belongs to whoever switched alerts on there last, and one sign-in to one device.
        // Told again for the same sign-in (the address changed, or YuhShi was opened): what rings here stays.
        const was = (await tx.query<{ tones: unknown; keeps: unknown; reached_at: string | Date | null; discreet: boolean }>('SELECT tones, keeps, reached_at, discreet FROM push_devices WHERE session_id = $1', [s.sessionId]))[0];
        await tx.query('DELETE FROM push_devices WHERE address = $1 OR session_id = $2', [b.address, s.sessionId]);
        await tx.query('INSERT INTO push_devices (id, user_id, session_id, kind, address, p256dh, auth, lang, at, tones, keeps, reached_at, discreet, call_address) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)', [newId('device', ctx.now().getTime()), s.userId, s.sessionId, kind, b.address, kind === 'web' ? b.p256dh : null, kind === 'web' ? b.auth : null, langOf(b.lang), ctx.now().toISOString(), JSON.stringify(tones(was?.tones)), JSON.stringify(was?.keeps ?? []), was?.reached_at ? new Date(was.reached_at).toISOString() : null, typeof b.discreet === 'boolean' ? b.discreet : was?.discreet === true, forCalls]);
        await tx.query('DELETE FROM push_devices WHERE user_id = $1 AND id NOT IN (SELECT id FROM push_devices WHERE user_id = $1 ORDER BY at DESC, id DESC LIMIT $2)', [s.userId, P.devices.max]);
      });
      return reply.status(201).send(await view(s.userId, s.sessionId));
    });
    // What this device rings with, by group: only the word for it. A sound of their own never leaves the device.
    app.post<{ Body: { tones?: unknown } }>('/v1/me/push/tones', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const kept: Tones = tones(req.body?.tones);
      await db.query('UPDATE push_devices SET tones = $2 WHERE session_id = $1', [s.sessionId, JSON.stringify(kept)]);
      return reply.send({ ok: true, tones: kept });
    });
    app.post<{ Body: { id?: unknown } }>('/v1/me/push/devices/remove', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      // Without an id: this device.
      if (typeof req.body?.id === 'string') await db.query('DELETE FROM push_devices WHERE id = $1 AND user_id = $2', [req.body.id, s.userId]);
      else await db.query('DELETE FROM push_devices WHERE session_id = $1', [s.sessionId]);
      return reply.send(await view(s.userId, s.sessionId));
    });

    app.post<{ Body: Record<string, unknown> }>('/v1/me/push/prefs', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const was = (await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [s.userId]))[0];
      const b = { ...(req.body ?? {}) };
      // A holiday is chosen in days and ends by itself.
      if (typeof b.holidayDays === 'number') b.holidayUntil = (P.holidayDays as number[]).includes(b.holidayDays) ? new Date(ctx.now().getTime() + b.holidayDays * 86_400_000).toISOString() : null;
      await db.query('UPDATE users SET push_prefs = $2 WHERE id = $1', [s.userId, JSON.stringify(pushPrefs(b, pushPrefs(was?.push_prefs)))]);
      return reply.send(await view(s.userId, s.sessionId));
    });

    /** "Send a test": to this device only, also in quiet hours, because the person asked for it now. */
    // Discreet mode is chosen for each device. Without alerts there, there is nothing to change yet.
    app.post<{ Body: { on?: unknown } }>('/v1/me/push/discreet', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.');
      await db.query('UPDATE push_devices SET discreet = $2 WHERE session_id = $1', [s.sessionId, req.body.on]);
      return reply.send({ ok: true, on: req.body.on });
    });
    // Do alerts reach this device? What YuhShi's side knows: when it last got through, and what holds alerts back now.
    app.get('/v1/me/push/health', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const now = ctx.now();
      const u = (await db.query<{ push_prefs: unknown; push_zone: string | null; push_storm_at: string | Date | null }>('SELECT push_prefs, push_zone, push_storm_at FROM users WHERE id = $1', [s.userId]))[0];
      const d = (await db.query<{ reached_at: string | Date | null }>('SELECT reached_at FROM push_devices WHERE session_id = $1', [s.sessionId]))[0];
      const prefs = pushPrefs(u?.push_prefs);
      const zone = u?.push_zone ?? null;
      let quietUntil: string | null = null;
      if (isQuiet(prefs, clockIn(zone, now))) {
        // Hours begin at the half or the quarter in some places, so it looks every 15 minutes, for a week at most.
        const step = 15 * 60_000;
        for (let t = Math.ceil(now.getTime() / step) * step; t < now.getTime() + 7 * 86_400_000 && !quietUntil; t += step) if (!isQuiet(prefs, clockIn(zone, new Date(t)))) quietUntil = new Date(t).toISOString();
      }
      return reply.send({ ok: true, here: !!d, reachedAt: d?.reached_at ? new Date(d.reached_at).toISOString() : null, quiet: isQuiet(prefs, clockIn(zone, now)), quietUntil, mode: prefs.mode, full: (await alertsToday(db, s.userId, zone, now)) >= N.dailyMost, storm: !!u?.push_storm_at && stormNow(0, +new Date(u.push_storm_at), now.getTime()) === 'quiet' });
    });

    // Try it before you switch it on: the last week, as alerts would say it. The device works out which would have come;
    // nothing is kept, and it is the person's own list, without anyone blocked or paused.
    app.get<{ Querystring: { lang?: string } }>('/v1/me/push/last-week', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const now = ctx.now();
      const lang = langOf(req.query.lang);
      const u = (await db.query<{ push_zone: string | null }>('SELECT push_zone FROM users WHERE id = $1', [s.userId]))[0];
      const rows = await db.query<Waiting & { chosen: boolean | null }>(
        `SELECT n.id, n.kind, n.subject, n.actor_id, n.link, n.at, (k.setting->>'liveThroughQuiet')::boolean AS chosen FROM notifications n
           LEFT JOIN keep_up_settings k ON n.kind = 'pub-live' AND k.user_id = n.user_id AND k.target_kind = 'person' AND k.target_id = n.actor_id
         WHERE n.user_id = $1 AND n.push <> 'none' AND n.at > $2
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE n.actor_id IS NOT NULL AND ((b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))
           AND (n.actor_id IS NULL OR n.kind = ANY($3::text[]) OR ${notAway('$1', 'n.actor_id')})
         ORDER BY n.at DESC, n.id DESC LIMIT ${N.tryOut.most}`,
        [s.userId, new Date(now.getTime() - N.tryOut.days * 86_400_000).toISOString(), STILL],
      );
      // The hours every week when they are unavailable hold alerts back too.
      const { week, reach } = await modeOf(db, s.userId, now);
      const held = (r: Waiting) => waitsWhileAway({ now: stateNow({ state: 'here', until: null, week }, new Date(r.at), clockIn(u?.push_zone, new Date(r.at))), reach }, r.kind, r.actor_id);
      const who = await people(db, [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))], now);
      return reply.send({ ok: true, zone: u?.push_zone ?? null, items: rows.map((r) => {
        const p = r.actor_id ? who.get(r.actor_id) : null;
        return { id: r.id, kind: r.kind, at: new Date(r.at).toISOString(), chosen: r.chosen === true, ...(held(r) ? { held: true } : {}), title: line(lang, r, p?.displayName ?? (p?.username ? `@${p.username}` : null), !hiddenOutside(r.kind)) };
      }) });
    });

    app.post('/v1/me/push/test', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const d = (await db.query<Device>(`${DEVICES} AND d.session_id = $1`, [s.sessionId, ctx.now().toISOString()]))[0];
      const u = (await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [s.userId]))[0];
      const r = d ? await sendOne(ctx, d, { id: 'test', noDot: true, title: words(d.lang).t('push.testAlert' as never), tag: 'test', url: '/settings/notifications', lang: d.lang, live: true, sound: soundTo(d, 'messages', pushPrefs(u?.push_prefs).sounds), group: 'messages' }) : 'gone';
      if (r === 'gone' && d) await db.query('DELETE FROM push_devices WHERE id = $1', [d.id]);
      return r === 'ok' ? reply.send({ ok: true }) : fail(reply, r === 'later' ? 'unavailable' : 'conflict', r === 'later' ? 'The alert couldn’t be sent just now. Try again in a moment.' : 'Alerts are off on this device. Turn them on again.');
    });
  };
}

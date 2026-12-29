import { kindWords } from '@yuhshi/registers/kind-words';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { words as wordsIn } from '@yuhshi/i18n';
import { isCountryCode } from '@yuhshi/geo';
import { aboutKey, aboutOf, assistAnswers, mayBackUp, routeOf, support as S, teamFor } from '@yuhshi/registers/support';
import { wordVerdict } from '../blocked-words';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';

/**
 * YuhLive Support (registers/support.v1.json assigning and changes; owner, 2026-12-24): a chat finds its helper by
 * itself, and every change is a line in the conversation. Who gets what is decided in the database under one lock, so
 * two servers never give one chat to two people.
 */
const A = S.assigning;
export const SUPPORT_ROLE = 'support';
export type Purpose = 'helper' | 'specialist' | 'senior';
export type EventKind = (typeof S.changes.kinds)[number] | (typeof S.changes.staffOnly)[number];
type Q = Pick<Db, 'query'>;
type Helper = { staff_id: string; name: string | null; langs: string[]; teams: string[]; lead: boolean; max_chats: number; status: string; seen_at: string | Date | null; free_since: string | Date | null; rest_until: string | Date | null; misses: number; services: string[]; places: string[] };
export type LiveCase = { id: string; user_id: string | null; topic: string; lang: string; urgent: boolean; state: string; team: string | null; taken_by: string | null; live: boolean; with_ids: string[]; avoid: string[]; merged_into: string | null; live_off_until?: string | Date | null; service: string | null; area: string | null; fast: boolean; item: { title: string; number: string | null; state: string } | null; details: Record<string, string> };
type Want = { case_id: string; purpose: Purpose; team: string; since: string | Date; front: boolean; only_to: string | null; from_staff: string | null; prefer: string | null; skipped: string[]; skipped_at: string | Date | null; offered_to: string | null; offered_at: string | Date | null };

const DAY = 86_400_000;
const KW = kindWords.support;
const ms = (d: string | Date | null) => (d === null ? 0 : new Date(d).getTime());
const ago = (now: Date, by: number) => new Date(now.getTime() - by).toISOString();
const lock = (tx: Q) => tx.query("SELECT pg_advisory_xact_lock(hashtext('support-assign'))");

/** Someone from YuhShi is here now: asked of the database, so every server says the same. */
export const someoneHere = async (db: Q, now: Date) => (await db.query("SELECT 1 FROM support_helpers WHERE status <> 'away' AND seen_at > $1 LIMIT 1", [ago(now, S.live.awaySeconds * 1000)])).length > 0;
export const helperName = async (db: Q, staff: string | null) => (staff ? ((await db.query<{ name: string | null }>('SELECT name FROM support_helpers WHERE staff_id = $1', [staff]))[0]?.name ?? null) : null);

/** When something in a conversation happened: always after what is already there, so lines and messages keep their order. */
export const nextAt = async (db: Q, caseId: string, now: Date) =>
  new Date((await db.query<{ at: string | Date }>("SELECT GREATEST($2::timestamptz, (SELECT max(at) + interval '1 ms' FROM support_events WHERE case_id = $1), (SELECT max(at) + interval '1 ms' FROM support_messages WHERE case_id = $1)) AS at", [caseId, now.toISOString()]))[0]!.at);
/** One change in a conversation. The name is kept as it was then. */
export async function say(db: Q, now: Date, caseId: string, kind: EventKind, o: { name?: string | null; to?: string | null; team?: string | null; staff?: string | null } = {}) {
  const at = await nextAt(db, caseId, now);
  await db.query('INSERT INTO support_events (id, case_id, kind, name, to_name, team, staff_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [newId('supportEvent', at.getTime()), caseId, kind, o.name ?? null, o.to ?? null, o.team ?? null, o.staff ?? null, at.toISOString()]);
}
/** Someone waits for a helper (or a specialist, or a senior) from now on. */
export async function want(db: Q, now: Date, c: LiveCase, purpose: Purpose, o: { team?: string; front?: boolean; skip?: string[]; onlyTo?: string | null; from?: string | null } = {}) {
  const before = c.user_id ? ((await db.query<{ taken_by: string }>('SELECT taken_by FROM support_cases WHERE user_id = $1 AND taken_by IS NOT NULL AND updated_at > $2 ORDER BY updated_at DESC LIMIT 1', [c.user_id, ago(now, A.sameHelperDays * DAY)]))[0]?.taken_by ?? null) : null;
  await db.query(
    `INSERT INTO support_wants (case_id, purpose, team, since, front, only_to, from_staff, prefer, skipped, skipped_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $4)
     ON CONFLICT (case_id, purpose) DO UPDATE SET team = EXCLUDED.team, front = support_wants.front OR EXCLUDED.front, only_to = EXCLUDED.only_to, from_staff = EXCLUDED.from_staff, skipped = EXCLUDED.skipped, offered_to = NULL, offered_at = NULL`,
    [c.id, purpose, o.team ?? (c.urgent && purpose === 'helper' ? 'safety' : c.team) ?? teamFor(c.topic, c.urgent), now.toISOString(), o.front ?? false, o.onlyTo ?? null, o.from ?? null, before, o.skip ?? []]);
}
export const unwant = (db: Q, caseId: string) => db.query('DELETE FROM support_wants WHERE case_id = $1', [caseId]);

/** A person wrote (or reopened): their helper has it if they are here; otherwise someone is found. */
const liveOff = (c: LiveCase, now: Date) => !c.urgent && ms(c.live_off_until ?? null) > now.getTime();
/** Hurtful messages to a helper since the last time a live chat was ended for them (registers/kind-words.v1.json support). */
export const hurtIn = async (db: Q, caseId: string) =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM support_events WHERE case_id = $1 AND kind = 'hurt' AND at > COALESCE((SELECT max(at) FROM support_events WHERE case_id = $1 AND kind = 'unkind'), '-infinity')", [caseId]))[0]!.n;

export async function onWrote(db: Q, now: Date, caseId: string) {
  const c = (await db.query<LiveCase>('SELECT * FROM support_cases WHERE id = $1', [caseId]))[0];
  if (!c || c.merged_into) return;
  // A helper ended the live chat because of hurtful words: it is answered in writing until then. Danger always gets a person.
  if (liveOff(c, now)) return;
  if (c.taken_by) {
    const h = (await db.query('SELECT 1 FROM support_helpers WHERE staff_id = $1 AND status IN (\'here\', \'finishing\') AND seen_at > $2', [c.taken_by, ago(now, S.live.awaySeconds * 1000)])).length;
    if (h) return void (await db.query('UPDATE support_cases SET live = true WHERE id = $1', [c.id]));
  }
  if ((await db.query("SELECT 1 FROM support_wants WHERE case_id = $1 AND purpose = 'helper'", [c.id])).length) {
    // Danger never waits behind anything it said before.
    if (c.urgent) await db.query("UPDATE support_wants SET team = 'safety' WHERE case_id = $1 AND purpose = 'helper' AND offered_to IS NULL AND from_staff IS NULL", [c.id]);
    return;
  }
  if (await someoneHere(db, now)) await say(db, now, c.id, 'looking');
  await want(db, now, c, 'helper');
}

/** A helper isn't with a chat any more: whoever else is there stays, or someone new is found first of all. */
async function letGo(tx: Q, now: Date, h: { staff_id: string; name: string | null }, kind: 'lost' | 'left' | 'other', only?: string) {
  await tx.query('UPDATE support_wants SET offered_to = NULL, offered_at = NULL WHERE offered_to = $1 AND ($2::text IS NULL OR case_id = $2)', [h.staff_id, only ?? null]);
  for (const c of await tx.query<LiveCase>("SELECT * FROM support_cases WHERE live AND state <> 'closed' AND $1 = ANY(with_ids) AND ($2::text IS NULL OR id = $2)", [h.staff_id, only ?? null])) {
    await tx.query('UPDATE support_cases SET with_ids = array_remove(with_ids, $2) WHERE id = $1', [c.id, h.staff_id]);
    await say(tx, now, c.id, 'out', { name: h.name, staff: h.staff_id });
  }
  for (const c of await tx.query<LiveCase>("SELECT * FROM support_cases WHERE live AND state <> 'closed' AND taken_by = $1 AND ($2::text IS NULL OR id = $2)", [h.staff_id, only ?? null])) {
    const next = c.with_ids[0];
    if (next && kind !== 'other') {
      await tx.query('UPDATE support_cases SET taken_by = $2, taken_at = $3, with_ids = array_remove(with_ids, $2) WHERE id = $1', [c.id, next, now.toISOString()]);
      await say(tx, now, c.id, 'stays', { name: h.name, to: await helperName(tx, next), staff: h.staff_id });
      continue;
    }
    await tx.query('UPDATE support_cases SET taken_by = NULL, taken_at = NULL, live = false, with_ids = \'{}\' WHERE id = $1', [c.id]);
    await say(tx, now, c.id, kind, { name: h.name, staff: h.staff_id });
    await want(tx, now, c, 'helper', { front: true, skip: [h.staff_id] });
  }
}
export const release = (ctx: AppContext, staff: string, caseId: string, kind: 'left' | 'other') =>
  ctx.db.transaction(async (tx) => {
    await lock(tx);
    await letGo(tx, ctx.now(), { staff_id: staff, name: await helperName(tx, staff) }, kind, caseId);
  });

/** `staff` is now the one helping with this case; says what the person needs to know. */
export async function join(tx: Q, now: Date, c: LiveCase, staff: string, w: Want | null, translates: boolean) {
  const name = await helperName(tx, staff);
  const met = (await tx.query("SELECT 1 FROM support_events WHERE case_id = $1 AND kind IN ('joined', 'fresh', 'senior') UNION ALL SELECT 1 FROM support_messages WHERE case_id = $1 AND staff_id IS NOT NULL LIMIT 1", [c.id])).length > 0;
  const purpose = w?.purpose ?? 'helper';
  if (purpose === 'specialist') {
    await tx.query('UPDATE support_cases SET with_ids = array_append(array_remove(with_ids, $2), $2) WHERE id = $1', [c.id, staff]);
    await say(tx, now, c.id, 'specialist', { name, staff });
  } else {
    // A senior helper leads; the one who was there stays. After a transfer the first helper leaves.
    const keep = [...c.with_ids, ...(purpose === 'senior' && c.taken_by ? [c.taken_by] : [])].filter((x) => x !== staff);
    await tx.query('UPDATE support_cases SET taken_by = $2, taken_at = $3, live = true, team = COALESCE($4, team), with_ids = $5 WHERE id = $1', [c.id, staff, now.toISOString(), w?.team ?? null, keep]);
    if (purpose === 'senior') await say(tx, now, c.id, 'senior', { name, staff });
    else {
      if (w?.from_staff && w.from_staff !== staff) await say(tx, now, c.id, 'moved', { name: await helperName(tx, w.from_staff), to: name, team: w.team, staff });
      await say(tx, now, c.id, met ? 'fresh' : 'joined', { name, staff });
    }
    const speaks = (await tx.query('SELECT 1 FROM support_helpers WHERE staff_id = $1 AND $2 = ANY(langs)', [staff, c.lang])).length > 0;
    if (translates && c.lang !== 'en' && !speaks && !(await tx.query("SELECT 1 FROM support_events WHERE case_id = $1 AND kind = 'both'", [c.id])).length) await say(tx, now, c.id, 'both');
  }
  await tx.query('DELETE FROM support_wants WHERE case_id = $1 AND (purpose = $2 OR $2 = \'senior\')', [c.id, purpose]);
  await tx.query('UPDATE support_helpers SET misses = 0, free_since = $2 WHERE staff_id = $1', [staff, now.toISOString()]);
}
/** One alert when a helper joins, only if the person isn't looking at the conversation. */
export async function tellJoined(ctx: AppContext, caseId: string) {
  const c = (await ctx.db.query<{ user_id: string | null; seen_at: string | Date | null }>('SELECT user_id, seen_at FROM support_cases WHERE id = $1', [caseId]))[0];
  if (!c?.user_id || ms(c.seen_at) > ctx.now().getTime() - 20_000) return;
  await ctx.db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'support-joined' AND subject = $2 AND read_at IS NULL", [c.user_id, caseId]);
  await notify(ctx.db, { userId: c.user_id, kind: 'support-joined', subject: caseId, link: { supportId: caseId }, now: ctx.now() });
}

const inTeam = (h: Helper, team: string) => h.lead || h.teams.includes(team) || (team !== 'safety' && !A.sensitive.includes(team) && !h.teams.length);

/** Every few seconds and after each change: helpers who went, offers nobody took, and the next chat for each free helper. */
export async function assignSupport(ctx: AppContext): Promise<{ offered: number }> {
  const now = ctx.now();
  if (!(await ctx.db.query("SELECT 1 WHERE EXISTS (SELECT 1 FROM support_wants) OR EXISTS (SELECT 1 FROM support_helpers WHERE status <> 'away') OR EXISTS (SELECT 1 FROM support_cases WHERE state = 'open')")).length) return { offered: 0 };
  return ctx.db.transaction(async (tx) => {
    await lock(tx);
    const at = now.toISOString();
    for (const h of await tx.query<Helper>("UPDATE support_helpers SET status = 'away', free_since = NULL WHERE status <> 'away' AND (seen_at IS NULL OR seen_at < $1) RETURNING *", [ago(now, S.live.awaySeconds * 1000)])) await letGo(tx, now, h, 'lost');
    // Offered and not answered in time: the next helper; twice in a row and that helper is set to Away.
    for (const w of await tx.query<Want>('SELECT * FROM support_wants WHERE offered_at < $1', [ago(now, A.acceptSeconds * 1000)])) {
      await tx.query('UPDATE support_wants SET skipped = array_append(skipped, offered_to), skipped_at = $3, offered_to = NULL, offered_at = NULL WHERE case_id = $1 AND purpose = $2', [w.case_id, w.purpose, at]);
      const h = (await tx.query<Helper>('UPDATE support_helpers SET misses = misses + 1 WHERE staff_id = $1 RETURNING *', [w.offered_to]))[0];
      if (h && h.misses >= A.missesToAway && h.status === 'here') {
        await tx.query("UPDATE support_helpers SET status = 'away', free_since = NULL, misses = 0 WHERE staff_id = $1", [h.staff_id]);
        await letGo(tx, now, h, 'left');
      }
    }
    // Out of time (L36): a senior helper, by itself, once for each wait.
    for (const c of await tx.query<LiveCase>(
      `SELECT c.* FROM support_cases c WHERE c.state = 'open' AND c.merged_into IS NULL AND c.raised_at IS NULL
         AND (SELECT min(m.at) FROM support_messages m WHERE m.case_id = c.id AND m.staff_id IS NULL AND m.at > COALESCE((SELECT max(s.at) FROM support_messages s WHERE s.case_id = c.id AND s.staff_id IS NOT NULL), '-infinity')) < CASE WHEN c.urgent THEN $1::timestamptz WHEN c.fast THEN $3::timestamptz ELSE $2::timestamptz END`,
      [ago(now, A.levels.dangerHours * 3_600_000), ago(now, A.levels.hours * 3_600_000), ago(now, S.routing.fast.hours * 3_600_000)])) {
      await tx.query('UPDATE support_cases SET raised_at = $2 WHERE id = $1', [c.id, at]);
      await want(tx, now, c, 'senior', { front: true });
    }
    // A chat gone quiet no longer keeps its helper busy; it stays open.
    for (const c of await tx.query<{ id: string }>("UPDATE support_cases SET live = false WHERE live AND state = 'answered' AND updated_at < $1 RETURNING id", [ago(now, A.quietMinutes * 60_000)])) await say(tx, now, c.id, 'quiet');

    const helpers = await tx.query<Helper>("SELECT * FROM support_helpers WHERE status <> 'away'");
    const wants = await tx.query<Want & LiveCase & { last: string | null }>(
      `SELECT c.*, w.*, (SELECT kind FROM support_events e WHERE e.case_id = c.id AND e.kind <> ALL($1) ORDER BY e.at DESC, e.id DESC LIMIT 1) AS last
         FROM support_wants w JOIN support_cases c ON c.id = w.case_id WHERE c.merged_into IS NULL ORDER BY c.urgent DESC, w.front DESC, c.fast DESC, w.since, w.case_id`, [S.changes.staffOnly]);
    // What each helper has: their chats, the ones they joined and the one ringing now. One about danger is all they have.
    const load = new Map(helpers.map((h) => [h.staff_id, 0]));
    const add = (id: string | null, urgent: boolean) => id && load.has(id) && load.set(id, load.get(id)! + (urgent ? A.maxChats : 1));
    for (const c of await tx.query<LiveCase>("SELECT * FROM support_cases WHERE live AND state <> 'closed'")) [c.taken_by, ...c.with_ids].forEach((id) => add(id, c.urgent));
    for (const w of wants) add(w.offered_to, w.urgent);
    const apart = new Map<string, Set<string>>();
    const people = [...new Set(wants.map((w) => w.user_id).filter((x): x is string => x !== null))];
    if (people.length && helpers.length)
      for (const r of await tx.query<{ a: string; b: string }>("SELECT blocker_id AS a, blocked_id AS b FROM blocks WHERE blocker_id = ANY($1) OR blocked_id = ANY($1) UNION SELECT reporter_id, target_id FROM reports WHERE target_id IS NOT NULL AND (reporter_id = ANY($1) OR target_id = ANY($1))", [people]))
        for (const [x, y] of [[r.a, r.b], [r.b, r.a]] as const) apart.set(x, (apart.get(x) ?? new Set()).add(y));
    // Where leads send an area (support_routes); its backup helps when the team can't (routing.backup).
    const routes = new Map((await tx.query<{ service: string; area: string; team: string; backup: string | null }>('SELECT service, area, team, backup FROM support_routes')).map((r) => [`${r.service}/${r.area}`, r]));
    const backupOf = (w: Want & LiveCase) => {
      if (w.purpose !== 'helper' || w.from_staff || w.only_to || w.urgent || !mayBackUp(w.team)) return null;
      const about = aboutOf(`${w.service}/${w.area}`);
      const r = about && routeOf(about, false, routes.get(aboutKey(about)));
      return r?.team === w.team ? r.backup : ((S.routing.backup.teams as Record<string, string>)[w.team] ?? null);
    };
    let offered = 0;
    let ahead = false;
    for (const w of wants) {
      if (w.offered_to) continue;
      const may = (h: Helper) => h.staff_id !== w.user_id && h.staff_id !== w.from_staff && !w.avoid.includes(h.staff_id) && !w.with_ids.includes(h.staff_id) && !(w.user_id && apart.get(w.user_id)?.has(h.staff_id))
        && !(w.live && h.staff_id === w.taken_by) && (!w.only_to || w.only_to === h.staff_id) && (w.purpose !== 'senior' || h.lead);
      let fit = helpers.filter((h) => may(h) && (w.only_to === h.staff_id || inTeam(h, w.team)));
      // Nobody waits in danger because one team isn't here.
      if (!fit.length && (w.urgent || w.team === 'safety') && w.purpose === 'helper') fit = helpers.filter(may);
      // The backup team: when nobody of the team is here, or none of them has had room for a while.
      const own = new Set(fit.map((h) => h.staff_id));
      const backup = backupOf(w);
      if (backup && (!fit.some((h) => h.status === 'here') || ms(w.since) <= now.getTime() - S.routing.backup.afterMinutes * 60_000)) fit = helpers.filter((h) => may(h) && (own.has(h.staff_id) || h.teams.includes(backup)));
      const here = fit.filter((h) => h.status === 'here');
      // Everyone here has let it go: they are asked again after a while rather than never.
      let skipped = w.skipped;
      if (here.length && here.every((h) => skipped.includes(h.staff_id)) && ms(w.skipped_at) <= now.getTime() - A.againAfterSeconds * 1000) skipped = [];
      const free = here.filter((h) => !skipped.includes(h.staff_id) && ms(h.rest_until) <= now.getTime() && load.get(h.staff_id)! < (w.urgent ? A.maxChats : h.max_chats));
      // Who knows the service and the country comes after the language (routing.pick). Neither moves the person in the queue.
      const knows = (h: Helper) => (w.service && h.services.includes(w.service) ? 2 : 0) + (w.details.country && h.places.includes(w.details.country) ? 1 : 0);
      const best = free.sort((a, b) =>
        Number(b.staff_id === w.prefer) - Number(a.staff_id === w.prefer) || Number(own.has(b.staff_id)) - Number(own.has(a.staff_id)) || Number(b.langs.includes(w.lang)) - Number(a.langs.includes(w.lang)) || knows(b) - knows(a) || load.get(a.staff_id)! - load.get(b.staff_id)! || ms(a.free_since) - ms(b.free_since) || a.staff_id.localeCompare(b.staff_id))[0];
      // What the person is told while they wait for their first or next helper; a transfer keeps its own line.
      const tells = w.purpose === 'helper' && !w.from_staff;
      if (best) {
        await tx.query('UPDATE support_wants SET offered_to = $3, offered_at = $4, skipped = $5 WHERE case_id = $1 AND purpose = $2', [w.case_id, w.purpose, best.staff_id, at, skipped]);
        add(best.staff_id, w.urgent);
        offered++;
        if (tells && ['looking', 'queue', 'nobody'].includes(w.last ?? '')) await say(tx, now, w.case_id, 'next');
      } else if (tells) {
        if (!fit.length) {
          if (w.last !== 'nobody' && w.last !== 'leftQueue') await say(tx, now, w.case_id, 'nobody');
        } else if (!['queue', 'next'].includes(w.last ?? '')) await say(tx, now, w.case_id, ahead ? 'queue' : 'next');
        ahead = ahead || fit.length > 0;
      }
    }
    return { offered };
  });
}

/** What the header shows, from the same record as the lines. */
export async function liveState(db: Q, c: LiveCase, now: Date): Promise<{ state: 'looking' | 'queue' | 'next' | 'passing' | 'on' | 'away' | 'idle' | 'closed'; names: string[]; leave: boolean; tell: boolean; other: boolean }> {
  const base = { names: [] as string[], leave: false, tell: false, other: false };
  if (c.state === 'closed') return { ...base, state: 'closed' };
  const w = (await db.query<Want>("SELECT * FROM support_wants WHERE case_id = $1 AND purpose = 'helper'", [c.id]))[0];
  if (c.live && c.taken_by) {
    const names = (await db.query<{ staff_id: string; name: string | null }>('SELECT staff_id, name FROM support_helpers WHERE staff_id = ANY($1)', [[c.taken_by, ...c.with_ids]])).sort((a, b) => Number(b.staff_id === c.taken_by) - Number(a.staff_id === c.taken_by)).map((h) => h.name ?? 'YuhSupport');
    return { ...base, state: w ? 'passing' : 'on', names, other: !w && c.avoid.length < A.askOtherOnce };
  }
  if (!w) return { ...base, state: 'idle', tell: c.state === 'open' && !liveOff(c, now) };
  const last = (await db.query<{ kind: string }>("SELECT kind FROM support_events WHERE case_id = $1 AND kind IN ('looking', 'queue', 'next', 'nobody') ORDER BY at DESC, id DESC LIMIT 1", [c.id]))[0]?.kind;
  return last === 'nobody' ? { ...base, state: 'away' } : { ...base, state: last === 'next' || last === 'queue' ? last : 'looking', leave: true };
}
/** The lines of a conversation; what is only for staff stays with staff. */
export async function eventsOf(db: Q, caseId: string, staff = false) {
  return (await db.query<{ id: string; kind: string; name: string | null; to_name: string | null; team: string | null; at: string | Date }>(`SELECT id, kind, name, to_name, team, at FROM support_events WHERE case_id = $1 ${staff ? '' : 'AND kind <> ALL($2)'} ORDER BY at, id`, staff ? [caseId] : [caseId, S.changes.staffOnly])).map((e) => ({ id: e.id, kind: e.kind, name: e.name, to: e.to_name, team: e.team, at: new Date(e.at).toISOString() }));
}
/** What YuhAssist makes of the person's words, for staff: a question of the Help centre, never words of its own. */
export function assistReads(theirs: string, lang: string): { fact: string; about: string } | null {
  const inLang = (l: string) => (k: string) => wordsIn(l).t(k as never, { minutes: '', times: '', hours: '' } as never);
  const f = assistAnswers(theirs, inLang(lang), 1, inLang('en'))[0];
  return f ? { fact: f.id, about: inLang('en')(`assist.q.${f.id}`) } : null;
}
const triedOf = async (db: Q, caseId: string) => (await db.query<{ team: string }>("SELECT DISTINCT team FROM support_events WHERE case_id = $1 AND kind = 'assistTried'", [caseId])).map((r) => ({ fact: r.team, about: wordsIn('en').t(`assist.q.${r.team}` as never) }));
export { triedOf };

export function supportLiveModule(ctx: AppContext) {
  const db = ctx.db;
  const T = () => Boolean(ctx.providers.translate);
  const missing = (reply: FastifyReply) => fail(reply, 'notFound', 'This case isn’t available.');
  const caseOf = async (id: string) => (isId(id, 'supportCase') ? ((await db.query<LiveCase & { number: string }>('SELECT * FROM support_cases WHERE id = $1', [id]))[0] ?? null) : null);
  const desk = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
    if (!staff) return null;
    const c = await caseOf(req.params.id);
    return c && !c.merged_into ? { staff, c } : (missing(reply), null);
  };
  const isOwner = async (staff: string) => ctx.ownerUserIds.includes(staff) || (await db.query("SELECT 1 FROM staff WHERE user_id = $1 AND 'owner' = ANY(roles)", [staff])).length > 0;
  /** The helper's own row, made the first time they open the desk: their first name, their language, and the owner leads. */
  const me = async (staff: string): Promise<Helper> => {
    const had = (await db.query<Helper>('SELECT * FROM support_helpers WHERE staff_id = $1', [staff]))[0];
    if (had) return had;
    const name = (await db.query<{ display_name: string | null }>('SELECT display_name FROM users WHERE id = $1', [staff]))[0]?.display_name ?? '';
    const first = cleanName(name.trim().split(/\s+/)[0] ?? '');
    await db.query("INSERT INTO support_helpers (staff_id, name, langs, lead) VALUES ($1, $2, '{en}', $3) ON CONFLICT DO NOTHING", [staff, first, await isOwner(staff)]);
    return (await db.query<Helper>('SELECT * FROM support_helpers WHERE staff_id = $1', [staff]))[0]!;
  };
  /** Why someone passes a chat on: needed, private, kept with the case, and never a card number (checked by the notes door). */
  const reason = async (reply: FastifyReply, p: { staff: string; c: LiveCase }, words: unknown, start: string): Promise<string | null> => {
    const x = typeof words === 'string' ? words.trim() : '';
    if (!x) return fail(reply, 'invalid', 'Write a note for the next helper, so the person doesn’t have to explain again.', { field: 'words' }), null;
    if ([...x].length > S.desk.notes.maxChars) return fail(reply, 'invalid', `Write up to ${S.desk.notes.maxChars} characters.`, { field: 'words' }), null;
    if (/(?:\d[ -]?){13,19}/.test(x)) return fail(reply, 'invalid', 'Take out card and account numbers. Notes never hold them.', { field: 'words' }), null;
    return `${start} ${x}`;
  };
  const note = (caseId: string, staff: string, words: string) => db.query('INSERT INTO support_notes (id, case_id, staff_id, words, at) VALUES ($1, $2, $3, $4, $5)', [newId('supportNote', ctx.now().getTime()), caseId, staff, words, ctx.now().toISOString()]);
  const withIt = (c: LiveCase, staff: string) => c.taken_by === staff || c.with_ids.includes(staff);

  return async (app: FastifyInstance) => {
    // The desk asks this every few seconds: what rings for me, my chats, who is here. Asking is also being here.
    app.get('/internal/v1/support/live', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      await me(staff);
      const now = ctx.now();
      await db.query("UPDATE support_helpers SET seen_at = $2 WHERE staff_id = $1 AND status <> 'away'", [staff, now.toISOString()]);
      await assignSupport(ctx);
      const h = await me(staff);
      const words = async (id: string) => (await db.query<{ words: string }>('SELECT words FROM support_messages WHERE case_id = $1 AND staff_id IS NULL ORDER BY at, id', [id])).map((m) => m.words).join(' ');
      const rings = await db.query<Want & LiveCase & { number: string }>('SELECT c.*, w.* FROM support_wants w JOIN support_cases c ON c.id = w.case_id WHERE w.offered_to = $1 ORDER BY w.offered_at', [staff]);
      const offers = [];
      for (const w of rings) offers.push({
        id: w.case_id, purpose: w.purpose, team: w.team, topic: w.topic, service: w.service, area: w.area, item: w.item, country: w.details.country ?? null, fast: w.fast, lang: w.lang, urgent: w.urgent, signedIn: w.user_id !== null, from: await helperName(db, w.from_staff),
        speaks: h.langs.includes(w.lang), again: w.prefer === staff, waited: Math.max(0, Math.round((now.getTime() - ms(w.since)) / 60_000)), left: Math.max(0, A.acceptSeconds - Math.floor((now.getTime() - ms(w.offered_at)) / 1000)),
        note: w.from_staff ? ((await db.query<{ words: string }>('SELECT words FROM support_notes WHERE case_id = $1 AND staff_id = $2 ORDER BY at DESC, id DESC LIMIT 1', [w.case_id, w.from_staff]))[0]?.words ?? null) : null,
        assist: assistReads(await words(w.case_id), w.lang), tried: await triedOf(db, w.case_id),
      });
      const chats = await db.query<LiveCase & { number: string; unread: boolean }>("SELECT c.*, EXISTS (SELECT 1 FROM support_messages m WHERE m.case_id = c.id AND m.staff_id IS NULL AND m.read_at IS NULL) AS unread FROM support_cases c WHERE c.live AND c.state <> 'closed' AND (c.taken_by = $1 OR $1 = ANY(c.with_ids)) ORDER BY c.urgent DESC, c.updated_at", [staff]);
      const others = await db.query<Helper & { load: number }>("SELECT h.*, (SELECT count(*)::int FROM support_cases c WHERE c.live AND c.state <> 'closed' AND (c.taken_by = h.staff_id OR h.staff_id = ANY(c.with_ids))) AS load FROM support_helpers h ORDER BY lower(h.name) NULLS LAST, h.staff_id");
      const lead = h.lead
        ? {
            waiting: (await db.query<Want & LiveCase & { number: string }>('SELECT c.*, w.* FROM support_wants w JOIN support_cases c ON c.id = w.case_id ORDER BY c.urgent DESC, w.front DESC, c.fast DESC, w.since LIMIT 100')).map((w) => {
              const waited = Math.max(0, Math.round((now.getTime() - ms(w.since)) / 60_000));
              return { id: w.case_id, number: w.number, topic: w.topic, service: w.service, area: w.area, team: w.team, lang: w.lang, purpose: w.purpose, urgent: w.urgent, fast: w.fast, waited, close: waited >= (w.urgent ? A.levels.dangerHours : w.fast ? S.routing.fast.hours : A.levels.hours) * 60 * A.levels.remindShare };
            }),
            faults: await db.query<{ topic: string; n: number }>("SELECT COALESCE(service || '/' || area, topic) AS topic, count(*)::int AS n FROM support_cases WHERE created_at > $1 GROUP BY 1 HAVING count(*) >= $2 ORDER BY n DESC", [ago(now, A.faults.withinMinutes * 60_000), A.faults.casesFrom]),
          }
        : null;
      return reply.send({
        ok: true, me: { name: h.name, langs: h.langs, teams: h.teams, services: h.services, places: h.places, lead: h.lead, max: h.max_chats, status: h.status, resting: ms(h.rest_until) > now.getTime() }, offers,
        chats: chats.map((c) => ({ id: c.id, number: c.number, topic: c.topic, service: c.service, area: c.area, urgent: c.urgent, unread: c.unread, mine: c.taken_by === staff })),
        helpers: others.map((o) => ({ id: o.staff_id, you: o.staff_id === staff, name: o.name, status: o.status, load: o.load, max: o.max_chats, langs: o.langs, teams: o.teams, lead: o.lead })),
        known: (await db.query<{ topic: string }>('SELECT topic FROM support_known ORDER BY topic')).map((k) => k.topic), lead,
      });
    });
    // Here, Finishing, On a break or Away; and my name, languages and how many chats at once.
    app.post<{ Body: { status?: unknown; name?: unknown; langs?: unknown; max?: unknown; services?: unknown; places?: unknown } }>('/internal/v1/support/me', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      const h = await me(staff);
      const b = req.body ?? {};
      let name = h.name;
      if (b.name !== undefined) {
        name = typeof b.name === 'string' ? cleanName(b.name) : null;
        if (!name) return fail(reply, 'invalid', `Use a first name or a work name: letters only, up to ${S.changes.name.maxChars}.`, { field: 'name' });
      }
      const langs = Array.isArray(b.langs) ? [...new Set(b.langs.filter((l): l is string => typeof l === 'string' && /^[a-z]{2,3}$/.test(l)))].slice(0, 20) : h.langs;
      const services = Array.isArray(b.services) ? S.routing.services.map((s) => s.id).filter((s) => (b.services as unknown[]).includes(s)) : h.services;
      const places = Array.isArray(b.places) ? [...new Set(b.places.filter((p): p is string => typeof p === 'string' && isCountryCode(p)))].slice(0, 20) : h.places;
      const max = Number.isInteger(b.max) && (b.max as number) >= 1 && (b.max as number) <= A.maxChats ? (b.max as number) : h.max_chats;
      const status = A.statuses.includes(b.status as string) ? (b.status as string) : h.status;
      if (status !== 'away' && !name) return fail(reply, 'invalid', 'Choose the name people see before you go live.', { field: 'name' });
      const now = ctx.now().toISOString();
      await db.query("UPDATE support_helpers SET name = $2, langs = $3, services = $7, places = $8, max_chats = $4, status = $5, seen_at = CASE WHEN $5 = 'away' THEN seen_at ELSE $6::timestamptz END, free_since = CASE WHEN $5 = 'here' THEN COALESCE(free_since, $6::timestamptz) ELSE NULL END, misses = CASE WHEN status <> $5 THEN 0 ELSE misses END, rest_until = CASE WHEN $5 = 'here' AND status = 'break' THEN NULL ELSE rest_until END WHERE staff_id = $1", [staff, name, langs, max, status, now, services, places]);
      if (status === 'away' && h.status !== 'away') await db.transaction(async (tx) => { await lock(tx); await letGo(tx, ctx.now(), { staff_id: staff, name }, 'left'); });
      await assignSupport(ctx);
      return reply.send({ ok: true, status });
    });
    // A lead says which teams a helper is in, and who else leads.
    app.post<{ Params: { id: string }; Body: { teams?: unknown; lead?: unknown } }>('/internal/v1/support/helpers/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      if (!(await me(staff)).lead) return fail(reply, 'forbidden', 'Only a lead sets teams.');
      const h = (await db.query<Helper>('SELECT * FROM support_helpers WHERE staff_id = $1', [req.params.id]))[0];
      if (!h) return fail(reply, 'notFound', 'This helper isn’t available.');
      const teams = Array.isArray(req.body?.teams) ? A.teams.filter((t) => (req.body!.teams as unknown[]).includes(t)) : h.teams;
      const lead = typeof req.body?.lead === 'boolean' ? req.body.lead : h.lead;
      if (!lead && h.lead && (await isOwner(h.staff_id))) return fail(reply, 'conflict', 'The owner always leads.');
      await db.query('UPDATE support_helpers SET teams = $2, lead = $3 WHERE staff_id = $1', [h.staff_id, teams, lead]);
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    // "We know about this and are working on it", for everyone waiting about one topic.
    app.post<{ Body: { topic?: unknown; on?: unknown } }>('/internal/v1/support/known', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      if (!(await me(staff)).lead) return fail(reply, 'forbidden', 'Only a lead can show this line.');
      if (typeof req.body?.topic !== 'string' || !(S.topics.includes(req.body.topic) || aboutOf(req.body.topic))) return fail(reply, 'invalid', 'Choose the topic.', { field: 'topic' });
      if (req.body.on === true) await db.query('INSERT INTO support_known (topic, staff_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [req.body.topic, staff, ctx.now().toISOString()]);
      else await db.query('DELETE FROM support_known WHERE topic = $1', [req.body.topic]);
      return reply.send({ ok: true });
    });

    app.post<{ Params: { id: string } }>('/internal/v1/support/:id/accept', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      const got = await db.transaction(async (tx) => {
        await lock(tx);
        const w = (await tx.query<Want>('SELECT * FROM support_wants WHERE case_id = $1 AND offered_to = $2 ORDER BY offered_at LIMIT 1', [p.c.id, p.staff]))[0];
        if (!w) return false;
        const c = (await tx.query<LiveCase>('SELECT * FROM support_cases WHERE id = $1', [p.c.id]))[0]!;
        await join(tx, ctx.now(), c, p.staff, w, T());
        return true;
      });
      if (!got) return fail(reply, 'conflict', 'This chat went to someone else.');
      await tellJoined(ctx, p.c.id);
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    // Hurtful words went on after the warning: the helper ends the live chat. The conversation stays open and is answered in
    // writing, so nobody loses help over words; never when someone may be in danger (registers/kind-words.v1.json support).
    app.post<{ Params: { id: string } }>('/internal/v1/support/:id/unkind', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (!withIt(p.c, p.staff) || !p.c.live) return fail(reply, 'conflict', 'You are not in this live chat.');
      if (p.c.urgent) return fail(reply, 'forbidden', 'Someone may be in danger. This chat can’t be ended for words; ask the safety team to join.');
      if ((await hurtIn(db, p.c.id)) < KW.endFrom) return fail(reply, 'forbidden', 'They have to be warned first. You can end the live chat if hurtful words go on.');
      const now = ctx.now();
      await db.transaction(async (tx) => {
        await lock(tx);
        await tx.query("UPDATE support_cases SET live = false, taken_by = NULL, taken_at = NULL, with_ids = '{}', live_off_until = $2 WHERE id = $1", [p.c.id, new Date(now.getTime() + KW.offHours * 3_600_000).toISOString()]);
        await tx.query('DELETE FROM support_wants WHERE case_id = $1', [p.c.id]);
        await say(tx, now, p.c.id, 'unkind', { name: await helperName(tx, p.staff), staff: p.staff });
        await tx.query('UPDATE support_helpers SET free_since = $2 WHERE staff_id = $1', [p.staff, now.toISOString()]);
      });
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/support/:id/skip', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      await db.query('UPDATE support_wants SET skipped = array_append(skipped, $2), skipped_at = $3, offered_to = NULL, offered_at = NULL WHERE case_id = $1 AND offered_to = $2', [p.c.id, p.staff, ctx.now().toISOString()]);
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    // Pass on to a team or a colleague; the first helper stays until the next one accepts. A lead can move any chat.
    app.post<{ Params: { id: string }; Body: { team?: unknown; to?: unknown; words?: unknown } }>('/internal/v1/support/:id/pass', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (p.c.state === 'closed') return fail(reply, 'conflict', 'This conversation is closed.');
      const lead = (await me(p.staff)).lead;
      if (!withIt(p.c, p.staff) && !lead) return fail(reply, 'conflict', 'Only the helper in this chat, or a lead, can pass it on.');
      const to = typeof req.body?.to === 'string' && req.body.to ? (await db.query<Helper>('SELECT * FROM support_helpers WHERE staff_id = $1', [req.body.to]))[0] : undefined;
      if (req.body?.to && (!to || to.staff_id === p.c.taken_by || to.staff_id === p.c.user_id || p.c.avoid.includes(to.staff_id))) return fail(reply, 'invalid', 'Choose someone else.', { field: 'to' });
      const team = A.teams.includes(req.body?.team as string) ? (req.body!.team as string) : to ? (p.c.team ?? teamFor(p.c.topic, p.c.urgent)) : null;
      if (!team) return fail(reply, 'invalid', 'Choose the team.', { field: 'team' });
      const words = await reason(reply, p, req.body?.words, `Passed on to ${to ? to.name ?? 'a colleague' : `the ${team} team`}:`);
      if (!words) return reply;
      await note(p.c.id, p.staff, words);
      const holder = p.c.live ? p.c.taken_by : null;
      await want(db, ctx.now(), p.c, 'helper', { team, front: true, onlyTo: to?.staff_id ?? null, from: holder ?? p.staff });
      if (holder) await say(db, ctx.now(), p.c.id, 'passing', { name: await helperName(db, holder), team, staff: p.staff });
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    // Ask a specialist to join, or move up to a senior helper: the first helper stays.
    app.post<{ Params: { id: string }; Body: { purpose?: unknown; team?: unknown; words?: unknown } }>('/internal/v1/support/:id/ask', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (!withIt(p.c, p.staff) || p.c.state === 'closed') return fail(reply, 'conflict', 'Only the helper in this chat can ask someone to join.');
      const senior = req.body?.purpose === 'senior';
      const team = A.teams.includes(req.body?.team as string) ? (req.body!.team as string) : senior ? (p.c.team ?? teamFor(p.c.topic, p.c.urgent)) : null;
      if (!team) return fail(reply, 'invalid', 'Choose the team.', { field: 'team' });
      const words = await reason(reply, p, req.body?.words, senior ? 'Asked a senior helper:' : `Asked a specialist from the ${team} team:`);
      if (!words) return reply;
      await note(p.c.id, p.staff, words);
      await want(db, ctx.now(), p.c, senior ? 'senior' : 'specialist', { team, front: true, from: p.staff });
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });

    // ---------- What the person can do while they wait or talk ----------
    const mine = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const { requireUser } = await import('../auth');
      const user = await requireUser(db, ctx.now(), req, reply);
      if (!user) return null;
      const c = await caseOf(req.params.id);
      return c && c.user_id === user && !c.merged_into ? c : (missing(reply), null);
    };
    app.post<{ Params: { id: string } }>('/v1/me/support/:id/other', async (req, reply) => {
      const c = await mine(req, reply);
      if (!c) return reply;
      if (!c.live || !c.taken_by || c.state === 'closed') return fail(reply, 'conflict', 'Nobody is with you right now.');
      if (c.avoid.length >= A.askOtherOnce) return fail(reply, 'conflict', 'You already asked for someone else once. Tell your helper if you still need another person.');
      const was = c.taken_by;
      await db.query('UPDATE support_cases SET avoid = array_append(avoid, $2) WHERE id = $1', [c.id, was]);
      // They wrote before and still need help, so the chat waits as an open one.
      await db.query("UPDATE support_cases SET state = 'open' WHERE id = $1", [c.id]);
      await release(ctx, was, c.id, 'other');
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/v1/me/support/:id/leave', async (req, reply) => {
      const c = await mine(req, reply);
      if (!c) return reply;
      if (c.live && c.taken_by) return fail(reply, 'conflict', 'A helper is with you now.');
      if ((await db.query("DELETE FROM support_wants WHERE case_id = $1 AND purpose = 'helper' RETURNING case_id", [c.id])).length) await say(db, ctx.now(), c.id, 'leftQueue');
      return reply.send({ ok: true });
    });
    // "Tell me when someone is here": waiting again, and one alert when a helper joins.
    app.post<{ Params: { id: string } }>('/v1/me/support/:id/tell', async (req, reply) => {
      const c = await mine(req, reply);
      if (!c) return reply;
      if (c.state === 'closed') return fail(reply, 'conflict', 'This conversation is closed. Reopen it first.');
      if (!(c.live && c.taken_by)) await onWrote(db, ctx.now(), c.id);
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
    // "That's not it": which of YuhAssist's answers didn't help, so a helper doesn't send it again.
    app.post<{ Params: { id: string }; Body: { fact?: unknown } }>('/v1/me/support/:id/tried', async (req, reply) => {
      const c = await mine(req, reply);
      if (!c) return reply;
      const fact = S.helpCentre.groups.flatMap((g) => g.facts).find((f) => f === req.body?.fact);
      if (!fact) return fail(reply, 'invalid', 'This answer isn’t available.', { field: 'fact' });
      if (!(await db.query("SELECT 1 FROM support_events WHERE case_id = $1 AND kind = 'assistTried' AND team = $2", [c.id, fact])).length) await say(db, ctx.now(), c.id, 'assistTried', { team: fact });
      return reply.send({ ok: true });
    });
  };
}

/** A first name or work name: letters of any script (with ’ - and a dot), nothing offensive. */
export function cleanName(x: string): string | null {
  const name = x.normalize('NFC').trim();
  if (!name || [...name].length > S.changes.name.maxChars || !/^[\p{L}\p{M}][\p{L}\p{M}’'.-]*$/u.test(name) || wordVerdict(name.toLowerCase()) === 'notAllowed') return null;
  return name;
}
